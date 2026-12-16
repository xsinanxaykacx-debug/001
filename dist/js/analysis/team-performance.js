import { satirSkorunuAl } from "../core/score.js";

const normalize = value => String(value ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("tr-TR")
  .trim()
  .replace(/\s+/g, " ");

function parseScore(value) {
  const match = String(value ?? "").trim().match(/^(\d+)\s*[-:–—]\s*(\d+)$/);
  if (!match) return null;
  const home = Number(match[1]);
  const away = Number(match[2]);
  return Number.isSafeInteger(home) && Number.isSafeInteger(away)
    ? { home, away, total: home + away } : null;
}

function distribution(values, keys) {
  const total = values.length;
  return Object.fromEntries(keys.map(([key, test]) => {
    const count = values.filter(test).length;
    return [key, { count, total, percent: total ? count / total * 100 : null }];
  }));
}

function summarizeTeamRows(rows, teamName, minimumSampleSize) {
  const fullTime = [];
  const halfTime = [];
  for (const row of rows) {
    const ft = parseScore(satirSkorunuAl(row, "ms"));
    const ht = parseScore(satirSkorunuAl(row, "iy"));
    if (ft) fullTime.push({ row, score: ft });
    if (ht) halfTime.push({ row, score: ht });
  }
  const resultCode = item => item.score.home > item.score.away ? "1" : item.score.home === item.score.away ? "X" : "2";
  const thresholds = [1.5, 2.5, 3.5];
  const goalMarkets = Object.fromEntries(thresholds.map(line => {
    const under = fullTime.filter(item => item.score.total < line).length;
    const key = String(line).replace(".", "_");
    return [key, {
      under: { count: under, total: fullTime.length, percent: fullTime.length ? under / fullTime.length * 100 : null },
      over: { count: fullTime.length - under, total: fullTime.length, percent: fullTime.length ? (fullTime.length - under) / fullTime.length * 100 : null }
    }];
  }));
  const bttsYes = fullTime.filter(item => item.score.home > 0 && item.score.away > 0).length;
  const totalGoals = distribution(fullTime.map(item => item.score.total), [
    ["0_1", n => n <= 1], ["2_3", n => n >= 2 && n <= 3],
    ["4_5", n => n >= 4 && n <= 5], ["6_plus", n => n >= 6]
  ]);
  const teamResults = items => distribution(items, [
    ["1", item => resultCode(item) === "1"],
    ["X", item => resultCode(item) === "X"],
    ["2", item => resultCode(item) === "2"]
  ]);
  const teamPerspective = items => distribution(items, [
    ["win", item => {
      const isHome = normalize(item.row?.["Ev Sahibi"]) === normalize(teamName);
      return isHome ? item.score.home > item.score.away : item.score.away > item.score.home;
    }],
    ["draw", item => item.score.home === item.score.away],
    ["loss", item => {
      const isHome = normalize(item.row?.["Ev Sahibi"]) === normalize(teamName);
      return isHome ? item.score.home < item.score.away : item.score.away < item.score.home;
    }]
  ]);
  return {
    teamName, matchCount: rows.length,
    fullTimeScoreCount: fullTime.length, halfTimeScoreCount: halfTime.length,
    missingFullTimeScoreCount: rows.length - fullTime.length,
    missingHalfTimeScoreCount: rows.length - halfTime.length,
    sampleStatus: fullTime.length >= minimumSampleSize ? "SUFFICIENT" : "LOW_SAMPLE",
    halfTime: { result1X2: teamResults(halfTime), teamResult: teamPerspective(halfTime) },
    fullTime: { result1X2: teamResults(fullTime), teamResult: teamPerspective(fullTime) },
    btts: {
      yes: { count: bttsYes, total: fullTime.length, percent: fullTime.length ? bttsYes / fullTime.length * 100 : null },
      no: { count: fullTime.length - bttsYes, total: fullTime.length, percent: fullTime.length ? (fullTime.length - bttsYes) / fullTime.length * 100 : null }
    },
    goalMarkets, totalGoals
  };
}

export function calculateTeamPerformance({ rows = [], leagueSeason, teamName, minimumSampleSize = 5 } = {}) {
  if (!Array.isArray(rows)) throw new TypeError("rows must be an array");
  const scope = normalize(leagueSeason);
  const team = normalize(teamName);
  if (!scope || !team) return { status: "MISSING_CONTEXT", teamName: teamName ?? null };
  const scoped = rows.filter(row => normalize(row?.["Lig/Sezon"]) === scope);
  const teamRows = scoped.filter(row =>
    normalize(row?.["Ev Sahibi"]) === team || normalize(row?.["Deplasman"]) === team
  );
  return { status: "OK", leagueSeason, ...summarizeTeamRows(teamRows, teamName, minimumSampleSize) };
}

export function resolveFilteredTeams(rows = [], leagueSeason, homeFilter, awayFilter) {
  const scope = normalize(leagueSeason);
  if (!scope) return { status: "MISSING_LEAGUE", teams: [] };
  const scoped = rows.filter(row => normalize(row?.["Lig/Sezon"]) === scope);
  const names = new Set();
  for (const row of scoped) {
    if (row?.["Ev Sahibi"]) names.add(String(row["Ev Sahibi"]).trim());
    if (row?.["Deplasman"]) names.add(String(row["Deplasman"]).trim());
  }
  const filters = [homeFilter, awayFilter].map(value => String(value ?? "").trim()).filter(Boolean);
  if (!filters.length) return { status: "NO_TEAM_FILTER", teams: [] };
  const resolved = new Set();
  for (const filter of filters) {
    const key = normalize(filter);
    const matches = [...names].filter(name => normalize(name).includes(key));
    if (matches.length !== 1) {
      return { status: matches.length ? "AMBIGUOUS_TEAM" : "TEAM_NOT_FOUND", teams: [], filter };
    }
    resolved.add(matches[0]);
  }
  return { status: "OK", teams: [...resolved] };
}
