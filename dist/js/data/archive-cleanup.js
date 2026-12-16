const ODDS_COLUMNS = [
  ["Maç Sonucu | 1", "Maç Sonucu 1"],
  ["Maç Sonucu | X", "Maç Sonucu | 0", "Maç Sonucu X"],
  ["Maç Sonucu | 2"],
  ["2,5 Alt/Üst | Alt", "2.5 Alt/Üst | Alt"],
  ["2,5 Alt/Üst | Üst", "2.5 Alt/Üst | Üst"],
  ["Karşılıklı Gol | Var", "Karşılıklı Gol Var"],
  ["Karşılıklı Gol | Yok", "Karşılıklı Gol Yok"]
];

const SAMPLE_KEYS = ["MS1", "MSX", "MS2", "A25Alt", "A25Ust", "KGVar", "KGYok"];

function normalize(value) {
  return String(value ?? "").normalize("NFC").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
}

function normalizeHeader(value) {
  return normalize(value).replace(/[ıİ]/g, "i");
}

function getValue(row, aliases) {
  for (const key of aliases) {
    if (row && row[key] !== undefined) return String(row[key] ?? "").trim();
  }
  const wanted = new Set(aliases.map(normalizeHeader));
  const prototype = row && Object.getPrototypeOf(row);
  const keys = row?.__exorCompact && prototype ? Object.getOwnPropertyNames(prototype) : Object.keys(row || {});
  for (const key of keys) {
    if (wanted.has(normalizeHeader(key))) return String(row[key] ?? "").trim();
  }
  return "";
}

function getMatchScore(row) {
  return getValue(row, ["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor"]);
}

export function isValidOdd(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return false;
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) && value > 1;
}

export function countFilledOdds(row) {
  const prototype = row && Object.getPrototypeOf(row);
  const keys = row?.__exorCompact && prototype
    ? Object.getOwnPropertyNames(prototype).filter(key => key.includes("|"))
    : Object.keys(row || {}).filter(key => key.includes("|"));
  let count = 0;
  for (const key of keys) if (isValidOdd(row[key])) count++;
  return count;
}

function parseDate(value) {
  const raw = String(value ?? "").trim();
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return match[1] + "-" + match[2].padStart(2, "0") + "-" + match[3].padStart(2, "0");
  match = raw.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (match) return match[3] + "-" + match[2].padStart(2, "0") + "-" + match[1].padStart(2, "0");
  return "";
}

function identityKeys(row) {
  const keys = [];
  const id = normalize(getValue(row, ["Maç ID", "Maç Id", "Maç id"]));
  const date = parseDate(getValue(row, ["Tarih"]));
  const home = normalize(getValue(row, ["Ev Sahibi"]));
  const away = normalize(getValue(row, ["Deplasman"]));
  if (id) keys.push("id:" + id);
  if (date && home && away) keys.push("match:" + date + "|" + home + "|" + away);
  return keys;
}

export function removeDuplicates(rows) {
  const source = Array.isArray(rows) ? rows : [];
  const seen = new Map();
  const cleaned = [];
  let removed = 0;

  for (const row of source) {
    const keys = identityKeys(row);
    const matched = [...new Set(keys.map(key => seen.get(key)).filter(Boolean))];

    if (!matched.length) {
      const group = { row, index: cleaned.length, odds: countFilledOdds(row), keys: new Set(keys) };
      cleaned.push(row);
      for (const key of keys) seen.set(key, group);
      continue;
    }

    removed += matched.length;
    const canonical = matched.reduce((best, group) => group.index < best.index ? group : best);
    const allGroups = [...matched];
    let bestRow = canonical.row;
    let bestOdds = canonical.odds;

    for (const group of allGroups) {
      if (group.odds > bestOdds) {
        bestRow = group.row;
        bestOdds = group.odds;
      }
      for (const key of group.keys) canonical.keys.add(key);
      if (group !== canonical) cleaned[group.index] = null;
    }

    const newOdds = countFilledOdds(row);
    if (newOdds > bestOdds) {
      bestRow = row;
      bestOdds = newOdds;
    }

    canonical.row = bestRow;
    canonical.odds = bestOdds;
    for (const key of keys) canonical.keys.add(key);
    cleaned[canonical.index] = bestRow;
    for (const key of canonical.keys) seen.set(key, canonical);
  }

  return { cleaned: cleaned.filter(Boolean), removed };
}

export function removeInvalidScores(rows) {
  const valid = [];
  let removed = 0;
  const breakdown = { missing: 0, malformed: 0, high: 0 };

  for (const row of Array.isArray(rows) ? rows : []) {
    const score = getMatchScore(row);
    if (!score) {
      removed++;
      breakdown.missing++;
      continue;
    }
    const match = score.match(/^(\d+)\s*[-:]\s*(\d+)$/);
    if (!match) {
      removed++;
      breakdown.malformed++;
      continue;
    }
    const home = Number(match[1]);
    const away = Number(match[2]);
    if (home >= 15 || away >= 15 || home + away >= 15) {
      removed++;
      breakdown.high++;
      continue;
    }
    valid.push(row);
  }

  return { valid, removed, breakdown };
}

