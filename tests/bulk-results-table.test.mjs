import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body><div id='host'></div></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const {
  buildBulkResultRow,
  buildBulkResultsExportRows,
  renderBulkResultsTable
} = await import("../dist/js/ui/render-bulk-results.js");

const cohort = { matchLevel: 1, selectedCount: 1, cohortMatchCount: 80, count: 80 };
const archiveRows = [
  ["İY · İlk Yarı Sonucu", "1", 47], ["İY · İlk Yarı Sonucu", "X", 30], ["İY · İlk Yarı Sonucu", "2", 23],
  ["İY 0,5 Alt / Üst", "Alt", 36], ["İY 0,5 Alt / Üst", "Üst", 64],
  ["2,5 Alt / Üst", "Alt", 51], ["2,5 Alt / Üst", "Üst", 49],
  ["KG · Karşılıklı Gol", "Var", 54], ["KG · Karşılıklı Gol", "Yok", 46],
  ["MS · Maç Sonucu", "1", 46], ["MS · Maç Sonucu", "X", 28], ["MS · Maç Sonucu", "2", 26]
].map(([market, choice, percent]) => ({ market, choice, percent, ...cohort }));

const sampleGroup = {
  match: {
    date: "01.01.2029", time: "18:00", league: "TR Süper Lig",
    home: "GS", away: "FB"
  },
  failed: false,
  recommendations: archiveRows.filter(item =>
    (item.market === "İY · İlk Yarı Sonucu" && item.choice === "1") ||
    (item.market === "İY 0,5 Alt / Üst" && item.choice === "Üst") ||
    (item.market === "2,5 Alt / Üst" && item.choice === "Alt") ||
    (item.market === "KG · Karşılıklı Gol" && item.choice === "Var") ||
    (item.market === "MS · Maç Sonucu" && item.choice === "1")
  ),
  allRecommendations: archiveRows,
  aiPrediction: {
    probabilities: [0.48, 0.32, 0.20],
    markets: {
      iy: { choices: ["1", "X", "2"], probabilities: [0.50, 0.30, 0.20] },
      iy05: { choices: ["Alt", "Üst"], probabilities: [0.40, 0.60] },
      au25: { choices: ["Alt", "Üst"], probabilities: [0.52, 0.48] },
      kg: { choices: ["Var", "Yok"], probabilities: [0.58, 0.42] },
      ms: { choices: ["1", "X", "2"], probabilities: [0.48, 0.32, 0.20] }
    }
  }
};

test("bulk matrix exposes all 12 outcomes and calculates each equal-weight average", () => {
  const row = buildBulkResultRow(sampleGroup);
  assert.deepEqual(row.match, {
    date: "01.01.2029", time: "18:00", league: "TR Süper Lig", home: "GS", away: "FB"
  });
  assert.deepEqual(row.archive, [
    "1 · %47,0", "X · %30,0", "2 · %23,0",
    "Alt · %36,0", "Üst · %64,0",
    "Alt · %51,0", "Üst · %49,0",
    "Var · %54,0", "Yok · %46,0",
    "1 · %46,0", "X · %28,0", "2 · %26,0"
  ]);
  assert.deepEqual(row.ai, [
    "1 · %50,0", "X · %30,0", "2 · %20,0",
    "Alt · %40,0", "Üst · %60,0",
    "Alt · %52,0", "Üst · %48,0",
    "Var · %58,0", "Yok · %42,0",
    "1 · %48,0", "X · %32,0", "2 · %20,0"
  ]);
  assert.deepEqual(row.average, [
    "1 · %48,5", "X · %30,0", "2 · %21,5",
    "Alt · %38,0", "Üst · %62,0",
    "Alt · %51,5", "Üst · %48,5",
    "Var · %56,0", "Yok · %44,0",
    "1 · %47,0", "X · %30,0", "2 · %23,0"
  ]);
});

test("bulk matrix renders five match columns and three color-coded 12-outcome groups", () => {
  const host = document.getElementById("host");
  renderBulkResultsTable(host, [sampleGroup]);
  const table = host.querySelector("table.bulk-results-table");
  assert.ok(table);
  assert.equal(table.querySelectorAll("tbody tr").length, 1);
  assert.equal(table.querySelector("tbody tr").cells.length, 41);
  assert.equal(table.querySelector(".bulk-results-analysis.bulk-results-group-head").colSpan, 12);
  assert.equal(table.querySelector(".bulk-results-ai.bulk-results-group-head").textContent, "EXOR AI");
  assert.equal(table.querySelector(".bulk-results-average.bulk-results-group-head").colSpan, 12);
  assert.match(host.textContent, /geçmiş eşleşmelerin gerçekleşme yüzdesini/);
});

test("Excel export follows the same 41-column matrix and grouped headers", () => {
  const result = buildBulkResultsExportRows([sampleGroup]);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].length, 41);
  assert.equal(result.rows[1].length, 41);
  assert.equal(result.rows[2].length, 41);
  assert.equal(result.rows[0][5], "ANALİZ");
  assert.equal(result.rows[0][17], "EXOR AI");
  assert.equal(result.rows[0][29], "ORTALAMA");
  assert.equal(result.merges.length, 8);
});

test("bulk results CSS uses blue archive, orange AI and green average", async () => {
  const css = await readFile(new URL("../dist/css/bulletin.css", import.meta.url), "utf8");
  assert.match(css, /bulk-results-analysis\.bulk-results-group-head\{background:#2563EB\}/);
  assert.match(css, /bulk-results-ai\.bulk-results-group-head\{background:#F97316\}/);
  assert.match(css, /bulk-results-average\.bulk-results-group-head\{background:#16A34A\}/);
});
