let database = null;
let sqlModulePromise = null;
let databaseMeta = null;
const BATCH_SIZE = 1000;
const YIELD_INTERVAL = 5000;
const archiveCountCache = new Map();
const archiveSortTables = new Map();
const archiveScoreFilterIndexes = new Set();
let archiveColumnSet = null;
let activeArchiveBuildController = null;
let activeArchiveWorker = null;
let activeArchiveWorkerRequestId = 0;
let nextArchiveWorkerRequestId = 0;
export function cancelArchiveDatabaseCreation() {
  if (!activeArchiveBuildController) return false;
  activeArchiveBuildController.abort();
  try { activeArchiveWorker?.postMessage({ type: "cancel", requestId: activeArchiveWorkerRequestId }); } catch (_) {}
  return true;
}
function resetArchiveQueryCaches() { archiveCountCache.clear(); archiveSortTables.clear(); archiveScoreFilterIndexes.clear(); archiveColumnSet = null; }
const ARCHIVE_ODDS_GROUPS = [
  ["Maç Sonucu | 1", "Maç Sonucu | X", "Maç Sonucu | 2"],
  ["2,5 Alt/Üst | Alt", "2,5 Alt/Üst | Üst"],
  ["Karşılıklı Gol | Var", "Karşılıklı Gol | Yok"]
];
const MISSING_ODDS_INDEX = "idx_archive_missing_odds";

function missingOddsColumns(columns) {
  const available = new Set(columns || []);
  return ARCHIVE_ODDS_GROUPS.flat().filter(column => available.has(column));
}

function missingOddsExpression(columns) {
  const conditions = missingOddsColumns(columns).map(column => {
    const q = sqlIdentifier(column);
    return "(" + q + " IS NULL OR TRIM(" + q + ") = '' OR CAST(REPLACE(TRIM(" + q + "), ',', '.') AS REAL) <= 1)";
  });
  return conditions.length ? "CASE WHEN (" + conditions.join(" OR ") + ") THEN 1 ELSE 0 END" : "0";
}

function registerArchiveSqlFunctions(db) {
  if (typeof db?.create_function === "function") {
    db.create_function("EXOR_TR_LOWER", value => String(value ?? "").toLocaleLowerCase("tr-TR"));
  }
}
const CACHE_DB = "exor-sqlite-cache-data-csv";
const CACHE_STORE = "databases";
const CACHE_KEY = "archive";

function openArchiveCache() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) { reject(new Error("IndexedDB desteklenmiyor.")); return; }
    const request = indexedDB.open(CACHE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(CACHE_STORE)) request.result.createObjectStore(CACHE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("SQLite önbelleği açılamadı."));
  });
}
function runArchiveCacheWorker(type, payload = {}, transfer = []) {
  if (typeof Worker === "undefined") return Promise.reject(new Error("Web Worker desteklenmiyor."));
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL("./sqlite-cache.worker.js?v=20261216-data-csv-cache", import.meta.url));
    } catch (error) {
      reject(error);
      return;
    }
    const finish = (callback, value) => {
      try { worker.terminate(); } catch (_) {}
      callback(value);
    };
    worker.onmessage = event => {
      const message = event.data || {};
      if (message.type === "error") {
        const error = new Error(message.message || "SQLite cache Worker işlemi başarısız.");
        error.name = message.name || "Error";
        finish(reject, error);
      } else if (message.type === "saved" || message.type === "restored" || message.type === "empty") {
        finish(resolve, message);
      }
    };
    worker.onerror = event => finish(reject, new Error(event.message || "SQLite cache Worker beklenmeyen hatayla durdu."));
    try {
      worker.postMessage({ ...payload, type, requestId: 1 }, transfer);
    } catch (error) {
      finish(reject, error);
    }
  });
}

