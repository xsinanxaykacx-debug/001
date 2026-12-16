// Faz 6: dashboard ve istatistik render katman?.
import { veriKapsaminiGoster } from "../data/csv-loader.js?v=20261211-12";
import { h } from "../core/dom.js";
import { satirSkorunuAl } from "../core/score.js";
import { renderHeatmap, renderLineChart, renderHistogram, buildOddsHistogram, buildScoreMatrix } from "./charts.js";
export function drawBars(id,items,denominator,emptyText){
    const fmt=n=>Number(n).toLocaleString("tr-TR");
    const target=document.getElementById(id); target.replaceChildren();
    if(!denominator){target.replaceChildren(h("div", { className: "analysis-empty" }, emptyText));return;}
    for(const [label,count] of items){
      const percent=count/denominator*100;
      const row=document.createElement("div");row.className="bar-row";
      const name=document.createElement("strong");name.textContent=label;
      const track=document.createElement("div");track.className="bar-track";
      const fill=document.createElement("div");fill.className="bar-fill "+(percent>=60?"is-high":percent>=30?"is-mid":"is-low");fill.style.width=percent.toFixed(1)+"%";track.appendChild(fill);
      const value=document.createElement("span");value.className="bar-value";value.textContent=fmt(count)+" · %"+Math.round(percent);
      row.append(name,track,value);target.appendChild(row);
    }
}
export function hesaplaIstatistik(rows) {
  const setTextIfPresent = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  let sayiIY1 = 0, sayiIYX = 0, sayiIY2 = 0;
  let sayi1 = 0, sayiX = 0, sayi2 = 0, sayiAlt = 0, sayiUst = 0, sayiKGVar = 0, sayiKGYok = 0, sayiKG25Ust = 0;
  let sayiTGA01 = 0, sayiTGA23 = 0, sayiTGA45 = 0, sayiTGA6 = 0;
  let toplamMSGol = 0, toplamIYGol = 0;
  let gecerliIY = 0, gecerliMac = 0, gecerliIYMS = 0;

  const iymsSayilar = {
    "11": 0, "1X": 0, "12": 0,
    "X1": 0, "XX": 0, "X2": 0,
    "21": 0, "2X": 0, "22": 0
  };

  const ms25Sayilar = {
    "1Alt": 0, "XAlt": 0, "2Alt": 0,
    "1Ust": 0, "XUst": 0, "2Ust": 0  };

  const ms15Sayilar = {
    "1Alt": 0, "XAlt": 0, "2Alt": 0,
    "1Ust": 0, "XUst": 0, "2Ust": 0
  };

  const skorParcala = window.EXOR.score.skorParcala;
  const sonucKodu = window.EXOR.score.skorSonucKodu;

  for (const row of rows) {
    const msSkor = skorParcala(satirSkorunuAl(row, "ms"));
    const iySkor = skorParcala(satirSkorunuAl(row, "iy"));

    let iyKod = "";
    if (iySkor) {
      const [iyEv, iyDep] = iySkor;
      gecerliIY++;
      toplamIYGol += (iyEv + iyDep);
      iyKod = sonucKodu(iyEv, iyDep);
      if (iyKod === "1") sayiIY1++;
      else if (iyKod === "X") sayiIYX++;
      else sayiIY2++;
    }

    if (msSkor) {
      const [ev, dep] = msSkor;
      gecerliMac++;
      const msKod = sonucKodu(ev, dep);
      if (msKod === "1") sayi1++;
      else if (msKod === "X") sayiX++;
      else sayi2++;

      const toplamGol = ev + dep;
      toplamMSGol += toplamGol;
      if (toplamGol <= 2) sayiAlt++;
      else sayiUst++;

      const kgVar = (ev > 0 && dep > 0);
      if (kgVar) sayiKGVar++;
      else sayiKGYok++;

      if (kgVar && toplamGol > 2) sayiKG25Ust++;

      if (toplamGol <= 1) sayiTGA01++;
      else if (toplamGol <= 3) sayiTGA23++;
      else if (toplamGol <= 5) sayiTGA45++;
      else sayiTGA6++;

      const altUst25 = toplamGol <= 2 ? "Alt" : "Ust";
      ms25Sayilar[msKod + altUst25]++;

      const altUst15 = toplamGol <= 1 ? "Alt" : "Ust";
      ms15Sayilar[msKod + altUst15]++;

      if (iySkor) {
        const iymsKod = iyKod + msKod;
        if (iymsSayilar.hasOwnProperty(iymsKod)) {
          iymsSayilar[iymsKod]++;
          gecerliIYMS++;
        }
      }
    }
  }

  const yuzde = (s, payda) => payda === 0 ? "%0" : `(%${Math.round((s / payda) * 100)})`;

  setTextIfPresent("sayiIY1", sayiIY1); setTextIfPresent("yuzdeIY1", yuzde(sayiIY1, gecerliIY));
  setTextIfPresent("sayiIYX", sayiIYX); setTextIfPresent("yuzdeIYX", yuzde(sayiIYX, gecerliIY));
  setTextIfPresent("sayiIY2", sayiIY2); setTextIfPresent("yuzdeIY2", yuzde(sayiIY2, gecerliIY));

  setTextIfPresent("sayi1", sayi1); setTextIfPresent("yuzde1", yuzde(sayi1, gecerliMac));
  setTextIfPresent("sayiX", sayiX); setTextIfPresent("yuzdeX", yuzde(sayiX, gecerliMac));
  setTextIfPresent("sayi2", sayi2); setTextIfPresent("yuzde2", yuzde(sayi2, gecerliMac));
  setTextIfPresent("sayiAlt", sayiAlt); setTextIfPresent("yuzdeAlt", yuzde(sayiAlt, gecerliMac));
  setTextIfPresent("sayiUst", sayiUst); setTextIfPresent("yuzdeUst", yuzde(sayiUst, gecerliMac));
  setTextIfPresent("sayiKGVar", sayiKGVar); setTextIfPresent("yuzdeKGVar", yuzde(sayiKGVar, gecerliMac));
  setTextIfPresent("sayiKGYok", sayiKGYok); setTextIfPresent("yuzdeKGYok", yuzde(sayiKGYok, gecerliMac));
  setTextIfPresent("sayiKG25Ust", sayiKG25Ust); setTextIfPresent("yuzdeKG25Ust", yuzde(sayiKG25Ust, gecerliMac));

  setTextIfPresent("sayiTGA01", sayiTGA01); setTextIfPresent("yuzdeTGA01", yuzde(sayiTGA01, gecerliMac));
  setTextIfPresent("sayiTGA23", sayiTGA23); setTextIfPresent("yuzdeTGA23", yuzde(sayiTGA23, gecerliMac));
  setTextIfPresent("sayiTGA45", sayiTGA45); setTextIfPresent("yuzdeTGA45", yuzde(sayiTGA45, gecerliMac));
  setTextIfPresent("sayiTGA6", sayiTGA6); setTextIfPresent("yuzdeTGA6", yuzde(sayiTGA6, gecerliMac));

  setTextIfPresent("ortMSGol", gecerliMac > 0 ? (toplamMSGol / gecerliMac).toFixed(2) : "0.00");
  setTextIfPresent("ortIYGol", gecerliIY > 0 ? (toplamIYGol / gecerliIY).toFixed(2) : "0.00");

  for (const kod of Object.keys(iymsSayilar)) {
    setTextIfPresent("sayiIYMS" + kod, iymsSayilar[kod]);
    setTextIfPresent("yuzdeIYMS" + kod, yuzde(iymsSayilar[kod], gecerliIYMS));
  }

  for (const kod of Object.keys(ms25Sayilar)) {
    setTextIfPresent("sayiMS25_" + kod, ms25Sayilar[kod]);
    setTextIfPresent("yuzdeMS25_" + kod, yuzde(ms25Sayilar[kod], gecerliMac));
  }

  for (const kod of Object.keys(ms15Sayilar)) {
    setTextIfPresent("sayiMS15_" + kod, ms15Sayilar[kod]);
    setTextIfPresent("yuzdeMS15_" + kod, yuzde(ms15Sayilar[kod], gecerliMac));  }

  if (typeof window.istatistikKutulariniRenklendir === "function") {
    window.istatistikKutulariniRenklendir();
  }
  const statsPanel = document.getElementById("istatistikler");
  if (statsPanel) {
    statsPanel.hidden = true;
    statsPanel.style.display = "none";
  }
}
export function oranFrekansiniGoster(rows, aktifKeys, cols) {
  const el = document.getElementById("oranFrekans");
  if (!el) return;
  el.replaceChildren();
  if (!aktifKeys.length || !rows.length) { el.style.display = "none"; return; }
  const title = document.createElement("div"); title.className = "analysis-extra-title"; title.textContent = "Eşleşen maçlarda en sık görülen oranlar";
  const content = document.createElement("div"); content.className = "analysis-extra-content";
  aktifKeys.forEach(key => {
    const freq = new Map();
    rows.forEach(row => { const value = String(row[cols[key]] ?? "").trim(); if (value) freq.set(value, (freq.get(value) || 0) + 1); });
    const top = Array.from(freq.entries()).sort((a,b) => b[1]-a[1]).slice(0,3);
    const item = document.createElement("span"); item.textContent = `${key}: ${top.map(x => `${x[0]} (${x[1]})`).join(" · ") || "Veri yok"}`; content.appendChild(item);
  });
  el.append(title, content); el.style.display = "block";
}
export function analizOzetiniTemizle() {
  // Yalnızca Analiz Özeti kartını gizle; eşleşen maçlara ve oran girişlerine dokunma.
  const panel = document.getElementById("genelBakis");
  if (panel) panel.hidden = true;
}

