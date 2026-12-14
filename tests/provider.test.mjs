import test from "node:test";
import assert from "node:assert/strict";
const stamp = Math.floor(Date.UTC(2026,0,5,12,30)/1000);
const event = (id, overrides={}) => ({sid:1,i:id,hn:"Ev "+id,an:"Dep "+id,ci:10,d:stamp,s:0,mbc:3,m:[],...overrides});
let calls=[];
globalThis.fetch=async url=>{
 calls.push(String(url));
 const path=new URL(String(url),"http://localhost").searchParams.get("path")||"";
 let data;
 if(path.includes("/competitions")) data=[{i:10,n:"Süper Lig",cid:"TR"}];
 else if(path.includes("/events?st=1&type=0")) data={events:[event(1),event(2,{sid:2}),event(3,{i:0}),event(4,{hn:""})]};
 else if(path.includes("/events?st=1&type=1")) data={events:[event(1,{s:1,hn:"Canlı Ev"}),event(5,{s:0}),event(6,{s:1})]};
 else if(path.includes("/event/77")) data={event:event(77)};
 else if(path.includes("/event/78")) data={event:{sid:0}};
 else return {ok:false,status:503,json:async()=>({})};
 return {ok:true,json:async()=>({isSuccess:true,data})};
};
const provider=await import("../dist/js/iddaa/provider.js");
test("live market refresh preserves the full market catalogue and updates matching odds",()=>{
 const initial=[
  {t:4,st:14,sov:"2.5",marketName:"Maç Sonucu Alt/Üst",o:[{n:"Alt",odd:1.8},{n:"Üst",odd:2.0}]},
  {t:4,st:131,sov:"2",o:[{n:"0-1",odd:2.1},{n:"2-3",odd:1.9}]},
  {t:4,st:252,sov:"",o:[{n:"0:0",odd:8.5}]}
 ];
 const refreshed=[
  {t:4,st:14,sov:"2.5",o:[{n:"Alt",odd:1.7},{n:"Üst",odd:2.1}]}
 ];
 const merged=provider.mergeMarketSnapshots(initial,refreshed);
 assert.equal(merged.length,3);
 assert.equal(merged.find(m=>m.st===14).o.length,2,"a matching market must drop outcomes absent from the fresh snapshot");
 assert.equal(merged.find(m=>m.st===14).o.some(o=>o.n==="3+"),false,"removed outcomes must not survive from the previous snapshot");
 assert.equal(merged.find(m=>m.st===14).o.find(o=>o.n==="Alt").odd,1.7);
 assert.equal(merged.find(m=>m.st===14).marketName,"Maç Sonucu Alt/Üst");
 assert.equal(merged.find(m=>m.st===131).o.length,2);
 assert.equal(merged.find(m=>m.st===252).o[0].odd,8.5);
});
test("45. dakika sonrasinda ilk yari sonucu ve yari bazli marketler kapanir",()=>{
 const markets=[
  {t:2,st:36,o:[{n:"1",odd:2.1}]},
  {t:2,st:88,o:[{n:"1",odd:2.1}]},
  {t:4,st:47,o:[{n:"1",odd:2.1}]},
  {t:4,st:790,o:[{n:"Var",odd:4.7}]},
  {t:4,st:14,sov:"2.5",o:[{n:"Alt",odd:1.8}]},
  {t:4,st:252,o:[{n:"1-4",odd:8.0}]},
  {t:4,st:900,marketName:"Yari Sonucu",o:[{n:"1",odd:2.2}]},
  {t:4,st:901,marketName:"2. Yari Sonucu",o:[{n:"1",odd:2.2}]}
 ];
 assert.equal(provider.filterExpiredHalfMarkets(markets,45).length,8);
 const secondHalf=provider.filterExpiredHalfMarkets(markets,46);
 assert.deepEqual(secondHalf.map(m=>m.t+"/"+m.st),["4/14","4/252","4/901"]);
 assert.equal(provider.filterExpiredHalfMarkets(secondHalf,75).length,3);
 const named=provider.filterExpiredHalfMarkets(markets,75);
 assert.equal(named.some(m=>m.marketName==="Yari Sonucu"),false);
 assert.equal(named.some(m=>m.marketName==="2. Yari Sonucu"),true);
 assert.equal(provider.filterExpiredHalfMarkets(markets,0,true).some(m=>m.marketName==="2. Yari Sonucu"),true);
});

