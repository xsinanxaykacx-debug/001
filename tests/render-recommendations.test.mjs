import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { renderOneriler } = await import("../dist/js/ui/render-recommendations.js");

function render(markets, archiveRows) {
  const panel = document.createElement("section");
  renderOneriler(panel, {
    isBulk: false,
    shouldRender: true,
    minSampleCount: 1,
    oneriler: [],
    renderItems: [],
    _bulkOneriler: []
  }, {
    firoMarketTone: () => "market-tone",
    archiveRows,
    multiMarketAIPredictions: { status: "ready", markets }
  });
  return panel;
}

test("single-match top five ranks every outcome using full archive frequencies and AI averages", () => {
  const archiveRows = Array.from({ length: 15 }, (_, index) => ({
    "Ms Skor": "1-0",
    "1y Skor": "1-0"
  }));
  const panel = render({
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
      { label: "Var", probability: 0.01 },
      { label: "Yok", probability: 0.99 }
    ] },
    au25: { status: "ready", outcomes: [
      { label: "Alt", probability: 0.10 },
      { label: "Üst", probability: 0.80 }
    ] }
  }, archiveRows);

  const cards = Array.from(panel.querySelectorAll(".recommendation-ai-section .recommendation-item"));
  assert.equal(cards.length, 5);
  const homeWin = cards.find(card =>
    card.querySelector(".recommendation-market")?.textContent === "MS · Maç Sonucu" &&
    card.querySelector(".recommendation-choice")?.textContent === "1"
  );
  assert.ok(homeWin);
  assert.match(homeWin.textContent, /Birleşik: %94,7/);
  assert.match(homeWin.textContent, /EXOR AI: %89,3/);
  assert.match(homeWin.textContent, /Arşiv: %100,0 · 15\/15 maç/);
  assert.match(cards[0].textContent, /KG · Karşılıklı Gol/);
  assert.match(cards[0].textContent, /Birleşik: %99,5/);
  assert.equal(panel.querySelectorAll(":scope > .recommendation-list > .recommendation-item").length, 0);
});

test("AI-only outcomes are not ranked when the comparable archive cohort has no valid scores", () => {
  const panel = render({
    iy: { status: "ready", outcomes: [
      { label: "1", probability: 0.99 },
      { label: "X", probability: 0.005 },
      { label: "2", probability: 0.005 }
    ] }
  }, []);

  assert.equal(panel.querySelectorAll(".recommendation-ai-section .recommendation-item").length, 0);
  assert.match(panel.querySelector(".recommendation-ai-section").textContent,
    /Karşılaştırılabilir arşiv skoru veya AI tahmini bulunamadı/);
});
