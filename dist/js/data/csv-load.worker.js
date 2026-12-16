import { parseCSVStream } from "./csv-parser.js?v=20261216-delimiter-auto2";
import { cleanArchiveRowsAsync } from "./archive-cleanup.js?v=20261216-ms-score";

const ROW_BLOCK_SIZE = 8192;
let activeRequestId = null;
let cancelled = false;

function abortError() {
  const error = new Error("CSV hazırlama işlemi iptal edildi.");
  error.name = "AbortError";
  return error;
}

function checkCancelled() {
  if (cancelled) throw abortError();
}

function report(requestId, stage, processed, total = 0, extra = {}) {
  self.postMessage({ type: "progress", requestId, stage, processed, total, ...extra });
}

function createWorkerRowStore(columns) {
  const store = {
    columns,
    dictionaries: columns.map(() => [""]),
    lookups: columns.map(() => new Map()),
    blocks: [],
    rowCount: 0,
    prototype: null
  };
  const prototype = Object.create(null);
  Object.defineProperty(prototype, "__exorCompact", { value: true, enumerable: false });

  columns.forEach((column, columnIndex) => {
    if (Object.prototype.hasOwnProperty.call(prototype, column)) return;
    Object.defineProperty(prototype, column, {
      configurable: false,
      enumerable: false,
      get() {
        const rowIndex = this.__rowIndex;
        const block = store.blocks[Math.floor(rowIndex / ROW_BLOCK_SIZE)];
        const offset = (rowIndex % ROW_BLOCK_SIZE) * columns.length + columnIndex;
        return store.dictionaries[columnIndex][block[offset]] || "";
      },
      set(value) {
        const text = String(value ?? "");
        const dictionary = store.dictionaries[columnIndex];
        const lookup = store.lookups[columnIndex];
        let code = text ? lookup.get(text) : 0;
        if (text && code === undefined) {
          code = dictionary.length;
          dictionary.push(text);
          lookup.set(text, code);
        }
        const rowIndex = this.__rowIndex;
        const block = store.blocks[Math.floor(rowIndex / ROW_BLOCK_SIZE)];
        block[(rowIndex % ROW_BLOCK_SIZE) * columns.length + columnIndex] = code;
      }
    });
  });

  store.prototype = prototype;
  store.add = values => {
    const rowIndex = store.rowCount++;
    const blockIndex = Math.floor(rowIndex / ROW_BLOCK_SIZE);
    if (!store.blocks[blockIndex]) {
      store.blocks[blockIndex] = new Uint32Array(ROW_BLOCK_SIZE * columns.length);
    }
    const block = store.blocks[blockIndex];
    const offset = (rowIndex % ROW_BLOCK_SIZE) * columns.length;
    for (let columnIndex = 0; columnIndex < columns.length; columnIndex++) {
      const value = Array.isArray(values) ? values[columnIndex] : values?.[columns[columnIndex]];
      if (value === undefined || value === null || value === "") continue;
      const text = String(value);
      const dictionary = store.dictionaries[columnIndex];
      const lookup = store.lookups[columnIndex];
      let code = lookup.get(text);
      if (code === undefined) {
        code = dictionary.length;
        dictionary.push(text);
        lookup.set(text, code);
      }
      block[offset + columnIndex] = code;
    }
    const row = Object.create(prototype);
    Object.defineProperty(row, "__rowIndex", { value: rowIndex, enumerable: false });
    return row;
  };
  return store;
}

