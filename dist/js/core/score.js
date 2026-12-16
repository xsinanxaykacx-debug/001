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


// CSV arşivlerinde kullanılan skor/lig başlıklarının geriye uyumlu okuyucusu.
function normalizeArchiveFieldName(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[ı]/g, "i").replace(/[^a-z0-9]/g, "");
}

export function satirDegeriniAl(row, aliases) {
  if (!row || !Array.isArray(aliases)) return "";
  for (const alias of aliases) {
    const value = row[alias];
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  const wanted = new Set(aliases.map(normalizeArchiveFieldName));
  const prototype = Object.getPrototypeOf(row);
  const keys = row.__exorCompact && prototype
    ? Object.getOwnPropertyNames(prototype)
    : Object.keys(row);
  for (const key of keys) {
    if (wanted.has(normalizeArchiveFieldName(key))) {
      const value = row[key];
      if (value !== undefined && value !== null && String(value).trim() !== "") return value;
    }
  }
  return "";
}

export function satirSkorunuAl(row, period = "ms") {
  const aliases = period === "iy"
    ? ["1y Skor", "İY Skor", "Iy Skor", "1. Yarı Skor", "Ilk Yari Skor", "HT Skor"]
    : ["Ms Skor", "MS Skor", "Maç Sonucu Skor", "Skor", "FT Skor"];
  return satirDegeriniAl(row, aliases);
}
