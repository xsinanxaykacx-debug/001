const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value));

function probability(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return clamp(number > 1 ? number / 100 : number, 0, 1);
}

/**
 * Reliability score (0-100):
 * - 50% sample-size score: 100 * (1 - e^(-n / 150))
 * - 30% hit-rate / variance score: 70% normalized hit rate + 30% inverse
 *   Bernoulli variance (variance is expected in [0, 0.25]).
 * - 20% market-proximity score: 100 * (1 - |hitRate - 1/odds| / 0.5).
 *
 * winRate accepts either 0..1 or 0..100. Invalid odds receive 0 for the
 * market-proximity component rather than silently assuming a fair price.
 */
export function calculateReliability(sampleSize, winRate, odds, variance) {
  const n = Number(sampleSize);
  const rate = probability(winRate);
  const price = Number(odds);
  const spread = variance === null || variance === undefined || variance === "" ? NaN : Number(variance);

  const sampleScore = Number.isFinite(n) && n > 0
    ? 100 * (1 - Math.exp(-n / 150))
    : 0;

  const varianceScore = Number.isFinite(spread)
    ? 100 * (1 - clamp(spread, 0, 0.25) / 0.25)
    : 0;
  const hitRateScore = rate === null ? 0 : rate * 100;
  const performanceScore = hitRateScore * 0.7 + varianceScore * 0.3;

  const marketProbability = Number.isFinite(price) && price > 1 ? 1 / price : null;
  const marketClosenessScore = rate !== null && marketProbability !== null
    ? 100 * (1 - clamp(Math.abs(rate - marketProbability) / 0.5, 0, 1))
    : 0;

  const score = sampleScore * 0.5
    + performanceScore * 0.3
    + marketClosenessScore * 0.2;

  return Math.round(clamp(score));
}

export function reliabilityLevel(score) {
  const value = Number(score);
  if (!Number.isFinite(value)) return { label: "Düşük Güven", tone: "low" };
  if (value >= 80) return { label: "Yüksek Güven", tone: "high" };
  if (value >= 50) return { label: "Orta Güven", tone: "medium" };
  return { label: "Düşük Güven", tone: "low" };
}
