import test from "node:test";
import assert from "node:assert/strict";
import { evaluateMultiMarketWalkForward } from "../dist/js/analysis/multi-market-walk-forward.js";

const halfScores = ["1-0", "0-0", "0-1", "1-1", "1-0", "0-1"];
const fullScores = ["1-0", "0-0", "0-1", "1-1", "2-1", "2-2"];

function match(date, index, extra = {}) {
  return {
    Tarih: date,
    Saat: "15:00",
    "Ev Sahibi": "Home " + index,
    Deplasman: "Away " + index,
    "Maç ID": date + "|" + index,
    "1y Skor": halfScores[index],
    "Ms Skor": fullScores[index],
    "Maç Sonucu | 1": "2.10",
    "Maç Sonucu | X": "3.20",
    "Maç Sonucu | 2": "3.60",
    ...extra
  };
}

function archive() {
  const rows = [];
  for (let day = 1; day <= 20; day++) {
    const date = "2024-01-" + String(day).padStart(2, "0");
    for (let index = 0; index < 6; index++) rows.push(match(date, index));
  }
  return rows;
}

const testOptions = {
  trainingCutoffDate: "2024-01-16",
  minTrainingSamples: 1,
  minTestSamples: 1,
  minClassSamples: 1
};

test("multi-market walk-forward evaluates each supported score target on chronological folds", async () => {
  const result = await evaluateMultiMarketWalkForward(archive(), testOptions);
  assert.equal(result.experiment, "exor-multi-market-walk-forward-v1");
  assert.equal(result.trainingCutoffDate, "2024-01-16");
  assert.equal(result.foldCount, 4);
  for (const id of ["ms", "iy", "kg", "au05", "au15", "au25", "au35"]) {
    const market = result.markets[id];
    assert.equal(market.status, "evaluated", id);
    assert.equal(market.eligibleSamples, 90, id);
    assert.equal(market.trainingSamples,
      Math.max(...market.folds.map(fold => fold.trainingSamples)), id);
    assert.ok(market.trainingSamples < market.eligibleSamples, id);
    assert.equal(market.testSamples, 72, id);
    for (const key of ["accuracy", "logLoss", "brier", "ece"]) {
      assert.ok(Number.isFinite(market.metrics[key]), id + " " + key);
    }
    assert.equal(market.folds.length, 4, id);
    for (const modelKey of ["logistic", "randomForest", "gradientBoosting"]) {
      const model = market.models[modelKey];
      assert.ok(model, id + " " + modelKey);
      assert.ok(Number.isFinite(model.metrics.accuracy), id + " " + modelKey + " accuracy");
      assert.ok(Number.isFinite(model.metrics.logLoss), id + " " + modelKey + " logLoss");
      assert.ok(Number.isFinite(model.metrics.brier), id + " " + modelKey + " brier");
      assert.ok(Number.isFinite(model.metrics.ece), id + " " + modelKey + " ece");
      assert.ok(model.fitSamples > 0, id + " " + modelKey + " fitSamples");
    }
    assert.ok(market.folds.every(fold =>
      fold.trainingSamples > 0 && fold.validationSamples > 0 &&
      fold.trainingEndDate <= fold.validationStartDate &&
      fold.validationStartDate < fold.validationEndDate &&
      fold.logistic.count === fold.validationSamples &&
      fold.randomForest.count === fold.validationSamples &&
      fold.gradientBoosting.count === fold.validationSamples &&
      fold.fitClassCounts.reduce((sum, count) => sum + count, 0) === fold.fitSamples
    ), id);
    assert.ok(market.models.randomForest.fitSamples <= 3000, id + " RF fit cap");
    assert.ok(market.models.gradientBoosting.fitSamples <= 3000, id + " GB fit cap");
  }
});

test("custom fit sample limit is applied to Random Forest and Gradient Boosting", async () => {
  const fitSampleLimit = 30;
  const result = await evaluateMultiMarketWalkForward(archive(), {
    ...testOptions,
    fitSampleLimit
  });
  for (const id of ["ms", "iy", "kg", "au05", "au15", "au25", "au35"]) {
    const market = result.markets[id];
    assert.equal(market.models.randomForest.config.fitSampleLimit, fitSampleLimit, id + " RF config");
    assert.equal(market.models.gradientBoosting.config.fitSampleLimit, fitSampleLimit, id + " GB config");
    assert.ok(market.folds.every(fold => fold.fitSamples <= fitSampleLimit), id + " fold cap");
    assert.ok(market.models.randomForest.fitSamples <= fitSampleLimit, id + " RF average cap");
    assert.ok(market.models.gradientBoosting.fitSamples <= fitSampleLimit, id + " GB average cap");
  }
});

test("fit sample limit must be a positive integer", async () => {
  await assert.rejects(
    evaluateMultiMarketWalkForward(archive(), { ...testOptions, fitSampleLimit: 0 }),
    /pozitif bir tam sayı/
  );
});

test("minimum training sample threshold is enforced in every chronological fold", async () => {
  const result = await evaluateMultiMarketWalkForward(archive(), {
    ...testOptions,
    minTrainingSamples: 30
  });
  assert.equal(result.markets.iy.status, "insufficient-data");
  assert.match(result.markets.iy.reason, /minimum eğitim örneği/);
  assert.equal(result.markets.iy.folds.length, 0);
});

