import { getMarketTarget } from "./market-targets.js?v=20261216-1";

const MODEL_VERSION = 1;
const STORAGE_KEY = "exor_ml_logistic_v1";
const FEATURE_COUNT = 12;
const CLASS_NAMES = ["Ev Sahibi Kazanır", "Beraberlik", "Deplasman Kazanır"];
const FEATURE_NAMES = [
  "homeAdvantage", "homeAvgGoals", "awayAvgGoals",
  "homeWins", "homeDraws", "homeLosses",
  "awayWins", "awayDraws", "awayLosses",
  "oddsHome", "oddsDraw", "oddsAway"
];

let activeRows = null;
let activePromise = null;
let activeModel = null;
let activeHistory = null;

function value(row, key) {
  return String(row?.[key] ?? "").trim();
}

function normalizeHeader(input) {
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const rowHeaderLookups = new WeakMap();

function readField(row, aliases) {
  for (const key of aliases) {
    const direct = value(row, key);
    if (direct) return direct;
  }
  if (!row || typeof row !== "object") return "";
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
      const found = value(row, actual);
      if (found) return found;
    }
  }
  return "";
}

function parseDateKey(input) {
  const text = String(input ?? "").trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return match[1] + "-" + match[2].padStart(2, "0") + "-" + match[3].padStart(2, "0");
  match = text.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (match) return match[3] + "-" + match[2].padStart(2, "0") + "-" + match[1].padStart(2, "0");
  return "";
}

function parseTimeMinutes(input) {
  const match = String(input ?? "").trim().match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function parseScore(input) {
  const match = String(input ?? "").trim().match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
  if (!match) return null;
  const home = Number(match[1]);
  const away = Number(match[2]);
  if (home >= 15 || away >= 15 || home + away >= 15) return null;
  return { home, away, label: home > away ? 0 : home === away ? 1 : 2 };
}

function parseOdd(input) {
  const number = Number(String(input ?? "").trim().replace(",", "."));
  return Number.isFinite(number) && number > 1 ? number : NaN;
}

function normalizeOdds(odds) {
  const values = [parseOdd(odds?.MS1), parseOdd(odds?.MSX), parseOdd(odds?.MS2)];
  if (values.some(number => !Number.isFinite(number))) return null;
  const inverse = values.map(number => 1 / number);
  const total = inverse[0] + inverse[1] + inverse[2];
  if (!Number.isFinite(total) || total <= 0) return null;
  return inverse.map(number => number / total);
}

function normalizeTeam(input) {
  return String(input ?? "").normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
}

function historySummary(history) {
  const recent = Array.isArray(history) ? history : [];
  let goals = 0, wins = 0, draws = 0, losses = 0;
  for (const match of recent) {
    goals += match.gf;
    if (match.result === "W") wins++;
    else if (match.result === "D") draws++;
    else if (match.result === "L") losses++;
  }
  return {
    averageGoals: recent.length ? goals / recent.length : 1.2,
    wins, draws, losses
  };
}

function makeFeatures(homeHistory, awayHistory, probabilities) {
  const home = historySummary(homeHistory);
  const away = historySummary(awayHistory);
  return [
    1,
    home.averageGoals,
    away.averageGoals,
    home.wins, home.draws, home.losses,
    away.wins, away.draws, away.losses,
    probabilities[0], probabilities[1], probabilities[2]
  ];
}

function addTeamResult(historyMap, team, goalsFor, goalsAgainst) {
  if (!team) return;
  const history = historyMap.get(team) || [];
  history.push({
    gf: goalsFor,
    result: goalsFor > goalsAgainst ? "W" : goalsFor === goalsAgainst ? "D" : "L"
  });
  if (history.length > 5) history.shift();
  historyMap.set(team, history);
}

function hashString(hash, input) {
  const text = String(input);
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRecord(row, index) {
  const dateKey = parseDateKey(readField(row, ["Tarih", "Maç Tarihi", "Date"]));
  const homeName = readField(row, ["Ev Sahibi", "Ev Sahibi Takım", "Ev Takım", "Home"]);
  const awayName = readField(row, ["Deplasman", "Deplasman Takım", "Konuk Takım", "Away"]);
  const score = parseScore(readField(row, ["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"]));
  if (!dateKey || !homeName || !awayName || !score) return null;
  const odds = {
    MS1: readField(row, ["Maç Sonucu | 1", "Maç Sonucu 1", "MS1", "MS 1", "MS 1 Oranı", "Maç Sonucu Oran 1"]),
    MSX: readField(row, ["Maç Sonucu | X", "Maç Sonucu X", "MSX", "MS X", "MS X Oranı", "Maç Sonucu Oran X"]),
    MS2: readField(row, ["Maç Sonucu | 2", "Maç Sonucu 2", "MS2", "MS 2", "MS 2 Oranı", "Maç Sonucu Oran 2"])
  };
  return {
    index,
    matchKey: value(row, "Maç ID"),
    dateKey,
    timeMinutes: parseTimeMinutes(value(row, "Saat")),
    homeName,
    awayName,
    home: normalizeTeam(homeName),
    away: normalizeTeam(awayName),
    score,
    probabilities: normalizeOdds(odds)
  };
}

function yieldToBrowser() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

export async function buildChronologicalDataset(rows, {
  holdoutMatches = 10000,
  trainingCutoffDate = null,
  onProgress = null
} = {}) {
  const source = Array.isArray(rows) ? rows : [];
  const requestedCutoffDate = parseDateKey(trainingCutoffDate);
  const records = [];
  const diagnostics = { sourceRows: source.length, validDateTeamScore: 0, validOdds: 0, missingDate: 0, missingTeams: 0, missingScore: 0, missingOdds: 0 };
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) {
    if (requestedCutoffDate) {
      const rowDate = parseDateKey(value(source[index], "Tarih"));
      if (rowDate && rowDate >= requestedCutoffDate) continue;
    }
    const row = source[index];
    const dateValue = readField(row, ["Tarih", "Maç Tarihi", "Date"]);
    const homeValue = readField(row, ["Ev Sahibi", "Ev Sahibi Takım", "Ev Takım", "Home"]);
    const awayValue = readField(row, ["Deplasman", "Deplasman Takım", "Konuk Takım", "Away"]);
    const scoreValue = readField(row, ["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"]);
    if (!parseDateKey(dateValue)) diagnostics.missingDate++;
    if (!homeValue || !awayValue) diagnostics.missingTeams++;
    if (!parseScore(scoreValue)) diagnostics.missingScore++;
    const record = makeRecord(row, index);
    if (!record) continue;
    diagnostics.validDateTeamScore++;
    if (record.probabilities) diagnostics.validOdds++;
    else diagnostics.missingOdds++;
    records.push(record);
    hash = hashString(hash, [
      record.dateKey, record.timeMinutes, record.home, record.away,
      record.score.home, record.score.away,
      record.probabilities ? record.probabilities.join(",") : "no-odds"
    ].join("|"));
    if (index > 0 && index % 12000 === 0) {
      onProgress?.({ stage: "Tarihsel kayıtlar hazırlanıyor", processed: index, total: source.length });
      await yieldToBrowser();
    }
  }

  records.sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey) ||
    a.timeMinutes - b.timeMinutes ||
    a.index - b.index
  );

  const splitIndex = requestedCutoffDate
    ? records.length
    : Math.max(0, records.length - Math.max(1, Number(holdoutMatches) || 10000));
  const cutoffDate = requestedCutoffDate || records[splitIndex]?.dateKey || "";
  const trainX = new Float32Array(records.length * FEATURE_COUNT);
  const trainY = new Uint8Array(records.length);
  const trainDateKeys = [];
  const trainMatchKeys = [];
  const trainBaselineProbabilities = [];
  const trainingDateCounts = new Map();
  const testX = new Float32Array(records.length * FEATURE_COUNT);
  const testY = new Uint8Array(records.length);
  const testBaseline = new Uint8Array(records.length);
  const testBaselineProbabilities = new Float32Array(records.length * 3);
  let trainCount = 0, testCount = 0;
  let trainingArchiveMatches = 0, testArchiveMatches = 0;
  const teamHistory = new Map();

  for (let start = 0; start < records.length;) {
    let end = start + 1;
    const dateKey = records[start].dateKey;
    while (end < records.length && records[end].dateKey === dateKey) end++;

    // All fixtures on one calendar day use only history from earlier dates.
    for (let index = start; index < end; index++) {
      const record = records[index];
      const homeHistory = teamHistory.get(record.home) || [];
      const awayHistory = teamHistory.get(record.away) || [];
      if (requestedCutoffDate && record.dateKey < cutoffDate) {
        trainingDateCounts.set(dateKey, (trainingDateCounts.get(dateKey) || 0) + 1);
      }
      if (record.probabilities) {
        const features = makeFeatures(homeHistory, awayHistory, record.probabilities);
        if (record.dateKey < cutoffDate) {
          const offset = trainCount * FEATURE_COUNT;
          for (let feature = 0; feature < FEATURE_COUNT; feature++) trainX[offset + feature] = features[feature];
          trainY[trainCount] = record.score.label;
          if (requestedCutoffDate) {
            trainDateKeys.push(record.dateKey);
            trainMatchKeys.push(record.matchKey);
            trainBaselineProbabilities.push(...record.probabilities);
          }
          trainCount++;
          trainingArchiveMatches++;
        } else {
          const offset = testCount * FEATURE_COUNT;
          for (let feature = 0; feature < FEATURE_COUNT; feature++) testX[offset + feature] = features[feature];
          testY[testCount] = record.score.label;
          const baselineClass = record.probabilities.indexOf(Math.max(...record.probabilities));
          testBaseline[testCount] = baselineClass;
          testBaselineProbabilities.set(record.probabilities, testCount * 3);
          testCount++;
          testArchiveMatches++;
        }
      } else if (record.dateKey < cutoffDate) {
        trainingArchiveMatches++;
      } else {
        testArchiveMatches++;
      }
    }

    // Update team form only after every match on this date has had its features built.
    for (let index = start; index < end; index++) {
      const record = records[index];
      addTeamResult(teamHistory, record.home, record.score.home, record.score.away);
      addTeamResult(teamHistory, record.away, record.score.away, record.score.home);
    }

    start = end;
    if (Math.floor(start / 8000) !== Math.floor(end / 8000) || end === records.length) {
      onProgress?.({ stage: "Takım formu ve özellikler hesaplanıyor", processed: start, total: records.length });
      await yieldToBrowser();
    }
  }

  return {
    trainX: trainX.subarray(0, trainCount * FEATURE_COUNT),
    trainY: trainY.subarray(0, trainCount),
    trainDateKeys,
    trainMatchKeys,
    trainBaselineProbabilities: Float32Array.from(trainBaselineProbabilities),
    trainingDateCounts,
    testX: testX.subarray(0, testCount * FEATURE_COUNT),
    testY: testY.subarray(0, testCount),
    testBaseline: testBaseline.subarray(0, testCount),
    testBaselineProbabilities: testBaselineProbabilities.subarray(0, testCount * 3),
    trainCount,
    testCount,
    diagnostics,
    trainingArchiveMatches,
    testArchiveMatches,
    archiveMatches: records.length,
    cutoffDate,
    oldestDate: records[0]?.dateKey || "",
    newestDate: records.at(-1)?.dateKey || "",
    signature: MODEL_VERSION + ":" + records.length + ":" + (records[0]?.dateKey || "") + ":" +
      (records.at(-1)?.dateKey || "") + ":" + hash.toString(16),
    teamHistory
  };
}

