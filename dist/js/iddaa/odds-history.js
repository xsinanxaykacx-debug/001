const STORAGE_KEY = "exor_iddaa_odds_history_v1";
const MAX_MATCHES = 120;
const MAX_POINTS_PER_MATCH = 100;
const MAX_STORAGE_CHARS = 5_000_000;
const CANONICAL_ODDS = new Set(["MS1", "MSX", "MS2", "A25Alt", "A25Ust"]);
const SVG_NS = "http://www.w3.org/2000/svg";
const SERIES = [
  ["MS1", "MS 1", "#16A36A"],
  ["MSX", "MS X", "#D69E2E"],
  ["MS2", "MS 2", "#4385D1"],
  ["A25Alt", "2,5 Alt", "#A66AD1"],
  ["A25Ust", "2,5 Üst", "#D66A82"]
];

function storageOrDefault(storage) {
  if (storage) return storage;
  try { return globalThis.localStorage; } catch { return null; }
}

function readStore(storage) {
  const target = storageOrDefault(storage);
  if (!target) return {};
  try {
    const parsed = JSON.parse(target.getItem(STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function normalizeOdds(value) {
  const odds = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return odds;
  for (const [key, raw] of Object.entries(value)) {
    const odd = Number(String(raw ?? "").replace(",", "."));
    if (key && Number.isFinite(odd) && odd > 1 && odd < 10000) odds[key] = Number(odd.toFixed(2));
  }
  return odds;
}

function normalizeMinute(value) {
  if (value === null || value === undefined || value === "") return null;
  const match = String(value).match(/\d+/);
  if (!match) return null;
  const minute = Number(match[0]);
  return Number.isFinite(minute) && minute >= 0 ? minute : null;
}

function restoreCanonicalOdds(record) {
  const odds = { ...(record?.odds || {}) };
  const legacy = {
    MS1: odds.M1_1__1,
    MSX: odds.M1_1__0 ?? odds.M1_1__x,
    MS2: odds.M1_1__2,
    A25Alt: odds["M2_101_2.5_alt"],
    A25Ust: odds["M2_101_2.5_ust"] ?? odds["M2_101_2.5_st"]
  };
  for (const [key, value] of Object.entries(legacy)) {
    if (odds[key] === undefined && value !== undefined) odds[key] = value;
  }
  return { ...record, odds };
}

export function getOddsHistory(matchId, { storage } = {}) {
  const id = String(matchId ?? "");
  if (!id) return [];
  const rows = readStore(storage)[id];
  return Array.isArray(rows) ? rows.filter(row => row && String(row.matchId) === id).map(restoreCanonicalOdds) : [];
}

export function recordOddsSnapshot(match, { storage, timestamp = Date.now() } = {}) {
  const id = String(match?.id ?? match?.matchId ?? "");
  if (!id) return { saved: false, reason: "missing-match-id" };

  const odds = normalizeOdds(match.odds);
  if (!Object.keys(odds).length) return { saved: false, reason: "missing-odds" };

  const target = storageOrDefault(storage);
  if (!target) return { saved: false, reason: "storage-unavailable" };

  const all = readStore(target);
  // Eski kayıtları da sınırla; localStorage kotası dolunca geçmiş sessizce durmasın.
  for (const [storedId, storedRows] of Object.entries(all)) {
    if (!Array.isArray(storedRows)) { delete all[storedId]; continue; }
    all[storedId] = storedRows.slice(-MAX_POINTS_PER_MATCH).map(row => {
      const sourceOdds = row?.odds || {};
      const odds = Object.fromEntries(Object.entries(sourceOdds).filter(([key]) => CANONICAL_ODDS.has(key)));
      if (odds.MS1 === undefined && sourceOdds.M1_1__1 !== undefined) odds.MS1 = sourceOdds.M1_1__1;
      if (odds.MSX === undefined && (sourceOdds.M1_1__0 ?? sourceOdds.M1_1__x) !== undefined) odds.MSX = sourceOdds.M1_1__0 ?? sourceOdds.M1_1__x;
      if (odds.MS2 === undefined && sourceOdds.M1_1__2 !== undefined) odds.MS2 = sourceOdds.M1_1__2;
      if (odds.A25Alt === undefined && sourceOdds["M2_101_2.5_alt"] !== undefined) odds.A25Alt = sourceOdds["M2_101_2.5_alt"];
      if (odds.A25Ust === undefined && (sourceOdds["M2_101_2.5_ust"] ?? sourceOdds["M2_101_2.5_st"]) !== undefined) odds.A25Ust = sourceOdds["M2_101_2.5_ust"] ?? sourceOdds["M2_101_2.5_st"];
      return { ...row, odds };
    });
  }
  const history = Array.isArray(all[id]) ? all[id] : [];
  const previous = history[history.length - 1];
  const score = String(match.score ?? "").trim();
  const minute = normalizeMinute(match.minute ?? match.label);
  const state = String(match.state || (match.live ? "Canl\u0131" : "Ma\u00e7 \u00f6ncesi"));

  const oddsChanged = !previous || JSON.stringify(previous.odds || {}) !== JSON.stringify(odds);
  const scoreChanged = !!previous && String(previous.score ?? "") !== score;
  const stateChanged = !!previous && String(previous.state || "") !== state;
  if (previous && !oddsChanged && !scoreChanged && !stateChanged) {
    return { saved: false, reason: "unchanged", record: previous };
  }

  const requestedTime = Number(timestamp);
  const safeTime = Number.isFinite(requestedTime) ? requestedTime : Date.now();
  const record = {
    matchId: id,
    timestamp: previous ? Math.max(safeTime, Number(previous.timestamp) + 1) : safeTime,
    odds,
    score,
    minute,
    state
  };

  all[id] = [...history, record].slice(-MAX_POINTS_PER_MATCH);
  const ids = Object.keys(all).sort((a, b) => {
    const ta = Number(all[a]?.[all[a].length - 1]?.timestamp) || 0;
    const tb = Number(all[b]?.[all[b].length - 1]?.timestamp) || 0;
    return tb - ta;
  });
  for (const oldId of ids.slice(MAX_MATCHES)) delete all[oldId];

  // localStorage limitini güvenli payla yönet; en eski maçları önce buda.
  let serialized = JSON.stringify(all);
  while (serialized.length > MAX_STORAGE_CHARS && ids.length) {
    const oldestId = ids.pop();
    if (oldestId === id && ids.length) continue;
    delete all[oldestId];
    serialized = JSON.stringify(all);
  }

  const previousRaw = (() => {
    try { return target.getItem(STORAGE_KEY); } catch { return null; }
  })();

  try {
    target.setItem(STORAGE_KEY, serialized);
    return { saved: true, record };
  } catch {
    // Bazı tarayıcılarda büyük anahtarı yerinde değiştirmek kota hatası verebilir.
    // Eski veri bellekte tutulur; anahtar kaldırıldıktan sonra sıkıştırılmış veri yazılır.
    try {
      target.removeItem(STORAGE_KEY);
      target.setItem(STORAGE_KEY, serialized);
      return { saved: true, record, compacted: true };
    } catch {
      // Kota hâlâ doluysa eski maçları kademeli azalt; son snapshot korunur.
      const fallback = { ...all };
      const fallbackIds = Object.keys(fallback).sort((a, b) => {
        const ta = Number(fallback[a]?.[fallback[a].length - 1]?.timestamp) || 0;
        const tb = Number(fallback[b]?.[fallback[b].length - 1]?.timestamp) || 0;
        return ta - tb;
      });
      const limits = [600_000, 300_000, 150_000, 75_000];
      for (const limit of limits) {
        while (JSON.stringify(fallback).length > limit && fallbackIds.length > 1) {
          const oldestId = fallbackIds.shift();
          if (oldestId !== id) delete fallback[oldestId];
        }
        const latest = fallback[id];
        if (Array.isArray(latest) && latest.length > 1 && JSON.stringify(fallback).length > limit) {
          fallback[id] = latest.slice(-Math.max(1, Math.floor(latest.length / 2)));
        }
        try {
          target.setItem(STORAGE_KEY, JSON.stringify(fallback));
          return { saved: true, record, compacted: true };
        } catch {
          try { target.removeItem(STORAGE_KEY); } catch {}
        }
      }
      // Hiçbir aday yazılamazsa önceki kayıtları geri yüklemeyi dene.
      if (previousRaw !== null) {
        try { target.setItem(STORAGE_KEY, previousRaw); } catch {}
      }
      return { saved: false, reason: "storage-write-failed" };
    }
  }
}

export function clearOddsHistory(matchId, { storage } = {}) {
  const target = storageOrDefault(storage);
  if (!target) return false;
  const all = readStore(target);
  if (matchId === undefined || matchId === null || matchId === "") {
    try { target.removeItem(STORAGE_KEY); return true; } catch { return false; }
  }
  delete all[String(matchId)];
  try { target.setItem(STORAGE_KEY, JSON.stringify(all)); return true; } catch { return false; }
}

const DB_NAME = "exor-odds-history";
const DB_VERSION = 2;
const DB_MATCHES = "matches";
const DB_META = "meta";
let oddsDbPromise = null;
let legacyMigrationPromise = null;

function openOddsDatabase() {
  if (oddsDbPromise) return oddsDbPromise;
  oddsDbPromise = new Promise((resolve, reject) => {
    let request;
    try { request = globalThis.indexedDB.open(DB_NAME, DB_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_MATCHES)) db.createObjectStore(DB_MATCHES, { keyPath: "matchId" });
      if (!db.objectStoreNames.contains(DB_META)) db.createObjectStore(DB_META, { keyPath: "key" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); oddsDbPromise = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error("IndexedDB açılamadı"));
    request.onblocked = () => reject(new Error("IndexedDB başka bir sekmede engellendi"));
  }).catch(error => {
    oddsDbPromise = null;
    throw error;
  });
  return oddsDbPromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB isteği başarısız"));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB işlemi başarısız"));
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB işlemi iptal edildi"));
  });
}

