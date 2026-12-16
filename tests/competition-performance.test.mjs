import test from "node:test";
import assert from "node:assert/strict";
import { calculateCompetitionPerformance, parsePerformanceScore } from "../dist/js/analysis/competition-performance.js";

const rows = [
  { "Lig": "Türkiye Süper Lig", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "2-1" },
  { "Lig": "Türkiye Süper Lig", "Ev Sahibi": "Beşiktaş", "Deplasman": "Galatasaray", "Skor": "1-0" },
  { "Lig": "Türkiye Süper Lig", "Ev Sahibi": "Trabzonspor", "Deplasman": "Fenerbahçe", "Skor": "2-2" },
  { "Lig": "Türkiye Süper Lig", "Ev Sahibi": "Fenerbahçe", "Deplasman": "Beşiktaş", "Skor": "0-0" },
  { "Lig": "Türkiye Süper Lig", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "4-1" },
  { "Lig": "İngiltere Premier Lig", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "5-0" },
  { "Lig": "Türkiye Süper Lig", "Ev Sahibi": "Başakşehir", "Deplasman": "Kasımpaşa", "Skor": "" }
];

test("score parser accepts common separators and rejects incomplete scores", () => {
  assert.deepEqual(parsePerformanceScore("2 : 1"), { home: 2, away: 1, total: 3 });
  assert.deepEqual(parsePerformanceScore("1–0"), { home: 1, away: 0, total: 1 });
  assert.equal(parsePerformanceScore(""), null);
  assert.equal(parsePerformanceScore("2-1 (1-0)"), null);
});

test("statistics are isolated to the exact league scope", () => {
  const result = calculateCompetitionPerformance({
    rows, leagueName: "Türkiye Süper Lig", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe", minimumSampleSize: 2
  });
  assert.equal(result.segments.league.matchCount, 5);
  assert.equal(result.segments.leagueName.validScoreCount, 4);
  assert.equal(result.segments.homeAtHome.matchCount, 2);
  assert.equal(result.segments.awayAway.matchCount, 2);
  assert.equal(result.segments.headToHead.matchCount, 2);
  assert.equal(result.segments.leagueName.markets["1_5"].over.count, 2);
  assert.equal(result.segments.leagueName.markets["3_5"].under.count, 3);
  assert.equal(result.segments.leagueName.sampleStatus, "SUFFICIENT");
});

test("competition performance reads archive-native Ms Skor header", () => {
 const archiveRows = [
  {"Lig":"Lig A","Ev Sahibi":"A","Deplasman":"B","Ms Skor":"2-1"},
  {"Lig":"Lig A","Ev Sahibi":"B","Deplasman":"A","Ms Skor":"0-0"}
 ];
 const result = calculateCompetitionPerformance({rows:archiveRows,leagueName:"Lig A",homeTeam:"A",awayTeam:"B"});
 assert.equal(result.segments.leagueName.validScoreCount,2);
 assert.equal(result.segments.headToHead.validScoreCount,2);
});
test("other leagues are excluded", () => {
  const result = calculateCompetitionPerformance({
    rows, leagueName: "Türkiye Süper Lig", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe"
  });
  assert.equal(result.segments.leagueName.matchCount, 5);
  assert.equal(result.segments.headToHead.matchCount, 2);
});

test("small samples are explicitly marked and percentages use valid scores only", () => {
  const result = calculateCompetitionPerformance({
    rows, leagueName: "Türkiye Süper Lig", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe", minimumSampleSize: 5
  });
  const league = result.segments.leagueName;
  assert.equal(league.sampleStatus, "LOW_SAMPLE");
  assert.equal(league.markets["1_5"].over.total, 4);
  assert.equal(league.invalidOrMissingScoreCount, 1);
});

test("missing match context does not return invented statistics", () => {
  const result = calculateCompetitionPerformance({ rows, homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe" });
  assert.equal(result.status, "MISSING_CONTEXT");
  assert.deepEqual(result.segments, {});
});
