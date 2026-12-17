import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM(`<!doctype html><body><div id="rustArchiveStatus"></div></body>`, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.CSS = { ...(dom.window.CSS || {}), escape: dom.window.CSS?.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, char => "\\" + char)) };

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
  assert.equal(summary.under25, 1);
  assert.equal(summary.over25, 2);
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


test("archive source query combines date, league, team, score, market and exact numeric filters", () => {
  const sourceColumns = [
    { name: "Tarih", ordinal: 0 },
    { name: "Lig", ordinal: 1 },
    { name: "Ms Skor", ordinal: 2 },
    { name: "1y Skor", ordinal: 3 },
    { name: "Ev Gol", ordinal: 4 },
    { name: "MS1", ordinal: 5 }
  ];
  const params = archive.buildSourceQuery({
    sourceColumns,
    columnFilters: { 4: "2", 5: "2,10", 1: "Lig A" },
    exactColumnFilters: new Set([5]),
    markets: [{ name: "MS1", ordinal: 5 }],
    page: 3,
    sortOrdinal: 2,
    sortDirection: "asc",
    fields: {
      rustArchiveDateFrom: "2024-01-01",
      rustArchiveDateTo: "2024-12-31",
      rustArchiveLeague: " Lig B ",
      rustArchiveTeam: " Galatasaray ",
      rustArchiveScore: "2-1",
      rustArchiveHtScore: "1-0",
      rustArchiveMarket: "5",
      rustArchiveOddsMin: "1,80",
      rustArchiveOddsMax: "2,50"
    }
  });
  assert.equal(params.get("filter_min.0"), "2024-01-01");
  assert.equal(params.get("filter_max.0"), "2024-12-31");
  assert.equal(params.get("filter.1"), "Lig B");
  assert.equal(params.get("filter.2"), "2-1");
  assert.equal(params.get("filter.3"), "1-0");
  assert.equal(params.get("team"), "Galatasaray");
  assert.equal(params.get("filter.4"), "=2");
  assert.equal(params.get("filter.5"), "=2.10");
  assert.equal(params.get("filter_min.5"), "1.80");
  assert.equal(params.get("filter_max.5"), "2.50");
  assert.equal(params.get("sort_ordinal"), "2");
  assert.equal(params.get("direction"), "asc");
  assert.equal(params.get("limit"), "500");
  assert.equal(params.get("offset"), "1000");
});

test("archive source query leaves nonnumeric and unknown filters as contains searches", () => {
  const params = archive.buildSourceQuery({
    sourceColumns: [{ name: "Lig", ordinal: 1 }, { name: "Ev Sahibi", ordinal: 2 }],
    columnFilters: { 1: "Premier", 2: "Fenerbahçe", 9: "ignored" },
    exactColumnFilters: new Set([1]),
    page: 1,
    sortOrdinal: 0,
    sortDirection: "desc"
  });
  assert.equal(params.get("filter.1"), "Premier");
  assert.equal(params.get("filter.2"), "Fenerbahçe");
  assert.equal(params.has("filter.9"), true);
});

test("bulletin summary handles empty data and missing optional source columns", () => {
  const empty = archive.summarizeBulletinRows([], []);
  assert.equal(empty.matches, 0);
  assert.equal(empty.leagues, 0);
  assert.equal(empty.scored_matches, 0);
  const summary = archive.summarizeBulletinRows(
    [{ values: ["not-a-score"] }, { values: [""] }],
    [{ name: "Ms Skor" }]
  );
  assert.equal(summary.matches, 2);
  assert.equal(summary.scored_matches, 0);
  assert.equal(summary.teams, 0);
});