async function runLoad(request) {
  const { requestId, url, urls, footballColumns } = request;
  activeRequestId = requestId;
  cancelled = false;
  const candidates = Array.isArray(urls) && urls.length ? urls : [url];
  let response = null;
  let selectedUrl = "";
  const failures = [];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const attempt = await fetch(candidate, { cache: "no-store" });
      if (attempt.ok) {
        response = attempt;
        selectedUrl = candidate;
        break;
      }
      failures.push(candidate + " (" + attempt.status + ")");
    } catch (error) {
      failures.push(candidate + " (" + (error?.message || error) + ")");
    }
  }
  if (!response) throw new Error("data.csv yüklenemedi. Denenen yollar: " + failures.join(" · "));
  report(requestId, "Kaynak CSV: " + selectedUrl, 0, 0);
  checkCancelled();

  let headers = null;
  let store = null;
  let sourceCount = 0;
  let footballCount = 0;
  let firstDate = "";
  let lastDate = "";
  let footballIndexes = [];
  let dateIndex = -1;
  const footballRows = [];

  await parseCSVStream(response, rawRow => {
    checkCancelled();
    if (!headers) {
      headers = rawRow.map(value => String(value).replace(/^\uFEFF/, "").trim());
      store = createWorkerRowStore(headers);
      footballIndexes = footballColumns.map(name => headers.indexOf(name)).filter(index => index >= 0);
      dateIndex = headers.indexOf("Tarih");
      return;
    }
    if (rawRow.length !== headers.length) return;
    sourceCount++;
    // data.csv is the curated football-only source. Do not discard rows
    // because their market headers differ from the legacy allow-list.
    const row = store.add(rawRow);
    footballRows.push(row);
    footballCount++;
    const date = String(dateIndex >= 0 ? rawRow[dateIndex] : "").trim();
    if (date && (!firstDate || date < firstDate)) firstDate = date;
    if (date && (!lastDate || date > lastDate)) lastDate = date;
    if (sourceCount % 5000 === 0) report(requestId, "CSV satırları ayrıştırılıyor", sourceCount, 0, { footballCount });
  });

  checkCancelled();
  if (!headers?.length || !sourceCount || !store) {
    throw new Error("CSV dosyası boş veya başlık/kayıt satırları okunamadı.");
  }

  const cleanup = await cleanArchiveRowsAsync(footballRows, progress => {
    checkCancelled();
    report(requestId, progress.stage, progress.processed, progress.total, { footballCount });
  });
  checkCancelled();

  const rowIndexes = new Uint32Array(cleanup.rows.length);
  const missingOdds = new Array(cleanup.rows.length);
  for (let i = 0; i < cleanup.rows.length; i++) {
    rowIndexes[i] = cleanup.rows[i].__rowIndex;
    missingOdds[i] = String(cleanup.rows[i]._missing_odds ?? "");
    if (i > 0 && i % 10000 === 0) checkCancelled();
  }

  const sampleIndexes = {};
  for (const [key, rows] of Object.entries(cleanup.samples)) {
    const indexes = new Uint32Array(rows.length);
    for (let i = 0; i < rows.length; i++) indexes[i] = rows[i].__rowIndex;
    sampleIndexes[key] = indexes;
  }

  const transfer = store.blocks.map(block => block.buffer);
  transfer.push(rowIndexes.buffer);
  for (const indexes of Object.values(sampleIndexes)) transfer.push(indexes.buffer);

  const payload = {
    columns: headers,
    dictionaries: store.dictionaries,
    blocks: store.blocks,
    storeRowCount: store.rowCount,
    rowIndexes,
    missingOdds,
    sampleIndexes,
    report: cleanup.report,
    meta: {
      kaynakUrl: selectedUrl,
      algilananSutun: headers.length,
      taninanFutbolSutunu: footballIndexes.length,
      toplam: cleanup.rows.length,
      futbolDisiKayit: sourceCount - footballCount,
      kaynakToplam: sourceCount,
      gecerliSkor: cleanup.rows.length,
      ilkTarih: firstDate || "-",
      sonTarih: lastDate || "-",
      guncelleme: response.headers?.get("Last-Modified") || "",
      cleanup: cleanup.report
    }
  };

  checkCancelled();
  self.postMessage({ type: "complete", requestId, payload }, transfer);
}

self.addEventListener("message", event => {
  const message = event.data || {};
  if (message.type === "cancel") {
    if (message.requestId === activeRequestId) cancelled = true;
    return;
  }
  if (message.type !== "start") return;
  runLoad(message).catch(error => {
    self.postMessage({
      type: "error",
      requestId: message.requestId,
      name: error?.name || "Error",
      message: error?.message || String(error)
    });
  });
});
