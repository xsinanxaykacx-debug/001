import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const main = await readFile(new URL("dist/js/main.js", root), "utf8");
const bulletin = await readFile(new URL("dist/js/mackolik/bulletin.js", root), "utf8");
const html = await readFile(new URL("dist/oran.html", root), "utf8");

test("bulk analysis runs in the current page without opening a runner tab", () => {
  assert.match(main, /mackolik\/bulletin\.js\?v=/);
  assert.match(html, /js\/main\.js\?v=/);
  assert.ok(bulletin.includes("export async function mackolikSecilenleriTopluAnalizEt()"));
  assert.ok(bulletin.includes("const secilenler=MACKOLIK_BULTEN_MACLARI.filter"));
  assert.ok(bulletin.includes("runButton.disabled=true"));
  assert.ok(bulletin.includes("await mackolikBultenMaciniSec(match"));
  assert.ok(bulletin.includes("await exorAnalizTopluGecmisineEkle"));
  assert.ok(!bulletin.includes("window.open("));
  assert.ok(!bulletin.includes("bulkRunner"));
  assert.ok(!main.includes("bulkRunner"));
  assert.ok(!main.includes("exor_bulk_analysis_job_v1"));
});

test("bulk selection remains capped at 25 matches", () => {
  assert.ok(bulletin.includes("MACKOLIK_SECILI_MACLAR.size >= 25"));
});
