import { futbolBaslikMi } from "../data/csv-parser.js";
import { skorParcala, gecerliGolSkoruMu, skorSonucKodu } from "../core/score.js";

let SCORE_COLUMN = "Ms Skor";
const DEFAULT_MARKET = "Maç Sonucu | 1";
const collator = new Intl.Collator("tr-TR", { numeric: true, sensitivity: "base" });
let archiveColumns = [];
let oddsColumns = [];
let marketOrdinals = new Map();
const getRustApiBase = () => (typeof window !== "undefined" && window.EXOR_CONFIG?.rustApi) || "http://127.0.0.1:8001";
async function rustGet(path) {
  const response = await fetch(getRustApiBase() + path, { cache: "no-store" });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error || ("Rust API HTTP " + response.status));
  return payload;
}
let frequencyRows = [];
let selectedMarket = "";
let selectedOdds = "";
let selectedSampleCount = 0;

function quoteIdentifier(value) {
  return '"' + String(value).replace(/"/g, '""') + '"';
}

function normalizeOddsValue(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const number = Number(raw.replace(",", "."));
  return Number.isFinite(number) && number > 0 ? number.toFixed(2) : raw;
}

function numericOdds(value) {
  const number = Number(normalizeOddsValue(value));
  return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
}

function validScore(value) {
  const parts = skorParcala(value);
  return parts && gecerliGolSkoruMu(parts[0], parts[1]) ? parts : null;
}

function scoreValue(row, column = SCORE_COLUMN) {
  const direct = row?.[column];
  if (validScore(direct)) return direct;
  for (const alias of ["Skor", "Ms Skor", "MS Skor", "Maç Skoru"]) {
    if (alias === column) continue;
    const value = row?.[alias];
    if (validScore(value)) return value;
  }
  return direct ?? "";
}

export function buildOddsFrequencyRows(groupedRows) {
  const byOdds = new Map();
  for (const row of groupedRows || []) {
    const odds = normalizeOddsValue(row.odds);
    if (!odds) continue;
    let item = byOdds.get(odds);
    if (!item) {
      item = { odds, total: 0, scored: 0, ms1: 0, msx: 0, ms2: 0 };
      byOdds.set(odds, item);
    }
    const count = Math.max(0, Number(row.matches) || 0);
    item.total += count;
    const parts = validScore(row.score);
    if (!parts) continue;
    item.scored += count;
    const result = skorSonucKodu(parts);
    if (result === "1") item.ms1 += count;
    else if (result === "X") item.msx += count;
    else if (result === "2") item.ms2 += count;
  }
  return [...byOdds.values()].sort((a, b) => numericOdds(a.odds) - numericOdds(b.odds) || collator.compare(a.odds, b.odds));
}

function normalizeMarketText(value) {
  return String(value || '').toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ğ/g, 'g')
    .replace(/ç/g, 'c').replace(/ö/g, 'o');
}

function isCorrectScoreMarket(column) {
  const separator = String(column || '').indexOf(' | ');
  if (separator < 1) return false;
  const market = normalizeMarketText(String(column).slice(0, separator));
  return /dogru skor|exact score|correct score|mac skoru/.test(market);
}

