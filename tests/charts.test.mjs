import test from "node:test";
import assert from "node:assert/strict";
class FakeNode {
  constructor(tag) { this.tagName = tag; this.children = []; this.attributes = {}; this.className = ""; this.textContent = ""; }
  appendChild(node) { this.children.push(node); return node; }
  append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
}
globalThis.document = { createElement: tag => new FakeNode(tag), createElementNS: (_namespace, tag) => new FakeNode(tag) };
globalThis.window = {};
const { renderHeatmap, renderLineChart, renderHistogram, buildOddsHistogram, buildScoreMatrix } = await import("../dist/js/ui/charts.js");
const { cols } = await import("../dist/js/analysis/groups.js");
const classOf = node => node.className || node.attributes.class || "";
const collect = (node, predicate, result = []) => {
  if (predicate(node)) result.push(node);
  for (const child of node.children || []) collect(child, predicate, result);
  return result;
};

test("skor matrisi ev/deplasman gollerini doğru hücrelerde sayar", () => {
  const parse = value => {
    const match = /^(\d+)-(\d+)$/.exec(String(value || ""));
    return match ? [Number(match[1]), Number(match[2])] : null;
  };
  const matrix = buildScoreMatrix([{ Skor: "2-1" }, { Skor: "2-1" }, { Skor: "0-0" }, { Skor: "4-3" }, { Skor: "5-0" }, { Skor: "-" }], parse);
  assert.equal(matrix[2][1], 2);
  assert.equal(matrix[0][0], 1);
  assert.equal(matrix[4][3], 1);
  assert.equal(matrix.flat().reduce((sum, value) => sum + value, 0), 4);
});

test("skor matrisi archive-native Ms Skor headerını okur", () => {
 const parse = value => {
  const match = /^(\\d+)-(\\d+)$/.exec(String(value || ""));
  return match ? [Number(match[1]), Number(match[2])] : null;
 };
 const matrix = buildScoreMatrix([{"Ms Skor":"2-1"},{"Ms Skor":"0-0"}],parse);
 assert.equal(matrix[2][1],1);
 assert.equal(matrix[0][0],1);
});
test("skor matrisi boş ve geçersiz skorları güvenle atlar", () => {
  const parse = value => value === "1-0" ? [1, 0] : null;
  assert.deepEqual(buildScoreMatrix([{ Skor: "x" }, {}], parse), Array.from({ length: 5 }, () => Array(5).fill(0)));
  assert.equal(buildScoreMatrix([{ Skor: "1-0" }], null).flat().reduce((sum, value) => sum + value, 0), 0);
});

test("oran histogramı tüm market sütunlarını kapsar", () => {
  assert.equal(Object.keys(cols).length, 49);
  const rows = [
    { [cols.MS1]: "1.20", [cols.MSX]: "1.50", [cols.MS2]: "2.00", [cols.KGVar]: "3.00", [cols.TGA6]: "12.00" },
    { [cols.MS1]: "1.49", [cols.MSX]: "2,49", [cols.MS2]: "2.50", [cols.KGVar]: "5.99", [cols.TGA6]: "999.00" }
  ];
  const bins = buildOddsHistogram(rows);
  assert.deepEqual(bins.map(bin => bin.count), [2, 1, 2, 1, 1, 1, 0, 2]);
  assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 10);
});

test("eksik ve geçersiz oranlar histograma eklenmez", () => {
  const bins = buildOddsHistogram([{ [cols.MS1]: "", [cols.MSX]: "-", [cols.MS2]: "1,00", [cols.KGVar]: "abc", [cols.KGYok]: "1000" }]);
  assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 0);
});

test("boş arşiv tüm histogram aralıklarını sıfır döndürür", () => {
  const bins = buildOddsHistogram([]);
  assert.equal(bins.length, 8);
  assert.ok(bins.every(bin => bin.count === 0));
});

test("skor matrisi ısı haritası 25 hücre ve desen göstergeleri üretir", () => {
  const host = new FakeNode("div");
  const matrix = Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, col) => row + col));
  renderHeatmap(host, matrix);
  assert.equal(collect(host, node => classOf(node).includes("chart-heat-cell")).length, 25);
  assert.equal(collect(host, node => classOf(node) === "chart-cell-mark").length, 25);
  assert.ok(collect(host, node => classOf(node).includes("heat-level-4")).length > 0);
});

test("aylık gol çizgi grafiği çoklu seri ve farklı işaretçiler üretir", () => {
  const host = new FakeNode("div");
  renderLineChart(host, [
    { label: "Toplam", values: [{ x: "2026-01", y: 2.1 }, { x: "2026-02", y: 2.6 }] },
    { label: "Ev", values: [{ x: "2026-01", y: 1.2 }, { x: "2026-02", y: 1.5 }] },
    { label: "Deplasman", values: [{ x: "2026-01", y: .9 }, { x: "2026-02", y: 1.1 }] }
  ]);
  assert.equal(collect(host, node => classOf(node).startsWith("chart-series-line")).length, 3);
  assert.equal(collect(host, node => classOf(node).includes("chart-series-marker")).length, 6);
});

test("histogram SVG desen tanımları ve tüm aralık sütunlarını üretir", () => {
  const host = new FakeNode("div");
  renderHistogram(host, buildOddsHistogram([{ [cols.MS1]: "1.80", [cols.MSX]: "2.40", [cols.MS2]: "4.20" }]));
  assert.equal(collect(host, node => classOf(node).includes("chart-histogram-bar")).length, 8);
  assert.equal(collect(host, node => node.tagName === "pattern").length, 3);
});
