import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChronologicalDataset,
  trainSoftmaxRegression,
  predictProbabilities,
  evaluateModel,
  evaluateOddsBaseline,
  evaluateWalkForward,
  trainResidualSoftmaxRegression,
  predictResidualProbabilities,
  evaluateResidualWalkForward,
  ensureMLModel,
  predictMatch,
  renderMLBacktest,
  ML_FEATURE_COUNT
} from "../dist/js/analysis/ml-model.js";

const odds = {
  "Maç Sonucu | 1": "2.00",
  "Maç Sonucu | X": "4.00",
  "Maç Sonucu | 2": "4.00"
};

function match(date, home, away, score, extra = {}) {
  return {
    Tarih: date,
    Saat: "15:00",
    "Ev Sahibi": home,
    Deplasman: away,
    Skor: score,
    "Maç ID": [date, home, away].join("|"),
    ...odds,
    ...extra
  };
}

test("chronological dataset sorts mixed date formats instead of trusting CSV order", async () => {
  const rows = [
    match("03/01/2024", "C", "D", "0-1"),
    match("2024-01-01", "A", "B", "1-0"),
    match("02.01.2024", "B", "C", "1-1")
  ];
  const dataset = await buildChronologicalDataset(rows, { holdoutMatches: 1 });
  assert.equal(dataset.oldestDate, "2024-01-01");
  assert.equal(dataset.newestDate, "2024-01-03");
  assert.equal(dataset.cutoffDate, "2024-01-03");
  assert.equal(dataset.trainCount, 2);
  assert.equal(dataset.testCount, 1);
});

test("holdout split moves the complete cutoff calendar day into the test set", async () => {
  const rows = [
    match("2024-01-01", "A", "B", "1-0"),
    match("2024-01-02", "C", "D", "0-0"),
    match("2024-01-02", "E", "F", "2-0"),
    match("2024-01-03", "G", "H", "0-1")
  ];
  const dataset = await buildChronologicalDataset(rows, { holdoutMatches: 2 });
  assert.equal(dataset.cutoffDate, "2024-01-02");
  assert.equal(dataset.trainCount, 1);
  assert.equal(dataset.testCount, 3);
  assert.equal(dataset.trainingArchiveMatches + dataset.testArchiveMatches, 4);
});

test("same-day fixtures do not leak results into one another's team form", async () => {
  const rows = [
    match("2024-01-01", "A", "B", "3-0"),
    match("2024-01-01", "B", "C", "0-0"),
    match("2024-01-02", "D", "E", "1-0")
  ];
  const dataset = await buildChronologicalDataset(rows, { holdoutMatches: 1 });
  const first = dataset.trainX.subarray(0, ML_FEATURE_COUNT);
  const second = dataset.trainX.subarray(ML_FEATURE_COUNT, ML_FEATURE_COUNT * 2);
  assert.ok(Math.abs(first[1] - 1.2) < 1e-6);
  assert.ok(Math.abs(second[1] - 1.2) < 1e-6);
  assert.deepEqual(Array.from(first.subarray(3, 9)), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(second.subarray(3, 9)), [0, 0, 0, 0, 0, 0]);
});

test("normalized 1X2 odds are included as implied probabilities", async () => {
  const dataset = await buildChronologicalDataset([
    match("2024-01-01", "A", "B", "1-0")
  ], { holdoutMatches: 1 });
  const features = dataset.testX;
  assert.ok(Math.abs(features[9] - 0.5) < 1e-6);
  assert.ok(Math.abs(features[10] - 0.25) < 1e-6);
  assert.ok(Math.abs(features[11] - 0.25) < 1e-6);
});

test("matches without 1X2 odds still update historical team form", async () => {
  const rows = [
    {
      Tarih: "2024-01-01", Saat: "10:00", "Ev Sahibi": "A", Deplasman: "B", Skor: "2-0"
    },
    match("2024-01-02", "B", "C", "1-0")
  ];
  const dataset = await buildChronologicalDataset(rows, { holdoutMatches: 1 });
  assert.equal(dataset.testCount, 1);
  const features = dataset.testX;
  assert.equal(features[1], 0);
  assert.equal(features[5], 1);
});