function calculateNormalization(features, sampleCount) {
  const means = new Float64Array(FEATURE_COUNT);
  const scales = new Float64Array(FEATURE_COUNT);
  for (let row = 0; row < sampleCount; row++) {
    const offset = row * FEATURE_COUNT;
    for (let column = 1; column < FEATURE_COUNT; column++) means[column] += features[offset + column];
  }
  for (let column = 1; column < FEATURE_COUNT; column++) means[column] /= Math.max(1, sampleCount);
  for (let row = 0; row < sampleCount; row++) {
    const offset = row * FEATURE_COUNT;
    for (let column = 1; column < FEATURE_COUNT; column++) {
      const delta = features[offset + column] - means[column];
      scales[column] += delta * delta;
    }
  }
  for (let column = 1; column < FEATURE_COUNT; column++) {
    scales[column] = Math.sqrt(scales[column] / Math.max(1, sampleCount)) || 1;
  }
  means[0] = 0;
  scales[0] = 1;
  return { means, scales };
}

function probabilitiesFor(features, offset, weights, means, scales) {
  const logits = [0, 0, 0];
  for (let classIndex = 0; classIndex < 3; classIndex++) {
    const weightOffset = classIndex * FEATURE_COUNT;
    let sum = 0;
    for (let column = 0; column < FEATURE_COUNT; column++) {
      const normalized = (features[offset + column] - means[column]) / scales[column];
      sum += weights[weightOffset + column] * normalized;
    }
    logits[classIndex] = sum;
  }
  const maxLogit = Math.max(logits[0], logits[1], logits[2]);
  const exp = logits.map(value => Math.exp(value - maxLogit));
  const total = exp[0] + exp[1] + exp[2];
  return [exp[0] / total, exp[1] / total, exp[2] / total];
}

export async function trainSoftmaxRegression(trainX, trainY, {
  epochs = 10,
  learningRate = 0.018,
  l2 = 0.00005,
  onProgress = null
} = {}) {
  const sampleCount = trainY.length;
  if (!sampleCount || trainX.length !== sampleCount * FEATURE_COUNT) {
    throw new Error("Lojistik regresyon için eğitim verisi boş veya hatalı.");
  }
  const { means, scales } = calculateNormalization(trainX, sampleCount);
  const weights = new Float64Array(3 * FEATURE_COUNT);
  const order = new Uint32Array(sampleCount);
  const normalized = new Float64Array(FEATURE_COUNT);
  for (let index = 0; index < sampleCount; index++) order[index] = index;
  let seed = 0x5f3759df;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let index = sampleCount - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      const current = order[index];
      order[index] = order[swapIndex];
      order[swapIndex] = current;
    }
    const rate = learningRate / (1 + epoch * 0.12);
    for (let position = 0; position < sampleCount; position++) {
      const sampleIndex = order[position];
      const featureOffset = sampleIndex * FEATURE_COUNT;
      for (let column = 0; column < FEATURE_COUNT; column++) {
        normalized[column] = (trainX[featureOffset + column] - means[column]) / scales[column];
      }
      const logits = [0, 0, 0];
      for (let classIndex = 0; classIndex < 3; classIndex++) {
        const weightOffset = classIndex * FEATURE_COUNT;
        let sum = 0;
        for (let column = 0; column < FEATURE_COUNT; column++) sum += weights[weightOffset + column] * normalized[column];
        logits[classIndex] = sum;
      }
      const maxLogit = Math.max(logits[0], logits[1], logits[2]);
      const e0 = Math.exp(logits[0] - maxLogit);
      const e1 = Math.exp(logits[1] - maxLogit);
      const e2 = Math.exp(logits[2] - maxLogit);
      const total = e0 + e1 + e2;
      const probs = [e0 / total, e1 / total, e2 / total];
      for (let classIndex = 0; classIndex < 3; classIndex++) {
        const error = probs[classIndex] - (trainY[sampleIndex] === classIndex ? 1 : 0);
        const weightOffset = classIndex * FEATURE_COUNT;
        for (let column = 0; column < FEATURE_COUNT; column++) {
          const weightIndex = weightOffset + column;
          weights[weightIndex] -= rate * (error * normalized[column] + l2 * weights[weightIndex]);
        }
      }
      if (position > 0 && position % 8192 === 0) {
        onProgress?.({ epoch: epoch + 1, epochs, processed: position, total: sampleCount });
        await yieldToBrowser();
      }
    }
  }
  return { version: MODEL_VERSION, weights: Array.from(weights), means: Array.from(means), scales: Array.from(scales) };
}

function evaluateProbabilities(labels, getProbabilities) {
  const count = labels.length;
  const calibrationBins = Array.from({ length: 10 }, (_, index) => ({
    lower: index / 10,
    upper: (index + 1) / 10,
    count: 0,
    confidenceSum: 0,
    correct: 0
  }));
  if (!count) {
    return {
      count: 0,
      accuracy: 0,
      logLoss: 0,
      brier: 0,
      calibration: { ece: 0, bins: calibrationBins.map(({ lower, upper, count: binCount }) => ({
        lower, upper, count: binCount, meanConfidence: 0, accuracy: 0, gap: 0
      })) }
    };
  }
  let correct = 0, logLoss = 0, brier = 0;
  for (let index = 0; index < count; index++) {
    const probabilities = getProbabilities(index);
    const predicted = probabilities.indexOf(Math.max(...probabilities));
    const confidence = probabilities[predicted];
    const isCorrect = predicted === labels[index];
    if (isCorrect) correct++;
    const binIndex = Math.min(9, Math.max(0, Math.floor(confidence * 10)));
    const bin = calibrationBins[binIndex];
    bin.count++;
    bin.confidenceSum += confidence;
    if (isCorrect) bin.correct++;
    logLoss -= Math.log(Math.max(1e-12, probabilities[labels[index]]));
    for (let classIndex = 0; classIndex < 3; classIndex++) {
      const target = labels[index] === classIndex ? 1 : 0;
      const difference = probabilities[classIndex] - target;
      brier += difference * difference;
    }
  }
  let ece = 0;
  const bins = calibrationBins.map(({ lower, upper, count: binCount, confidenceSum, correct: binCorrect }) => {
    const meanConfidence = binCount ? confidenceSum / binCount : 0;
    const accuracy = binCount ? binCorrect / binCount : 0;
    const gap = binCount ? Math.abs(meanConfidence - accuracy) : 0;
    ece += binCount / count * gap;
    return { lower, upper, count: binCount, meanConfidence, accuracy, gap };
  });
  return {
    count,
    accuracy: correct / count,
    logLoss: logLoss / count,
    brier: brier / count,
    calibration: { ece, bins }
  };
}

