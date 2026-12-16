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
  for (const id of ["iy", "kg", "au05", "au15", "au25", "au35"]) {
    const market = result.markets[id];
    assert.equal(market.status, "evaluated", id);
    assert.ok(market.trainingSamples > 0, id);
    assert.ok(market.testSamples > 0, id);
    for (const key of ["accuracy", "logLoss", "brier", "ece"]) {
      assert.ok(Number.isFinite(market.metrics[key]), id + " " + key);
    }
    assert.equal(market.folds.length, 4, id);
    assert.ok(market.folds.every(fold =>
      fold.trainingSamples > 0 && fold.validationSamples > 0 &&
      fold.trainingEndDate <= fold.validationStartDate &&
      fold.validationStartDate < fold.validationEndDate
    ), id);
  }
});

test("missing half-time score excludes only half-time target samples", async () => {
  const rows = archive();
  rows[0]["1y Skor"] = "";
  const result = await evaluateMultiMarketWalkForward(rows, testOptions);
  assert.equal(result.markets.iy.trainingSamples + result.markets.iy.testSamples, 119);
  assert.equal(result.markets.kg.trainingSamples + result.markets.kg.testSamples, 120);
  assert.equal(result.markets.au25.trainingSamples + result.markets.au25.testSamples, 120);
  assert.equal(result.markets.iy.missingTargetRows, 1);
});

test("missing full-time score does not fabricate full-time labels and does not remove valid half-time label", async () => {
  const rows = archive();
  rows[0]["Ms Skor"] = "";
  const result = await evaluateMultiMarketWalkForward(rows, testOptions);
  assert.equal(result.markets.iy.trainingSamples + result.markets.iy.testSamples, 120);
  assert.equal(result.markets.kg.trainingSamples + result.markets.kg.testSamples, 119);
  assert.equal(result.markets.au05.trainingSamples + result.markets.au05.testSamples, 119);
  assert.equal(result.markets.kg.missingTargetRows, 1);
});