export function settleSelectedMarket(column, score) {
  const parts = Array.isArray(score) ? score : validScore(score);
  if (!parts) return null;
  const separator = String(column || '').indexOf(' | ');
  if (separator < 1) return null;
  const market = normalizeMarketText(String(column).slice(0, separator));
  const selection = normalizeMarketText(String(column).slice(separator + 3).trim());
  const [home, away] = parts;
  const total = home + away;

  if (market.includes('mac sonucu') && ['1', 'x', '2'].includes(selection)) {
    const actual = skorSonucKodu(parts);
    return { market: 'Maç Sonucu', selection: selection.toUpperCase(), won: actual === selection.toUpperCase(), pushed: false, opposite: 'Diğer sonuçlar' };
  }

  const lineMatch = market.match(/(\d+(?:[.,]\d+)?)/);
  const isOverUnder = lineMatch && (
    market.includes('au') || market.includes('alt') || market.includes('ust') ||
    market.includes('over') || market.includes('under') || market.includes('toplam gol')
  );
  if (isOverUnder && ['alt', 'ust', 'under', 'over'].includes(selection)) {
    const line = Number(lineMatch[1].replace(',', '.'));
    if (!Number.isFinite(line)) return null;
    const isUnder = selection === 'alt' || selection === 'under';
    const pushed = total === line;
    const actualUnder = total < line;
    return {
      market: String(column).slice(0, separator),
      selection: isUnder ? 'Alt' : 'Üst',
      won: !pushed && (isUnder ? actualUnder : !actualUnder),
      pushed,
      opposite: isUnder ? 'Üst' : 'Alt'
    };
  }

  if ((market.includes('karsilikli gol') || /^kg(?:\s|$)/.test(market)) && ['var', 'yok'].includes(selection)) {
    const bothScored = home > 0 && away > 0;
    const isYes = selection === 'var';
    return {
      market: String(column).slice(0, separator),
      selection: isYes ? 'Var' : 'Yok',
      won: isYes ? bothScored : !bothScored,
      pushed: false,
      opposite: isYes ? 'Yok' : 'Var'
    };
  }
  return null;
}

export function buildSelectedMarketResult(rows, column, scoreColumn = SCORE_COLUMN) {
  const result = { supported: false, wins: 0, losses: 0, pushes: 0, scored: 0, settled: 0, percentage: 0, fairOdds: null };

  if (isCorrectScoreMarket(column)) {
    const separator = String(column).indexOf(' | ');
    const selection = String(column).slice(separator + 3).trim();
    const target = validScore(selection);
    if (!target) return result;
    for (const row of rows || []) {
      const parts = validScore(scoreValue(row, scoreColumn));
      if (!parts) continue;
      result.scored++;
      if (parts[0] === target[0] && parts[1] === target[1]) result.wins++;
      else result.losses++;
    }
    result.supported = true;
    result.market = 'Maç Skoru';
    result.selection = target[0] + '-' + target[1];
    result.opposite = 'Diğer skorlar';
    result.settled = result.scored;
    result.percentage = result.scored ? result.wins / result.scored * 100 : 0;
    result.fairOdds = result.wins ? result.scored / result.wins : null;
    return result;
  }

  for (const row of rows || []) {
    const parts = validScore(scoreValue(row, scoreColumn));
    if (!parts) continue;
    result.scored++;
    const settlement = settleSelectedMarket(column, parts);
    if (!settlement) continue;
    result.supported = true;
    result.market = settlement.market;
    result.selection = settlement.selection;
    result.opposite = settlement.opposite;
    if (settlement.pushed) result.pushes++;
    else if (settlement.won) result.wins++;
    else result.losses++;
  }
  result.settled = result.wins + result.losses;
  result.percentage = result.settled ? result.wins / result.settled * 100 : 0;
  result.fairOdds = result.wins ? result.settled / result.wins : null;
  return result;
}


