import { CSV_ROWS, CSV_COLS, csvYukle, getCSVRowStore } from "../data/csv-loader.js?v=20261211-12";
import { createArchiveDatabase, getArchiveDatabaseMeta, queryCandidates } from "../data/sqlite.js?v=20261211-44";
import { cols, gruplar } from "./groups.js";
import { wilsonInterval } from "../core/stats.js";

const DEFAULTS = Object.freeze({ market: "MS1", sampleSize: 10000, minOdds: 1.5, maxOdds: 10, useSQLite: true, tolerance: 0.05, minSimilar: 20 });
const META_COLUMNS = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "Ma\u00e7 ID"];

function parseOdds(value) {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) && number > 1 && number < 10000 ? number : null;
}

function dateKey(value) {
  const raw = String(value ?? "").trim();
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) return Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
  match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  return match ? Number(match[3]) * 10000 + Number(match[2]) * 100 + Number(match[1]) : null;
}

function monthKey(value) {
  const raw = String(value ?? "").trim();
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})/);
  if (match) return match[1] + "-" + String(Number(match[2])).padStart(2, "0");
  match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  return match ? match[3] + "-" + String(Number(match[2])).padStart(2, "0") : "";
}

function identity(row, index) {
  const id = String(row?.["Ma\u00e7 ID"] ?? row?.["Ma\u00e7 Id"] ?? row?.["Etkinlik ID"] ?? "").trim();
  if (id) return "id:" + id;
  const fields = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman"].map(key => String(row?.[key] ?? "").trim().toLocaleLowerCase("tr-TR"));
  return fields.some(Boolean) ? "match:" + fields.join("|") : "row:" + index;
}

function collectEligibleRows(rows, group, market) {
  const seen = new Set();
  const eligible = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row || typeof row !== "object") continue;
    const date = dateKey(row["Tarih"]);
    if (date === null) continue;
    const selectedOdd = parseOdds(row[cols[market]]);
    if (selectedOdd === null) continue;
    const odds = [selectedOdd];
    const actual = group.getOutcome(row);
    if (!group.outcomes.includes(actual)) continue;
    const id = identity(row, index);
    if (seen.has(id)) continue;
    seen.add(id);
    eligible.push({ row, index, date, month: monthKey(row["Tarih"]), odds, actual, league: String(row["Lig/Sezon"] || "Lig bilgisi yok").trim() || "Lig bilgisi yok" });
  }
  eligible.sort((a, b) => a.date - b.date || a.index - b.index);
  return eligible;
}

function scanCandidateCount(rows, group, market) {
  let count = 0;
  for (const row of rows) {
    if (!row || dateKey(row["Tarih"]) === null) continue;
    if (parseOdds(row[cols[market]]) === null) continue;
    if (group.outcomes.includes(group.getOutcome(row))) count++;
  }
  return count;
}



async function getSourceRows(group, market, options, onProgress) {
  if (Array.isArray(options.rows)) return { rows: options.rows, source: "Test / sağlanan satırlar", performance: null };
  if (!Array.isArray(CSV_ROWS)) await csvYukle();
  const csvRows = CSV_ROWS || [];
  if (!options.useSQLite || !csvRows.length) return { rows: csvRows, source: "CSV", performance: { csvRows: csvRows.length } };

  let buildMs = 0;
  try {
    if (!getArchiveDatabaseMeta() || getArchiveDatabaseMeta().rowCount !== csvRows.length || getArchiveDatabaseMeta().columnCount !== CSV_COLS.length) {
      if (typeof window.initSqlJs !== "function") throw new Error("sql.js yüklenmemiş");
      const buildStarted = performance.now();
      await createArchiveDatabase(csvRows, CSV_COLS, (done, total) => {
        if (typeof onProgress === "function" && (done === total || done % 10000 === 0)) onProgress({ stage: "sqlite", processed: done, total, message: "SQLite hazırlanıyor: " + done.toLocaleString("tr-TR") + " / " + total.toLocaleString("tr-TR") });
      },null,{rowStore:getCSVRowStore()});
      buildMs = performance.now() - buildStarted;
    }

    const selectedColumns = [...new Set([...META_COLUMNS, cols[market]])].filter(column => CSV_COLS.includes(column));
    const oddsColumn = cols[market];

    const csvStarted = performance.now();
    const csvCandidateCount = scanCandidateCount(csvRows, group, market);
    const csvScanMs = performance.now() - csvStarted;
    const sqliteStarted = performance.now();
    const sqlRows = queryCandidates({ marketColumn: oddsColumn, columns: selectedColumns });
    const sqliteQueryMs = performance.now() - sqliteStarted;
    const performanceStats = { csvRows: csvRows.length, csvCandidateCount, csvScanMs, sqliteRows: sqlRows.length, sqliteQueryMs, buildMs, speedup: sqliteQueryMs > 0 ? csvScanMs / sqliteQueryMs : null };
    if (sqliteQueryMs > csvScanMs) return { rows: csvRows, source: "CSV (SQLite sorgusu daha yavaş)", performance: performanceStats };
    return { rows: sqlRows, source: "SQLite", performance: performanceStats };
  } catch (error) {
    return { rows: csvRows, source: "CSV (SQLite kullanılamadı)", performance: { csvRows: csvRows.length, fallbackReason: error?.message || String(error) } };
  }
}