async function saveArchiveCache(meta, exportedBytes = null) {
  if (typeof indexedDB === "undefined") return false;
  const bytes = exportedBytes || database.export();
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (typeof Worker !== "undefined") {
    try {
      const saved = await runArchiveCacheWorker("save", { meta, buffer }, [buffer]);
      if (saved.integrity) { meta.integrity = saved.integrity; meta.exportedBytes = saved.integrity.byteLength; }
      return true;
    } catch (workerError) {
      console.warn("[EXOR] SQLite cache Worker yazımı başarısız; IndexedDB fallback deneniyor:", workerError);
    }
  }
  const cache = await openArchiveCache();
  try {
    const fallbackBytes = exportedBytes?.byteLength ? exportedBytes : database.export();
    const fallbackBuffer = fallbackBytes.byteOffset === 0 && fallbackBytes.byteLength === fallbackBytes.buffer.byteLength
      ? fallbackBytes.buffer
      : fallbackBytes.buffer.slice(fallbackBytes.byteOffset, fallbackBytes.byteOffset + fallbackBytes.byteLength);
    await new Promise((resolve, reject) => {
      const tx = cache.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).put({ bytes: fallbackBuffer, meta: { ...meta, exportedBytes: fallbackBuffer.byteLength } }, CACHE_KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("SQLite önbelleği yazılamadı."));
      tx.onabort = () => reject(tx.error || new Error("SQLite önbelleği kaydedilemedi."));
    });
    return true;
  } finally { cache.close(); }
}
function sqlIdentifier(value) {
  return '"' + String(value).replace(/"/g, '""') + '"';
}
function sqlValue(value) {
  return value == null ? null : String(value);
}
async function loadSqlJs() {
  if (typeof window.initSqlJs !== "function") throw new Error("sql.js yüklenemedi. CDN veya internet bağlantısını kontrol edin.");
  if (!sqlModulePromise) sqlModulePromise = window.initSqlJs({ locateFile: file => "https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/" + file });
  return sqlModulePromise;
}

const CSV_ROW_BLOCK_SIZE = 8192;

function archiveAbortError() {
  const error = new Error("SQLite oluşturma işlemi iptal edildi.");
  error.name = "AbortError";
  return error;
}

async function createArchiveDatabaseWithWorker(rows, columns, onProgress, archiveMeta, options) {
  const started = performance.now();
  const signal = options?.signal;
  const rowStore = options?.rowStore;
  if (!rowStore?.blocks?.length || !Array.isArray(rowStore.dictionaries) || rows.some(row => !Number.isInteger(row?.__rowIndex))) {
    throw new Error("SQLite Worker için kompakt CSV satır deposu gerekli.");
  }
  if (activeArchiveBuildController) throw new Error("Başka bir SQLite hazırlama işlemi zaten devam ediyor.");

  const controller = new AbortController();
  activeArchiveBuildController = controller;
  const requestId = ++nextArchiveWorkerRequestId;
  let worker = null;
  let batchResolve = null;
  let batchReject = null;
  let dictionaryResolve = null;
  let dictionaryReject = null;
  let readyResolve = null;
  let readyReject = null;
  let completeResolve = null;
  let completeReject = null;

  const readyPromise = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const completePromise = new Promise((resolve, reject) => { completeResolve = resolve; completeReject = reject; });
  completePromise.catch(() => {});

  const abortFromSignal = () => {
    controller.abort();
    try { activeArchiveWorker?.postMessage({ type: "cancel", requestId }); } catch (_) {}
  };
  signal?.addEventListener?.("abort", abortFromSignal, { once: true });
  if (signal?.aborted) controller.abort();

  const rejectAll = error => {
    readyReject?.(error);
    batchReject?.(error);
    dictionaryReject?.(error);
    completeReject?.(error);
    readyResolve = null;
    batchResolve = null;
    batchReject = null;
  };

  try {
    worker = new Worker(new URL("./sqlite-build.worker.js?v=20261211-4", import.meta.url));
    activeArchiveWorker = worker;
    activeArchiveWorkerRequestId = requestId;

    worker.onmessage = event => {
      const message = event.data || {};
      if (message.requestId !== requestId) return;
      if (message.type === "ready") {
        readyResolve?.(message);
        readyResolve = null;
        readyReject = null;
      } else if (message.type === "progress") {
        onProgress?.(message.processed, message.total);
      } else if (message.type === "dictAck") {
        dictionaryResolve?.(message);
        dictionaryResolve = null;
        dictionaryReject = null;
      } else if (message.type === "batchAck") {
        batchResolve?.(message);
        batchResolve = null;
        batchReject = null;
      } else if (message.type === "complete") {
        completeResolve(message);
      } else if (message.type === "error" || message.type === "cancelled") {
        const error = new Error(message.message || "SQLite Worker işlemi başarısız.");
        error.name = message.name || (message.type === "cancelled" ? "AbortError" : "Error");
        rejectAll(error);
      }
    };
    worker.onerror = event => rejectAll(new Error(event.message || "SQLite Worker beklenmeyen bir hatayla durdu."));

    worker.postMessage({
      type: "start",
      requestId,
      columns,
      dictionaryLengths: rowStore.dictionaries.map(dictionary => dictionary.length),
      totalRows: rows.length
    });
    if (controller.signal.aborted) worker.postMessage({ type: "cancel", requestId });
    await readyPromise;
    if (controller.signal.aborted) throw archiveAbortError();

    const dictionaryColumnBatch = 8;
    const dictionaryEntryChunk = 10000;
    for (let columnStart = 0; columnStart < rowStore.dictionaries.length; columnStart += dictionaryColumnBatch) {
      const group = rowStore.dictionaries.slice(columnStart, columnStart + dictionaryColumnBatch);
      const maxLength = Math.max(0, ...group.map(dictionary => dictionary.length));
      for (let startIndex = 0; startIndex < maxLength; startIndex += dictionaryEntryChunk) {
        if (controller.signal.aborted) throw archiveAbortError();
        const values = group.map(dictionary => dictionary.slice(startIndex, startIndex + dictionaryEntryChunk));
        const ackPromise = new Promise((resolve, reject) => {
          dictionaryResolve = resolve;
          dictionaryReject = reject;
        });
        worker.postMessage({ type: "dictChunk", requestId, columnStart, startIndex, values });
        await ackPromise;
      }
    }

    for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
      if (controller.signal.aborted) throw archiveAbortError();
      const count = Math.min(BATCH_SIZE, rows.length - offset);
      const codes = new Uint32Array(count * columns.length);
      for (let rowOffset = 0; rowOffset < count; rowOffset++) {
        const rowIndex = rows[offset + rowOffset].__rowIndex;
        const block = rowStore.blocks[Math.floor(rowIndex / CSV_ROW_BLOCK_SIZE)];
        if (!block) throw new Error("CSV kompakt blok bulunamadı: " + rowIndex);
        const sourceOffset = (rowIndex % CSV_ROW_BLOCK_SIZE) * columns.length;
        codes.set(block.subarray(sourceOffset, sourceOffset + columns.length), rowOffset * columns.length);
      }

      const ackPromise = new Promise((resolve, reject) => {
        batchResolve = resolve;
        batchReject = reject;
      });
      worker.postMessage({ type: "batch", requestId, rowCount: count, codes }, [codes.buffer]);
      await ackPromise;
      if (controller.signal.aborted) throw archiveAbortError();
    }

    if (controller.signal.aborted) throw archiveAbortError();
    worker.postMessage({ type: "finish", requestId });
    const result = await completePromise;
    if (controller.signal.aborted) throw archiveAbortError();

    const SQL = await loadSqlJs();
    const exportedBytes = new Uint8Array(result.buffer);
    const nextDb = new SQL.Database(exportedBytes);
    const check = nextDb.exec("SELECT COUNT(*) AS count FROM archive");
    const count = Number(check?.[0]?.values?.[0]?.[0] || 0);
    if (count !== rows.length) {
      nextDb.close();
      throw new Error("SQLite Worker aktarımı doğrulanamadı: beklenen " + rows.length + ", açılan " + count);
    }

    if (database) database.close();
    database = nextDb;
    resetArchiveQueryCaches();
    registerArchiveSqlFunctions(database);
    databaseMeta = {
      rowCount: count,
      columnCount: columns.length,
      columns: [...columns],
      durationMs: performance.now() - started,
      indexes: result.indexes || [],
      archiveMeta,
      cachePersisted: false,
      workerBuilt: true,
      exportedBytes: exportedBytes.byteLength
    };
    if (!options?.skipCache) {
      try {
        databaseMeta.cachePersisted = await saveArchiveCache(databaseMeta, exportedBytes);
      } catch (cacheError) {
        console.warn("[EXOR] SQLite kalıcı önbelleğe yazılamadı:", cacheError);
      }
    }
    registerArchiveSqlFunctions(database);
    onProgress?.(rows.length, rows.length);
    return { ...databaseMeta };
  } catch (error) {
    if (controller.signal.aborted || error?.name === "AbortError") throw archiveAbortError();
    throw error;
  } finally {
    signal?.removeEventListener?.("abort", abortFromSignal);
    try { worker?.terminate(); } catch (_) {}
    if (activeArchiveWorker === worker) {
      activeArchiveWorker = null;
      activeArchiveWorkerRequestId = 0;
    }
    if (activeArchiveBuildController === controller) activeArchiveBuildController = null;
  }
}

