import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM(`<!doctype html><body>
  <div id="bulkStatus"></div>
  <div id="bulkToolbar"></div>
  <button id="bulkAnalyzeBtn"></button>
  <div id="bulkProgress" hidden></div>
  <div id="bulkRecommendations"></div>
  <input id="refMS1" value="2,10">
  <input id="refA25Ust" value="1.95">
  <input id="refIYMS1X" value="3.20">
  <input id="refKGVar" value="1">
  <input class="bulletin-pick" type="checkbox" checked>
  <input class="bulletin-pick" type="checkbox" checked>
</body>`, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.alert = message => { globalThis.lastAlert = message; };

const bulletin = await import("../dist/js/mackolik/bulletin.js");

function makeRow({ id = "m1", state = 0, status = "", sport = 1 } = {}) {
  const row = Array(37).fill("");
  row[0] = id;
  row[2] = "Ev Takımı";
  row[4] = "Deplasman";
  row[5] = state;
  row[6] = status;
  row[16] = "9:05";
  row[18] = "2,10";
  row[19] = "3.20";
  row[20] = "4.50";
  row[21] = "1.85";
  row[22] = "1.95";
  row[23] = sport;
  row[35] = "17/12/2026";
  row[36] = ["", "Türkiye", "", "Süper Lig"];
  return row;
}

test("bulk odds reader maps market choices to normalized input values", () => {
  assert.equal(bulletin.mackolikTopluOranOku("MS · Maç Sonucu", "1"), 2.1);
  assert.equal(bulletin.mackolikTopluOranOku("2,5 Alt / Üst", "Üst"), 1.95);
  assert.equal(bulletin.mackolikTopluOranOku("İY / MS", "1/X"), 3.2);
  assert.equal(bulletin.mackolikTopluOranOku("KG · Karşılıklı Gol", "Var"), null);
  assert.equal(bulletin.mackolikTopluOranOku("Tanımsız Market", "1"), null);
});

test("sample size labels cover all confidence boundaries", () => {
  assert.equal(bulletin.firoOrneklemDegerlendir(0).level, "insufficient");
  assert.equal(bulletin.firoOrneklemDegerlendir(29).level, "insufficient");
  assert.equal(bulletin.firoOrneklemDegerlendir(30).level, "low");
  assert.equal(bulletin.firoOrneklemDegerlendir(100).level, "medium");
  assert.equal(bulletin.firoOrneklemDegerlendir(300).level, "good");
  assert.equal(bulletin.firoOrneklemDegerlendir(1000).level, "strong");
  assert.equal(bulletin.firoOrneklemDegerlendir("x").level, "insufficient");
});

test("Maçkolik row parser rejects invalid sports and maps match, league and odds fields", () => {
  assert.equal(bulletin.mackolikSatirMaciniHazirla(null), null);
  assert.equal(bulletin.mackolikSatirMaciniHazirla(makeRow({ sport: 2 })), null);
  const match = bulletin.mackolikSatirMaciniHazirla(makeRow());
  assert.equal(match.id, "m1");
  assert.equal(match.home, "Ev Takımı");
  assert.equal(match.away, "Deplasman");
  assert.equal(match.league, "Türkiye · Süper Lig");
  assert.equal(match.time, "9:05");
  assert.equal(match.state, "Başlamadı");
  assert.deepEqual(match.odds, { MS1: "2.10", MSX: "3.20", MS2: "4.50", A25Alt: "1.85", A25Ust: "1.95" });
});

test("Maçkolik row parser distinguishes live and finished match states", () => {
  const live = bulletin.mackolikSatirMaciniHazirla(makeRow({ id: "live", state: 1, status: "34'" }));
  const finished = bulletin.mackolikSatirMaciniHazirla(makeRow({ id: "done", state: 4, status: "MS" }));
  const postponed = bulletin.mackolikSatirMaciniHazirla(makeRow({ id: "postponed", state: 0, status: "Ert." }));
  assert.equal(live.live, true);
  assert.equal(live.finished, false);
  assert.equal(live.state, "34'");
  assert.equal(finished.live, false);
  assert.equal(finished.finished, true);
  assert.equal(finished.state, "Bitti");
  assert.equal(postponed.finished, true);
});

test("Maçkolik time normalization handles padded and malformed values", () => {
  assert.equal(bulletin.mackolikSaatNormalize("9:05"), "09:05");
  assert.equal(bulletin.mackolikSaatNormalize("19:45:30"), "19:45");
  assert.equal(bulletin.mackolikSaatNormalize("başlama saati yok"), "");
  assert.equal(bulletin.mackolikSaatNormalize(null), "");
});

test("bulk selection enforces the 25-match limit and updates toolbar state", () => {
  const selected = new Set(Array.from({ length: 25 }, (_, index) => "m" + index));
  bulletin.setMackolikSeciliMaclar(selected);
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = true;
  bulletin.mackolikBultenSecimDegistir({ id: "m26" }, checkbox);
  assert.equal(checkbox.checked, false);
  assert.equal(bulletin.MACKOLIK_SECILI_MACLAR.size, 25);
  assert.match(document.getElementById("bulkStatus").textContent, /En fazla 25/);

  checkbox.checked = false;
  bulletin.mackolikBultenSecimDegistir({ id: "m0" }, checkbox);
  assert.equal(bulletin.MACKOLIK_SECILI_MACLAR.size, 24);
  assert.equal(document.getElementById("bulkAnalyzeBtn").disabled, false);
  assert.match(document.getElementById("bulkAnalyzeBtn").textContent, /24/);
});

test("clearing bulk selection synchronizes checkboxes, toolbar, progress and optional results", () => {
  bulletin.setMackolikSeciliMaclar(new Set(["m1", "m2"]));
  bulletin.setMackolikTopluAnalizSonuclari([{ match: { id: "m1" } }]);
  document.getElementById("bulkToolbar").style.display = "flex";
  document.getElementById("bulkAnalyzeBtn").disabled = false;
  document.getElementById("bulkProgress").hidden = false;

  bulletin.mackolikBultenSecimleriniTemizle({ clearResults: false });
  assert.equal(bulletin.MACKOLIK_SECILI_MACLAR.size, 0);
  assert.ok([...document.querySelectorAll(".bulletin-pick")].every(node => !node.checked));
  assert.equal(document.getElementById("bulkToolbar").style.display, "none");
  assert.equal(document.getElementById("bulkAnalyzeBtn").disabled, true);
  assert.equal(document.getElementById("bulkProgress").hidden, true);
  assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI.length, 1);

  bulletin.mackolikBultenSecimleriniTemizle();
  assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI.length, 0);
});