function lowerBound(values, target) {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function upperBound(values, target) {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] <= target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function fenwickAdd(tree, index, value) {
  for (let position = index + 1; position < tree.length; position += position & -position) tree[position] += value;
}

function fenwickPrefix(tree, count) {
  let total = 0;
  for (let position = count; position > 0; position -= position & -position) total += tree[position];
  return total;
}

function uniqueWinner(counts) {
  let winner = -1, highest = 0, tied = false;
  for (let index = 0; index < counts.length; index++) {
    if (counts[index] > highest) { highest = counts[index]; winner = index; tied = false; }
    else if (counts[index] === highest && highest > 0) tied = true;
  }
  return highest > 0 && !tied ? winner : -1;
}

function summarizeBets(bets) {
  const count = bets.length;
  const wins = bets.reduce((sum, bet) => sum + Number(bet.won), 0);
  const profit = bets.reduce((sum, bet) => sum + (bet.won ? bet.odds - 1 : -1), 0);
  const avgOdds = count ? bets.reduce((sum, bet) => sum + bet.odds, 0) / count : 0;
  const winRate = count ? wins / count : 0;
  const winningOdds = bets.filter(bet => bet.won).map(bet => bet.odds);
  const losingCount = count - wins;
  const derivative = fraction => winningOdds.reduce((sum, odd) => sum + (odd - 1) / (1 + fraction * (odd - 1)), 0) - losingCount / (1 - fraction);
  let kelly = 0;
  if (count && derivative(0) > 1e-12) {
    let low = 0, high = 0.999999;
    for (let step = 0; step < 64; step++) {
      const middle = (low + high) / 2;
      if (derivative(middle) > 0) low = middle;
      else high = middle;
    }
    kelly = (low + high) / 2;
  }
  let balance = 0, peak = 0, maxDrawdown = 0;
  for (const bet of bets) {
    balance += bet.won ? bet.odds - 1 : -1;
    if (balance > peak) peak = balance;
    maxDrawdown = Math.max(maxDrawdown, peak - balance);
  }
  return { bets: count, wins, losses: count - wins, winRate: winRate * 100, profit, roi: count ? profit / count * 100 : 0, avgOdds, kelly, maxDrawdown, confidenceInterval: count ? wilsonInterval(wins, count) : null };
}

function groupBets(bets, keyFn, keyName) {
  const map = new Map();
  for (const bet of bets) {
    const key = keyFn(bet);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(bet);
  }
  return Array.from(map, ([key, items]) => ({ [keyName]: key, ...summarizeBets(items) }));
}

export async function runBacktest(options = {}) {
  const settings = { ...DEFAULTS, ...options };
  const market = String(settings.market || DEFAULTS.market);
  const selectionGroup = gruplar.find(group => group.keys.includes(market));
  if (!selectionGroup) throw new TypeError("Geçersiz backtest marketi: " + market);
  const selectedIndex = selectionGroup.keys.indexOf(market);
  const sampleSize = Math.max(1, Math.floor(Number(settings.sampleSize)));
  const minOdds = Number(settings.minOdds), maxOdds = Number(settings.maxOdds);
  const tolerance = Number(settings.tolerance), minSimilar = Math.max(2, Math.floor(Number(settings.minSimilar)));
  if (![sampleSize, minOdds, maxOdds, tolerance, minSimilar].every(Number.isFinite) || minOdds <= 1 || maxOdds < minOdds || tolerance < 0) throw new TypeError("Backtest ayarları geçerli değil.");
  const progress = typeof settings.onProgress === "function" ? settings.onProgress : null;
  const sourceResult = await getSourceRows(selectionGroup, market, settings, progress);
  const eligible = collectEligibleRows(sourceResult.rows, selectionGroup, market);
  const targetPool = eligible.filter(item => item.odds[0] >= minOdds && item.odds[0] <= maxOdds);
  if (!targetPool.length) throw new Error("Seçilen market ve oran aralığında geçerli maç bulunamadı.");
  const targets = targetPool.slice(-sampleSize);

  const oddsScale = 10000;
  const oddsCoordinates = [...new Set(eligible.map(item => Math.round(item.odds[0] * oddsScale)))].sort((a, b) => a - b);
  const coordinateIndex = new Map(oddsCoordinates.map((value, index) => [value, index]));
  const outcomeTrees = selectionGroup.outcomes.map(() => new Int32Array(oddsCoordinates.length + 1));
  let trainingCursor = 0;

  const bets = [];
  let predictions = 0, predictionWins = 0, skippedInsufficient = 0, skippedTies = 0;
  for (let index = 0; index < targets.length; index++) {
    const target = targets[index];
    while (trainingCursor < eligible.length && eligible[trainingCursor].date < target.date) {
      const candidate = eligible[trainingCursor++];
      const outcomeIndex = selectionGroup.outcomes.indexOf(candidate.actual);
      if (outcomeIndex < 0) continue;
      const coordinate = Math.round(candidate.odds[0] * oddsScale);
      fenwickAdd(outcomeTrees[outcomeIndex], coordinateIndex.get(coordinate), 1);
    }

    const lowerOdds = Math.ceil((target.odds[0] - tolerance - 1e-9) * oddsScale);
    const upperOdds = Math.floor((target.odds[0] + tolerance + 1e-9) * oddsScale);
    const lowerIndex = lowerBound(oddsCoordinates, lowerOdds);
    const upperIndex = upperBound(oddsCoordinates, upperOdds);
    const counts = outcomeTrees.map(tree => fenwickPrefix(tree, upperIndex) - fenwickPrefix(tree, lowerIndex));
    const similarMatches = counts.reduce((sum, value) => sum + value, 0);

    if (similarMatches < minSimilar) skippedInsufficient++;
    else {
      const predictedIndex = uniqueWinner(counts);
      if (predictedIndex < 0) skippedTies++;
      else {
        predictions++;
        const predictedOutcome = selectionGroup.outcomes[predictedIndex];
        const hit = predictedOutcome === target.actual;
        if (hit) predictionWins++;
        if (predictedOutcome === selectionGroup.outcomes[selectedIndex]) {
          bets.push({ date: target.date, month: target.month, league: target.league, odds: target.odds[0], won: target.actual === selectionGroup.outcomes[selectedIndex], similarMatches });
        }
      }
    }

    if (progress && (index % 50 === 0 || index === targets.length - 1)) progress({ stage: "backtest", processed: index + 1, total: targets.length, percent: (index + 1) / targets.length * 100, message: "Backtest: " + (index + 1).toLocaleString("tr-TR") + " / " + targets.length.toLocaleString("tr-TR") + " maç" });
    if (index % 200 === 199) await new Promise(resolve => setTimeout(resolve, 0));
  }

  const metrics = summarizeBets(bets);
  const monthly = groupBets(bets, bet => bet.month || "Tarih yok", "month").sort((a, b) => a.month.localeCompare(b.month));
  const byLeague = groupBets(bets, bet => bet.league, "league").sort((a, b) => b.roi - a.roi || b.bets - a.bets);
  const ci = metrics.confidenceInterval;
  return {
    market, marketLabel: selectionGroup.title + " · " + selectionGroup.outcomes[selectedIndex], sampleSize: targets.length, requestedSampleSize: sampleSize,
    eligibleMatches: eligible.length, availableMatches: targetPool.length, predictions, predictionWins, predictionAccuracy: predictions ? predictionWins / predictions * 100 : 0,
    skippedInsufficient, skippedTies, ...metrics, monthly, byLeague,
    confidenceHalfWidth: ci ? (ci[1] - ci[0]) / 2 : null,
    settings: { minOdds, maxOdds, tolerance, minSimilar, useSQLite: Boolean(settings.useSQLite) },
    source: sourceResult.source, sourcePerformance: sourceResult.performance,
    leakageControl: { chronological: true, trainingDateStrictlyBeforeTargetDate: true, sameDayMatchesExcluded: true }
  };
}

export const BACKTEST_DEFAULTS = DEFAULTS;