test("bulletin odds application reports unavailable source schema without throwing", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async url => {
    requests.push(String(url));
    const payload = requests.length === 1 ? [] : { columns: [], rows: [], total: 0 };
    return { ok: true, json: async () => payload };
  };
  try {
    const applied = await archive.applyBulletinMatchOdds({
      home: "Ev", away: "Dep", odds: { MS1: "2.10" }, markets: []
    });
    assert.equal(applied, false);
    assert.equal(requests.length, 2);
    assert.equal(document.getElementById("rustArchiveStatus").dataset.state, "warning");
    assert.match(document.getElementById("rustArchiveStatus").textContent, /Arşiv sütunları API'den alınamadı/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("bulletin combination search rejects partial backend matches and keeps exact odds only", async () => {
  const requests = [];
  const progress = [];
  const odds = [
    { ordinal: 10, index: 0, odd: 2.1 },
    { ordinal: 11, index: 1, odd: 3.2 }
  ];
  const result = await archive.searchArchiveBulletinCombinations({
    odds,
    baseParams: new URLSearchParams("filter.10=old&filter_min.11=1.2&team=Ev"),
    columns: [{ name: "Lig" }],
    request: async path => {
      requests.push(path);
      return {
        total: 3,
        columns: [{ name: "Ms Skor" }],
        rows: [
          { id: 1, values: ["2,10", "3.20"] },
          { id: 2, values: ["2.10", "3.21"] },
          { id: 3, values: ["2.11", "3.20"] },
          { id: null, values: ["2.10", "3.20"] }
        ]
      };
    },
    onProgress: item => progress.push(item)
  });
  assert.equal(result.matchedLevel, 2);
  assert.deepEqual(result.matchedRows.map(row => row.id), [1]);
  assert.deepEqual([...result.matchedOrdinals], [10, 11]);
  assert.equal(result.checkedQueries, 1);
  assert.equal(result.columns[0].name, "Ms Skor");
  assert.equal(progress[0].rowCount, 1);
  const params = new URL("http://localhost" + requests[0]).searchParams;
  assert.equal(params.get("filter.10"), "=2.10");
  assert.equal(params.get("filter.11"), "=3.20");
  assert.equal(params.get("team"), "Ev");
});

test("bulletin combination search falls back to smaller groups and highlights the strongest combination", async () => {
  const odds = [
    { ordinal: 1, index: 0, odd: 2.1 },
    { ordinal: 2, index: 1, odd: 3.1 },
    { ordinal: 3, index: 2, odd: 4.1 }
  ];
  const result = await archive.searchArchiveBulletinCombinations({
    odds,
    request: async path => {
      const params = new URL("http://localhost" + path).searchParams;
      const active = [1, 2, 3].filter(ordinal => params.has("filter." + ordinal));
      if (active.length === 3) return { total: 0, rows: [] };
      if (active.join(",") === "1,2") {
        return { total: 1, rows: [{ id: "12", values: ["2.10", "3.10", "4.10"] }] };
      }
      if (active.join(",") === "1,3") {
        return { total: 2, rows: [
          { id: "13a", values: ["2.10", "3.10", "4.10"] },
          { id: "13b", values: ["2.10", "3.10", "4.10"] }
        ] };
      }
      return { total: 0, rows: [] };
    }
  });
  assert.equal(result.checkedQueries, 4);
  assert.equal(result.matchedRows.length, 3);
  assert.equal(result.matchedLevel, 2);
  assert.deepEqual([...result.matchedOrdinals], [1, 3]);
});

test("bulletin combination search paginates all matching archive rows", async () => {
  const offsets = [];
  const result = await archive.searchArchiveBulletinCombinations({
    odds: [
      { ordinal: 1, index: 0, odd: 2.1 },
      { ordinal: 2, index: 1, odd: 3.1 }
    ],
    request: async path => {
      const params = new URL("http://localhost" + path).searchParams;
      const offset = Number(params.get("offset"));
      offsets.push(offset);
      const rows = offset === 0
        ? Array.from({ length: 500 }, (_, index) => ({ id: index, values: ["2.10", "3.10"] }))
        : [{ id: 500, values: ["2.10", "3.10"] }];
      return { total: 501, rows };
    }
  });
  assert.deepEqual(offsets, [0, 500]);
  assert.equal(result.checkedQueries, 2);
  assert.equal(result.matchedRows.length, 501);
});

test("bulletin combination search propagates archive API failures to its caller", async () => {
  await assert.rejects(
    archive.searchArchiveBulletinCombinations({
      odds: [
        { ordinal: 1, index: 0, odd: 2.1 },
        { ordinal: 2, index: 1, odd: 3.1 }
      ],
      request: async () => { throw new Error("Rust API kapalı"); }
    }),
    /Rust API kapalı/
  );
});


test("bulletin combination search returns an empty result without calling the archive API when no odds exist", async () => {
  let called = false;
  const result = await archive.searchArchiveBulletinCombinations({
    odds: [],
    request: async () => { called = true; throw new Error("API should not be called"); }
  });
  assert.equal(called, false);
  assert.deepEqual(result.matchedRows, []);
  assert.equal(result.matchedLevel, 0);
  assert.equal(result.checkedQueries, 0);
  assert.equal(result.matchedOrdinals.size, 0);
});


test("archive summary renders match totals and all full-time and half-time distributions", () => {
  const ids = [
    "rustArchiveSummaryMatches","rustArchiveSummaryLeagues","rustArchiveSummarySeasons",
    "rustArchiveSummaryTeams","rustArchiveSummaryGoals","rustArchiveSummaryScored",
    "rustArchiveSummaryMs","rustArchiveSummaryKg","rustArchiveSummary15","rustArchiveSummary25",
    "rustArchiveSummary35","rustArchiveSummaryHTGoalsScored","rustArchiveSummaryHT05",
    "rustArchiveSummaryHTScored","rustArchiveSummaryHT","rustArchiveSummaryTG"
  ];
  for (const id of ids) {
    const node = document.createElement("div");
    node.id = id;
    document.body.appendChild(node);
  }
  archive.renderSummary({
    matches: 120, leagues: 8, seasons: 4, teams: 30, total_goals: 310,
    scored_matches: 100, ms1: 45, msx: 25, ms2: 30, kg_yes: 60, kg_no: 40,
    under15: 35, over15: 65, under25: 55, over25: 45, under35: 75, over35: 25,
    ht_scored: 90, ht_under05: 20, ht_over05: 70, ht1: 40, htx: 30, ht2: 20,
    tg01: 15, tg23: 50, tg45: 25, tg6plus: 10
  });
  assert.equal(document.getElementById("rustArchiveSummaryMatches").textContent, "120");
  assert.equal(document.getElementById("rustArchiveSummaryScored").textContent, "100 skorlu maç");
  assert.equal(document.querySelectorAll("#rustArchiveSummaryMs .rust-archive-dist-row").length, 3);
  assert.equal(document.querySelector("#rustArchiveSummaryMs .rust-archive-dist-bar").style.width, "45%");
  assert.equal(document.querySelectorAll("#rustArchiveSummaryHT .rust-archive-dist-row").length, 3);
  assert.equal(document.querySelectorAll("#rustArchiveSummaryTG .rust-archive-dist-row").length, 4);
});

test("archive summary safely handles missing counts and zero scored matches", () => {
  document.getElementById("rustArchiveSummaryMatches")?.remove();
  document.getElementById("rustArchiveSummaryScored")?.remove();
  document.getElementById("rustArchiveSummaryMs")?.remove();
  const matches = document.createElement("div");
  matches.id = "rustArchiveSummaryMatches";
  document.body.appendChild(matches);
  const scored = document.createElement("div");
  scored.id = "rustArchiveSummaryScored";
  document.body.appendChild(scored);
  const distribution = document.createElement("div");
  distribution.id = "rustArchiveSummaryMs";
  document.body.appendChild(distribution);
  archive.renderSummary({ matches: 0, scored_matches: 0 });
  assert.equal(matches.textContent, "0");
  assert.equal(scored.textContent, "0 skorlu maç");
  assert.equal(distribution.querySelector(".rust-archive-dist-percent").textContent, "%0,0");
});

test("archive benchmark renders column measurements and restores controls", async () => {
  for (const id of ["rustArchiveBenchmarkPanel","rustArchiveBenchmarkRows","rustArchiveBenchmark","rustArchiveBenchmarkStatus"]) document.getElementById(id)?.remove();
  for (const id of ["rustArchiveBenchmarkPanel","rustArchiveBenchmarkRows","rustArchiveBenchmark","rustArchiveBenchmarkStatus"]) document.getElementById(id)?.remove();
  const panel = document.createElement("section");
  panel.id = "rustArchiveBenchmarkPanel";
  panel.hidden = true;
  const body = document.createElement("tbody");
  body.id = "rustArchiveBenchmarkRows";
  const button = document.createElement("button");
  button.id = "rustArchiveBenchmark";
  const status = document.createElement("div");
  status.id = "rustArchiveBenchmarkStatus";
  document.body.append(panel, body, button, status);
  const originalFetch = globalThis.fetch;
  globalThis.window.EXOR_CONFIG = { rustApi: "http://rust.test" };
  globalThis.fetch = async url => ({
    ok: true,
    json: async () => ({
      columns: 2, elapsed_ms: 12.5, archive_matches: 2500, sample_rows: 10000,
      results: [
        { name: "Lig", ordinal: 1, mode: "contains", matches: 25, elapsed_ms: 1.234, sample: "Süper Lig" },
        { name: "MS1", ordinal: 2, mode: "numeric", matches: 80, elapsed_ms: 2.5, sample: "2.10" }
      ]
    })
  });
  try {
    await archive.runSourceBenchmark();
    assert.equal(panel.hidden, false);
    assert.equal(body.querySelectorAll("tr").length, 2);
    assert.equal(body.querySelectorAll("tr")[0].children[1].textContent, "Lig · 1");
    assert.match(status.textContent, /2 sütun ölçüldü/);
    assert.equal(button.disabled, false);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.EXOR_CONFIG;
  }
});

test("archive benchmark displays API errors and keeps the panel usable", async () => {
  for (const id of ["rustArchiveBenchmarkPanel","rustArchiveBenchmarkRows","rustArchiveBenchmark","rustArchiveBenchmarkStatus"]) document.getElementById(id)?.remove();
  const panel = document.createElement("section");
  panel.id = "rustArchiveBenchmarkPanel";
  const body = document.createElement("tbody");
  body.id = "rustArchiveBenchmarkRows";
  const button = document.createElement("button");
  button.id = "rustArchiveBenchmark";
  const status = document.createElement("div");
  status.id = "rustArchiveBenchmarkStatus";
  document.body.append(panel, body, button, status);
  const originalFetch = globalThis.fetch;
  globalThis.window.EXOR_CONFIG = { rustApi: "http://rust.test" };
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ error: "Benchmark servisi kapalı" }) });
  try {
    await archive.runSourceBenchmark();
    assert.match(status.textContent, /Benchmark başarısız: Benchmark servisi kapalı/);
    assert.match(body.textContent, /Benchmark servisi kapalı/);
    assert.equal(button.disabled, false);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.EXOR_CONFIG;
  }
});

