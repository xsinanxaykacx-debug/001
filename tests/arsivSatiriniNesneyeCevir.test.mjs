import test from "node:test";
import assert from "node:assert/strict";
import { setCSVCols } from "./helpers/eslestir-fixture.mjs";

const columns = ["Tarih", "Ev Sahibi", "Deplasman", "Skor", "MS 1", "MS X"];
setCSVCols(columns);

const { arsivSatiriniNesneyeCevir } = await import("../dist/js/analysis/eslestir.js");

test("normal nesne girdisi aynı alanlarla yeni bir sığ kopya döndürür", () => {
  const nested = { value: 7 };
  const input = { Tarih: "2026-12-11", Skor: "2-1", nested };

  const result = arsivSatiriniNesneyeCevir(input);

  assert.deepEqual(result, input);
  assert.notStrictEqual(result, input);
  assert.strictEqual(result.nested, nested);
});

test("kompakt satır CSV_COLS alanlarını açar ve eksik kolonları boş string yapar", () => {
  const input = Object.assign(Object.create(null), {
    __exorCompact: true,
    Tarih: "2026-12-11",
    "Ev Sahibi": "Ev",
    Skor: "2-1"
  });

  const result = arsivSatiriniNesneyeCevir(input);

  assert.deepEqual(result, {
    Tarih: "2026-12-11",
    "Ev Sahibi": "Ev",
    Deplasman: "",
    Skor: "2-1",
    "MS 1": "",
    "MS X": ""
  });
  assert.equal(Object.hasOwn(result, "__exorCompact"), false);
});

test("kompakt satırdaki null ve undefined alanları mevcut davranışla boş stringe çevirir", () => {
  const input = Object.assign(Object.create(null), {
    __exorCompact: true,
    Tarih: null,
    "Ev Sahibi": undefined,
    Deplasman: "Dep",
    Skor: null
  });

  assert.doesNotThrow(() => arsivSatiriniNesneyeCevir(input));
  assert.deepEqual(arsivSatiriniNesneyeCevir(input), {
    Tarih: "",
    "Ev Sahibi": "",
    Deplasman: "Dep",
    Skor: "",
    "MS 1": "",
    "MS X": ""
  });
});

test("null, undefined, boş nesne ve boş string girdileri hata fırlatmadan boş nesne döndürür", () => {
  for (const input of [null, undefined, {}, ""]) {
    assert.doesNotThrow(() => arsivSatiriniNesneyeCevir(input));
    assert.deepEqual(arsivSatiriniNesneyeCevir(input), {});
  }
});