export async function createArchiveDatabase(rows, columns, onProgress = () => {}, archiveMeta = null, options = {}) {
  if (!Array.isArray(rows) || !Array.isArray(columns) || !columns.length) throw new Error("SQLite için yüklenmiş arşiv ve kolonlar gerekli.");
  if (typeof Worker !== "undefined" && options?.rowStore) {
    try {
      return await createArchiveDatabaseWithWorker(rows, columns, onProgress, archiveMeta, options);
    } catch (workerError) {
      if (workerError?.name === "AbortError") throw workerError;
      console.warn("[EXOR] SQLite Worker kullanılamadı; ana iş parçacığı fallback devreye alınıyor:", workerError);
    }
  }
  const started = performance.now();
  const signal = options?.signal;
  let buildController = null;
  const throwIfAborted = () => {
    if (!signal?.aborted && !buildController?.signal.aborted) return;
    const error = new Error("SQLite oluşturma işlemi iptal edildi.");
    error.name = "AbortError";
    throw error;
  };
  throwIfAborted();
  const SQL = await loadSqlJs();
  const nextDb = new SQL.Database();
  if (activeArchiveBuildController) {
    nextDb.close();
    throw new Error("Başka bir SQLite hazırlama işlemi zaten devam ediyor.");
  }
  buildController = new AbortController();
  activeArchiveBuildController = buildController;
  try {
    throwIfAborted();
    const definitions = columns.map(col => sqlIdentifier(col) + " TEXT").join(",");
    nextDb.run("CREATE TABLE archive (" + definitions + ")");
    const insert = nextDb.prepare("INSERT INTO archive VALUES (" + columns.map(() => "?").join(",") + ")");
    nextDb.run("BEGIN TRANSACTION");
    for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
      throwIfAborted();
      const end = Math.min(offset + BATCH_SIZE, rows.length);
      for (let i = offset; i < end; i++) insert.run(columns.map(col => sqlValue(rows[i]?.[col])));
      const done = end;
      if (done % YIELD_INTERVAL === 0) {
        onProgress(done, rows.length);
        throwIfAborted();
        if (done < rows.length) await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    throwIfAborted();
    insert.free();
    nextDb.run("COMMIT");
    const indexes = ["Tarih","Lig/Sezon","Ev Sahibi","Deplasman","Skor"].filter(col => columns.includes(col));
    for (const col of indexes) nextDb.run("CREATE INDEX " + sqlIdentifier("idx_archive_" + col) + " ON archive (" + sqlIdentifier(col) + ")");
    for (const [column, indexName] of [["Skor", "idx_archive_score_trim"], ["İY Skor", "idx_archive_half_score_trim"]]) {
      if (columns.includes(column)) nextDb.run("CREATE INDEX " + sqlIdentifier(indexName) + " ON archive (TRIM(COALESCE(" + sqlIdentifier(column) + ", '')))");
    }
    const missingExpression = missingOddsExpression(columns);
    if (missingExpression !== "0") {
      nextDb.run("CREATE INDEX " + sqlIdentifier(MISSING_ODDS_INDEX) + " ON archive ((" + missingExpression + "))");
    }
    const check = nextDb.exec("SELECT COUNT(*) AS count FROM archive");
    const count = Number(check?.[0]?.values?.[0]?.[0] || 0);
    if (count !== rows.length) throw new Error("SQLite satır doğrulaması başarısız: CSV " + rows.length + ", SQLite " + count);
    if (database) database.close();
    database = nextDb;
    resetArchiveQueryCaches();
    registerArchiveSqlFunctions(database);
    databaseMeta = { rowCount: count, columnCount: columns.length, columns: [...columns], durationMs: performance.now() - started, indexes, archiveMeta, cachePersisted: false };
    if (!options?.skipCache) {
      try {
        databaseMeta.cachePersisted = await saveArchiveCache(databaseMeta);
      } catch (cacheError) {
        console.warn("[EXOR] SQLite kalıcı önbelleğe yazılamadı:", cacheError);
      }
    }
    // sql.js export() drops connection-local custom functions; restore after cache serialization.
    registerArchiveSqlFunctions(database);
    onProgress(rows.length, rows.length);
    return { ...databaseMeta };
  } catch (error) {
    try { nextDb.close(); } catch (_) {}
    throw error;
  } finally {
    if (activeArchiveBuildController === buildController) activeArchiveBuildController = null;
  }
}
export async function readArchiveRows(onColumns, onRow, onProgress = () => {}) {
  if (!database) throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  const statement = database.prepare("SELECT * FROM archive");
  let count = 0;
  try {
    const columns = statement.getColumnNames();
    if (typeof onColumns === "function") onColumns(columns);
    const total = Number(databaseMeta?.rowCount || 0);
    while (statement.step()) {
      onRow(statement.get());
      count++;
      if (count % 5000 === 0) {
        await onProgress(count, total);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    if (count !== total) throw new Error("SQLite satır sayısı doğrulanamadı: beklenen " + total + ", okunan " + count);
    return { columns, rowCount: count };
  } finally { statement.free(); }
}

export function queryArchiveSql(sql, params = []) {
  if (!database) throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  const statement = database.prepare(sql);
  try {
    statement.bind(params);
    const rows = [];
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally { statement.free(); }
}

const ARCHIVE_DEFAULT_COLUMNS = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "Maç ID"];

function getArchiveColumns() {
  if (!database) throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  if (!archiveColumnSet) {
    const rows = queryArchiveSql("PRAGMA table_info(archive)");
    archiveColumnSet = new Set(rows.map(row => String(row.name || "")).filter(Boolean));
    // Test doubles and older sql.js wrappers may not expose PRAGMA rows.
    if (!archiveColumnSet.size && Array.isArray(databaseMeta?.columns)) archiveColumnSet = new Set(databaseMeta.columns);
  }
  return archiveColumnSet;
}

const archiveSortCollator = new Intl.Collator("tr-TR", { numeric: true, sensitivity: "base" });

function prepareArchiveSortValue(item) {
  const value = String(item.value ?? "");
  const trimmed = value.trim();
  const numericValue = Number(value.replace(",", "."));
  item.value = value;
  item.numericValue = numericValue;
  item.isNumeric = trimmed !== "" && Number.isFinite(numericValue);
  return item;
}

function comparePreparedArchiveSortValues(a, b) {
  if (a.isNumeric && b.isNumeric) return a.numericValue - b.numericValue;
  return archiveSortCollator.compare(a.value, b.value);
}

function ensureArchiveSortTable(column) {
  if (archiveSortTables.has(column)) return archiveSortTables.get(column);
  for (const oldTable of archiveSortTables.values()) database.run("DROP TABLE IF EXISTS " + sqlIdentifier(oldTable));
  archiveSortTables.clear();
  const table = "exor_sort_0";
  // Parse each value once and reuse one Collator. DESC ranks are derived from
  // reversed comparator groups so rowid ASC remains stable inside every tie.
  const values = queryArchiveSql(
    "SELECT rowid, " + sqlIdentifier(column) + " AS value FROM archive ORDER BY rowid ASC"
  );
  values.forEach(prepareArchiveSortValue);
  values.sort((a, b) =>
    comparePreparedArchiveSortValues(a, b) ||
    Number(a.rowid) - Number(b.rowid)
  );

  const descendingRanks = new Int32Array(values.length + 1);
  let descendingRank = 0;
  for (let end = values.length - 1; end >= 0;) {
    let start = end;
    while (start > 0 && comparePreparedArchiveSortValues(values[start - 1], values[start]) === 0) start--;
    for (let index = start; index <= end; index++) {
      const rowId = Number(values[index].rowid);
      if (!Number.isInteger(rowId) || rowId < 1 || rowId > values.length) {
        throw new Error("SQLite arşiv rowid sırası beklenen ardışık yapıda değil.");
      }
      descendingRanks[rowId] = descendingRank++;
    }
    end = start - 1;
  }

  database.run("CREATE TEMP TABLE " + sqlIdentifier(table) + " (row_id INTEGER PRIMARY KEY, rank_asc INTEGER NOT NULL, rank_desc INTEGER NOT NULL)");
  const insert = database.prepare("INSERT INTO " + sqlIdentifier(table) + " (row_id, rank_asc, rank_desc) VALUES (?, ?, ?)");
  try {
    database.run("BEGIN");
    values.forEach((item, index) => {
      const rowId = Number(item.rowid);
      insert.run([rowId, index, descendingRanks[rowId]]);
    });
    database.run("COMMIT");
  } catch (error) {
    try { database.run("ROLLBACK"); } catch (_) {}
    throw error;
  } finally { insert.free(); }
  archiveSortTables.set(column, table);
  return table;
}

function ensureArchiveScoreFilterIndex(column) {
  if (column !== "Skor" && column !== "İY Skor") return;
  if (archiveScoreFilterIndexes.has(column)) return;
  const indexName = column === "Skor" ? "idx_archive_score_trim" : "idx_archive_half_score_trim";
  const expression = "TRIM(COALESCE(" + sqlIdentifier(column) + ", ''))";
  database.run("CREATE INDEX IF NOT EXISTS " + sqlIdentifier(indexName) + " ON archive (" + expression + ")");
  archiveScoreFilterIndexes.add(column);
}

function buildArchiveWhere(filters = {}) {
  const clauses = [], params = [];
  const validColumns = getArchiveColumns();
  for (const [column, rawValue] of Object.entries(filters || {})) {
    if (column === "missingOddsOnly" || rawValue == null || String(rawValue).trim() === "") continue;
    if (!validColumns.has(column)) continue;
    const value = String(rawValue).trim();
    if ((column === "Skor" || column === "İY Skor") && /^\d{1,2}\s*[-:]\s*\d{1,2}$/.test(value)) {
      ensureArchiveScoreFilterIndex(column);
      clauses.push("TRIM(COALESCE(archive." + sqlIdentifier(column) + ", '')) = ?");
      params.push(value);
      continue;
    }
    const numeric = value.match(/^(>=|<=|>|<|=)\s*(-?\d+(?:[.,]\d+)?)$/);
    if (numeric) {
      const qualified = "archive." + sqlIdentifier(column);
      const expression = "CAST(REPLACE(TRIM(COALESCE(" + qualified + ", '')), ',', '.') AS REAL)";
      clauses.push("TRIM(COALESCE(" + qualified + ", '')) <> '' AND " + expression + " " + numeric[1] + " ?");
      params.push(Number(numeric[2].replace(",", ".")));
    } else {
      clauses.push("INSTR(EXOR_TR_LOWER(COALESCE(archive." + sqlIdentifier(column) + ", '')), EXOR_TR_LOWER(?)) > 0");
      params.push(value);
    }
  }
  if (filters?.missingOddsOnly) {
    const expression = missingOddsExpression([...validColumns]);
    if (expression !== "0") clauses.push("(" + expression + ") = 1");
  }
  return { sql: clauses.length ? " WHERE " + clauses.join(" AND ") : "", params };
}

/**
 * Retrieves one archive table page without materializing the full archive in JS.
 * Filters are keyed by the exact CSV column name; missingOddsOnly is a reserved boolean.
 */
export function queryArchivePage({ columns = [], filters = {}, sort = "", direction = "ASC", page = 1, pageSize = 25 } = {}) {
  if (!database) throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  const validColumns = getArchiveColumns();
  const selected = [...new Set((Array.isArray(columns) ? columns : []).filter(col => validColumns.has(col)))];
  const safeColumns = selected.length ? selected : ARCHIVE_DEFAULT_COLUMNS.filter(col => validColumns.has(col));
  if (!safeColumns.length) throw new Error("Arşiv tablosunda gösterilecek geçerli kolon bulunamadı.");
  const normalizedPage = Math.max(1, Math.floor(Number(page) || 1));
  const normalizedPageSize = Math.max(1, Math.min(200, Math.floor(Number(pageSize) || 25)));
  const where = buildArchiveWhere(filters);
  const filterSignature = JSON.stringify([where.sql, where.params]);
  let total = archiveCountCache.get(filterSignature);
  if (total === undefined) {
    const count = queryArchiveSql("SELECT COUNT(*) AS count FROM archive" + where.sql, where.params);
    total = Number(count[0]?.count || 0);
    archiveCountCache.clear();
    archiveCountCache.set(filterSignature, total);
  }
  const sortColumn = validColumns.has(sort) ? sort : "";
  const dir = String(direction).toUpperCase() === "DESC" ? "DESC" : "ASC";
  let from = " FROM archive";
  let order = "";
  if (sortColumn) {
    const sortTable = ensureArchiveSortTable(sortColumn);
    from += " INNER JOIN " + sqlIdentifier(sortTable) + " AS sort_order ON archive.rowid = sort_order.row_id";
    order = " ORDER BY sort_order.rank_" + (dir === "DESC" ? "desc" : "asc") + " ASC, archive.rowid ASC";
  } else {
    order = " ORDER BY archive.rowid ASC";
  }
  const offset = (normalizedPage - 1) * normalizedPageSize;
  const rows = queryArchiveSql(
    "SELECT " + safeColumns.map(col => "archive." + sqlIdentifier(col)).join(",") +
    from + where.sql + order + " LIMIT ? OFFSET ?",
    [...where.params, normalizedPageSize, offset]
  );
  return { rows, total, page: normalizedPage, pageSize: normalizedPageSize, pageCount: Math.max(1, Math.ceil(total / normalizedPageSize)) };
}

export function queryArchiveFilteredRows(filters = {}, columns = []) {
  if (!database) throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  const where = buildArchiveWhere(filters);
  const validColumns = getArchiveColumns();
  const selected = [...new Set((Array.isArray(columns) ? columns : []).filter(column => validColumns.has(column)))];
  const projection = selected.length
    ? selected.map(sqlIdentifier).join(", ")
    : "*";
  return queryArchiveSql("SELECT " + projection + " FROM archive" + where.sql, where.params);
}

export function queryCandidates({ marketColumn, columns = [] } = {}) {
  if (!database) throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  const market = String(marketColumn || "").trim();
  if (!market) throw new TypeError("Aday sorgusu için market kolonu gerekli.");
  const selectedColumns = [...new Set(["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "Maç ID", ...columns, market])];
  const where = [
    sqlIdentifier(market) + " IS NOT NULL",
    "TRIM(" + sqlIdentifier(market) + ") <> ''",
    sqlIdentifier("Tarih") + " IS NOT NULL",
    "TRIM(" + sqlIdentifier("Tarih") + ") <> ''",
    sqlIdentifier("Skor") + " IS NOT NULL",
    "TRIM(" + sqlIdentifier("Skor") + ") <> ''"
  ].join(" AND ");
  return queryArchiveSql("SELECT " + selectedColumns.map(sqlIdentifier).join(",") + " FROM archive WHERE " + where);
}

export function queryArchiveByFilters(filters = {}) {
  const clauses = [], params = [];
  if (filters.dateStart) { clauses.push(sqlIdentifier("Tarih") + " >= ?"); params.push(filters.dateStart); }
  if (filters.dateEnd) { clauses.push(sqlIdentifier("Tarih") + " <= ?"); params.push(filters.dateEnd); }
  for (const [key,col] of [["league","Lig/Sezon"],["homeTeam","Ev Sahibi"],["awayTeam","Deplasman"],["score","Skor"]]) {
    if (filters[key]) { clauses.push(sqlIdentifier(col) + " LIKE ?"); params.push("%" + filters[key] + "%"); }
  }
  const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
  return queryArchiveSql("SELECT * FROM archive" + where + " LIMIT ?", [...params, Math.max(1, Math.min(10000, Number(filters.limit) || 1000))]);
}
export function compareArchiveQuery(rows, filters = {}) {
  const start = performance.now();
  const expected = rows.filter(row =>
    (!filters.dateStart || String(row.Tarih || "") >= filters.dateStart) &&
    (!filters.dateEnd || String(row.Tarih || "") <= filters.dateEnd) &&
    (!filters.league || String(row["Lig/Sezon"] || "").toLocaleLowerCase("tr").includes(filters.league.toLocaleLowerCase("tr"))) &&
    (!filters.homeTeam || String(row["Ev Sahibi"] || "").toLocaleLowerCase("tr").includes(filters.homeTeam.toLocaleLowerCase("tr"))) &&
    (!filters.awayTeam || String(row.Deplasman || "").toLocaleLowerCase("tr").includes(filters.awayTeam.toLocaleLowerCase("tr"))) &&
    (!filters.score || String(row.Skor || "") === filters.score)
  ).length;
  const csvDurationMs = performance.now() - start;
  const sqlStart = performance.now();
  const clauses = [], params = [];
  for (const [key,col] of [["dateStart","Tarih"],["dateEnd","Tarih"]]) if (filters[key]) { clauses.push(sqlIdentifier(col) + (key === "dateStart" ? " >= ?" : " <= ?")); params.push(filters[key]); }
  for (const [key,col] of [["league","Lig/Sezon"],["homeTeam","Ev Sahibi"],["awayTeam","Deplasman"]]) if (filters[key]) { clauses.push("LOWER(" + sqlIdentifier(col) + ") LIKE LOWER(?)"); params.push("%" + filters[key] + "%"); }
  if (filters.score) { clauses.push(sqlIdentifier("Skor") + " = ?"); params.push(filters.score); }
  const sqlRows = queryArchiveSql("SELECT COUNT(*) AS count FROM archive" + (clauses.length ? " WHERE " + clauses.join(" AND ") : ""), params);
  const sqlDurationMs = performance.now() - sqlStart;
  return { csvCount: expected, sqliteCount: Number(sqlRows[0]?.count || 0), csvDurationMs, sqliteDurationMs: sqlDurationMs, equal: expected === Number(sqlRows[0]?.count || 0) };
}
export async function restoreArchiveDatabaseCache() {
  if (database) return { ...databaseMeta, restored: true };
  if (typeof indexedDB === "undefined") return null;
  let record = null;
  if (typeof Worker !== "undefined") {
    try {
      const result = await runArchiveCacheWorker("restore");
      if (result.type === "empty") return null;
      record = { bytes: result.buffer, meta: result.meta };
    } catch (workerError) {
      if (workerError?.name === "IntegrityError") throw workerError;
      console.warn("[EXOR] SQLite cache Worker geri yüklemesi başarısız; ana thread fallback deneniyor:", workerError);
    }
  }
  if (!record) {
    const cache = await openArchiveCache();
    try {
      record = await new Promise((resolve, reject) => {
        const request = cache.transaction(CACHE_STORE, "readonly").objectStore(CACHE_STORE).get(CACHE_KEY);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("SQLite önbelleği okunamadı."));
      });
    } finally { cache.close(); }
  }
  if (!record?.bytes || !record?.meta) return null;
  const buffer = record.bytes instanceof ArrayBuffer
    ? record.bytes
    : record.bytes.buffer.slice(record.bytes.byteOffset, record.bytes.byteOffset + record.bytes.byteLength);
  const SQL = await loadSqlJs();
  const restored = new SQL.Database(new Uint8Array(buffer));
  const check = restored.exec("SELECT COUNT(*) FROM archive");
  const count = Number(check?.[0]?.values?.[0]?.[0] || 0);
  if (count !== Number(record.meta.rowCount)) {
    restored.close();
    throw new Error("Kayıtlı SQLite doğrulaması başarısız.");
  }
  if (Number(record.meta.columnCount) > 0 && Array.isArray(record.meta.columns) &&
      record.meta.columns.length !== Number(record.meta.columnCount)) {
    restored.close();
    throw new Error("Kayıtlı SQLite kolon metadata doğrulaması başarısız.");
  }
  database = restored;
  resetArchiveQueryCaches();
  registerArchiveSqlFunctions(database);
  databaseMeta = { ...record.meta, durationMs: 0, restored: true };
  return { ...databaseMeta };
}
export async function invalidateArchiveDatabaseCache() {
  if (database) database.close();
  database = null;
  databaseMeta = null;
  resetArchiveQueryCaches();
  if (typeof indexedDB === "undefined") return;
  const cache = await openArchiveCache();
  try {
    await new Promise((resolve, reject) => {
      const tx = cache.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).delete(CACHE_KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("SQLite önbelleği temizlenemedi."));
    });
  } finally { cache.close(); }
}
export function getArchiveDatabaseMeta() { return databaseMeta ? { ...databaseMeta } : null; }
export function closeArchiveDatabase() { if (database) database.close(); database = null; databaseMeta = null; resetArchiveQueryCaches(); }