test("softmax logistic regression returns normalized three-class probabilities", async () => {
  const count = 90;
  const x = new Float32Array(count * ML_FEATURE_COUNT);
  const y = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    const offset = index * ML_FEATURE_COUNT;
    x[offset] = 1;
    x[offset + 1] = index % 3 === 0 ? 2.5 : 0.5;
    x[offset + 2] = index % 3 === 2 ? 2.5 : 0.5;
    x[offset + 9] = index % 3 === 0 ? 0.65 : 0.15;
    x[offset + 10] = index % 3 === 1 ? 0.65 : 0.15;
    x[offset + 11] = index % 3 === 2 ? 0.65 : 0.15;
    y[index] = index % 3;
  }
  const model = await trainSoftmaxRegression(x, y, { epochs: 6, learningRate: 0.03 });
  const probabilities = predictProbabilities(model, Array.from(x.subarray(0, ML_FEATURE_COUNT)));
  assert.equal(model.weights.length, ML_FEATURE_COUNT * 3);
  assert.equal(probabilities.length, 3);
  assert.ok(probabilities.every(value => value >= 0 && value <= 1));
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
  assert.equal(evaluateModel(model, x, y).count, count);
});

test("EXOR odds baseline computes accuracy, log-loss and Brier on the same test rows", () => {
  const labels = new Uint8Array([0, 1, 2]);
  const probabilities = new Float32Array([
    0.7, 0.2, 0.1,
    0.2, 0.6, 0.2,
    0.1, 0.2, 0.7
  ]);
  const metrics = evaluateOddsBaseline(labels, probabilities);
  assert.equal(metrics.count, 3);
  assert.equal(metrics.accuracy, 1);
  assert.ok(metrics.logLoss > 0);
  assert.ok(metrics.brier > 0);
  assert.ok(Number.isFinite(metrics.calibration.ece));
  assert.equal(metrics.calibration.bins.reduce((sum, bin) => sum + bin.count, 0), labels.length);
  assert.ok(metrics.calibration.ece >= 0 && metrics.calibration.ece <= 1);
});

test("top-label calibration error reflects confidence versus observed accuracy", () => {
  const labels = new Uint8Array([0, 1, 2, 1]);
  const probabilities = new Float32Array([
    0.8, 0.1, 0.1,
    0.7, 0.2, 0.1,
    0.1, 0.2, 0.7,
    0.4, 0.35, 0.25
  ]);
  const metrics = evaluateOddsBaseline(labels, probabilities);
  assert.equal(metrics.calibration.bins.reduce((sum, bin) => sum + bin.count, 0), 4);
  assert.ok(Math.abs(metrics.calibration.ece - 0.25) < 1e-6);
  const populated = metrics.calibration.bins.filter(bin => bin.count > 0);
  assert.equal(populated.length, 3);
  assert.ok(populated.every(bin => Number.isFinite(bin.meanConfidence) && Number.isFinite(bin.accuracy)));
});

test("walk-forward uses five date-safe blocks and keeps rows on or after the cutoff closed", async () => {
  const rows = [];
  for (let day = 1; day <= 10; day++) {
    const date = "2024-01-" + String(day).padStart(2, "0");
    rows.push(match(date, "Home" + day, "Away" + day, day % 3 === 0 ? "2-0" : day % 3 === 1 ? "1-1" : "0-2"));
    rows.push(match(date, "OtherHome" + day, "OtherAway" + day, day % 2 ? "1-0" : "0-1"));
  }
  const closedRow = match("2024-01-11", "ClosedHome", "ClosedAway", "3-0");
  Object.defineProperty(closedRow, "Skor", {
    get() {
      throw new Error("Holdout score must remain unread");
    }
  });
  rows.push(closedRow);

  const result = await evaluateWalkForward(rows, { trainingCutoffDate: "2024-01-11" });

  assert.equal(result.trainingCutoffDate, "2024-01-11");
  assert.equal(result.archiveMatches, 20);
  assert.deepEqual(result.modelConfig, { epochs: 10, learningRate: 0.018, l2: 0.00005 });
  assert.equal(result.blocks.length, 5);
  assert.equal(result.folds.length, 4);
  assert.deepEqual(result.blocks.map(block => block.matches), [4, 4, 4, 4, 4]);
  assert.deepEqual(result.folds.map(fold => fold.trainingArchiveMatches), [4, 8, 12, 16]);
  assert.deepEqual(result.folds.map(fold => fold.validationArchiveMatches), [4, 4, 4, 4]);
  assert.deepEqual(result.folds.map(fold => fold.trainingSamples), [4, 8, 12, 16]);
  assert.deepEqual(result.folds.map(fold => fold.validationSamples), [4, 4, 4, 4]);

  for (const fold of result.folds) {
    for (const metrics of [fold.ai, fold.exor]) {
      assert.equal(metrics.count, fold.validationSamples);
      assert.ok(Number.isFinite(metrics.logLoss));
      assert.ok(Number.isFinite(metrics.brier));
      assert.ok(Number.isFinite(metrics.accuracy));
      assert.ok(metrics.accuracy >= 0 && metrics.accuracy <= 1);
    }
  }

  for (let index = 1; index < result.blocks.length; index++) {
    assert.ok(result.blocks[index - 1].endDate <= result.blocks[index].startDate);
  }
});

