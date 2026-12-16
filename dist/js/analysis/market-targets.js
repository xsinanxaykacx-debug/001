const MARKET_TARGETS = Object.freeze({
  ms: Object.freeze({
    id: "ms", title: "Maç Sonucu", scorePeriod: "full",
    classes: Object.freeze(["1", "X", "2"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  iy: Object.freeze({
    id: "iy", title: "İlk Yarı Sonucu", scorePeriod: "half",
    classes: Object.freeze(["1", "X", "2"]), scoreHeaders: Object.freeze(["1y Skor", "İY Skor", "1. Yarı Skor", "HT Skor"])
  }),
  kg: Object.freeze({
    id: "kg", title: "Karşılıklı Gol", scorePeriod: "full",
    classes: Object.freeze(["Var", "Yok"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  iy05: Object.freeze({
    id: "iy05", title: "İlk Yarı 0,5 Alt/Üst", scorePeriod: "half",
    threshold: 0.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["1y Skor", "İY Skor", "1. Yarı Skor", "HT Skor"])
  }),
  au05: Object.freeze({
    id: "au05", title: "Maç 0,5 Alt/Üst", scorePeriod: "full",
    threshold: 0.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  au15: Object.freeze({
    id: "au15", title: "Maç 1,5 Alt/Üst", scorePeriod: "full",
    threshold: 1.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  au25: Object.freeze({
    id: "au25", title: "Maç 2,5 Alt/Üst", scorePeriod: "full",
    threshold: 2.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  au35: Object.freeze({
    id: "au35", title: "Maç 3,5 Alt/Üst", scorePeriod: "full",
    threshold: 3.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  au45: Object.freeze({
    id: "au45", title: "Maç 4,5 Alt/Üst", scorePeriod: "full",
    threshold: 4.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  au55: Object.freeze({
    id: "au55", title: "Maç 5,5 Alt/Üst", scorePeriod: "full",
    threshold: 5.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor", "2Y Skor"])
  }),
  iy15: Object.freeze({
    id: "iy15", title: "İlk Yarı 1,5 Alt/Üst", scorePeriod: "half",
    threshold: 1.5, classes: Object.freeze(["Alt", "Üst"]), scoreHeaders: Object.freeze(["1y Skor", "İY Skor", "1. Yarı Skor", "HT Skor"])
  })
});

function normalizeHeader(input) {
  return String(input ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function readScoreValue(row, aliases) {
  if (!row || typeof row !== "object") return "";
  const headers = new Map(Object.keys(row).map(key => [normalizeHeader(key), key]));
  for (const alias of aliases) {
    const actual = row[alias] !== undefined ? alias : headers.get(normalizeHeader(alias));
    if (actual !== undefined && actual !== null) {
      const value = String(row[actual] ?? "").trim();
      if (value) return value;
    }
  }
  return "";
}

function parseTargetScore(input) {
  const match = String(input ?? "").trim().match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
  if (!match) return null;
  const home = Number(match[1]);
  const away = Number(match[2]);
  if (home >= 15 || away >= 15 || home + away >= 15) return null;
  return { home, away, total: home + away };
}

export function listMarketTargets() {
  return Object.values(MARKET_TARGETS).map(target => ({
    ...target,
    classes: target.classes.slice(),
    scoreHeaders: target.scoreHeaders.slice()
  }));
}

export function getMarketTargetDefinition(marketId) {
  const target = MARKET_TARGETS[String(marketId ?? "").trim().toLowerCase()];
  return target ? {
    ...target,
    classes: target.classes.slice(),
    scoreHeaders: target.scoreHeaders.slice()
  } : null;
}

export function getMarketTarget(row, marketId) {
  const normalizedId = String(marketId ?? "").trim().toLowerCase();
  const definition = MARKET_TARGETS[normalizedId];
  if (!definition) return null;
  const score = parseTargetScore(readScoreValue(row, definition.scoreHeaders));
  if (!score) return null;
  if (normalizedId === "ms" || normalizedId === "iy") {
    return score.home > score.away ? 0 : score.home === score.away ? 1 : 2;
  }
  if (normalizedId === "kg") return score.home > 0 && score.away > 0 ? 0 : 1;
  return score.total > definition.threshold ? 1 : 0;
}
