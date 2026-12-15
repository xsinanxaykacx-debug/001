import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body><div id='cards'></div><div id='commonMarketMatches'></div></body>");
globalThis.document = dom.window.document;
globalThis.window = dom.window;
window.kartlariGoster = (_rows, _label, context) => {
  context.marketCardsEl.replaceChildren();
  context.marketCardsEl.style.display = "grid";
};

const { renderMarketResults } = await import("../dist/js/ui/render-match-results.js");
const { calculateCompetitionPerformance } = await import("../dist/js/analysis/competition-performance.js");

const rows = [
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "2-1" },
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Beşiktaş", "Deplasman": "Galatasaray", "Skor": "1-0" },
  { "Lig/Sezon": "Türkiye Süper Lig 2024/25", "Ev Sahibi": "Trabzonspor", "Deplasman": "Fenerbahçe", "Skor": "2-2" },
  { "Lig/Sezon": "Türkiye Süper Lig 2023/24", "Ev Sahibi": "Beşiktaş", "Deplasman": "Fenerbahçe", "Skor": "4-1" }
];

test("analysis cards render exact league-season historical goal and BTTS frequencies", () => {
  const host = document.getElementById("cards");
  const performance = {
    ...calculateCompetitionPerformance({
      rows, leagueSeason: "Türkiye Süper Lig 2024/25", homeTeam: "Beşiktaş", awayTeam: "Fenerbahçe"
    }),
    homeTeam: "Beşiktaş",
    awayTeam: "Fenerbahçe"
  };
  renderMarketResults({
    marketSonuclari: [], gruplar: [], marketCardsEl: host,
    marjdanArindirilmisOlasiliklar: null, targets: {}, aktifKeys: [],
    adaylar: [], tekilMap: new Map(), ortakOranAnalizi: () => null,
    competitionPerformance: performance
  });
  assert.match(host.textContent, /Lig \/ Sezon Geçmiş Performansı/);
  assert.match(host.textContent, /Türkiye Süper Lig 2024\/25/);
  assert.match(host.textContent, /1,5 Alt \/ Üst/);
  assert.match(host.textContent, /KG Var/);
  assert.equal(host.style.display, "grid");
});

test("cards explain when exact league-season and team context is missing", () => {
  const host = document.getElementById("cards");
  renderMarketResults({
    marketSonuclari: [], gruplar: [], marketCardsEl: host,
    marjdanArindirilmisOlasiliklar: null, targets: {}, aktifKeys: [],
    adaylar: [], tekilMap: new Map(), ortakOranAnalizi: () => null,
    competitionPerformance: { status: "MISSING_CONTEXT", reason: "Tam Lig/Sezon bilgisi gerekli." }
  });
  assert.match(host.textContent, /Tam Lig\/Sezon bilgisi gerekli/);
});