function compactLegacyRows(rows, matchId) {
  if (!Array.isArray(rows)) return [];
  return rows.slice(-MAX_POINTS_PER_MATCH).filter(row => row && typeof row === "object").map(row => {
    const restored = restoreCanonicalOdds(row);
    const odds = { ...(restored.odds || {}) };
    return { ...restored, matchId: String(restored.matchId || matchId), odds };
  }).filter(row => row.matchId === String(matchId));
}

/**
 * Eski localStorage geçmişini tek transaction içinde IndexedDB'ye taşır.
 * Kaynak anahtar yalnızca transaction başarıyla tamamlandıktan sonra silinir.
 */
export async function ensureOddsHistoryReady() {
  if (legacyMigrationPromise) return legacyMigrationPromise;
  legacyMigrationPromise = (async () => {
    const db = await openOddsDatabase();
    const raw = (() => {
      try { return globalThis.localStorage?.getItem(STORAGE_KEY) ?? null; }
      catch { return null; }
    })();
    const tx = db.transaction([DB_MATCHES, DB_META], "readwrite");
    const matches = tx.objectStore(DB_MATCHES);
    const meta = tx.objectStore(DB_META);
    const marker = await requestResult(meta.get("legacy-import-v1"));
    if (marker) {
      await transactionDone(tx);
      if (raw !== null) {
        try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch {}
      }
      return { ready: true, migrated: false, alreadyMigrated: true };
    }
    let imported = 0;
    if (raw) {
      let legacy;
      try { legacy = JSON.parse(raw); }
      catch { legacy = null; }
      if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
        for (const [matchId, rows] of Object.entries(legacy)) {
          const records = compactLegacyRows(rows, matchId);
          if (!records.length) continue;
          matches.put({ matchId: String(matchId), records });
          imported += records.length;
        }
      }
    }
    meta.put({ key: "legacy-import-v1", imported, completedAt: Date.now() });
    await transactionDone(tx);
    if (raw !== null) {
      try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch {}
    }
    return { ready: true, migrated: imported > 0, imported };
  })().catch(error => {
    legacyMigrationPromise = null;
    throw error;
  });
  return legacyMigrationPromise;
}

