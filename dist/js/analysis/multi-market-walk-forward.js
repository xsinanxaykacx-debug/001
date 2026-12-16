import { getMarketTarget } from "./market-targets.js?v=20261216-1";

const FEATURE_COUNT = 12;
const DEFAULT_MARKETS = ["iy", "kg", "au05", "au15", "au25", "au35"];
const MARKET_TITLES = {
  iy: "İY 1X2",
  kg: "KG Var/Yok",
  au05: "Maç 0,5 Alt/Üst",
  au15: "Maç 1,5 Alt/Üst",
  au25: "Maç 2,5 Alt/Üst",
  au35: "Maç 3,5 Alt/Üst"
};

function normalizeHeader(input) {
  return String(input ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

const rowHeaderLookups = new WeakMap();

function readField(row, aliases) {
  if (!row || typeof row !== "object") return "";
  for (const alias of aliases) {
    const direct = String(row[alias] ?? "").trim();
    if (direct) return direct;
  }
  const compact = Boolean(row.__exorCompact);
  const cacheKey = compact ? Object.getPrototypeOf(row) : row;
  let lookup = rowHeaderLookups.get(cacheKey);
  if (!lookup) {
    const headers = compact ? Object.getOwnPropertyNames(cacheKey) : Object.keys(row);
    lookup = new Map(headers.map(key => [normalizeHeader(key), key]));
    rowHeaderLookups.set(cacheKey, lookup);
  }
  for (const alias of aliases) {
    const actual = lookup.get(normalizeHeader(alias));
    if (actual) {
      const found = String(row[actual] ?? "").trim();
      if (found) return found;
    }
  }
  return "";
}


function parseDate(input) {
  const text = String(input ?? "").trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return match[1] + "-" + match[2].padStart(2, "0") + "-" + match[3].padStart(2, "0");
  match = text.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  return match ? match[3] + "-" + match[2].padStart(2, "0") + "-" + match[1].padStart(2, "0") : "";
}

function parseScore(input) {
  const match = String(input ?? "").trim().match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
  if (!match) return null;
  const home = Number(match[1]), away = Number(match[2]);
  return home < 15 && away < 15 && home + away < 15 ? { home, away } : null;
}

function parseOdds(row) {
  const aliases = [
    ["Maç Sonucu | 1", "Maç Sonucu 1", "MS1", "MS 1", "MS 1 Oranı", "Maç Sonucu Oran 1"],
    ["Maç Sonucu | X", "Maç Sonucu X", "MSX", "MS X", "MS X Oranı", "Maç Sonucu Oran X"],
    ["Maç Sonucu | 2", "Maç Sonucu 2", "MS2", "MS 2", "MS 2 Oranı", "Maç Sonucu Oran 2"]
  ];
  const values = aliases.map(keys => Number(readField(row, keys).replace(",", ".")));
  if (values.some(value => !Number.isFinite(value) || value <= 1)) return null;
  const inverse = values.map(value => 1 / value);
  const total = inverse.reduce((sum, value) => sum + value, 0);
  return inverse.map(value => value / total);
}

function normalizeTeam(input) {
  return String(input ?? "").normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
}

function parseTime(input) {
  const match = String(input ?? "").trim().match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function historySummary(history) {
  let goals = 0, wins = 0, draws = 0, losses = 0;
  for (const match of history) {
    goals += match.gf;
    if (match.result === "W") wins++;
    else if (match.result === "D") draws++;
    else losses++;
  }
  return { averageGoals: history.length ? goals / history.length : 1.2, wins, draws, losses };
}

function makeFeatures(homeHistory, awayHistory, odds) {
  const home = historySummary(homeHistory), away = historySummary(awayHistory);
  return [
    1, home.averageGoals, away.averageGoals,
    home.wins, home.draws, home.losses,
    away.wins, away.draws, away.losses,
    odds[0], odds[1], odds[2]
  ];
}

function addResult(historyMap, team, gf, ga) {
  if (!team) return;
  const history = historyMap.get(team) || [];
  history.push({ gf, result: gf > ga ? "W" : gf === ga ? "D" : "L" });
  if (history.length > 5) history.shift();
  historyMap.set(team, history);
}

function buildRows(rows, cutoffDate, marketIds) {
  const records = [];
  const dateCounts = new Map();
  const diagnostics = Object.fromEntries(marketIds.map(id => [id, {
    eligible: 0, missingTarget: 0, missingOdds: 0, invalidDateOrTeams: 0
  }]));
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const dateKey = parseDate(readField(row, ["Tarih", "Maç Tarihi", "Date"]));
    const homeName = readField(row, ["Ev Sahibi", "Ev Sahibi Takım", "Ev Takım", "Home"]);
    const awayName = readField(row, ["Deplasman", "Deplasman Takım", "Konuk Takım", "Away"]);
    if (!dateKey || !homeName || !awayName) {
      for (const id of marketIds) diagnostics[id].invalidDateOrTeams++;
      continue;
    }
    if (dateKey >= cutoffDate) continue;
    const fullScoreText = readField(row, [
      "Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor"
    ]);
    const halfScoreText = readField(row, ["1y Skor", "İY Skor", "1. Yarı Skor", "HT Skor"]);
    const fullScore = parseScore(fullScoreText);
    // Keep fold boundaries aligned with the existing MS dataset: valid FT-score archive rows.
    if (fullScore) dateCounts.set(dateKey, (dateCounts.get(dateKey) || 0) + 1);
    const targets = Object.create(null);
    const targetRow = { "Ms Skor": fullScoreText, "1y Skor": halfScoreText };
    for (const id of marketIds) {
      const target = getMarketTarget(targetRow, id);
      targets[id] = target;
      if (target == null) diagnostics[id].missingTarget++;
      else diagnostics[id].eligible++;
    }
    const odds = parseOdds(row);
    if (!odds) for (const id of marketIds) diagnostics[id].missingOdds++;
    records.push({
      index, row, dateKey, timeMinutes: parseTime(readField(row, ["Saat"])),
      home: normalizeTeam(homeName), away: normalizeTeam(awayName),
      fullScore, targets, odds,
      matchKey: readField(row, ["Maç ID"]) || [dateKey, homeName, awayName, index].join("|")
    });
  }
  records.sort((a, b) => a.dateKey.localeCompare(b.dateKey) ||
    a.timeMinutes - b.timeMinutes || a.index - b.index);
  return { records, dateCounts, diagnostics, cutoffDate };
}

function makeFoldBoundaries(dateCounts, cutoffDate, foldCount) {
  const dates = Array.from(dateCounts, ([dateKey, matches]) => ({ dateKey, matches }))
    .filter(item => item.dateKey < cutoffDate).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  if (dates.length < foldCount + 1) return null;
  const total = dates.reduce((sum, item) => sum + item.matches, 0);
  const boundaries = [];
  let cursor = 0, seen = 0;
  for (let block = 1; block < foldCount + 1; block++) {
    const target = total * block / (foldCount + 1);
    const maxCursor = dates.length - (foldCount + 1 - block);
    while (cursor < maxCursor && seen < target) seen += dates[cursor++].matches;
    if (cursor >= dates.length) return null;
    boundaries.push(dates[cursor].dateKey);
  }
  return {
    trainingStartDate: dates[0].dateKey,
    boundaries,
    trainingEndDate: dates.at(-1).dateKey,
    dates
  };
}

function makeMarketSamples(records, marketId, cutoffDate) {
  const history = new Map();
  const samples = [];
  for (let start = 0; start < records.length;) {
    let end = start + 1;
    const dateKey = records[start].dateKey;
    while (end < records.length && records[end].dateKey === dateKey) end++;
    for (let index = start; index < end; index++) {
      const record = records[index];
      const label = record.targets[marketId];
      if (label == null) continue;
      if (!record.odds) continue;
      samples.push({
        dateKey, matchKey: record.matchKey, label,
        features: makeFeatures(
          history.get(record.home) || [],
          history.get(record.away) || [],
          record.odds
        )
      });
    }
    // Only completed full-time scores update team form, after all same-day features exist.
    for (let index = start; index < end; index++) {
      const record = records[index];
      if (!record.fullScore) continue;
      addResult(history, record.home, record.fullScore.home, record.fullScore.away);
      addResult(history, record.away, record.fullScore.away, record.fullScore.home);
    }
    start = end;
  }
  return samples;
}

async function trainLogistic(features, labels, classCount, {
  epochs = 10, learningRate = 0.018, l2 = 0.00005
} = {}) {
  const count = labels.length;
  if (!count || features.length !== count * FEATURE_COUNT) throw new Error("Eğitim verisi boş veya hatalı.");
  const means = new Float64Array(FEATURE_COUNT), scales = new Float64Array(FEATURE_COUNT);
  for (let i = 0; i < count; i++) for (let j = 1; j < FEATURE_COUNT; j++) means[j] += features[i * FEATURE_COUNT + j];
  for (let j = 1; j < FEATURE_COUNT; j++) means[j] /= count;
  for (let i = 0; i < count; i++) for (let j = 1; j < FEATURE_COUNT; j++) {
    const delta = features[i * FEATURE_COUNT + j] - means[j];
    scales[j] += delta * delta;
  }
  for (let j = 1; j < FEATURE_COUNT; j++) scales[j] = Math.sqrt(scales[j] / count) || 1;
  scales[0] = 1;
  const weights = new Float64Array(classCount * FEATURE_COUNT);
  const order = Uint32Array.from({ length: count }, (_, index) => index);
  const normalized = new Float64Array(FEATURE_COUNT);
  let seed = 0x5f3759df;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const rate = learningRate / (1 + epoch * 0.12);
    for (let position = 0; position < count; position++) {\n      const sampleIndex = order[position];
      const offset = sampleIndex * FEATURE_COUNT;
      for (let j = 0; j < FEATURE_COUNT; j++) normalized[j] = (features[offset + j] - means[j]) / scales[j];
      const logits = new Array(classCount).fill(0);
      for (let c = 0; c < classCount; c++) for (let j = 0; j < FEATURE_COUNT; j++) {
        logits[c] += weights[c * FEATURE_COUNT + j] * normalized[j];
      }
      const max = Math.max(...logits);
      const exp = logits.map(value => Math.exp(value - max));
      const total = exp.reduce((sum, value) => sum + value, 0);
      for (let c = 0; c < classCount; c++) {
        const error = exp[c] / total - (labels[sampleIndex] === c ? 1 : 0);
        for (let j = 0; j < FEATURE_COUNT; j++) {
          const wi = c * FEATURE_COUNT + j;
          weights[wi] -= rate * (error * normalized[j] + l2 * weights[wi]);
        }
      }
      if (position > 0 && position % 8192 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  }
  return { weights, means, scales, classCount };
}

function predict(model, features) {
  const logits = new Array(model.classCount).fill(0);
  for (let c = 0; c < model.classCount; c++) for (let j = 0; j < FEATURE_COUNT; j++) {
    logits[c] += model.weights[c * FEATURE_COUNT + j] *
      ((features[j] - model.means[j]) / model.scales[j]);
  }
  const max = Math.max(...logits), exp = logits.map(value => Math.exp(value - max));
  const total = exp.reduce((sum, value) => sum + value, 0);
  return exp.map(value => value / total);
}

function evaluate(samples, model) {
  const count = samples.length;
  if (!count) return { count: 0, accuracy: null, logLoss: null, brier: null, ece: null };
  const bins = Array.from({ length: 10 }, () => ({ count: 0, confidence: 0, correct: 0 }));
  let correct = 0, logLoss = 0, brier = 0;
  for (const sample of samples) {
    const probabilities = predict(model, sample.features);
    let predicted = 0;
    for (let c = 1; c < probabilities.length; c++) if (probabilities[c] > probabilities[predicted]) predicted = c;
    const confidence = probabilities[predicted], isCorrect = predicted === sample.label;
    if (isCorrect) correct++;
    const bin = bins[Math.min(9, Math.floor(confidence * 10))];
    bin.count++; bin.confidence += confidence; if (isCorrect) bin.correct++;
    logLoss -= Math.log(Math.max(1e-12, probabilities[sample.label]));
    for (let c = 0; c < probabilities.length; c++) {
      const difference = probabilities[c] - (sample.label === c ? 1 : 0);
      brier += difference * difference;
    }
  }
  const ece = bins.reduce((sum, bin) => sum + (bin.count / count) *
    (bin.count ? Math.abs(bin.confidence / bin.count - bin.correct / bin.count) : 0), 0);
  return {
    count, accuracy: correct / count, logLoss: logLoss / count,
    brier: brier / count, ece,
    calibrationBins: bins.map(bin => ({
      count: bin.count, confidenceSum: bin.confidence, correct: bin.correct
    }))
  };
}

function flatten(samples) {
  return {
    x: Float32Array.from(samples.flatMap(sample => sample.features)),
    y: Uint8Array.from(samples.map(sample => sample.label))
  };
}

function classCounts(samples, classCount) {
  const counts = Array(classCount).fill(0);
  for (const sample of samples) counts[sample.label]++;
  return counts;
}

export async function evaluateMultiMarketWalkForward(rows, {
  trainingCutoffDate = "2025-04-12",
  marketIds = DEFAULT_MARKETS,
  foldCount = 4,
  minTrainingSamples = 1000,
  minTestSamples = 100,
  minClassSamples = 50,
  onProgress = null
} = {}) {
  const cutoffDate = parseDate(trainingCutoffDate);
  if (!cutoffDate) throw new Error("Çok marketli değerlendirme için geçerli eğitim bitiş tarihi gerekli.");
  if (!Array.isArray(rows) || !rows.length) throw new Error("Arşiv verisi boş.");
  const ids = marketIds.filter(id => Object.hasOwn(MARKET_TITLES, id));
  if (!ids.length) throw new Error("Değerlendirilecek market bulunamadı.");
  const built = buildRows(rows, cutoffDate, ids);
  const boundaries = makeFoldBoundaries(built.dateCounts, cutoffDate, foldCount);
  const results = Object.create(null);

  for (const marketId of ids) {
    const samples = await makeMarketSamples(built.records, marketId, cutoffDate);
    const classes = marketId === "iy" ? 3 : 2;
    const trainCounts = classCounts(samples, classes);
    const result = {
      id: marketId, title: MARKET_TITLES[marketId],
      eligibleSamples: samples.length,
      trainingSamples: samples.length,
      testSamples: 0,
      trainingClassCounts: trainCounts,
      testClassCounts: Array(classes).fill(0),
      missingTargetRows: built.diagnostics[marketId].missingTarget,
      missingOddsRows: built.diagnostics[marketId].missingOdds,\n      missingOddsRows: built.diagnostics[marketId].missingOdds,
      folds: [], metrics: null, status: "insufficient-data"
    };
    if (!boundaries || samples.length < minTrainingSamples ||
        trainCounts.some(count => count < minClassSamples)) {
      result.reason = "Bu market için yeterli ve sınıfları temsil eden gerçek sonuç verisi yok.";
      results[marketId] = result;
      continue;
    }

    const foldMetrics = [];
    for (let fold = 1; fold <= foldCount; fold++) {
      const validationStart = boundaries.boundaries[fold - 1];
      const validationEnd = boundaries.boundaries[fold] || cutoffDate;
      const trainingSamples = samples.filter(sample => sample.dateKey < validationStart);
      const validationSamples = samples.filter(sample =>
        sample.dateKey >= validationStart && sample.dateKey < validationEnd
      );
      const trainingClassCounts = classCounts(trainingSamples, classes);
      if (!trainingSamples.length || !validationSamples.length ||
          trainingClassCounts.some(count => count === 0)) {
        result.status = "insufficient-data";
        result.reason = "Bir kronolojik katta eğitim veya doğrulama sınıfı eksik.";
        result.folds = [];
        break;
      }
      const data = flatten(trainingSamples);
      const model = await trainLogistic(data.x, data.y, classes);
      const metrics = evaluate(validationSamples, model);
      const validationCounts = classCounts(validationSamples, classes);
      for (let index = 0; index < classes; index++) result.testClassCounts[index] += validationCounts[index];
      result.testSamples += validationSamples.length;
      foldMetrics.push({
        fold, trainingStartDate: boundaries.trainingStartDate,
        trainingEndDate: trainingSamples.at(-1).dateKey,
        validationStartDate: validationStart,
        validationEndDate: validationEnd,
        trainingSamples: trainingSamples.length,
        validationSamples: validationSamples.length,
        trainingClassCounts,
        validationClassCounts: validationCounts,
        metrics
      });
      onProgress?.({ marketId, fold, totalFolds: foldCount, stage: result.title + " · Walk-Forward" });
    }
    if (foldMetrics.length === foldCount && result.testSamples >= minTestSamples) {
      const total = foldMetrics.reduce((sum, fold) => sum + fold.metrics.count, 0);
      const weighted = key => foldMetrics.reduce((sum, fold) =>
        sum + fold.metrics[key] * fold.metrics.count, 0) / total;
      const pooledBins = Array.from({ length: 10 }, () => ({
        count: 0, confidenceSum: 0, correct: 0
      }));
      for (const fold of foldMetrics) {
        for (let index = 0; index < pooledBins.length; index++) {
          const source = fold.metrics.calibrationBins[index];
          const target = pooledBins[index];
          target.count += source.count;
          target.confidenceSum += source.confidenceSum;
          target.correct += source.correct;
        }
      }
      const ece = pooledBins.reduce((sum, bin) => sum + (bin.count / total) *
        (bin.count ? Math.abs(bin.confidenceSum / bin.count - bin.correct / bin.count) : 0), 0);
      result.folds = foldMetrics;
      result.metrics = {
        count: total, accuracy: weighted("accuracy"),
        logLoss: weighted("logLoss"), brier: weighted("brier"), ece
      };
      result.status = "evaluated";
      result.reason = "";
    } else if (foldMetrics.length === foldCount) {
      result.reason = "Kronolojik doğrulama örneği belirlenen alt sınırın altında.";
    }
    results[marketId] = result;
  }

  return {
    experiment: "exor-multi-market-walk-forward-v1",
    trainingCutoffDate: cutoffDate,
    foldCount,
    archiveRows: rows.length,
    chronologicalStartDate: built.records[0]?.dateKey || "",
    chronologicalEndDate: built.records.at(-1)?.dateKey || "",
    markets: results
  };
}