test("missing half-time score excludes only half-time target samples", async () => {
  const rows = archive();
  rows[0]["1y Skor"] = "";
  const result = await evaluateMultiMarketWalkForward(rows, testOptions);
  assert.equal(result.markets.iy.eligibleSamples, 89);
  assert.equal(result.markets.iy.trainingSamples,
    Math.max(...result.markets.iy.folds.map(fold => fold.trainingSamples)));
  assert.equal(result.markets.iy.testSamples, 72);
  assert.equal(result.markets.kg.eligibleSamples, 90);
  assert.equal(result.markets.au25.eligibleSamples, 90);
  assert.equal(result.markets.iy.missingTargetRows, 1);
});

test("missing full-time score does not fabricate full-time labels and does not remove valid half-time label", async () => {
  const rows = archive();
  rows[0]["Ms Skor"] = "";
  const result = await evaluateMultiMarketWalkForward(rows, testOptions);
  assert.equal(result.markets.iy.eligibleSamples, 90);
  assert.equal(result.markets.kg.eligibleSamples, 89);
  assert.equal(result.markets.au05.eligibleSamples, 89);
  assert.equal(result.markets.iy.trainingSamples,
    Math.max(...result.markets.iy.folds.map(fold => fold.trainingSamples)));
  assert.equal(result.markets.iy.testSamples, 66);
  assert.equal(result.markets.kg.testSamples, 66);
  assert.equal(result.markets.kg.missingTargetRows, 1);
});

test("multi-market evaluator reads EXOR compact archive rows", async () => {
  const rows = archive().map(row => {
    const compact = Object.create(row);
    Object.defineProperty(compact, "__exorCompact", { value: true });
    return compact;
  });
  const result = await evaluateMultiMarketWalkForward(rows, testOptions);
  assert.equal(result.markets.iy.status, "evaluated");
  assert.equal(result.markets.iy.eligibleSamples, 90);
  assert.equal(result.markets.iy.trainingSamples,
    Math.max(...result.markets.iy.folds.map(fold => fold.trainingSamples)));
  assert.equal(result.markets.iy.testSamples, 72);
  assert.equal(result.markets.kg.status, "evaluated");
});

test("second-half score is never substituted for a missing full-time score", async () => {
  const rows = archive();
  rows[0]["Ms Skor"] = "";
  rows[0]["2y Skor"] = "2-0";
  const result = await evaluateMultiMarketWalkForward(rows, testOptions);
  assert.equal(result.markets.iy.eligibleSamples, 90);
  assert.equal(result.markets.kg.eligibleSamples, 89);
  assert.equal(result.markets.au25.eligibleSamples, 89);
  assert.equal(result.markets.iy.trainingSamples,
    Math.max(...result.markets.iy.folds.map(fold => fold.trainingSamples)));
  assert.equal(result.markets.kg.missingTargetRows, 1);
});

test("production multi-market predictor exports ready probabilities for all supported markets", async () => {
  const { predictMultiMarketMatch } = await import("../dist/js/analysis/multi-market-walk-forward.js");
  const result = await predictMultiMarketMatch(archive(), {
    home: "Upcoming Home",
    away: "Upcoming Away",
    odds: { MS1: "2.10", MSX: "3.20", MS2: "3.60" }
  }, {
    trainingCutoffDate: "2024-01-21",
    minTrainingSamples: 1,
    minClassSamples: 1
  });

  assert.equal(result.status, "ready");
  for (const id of ["ms", "iy", "kg", "au05", "au15", "au25", "au35"]) {
    const market = result.markets[id];
    assert.equal(market.status, "ready", id);
    assert.equal(market.outcomes.length, id === "iy" || id === "ms" ? 3 : 2, id);
    assert.ok(market.outcomes.every(item =>
      Number.isFinite(item.probability) && item.probability >= 0 && item.probability <= 1
    ), id);
    assert.ok(Math.abs(market.outcomes.reduce((sum, item) => sum + item.probability, 0) - 1) < 1e-9, id);
  }
});

test("production multi-market predictor rejects missing 1X2 fixture odds", async () => {
  const { predictMultiMarketMatch } = await import("../dist/js/analysis/multi-market-walk-forward.js");
  await assert.rejects(
    predictMultiMarketMatch(archive(), {
      home: "Upcoming Home",
      away: "Upcoming Away",
      odds: { MS1: "2.10", MSX: "", MS2: "3.60" }
    }, { minTrainingSamples: 1, minClassSamples: 1 }),
    /geçerli MS 1-X-2 oranları/
  );
});

test("production predictor keeps the locked 2025-04-12 holdout out of training by default", async () => {
  const { predictMultiMarketMatch } = await import("../dist/js/analysis/multi-market-walk-forward.js");
  const rows = archive();
  for (let index = 0; index < 6; index++) {
    rows.push(match("2025-04-11", index));
    rows.push(match("2025-04-12", index, {
      "Ev Sahibi": "Holdout Home " + index,
      Deplasman: "Holdout Away " + index
    }));
  }

  const result = await predictMultiMarketMatch(rows, {
    home: "Upcoming Home",
    away: "Upcoming Away",
    odds: { MS1: "2.10", MSX: "3.20", MS2: "3.60" }
  }, { minTrainingSamples: 1, minClassSamples: 1 });

  assert.equal(result.trainingCutoffDate, "2025-04-12");
  for (const market of Object.values(result.markets)) {
    if (market.status === "ready") {
      assert.equal(market.samples, 126);
    }
  }
});