export async function getOddsHistoryAsync(matchId) {
  const id = String(matchId ?? "");
  if (!id) return [];
  await ensureOddsHistoryReady();
  const db = await openOddsDatabase();
  const tx = db.transaction(DB_MATCHES, "readonly");
  const row = await requestResult(tx.objectStore(DB_MATCHES).get(id));
  await transactionDone(tx);
  return Array.isArray(row?.records) ? row.records.map(restoreCanonicalOdds) : [];
}

export async function recordOddsSnapshotAsync(match, { timestamp = Date.now() } = {}) {
  const id = String(match?.id ?? match?.matchId ?? "");
  if (!id) return { saved: false, reason: "missing-match-id" };
  const odds = normalizeOdds(match.odds);
  if (!Object.keys(odds).length) return { saved: false, reason: "missing-odds" };
  await ensureOddsHistoryReady();
  const db = await openOddsDatabase();
  const tx = db.transaction(DB_MATCHES, "readwrite");
  const store = tx.objectStore(DB_MATCHES);
  const current = await requestResult(store.get(id));
  const history = Array.isArray(current?.records) ? current.records : [];
  const previous = history[history.length - 1];
  const score = String(match.score ?? "").trim();
  const minute = normalizeMinute(match.minute ?? match.label);
  const state = String(match.state || (match.live ? "Canlı" : "Maç öncesi"));
  const oddsChanged = !previous || JSON.stringify(previous.odds || {}) !== JSON.stringify(odds);
  const scoreChanged = !!previous && String(previous.score ?? "") !== score;
  const stateChanged = !!previous && String(previous.state || "") !== state;
  if (previous && !oddsChanged && !scoreChanged && !stateChanged) {
    await transactionDone(tx);
    return { saved: false, reason: "unchanged", record: previous };
  }
  const requestedTime = Number(timestamp);
  const safeTime = Number.isFinite(requestedTime) ? requestedTime : Date.now();
  const record = {
    matchId: id,
    timestamp: previous ? Math.max(safeTime, Number(previous.timestamp) + 1) : safeTime,
    odds, score, minute, state
  };
  store.put({ matchId: id, records: [...history, record].slice(-MAX_POINTS_PER_MATCH) });
  const allRows = await requestResult(store.getAll());
  const ordered = allRows
    .filter(row => row.matchId !== id)
    .sort((a, b) => (Number(b.records?.at(-1)?.timestamp) || 0) - (Number(a.records?.at(-1)?.timestamp) || 0));
  for (const old of ordered.slice(MAX_MATCHES - 1)) store.delete(old.matchId);
  await transactionDone(tx);
  return { saved: true, record };
}

