const CACHE_DB = "exor-sqlite-cache-data-csv";
const CACHE_STORE = "databases";
const CACHE_KEY = "archive";

function openCache() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(CACHE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(CACHE_STORE)) {
        request.result.createObjectStore(CACHE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("SQLite önbelleği açılamadı."));
  });
}

function sha256(buffer) {
  return crypto.subtle.digest("SHA-256", buffer).then(hash =>
    Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("")
  );
}

async function save(message) {
  const buffer = message.buffer;
  const meta = message.meta || {};
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) {
    throw new Error("SQLite cache export tamponu geçersiz.");
  }
  const digest = await sha256(buffer);
  const integrity = {
    algorithm: "SHA-256",
    digest,
    byteLength: buffer.byteLength,
    rowCount: Number(meta.rowCount),
    columnCount: Number(meta.columnCount)
  };
  const cache = await openCache();
  try {
    await new Promise((resolve, reject) => {
      const tx = cache.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).put({
        bytes: buffer,
        meta: { ...meta, exportedBytes: buffer.byteLength, integrity }
      }, CACHE_KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("SQLite önbelleği yazılamadı."));
      tx.onabort = () => reject(tx.error || new Error("SQLite önbelleği kaydedilemedi."));
    });
  } finally {
    cache.close();
  }
  self.postMessage({ type: "saved", requestId: message.requestId, integrity });
}

async function restore(message) {
  const cache = await openCache();
  let record;
  try {
    record = await new Promise((resolve, reject) => {
      const request = cache.transaction(CACHE_STORE, "readonly")
        .objectStore(CACHE_STORE).get(CACHE_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("SQLite önbelleği okunamadı."));
    });
  } finally {
    cache.close();
  }
  if (!record?.bytes || !record?.meta) {
    self.postMessage({ type: "empty", requestId: message.requestId });
    return;
  }
  const buffer = record.bytes instanceof ArrayBuffer
    ? record.bytes
    : record.bytes.buffer.slice(record.bytes.byteOffset, record.bytes.byteOffset + record.bytes.byteLength);
  const meta = record.meta;
  if (!buffer.byteLength || (Number(meta.exportedBytes) > 0 && Number(meta.exportedBytes) !== buffer.byteLength)) {
    const error = new Error("SQLite cache tampon boyutu metadata ile uyuşmuyor."); error.name = "IntegrityError"; throw error;
  }
  const digest = await sha256(buffer);
  const integrity = meta.integrity;
  if (integrity) {
    if (integrity.algorithm !== "SHA-256" ||
        integrity.digest !== digest ||
        Number(integrity.byteLength) !== buffer.byteLength ||
        Number(integrity.rowCount) !== Number(meta.rowCount) ||
        Number(integrity.columnCount) !== Number(meta.columnCount)) {
      const error = new Error("SQLite cache SHA-256 veya metadata doğrulaması başarısız."); error.name = "IntegrityError"; throw error;
    }
  } else {
    // Legacy cache: establish an integrity record during restore, then persist it.
    meta.exportedBytes = buffer.byteLength;
    meta.integrity = {
      algorithm: "SHA-256",
      digest,
      byteLength: buffer.byteLength,
      rowCount: Number(meta.rowCount),
      columnCount: Number(meta.columnCount)
    };
    const writeCache = await openCache();
    try {
      await new Promise((resolve, reject) => {
        const tx = writeCache.transaction(CACHE_STORE, "readwrite");
        tx.objectStore(CACHE_STORE).put({ bytes: buffer, meta }, CACHE_KEY);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("Eski SQLite cache metadata güncellenemedi."));
      });
    } finally {
      writeCache.close();
    }
  }
  self.postMessage({
    type: "restored",
    requestId: message.requestId,
    buffer,
    meta
  }, [buffer]);
}

self.addEventListener("message", event => {
  const message = event.data || {};
  Promise.resolve()
    .then(() => message.type === "save" ? save(message) :
      message.type === "restore" ? restore(message) :
      Promise.reject(new Error("Bilinmeyen SQLite cache Worker işlemi.")))
    .catch(error => self.postMessage({
      type: "error",
      requestId: message.requestId,
      name: error?.name || "Error",
      message: error?.message || String(error)
    }));
});
