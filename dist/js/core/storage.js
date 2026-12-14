// EXOR depolama yardımcıları — mevcut EXORStorage API'sini sarmalar.
export function getItem(key, fallback = null) {
  try { return localStorage.getItem(key) ?? fallback; } catch (_) { return fallback; }
}
export function setItem(key, value) {
  try { localStorage.setItem(key, String(value)); return true; } catch (_) { return false; }
}
export function removeItem(key) {
  try { localStorage.removeItem(key); return true; } catch (_) { return false; }
}
export function getJSON(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (_) { return fallback; }
}
export function setJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
}
export const readDiskJSON = (path, fallback = null) =>
  window.EXORStorage?.readJSON ? window.EXORStorage.readJSON(path, fallback) : Promise.resolve(fallback);
export const writeDiskJSON = (path, value) =>
  window.EXORStorage?.writeJSON ? window.EXORStorage.writeJSON(path, value) : Promise.resolve(false);
