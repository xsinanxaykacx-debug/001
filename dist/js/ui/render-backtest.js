import { runBacktest } from "../analysis/backtest-engine.js";

const numberFormat = (value, digits = 1) => Number(value || 0).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const percent = (value, digits = 2) => "%" + numberFormat(value, digits);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function renderMetricGrid(container, result) {
  const metrics = [
    ["Test maçları", result.sampleSize.toLocaleString("tr-TR"), "Kronolojik test edilen maç"],
    ["Bahis", result.bets.toLocaleString("tr-TR"), "Tahmin seçilen sonucu işaret ettiğinde"],
    ["İsabet", result.wins.toLocaleString("tr-TR") + " / " + result.losses.toLocaleString("tr-TR"), "Kazanan / kaybeden bahis"],
    ["İsabet oranı", percent(result.winRate), "Yalnızca oynanan bahisler"],
    ["Tahmin doğruluğu", percent(result.predictionAccuracy), result.predictionWins.toLocaleString("tr-TR") + " / " + result.predictions.toLocaleString("tr-TR") + " doğru tahmin"],
    ["ROI", percent(result.roi), numberFormat(result.profit, 2) + " birim net kâr"],
    ["Kelly", percent(result.kelly * 100), "Tam Kelly · bahis sermayesi"],
    ["Maks. drawdown", numberFormat(result.maxDrawdown, 2) + " birim", "Bakiye zirvesinden en büyük düşüş"],
    ["Ortalama oran", numberFormat(result.avgOdds, 2), "Oynanan bahislerin ortalaması"]
  ];
  const grid = element("div", "backtest-metrics-grid");
  for (const [label, value, detail] of metrics) {
    const card = element("div", "backtest-metric");
    card.append(element("span", "backtest-metric-label", label), element("strong", "backtest-metric-value", value), element("small", "backtest-metric-detail", detail));
    if (label === "ROI") card.classList.add(result.roi >= 0 ? "backtest-positive" : "backtest-negative");
    grid.appendChild(card);
  }
  container.appendChild(grid);
}

function renderMonthlyChart(container, monthly) {
  const section = element("section", "backtest-report-section");
  section.appendChild(element("h3", "backtest-section-title", "Aylık ROI trendi"));
  if (!monthly.length) {
    section.appendChild(element("p", "analysis-empty", "Aylık bahis verisi oluşmadı."));
    container.appendChild(section);
    return;
  }
  const width = 900, height = 260, left = 58, right = 20, top = 18, bottom = 48;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const values = monthly.map(item => item.roi);
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  const span = Math.max(1, max - min), low = min - span * 0.12, high = max + span * 0.12;
  const x = index => monthly.length === 1 ? left + plotWidth / 2 : left + index / (monthly.length - 1) * plotWidth;
  const y = value => top + (high - value) / (high - low) * plotHeight;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const attr = (name, value) => svg.setAttribute(name, String(value));
  attr("viewBox", "0 0 " + width + " " + height);
  attr("role", "img");
  attr("aria-label", "Aylık yatırım getirisi çizgi grafiği");
  attr("class", "backtest-chart");
  const add = (tag, attributes, text) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attributes || {})) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    svg.appendChild(node);
    return node;
  };
  for (let tick = 0; tick <= 4; tick++) {
    const value = low + (high - low) * tick / 4;
    add("line", { x1: left, x2: width - right, y1: y(value), y2: y(value), class: "backtest-gridline" });
    add("text", { x: left - 8, y: y(value) + 4, "text-anchor": "end", class: "backtest-axis-label" }, percent(value, 1));
  }
  add("line", { x1: left, x2: width - right, y1: y(0), y2: y(0), class: "backtest-zero-line" });
  add("polyline", { points: monthly.map((item, index) => x(index) + "," + y(item.roi)).join(" "), class: "backtest-line" });
  monthly.forEach((item, index) => {
    const point = add("circle", { cx: x(index), cy: y(item.roi), r: 3.5, class: "backtest-point" });
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = item.month + " · ROI " + percent(item.roi) + " · " + item.bets + " bahis";
    point.appendChild(title);
    if (monthly.length <= 18 || index === 0 || index === monthly.length - 1 || index % Math.ceil(monthly.length / 12) === 0) {
      add("text", { x: x(index), y: height - 14, "text-anchor": "middle", class: "backtest-axis-label" }, item.month);
    }
  });
  section.appendChild(svg);
  container.appendChild(section);
}

