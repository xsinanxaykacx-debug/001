import test from "node:test";
import assert from "node:assert/strict";
import {
  getMarketTarget,
  getMarketTargetDefinition,
  listMarketTargets
} from "../dist/js/analysis/market-targets.js";

test("market target registry declares full-time and half-time score-derived markets", () => {
  const ids = listMarketTargets().map(item => item.id);
  assert.deepEqual(ids, [
    "ms", "iy", "kg", "iy05", "au05", "au15", "au25",
    "au35", "au45", "au55", "iy15"
  ]);
});

test("full-time 1X2 target uses the actual full-time score and normalized market IDs", () => {
  assert.equal(getMarketTarget({ "Ms Skor": "2-1" }, "ms"), 0);
  assert.equal(getMarketTarget({ "Ms Skor": "2-1" }, " MS "), 0);
  assert.equal(getMarketTarget({ "MS Skor": "1-1" }, "ms"), 1);
  assert.equal(getMarketTarget({ "Maç Sonucu Skor": "0-2" }, "ms"), 2);
});

test("half-time 1X2 and goal targets use only the first-half score", () => {
  const row = { "1y Skor": "1-0", "Ms Skor": "1-3" };
  assert.equal(getMarketTarget(row, "iy"), 0);
  assert.equal(getMarketTarget(row, "iy05"), 1);
  assert.equal(getMarketTarget({ "İY Skor": "0-0", "Ms Skor": "4-0" }, "iy05"), 0);
  assert.equal(getMarketTarget({ "1. Yarı Skor": "1-1" }, "iy15"), 1);
});

test("both teams scoring target maps Var and Yok consistently", () => {
  assert.equal(getMarketTarget({ "Ms Skor": "1-1" }, "kg"), 0);
  assert.equal(getMarketTarget({ "Ms Skor": "2-0" }, "kg"), 1);
  assert.equal(getMarketTarget({ "Ms Skor": "0-3" }, "kg"), 1);
});

test("market IDs are normalized consistently for KG target lookup", () => {
  const row = { "Ms Skor": "1-1" };
  assert.equal(getMarketTarget(row, "kg"), 0);
  assert.equal(getMarketTarget(row, " KG "), 0);
  assert.equal(getMarketTarget({ "Ms Skor": "2-0" }, " KG "), 1);
});

test("goal-line targets use strict over semantics; exact line is under", () => {
  const cases = [
    ["au05", "0-0", 0], ["au05", "1-0", 1],
    ["au15", "1-0", 0], ["au15", "1-1", 1],
    ["au25", "1-1", 0], ["au25", "2-1", 1],
    ["au35", "2-1", 0], ["au35", "2-2", 1],
    ["au45", "2-2", 0], ["au45", "3-2", 1],
    ["au55", "3-2", 0], ["au55", "4-2", 1]
  ];
  for (const [market, score, expected] of cases) {
    assert.equal(getMarketTarget({ "Ms Skor": score }, market), expected, market + " " + score);
  }
});

test("invalid or missing scores and unsupported event markets never fabricate labels", () => {
  assert.equal(getMarketTarget({ "Ms Skor": "" }, "ms"), null);
  assert.equal(getMarketTarget({ "1y Skor": "iptal" }, "iy"), null);
  assert.equal(getMarketTarget({ "Ms Skor": "15-0" }, "kg"), null);
  assert.equal(getMarketTarget({ "Ms Skor": "2-1" }, "corners_over_9_5"), null);
  assert.equal(getMarketTargetDefinition("cards_over_3_5"), null);
});

test("target definitions are returned as copies and cannot mutate the registry", () => {
  const definition = getMarketTargetDefinition("au25");
  definition.classes[0] = "bozuk";
  assert.deepEqual(getMarketTargetDefinition("au25").classes, ["Alt", "Üst"]);
});
