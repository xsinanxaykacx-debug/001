import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../dist/oran-merkezi.html", import.meta.url), "utf8");
const start = html.indexOf("function parseIddaaEvent(");
const end = html.indexOf("\nasync function iddaaJson(", start);
assert.ok(start >= 0 && end > start, "parser function must exist");
const sandbox = {
  num(value) {
    const number = Number(String(value ?? "").replace(",", "."));
    return Number.isFinite(number) && number > 1 ? number.toFixed(2) : "";
  },
  iddaaCountryName(value) { return String(value ?? ""); }
};
vm.runInNewContext(html.slice(start, end) + "\nglobalThis.parseIddaaEvent = parseIddaaEvent;", sandbox);
const parse = sandbox.parseIddaaEvent;
const nameStart = html.indexOf("function iddaaMarketName(");
const nameEnd = html.indexOf("\nfunction iddaaOutcomeName(", nameStart);
assert.ok(nameStart >= 0 && nameEnd > nameStart, "market name resolver must exist");
vm.runInNewContext(html.slice(nameStart, nameEnd) + "\nglobalThis.iddaaMarketName = iddaaMarketName;", sandbox);
const marketName = sandbox.iddaaMarketName;
const event = markets => ({
  sid: 1, i: 3372991, hn: "Hamburg", an: "Schalke 04", ci: 1,
  d: Math.floor(Date.UTC(2026, 11, 11, 18, 0) / 1000), s: 1,
  sc: { min: 45, ht: { r: 0 }, at: { r: 3 } }, m: markets
});
const parseMarkets = markets => parse(event(markets), new Map()); const parsePrematchMarkets = markets => parse({ ...event(markets), s: 0, sc: {} }, new Map());
const expected = (one, draw, two) => ({ one, draw, two, under: "", over: "" });
const handicap = { t: 4, st: 23, sov: "0:3", o: [{ n: "1", odd: 2.03 }, { n: "X", odd: 2.18 }, { n: "2", odd: 3.61 }] };

test("skor kaynagindaki sc.s=3 maci tamamlanmis olarak isaretler",()=>{
 const raw={...event([{t:4,st:47,o:[{n:"1",odd:3.79},{n:"X",odd:1.73},{n:"2",odd:2.31}]},{t:4,st:790,o:[{n:"Var",odd:4.73}]},{t:4,st:14,sov:"1.5",o:[{n:"Alt",odd:1.3},{n:"Ust",odd:3.2}]}]),sc:{s:3,min:81,ht:{r:1},at:{r:4}}};
 const parsed=parse(raw,new Map());
 assert.equal(parsed.finished,true);
 assert.equal(parsed.live,false);
 assert.equal(parsed.label,"MS");
});

test("t=1, st=2 gerçek Maç Sonucu marketi varsa kullanılır", () => {
  const parsed = parseMarkets([
    { t: 4, st: 4, o: [{ n: "1", odd: 1.51 }, { n: "X", odd: 3.52 }, { n: "2", odd: 5.20 }] },
    { t: 1, st: 2, o: [{ n: "1", odd: 17.25 }, { n: "X", odd: 14.10 }, { n: "2", odd: 2.44 }] }
  ]);
  assert.deepEqual({ ...parsed.odds }, expected("17.25", "14.10", "2.44"));
});

test("t=1, st=2 yoksa t=4, st=4 Taraf marketinin 1/X/2 oranları kullanılır", () => {
  const parsed = parseMarkets([
    { t: 4, st: 4, o: [{ n: "1", odd: 1.81 }, { n: "X", odd: 3.25 }, { n: "2", odd: 4.10 }] }
  ]);
  assert.deepEqual({ ...parsed.odds }, expected("1.81", "3.25", "4.10"));
});

test("Handikaplı st=23 ve Kalan Maç st=759 marketleri MS olarak alınmaz", () => {
  const parsed = parseMarkets([
    handicap,
    { t: 4, st: 759, o: [{ n: "1", odd: 2.11 }, { n: "X", odd: 3.14 }, { n: "2", odd: 3.75 }] }
  ]);
  assert.deepEqual({ ...parsed.odds }, expected("", "", ""));
});

test("iki geçerli market kimliği de yoksa MS oranları boş kalır", () => {
  const parsed = parseMarkets([
    { t: 4, st: 14, sov: "0:0", o: [{ n: "1", odd: 2.01 }, { n: "X", odd: 3.01 }, { n: "2", odd: 4.01 }] },
    { t: 2, st: 113, sov: "1:0", o: [{ n: "1", odd: 4.99 }, { n: "X", odd: 3.27 }, { n: "2", odd: 1.38 }] }
  ]);
  assert.deepEqual({ ...parsed.odds }, expected("", "", ""));
});

test("maç öncesi gerçek İddaa market kodları 1X2 ve 2,5 Alt/Üst oranlarını çözer", () => {
  const parsed = parsePrematchMarkets([
    { t: 1, st: 2, o: [{ n: "1", odd: 1.83 }, { n: "0", odd: 3.42 }, { n: "2", odd: 3.03 }] },
    { t: 4, st: 14, sov: "2.5", o: [{ n: "Alt", odd: 2.10 }, { n: "Üst", odd: 1.44 }] }
  ]);
  assert.deepEqual({ ...parsed.odds }, { ...expected("1.83", "3.42", "3.03"), under: "2.10", over: "1.44" });
  assert.equal(parsed.odds.under, "2.10");
  assert.equal(parsed.odds.over, "1.44");
  assert.equal(parsed.live, false);
});

test("canlı t=4 market kodları gerçek adları ve çizgileriyle etiketlenir", () => {
  assert.equal(marketName({ t: 4, st: 14, sov: "2.5" }), "Maç Sonucu Alt/Üst (2,5)");
  assert.equal(marketName({ t: 4, st: 63, sov: "1.5" }), "Yarı Alt/Üst (1,5)");
  assert.equal(marketName({ t: 4, st: 252, sov: "0:0" }), "Maç Skoru (0:0)");
  assert.equal(marketName({ t: 4, st: 12, sov: "1" }), "Taraf (1)");
  assert.equal(marketName({ t: 4, st: 131 }), "Karşılıklı Gol / Toplam");
  assert.equal(marketName({ t: 4, st: 4, o: [{ n: "1" }, { n: "X" }, { n: "2" }] }), "Maç Sonucu (1-X-2)");
  assert.equal(marketName({ t: 4, st: 23, sov: "0:1", o: [{ n: "1" }, { n: "X" }, { n: "2" }] }), "Handikaplı Maç Sonucu (0:1)");
  assert.equal(marketName({ t: 4, st: 131, o: [{ n: "Var" }, { n: "Yok" }] }), "Karşılıklı Gol (Var/Yok)");
  assert.equal(marketName({ t: 4, st: 131, sov: "2", o: [{ n: "0-1" }, { n: "2-3" }, { n: "4+" }] }), "Toplam Gol Sayısı (2)");
});
