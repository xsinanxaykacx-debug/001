import test from "node:test";
import assert from "node:assert/strict";

class FakeDatabase {
  static lastSql = "";
  static columns = [];
  static countQueries = 0;
  static functionRegistrations = [];
  static runStatements = [];
  constructor() { this.rows = []; this.closed = false; }
  create_function(name, callback) { FakeDatabase.functionRegistrations.push(name); }
  run(sql) { if (typeof sql === "string") FakeDatabase.runStatements.push(sql); }
  prepare(sql) {
    FakeDatabase.lastSql = sql;
    if (/SELECT COUNT\(\*\)/i.test(sql)) FakeDatabase.countQueries++;
    const db = this;
    let stepped = false, params = [];
    return {
      run(values) { if (/INSERT INTO archive/i.test(sql)) db.rows.push(values); },
      bind(values) { params = values || []; },
      getColumnNames() { return FakeDatabase.columns; },
      step() {
        if (sql === "SELECT * FROM archive" || /SELECT rowid,/i.test(sql)) {
          stepped = (stepped || 0) + 1;
          return stepped <= db.rows.length;
        }
        if (stepped) return false;
        stepped = true;
        return true;
      },
      get() { return db.rows[stepped - 1]; },
      getAsObject() {
        if (/SELECT rowid,/i.test(sql)) {
          const match = sql.match(/SELECT rowid,\s*"((?:""|[^"])*)" AS value/i);
          const column = match?.[1]?.replace(/""/g, '"') || "";
          const index = FakeDatabase.columns.indexOf(column);
          return { rowid: stepped, value: index >= 0 ? db.rows[stepped - 1]?.[index] ?? null : null };
        }
        let count = db.rows.length;
        if (sql.includes('"Lig/Sezon"') && params[0]) {
          const needle = String(params[0]).replace(/%/g, "").toLocaleLowerCase("tr");
          count = db.rows.filter(row => String(row[1]).toLocaleLowerCase("tr").includes(needle)).length;
        }
        return { count };
      },
      free() {}
    };
  }
  exec() { return [{ values: [[this.rows.length]] }]; }
  close() { this.closed = true; }
}
globalThis.window = { initSqlJs: async () => ({ Database: FakeDatabase }) };
const sqlite = await import("../dist/js/data/sqlite.js");

