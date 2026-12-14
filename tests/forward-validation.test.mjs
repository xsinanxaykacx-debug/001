import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
const { runForwardSimilarityTest } = await import("../dist/js/analysis/forward-validation.js");

function row(id, date, score, odds = ["2.00", "3.00", "4.00"]) {
  return {
    "Maç ID": String(id),
    Tarih: date,
    Saat: "15:00",
    "Lig/Sezon": "Test Ligi",
    "Ev Sahibi": "Ev " + id,
    Deplasman: "Dep " + id,
    Skor: score,
    "Maç Sonucu | 1": odds[0],
    "Maç Sonucu | X": odds[1],
    "Maç Sonucu | 2": odds[2]
  };
}

test("walk-forward only compares with completed matches before the target calendar day", async () => {
  const rows = [
    row(1, "2025-01-01", "1-0"),
    row(2, "2025-01-02", "2-0"),
    row(3, "2025-01-03", "1-1"),
    row(4, "2025-01-03", "0-1"),
    row(5, "2025-01-04", "3-0")
  ];
  const result = await runForwardSimilarityTest(rows, {
    groupId: "ms",
    initialTrainSize: 2,
    minSample: 2,
    tolerance: 0.05,
    maxTestMatches: 0,
    minEdge: 0
  });
  assert.equal(result.testCount, 3);
  assert.equal(result.matches, 3);
  assert.equal(result.averageSimilarMatches, 8 / 3);
  assert.equal(result.sameCalendarDayExcluded, true);
  assert.equal(result.archiveEligible, 5);
  assert.equal(result.predictedTestCount, 3);
  assert.equal(result.belowMinimumSampleCount, 0);
  assert.equal(result.averageSimilarMatchesAcrossTests, 8 / 3);
  assert.equal(result.maxSimilarMatches, 4);
  assert.equal(result.latestTrainingDateForLastTest, "20250103");
});

test("walk-forward explains when test rows fail the minimum similar-sample threshold", async () => {
  const rows = [
    row(1, "2025-01-01", "1-0"),
    row(2, "2025-01-02", "0-1"),
    row(3, "2025-01-03", "2-0"),
    row(4, "2025-01-04", "1-0")
  ];
  const result = await runForwardSimilarityTest(rows, {
    groupId: "ms", initialTrainSize: 2, minSample: 10, maxTestMatches: 0, minEdge: 0
  });
  assert.equal(result.testCount, 2);
  assert.equal(result.matches, 0);
  assert.equal(result.predictedTestCount, 0);
  assert.equal(result.belowMinimumSampleCount, 2);
  assert.equal(result.maxSimilarMatches, 3);
  assert.equal(result.averageSimilarMatchesAcrossTests, 2.5);
});

test("walk-forward excludes duplicate match IDs from the archive", async () => {
  const rows = [
    row(1, "2025-01-01", "1-0"),
    row(1, "2025-01-01", "2-0"),
    row(2, "2025-01-02", "1-0"),
    row(3, "2025-01-03", "0-0")
  ];
  const result = await runForwardSimilarityTest(rows, {
    groupId: "ms",
    initialTrainSize: 1,
    minSample: 2,
    maxTestMatches: 0,
    minEdge: 0
  });
  assert.equal(result.archiveEligible, 3);
  assert.equal(result.testCount, 2);
});

test("walk-forward reports probability metrics and market-relative ROI", async () => {
  const rows = [
    row(1, "2025-01-01", "1-0"),
    row(2, "2025-01-02", "2-0"),
    row(3, "2025-01-03", "1-0"),
    row(4, "2025-01-04", "1-0")
  ];
  const result = await runForwardSimilarityTest(rows, {
    groupId: "ms",
    initialTrainSize: 2,
    minSample: 2,
    maxTestMatches: 0,
    minEdge: 0
  });
  assert.equal(result.matches, 2);
  assert.ok(Number.isFinite(result.brier));
  assert.ok(Number.isFinite(result.marketBrier));
  assert.ok(Number.isFinite(result.logLoss));
  assert.ok(Number.isFinite(result.accuracy));
  assert.ok(result.calibration.length > 0);
  assert.equal(result.years[0].name, "2025");
});

test("walk-forward does not treat legacy individual TG result IDs as separate markets", async () => {
  await assert.rejects(
    runForwardSimilarityTest([], { groupId: "tga23" }),
    /desteklenmiyor/
  );
});

test("same-league mode restricts historical neighbors to the target league-season", async () => {
  const rows = [
    row(1, "2025-01-01", "1-0"),
    row(2, "2025-01-02", "0-1"),
    row(3, "2025-01-03", "2-0"),
    row(4, "2025-01-04", "1-0")
  ];
  rows[1]["Lig/Sezon"] = "Başka Lig";
  const all = await runForwardSimilarityTest(rows, {
    groupId: "ms", initialTrainSize: 3, minSample: 2, maxTestMatches: 0, minEdge: 0
  });
  const same = await runForwardSimilarityTest(rows, {
    groupId: "ms", initialTrainSize: 3, minSample: 2, maxTestMatches: 0, minEdge: 0, scope: "season"
  });
  assert.equal(all.matches, 1);
  assert.equal(same.matches, 1);
  assert.equal(all.averageSimilarMatches, 3);
  assert.equal(same.averageSimilarMatches, 2);
  assert.equal(same.settings.scope, "season");
});

test("league scope combines seasons while season scope stays isolated", async () => {
  const rows = [
    row(1, "2025-01-01", "1-0"),
    row(2, "2025-01-02", "0-1"),
    row(3, "2025-01-03", "2-0"),
    row(4, "2025-01-04", "1-0")
  ];
  rows[0]["Lig/Sezon"] = "Test Ligi 2019/2020";
  rows[1]["Lig/Sezon"] = "Başka Lig 2020/2021";
  rows[2]["Lig/Sezon"] = "Test Ligi 2020/2021";
  rows[3]["Lig/Sezon"] = "Test Ligi 2021/2022";

  const league = await runForwardSimilarityTest(rows, {
    groupId: "ms", initialTrainSize: 3, minSample: 2, maxTestMatches: 0, minEdge: 0, scope: "league"
  });
  const season = await runForwardSimilarityTest(rows, {
    groupId: "ms", initialTrainSize: 3, minSample: 2, maxTestMatches: 0, minEdge: 0, scope: "season"
  });
  assert.equal(league.matches, 1);
  assert.equal(league.averageSimilarMatches, 2);
  assert.equal(season.matches, 0);
  assert.equal(season.settings.scope, "season");
});
