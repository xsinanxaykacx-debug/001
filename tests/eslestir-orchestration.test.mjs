import test from "node:test";
import assert from "node:assert/strict";

class FakeElement {
  constructor() { this.value = ""; this.textContent = ""; this.className = ""; this.style = {}; this.children = []; this.dataset = {}; }
  replaceChildren(...children) { this.children = [...children]; }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute() {}
  getAttribute() { return ""; }
  addEventListener() {}
}
const elements = new Map();
for (const id of ["durum", "theadRow", "marketAnalysisCards", "istatistikler", "genelBakis", "sayfalama"]) elements.set(id, new FakeElement());
const tbody = new FakeElement();
globalThis.window = {
  addEventListener() {},
  EXOR: { score: {
    trLower: value => String(value ?? "").toLocaleLowerCase("tr-TR"),
    skorNormalize: value => String(value ?? "").trim()
  } },
  aktifCsvKutulariniAl: () => []
};
globalThis.document = {
  addEventListener() {},
  getElementById: id => elements.get(id) || null,
  querySelector: selector => selector === "#sonucTablosu tbody" ? tbody : null,
  querySelectorAll: () => []
};
const memory = new Map();
globalThis.localStorage = { getItem: key => memory.get(key) || null, setItem: (key, value) => memory.set(key, String(value)), removeItem: key => memory.delete(key) };
const { eslestir } = await import("../dist/js/analysis/eslestir.js");

test("eslestir stops before loading the archive when no odds or filters are entered", async () => {
  await eslestir();
  assert.match(elements.get("durum").textContent, /En az bir oran veya filtre kriteri girin/);
  assert.deepEqual(tbody.children, []);
});