test("residual model starts exactly at the normalized market baseline and learns only team-form offsets", async () => {
  const count = 60;
  const features = new Float32Array(count * ML_FEATURE_COUNT);
  const labels = new Uint8Array(count);
  const baseline = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const offset = index * ML_FEATURE_COUNT;
    features[offset] = 1;
    features[offset + 1] = index % 3 === 0 ? 2.4 : 0.8;
    features[offset + 2] = index % 3 === 2 ? 2.3 : 0.9;
    features[offset + 3] = index % 3 === 0 ? 4 : 1;
    features[offset + 4] = index % 3 === 1 ? 3 : 1;
    features[offset + 5] = index % 3 === 2 ? 4 : 1;
    features[offset + 6] = index % 3 === 2 ? 4 : 1;
    features[offset + 7] = index % 3 === 1 ? 3 : 1;
    features[offset + 8] = index % 3 === 0 ? 4 : 1;
    features[offset + 9] = 0.5;
    features[offset + 10] = 0.25;
    features[offset + 11] = 0.25;
    labels[index] = index % 3;
    baseline.set([0.5, 0.25, 0.25], index * 3);
  }

  const zeroModel = {
    weights: new Array(24).fill(0),
    means: new Array(8).fill(0),
    scales: new Array(8).fill(1),
    alpha: 0.25,
    epsilon: 1e-7
  };
  const initial = predictResidualProbabilities(
    zeroModel,
    features.subarray(0, ML_FEATURE_COUNT),
    baseline.subarray(0, 3)
  );
  assert.ok(Math.abs(initial[0] - 0.5) < 1e-8);
  assert.ok(Math.abs(initial[1] - 0.25) < 1e-8);
  assert.ok(Math.abs(initial[2] - 0.25) < 1e-8);

  const model = await trainResidualSoftmaxRegression(features, labels, baseline);
  assert.equal(model.weights.length, 24);
  assert.deepEqual(model.featureIndices, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(model.alpha, 0.25);
  assert.ok(model.weights.every(Number.isFinite));
  const probabilities = predictResidualProbabilities(
    model,
    features.subarray(0, ML_FEATURE_COUNT),
    baseline.subarray(0, 3)
  );
  assert.ok(probabilities.every(value => Number.isFinite(value) && value >= 0 && value <= 1));
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
});