export function evaluateModel(model, features, labels) {
  const weights = model.weights instanceof Float64Array ? model.weights : Float64Array.from(model.weights);
  const means = model.means instanceof Float64Array ? model.means : Float64Array.from(model.means);
  const scales = model.scales instanceof Float64Array ? model.scales : Float64Array.from(model.scales);
  return evaluateProbabilities(labels, index =>
    probabilitiesFor(features, index * FEATURE_COUNT, weights, means, scales)
  );
}

export function evaluateOddsBaseline(labels, baselineProbabilities) {
  return evaluateProbabilities(labels, index => [
    baselineProbabilities[index * 3],
    baselineProbabilities[index * 3 + 1],
    baselineProbabilities[index * 3 + 2]
  ]);
}

export async function evaluateWalkForward(rows, {
  trainingCutoffDate = "2025-04-12",
  onProgress = null
} = {}) {
  const cutoffDate = parseDateKey(trainingCutoffDate);
  if (!cutoffDate) throw new Error("Walk-forward için geçerli bir eğitim bitiş tarihi gerekli.");

  const modelConfig = { epochs: 10, learningRate: 0.018, l2: 0.00005 };
  const dataset = await buildChronologicalDataset(rows, {
    trainingCutoffDate: cutoffDate,
    onProgress
  });
  const dates = Array.from(dataset.trainingDateCounts, ([dateKey, matches]) => ({ dateKey, matches }))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  if (dates.length < 5 || !dataset.trainingArchiveMatches) {
    throw new Error("Dört walk-forward fold için en az beş farklı eğitim günü gerekli.");
  }

  const boundaries = [];
  let dateCursor = 0;
  let cumulativeMatches = 0;
  for (let block = 1; block < 5; block++) {
    const targetMatches = dataset.trainingArchiveMatches * block / 5;
    const maxCursor = dates.length - (5 - block);
    while (dateCursor < maxCursor && cumulativeMatches < targetMatches) {
      cumulativeMatches += dates[dateCursor].matches;
      dateCursor++;
    }
    if (dateCursor >= dates.length) {
      throw new Error("Kronolojik blok sınırları oluşturulamadı.");
    }
    boundaries.push(dates[dateCursor].dateKey);
  }

  const blockStarts = [dates[0].dateKey, ...boundaries];
  const blockEnds = [...boundaries, null];
  const blocks = blockStarts.map((startDate, index) => {
    const endDate = blockEnds[index];
    const dayRows = dates.filter(item =>
      item.dateKey >= startDate && (!endDate || item.dateKey < endDate)
    );
    return {
      block: index + 1,
      startDate,
      endDate,
      matches: dayRows.reduce((sum, item) => sum + item.matches, 0),
      days: dayRows.length,
      oddsSamples: dataset.trainDateKeys.filter(dateKey =>
        dateKey >= startDate && (!endDate || dateKey < endDate)
      ).length
    };
  });

  const folds = [];
  for (let foldIndex = 1; foldIndex <= 4; foldIndex++) {
    const validationStart = blocks[foldIndex].startDate;
    const validationEnd = blocks[foldIndex].endDate;
    const trainingIndices = [];
    const validationIndices = [];

    for (let index = 0; index < dataset.trainDateKeys.length; index++) {
      const dateKey = dataset.trainDateKeys[index];
      if (dateKey < validationStart) trainingIndices.push(index);
      else if (!validationEnd || dateKey < validationEnd) validationIndices.push(index);
    }

    if (!trainingIndices.length || !validationIndices.length) {
      throw new Error("Fold " + foldIndex + " için oranlı eğitim veya doğrulama örneği bulunamadı.");
    }

    const copyFeatures = indices => {
      const result = new Float32Array(indices.length * FEATURE_COUNT);
      for (let row = 0; row < indices.length; row++) {
        const sourceOffset = indices[row] * FEATURE_COUNT;
        result.set(dataset.trainX.subarray(sourceOffset, sourceOffset + FEATURE_COUNT), row * FEATURE_COUNT);
      }
      return result;
    };
    const copyLabels = indices => Uint8Array.from(indices, index => dataset.trainY[index]);
    const copyBaseline = indices => {
      const result = new Float32Array(indices.length * 3);
      for (let row = 0; row < indices.length; row++) {
        const sourceOffset = indices[row] * 3;
        result.set(dataset.trainBaselineProbabilities.subarray(sourceOffset, sourceOffset + 3), row * 3);
      }
      return result;
    };

    onProgress?.({
      stage: "Walk-forward fold " + foldIndex + "/4 eğitiliyor",
      fold: foldIndex,
      totalFolds: 4
    });
    const trainingX = copyFeatures(trainingIndices);
    const trainingY = copyLabels(trainingIndices);
    const validationX = copyFeatures(validationIndices);
    const validationY = copyLabels(validationIndices);
    const model = await trainSoftmaxRegression(trainingX, trainingY, {
      ...modelConfig,
      onProgress: progress => onProgress?.({
        ...progress,
        fold: foldIndex,
        totalFolds: 4,
        stage: "Walk-forward fold " + foldIndex + "/4 · lojistik regresyon"
      })
    });

    const trainingDates = dates.filter(item => item.dateKey < validationStart);
    const trainingArchiveMatches = trainingDates.reduce((sum, item) => sum + item.matches, 0);
    const validationArchiveMatches = blocks[foldIndex].matches;
    folds.push({
      fold: foldIndex,
      trainingStartDate: blocks[0].startDate,
      trainingEndDate: trainingDates.at(-1)?.dateKey || "",
      validationStartDate: validationStart,
      validationEndDate: validationEnd,
      trainingArchiveMatches,
      validationArchiveMatches,
      trainingSamples: trainingIndices.length,
      validationSamples: validationIndices.length,
      validationMatchKeys: validationIndices.map(index => dataset.trainMatchKeys[index]),
      ai: evaluateModel(model, validationX, validationY),
      exor: evaluateOddsBaseline(validationY, copyBaseline(validationIndices))
    });
  }

  return {
    trainingCutoffDate: cutoffDate,
    signature: dataset.signature,
    archiveMatches: dataset.trainingArchiveMatches,
    oddsSamples: dataset.trainCount,
    modelConfig,
    blocks,
    folds
  };
}


const RESIDUAL_FEATURE_INDICES = [1, 2, 3, 4, 5, 6, 7, 8];

function normalizeResidualBaseline(probabilities, epsilon = 1e-7) {
  if (!probabilities || probabilities.length !== 3) {
    throw new Error("Residual model için üç piyasa olasılığı gerekli.");
  }
  const clipped = Array.from(probabilities, value => {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error("Piyasa olasılığı sonlu bir sayı olmalı.");
    return Math.min(1 - epsilon, Math.max(epsilon, number));
  });
  const total = clipped[0] + clipped[1] + clipped[2];
  return clipped.map(value => value / total);
}

export function predictResidualProbabilities(model, features, baselineProbabilities) {
  const weights = model.weights instanceof Float64Array ? model.weights : Float64Array.from(model.weights);
  const means = model.means instanceof Float64Array ? model.means : Float64Array.from(model.means);
  const scales = model.scales instanceof Float64Array ? model.scales : Float64Array.from(model.scales);
  const alpha = Number(model.alpha);
  if (weights.length !== 3 * RESIDUAL_FEATURE_INDICES.length ||
      means.length !== RESIDUAL_FEATURE_INDICES.length ||
      scales.length !== RESIDUAL_FEATURE_INDICES.length ||
      !Number.isFinite(alpha) || alpha < 0) {
    throw new Error("Residual model parametreleri hatalı.");
  }
  const baseline = normalizeResidualBaseline(baselineProbabilities, model.epsilon || 1e-7);
  const vector = Float32Array.from(features);
  const normalized = RESIDUAL_FEATURE_INDICES.map((column, index) =>
    (vector[column] - means[index]) / scales[index]
  );
  const logits = baseline.map(value => Math.log(value));
  for (let classIndex = 0; classIndex < 3; classIndex++) {
    const weightOffset = classIndex * RESIDUAL_FEATURE_INDICES.length;
    let offset = 0;
    for (let column = 0; column < normalized.length; column++) {
      offset += weights[weightOffset + column] * normalized[column];
    }
    logits[classIndex] += alpha * offset;
  }
  const maxLogit = Math.max(logits[0], logits[1], logits[2]);
  const exp = logits.map(value => Math.exp(value - maxLogit));
  const total = exp[0] + exp[1] + exp[2];
  return exp.map(value => value / total);
}

