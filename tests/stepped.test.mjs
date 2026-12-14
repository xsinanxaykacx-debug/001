import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = {};
const stepped = await import("../dist/js/analysis/stepped.js");
const { cols, gruplar } = await import("../dist/js/analysis/groups.js");
const matcher = await import("../dist/js/analysis/matcher.js");
const sampleRows = [
  { "Maç ID": "a", Tarih: "2025-01-01", Saat: "15:00", "Lig/Sezon": "Test", "Ev Sahibi": "A", Deplasman: "B", Skor: "1-0", "İY Skor": "1-0", [cols.MS1]: "2.00" },
  { "Maç ID": "b", Tarih: "2025-01-02", Saat: "15:00", "Lig/Sezon": "Test", "Ev Sahibi": "C", Deplasman: "D", Skor: "0-1", "İY Skor": "0-0", [cols.MS1]: "2.00" },
  { "Maç ID": "c", Tarih: "2025-01-03", Saat: "15:00", "Lig/Sezon": "Test", "Ev Sahibi": "E", Deplasman: "F", Skor: "2-0", "İY Skor": "1-0", [cols.MS1]: "2.05" }
];
test("setArsivSatirlari de-duplicates by match ID and retains first occurrence", () => {
  const result = stepped.setArsivSatirlari([sampleRows[0], { ...sampleRows[0], Skor: "9-0" }, sampleRows[1]]);
  assert.equal(result.length, 2); assert.equal(result[0].Skor, "1-0");
});
test("kesisim handles null seed and intersects using the smaller set", () => {
  assert.deepEqual([...stepped.kesisim(null, new Set([1, 2]))], [1, 2]);
  assert.deepEqual([...stepped.kesisim(new Set([1, 2, 3]), new Set([2, 3, 4]))].sort(), [2, 3]);
});
test("beklenenSonuc resolves the expected outcome for a market key", () => {
  const map = stepped.setGrupByKey(gruplar);
  assert.equal(stepped.beklenenSonuc("MS1", map), "1"); assert.equal(stepped.beklenenSonuc("MSX", map), "X");
  assert.equal(stepped.beklenenSonuc("UNKNOWN", map), "");
});
test("hazirlaOranIndeksleri creates exact and tolerance candidate sets", () => {
  stepped.setArsivSatirlari(sampleRows);
  const indexes = stepped.hazirlaOranIndeksleri({ aktifKeys: ["MS1"], targets: { MS1: 2 }, cols, sayiAl: matcher.sayiAl,
    oranUygunMu: matcher.oranUygunMu, altSinir: matcher.altSinir, ustSinir: matcher.ustSinir });
  assert.deepEqual([...indexes.get("MS1").exact], [0, 1]); assert.deepEqual([...indexes.get("MS1").near], [0, 1, 2]);
});
test("kayitSonucuOlustur reports subset, exact method and realized sample", () => {
  stepped.setArsivSatirlari(sampleRows); const groupByKey = stepped.setGrupByKey(gruplar);
  const result = stepped.kayitSonucuOlustur(["MS1"], new Set([0, 1]), new Set([0, 1, 2]), { grupByKey: groupByKey, gruplar, cols, targets: { MS1: 2 } });
  assert.deepEqual(result.subset, ["MS1"]); assert.equal(result.method, "Birebir"); assert.equal(result.matchCount, 2);
  assert.equal(result.keyStats[0].valid, 2); assert.equal(result.keyStats[0].hits, 1); assert.equal(result.keyStats[0].percent, 50);
});
test("kayitSonucuOlustur uses tolerance matches only when exact set is empty", () => {
  stepped.setArsivSatirlari(sampleRows); const groupByKey = stepped.setGrupByKey(gruplar);
  const result = stepped.kayitSonucuOlustur(["MS1"], new Set(), new Set([2]), { grupByKey: groupByKey, gruplar, cols, targets: { MS1: 2 } });
  assert.equal(result.method, "±0,05 tolerans"); assert.equal(result.matchCount, 1);
});
test("empty exact and tolerance sets produce no result", () => {
  stepped.setArsivSatirlari(sampleRows);
  assert.equal(stepped.kayitSonucuOlustur(["MS1"], new Set(), new Set(), { grupByKey: stepped.setGrupByKey(gruplar), gruplar, cols, targets: { MS1: 2 } }), null);
});