function cloneWithMissingOdds(row, missing) {
  if (row?.__exorCompact) {
    const clone = Object.create(Object.getPrototypeOf(row));
    Object.defineProperty(clone, "__rowIndex", { value: row.__rowIndex, enumerable: false });
    Object.defineProperty(clone, "_missing_odds", { value: missing.join(","), enumerable: true, configurable: true, writable: true });
    return clone;
  }
  return { ...row, _missing_odds: missing.join(",") };
}

export function markMissingOdds(rows) {
  return (Array.isArray(rows) ? rows : []).map(row => {
    const missing = [];
    for (const aliases of ODDS_COLUMNS) {
      if (!isValidOdd(getValue(row, aliases))) missing.push(aliases[0]);
    }
    return cloneWithMissingOdds(row, missing);
  });
}

export function buildBacktestSamples(rows) {
  const samples = { MS1: [], MSX: [], MS2: [], A25Alt: [], A25Ust: [], KGVar: [], KGYok: [] };
  const columns = {
    MS1: ODDS_COLUMNS[0], MSX: ODDS_COLUMNS[1], MS2: ODDS_COLUMNS[2],
    A25Alt: ODDS_COLUMNS[3], A25Ust: ODDS_COLUMNS[4], KGVar: ODDS_COLUMNS[5], KGYok: ODDS_COLUMNS[6]
  };

  for (const row of Array.isArray(rows) ? rows : []) {
    for (const key of SAMPLE_KEYS) {
      if (isValidOdd(getValue(row, columns[key]))) samples[key].push(row);
    }
  }
  return samples;
}

// Asenkron sürüm: eşleştirme haritası tüm arşiv boyunca korunur; yalnızca
// belirli sürelerde makro görev kuyruğuna bırakılarak UI'a çizim/girdi fırsatı verilir.
const CLEANUP_SLICE_MS = 20;
const CLEANUP_PROGRESS_EVERY = 5000;

function yieldToBrowser() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function maybeYield(startedAt, index, total, onProgress, stage) {
  const reportIntervalReached = index > 0 && index % CLEANUP_PROGRESS_EVERY === 0;
  if (typeof performance !== "undefined" && performance.now() - startedAt >= CLEANUP_SLICE_MS) {
    return yieldToBrowser().then(() => {
      onProgress?.({ stage, processed: index, total });
      return performance.now();
    });
  }
  if (reportIntervalReached) onProgress?.({ stage, processed: index, total });
  return null;
}

