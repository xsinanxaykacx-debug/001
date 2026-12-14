import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body><section id='panel' hidden></section></body>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const compare = await import("../dist/js/analysis/compare.js");

test("compareMatches separates common and unique markets and ranks odds high in both matches", () => {
  const result = compare.compareMatches(
    { id: "1", home: "A", away: "B", league: "League 1", odds: { MS1: "2.10", MSX: "3.20", KGVar: "1.80", A25Ust: "2.60", MS2: "bad" } },
    { id: "2", home: "C", away: "D", league: "League 2", odds: { MS1: "2.50", MSX: "1.95", MS2: "4.10", A25Ust: "3.00" } }
  );
  assert.deepEqual(result.common.map(item => item.key).sort(), ["A25Ust", "MS1", "MSX"]);
  assert.deepEqual(result.only1.map(item => item.key), ["KGVar"]);
  assert.deepEqual(result.only2.map(item => item.key), ["MS2"]);
  assert.deepEqual(result.best.map(item => item.key), ["A25Ust", "MS1"]);
  assert.equal(result.match1.name, "A - B");
  assert.equal(result.highOddsThreshold, 2);
});

test("compareMatches ignores invalid odds and returns empty groups for empty markets", () => {
  const result = compare.compareMatches({ home: "A", away: "B", odds: { MS1: "", MSX: "NaN" } }, { home: "C", away: "D", odds: {} });
  assert.deepEqual(result.common, []);
  assert.deepEqual(result.only1, []);
  assert.deepEqual(result.only2, []);
  assert.deepEqual(result.best, []);
});

test("renderComparePanel renders side-by-side matches, common markets, differences and best rows", () => {
  const panel = document.getElementById("panel");
  const result = compare.compareMatches(
    { home: "A", away: "B", league: "League A", odds: { MS1: "2.10", MSX: "3.20", KGVar: "1.80" } },
    { home: "C", away: "D", league: "League B", odds: { MS1: "2.50", MSX: "3.10", MS2: "4.10" } }
  );
  compare.renderComparePanel(panel, result);
  assert.equal(panel.hidden, false);
  assert.equal(panel.querySelectorAll(".compare-match-name").length, 2);
  assert.equal(panel.querySelectorAll(".compare-common").length, 2);
  assert.ok(panel.querySelector(".compare-different"));
  assert.ok(panel.querySelector(".compare-best"));
  assert.match(panel.textContent, /Yalnızca ilk maçta bulunan marketler/);
  assert.match(panel.textContent, /Yalnızca ikinci maçta bulunan marketler/);
});

test("compare panel close button hides the panel and emits reset event", () => {
  const panel = document.getElementById("panel");
  let closed = 0;
  panel.addEventListener("compare:close", () => { closed += 1; });
  compare.renderComparePanel(panel, compare.compareMatches({ home: "A", away: "B", odds: { MS1: "2.1" } }, { home: "C", away: "D", odds: { MS1: "2.2" } }));
  panel.querySelector(".compare-close").click();
  assert.equal(panel.hidden, true);
  assert.equal(closed, 1);
  assert.equal(panel.children.length, 0);
});

test("compare panel, module bridge and comparison highlight styles are wired into the app", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../dist/oran.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("../dist/js/main.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../dist/css/compare.css", import.meta.url), "utf8");
  assert.match(html, /id="comparePanel"/);
  assert.match(html, /css\/compare\.css/);
  assert.match(main, /analysis\/compare\.js/);
  assert.match(css, /compare-common/);
  assert.match(css, /compare-different/);
  assert.match(css, /compare-best/);
});
