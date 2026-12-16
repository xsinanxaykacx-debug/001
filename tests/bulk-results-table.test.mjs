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
  ["MS · Maç Sonucu", "1", 46], ["MS · Maç Sonucu", "X", 28], ["MS · Maç Sonucu", "2", 26],
  ["İY · İlk Yarı Sonucu", "1", 47], ["İY · İlk Yarı Sonucu", "X", 30], ["İY · İlk Yarı Sonucu", "2", 23],
  ["KG · Karşılıklı Gol", "Var", 54], ["KG · Karşılıklı Gol", "Yok", 46],
  ["0,5 Alt / Üst", "Alt", 20], ["0,5 Alt / Üst", "Üst", 80],
  ["1,5 Alt / Üst", "Alt", 36], ["1,5 Alt / Üst", "Üst", 64],
  ["2,5 Alt / Üst", "Alt", 51], ["2,5 Alt / Üst", "Üst", 49],
  ["3,5 Alt / Üst", "Alt", 72], ["3,5 Alt / Üst", "Üst", 28]
].map(([market, choice, percent]) => ({ market, choice, percent, ...cohort }));

const sampleGroup = {
  match: {
    date: "01.01.2029", time: "18:00", league: "TR Süper Lig",
    home: "GS", away: "FB"
  },
  failed: false,
  recommendations: archiveRows.filter(item =>
    (item.market === "İY · İlk Yarı Sonucu" && item.choice === "1") ||
    (item.market === "0,5 Alt / Üst" && item.choice === "Üst") ||
    (item.market === "1,5 Alt / Üst" && item.choice === "Üst") ||
    (item.market === "2,5 Alt / Üst" && item.choice === "Alt") ||
    (item.market === "3,5 Alt / Üst" && item.choice === "Alt") ||
    (item.market === "KG · Karşılıklı Gol" && item.choice === "Var") ||
    (item.market === "MS · Maç Sonucu" && item.choice === "1")
  ),
  allRecommendations: archiveRows,
  aiPrediction: {
    probabilities: [0.48, 0.32, 0.20],
    markets: {
      iy: { outcomes: [
        { label: "1", probability: 0.50 },
        { label: "X", probability: 0.30 },
        { label: "2", probability: 0.20 }
      ] },
      kg: { outcomes: [
        { label: "Var", probability: 0.58 },
        { label: "Yok", probability: 0.42 }
      ] },
      au05: { outcomes: [
        { label: "Alt", probability: 0.25 },
        { label: "Üst", probability: 0.75 }
      ] },
      au15: { outcomes: [
        { label: "Alt", probability: 0.40 },
        { label: "Üst", probability: 0.60 }
      ] },
      au25: { outcomes: [
        { label: "Alt", probability: 0.52 },
        { label: "Üst", probability: 0.48 }
      ] },
      au35: { outcomes: [
        { label: "Alt", probability: 0.70 },
        { label: "Üst", probability: 0.30 }
      ] }
    }
  }
};

test("bulk matrix exposes all 16 outcomes and calculates equal-weight averages", () => {
  const row = buildBulkResultRow(sampleGroup);
  assert.deepEqual(row.match, {
    date: "01.01.2029", time: "18:00", league: "TR Süper Lig", home: "GS", away: "FB"
  });
  assert.deepEqual(row.archive, [
    "1 · %46,0", "X · %28,0", "2 · %26,0",
    "1 · %47,0", "X · %30,0", "2 · %23,0",
    "Var · %54,0", "Yok · %46,0",
    "Alt · %20,0", "Üst · %80,0",
    "Alt · %36,0", "Üst · %64,0",
    "Alt · %51,0", "Üst · %49,0",
    "Alt · %72,0", "Üst · %28,0"
  ]);
  assert.deepEqual(row.ai, [
    "1 · %48,0", "X · %32,0", "2 · %20,0",
    "1 · %50,0", "X · %30,0", "2 · %20,0",
    "Var · %58,0", "Yok · %42,0",
    "Alt · %25,0", "Üst · %75,0",
    "Alt · %40,0", "Üst · %60,0",
    "Alt · %52,0", "Üst · %48,0",
    "Alt · %70,0", "Üst · %30,0"
  ]);
  assert.deepEqual(row.average, [
    "1 · %47,0", "X · %30,0", "2 · %23,0",
    "1 · %48,5", "X · %30,0", "2 · %21,5",
    "Var · %56,0", "Yok · %44,0",
    "Alt · %22,5", "Üst · %77,5",
    "Alt · %38,0", "Üst · %62,0",
    "Alt · %51,5", "Üst · %48,5",
    "Alt · %71,0", "Üst · %29,0"
  ]);
  assert.equal(row.ranked.length, 16);
  assert.equal(row.ranked[0].averagePercent, 77.5);
  assert.ok(row.ranked.every((item, index, all) =>
    index === 0 || all[index - 1].averagePercent >= item.averagePercent
  ));
});

test("bulk matrix renders five match columns and three 16-outcome groups", () => {
  const host = document.getElementById("host");
  renderBulkResultsTable(host, [sampleGroup]);
  const table = host.querySelector("table.bulk-results-table");
  assert.ok(table);
  assert.equal(table.querySelectorAll("tbody tr").length, 1);
  assert.equal(table.querySelector("tbody tr").cells.length, 53);
  assert.equal(table.querySelector(".bulk-results-analysis.bulk-results-group-head").colSpan, 16);
  assert.equal(table.querySelector(".bulk-results-ai.bulk-results-group-head").textContent, "EXOR AI");
  assert.equal(table.querySelector(".bulk-results-average.bulk-results-group-head").colSpan, 16);
  assert.match(host.textContent, /geçmiş eşleşmelerin gerçekleşme yüzdesini/);
});

test("Excel export follows the same 53-column matrix and grouped headers", () => {
  const result = buildBulkResultsExportRows([sampleGroup]);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].length, 53);
  assert.equal(result.rows[1].length, 53);
  assert.equal(result.rows[2].length, 53);
  assert.equal(result.rows[0][5], "ANALİZ");
  assert.equal(result.rows[0][21], "EXOR AI");
  assert.equal(result.rows[0][37], "ORTALAMA");
  assert.equal(result.merges.length, 8);
});

test("bulk results CSS uses blue archive, orange AI and green average", async () => {
  const css = await readFile(new URL("../dist/css/bulletin.css", import.meta.url), "utf8");
  assert.match(css, /bulk-results-analysis\.bulk-results-group-head\{background:#2563EB\}/);
  assert.match(css, /bulk-results-ai\.bulk-results-group-head\{background:#F97316\}/);
  assert.match(css, /bulk-results-average\.bulk-results-group-head\{background:#16A34A\}/);
});