function buildMarketOutcomeBreakdown(rows, column, availableColumns = []) {
  const separator = String(column || "").indexOf(" | ");
  if (separator < 1) return { supported: false, reason: "Market adı çözümlenemedi." };
  const marketName = String(column).slice(0, separator).trim();
  const normalized = normalizeMarketText(marketName);
  const isHalf = /(^|[^a-z])(iy|ilk yari|first half|ht)([^a-z]|$)/.test(normalized) || normalized.startsWith("iy ");
  const scoreColumn = isHalf && availableColumns.includes("İY Skor") ? "İY Skor" : SCORE_COLUMN;
  const marketGroup = groupOddsColumns(oddsColumns).find(group => group.name === marketName);
  const marketOutcomes = (marketGroup?.outcomes || []).map(item => normalizeMarketText(item.outcome));
  const has1x2Outcomes = ["1", "x", "2"].every(value => marketOutcomes.includes(value));
  const hasVarYokOutcomes = ["var", "yok"].every(value => marketOutcomes.includes(value));
  const hasAltUstOutcomes = ["alt", "ust"].every(value => marketOutcomes.includes(value));
  const isHalfMatch = /iy\/ms|ilk yari\/mac sonucu|first half.*full time/.test(normalized);
  const isTotalGoals = /(^|[^a-z])tg([^a-z]|$)|toplam gol|total goals|total goal/.test(normalized);
  const isBothTeams = /karsilikli gol|(^|[^a-z])kg([^a-z]|$)/.test(normalized) || hasVarYokOutcomes;
  const isDoubleChance = /cifte sans|double chance/.test(normalized);
  const isMatchResult = /mac sonucu|match result/.test(normalized) || /^ms(?:\s|$)/.test(normalized) || (isHalf && /sonuc|1x2/.test(normalized)) || has1x2Outcomes;
  const isOverUnder = /alt.?ust|over.?under|\bau\b/.test(normalized) || (hasAltUstOutcomes && /\d/.test(normalized));
  const isCorrectScore = isCorrectScoreMarket(column);
  let labels = [];
  let classify = null;

  if (isHalfMatch && availableColumns.includes("İY Skor")) {
    labels = ["1/1", "1/X", "1/2", "X/1", "X/X", "X/2", "2/1", "2/X", "2/2"];
    classify = row => {
      const ht = validScore(row["İY Skor"]), ft = validScore(scoreValue(row, SCORE_COLUMN));
      if (!ht || !ft) return null;
      return skorSonucKodu(ht) + "/" + skorSonucKodu(ft);
    };
  } else if (isTotalGoals) {
    labels = ["0–1 gol", "2–3 gol", "4–5 gol", "6+ gol"];
    classify = row => {
      const score = validScore(scoreValue(row, scoreColumn));
      if (!score) return null;
      const total = score[0] + score[1];
      return total <= 1 ? labels[0] : total <= 3 ? labels[1] : total <= 5 ? labels[2] : labels[3];
    };
  } else if (isBothTeams) {
    labels = ["Var", "Yok"];
    classify = row => {
      const score = validScore(scoreValue(row, scoreColumn));
      return score ? (score[0] > 0 && score[1] > 0 ? "Var" : "Yok") : null;
    };
  } else if (isDoubleChance) {
    labels = ["1", "X", "2"];
    classify = row => {
      const score = validScore(scoreValue(row, scoreColumn));
      return score ? skorSonucKodu(score) : null;
    };
  } else if (isMatchResult) {
    labels = ["1", "X", "2"];
    classify = row => {
      const score = validScore(scoreValue(row, scoreColumn));
      return score ? skorSonucKodu(score) : null;
    };
  } else if (isOverUnder) {
    const lineMatch = normalized.match(/(\d+(?:[.,]\d+)?)/);
    const line = lineMatch ? Number(lineMatch[1].replace(",", ".")) : NaN;
    if (Number.isFinite(line)) {
      labels = ["Alt", "Üst"];
      classify = row => {
        const score = validScore(scoreValue(row, scoreColumn));
        if (!score) return null;
        const total = score[0] + score[1];
        return total < line ? "Alt" : total > line ? "Üst" : "İade";
      };
      if (rows.some(row => {
        const score = validScore(scoreValue(row, scoreColumn));
        return score && score[0] + score[1] === line;
      })) labels.push("İade");
    }
  } else if (isCorrectScore) {
    const counts = new Map();
    for (const row of rows || []) {
      const score = validScore(scoreValue(row, scoreColumn));
      if (score) {
        const label = score[0] + "-" + score[1];
        counts.set(label, (counts.get(label) || 0) + 1);
      }
    }
    const selectedParts = validScore(String(column).slice(separator + 3).trim());
    const selectedLabel = selectedParts ? selectedParts[0] + "-" + selectedParts[1] : "";
    const ranked = [...counts.entries()].sort((a,b) => b[1]-a[1] || collator.compare(a[0],b[0])).map(item => item[0]);
    labels = [...new Set([selectedLabel, ...ranked.filter(label => label !== selectedLabel)])].filter(Boolean).slice(0,8);
    labels.push("Diğer skorlar");
    classify = row => {
      const score = validScore(scoreValue(row, scoreColumn));
      if (!score) return null;
      const label = score[0] + "-" + score[1];
      return labels.includes(label) ? label : "Diğer skorlar";
    };
  }

  if (!classify) {
    return {
      supported: false,
      market: marketName,
      scoreColumn,
      reason: availableColumns.includes("İY Skor") || !isHalf
        ? "Bu marketin gerçekleşen sonucunu hesaplayacak kaynak veri kolonu arşivde bulunamadı."
        : "İlk yarı marketi için arşivde İY Skor kolonu bulunamadı."
    };
  }

  const counts = new Map(labels.map(label => [label, 0]));
  let scored = 0;
  let excluded = 0;
  for (const row of rows || []) {
    const label = classify(row);
    if (label == null) {
      excluded++;
      continue;
    }
    scored++;
    if (!counts.has(label)) counts.set(label, 0);
    counts.set(label, counts.get(label) + 1);
  }
  const items = [...counts.entries()].map(([label, count]) => ({
    label, count, percentage: scored ? count / scored * 100 : 0
  }));
  return { supported: true, market: marketName, scoreColumn, scored, excluded, items };
}

