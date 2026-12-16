import test from "node:test";
import assert from "node:assert/strict";
import { calculateTeamPerformance, resolveFilteredTeams } from "../dist/js/analysis/team-performance.js";

const rows = [
  { "Lig/Sezon":"Türkiye Süper Lig 2024/25", "Ev Sahibi":"Beşiktaş", "Deplasman":"Fenerbahçe", "İY Skor":"1-0", "Skor":"2-1" },
  { "Lig/Sezon":"Türkiye Süper Lig 2024/25", "Ev Sahibi":"Galatasaray", "Deplasman":"Beşiktaş", "İY Skor":"0-0", "Skor":"1-1" },
  { "Lig/Sezon":"Türkiye Süper Lig 2024/25", "Ev Sahibi":"Beşiktaş", "Deplasman":"Trabzonspor", "İY Skor":"0-1", "Skor":"1-3" },
  { "Lig/Sezon":"Türkiye Süper Lig 2023/24", "Ev Sahibi":"Beşiktaş", "Deplasman":"Fenerbahçe", "İY Skor":"1-1", "Skor":"4-1" },
  { "Lig/Sezon":"İngiltere Premier Lig 2024/25", "Ev Sahibi":"Beşiktaş", "Deplasman":"Arsenal", "İY Skor":"0-0", "Skor":"0-0" },
  { "Lig/Sezon":"Türkiye Süper Lig 2024/25", "Ev Sahibi":"Beşiktaş", "Deplasman":"Kasımpaşa", "İY Skor":"", "Skor":"" }
];

test("team performance includes home and away fixtures only in exact league-season", () => {
  const result = calculateTeamPerformance({ rows, leagueSeason:"Türkiye Süper Lig 2024/25", teamName:"Beşiktaş", minimumSampleSize:2 });
  assert.equal(result.matchCount, 4);
  assert.equal(result.fullTimeScoreCount, 3);
  assert.equal(result.halfTimeScoreCount, 3);
  assert.equal(result.fullTime.teamResult.win.count, 1);
  assert.equal(result.fullTime.teamResult.draw.count, 1);
  assert.equal(result.fullTime.teamResult.loss.count, 1);
  assert.equal(result.goalMarkets["1_5"].over.count, 3);
  assert.equal(result.totalGoals["2_3"].count, 2);
});

test("missing half-time and full-time scores have separate denominators", () => {
  const result = calculateTeamPerformance({ rows, leagueSeason:"Türkiye Süper Lig 2024/25", teamName:"Beşiktaş" });
  assert.equal(result.halfTimeScoreCount, 3);
  assert.equal(result.fullTimeScoreCount, 3);
  assert.equal(result.missingFullTimeScoreCount, 1);
});

test("team performance reads archive-native Ms Skor and 1y Skor headers", () => {
 const archiveRows = [
  {"Lig/Sezon":"Lig A 2025","Ev Sahibi":"A","Deplasman":"B","1y Skor":"1-0","Ms Skor":"2-1"},
  {"Lig/Sezon":"Lig A 2025","Ev Sahibi":"B","Deplasman":"A","1y Skor":"0-0","Ms Skor":"1-1"}
 ];
 const result = calculateTeamPerformance({rows:archiveRows,leagueSeason:"Lig A 2025",teamName:"A"});
 assert.equal(result.fullTimeScoreCount,2);
 assert.equal(result.halfTimeScoreCount,2);
 assert.equal(result.btts.yes.count,2);
});
test("partial team filter resolves only a unique team name", () => {
  assert.deepEqual(resolveFilteredTeams(rows, "Türkiye Süper Lig 2024/25", "Beşik", "").teams, ["Beşiktaş"]);
  assert.equal(resolveFilteredTeams(rows, "Türkiye Süper Lig 2024/25", "Baş", "").status, "TEAM_NOT_FOUND");
});

test("does not combine seasons or competitions", () => {
  const result = calculateTeamPerformance({ rows, leagueSeason:"Türkiye Süper Lig 2024/25", teamName:"Beşiktaş" });
  assert.equal(result.matchCount, 4);
});
