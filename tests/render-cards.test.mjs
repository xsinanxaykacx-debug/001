import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
const dom=new JSDOM("<!doctype html><body><div id='cards'></div></body>"); globalThis.document=dom.window.document; globalThis.window=dom.window;
const {firoMarketTone,firoProbabilityTone,kartlariGoster}=await import("../dist/js/ui/render-cards.js");
test("market tone sınıfları market ailesine göre seçilir",()=>{
 assert.equal(firoMarketTone("Korner Alt/Üst"),"tone-corner");assert.equal(firoMarketTone("Sarı Kart"),"tone-card");assert.equal(firoMarketTone("Karşılıklı Gol"),"tone-kg");
 assert.equal(firoMarketTone("İlk Yarı Sonucu"),"tone-half");assert.equal(firoMarketTone("Toplam Gol Alt/Üst"),"tone-goals");assert.equal(firoMarketTone("Maç Sonucu"),"tone-ms");
});
test("olasılık tone sınırlarını sınıflandırır",()=>{
 assert.equal(firoProbabilityTone("x"),"probability-very-low");assert.equal(firoProbabilityTone(49.9),"probability-very-low");assert.equal(firoProbabilityTone(50),"probability-low");
 assert.equal(firoProbabilityTone(60),"probability-mid");assert.equal(firoProbabilityTone(70),"probability-high");assert.equal(firoProbabilityTone(80),"probability-very-high");
});
test("kartlariGoster market dağılımı ve marjsız olasılığı render eder",()=>{
 const host=document.getElementById("cards");const market={title:"Maç Sonucu",matched:3,rows:[{result:"1"},{result:"X"},{result:"1"}],outcomes:["1","X","2"],getOutcome:r=>r.result,aktifKeys:["MS1"],type:"Tam"};
 kartlariGoster(null,"",{marketSonuclari:[market],marketCardsEl:host,marjdanArindirilmisOlasiliklar:()=>new Map([["1",50]])});
 assert.equal(host.querySelectorAll(".market-analysis-card").length,1);assert.equal(host.querySelectorAll(".market-analysis-row").length,3);assert.match(host.textContent,/Marjsız %50,0/);
});
test("KDO bağlamı boş market ve sonuçsuz market açıklamalarını gösterir",()=>{
 const host=document.getElementById("cards");const groups=[{title:"Maç Sonucu",outcomes:["1","X"],getOutcome:()=>null}];
 kartlariGoster([{Skor:"-"}],"MS 1",{gruplar:groups,marketSonuclari:[],marketCardsEl:host});
 assert.equal(host.style.display,"grid");assert.match(host.textContent,/Seçili KDO kombinasyonu/);assert.match(host.textContent,/sonucu hesaplanabilecek skor/);
 kartlariGoster(null,"",{marketSonuclari:[],marketCardsEl:host});assert.equal(host.style.display,"none");
});
test("market eşleşme yokken tanılama satırlarını gösterir",()=>{
 const host=document.getElementById("cards");const market={title:"KG",matched:0,rows:[],outcomes:["Var","Yok"],getOutcome:()=>null,aktifKeys:["KGVar"],diagnostics:[{label:"KG Var",target:2,min:1.9,max:2.1,rangeCount:4,exact:1,valid:3}]};
 kartlariGoster(null,"",{marketSonuclari:[market],marketCardsEl:host});assert.match(host.textContent,/Oran bazında kontrol/);
});
test("reliability indicator renders score and correct high/medium/low colors",()=> {
 const host=document.getElementById("cards");
 const makeMarket=(result,n=120)=>({
  title:"Maç Sonucu",matched:n,keys:["MS1","MSX","MS2"],aktifKeys:["MS1"],
  rows:Array.from({length:n},(_,i)=>({result:i<Math.round(n*result)?"1":"X"})),
  outcomes:["1","X","2"],getOutcome:r=>r.result,type:"Tam"
 });
 kartlariGoster(null,"",{marketSonuclari:[makeMarket(0.9,600)],marketCardsEl:host,targets:{MS1:1.11}});
 const high=host.querySelector(".reliability-indicator");
 assert.ok(high);
 assert.match(high.className,/reliability-high/);
 assert.equal(high.getAttribute("aria-label").split(" · ")[0],"Yüksek Güven");

 kartlariGoster(null,"",{marketSonuclari:[makeMarket(0.55,120)],marketCardsEl:host,targets:{MS1:1.82}});
 assert.match(host.querySelector(".reliability-indicator").className,/reliability-medium/);

 kartlariGoster(null,"",{marketSonuclari:[makeMarket(0.1,10)],marketCardsEl:host,targets:{MS1:9}});
 assert.match(host.querySelector(".reliability-indicator").className,/reliability-low/);
});
