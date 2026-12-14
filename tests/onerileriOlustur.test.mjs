import test from "node:test";
import assert from "node:assert/strict";
import { resetDom, cols, marketGroups, buildRecommendations } from "./helpers/eslestir-fixture.mjs";

const makePanel = () => document.createElement("section");
const makeRows = (homeWins, awayWins = 0, draws = 0) => Array.from({ length: homeWins + awayWins + draws }, (_, index) => ({
  Skor: index < homeWins ? "2-0" : index < homeWins + draws ? "1-1" : "0-2",
  [cols.MS1]: "2.10", [cols.MSX]: "3.20", [cols.MS2]: "4.10"
}));
const ms = marketGroups.find(group => group.id === "ms");

test("empty single-analysis context clears the panel and exits without recommendations", () => {
  resetDom(); const panel = makePanel(); panel.textContent = "old";
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [], eslesenler: [], aktifKeys: [], kademeliSonuclar: [], grupByKey: new Map(), marketSonuclari: [], targets: {}, adaylar: [], cols, mackolikTopluOranOku: () => null, firoMarketTone: () => "tone" });
  assert.equal(panel.textContent, ""); assert.equal(panel.style.display, "none");
});

test("single analysis creates one strongest recommendation per market and marks small samples", () => {
  resetDom(); const panel = makePanel();
  const rows = makeRows(15, 7, 2);
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [{ ...ms, aktifKeys: ["MS1", "MSX", "MS2"] }], eslesenler: rows, aktifKeys: ["MS1", "MSX", "MS2"], kademeliSonuclar: [], grupByKey: new Map(ms.keys.map(key => [key, ms])), marketSonuclari: [{ id: "ms", rows, type: "Tam" }], targets: { MS1: 2.10, MSX: 3.20, MS2: 4.10 }, adaylar: rows, cols, mackolikTopluOranOku: () => null, firoMarketTone: () => "tone" });
  assert.equal(panel.style.display, "block");
  assert.equal(panel.querySelectorAll(".recommendation-item").length, 1);
  assert.ok(panel.querySelector(".sample-limited"));
  assert.equal(panel._bulkOneriler.length, 1);
});

test("single analysis falls back to independent odds cohorts when joint market matches are absent", () => {
  resetDom(); const panel = makePanel();
  const rows = makeRows(20, 10, 5);
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [{ ...ms, aktifKeys: ["MS1", "MSX", "MS2"] }], eslesenler: rows, aktifKeys: ["MS1", "MSX", "MS2"], kademeliSonuclar: [], grupByKey: new Map(ms.keys.map(key => [key, ms])), marketSonuclari: [], targets: { MS1: 2.10, MSX: 3.20, MS2: 4.10 }, adaylar: rows, cols, mackolikTopluOranOku: () => null, firoMarketTone: () => "tone" });
  assert.ok(panel.querySelectorAll(".recommendation-item").length >= 1);
  assert.match(panel.textContent, /tek tek|Wilson/i);
});

test("bulk analysis groups cohorts by market and keeps all candidates for Wilson ranking", () => {
  resetDom(); window.FIRO_TOPLU_ANALIZ_AKTIF = true;
  const panel = makePanel();
  const cohorts = [
    { scope: "market", marketId: "ms", marketTitle: "MS", subset: ["MS1"], matchCount: 40, validCount: 40, jointHits: 30, jointPercent: 75, method: "Birebir", marketStats: [{ title: "MS", outcomes: [{ outcome: "1", percent: 75, valid: 40, hits: 30 }, { outcome: "X", percent: 60, valid: 40, hits: 24 }] }] },
    { scope: "market", marketId: "ms", marketTitle: "MS", subset: ["MS1", "MSX"], matchCount: 20, validCount: 20, jointHits: 15, jointPercent: 75, method: "Birebir", marketStats: [{ title: "MS", outcomes: [{ outcome: "1", percent: 80, valid: 20, hits: 16 }] }] },
    { scope: "joint", marketId: "ms", subset: ["MS1"], marketStats: [{ title: "Ignored", outcomes: [{ outcome: "x", percent: 100, valid: 1, hits: 1 }] }] }
  ];
  const groupByKey = new Map(ms.keys.map(key => [key, ms]));
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [], eslesenler: [], aktifKeys: ["MS1", "MSX"], kademeliSonuclar: cohorts, grupByKey: groupByKey, marketSonuclari: [], targets: { MS1: 2.1, MSX: 3.2 }, adaylar: [], cols, mackolikTopluOranOku: () => 1.9, firoMarketTone: () => "tone" });
  assert.equal(panel._bulkOneriGruplari.length, 1);
  assert.equal(panel._bulkOneriGruplari[0].allRecommendations.length, 3);
  assert.equal(panel._bulkOneriler.length, 3);
  assert.equal(panel._bulkOneriGruplari[0].recommendations.length, 1);
});

