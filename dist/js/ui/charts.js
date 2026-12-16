import { cols as MARKET_COLUMNS } from "../analysis/groups.js";
import { satirSkorunuAl } from "../core/score.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const makeSvg = (width, height, label, className) => {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.setAttribute("class", className);
  return svg;
};
const svgNode = (name, attributes = {}) => {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};
const appendText = (svg, x, y, value, className, anchor = "middle") => {
  const text = svgNode("text", { x, y, class: className, "text-anchor": anchor });
  text.textContent = String(value);
  svg.appendChild(text);
  return text;
};
const fmt = value => Number(value).toLocaleString("tr-TR", { maximumFractionDigits: 1 });

export function buildScoreMatrix(rows, parseScore) {
  const matrix = Array.from({ length: 5 }, () => Array(5).fill(0));
  if (typeof parseScore !== "function") return matrix;
  for (const row of Array.isArray(rows) ? rows : []) {
    const score = parseScore(satirSkorunuAl(row, "ms"));
    if (!Array.isArray(score) || score.length < 2) continue;
    const home = Number(score[0]), away = Number(score[1]);
    if (Number.isInteger(home) && Number.isInteger(away) && home >= 0 && home < 5 && away >= 0 && away < 5) matrix[home][away]++;
  }
  return matrix;
}

export function renderHeatmap(container, matrix) {
  if (!container) return;
  container.replaceChildren();
  if (!Array.isArray(matrix) || !matrix.length || !matrix.some(row => Array.isArray(row) && row.some(value => Number(value) > 0))) {
    const empty = document.createElement("div");
    empty.className = "analysis-empty";
    empty.textContent = "Isı haritası için geçerli skor verisi yok.";
    container.appendChild(empty);
    return;
  }
  const values = matrix.map(row => Array.isArray(row) ? row : []);
  const max = Math.max(1, ...values.flat().map(value => Number(value) || 0));
  const table = document.createElement("table");
  table.className = "score-matrix chart-heatmap";
  table.setAttribute("aria-label", "Ev sahibi ve deplasman skorlarının sıklık ısı haritası");
  const head = document.createElement("thead");
  const header = document.createElement("tr");
  ["Ev\\Dep", ...values.map((_, index) => String(index))].forEach(label => {
    const th = document.createElement("th"); th.scope = "col"; th.textContent = label; header.appendChild(th);
  });
  head.appendChild(header); table.appendChild(head);
  const body = document.createElement("tbody");
  values.forEach((row, home) => {
    const tr = document.createElement("tr");
    const rowHead = document.createElement("th"); rowHead.scope = "row"; rowHead.textContent = String(home); tr.appendChild(rowHead);
    row.forEach((raw, away) => {
      const count = Math.max(0, Number(raw) || 0);
      const level = count === 0 ? 0 : Math.min(4, Math.ceil(count / max * 4));
      const td = document.createElement("td");
      td.className = `chart-heat-cell heat-level-${level}`;
      td.setAttribute("aria-label", `Ev sahibi ${home}, deplasman ${away}: ${count} maç`);
      const value = document.createElement("span"); value.className = "chart-cell-value"; value.textContent = fmt(count);
      const mark = document.createElement("span"); mark.className = "chart-cell-mark"; mark.setAttribute("aria-hidden", "true");
      mark.textContent = ["", "·", "▨", "◆", "●"][level];
      td.append(value, mark); tr.appendChild(td);
    });
    body.appendChild(tr);
  });
  table.appendChild(body); container.appendChild(table);
  const legend = document.createElement("div"); legend.className = "chart-legend";
  ["Az", "Orta", "Yüksek", "En yüksek"].forEach((label, index) => {
    const item = document.createElement("span"); item.className = `chart-legend-item heat-level-${index + 1}`;
    const mark = document.createElement("b"); mark.setAttribute("aria-hidden", "true"); mark.textContent = ["·", "▨", "◆", "●"][index];
    const text = document.createElement("span"); text.textContent = label; item.append(mark, text); legend.appendChild(item);
  });
  container.appendChild(legend);
}

