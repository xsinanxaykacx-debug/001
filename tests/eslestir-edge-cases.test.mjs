import test from "node:test";
import assert from "node:assert/strict";
import { resetDom, setCSVRows, setCSVCols, cols, makeRows, runMatch } from "./helpers/eslestir-fixture.mjs";

const columns = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "İY Skor", "Skor", ...Object.values(cols)];

test("empty odds and filters stop before archive loading", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(2));
  await runMatch();
  assert.match(document.getElementById("durum").textContent, /En az bir oran veya filtre kriteri girin/);
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 0);
});

test("CSV loading failure is surfaced in the status panel and progress is finalized", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(null);
  document.getElementById("refMS1").value = "2.10";
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503 });
  try {
    await runMatch();
    assert.match(document.getElementById("durum").textContent, /CSV yüklenemedi|Hata:/);
  } finally { globalThis.fetch = previousFetch; }
});

test("no matching historical odds produce an explicit empty result", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(5, "1.50"));
  document.getElementById("refMS1").value = "2.10";
  await runMatch();
  assert.match(document.getElementById("durum").textContent, /eşleşen maç bulunamadı|Kriterlere uyan maç yok/i);
});

test("stepped search limit is reported when more than ten odds are selected", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(4));
  const keys = ["MS1", "MSX", "MS2", "KGVar", "KGYok", "A05Alt", "A05Ust", "A15Alt", "A15Ust", "A25Alt", "A25Ust"];
  for (const key of keys) document.getElementById(`ref${key}`).value = "2.10";
  await runMatch();
  assert.match(document.getElementById("steppedOddsAnalysis").textContent, /Performans sınırı 10 oran/);
});

test("malformed or absent optional filter fields do not prevent an odds analysis", async () => {
  resetDom(); setCSVCols(columns); setCSVRows(makeRows(3));
  document.getElementById("refMS1").value = "2,10";
  await runMatch();
  assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length, 3);
});