test("bulk analysis filters cohorts to explicitly selected keys", () => {
  resetDom(); window.FIRO_TOPLU_ANALIZ_AKTIF = true; window.FIRO_TOPLU_FILTR_KEYS = ["MS1"];
  const panel = makePanel();
  const cohort = { scope: "market", marketId: "ms", subset: ["MSX"], matchCount: 2, marketStats: [{ title: "MS", outcomes: [{ outcome: "X", percent: 50, valid: 2, hits: 1 }] }] };
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [], eslesenler: [], aktifKeys: ["MS1", "MSX"], kademeliSonuclar: [cohort], grupByKey: new Map(ms.keys.map(key => [key, ms])), marketSonuclari: [], targets: {}, adaylar: [], cols, mackolikTopluOranOku: () => null, firoMarketTone: () => "tone" });
  assert.deepEqual(panel._bulkOneriGruplari, []);
});


test("Wilson lower bound ranks a larger reliable sample above a higher raw percentage", () => {
  resetDom(); window.FIRO_TOPLU_ANALIZ_AKTIF = true;
  const panel = makePanel();
  const cohorts = [
    { scope: "market", marketId: "ms", subset: ["MS1"], matchCount: 40, marketStats: [{ title: "MS", outcomes: [{ outcome: "1", percent: 75, valid: 40, hits: 30 }] }] },
    { scope: "market", marketId: "ms", subset: ["MS1", "MSX"], matchCount: 20, marketStats: [{ title: "MS", outcomes: [{ outcome: "1", percent: 80, valid: 20, hits: 16 }] }] }
  ];
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [], eslesenler: [], aktifKeys: ["MS1", "MSX"], kademeliSonuclar: cohorts, grupByKey: new Map(ms.keys.map(key => [key, ms])), marketSonuclari: [], targets: {}, adaylar: [], cols, mackolikTopluOranOku: () => null, firoMarketTone: () => "tone" });
  assert.equal(panel._bulkOneriGruplari[0].recommendations[0].hits, 30);
  assert.deepEqual(panel._bulkOneriGruplari[0].subset, ["MS1"]);
});


test("TG01/TG23/TG45/TG6+ are rendered as one market recommendation", () => {
  resetDom(); window.FIRO_TOPLU_ANALIZ_AKTIF = true;
  const panel = makePanel();
  const tg = marketGroups.find(group => group.id === "tga01");
  const keys = ["TGA01", "TGA23", "TGA45", "TGA6"];
  const outcomes = [
    { outcome: "0-1 Gol", percent: 15, valid: 20, hits: 3 },
    { outcome: "2-3 Gol", percent: 38.5, valid: 109, hits: 42 },
    { outcome: "4-5 Gol", percent: 30.2, valid: 265, hits: 80 },
    { outcome: "6+ Gol", percent: 30.8, valid: 13, hits: 4 }
  ];
  const cohort = { scope: "market", marketId: tg.id, marketTitle: tg.title, subset: keys, matchCount: 459, validCount: 459, method: "Birebir", marketStats: [{ title: tg.title, outcomes }] };
  buildRecommendations({ tercihPanel: panel, aktifGruplar: [], eslesenler: [], aktifKeys: keys, kademeliSonuclar: [cohort], grupByKey: new Map(keys.map(key => [key, tg])), marketSonuclari: [], targets: { TGA01: 3.2, TGA23: 2.1, TGA45: 4.2, TGA6: 8 }, adaylar: [], cols, mackolikTopluOranOku: () => null, firoMarketTone: () => "tone" });
  assert.equal(panel._bulkOneriGruplari.length, 1);
  assert.equal(panel._bulkOneriGruplari[0].allRecommendations.length, 4);
  assert.equal(panel._bulkOneriGruplari[0].recommendations.length, 1);
  assert.equal(panel._bulkOneriGruplari[0].recommendations[0].choice, "2-3 Gol");
});