export function eslesenSkorIsiHaritasiniGuncelle(rows) {
  const panel = document.getElementById("scoreHeatmapPanel");
  const host = document.getElementById("scoreHeatmap");
  if (!panel || !host) return;
  const liste = Array.isArray(rows) ? rows : [];
  const matrix = buildScoreMatrix(liste, window.EXOR.score.skorParcala);
  const scored = matrix.reduce((sum, row) => sum + row.reduce((n, value) => n + value, 0), 0);
  panel.style.display = liste.length ? "block" : "none";
  renderHeatmap(host, matrix);
  const note = document.getElementById("scoreHeatmapNote");
  if (note) note.textContent = scored.toLocaleString("tr-TR") + " geçerli skor · 0–4 ev/deplasman golleri. 5 ve üzeri goller hücrelere dahil edilmez.";
}

export function analizPaneliniGuncelle(rows) {
  document.getElementById("genelBakis").hidden = false;
  const liste = Array.isArray(rows) ? rows : [];
  const sonuc = { "1": 0, "X": 0, "2": 0 };
  const iySonuc = { "1": 0, "X": 0, "2": 0 };
  const golDagilim = { "0.5 Üst": 0, "1.5 Üst": 0, "2.5 Üst": 0, "3.5 Üst": 0, "4.5 Üst": 0 };
  const skorlar = new Map();
  const matris = Array.from({length:5},()=>Array(5).fill(0));
  let gecerli = 0, toplamGol = 0, kgVar = 0, kgYok = 0, gecerliIY = 0;
  const parseSkor = window.EXOR.score.skorParcala;
  const sonucKodu = window.EXOR.score.skorSonucKodu;
  const sayisal = value => {
    const n = Number(String(value ?? "").trim().replace(",","."));
    return String(value ?? "").trim() !== "" && Number.isFinite(n) ? n : null;
  };
  const pair = window.EXOR.score.skorParcala;
  const countPair = (fields,kind) => {
    let n=0,total=0,over=0,home=0,draw=0,away=0;
    for(const row of liste) {
      let parsed=null;
      for(const field of fields) { parsed=pair(row[field]); if(parsed) break; }
      if(!parsed) continue;
      const [a,b]=parsed; n++; total+=a+b;
      if(kind==="corner") { if(a>b)home++; else if(a===b)draw++; else away++; }
      else { if(a>0&&b>0)over++; }
    }
    return {n,total,over,home,draw,away};
  };
  for(const row of liste) {
    const ms=parseSkor(satirSkorunuAl(row, "ms"));
    const iy=parseSkor(satirSkorunuAl(row, "iy"));
    if(iy) { iySonuc[sonucKodu(iy[0],iy[1])]++; gecerliIY++; }
    if(!ms) continue;
    const [ev,dep]=ms, toplam=ev+dep;
    gecerli++; toplamGol+=toplam; sonuc[sonucKodu(ev,dep)]++;
    if(ev>0&&dep>0)kgVar++; else kgYok++;
    for(const [line,label] of [[0.5,"0.5 Üst"],[1.5,"1.5 Üst"],[2.5,"2.5 Üst"],[3.5,"3.5 Üst"],[4.5,"4.5 Üst"]]) if(toplam>line)golDagilim[label]++;
    const normalized=ev+"-"+dep; skorlar.set(normalized,(skorlar.get(normalized)||0)+1);
    if(ev<5&&dep<5)matris[ev][dep]++;
  }
  const fmt=n=>Number(n).toLocaleString("tr-TR");
  const pct=(n,d)=>d?Math.round(n/d*100):0;
  const el=id=>document.getElementById(id);

  const siraliSkorlar=Array.from(skorlar.entries()).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"tr-TR"));
  el("ovEslesen").textContent=fmt(liste.length);
  el("ovSkor").textContent=fmt(gecerli);
  el("ovGol").textContent=gecerli?(toplamGol/gecerli).toFixed(2).replace(".",","):"—";
  el("ovSkorTop").textContent=siraliSkorlar.length?siraliSkorlar[0][0]:"—";
  el("ovSkorTopNot").textContent=siraliSkorlar.length?fmt(siraliSkorlar[0][1])+" kez · %"+pct(siraliSkorlar[0][1],gecerli):"Geçerli skor verisi yok";
  el("analizDurumu").textContent=liste.length?"Son analiz · "+new Date().toLocaleString("tr-TR"):"Eşleşen maç bulunamadı";
  drawBars("ovSonucDagilim",[["Ev sahibi",sonuc["1"]],["Beraberlik",sonuc.X],["Deplasman",sonuc["2"]]],gecerli,"Analiz edilebilir maç skoru yok.");
  const scoreList=el("ovSkorListesi");scoreList.replaceChildren();
  if(!siraliSkorlar.length)scoreList.replaceChildren(h("div", { className: "analysis-empty" }, "Hen\u00fcz skor verisi yok."));
  else for(const [score,count] of siraliSkorlar.slice(0,6)){const row=document.createElement("div");row.className="score-row";const name=document.createElement("span");name.textContent=score;const value=document.createElement("strong");value.textContent=fmt(count)+" maç · %"+pct(count,gecerli);row.append(name,value);scoreList.appendChild(row);}
  drawBars("ovGolDagilim",Object.entries(golDagilim),gecerli,"Geçerli skor verisi yok.");
  drawBars("ovKGBilgi",[["KG Var",kgVar],["KG Yok",kgYok]],gecerli,"KG analizi için skor verisi yok.");
  el("ovKGNot").textContent=gecerli?"Payda: "+fmt(gecerli)+" geçerli maç skoru.":"";
  drawBars("ovIYDagilim",[["İY 1",iySonuc["1"]],["İY X",iySonuc.X],["İY 2",iySonuc["2"]]],gecerliIY,"İlk yarı skor verisi bulunamadı.");
  const matrixEl=el("ovSkorMatrisi");
  renderHeatmap(matrixEl, matris);
  const corners=countPair(["MS Korner","Korner","Toplam Korner"],"corner");
  drawBars("ovKorner",[
    ["Ev sahibi fazla",corners.home],["Eşit",corners.draw],["Deplasman fazla",corners.away]
  ],corners.n,"CSV içinde okunabilir MS korner skoru bulunamadı.");
  el("ovKornerNot").textContent=corners.n?"Okunabilen korner kaydı: "+fmt(corners.n)+" · Ortalama toplam: "+(corners.total/corners.n).toFixed(2).replace(".",","):"";
  const cards=countPair(["Sarı Kart","Sarı Kartlar","MS Sarı Kart"],"card");
  const red=countPair(["Kırmızı Kart","Kırmızı Kartlar","MS Kırmızı Kart"],"card");
  const cardRows=[];
  if(cards.n)cardRows.push(["Sarı kart ort.",cards.total/cards.n]);
  if(red.n)cardRows.push(["Kırmızı kart ort.",red.total/red.n]);
  const cardEl=el("ovKart");cardEl.replaceChildren();
  if(!cardRows.length)cardEl.replaceChildren(h("div", { className: "analysis-empty" }, "CSV i\u00e7inde okunabilir kart verisi bulunamad\u0131."));
  else for(const [label,value] of cardRows){const row=document.createElement("div");row.className="score-row";const a=document.createElement("span");a.textContent=label;const b=document.createElement("strong");b.textContent=value.toFixed(2).replace(".",",");row.append(a,b);cardEl.appendChild(row);}
  el("ovKartNot").textContent=(cards.n||red.n)?"Sarı kart örneklemi: "+fmt(cards.n)+" · Kırmızı kart örneklemi: "+fmt(red.n):"";
  const ci = window.EXOR.stats.wilsonInterval;
  const ciEl=el("ovGuvenAraligi");ciEl.replaceChildren();
  if(!gecerli)ciEl.replaceChildren(h("div", { className: "analysis-empty" }, "G\u00fcven aral\u0131\u011f\u0131 i\u00e7in ge\u00e7erli skor \u00f6rneklemi yok."));
  else for(const [label,count] of [["Ev sahibi",sonuc["1"]],["Beraberlik",sonuc.X],["Deplasman",sonuc["2"]]]){
    const range=ci(count,gecerli);const row=document.createElement("div");row.className="confidence-row";
    const name=document.createElement("strong");name.textContent=label;
    const value=document.createElement("span");value.textContent="%"+(count/gecerli*100).toFixed(1).replace(".",",")+" · GA %"+range[0].toFixed(1).replace(".",",")+"–"+range[1].toFixed(1).replace(".",",");
    row.append(name,value);ciEl.appendChild(row);
  }
  el("ovGuvenNotu").textContent=gecerli
    ?"Örneklem: "+fmt(gecerli)+" geçerli skor / "+fmt(liste.length)+" eşleşme. "+(gecerli<30?"Örneklem küçük; oranlar yüksek belirsizlik taşır.":gecerli<100?"Örneklem orta büyüklükte; güven aralıklarını dikkate alın.":"Örneklem 100 veya üzeri; yine de geçmiş frekanslar gelecek sonucu garanti etmez.")
    :"Geçerli skor bulunmadığı için yüzdelik analiz üretilmedi.";

  const oranGruplari = [
    {key:"Maç Sonucu | 1",label:"MS 1",sonuc:"1"},
    {key:"Maç Sonucu | X",label:"MS X",sonuc:"X"},
    {key:"Maç Sonucu | 2",label:"MS 2",sonuc:"2"}
  ];
  const oranAralikEl=el("ovOranAralik");
  oranAralikEl.replaceChildren();
  let toplamOrnek=0;
  const tablolar=[];
  for(const market of oranGruplari) {
    const gruplar=new Map();
    for(const row of liste) {
      const score=parseSkor(satirSkorunuAl(row, "ms"));
      const odd=sayisal(row[market.key]);
      if(!score||odd===null||odd<=1) continue;
      const bandAlt=Math.floor((odd+1e-9)*4)/4;
      const bandUst=bandAlt+0.25;
      const bandKey=bandAlt.toFixed(2);
      if(!gruplar.has(bandKey)) gruplar.set(bandKey,{alt:bandAlt,ust:bandUst,n:0,wins:0,oddsTotal:0});
      const g=gruplar.get(bandKey);
      g.n++;g.oddsTotal+=odd;
      if(sonucKodu(score[0],score[1])===market.sonuc) g.wins++;
    }
    const secilen=Array.from(gruplar.values()).filter(g=>g.n>=3).sort((a,b)=>a.alt-b.alt);
    if(!secilen.length) continue;
    const table=document.createElement("table");table.className="score-matrix odds-band-table";
    const caption=document.createElement("caption");caption.textContent=market.label;caption.style.textAlign="left";caption.style.fontWeight="700";caption.style.padding="8px 0";table.appendChild(caption);
    const thead=document.createElement("thead"),hr=document.createElement("tr");
    ["Oran bandı","Maç","İsabet","İsabet %","Net getiri*"].forEach(t=>{const th=document.createElement("th");th.textContent=t;hr.appendChild(th);});
    thead.appendChild(hr);table.appendChild(thead);
    const tbody=document.createElement("tbody");
    for(const g of secilen) {
      const roi=(g.wins*(g.oddsTotal/g.n)-g.n)/g.n*100;
      const tr=document.createElement("tr");
      [g.alt.toFixed(2).replace(".",",")+"–"+g.ust.toFixed(2).replace(".",","),fmt(g.n),fmt(g.wins),"%"+(g.wins/g.n*100).toFixed(1).replace(".",","),"%"+roi.toFixed(1).replace(".",",")].forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.appendChild(td);});
      tbody.appendChild(tr);toplamOrnek+=g.n;
    }
    table.appendChild(tbody);tablolar.push(table);
  }
  if(!tablolar.length) oranAralikEl.replaceChildren(h("div", { className: "analysis-empty" }, "En az 3 ma\u00e7 i\u00e7eren oran bantlar\u0131 bulunamad\u0131. CSV'de MS 1/X/2 oranlar\u0131 ve ge\u00e7erli skorlar olmal\u0131."));
  else tablolar.forEach(t=>oranAralikEl.appendChild(t));
  el("ovOranAralikNot").textContent=tablolar.length
    ? "En az 3 maç içeren bantlar gösterilir. *Net getiri: Her maça 1 birim yatırıldığı varsayımıyla; kazanan bahis için o maçın oranı, kaybeden için -1 birim. Hesaplanan örneklem: "+fmt(toplamOrnek)+" maç. Komisyon/limit dahil değildir."
    : "Yeterli veri bulunamadı; sonuç üretilmedi.";
  renderHistogram(el("ovOranHistogram"), buildOddsHistogram(liste));

  const aylikGruplar=new Map();
  for(const row of liste) {
    const rawTarih=String(row["Tarih"]??"").trim();
    let yilAy="";
    let tarihMatch=rawTarih.match(/^(\d{4})[-/.](\d{1,2})/);
    if(tarihMatch) yilAy=tarihMatch[1]+"-"+String(tarihMatch[2]).padStart(2,"0");
    else {
      tarihMatch=rawTarih.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
      if(tarihMatch) yilAy=tarihMatch[3]+"-"+String(tarihMatch[2]).padStart(2,"0");
    }
    if(!yilAy) continue;
    if(!aylikGruplar.has(yilAy)) aylikGruplar.set(yilAy,{n:0,skorN:0,ev:0,ber:0,dep:0,gol:0,evGol:0,depGol:0});
    const g=aylikGruplar.get(yilAy);g.n++;
    const score=parseSkor(satirSkorunuAl(row, "ms"));
    if(score) {
      g.skorN++;g.gol+=score[0]+score[1];g.evGol+=score[0];g.depGol+=score[1];
      const code=sonucKodu(score[0],score[1]);
      if(code==="1")g.ev++;else if(code==="X")g.ber++;else g.dep++;
    }
  }
  const aylikListe=Array.from(aylikGruplar.entries()).sort((a,b)=>a[0].localeCompare(b[0]));
  const monthlySeries = [
    { label: "Toplam gol ortalaması", values: aylikListe.filter(([,g])=>g.skorN).map(([month,g])=>({x:month,y:g.gol/g.skorN})) },
    { label: "Ev sahibi gol ortalaması", values: aylikListe.filter(([,g])=>g.skorN).map(([month,g])=>({x:month,y:g.evGol/g.skorN})) },
    { label: "Deplasman gol ortalaması", values: aylikListe.filter(([,g])=>g.skorN).map(([month,g])=>({x:month,y:g.depGol/g.skorN})) }
  ];
  renderLineChart(el("ovAylikGrafik"), monthlySeries);
  const aylikEl=el("ovAylikTrend");aylikEl.replaceChildren();

  if(!aylikListe.length) aylikEl.replaceChildren(h("div", { className: "analysis-empty" }, "CSV i\u00e7indeki Tarih alan\u0131ndan okunabilir ay bilgisi bulunamad\u0131."));
  else {
    const table=document.createElement("table");table.className="score-matrix odds-band-table";
    const thead=document.createElement("thead"),hr=document.createElement("tr");
    ["Ay","Maç","Skorlu maç","MS 1","MS X","MS 2","Ort. gol"].forEach(label=>{const th=document.createElement("th");th.textContent=label;hr.appendChild(th);});
    thead.appendChild(hr);table.appendChild(thead);
    const tbody=document.createElement("tbody");
    for(const [key,g] of aylikListe) {
      const [year,month]=key.split("-");
      const monthName=new Date(Number(year),Number(month)-1,1).toLocaleDateString("tr-TR",{month:"short",year:"numeric"});
      const rate=count=>g.skorN?"%"+(count/g.skorN*100).toFixed(1).replace(".",","):"—";
      const values=[monthName,fmt(g.n),fmt(g.skorN),rate(g.ev),rate(g.ber),rate(g.dep),g.skorN?(g.gol/g.skorN).toFixed(2).replace(".",","):"—"];
      const tr=document.createElement("tr");
      values.forEach(value=>{const td=document.createElement("td");td.textContent=value;tr.appendChild(td);});
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);aylikEl.appendChild(table);
  }
  const aylikSkorlu=aylikListe.reduce((n,item)=>n+item[1].skorN,0);
  el("ovAylikTrendNot").textContent=aylikListe.length
    ? fmt(aylikListe.length)+" farklı ay · "+fmt(aylikSkorlu)+" geçerli skor. Aylar kronolojik sıralanır; skorsuz maçlar sonuç yüzdelerine dahil edilmez."
    : "Aylık trend oluşturulamadı.";
  exorPerformansRaporunuGuncelle(liste);
}
export function exorPerformansRaporunuGuncelle(rows){
  const leagueHost=document.getElementById("exorLeagueReport"),teamHost=document.getElementById("exorTeamReport"),note=document.getElementById("exorPerformanceReportNote");
  if(!leagueHost||!teamHost)return;
  const parse=value=>{const m=String(value??"").trim().match(/^(\d+)\s*[-–—:]\s*(\d+)$/);return m?[Number(m[1]),Number(m[2])]:null;};
  const leagues=new Map(),teams=new Map();let valid=0,missing=0;
  const ensure=(map,key)=>{if(!map.has(key))map.set(key,{name:key,matches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0});return map.get(key);};
  for(const row of (Array.isArray(rows)?rows:[])){
    const league=String(row["Lig/Sezon"]||"").trim(),home=String(row["Ev Sahibi"]||"").trim(),away=String(row["Deplasman"]||"").trim(),score=parse(satirSkorunuAl(row, "ms"));
    if(!score){missing++;continue;}valid++;
    const [hg,ag]=score;
    if(league){const g=ensure(leagues,league);g.matches++;g.goalsFor+=hg+ag;}
    const updateTeam=(name,gf,ga)=>{if(!name)return;const t=ensure(teams,name);t.matches++;t.goalsFor+=gf;t.goalsAgainst+=ga;if(gf>ga)t.wins++;else if(gf===ga)t.draws++;else t.losses++;};
    updateTeam(home,hg,ag);updateTeam(away,ag,hg);
    if(league){const g=leagues.get(league);if(hg>ag)g.wins++;else if(hg===ag)g.draws++;else g.losses++;}
  }
  const render=(host,map,limit,kind)=>{
    host.replaceChildren();const list=Array.from(map.values()).sort((a,b)=>b.matches-a.matches||((b.wins/(b.matches||1))-(a.wins/(a.matches||1)))).slice(0,limit);
    if(!list.length){const empty=document.createElement("div");empty.className="analysis-empty";empty.textContent="Bu örneklemde raporlanabilir skor verisi yok.";host.appendChild(empty);return;}
    const table=document.createElement("table");table.className="score-matrix odds-band-table";const thead=document.createElement("thead"),head=document.createElement("tr");
    ["Lig / Takım","Maç","G-B-M","Galibiyet","Gol Ort."].forEach(label=>{const th=document.createElement("th");th.textContent=label;head.appendChild(th);});thead.appendChild(head);table.appendChild(thead);
    const body=document.createElement("tbody");for(const item of list){const tr=document.createElement("tr");const rate=item.matches?item.wins/item.matches*100:0;const values=[item.name,item.matches.toLocaleString("tr-TR"),item.wins+"-"+item.draws+"-"+item.losses,"%"+rate.toFixed(1).replace(".",","),(item.goalsFor/item.matches).toFixed(2).replace(".",",")];values.forEach((value,index)=>{const td=document.createElement("td");td.textContent=value;if(index===0)td.style.textAlign="left";tr.appendChild(td);});body.appendChild(tr);}table.appendChild(body);host.appendChild(table);
  };
  render(leagueHost,leagues,10,"league");render(teamHost,teams,15,"team");
  if(note)note.textContent=valid.toLocaleString("tr-TR")+" geçerli skorlu maç / "+missing.toLocaleString("tr-TR")+" skorsuz kayıt. Lig sıralaması maç sayısına, takım sıralaması maç sayısına göre yapılır. Galibiyet yüzdesi geçmiş sonuç oranıdır; gelecek maç olasılığı değildir.";
}
export { veriKapsaminiGoster };
