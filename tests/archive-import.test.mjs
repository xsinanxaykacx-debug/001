import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
const loader = await import("../dist/js/data/csv-loader.js?v=20261216-persist-clean-cache");
const { auditArchive, normalizeArchiveLeague, mergeArchiveFile, downloadFullArchive } = await import("../dist/js/data/archive-import.js");

test("archive audit counts duplicates, scores, odds coverage and seasons", () => {
  const rows = [
    { "Maç ID": "1", Tarih: "2024-01-01", "Lig/Sezon": "Lig A", "Ev Sahibi": "Ev A", Deplasman: "Dep A", Skor: "1-0", "İY Skor": "1-0", "Maç Sonucu | 1": "2.0", "Maç Sonucu | X": "3.0", "Maç Sonucu | 2": "4.0" },
    { "Maç ID": "1", Tarih: "2024-01-01", "Lig/Sezon": "Lig A", "Ev Sahibi": "Ev A", Deplasman: "Dep A", Skor: "-", "İY Skor": "", "Maç Sonucu | 1": "", "Maç Sonucu | X": "", "Maç Sonucu | 2": "" },
    { "Maç ID": "2", Tarih: "2025-02-01", "Lig/Sezon": "Lig B", "Ev Sahibi": "Ev B", Deplasman: "Dep B", Skor: "2-2", "İY Skor": "", "Maç Sonucu | 1": "1.8", "Maç Sonucu | X": "3.4", "Maç Sonucu | 2": "4.2" }
  ];
  const audit = auditArchive(rows);
  assert.equal(audit.total, 3);
  assert.equal(audit.unique, 2);
  assert.equal(audit.duplicates, 1);
  assert.equal(audit.validScores, 2);
  assert.equal(audit.missingScores, 1);
  assert.equal(audit.complete1X2, 2);
  assert.equal(audit.leagues, 2);
  assert.equal(audit.seasons, 2);
  assert.equal(audit.teams, 4);
  assert.equal(audit.marketPercent.ms1, 50);
  assert.equal(audit.marketPercent.msx, 50);
  assert.equal(audit.marketPercent.ms2, 0);
  assert.equal(audit.marketPercent.under25, 50);
  assert.equal(audit.marketPercent.over25, 50);
  assert.equal(audit.marketPercent.kgYes, 50);
  assert.equal(audit.marketPercent.kgNo, 50);
  assert.equal(audit.marketPercent.iy1, 100);
  assert.deepEqual(audit.years.map(item => item.year), ["2024", "2025"]);
});

test("archive audit recalculates cards from a filtered row subset", () => {
  const filtered = [
    { "Maç ID": "1", "Lig/Sezon": "Lig A", "Ev Sahibi": "Galatasaray", Deplasman: "Dep A", Skor: "2-1", "İY Skor": "1-0",
      "Maç Sonucu | 1": "1.80", "Maç Sonucu | X": "3.20", "Maç Sonucu | 2": "4.20",
      "2,5 Alt/Üst | Alt": "2.10", "2,5 Alt/Üst | Üst": "1.75",
      "Karşılıklı Gol | Var": "1.90", "Karşılıklı Gol | Yok": "1.95" }
  ];
  const audit = auditArchive(filtered);
  assert.equal(audit.total, 1);
  assert.equal(audit.seasons, 0);
  assert.equal(audit.leagues, 1);
  assert.equal(audit.teams, 2);
  assert.equal(audit.marketPercent.ms1, 100);
  assert.equal(audit.marketPercent.under25, 0);
  assert.equal(audit.marketPercent.over25, 100);
  assert.equal(audit.marketPercent.kgYes, 100);
});