export async function trainResidualSoftmaxRegression(trainX, trainY, trainBaselineProbabilities, {
  epochs = 10,
  learningRate = 0.018,
  l2 = 0.00005,
  alpha = 0.25,
  epsilon = 1e-7,
  onProgress = null
} = {}) {
  const sampleCount = trainY.length;
  const featureCount = RESIDUAL_FEATURE_INDICES.length;
  if (!sampleCount || trainX.length !== sampleCount * FEATURE_COUNT ||
      trainBaselineProbabilities.length !== sampleCount * 3) {
    throw new Error("Residual lojistik regresyon için eğitim verisi boş veya hatalı.");
  }
  if (!Number.isFinite(alpha) || alpha <= 0 || !Number.isFinite(epsilon) ||
      epsilon <= 0 || epsilon >= 0.5 || !Number.isFinite(l2) || l2 < 0) {
    throw new Error("Residual model hiperparametreleri geçersiz.");
  }

  const means = new Float64Array(featureCount);
  const scales = new Float64Array(featureCount);
  for (let row = 0; row < sampleCount; row++) {
    const offset = row * FEATURE_COUNT;
    for (let column = 0; column < featureCount; column++) {
      means[column] += trainX[offset + RESIDUAL_FEATURE_INDICES[column]];
    }
  }
  for (let column = 0; column < featureCount; column++) means[column] /= sampleCount;
  for (let row = 0; row < sampleCount; row++) {
    const offset = row * FEATURE_COUNT;
    for (let column = 0; column < featureCount; column++) {
      const delta = trainX[offset + RESIDUAL_FEATURE_INDICES[column]] - means[column];
      scales[column] += delta * delta;
    }
  }
  for (let column = 0; column < featureCount; column++) {
    scales[column] = Math.sqrt(scales[column] / sampleCount) || 1;
  }

  const weights = new Float64Array(3 * featureCount);
  const order = new Uint32Array(sampleCount);
  const normalized = new Float64Array(featureCount);
  for (let index = 0; index < sampleCount; index++) order[index] = index;
  let seed = 0x5f3759df;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let index = sampleCount - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      const current = order[index];
      order[index] = order[swapIndex];
      order[swapIndex] = current;
    }
    const rate = learningRate / (1 + epoch * 0.12);
    for (let position = 0; position < sampleCount; position++) {
      const sampleIndex = order[position];
      const featureOffset = sampleIndex * FEATURE_COUNT;
      for (let column = 0; column < featureCount; column++) {
        const sourceColumn = RESIDUAL_FEATURE_INDICES[column];
        normalized[column] = (trainX[featureOffset + sourceColumn] - means[column]) / scales[column];
      }
      const baseline = normalizeResidualBaseline(
        trainBaselineProbabilities.subarray(sampleIndex * 3, sampleIndex * 3 + 3),
        epsilon
      );
      const logits = baseline.map(value => Math.log(value));
      for (let classIndex = 0; classIndex < 3; classIndex++) {
        const weightOffset = classIndex * featureCount;
        let offset = 0;
        for (let column = 0; column < featureCount; column++) {
          offset += weights[weightOffset + column] * normalized[column];
        }
        logits[classIndex] += alpha * offset;
      }
      const maxLogit = Math.max(logits[0], logits[1], logits[2]);
      const e0 = Math.exp(logits[0] - maxLogit);
      const e1 = Math.exp(logits[1] - maxLogit);
      const e2 = Math.exp(logits[2] - maxLogit);
      const total = e0 + e1 + e2;
      const probabilities = [e0 / total, e1 / total, e2 / total];

      for (let classIndex = 0; classIndex < 3; classIndex++) {
        const error = probabilities[classIndex] - (trainY[sampleIndex] === classIndex ? 1 : 0);
        const weightOffset = classIndex * featureCount;
        for (let column = 0; column < featureCount; column++) {
          const weightIndex = weightOffset + column;
          const gradient = error * alpha * normalized[column] + l2 * weights[weightIndex];
          weights[weightIndex] -= rate * gradient;
        }
      }
      if (position > 0 && position % 8192 === 0) {
        onProgress?.({ epoch: epoch + 1, epochs, processed: position, total: sampleCount });
        await yieldToBrowser();
      }
    }
  }

  return {
    version: MODEL_VERSION,
    weights: Array.from(weights),
    means: Array.from(means),
    scales: Array.from(scales),
    alpha,
    epsilon,
    featureIndices: RESIDUAL_FEATURE_INDICES.slice(),
    featureNames: RESIDUAL_FEATURE_INDICES.map(index => FEATURE_NAMES[index])
  };
}

export function evaluateResidualModel(model, features, labels, baselineProbabilities) {
  if (features.length !== labels.length * FEATURE_COUNT ||
      baselineProbabilities.length !== labels.length * 3) {
    throw new Error("Residual değerlendirme verisi boyutları uyuşmuyor.");
  }
  return evaluateProbabilities(labels, index =>
    predictResidualProbabilities(
      model,
      features.subarray(index * FEATURE_COUNT, (index + 1) * FEATURE_COUNT),
      baselineProbabilities.subarray(index * 3, index * 3 + 3)
    )
  );
}

function weightedWalkForwardMetrics(folds, key) {
  const total = folds.reduce((sum, fold) => sum + fold[key].count, 0);
  const calibrationBins = Array.from({ length: 10 }, (_, index) => ({
    lower: index / 10,
    upper: (index + 1) / 10,
    count: 0,
    confidenceSum: 0,
    correct: 0
  }));
  if (!total) {
    return {
      count: 0,
      accuracy: 0,
      logLoss: 0,
      brier: 0,
      calibration: {
        ece: 0,
        bins: calibrationBins.map(({ lower, upper, count }) => ({
          lower, upper, count, meanConfidence: 0, accuracy: 0, gap: 0
        }))
      }
    };
  }

  for (const fold of folds) {
    const sourceBins = fold[key].calibration?.bins || [];
    for (let index = 0; index < calibrationBins.length; index++) {
      const source = sourceBins[index];
      if (!source || !source.count) continue;
      const target = calibrationBins[index];
      target.count += source.count;
      target.confidenceSum += source.meanConfidence * source.count;
      target.correct += source.accuracy * source.count;
    }
  }

  let ece = 0;
  const bins = calibrationBins.map(({ lower, upper, count, confidenceSum, correct }) => {
    const meanConfidence = count ? confidenceSum / count : 0;
    const accuracy = count ? correct / count : 0;
    const gap = count ? Math.abs(meanConfidence - accuracy) : 0;
    ece += count / total * gap;
    return { lower, upper, count, meanConfidence, accuracy, gap };
  });

  return {
    count: total,
    accuracy: folds.reduce((sum, fold) => sum + fold[key].accuracy * fold[key].count, 0) / total,
    logLoss: folds.reduce((sum, fold) => sum + fold[key].logLoss * fold[key].count, 0) / total,
    brier: folds.reduce((sum, fold) => sum + fold[key].brier * fold[key].count, 0) / total,
    calibration: { ece, bins }
  };
}

