import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { skorParcala, skorSonucKodu, skorGolBilgisi } from "../dist/js/core/score.js";
const dom = new JSDOM("<!doctype html><body><table id='sonucTablosu'><thead><tr id='theadRow'></tr></thead><tbody></tbody></table><div id='sayfalama'><span id='sayfaBilgi'></span><button id='btnPrev'></button><button id='btnNext'></button></div><div id='sayac'></div><button id='btnKartTemizle'></button><div id='scoreHeatmapPanel'></div><div id='istatistikler'></div><div id='genelBakis'></div><div id='veriKapsami'></div><div id='oranFrekans'></div><div id='matchRecommendations'></div><div id='commonMarketMatches'></div><div id='marketAnalysisCards'></div><div id='refOzetBar'></div><div id='durum'></div><div id='steppedOddsAnalysis'></div></body>",{url:"http://localhost"});
globalThis.document=dom.window.document; globalThis.window=dom.window; globalThis.alert=m=>{globalThis.lastAlert=m;}; globalThis.localStorage=dom.window.localStorage;
window.EXOR={score:{skorParcala,skorSonucKodu,skorGolBilgisi}};
window.CSV_COLS=["Tarih","Saat","Lig/Sezon","Ev Sahibi","Deplasman","İY Skor","Skor","Maç Sonucu | 1"]; window.ORAN_SUTUNLARI=["Maç Sonucu | 1"];
window.SAYFA_BASI=2; window.GUNCEL_SAYFA=1; window.GORUNEN_ESLESENLER=[]; window.TUM_ESLESENLER=[]; window.SON_ARAMA_ORAN_ESLESTIRMESI=false; window.SIRALAMA_SUTUN=""; window.SIRALAMA_YON=1;
window.aktifCsvKutulariniAl=()=>[]; window.durumMesajiGoster=()=>{}; window.analizPaneliniGuncelle=()=>{};
const table=await import("../dist/js/ui/render-table.js");
const sample=[
{"Tarih":"01.01.2026","Saat":"12:00","Lig/Sezon":"Lig","Ev Sahibi":"A","Deplasman":"B","İY Skor":"1-0","Skor":"2-1","Maç Sonucu | 1":"1.80"},
{"Tarih":"02.01.2026","Saat":"13:00","Lig/Sezon":"Lig","Ev Sahibi":"C","Deplasman":"D","İY Skor":"0-0","Skor":"1-1","Maç Sonucu | 1":"2.40"},
{"Tarih":"03.01.2026","Saat":"14:00","Lig/Sezon":"Lig","Ev Sahibi":"E","Deplasman":"F","İY Skor":"0-1","Skor":"0-2","Maç Sonucu | 1":"3.20"}];
const matchResults = await import("../dist/js/ui/render-match-results.js");
test("match results table header and empty state exports render the current DOM", () => {
  const header = document.createElement("tr");
  window.sutunSirala = column => { window.lastSortedColumn = column; };
  matchResults.renderMatchTableHeader(header, ["Tarih", "Ev Sahibi"]);
  assert.deepEqual([...header.querySelectorAll("th")].map(cell => cell.textContent), ["Tarih", "Ev Sahibi"]);
  header.querySelectorAll("th")[1].click();
  assert.equal(window.lastSortedColumn, "Ev Sahibi");

  const body = document.createElement("tbody");
  matchResults.renderEmptyMatchTable(body, 4);
  assert.equal(body.querySelector("td").colSpan, 4);
  assert.equal(body.textContent, "Eşleşen maç bulunamadı.");
});

test("renderMarketResults handles an empty archive result without stale shared matches", () => {
  const marketCardsEl = document.createElement("div");
  const commonPanel = document.getElementById("commonMarketMatches");
  commonPanel.textContent = "old result";
  document.body.append(marketCardsEl);
  window.kartlariGoster = () => {};
  window.gruplar = [];

  matchResults.renderMarketResults({
    marketSonuclari: [],
    gruplar: [],
    marketCardsEl,
    marjdanArindirilmisOlasiliklar: {},
    targets: [],
    aktifKeys: [],
    adaylar: [],
    tekilMap: new Map(),
    ortakOranAnalizi: () => null
  });

  assert.equal(marketCardsEl.children.length, 0);
  assert.equal(commonPanel.style.display, "none");
  assert.equal(commonPanel.childElementCount, 0);
  marketCardsEl.remove();
});

