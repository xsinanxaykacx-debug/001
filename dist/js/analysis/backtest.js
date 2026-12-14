import { cols, gruplar } from "./groups.js";

const parseOdds = value => {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) && number > 1 ? number : null;
};

function parseMonth(value) {
  const raw = String(value ?? "").trim();
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?/);
  if (match) return `${match[1]}-${String(Number(match[2])).padStart(2, "0")}`;
  match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  return match ? `${match[3]}-${String(Number(match[2])).padStart(2, "0")}` : "";
}

function parseDateOrder(value, fallbackIndex) {
  const raw = String(value ?? "").trim();
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (match) return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  return Number.MAX_SAFE_INTEGER - 100000 + fallbackIndex;
}

function resolveSelection(market, outcome) {
  const key = typeof market === "string" ? market : market?.key || market?.marketKey;
  if (!key || !Object.prototype.hasOwnProperty.call(cols, key)) {
    throw new TypeError(`Geçersiz market anahtarı: ${String(key ?? "")}`);
  }
  const group = gruplar.find(item => item.keys.includes(key));
  if (!group) throw new TypeError(`Market grubu bulunamadı: ${key}`);
  const index = group.keys.indexOf(key);
  const expected = outcome ?? group.outcomes[index];
  if (!group.outcomes.includes(expected)) {
    throw new TypeError(`'${key}' için geçersiz sonuç: ${String(expected ?? "")}`);
  }
  return { key, group, expected, oddsColumn: cols[key] };
}

/**
 * Sabit 1 birim bahis simülasyonu.
 * market: groups.js içindeki oran anahtarı (örn. "MS1", "A25Ust", "IYMS11").
 * outcome: aynı marketin gerçekleşme etiketi (örn. "1", "Üst", "1/X").
 * ROI yüzde olarak; Kelly 0..1 arası tam Kelly payı; maxDrawdown bahis birimi cinsindendir.
 */
export function backtest(rows, market, outcome) {
  if (!Array.isArray(rows)) throw new TypeError("Backtest satırları dizi olmalıdır.");
  const selection = resolveSelection(market, outcome);
  const betsList = [];

  rows.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const odds = parseOdds(row[selection.oddsColumn]);
    if (odds === null) return;
    const actual = selection.group.getOutcome(row);
    if (!actual) return;
    const date = String(row["Tarih"] ?? "").trim();
    betsList.push({
      index,
      date,
      month: parseMonth(date),
      order: parseDateOrder(date, index),
      odds,
      won: actual === selection.expected
    });
  });

  let chronological = true;
  for (let index = 1; index < betsList.length; index++) {
    if (betsList[index - 1].order > betsList[index].order) { chronological = false; break; }
  }
  if (!chronological) betsList.sort((a, b) => a.order - b.order || a.index - b.index);
  const bets = betsList.length;
  const wins = betsList.reduce((count, bet) => count + (bet.won ? 1 : 0), 0);
  const profit = betsList.reduce((sum, bet) => sum + (bet.won ? bet.odds - 1 : -1), 0);
  const roi = bets ? profit / bets * 100 : 0;
  const winRate = bets ? wins / bets : 0;
  const kelly = bets
    ? betsList.reduce((sum, bet) => {
        const netOdds = bet.odds - 1;
        const fraction = (winRate * netOdds - (1 - winRate)) / netOdds;
        return sum + Math.max(0, Math.min(1, fraction));
      }, 0) / bets
    : 0;

  let balance = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const bet of betsList) {
    balance += bet.won ? bet.odds - 1 : -1;
    if (balance > peak) peak = balance;
    maxDrawdown = Math.max(maxDrawdown, peak - balance);
  }

  const monthMap = new Map();
  for (const bet of betsList) {
    if (!bet.month) continue;
    if (!monthMap.has(bet.month)) monthMap.set(bet.month, { month: bet.month, bets: 0, wins: 0, profit: 0, roi: 0 });
    const month = monthMap.get(bet.month);
    month.bets++;
    if (bet.won) month.wins++;
    month.profit += bet.won ? bet.odds - 1 : -1;
  }
  const monthly = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  for (const month of monthly) month.roi = month.bets ? month.profit / month.bets * 100 : 0;

  return { bets, wins, roi, kelly, maxDrawdown, monthly, profit };
}

