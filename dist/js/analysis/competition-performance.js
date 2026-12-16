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
  if (!Number.isSafeInteger(home) || !Number.isSafeInteger(away)) return null;
  return { home, away, total: home + away };
}

function summarize(rows, minimumSampleSize) {
  const valid = [];
  for (const row of rows) {
    const score = parseScore(satirSkorunuAl(row, "ms"));
    if (score) valid.push({ row, score });
  }
  const count = valid.length;
  const thresholds = [1.5, 2.5, 3.5];
  const markets = {};
  for (const threshold of thresholds) {
    const under = valid.filter(item => item.score.total < threshold).length;
    const over = count - under;
    const key = String(threshold).replace(".", "_");
    markets[key] = {
      under: { count: under, total: count, percent: count ? under / count * 100 : null },
      over: { count: over, total: count, percent: count ? over / count * 100 : null }
    };
  }
  const bttsYes = valid.filter(item => item.score.home > 0 && item.score.away > 0).length;
  const homeGoals = valid.reduce((sum, item) => sum + item.score.home, 0);
  const awayGoals = valid.reduce((sum, item) => sum + item.score.away, 0);
  return {
    matchCount: rows.length,
    validScoreCount: count,
    invalidOrMissingScoreCount: rows.length - count,
    sampleStatus: count >= minimumSampleSize ? "SUFFICIENT" : "LOW_SAMPLE",
    minimumSampleSize,
    markets,
    btts: {
      yes: { count: bttsYes, total: count, percent: count ? bttsYes / count * 100 : null },
      no: { count: count - bttsYes, total: count, percent: count ? (count - bttsYes) / count * 100 : null }
    },
    averageGoals: count ? (homeGoals + awayGoals) / count : null,
    averageHomeGoals: count ? homeGoals / count : null,
    averageAwayGoals: count ? awayGoals / count : null
  };
}

export function calculateCompetitionPerformance({
  rows = [],
  leagueSeason,
  homeTeam,
  awayTeam,
  minimumSampleSize = 5
} = {}) {
  if (!Array.isArray(rows)) throw new TypeError("rows must be an array");
  const scope = normalize(leagueSeason);
  const home = normalize(homeTeam);
  const away = normalize(awayTeam);
  if (!scope || !home || !away) {
    return { status: "MISSING_CONTEXT", leagueSeason: leagueSeason ?? null, segments: {} };
  }
  const scoped = rows.filter(row => normalize(row?.["Lig/Sezon"]) === scope);
  const homeAtHome = scoped.filter(row => normalize(row?.["Ev Sahibi"]) === home);
  const awayAway = scoped.filter(row => normalize(row?.["Deplasman"]) === away);
  const headToHead = scoped.filter(row => {
    const rowHome = normalize(row?.["Ev Sahibi"]);
    const rowAway = normalize(row?.["Deplasman"]);
    return (rowHome === home && rowAway === away) || (rowHome === away && rowAway === home);
  });
  return {
    status: "OK",
    leagueSeason,
    segments: {
      leagueSeason: summarize(scoped, minimumSampleSize),
      homeAtHome: summarize(homeAtHome, minimumSampleSize),
      awayAway: summarize(awayAway, minimumSampleSize),
      headToHead: summarize(headToHead, minimumSampleSize)
    }
  };
}

export { parseScore as parsePerformanceScore };
