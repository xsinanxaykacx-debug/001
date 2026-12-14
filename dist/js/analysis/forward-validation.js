import { gruplar, cols } from "./groups.js";
import { wilsonInterval } from "../core/stats.js";

function parseOdds(value) {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) && number > 1 ? number : null;
}

function dateKey(value) {
  const raw = String(value ?? "").trim();
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) return Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
  match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  return match ? Number(match[3]) * 10000 + Number(match[2]) * 100 + Number(match[1]) : null;
}

function matchIdentity(row, index) {
  const id = String(row?.["Maç ID"] ?? row?.["Maç Id"] ?? "").trim();
  if (id) return "id:" + id;
  const fields = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman"];
  const key = fields.map(field => String(row?.[field] ?? "").trim().toLocaleLowerCase("tr-TR")).join("|");
  return key.replace(/\|+$/, "") === "" ? "row:" + index : "match:" + key;
}

function lowerBoundDate(items, targetDate) {
  let low = 0, high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (items[middle].date < targetDate) low = middle + 1;
    else high = middle;
  }
  return low;
}

function aggregate() {
  return { matches: 0, hits: 0, brier: 0, marketBrier: 0, logLoss: 0, sampleTotal: 0, bets: 0, betWins: 0, profit: 0 };
}

function finishAggregate(value) {
  const accuracy = value.matches ? value.hits / value.matches : null;
  const brier = value.matches ? value.brier / value.matches : null;
  const marketBrier = value.matches ? value.marketBrier / value.matches : null;
  const interval = value.matches ? wilsonInterval(value.hits, value.matches) : null;
  return {
    matches: value.matches,
    hits: value.hits,
    accuracy,
    accuracyInterval: interval,
    brier,
    marketBrier,
    brierSkill: brier !== null && marketBrier > 0 ? 1 - brier / marketBrier : null,
    logLoss: value.matches ? value.logLoss / value.matches : null,
    averageSimilarMatches: value.matches ? value.sampleTotal / value.matches : 0,
    bets: value.bets,
    betWins: value.betWins,
    profit: value.profit,
    roi: value.bets ? value.profit / value.bets * 100 : null
  };
}

/**
 * Walk-forward similarity validation:
 * - deduplicates matches;
 * - only uses completed matches strictly before the target calendar day;
 * - matches the complete odds vector for the selected market;
 * - calculates probabilities with Laplace smoothing;
 * - compares the model against de-vigged market probabilities.
 */
