import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body><div id='output'></div></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { renderBacktestResults } = await import("../dist/js/ui/render-backtest.js");

test("backtest sonuç paneli metrikleri, aylık SVG grafiğini ve lig tablosunu üretir", () => {
  const container = document.getElementById("output");
  renderBacktestResults(container, {
    market: "MS1",
    marketLabel: "MS · 1",
    sampleSize: 10000,
    requestedSampleSize: 10000,
    eligibleMatches: 220000,
    availableMatches: 210000,
    predictions: 7000,
    predictionWins: 4000,
    predictionAccuracy: 57.14,
    skippedInsufficient: 2500,
    skippedTies: 500,
    bets: 3000,
    wins: 1700,
    losses: 1300,
    winRate: 56.67,
    profit: 125,
    roi: 4.17,
    avgOdds: 2.1,
    kelly: 0.08,
    maxDrawdown: 22,
    confidenceInterval: [54.89, 58.43],
    confidenceHalfWidth: 1.77,
    monthly: [{ month: "2025-01", bets: 50, wins: 30, profit: 10, roi: 20 }],
    byLeague: [{ league: "Test Lig", bets: 30, wins: 18, losses: 12, winRate: 60, profit: 5, roi: 16.67 }],
    source: "CSV",
    sourcePerformance: null
  });
  assert.match(container.textContent, /ROI/);
  assert.match(container.textContent, /Tahmin doğruluğu/);
  assert.match(container.textContent, /Test Lig/);
  assert.equal(container.querySelectorAll("svg.backtest-chart").length, 1);
  assert.equal(container.querySelectorAll("table.backtest-league-table tbody tr").length, 1);
  assert.match(container.textContent, /Wilson/);
});

test("backtest panel ana sayfada sonuçlar bölümünden önce bağlıdır", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../dist/oran.html", import.meta.url), "utf8");
  const main = await readFile(new URL("../dist/js/main.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../dist/css/backtest.css", import.meta.url), "utf8");
  assert.ok(html.indexOf('id="backtestPanel"') < html.indexOf('id="macSonuclari"'));
  assert.match(html, /id="runBacktestBtn"/);
  assert.match(html, /id="clearBacktestBtn"/);
  assert.match(html, /css\/backtest\.css\?v=\d{8}-\d+/);
  assert.match(main, /initBacktestPanel\(\)/);
  assert.match(main, /ui\/render-backtest\.js\?v=20261211-30/);
  assert.match(css, /\.backtest-metrics-grid/);
  assert.match(css, /\.backtest-line/);
});
