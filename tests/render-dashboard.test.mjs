import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { skorParcala, skorSonucKodu } from "../dist/js/core/score.js";
import { wilsonInterval } from "../dist/js/core/stats.js";
const ids = ["genelBakis","istatistikler","oranFrekans","ortIYGol","ortMSGol","scoreHeatmap","scoreHeatmapNote","scoreHeatmapPanel","exorLeagueReport","exorTeamReport","exorPerformanceReportNote","analizDurumu","ovAylikGrafik","ovAylikTrend","ovAylikTrendNot","ovEslesen","ovGol","ovGuvenAraligi","ovGuvenNotu","ovKart","ovKartNot","ovKGNot","ovKornerNot","ovOranAralik","ovOranAralikNot","ovOranHistogram","ovSkor","ovSkorListesi","ovSkorMatrisi","ovSkorTop","ovSkorTopNot","ovSonucDagilim","ovGolDagilim","ovKGBilgi","ovIYDagilim","ovKorner"];
for (const id of ["sayiIY1","sayiIYX","sayiIY2","sayi1","sayiX","sayi2","sayiAlt","sayiUst","sayiKGVar","sayiKGYok","sayiKG25Ust","sayiTGA01","sayiTGA23","sayiTGA45","sayiTGA6"]) ids.push(id);
for (const id of ["IY1","IYX","IY2","1","X","2","Alt","Ust","KGVar","KGYok","KG25Ust","TGA01","TGA23","TGA45","TGA6"]) ids.push("yuzde"+id);
for (const code of ["11","1X","12","X1","XX","X2","21","2X","22"]) ids.push("sayiIYMS"+code,"yuzdeIYMS"+code);
for (const code of ["1Alt","XAlt","2Alt","1Ust","XUst","2Ust"]) ids.push("sayiMS25_"+code,"yuzdeMS25_"+code,"sayiMS15_"+code,"yuzdeMS15_"+code);
const dom = new JSDOM("<!doctype html><body>"+ids.map(id=>"<div id='"+id+"'></div>").join("")+"</body>", {url:"http://localhost"});
globalThis.document = dom.window.document; globalThis.window = dom.window;
window.EXOR = {score:{skorParcala,skorSonucKodu},stats:{wilsonInterval}};
window.istatistikKutulariniRenklendir = () => {};
const dashboard = await import("../dist/js/ui/render-dashboard.js");
test("drawBars boş payda ve dolu dağılımı render eder", () => {
 dashboard.drawBars("ovEslesen",[["Ev",3],["Dep",1]],4,"Veri yok");
 assert.equal(document.querySelectorAll("#ovEslesen .bar-row").length,2);
 assert.equal(document.querySelector(".bar-fill").style.width,"75%");
 dashboard.drawBars("ovEslesen",[],0,"Veri yok"); assert.equal(document.getElementById("ovEslesen").textContent,"Veri yok");
});
test("hesaplaIstatistik İY/MS, gol ortalaması ve market sayılarını hesaplar", () => {
 dashboard.hesaplaIstatistik([{"Skor":"2-1","İY Skor":"1-0"},{"Skor":"0-0","İY Skor":"0-0"},{"Skor":"4-2","İY Skor":"2-1"},{"Skor":"-","İY Skor":"-"}]);
 assert.equal(document.getElementById("ortMSGol").textContent,"3.00"); assert.equal(document.getElementById("ortIYGol").textContent,"1.33");
 assert.equal(document.getElementById("sayiIYMS11").textContent,"2"); assert.equal(document.getElementById("sayiIYMSXX").textContent,"1");
 assert.equal(document.getElementById("sayiKGVar").textContent,"2");
 assert.equal(document.getElementById("istatistikler").hidden,true);
 assert.equal(document.getElementById("istatistikler").style.display,"none");
});
test("archive-native score headers feed dashboard statistics and summary", () => {
 const rows = [
  {"Tarih":"2025-05-01","Lig/Sezon":"Lig A","Ev Sahibi":"Ev A","Deplasman":"Dep A","Ms Skor":"2-1","1y Skor":"1-0"},
  {"Tarih":"2025-05-02","Lig/Sezon":"Lig A","Ev Sahibi":"Ev B","Deplasman":"Dep B","Ms Skor":"1-1","1y Skor":"0-0"},
  {"Tarih":"2025-05-03","Lig/Sezon":"Lig A","Ev Sahibi":"Ev C","Deplasman":"Dep C","Ms Skor":"0-2","1y Skor":"0-1"}
 ];
 dashboard.hesaplaIstatistik(rows);
 assert.equal(document.getElementById("ortMSGol").textContent,"2.33");
 assert.equal(document.getElementById("ortIYGol").textContent,"0.67");
 dashboard.analizPaneliniGuncelle(rows);
 assert.equal(document.getElementById("ovSkor").textContent,"3");
 assert.equal(document.getElementById("ovGol").textContent,"2,33");
 assert.equal(document.getElementById("ovIYDagilim").textContent.includes("İlk yarı skor verisi bulunamadı"),false);
});
test("analizPaneliniGuncelle overview, dağılımlar, aylık grafik ve oran bandı üretir", () => {
 const rows = [
 {"Tarih":"2026-01-03","Lig/Sezon":"Lig A","Ev Sahibi":"Ev A","Deplasman":"Dep A","Skor":"2-1","İY Skor":"1-0","Maç Sonucu | 1":"1.80","Maç Sonucu | X":"3.20","Maç Sonucu | 2":"4.00","MS Korner":"5-3","Sarı Kart":"2-1"},
 {"Tarih":"2026-01-04","Lig/Sezon":"Lig A","Ev Sahibi":"Ev B","Deplasman":"Dep B","Skor":"1-1","İY Skor":"0-0","Maç Sonucu | 1":"1.82","Maç Sonucu | X":"3.10","Maç Sonucu | 2":"4.10","MS Korner":"4-4","Sarı Kart":"1-2"},
 {"Tarih":"03/02/2026","Lig/Sezon":"Lig A","Ev Sahibi":"Ev C","Deplasman":"Dep C","Skor":"0-2","İY Skor":"0-1","Maç Sonucu | 1":"1.84","Maç Sonucu | X":"3.00","Maç Sonucu | 2":"4.20","MS Korner":"2-6","Kırmızı Kart":"0-1"}];
 dashboard.analizPaneliniGuncelle(rows);
 assert.equal(document.getElementById("ovEslesen").textContent,"3"); assert.equal(document.getElementById("ovSkor").textContent,"3");
 assert.equal(document.getElementById("ovGol").textContent,"2,33"); assert.equal(document.querySelectorAll("#ovSkorListesi .score-row").length,3);
 assert.ok(document.querySelector("#ovOranAralik table")); assert.ok(document.querySelector("#ovAylikTrend table"));
 assert.equal(document.getElementById("exorLeagueReport").querySelectorAll("tbody tr").length,1);
});
test("performans raporu eksik skorları atlar ve boş örneklem mesajı üretir", () => {
 dashboard.exorPerformansRaporunuGuncelle([{"Lig/Sezon":"Lig A","Ev Sahibi":"A","Deplasman":"B","Skor":"1-0"},{"Skor":"-"}]);
 assert.match(document.getElementById("exorPerformanceReportNote").textContent,/1 geçerli skorlu maç \/ 1 skorsuz kayıt/);
 dashboard.exorPerformansRaporunuGuncelle([]); assert.match(document.getElementById("exorLeagueReport").textContent,/raporlanabilir skor/);
});
test("eşleşen skor ısı haritası skorları sayar ve boş durumda paneli gizler", () => {
 dashboard.eslesenSkorIsiHaritasiniGuncelle([{"Skor":"2-1"},{"Skor":"2-1"},{"Skor":"5-0"}]);
 assert.equal(document.getElementById("scoreHeatmapPanel").style.display,"block"); assert.match(document.getElementById("scoreHeatmapNote").textContent,/2 geçerli skor/);
 dashboard.eslesenSkorIsiHaritasiniGuncelle([]); assert.equal(document.getElementById("scoreHeatmapPanel").style.display,"none");
});