import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = {};
const { backtest } = await import("../dist/js/analysis/backtest.js");
const { cols, gruplar } = await import("../dist/js/analysis/groups.js");

const rows = [
  { Tarih: "01.01.2025", Skor: "1-0", "Maç Sonucu | 1": "2.00" },
  { Tarih: "02.01.2025", Skor: "0-0", "Maç Sonucu | 1": "3.00" },
  { Tarih: "03.01.2025", Skor: "0-2", "Maç Sonucu | 1": "2.00" },
  { Tarih: "01.02.2025", Skor: "2-1", "Maç Sonucu | 1": "4.00" },
  { Tarih: "02.02.2025", Skor: "-", "Maç Sonucu | 1": "1.80" },
  { Tarih: "03.02.2025", Skor: "1-0", "Maç Sonucu | 1": "" }
];

test("sabit birim ROI, kazanç ve bahis sayısı doğru hesaplanır", () => {
  const result = backtest(rows, "MS1", "1");
  assert.equal(result.bets, 4);
  assert.equal(result.wins, 2);
  assert.equal(result.profit, 2);
  assert.equal(result.roi, 50);
});

test("Kelly payı her bahsin oranıyla hesaplanır ve negatif pay sıfırlanır", () => {
  assert.ok(Math.abs(backtest(rows, "MS1", "1").kelly - (7 / 48)) < 1e-12);
});

test("maksimum drawdown kronolojik net bakiyeden hesaplanır", () => {
  assert.equal(backtest(rows, "MS1", "1").maxDrawdown, 2);
});

test("aylık ROI tarih bazında gruplanır ve tarih sıralı döner", () => {
  const result = backtest(rows, "MS1", "1");
  assert.deepEqual(result.monthly.map(item => item.month), ["2025-01", "2025-02"]);
  assert.deepEqual(result.monthly.map(item => item.bets), [3, 1]);
  assert.equal(result.monthly[0].profit, -1);
  assert.ok(Math.abs(result.monthly[0].roi - (-100 / 3)) < 1e-10);
  assert.equal(result.monthly[1].roi, 300);
});

test("geçersiz oran, eksik skor ve oranı olmayan maç bahse dahil edilmez", () => {
  assert.equal(backtest(rows, "MS1", "1").bets, 4);
});

test("alt/üst ve KG marketleri kendi gerçekleşen sonuç fonksiyonunu kullanır", () => {
  const sample = [
    { Tarih: "2025-01-01", Skor: "1-0", "2,5 Alt/Üst | Alt": "1.80", "Karşılıklı Gol | Var": "2.10" },
    { Tarih: "2025-01-02", Skor: "2-2", "2,5 Alt/Üst | Alt": "2.00", "Karşılıklı Gol | Var": "2.20" }
  ];
  assert.equal(backtest(sample, "A25Alt", "Alt").wins, 1);
  assert.equal(backtest(sample, "KGVar", "Var").wins, 1);
});

test("tanımlı tüm market anahtarları backtest motorundan geçer", () => {
  const sample = { Tarih: "2025-03-01", Skor: "1-0", "İY Skor": "1-0" };
  for (const group of gruplar) {
    group.keys.forEach((key, index) => {
      sample[cols[key]] = "2.00";
      const result = backtest([sample], key, group.outcomes[index]);
      assert.equal(result.bets, 1, `${key} bahis sayısı`);
    });
  }
  assert.equal(gruplar.reduce((count, group) => count + group.keys.length, 0), 49);
});

test("geçersiz market anahtarı açık hata üretir", () => {
  assert.throws(() => backtest(rows, "UNKNOWN", "1"), /Geçersiz market anahtarı/);
});

test("girdi satırları karışık sırada olsa da drawdown tarih sırasıyla hesaplanır", () => {
  const result = backtest([...rows].reverse(), "MS1", "1");
  assert.equal(result.maxDrawdown, 2);
  assert.deepEqual(result.monthly.map(item => item.month), ["2025-01", "2025-02"]);
});