test("RAM archive engine preparation reports ready state and re-enables the button", async () => {
  document.getElementById("rustArchivePrepareMemory")?.remove();
  document.getElementById("rustArchiveStatus")?.remove();
  document.getElementById("rustArchivePrepareMemory")?.remove();
  document.getElementById("rustArchiveStatus")?.remove();
  const button = document.createElement("button");
  button.id = "rustArchivePrepareMemory";
  const status = document.createElement("div");
  status.id = "rustArchiveStatus";
  document.body.append(button, status);
  const originalFetch = globalThis.fetch;
  globalThis.window.EXOR_CONFIG = { rustApi: "http://rust.test" };
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ ready: true, matches: 1234, odds_values: 5678, memory_bytes: 1048576 })
  });
  try {
    await archive.prepareMemoryEngine();
    assert.equal(button.disabled, false);
    assert.equal(status.dataset.state, "success");
    assert.match(status.textContent, /RAM motoru hazır/);
    assert.match(status.textContent, /1\.234 maç/);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.EXOR_CONFIG;
  }
});

test("RAM archive engine preparation reports failures without leaving the button disabled", async () => {
  document.getElementById("rustArchivePrepareMemory")?.remove();
  document.getElementById("rustArchiveStatus")?.remove();
  const button = document.createElement("button");
  button.id = "rustArchivePrepareMemory";
  const status = document.createElement("div");
  status.id = "rustArchiveStatus";
  document.body.append(button, status);
  const originalFetch = globalThis.fetch;
  globalThis.window.EXOR_CONFIG = { rustApi: "http://rust.test" };
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: "Bellek yetersiz" }) });
  try {
    await archive.prepareMemoryEngine();
    assert.equal(button.disabled, false);
    assert.equal(status.dataset.state, "error");
    assert.match(status.textContent, /RAM motoru hazırlanamadı: Bellek yetersiz/);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.EXOR_CONFIG;
  }
});