function renderMarketOutcomeBreakdown(breakdown) {
  if (!breakdown?.supported) {
    return '<section class="market-outcome-block unavailable"><div class="result-heading"><strong>Seçilen marketin sonuç dağılımı</strong><span>Kaynak veriye bağlı</span></div><p>' +
      escapeHtml(breakdown?.reason || "Bu market için sonuç dağılımı hesaplanamadı.") + '</p></section>';
  }
  const items = breakdown.items.map(item =>
    '<div class="market-outcome-item"><div class="market-outcome-label"><span>' + escapeHtml(item.label) +
    '</span><strong>' + formatNumber(item.count) +
    '</strong></div><div class="market-outcome-track"><span style="width:' + item.percentage + '%"></span></div>' +
    '<div class="market-outcome-percent">%' + item.percentage.toFixed(1).replace(".", ",") + '</div></div>'
  ).join("");
  return '<section class="market-outcome-block"><div class="result-heading"><strong>Seçilen marketin sonuç dağılımı</strong><span>' +
    escapeHtml(breakdown.scoreColumn) + ' · ' + formatNumber(breakdown.scored) + ' geçerli sonuç</span></div>' +
    '<div class="market-outcome-grid">' + items + '</div></section>';
}

export function buildSampleAnalysis(rows, columns, scoreColumn = SCORE_COLUMN) {
  const result = { total: (rows || []).length, scored: 0, ms1: 0, msx: 0, ms2: 0, markets: new Map() };
  for (const column of columns || []) result.markets.set(column, new Map());
  for (const row of rows || []) {
    const parts = validScore(scoreValue(row, scoreColumn));
    if (parts) {
      result.scored++;
      const outcome = skorSonucKodu(parts);
      if (outcome === "1") result.ms1++;
      else if (outcome === "X") result.msx++;
      else if (outcome === "2") result.ms2++;
    }
    for (const column of columns || []) {
      const odds = normalizeOddsValue(row[column]);
      if (!odds || numericOdds(odds) <= 1 || !Number.isFinite(numericOdds(odds))) continue;
      const counts = result.markets.get(column);
      counts.set(odds, (counts.get(odds) || 0) + 1);
    }
  }
  return result;
}

