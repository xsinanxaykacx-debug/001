importScripts("https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/sql-wasm.js");

const BATCH_SIZE = 1000;
const YIELD_INTERVAL = 5000;
const INDEX_COLUMNS = ["Tarih", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor"];
const ODDS_GROUPS = [
  ["Maç Sonucu | 1", "Maç Sonucu | X", "Maç Sonucu | 2"],
  ["2,5 Alt/Üst | Alt", "2,5 Alt/Üst | Üst"],
  ["Karşılıklı Gol | Var", "Karşılıklı Gol | Yok"]
];
const MISSING_ODDS_INDEX = "idx_archive_missing_odds";

let activeRequestId = null;
let database = null;
let insertStatement = null;
let columns = [];
let dictionaries = [];
let totalRows = 0;
let processedRows = 0;
let cancelled = false;
let busy = false;

function sqlIdentifier(value) {
  return '"' + String(value).replace(/"/g, '""') + '"';
}

function missingOddsExpression(sourceColumns) {
  const available = new Set(sourceColumns || []);
  const conditions = ODDS_GROUPS.flat().filter(column => available.has(column)).map(column => {
    const quoted = sqlIdentifier(column);
    return "(" + quoted + " IS NULL OR TRIM(" + quoted + ") = '' OR CAST(REPLACE(TRIM(" + quoted + "), ',', '.') AS REAL) <= 1)";
  });
  return conditions.length ? "CASE WHEN (" + conditions.join(" OR ") + ") THEN 1 ELSE 0 END" : "0";
}

function closeDatabase() {
  try { insertStatement?.free(); } catch (_) {}
  insertStatement = null;
  try { database?.close(); } catch (_) {}
  database = null;
}

function sendError(error) {
  closeDatabase();
  const name = error?.name || "Error";
  self.postMessage({
    type: name === "AbortError" ? "cancelled" : "error",
    requestId: activeRequestId,
    name,
    message: error?.message || String(error)
  });
}

function abortError() {
  const error = new Error("SQLite oluşturma işlemi iptal edildi.");
  error.name = "AbortError";
  return error;
}

async function initialize(message) {
  activeRequestId = message.requestId;
  cancelled = false;
  columns = message.columns;
  dictionaries = (message.dictionaryLengths || []).map(length => new Array(Number(length) || 0));
  totalRows = Number(message.totalRows) || 0;
  processedRows = 0;

  try {
    if (typeof self.initSqlJs !== "function") throw new Error("sql.js Worker ortamında yüklenemedi.");
    const SQL = await self.initSqlJs({
      locateFile: file => "https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/" + file
    });
    if (cancelled) throw abortError();

    database = new SQL.Database();
    const definitions = columns.map(column => sqlIdentifier(column) + " TEXT").join(",");
    database.run("CREATE TABLE archive (" + definitions + ")");
    insertStatement = database.prepare("INSERT INTO archive VALUES (" + columns.map(() => "?").join(",") + ")");
    database.run("BEGIN TRANSACTION");
    self.postMessage({ type: "ready", requestId: activeRequestId, batchSize: BATCH_SIZE, yieldInterval: YIELD_INTERVAL });
  } catch (error) {
    sendError(error);
  }
}

function insertBatch(message) {
  if (message.requestId !== activeRequestId) return;
  if (cancelled) { sendError(abortError()); return; }
  if (!database || !insertStatement || dictionaries.some(dictionary => !Array.isArray(dictionary))) { sendError(new Error("SQLite Worker henüz hazır değil veya sözlükler eksik.")); return; }

  busy = true;
  try {
    const codes = message.codes;
    const rowCount = Number(message.rowCount) || 0;
    const columnCount = columns.length;
    for (let row = 0; row < rowCount; row++) {
      const base = row * columnCount;
      const values = new Array(columnCount);
      for (let column = 0; column < columnCount; column++) {
        values[column] = dictionaries[column][codes[base + column]] ?? "";
      }
      insertStatement.run(values);
    }
    processedRows += rowCount;
    busy = false;

    if (cancelled) { sendError(abortError()); return; }
    if (processedRows % YIELD_INTERVAL === 0 || processedRows === totalRows) {
      self.postMessage({
        type: "progress",
        requestId: activeRequestId,
        processed: processedRows,
        total: totalRows,
        batchSize: BATCH_SIZE,
        yieldInterval: YIELD_INTERVAL
      });
    }
    self.postMessage({ type: "batchAck", requestId: activeRequestId, processed: processedRows });
  } catch (error) {
    busy = false;
    sendError(error);
  }
}

function finishBuild(message) {
  if (message.requestId !== activeRequestId) return;
  if (cancelled) { sendError(abortError()); return; }
  if (!database || !insertStatement) { sendError(new Error("SQLite Worker veritabanı hazır değil.")); return; }

  try {
    if (processedRows !== totalRows) {
      throw new Error("SQLite aktarımı eksik: beklenen " + totalRows + ", aktarılan " + processedRows);
    }
    insertStatement.free();
    insertStatement = null;
    database.run("COMMIT");

    const indexes = INDEX_COLUMNS.filter(column => columns.includes(column));
    for (const column of indexes) {
      database.run("CREATE INDEX " + sqlIdentifier("idx_archive_" + column) + " ON archive (" + sqlIdentifier(column) + ")");
    }
    for (const [column, indexName] of [["Skor", "idx_archive_score_trim"], ["İY Skor", "idx_archive_half_score_trim"]]) {
      if (columns.includes(column)) database.run("CREATE INDEX " + sqlIdentifier(indexName) + " ON archive (TRIM(COALESCE(" + sqlIdentifier(column) + ", '')))");
    }
    const missingExpression = missingOddsExpression(columns);
    if (missingExpression !== "0") {
      database.run("CREATE INDEX " + sqlIdentifier(MISSING_ODDS_INDEX) + " ON archive ((" + missingExpression + "))");
    }

    const check = database.exec("SELECT COUNT(*) AS count FROM archive");
    const rowCount = Number(check?.[0]?.values?.[0]?.[0] || 0);
    if (rowCount !== totalRows) throw new Error("SQLite satır doğrulaması başarısız: CSV " + totalRows + ", SQLite " + rowCount);

    const bytes = database.export();
    const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    closeDatabase();
    self.postMessage({
      type: "complete",
      requestId: activeRequestId,
      rowCount,
      columnCount: columns.length,
      indexes,
      buffer
    }, [buffer]);
  } catch (error) {
    sendError(error);
  }
}

self.addEventListener("message", event => {
  const message = event.data || {};
  if (message.type === "start") {
    if (activeRequestId !== null) {
      sendError(new Error("SQLite Worker başka bir işlem yürütüyor."));
      return;
    }
    initialize(message);
    return;
  }
  if (message.requestId !== activeRequestId) return;
  if (message.type === "cancel") {
    cancelled = true;
    if (!busy) sendError(abortError());
    return;
  }
  if (message.type === "dictChunk") {
    const columnStart = Number(message.columnStart) || 0;
    const startIndex = Number(message.startIndex) || 0;
    const values = message.values || [];
    let count = 0;
    for (let columnOffset = 0; columnOffset < values.length; columnOffset++) {
      const dictionary = dictionaries[columnStart + columnOffset];
      const chunk = values[columnOffset] || [];
      for (let index = 0; index < chunk.length; index++) {
        dictionary[startIndex + index] = chunk[index];
        count++;
      }
    }
    self.postMessage({ type: "dictAck", requestId: activeRequestId, columnStart, startIndex, count });
    return;
  }
  if (message.type === "batch") {
    insertBatch(message);
    return;
  }
  if (message.type === "finish") finishBuild(message);
});