export async function clearOddsHistoryAsync(matchId) {
  await ensureOddsHistoryReady();
  const db = await openOddsDatabase();
  const tx = db.transaction(DB_MATCHES, "readwrite");
  const store = tx.objectStore(DB_MATCHES);
  if (matchId === undefined || matchId === null || matchId === "") store.clear();
  else store.delete(String(matchId));
  await transactionDone(tx);
  return true;
}

function svgElement(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

export function renderOddsHistoryChart(container, records = []) {
  if (!container) return null;
  container.replaceChildren();
  const rows = Array.isArray(records) ? records.filter(row => row && Number.isFinite(Number(row.timestamp))) : [];
  if (!rows.length) return null;

  const width = 760, height = 260, left = 48, right = 18, top = 30, bottom = 42;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const values = SERIES.flatMap(([key]) => rows.map(row => Number(row.odds?.[key])).filter(value => Number.isFinite(value) && value > 1));
  if (!values.length) return null;
  let min = Math.floor(Math.min(...values) * 10) / 10;
  let max = Math.ceil(Math.max(...values) * 10) / 10;
  if (max - min < 0.2) { min = Math.max(1, min - 0.1); max += 0.1; }
  const minTime = Number(rows[0].timestamp);
  const maxTime = Number(rows[rows.length - 1].timestamp);
  const x = time => left + (maxTime === minTime ? plotWidth / 2 : (Number(time) - minTime) / (maxTime - minTime) * plotWidth);
  const y = odd => top + (max - odd) / (max - min) * plotHeight;
  const svg = svgElement("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Canlı oran geçmişi çizgi grafiği", class: "odds-history-svg" });
  let legendX = left;
  for (const [key, label, color] of SERIES) {
    if (!rows.some(row => Number.isFinite(Number(row.odds?.[key])) && Number(row.odds?.[key]) > 1)) continue;
    svg.append(svgElement("line", { x1: legendX, y1: 12, x2: legendX + 11, y2: 12, stroke: color, "stroke-width": 2.5 }));
    const legendLabel = svgElement("text", { x: legendX + 15, y: 15, fill: "currentColor", "font-size": 9 });
    legendLabel.textContent = label;
    svg.append(legendLabel);
    legendX += 66;
  }

  for (let i = 0; i <= 4; i++) {
    const value = min + (max - min) * i / 4;
    const yy = y(value);
    svg.append(svgElement("line", { x1: left, y1: yy, x2: width - right, y2: yy, stroke: "currentColor", "stroke-opacity": 0.14, "stroke-dasharray": "3 4" }));
    const label = svgElement("text", { x: left - 8, y: yy + 4, "text-anchor": "end", fill: "currentColor", "font-size": 10 });
    label.textContent = value.toFixed(2);
    svg.append(label);
  }

  for (const [key, label, color] of SERIES) {
    const points = rows.map(row => ({ row, value: Number(row.odds?.[key]) })).filter(item => Number.isFinite(item.value) && item.value > 1);
    if (!points.length) continue;
    const path = points.map((point, index) => `${index ? "L" : "M"} ${x(point.row.timestamp).toFixed(2)} ${y(point.value).toFixed(2)}`).join(" ");
    svg.append(svgElement("path", { d: path, fill: "none", stroke: color, "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    for (const point of points) {
      const circle = svgElement("circle", { cx: x(point.row.timestamp), cy: y(point.value), r: 3.5, fill: color, stroke: "var(--surface)", "stroke-width": 1.2 });
      const title = svgElement("title");
      const time = new Date(Number(point.row.timestamp)).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      title.textContent = `${label}: ${point.value.toFixed(2)} · ${time} · ${point.row.score || "Skor yok"} · ${point.row.minute === null ? "Dakika yok" : point.row.minute + "'"}`;
      circle.append(title);
      svg.append(circle);
    }
  }

  const start = svgElement("text", { x: left, y: height - 13, fill: "currentColor", "font-size": 10 });
  start.textContent = new Date(minTime).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const end = svgElement("text", { x: width - right, y: height - 13, "text-anchor": "end", fill: "currentColor", "font-size": 10 });
  end.textContent = new Date(maxTime).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  svg.append(start, end);
  container.append(svg);
  return svg;
}

export const ODDS_HISTORY_STORAGE_KEY = STORAGE_KEY;