const BASKETBALL_MARKET_PATTERN = /basketbol|basket|periyot|çeyrek|quarter|period|daha çok sayı|sayı olacak/iu;

const NON_MARKET_NAMES = new Set([
  "yeni", "ülke", "lig", "ev kırmızı kart", "deplasman kırmızı kart"
]);

export function isOddsMarketColumn(column) {
  const value = String(column || "");
  const separator = value.indexOf(" | ");
  if (separator < 1 || BASKETBALL_MARKET_PATTERN.test(value) || !futbolBaslikMi(value)) return false;
  const market = value.slice(0, separator).trim();
  const normalized = market.toLocaleLowerCase("tr-TR");
  if (/^(kod(?:\.|\/)|mbs(?:\/|$))/i.test(market)) return false;
  if (NON_MARKET_NAMES.has(normalized)) return false;
  return true;
}

export function groupOddsColumns(columns) {
  const groups = new Map();
  for (const column of columns || []) {
    if (!isOddsMarketColumn(column)) continue;
    const separator = column.indexOf(" | ");
    const market = column.slice(0, separator).trim();
    const outcome = column.slice(separator + 3).trim();
    if (!market || !outcome) continue;
    if (!groups.has(market)) groups.set(market, []);
    groups.get(market).push({ column, outcome });
  }
  return [...groups.entries()].map(([name, outcomes]) => ({ name, outcomes }));
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("tr-TR");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function setStatus(message, isError = false) {
  const status = document.getElementById("archiveStatus");
  const connection = document.getElementById("connectionState");
  if (status) {
    status.textContent = message;
    status.classList.toggle("error", isError);
  }
  if (connection) connection.textContent = isError ? "Rust arşiv bağlantısı kurulamadı" : "Rust motoruna bağlı";
}

async function queryFrequency(column) {
  const ordinal = marketOrdinals.get(column);
  if (!Number.isInteger(ordinal)) throw new Error("Seçilen market Rust arşivinde bulunamadı.");
  return buildOddsFrequencyRows(await rustGet("/api/oran-kesif/frequency?ordinal=" + ordinal));
}

export function renderOddsList() {
  const body = document.getElementById("oddsList");
  const search = String(document.getElementById("oddsSearch")?.value || "").trim().replace(",", ".").toLocaleLowerCase("tr-TR");
  if (!body) return;
  const visible = frequencyRows.filter(item => !search || item.odds.toLocaleLowerCase("tr-TR").includes(search));
  if (!visible.length) {
    body.innerHTML = '<tr><td colspan="3" class="empty-cell">Bu aramayla eşleşen oran yok.</td></tr>';
  } else {
    body.innerHTML = visible.map(item => {
      const active = item.odds === selectedOdds ? " selected" : "";
      return '<tr class="odds-row' + active + '" data-odds="' + escapeHtml(item.odds) + '">' +
        '<td>' + escapeHtml(item.odds) + '</td><td>' + formatNumber(item.total) + '</td><td>' + formatNumber(item.scored) + '</td></tr>';
    }).join("");
  }
  setText("valueCount", formatNumber(visible.length) + " / " + formatNumber(frequencyRows.length));
  setText("listFoot", "Ondalık oranlar standart olarak nokta ile gösterilir; virgül/nokta biçimleri aynı oran altında birleştirilir.");
}

function renderSelection(analysis, selectedResult, marketBreakdown) {
  const scored = analysis.scored;
  const percentages = {
    ms1: scored ? analysis.ms1 / scored * 100 : 0,
    msx: scored ? analysis.msx / scored * 100 : 0,
    ms2: scored ? analysis.ms2 / scored * 100 : 0
  };
  const total = analysis.total;
  const exactScoreMarket = isCorrectScoreMarket(selectedMarket);
  const panel = document.getElementById("selectionPanel");
  if (!panel) return;
  panel.innerHTML =
    '<div class="selection-head"><div><div class="selection-title">' + escapeHtml(selectedMarket) + '</div>' +
    '<div class="selection-odds">' + escapeHtml(selectedOdds) + '</div><div class="selection-subtitle">Seçilen standart oran değeri</div></div>' +
    '<div class="sample-badge">' + formatNumber(total) + ' eşleşen maç</div></div>' +
    (selectedResult?.supported ? (
      '<div class="selected-market-result"><div class="selected-market-top"><div><span class="selected-market-kicker">SEÇİLEN MARKETİN GERÇEKLEŞME ORANI</span><div class="selected-market-value">%' + selectedResult.percentage.toFixed(1).replace('.', ',') + '</div><div class="selected-market-caption">' + escapeHtml(selectedResult.market) + ' · ' + escapeHtml(selectedResult.selection) + ' · ' + escapeHtml(selectedOdds) + '</div></div><div class="selected-market-wins"><strong>' + formatNumber(selectedResult.wins) + ' / ' + formatNumber(selectedResult.settled) + '</strong><span>Kazanan / sonuçlanan maç</span></div></div>' +
      '<div class="selected-market-bar"><span class="selected-market-win" style="width:' + selectedResult.percentage + '%"></span><span class="selected-market-loss" style="width:' + (100 - selectedResult.percentage) + '%"></span></div>' +
      '<div class="selected-market-legend"><span>' + escapeHtml(selectedResult.selection) + ' <b>%' + selectedResult.percentage.toFixed(1).replace('.', ',') + '</b></span><span>' + escapeHtml(selectedResult.opposite) + ' <b>%' + (100 - selectedResult.percentage).toFixed(1).replace('.', ',') + '</b></span>' +
      (selectedResult.pushes ? '<span>İade <b>' + formatNumber(selectedResult.pushes) + '</b></span>' : '') +
      (selectedResult.fairOdds ? '<span>Geçmiş frekans adil oranı <b>' + selectedResult.fairOdds.toFixed(2) + '</b></span>' : '') +
      '</div></div>'
    ) : '') +
    renderMarketOutcomeBreakdown(marketBreakdown) +
    '<div class="sample-metrics">' +
      '<div class="sample-metric"><span>Toplam maç</span><strong>' + formatNumber(total) + '</strong></div>' +
      '<div class="sample-metric"><span>Geçerli skor</span><strong>' + formatNumber(scored) + '</strong></div>' +
      '<div class="sample-metric"><span>MS 1</span><strong>' + formatNumber(analysis.ms1) + '</strong></div>' +
      '<div class="sample-metric"><span>Skorsuz / geçersiz</span><strong>' + formatNumber(total - scored) + '</strong></div>' +
      (exactScoreMarket ? '<div class="sample-metric"><span>Seçilen skor ' + escapeHtml(selectedResult.selection || '') + '</span><strong>' + formatNumber(selectedResult.wins || 0) + ' · %' + (selectedResult.percentage || 0).toFixed(1).replace(".", ",") + '</strong></div>' : '') +
    '</div>' +
      '<div class="result-block"><div class="result-heading"><strong>Maç sonucu dağılımı</strong><span>Payda: ' + formatNumber(scored) + ' geçerli skor</span></div>' +
      '<div class="result-bar"><span class="home" style="width:' + percentages.ms1 + '%"></span><span class="draw" style="width:' + percentages.msx + '%"></span><span class="away" style="width:' + percentages.ms2 + '%"></span></div>' +
      '<div class="result-legend">' +
        '<div class="legend-item"><i class="legend-dot" style="background:var(--green)"></i>MS 1<strong>' + formatNumber(analysis.ms1) + ' · %' + percentages.ms1.toFixed(1).replace(".", ",") + '</strong></div>' +
        '<div class="legend-item"><i class="legend-dot" style="background:var(--orange)"></i>MS X<strong>' + formatNumber(analysis.msx) + ' · %' + percentages.msx.toFixed(1).replace(".", ",") + '</strong></div>' +
        '<div class="legend-item"><i class="legend-dot" style="background:var(--blue)"></i>MS 2<strong>' + formatNumber(analysis.ms2) + ' · %' + percentages.ms2.toFixed(1).replace(".", ",") + '</strong></div>' +
      '</div></div>';
}

function renderMarketDistributions(analysis) {
  const target = document.getElementById("marketDistributions");
  if (!target) return;
  const groups = groupOddsColumns(oddsColumns);
  const visibleGroups = [];
  for (const group of groups) {
    const outcomes = group.outcomes.map(outcome => {
      const counts = analysis.markets.get(outcome.column) || new Map();
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || numericOdds(a[0]) - numericOdds(b[0])).slice(0, 4);
      if (!top.length) return "";
      const chips = top.map(([odds, count]) => '<span class="odds-chip"><b>' + escapeHtml(odds) + '</b><em>' + formatNumber(count) + '</em></span>').join("");
      return '<div class="outcome-row"><span class="outcome-label" title="' + escapeHtml(outcome.column) + '">' + escapeHtml(outcome.outcome) + '</span><div class="outcome-values">' + chips + '</div></div>';
    }).filter(Boolean);
    if (outcomes.length) visibleGroups.push('<article class="market-card"><h3>' + escapeHtml(group.name) + '</h3>' + outcomes.join("") + '</article>');
  }
  setText("marketGroupCount", formatNumber(visibleGroups.length) + " market");
  target.innerHTML = visibleGroups.length ? visibleGroups.join("") : '<div class="empty-cell">Bu maç kümesinde diğer marketler için geçerli oran verisi bulunamadı.</div>';
}

