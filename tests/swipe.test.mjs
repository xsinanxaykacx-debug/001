import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { enableSwipe } from "../dist/js/ui/swipe.js";

function touch(element, type, x, y) {
  const event = new element.ownerDocument.defaultView.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, type === "touchstart" ? "touches" : "changedTouches", { value: [{ clientX: x, clientY: y }] });
  element.dispatchEvent(event);
}

test("swipe left advances and swipe right goes back", () => {
  const dom = new JSDOM("<div id='target'></div>");
  const element = dom.window.document.getElementById("target");
  const calls = [];
  const cleanup = enableSwipe(element, () => calls.push("next"), () => calls.push("previous"));
  touch(element, "touchstart", 180, 40); touch(element, "touchend", 100, 42);
  touch(element, "touchstart", 90, 40); touch(element, "touchend", 160, 41);
  assert.deepEqual(calls, ["next", "previous"]);
  cleanup();
});

test("vertical movement and short horizontal movement are ignored", () => {
  const dom = new JSDOM("<div id='target'></div>");
  const element = dom.window.document.getElementById("target");
  let calls = 0;
  const cleanup = enableSwipe(element, () => calls++, () => calls++);
  touch(element, "touchstart", 100, 10); touch(element, "touchend", 130, 100);
  touch(element, "touchstart", 100, 10); touch(element, "touchend", 130, 12);
  assert.equal(calls, 0);
  cleanup();
});

test("re-enabling swipe replaces listeners and cleanup disables them", () => {
  const dom = new JSDOM("<div id='target'></div>");
  const element = dom.window.document.getElementById("target");
  let first = 0, second = 0;
  enableSwipe(element, () => first++, () => first++);
  const cleanup = enableSwipe(element, () => second++, () => second++);
  touch(element, "touchstart", 120, 20); touch(element, "touchend", 40, 20);
  cleanup();
  touch(element, "touchstart", 120, 20); touch(element, "touchend", 40, 20);
  assert.equal(first, 0);
  assert.equal(second, 1);
});

test("mobile stylesheet provides card layout, single-column analysis and touch-sized controls", () => {
  const css = readFileSync(new URL("../dist/css/mobile.css", import.meta.url), "utf8");
  const html = readFileSync(new URL("../dist/oran.html", import.meta.url), "utf8");
  assert.match(css, /@media\s*\(max-width:\s*640px\)/);
  assert.match(css, /\.bulletin-match\s*\{/);
  assert.match(css, /\.market-analysis-grid, \.recommendation-list/);
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(html, /css\/mobile\.css/);
});
