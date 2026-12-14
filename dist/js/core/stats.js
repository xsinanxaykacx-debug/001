// EXOR ortak istatistik yardımcıları — Faz 1
export function wilsonLower(hitsOrItem, count) {
  const hits = Number(typeof hitsOrItem === "object" && hitsOrItem !== null ? hitsOrItem.hits : hitsOrItem);
  const total = Number(typeof hitsOrItem === "object" && hitsOrItem !== null ? hitsOrItem.count : count);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(hits) || hits < 0 || hits > total) return 0;
  const z = 1.96;
  const p = hits / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) / total) + (z2 / (4 * total * total)));
  return Math.max(0, ((center - margin) / denominator) * 100);
}

export function wilsonInterval(hits, total) {
  const k = Number(hits);
  const n = Number(total);
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k) || k < 0 || k > n) return null;
  const z = 1.96;
  const p = k / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) / n) + (z2 / (4 * n * n))) / denominator;
  return [Math.max(0, center - margin) * 100, Math.min(1, center + margin) * 100];
}

export function customRound(value) {
  if (value === null || value === "" || !Number.isFinite(Number(value))) return null;
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

export const wilsonAltSiniri = wilsonLower;
export const wilsonAraligi = wilsonInterval;
