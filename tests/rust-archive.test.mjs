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
