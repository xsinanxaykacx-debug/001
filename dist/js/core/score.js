// EXOR ortak skor yardımcıları — Faz 1
export function trLower(value) {
  return value ? value.toLocaleLowerCase("tr-TR") : "";
}

export function skorParcala(value) {
  const match = String(value ?? "").trim().match(/^(\d+)\s*[-–—:]\s*(\d+)$/);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

export function skorNormalize(value) {
  const match = String(value ?? "").trim().match(/^(\d+)\s*[-–—:]\s*(\d+)$/);
  return match ? `${Number(match[1])}-${Number(match[2])}` : trLower(value).replace(/\s+/g, "");
}

export function skorSonucKodu(value, awayScore) {
  const score = Array.isArray(value) ? value : arguments.length > 1 ? [Number(value), Number(awayScore)] : skorParcala(value);
  if (!score || score.length < 2 || !Number.isFinite(Number(score[0])) || !Number.isFinite(Number(score[1]))) return "";
  const home = Number(score[0]);
  const away = Number(score[1]);
  return home > away ? "1" : home === away ? "X" : "2";
}

export function skorGolBilgisi(value) {
  const score = skorParcala(value);
  if (!score) return null;
  const [home, away] = score;
  const total = home + away;
  let tga = "6+";
  if (total <= 1) tga = "0-1";
  else if (total <= 3) tga = "2-3";
  else if (total <= 5) tga = "4-5";
  return {
    ev: home,
    dep: away,
    toplam: total,
    au25: total <= 2 ? "Alt" : "Ust",
    kg: home > 0 && away > 0 ? "Var" : "Yok",
    tga
  };
}

export function gecerliGolSkoruMu(home, away) {
  return Number.isInteger(home) && Number.isInteger(away) && home >= 0 && away >= 0 && home <= 15 && away <= 15;
}