test("archive audit extracts seasons and standardizes league names", () => {
  const filtered = [
    { "Maç ID":"1", Tarih:"2024-01-01", "Lig/Sezon":"Türkiye Süper Lig 2023/2024", "Ev Sahibi":"Galatasaray", Deplasman:"Fenerbahçe", Skor:"2-1", "İY Skor":"1-0" },
    { "Maç ID":"2", Tarih:"2024-01-08", "Lig/Sezon":"Türkiye Süper Lig 2023/2024", "Ev Sahibi":"Galatasaray", Deplasman:"Beşiktaş", Skor:"1-1", "İY Skor":"0-0" },
    { "Maç ID":"3", Tarih:"2024-01-15", "Lig/Sezon":"Türkiye Süper Lig 2024/2025", "Ev Sahibi":"Galatasaray", Deplasman:"Trabzonspor", Skor:"3-0", "İY Skor":"2-0" },
    { "Maç ID":"4", Tarih:"2024-01-22", "Lig/Sezon":"UEFA Şampiyonlar Ligi Grup A 2023/2024", "Ev Sahibi":"Galatasaray", Deplasman:"Bayern Münih", Skor:"1-2", "İY Skor":"0-1" }
  ];
  const audit = auditArchive(filtered);
  assert.equal(audit.seasons, 1);
  assert.equal(audit.leagues, 2);
  assert.equal(audit.teams, 5);
});

test("archive league count merges qualifying and cup rounds into base competitions", () => {
  const filtered = [
    { "Lig/Sezon":"UEFA Avrupa Ligi 3. Eleme Turu 2023/2024", "Ev Sahibi":"Galatasaray", Deplasman:"Rangers", Tarih:"2023-08-10", Skor:"1-0" },
    { "Lig/Sezon":"UEFA Avrupa Ligi - Lig Aşaması", "Ev Sahibi":"Galatasaray", Deplasman:"Tottenham", Tarih:"2024-10-10", Skor:"3-2" },
    { "Lig/Sezon":"UEFA Şampiyonlar Ligi Grup A 2023/2024", "Ev Sahibi":"Galatasaray", Deplasman:"Bayern Münih", Tarih:"2023-09-20", Skor:"1-2" },
    { "Lig/Sezon":"UEFA Şampiyonlar Ligi - 2.Eleme Turu", "Ev Sahibi":"Galatasaray", Deplasman:"Molde", Tarih:"2023-08-10", Skor:"2-1" },
    { "Lig/Sezon":"Türkiye - Kupa 5.Tur", "Ev Sahibi":"Galatasaray", Deplasman:"Ankaragücü", Tarih:"2024-01-10", Skor:"2-0" },
    { "Lig/Sezon":"Türkiye Kupa Final", "Ev Sahibi":"Galatasaray", Deplasman:"Fenerbahçe", Tarih:"2024-05-20", Skor:"1-0" }
  ];
  const audit = auditArchive(filtered);
  assert.equal(normalizeArchiveLeague("Türkiye - Kupa 5.Tur"), "Türkiye Kupası");
  assert.equal(normalizeArchiveLeague("Türkiye Kupa Final"), "Türkiye Kupası");
  assert.equal(normalizeArchiveLeague("UEFA Şampiyonlar Ligi Grup A 2023/2024"), "UEFA Şampiyonlar Ligi");
  assert.equal(normalizeArchiveLeague("UEFA Avrupa Ligi 3. Eleme Turu 2023/2024"), "UEFA Avrupa Ligi");
  assert.equal(audit.leagues, 3);
  assert.equal(audit.seasons, 2);
});

test("page startup restores cache or starts the full archive load", async () => {
  const { readFile } = await import("node:fs/promises");
  const main = await readFile(new URL("../dist/js/main.js", import.meta.url), "utf8");
  assert.match(main, /void csvLoader\.csvYukle\(\)/);
  assert.match(main, /void initRustArchivePanel\(\)/);
  assert.doesNotMatch(main, /void archive\.arsivTablosunuYukle\(\)/);
  assert.doesNotMatch(main, /if \(!restored\)/);
});