test("SQLite import batches rows, creates metadata and verifies row count", async () => {
  const rows = [
    { Tarih:"2024-01-01", "Lig/Sezon":"Lig A", "Ev Sahibi":"Ev", Deplasman:"Dep", Skor:"1-0" },
    { Tarih:"2024-01-02", "Lig/Sezon":"Lig B", "Ev Sahibi":"Ev2", Deplasman:"Dep2", Skor:"0-0" }
  ];
  const columns = Object.keys(rows[0]);
  FakeDatabase.columns = columns;
  const meta = await sqlite.createArchiveDatabase(rows, columns);
  assert.equal(meta.rowCount, 2);
  assert.equal(meta.columnCount, 5);
  assert.deepEqual(FakeDatabase.functionRegistrations, ["EXOR_TR_LOWER", "EXOR_TR_LOWER"]);
  const restoredValues = [];
  const restored = await sqlite.readArchiveRows(columns => assert.deepEqual(columns, Object.keys(rows[0])), values => restoredValues.push(values));
  assert.equal(restored.rowCount, 2);
  assert.equal(restoredValues.length, 2);
  assert.deepEqual(restoredValues[0], Object.values(rows[0]));
  assert.deepEqual(meta.indexes, ["Tarih","Lig/Sezon","Ev Sahibi","Deplasman","Skor"]);
  assert.equal(sqlite.queryArchiveSql("SELECT COUNT(*) AS count FROM archive")[0].count, 2);
  const comparison = sqlite.compareArchiveQuery(rows, { league: "Lig A" });
  assert.equal(comparison.csvCount, 1);
  assert.equal(comparison.sqliteCount, 1);
  assert.equal(comparison.equal, true);
  const candidates = sqlite.queryCandidates({ marketColumn: "Maç Sonucu | 1", columns: ["Tarih", "Skor"] });
  assert.equal(candidates.length, 1);
  assert.match(FakeDatabase.lastSql, /"Maç Sonucu \| 1"/);
  assert.match(FakeDatabase.lastSql, /"Tarih"/);
  assert.match(FakeDatabase.lastSql, /"Skor"/);

  const page1 = sqlite.queryArchivePage({ columns: ["Tarih", "Lig/Sezon", "olmayan kolon"], filters: { "Lig/Sezon": "Lig A" }, page: 1, pageSize: 1 });
  assert.equal(page1.page, 1);
  assert.equal(page1.pageSize, 1);
  assert.equal(page1.total, 1);
  assert.equal(page1.pageCount, 1);
  sqlite.queryArchiveFilteredRows({ "Lig/Sezon": "Lig A" });
  assert.match(FakeDatabase.lastSql, /^SELECT \* FROM archive/);
  sqlite.queryArchiveFilteredRows({ "Lig/Sezon": "Lig A" }, ["Tarih", "Skor", "olmayan kolon"]);
  assert.match(FakeDatabase.lastSql, /^SELECT "Tarih", "Skor" FROM archive/);
  assert.doesNotMatch(FakeDatabase.lastSql, /SELECT \* FROM archive/);
  const countAfterFirstPage = FakeDatabase.countQueries;
  sqlite.queryArchivePage({ columns: ["Tarih"], filters: { "Lig/Sezon": "Lig A" }, page: 2, pageSize: 1 });
  assert.equal(FakeDatabase.countQueries, countAfterFirstPage, "COUNT(*) page transition on same filter should be cached");
  assert.match(FakeDatabase.lastSql, /^SELECT archive\."Tarih" FROM archive/);
  assert.match(FakeDatabase.lastSql, /LIMIT \? OFFSET \?/);
  assert.doesNotMatch(FakeDatabase.lastSql, /SELECT \*/);

  const fallbackPage = sqlite.queryArchivePage({ columns: ["gecersiz"], page: 2, pageSize: 25 });
  assert.equal(fallbackPage.page, 2);
  assert.match(FakeDatabase.lastSql, /archive\."Tarih"/);
  assert.match(FakeDatabase.lastSql, /LIMIT \? OFFSET \?/);

  sqlite.queryArchivePage({ columns: ["Tarih"], sort: "Lig/Sezon", direction: "DESC", page: 1, pageSize: 25 });
  assert.match(FakeDatabase.lastSql, /INNER JOIN "exor_sort_0"/);
  assert.match(FakeDatabase.lastSql, /archive\.rowid = sort_order\.row_id/);
  assert.match(FakeDatabase.lastSql, /ORDER BY sort_order\.rank_desc ASC, archive\.rowid ASC/);
  sqlite.queryArchivePage({ columns: ["Tarih"], filters: { "Ev Sahibi": "' OR 1=1 --" }, page: 1 });
  assert.doesNotMatch(FakeDatabase.lastSql, /' OR 1=1/);
  assert.match(FakeDatabase.lastSql, /EXOR_TR_LOWER/);
  sqlite.queryArchivePage({ columns: ["Tarih"], filters: { "Ev Sahibi": ">= 2,5" }, page: 1 });
  assert.match(FakeDatabase.lastSql, /CAST/);
  sqlite.queryArchivePage({ columns: ["Skor"], filters: { "Skor": "1-0" }, page: 1 });
  assert.match(FakeDatabase.lastSql, /TRIM\(COALESCE\(archive\."Skor", ''\)\) = \?/);
  assert.ok(FakeDatabase.runStatements.some(sql => sql.includes("idx_archive_score_trim") && sql.includes("TRIM(COALESCE")));
  assert.equal(sqlite.getArchiveDatabaseMeta().rowCount, 2);
  sqlite.closeArchiveDatabase();
  assert.equal(sqlite.getArchiveDatabaseMeta(), null);
  assert.throws(() => sqlite.queryCandidates({ marketColumn: "Maç Sonucu | 1" }), /henüz oluşturulmadı/);
});

test("İY Skor exact filtering uses a trimmed expression index", async () => {
  const rows = [{ "İY Skor": "2-1" }, { "İY Skor": "0-0" }];
  FakeDatabase.columns = ["İY Skor"];
  FakeDatabase.runStatements = [];
  await sqlite.createArchiveDatabase(rows, FakeDatabase.columns);
  sqlite.queryArchivePage({ columns: ["İY Skor"], filters: { "İY Skor": "2-1" }, page: 1 });
  assert.match(FakeDatabase.lastSql, /TRIM\(COALESCE\(archive\."İY Skor", ''\)\) = \?/);
  assert.ok(FakeDatabase.runStatements.some(sql => sql.includes("idx_archive_half_score_trim") && sql.includes("TRIM(COALESCE")));
  sqlite.closeArchiveDatabase();
});

test("missing odds expression index preserves filter semantics and batch/yield supports cancellation", async () => {
  const oddsColumns = [
    "Maç Sonucu | 1", "Maç Sonucu | X", "Maç Sonucu | 2",
    "2,5 Alt/Üst | Alt", "2,5 Alt/Üst | Üst",
    "Karşılıklı Gol | Var", "Karşılıklı Gol | Yok"
  ];
  const rows = [
    Object.fromEntries(oddsColumns.map(column => [column, "2.00"])),
    Object.fromEntries(oddsColumns.map((column, index) => [column, index === 0 ? null : "2.00"]))
  ];
  FakeDatabase.columns = oddsColumns;
  FakeDatabase.runStatements = [];
  const meta = await sqlite.createArchiveDatabase(rows, oddsColumns);
  assert.equal(meta.rowCount, 2);
  assert.ok(FakeDatabase.runStatements.some(sql => sql.includes("idx_archive_missing_odds")));
  const missingPage = sqlite.queryArchivePage({ columns: oddsColumns, filters: { missingOddsOnly: true }, page: 1, pageSize: 1 });
  assert.equal(missingPage.total, 2);
  assert.match(FakeDatabase.lastSql, /CASE WHEN/);
  assert.match(FakeDatabase.lastSql, /CAST\(REPLACE\(TRIM/);

  const manyRows = Array.from({ length: 10001 }, (_, index) => ({ id: String(index) }));
  const progress = [];
  FakeDatabase.columns = ["id"];
  const batchMeta = await sqlite.createArchiveDatabase(manyRows, ["id"], (done, total) => progress.push([done, total]));
  assert.equal(batchMeta.rowCount, 10001);
  assert.deepEqual(progress, [[5000, 10001], [10000, 10001], [10001, 10001]]);

  const activeCount = sqlite.getArchiveDatabaseMeta().rowCount;
  await assert.rejects(
    sqlite.createArchiveDatabase(manyRows, ["id"], done => {
      if (done === 5000) sqlite.cancelArchiveDatabaseCreation();
    }),
    error => error?.name === "AbortError"
  );
  assert.equal(sqlite.getArchiveDatabaseMeta().rowCount, activeCount);
  sqlite.closeArchiveDatabase();
});
