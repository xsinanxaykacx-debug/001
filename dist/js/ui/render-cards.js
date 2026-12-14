// Faz 6: UI market card rendering (logic preserved)
import { gruplar as defaultGroups } from "../analysis/groups.js";
import { calculateReliability, reliabilityLevel } from "../analysis/reliability.js";
export function firoMarketTone(market) {
  const name = String(market || "").toLocaleLowerCase("tr-TR");
  if (/korner|corner/.test(name)) return "tone-corner";
  if (/kart|card/.test(name)) return "tone-card";
  if (/kg|karşılıklı gol|karsilikli gol/.test(name)) return "tone-kg";
  if (/ilk yarı|ilk yari|iy\/ms|\biy\b/.test(name)) return "tone-half";
  if (/alt|üst|ust|toplam gol|gol sayısı|gol sayisi/.test(name)) return "tone-goals";
  return "tone-ms";
}

export function firoProbabilityTone(percent) {
  const value=Number(percent);
  if(!Number.isFinite(value)) return "probability-very-low";
  if(value>=80) return "probability-very-high";
  if(value>=70) return "probability-high";
  if(value>=60) return "probability-mid";
  if(value>=50) return "probability-low";
  return "probability-very-low";
}

export function kartlariGoster(sourceRows=null,selectedKdoLabel="",context={}) {
  const {marketSonuclari=[],gruplar=defaultGroups,marketCardsEl,marjdanArindirilmisOlasiliklar,targets={}}=context;
  if(!marketCardsEl) return;
  marketCardsEl.replaceChildren();
  const visibleMarkets=sourceRows
    ?gruplar.map(group=>{
  const activeMarket=marketSonuclari.find(market=>market.title===group.title);
  return {...group,...(activeMarket||{}),rows:sourceRows,matched:sourceRows.length,aktifKeys:activeMarket?.aktifKeys||[],type:"KDO"};
    })
    :marketSonuclari;
  if(!visibleMarkets.length){marketCardsEl.style.display="none";return;}
  marketCardsEl.style.display="grid";
  const fmt=n=>Number(n).toLocaleString("tr-TR");
  if(selectedKdoLabel){
    const context=document.createElement("div");
    context.className="recommendation-meta";
    context.style.gridColumn="1 / -1";
    context.textContent="Seçili KDO kombinasyonu: "+selectedKdoLabel+" · Alt market sonuçları yalnızca bu KDO ile eşleşen "+sourceRows.length.toLocaleString("tr-TR")+" tarihsel maç üzerinden hesaplanır.";
    marketCardsEl.appendChild(context);
  }
  for(const market of visibleMarkets){
    const card=document.createElement("div");card.className="market-analysis-card "+firoMarketTone(market.title);
    const head=document.createElement("div");head.className="market-analysis-head";
    const title=document.createElement("div");title.className="market-analysis-title";title.textContent=market.title;
    const count=document.createElement("span");count.className="market-analysis-count";count.textContent=fmt(market.matched)+" eşleşme";
    head.append(title,count);card.appendChild(head);
    const noVig=sourceRows?null:(typeof marjdanArindirilmisOlasiliklar==="function"?marjdanArindirilmisOlasiliklar(market):null);
    const counts=new Map(market.outcomes.map(outcome=>[outcome,0]));
    let valid=0;
    for(const row of market.rows){const outcome=market.getOutcome(row);if(!outcome)continue;valid++;if(counts.has(outcome))counts.set(outcome,counts.get(outcome)+1);}
    if(valid){
      const bestIndex=market.outcomes.reduce((best,outcome,index)=>!best||counts.get(outcome)>best.count?{index,count:counts.get(outcome)}:best,null)?.index??0;
      const bestCount=counts.get(market.outcomes[bestIndex])||0;
      const hitRate=bestCount/valid;
      const marketKey=(market.keys||market.aktifKeys||[])[bestIndex];
      const currentOdds=Number(targets?.[marketKey]);
      const reliability=calculateReliability(valid,hitRate, currentOdds, hitRate*(1-hitRate));
      const level=reliabilityLevel(reliability);
      const indicator=document.createElement("span");
      indicator.className="reliability-indicator reliability-"+level.tone;
      indicator.dataset.reliabilityScore=String(reliability);
      indicator.setAttribute("aria-label",level.label+" · "+reliability+"/100");
      indicator.title=level.label+" · "+reliability+"/100";
      const dot=document.createElement("span");dot.className="reliability-dot";dot.setAttribute("aria-hidden","true");
      const label=document.createElement("span");label.textContent=level.label+" · "+reliability;
      indicator.append(dot,label);
      card.appendChild(indicator);
    }
    if(!valid){
  const empty=document.createElement("div");empty.className="analysis-empty";empty.textContent=sourceRows?"Seçilen KDO eşleşmelerinde bu marketin sonucu hesaplanabilecek skor verisi bulunamadı.":(market.matched?"Eşleşme bulundu ancak sonuç skoru okunamadı.":(market.aktifKeys.length===1?"Bu markette seçilen oran için eşleşme bulunamadı.":"Seçilen "+market.aktifKeys.length+" oranın tamamı aynı maçta eşleşmedi."));card.appendChild(empty);
  if(!market.matched&&market.diagnostics?.length){
    const diag=document.createElement("div");diag.className="market-analysis-note";
    const heading=document.createElement("strong");heading.textContent="Oran bazında kontrol (tek tek)";diag.appendChild(heading);
    for(const d of market.diagnostics){
      const line=document.createElement("div");
      line.textContent=d.label+" · "+d.target.toLocaleString("tr-TR")+" → Aralık "+d.min.toLocaleString("tr-TR")+"–"+d.max.toLocaleString("tr-TR")+": "+fmt(d.rangeCount)+" | Tam: "+fmt(d.exact)+" | Dolu veri: "+fmt(d.valid);
      diag.appendChild(line);
    }
    diag.appendChild(document.createElement("div")).textContent="Seçilen "+market.aktifKeys.length+" oranın tamamı birlikte eşleşme: "+fmt(market.matched);
    card.appendChild(diag);          }
    }else{
  for(const [outcomeIndex,outcome] of market.outcomes.entries()){
    const n=counts.get(outcome)||0,percent=n/valid*100;
    const line=document.createElement("div");line.className="market-analysis-row";
    const label=document.createElement("strong");label.className="market-analysis-label";label.textContent=outcome;
    const track=document.createElement("div");track.className="market-analysis-track";
    const fill=document.createElement("div");fill.className="market-analysis-fill market-outcome-"+((outcomeIndex%3)+1);fill.style.width=percent.toFixed(2)+"%";track.appendChild(fill);
    const value=document.createElement("span");value.className="market-analysis-value";const noVigPercent=noVig&&noVig.has(outcome)?noVig.get(outcome):null;const edge=Number.isFinite(noVigPercent)?percent-noVigPercent:null;value.textContent=fmt(n)+" · Tarihsel %"+percent.toFixed(1).replace(".",",")+(Number.isFinite(noVigPercent)?" · Marjsız %"+noVigPercent.toFixed(1).replace(".",",")+" · Fark "+(edge>0?"+":"")+edge.toFixed(1).replace(".",",")+" yp":"");
    line.append(label,track,value);card.appendChild(line);
  }
  const note=document.createElement("div");note.className="market-analysis-note";
  note.textContent="Tarihsel yüzde: "+fmt(valid)+" geçerli sonuç / "+fmt(market.matched)+" eşleşme. "+(sourceRows?"Bu dağılım, seçili KDO kartındaki tarihsel maçların skorlarından hesaplandı; bu marketin oran eşleşmesi ayrıca aranmadı.":(noVig?"Marjsız piyasa yüzdesi, aynı marketteki tüm oranların 1/oran değerleri normalize edilerek hesaplandı. Fark, tarihsel yüzde eksi marjsız piyasa yüzdesidir (yüzde puan).":"Marjsız piyasa yüzdesi için bu marketin tüm karşılıklı oranları girilmiş olmalı.")+" Eşleşme tipi: "+(market.type==="Tam"?"birebir":market.type+" tolerans"));
  card.appendChild(note);
    }
    marketCardsEl.appendChild(card);
  }

}