test("archive bulletin action hides itself when the source grid has no loaded records", () => {
  const pager = document.createElement("div");
  pager.className = "rust-archive-pager";
  const count = document.createElement("span");
  count.id = "rustArchiveCount";
  pager.appendChild(count);
  document.body.appendChild(pager);
  archive.renderArchiveBulletinAction();
  const section = document.getElementById("rustArchiveBulletinProfile");
  assert.ok(section);
  assert.equal(section.hidden, true);
  assert.equal(section.querySelector("button"), null);
});

test("archive bulletin result renderer handles empty and populated matches", () => {
  const section = document.createElement("section");
  archive.renderArchiveBulletinMatches(section, [], [], 250);
  assert.match(section.textContent, /250 maç/);
  assert.match(section.textContent, /hiçbiri/);
  section.replaceChildren();
  archive.renderArchiveBulletinMatches(section, [{
    match: { league: "Süper Lig", date: "17/12/2026", time: "20:00", home: "Ev", away: "Dep" },
    values: [{ key: "MS1", odd: 2.1 }, { key: "KG Var", odd: 1.8 }],
    difference: 0.012
  }], ["MS1", "KGVar"], 250);
  assert.match(section.textContent, /Süper Lig/);
  assert.match(section.textContent, /Ev – Dep/);
  assert.match(section.textContent, /MS1 2.1 · KG Var 1.8/);
  assert.match(section.textContent, /0,012/);
});

