import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { trLower, skorParcala, skorSonucKodu, gecerliGolSkoruMu } from "../dist/js/core/score.js";
const dom=new JSDOM("<!doctype html><body><input id='url'><div id='durum'></div><div id='refOzetBar'></div><input id='refMS1'><input id='refMSX'><input id='refMS2'><input id='refEvSahibi'><input id='refDeplasman'></body>",{url:"http://localhost"});
globalThis.document=dom.window.document;globalThis.window=dom.window;
window.EXOR={score:{trLower,skorParcala,skorSonucKodu,gecerliGolSkoruMu}};
let fetchMode="ok";
const stamp=Math.floor(Date.UTC(2026,0,5,12,30)/1000);
globalThis.fetch=async url=>{
 const path=new URL(String(url),"http://localhost").searchParams.get("path")||"";
 let data;
 if(path.includes("/competitions")) data=[{i:10,n:"Lig",cid:"TR"}];
 else if(path.includes("/events?st=1&type=0")) data={events:[{sid:1,i:123456,hn:"Ev Takım",an:"Dep Takım",ci:10,d:stamp,s:0,m:[{t:1,st:1,o:[{n:"1",odd:1.85},{n:"0",odd:3.2},{n:"2",odd:4.1}]}]}]};
 else if(path.includes("/events?st=1&type=1")) data={events:[]};
 else throw new Error("unexpected");
 if(fetchMode==="http")return {ok:false,status:500,json:async()=>({})};
 return {ok:true,json:async()=>({isSuccess:true,data})};
};
const scraper=await import("../dist/js/mackolik/scraper.js");
test("takimIsimleriniAyikla takım düğümlerinden ve başlıktan isimleri alır",()=>{
 const page=new JSDOM("<!doctype html><html><head><title>Galatasaray - Fenerbahçe Maç Detayları</title></head><body><div class='team-left'>12 Galatasaray MS</div><div class='team-right'>Fenerbahçe 3</div></body></html>");
 assert.deepEqual(scraper.takimIsimleriniAyikla(page.window.document,""),{ev:"Galatasaray",dep:"Fenerbahçe"});
 const titlePage=new JSDOM("<!doctype html><title>Ajax vs PSV | Maç Özeti</title><body></body>");
 assert.deepEqual(scraper.takimIsimleriniAyikla(titlePage.window.document,""),{ev:"Ajax",dep:"PSV"});
});
test("referansMacOzetiAyikla skor, ilk yarı, tarih ve lig alanlarını parse eder",()=>{
 const page=new JSDOM("<!doctype html><body><div class='match-score'>2-1</div><div class='match-date'>05/01/2026</div><div class='league-name'>Türkiye Süper Lig</div><p>İY: 1-0</p></body>");
 assert.deepEqual(scraper.referansMacOzetiAyikla(page.window.document,"",{ev:"A",dep:"B"}),{ev:"A",dep:"B",iySkor:"1-0",msSkor:"2-1",tarih:"05/01/2026",lig:"Türkiye Süper Lig"});
});
test("takım adı temizleme ve yardımcı sayı/tarih dönüştürücüleri sınırları işler",()=>{
 assert.equal(scraper.takimAdiTemizle("12 Beşiktaş 2"),"Beşiktaş");
 assert.equal(scraper.mackolikSayi("2,45"),"2.45");assert.equal(scraper.mackolikSayi("1"),"");assert.equal(scraper.mackolikSayi("x"),"");
 assert.equal(scraper.mackolikTarihFormatla("2026-01-05"),"05/01/2026");assert.throws(()=>scraper.mackolikTarihFormatla("bad"),/tarih/);
});
test("referansCek İddaa ID ile oranları ve takım adlarını aktarır",async()=>{
 document.getElementById("url").value="https://example.test/match?id=123456";
 await scraper.referansCek();
 assert.equal(document.getElementById("refMS1").value,"1.85");assert.equal(document.getElementById("refMSX").value,"3.20");
 assert.equal(document.getElementById("refEvSahibi").value,"Ev Takım");assert.equal(document.getElementById("refDeplasman").value,"Dep Takım");
 assert.match(document.getElementById("durum").textContent,/oran aktarıldı/);
});
test("referansCek hatalı URL ve bültende bulunmayan maçı durum alanına yazar",async()=>{
 document.getElementById("url").value="https://example.test/no-id";await scraper.referansCek();
 assert.match(document.getElementById("durum").textContent,/sayısal maç ID/);
 document.getElementById("url").value="999999";await scraper.referansCek();
 assert.match(document.getElementById("durum").textContent,/güncel İddaa bülteninde bulunamadı/);
});
test("Maçkolik proxy JSON ve referans özet bileşeni başarılı/hatalı yanıtları yönetir",async()=>{
 const {referansOzetGoster,mackolikProxyJson,durumMesajiGoster}=scraper;
 globalThis.fetch=async()=>({ok:true,json:async()=>({m:[{i:1}]})});
 assert.deepEqual(await mackolikProxyJson("https://example.test"),{m:[{i:1}]});
 globalThis.fetch=async()=>({ok:true,json:async()=>({bad:true})});
 await assert.rejects(()=>mackolikProxyJson("https://example.test"),/beklenen maç listesini/);
 globalThis.fetch=async()=>({ok:false,status:404,text:async()=>"not found"});
 await assert.rejects(()=>mackolikProxyJson("https://example.test"),/HTTP 404/);
 referansOzetGoster({ev:"Ev",dep:"Dep",iySkor:"1-0",msSkor:"2-1",tarih:"05/01/2026",lig:"Lig"});
 assert.equal(document.getElementById("refOzetBar").querySelectorAll(".ref-badge").length,5);
 durumMesajiGoster("test","status-ok");assert.equal(document.getElementById("durum").className,"status-ok");
});