export async function evaluateResidualWalkForward(rows, {
  trainingCutoffDate = "2025-04-12",
  onProgress = null
} = {}) {
  const cutoffDate = parseDateKey(trainingCutoffDate);
  if (!cutoffDate) throw new Error("Residual walk-forward için geçerli bir eğitim bitiş tarihi gerekli.");

  const modelConfig = {
    epochs: 10,
    learningRate: 0.018,
    l2: 0.00005,
    alpha: 0.25,
    epsilon: 1e-7
  };
  const pairedPredictions = [];
  const dataset = await buildChronologicalDataset(rows, {
    trainingCutoffDate: cutoffDate,
    onProgress
  });
  const dates = Array.from(dataset.trainingDateCounts, ([dateKey, matches]) => ({ dateKey, matches }))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  if (dates.length < 5 || !dataset.trainingArchiveMatches) {
    throw new Error("Dört residual walk-forward fold için en az beş farklı eğitim günü gerekli.");
  }

  const boundaries = [];
  let dateCursor = 0;
  let cumulativeMatches = 0;
  for (let block = 1; block < 5; block++) {
    const targetMatches = dataset.trainingArchiveMatches * block / 5;
    const maxCursor = dates.length - (5 - block);
    while (dateCursor < maxCursor && cumulativeMatches < targetMatches) {
      cumulativeMatches += dates[dateCursor].matches;
      dateCursor++;
    }
    if (dateCursor >= dates.length) throw new Error("Residual kronolojik blok sınırları oluşturulamadı.");
    boundaries.push(dates[dateCursor].dateKey);
  }

  const blockStarts = [dates[0].dateKey, ...boundaries];
  const blockEnds = [...boundaries, null];
  const blocks = blockStarts.map((startDate, index) => {
    const endDate = blockEnds[index];
    const dayRows = dates.filter(item =>
      item.dateKey >= startDate && (!endDate || item.dateKey < endDate)
    );
    return {
      block: index + 1,
      startDate,
      endDate,
      matches: dayRows.reduce((sum, item) => sum + item.matches, 0),
      days: dayRows.length,
      oddsSamples: dataset.trainDateKeys.filter(dateKey =>
        dateKey >= startDate && (!endDate || dateKey < endDate)
      ).length
    };
  });

  const folds = [];
  for (let foldIndex = 1; foldIndex <= 4; foldIndex++) {
    const validationStart = blocks[foldIndex].startDate;
    const validationEnd = blocks[foldIndex].endDate;
    const trainingIndices = [];
    const validationIndices = [];
    for (let index = 0; index < dataset.trainDateKeys.length; index++) {
      const dateKey = dataset.trainDateKeys[index];
      if (dateKey < validationStart) trainingIndices.push(index);
      else if (!validationEnd || dateKey < validationEnd) validationIndices.push(index);
    }
    if (!trainingIndices.length || !validationIndices.length) {
      throw new Error("Residual fold " + foldIndex + " için eğitim veya doğrulama örneği bulunamadı.");
    }

    const copyFeatures = indices => {
      const result = new Float32Array(indices.length * FEATURE_COUNT);
      for (let row = 0; row < indices.length; row++) {
        const sourceOffset = indices[row] * FEATURE_COUNT;
        result.set(dataset.trainX.subarray(sourceOffset, sourceOffset + FEATURE_COUNT), row * FEATURE_COUNT);
      }
      return result;
    };
    const copyLabels = indices => Uint8Array.from(indices, index => dataset.trainY[index]);
    const copyBaseline = indices => {
      const result = new Float32Array(indices.length * 3);
      for (let row = 0; row < indices.length; row++) {
        const sourceOffset = indices[row] * 3;
        result.set(dataset.trainBaselineProbabilities.subarray(sourceOffset, sourceOffset + 3), row * 3);
      }
      return result;
    };

    onProgress?.({ stage: "Residual walk-forward fold " + foldIndex + "/4 eğitiliyor", fold: foldIndex, totalFolds: 4 });
    const trainingX = copyFeatures(trainingIndices);
    const trainingY = copyLabels(trainingIndices);
    const trainingBaseline = copyBaseline(trainingIndices);
    const validationX = copyFeatures(validationIndices);
    const validationY = copyLabels(validationIndices);
    const validationBaseline = copyBaseline(validationIndices);
    const model = await trainResidualSoftmaxRegression(trainingX, trainingY, trainingBaseline, {
      ...modelConfig,
      onProgress: progress => onProgress?.({
        ...progress,
        fold: foldIndex,
        totalFolds: 4,
        stage: "Residual walk-forward fold " + foldIndex + "/4 · offset eğitimi"
      })
    });

    for (let row = 0; row < validationIndices.length; row++) {
      const datasetIndex = validationIndices[row];
      const featureOffset = row * FEATURE_COUNT;
      const baselineOffset = row * 3;
      const pExor = Array.from(validationBaseline.subarray(baselineOffset, baselineOffset + 3));
      const pAi = predictResidualProbabilities(
        model,
        validationX.subarray(featureOffset, featureOffset + FEATURE_COUNT),
        pExor
      );
      const y = validationY[row];
      pairedPredictions.push({
        matchKey: dataset.trainMatchKeys[datasetIndex],
        date: dataset.trainDateKeys[datasetIndex],
        fold: foldIndex,
        y,
        p_exor: pExor,
        p_ai: pAi,
        deltaLogLoss: Math.log(pExor[y]) - Math.log(pAi[y])
      });
    }

    const trainingDates = dates.filter(item => item.dateKey < validationStart);
    folds.push({
      fold: foldIndex,
      trainingStartDate: blocks[0].startDate,
      trainingEndDate: trainingDates.at(-1)?.dateKey || "",
      validationStartDate: validationStart,
      validationEndDate: validationEnd,
      trainingArchiveMatches: trainingDates.reduce((sum, item) => sum + item.matches, 0),
      validationArchiveMatches: blocks[foldIndex].matches,
      trainingSamples: trainingIndices.length,
      validationSamples: validationIndices.length,
      ai: evaluateResidualModel(model, validationX, validationY, validationBaseline),
      exor: evaluateOddsBaseline(validationY, validationBaseline)
    });
  }

  const expectedPredictionCount = folds.reduce((sum, fold) => sum + fold.validationSamples, 0);
  if (pairedPredictions.length !== expectedPredictionCount) {
    throw new Error("Eşleştirilmiş tahmin sayısı fold doğrulama toplamıyla uyuşmuyor.");
  }
  const seenMatchKeys = new Set();
  const seenDateMatchKeys = new Set();
  for (const prediction of pairedPredictions) {
    const matchKey = String(prediction.matchKey || "").trim();
    if (!matchKey) throw new Error("Doğrulama tahmininde Maç ID eksik.");
    if (seenMatchKeys.has(matchKey)) throw new Error("Tekrarlanan Maç ID: " + matchKey);
    seenMatchKeys.add(matchKey);
    const dateMatchKey = prediction.date + "|" + matchKey;
    if (seenDateMatchKeys.has(dateMatchKey)) {
      throw new Error("Tekrarlanan tarih + Maç ID: " + dateMatchKey);
    }
    seenDateMatchKeys.add(dateMatchKey);
  }

  return {
    experiment: "residual-logit-offset-v1",
    trainingCutoffDate: cutoffDate,
    signature: dataset.signature,
    archiveMatches: dataset.trainingArchiveMatches,
    oddsSamples: dataset.trainCount,
    modelConfig,
    featureNames: RESIDUAL_FEATURE_INDICES.map(index => FEATURE_NAMES[index]),
    blocks,
    folds,
    predictionCount: pairedPredictions.length,
    pairedPredictions,
    weighted: {
      ai: weightedWalkForwardMetrics(folds, "ai"),
      exor: weightedWalkForwardMetrics(folds, "exor")
    }
  };
}

export function predictProbabilities(model, features) {
  const weights = model.weights instanceof Float64Array ? model.weights : Float64Array.from(model.weights);
  const means = model.means instanceof Float64Array ? model.means : Float64Array.from(model.means);
  const scales = model.scales instanceof Float64Array ? model.scales : Float64Array.from(model.scales);
  const vector = Float32Array.from(features);
  return probabilitiesFor(vector, 0, weights, means, scales);
}


const MARKET_MODEL_VERSION = 2;
const MARKET_CONFIGS = [
  {
    id: "iy", title: "İY Sonucu", classCount: 3, choices: ["1", "X", "2"],
    score: "half", odds: [
      ["1. Yarı Sonucu | 1", "İY Sonucu | 1", "IY1"],
      ["1. Yarı Sonucu | X", "İY Sonucu | X", "IYX"],
      ["1. Yarı Sonucu | 2", "İY Sonucu | 2", "IY2"]
    ]
  },
  {
    id: "iy05", title: "İY 0,5 Alt/Üst", classCount: 2, choices: ["Alt", "Üst"],
    score: "half", odds: [
      ["1. Yarı 0,5 Alt/Üst | Alt", "İY 0,5 Alt/Üst | Alt", "IY05Alt"],
      ["1. Yarı 0,5 Alt/Üst | Üst", "İY 0,5 Alt/Üst | Üst", "IY05Ust"]
    ]
  },
  {
    id: "au25", title: "2,5 Alt/Üst", classCount: 2, choices: ["Alt", "Üst"],
    score: "full", odds: [
      ["2,5 Alt/Üst | Alt", "2.5 Alt/Üst | Alt", "A25Alt"],
      ["2,5 Alt/Üst | Üst", "2.5 Alt/Üst | Üst", "A25Ust"]
    ]
  },
  {
    id: "kg", title: "Karşılıklı Gol", classCount: 2, choices: ["Var", "Yok"],
    score: "full", odds: [
      ["Karşılıklı Gol | Var", "KG | Var", "KGVar"],
      ["Karşılıklı Gol | Yok", "KG | Yok", "KGYok"]
    ]
  }
];

let activeMarketModels = Object.create(null);
let activeMarketModelsReady = false;

function marketTarget(row, config) {
  return getMarketTarget(row, config.id);
}

function marketOddsFromRow(row, config) {
  const values = config.odds.map(aliases => parseOdd(readField(row, aliases)));
  if (values.some(number => !Number.isFinite(number))) return null;
  const inverse = values.map(number => 1 / number);
  const total = inverse.reduce((sum, number) => sum + number, 0);
  if (!Number.isFinite(total) || total <= 0) return null;
  const normalized = inverse.map(number => number / total);
  return config.classCount === 2 ? [normalized[0], normalized[1], 0] : normalized;
}

function marketOddsFromInput(odds, config) {
  const keys = config.id === "iy" ? ["IY1", "IYX", "IY2"]
    : config.id === "iy05" ? ["IY05Alt", "IY05Ust"]
    : config.id === "au25" ? ["A25Alt", "A25Ust"]
    : ["KGVar", "KGYok"];
  const values = keys.map(key => parseOdd(odds?.[key]));
  if (values.some(number => !Number.isFinite(number))) return null;
  const inverse = values.map(number => 1 / number);
  const total = inverse.reduce((sum, number) => sum + number, 0);
  if (!Number.isFinite(total) || total <= 0) return null;
  const normalized = inverse.map(number => number / total);
  return config.classCount === 2 ? [normalized[0], normalized[1], 0] : normalized;
}