test("renderMarketResults reports broad tolerance samples and empty or unreadable common matches", () => {
  const marketCardsEl = document.createElement("div");
  const commonPanel = document.getElementById("commonMarketMatches");
  const rows = Array.from({ length: 200 }, (_, index) => ({ index }));
  const market = {
    title: "MS 1",
    rows,
    matched: 200,
    diagnostics: [{ rangeCount: 1 }],
    type: "Tolerans",
    aktifKeys: ["MS1"],
    getOutcome: () => "1"
  };
  const baseContext = {
    marketSonuclari: [market],
    gruplar: [],
    marketCardsEl,
    marjdanArindirilmisOlasiliklar: {},
    targets: [],
    aktifKeys: ["MS1"],
    adaylar: rows,
    tekilMap: new Map(),
    competitionPerformance: {
      status: "OK",
      leagueName: "Test Lig",
      homeTeam: "Ev",
      awayTeam: "Deplasman",
      segments: Object.fromEntries(["league", "homeAtHome", "awayAway", "headToHead"].map(key => [key, { validScoreCount: 0, matchCount: 0 }]))
    },
    teamPerformance: { status: "ERROR", reason: "Takım performansı için uygun veri yok." },
    ortakOranAnalizi: () => ({
      candidateCount: 200,
      max: 0,
      topRows: [],
      dagilim: new Map([[0, 200]]),
      matchedAny: 0
    })
  };

  matchResults.renderMarketResults(baseContext);
  assert.match(marketCardsEl.textContent, /Geniş örneklem, ancak ±0,05 tolerans etkili/);
  assert.match(commonPanel.textContent, /Seçili oranlardan en az biriyle eşleşen tarihsel maç bulunamadı/);

  baseContext.ortakOranAnalizi = () => ({
    candidateCount: 200,
    max: 1,
    topRows: [],
    dagilim: new Map([[0, 10], [1, 190]]),
    matchedAny: 190,
    conflict: false,
    valid: 0,
    wins: 0
  });
  matchResults.renderMarketResults(baseContext);
  assert.match(commonPanel.textContent, /sonuç yüzdesi hesaplanacak okunabilir skor bulunamadı/);
  marketCardsEl.remove();
});

test("cizSayfa tabloyu oluşturur ve sayfalamayı sınırlar",()=>{
 window.GORUNEN_ESLESENLER=[...sample]; table.cizSayfa();
 assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length,2); assert.equal(document.getElementById("sayfaBilgi").textContent,"Sayfa 1 / 2");
 assert.equal(document.getElementById("btnPrev").disabled,true); table.sayfaDegistir(1);
 assert.equal(document.querySelectorAll("#sonucTablosu tbody tr").length,1); assert.equal(document.getElementById("btnNext").disabled,true);
});
test("satirKartFiltreyeUygunMu temel skor filtrelerini uygular",()=>{
 const row=sample[0]; for(const f of ["ms:1","iy:1","au25:Ust","kg:Var","kg25ust:","tga:2-3","iyms:11","ms25:1Ust","ms15:1Ust"]) assert.equal(table.satirKartFiltreyeUygunMu(row,f),true,f);
 assert.equal(table.satirKartFiltreyeUygunMu({"Skor":"-"},"ms:1"),false); assert.equal(table.satirKartFiltreyeUygunMu(row,"unknown:x"),true); assert.equal(table.satirKartFiltreyeUygunMu(row,""),true);
});
test("kartFiltrele ve sıfırlama görünür kayıtları günceller",()=>{
 window.TUM_ESLESENLER=[...sample]; window.GORUNEN_ESLESENLER=[...sample]; table.kartFiltrele("ms:X",null);
 assert.equal(window.GORUNEN_ESLESENLER.length,1); assert.equal(document.getElementById("sayac").textContent,"— 1 / 3 maç");
 table.kartFiltreSifirla(); assert.equal(window.GORUNEN_ESLESENLER.length,3);
});
test("sutunSirala sayısal kolonları artan ve azalan sıralar",()=>{
 window.GORUNEN_ESLESENLER=[...sample]; table.sutunSirala("Maç Sonucu | 1");
 assert.deepEqual(window.GORUNEN_ESLESENLER.map(r=>r["Maç Sonucu | 1"]),["1.80","2.40","3.20"]);
 table.sutunSirala("Maç Sonucu | 1"); assert.deepEqual(window.GORUNEN_ESLESENLER.map(r=>r["Maç Sonucu | 1"]),["3.20","2.40","1.80"]);
});
test("indirCSV UTF-8 BOM ve tırnak kaçışlı CSV üretir",()=>{
 window.GORUNEN_ESLESENLER=[{"Tarih":"01.01.2026","Ev Sahibi":"A B","Skor":"2-1","Maç Sonucu | 1":"1.80"}]; window.TUM_ESLESENLER=[];
 const original=URL.createObjectURL; let blobArg,clicked=false,clickedAnchor=null; URL.createObjectURL=blob=>{blobArg=blob;return "blob:test";};
 const oldClick=dom.window.HTMLAnchorElement.prototype.click; dom.window.HTMLAnchorElement.prototype.click=function(){clicked=true;clickedAnchor=this;};
 try { table.indirCSV(); assert.equal(clicked,true); assert.equal(clickedAnchor.download,"oran_eslesmeleri.csv"); assert.ok(blobArg); }
 finally {URL.createObjectURL=original;dom.window.HTMLAnchorElement.prototype.click=oldClick;}
});
test("boş CSV indirme uyarı verir",()=>{window.GORUNEN_ESLESENLER=[];window.TUM_ESLESENLER=[];table.indirCSV();assert.equal(globalThis.lastAlert,"İndirilecek maç yok.");});