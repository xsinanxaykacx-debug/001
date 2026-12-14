import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = {};
const { buildIndexes, queryCandidates } = await import("../dist/js/data/indexes.js");
const rows = [
  { Tarih: "2023-01-01", "Lig/Sezon": "Türkiye Süper Lig", "Ev Sahibi": "Beşiktaş", Deplasman: "Fenerbahçe", Skor: "2-1", "İY Skor": "1-0" },
  { Tarih: "2023-06-15", "Lig/Sezon": "Türkiye Süper Lig", "Ev Sahibi": "Galatasaray", Deplasman: "Trabzonspor", Skor: "1-1", "İY Skor": "0-1" },
  { Tarih: "2024-01-01", "Lig/Sezon": "İngiltere Premier Lig", "Ev Sahibi": "Arsenal", Deplasman: "Chelsea", Skor: "3-0", "İY Skor": "2-0" },
  { Tarih: "2022-12-31", "Lig/Sezon": "Türkiye 1. Lig", "Ev Sahibi": "Sakaryaspor", Deplasman: "Göztepe", Skor: "0-2", "İY Skor": "0-1" }
];
test("queryCandidates returns null before indexes are built", () => assert.equal(queryCandidates({ league: "Türkiye" }), null));
test("date range includes both boundaries and excludes outside dates", () => {
  buildIndexes(rows, []); assert.deepEqual([...queryCandidates({ dateStart: "2023-01-01", dateEnd: "2023-12-31" })], [0, 1]);
});
test("single-day date query returns only exact date matches", () => {
  buildIndexes(rows, []); assert.deepEqual([...queryCandidates({ dateStart: "2023-06-15", dateEnd: "2023-06-15" })], [1]);
});
test("league and team queries are case-insensitive and support partial values", () => {
  buildIndexes(rows, []); assert.deepEqual([...queryCandidates({ league: "TÜRKİYE", homeTeam: "beşik" })], [0]);
});
test("multiple criteria are intersected rather than unioned", () => {
  buildIndexes(rows, []); assert.deepEqual([...queryCandidates({ league: "Türkiye", awayTeam: "Fener" })], [0]);
  assert.equal(queryCandidates({ league: "Türkiye", awayTeam: "Chelsea" }).size, 0);
});
test("full-time and half-time score filters normalize score separators", () => {
  buildIndexes(rows, []); assert.deepEqual([...queryCandidates({ score: "02 : 01" })], [0]);
  assert.deepEqual([...queryCandidates({ iyScore: "0–1" })], [1, 3]);
});
test("empty criteria returns every row index in original order", () => {
  buildIndexes(rows, []); assert.deepEqual([...queryCandidates({})], [0, 1, 2, 3]);
});
test("unknown indexed values return an empty candidate set", () => {
  buildIndexes(rows, []); assert.equal(queryCandidates({ homeTeam: "Olmayan Takım" }).size, 0);
});
