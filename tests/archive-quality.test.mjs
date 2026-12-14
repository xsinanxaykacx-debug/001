import test from "node:test";
import assert from "node:assert/strict";
import { analyzeArchiveQuality, isMissingOddsRow, scoreStatus } from "../dist/js/data/archive-quality.js";

const complete = {
  "Maç ID":"A1", Tarih:"2024-01-02", "Lig/Sezon":"Lig A", "Ev Sahibi":"Ev", Deplasman:"Dep", Skor:"2-1",
  "Maç Sonucu | 1":"2.10", "Maç Sonucu | X":"3.20", "Maç Sonucu | 2":"4.10",
  "2,5 Alt/Üst | Alt":"1.90", "2,5 Alt/Üst | Üst":"1.80",
  "Karşılıklı Gol | Var":"1.70", "Karşılıklı Gol | Yok":"2.00", "İY Skor":"1-0"
};

test("quality audit detects duplicate IDs and date-home-away identities without double counting", () => {
  const rows = [
    complete,
    { ...complete, "Maç ID":"A2" },
    { ...complete, "Maç ID":"A1", Tarih:"2024-01-03", "Ev Sahibi":"Başka" },
    { ...complete, "Maç ID":"A3", Tarih:"2024-01-04", "Ev Sahibi":"Yeni" }
  ];
  const report = analyzeArchiveQuality(rows, Object.keys(complete));
  assert.equal(report.total, 4);
  assert.equal(report.duplicateById, 1);
  assert.equal(report.duplicateByMatch, 1);
  assert.equal(report.duplicateRows, 2);
});

test("quality audit classifies empty, malformed, valid and 15+ goal scores", () => {
  const rows = [
    complete,
    { ...complete, "Maç ID":"2", Skor:"" },
    { ...complete, "Maç ID":"3", Skor:"x-y" },
    { ...complete, "Maç ID":"4", Skor:"15-0" },
    { ...complete, "Maç ID":"5", Skor:"8-7" }
  ];
  const report = analyzeArchiveQuality(rows, Object.keys(complete));
  assert.deepEqual(report.scoreCounts, { valid:1, missing:1, invalid:1, high:2 });
  assert.equal(scoreStatus("3-2"), "valid");
});

test("missing odds report counts individual 1X2 fields and market groups", () => {
  const rows = [
    complete,
    { ...complete, "Maç ID":"2", "Maç Sonucu | 1":"", "2,5 Alt/Üst | Üst":"", "Karşılıklı Gol | Var":"" }
  ];
  const report = analyzeArchiveQuality(rows, Object.keys(complete));
  assert.equal(report.missingOdds.ms1, 1);
  assert.equal(report.missingOdds.totals, 1);
  assert.equal(report.missingOdds.kg, 1);
  assert.equal(report.missingOdds.any, 1);
  assert.equal(isMissingOddsRow(rows[1]), true);
  assert.equal(isMissingOddsRow(rows[0]), false);
});

test("quality report normalizes Turkish date formats and calculates column fill", () => {
  const rows = [
    complete,
    { ...complete, "Maç ID":"2", Tarih:"03.01.2025", "Lig/Sezon":"Lig B", "Ev Sahibi":"Ev2", Deplasman:"Dep2", "İY Skor":"" }
  ];
  const report = analyzeArchiveQuality(rows, ["Tarih","İY Skor"]);
  assert.equal(report.oldestDate, "2024-01-02");
  assert.equal(report.newestDate, "2025-01-03");
  assert.deepEqual(report.years.map(x => x.year), ["2024","2025"]);
  assert.equal(report.columns.find(x => x.name === "İY Skor").count, 1);
  assert.equal(report.leagues.length, 2);
});
