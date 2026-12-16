import { getMarketTarget } from "./market-targets.js?v=20261216-1";

const FEATURE_COUNT = 12;
const DEFAULT_MARKETS = ["ms", "iy", "kg", "au05", "au15", "au25", "au35"];
const PRODUCTION_TRAINING_CUTOFF = "2025-04-12";
const MARKET_TITLES = {
  ms: "MS 1X2",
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

async function buildRows(rows, cutoffDate, marketIds, onProgress = null) {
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
    if (index > 0 && index % 12000 === 0) {
      onProgress?.({ stage: "Arşiv kayıtları hazırlanıyor", processed: index, total: rows.length });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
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

async function makeMarketSamples(records, marketId, cutoffDate, onProgress = null) {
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
    if (Math.floor(start / 8000) !== Math.floor(end / 8000) || end === records.length) {
      onProgress?.({ stage: MARKET_TITLES[marketId] + " · Özellikler hazırlanıyor", processed: start, total: records.length });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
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
    for (let position = 0; position < count; position++) {
      const sampleIndex = order[position];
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

async function evaluate(samples, model, predictFunction = predict) {
  const count = samples.length;
  if (!count) return { count: 0, accuracy: null, logLoss: null, brier: null, ece: null };
  const bins = Array.from({ length: 10 }, () => ({ count: 0, confidence: 0, correct: 0 }));
  let correct = 0, logLoss = 0, brier = 0, processed = 0;
  for (const sample of samples) {
    processed++;
    const probabilities = predictFunction(model, sample.features);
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
    if (processed % 8192 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0));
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


function makeRandom(seed) {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function selectFitSamples(samples, labels, classCount, maxSamples, seed) {
  if (samples.length <= maxSamples) return samples;
  const random = makeRandom(seed);
  const buckets = Array.from({ length: classCount }, () => []);
  for (let index = 0; index < labels.length; index++) buckets[labels[index]].push(index);
  for (const bucket of buckets) {
    for (let i = bucket.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [bucket[i], bucket[j]] = [bucket[j], bucket[i]];
    }
  }
  const exact = buckets.map(bucket => maxSamples * bucket.length / samples.length);
  const quotas = exact.map((quota, index) => buckets[index].length ? Math.max(1, Math.floor(quota)) : 0);
  let remaining = maxSamples - quotas.reduce((sum, quota) => sum + quota, 0);
  const order = buckets.map((bucket, index) => index)
    .sort((a, b) => (exact[b] - Math.floor(exact[b])) - (exact[a] - Math.floor(exact[a])));
  while (remaining > 0) {
    let changed = false;
    for (const classIndex of order) {
      if (quotas[classIndex] >= buckets[classIndex].length) continue;
      quotas[classIndex]++;
      remaining--;
      changed = true;
      if (!remaining) break;
    }
    if (!changed) break;
  }
  while (remaining < 0) {
    const classIndex = quotas.findIndex(quota => quota > 1);
    if (classIndex < 0) break;
    quotas[classIndex]--;
    remaining++;
  }
  const selected = [];
  for (let classIndex = 0; classIndex < classCount; classIndex++) {
    selected.push(...buckets[classIndex].slice(0, quotas[classIndex]));
  }
  selected.sort((a, b) => a - b);
  return selected.map(index => samples[index]);
}

function classProbabilities(indices, samples, classCount) {
  const counts = Array(classCount).fill(1);
  for (const index of indices) counts[samples[index].label]++;
  const total = counts.reduce((sum, count) => sum + count, 0);
  return counts.map(count => count / total);
}

function buildClassificationTree(samples, classCount, random, {
  maxDepth = 3, minLeaf = 12, featureCandidates = 4, thresholdCandidates = 5,
  sampleIndices = null
} = {}) {
  const build = (indices, depth) => {
    const probabilities = classProbabilities(indices, samples, classCount);
    if (depth >= maxDepth || indices.length < minLeaf * 2 ||
        probabilities.some(value => value > 0.999)) {
      return { probabilities };
    }
    const features = Array.from({ length: FEATURE_COUNT - 1 }, (_, i) => i + 1);
    for (let i = features.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [features[i], features[j]] = [features[j], features[i]];
    }
    let best = null;
    const parentCounts = Array(classCount).fill(0);
    for (const index of indices) parentCounts[samples[index].label]++;
    const gini = counts => {
      const total = counts.reduce((sum, value) => sum + value, 0);
      return total ? 1 - counts.reduce((sum, value) => sum + (value / total) ** 2, 0) : 0;
    };
    const parentImpurity = gini(parentCounts);
    for (const feature of features.slice(0, featureCandidates)) {
      let min = Infinity, max = -Infinity;
      for (const index of indices) {
        const value = samples[index].features[feature];
        if (value < min) min = value;
        if (value > max) max = value;
      }
      if (!(max > min)) continue;
      for (let candidate = 0; candidate < thresholdCandidates; candidate++) {
        const threshold = min + (max - min) * (candidate + 1) / (thresholdCandidates + 1);
        const leftCounts = Array(classCount).fill(0), rightCounts = parentCounts.slice();
        let leftCount = 0, rightCount = 0;
        for (const index of indices) {
          const sample = samples[index];
          if (sample.features[feature] <= threshold) {
            leftCounts[sample.label]++; rightCounts[sample.label]--;
            leftCount++;
          } else rightCount++;
        }
        if (leftCount < minLeaf || rightCount < minLeaf) continue;
        const impurity = (leftCount * gini(leftCounts) + rightCount * gini(rightCounts)) / indices.length;
        const gain = parentImpurity - impurity;
        if (!best || gain > best.gain) best = { feature, threshold, gain };
      }
    }
    if (!best || best.gain <= 1e-8) return { probabilities };
    const left = [], right = [];
    for (const index of indices) {
      (samples[index].features[best.feature] <= best.threshold ? left : right).push(index);
    }
    if (!left.length || !right.length) return { probabilities };
    return {
      feature: best.feature, threshold: best.threshold,
      left: build(left, depth + 1), right: build(right, depth + 1)
    };
  };
  return build(sampleIndices || Array.from({ length: samples.length }, (_, index) => index), 0);
}

function predictClassificationTree(node, features) {
  while (node.probabilities === undefined) {
    node = features[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.probabilities;
}

async function trainRandomForest(samples, classCount, seed, onProgress = null) {
  const random = makeRandom(seed);
  const treeCount = 12;
  const trees = [];
  for (let treeIndex = 0; treeIndex < treeCount; treeIndex++) {
    const bootstrap = Array.from({ length: samples.length }, () =>
      Math.floor(random() * samples.length));
    trees.push(buildClassificationTree(samples, classCount, random, {
      maxDepth: 3, minLeaf: 12, featureCandidates: 4, thresholdCandidates: 5,
      sampleIndices: bootstrap
    }));
    onProgress?.(treeIndex + 1, treeCount);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return { kind: "random-forest", classCount, trees, config: {
    trees: treeCount, maxDepth: 3, fitSampleLimit: 3000,
    featureCandidates: 4, thresholdCandidates: 5
  }};
}

function softmax(values) {
  const max = Math.max(...values);
  const exp = values.map(value => Math.exp(value - max));
  const total = exp.reduce((sum, value) => sum + value, 0);
  return exp.map(value => value / total);
}

function regressionTreePrediction(node, features) {
  while (node.value === undefined) {
    node = features[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.value;
}

function buildRegressionTree(samples, residuals, random, {
  maxDepth = 2, minLeaf = 16, featureCandidates = 5, thresholdCandidates = 5
} = {}) {
  const build = (indices, depth) => {
    let sum = 0, sumSquares = 0;
    for (const index of indices) {
      const value = residuals[index];
      sum += value; sumSquares += value * value;
    }
    const mean = sum / indices.length;
    if (depth >= maxDepth || indices.length < minLeaf * 2) return { value: mean };
    const features = Array.from({ length: FEATURE_COUNT - 1 }, (_, i) => i + 1);
    for (let i = features.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [features[i], features[j]] = [features[j], features[i]];
    }
    let best = null;
    const parentSse = Math.max(0, sumSquares - sum * sum / indices.length);
    for (const feature of features.slice(0, featureCandidates)) {
      const values = indices.map(index => samples[index].features[feature]);
      const min = Math.min(...values), max = Math.max(...values);
      if (!(max > min)) continue;
      for (let candidate = 0; candidate < thresholdCandidates; candidate++) {
        const threshold = min + (max - min) * (candidate + 1) / (thresholdCandidates + 1);
        let leftCount = 0, leftSum = 0, leftSquares = 0;
        let rightCount = 0, rightSum = 0, rightSquares = 0;
        for (const index of indices) {
          const value = residuals[index];
          if (samples[index].features[feature] <= threshold) {
            leftCount++; leftSum += value; leftSquares += value * value;
          } else {
            rightCount++; rightSum += value; rightSquares += value * value;
          }
        }
        if (leftCount < minLeaf || rightCount < minLeaf) continue;
        const sse = Math.max(0, leftSquares - leftSum * leftSum / leftCount) +
          Math.max(0, rightSquares - rightSum * rightSum / rightCount);
        const gain = parentSse - sse;
        if (!best || gain > best.gain) best = { feature, threshold, gain };
      }
    }
    if (!best || best.gain <= 1e-9) return { value: mean };
    const left = [], right = [];
    for (const index of indices) {
      (samples[index].features[best.feature] <= best.threshold ? left : right).push(index);
    }
    if (!left.length || !right.length) return { value: mean };
    return {
      feature: best.feature, threshold: best.threshold,
      left: build(left, depth + 1), right: build(right, depth + 1)
    };
  };
  return build(Array.from({ length: samples.length }, (_, index) => index), 0);
}

async function trainGradientBoosting(samples, classCount, seed, onProgress = null) {
  const random = makeRandom(seed);
  const rounds = 8, learningRate = 0.08;
  const counts = Array(classCount).fill(1);
  for (const sample of samples) counts[sample.label]++;
  const total = counts.reduce((sum, value) => sum + value, 0);
  const base = counts.map(value => Math.log(value / total));
  const scores = Array.from({ length: samples.length }, () => base.slice());
  const roundsData = [];
  for (let round = 0; round < rounds; round++) {
    const probabilities = scores.map(softmax);
    const classTrees = [];
    for (let classIndex = 0; classIndex < classCount; classIndex++) {
      const residuals = samples.map((sample, index) =>
        (sample.label === classIndex ? 1 : 0) - probabilities[index][classIndex]);
      const tree = buildRegressionTree(samples, residuals, random, {
        maxDepth: 2, minLeaf: 16, featureCandidates: 5, thresholdCandidates: 5
      });
      classTrees.push(tree);
      for (let index = 0; index < samples.length; index++) {
        scores[index][classIndex] += learningRate *
          regressionTreePrediction(tree, samples[index].features);
      }
    }
    roundsData.push(classTrees);
    onProgress?.(round + 1, rounds);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return { kind: "gradient-boosting", classCount, base, rounds: roundsData, learningRate,
    config: { rounds, learningRate, maxDepth: 2, fitSampleLimit: 3000 }};
}

function predictTreeEnsemble(model, features) {
  const probabilities = Array(model.classCount).fill(0);
  for (const tree of model.trees) {
    const prediction = predictClassificationTree(tree, features);
    for (let classIndex = 0; classIndex < model.classCount; classIndex++) {
      probabilities[classIndex] += prediction[classIndex];
    }
  }
  return probabilities.map(value => value / model.trees.length);
}

function predictGradientBoosting(model, features) {
  const scores = model.base.slice();
  for (const round of model.rounds) {
    for (let classIndex = 0; classIndex < model.classCount; classIndex++) {
      scores[classIndex] += model.learningRate *
        regressionTreePrediction(round[classIndex], features);
    }
  }
  return softmax(scores);
}

function aggregateFoldMetrics(folds, modelKey) {
  const total = folds.reduce((sum, fold) => sum + fold[modelKey].count, 0);
  if (!total) return null;
  const weighted = key => folds.reduce((sum, fold) =>
    sum + fold[modelKey][key] * fold[modelKey].count, 0) / total;
  const bins = Array.from({ length: 10 }, () => ({ count: 0, confidence: 0, correct: 0 }));
  for (const fold of folds) for (let index = 0; index < bins.length; index++) {
    const source = fold[modelKey].calibrationBins[index], target = bins[index];
    target.count += source.count;
    target.confidence += source.confidenceSum;
    target.correct += source.correct;
  }
  const ece = bins.reduce((sum, bin) => sum + (bin.count / total) *
    (bin.count ? Math.abs(bin.confidence / bin.count - bin.correct / bin.count) : 0), 0);
  return { count: total, accuracy: weighted("accuracy"), logLoss: weighted("logLoss"),
    brier: weighted("brier"), ece };
}

function flatten(samples) {
  const x = new Float32Array(samples.length * FEATURE_COUNT);
  const y = new Uint8Array(samples.length);
  for (let index = 0; index < samples.length; index++) {
    x.set(samples[index].features, index * FEATURE_COUNT);
    y[index] = samples[index].label;
  }
  return { x, y };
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
  fitSampleLimit = 3000,
  onProgress = null
} = {}) {
  if (!Number.isSafeInteger(fitSampleLimit) || fitSampleLimit < 1) {
    throw new Error("Random Forest ve Gradient Boosting eğitim örneği sınırı pozitif bir tam sayı olmalı.");
  }
  const cutoffDate = parseDate(trainingCutoffDate);
  if (!cutoffDate) throw new Error("Çok marketli değerlendirme için geçerli eğitim bitiş tarihi gerekli.");
  if (!Array.isArray(rows) || !rows.length) throw new Error("Arşiv verisi boş.");
  const ids = marketIds.filter(id => Object.hasOwn(MARKET_TITLES, id));
  if (!ids.length) throw new Error("Değerlendirilecek market bulunamadı.");
  const built = await buildRows(rows, cutoffDate, ids, onProgress);
  const boundaries = makeFoldBoundaries(built.dateCounts, cutoffDate, foldCount);
  const results = Object.create(null);

  for (const marketId of ids) {
    const samples = await makeMarketSamples(built.records, marketId, cutoffDate, onProgress);
    const classes = marketId === "iy" || marketId === "ms" ? 3 : 2;
    const trainCounts = classCounts(samples, classes);
    const result = {
      id: marketId, title: MARKET_TITLES[marketId],
      eligibleSamples: samples.length,
      trainingSamples: 0,
      testSamples: 0,
      eligibleClassCounts: trainCounts,
      testClassCounts: Array(classes).fill(0),
      missingTargetRows: built.diagnostics[marketId].missingTarget,
      missingOddsRows: built.diagnostics[marketId].missingOdds,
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
      if (trainingSamples.length < minTrainingSamples || !validationSamples.length ||
          trainingClassCounts.some(count => count < minClassSamples)) {
        result.status = "insufficient-data";
        result.reason = "Bir kronolojik katta minimum eğitim örneği, doğrulama örneği veya gerekli sınıf sayısı karşılanmadı.";
        result.folds = [];
        break;
      }
      result.trainingSamples = Math.max(result.trainingSamples, trainingSamples.length);
      const data = flatten(trainingSamples);
      const logisticModel = await trainLogistic(data.x, data.y, classes);
      const logisticMetrics = await evaluate(validationSamples, logisticModel);
      const seedBase = (fold * 1009) + marketId.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
      const fitSamples = selectFitSamples(trainingSamples,
        trainingSamples.map(sample => sample.label), classes, fitSampleLimit, seedBase);
      const forest = await trainRandomForest(fitSamples, classes, seedBase + 17,
        (done, total) => onProgress?.({ marketId, fold, totalFolds: foldCount, stage: MARKET_TITLES[marketId] + " · Random Forest " + done + "/" + total }));
      const forestMetrics = await evaluate(validationSamples, forest, predictTreeEnsemble);
      const boosting = await trainGradientBoosting(fitSamples, classes, seedBase + 31,
        (done, total) => onProgress?.({ marketId, fold, totalFolds: foldCount, stage: MARKET_TITLES[marketId] + " · Gradient Boosting " + done + "/" + total }));
      const boostingMetrics = await evaluate(validationSamples, boosting, predictGradientBoosting);
      const validationCounts = classCounts(validationSamples, classes);
      for (let index = 0; index < classes; index++) result.testClassCounts[index] += validationCounts[index];
      result.testSamples += validationSamples.length;
      foldMetrics.push({
        fold, trainingStartDate: boundaries.trainingStartDate,
        trainingEndDate: trainingSamples.at(-1).dateKey,
        validationStartDate: validationStart,
        validationEndDate: validationEnd,
        trainingSamples: trainingSamples.length,
        fitSamples: fitSamples.length,
        fitClassCounts: classCounts(fitSamples, classes),
        validationSamples: validationSamples.length,
        trainingClassCounts,
        validationClassCounts: validationCounts,
        logistic: logisticMetrics,
        randomForest: forestMetrics,
        gradientBoosting: boostingMetrics,
        metrics: logisticMetrics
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
      result.models = {
        logistic: { metrics: aggregateFoldMetrics(foldMetrics, "logistic"),
          fitSamples: Math.round(foldMetrics.reduce((sum, item) => sum + item.trainingSamples, 0) / foldMetrics.length) },
        randomForest: { metrics: aggregateFoldMetrics(foldMetrics, "randomForest"),
          config: { trees: 12, maxDepth: 3, fitSampleLimit }, 
          fitSamples: Math.round(foldMetrics.reduce((sum, item) => sum + item.fitSamples, 0) / foldMetrics.length) },
        gradientBoosting: { metrics: aggregateFoldMetrics(foldMetrics, "gradientBoosting"),
          config: { rounds: 8, learningRate: 0.08, maxDepth: 2, fitSampleLimit }, 
          fitSamples: Math.round(foldMetrics.reduce((sum, item) => sum + item.fitSamples, 0) / foldMetrics.length) }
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

// -----------------------------------------------------------------------------
// Multi-market calibration experiment v1
// Separate from the existing walk-forward experiment.
// -----------------------------------------------------------------------------

function splitTrainingByDate(samples, fitRatio = 0.8) {
  const dates = Array.from(new Set(samples.map(sample => sample.dateKey))).sort();
  if (dates.length < 2) return null;

  const target = Math.ceil(samples.length * fitRatio);
  let seen = 0;
  let calibrationStartDate = "";

  for (let index = 0; index < dates.length - 1; index++) {
    seen += samples.filter(sample => sample.dateKey === dates[index]).length;
    if (seen >= target) {
      calibrationStartDate = dates[index + 1];
      break;
    }
  }

  if (!calibrationStartDate) return null;

  const fitSamples = samples.filter(sample => sample.dateKey < calibrationStartDate);
  const calibrationSamples = samples.filter(sample => sample.dateKey >= calibrationStartDate);

  if (!fitSamples.length || !calibrationSamples.length) return null;

  return { fitSamples, calibrationSamples, calibrationStartDate };
}

function collectCalibrationRows(samples, model, predictFunction) {
  return samples.map(sample => ({
    probabilities: predictFunction(model, sample.features),
    label: sample.label
  }));
}

function temperatureProbabilities(probabilities, temperature) {
  const logits = probabilities.map(value =>
    Math.log(Math.max(Number(value) || 0, 1e-12)) / temperature
  );
  const maximum = Math.max(...logits);
  const values = logits.map(value => Math.exp(value - maximum));
  const total = values.reduce((sum, value) => sum + value, 0);
  return total > 0 ? values.map(value => value / total) :
    probabilities.map(() => 1 / probabilities.length);
}

function calibrationNll(rows, temperature) {
  let loss = 0;
  for (const row of rows) {
    const probabilities = temperatureProbabilities(row.probabilities, temperature);
    loss -= Math.log(Math.max(probabilities[row.label] || 0, 1e-12));
  }
  return loss / rows.length;
}

function fitTemperature(rows) {
  let low = -3;
  let high = 3;
  const ratio = (Math.sqrt(5) - 1) / 2;
  let left = high - ratio * (high - low);
  let right = low + ratio * (high - low);
  let leftLoss = calibrationNll(rows, Math.exp(left));
  let rightLoss = calibrationNll(rows, Math.exp(right));

  for (let iteration = 0; iteration < 70; iteration++) {
    if (leftLoss <= rightLoss) {
      high = right;
      right = left;
      rightLoss = leftLoss;
      left = high - ratio * (high - low);
      leftLoss = calibrationNll(rows, Math.exp(left));
    } else {
      low = left;
      left = right;
      leftLoss = rightLoss;
      right = low + ratio * (high - low);
      rightLoss = calibrationNll(rows, Math.exp(right));
    }
  }

  return Math.exp((low + high) / 2);
}

function fitIsotonicMap(rows, classIndex) {
  const sorted = rows.map(row => ({
    x: Math.max(0, Math.min(1, Number(row.probabilities[classIndex]) || 0)),
    y: row.label === classIndex ? 1 : 0
  })).sort((a, b) => a.x - b.x);

  const grouped = [];
  for (const item of sorted) {
    const last = grouped.at(-1);
    if (last && last.x === item.x) {
      last.count++;
      last.sum += item.y;
    } else {
      grouped.push({ x: item.x, count: 1, sum: item.y });
    }
  }

  const blocks = [];
  for (const group of grouped) {
    blocks.push({
      upper: group.x,
      count: group.count,
      sum: group.sum
    });

    while (blocks.length > 1) {
      const right = blocks.at(-1);
      const left = blocks.at(-2);
      if (left.sum / left.count <= right.sum / right.count) break;
      blocks.splice(-2, 2, {
        upper: right.upper,
        count: left.count + right.count,
        sum: left.sum + right.sum
      });
    }
  }

  return blocks.map(block => ({
    upper: block.upper,
    value: block.sum / block.count
  }));
}

function applyIsotonicMap(value, map) {
  const probability = Math.max(0, Math.min(1, Number(value) || 0));
  const block = map.find(item => probability <= item.upper);
  return block ? block.value : map.at(-1).value;
}

function fitIsotonic(rows, classCount) {
  const maps = Array.from({ length: classCount }, (_, index) =>
    fitIsotonicMap(rows, index)
  );
  return { maps, classCount };
}

function applyIsotonic(probabilities, calibrator) {
  const calibrated = calibrator.maps.map((map, index) =>
    applyIsotonicMap(probabilities[index], map)
  );
  const total = calibrated.reduce((sum, value) => sum + value, 0);

  if (!Number.isFinite(total) || total <= 1e-12) {
    const originalTotal = probabilities.reduce((sum, value) =>
      sum + Math.max(0, Number(value) || 0), 0);
    return originalTotal > 0
      ? probabilities.map(value => Math.max(0, Number(value) || 0) / originalTotal)
      : probabilities.map(() => 1 / calibrator.classCount);
  }

  return calibrated.map(value => value / total);
}

function calibrationPredict(state, features) {
  const probabilities = state.predict(state.model, features);
  if (state.method === "temperature") {
    return temperatureProbabilities(probabilities, state.calibrator);
  }
  return applyIsotonic(probabilities, state.calibrator);
}

function calibrationClassCounts(rows, classCount) {
  const counts = Array(classCount).fill(0);
  for (const row of rows) counts[row.label]++;
  return counts;
}

function aggregateCalibrationMetrics(folds, modelKey, methodKey) {
  const normalized = folds.map(fold => ({
    metrics: fold[modelKey][methodKey]
  }));
  return aggregateFoldMetrics(normalized, "metrics");
}

export async function evaluateMultiMarketCalibrationWalkForward(rows, {
  trainingCutoffDate = "2025-04-12",
  marketIds = DEFAULT_MARKETS,
  foldCount = 4,
  minTrainingSamples = 1000,
  minTestSamples = 100,
  minClassSamples = 50,
  minCalibrationSamples = 100,
  minCalibrationClassSamples = 20,
  fitSampleLimit = 3000,
  onProgress = null
} = {}) {
  if (!Number.isSafeInteger(fitSampleLimit) || fitSampleLimit < 1) {
    throw new Error("fitSampleLimit pozitif bir tam sayi olmalidir.");
  }
  if (!Number.isSafeInteger(minCalibrationSamples) || minCalibrationSamples < 1 ||
      !Number.isSafeInteger(minCalibrationClassSamples) || minCalibrationClassSamples < 1) {
    throw new Error("Kalibrasyon ornek ve sinif alt sinirlari pozitif tam sayi olmalidir.");
  }

  const cutoffDate = parseDate(trainingCutoffDate);
  if (!cutoffDate) throw new Error("Gecerli bir egitim bitis tarihi gerekli.");
  if (!Array.isArray(rows) || !rows.length) throw new Error("Arsiv verisi bos.");

  const ids = marketIds.filter(id => Object.hasOwn(MARKET_TITLES, id));
  if (!ids.length) throw new Error("Degerlendirilecek market bulunamadi.");

  const built = await buildRows(rows, cutoffDate, ids, onProgress);
  const boundaries = makeFoldBoundaries(built.dateCounts, cutoffDate, foldCount);
  const results = Object.create(null);

  for (const marketId of ids) {
    const samples = await makeMarketSamples(built.records, marketId, cutoffDate, onProgress);
    const classes = marketId === "iy" || marketId === "ms" ? 3 : 2;
    const eligibleCounts = classCounts(samples, classes);
    const result = {
      id: marketId,
      title: MARKET_TITLES[marketId],
      eligibleSamples: samples.length,
      eligibleClassCounts: eligibleCounts,
      testSamples: 0,
      testClassCounts: Array(classes).fill(0),
      folds: [],
      models: null,
      status: "insufficient-data",
      reason: ""
    };

    if (!boundaries || samples.length < minTrainingSamples ||
        eligibleCounts.some(count => count < minClassSamples)) {
      result.reason = "Market icin yeterli egitim verisi veya sinif temsili yok.";
      results[marketId] = result;
      continue;
    }

    const foldMetrics = [];
    let failure = null;

    for (let fold = 1; fold <= foldCount; fold++) {
      const validationStart = boundaries.boundaries[fold - 1];
      const validationEnd = boundaries.boundaries[fold] || cutoffDate;
      const trainingSamples = samples.filter(sample => sample.dateKey < validationStart);
      const validationSamples = samples.filter(sample =>
        sample.dateKey >= validationStart && sample.dateKey < validationEnd
      );
      const trainingCounts = classCounts(trainingSamples, classes);

      if (trainingSamples.length < minTrainingSamples || !validationSamples.length ||
          trainingCounts.some(count => count < minClassSamples)) {
        failure = {
          status: "insufficient-data",
          reason: "Kronolojik katta egitim veya dogrulama verisi yetersiz."
        };
        break;
      }

      const split = splitTrainingByDate(trainingSamples, 0.8);
      if (!split) {
        failure = {
          status: "insufficient-calibration",
          reason: "Egitim donemi tarih gruplarina gore iki parcaya bolunemedi."
        };
        break;
      }

      const { fitSamples, calibrationSamples, calibrationStartDate } = split;
      const fitCounts = classCounts(fitSamples, classes);
      const calibrationCounts = classCounts(calibrationSamples, classes);

      if (fitSamples.length < minTrainingSamples ||
          fitCounts.some(count => count < minClassSamples) ||
          calibrationSamples.length < minCalibrationSamples ||
          calibrationCounts.some(count => count < minCalibrationClassSamples)) {
        failure = {
          status: "insufficient-calibration",
          reason: "Model egitimi veya kalibrasyon bolumunde gerekli ornek/sinif sayisi saglanmadi.",
          fold,
          fitSamples: fitSamples.length,
          calibrationSamples: calibrationSamples.length,
          calibrationClassCounts: calibrationCounts
        };
        break;
      }

      const seedBase = (fold * 1009) +
        marketId.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);

      const logisticData = flatten(fitSamples);
      const logisticModel = await trainLogistic(logisticData.x, logisticData.y, classes);

      const treeSamples = selectFitSamples(
        fitSamples,
        fitSamples.map(sample => sample.label),
        classes,
        fitSampleLimit,
        seedBase
      );

      const forest = await trainRandomForest(treeSamples, classes, seedBase + 17,
        (done, total) => onProgress?.({
          marketId, fold, totalFolds: foldCount,
          stage: MARKET_TITLES[marketId] + " · Calibration Random Forest " + done + "/" + total
        }));

      const boosting = await trainGradientBoosting(treeSamples, classes, seedBase + 31,
        (done, total) => onProgress?.({
          marketId, fold, totalFolds: foldCount,
          stage: MARKET_TITLES[marketId] + " · Calibration Gradient Boosting " + done + "/" + total
        }));

      const modelSpecs = {
        logistic: { model: logisticModel, predict: predict },
        randomForest: { model: forest, predict: predictTreeEnsemble },
        gradientBoosting: { model: boosting, predict: predictGradientBoosting }
      };

      const foldResult = {
        fold,
        trainingStartDate: boundaries.trainingStartDate,
        trainingEndDate: trainingSamples.at(-1).dateKey,
        fitEndDate: fitSamples.at(-1).dateKey,
        calibrationStartDate,
        calibrationEndDate: calibrationSamples.at(-1).dateKey,
        validationStartDate: validationStart,
        validationEndDate: validationEnd,
        trainingSamples: trainingSamples.length,
        fitSamples: fitSamples.length,
        calibrationSamples: calibrationSamples.length,
        validationSamples: validationSamples.length,
        fitClassCounts: fitCounts,
        calibrationClassCounts: calibrationCounts,
        validationClassCounts: classCounts(validationSamples, classes)
      };

      for (const [modelKey, spec] of Object.entries(modelSpecs)) {
        const calibrationRows = collectCalibrationRows(
          calibrationSamples, spec.model, spec.predict
        );
        const temperature = fitTemperature(calibrationRows);
        const isotonic = fitIsotonic(calibrationRows, classes);

        const rawMetrics = await evaluate(validationSamples, spec.model, spec.predict);
        const temperatureMetrics = await evaluate(
          validationSamples,
          { model: spec.model, calibrator: temperature, predict: spec.predict, method: "temperature" },
          calibrationPredict
        );
        const isotonicMetrics = await evaluate(
          validationSamples,
          { model: spec.model, calibrator: isotonic, predict: spec.predict, method: "isotonic" },
          (state, features) => applyIsotonic(
            state.predict(state.model, features), state.calibrator
          )
        );

        foldResult[modelKey] = {
          raw: rawMetrics,
          temperatureScaling: temperatureMetrics,
          isotonicRegression: isotonicMetrics,
          temperature,
          isotonicClassMaps: isotonic.maps
        };
      }

      for (let index = 0; index < classes; index++) {
        result.testClassCounts[index] += foldResult.validationClassCounts[index];
      }
      result.testSamples += validationSamples.length;
      foldMetrics.push(foldResult);

      onProgress?.({
        marketId, fold, totalFolds: foldCount,
        stage: MARKET_TITLES[marketId] + " · Calibration Walk-Forward"
      });
    }

    if (failure) {
      result.status = failure.status;
      result.reason = failure.reason;
      if (failure.fold) result.failedFold = failure;
      result.folds = foldMetrics;
      results[marketId] = result;
      continue;
    }

    if (foldMetrics.length !== foldCount || result.testSamples < minTestSamples) {
      result.status = "insufficient-data";
      result.reason = "Kronolojik dogrulama ornek sayisi alt sinirin altinda.";
      result.folds = foldMetrics;
      results[marketId] = result;
      continue;
    }

    result.folds = foldMetrics;
    result.models = Object.create(null);

    for (const modelKey of ["logistic", "randomForest", "gradientBoosting"]) {
      result.models[modelKey] = {
        raw: aggregateCalibrationMetrics(foldMetrics, modelKey, "raw"),
        temperatureScaling: aggregateCalibrationMetrics(foldMetrics, modelKey, "temperatureScaling"),
        isotonicRegression: aggregateCalibrationMetrics(foldMetrics, modelKey, "isotonicRegression")
      };
    }

    result.status = "evaluated";
    results[marketId] = result;
  }

  return {
    experiment: "exor-multi-market-calibration-v1",
    trainingCutoffDate: cutoffDate,
    foldCount,
    fitRatio: 0.8,
    calibrationRatio: 0.2,
    archiveRows: rows.length,
    chronologicalStartDate: built.records[0]?.dateKey || "",
    chronologicalEndDate: built.records.at(-1)?.dateKey || "",
    models: ["logistic", "randomForest", "gradientBoosting"],
    methods: ["raw", "temperatureScaling", "isotonicRegression"],
    markets: results
  };
}

// -----------------------------------------------------------------------------
// Production prediction API used by bulletin.js.
// Models are trained once per archive array and reused for subsequent fixtures.
// -----------------------------------------------------------------------------

const productionModelCache = new WeakMap();

function fixtureFeatures(home, away, odds, historyMap) {
  return makeFeatures(
    historyMap.get(normalizeTeam(home)) || [],
    historyMap.get(normalizeTeam(away)) || [],
    odds
  );
}

async function trainProductionMarketModels(rows, {
  trainingCutoffDate = PRODUCTION_TRAINING_CUTOFF,
  marketIds = DEFAULT_MARKETS,
  minTrainingSamples = 1000,
  minClassSamples = 50
} = {}) {
  const cutoffDate = parseDate(trainingCutoffDate);
  if (!cutoffDate) throw new Error("EXOR AI için geçerli eğitim bitiş tarihi gerekli.");
  const ids = marketIds.filter(id => Object.hasOwn(MARKET_TITLES, id));
  if (!ids.length) throw new Error("EXOR AI için desteklenen market bulunamadı.");

  const built = await buildRows(rows, cutoffDate, ids);
  const historyMap = new Map();
  for (const record of built.records) {
    if (!record.fullScore) continue;
    addResult(historyMap, record.home, record.fullScore.home, record.fullScore.away);
    addResult(historyMap, record.away, record.fullScore.away, record.fullScore.home);
  }

  const markets = Object.create(null);
  for (const marketId of ids) {
    const classes = marketId === "iy" || marketId === "ms" ? 3 : 2;
    const samples = await makeMarketSamples(built.records, marketId, cutoffDate);
    const counts = classCounts(samples, classes);
    if (samples.length < minTrainingSamples || counts.some(count => count < minClassSamples)) {
      markets[marketId] = {
        status: "unavailable",
        reason: "Yeterli eğitim örneği veya her sonuç sınıfı için yeterli arşiv verisi yok.",
        samples: samples.length,
        classCounts: counts
      };
      continue;
    }
    const data = flatten(samples);
    const model = await trainLogistic(data.x, data.y, classes);
    markets[marketId] = {
      status: "ready",
      title: MARKET_TITLES[marketId],
      model,
      samples: samples.length,
      classCounts: counts,
      labels: marketId === "iy" || marketId === "ms" ? ["1", "X", "2"] :
        marketId === "kg" ? ["Var", "Yok"] : ["Alt", "Üst"]
    };
  }
  return { markets, historyMap, cutoffDate };
}

export async function predictMultiMarketMatch(rows, fixture, options = {}) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new Error("EXOR AI tahmini için arşiv verisi bulunamadı.");
  }
  if (!fixture?.home || !fixture?.away) {
    throw new Error("EXOR AI tahmini için ev sahibi ve deplasman takımı gerekli.");
  }

  const oddsRow = {
    MS1: fixture.odds?.MS1,
    MSX: fixture.odds?.MSX,
    MS2: fixture.odds?.MS2
  };
  const odds = parseOdds(oddsRow);
  if (!odds) throw new Error("Çok marketli EXOR AI tahmini için geçerli MS 1-X-2 oranları gerekli.");

  const cacheKey = [
    options.trainingCutoffDate || PRODUCTION_TRAINING_CUTOFF,
    (options.marketIds || DEFAULT_MARKETS).join(","),
    options.minTrainingSamples ?? 1000,
    options.minClassSamples ?? 50
  ].join("|");
  let rowCache = productionModelCache.get(rows);
  if (!rowCache) {
    rowCache = new Map();
    productionModelCache.set(rows, rowCache);
  }
  let trainingPromise = rowCache.get(cacheKey);
  if (!trainingPromise) {
    trainingPromise = trainProductionMarketModels(rows, options);
    rowCache.set(cacheKey, trainingPromise);
    trainingPromise.catch(() => {
      if (rowCache.get(cacheKey) === trainingPromise) rowCache.delete(cacheKey);
    });
  }

  const trained = await trainingPromise;
  const features = fixtureFeatures(
    fixture.home, fixture.away, odds, trained.historyMap
  );
  const markets = Object.create(null);
  for (const [marketId, state] of Object.entries(trained.markets)) {
    if (state.status !== "ready") {
      markets[marketId] = { ...state };
      continue;
    }
    const probabilities = predict(state.model, features);
    markets[marketId] = {
      status: "ready",
      title: state.title,
      samples: state.samples,
      classCounts: state.classCounts.slice(),
      outcomes: state.labels.map((label, index) => ({
        label,
        probability: probabilities[index]
      }))
    };
  }

  return {
    status: Object.values(markets).some(item => item.status === "ready") ? "ready" : "unavailable",
    trainingCutoffDate: trained.cutoffDate,
    markets
  };
}