/** Leakage-free chronological evaluation on successive out-of-sample windows. */
export function forwardWindowBacktest(rows, market, outcome, options = {}) {
  if (!Array.isArray(rows)) throw new TypeError("Backtest satırları dizi olmalıdır.");
  const initialTrainSize = Math.max(1, Math.floor(Number(options.initialTrainSize ?? 100)));
  const testWindowSize = Math.max(1, Math.floor(Number(options.testWindowSize ?? 50)));
  if (!Number.isFinite(initialTrainSize) || !Number.isFinite(testWindowSize)) throw new TypeError("İleri test pencere boyutları geçerli sayılar olmalıdır.");
  const chronological = rows.map((row, index) => ({ row, index, order: parseDateOrder(row?.["Tarih"], index) })).sort((a,b)=>a.order-b.order||a.index-b.index);
  const folds=[],outOfSampleRows=[];
  for(let start=initialTrainSize;start<chronological.length;start+=testWindowSize){
    const testRows=chronological.slice(start,Math.min(chronological.length,start+testWindowSize)).map(item=>item.row);
    outOfSampleRows.push(...testRows);
    const result=backtest(testRows,market,outcome);
    folds.push({fold:folds.length+1,trainCount:start,testCount:testRows.length,testStart:String(testRows[0]?.["Tarih"]??""),testEnd:String(testRows[testRows.length-1]?.["Tarih"]??""),...result});
  }
  const aggregate=backtest(outOfSampleRows,market,outcome);
  return {initialTrainSize,testWindowSize,folds,...aggregate};
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function renderMonthlyRoiChart(container, monthly) {
  container.replaceChildren();
  if (!monthly.length) {
    const empty = document.createElement("div");
    empty.className = "analysis-empty";
    empty.textContent = "Seçilen market için tarihli ve geçerli oran verisi bulunamadı.";
    container.appendChild(empty);
    return;
  }

  const width = 760, height = 230, left = 54, right = 18, top = 18, bottom = 42;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const values = monthly.map(item => item.roi);
  const minValue = Math.min(0, ...values), maxValue = Math.max(0, ...values);
  const span = Math.max(1, maxValue - minValue);
  const yMin = minValue - span * 0.12, yMax = maxValue + span * 0.12;
  const x = index => monthly.length === 1 ? left + plotWidth / 2 : left + index / (monthly.length - 1) * plotWidth;
  const y = value => top + (yMax - value) / (yMax - yMin) * plotHeight;
  const svg = svgElement("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Aylık yatırım getirisi çizgi grafiği", class: "backtest-chart" });

  for (let tick = 0; tick <= 4; tick++) {
    const value = yMin + (yMax - yMin) * tick / 4;
    const line = svgElement("line", { x1: left, x2: width - right, y1: y(value), y2: y(value), class: "backtest-gridline" });
    svg.appendChild(line);
    const label = svgElement("text", { x: left - 8, y: y(value) + 4, "text-anchor": "end", class: "backtest-axis-label" });
    label.textContent = `%${value.toFixed(1).replace(".", ",")}`;
    svg.appendChild(label);
  }

  const zero = svgElement("line", { x1: left, x2: width - right, y1: y(0), y2: y(0), class: "backtest-zero-line" });
  svg.appendChild(zero);
  const points = monthly.map((item, index) => `${x(index)},${y(item.roi)}`).join(" ");
  svg.appendChild(svgElement("polyline", { points, class: "backtest-line" }));

  monthly.forEach((item, index) => {
    const circle = svgElement("circle", { cx: x(index), cy: y(item.roi), r: 4, class: "backtest-point" });
    const title = svgElement("title");
    title.textContent = `${item.month}: ROI %${item.roi.toFixed(2).replace(".", ",")} · ${item.bets} bahis`;
    circle.appendChild(title);
    svg.appendChild(circle);
    if (monthly.length <= 18 || index === 0 || index === monthly.length - 1 || index % Math.ceil(monthly.length / 12) === 0) {
      const label = svgElement("text", { x: x(index), y: height - 14, "text-anchor": "middle", class: "backtest-axis-label" });
      label.textContent = item.month;
      svg.appendChild(label);
    }
  });
  container.appendChild(svg);
}