export async function selectOdds(odds) {
  selectedOdds = String(odds || "").trim();
  if (!selectedOdds) return;
  renderOddsList();
  const ordinal = marketOrdinals.get(selectedMarket);
  if (!Number.isInteger(ordinal)) return setStatus("Seçilen marketin Rust ordinal değeri bulunamadı.", true);
  setStatus("Rust motorunda eşleşen maçlar ve marketler analiz ediliyor…");
  try {
    const payload = await rustGet("/api/oran-kesif/sample?ordinal=" + ordinal + "&odds=" + encodeURIComponent(selectedOdds));
    const rows = (payload.matches || []).map(match => {
      const row = { [SCORE_COLUMN]: match.score, "İY Skor": match.ht_score };
      for (const item of match.odds || []) row[item.market] = String(item.value);
      return row;
    });
    selectedSampleCount = Number(payload.total) || rows.length;
    const analysis = buildSampleAnalysis(rows, oddsColumns);
    const selectedResult = buildSelectedMarketResult(rows, selectedMarket);
    const marketBreakdown = buildMarketOutcomeBreakdown(rows, selectedMarket, archiveColumns);
    renderSelection(analysis, selectedResult, marketBreakdown);
    renderMarketDistributions(analysis);
    setStatus(formatNumber(selectedSampleCount) + " maç Rust motorunda analiz edildi.");
  } catch (error) {
    setStatus("Rust oran sorgusu başarısız: " + (error?.message || error), true);
  }
}