export async function runForwardSimilarityTest(rows, options = {}) {
  if (!Array.isArray(rows)) throw new TypeError("İleri test için arşiv satırları dizi olmalıdır.");
  const group = gruplar.find(item => item.id === options.groupId);
  if (!group || group.keys.length < 2) {
    throw new TypeError("Seçilen market grubu ileri test için desteklenmiyor.");
  }

  const tolerance = Math.max(0, Number(options.tolerance ?? 0.05));
  const minSample = Math.max(2, Math.floor(Number(options.minSample ?? 20)));
  const initialTrainSize = Math.max(1, Math.floor(Number(options.initialTrainSize ?? 1000)));
  const maxTestMatches = Math.max(0, Math.floor(Number(options.maxTestMatches ?? 5000)));
  const minEdge = Math.max(0, Number(options.minEdge ?? 0.03));
  const scope = options.scope ?? (options.sameLeagueOnly ? "season" : "all");
  if (!["all", "league", "season"].includes(scope)) throw new TypeError("Geçersiz lig kapsamı.");
  if (![tolerance, minSample, initialTrainSize, maxTestMatches, minEdge].every(Number.isFinite)) {
    throw new TypeError("İleri test ayarları geçerli sayılar olmalıdır.");
  }

  const seen = new Set();
  const eligible = [];
  rows.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const identity = matchIdentity(row, index);
    if (seen.has(identity)) return;
    seen.add(identity);
    const date = dateKey(row["Tarih"]);
    if (date === null) return;
    const odds = group.keys.map(key => parseOdds(row[cols[key]]));
    const actual = group.getOutcome(row);
    if (odds.some(value => value === null) || !group.outcomes.includes(actual)) return;
    eligible.push({ row, index, date, odds, actual });
  });
  eligible.sort((a, b) => a.date - b.date || a.index - b.index);

  if (eligible.length <= initialTrainSize) {
    throw new Error(`Bu markette ${eligible.length.toLocaleString("tr-TR")} geçerli maç var. İleri test için başlangıç eğitim sayısını düşürün.`);
  }

  const cutoffDate = eligible[initialTrainSize - 1].date;
  let testRows = eligible.filter(item => item.date > cutoffDate);
  if (maxTestMatches > 0 && testRows.length > maxTestMatches) testRows = testRows.slice(-maxTestMatches);
  if (!testRows.length) throw new Error("Başlangıç eğitim döneminden sonra test edilecek maç bulunamadı.");

  const lastTestDate = testRows[testRows.length - 1].date;
  const latestTrainingIndex = lowerBoundDate(eligible, lastTestDate) - 1;
  const latestTrainingDateForLastTest = latestTrainingIndex >= 0 ? eligible[latestTrainingIndex].date : null;

  const bucketWidth = tolerance > 0 ? tolerance : 0.01;
  const bucketRadius = Math.ceil(tolerance / bucketWidth) + 1;
  const buckets = new Map();
  const leagueNameKey = row => String(row?.["Lig/Sezon"] ?? "").trim().toLocaleLowerCase("tr-TR").replace(/\s+\d{4}(?:\/\d{4})?$/, "");
  const seasonKey = row => String(row?.["Lig/Sezon"] ?? "").trim().toLocaleLowerCase("tr-TR");
  const scopeKey = row => scope === "season" ? seasonKey(row) : scope === "league" ? leagueNameKey(row) : "";
  for (const item of eligible) {
    const bucket = Math.floor(item.odds[0] / bucketWidth);
    const key = scope === "all" ? String(bucket) : `${scopeKey(item.row)}\u001f${bucket}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }

  const total = aggregate();
  const leagueStats = new Map();
  const yearStats = new Map();
  const calibration = Array.from({ length: 10 }, (_, index) => ({ band: `${index * 10}–${(index + 1) * 10}%`, count: 0, confidence: 0, hits: 0 }));
  let processed = 0;
  let belowMinimumSampleCount = 0;
  let totalSimilarAcrossTests = 0;
  let maxSimilarMatches = 0;

  for (const target of testRows) {
    const counts = new Array(group.outcomes.length).fill(0);
    let similar = 0;
    const centerBucket = Math.floor(target.odds[0] / bucketWidth);

    const targetScopeKey = scopeKey(target.row);
    for (let offset = -bucketRadius; offset <= bucketRadius; offset++) {
      const bucket = centerBucket + offset;
      const key = scope === "all" ? String(bucket) : `${targetScopeKey}\u001f${bucket}`;
      const candidates = buckets.get(key);
      if (!candidates) continue;
      const limit = lowerBoundDate(candidates, target.date);
      for (let index = 0; index < limit; index++) {
        const candidate = candidates[index];

        let matches = true;
        for (let oddsIndex = 0; oddsIndex < target.odds.length; oddsIndex++) {
          if (Math.abs(candidate.odds[oddsIndex] - target.odds[oddsIndex]) > tolerance + 1e-9) {
            matches = false;
            break;
          }
        }
        if (!matches) continue;
        const outcomeIndex = group.outcomes.indexOf(candidate.actual);
        if (outcomeIndex >= 0) {
          counts[outcomeIndex]++;
          similar++;
        }
      }
    }

    totalSimilarAcrossTests += similar;
    maxSimilarMatches = Math.max(maxSimilarMatches, similar);
    if (similar < minSample) belowMinimumSampleCount++;

    if (similar >= minSample) {
      const probabilities = counts.map(count => (count + 1) / (similar + group.outcomes.length));
      let predictedIndex = 0;
      for (let index = 1; index < probabilities.length; index++) {
        if (probabilities[index] > probabilities[predictedIndex]) predictedIndex = index;
      }

      const implied = target.odds.map(odd => 1 / odd);
      const impliedTotal = implied.reduce((sum, value) => sum + value, 0);
      const marketProbabilities = implied.map(value => value / impliedTotal);
      const actualIndex = group.outcomes.indexOf(target.actual);
      const predictedProbability = probabilities[predictedIndex];
      const predictedOdds = target.odds[predictedIndex];
      const hit = predictedIndex === actualIndex;
      const brier = probabilities.reduce((sum, probability, index) => sum + (probability - (index === actualIndex ? 1 : 0)) ** 2, 0) / probabilities.length;
      const marketBrier = marketProbabilities.reduce((sum, probability, index) => sum + (probability - (index === actualIndex ? 1 : 0)) ** 2, 0) / marketProbabilities.length;
      const logLoss = -Math.log(Math.max(1e-15, probabilities[actualIndex]));
      const edge = predictedProbability - marketProbabilities[predictedIndex];
      const takeBet = edge >= minEdge;
      const profit = takeBet ? (hit ? predictedOdds - 1 : -1) : 0;

      total.matches++;
      if (hit) total.hits++;
      total.brier += brier;
      total.marketBrier += marketBrier;
      total.logLoss += logLoss;
      total.sampleTotal += similar;
      if (takeBet) {
        total.bets++;
        if (hit) total.betWins++;
        total.profit += profit;
      }

      const league = String(target.row["Lig/Sezon"] || "Lig bilgisi yok").trim();
      const year = String(Math.floor(target.date / 10000));
      for (const [map, key] of [[leagueStats, league], [yearStats, year]]) {
        if (!map.has(key)) map.set(key, aggregate());
        const stat = map.get(key);
        stat.matches++;
        if (hit) stat.hits++;
        stat.brier += brier;
        stat.marketBrier += marketBrier;
        stat.logLoss += logLoss;
        stat.sampleTotal += similar;
        if (takeBet) {
          stat.bets++;
          if (hit) stat.betWins++;
          stat.profit += profit;
        }
      }

      const calibrationIndex = Math.min(9, Math.floor(predictedProbability * 10));
      calibration[calibrationIndex].count++;
      calibration[calibrationIndex].confidence += predictedProbability;
      if (hit) calibration[calibrationIndex].hits++;
    }

    processed++;
    if (typeof options.onProgress === "function" && (processed % 50 === 0 || processed === testRows.length)) {
      options.onProgress({ processed, total: testRows.length });
    }
    if (processed % 100 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }

  const calibrationRows = calibration.filter(item => item.count).map(item => ({
    band: item.band,
    count: item.count,
    averageConfidence: item.confidence / item.count,
    hitRate: item.hits / item.count
  }));

  return {
    group: { id: group.id, title: group.title, outcomes: [...group.outcomes] },
    settings: { tolerance, minSample, initialTrainSize, maxTestMatches, minEdge, scope },
    archiveEligible: eligible.length,
    trainingCutoffDate: String(cutoffDate),
    latestTrainingDateForLastTest: latestTrainingDateForLastTest === null ? "" : String(latestTrainingDateForLastTest),
    testCount: testRows.length,
    predictedTestCount: total.matches,
    belowMinimumSampleCount,
    averageSimilarMatchesAcrossTests: testRows.length ? totalSimilarAcrossTests / testRows.length : 0,
    maxSimilarMatches,
    testStart: String(testRows[0].row["Tarih"] || ""),
    testEnd: String(testRows[testRows.length - 1].row["Tarih"] || ""),
    sameCalendarDayExcluded: true,
    ...finishAggregate(total),
    leagues: Array.from(leagueStats, ([name, stats]) => ({ name, ...finishAggregate(stats) })).sort((a, b) => b.matches - a.matches),
    years: Array.from(yearStats, ([name, stats]) => ({ name, ...finishAggregate(stats) })).sort((a, b) => a.name.localeCompare(b.name)),
    calibration: calibrationRows
  };
}
