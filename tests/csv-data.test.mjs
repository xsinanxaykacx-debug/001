import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = { EXOR: { score: { trLower: value => String(value ?? "").toLocaleLowerCase("tr-TR") } } };
const parser = await import("../dist/js/data/csv-parser.js");
const loader = await import("../dist/js/data/csv-loader.js?v=20261211-12");
test("CSV parser handles quoted commas, embedded newlines and escaped quotes", () => {
  const source = 'Tarih,Maç,Açıklama\r\n2025-01-01,"Ev, Dep","Dedi ""gol""\nyazdı"';
  assert.deepEqual(parser.parseCSV(source), [["Tarih", "Maç", "Açıklama"], ["2025-01-01", "Ev, Dep", 'Dedi "gol"\nyazdı']]);
});
test("parseCSVStream handles quoted escaped quotes across chunk boundaries", async () => {
  const chunks = ['A,B\n1,"say "', '"hello""', ' world"\n'];
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  const rows = [];
  await parser.parseCSVStream({ body: stream }, row => rows.push(row));
  assert.deepEqual(rows, [["A", "B"], ["1", 'say "hello" world']]);
});
test("parseCSVAsync falls back to the same deterministic parser in Node", async () => {
  const source = 'A,B\n"1,2",3'; assert.deepEqual(await parser.parseCSVAsync(source), parser.parseCSV(source));
});
test("football header classifier excludes metadata and non-football columns", () => {
  assert.equal(parser.futbolBaslikMi("Maç Sonucu | 1"), true); assert.equal(parser.futbolBaslikMi("Tarih"), false);
  assert.equal(parser.futbolBaslikMi("Periyot 1 Sayı"), false); assert.equal(parser.futbolBaslikMi(""), false);
});
test("CSV loader setters and getters keep exported and window state synchronized", () => {
  const rows = [{ Skor: "1-0" }], cols = ["Skor"], meta = { toplam: 1 };
  loader.setCSVRows(rows); loader.setCSVCols(cols); loader.setCSVMeta(meta);
  assert.equal(loader.getCSVRows(), rows); assert.equal(loader.getCSVCols(), cols); assert.equal(loader.getCSVMeta(), meta);
  assert.equal(window.CSV_ROWS, rows); assert.equal(window.CSV_COLS, cols); assert.equal(window.CSV_META, meta);
});
test("football row detection and Turkish case-insensitive header lookup work", () => {
  assert.equal(loader.futbolMacimiMi({ "Maç Sonucu | 1": "2.10" }), true);
  assert.equal(loader.futbolMacimiMi({ "Maç Sonucu | 1": "" }), false);
  assert.equal(loader.satirSutunDegeriAl({ "MAÇ SONUCU | 1": "2.10" }, "Maç Sonucu | 1"), "2.10");
});