export async function loadMarket(column) {
  selectedMarket = column;
  selectedOdds = "";
  const name = document.getElementById("selectedMarketName");
  if (name) name.textContent = column;
  setText("distinctCount", "—");
  setText("valueCount", "—");
  const panel = document.getElementById("selectionPanel");
  if (panel) panel.innerHTML = '<div class="empty-selection"><div class="empty-icon">↗</div><h2>Oran seçimi bekleniyor</h2><p>Soldaki listeden bir oran seç. Rust motoru bu oranı taşıyan maçları ve diğer marketleri hesaplayacak.</p></div>';
  const distributions = document.getElementById("marketDistributions");
  if (distributions) distributions.innerHTML = '<div class="empty-cell">Bir oran seçildiğinde aynı maç kümesinin diğer marketleri burada listelenir.</div>';
  setStatus("Rust motorunda benzersiz oran değerleri hesaplanıyor…");
  try {
    frequencyRows = await queryFrequency(column);
    setText("distinctCount", formatNumber(frequencyRows.length));
    const search = document.getElementById("oddsSearch");
    if (search) search.value = "";
    renderOddsList();
    setStatus(formatNumber(frequencyRows.length) + " farklı oran değeri Rust motorundan alındı.");
  } catch (error) {
    setStatus("Market sorgusu başarısız: " + (error?.message || error), true);
    const list = document.getElementById("oddsList");
    if (list) list.innerHTML = '<tr><td colspan="3" class="empty-cell">' + escapeHtml(error?.message || String(error)) + '</td></tr>';
  }
}

