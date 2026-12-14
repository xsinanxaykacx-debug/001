import { trLower, skorNormalize } from "../core/score.js";

let indexedRows = null;
let indexes = null;

function add(map, key, rowIndex, includeEmpty = false) {
  if (!includeEmpty && !key) return;
  let bucket = map.get(key);
  if (!bucket) map.set(key, bucket = []);
  bucket.push(rowIndex);
}

export function buildIndexes(rows, cols) {
  const started = performance.now();
  const textCache = new Map();
  const scoreCache = new Map();
  const normalizeText = value => {
    if (textCache.has(value)) return textCache.get(value);
    const normalized = trLower(value);
    textCache.set(value, normalized);
    return normalized;
  };
  const normalizeScore = value => {
    if (scoreCache.has(value)) return scoreCache.get(value);
    const normalized = skorNormalize(value);
    scoreCache.set(value, normalized);
    return normalized;
  };

  const next = {
    byDate: new Map(),
    byLeague: new Map(),
    byHomeTeam: new Map(),
    byAwayTeam: new Map(),
    byScore: new Map(),
    byIYScore: new Map()
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    add(next.byDate, String(row["Tarih"] || ""), i, true);
    add(next.byLeague, normalizeText(row["Lig/Sezon"] || ""), i);
    add(next.byHomeTeam, normalizeText(row["Ev Sahibi"] || ""), i);
    add(next.byAwayTeam, normalizeText(row["Deplasman"] || ""), i);
    add(next.byScore, normalizeScore(row["Skor"]), i);
    add(next.byIYScore, normalizeScore(row["\u0130Y Skor"]), i);
  }

  indexedRows = rows;
  indexes = next;
  window.__indexes = next;
  window.__indexesMeta = { rowCount: rows.length, builtAt: new Date().toISOString(), durationMs: performance.now() - started };
  console.info("[FIRO perf] CSV indeksleri kuruldu", { rows: rows.length, durationMs: Number((performance.now() - started).toFixed(2)), maps: Object.fromEntries(Object.entries(next).map(([key, map]) => [key, map.size])) });
  return next;
}

function matchingKeys(map, value) {
  const needle = trLower(value);
  if (!needle) return null;
  const exact = map.get(needle);
  if (exact) return exact;
  const matches = [];
  for (const [key, bucket] of map) if (key.includes(needle)) matches.push(bucket);
  if (!matches.length) return [];
  if (matches.length === 1) return matches[0];
  const total = matches.reduce((sum, bucket) => sum + bucket.length, 0);
  const result = new Array(total);
  let offset = 0;
  for (const bucket of matches) { for (const index of bucket) result[offset++] = index; }
  result.sort((a, b) => a - b);
  return result;
}

function dateCandidates(map, start, end) {
  if (!start && !end) return null;
  if (start && end && start === end) return map.get(start) || [];
  const result = [];
  for (const [date, bucket] of map) {
    if (start && date < start) continue;
    if (end && date > end) continue;
    for (const index of bucket) result.push(index);
  }
  result.sort((a, b) => a - b);
  return result;
}

export function queryCandidates(criteria = {}) {
  if (!indexes || !indexedRows) return null;
  const c = criteria || {};
  const lists = [];
  const dateList = dateCandidates(indexes.byDate, c.dateStart || "", c.dateEnd || "");
  if (dateList !== null) lists.push(dateList);
  const filters = [
    [indexes.byLeague, c.league],
    [indexes.byHomeTeam, c.homeTeam],
    [indexes.byAwayTeam, c.awayTeam]
  ];
  for (const [map, value] of filters) {
    const list = matchingKeys(map, value);
    if (list !== null) lists.push(list);
  }
  if (c.score) lists.push(indexes.byScore.get(skorNormalize(c.score)) || []);
  if (c.iyScore) lists.push(indexes.byIYScore.get(skorNormalize(c.iyScore)) || []);

  if (!lists.length) return new Set(indexedRows.map((_, index) => index));
  lists.sort((a, b) => a.length - b.length);
  if (!lists[0].length) return new Set();
  let candidates = new Set(lists[0]);
  for (let i = 1; i < lists.length && candidates.size; i++) {
    const allowed = new Set(lists[i]);
    for (const index of candidates) if (!allowed.has(index)) candidates.delete(index);
  }
  return candidates;
}
