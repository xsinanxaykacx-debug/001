import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = {};
const matcher = await import("../dist/js/analysis/matcher.js");
const { cols, gruplar } = await import("../dist/js/analysis/groups.js");
const context = overrides => ({
  dynamicOddsEntries: [], dateStart: "", dateEnd: "", filterLig: "", filterEvSahibi: "", filterDeplasman: "",
  filterIYSKor: "", filterMSSkor: "", filterIYSonuc: "", filterMSSonuc: "", filterIYKorner: "",
  filterMSKorner: "", filterSariKart: "", filterKirmiziKart: "", filter25AU: "", filterKG: "",
  filterToplamGol: "", aktifCsvKutular: [], satirSutunDegeriAl: row => row, ...overrides
});
test("odds parser accepts decimal comma and rejects blank or non-finite values", () => {
  assert.equal(matcher.sayiAl("2,35"), 2.35); assert.equal(matcher.sayiAl(""), null); assert.equal(matcher.sayiAl("NaN"), null);
});
test("temelUygun applies date, league and normalized score filters together", () => {
  const row = { Tarih: "2025-04-10", "Lig/Sezon": "Türkiye Süper Lig", "Ev Sahibi": "Beşiktaş", Deplasman: "Fenerbahçe", Skor: "2-1", "İY Skor": "1-0" };
  assert.equal(matcher.temelUygun(row, context({ dateStart: "2025-04-01", dateEnd: "2025-04-30", filterLig: "türkiye", filterMSSkor: "2-1" })), true);
  assert.equal(matcher.temelUygun(row, context({ dateStart: "2025-05-01" })), false);
  assert.equal(matcher.temelUygun(row, context({ filterLig: "ingiltere" })), false);
});
test("temelUygun validates selected market odds and goal-derived filters", () => {
  const row = { Tarih: "2025-01-01", Skor: "2-1", "Maç Sonucu | 1": "2.10" };
  assert.equal(matcher.temelUygun(row, context({ dynamicOddsEntries: [["Maç Sonucu | 1", "2,10"]], filterKG: "Var", filter25AU: "Ust", filterToplamGol: "2-3" })), true);
  assert.equal(matcher.temelUygun(row, context({ dynamicOddsEntries: [["Maç Sonucu | 1", "2.20"]] })), false);
});
test("ortakOranAnalizi finds the maximum number of jointly matching odds", () => {
  const rows = [
    { "Maç ID": "1", Skor: "1-0", [cols.MS1]: "2.00", [cols.MSX]: "3.00" },
    { "Maç ID": "2", Skor: "0-0", [cols.MS1]: "2.00", [cols.MSX]: "3.20" },
    { "Maç ID": "3", Skor: "0-1", [cols.MS1]: "2.20", [cols.MSX]: "3.00" }
  ];
  const result = matcher.ortakOranAnalizi({ aktifKeys: ["MS1", "MSX"], targets: { MS1: 2, MSX: 3 }, adaylar: rows, cols, aktifGruplar: [], gruplar });
  assert.equal(result.max, 2); assert.equal(result.topRows.length, 1); assert.equal(result.topRows[0].row["Maç ID"], "1");
  assert.equal(result.compatible, true);
});
test("ortakOranAnalizi reports empty candidates without fabricating a match", () => {
  const result = matcher.ortakOranAnalizi({ aktifKeys: ["MS1", "MSX"], targets: { MS1: 8, MSX: 9 }, adaylar: [], cols, aktifGruplar: [], gruplar });
  assert.equal(result.max, 0); assert.deepEqual(result.topRows, []); assert.equal(result.matchedAny, 0);
});

test("minimum odds filter keeps matches with at least one market price above the threshold", () => {
  const row = { Tarih: "2025-01-01", Skor: "2-1", "Maç Sonucu | 1": "2.10", "Maç Sonucu | X": "3.20", "Maç Sonucu | 2": "4.10" };
  assert.equal(matcher.temelUygun(row, context({ filterMinOdds: "2,50" })), true);
  assert.equal(matcher.temelUygun(row, context({ filterMinOdds: "4.50" })), false);
  assert.equal(matcher.temelUygun({ Tarih: "2025-01-01", "Maç ID": "2" }, context({ filterMinOdds: "2.00" })), false);
  assert.equal(matcher.temelUygun(row, context({ filterMinOdds: "invalid" })), true);
});