export async function initialize() {
  try {
    setStatus("Rust API ve arşiv bağlantısı kontrol ediliyor…");
    const results = await Promise.all([rustGet("/api/health"), rustGet("/api/archive/meta"), rustGet("/api/markets"), rustGet("/api/source-columns")]);
    const health = results[0], meta = results[1], markets = results[2], sourceColumns = results[3];
    if (health.status !== "ok") throw new Error("Rust API hazır değil.");
    archiveColumns = (sourceColumns || []).map(item => item.name);
    SCORE_COLUMN = archiveColumns.includes("Ms Skor")
      ? "Ms Skor"
      : archiveColumns.includes("Skor")
        ? "Skor"
        : "";
    if (!SCORE_COLUMN) {
      throw new Error("Rust arşivinde maç sonucu için Ms Skor veya Skor kolonu bulunamadı.");
    }
    const usableMarkets = (markets || []).filter(item => item.searchable && isOddsMarketColumn(item.name));
    marketOrdinals = new Map(usableMarkets.map(item => [item.name, Number(item.ordinal)]));
    oddsColumns = usableMarkets.map(item => item.name);
    if (!oddsColumns.length) throw new Error("Rust arşivinde analiz edilebilir futbol marketi bulunamadı.");
    setText("archiveMatches", formatNumber(meta.matches));
    setText("marketCount", formatNumber(groupOddsColumns(oddsColumns).length));
    const select = document.getElementById("marketSelect");
    select.innerHTML = oddsColumns.map(column => '<option value="' + escapeHtml(column) + '">' + escapeHtml(column) + '</option>').join("");
    select.disabled = false;
    document.getElementById("oddsSearch").disabled = false;
    selectedMarket = oddsColumns.includes(DEFAULT_MARKET) ? DEFAULT_MARKET : oddsColumns[0];
    select.value = selectedMarket;
    select.addEventListener("change", () => loadMarket(select.value));
    document.getElementById("oddsSearch").addEventListener("input", renderOddsList);
    document.getElementById("oddsList").addEventListener("click", event => {
      const row = event.target.closest("tr[data-odds]");
      if (row) selectOdds(row.dataset.odds);
    });
    setStatus(formatNumber(meta.matches) + " maçlık Rust/SQLite arşivine bağlandı · " + formatNumber(meta.normalized_odds) + " normalize oran kaydı.");
    loadMarket(selectedMarket);
  } catch (error) {
    setStatus(error?.message || String(error), true);
    const list = document.getElementById("oddsList");
    if (list) list.innerHTML = '<tr><td colspan="3" class="empty-cell">' + escapeHtml(error?.message || String(error)) + '</td></tr>';
    const panel = document.getElementById("selectionPanel");
    if (panel) panel.innerHTML = '<div class="empty-selection"><h2>Rust arşiv bağlantısı kurulamadı</h2><p>' + escapeHtml(error?.message || String(error)) + '</p></div>';
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
}
