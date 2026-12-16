import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { renderOneriler } = await import("../dist/js/ui/render-recommendations.js");

function render(oneriler, markets) {
  const panel = document.createElement("section");
  renderOneriler(panel, {
    isBulk: false,
    shouldRender: true,
    minSampleCount: 1,
    oneriler,
    renderItems: [],
    _bulkOneriler: []
  }, {
    firoMarketTone: () => "market-tone",
    multiMarketAIPredictions: { status: "ready", markets }
  });
  return panel;
}

test("single-match top five ranks only outcomes with both archive and AI probabilities", () => {
  const panel = render([
    { market: "MS · Maç Sonucu", choice: "1", percent: 93.3, count: 15 },
    { market: "İY · İlk Yarı Sonucu", choice: "1", percent: 70, count: 100 },
    { market: "KG · Karşılıklı Gol", choice: "Var", percent: 20, count: 100 },
    { market: "2,5 Alt / Üst", choice: "Üst", percent: 40, count: 100 }
  ], {
    ms: { status: "ready", outcomes: [
      { label: "1", probability: 0.893 },
      { label: "X", probability: 0.078 },
      { label: "2", probability: 0.029 }
    ] },
    iy: { status: "ready", outcomes: [
      { label: "1", probability: 0.60 },
      { label: "X", probability: 0.99 },
      { label: "2", probability: 0.98 }
    ] },
    kg: { status: "ready", outcomes: [
      { label: "Var", probability: 0.90 },
      { label: "Yok", probability: 0.99 }
    ] },
    au25: { status: "ready", outcomes: [
      { label: "Alt", probability: 0.10 },
      { label: "Üst", probability: 0.80 }
    ] }
  });

  const cards = Array.from(panel.querySelectorAll(".recommendation-ai-section .recommendation-item"));
  assert.equal(cards.length, 4);
  assert.match(cards[0].textContent, /MS · Maç Sonucu/);
  assert.match(cards[0].textContent, /Birleşik: %91,3/);
  assert.match(cards[0].textContent, /EXOR AI: %89,3/);
  assert.match(cards[0].textContent, /Arşiv: %93,3/);
  assert.match(cards[0].textContent, /İY · İlk Yarı Sonucu/);
  assert.match(cards[0].textContent, /Birleşik: %65,0/);
  assert.match(cards[0].textContent, /EXOR AI: %60,0/);
  assert.match(cards[0].textContent, /Arşiv: %70,0/);
  assert.match(cards[1].textContent, /2,5 Alt \/ Üst/);
  assert.match(cards[1].textContent, /Birleşik: %60,0/);
  assert.match(cards[2].textContent, /KG · Karşılıklı Gol/);
  assert.match(cards[2].textContent, /Birleşik: %55,0/);
});

test("single-match top five does not rank AI-only outcomes without archive data", () => {
  const panel = render([], {
    iy: { status: "ready", outcomes: [
      { label: "1", probability: 0.99 },
      { label: "X", probability: 0.005 },
      { label: "2", probability: 0.005 }
    ] }
  });

  assert.equal(panel.querySelectorAll(".recommendation-ai-section .recommendation-item").length, 0);
  assert.match(panel.querySelector(".recommendation-ai-section").textContent,
    /Arşiv ve EXOR AI verisi birlikte bulunan tercih yok/);
});