test("fetchBulletin bülteni normalize eder, canlı tekrarı seçer ve tarihi filtreler",async()=>{
 provider.clearCache(); const rows=await provider.fetchBulletin();
 assert.equal(rows.length,2); const live=rows.find(row=>row.id==="1");
 assert.equal(live.live,true);assert.equal(live.home,"Canlı Ev");assert.equal(live.league,"Süper Lig");assert.equal(live.source,"iddaa.com");
 const d=new Date(stamp*1000);const date=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
 assert.equal((await provider.fetchBulletin({date})).length,2);assert.equal((await provider.fetchBulletin({date:"2026-01-06"})).length,0);
});
test("fetchEvent detayı cache eder ve geçersiz maçta hata verir",async()=>{
 provider.clearCache();const before=calls.length;const first=await provider.fetchEvent(77);const second=await provider.fetchEvent("77");
 assert.equal(first,second);assert.equal(first.id,"77");assert.equal(first.home,"Ev 77");
 assert.equal(calls.length-before,1);
 await assert.rejects(()=>provider.fetchEvent(78),/maç detayı bulunamadı/);
});
test("başarısız HTTP ve API hata yanıtları reddedilir",async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>({ok:false,status:502,json:async()=>({})});
 await assert.rejects(()=>provider.fetchBulletin(),/HTTP 502/);
 globalThis.fetch=async()=>({ok:true,json:async()=>({isSuccess:false,message:"bakım"})});
 await assert.rejects(()=>provider.fetchBulletin(),/bakım/);
 globalThis.fetch=old;
});
test("normalizeMarkets bütün desteklenen market tiplerini ve geçersiz oranları işler",async()=>{
 const markets=[
  {t:1,st:1,o:[{n:"1",odd:1.85},{n:"0",odd:3.2},{n:"2",odd:4.1},{n:"?",odd:2.0}]},
  {t:4,st:203,sov:"2.5",o:[{n:"Alt",odd:1.65},{n:"Üst",odd:2.05}]},
  {t:4,st:14,sov:"2.5",o:[{n:"Alt",odd:1.75},{n:"Üst",odd:1.95}]},
  {t:4,st:14,sov:"0.5",o:[{n:"Alt",odd:1.22},{n:"\u00dcst",odd:4.2}]},
  {t:4,st:14,sov:"1.5",o:[{n:"Alt",odd:1.55},{n:"\u00dcst",odd:2.4}]},
  {t:4,st:203,sov:"3.5",o:[{n:"Alt",odd:2.05},{n:"\u00dcst",odd:1.7}]},
  {t:2,st:60,sov:"0.5",o:[{n:"Alt",odd:1.45},{n:"Üst",odd:2.5}]},
  {t:2,st:89,o:[{n:"Var",odd:1.8},{n:"Yok",odd:2.1}]},
  {t:2,st:88,o:[{n:"1",odd:2},{n:"0",odd:2.8},{n:"2",odd:3.5}]},
  {t:2,st:90,o:[{n:"1 / 1",odd:5.5}]},
  {t:2,st:4,o:[{n:"0-1 gol",odd:3.2},{n:"2-3 gol",odd:2.1},{n:"4-5 gol",odd:4.2},{n:"6+ gol",odd:8}]},
  {t:1,st:1,o:[{n:"1",odd:1},{n:"2",odd:10000},{n:"0",odd:"bad"}]}
 ];
 globalThis.fetch=async url=>({ok:true,json:async()=>({isSuccess:true,data:{event:{sid:1,i:88,hn:"A",an:"B",ci:10,d:stamp,s:0,m:markets}}})});
 provider.clearCache();const result=await provider.fetchEvent(88);
 assert.deepEqual(result.odds,{MS1:"1.85",MSX:"3.20",MS2:"4.10",A25Alt:"1.75",A25Ust:"1.95",A05Alt:"1.22",A05Ust:"4.20",A15Alt:"1.55",A15Ust:"2.40",A35Alt:"2.05",A35Ust:"1.70",IY05Alt:"1.45",IY05Ust:"2.50",KGVar:"1.80",KGYok:"2.10",IY1:"2.00",IYX:"2.80",IY2:"3.50",IYMS11:"5.50",TGA01:"3.20",TGA23:"2.10",TGA45:"4.20",TGA6:"8.00"});
});
test("seçilen 11 Aralık bülteninde 13 Aralık maçları bulunmaz",async()=>{
 const day11=Math.floor(Date.UTC(2026,11,11,12,0)/1000);
 const day13=Math.floor(Date.UTC(2026,11,13,12,0)/1000);
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async url=>{
  const path=new URL(String(url),"http://localhost").searchParams.get("path")||"";
  let data;
  if(path.includes("/competitions")) data=[{i:10,n:"Süper Lig",cid:"TR"}];
  else if(path.includes("/events?st=1&type=0")) data={events:[event(11,{d:day11}),event(13,{d:day13})]};
  else if(path.includes("/events?st=1&type=1")) data={events:[]};
  else return {ok:false,status:404,json:async()=>({})};
  return {ok:true,json:async()=>({isSuccess:true,data})};
 };
 try {
  provider.clearCache();
  const rows=await provider.fetchBulletin({date:"2026-12-11"});
  assert.deepEqual(rows.map(row=>row.id),["11"]);
  assert.equal(rows[0].date,"11/12/2026");
 } finally { globalThis.fetch=originalFetch; provider.clearCache(); }
});
