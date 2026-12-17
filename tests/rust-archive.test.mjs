import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM(`<!doctype html><body><div id="rustArchiveStatus"></div></body>`, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const archive = await import("../dist/js/data/rust-archive.js");

test("archive source query always includes stable pagination and sort parameters", () => {
  const params = archive.buildSourceQuery();
  assert.equal(params.get("sort_ordinal"), "0");
  assert.equal(params.get("direction"), "desc");
  assert.equal(params.get("limit"), "500");
  assert.equal(params.get("offset"), "0");
});

test("archive odds columns recognize Turkish aliases and ignore match identity columns", () => {
  const columns = archive.getArchiveOddsColumns([
    { name: "Tarih", ordinal: 0 },
    { name: "Maç Sonucu | 1", ordinal: 1 },
    { name: "Maç Sonucu | X", ordinal: 2 },
    { name: "Karşılıklı Gol | Var", ordinal: 3 },
    { name: "Asya Handikap Oranı", ordinal: 4 },
    { name: "Ev Sahibi", ordinal: 5 }
  ]);
  assert.deepEqual(columns.map(item => item.key), ["MS1", "MSX", "KGVar", "COL_asyahandikaporani"]);
  assert.deepEqual(columns.map(item => item.ordinal), [1, 2, 3, 4]);
});

test("bulletin odd resolver supports normalized aliases and provider market keys", () => {
  const column = { key: "MS1", name: "Maç Sonucu | 1" };
  assert.equal(archive.resolveBulletinOdd({ MS1: "2.10", ms1: "2.20" }, column), "2.10");
  assert.equal(archive.resolveBulletinOdd({ macsonucu1: "2,15" }, column), "2,15");
  assert.equal(archive.resolveBulletinOdd({ MKT_macsonucu_1_1: "2.25" }, column), "2.25");
});

test("bulletin odd resolver maps raw 1X2 and BTTS market structures", () => {
  const ms1 = archive.resolveBulletinOdd({}, { key: "MS1", name: "Maç Sonucu | 1" }, [
    { t: 1, st: 1, o: [{ n: "1", odd: "2.30" }] }
  ]);
  const kg = archive.resolveBulletinOdd({}, { key: "KGVar", name: "Karşılıklı Gol | Var" }, [
    { t: 2, st: 89, marketName: "Karşılıklı Gol", o: [{ n: "Var", odd: "1.75" }] }
  ]);
  assert.equal(ms1, "2.30");
  assert.equal(kg, "1.75");
});

test("bulletin row summary calculates score outcomes, goal bands, leagues, seasons and teams", () => {
  const columns = [
    { name: "Lig/Sezon" }, { name: "Tarih" }, { name: "Ev Sahibi" },
    { name: "Deplasman" }, { name: "Ms Skor" }, { name: "İY Skor" }
  ];
  const rows = [
    { values: ["Lig A", "2023-08-01", "A", "B", "2-1", "1-0"] },
    { values: ["Lig A", "2024-02-10", "C", "D", "0-0", "0-0"] },
    { values: ["Lig B", "2024-03-11", "A", "E", "1-2", "0-1"] },
    { values: ["Lig B", "2024-03-12", "F", "G", "geçersiz", ""] }
  ];
  const summary = archive.summarizeBulletinRows(rows, columns);
  assert.equal(summary.matches, 4);
  assert.equal(summary.leagues, 2);
  assert.equal(summary.seasons, 2);
  assert.equal(summary.teams, 7);
  assert.equal(summary.scored_matches, 3);
  assert.equal(summary.total_goals, 6);
  assert.equal(summary.ms1, 1);
  assert.equal(summary.msx, 1);
  assert.equal(summary.ms2, 1);
  assert.equal(summary.kg_yes, 2);
  assert.equal(summary.kg_no, 1);
  assert.equal(summary.under15, 1);
  assert.equal(summary.over15, 2);
  assert.equal(summary.under25, 2);
  assert.equal(summary.over25, 1);
  assert.equal(summary.ht_scored, 3);
  assert.equal(summary.ht1, 1);
  assert.equal(summary.htx, 1);
  assert.equal(summary.ht2, 1);
  assert.equal(summary.ht_under05, 1);
  assert.equal(summary.ht_over05, 2);
});

test("bulletin archive matching exits safely when fewer than two odds are available", async () => {
  await archive.runArchiveBulletinMatch({ home: "Ev", away: "Dep" });
  const status = document.getElementById("rustArchiveStatus");
  assert.equal(status.dataset.state, "warning");
  assert.match(status.textContent, /en az iki geçerli oran/);
});

test("applying an absent bulletin match is a no-op", async () => {
  assert.equal(await archive.applyBulletinMatchOdds(null), false);
});