test("bulk duration formatter handles seconds, minutes and negative elapsed time", () => {
  assert.equal(bulletin.formatMackolikTopluSure(1000, 2500), "0 dk 01,5 sn");
  assert.equal(bulletin.formatMackolikTopluSure(0, 125000), "2 dk 05,0 sn");
  assert.equal(bulletin.formatMackolikTopluSure(100, 50), "0 dk 00,0 sn");
});

test("bulk Excel export reports empty results and missing XLSX dependency", () => {
  bulletin.setMackolikTopluAnalizSonuclari([]);
  bulletin.mackolikTopluXlsxIndir();
  assert.match(globalThis.lastAlert, /İndirilecek toplu analiz/);
  bulletin.setMackolikTopluAnalizSonuclari([{ match: { id: "m1" } }]);
  bulletin.mackolikTopluXlsxIndir();
  assert.match(globalThis.lastAlert, /Excel dışa aktarma bileşeni/);
});


test("single bulletin analysis transfers only explicitly selected market odds", async () => {
  for (const [id, value] of [
    ["refEvSahibi", ""], ["refDeplasman", ""], ["url", ""], ["durum", ""]
  ]) {
    if (!document.getElementById(id)) {
      const node = document.createElement(id === "durum" ? "div" : "input");
      node.id = id;
      node.value = value;
      document.body.appendChild(node);
    }
  }
  const marketCheck = document.createElement("input");
  marketCheck.type = "checkbox";
  marketCheck.className = "market-fetch-check";
  marketCheck.dataset.marketId = "MS1";
  marketCheck.checked = true;
  document.body.appendChild(marketCheck);
  const button = document.createElement("button");
  globalThis.eslestir = async match => { globalThis.lastAnalyzedMatch = match; };

  try {
    await bulletin.mackolikBultenMaciniSec({
      id: "single-1", home: "Ev", away: "Dep", league: "Lig",
      odds: { MS1: "2.15", MSX: "3.20" }
    }, button, { silent: true });
    assert.equal(button.disabled, false);
    assert.equal(document.getElementById("refMS1").value, "2.15");
    assert.equal(document.getElementById("refMSX")?.value || "", "");
    assert.equal(document.getElementById("refEvSahibi").value, "Ev");
    assert.equal(document.getElementById("refDeplasman").value, "Dep");
    assert.equal(globalThis.lastAnalyzedMatch.id, "single-1");
    assert.match(document.getElementById("bulletinStatus")?.textContent || document.getElementById("durum").textContent, /oran aktarıldı/);
  } finally {
    delete globalThis.eslestir;
    delete globalThis.lastAnalyzedMatch;
    marketCheck.remove();
  }
});

test("single bulletin analysis reports missing selected odds and always re-enables its button", async () => {
  const status = document.getElementById("bulletinStatus") || document.createElement("div");
  status.id = "bulletinStatus";
  if (!status.isConnected) document.body.appendChild(status);
  const button = document.createElement("button");
  button.disabled = false;
  await bulletin.mackolikBultenMaciniSec({
    id: "empty-odds", home: "Ev", away: "Dep", league: "Lig", odds: {}
  }, button, { silent: true });
  assert.equal(button.disabled, false);
  assert.match(status.textContent, /oranı bulunamadı/);
});