test("archive grid and filter history safely no-op before virtual grid initialization", () => {
  archive.renderFilterHistory();
  archive.renderVirtualGrid();
  assert.equal(document.querySelector(".rust-source-header"), null);
});


test("archive result table renders full match rows and an empty-state row", () => {
  document.getElementById("rustArchiveRows")?.remove();
  const body = document.createElement("tbody");
  body.id = "rustArchiveRows";
  document.body.appendChild(body);
  archive.renderRows([{
    date: "17/12/2026", time: "20:00", league: "Süper Lig",
    home_team: "Ev", away_team: "Dep", ht_score: "1-0", score: "2-1", matched_odds: 2.125
  }]);
  assert.equal(body.querySelectorAll("tr").length, 1);
  assert.equal(body.querySelectorAll("td").length, 7);
  assert.equal(body.querySelectorAll("td")[3].textContent, "Ev – Dep");
  assert.equal(body.querySelectorAll("td")[6].textContent, "2,125");
  archive.renderRows([]);
  assert.equal(body.querySelectorAll("tr").length, 1);
  assert.equal(body.querySelector("td").colSpan, 7);
  assert.match(body.textContent, /Filtrelerle eşleşen maç bulunamadı/);
});

test("archive distribution renderer clamps bar widths and handles zero denominators", () => {
  document.getElementById("distributionFixture")?.remove();
  const host = document.createElement("div");
  host.id = "distributionFixture";
  document.body.appendChild(host);
  archive.renderDistribution("distributionFixture", [
    { label: "Normal", count: 25, color: "success" },
    { label: "Over", count: 150, color: "warning" },
    { label: "Negative", count: -10, color: "danger" }
  ], 100);
  const bars = [...host.querySelectorAll(".rust-archive-dist-bar")];
  assert.deepEqual(bars.map(bar => bar.style.width), ["25%", "100%", "0%"]);
  assert.match(host.textContent, /Normal/);
  archive.renderDistribution("distributionFixture", [{ label: "Empty", count: 10 }], 0);
  assert.equal(host.querySelector(".rust-archive-dist-bar").style.width, "0%");
  assert.match(host.textContent, /%0,0/);
});


function setupVirtualGridFixture() {
  const canvas = document.createElement("div");
  const scrollElement = document.createElement("div");
  Object.defineProperty(scrollElement, "clientWidth", { configurable: true, value: 180 });
  Object.defineProperty(scrollElement, "clientHeight", { configurable: true, value: 120 });
  const columns = [
    { name: "Tarih", ordinal: 0 },
    { name: "Ev Sahibi", ordinal: 1 }
  ];
  const rows = [{ values: ["2024-01-01", "Galatasaray"] }];
  archive.state.canvas = canvas;
  archive.state.scrollElement = scrollElement;
  archive.state.sourceColumns = columns;
  archive.state.sourceRows = rows;
  archive.state.columnWidths = [90, 110];
  archive.state.columnFilters = Object.create(null);
  archive.state.exactColumnFilters = new Set();
  archive.state.filterHistory = [];
  archive.state.sortOrdinal = 0;
  archive.state.sortDirection = "desc";
  archive.state.bulletinMatchedOrdinals = new Set([1]);
  archive.state.page = 1;
  archive.state.rowVirtualizer = {
    getVirtualItems: () => [{ index: 0, start: 5, size: 34 }],
    getTotalSize: () => 34
  };
  archive.state.columnVirtualizer = {
    getVirtualItems: () => [
      { index: 0, start: 0, size: 90 },
      { index: 1, start: 90, size: 110 }
    ],
    getTotalSize: () => 200
  };
  return { canvas, scrollElement };
}