test("archive CSV merge appends new matches and fills only missing duplicate fields", async () => {
  const initialColumns = ["Maç ID", "Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "Maç Sonucu | 1"];
  loader.setCSVCols(initialColumns);
  loader.setCSVRows([{
    "Maç ID": "100",
    Tarih: "2024-01-01",
    Saat: "15:00",
    "Lig/Sezon": "Test Lig",
    "Ev Sahibi": "Ev",
    Deplasman: "Dep",
    Skor: "1-0",
    "Maç Sonucu | 1": ""
  }]);

  const csv = [
    "Maç ID,Tarih,Saat,Lig/Sezon,Ev Sahibi,Deplasman,Skor,Maç Sonucu | 1",
    "100,2024-01-01,15:00,Test Lig,Ev,Dep,1-0,2.10",
    "101,2024-01-02,17:00,Test Lig,Ev2,Dep2,0-1,3.20"
  ].join("\n");

  const result = await mergeArchiveFile({ text: async () => csv, arrayBuffer: async () => new TextEncoder().encode(csv).buffer });
  const merged = loader.getCSVRows();
  assert.equal(result.imported, 1);
  assert.equal(result.enriched, 1);
  assert.equal(result.total, 2);
  assert.equal(merged[0]["Maç Sonucu | 1"], "2.10");
  assert.equal(merged[1]["Maç ID"], "101");
});

test("archive import keeps scored football matches even when all odds are missing", async () => {
  const columns = ["Maç ID", "Tarih", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "Maç Sonucu | 1"];
  loader.setCSVCols(columns);
  loader.setCSVRows([]);
  const csv = [
    columns.join(","),
    "300,2025-03-01,Test Futbol Ligi,Ev,Dep,1-0,"
  ].join("\n");
  const file = { text: async () => csv, arrayBuffer: async () => new TextEncoder().encode(csv).buffer };
  const first = await mergeArchiveFile(file);
  const second = await mergeArchiveFile(file);
  assert.equal(first.imported, 1);
  assert.equal(second.imported, 0);
  assert.equal(second.duplicateIncoming, 1);
  assert.equal(loader.getCSVRows().length, 1);
});

test("archive import accepts semicolon-delimited Turkish CSV with decimal commas", async () => {
  const columns = ["Maç ID", "Tarih", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "Maç Sonucu | 1"];
  loader.setCSVCols(columns);
  loader.setCSVRows([]);
  const csv = [
    columns.join(";"),
    "500;2025-04-01;Test Ligi;Ev;Dep;2-1;2,35"
  ].join("\n");
  const file = { text: async () => csv, arrayBuffer: async () => new TextEncoder().encode(csv).buffer };
  const result = await mergeArchiveFile(file);
  assert.equal(result.imported, 1);
  assert.equal(loader.getCSVRows()[0]["Maç Sonucu | 1"], "2,35");
});

test("full archive CSV export streams in chunks and preserves UTF-8 BOM, escaping and row order", async () => {
  const columns = ["Maç ID", "Ev Sahibi", "Skor"];
  loader.setCSVCols(columns);
  loader.setCSVRows(Array.from({ length: 5001 }, (_, index) => ({
    "Maç ID": String(index + 1),
    "Ev Sahibi": index === 0 ? 'Ev, "A"' : "Ev " + (index + 1),
    "Skor": index % 2 ? "1-0" : "2-1"
  })));
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const originalDocument = globalThis.document;
  let capturedBlob = null;
  let clicked = false;
  let anchor = null;
  let timerTick = false;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "a");
      anchor = { click() { clicked = true; } };
      return anchor;
    }
  };
  URL.createObjectURL = blob => { capturedBlob = blob; return "blob:exor-test"; };
  URL.revokeObjectURL = () => {};
  const timer = setTimeout(() => { timerTick = true; }, 0);
  try {
    await downloadFullArchive();
    clearTimeout(timer);
    assert.equal(timerTick, true, "export must yield to the event loop while processing large archives");
    assert.equal(clicked, true);
    assert.equal(anchor.download, "firo-birlesik-arsiv-genisletilmis.csv");
    const bytes = new Uint8Array(await capturedBlob.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 3)), [0xEF, 0xBB, 0xBF]);
    const text = new TextDecoder("utf-8").decode(bytes.slice(3));
    const lines = text.split("\r\n");
    assert.equal(lines.length, 5002);
    assert.equal(lines[0], '"Maç ID","Ev Sahibi","Skor"');
    assert.equal(lines[1], '"1","Ev, ""A""","2-1"');
    assert.equal(lines[5001], '"5001","Ev 5001","2-1"');
    assert.equal(text.endsWith("\r\n"), false, "export should not add a trailing line break");
  } finally {
    clearTimeout(timer);
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    globalThis.document = originalDocument;
  }
});
