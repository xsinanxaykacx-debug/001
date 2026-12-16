import { showProgress, updateProgress, hideProgress, setProgressCancelHandler } from "../ui/progress.js?v=20261211-2";
import { buildIndexes } from "./indexes.js";
import { parseCSVStream } from "./csv-parser.js?v=20261216-delimiter-auto2";
import { cleanArchiveRowsAsync, buildBacktestSamples } from "./archive-cleanup.js?v=20261216-ms-score";
import { createArchiveDatabase, restoreArchiveDatabaseCache, readArchiveRows } from "./sqlite.js?v=20261216-data-csv-cache";

const CSV_URL = "data.csv";

export let CSV_ROWS = null;
export let CSV_COLS = null;
export let CSV_META = null;

window.CSV_ROWS = null;
window.CSV_COLS = null;
window.CSV_META = null;

let csvRowPrototype = null;
let csvRowStore = null;
const CSV_ROW_BLOCK_SIZE = 8192;

function createCSVRowStore(columns) {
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
        const block = store.blocks[Math.floor(rowIndex / CSV_ROW_BLOCK_SIZE)];
        const offset = (rowIndex % CSV_ROW_BLOCK_SIZE) * columns.length + columnIndex;
        return store.dictionaries[columnIndex][block[offset]] || "";
      },
      set(value) {
        const text = String(value ?? "");
        const dictionary = store.dictionaries[columnIndex];
        const lookup = store.lookups[columnIndex] || (store.lookups[columnIndex] = new Map(dictionary.map((value, index) => [value, index])));
        let code = text ? lookup.get(text) : 0;
        if (text && code === undefined) {
          code = dictionary.length;
          dictionary.push(text);
          lookup.set(text, code);
        }
        const rowIndex = this.__rowIndex;
        const block = store.blocks[Math.floor(rowIndex / CSV_ROW_BLOCK_SIZE)];
        block[(rowIndex % CSV_ROW_BLOCK_SIZE) * columns.length + columnIndex] = code;
      }
    });
  });
  store.prototype = prototype;
  store.add = values => {
    const rowIndex = store.rowCount++;
    const blockIndex = Math.floor(rowIndex / CSV_ROW_BLOCK_SIZE);
    if (!store.blocks[blockIndex]) store.blocks[blockIndex] = new Uint32Array(CSV_ROW_BLOCK_SIZE * columns.length);
    const block = store.blocks[blockIndex];
    const offset = (rowIndex % CSV_ROW_BLOCK_SIZE) * columns.length;
    for (let columnIndex = 0; columnIndex < columns.length; columnIndex++) {
      const value = Array.isArray(values) ? values[columnIndex] : values?.[columns[columnIndex]];
      if (value === undefined || value === null || value === "") continue;
      const text = String(value);
      const dictionary = store.dictionaries[columnIndex];
      const lookup = store.lookups[columnIndex] || (store.lookups[columnIndex] = new Map(dictionary.map((value, index) => [value, index])));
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

async function restoreWorkerRowStore(payload, onProgress) {
  const store = createCSVRowStore(payload.columns);
  store.dictionaries = payload.dictionaries;
  store.lookups = payload.dictionaries.map(() => null);
  store.blocks = payload.blocks;
  store.rowCount = payload.storeRowCount;

  const rows = new Array(payload.rowIndexes.length);
  const rowsByIndex = new Map();
  for (let index = 0; index < payload.rowIndexes.length; index++) {
    const row = Object.create(store.prototype);
    const rowIndex = payload.rowIndexes[index];
    Object.defineProperty(row, "__rowIndex", { value: rowIndex, enumerable: false });
    Object.defineProperty(row, "_missing_odds", {
      value: String(payload.missingOdds[index] ?? ""),
      enumerable: true,
      configurable: true,
      writable: true
    });
    rows[index] = row;
    rowsByIndex.set(rowIndex, row);
    if ((index + 1) % 5000 === 0) {
      if ((index + 1) % 20000 === 0) onProgress?.("Satır nesneleri bağlanıyor", index + 1, payload.rowIndexes.length);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  const samples = {};
  const entries = Object.entries(payload.sampleIndexes || {});
  let sampleProcessed = 0;
  const sampleTotal = entries.reduce((sum, [, indexes]) => sum + indexes.length, 0);
  for (const [key, indexes] of entries) {
    const sample = new Array(indexes.length);
    for (let index = 0; index < indexes.length; index++) {
      sample[index] = rowsByIndex.get(indexes[index]);
      sampleProcessed++;
      if (sampleProcessed % 50000 === 0) {
        onProgress?.("Backtest örnekleri bağlanıyor", sampleProcessed, sampleTotal);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    samples[key] = sample.filter(Boolean);
  }
  onProgress?.("Worker verisi ana iş parçacığına bağlandı", sampleTotal, sampleTotal);
  return { store, rows, samples };
}

let activeCsvWorker = null;
let activeCsvRequestId = 0;
let nextCsvRequestId = 0;
let csvLoadInProgress = false;

export function cancelCSVLoad() {
  if (!activeCsvWorker) return false;
  activeCsvWorker.postMessage({ type: "cancel", requestId: activeCsvRequestId });
  return true;
}

function loadCSVWithWorker(onProgress) {
  if (typeof Worker === "undefined") return Promise.resolve(null);
  const requestId = ++nextCsvRequestId;
  let worker;
  try {
    worker = new Worker(new URL("./csv-load.worker.js?v=20261216-delimiter-auto2", import.meta.url), { type: "module" });
  } catch (error) {
    return Promise.reject(error);
  }

  activeCsvWorker = worker;
  activeCsvRequestId = requestId;
  setProgressCancelHandler(cancelCSVLoad);

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      if (activeCsvWorker === worker) {
        activeCsvWorker = null;
        activeCsvRequestId = 0;
        setProgressCancelHandler(null);
      }
      callback(value);
    };

    worker.onmessage = event => {
      const message = event.data || {};
      if (message.requestId !== requestId || activeCsvWorker !== worker) return;
      if (message.type === "progress") {
        onProgress?.(message);
        return;
      }
      if (message.type === "complete") {
        finish(resolve, message.payload);
        return;
      }
      if (message.type === "error") {
        const error = new Error(message.message || "CSV Worker işlemi başarısız.");
        error.name = message.name || "Error";
        finish(reject, error);
      }
    };
    worker.onerror = event => {
      finish(reject, new Error(event.message || "CSV Worker beklenmeyen bir hatayla durdu."));
    };

    try {
      worker.postMessage({
        type: "start",
        requestId,
        urls: [new URL("../data.csv", document.baseURI).href, new URL(CSV_URL, document.baseURI).href],
        footballColumns: FUTBOL_TANIMA_SUTUNLARI
      });
    } catch (error) {
      finish(reject, error);
    }
  });
}

export function setCSVRows(rows, existingStore = null) {
  if (rows === null || rows === undefined) {
    CSV_ROWS = null;
    csvRowStore = null;
    csvRowPrototype = null;
    window.CSV_ROWS = null;
    return;
  }
  if (existingStore) {
    csvRowStore = existingStore;
    csvRowPrototype = existingStore.prototype;
    CSV_ROWS = rows;
  } else if (Array.isArray(rows) && CSV_COLS?.length) {
    const store = createCSVRowStore(CSV_COLS);
    CSV_ROWS = rows.map(row => {
      const compact = store.add(row);
      if (Object.prototype.hasOwnProperty.call(row || {}, "_missing_odds")) {
        Object.defineProperty(compact, "_missing_odds", {
          value: String(row._missing_odds ?? ""),
          enumerable: true,
          configurable: true,
          writable: true
        });
      }
      return compact;
    });
    csvRowStore = store;
    csvRowPrototype = store.prototype;
  } else {
    CSV_ROWS = rows;
  }
  window.CSV_ROWS = CSV_ROWS;
}
async function setCSVRowsAsync(rows, onProgress) {
  if (rows === null || rows === undefined) { setCSVRows(null); return; }
  if (!Array.isArray(rows) || !CSV_COLS?.length) { setCSVRows(rows); return; }
  const store = createCSVRowStore(CSV_COLS);
  const compactRows = [];
  let sliceStarted = performance.now();
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const compact = store.add(row);
    if (Object.prototype.hasOwnProperty.call(row || {}, "_missing_odds")) {
      Object.defineProperty(compact, "_missing_odds", {
        value: String(row._missing_odds ?? ""), enumerable: true, configurable: true, writable: true
      });
    }
    compactRows.push(compact);
    if (performance.now() - sliceStarted >= 20) {
      onProgress?.(index + 1, rows.length);
      await new Promise(resolve => setTimeout(resolve, 0));
      sliceStarted = performance.now();
    }
  }
  csvRowStore = store;
  csvRowPrototype = store.prototype;
  CSV_ROWS = compactRows;
  window.CSV_ROWS = CSV_ROWS;
  onProgress?.(rows.length, rows.length);
}

export function setCSVCols(cols) {
  CSV_COLS = cols;
  window.CSV_COLS = cols;
}
export function setCSVMeta(meta) { CSV_META = meta; window.CSV_META = meta; }

const CSV_KUTU_MAP = new Map()

const FUTBOL_TANIMA_SUTUNLARI = [
  "Maç Sonucu | 1",
  "Karşılıklı Gol | Var",
  "Toplam Gol Aralığı | 0-1 Gol",
  "İlk Gol | 1",
  "1. Yarı Sonucu | 1",
  "Maç Sonucu ve (2,5) Alt/Üst | 1 ve Alt",
  "(7,5) Korner Alt/Üst | Alt",
  "(1,5) Kart Alt/Üst | Alt"
]

function futbolMacimiMi(row) {
  return FUTBOL_TANIMA_SUTUNLARI.some(baslik =>
    String(row[baslik] ?? "").trim() !== ""
  );
}

function satirSutunDegeriAl(row, anahtar) {
  if (row && row[anahtar] !== undefined) return row[anahtar];
  const hedef = window.EXOR.score.trLower(anahtar);
  if (row) {
    const keys = row.__exorCompact ? (CSV_COLS || []) : Object.keys(row);
    for (const k of keys) {
      if (window.EXOR.score.trLower(k) === hedef) return row[k];
    }
  }
  return "";
}

function aktifCsvKutulariniAl() {
  const aktifler = [];
  for (const [inputId, baslik] of CSV_KUTU_MAP.entries()) {
    const el = document.getElementById(inputId);
    if (!el) continue;
    const raw = el.value.trim().replace(",", ".");
    if (raw !== "") {
      aktifler.push({
        baslik,
        deger: window.EXOR.score.trLower(raw),
        sayi: parseFloat(raw)
      });
    }
  }
  return aktifler;
}

function parseArchiveDate(value) {
  const raw = String(value ?? "").trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw);
  let year, month, day;
  if (match) {
    year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
  } else {
    match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
    if (!match) return null;
    day = Number(match[1]); month = Number(match[2]); year = Number(match[3]);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date : null;
}

export function getArchiveDateRange(rows) {
  let first = null, last = null;
  for (const row of Array.isArray(rows) ? rows : []) {
    const date = parseArchiveDate(row?.["Tarih"]);
    if (!date) continue;
    if (!first || date < first) first = date;
    if (!last || date > last) last = date;
  }
  const format = date => date
    ? [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, "0"), String(date.getUTCDate()).padStart(2, "0")].join("-")
    : "-";
  return { first: format(first), last: format(last) };
}

function veriKapsaminiGoster() {
  const el = document.getElementById("veriKapsami");
  if (!el || !CSV_META) return;
  const rawGuncelleme = String(CSV_META.guncelleme ?? "").trim();
  const parsedGuncelleme = rawGuncelleme ? new Date(rawGuncelleme) : null;
  const guncelleme = parsedGuncelleme && Number.isFinite(parsedGuncelleme.getTime())
    ? parsedGuncelleme.toLocaleString("tr-TR")
    : /sqlite/i.test(rawGuncelleme) ? "Yerel SQLite önbelleği" : "Sunucu tarihi paylaşmadı";
  const futbolDisiBilgi = CSV_META.futbolDisiKayit ? ` · ${CSV_META.futbolDisiKayit.toLocaleString("tr-TR")} futbol dışı kayıt atlandı` : "";
  el.textContent = `Veri kapsamı: ${CSV_META.toplam.toLocaleString("tr-TR")} futbol maçı · ${CSV_META.gecerliSkor.toLocaleString("tr-TR")} geçerli skor · ${CSV_META.ilkTarih} – ${CSV_META.sonTarih}${futbolDisiBilgi} · Dosya güncellemesi: ${guncelleme}`;
  el.style.display = "block";
}

async function persistCleanedArchiveCache(onProgress) {
  if (!Array.isArray(CSV_ROWS) || !CSV_ROWS.length || !Array.isArray(CSV_COLS) || !CSV_COLS.length) return null;
  const rowStore = csvRowStore;
  if (!rowStore?.blocks?.length) {
    console.warn("[EXOR] Temizlenmiş arşiv SQLite önbelleğine yazılamadı: kompakt satır deposu bulunamadı.");
    return null;
  }
  try {
    const meta = await createArchiveDatabase(
      CSV_ROWS,
      CSV_COLS,
      (done, total) => onProgress?.(done, total),
      CSV_META,
      { rowStore }
    );
    console.info("[EXOR] Temizlenmiş arşiv kalıcı önbelleğe yazıldı", {
      rows: meta.rowCount,
      columns: meta.columnCount,
      cachePersisted: meta.cachePersisted,
      exportedBytes: meta.exportedBytes || 0
    });
    return meta;
  } catch (error) {
    console.warn("[EXOR] Temizlenmiş arşiv önbelleğe kaydedilemedi; bu oturum CSV verisiyle devam edecek:", error);
    return null;
  }
}

async function csvYukle({ cacheOnly = false } = {}) {
  if (CSV_ROWS || csvLoadInProgress) return;
  csvLoadInProgress = true;
  showProgress("Arşiv kontrol ediliyor...", 100);
  try {
    try {
      const cached = await restoreArchiveDatabaseCache();
      if (cached) {
        const sqliteStatus = document.getElementById("archiveSqliteStatus");
        if (sqliteStatus) sqliteStatus.textContent = "Kayıtlı SQLite açılıyor · " + Number(cached.rowCount || 0).toLocaleString("tr-TR") + " maç.";
        await updateProgress(35, 100, "Kayıtlı SQLite açılıyor...");
        let restoredStore = null;
        const restoredRows = [];
        const restored = await readArchiveRows(
          columns => { setCSVCols(columns); restoredStore = createCSVRowStore(columns); },
          values => restoredRows.push(restoredStore.add(values)),
          async (done, total) => {
            await updateProgress(35 + Math.round(done / Math.max(1, total) * 25), 100, "SQLite satırları belleğe aktarılıyor · " + done.toLocaleString("tr-TR") + " / " + total.toLocaleString("tr-TR"));
          }
        );
        const restoredColumns = restored.columns;
        if (!restoredRows.length || !restoredColumns.length) throw new Error("Kayıtlı SQLite arşivi boş.");
        window.filtreMatrisiniKur(CSV_COLS);
        setCSVRows(restoredRows, restoredStore);
        const savedMeta = cached.archiveMeta || {};
        const dateRange = getArchiveDateRange(CSV_ROWS);
        setCSVMeta({
          ...savedMeta,
          toplam: CSV_ROWS.length,
          kaynakToplam: CSV_ROWS.length,
          futbolDisiKayit: savedMeta.futbolDisiKayit || 0,
          gecerliSkor: savedMeta.gecerliSkor || CSV_ROWS.length,
          ilkTarih: savedMeta.ilkTarih && savedMeta.ilkTarih !== "-" ? savedMeta.ilkTarih : dateRange.first,
          sonTarih: savedMeta.sonTarih && savedMeta.sonTarih !== "-" ? savedMeta.sonTarih : dateRange.last,
          guncelleme: savedMeta.guncelleme || "Yerel SQLite önbelleği"
        });
        window.exorArchiveCleanupReport = savedMeta.cleanup || null;
        window.exorBacktestSamples = buildBacktestSamples(CSV_ROWS);
        await updateProgress(70, 100, "Arama indeksleri hazırlanıyor...");
        buildIndexes(CSV_ROWS, CSV_COLS);
        veriKapsaminiGoster();
        if (sqliteStatus) sqliteStatus.textContent = "SQLite hazır · " + CSV_ROWS.length.toLocaleString("tr-TR") + " maç · " + CSV_COLS.length + " kolon · Kayıtlı veritabanından geri yüklendi.";
        await updateProgress(100, 100, "Kayıtlı arşiv hazır");
        return;
      }
    } catch (cacheError) {
      console.warn("[EXOR] Kayıtlı SQLite açılamadı; CSV kaynağı kullanılacak:", cacheError);
      if (cacheOnly) throw cacheError;
    }
    if (cacheOnly) return;

    try {
      const workerPayload = await loadCSVWithWorker(message => {
        if (message.stage === "CSV satırları ayrıştırılıyor") {
          updateProgress(15, 100, message.stage + " · " + Number(message.processed || 0).toLocaleString("tr-TR") + " satır");
          return;
        }
        const ranges = {
          "Tekrarlar temizleniyor": [65, 67],
          "Skorlar doğrulanıyor": [67, 68],
          "Eksik oranlar işaretleniyor": [68, 70],
          "Backtest örnekleri hazırlanıyor": [70, 72]
        };
        const range = ranges[message.stage];
        if (!range) return;
        const fraction = Math.max(0, Math.min(1, message.total ? message.processed / message.total : 0));
        const percent = range[0] + Math.round(fraction * (range[1] - range[0]));
        updateProgress(percent, 100, message.stage + " · " + Number(message.processed || 0).toLocaleString("tr-TR") + " / " + Number(message.total || 0).toLocaleString("tr-TR"));
      });

      if (workerPayload) {
        const restoreStartedAt = performance.now();
        const restored = await restoreWorkerRowStore(workerPayload, (stage, done, total) => {
          const isRows = stage === "Satır nesneleri bağlanıyor";
          const percent = isRows
            ? 72 + Math.round(done / Math.max(1, total) * 3)
            : 75 + Math.round(done / Math.max(1, total) * 3);
          updateProgress(percent, 100, stage + " · " + done.toLocaleString("tr-TR") + " / " + total.toLocaleString("tr-TR"));
        });
        console.info("[EXOR perf] Worker verisi ana iş parçacığına bağlandı", {
          rows: restored.rows.length,
          durationMs: Number((performance.now() - restoreStartedAt).toFixed(2))
        });
        setCSVCols(workerPayload.columns);
        window.filtreMatrisiniKur(CSV_COLS);
        setCSVRows(restored.rows, restored.store);
        window.exorArchiveCleanupReport = workerPayload.report;
        window.exorBacktestSamples = restored.samples;
        await updateProgress(80, 100, "Arama indeksleri oluşturuluyor...");
        buildIndexes(CSV_ROWS, CSV_COLS);
        setCSVMeta(workerPayload.meta);
        veriKapsaminiGoster();
        await updateProgress(82, 100, "Temizlenmiş arşiv kalıcı önbelleğe kaydediliyor...");
        const cacheMeta = await persistCleanedArchiveCache((done, total) => {
          const percent = 82 + Math.round(done / Math.max(1, total) * 16);
          updateProgress(percent, 100, "SQLite önbelleği hazırlanıyor · " + done.toLocaleString("tr-TR") + " / " + total.toLocaleString("tr-TR"));
        });
        const sqliteStatus = document.getElementById("archiveSqliteStatus");
        if (sqliteStatus) sqliteStatus.textContent = cacheMeta?.cachePersisted
          ? "Temizlenmiş SQLite önbelleği hazır · " + cacheMeta.rowCount.toLocaleString("tr-TR") + " maç. Sonraki açılışta tekrar temizleme yapılmayacak."
          : "CSV arşivi hazır; kalıcı SQLite önbelleği bu oturumda kaydedilemedi.";
        await updateProgress(100, 100, cacheMeta?.cachePersisted ? "Arşiv temizlendi ve önbelleğe kaydedildi" : "CSV Worker ile hazırlandı");
        return;
      }
    } catch (workerError) {
      if (workerError?.name === "AbortError") throw workerError;
      console.warn("[EXOR] CSV Worker kullanılamadı; ana iş parçacığı fallback devreye alınıyor:", workerError);
      setProgressCancelHandler(null);
    }

    await updateProgress(5, 100, "CSV kaynağı yükleniyor...");
    const res = await fetch(CSV_URL);
    if (!res.ok) throw new Error("CSV yüklenemedi: " + CSV_URL + " (" + res.status + ")");
    await updateProgress(10, 100, "Dosya indiriliyor ve satırlar işleniyor...");
    const footballRows = [];
    let headers = null;
    let sourceCount = 0;
    let firstDate = "";
    let lastDate = "";
    let validScores = 0;
    let store = null;
    let footballIndexes = [];
    let dateIndex = -1;
    let scoreIndex = -1;
    await parseCSVStream(res, rawRow => {
      if (!headers) {
        headers = rawRow.map(value => String(value).replace(/^\uFEFF/, "").trim());
        setCSVCols(headers);
        store = createCSVRowStore(headers);
        footballIndexes = FUTBOL_TANIMA_SUTUNLARI.map(name => headers.indexOf(name)).filter(index => index >= 0);
        dateIndex = headers.indexOf("Tarih");
        scoreIndex = headers.indexOf("Ms Skor");
        if (scoreIndex < 0) scoreIndex = headers.indexOf("MS Skor");
        if (scoreIndex < 0) scoreIndex = headers.indexOf("Skor");
        window.filtreMatrisiniKur(CSV_COLS);
        return;
      }
      if (rawRow.length !== headers.length) return;
      sourceCount++;
      if (!footballIndexes.some(index => String(rawRow[index] ?? "").trim() !== "")) return;
      const record = store.add(rawRow);


      footballRows.push(record);
      const date = String(dateIndex >= 0 ? rawRow[dateIndex] : "").trim();
      if (date && (!firstDate || date < firstDate)) firstDate = date;
      if (date && (!lastDate || date > lastDate)) lastDate = date;
      const score = String(scoreIndex >= 0 ? rawRow[scoreIndex] : "").trim().match(/^(\d+)\s*[-\u2013\u2014:]\s*(\d+)$/);
      if (score && window.EXOR.score.gecerliGolSkoruMu(Number(score[1]), Number(score[2]))) validScores++;
    });
    if (!headers?.length || !sourceCount) throw new Error("CSV dosyası boş veya başlık/kayıt satırları okunamadı.");
    const cleanupStartedAt = performance.now();
    await updateProgress(65, 100, "Tekrarlar ve geçersiz skorlar temizleniyor...");
    const cleanup = await cleanArchiveRowsAsync(footballRows, progress => {
      const elapsed = ((performance.now() - cleanupStartedAt) / 1000).toFixed(1);
      const fraction = Math.max(0, Math.min(1, progress.total ? progress.processed / progress.total : 0));
      const ranges = {
        "Tekrarlar temizleniyor": [65, 67],
        "Skorlar doğrulanıyor": [67, 68],
        "Eksik oranlar işaretleniyor": [68, 70],
        "Backtest örnekleri hazırlanıyor": [70, 72]
      };
      const range = ranges[progress.stage] || [65, 72];
      const percent = range[0] + Math.round(fraction * (range[1] - range[0]));
      updateProgress(percent, 100, progress.stage + " · " + progress.processed.toLocaleString("tr-TR") + " / " + progress.total.toLocaleString("tr-TR") + " · " + elapsed + " sn");
    });
    await updateProgress(72, 100, "Temizlenmiş kompakt satırlar etkinleştiriliyor...");
    setCSVRows(cleanup.rows, store);
    window.exorArchiveCleanupReport = cleanup.report;
    window.exorBacktestSamples = cleanup.samples;
    await updateProgress(80, 100, "Arama indeksleri oluşturuluyor...");
    buildIndexes(CSV_ROWS, CSV_COLS);
    setCSVMeta({
      toplam: CSV_ROWS.length,
      futbolDisiKayit: sourceCount - footballRows.length,
      kaynakToplam: sourceCount,
      gecerliSkor: CSV_ROWS.length,
      ilkTarih: firstDate || "-",
      sonTarih: lastDate || "-",
      guncelleme: res.headers?.get("Last-Modified") || "",
      cleanup: cleanup.report
    });
    veriKapsaminiGoster();
    await updateProgress(82, 100, "Temizlenmiş arşiv kalıcı önbelleğe kaydediliyor...");
    const cacheMeta = await persistCleanedArchiveCache((done, total) => {
      const percent = 82 + Math.round(done / Math.max(1, total) * 16);
      updateProgress(percent, 100, "SQLite önbelleği hazırlanıyor · " + done.toLocaleString("tr-TR") + " / " + total.toLocaleString("tr-TR"));
    });
    const sqliteStatus = document.getElementById("archiveSqliteStatus");
    if (sqliteStatus) sqliteStatus.textContent = cacheMeta?.cachePersisted
      ? "Temizlenmiş SQLite önbelleği hazır · " + cacheMeta.rowCount.toLocaleString("tr-TR") + " maç. Sonraki açılışta tekrar temizleme yapılmayacak."
      : "CSV arşivi hazır; kalıcı SQLite önbelleği bu oturumda kaydedilemedi.";
    await updateProgress(100, 100, cacheMeta?.cachePersisted ? "Arşiv temizlendi ve önbelleğe kaydedildi" : "CSV hazırlandı");
  } finally {
    setProgressCancelHandler(null);
    csvLoadInProgress = false;
    hideProgress();
  }
}
export { csvYukle, futbolMacimiMi, veriKapsaminiGoster, satirSutunDegeriAl, aktifCsvKutulariniAl, CSV_KUTU_MAP, FUTBOL_TANIMA_SUTUNLARI };
export const getCSVRows = () => CSV_ROWS;
export const getCSVRowStore = () => csvRowStore;
export const getCSVCols = () => CSV_COLS;
export const getCSVMeta = () => CSV_META;
window.CSV_KUTU_MAP = CSV_KUTU_MAP;
window.FUTBOL_TANIMA_SUTUNLARI = FUTBOL_TANIMA_SUTUNLARI;