async function buildMarketDataset(rows, config, { holdoutMatches = 10000, onProgress = null } = {}) {
  const source = Array.isArray(rows) ? rows : [];
  const records = [];
  let hash = hashString(2166136261, config.id + ":" + MARKET_MODEL_VERSION);
  for (let index = 0; index < source.length; index++) {
    const row = source[index];
    const dateKey = parseDateKey(readField(row, ["Tarih", "Maç Tarihi", "Date"]));
    const homeName = readField(row, ["Ev Sahibi", "Ev Sahibi Takım", "Ev Takım", "Home"]);
    const awayName = readField(row, ["Deplasman", "Deplasman Takım", "Konuk Takım", "Away"]);
    const fullScore = parseScore(readField(row, ["Ms Skor", "MS Skor", "Skor", "FT Skor"]));
    if (!dateKey || !homeName || !awayName || !fullScore) continue;
    const odds = marketOddsFromRow(row, config);
    const target = marketTarget(row, config);
    records.push({
      index, dateKey, timeMinutes: parseTimeMinutes(readField(row, ["Saat"])),
      homeName, awayName, home: normalizeTeam(homeName), away: normalizeTeam(awayName),
      fullScore, odds, target, matchKey: value(row, "Maç ID") || [dateKey, homeName, awayName].join("|")
    });
    hash = hashString(hash, [dateKey, homeName, awayName, fullScore.home, fullScore.away,
      target == null ? "no-target" : target, odds ? odds.join(",") : "no-odds"].join("|"));
    if (index > 0 && index % 16000 === 0) {
      onProgress?.({ stage: config.title + " verileri hazırlanıyor", processed: index, total: source.length });
      await yieldToBrowser();
    }
  }
  records.sort((a, b) => a.dateKey.localeCompare(b.dateKey) ||
    a.timeMinutes - b.timeMinutes || a.index - b.index);
  const splitIndex = Math.max(0, records.length - Math.max(1, Number(holdoutMatches) || 10000));
  const cutoffDate = records[splitIndex]?.dateKey || "";
  const trainX = new Float32Array(records.length * FEATURE_COUNT);
  const trainY = new Uint8Array(records.length);
  const testX = new Float32Array(records.length * FEATURE_COUNT);
  const testY = new Uint8Array(records.length);
  const trainClassCounts = Array(config.classCount).fill(0);
  const testClassCounts = Array(config.classCount).fill(0);
  let trainCount = 0, testCount = 0;
  const teamHistory = new Map();
  for (let start = 0; start < records.length;) {
    let end = start + 1;
    const dateKey = records[start].dateKey;
    while (end < records.length && records[end].dateKey === dateKey) end++;
    for (let index = start; index < end; index++) {
      const record = records[index];
      if (!record.odds || record.target == null) continue;
      const features = makeFeatures(
        teamHistory.get(record.home) || [],
        teamHistory.get(record.away) || [],
        record.odds
      );
      if (record.dateKey < cutoffDate) {
        trainX.set(features, trainCount * FEATURE_COUNT);
        trainY[trainCount++] = record.target;
        trainClassCounts[record.target]++;
      } else {
        testX.set(features, testCount * FEATURE_COUNT);
        testY[testCount++] = record.target;
        testClassCounts[record.target]++;
      }
    }
    // Same-day fixtures cannot use one another's results as pre-match features.
    for (let index = start; index < end; index++) {
      const record = records[index];
      addTeamResult(teamHistory, record.home, record.fullScore.home, record.fullScore.away);
      addTeamResult(teamHistory, record.away, record.fullScore.away, record.fullScore.home);
    }
    start = end;
    if (start % 8000 === 0 || start === records.length) {
      onProgress?.({ stage: config.title + " takım geçmişi hazırlanıyor", processed: end, total: records.length });
      await yieldToBrowser();
    }
  }
  return {
    trainX: trainX.subarray(0, trainCount * FEATURE_COUNT),
    trainY: trainY.subarray(0, trainCount),
    testX: testX.subarray(0, testCount * FEATURE_COUNT),
    testY: testY.subarray(0, testCount),
    trainCount, testCount, trainClassCounts, testClassCounts,
    signature: MARKET_MODEL_VERSION + ":" + config.id + ":" + records.length + ":" +
      (records[0]?.dateKey || "") + ":" + (records.at(-1)?.dateKey || "") + ":" + hash.toString(16),
    cutoffDate, archiveMatches: records.length,
    trainingArchiveMatches: splitIndex,
    oldestDate: records[0]?.dateKey || "",
    newestDate: records.at(-1)?.dateKey || "",
    teamHistory
  };
}

function probabilitiesForMarket(features, model, classCount) {
  const weights = model.weights instanceof Float64Array ? model.weights : Float64Array.from(model.weights);
  const means = model.means instanceof Float64Array ? model.means : Float64Array.from(model.means);
  const scales = model.scales instanceof Float64Array ? model.scales : Float64Array.from(model.scales);
  const logits = new Array(classCount).fill(0);
  for (let classIndex = 0; classIndex < classCount; classIndex++) {
    const offset = classIndex * FEATURE_COUNT;
    for (let column = 0; column < FEATURE_COUNT; column++) {
      const normalized = (features[column] - means[column]) / scales[column];
      logits[classIndex] += weights[offset + column] * normalized;
    }
  }
  const maxLogit = Math.max(...logits);
  const exponentials = logits.map(logit => Math.exp(logit - maxLogit));
  const total = exponentials.reduce((sum, number) => sum + number, 0);
  return exponentials.map(number => number / total);
}

async function trainMarketRegression(trainX, trainY, classCount, {
  epochs = 6, learningRate = 0.018, l2 = 0.00005, onProgress = null
} = {}) {
  const sampleCount = trainY.length;
  if (!sampleCount || trainX.length !== sampleCount * FEATURE_COUNT ||
      trainY.some(label => label >= classCount)) {
    throw new Error("Market modeli için eğitim verisi boş veya hatalı.");
  }
  const { means, scales } = calculateNormalization(trainX, sampleCount);
  const weights = new Float64Array(classCount * FEATURE_COUNT);
  const order = new Uint32Array(sampleCount);
  const normalized = new Float64Array(FEATURE_COUNT);
  for (let index = 0; index < sampleCount; index++) order[index] = index;
  let seed = 0x6d2b79f5;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let index = sampleCount - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));
      [order[index], order[swap]] = [order[swap], order[index]];
    }
    const rate = learningRate / (1 + epoch * 0.12);
    for (let position = 0; position < sampleCount; position++) {
      const sampleIndex = order[position];
      const featureOffset = sampleIndex * FEATURE_COUNT;
      for (let column = 0; column < FEATURE_COUNT; column++) {
        normalized[column] = (trainX[featureOffset + column] - means[column]) / scales[column];
      }
      const logits = new Array(classCount).fill(0);
      for (let classIndex = 0; classIndex < classCount; classIndex++) {
        const weightOffset = classIndex * FEATURE_COUNT;
        for (let column = 0; column < FEATURE_COUNT; column++) {
          logits[classIndex] += weights[weightOffset + column] * normalized[column];
        }
      }
      const maxLogit = Math.max(...logits);
      const exponentials = logits.map(logit => Math.exp(logit - maxLogit));
      const total = exponentials.reduce((sum, number) => sum + number, 0);
      for (let classIndex = 0; classIndex < classCount; classIndex++) {
        const probability = exponentials[classIndex] / total;
        const error = probability - (trainY[sampleIndex] === classIndex ? 1 : 0);
        const weightOffset = classIndex * FEATURE_COUNT;
        for (let column = 0; column < FEATURE_COUNT; column++) {
          const weightIndex = weightOffset + column;
          weights[weightIndex] -= rate * (error * normalized[column] + l2 * weights[weightIndex]);
        }
      }
      if (position > 0 && position % 8192 === 0) {
        onProgress?.({ epoch: epoch + 1, epochs, processed: position, total: sampleCount });
        await yieldToBrowser();
      }
    }
  }
  return { version: MARKET_MODEL_VERSION, classCount, weights: Array.from(weights),
    means: Array.from(means), scales: Array.from(scales) };
}

function readSavedMarketModel(config, signature) {
  try {
    if (typeof localStorage === "undefined") return null;
    const parsed = JSON.parse(localStorage.getItem("exor_ml_market_v2_" + config.id) || "null");
    if (!parsed || parsed.signature !== signature || parsed.version !== MARKET_MODEL_VERSION ||
        parsed.classCount !== config.classCount ||
        !Array.isArray(parsed.weights) || parsed.weights.length !== config.classCount * FEATURE_COUNT) return null;
    return parsed;
  } catch (_) { return null; }
}

function saveMarketModel(config, model) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("exor_ml_market_v2_" + config.id, JSON.stringify(model));
    }
  } catch (error) {
    console.warn("[EXOR AI] " + config.title + " modeli kaydedilemedi:", error);
  }
}

async function ensureAdditionalMarketModels(rows, onProgress) {
  activeMarketModels = Object.create(null);
  activeMarketModels.ms = activeModel;
  for (const config of MARKET_CONFIGS) {
    const dataset = await buildMarketDataset(rows, config, { onProgress });
    const enoughClasses = dataset.trainClassCounts.every(count => count >= 50);
    if (dataset.trainCount < 1000 || dataset.testCount < 100 || !enoughClasses) {
      activeMarketModels[config.id] = null;
      onProgress?.({ stage: config.title + " için yeterli eğitim verisi yok", processed: dataset.trainCount, total: 1000 });
      continue;
    }
    const saved = readSavedMarketModel(config, dataset.signature);
    if (saved) {
      activeMarketModels[config.id] = saved;
      onProgress?.({ stage: config.title + " modeli hazır", processed: 1, total: 1 });
      continue;
    }
    onProgress?.({ stage: config.title + " modeli eğitiliyor", processed: 0, total: dataset.trainCount });
    const trained = await trainMarketRegression(dataset.trainX, dataset.trainY, config.classCount, {
      epochs: 6,
      learningRate: 0.018,
      onProgress: progress => onProgress?.({
        stage: config.title + " modeli eğitiliyor",
        processed: (progress.epoch - 1) * progress.total + progress.processed,
        total: progress.epochs * progress.total
      })
    });
    const model = {
      ...trained, signature: dataset.signature, cutoffDate: dataset.cutoffDate,
      archiveMatches: dataset.archiveMatches, trainingSamples: dataset.trainCount,
      testSamples: dataset.testCount, trainClassCounts: dataset.trainClassCounts,
      testClassCounts: dataset.testClassCounts, trainedAt: new Date().toISOString()
    };
    saveMarketModel(config, model);
    activeMarketModels[config.id] = model;
  }
  activeMarketModelsReady = true;
}

