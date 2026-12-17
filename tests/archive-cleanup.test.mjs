import test from "node:test";
import assert from "node:assert/strict";
import {
  removeDuplicates,
  removeInvalidScores,
  markMissingOdds,
  buildBacktestSamples,
  cleanArchiveRows,
  cleanArchiveRowsAsync,
  isValidOdd
} from "../dist/js/data/archive-cleanup.js";

const fullOdds = {
  "Maç Sonucu | 1": "1.85",
  "Maç Sonucu | X": "3.20",
  "Maç Sonucu | 2": "4.10",
  "2,5 Alt/Üst | Alt": "1.75",
  "2,5 Alt/Üst | Üst": "1.95",
  "Karşılıklı Gol | Var": "1.80",
  "Karşılıklı Gol | Yok": "2.10"
};

test("duplicates by ID or date/home/away are removed and the row with more odds wins", () => {
  const first = { "Maç ID": "100", Tarih: "2024-01-01", "Ev Sahibi": "A", Deplasman: "B", Skor: "1-0", "Maç Sonucu | 1": "1.80" };
  const richer = { ...first, "Maç Sonucu | X": "3.10", "Maç Sonucu | 2": "4.20" };
  const sameMatchDifferentId = { ...fullOdds, "Maç ID": "101", Tarih: "01.01.2024", "Ev Sahibi": "A", Deplasman: "B", Skor: "1-0" };
  const unrelated = { "Maç ID": "102", Tarih: "2024-01-02", "Ev Sahibi": "C", Deplasman: "D", Skor: "0-0" };

  const result = removeDuplicates([first, richer, sameMatchDifferentId, unrelated]);
  assert.equal(result.removed, 2);
  assert.equal(result.cleaned.length, 2);
  assert.equal(result.cleaned[0], sameMatchDifferentId);
  assert.equal(result.cleaned[1], unrelated);
});

test("invalid, missing, malformed and 15+ total-goal scores are removed", () => {
  const rows = [
    { Skor: "1-0" }, { Skor: "0:0" }, { Skor: "" }, { Skor: "x-y" },
    { Skor: "15-0" }, { Skor: "8-7" }, { Skor: "16-1" }
  ];
  const result = removeInvalidScores(rows);
  assert.deepEqual(result.valid.map(row => row.Skor), ["1-0", "0:0"]);
  assert.equal(result.removed, 5);
  assert.deepEqual(result.breakdown, { missing: 1, malformed: 1, high: 3 });
});

test("missing odds are marked without removing the match", () => {
  const rows = [{ ...fullOdds, Skor: "1-0" }, { Skor: "0-0", "Maç Sonucu | 1": "1,90" }];
  const marked = markMissingOdds(rows);
  assert.equal(marked.length, 2);
  assert.equal(marked[0]._missing_odds, "");
  assert.match(marked[1]._missing_odds, /Maç Sonucu \| X/);
  assert.match(marked[1]._missing_odds, /2,5 Alt\/Üst \| Alt/);
  assert.equal(isValidOdd("1,90"), true);
  assert.equal(isValidOdd("1.00"), false);
});

test("backtest samples are independent for each market selection", () => {
  const rows = [
    { ...fullOdds, Skor: "1-0" },
    { Skor: "0-0", "Maç Sonucu | 1": "2.10", "Maç Sonucu | 2": "3.00", "Karşılıklı Gol | Yok": "1.70" }
  ];
  const samples = buildBacktestSamples(rows);
  assert.equal(samples.MS1.length, 2);
  assert.equal(samples.MSX.length, 1);
  assert.equal(samples.MS2.length, 2);
  assert.equal(samples.A25Alt.length, 1);
  assert.equal(samples.A25Ust.length, 1);
  assert.equal(samples.KGVar.length, 1);
  assert.equal(samples.KGYok.length, 2);
});

