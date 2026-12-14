import test from "node:test";
import assert from "node:assert/strict";
import { resetDom, setCSVRows, setCSVCols, cols, makeRows, runMatch } from "./helpers/eslestir-fixture.mjs";

const columns = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "İY Skor", "Skor", ...Object.values(cols)];

test("eslestir runs a full single-market analysis and renders historical matches", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(12));
  document.getElementById("refMS1").value = "2.10";
  await runMatch({ home: "Takım A", away: "Takım B", id: "ref-1" });
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 12);
  assert.ok(document.getElementById("marketAnalysisCards").children.length > 0);
  assert.match(document.getElementById("durum").textContent, /Market bazlı eşleştirme tamamlandı/);
});

test("eslestir uses exact odds and renders the market sample-quality panel", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(8, "2.10"));
  document.getElementById("refMS1").value = "2.10";
  await runMatch();
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 8);
  assert.match(document.getElementById("marketAnalysisCards").textContent, /Eşleşme Kalitesi ve Örneklem/);
});

test("eslestir falls back to the plus/minus 0.05 odds band when exact matches are absent", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(6, "2.14"));
  document.getElementById("refMS1").value = "2.10";
  await runMatch();
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 6);
  assert.match(document.getElementById("durum").textContent, /yuvarlanmış market eşleşmesi/);
});

test("eslestir merges duplicate match identities across selected markets", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(9));
  document.getElementById("refMS1").value = "2.10";
  document.getElementById("refMSX").value = "3.20";
  await runMatch();
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 9);
  assert.match(document.getElementById("sayac").textContent, /9 tekil maç/);
});

test("eslestir handles an empty archive without fabricating matches", async () => {
  resetDom(); setCSVCols(columns); setCSVRows([]);
  document.getElementById("refMS1").value = "2.10";
  await runMatch();
  assert.match(document.getElementById("durum").textContent, /eşleşen maç bulunamadı/);
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 1);
});

test("KDO cards handle click and keyboard selection without throwing", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(10));
  document.getElementById("refMS1").value = "2.10";
  document.getElementById("refMSX").value = "3.20";
  await runMatch();
  const card = document.querySelector("#steppedOddsAnalysis .market-analysis-card[data-kdo-selectable='true']");
  assert.ok(card);
  assert.doesNotThrow(() => card.dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
  assert.doesNotThrow(() => card.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
});

test("indexed candidate filtering checks index parity against a full scan", async () => {
  resetDom(); setCSVCols(columns); const rows = makeRows(7); setCSVRows(rows);
  const { buildIndexes } = await import("../dist/js/data/indexes.js");
  buildIndexes(rows, columns);
  window.__FIRO_INDEX_CORRECTNESS_CHECKED = false;
  let leagueFilter = document.getElementById("filterLig");
  if (!leagueFilter) { leagueFilter = document.createElement("input"); leagueFilter.id = "filterLig"; document.body.appendChild(leagueFilter); }
  document.getElementById("refMS1").value = "2.10";
  leagueFilter.value = "Test";
  await runMatch();
  assert.equal(window.__FIRO_INDEX_CORRECTNESS_CHECKED, true);
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 7);
});

test("bulk analysis executes independent market cohorts", async () => {
  resetDom();
  const rows = makeRows(8).map(row => ({ ...row, [cols.A25Alt]: "1.90" }));
  setCSVCols(columns); setCSVRows(rows);
  window.FIRO_TOPLU_ANALIZ_AKTIF = true;
  window.FIRO_TOPLU_FILTR_KEYS = ["MS1", "A25Alt"];
  document.getElementById("refMS1").value = "2.10";
  document.getElementById("refA25Alt").value = "1.90";
  await runMatch({ home: "Toplu Ev", away: "Toplu Dep" });
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 8);
  assert.ok(document.getElementById("steppedOddsAnalysis"));
  assert.match(document.getElementById("durum").textContent, /Market bazlı eşleştirme tamamlandı/);
});


test("KDO details expansion renders its historical match list", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(12));
  document.getElementById("refMS1").value = "2.10";
  document.getElementById("refMSX").value = "3.20";
  await runMatch();
  const details = document.querySelector("#steppedOddsAnalysis .market-analysis-card details");
  assert.ok(details);
  details.open = true;
  details.dispatchEvent(new window.Event("toggle"));
  assert.ok(details.querySelectorAll(".market-analysis-meta, div").length > 0);
});
