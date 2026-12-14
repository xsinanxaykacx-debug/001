import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
const { runBacktest } = await import("../dist/js/analysis/backtest-engine.js");
const { cols } = await import("../dist/js/analysis/groups.js");

function match(date, id, score, odds = [2, 3, 4], league = "Test League") {
  return {
    Tarih: date,
    Saat: "12:00",
    "Maç ID": String(id),
    "Lig/Sezon": league,
    "Ev Sahibi": "Home " + id,
    Deplasman: "Away " + id,
    Skor: score,
    [cols.MS1]: String(odds[0]),
    [cols.MSX]: String(odds[1]),
    [cols.MS2]: String(odds[2])
  };
}

const options = {
  market: "MS1",
  sampleSize: 1,
  minOdds: 1.5,
  maxOdds: 10,
  useSQLite: false,
  tolerance: 0.05,
  minSimilar: 2
};

test("walk-forward tahmini yalnızca önceki takvim günlerini kullanır", async () => {
  const rows = [
    match("2025-01-01", 1, "1-0"),
    match("2025-01-02", 2, "2-0"),
    match("2025-01-03", 3, "0-2"),
    match("2025-01-03", 4, "0-1"),
    match("2025-01-03", 5, "0-3"),
    match("2025-01-03", 6, "1-0")
  ];
  const result = await runBacktest({ ...options, rows });
  assert.equal(result.sampleSize, 1);
  assert.equal(result.predictions, 1);
  assert.equal(result.bets, 1);
  assert.equal(result.wins, 1);
  assert.equal(result.leakageControl.sameDayMatchesExcluded, true);
});

test("EXOR seçilen sonucu en sık tahmin etmezse o markete bahis açılmaz", async () => {
  const rows = [
    match("2025-01-01", 1, "0-2"),
    match("2025-01-02", 2, "0-1"),
    match("2025-01-03", 3, "1-0")
  ];
  const result = await runBacktest({ ...options, rows });
  assert.equal(result.predictions, 1);
  assert.equal(result.bets, 0);
  assert.equal(result.winRate, 0);
});

test("ROI, ortalama oran, Kelly, drawdown ve aylık/lig metrikleri hesaplanır", async () => {
  const rows = [
    match("2025-01-01", 1, "1-0", [2, 3, 4], "Lig A"),
    match("2025-01-02", 2, "2-0", [2, 3, 4], "Lig A"),
    match("2025-01-03", 3, "1-0", [2, 3, 4], "Lig B"),
    match("2025-01-04", 4, "1-0", [2, 3, 4], "Lig A"),
    match("2025-02-01", 5, "0-1", [2.05, 3, 4], "Lig B")
  ];
  const result = await runBacktest({ ...options, sampleSize: 2, rows });
  assert.equal(result.sampleSize, 2);
  assert.equal(result.bets, 2);
  assert.equal(result.wins, 1);
  assert.equal(result.losses, 1);
  assert.equal(result.profit, 0);
  assert.equal(result.roi, 0);
  assert.equal(result.avgOdds, 2.025);
  assert.equal(result.kelly, 0);
  assert.equal(result.maxDrawdown, 1);
  assert.deepEqual(result.monthly.map(item => item.month), ["2025-01", "2025-02"]);
  assert.deepEqual(result.monthly.map(item => item.bets), [1, 1]);
  assert.equal(result.byLeague.length, 2);
  assert.ok(Array.isArray(result.confidenceInterval));
});

test("oran aralığı seçilen marketin hedef maçlarını filtreler", async () => {
  const rows = [
    match("2025-01-01", 1, "1-0", [1.3, 3, 4]),
    match("2025-01-02", 2, "1-0", [1.4, 3, 4])
  ];
  await assert.rejects(
    runBacktest({ ...options, minOdds: 1.5, maxOdds: 2, rows }),
    /market ve oran/
  );
});

test("beraberlik olan benzer örneklemde tahmin uydurmaz", async () => {
  const rows = [
    match("2025-01-01", 1, "1-0"),
    match("2025-01-02", 2, "0-0"),
    match("2025-01-03", 3, "1-0")
  ];
  const result = await runBacktest({ ...options, rows });
  assert.equal(result.predictions, 0);
  assert.equal(result.bets, 0);
  assert.equal(result.skippedTies, 1);
});

test("tanımlı MS, 2.5 Alt ve KG seçim anahtarlarını kabul eder", async () => {
  const base = match("2025-01-01", 1, "1-0");
  base[cols.A25Alt] = "1.80";
  base[cols.A25Ust] = "2.00";
  base[cols.KGVar] = "2.10";
  base[cols.KGYok] = "1.70";
  const next = match("2025-01-02", 2, "1-0");
  next[cols.A25Alt] = "1.80";
  next[cols.A25Ust] = "2.00";
  next[cols.KGVar] = "2.10";
  next[cols.KGYok] = "1.70";
  for (const market of ["MS1", "MSX", "MS2", "A25Alt", "KGVar", "KGYok"]) {
    const result = await runBacktest({ ...options, market, rows: [base, next] });
    assert.equal(result.market, market);
    assert.equal(result.sampleSize, 1);
  }
});

test("geçersiz market ve parametreler açık hata verir", async () => {
  await assert.rejects(runBacktest({ ...options, market: "UNKNOWN", rows: [] }), /backtest marketi/);
  await assert.rejects(runBacktest({ ...options, minOdds: 12, maxOdds: 10, rows: [] }), /ayarları geçerli değil/);
});
test("Kelly oranları tek tek dikkate alır ve pozitif örneklemde tam Kelly üretir", async () => {
  const rows = [
    match("2025-01-01", 1, "1-0"),
    match("2025-01-02", 2, "2-0"),
    match("2025-01-03", 3, "3-0"),
    match("2025-01-04", 4, "1-0"),
    match("2025-01-05", 5, "2-0"),
    match("2025-01-06", 6, "1-0"),
    match("2025-01-07", 7, "0-1")
  ];
  const result = await runBacktest({ ...options, sampleSize: 4, rows });
  assert.equal(result.bets, 4);
  assert.equal(result.wins, 3);
  assert.equal(result.roi, 50);
  assert.ok(Math.abs(result.kelly - 0.5) < 1e-10);
});
