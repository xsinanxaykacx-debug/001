import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM(`<!doctype html><body>
  <div id="bulletinStatus"></div>
  <div id="bulletinList"></div>
  <div id="bulletinFilters">
    <button id="bulletinLeagueToggle" aria-expanded="false" aria-controls="bulletinLeagueMenu"></button>
    <div id="bulletinLeagueMenu" hidden>
      <input id="bulletinLeagueSearch">
      <button id="bulletinLeagueSelectAll"></button>
      <button id="bulletinLeagueClear"></button>
      <div id="bulletinLeagueOptions"></div>
    </div>
  </div>
  <span id="bulletinLeagueLabel"></span>
  <select id="bulletinLeagueFilter"><option value="">All</option></select>
  <div id="bulkToolbar" style="display:none">
    <div id="bulkProgress" hidden>
      <span id="bulkProgressText">Hazırlanıyor</span>
      <strong id="bulkProgressPercent">0%</strong>
      <div class="bulk-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div id="bulkProgressBar"></div>
      </div>
    </div>
  </div>
  <section id="comparePanel" hidden></section>
</body>`, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const bulletin = await import("../dist/js/mackolik/bulletin.js");

test("live bulletin render highlights live matches and shows odds movement", () => {
  bulletin.setMackolikBultenMaclari([{
    id: "live-1", home: "Home FC", away: "Away FC", league: "Test League", date: "09/12/2026", time: "14:32",
    live: true, odds: { MS1: "2.05", MSX: "3.20", MS2: "4.10" },
    oddsChanges: { MS1: { direction: "down", from: "2.10", to: "2.05" }, MSX: { direction: "up", from: "3.10", to: "3.20" } }
  }]);
  bulletin.mackolikBulteniniGoster();
  const row = document.querySelector(".bulletin-match");
  assert.ok(row.classList.contains("is-live"));
  assert.equal(row.querySelector(".bulletin-match-live").textContent, "Canl\u0131");
  const changes = [...row.querySelectorAll(".bulletin-odds-change")];
  assert.equal(changes.length, 2);
  assert.match(changes[0].textContent, /2\.10.*2\.05/);
  assert.ok(changes[0].classList.contains("odds-down"));
  assert.ok(changes[1].classList.contains("odds-up"));
  assert.equal(document.querySelector(".bulletin-single-analyze").textContent, "Tekli Analiz");
  assert.equal(document.querySelector(".bulletin-pick").getAttribute("title"), "Toplu analize ekle");
});

test("bulletin odds history is matched by event ID and does not invent first-load movements", () => {
  const result = bulletin.mackolikOranDegisimleriniHesapla(
    [{ id: "a", odds: { MS1: "2.10" } }],
    [{ id: "a", odds: { MS1: "2.05" } }, { id: "b", odds: { MS1: "1.90" } }]
  );
  assert.deepEqual(result[0].oddsChanges.MS1, { direction: "down", from: "2.10", to: "2.05" });
  assert.deepEqual(result[1].oddsChanges, {});
});

test("bulletin compare buttons open a two-match comparison and close resets selection", () => {
  bulletin.setMackolikBultenMaclari([
    { id: "cmp-1", home: "First Home", away: "First Away", league: "Test", time: "10:00", odds: { MS1: "2.10", MSX: "3.20" } },
    { id: "cmp-2", home: "Second Home", away: "Second Away", league: "Test", time: "11:00", odds: { MS1: "2.50", MS2: "4.00" } }
  ]);
  bulletin.mackolikBulteniniGoster();
  const buttons = [...document.querySelectorAll(".compare-match-button")];
  assert.equal(buttons.length, 2);
  buttons[0].click();
  assert.equal(buttons[0].textContent, "1. Maç");
  assert.equal(document.getElementById("comparePanel").hidden, true);
  buttons[1].click();
  const panel = document.getElementById("comparePanel");
  assert.equal(panel.hidden, false);
  assert.match(panel.textContent, /First Home - First Away/);
  assert.match(panel.textContent, /Second Home - Second Away/);
  panel.querySelector(".compare-close").click();
  assert.equal(panel.hidden, true);
  assert.equal(document.querySelectorAll(".compare-match-button.is-selected").length, 0);
});

test("bulletin league filter supports selecting multiple leagues", () => {
  bulletin.setMackolikBultenMaclari([
    { id: "league-1", home: "A", away: "B", league: "İngiltere - Premier Lig", time: "10:00", odds: {} },
    { id: "league-2", home: "C", away: "D", league: "İspanya - LaLiga", time: "11:00", odds: {} },
    { id: "league-3", home: "E", away: "F", league: "İtalya - Serie A", time: "12:00", odds: {} }
  ]);
  bulletin.mackolikBultenFiltreleriniKur();

  const options = [...document.querySelectorAll(".bulletin-league-option input")];
  assert.equal(options.length, 3);
  options[0].checked = true;
  options[0].dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  options[2].checked = true;
  options[2].dispatchEvent(new dom.window.Event("change", { bubbles: true }));

  assert.equal(document.querySelectorAll(".bulletin-match").length, 2);
  assert.match(document.querySelector(".bulletin-group").textContent, /Premier Lig|Serie A/);
  assert.equal(document.getElementById("bulletinLeagueLabel").textContent, "2 lig seçildi");
});

test("bulk toolbar exposes a dedicated progress indicator", () => {
  const html = document.documentElement.outerHTML;
  assert.equal(document.getElementById("bulkProgress").hidden, true);
  assert.ok(document.getElementById("bulkProgressBar"));
  assert.ok(document.getElementById("bulkProgressPercent"));
});
