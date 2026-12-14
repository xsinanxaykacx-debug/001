import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseArchiveMinute, normalizeArchiveDate, createArchiveSnapshot, mergeArchiveSnapshot, buildOddsArchiveXlsx } from "../dist/js/iddaa/odds-archive.js";

test("minute parser preserves stoppage-time positions in elapsed-minute columns", () => {
  assert.deepEqual(parseArchiveMinute("90+5"), { index: 95, label: "90+5" });
  assert.deepEqual(parseArchiveMinute("95'"), { index: 95, label: "90+5" });
  assert.deepEqual(parseArchiveMinute("110'"), { index: 110, label: "110" });
  assert.deepEqual(parseArchiveMinute("125'"), { index: 125, label: "120+5" });
  assert.equal(parseArchiveMinute("HT"), null);
});

test("archive snapshots apply the selected interval and selected markets", () => {
  const match = { id: "m1", date: "01/01/2030", time: "18:30", country: "Türkiye", league: "Süper Lig", home: "Galatasaray", away: "Fenerbahçe", live: true, odds: { MS1: "2,10", MSX: "2.85", MS2: 3.15, A25Alt: 1.85 }, score: "0-0" };
  assert.equal(normalizeArchiveDate(match.date), "2030-01-01");
  assert.equal(createArchiveSnapshot(match, "3'", ["MS1", "MSX"], 2), null);
  const snapshot = createArchiveSnapshot(match, "4'", ["MS1", "MSX"], 2, 1000);
  assert.deepEqual(snapshot.odds, { MS1: 2.1, MSX: 2.85 });
  assert.equal(snapshot.minuteIndex, 4);
  assert.equal(createArchiveSnapshot({ ...match, finished: true }, "4'", ["MS1"]), null);
});

test("same match-minute is updated in place rather than creating another match row", () => {
  const first = createArchiveSnapshot({ id: "m1", date: "01/01/2030", time: "18:30", league: "Süper Lig", home: "A", away: "B", live: true, odds: { MS1: 2.1 }, score: "0-0" }, "1'", ["MS1"], 1, 1000);
  const second = { ...first, timestamp: 2000, odds: { MS1: 1.95 }, score: "1-0" };
  let rows = mergeArchiveSnapshot([], first);
  rows = mergeArchiveSnapshot(rows, second);
  assert.equal(rows.length, 1);
  assert.equal(Object.keys(rows[0].minutes).length, 1);
  assert.equal(rows[0].minutes["1"].odds.MS1, 1.95);
  assert.equal(rows[0].minutes["1"].score, "1-0");
});

test("XLSX archive contains only one wide match sheet", () => {
  const records = [{ matchId: "m1", date: "2030-01-01", time: "18:30", league: "Türkiye Süper Ligi", home: "Galatasaray", away: "Fenerbahçe", minutes: {
    "1": { minuteIndex: 1, minuteLabel: "1", timestamp: 1000, score: "0-0", odds: { IY1: 2.01, IYX: 2.81, IY2: 3.21, MS1: 2.1, MSX: 2.85, MS2: 3.15, KGVar: 1.7, KGYok: 2.2, A05Alt: 1.2, A05Ust: 4.1, A15Alt: 1.5, A15Ust: 2.5, A25Alt: 1.85, A25Ust: 1.95, A35Alt: 2.2, A35Ust: 1.6 } },
    "95": { minuteIndex: 95, minuteLabel: "90+5", timestamp: 2000, score: "1-1", odds: { IY1: 1.9, IYX: 3.2, IY2: 4.3, MS1: 1.7, MSX: 3.1, MS2: 4.2 } }
  }}];
  const bytes = buildOddsArchiveXlsx(records);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4B);
  const zipText = Buffer.from(bytes).toString("utf8");
  assert.match(zipText, /Mac Ozeti/);
  assert.doesNotMatch(zipText, /Sayisal Veri|sheet2\.xml|Dakika.*Kay.t Zaman/);
  assert.match(zipText, /DK127/);
  assert.match(zipText, /<c r="F1"[^>]*>.*?DK1/s);
  assert.match(zipText, /<c r="V1"[^>]*>.*?DK2/s);
  assert.match(zipText, /<c r="F2"[^>]*>.*?\u0130Y1/s);
  assert.match(zipText, /<c r="U2"[^>]*>.*?3,5\u00dc/s);
  assert.match(zipText, /<c r="F3"><v>2.01<\/v><\/c>/);
  assert.match(zipText, /<c r="I3"><v>2.1<\/v><\/c>/);
  assert.match(zipText, /<c r="I3"><v>2.1<\/v><\/c>/);
  assert.match(zipText, /<mergeCells count="127">/);
  assert.match(zipText, /<c r="AL2"[^>]*>.*?KGV/s);
  assert.match(zipText, /<c r="U2"[^>]*>.*?3,5\u00dc/s);
  assert.match(zipText, /<sheet name="Mac Ozeti" sheetId="1" r:id="rId1"\/>/);
});

test("Maç Merkezi exposes match selection, market and interval controls for the archive", async () => {
  const html = await readFile(new URL("../dist/oran-merkezi.html", import.meta.url), "utf8");
  assert.match(html, /id="oddsArchivePanel"/);
  assert.match(html, /id="oddsArchiveInterval"/);
  assert.match(html, /id="oddsArchiveMarkets"/);
  assert.match(html, /archivePick\.dataset\.archiveId/);
  assert.match(html, /observeOddsArchive/);
  assert.match(html, /buildOddsArchiveXlsx/);
  assert.match(html, /ORAN_ARSIVI/);
});