test("residual walk-forward preserves the four chronological folds and never reads cutoff-day scores", async () => {
  const rows = [];
  for (let day = 1; day <= 10; day++) {
    const date = "2024-01-" + String(day).padStart(2, "0");
    rows.push(match(date, "Home" + day, "Away" + day, day % 3 === 0 ? "2-0" : day % 3 === 1 ? "1-1" : "0-2"));
    rows.push(match(date, "OtherHome" + day, "OtherAway" + day, day % 2 ? "1-0" : "0-1"));
  }
  const closedRow = match("2024-01-11", "ClosedHome", "ClosedAway", "3-0");
  Object.defineProperty(closedRow, "Skor", {
    get() {
      throw new Error("Residual holdout score must remain unread");
    }
  });
  Object.defineProperty(closedRow, "Maç ID", {
    get() {
      throw new Error("Residual holdout identity must remain unread");
    }
  });
  rows.push(closedRow);

  const result = await evaluateResidualWalkForward(rows, {
    trainingCutoffDate: "2024-01-11"
  });

  assert.equal(result.experiment, "residual-logit-offset-v1");
  assert.equal(result.trainingCutoffDate, "2024-01-11");
  assert.equal(result.archiveMatches, 20);
  assert.equal(result.oddsSamples, 20);
  assert.equal(result.modelConfig.alpha, 0.25);
  assert.equal(result.blocks.length, 5);
  assert.equal(result.folds.length, 4);
  assert.deepEqual(result.blocks.map(block => block.matches), [4, 4, 4, 4, 4]);
  assert.deepEqual(result.folds.map(fold => fold.trainingSamples), [4, 8, 12, 16]);
  assert.deepEqual(result.folds.map(fold => fold.validationSamples), [4, 4, 4, 4]);
  assert.equal(result.weighted.ai.count, 16);
  assert.equal(result.weighted.exor.count, 16);
  for (const key of ["ai", "exor"]) {
    const weighted = result.weighted[key];
    const expectedBins = Array.from({ length: 10 }, (_, binIndex) => {
      const sourceBins = result.folds.map(fold => fold[key].calibration.bins[binIndex]);
      const count = sourceBins.reduce((sum, bin) => sum + bin.count, 0);
      const confidenceSum = sourceBins.reduce((sum, bin) => sum + bin.meanConfidence * bin.count, 0);
      const correct = sourceBins.reduce((sum, bin) => sum + bin.accuracy * bin.count, 0);
      const meanConfidence = count ? confidenceSum / count : 0;
      const accuracy = count ? correct / count : 0;
      const gap = count ? Math.abs(meanConfidence - accuracy) : 0;
      return { count, meanConfidence, accuracy, gap };
    });
    assert.equal(weighted.calibration.bins.length, 10);
    assert.equal(weighted.calibration.bins.reduce((sum, bin) => sum + bin.count, 0), weighted.count);
    for (let index = 0; index < expectedBins.length; index++) {
      const actual = weighted.calibration.bins[index];
      const expected = expectedBins[index];
      assert.equal(actual.count, expected.count);
      assert.ok(Math.abs(actual.meanConfidence - expected.meanConfidence) < 1e-12);
      assert.ok(Math.abs(actual.accuracy - expected.accuracy) < 1e-12);
      assert.ok(Math.abs(actual.gap - expected.gap) < 1e-12);
    }
    const expectedEce = expectedBins.reduce((sum, bin) => sum + bin.count / weighted.count * bin.gap, 0);
    assert.ok(Math.abs(weighted.calibration.ece - expectedEce) < 1e-12);
    assert.ok(weighted.calibration.ece >= 0 && weighted.calibration.ece <= 1);
  }
  assert.equal(result.predictionCount, 16);
  assert.equal(result.pairedPredictions.length, 16);
  assert.equal(new Set(result.pairedPredictions.map(item => item.matchKey)).size, 16);
  assert.equal(new Set(result.pairedPredictions.map(item => item.date + "|" + item.matchKey)).size, 16);
  for (const item of result.pairedPredictions) {
    assert.ok(item.matchKey);
    assert.match(item.date, /^2024-01-\d{2}$/);
    assert.ok(item.fold >= 1 && item.fold <= 4);
    assert.ok(item.y >= 0 && item.y <= 2);
    assert.equal(item.p_exor.length, 3);
    assert.equal(item.p_ai.length, 3);
    assert.ok(Math.abs(item.p_exor.reduce((sum, value) => sum + value, 0) - 1) < 1e-6);
    assert.ok(Math.abs(item.p_ai.reduce((sum, value) => sum + value, 0) - 1) < 1e-6);
    const expectedDelta = Math.log(item.p_exor[item.y]) - Math.log(item.p_ai[item.y]);
    assert.ok(Math.abs(item.deltaLogLoss - expectedDelta) < 1e-12);
  }

  for (const fold of result.folds) {
    for (const metrics of [fold.ai, fold.exor]) {
      assert.equal(metrics.count, fold.validationSamples);
      assert.ok(Number.isFinite(metrics.logLoss));
      assert.ok(Number.isFinite(metrics.brier));
      assert.ok(Number.isFinite(metrics.accuracy));
    }
  }
});

test("residual walk-forward rejects duplicate validation match IDs before reporting", async () => {
  const rows = [];
  for (let day = 1; day <= 10; day++) {
    const date = "2024-01-" + String(day).padStart(2, "0");
    rows.push(match(date, "Home" + day, "Away" + day, "1-0"));
    rows.push(match(date, "OtherHome" + day, "OtherAway" + day, "0-1"));
  }
  rows[18]["Maç ID"] = rows[19]["Maç ID"];
  await assert.rejects(
    evaluateResidualWalkForward(rows, { trainingCutoffDate: "2024-01-11" }),
    /Tekrarlanan Maç ID/
  );
});