function readSavedModel(signature) {
  try {
    if (typeof localStorage === "undefined") return null;
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!parsed || parsed.signature !== signature || parsed.version !== MODEL_VERSION) return null;
    if (!Array.isArray(parsed.weights) || parsed.weights.length !== 3 * FEATURE_COUNT) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function saveModel(model) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(model));
  } catch (error) {
    console.warn("[EXOR AI] Model localStorage'a kaydedilemedi:", error);
  }
}

export async function ensureMLModel(rows, onProgress = null) {
  if (rows === activeRows && activeModel && activeMarketModelsReady) return activeModel;
  if (rows === activeRows && activePromise) return activePromise;
  activeRows = rows;
  activeModel = null;
  activeHistory = null;
  activeMarketModelsReady = false;
  activePromise = (async () => {
    const dataset = await buildChronologicalDataset(rows, { onProgress });
    activeHistory = dataset.teamHistory;
    const saved = readSavedModel(dataset.signature);
    if (saved) {
      activeModel = {
        ...saved,
        metrics: evaluateModel(saved, dataset.testX, dataset.testY),
        baseline: evaluateOddsBaseline(dataset.testY, dataset.testBaselineProbabilities)
      };
      saveModel(activeModel);
      onProgress?.({ stage: "Kayıtlı MS modeli yüklendi", processed: 1, total: 1 });
    } else {
      if (dataset.trainCount < 1000 || dataset.testCount < 100) {
        throw new Error("MS AI için yeterli tarihsel veri bulunamadı. Eğitim: " +
          dataset.trainCount.toLocaleString("tr-TR") + ", test: " +
          dataset.testCount.toLocaleString("tr-TR") + ".");
      }
      onProgress?.({ stage: "MS modeli eğitiliyor", processed: 0, total: dataset.trainCount });
      const trained = await trainSoftmaxRegression(dataset.trainX, dataset.trainY, {
        epochs: 10,
        learningRate: 0.018,
        onProgress: progress => onProgress?.({
          stage: "MS modeli eğitiliyor",
          processed: (progress.epoch - 1) * progress.total + progress.processed,
          total: progress.epochs * progress.total
        })
      });
      activeModel = {
        ...trained,
        signature: dataset.signature,
        cutoffDate: dataset.cutoffDate,
        oldestDate: dataset.oldestDate,
        newestDate: dataset.newestDate,
        archiveMatches: dataset.archiveMatches,
        trainingArchiveMatches: dataset.trainingArchiveMatches,
        testArchiveMatches: dataset.testArchiveMatches,
        trainingSamples: dataset.trainCount,
        testSamples: dataset.testCount,
        metrics: evaluateModel(trained, dataset.testX, dataset.testY),
        baseline: evaluateOddsBaseline(dataset.testY, dataset.testBaselineProbabilities),
        trainedAt: new Date().toISOString(),
        featureNames: FEATURE_NAMES
      };
      saveModel(activeModel);
      onProgress?.({ stage: "MS modeli hazır", processed: 1, total: 1 });
    }
    await ensureAdditionalMarketModels(rows, onProgress);
    return activeModel;
  })().catch(error => {
    activePromise = null;
    activeRows = null;
    activeModel = null;
    activeHistory = null;
    activeMarketModels = Object.create(null);
    activeMarketModelsReady = false;
    throw error;
  });
  return activePromise;
}