export async function cleanArchiveRowsAsync(rows, onProgress) {
  const source = Array.isArray(rows) ? rows : [];
  const before = source.length;
  const seen = new Map();
  const deduplicatedRows = [];
  let duplicatesRemoved = 0;
  let sliceStarted = performance.now();

  for (let index = 0; index < source.length; index++) {
    const row = source[index];
    const keys = identityKeys(row);
    const matched = [...new Set(keys.map(key => seen.get(key)).filter(Boolean))];
    if (!matched.length) {
      const group = { row, index: deduplicatedRows.length, odds: countFilledOdds(row), keys: new Set(keys) };
      deduplicatedRows.push(row);
      for (const key of keys) seen.set(key, group);
    } else {
      duplicatesRemoved += matched.length;
      const canonical = matched.reduce((best, group) => group.index < best.index ? group : best);
      let bestRow = canonical.row;
      let bestOdds = canonical.odds;
      for (const group of matched) {
        if (group.odds > bestOdds) { bestRow = group.row; bestOdds = group.odds; }
        for (const key of group.keys) canonical.keys.add(key);
        if (group !== canonical) deduplicatedRows[group.index] = null;
      }
      const newOdds = countFilledOdds(row);
      if (newOdds > bestOdds) { bestRow = row; bestOdds = newOdds; }
      canonical.row = bestRow;
      canonical.odds = bestOdds;
      for (const key of keys) canonical.keys.add(key);
      deduplicatedRows[canonical.index] = bestRow;
      for (const key of canonical.keys) seen.set(key, canonical);
    }
    const pendingYield = maybeYield(sliceStarted, index + 1, source.length, onProgress, "Tekrarlar temizleniyor");
    if (pendingYield) sliceStarted = await pendingYield;
  }

  const uniqueRows = deduplicatedRows.filter(Boolean);
  const validRows = [];
  const breakdown = { missing: 0, malformed: 0, high: 0 };
  let invalidScoresRemoved = 0;
  sliceStarted = performance.now();
  for (let index = 0; index < uniqueRows.length; index++) {
    const row = uniqueRows[index];
    const score = getMatchScore(row);
    const match = score.match(/^(\d+)\s*[-:]\s*(\d+)$/);
    if (!score) { invalidScoresRemoved++; breakdown.missing++; }
    else if (!match) { invalidScoresRemoved++; breakdown.malformed++; }
    else {
      const home = Number(match[1]);
      const away = Number(match[2]);
      if (home >= 15 || away >= 15 || home + away >= 15) { invalidScoresRemoved++; breakdown.high++; }
      else validRows.push(row);
    }
    const pendingYield = maybeYield(sliceStarted, index + 1, uniqueRows.length, onProgress, "Skorlar doğrulanıyor");
    if (pendingYield) sliceStarted = await pendingYield;
  }

  const marked = [];
  let missingOdds = 0;
  sliceStarted = performance.now();
  for (let index = 0; index < validRows.length; index++) {
    const row = validRows[index];
    const missing = [];
    for (const aliases of ODDS_COLUMNS) if (!isValidOdd(getValue(row, aliases))) missing.push(aliases[0]);
    if (missing.length) missingOdds++;
    marked.push(cloneWithMissingOdds(row, missing));
    const pendingYield = maybeYield(sliceStarted, index + 1, validRows.length, onProgress, "Eksik oranlar işaretleniyor");
    if (pendingYield) sliceStarted = await pendingYield;
  }

  const samples = { MS1: [], MSX: [], MS2: [], A25Alt: [], A25Ust: [], KGVar: [], KGYok: [] };
  const columns = {
    MS1: ODDS_COLUMNS[0], MSX: ODDS_COLUMNS[1], MS2: ODDS_COLUMNS[2],
    A25Alt: ODDS_COLUMNS[3], A25Ust: ODDS_COLUMNS[4], KGVar: ODDS_COLUMNS[5], KGYok: ODDS_COLUMNS[6]
  };
  sliceStarted = performance.now();
  for (let index = 0; index < marked.length; index++) {
    const row = marked[index];
    for (const key of SAMPLE_KEYS) if (isValidOdd(getValue(row, columns[key]))) samples[key].push(row);
    const pendingYield = maybeYield(sliceStarted, index + 1, marked.length, onProgress, "Backtest örnekleri hazırlanıyor");
    if (pendingYield) sliceStarted = await pendingYield;
  }

  onProgress?.({ stage: "Temizleme tamamlandı", processed: before, total: before });
  return {
    rows: marked,
    report: {
      before,
      duplicatesRemoved,
      invalidScoresRemoved,
      invalidScoreBreakdown: breakdown,
      after: marked.length,
      missingOdds,
      missingOddsPreserved: true,
      backtestSamples: Object.fromEntries(Object.entries(samples).map(([key, sample]) => [key, sample.length]))
    },
    samples
  };
}

export async function buildBacktestSamplesAsync(rows, onProgress) {
  const source = Array.isArray(rows) ? rows : [];
  const samples = { MS1: [], MSX: [], MS2: [], A25Alt: [], A25Ust: [], KGVar: [], KGYok: [] };
  const columns = {
    MS1: ODDS_COLUMNS[0], MSX: ODDS_COLUMNS[1], MS2: ODDS_COLUMNS[2],
    A25Alt: ODDS_COLUMNS[3], A25Ust: ODDS_COLUMNS[4], KGVar: ODDS_COLUMNS[5], KGYok: ODDS_COLUMNS[6]
  };
  let sliceStarted = performance.now();
  for (let index = 0; index < source.length; index++) {
    const row = source[index];
    for (const key of SAMPLE_KEYS) if (isValidOdd(getValue(row, columns[key]))) samples[key].push(row);
    const pendingYield = maybeYield(sliceStarted, index + 1, source.length, onProgress, "Backtest örnekleri hazırlanıyor");
    if (pendingYield) sliceStarted = await pendingYield;
  }
  return samples;
}

export function cleanArchiveRows(rows) {
  const before = Array.isArray(rows) ? rows.length : 0;
  const deduplicated = removeDuplicates(rows);
  const scoreResult = removeInvalidScores(deduplicated.cleaned);
  const marked = markMissingOdds(scoreResult.valid);
  const samples = buildBacktestSamples(marked);
  const missingOdds = marked.reduce((count, row) => count + (row._missing_odds ? 1 : 0), 0);

  return {
    rows: marked,
    report: {
      before,
      duplicatesRemoved: deduplicated.removed,
      invalidScoresRemoved: scoreResult.removed,
      invalidScoreBreakdown: scoreResult.breakdown,
      after: marked.length,
      missingOdds,
      missingOddsPreserved: true,
      backtestSamples: Object.fromEntries(Object.entries(samples).map(([key, sample]) => [key, sample.length]))
    },
    samples
  };
}
