import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const history = await readFile(new URL("dist/js/ui/render-history.js", root), "utf8");
const bulletin = await readFile(new URL("dist/js/mackolik/bulletin.js", root), "utf8");
const main = await readFile(new URL("dist/js/main.js", root), "utf8");
const html = await readFile(new URL("dist/oran.html", root), "utf8");

test("analysis history uses IndexedDB when the EXOR folder is not connected", () => {
  assert.ok(history.includes('indexedDB.open(HISTORY_DB_NAME,1)'));
  assert.ok(history.includes('objectStore(HISTORY_DB_STORE).put(value,HISTORY_DB_KEY)'));
  assert.ok(history.includes('await writeHistoryFallback(EXOR_ANALIZ_GECMISI_CACHE)'));
  assert.ok(history.includes('await readHistoryFallback()'));
});

test("bulk analysis waits for its history save and loads the cache-busted module", () => {
  assert.ok(bulletin.includes('await exorAnalizTopluGecmisineEkle(secilenler'));
  assert.ok(main.includes('./ui/render-history.js?v=20261211-33'));
  assert.match(html, /js\/main\.js\?v=\d{8}-[a-z0-9-]+/i);
});