test("virtual grid renders positioned headers, filter inputs, and source data cells", () => {
  const { canvas } = setupVirtualGridFixture();
  archive.renderVirtualGrid();

  const header = canvas.querySelector(".rust-source-header");
  const headings = [...header.querySelectorAll(".rust-source-head-cell")];
  const filters = [...header.querySelectorAll(".rust-source-filter-cell")];
  const cells = [...canvas.querySelectorAll(".rust-source-data-cell")];

  assert.deepEqual(headings.map(node => node.textContent), ["Tarih ▼", "Ev Sahibi"]);
  assert.equal(headings[0].style.top, "0px");
  assert.equal(headings[0].style.height, "34px");
  assert.equal(headings[1].style.left, "90px");
  assert.equal(filters[0].style.top, "34px");
  assert.equal(filters[0].style.height, "38px");
  assert.equal(filters[1].classList.contains("is-bulletin-match"), true);
  assert.equal(filters[1].querySelector("input").classList.contains("is-bulletin-match"), true);
  assert.equal(cells.length, 2);
  assert.equal(cells[0].textContent, "2024-01-01");
  assert.equal(cells[0].style.top, "77px");
  assert.equal(cells[0].style.width, "90px");
  assert.equal(cells[1].classList.contains("is-match"), true);
  assert.equal(cells[1].classList.contains("is-clickable"), true);
  assert.equal(cells[1].getAttribute("role"), "button");
  assert.equal(cells[1].tabIndex, 0);
  assert.match(cells[1].getAttribute("aria-label"), /Ev Sahibi filtresini Galatasaray/);
  assert.equal(canvas.style.width, "200px");
  assert.equal(canvas.style.height, "192px");
});

test("virtual grid input updates contains filters, history, and clears exact numeric mode", () => {
  const { canvas } = setupVirtualGridFixture();
  archive.state.columnFilters[0] = "2023";
  archive.state.exactColumnFilters.add(0);
  archive.state.filterHistory = [{ ordinal: 0, name: "Tarih", value: "2023" }];
  archive.renderVirtualGrid();

  const input = canvas.querySelector('input[aria-label="Tarih filtresi"]');
  assert.equal(input.value, "2023");
  input.value = "2024";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));

  assert.equal(archive.state.columnFilters[0], "2024");
  assert.equal(archive.state.exactColumnFilters.has(0), false);
  assert.equal(archive.state.filterHistory.length, 0);
  assert.ok(archive.state.filterTimer);
  clearTimeout(archive.state.filterTimer);
  archive.state.filterTimer = null;
});

test("virtual grid data-cell click applies an exact numeric filter and resets scroll", () => {
  const { canvas, scrollElement } = setupVirtualGridFixture();
  archive.state.sourceColumns[1] = { name: "Ev Gol", ordinal: 7 };
  archive.state.sourceRows[0] = { values: ["2024-01-01", "2"] };
  scrollElement.scrollTop = 80;
  archive.renderVirtualGrid();

  const cell = canvas.querySelectorAll(".rust-source-data-cell")[1];
  cell.click();

  assert.equal(archive.state.columnFilters[7], "2");
  assert.equal(archive.state.exactColumnFilters.has(7), true);
  assert.deepEqual(archive.state.filterHistory, [{ ordinal: 7, name: "Ev Gol", value: "2" }]);
  assert.equal(scrollElement.scrollTop, 0);
});