function renderLeagueTable(container, leagues) {
  const section = element("section", "backtest-report-section");
  section.appendChild(element("h3", "backtest-section-title", "Lig bazlı performans"));
  const qualified = leagues.filter(item => item.bets >= 20);
  if (!qualified.length) {
    section.appendChild(element("p", "analysis-empty", "En az 20 bahis içeren lig bulunamadı."));
    container.appendChild(section);
    return;
  }
  const best = [...qualified].sort((a, b) => b.roi - a.roi || b.bets - a.bets).slice(0, 10);
  const worst = [...qualified].sort((a, b) => a.roi - b.roi || b.bets - a.bets).slice(0, 10);
  const unique = new Map();
  for (const item of [...best, ...worst]) unique.set(item.league, item);
  const tableWrap = element("div", "backtest-table-wrap");
  const table = element("table", "backtest-table backtest-league-table");
  const thead = element("thead");
  const header = element("tr");
  ["Lig", "Bahis", "İsabet", "İsabet %", "ROI", "Net kâr"].forEach(label => header.appendChild(element("th", "", label)));
  thead.appendChild(header);
  const tbody = element("tbody");
  for (const item of unique.values()) {
    const row = element("tr");
    [item.league, item.bets.toLocaleString("tr-TR"), item.wins.toLocaleString("tr-TR"), percent(item.winRate), percent(item.roi), numberFormat(item.profit, 2)].forEach((value, index) => {
      const cell = element("td", index === 0 ? "backtest-market-cell" : "", value);
      if (index === 4) cell.classList.add(item.roi >= 0 ? "backtest-positive" : "backtest-negative");
      row.appendChild(cell);
    });
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  tableWrap.appendChild(table);
  section.append(tableWrap, element("p", "backtest-table-note", "En iyi ve en düşük ROI'li ilk 10 lig gösterilir. Küçük örneklemlerin etkisini azaltmak için en az 20 bahis şartı uygulanır."));
  container.appendChild(section);
}

export function renderBacktestResults(container, result) {
  if (!container) return;
  container.replaceChildren();
  const summary = element("div", "backtest-result-heading");
  summary.append(element("h3", "backtest-section-title", result.marketLabel), element("p", "backtest-summary", result.sampleSize.toLocaleString("tr-TR") + " maç test edildi · " + result.predictions.toLocaleString("tr-TR") + " tahmin üretildi · " + result.bets.toLocaleString("tr-TR") + " bahis yapıldı"));
  container.appendChild(summary);
  renderMetricGrid(container, result);
  renderMonthlyChart(container, result.monthly);
  renderLeagueTable(container, result.byLeague);

  const ci = result.confidenceInterval;
  const ciText = ci ? "Bahis örneklemi: " + result.bets.toLocaleString("tr-TR") + " · %95 Wilson güven aralığı: " + percent(ci[0], 2) + " – " + percent(ci[1], 2) + " (±" + numberFormat(result.confidenceHalfWidth, 2) + " puan)." : "Bahis oluşmadığı için güven aralığı hesaplanamadı.";
  const warning = element("div", "backtest-warning");
  warning.append(element("strong", "", "İstatistiksel güvenilirlik"), element("p", "", ciText), element("p", "", "Bu aralık yalnızca bahis isabet oranını tanımlar; maçlar arası bağımlılık, lig/sezon kaymaları, oran marjı, komisyon ve oran kayması ayrıca modellenmemiştir."));
  container.appendChild(warning);

  const perf = result.sourcePerformance || {};
  let sourceText = "Veri kaynağı: " + result.source + " · Geçerli örneklem: " + result.eligibleMatches.toLocaleString("tr-TR") + " maç.";
  if (Number.isFinite(perf.csvScanMs) && Number.isFinite(perf.sqliteQueryMs)) sourceText += " CSV tarama: " + numberFormat(perf.csvScanMs, 1) + " ms · SQLite sorgu: " + numberFormat(perf.sqliteQueryMs, 1) + " ms · " + (perf.speedup >= 1 ? "SQLite hızlanma: " : "SQLite/CSV hız oranı: ") + numberFormat(perf.speedup, 2) + "x" + (perf.speedup < 1 ? " (CSV daha hızlı)" : "");
  if (perf.buildMs) sourceText += " · SQLite kurulum: " + numberFormat(perf.buildMs / 1000, 1) + " sn";
  if (perf.fallbackReason) sourceText += " · SQLite geri dönüş nedeni: " + perf.fallbackReason;
  container.appendChild(element("p", "backtest-source-note", sourceText));
  container.appendChild(element("p", "analysis-detail-note backtest-note", "Veri sızıntısı önlemi: Her maç için yalnızca aynı takvim gününden önce tamamlanmış maçlar benzer örnekleme alınır. Aynı gün oynanan maçlar, saatleri farklı olsa bile eğitim kümesine dahil edilmez. Sabit bahis 1 birimdir; kazanç oran − 1, kayıp − 1 birim olarak hesaplanır."));
}

export function initBacktestPanel() {
  const panel = document.getElementById("backtestPanel");
  const button = document.getElementById("runBacktestBtn");
  const clearButton = document.getElementById("clearBacktestBtn");
  const output = document.getElementById("backtestResults");
  const status = document.getElementById("backtestStatus");
  const progress = document.getElementById("backtestProgress");
  if (!panel || !button || !output) return;
  clearButton?.addEventListener("click", () => {
    if (button.disabled) return;
    output.replaceChildren();
    if (progress) {
      progress.hidden = true;
      progress.value = 0;
    }
    if (status) status.textContent = "Backtest sonuçları temizlendi.";
  });
  button.addEventListener("click", async () => {
    const market = document.getElementById("backtestMarket")?.value || "MS1";
    const sampleSize = Number(document.getElementById("backtestSample")?.value || 10000);
    const minOdds = Number(document.getElementById("backtestMinOdds")?.value || 1.5);
    const maxOdds = Number(document.getElementById("backtestMaxOdds")?.value || 10);
    if (!Number.isInteger(sampleSize) || sampleSize < 1000 || sampleSize > 50000) {
      if (status) status.textContent = "Örneklem 1.000–50.000 arasında tam sayı olmalı.";
      return;
    }
    if (!(minOdds > 1) || !(maxOdds >= minOdds)) {
      if (status) status.textContent = "Oran aralığını kontrol edin.";
      return;
    }
    button.disabled = true;
    button.textContent = "Backtest çalışıyor…";
    if (progress) { progress.hidden = false; progress.max = 100; progress.value = 0; }
    if (status) status.textContent = "Arşiv hazırlanıyor…";
    output.replaceChildren();
    try {
      const result = await runBacktest({ market, sampleSize, minOdds, maxOdds, useSQLite: true, onProgress: update => {
        if (progress && update.stage === "backtest") progress.value = update.percent || 0;
        if (status) status.textContent = update.message || "Backtest sürüyor…";
      } });
      renderBacktestResults(output, result);
      if (status) status.textContent = "Tamamlandı · " + result.sampleSize.toLocaleString("tr-TR") + " maç · " + result.bets.toLocaleString("tr-TR") + " bahis.";
      if (progress) progress.value = 100;
    } catch (error) {
      output.replaceChildren(element("div", "backtest-error", error?.message || String(error)));
      if (status) status.textContent = "Backtest tamamlanamadı.";
    } finally {
      button.disabled = false;
      button.textContent = "Backtest Başlat";
    }
  });
}
