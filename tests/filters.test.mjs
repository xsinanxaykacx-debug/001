import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = {};
const matrix = await import("../dist/js/filters/matrix.js");
test("filter matrix classifies common market families", () => {
  assert.equal(matrix.kategoriSiniflandir("1. Yarı Sonucu | 1"), "iy");
  assert.equal(matrix.kategoriSiniflandir("İlk Yarı/Maç Sonucu | 1/1"), "iyms");
  assert.equal(matrix.kategoriSiniflandir("Maç Sonucu | 1"), "ms");
  assert.equal(matrix.kategoriSiniflandir("(8,5) Korner Alt/Üst | Alt"), "korner_kart");
});
test("CSV market headers map to their canonical market keys", () => {
  assert.equal(matrix.csvBasligindanMarketId("Maç Sonucu | 1"), "MS1");
  assert.equal(matrix.csvBasligindanMarketId("Karşılıklı Gol | Var"), "KGVar");
  assert.equal(matrix.csvBasligindanMarketId("İlk Yarı/Maç Sonucu | 2/2"), "IYMS22");
  assert.equal(matrix.csvBasligindanMarketId("Tarih"), "");
});
test("market checkbox select and clear operations update all matching controls", () => {
  const boxes = [{ checked: false }, { checked: false }];
  globalThis.document = { querySelectorAll: () => boxes };
  matrix.tumMarketTikleriniSec(); assert.deepEqual(boxes.map(box => box.checked), [true, true]);
  matrix.tumMarketTikleriniTemizle(); assert.deepEqual(boxes.map(box => box.checked), [false, false]);
});

test("filter matrix creates and clears the minimum odds field", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!doctype html><div id='filtreKategorileri'></div>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  window.CSV_KUTU_MAP = matrix.CSV_KUTU_MAP;
  matrix.filtreMatrisiniKur();
  const minimum = document.getElementById("filterMinOdds");
  assert.ok(minimum);
  minimum.value = "2.50";
  matrix.ustFiltreleriTemizle();
  assert.equal(minimum.value, "");
});
