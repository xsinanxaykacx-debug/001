import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
const html = readFileSync(new URL("../../dist/oran.html", import.meta.url), "utf8");
export const dom = new JSDOM(html, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.alert = () => {};
globalThis.EXORStorage = { ready: false, status: () => {} };
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
const score = await import("../../dist/js/core/score.js");
const stats = await import("../../dist/js/core/stats.js");
const matcher = await import("../../dist/js/analysis/matcher.js");
const stepped = await import("../../dist/js/analysis/stepped.js");
const recommendations = await import("../../dist/js/analysis/recommendations.js");
const groups = await import("../../dist/js/analysis/groups.js");
const loader = await import("../../dist/js/data/csv-loader.js?v=20261216-delimiter-auto2");
const { eslestir, onerileriOlustur } = await import("../../dist/js/analysis/eslestir.js");
window.EXOR = { score, stats, analysisMatcher: matcher, analysisStepped: stepped, analysisRecommendations: recommendations };
window.gruplar = groups.gruplar;
window.ORAN_SUTUNLARI = groups.ORAN_SUTUNLARI;
window.aktifCsvKutulariniAl = () => [];
window.FIRO_TOPLU_ANALIZ_AKTIF = false;
window.kartlariGoster = (_rows, _title, context) => {
  const marker = document.createElement("div"); marker.className = "mock-market-card";
  marker.textContent = String(context?.marketSonuclari?.length || 0);
  context?.marketCardsEl?.appendChild(marker);
};
window.mackolikTopluOranOku = () => null;
window.sutunSirala = () => {};
window.istatistikKutulariniRenklendir = () => {};
window.analizPaneliniGuncelle = () => {};
window.durumMesajiGoster = (message, className = "") => {
  const el = document.getElementById("durum"); if (el) { el.textContent = message; el.className = className; }
};
export const { setCSVRows, setCSVCols, getCSVRows, getCSVCols } = loader;
export const { cols, gruplar: marketGroups } = groups;
export const resetDom = () => {
  for (const element of document.querySelectorAll("input, select, textarea")) {
    if (element.type === "checkbox" || element.type === "radio") element.checked = false;
    else element.value = "";
  }
  for (const id of ["durum", "marketAnalysisCards", "matchRecommendations", "commonMarketMatches", "sayac", "theadRow", "steppedOddsAnalysis", "tekilMacAciklama"]) {
    const element = document.getElementById(id); if (element) element.replaceChildren();
  }
  document.querySelector("#sonucTablosu tbody")?.replaceChildren();
  window.FIRO_TOPLU_ANALIZ_AKTIF = false;
  window.FIRO_TOPLU_FILTR_KEYS = null;
  window.EXOR_MACKOLIK_DYNAMIC_ODDS = {};
  window.__FIRO_INDEX_CORRECTNESS_CHECKED = true;
  globalThis.EXORStorage = { ready: false, status: () => {} };
  setCSVCols(["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "İY Skor", "Skor", ...Object.values(cols)]);
  setCSVRows([]);
};
export const makeRows = (count = 12, odds = "2.10") => Array.from({ length: count }, (_, index) => ({
  "Maç ID": String(index + 1), Tarih: `2025-01-${String(index + 1).padStart(2, "0")}`, Saat: "15:00",
  "Lig/Sezon": "Test Ligi", "Ev Sahibi": `Ev ${index + 1}`, Deplasman: `Dep ${index + 1}`,
  "İY Skor": index % 2 ? "0-0" : "1-0", Skor: index % 3 ? "2-1" : "0-0",
  [cols.MS1]: odds, [cols.MSX]: "3.20", [cols.MS2]: "4.10"
}));
export const runMatch = eslestir;
export const buildRecommendations = onerileriOlustur;