test("cleanup report preserves missing-odds rows and reports all sample sizes", () => {
  const rows = [
    { "Maç ID": "1", Tarih: "2024-01-01", "Ev Sahibi": "A", Deplasman: "B", Skor: "1-0", ...fullOdds },
    { "Maç ID": "1", Tarih: "2024-01-01", "Ev Sahibi": "A", Deplasman: "B", Skor: "1-0", "Maç Sonucu | 1": "1.80" },
    { "Maç ID": "2", Tarih: "2024-01-02", "Ev Sahibi": "C", Deplasman: "D", Skor: "x-y" },
    { "Maç ID": "3", Tarih: "2024-01-03", "Ev Sahibi": "E", Deplasman: "F", Skor: "8-7", ...fullOdds },
    { "Maç ID": "4", Tarih: "2024-01-04", "Ev Sahibi": "G", Deplasman: "H", Skor: "0-0", "Maç Sonucu | 1": "2.00" }
  ];
  const result = cleanArchiveRows(rows);
  assert.equal(result.report.before, 5);
  assert.equal(result.report.duplicatesRemoved, 0);
  assert.equal(result.report.invalidScoresRemoved, 2);
  assert.equal(result.report.after, 3);
  assert.equal(result.report.missingOdds, 2);
  assert.equal(result.report.missingOddsPreserved, true);
  assert.equal(result.rows.filter(row => row._missing_odds).length, 2);
  assert.equal(result.report.backtestSamples.MS1, 3);
  assert.equal(result.report.backtestSamples.MSX, 1);
});

test("async cleanup matches sync cleanup and keeps duplicate identity groups across chunk boundaries", async () => {
  const rows = Array.from({ length: 5001 }, (_, index) => ({
    "Maç ID": String(index + 1),
    Skor: "1-0",
    "Maç Sonucu | 1": "1.80"
  }));
  // This duplicate lands just after the 5,000-row progress boundary.
  rows[5000] = { ...rows[0], "Maç Sonucu | X": "3.20", "Maç Sonucu | 2": "4.10" };
  const sync = cleanArchiveRows(rows);
  const progressStages = new Set();
  const asyncResult = await cleanArchiveRowsAsync(rows, progress => progressStages.add(progress.stage));
  assert.equal(asyncResult.report.before, sync.report.before);
  assert.equal(asyncResult.report.duplicatesRemoved, 0);
  assert.equal(sync.report.duplicatesRemoved, 0);
  assert.equal(asyncResult.report.invalidScoresRemoved, sync.report.invalidScoresRemoved);
  assert.equal(asyncResult.report.after, sync.report.after);
  assert.deepEqual(asyncResult.report.invalidScoreBreakdown, sync.report.invalidScoreBreakdown);
  assert.deepEqual(asyncResult.report.backtestSamples, sync.report.backtestSamples);
  assert.equal(asyncResult.rows.length, 5001);
  assert.equal(asyncResult.rows.length, sync.rows.length);
  assert.equal(asyncResult.rows[0]["Maç Sonucu | X"], undefined);
  assert.equal(asyncResult.rows[5000]["Maç Sonucu | X"], "3.20");
  assert.equal(asyncResult.rows[5000]["Maç Sonucu | 2"], "4.10");
  assert.deepEqual(asyncResult.rows.map(row => row["Maç ID"]), sync.rows.map(row => row["Maç ID"]));
  assert.ok(!progressStages.has("Tekrarlar temizleniyor"));
});

test("compact archive rows retain their column getters and missing-odds marker", () => {
  const data = [
    { "Maç ID": "501", Tarih: "2024-02-01", "Ev Sahibi": "A", Deplasman: "B", Skor: "2-1", ...fullOdds },
    { "Maç ID": "502", Tarih: "2024-02-02", "Ev Sahibi": "C", Deplasman: "D", Skor: "0-0", "Maç Sonucu | 1": "2.00" }
  ];
  const columns = [...new Set(data.flatMap(row => Object.keys(row)))];
  const prototype = Object.create(null);
  Object.defineProperty(prototype, "__exorCompact", { value: true });
  columns.forEach(column => Object.defineProperty(prototype, column, {
    get() { return data[this.__rowIndex][column] ?? ""; }
  }));
  const compact = data.map((_, index) => {
    const row = Object.create(prototype);
    Object.defineProperty(row, "__rowIndex", { value: index });
    return row;
  });

  const result = cleanArchiveRows(compact);
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0]["Maç Sonucu | X"], "3.20");
  assert.equal(result.rows[0]._missing_odds, "");
  assert.match(result.rows[1]._missing_odds, /Maç Sonucu \| X/);
  assert.equal(result.samples.MS1.length, 2);
});