function formatNumber(value, digits = 1) {
  return Number(value).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function renderBacktest(container, rows) {
  if (!container) return;
  container.replaceChildren();
  const selections = gruplar.flatMap(group => group.keys.map((key, index) => ({
    key,
    group,
    outcome: group.outcomes[index],
    label: `${group.title} · ${group.outcomes[index]}`
  })));
  const chronologicalRows = (Array.isArray(rows) ? rows : []).map((row, index) => ({ row, index, order: parseDateOrder(row?.["Tarih"], index) }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(item => item.row);
  const results = selections.map(selection => ({ ...selection, result: backtest(chronologicalRows, selection.key, selection.outcome) }));

  const summary = document.createElement("div");
  summary.className = "backtest-summary";
  const totalBets = results.reduce((sum, item) => sum + item.result.bets, 0);
  const totalWins = results.reduce((sum, item) => sum + item.result.wins, 0);
  summary.textContent = `${selections.length} market sonucu · ${totalBets.toLocaleString("tr-TR")} market bahsi · ${totalWins.toLocaleString("tr-TR")} kazanç`;
  container.appendChild(summary);

  const tableWrap = document.createElement("div");
  tableWrap.className = "backtest-table-wrap";
  const table = document.createElement("table");
  table.className = "backtest-table";
  const thead = document.createElement("thead");
  const header = document.createElement("tr");
  ["Market / Seçim", "Bahis", "Kazanç", "ROI", "Kelly", "Maks. DD"].forEach(label => {
    const th = document.createElement("th"); th.textContent = label; header.appendChild(th);
  });
  thead.appendChild(header); table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const item of results) {
    const tr = document.createElement("tr");
    const values = [item.label, item.result.bets, item.result.wins, `%${formatNumber(item.result.roi, 2)}`, `%${formatNumber(item.result.kelly * 100, 2)}`, `${formatNumber(item.result.maxDrawdown, 2)} birim`];
    values.forEach((value, index) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      if (index === 0) td.className = "backtest-market-cell";
      if (index === 3 && item.result.bets > 0) td.className = item.result.roi > 0 ? "backtest-positive" : item.result.roi < 0 ? "backtest-negative" : "";
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  tableWrap.appendChild(table);
  container.appendChild(tableWrap);

  const chartHead = document.createElement("div");
  chartHead.className = "backtest-chart-head";
  const chartLabel = document.createElement("label");
  chartLabel.htmlFor = "backtestSelection";
  chartLabel.textContent = "Aylık ROI grafiği";
  const select = document.createElement("select");
  select.id = "backtestSelection";
  select.setAttribute("aria-label", "Aylık ROI grafiği market seçimi");
  for (const item of results) {
    const option = document.createElement("option");
    option.value = item.key;
    option.textContent = item.label;
    select.appendChild(option);
  }
  chartHead.append(chartLabel, select);
  container.appendChild(chartHead);
  const chartHost = document.createElement("div");
  chartHost.className = "backtest-chart-host";
  container.appendChild(chartHost);
  const drawSelected = () => {
    const selected = results.find(item => item.key === select.value);
    renderMonthlyRoiChart(chartHost, selected?.result.monthly || []);
  };
  select.addEventListener("change", drawSelected);
  drawSelected();

  const note = document.createElement("p");
  note.className = "analysis-detail-note backtest-note";
  note.textContent = "Sabit bahis 1 birimdir. ROI = net kâr / bahis sayısı. Kelly, aynı örneklemdeki kazanma oranı ve her bahsin decimal oranıyla hesaplanan ortalama tam Kelly payıdır; negatif değerler 0 kabul edilir. Maksimum drawdown, kronolojik net bakiye zirvesinden en büyük düşüştür. Komisyon, limit ve oran kayması dahil değildir; geçmiş sonuç gelecek performansı garanti etmez.";
  container.appendChild(note);
}
