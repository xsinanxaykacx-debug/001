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

const sampleGroup = {
  match: {
    date: "01.01.2029", time: "18:00", league: "TR Süper Lig",
    home: "GS", away: "FB"
  },
  failed: false,
  recommendations: [
    { market: "İY · İlk Yarı Sonucu", choice: "1", percent: 47 },
    { market: "İY 0,5 Alt / Üst", choice: "Üst", percent: 64 },
    { market: "2,5 Alt / Üst", choice: "Alt", percent: 51 },
    { market: "KG · Karşılıklı Gol", choice: "Yok", percent: 54 },
    { market: "MS · Maç Sonucu", choice: "1", percent: 46, matchLevel: 1, selectedCount: 1, cohortMatchCount: 80 }
  ],
  allRecommendations: [
    { market: "MS · Maç Sonucu", choice: "1", percent: 46, count: 80, matchLevel: 1, selectedCount: 1, cohortMatchCount: 80 },
    { market: "MS · Maç Sonucu", choice: "X", percent: 28, count: 80, matchLevel: 1, selectedCount: 1, cohortMatchCount: 80 },
    { market: "MS · Maç Sonucu", choice: "2", percent: 26, count: 80, matchLevel: 1, selectedCount: 1, cohortMatchCount: 80 }
  ],
  aiPrediction: { probabilities: [0.48, 0.32, 0.20] }
};

test("bulk matrix row keeps archive, AI and equal-weight average separate", () => {
  const row = buildBulkResultRow(sampleGroup);
  assert.deepEqual(row.match, {
    date: "01.01.2029", time: "18:00", league: "TR Süper Lig", home: "GS", away: "FB"
  });
  assert.deepEqual(row.archive, [
    "1 · %47,0", "Üst · %64,0", "Alt · %51,0", "Yok · %54,0", "1 · %46,0"
  ]);
  assert.deepEqual(row.ai, ["—", "—", "—", "—", "1 · %48,0"]);
  assert.deepEqual(row.average, ["—", "—", "—", "—", "1 · %47,0"]);
});

test("bulk matrix renders five match columns and three color-coded five-market groups", () => {
  const host = document.getElementById("host");
  renderBulkResultsTable(host, [sampleGroup]);
  const table = host.querySelector("table.bulk-results-table");
  assert.ok(table);
  assert.equal(table.querySelectorAll("tbody tr").length, 1);
  assert.equal(table.querySelector("tbody tr").cells.length, 20);
  assert.equal(table.querySelector(".bulk-results-analysis.bulk-results-group-head").colSpan, 5);
  assert.equal(table.querySelector(".bulk-results-ai.bulk-results-group-head").textContent, "EXOR AI");
  assert.equal(table.querySelector(".bulk-results-average.bulk-results-group-head").colSpan, 5);
  assert.match(host.textContent, /diğer marketlerde AI ve ortalama hücreleri/);
});

test("Excel export follows the same 20-column matrix and freezes match identifiers", () => {
  const result = buildBulkResultsExportRows([sampleGroup]);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].length, 20);
  assert.equal(result.rows[1].length, 20);
  assert.equal(result.rows[2].length, 20);
  assert.equal(result.rows[0][10], "EXOR AI");
  assert.equal(result.rows[0][15], "ORTALAMA");
  assert.equal(result.merges.length, 8);
});

test("bulk results CSS uses blue archive, orange AI and green average", async () => {
  const css = await readFile(new URL("../dist/css/bulletin.css", import.meta.url), "utf8");
  assert.match(css, /bulk-results-analysis\.bulk-results-group-head\{background:#2563EB\}/);
  assert.match(css, /bulk-results-ai\.bulk-results-group-head\{background:#F97316\}/);
  assert.match(css, /bulk-results-average\.bulk-results-group-head\{background:#16A34A\}/);
});
