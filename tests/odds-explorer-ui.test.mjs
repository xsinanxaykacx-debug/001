import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const explorer = await import("../dist/js/analysis/odds-explorer.js");
const dom = new JSDOM(`<!doctype html><body>
  <div id="archiveStatus"></div><span id="connectionState"></span>
  <span id="archiveMatches"></span><span id="marketCount"></span>
  <select id="marketSelect"></select>
  <input id="oddsSearch" disabled>
  <span id="distinctCount"></span><span id="valueCount"></span><span id="listFoot"></span>
  <table><tbody id="oddsList"></tbody></table>
  <span id="selectedMarketName"></span>
  <div id="selectionPanel"></div><div id="marketDistributions"></div>
  <span id="groupCount"></span>
</body>`, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const marketNames = [
  "Maç Sonucu | 1", "Maç Sonucu | X", "Maç Sonucu | 2",
  "Karşılıklı Gol | Var", "Karşılıklı Gol | Yok"
];
let failSample = false;
let failHealth = false;
const calls = [];
globalThis.fetch = async url => {
  const parsed = new URL(url);
  const path = parsed.pathname + parsed.search;
  calls.push(path);
  let payload;
  let status = 200;
  if (path === "/api/health") {
    payload = failHealth ? { error: "API kapalı" } : { status: "ok" };
    if (failHealth) status = 503;
  } else if (path === "/api/archive/meta") {
    payload = { matches: 3, normalized_odds: 9 };
  } else if (path === "/api/markets") {
    payload = marketNames.map((name, index) => ({ name, ordinal: index + 1, searchable: true }));
  } else if (path === "/api/source-columns") {
    payload = [{ name: "Ms Skor" }, { name: "İY Skor" }, ...marketNames.map(name => ({ name }))];
  } else if (path.startsWith("/api/oran-kesif/frequency")) {
    payload = [
      { odds: "2.10", score: "2-0", matches: 2 },
      { odds: "3.20", score: "1-1", matches: 1 }
    ];
  } else if (path.startsWith("/api/oran-kesif/sample")) {
    if (failSample) {
      status = 500;
      payload = { error: "Örneklem sorgusu başarısız" };
    } else {
      payload = {
        total: 2,
        matches: [
          { score: "2-0", ht_score: "1-0", odds: [
            { market: "Maç Sonucu | 1", value: 2.1 },
            { market: "Maç Sonucu | X", value: 3.4 },
            { market: "Maç Sonucu | 2", value: 4.2 },
            { market: "Karşılıklı Gol | Var", value: 1.7 }
          ] },
          { score: "1-1", ht_score: "0-0", odds: [
            { market: "Maç Sonucu | 1", value: 2.1 },
            { market: "Maç Sonucu | X", value: 3.4 },
            { market: "Maç Sonucu | 2", value: 4.2 },
            { market: "Karşılıklı Gol | Var", value: 1.7 }
          ] }
        ]
      };
    }
  } else {
    status = 404;
    payload = { error: "Bilinmeyen test yolu" };
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
};

test("Oran Keşfi initializes archive metadata, market selector and frequency list", async () => {
  await explorer.initialize();
  await explorer.loadMarket("Maç Sonucu | 1");
  assert.equal(document.getElementById("archiveMatches").textContent, "3");
  assert.equal(document.getElementById("marketSelect").options.length, 5);
  assert.equal(document.getElementById("marketSelect").disabled, false);
  assert.equal(document.getElementById("distinctCount").textContent, "2");
  assert.equal(document.querySelectorAll("#oddsList tr[data-odds]").length, 2);
  assert.match(document.getElementById("archiveStatus").textContent, /farklı oran değeri/);
  assert.ok(calls.includes("/api/health"));
  assert.ok(calls.some(path => path.startsWith("/api/oran-kesif/frequency?ordinal=1")));
});

test("Oran Keşfi search filters the visible odds without changing source frequency rows", async () => {
  const search = document.getElementById("oddsSearch");
  search.value = "2,1";
  search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.equal(document.querySelectorAll("#oddsList tr[data-odds]").length, 1);
  assert.equal(document.querySelector("#oddsList tr[data-odds]").dataset.odds, "2.10");
  assert.equal(document.getElementById("valueCount").textContent, "1 / 2");
  search.value = "";
  search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.equal(document.querySelectorAll("#oddsList tr[data-odds]").length, 2);
});

test("selecting an odds value renders the selected market result and other-market distributions", async () => {
  await explorer.selectOdds("2.10");
  const panel = document.getElementById("selectionPanel");
  assert.match(panel.textContent, /Maç Sonucu \| 1/);
  assert.match(panel.textContent, /2 eşleşen maç/);
  assert.match(panel.textContent, /Seçilen marketin sonuç dağılımı/);
  assert.match(panel.textContent, /Maç sonucu dağılımı/);
  assert.match(document.getElementById("marketDistributions").textContent, /Karşılıklı Gol/);
  assert.match(document.getElementById("archiveStatus").textContent, /2 maç Rust motorunda analiz edildi/);
});

test("changing the selected market queries its own Rust ordinal", async () => {
  await explorer.loadMarket("Maç Sonucu | X");
  assert.equal(document.getElementById("selectedMarketName").textContent, "Maç Sonucu | X");
  assert.ok(calls.some(path => path.startsWith("/api/oran-kesif/frequency?ordinal=2")));
});

test("sample query failures are shown as an error without crashing the explorer", async () => {
  failSample = true;
  await explorer.selectOdds("3.20");
  assert.ok(document.getElementById("archiveStatus").classList.contains("error"));
  assert.match(document.getElementById("archiveStatus").textContent, /Örneklem sorgusu başarısız/);
  failSample = false;
});

test("Rust initialization failure renders a readable connection error", async () => {
  failHealth = true;
  await explorer.initialize();
  assert.ok(document.getElementById("archiveStatus").classList.contains("error"));
  assert.match(document.getElementById("archiveStatus").textContent, /API kapalı/);
  assert.match(document.getElementById("selectionPanel").textContent, /Rust arşiv bağlantısı kurulamadı/);
});
