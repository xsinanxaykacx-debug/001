import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
globalThis.window = {};
class FakeElement {
  constructor(value = "") { this.value = value; this.checked = false; this.id = ""; this.textContent = ""; this.children = []; }
  replaceChildren(...items) { this.children = [...items]; }
  appendChild(item) { this.children.push(item); return item; }
}
const elements = new Map([
  ["savedFilterName", new FakeElement("Hafta sonu")],
  ["savedFilterSelect", new FakeElement("")],
  ["savedFilterStatus", new FakeElement("")],
  ["filterLig", new FakeElement("Türkiye Süper Lig")],
  ["oddInput", new FakeElement("2.10")]
]);
const refChecks = [Object.assign(new FakeElement(), { id: "chk_MS1", checked: true }), Object.assign(new FakeElement(), { id: "chk_MSX", checked: false })];
globalThis.document = {
  getElementById: id => elements.get(id) || null,
  createElement: () => new FakeElement(),
  querySelectorAll: selector => selector === ".ref-check:checked" ? refChecks.filter(item => item.checked) : selector === ".ref-check" ? refChecks : []
};
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.has(key) ? storage.get(key) : null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
};
const matrix = await import("../dist/js/filters/matrix.js");
const saved = await import("../dist/js/filters/saved.js");
matrix.CSV_KUTU_MAP.clear();
matrix.CSV_KUTU_MAP.set("oddInput", "Maç Sonucu | 1");

test("saved filter reader safely handles malformed JSON and invalid records", () => {
  storage.set(saved.KAYITLI_FILTR_KEY, "{bad json");
  assert.deepEqual(saved.kayitliFiltreleriOku(), []);
  storage.set(saved.KAYITLI_FILTR_KEY, JSON.stringify([null, {}, { id: "ok", name: "Valid" }]));
  assert.deepEqual(saved.kayitliFiltreleriOku(), [{ id: "ok", name: "Valid" }]);
});
test("saved filter captures, applies and deletes form, odds and market selections", () => {
  storage.delete(saved.KAYITLI_FILTR_KEY);
  elements.get("savedFilterName").value = "Hafta sonu";
  elements.get("filterLig").value = "Türkiye Süper Lig";
  elements.get("oddInput").value = "2.10";
  refChecks[0].checked = true; refChecks[1].checked = false;
  saved.kayitliFiltreKaydet();
  const stored = saved.kayitliFiltreleriOku();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].fields.filterLig, "Türkiye Süper Lig");
  assert.equal(stored[0].csvFields["Maç Sonucu | 1"], "2.10");
  assert.deepEqual(stored[0].refChecks, ["chk_MS1"]);
  const id = String(stored[0].id);
  elements.get("filterLig").value = "";
  elements.get("oddInput").value = "";
  refChecks[0].checked = false;
  saved.kayitliFiltreUygula(id);
  assert.equal(elements.get("filterLig").value, "Türkiye Süper Lig");
  assert.equal(elements.get("oddInput").value, "2.10");
  assert.equal(refChecks[0].checked, true);
  assert.equal(refChecks[1].checked, false);
  assert.equal(storage.get("exor_aktif_analiz_filtre_v1"), id);
  saved.kayitliFiltreSil();
  assert.deepEqual(saved.kayitliFiltreleriOku(), []);
  assert.equal(storage.has("exor_aktif_analiz_filtre_v1"), false);
});
test("saved filter cannot be stored without a name", () => {
  elements.get("savedFilterName").value = " ";
  saved.kayitliFiltreKaydet();
  assert.match(elements.get("savedFilterStatus").textContent, /isim ver/);
});


test("preset bar and module are removed while saved-filter controls and module remain", () => {
  const html = readFileSync(new URL("../dist/oran.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("../dist/js/main.js", import.meta.url), "utf8");
  assert.doesNotMatch(html, /presetBar|presetCustom|presetStatus|presets\.css/);
  assert.match(html, /class="saved-filter-tools"/);
  assert.match(html, /id="savedFilterSelect"/);
  assert.match(main, /filters\/saved\.js/);
  assert.match(main, /window\.kayitliFiltreKaydet/);
  assert.equal(existsSync(new URL("../dist/js/filters/presets.js", import.meta.url)), false);
  assert.equal(existsSync(new URL("../dist/css/presets.css", import.meta.url)), false);
});