test("trained model is persisted in localStorage and can be restored for the same archive", async () => {
  const originalStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  try {
    const rows = Array.from({ length: 11000 }, (_, index) => {
      const date = new Date(Date.UTC(2020, 0, 1 + index)).toISOString().slice(0, 10);
      const fullScore = index % 4 === 0 ? "2-0" : index % 4 === 1 ? "1-1" : index % 4 === 2 ? "0-2" : "2-1";
      const halfScore = index % 4 === 0 ? "0-0" : index % 4 === 1 ? "1-1" : index % 4 === 2 ? "0-1" : "1-0";
      return match(date, "Home" + (index % 8), "Away" + (index % 8), fullScore, {
        "1y Skor": halfScore,
        "Maç Sonucu | 1": "2.10",
        "Maç Sonucu | X": "3.20",
        "Maç Sonucu | 2": "3.60",
        "1. Yarı Sonucu | 1": "2.20",
        "1. Yarı Sonucu | X": "3.10",
        "1. Yarı Sonucu | 2": "3.40",
        "1. Yarı 0,5 Alt/Üst | Alt": "2.30",
        "1. Yarı 0,5 Alt/Üst | Üst": "1.55",
        "2,5 Alt/Üst | Alt": "1.90",
        "2,5 Alt/Üst | Üst": "1.90",
        "Karşılıklı Gol | Var": "1.85",
        "Karşılıklı Gol | Yok": "1.95"
      });
    });
    const first = await ensureMLModel(rows);
    assert.equal(first.archiveMatches, 11000);
    assert.equal(first.trainingSamples, 1000);
    assert.equal(first.testSamples, 10000);
    assert.ok(values.has("exor_ml_logistic_v1"));
    for (const marketId of ["iy", "iy05", "au25", "kg"]) {
      assert.ok(values.has("exor_ml_market_v2_" + marketId), "missing persisted model: " + marketId);
    }
    const prediction = predictMatch({
      home: "Home0", away: "Away0",
      odds: {
        MS1: "2.00", MSX: "4.00", MS2: "4.00",
        IY1: "2.20", IYX: "3.10", IY2: "3.40",
        IY05Alt: "2.30", IY05Ust: "1.55",
        A25Alt: "1.90", A25Ust: "1.90",
        KGVar: "1.85", KGYok: "1.95"
      }
    });
    assert.ok(prediction && !prediction.error, JSON.stringify(prediction));
    assert.equal(prediction.probabilities.length, 3);
    assert.ok(Math.abs(prediction.probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
    for (const [marketId, classCount] of [["iy", 3], ["iy05", 2], ["au25", 2], ["kg", 2], ["ms", 3]]) {
      const market = prediction.markets[marketId];
      assert.ok(market, "missing prediction for " + marketId);
      assert.equal(market.probabilities.length, classCount);
      assert.ok(Math.abs(market.probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
    }
    const restored = await ensureMLModel(rows.slice());
    assert.equal(restored.signature, first.signature);
    assert.deepEqual(restored.metrics, first.metrics);
    assert.ok(Number.isFinite(restored.metrics.calibration.ece));
    assert.ok(Number.isFinite(restored.baseline.calibration.ece));
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
  }
});

test("backtest verdict compares all four metrics without hiding mixed or missing results", () => {
  const originalDocument = globalThis.document;
  const makeNode = tagName => ({
    tagName,
    children: [],
    style: {},
    textContent: "",
    appendChild(child) { this.children.push(child); return child; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; }
  });
  const collectText = node => [node.textContent, ...(node.children || []).map(collectText)].join(" ");
  const render = model => {
    const host = makeNode("div");
    renderMLBacktest(host, model);
    return collectText(host);
  };
  globalThis.document = { createElement: makeNode };
  const base = {
    archiveMatches: 1000,
    oldestDate: "2020-01-01",
    cutoffDate: "2025-01-01",
    testSamples: 200,
    newestDate: "2025-06-01",
    baseline: {
      accuracy: 0.58,
      logLoss: 1.00,
      brier: 0.60,
      calibration: { ece: 0.08 }
    }
  };
  try {
    const mixed = render({
      ...base,
      metrics: {
        accuracy: 0.60,
        logLoss: 1.10,
        brier: 0.55,
        calibration: { ece: 0.10 }
      }
    });
    assert.match(mixed, /Sonuçlar karışık/);
    assert.match(mixed, /Tek bir kazanan yok/);
    assert.match(mixed, /AI önde/);
    assert.match(mixed, /EXOR önde/);
    assert.match(mixed, /Kaç maçı doğru tahmin etti/);
    assert.match(mixed, /Tahmin olasılıkları gerçek sonuçlara ne kadar yakın/);
    assert.match(mixed, /Çubuklar değerin büyüklüğünü gösterir/);

    const aiAhead = render({
      ...base,
      metrics: {
        accuracy: 0.60,
        logLoss: 0.90,
        brier: 0.50,
        calibration: { ece: 0.05 }
      }
    });
    assert.match(aiAhead, /AI hiçbir ölçümde geride değil/);
    assert.match(aiAhead, /4 ölçümde daha iyi/);

    const missingEce = render({
      ...base,
      metrics: {
        accuracy: 0.60,
        logLoss: 0.90,
        brier: 0.50,
        calibration: {}
      }
    });
    assert.match(missingEce, /Karar verilemedi/);
    assert.match(missingEce, /Veri eksik/);
    assert.match(missingEce, /ECE/);
    assert.match(missingEce, /—/);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