export function renderLineChart(container, series) {
  if (!container) return;
  container.replaceChildren();
  const normalized = (Array.isArray(series) ? series : []).map(item => ({
    label: String(item?.label ?? "Seri"),
    values: (Array.isArray(item?.values) ? item.values : []).filter(point => Number.isFinite(Number(point?.y)) && point?.x !== undefined)
  })).filter(item => item.values.length);
  if (!normalized.length) {
    const empty = document.createElement("div"); empty.className = "analysis-empty";
    empty.textContent = "Çizgi grafik için yeterli aylık veri yok."; container.appendChild(empty); return;
  }
  const width = 760, height = 250, left = 58, right = 20, top = 18, bottom = 48;
  const all = normalized.flatMap(item => item.values);
  const min = Math.min(0, ...all.map(point => Number(point.y)));
  const max = Math.max(1, ...all.map(point => Number(point.y)));
  const span = Math.max(1, max - min), yMin = min - span * .08, yMax = max + span * .12;
  const labels = Array.from(new Set(all.map(point => String(point.x)))).sort((a, b) => a.localeCompare(b));
  const x = index => labels.length === 1 ? left + (width - left - right) / 2 : left + index / (labels.length - 1) * (width - left - right);
  const y = value => top + (yMax - value) / (yMax - yMin) * (height - top - bottom);
  const svg = makeSvg(width, height, "Aylık gol trendi çizgi grafiği", "exor-chart-svg exor-line-chart");
  for (let tick = 0; tick <= 4; tick++) {
    const value = yMin + (yMax - yMin) * tick / 4;
    svg.appendChild(svgNode("line", { x1: left, x2: width - right, y1: y(value), y2: y(value), class: "chart-gridline" }));
    appendText(svg, left - 8, y(value) + 4, fmt(value), "chart-axis-label", "end");
  }
  const dash = ["", "7 4", "2 4"];
  normalized.forEach((item, seriesIndex) => {
    const points = item.values.map(point => `${x(labels.indexOf(String(point.x)))},${y(Number(point.y))}`).join(" ");
    svg.appendChild(svgNode("polyline", { points, class: `chart-series-line chart-series-${seriesIndex % 3}`, "stroke-dasharray": dash[seriesIndex % 3] }));
    item.values.forEach(point => {
      const cx = x(labels.indexOf(String(point.x))), cy = y(Number(point.y));
      let marker;
      if (seriesIndex % 3 === 1) marker = svgNode("rect", { x: cx - 4, y: cy - 4, width: 8, height: 8, class: `chart-series-marker chart-series-${seriesIndex % 3}` });
      else if (seriesIndex % 3 === 2) marker = svgNode("path", { d: `M ${cx} ${cy - 5} L ${cx + 5} ${cy + 4} L ${cx - 5} ${cy + 4} Z`, class: `chart-series-marker chart-series-${seriesIndex % 3}` });
      else marker = svgNode("circle", { cx, cy, r: 4, class: `chart-series-marker chart-series-${seriesIndex % 3}` });
      const title = svgNode("title"); title.textContent = `${item.label} · ${point.x}: ${fmt(point.y)} gol`; marker.appendChild(title); svg.appendChild(marker);
    });
  });
  labels.forEach((label, index) => {
    if (labels.length <= 18 || index === 0 || index === labels.length - 1 || index % Math.ceil(labels.length / 12) === 0) appendText(svg, x(index), height - 15, label, "chart-axis-label");
  });
  container.appendChild(svg);
  const legend = document.createElement("div"); legend.className = "chart-legend";
  normalized.forEach((item, index) => {
    const entry = document.createElement("span"); entry.className = `chart-legend-item chart-legend-series-${index % 3}`;
    const marker = document.createElement("b"); marker.setAttribute("aria-hidden", "true"); marker.textContent = ["●", "■", "▲"][index % 3];
    const text = document.createElement("span"); text.textContent = item.label; entry.append(marker, text); legend.appendChild(entry);
  });
  container.appendChild(legend);
}

