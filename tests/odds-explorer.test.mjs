import test from "node:test";
import assert from "node:assert/strict";
import { buildOddsFrequencyRows, buildSampleAnalysis, buildSelectedMarketResult, groupOddsColumns, isOddsMarketColumn } from "../dist/js/analysis/odds-explorer.js";

test("virgül ve nokta ile yazılan aynı oran tek değerde birleştirilir", () => {
  const rows = buildOddsFrequencyRows([
    { odds: "1.85", score: "2-0", matches: 4 },
    { odds: "1.85", score: "1-1", matches: 3 },
    { odds: "1.85", score: "0-2", matches: 2 },
    { odds: "1.85", score: "", matches: 1 },
    { odds: "1,85", score: "1-0", matches: 5 },
    { odds: "2.00", score: "bozuk", matches: 7 }
  ]);
  assert.equal(rows.length, 2);
  const dot = rows.find(row => row.odds === "1.85");
  assert.deepEqual(
    { total: dot.total, scored: dot.scored, ms1: dot.ms1, msx: dot.msx, ms2: dot.ms2 },
    { total: 15, scored: 14, ms1: 9, msx: 3, ms2: 2 }
  );
  assert.equal(rows.some(row => row.odds.includes(",")), false);
});

test("seçilen oran kümesindeki bütün market sonuçlarını sayar", () => {
  const rows = [
    { Skor: "2-0", "Maç Sonucu | 1": "1.85", "Maç Sonucu | X": "3.40", "KG | Var": "1.70" },
    { Skor: "1-1", "Maç Sonucu | 1": "1.85", "Maç Sonucu | X": "3.20", "KG | Var": "1.70" },
    { Skor: "0-2", "Maç Sonucu | 1": "1.85", "Maç Sonucu | X": "3.40", "KG | Var": "" },
    { Skor: "", "Maç Sonucu | 1": "1.85", "Maç Sonucu | X": "3.40", "KG | Var": "1.70" }
  ];
  const result = buildSampleAnalysis(rows, ["Maç Sonucu | 1", "Maç Sonucu | X", "KG | Var"]);
  assert.equal(result.total, 4);
  assert.equal(result.scored, 3);
  assert.equal(result.ms1, 1);
  assert.equal(result.msx, 1);
  assert.equal(result.ms2, 1);
  assert.equal(result.markets.get("Maç Sonucu | X").get("3.40"), 3);
  assert.equal(result.markets.get("KG | Var").get("1.70"), 3);
  const mixed = buildSampleAnalysis([
    { Skor: "1-0", "Maç Sonucu | 1": "1,85" },
    { Skor: "2-0", "Maç Sonucu | 1": "1.85" }
  ], ["Maç Sonucu | 1"]);
  assert.deepEqual([...mixed.markets.get("Maç Sonucu | 1")], [["1.85", 2]]);
});

test("ham kod ve metadata kolonları bahis marketi olarak sınıflandırılmaz", () => {
  const columns = [
    "Maç Sonucu | 1",
    "Karşılıklı Gol | Var",
    "Kod.1/Maç Sonucu | 22348",
    "MBS/Maç Sonucu | 3",
    "Yeni | Ülke",
    "Lig | Sezon",
    "Ev Kırmızı Kart | 2",
    "Deplasman Kırmızı Kart | 2"
  ];
  assert.equal(isOddsMarketColumn(columns[0]), true);
  assert.equal(isOddsMarketColumn(columns[1]), true);
  assert.equal(isOddsMarketColumn(columns[2]), false);
  assert.equal(isOddsMarketColumn(columns[3]), false);
  assert.equal(groupOddsColumns(columns).length, 2);
  assert.deepEqual(groupOddsColumns(columns).map(group => group.name), ["Maç Sonucu", "Karşılıklı Gol"]);
});

test("2,5 AÜ Alt seçimi için aynı oran kümesinde Alt/Üst gerçekleşme yüzdesini hesaplar", () => {
  const rows = [
    { Skor: "1-0" }, { Skor: "2-0" }, { Skor: "0-2" }, { Skor: "2-1" },
    { Skor: "1-1" }, { Skor: "0-0" }, { Skor: "3-1" }, { Skor: "" }
  ];
  const result = buildSelectedMarketResult(rows, "2,5 AÜ | Alt");
  assert.equal(result.supported, true);
  assert.equal(result.wins, 5);
  assert.equal(result.losses, 2);
  assert.equal(result.scored, 7);
  assert.equal(result.percentage, 5 / 7 * 100);
  assert.equal(result.opposite, "Üst");
});

test("2,5 AÜ eşik iadesini kazanç ve kayıp paydasına katmaz", () => {
  const result = buildSelectedMarketResult([
    { Skor: "1-1" }, { Skor: "2-1" }, { Skor: "3-1" }, { Skor: "0-0" }
  ], "2.0 AÜ | Alt");
  assert.equal(result.wins, 1);
  assert.equal(result.losses, 2);
  assert.equal(result.pushes, 1);
  assert.equal(result.settled, 3);
});

test("desteklenmeyen market sonucu başarı yüzdesi üretmez", () => {
  const result = buildSelectedMarketResult([{ Skor: "1-0" }], "İlk Gol | Ev Sahibi");
  assert.equal(result.supported, false);
  assert.equal(result.settled, 0);
});
