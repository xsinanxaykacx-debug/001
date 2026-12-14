import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
const matcher = await import("../dist/js/analysis/matcher.js");
const stepped = await import("../dist/js/analysis/stepped.js");
const { gruplar } = await import("../dist/js/analysis/groups.js");
const { forwardWindowBacktest } = await import("../dist/js/analysis/backtest.js");
const { onerileriHavuzaEkle } = await import("../dist/js/analysis/recommendations.js");

test("match normalization is shared and collapses all whitespace", () => {
  assert.equal(matcher.normMacKey("  İSTANBUL\t  ÇİFTLİK "), "istanbul ciftlik");
  const withIdA = { "Maç ID": " ABC 123 " };
  const withIdB = { "Maç Id": "abc 123" };
  assert.equal(matcher.macKimligi(withIdA), stepped.kademeliMacKimligi(withIdB));
  const noIdA = { Tarih: "09.12.2026", Saat: "20:00", "Lig/Sezon": "Türkiye Süper Lig", "Ev Sahibi": "Beşiktaş", Deplasman: "İstanbulspor", "İY Skor": "1-0", Skor: "2-1" };
  const noIdB = { Tarih: "09.12.2026", Saat: "20:00", "Lig/Sezon": "TURKIYE SUPER LIG", "Ev Sahibi": "Besiktas", Deplasman: "Istanbulspor", "İY Skor": "1-0", Skor: "2-1" };
  assert.equal(matcher.macKimligi(noIdA), stepped.kademeliMacKimligi(noIdB));
});

test("tolerance range is exactly plus/minus 0.05 around the requested odds", () => {
  assert.equal(matcher.altSinir(2.13), 2.08);
  assert.equal(matcher.ustSinir(2.13), 2.18);
});

test("no-vig probabilities normalize complete opposing market odds", () => {
  const market = gruplar.find(group => group.id === "ms");
  const probabilities = matcher.marjdanArindirilmisOlasiliklar(market, { MS1: 2, MSX: 3, MS2: 4 });
  assert.ok(Math.abs(probabilities.get("1") - 46.1538461538) < 1e-8);
  assert.ok(Math.abs(probabilities.get("X") - 30.7692307692) < 1e-8);
  assert.ok(Math.abs(probabilities.get("2") - 23.0769230769) < 1e-8);
  assert.equal(matcher.marjdanArindirilmisOlasiliklar(market, { MS1: 2, MSX: 3, MS2: null }), null);
  const tga = gruplar.find(group => group.id === "tga01");
  const tgaProbabilities = matcher.marjdanArindirilmisOlasiliklar(tga, { TGA01: 2, TGA23: 3, TGA45: 4, TGA6: 5 });
  assert.ok(Math.abs(Array.from(tgaProbabilities.values()).reduce((sum, value) => sum + value, 0) - 100) < 1e-9);
  assert.ok(tgaProbabilities.get("0-1 Gol") > 0);
  assert.deepEqual(tga.keys, ["TGA01", "TGA23", "TGA45", "TGA6"]);
  assert.deepEqual(tga.outcomes, ["0-1 Gol", "2-3 Gol", "4-5 Gol", "6+ Gol"]);
  assert.equal(tga.getOutcome({ Skor: "2-1" }), "2-3 Gol");
  assert.equal(tga.getOutcome({ Skor: "3-2" }), "4-5 Gol");
  assert.equal(tga.getOutcome({ Skor: "4-2" }), "6+ Gol");
});

test("forward-window backtest uses only later chronological, non-overlapping test windows", () => {
  const rows = [
    { Tarih: "2025-01-05", Skor: "1-0", "Maç Sonucu | 1": "2.00" },
    { Tarih: "2025-01-01", Skor: "0-0", "Maç Sonucu | 1": "2.00" },
    { Tarih: "2025-01-04", Skor: "1-0", "Maç Sonucu | 1": "2.00" },
    { Tarih: "2025-01-02", Skor: "1-0", "Maç Sonucu | 1": "2.00" },
    { Tarih: "2025-01-03", Skor: "0-1", "Maç Sonucu | 1": "2.00" }
  ];
  const result = forwardWindowBacktest(rows, "MS1", "1", { initialTrainSize: 2, testWindowSize: 2 });
  assert.equal(result.folds.length, 2);
  assert.deepEqual(result.folds.map(fold => [fold.trainCount, fold.testStart, fold.testEnd]), [
    [2, "2025-01-03", "2025-01-04"],
    [4, "2025-01-05", "2025-01-05"]
  ]);
  assert.equal(result.bets, 3);
  assert.equal(result.wins, 2);
  assert.equal(result.profit, 1);
  assert.equal(result.maxDrawdown, 1);
  assert.equal(result.monthly.reduce((sum, month) => sum + month.bets, 0), 3);
});

test("recommendation records expose historical minus no-vig market edge", () => {
  const market = { title: "MS", outcomes: ["1", "X", "2"], noVig: new Map([["1", 45], ["X", 30], ["2", 25]]), getOutcome: row => row.result };
  const recommendations = onerileriHavuzaEkle(market, [{ result: "1" }, { result: "1" }], "Birebir");
  const homeWin = recommendations.find(item => item.choice === "1");
  assert.equal(homeWin.percent, 100);
  assert.equal(homeWin.noVigPercent, 45);
  assert.equal(homeWin.edgePercent, 55);
});
