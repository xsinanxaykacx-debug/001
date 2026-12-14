import test from "node:test";
import assert from "node:assert/strict";
import { wilsonLower, wilsonInterval, customRound } from "../dist/js/core/stats.js";
import { trLower, skorParcala, skorNormalize, skorSonucKodu, skorGolBilgisi, gecerliGolSkoruMu } from "../dist/js/core/score.js";

test("Wilson lower bound 50/100 is approximately 40.38%", () => assert.ok(Math.abs(wilsonLower(50, 100) - 40.38) < 0.02));
test("Wilson accepts object input and handles perfect and zero-hit samples", () => {
  assert.equal(wilsonLower({ hits: 10, count: 10 }), wilsonLower(10, 10));
  assert.equal(wilsonLower(0, 10), 0);
  assert.ok(wilsonLower(10, 10) < 100);
});
test("Wilson rejects invalid sample sizes and hit counts", () => {
  for (const [hits, count] of [[1, 0], [-1, 10], [11, 10], [1, NaN]]) assert.equal(wilsonLower(hits, count), 0);
  assert.equal(wilsonInterval(2, 0), null);
  assert.equal(wilsonInterval(11, 10), null);
});
test("Wilson interval contains the observed proportion", () => {
  const [lower, upper] = wilsonInterval(50, 100);
  assert.ok(lower < 50 && upper > 50 && lower > 40 && upper < 60);
});
test("customRound rounds to one decimal and preserves invalid values as null", () => {
  assert.equal(customRound(2.26), 2.3); assert.equal(customRound(2.24), 2.2);
  assert.equal(customRound(""), null); assert.equal(customRound(null), null);
});
test("Turkish lowercase conversion handles dotted and dotless I", () => assert.equal(trLower("İSTANBUL IĞDIR"), "istanbul ığdır"));
test("score parser accepts hyphen, en dash, em dash and colon", () => {
  for (const value of ["2-1", "2–1", "2—1", "2:1"]) assert.deepEqual(skorParcala(value), [2, 1]);
  assert.equal(skorParcala("1-x"), null);
});
test("score normalization canonicalizes whitespace and numeric formatting", () => {
  assert.equal(skorNormalize(" 02 : 01 "), "2-1"); assert.equal(skorNormalize("  İY  "), "iy");
});
test("score result code returns home, draw and away outcomes", () => {
  assert.equal(skorSonucKodu("2-1"), "1"); assert.equal(skorSonucKodu("1-1"), "X");
  assert.equal(skorSonucKodu("0-2"), "2"); assert.equal(skorSonucKodu("bad"), "");
});
test("goal information derives totals, over-under, BTTS and goal range", () => {
  assert.deepEqual(skorGolBilgisi("2-1"), { ev: 2, dep: 1, toplam: 3, au25: "Ust", kg: "Var", tga: "2-3" });
  assert.equal(skorGolBilgisi("0-0").kg, "Yok"); assert.equal(skorGolBilgisi("4-2").tga, "6+");
  assert.equal(skorGolBilgisi("x"), null);
});
test("valid goal score accepts bounded non-negative integers only", () => {
  assert.equal(gecerliGolSkoruMu(0, 15), true); assert.equal(gecerliGolSkoruMu(16, 0), false);
  assert.equal(gecerliGolSkoruMu(1.5, 0), false); assert.equal(gecerliGolSkoruMu(-1, 0), false);
});