test("virtual grid supports keyboard sorting and keyboard data-cell filtering", () => {
  const { canvas } = setupVirtualGridFixture();
  archive.state.bulletinMatchedOrdinals = new Set();
  archive.renderVirtualGrid();

  const secondHeading = canvas.querySelectorAll(".rust-source-head-cell")[1];
  secondHeading.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(archive.state.sortOrdinal, 1);
  assert.equal(archive.state.sortDirection, "asc");

  const firstCell = canvas.querySelector(".rust-source-data-cell");
  firstCell.dispatchEvent(new window.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
  assert.equal(archive.state.columnFilters[0], "2024-01-01");
  assert.equal(archive.state.filterHistory[0].value, "2024-01-01");
});

test("virtual grid safely returns when required virtualizer elements are missing", () => {
  archive.state.canvas = null;
  archive.state.rowVirtualizer = null;
  archive.state.columnVirtualizer = null;
  assert.doesNotThrow(() => archive.renderVirtualGrid());

  const canvas = document.createElement("div");
  archive.state.canvas = canvas;
  archive.state.rowVirtualizer = { getVirtualItems: () => [], getTotalSize: () => 0 };
  archive.state.columnVirtualizer = { getVirtualItems: () => [], getTotalSize: () => 0 };
  archive.state.sourceRows = [];
  archive.state.sourceColumns = [];
  assert.doesNotThrow(() => archive.renderVirtualGrid());
  assert.ok(canvas.querySelector(".rust-source-header"));
  assert.equal(canvas.querySelectorAll(".rust-source-data-cell").length, 0);
});


test("virtual grid covers reverse sorting, cleared filters, sparse rows, empty cells, and existing history", () => {
  const { canvas, scrollElement } = setupVirtualGridFixture();
  archive.state.sourceColumns = [
    { name: "Tarih", ordinal: 0 },
    { name: "Deplasman", ordinal: 1 },
    { name: "Diğer", ordinal: 2 }
  ];
  archive.state.sourceRows = [
    { values: ["2024-01-01", "Fenerbahçe", null] },
    { values: ["2024-01-02", "Beşiktaş", ""] }
  ];
  archive.state.columnWidths = [90, 110, 100];
  archive.state.columnFilters = Object.assign(Object.create(null), { 0: "2024" });
  archive.state.exactColumnFilters = new Set([0]);
  archive.state.filterHistory = [
    { ordinal: 1, name: "Deplasman", value: "Eski değer" }
  ];
  archive.state.sortOrdinal = 1;
  archive.state.sortDirection = "asc";
  archive.state.bulletinMatchedOrdinals = new Set([2]);
  archive.state.rowVirtualizer = {
    getVirtualItems: () => [
      { index: 0, start: 0, size: 34 },
      { index: 1, start: 34, size: 34 },
      { index: 2, start: 68, size: 34 }
    ],
    getTotalSize: () => 68
  };
  archive.state.columnVirtualizer = {
    getVirtualItems: () => [
      { index: 0, start: 0, size: 90 },
      { index: 1, start: 90, size: 110 },
      { index: 2, start: 200, size: 100 },
      { index: 3, start: 300, size: 100 }
    ],
    getTotalSize: () => 400
  };

  archive.renderVirtualGrid();

  const headings = [...canvas.querySelectorAll(".rust-source-head-cell")];
  assert.equal(headings[1].textContent, "Deplasman ▲");
  headings[1].click();
  assert.equal(archive.state.sortDirection, "desc");

  const dateFilter = canvas.querySelector('input[aria-label="Tarih filtresi"]');
  assert.equal(dateFilter.value, "2024");
  dateFilter.value = "";
  dateFilter.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(Object.hasOwn(archive.state.columnFilters, 0), false);
  assert.equal(archive.state.exactColumnFilters.has(0), false);

  const cells = [...canvas.querySelectorAll(".rust-source-data-cell")];
  assert.equal(cells.length, 6);
  assert.equal(cells[1].classList.contains("is-match"), true);
  assert.equal(cells[3].classList.contains("is-even"), true);
  assert.equal(cells[2].textContent, "");
  assert.equal(cells[2].title, "Diğer");
  assert.equal(cells[2].classList.contains("is-clickable"), false);

  scrollElement.scrollTop = 90;
  cells[1].click();
  assert.equal(archive.state.filterHistory.length, 1);
  assert.deepEqual(archive.state.filterHistory[0], {
    ordinal: 1, name: "Deplasman", value: "Fenerbahçe"
  });
  assert.equal(scrollElement.scrollTop, 0);
  assert.equal(archive.state.exactColumnFilters.has(1), false);
  assert.ok(canvas.querySelector('input[aria-label="Deplasman filtresi"]'));
  assert.equal(document.activeElement.getAttribute("aria-label"), "Deplasman filtresi");
});
