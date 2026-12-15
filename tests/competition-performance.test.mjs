import test from "node:test";
import assert from "node:assert/strict";
import { calculateCompetitionPerformance, parsePerformanceScore } from "../dist/js/analysis/competition-performance.js";

const rows = [
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "2-1" },
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Beşiktaş", "Deplasman": "Galatasaray", "Skor": "1-0" },
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Trabzonspor", "Deplasman": "Fenerbahçe", "Skor": "2-2" },
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Fenerbahçe", "Deplasman": "Beşiktaş", "Skor": "0-0" },
  { "Lig/Sezon": "Türkiye Süper Lig 2023/24", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "4-1" },
  { "Lig/Sezon": "İngiltere Premier Lig 2024/25", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "5-0" },
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Başakşehir", "Deplasman": "Kasımpaşa", "Skor": "" }
];

test("score parser accepts common separators and rejects incomplete scores", () => {
  assert.deepEqual(parsePerformanceScore("2 : 1"), { home: 2, away: 1, total: 3 });
  assert.deepEqual(parsePerformanceScore("1–0"), { home: 1, away: 0, total: 1 });
  assert.equal(parsePerformanceScore(""), null);
  assert.equal(parsePerformanceScore("2-1 (1-0)"), null);
});

test("statistics are isolated to the exact league-season scope", () => {
  const result = calculateCompetitionPerformance({
    rows, leagueSeason: "Türkiye Süper Lig 2024/25", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe", minimumSampleSize: 2
  });
  assert.equal(result.segments.leagueSeason.matchCount, 5);
  assert.equal(result.segments.leagueSeason.validScoreCount, 4);
  assert.equal(result.segments.homeAtHome.matchCount, 2);
  assert.equal(result.segments.awayAway.matchCount, 2);
  assert.equal(result.segments.headToHead.matchCount, 2);
  assert.equal(result.segments.leagueSeason.markets["1_5"].over.count, 2);
  assert.equal(result.segments.leagueSeason.markets["3_5"].under.count, 3);
  assert.equal(result.segments.leagueSeason.sampleStatus, "SUFFICIENT");
});

test("same competition in another season and another league are excluded", () => {
  const result = calculateCompetitionPerformance({
    rows, leagueSeason: "Türkiye Süper Lig 2024/25", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe"
  });
  assert.equal(result.segments.leagueSeason.matchCount, 5);
  assert.equal(result.segments.headToHead.matchCount, 2);
});

test("small samples are explicitly marked and percentages use valid scores only", () => {
  const result = calculateCompetitionPerformance({
    rows, leagueSeason: "Türkiye Süper Lig 2024/25", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe", minimumSampleSize: 5
  });
  const league = result.segments.leagueSeason;
  assert.equal(league.sampleStatus, "LOW_SAMPLE");
  assert.equal(league.markets["1_5"].over.total, 4);
  assert.equal(league.invalidOrMissingScoreCount, 1);
});

test("missing match context does not return invented statistics", () => {
  const result = calculateCompetitionPerformance({ rows, homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe" });
  assert.equal(result.status, "MISSING_CONTEXT");
  assert.deepEqual(result.segments, {});
});