export function renderHistogram(container, bins) {
  if (!container) return;
  container.replaceChildren();
  const values = (Array.isArray(bins) ? bins : []).map(bin => ({ label: String(bin?.label ?? ""), count: Math.max(0, Number(bin?.count) || 0) }));
  if (!values.length || !values.some(bin => bin.count > 0)) {
    const empty = document.createElement("div"); empty.className = "analysis-empty";
    empty.textContent = "Histogram için geçerli oran verisi bulunamadı."; container.appendChild(empty); return;
  }
  const width = 760, height = 250, left = 58, right = 18, top = 18, bottom = 48;
  const max = Math.max(1, ...values.map(bin => bin.count));
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const slot = plotWidth / values.length, barWidth = slot * .64;
  const svg = makeSvg(width, height, "Oran dağılımı histogramı", "exor-chart-svg exor-histogram");
  const defs = svgNode("defs");
  [["exorHistogramPatternA", "4 3"], ["exorHistogramPatternB", "1 3"], ["exorHistogramPatternC", "7 2 1 2"]].forEach(([id, dash]) => {
    const pattern = svgNode("pattern", { id, width: 10, height: 10, patternUnits: "userSpaceOnUse" });
    pattern.appendChild(svgNode("rect", { width: 10, height: 10, fill: "var(--primary-soft)" }));
    pattern.appendChild(svgNode("path", { d: "M0 0 L0 10 M5 0 L5 10", stroke: "var(--primary)", "stroke-width": 2, "stroke-dasharray": dash }));
    defs.appendChild(pattern);
  });
  svg.appendChild(defs);
  for (let tick = 0; tick <= 4; tick++) {
    const count = max * tick / 4, yy = top + plotHeight - count / max * plotHeight;
    svg.appendChild(svgNode("line", { x1: left, x2: width - right, y1: yy, y2: yy, class: "chart-gridline" }));
    appendText(svg, left - 8, yy + 4, fmt(count), "chart-axis-label", "end");
  }
  values.forEach((bin, index) => {
    const barHeight = bin.count / max * plotHeight, xx = left + index * slot + (slot - barWidth) / 2, yy = top + plotHeight - barHeight;
    const rect = svgNode("rect", { x: xx, y: yy, width: barWidth, height: Math.max(0, barHeight), rx: 3, class: `chart-histogram-bar histogram-pattern-${index % 4}` });
    const title = svgNode("title"); title.textContent = `${bin.label}: ${fmt(bin.count)} oran`; rect.appendChild(title); svg.appendChild(rect);
    appendText(svg, xx + barWidth / 2, Math.max(top + 12, yy - 6), fmt(bin.count), "chart-bar-value");
    appendText(svg, xx + barWidth / 2, height - 15, bin.label, "chart-axis-label");
  });
  container.appendChild(svg);
}

export function buildOddsHistogram(rows, columns = Object.values(MARKET_COLUMNS)) {
  const edges = [1, 1.5, 2, 2.5, 3, 4, 6, 10, Infinity];
  const bins = edges.slice(0, -1).map((edge, index) => ({
    label: Number.isFinite(edges[index + 1]) ? `${edge.toLocaleString("tr-TR")}-${edges[index + 1].toLocaleString("tr-TR")}` : `${edge.toLocaleString("tr-TR")}+`,
    min: edge, max: edges[index + 1], count: 0
  }));
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const column of columns) {
      const raw = String(row?.[column] ?? "").trim().replace(",", ".");
      if (!raw) continue;
      const odd = Number(raw);
      if (!Number.isFinite(odd) || odd <= 1 || odd >= 1000) continue;
      const bin = bins.find(item => odd >= item.min && odd < item.max);
      if (bin) bin.count++;
    }
  }
  return bins.map(({ label, count }) => ({ label, count }));
}
