import test from "node:test";
import assert from "node:assert/strict";

class FakeElement {
  constructor() {
    this.children = []; this.style = {}; this.dataset = {}; this.attributes = {}; this.textContent = "";
    this.classList = { add() {}, remove() {}, toggle() {} }; this.isConnected = true;
  }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  addEventListener() {}
}
const coverage = new FakeElement();
globalThis.document = {
  body: new FakeElement(),
  createElement: () => new FakeElement(),
  getElementById: id => id === "veriKapsami" ? coverage : null
};
globalThis.window = {
  EXOR: { score: { gecerliGolSkoruMu: (home, away) => Number.isInteger(home) && Number.isInteger(away) && home >= 0 && away >= 0 && home <= 15 && away <= 15 } },
  filtreMatrisiniKur: cols => { window.matrixColumns = cols; }
};
const { csvYukle, setCSVRows, setCSVCols, setCSVMeta, veriKapsaminiGoster, getArchiveDateRange, getCSVRows, getCSVCols, getCSVMeta } = await import("../dist/js/data/csv-loader.js?v=20261211-12");

test("archive date range derives chronological bounds from ISO and Turkish dates", () => {
 const range = getArchiveDateRange([
  {"Tarih":"03/05/2025"},
  {"Tarih":"2024-09-01"},
  {"Tarih":"08.07.2025"},
  {"Tarih":"geçersiz"}
 ]);
 assert.deepEqual(range,{first:"2024-09-01",last:"2025-07-08"});
});
test("archive coverage displays SQLite metadata without Invalid Date", () => {
 setCSVMeta({toplam:10,gecerliSkor:10,ilkTarih:"2025-01-01",sonTarih:"2025-01-10",guncelleme:"Yerel SQLite önbelleği"});
 veriKapsaminiGoster();
 assert.match(coverage.textContent,/Dosya güncellemesi: Yerel SQLite önbelleği/);
 assert.doesNotMatch(coverage.textContent,/Invalid Date/);
});
test("csvYukle parses, filters football rows, builds indexes and records metadata", async () => {
  setCSVRows(null);
  const source = [
    "Tarih,Lig/Sezon,Ev Sahibi,Deplasman,Skor,Maç Sonucu | 1",
    "2025-01-01,Test Lig,Ev A,Dep A,1-0,2.10",
    "2025-01-02,Test Lig,Ev B,Dep B,0-0,",
    "2025-01-03,Test Lig,Ev C,Dep C,2-1,3.20"
  ].join("\n");
  globalThis.fetch = async () => ({
    ok: true, text: async () => source, headers: { get: () => "Wed, 01 Jan 2025 00:00:00 GMT" }
  });
  await csvYukle();
  assert.equal(getCSVRows().length, 2);
  assert.equal(getCSVRows()[0].__exorCompact, true);
  assert.equal(getCSVRows()[0]["Maç Sonucu | 1"], "2.10");
  assert.equal(getCSVCols().length, 6);
  assert.equal(getCSVMeta().toplam, 2);
  assert.equal(getCSVMeta().kaynakToplam, 3);
  assert.equal(getCSVMeta().gecerliSkor, 2);
  assert.equal(window.__indexesMeta.rowCount, 2);
  assert.equal(window.exorBacktestSamples.MS1[0], getCSVRows()[0]);
  assert.deepEqual(window.matrixColumns, getCSVCols());
  assert.match(coverage.textContent, /2 futbol maçı/);
});
test("csvYukle cacheOnly skips CSV download when no saved SQLite cache exists", async () => {
  setCSVRows(null);
  let fetched = false;
  globalThis.fetch = async () => { fetched = true; throw new Error("CSV should not be fetched in cacheOnly mode"); };
  await csvYukle({ cacheOnly: true });
  assert.equal(fetched, false);
  assert.equal(getCSVRows(), null);
});

test("csvYukle rejects an unsuccessful HTTP response and still closes progress", async () => {
  setCSVRows(null);
  globalThis.fetch = async () => ({ ok: false, status: 503, headers: { get: () => null } });
  await assert.rejects(csvYukle(), /503/);
  const progress = document.body.children.find(item => item.id === "exor-progress");
  assert.equal(progress.style.display, "none");
});

test("CSV archive rows use packed column dictionaries and preserve named field access", () => {
  setCSVRows(null);
  setCSVCols(["Tarih", "Skor", "Maç Sonucu | 1"]);
  setCSVRows([
    { Tarih: "2025-01-01", Skor: "1-0", "Maç Sonucu | 1": "2.10" },
    { Tarih: "2025-01-02", Skor: "0-0", "Maç Sonucu | 1": "2.10" }
  ]);
  const rows = getCSVRows();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].__exorCompact, true);
  assert.equal(rows[0]["Tarih"], "2025-01-01");
  assert.equal(rows[1]["Skor"], "0-0");
  assert.equal(rows[1]["Maç Sonucu | 1"], "2.10");
  rows[0]["Maç Sonucu | 1"] = "2.25";
  assert.equal(rows[0]["Maç Sonucu | 1"], "2.25");
});

test("csvYukle falls back to the main-thread parser when Worker construction fails", async () => {
  setCSVRows(null);
  const source = [
    "Tarih,Lig/Sezon,Ev Sahibi,Deplasman,Skor,Maç Sonucu | 1",
    "2025-02-01,Test Lig,Ev A,Dep A,1-0,2.10",
    "2025-02-02,Test Lig,Ev B,Dep B,0-0,"
  ].join("\n");
  globalThis.Worker = class {
    constructor() { throw new Error("Worker disabled for fallback test"); }
  };
  globalThis.fetch = async () => ({
    ok: true,
    text: async () => source,
    headers: { get: () => null }
  });

  try {
    await csvYukle();
    assert.equal(getCSVRows().length, 1);
    assert.equal(getCSVRows()[0]["Maç Sonucu | 1"], "2.10");
    assert.equal(getCSVRows()[0].__exorCompact, true);
    assert.equal(getCSVMeta().toplam, 1);
    assert.equal(window.exorBacktestSamples.MS1[0], getCSVRows()[0]);
  } finally {
    delete globalThis.Worker;
  }
});