export function predictMatch({ home, away, odds } = {}) {
  if (!activeHistory || !activeMarketModelsReady) return null;
  const homeKey = normalizeTeam(home);
  const awayKey = normalizeTeam(away);
  if (!homeKey || !awayKey) return { error: "Ev sahibi ve deplasman takım adlarını girin." };
  const homeHistory = activeHistory.get(homeKey) || [];
  const awayHistory = activeHistory.get(awayKey) || [];
  const markets = Object.create(null);
  for (const config of MARKET_CONFIGS) {
    const model = activeMarketModels[config.id];
    const suppliedOdds = marketOddsFromInput(odds, config);
    if (!model) {
      markets[config.id] = null;
      continue;
    }
    const probabilities = suppliedOdds || (config.classCount === 2
      ? [0.5, 0.5, 0]
      : [1 / 3, 1 / 3, 1 / 3]);
    const features = makeFeatures(homeHistory, awayHistory, probabilities);
    const predicted = probabilitiesForMarket(features, model, config.classCount);
    const bestIndex = predicted.indexOf(Math.max(...predicted));
    markets[config.id] = {
      choices: config.choices.slice(),
      probabilities: predicted,
      choice: config.choices[bestIndex],
      confidence: predicted[bestIndex],
      oddsSource: suppliedOdds ? "market-odds" : "team-form"
    };
  }
  let msProbabilities = null;
  if (activeModel) {
    const msOdds = normalizeOdds(odds);
    if (msOdds) {
      const features = makeFeatures(homeHistory, awayHistory, msOdds);
      msProbabilities = predictProbabilities(activeModel, features);
      const bestIndex = msProbabilities.indexOf(Math.max(...msProbabilities));
      markets.ms = {
        choices: ["1", "X", "2"],
        probabilities: msProbabilities,
        choice: ["1", "X", "2"][bestIndex],
        confidence: msProbabilities[bestIndex]
      };
    } else {
      markets.ms = null;
    }
  }
  const classIndex = msProbabilities ? msProbabilities.indexOf(Math.max(...msProbabilities)) : -1;
  return {
    home, away, markets,
    classIndex,
    label: classIndex >= 0 ? CLASS_NAMES[classIndex] : "",
    confidence: classIndex >= 0 ? msProbabilities[classIndex] : 0,
    probabilities: msProbabilities
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

export function renderAIPrediction(host, prediction, model, status = "") {
  if (!host) return;
  host.style.display = "block";
  host.replaceChildren();
  const heading = element("h3", "ai-model-heading", "EXOR AI · Maç Tahminleri");
  host.appendChild(heading);
  if (status) {
    host.appendChild(element("div", "ai-model-status", status));
    return;
  }
  if (!prediction || prediction.error) {
    host.appendChild(element("div", "ai-model-status", prediction?.error || "Tahmin için veri bekleniyor."));
    return;
  }
  host.appendChild(element("div", "ai-model-status", prediction.home + " – " + prediction.away));
  const marketDefinitions = [
    { id: "iy", title: "İY Sonucu", choices: ["1", "X", "2"] },
    { id: "iy05", title: "İY 0,5 Alt / Üst", choices: ["Alt", "Üst"] },
    { id: "au25", title: "2,5 Alt / Üst", choices: ["Alt", "Üst"] },
    { id: "kg", title: "Karşılıklı Gol", choices: ["Var", "Yok"] },
    { id: "ms", title: "Maç Sonucu", choices: ["1", "X", "2"] }
  ];
  const hasMarketPredictions = prediction.markets && typeof prediction.markets === "object";
  const definitions = hasMarketPredictions
    ? marketDefinitions
    : [{ id: "ms", title: "Maç Sonucu", choices: ["1", "X", "2"] }];
  const card = element("section", "ai-prediction-card");
  card.appendChild(element("div", "ai-prediction-match", prediction.home + " – " + prediction.away));
  const grid = element("div", "ai-market-grid");
  let usedTeamHistory = false;
  for (const definition of definitions) {
    const market = hasMarketPredictions ? prediction.markets[definition.id] : {
      probabilities: prediction.probabilities, choices: definition.choices
    };
    const section = element("section", "ai-market-prediction");
    section.appendChild(element("h4", "ai-market-prediction-title", definition.title));
    if (!market?.probabilities || market.probabilities.length !== definition.choices.length) {
      section.appendChild(element("div", "ai-market-unavailable", "Tahmin verisi yok"));
      grid.appendChild(section);
      continue;
    }
    if (market.oddsSource === "team-form") usedTeamHistory = true;
    const outcomes = element("div", "ai-outcome-list");
    definition.choices.forEach((choice, index) => {
      const probability = Number(market.probabilities[index]);
      if (!Number.isFinite(probability)) return;
      const key = choice === "1" ? "home" : choice === "X" ? "draw" :
        choice === "2" ? "away" : choice === "Alt" ? "under" :
        choice === "Üst" ? "over" : choice === "Var" ? "yes" : "no";
      const item = element("div", "ai-outcome-chip is-" + key);
      const line = element("div", "ai-outcome-line");
      line.append(element("span", "ai-outcome-label", choice), element("strong", "ai-outcome-percent",
        "%" + (probability * 100).toFixed(1).replace(".", ",")));
      const track = element("div", "ai-outcome-track");
      const fill = element("span", "ai-outcome-fill");
      fill.style.width = Math.max(0, Math.min(100, probability * 100)).toFixed(2) + "%";
      track.appendChild(fill);
      item.append(line, track);
      outcomes.appendChild(item);
    });
    section.appendChild(outcomes);
    grid.appendChild(section);
  }
  card.appendChild(grid);
  if (usedTeamHistory) card.appendChild(element("div", "ai-model-status ai-card-note",
    "Güncel market oranı yok; takım geçmişi kullanıldı."));
  if (model?.metrics && model?.baseline) {
    const gap = (model.metrics.accuracy - model.baseline.accuracy) * 100;
    const note = gap < 0
      ? "Deneysel tahmin: son kronolojik testte EXOR oran referansından " + Math.abs(gap).toFixed(2).replace(".", ",") + " yüzde puan düşük doğruluk gösterdi."
      : "Son kronolojik testte AI doğruluğu EXOR oran referansını geçti.";
    card.appendChild(element("div", "ai-model-status ai-card-note ai-accuracy-note", note));
  }
  host.appendChild(card);
}

export function renderMLBacktest(host, model) {
  if (!host) return;
  host.style.display = "block";
  host.replaceChildren();
  if (!model?.metrics || !model?.baseline) {
    host.appendChild(element("div", "ai-model-status", "AI backtest sonucu henüz oluşturulmadı."));
    return;
  }
  host.appendChild(element("h3", "ai-model-heading", "AI vs EXOR · Kronolojik Backtesting"));
  host.appendChild(element("div", "ai-model-status",
    "Arşiv: " + Number(model.archiveMatches).toLocaleString("tr-TR") +
    " · Eğitim dönemi: " + model.oldestDate + " – " + model.cutoffDate +
    " öncesi · Test başlangıcı: " + model.cutoffDate +
    " · Test örneklemi: " + Number(model.testSamples).toLocaleString("tr-TR") +
    " · Son arşiv tarihi: " + model.newestDate));
  const table = element("table", "ai-backtest-table");
  const thead = element("thead");
  const header = element("tr");
  ["Model", "Accuracy", "Log-loss", "Brier", "ECE"].forEach(label => header.appendChild(element("th", "", label)));
  thead.appendChild(header);
  const tbody = element("tbody");
  const rows = [
    ["AI Lojistik Regresyon", model.metrics],
    ["EXOR · Marjsız oran favorisi", model.baseline]
  ];
  for (const [label, metrics] of rows) {
    const row = element("tr");
    row.appendChild(element("th", "", label));
    row.appendChild(element("td", "", "%" + (metrics.accuracy * 100).toFixed(2).replace(".", ",")));
    row.appendChild(element("td", "", metrics.logLoss.toFixed(4)));
    row.appendChild(element("td", "", metrics.brier.toFixed(4)));
    row.appendChild(element("td", "", Number.isFinite(metrics.calibration?.ece) ? metrics.calibration.ece.toFixed(4) : "—"));
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  host.appendChild(table);
  const comparisons = [
    { label: "Accuracy", ai: model.metrics.accuracy, baseline: model.baseline.accuracy, higherIsBetter: true },
    { label: "Log-loss", ai: model.metrics.logLoss, baseline: model.baseline.logLoss, higherIsBetter: false },
    { label: "Brier", ai: model.metrics.brier, baseline: model.baseline.brier, higherIsBetter: false },
    { label: "ECE", ai: model.metrics.calibration?.ece, baseline: model.baseline.calibration?.ece, higherIsBetter: false }
  ].map(metric => {
    const valid = Number.isFinite(metric.ai) && Number.isFinite(metric.baseline);
    if (!valid) return { ...metric, outcome: null };
    const difference = metric.ai - metric.baseline;
    const outcome = Math.abs(difference) <= 1e-12
      ? 0
      : (metric.higherIsBetter ? difference > 0 : difference < 0) ? 1 : -1;
    return { ...metric, outcome };
  });
  const metricTitles = {
    Accuracy: "Doğru tahmin",
    "Log-loss": "Yanlış tahmin cezası",
    Brier: "Tahmin yakınlığı",
    ECE: "Güven tutarlılığı"
  };
  const metricDescriptions = {
    Accuracy: "Kaç maçı doğru tahmin etti? Yüksek olması daha iyi.",
    "Log-loss": "Yanlış tahminlere ne kadar ceza veriyor? Düşük olması daha iyi.",
    Brier: "Tahmin olasılıkları gerçek sonuçlara ne kadar yakın? Düşük olması daha iyi.",
    ECE: "Örneğin %70 güven verdiği tahminler gerçekten yaklaşık %70 doğru çıkıyor mu? Düşük olması daha iyi."
  };
  const metricCards = element("div", "ai-backtest-metrics");
  for (const metric of comparisons) {
    const card = element("section", "ai-backtest-metric-card");
    const heading = element("div", "ai-backtest-metric-heading");
    heading.appendChild(element("h4", "", metricTitles[metric.label]));
    const winnerText = metric.outcome === null
      ? "Veri eksik"
      : metric.outcome > 0 ? "AI önde" : metric.outcome < 0 ? "EXOR önde" : "Berabere";
    const winner = element("span", "ai-backtest-winner" +
      (metric.outcome > 0 ? " is-ai" : metric.outcome < 0 ? " is-exor" : ""));
    winner.textContent = winnerText;
    heading.appendChild(winner);
    card.appendChild(heading);
    card.appendChild(element("p", "ai-backtest-description", metricDescriptions[metric.label]));
    const maxValue = metric.outcome === null ? 0 : Math.max(metric.ai, metric.baseline, 0);
    const rows = [
      { label: "AI", value: metric.ai, className: "ai-backtest-bar-ai" },
      { label: "EXOR", value: metric.baseline, className: "ai-backtest-bar-exor" }
    ];
    for (const item of rows) {
      const line = element("div", "ai-backtest-value-row");
      const label = element("span", "ai-backtest-value-label", item.label);
      const valueText = metric.outcome === null ? "—" : metric.label === "Accuracy"
        ? "%" + (item.value * 100).toFixed(2).replace(".", ",")
        : item.value.toFixed(4);
      line.appendChild(label);
      line.appendChild(element("strong", "ai-backtest-value", valueText));
      const track = element("div", "ai-backtest-bar-track");
      const fill = element("span", "ai-backtest-bar-fill " + item.className);
      fill.style.width = maxValue > 0 ? Math.max(0, Math.min(100, item.value / maxValue * 100)) + "%" : "0%";
      track.appendChild(fill);
      line.appendChild(track);
      card.appendChild(line);
    }
    metricCards.appendChild(card);
  }
  host.appendChild(metricCards);
  const invalidMetrics = comparisons.filter(metric => metric.outcome === null);
  let verdict;
  if (invalidMetrics.length) {
    verdict = "Karar verilemedi: geçerli karşılaştırma verisi eksik (" +
      invalidMetrics.map(metric => metric.label).join(", ") + ").";
  } else {
    const aiBetter = comparisons.filter(metric => metric.outcome > 0).map(metric => metric.label);
    const exorBetter = comparisons.filter(metric => metric.outcome < 0).map(metric => metric.label);
    const tied = comparisons.filter(metric => metric.outcome === 0).map(metric => metric.label);
    const details = [
      aiBetter.length ? "AI lehine: " + aiBetter.join(", ") : "",
      exorBetter.length ? "EXOR lehine: " + exorBetter.join(", ") : "",
      tied.length ? "Eşit: " + tied.join(", ") : ""
    ].filter(Boolean).join(" · ");
    if (aiBetter.length && !exorBetter.length) {
      verdict = "Genel görünüm: AI hiçbir ölçümde geride değil ve " + aiBetter.length +
        " ölçümde daha iyi. " + details;
    } else if (exorBetter.length && !aiBetter.length) {
      verdict = "Genel görünüm: EXOR " + exorBetter.length +
        " ölçümde daha iyi. " + details;
    } else if (aiBetter.length && exorBetter.length) {
      verdict = "Sonuçlar karışık: Bazı ölçümlerde AI, bazılarında EXOR daha iyi. Tek bir kazanan yok. " + details;
    } else {
      verdict = "AI ve EXOR dört ölçümde de aynı sonucu verdi.";
    }
  }
  host.appendChild(element("div", "ai-model-status", verdict));
  host.appendChild(element("div", "ai-model-status",
    "Karşılaştırma aynı test maçları üzerinden yapılır. Çubuklar değerin büyüklüğünü gösterir; Accuracy ölçümünde yüksek, diğer üç ölçümde düşük değer daha iyidir."));
}

export function getMLModelState() {
  return { model: activeModel, ready: Boolean(activeModel), historyReady: Boolean(activeHistory) };
}

export const ML_FEATURE_COUNT = FEATURE_COUNT;
export const ML_FEATURE_NAMES = FEATURE_NAMES;
export const ML_CLASS_NAMES = CLASS_NAMES;
