import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const progress = await import("../dist/js/ui/progress.js?progress-visibility-tests");

function visibility(value) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value
  });
}

test("progress depth keeps the bar open until the outer operation finishes", () => {
  progress.showProgress("Dış işlem", 10);
  progress.showProgress("İç işlem", 5);
  const root = document.getElementById("exor-progress");
  assert.equal(root.style.display, "block");
  progress.hideProgress();
  assert.equal(root.style.display, "block");
  progress.hideProgress();
  assert.equal(root.style.display, "none");
});

test("hidden tabs resolve progress waits immediately", async () => {
  visibility("hidden");
  await progress.updateProgress(2, 4, "Gizli sekme");
  assert.equal(document.getElementById("exor-progress-text").textContent, "50% · Gizli sekme");
});

test("switching to another tab releases a pending animation-frame wait", async () => {
  visibility("visible");
  let frameCallback;
  let cancelledFrame = null;
  globalThis.requestAnimationFrame = callback => {
    frameCallback = callback;
    return 73;
  };
  globalThis.cancelAnimationFrame = id => { cancelledFrame = id; };

  const pending = progress.updateProgress(1, 2, "Devam ediyor");
  visibility("hidden");
  document.dispatchEvent(new window.Event("visibilitychange"));
  await pending;

  assert.equal(typeof frameCallback, "function");
  assert.equal(cancelledFrame, 73);
});

test("visible progress waits finish on the next animation frame", async () => {
  visibility("visible");
  let frameCallback;
  globalThis.requestAnimationFrame = callback => {
    frameCallback = callback;
    return 74;
  };
  globalThis.cancelAnimationFrame = () => {};

  const pending = progress.updateProgress(3, 3, "Tamamlandı");
  assert.equal(typeof frameCallback, "function");
  frameCallback();
  await pending;
  assert.equal(document.getElementById("exor-progress-text").textContent, "100% · Tamamlandı");
});

test("progress can render an indeterminate state without a total", async () => {
  visibility("hidden");
  progress.showProgress("Yükleniyor");
  const root = document.getElementById("exor-progress");
  assert.equal(root.classList.contains("is-indeterminate"), true);
  await progress.updateProgress(0, 0, "Bekleniyor");
  assert.equal(root.classList.contains("is-indeterminate"), true);
  progress.hideProgress();
});


test("visible progress has a timeout fallback when animation frames are unavailable", async () => {
  visibility("visible");
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
  await progress.updateProgress(1, 1, "Zaman aşımı yedeği");
  assert.equal(document.getElementById("exor-progress-text").textContent, "100% · Zaman aşımı yedeği");
});
