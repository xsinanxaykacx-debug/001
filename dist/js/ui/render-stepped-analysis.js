export function loadSteppedHistory(storageKey){try{const x=JSON.parse(localStorage.getItem(storageKey)||"[]");return Array.isArray(x)?x:[];}catch(_){return[];}}
export function saveSteppedHistory(storageKey,savedRecord){
 try{
  const history=loadSteppedHistory(storageKey);
  const rawSignature=String(savedRecord?.signature||"");
  let hash=2166136261;
  for(let i=0;i<rawSignature.length;i++){hash^=rawSignature.charCodeAt(i);hash=Math.imul(hash,16777619);}
  const signature="kdo-"+(hash>>>0).toString(36)+"-"+rawSignature.length.toString(36);
  const compactResults=(Array.isArray(savedRecord?.results)?savedRecord.results:[]).slice(0,100).map(item=>({
   subset:Array.isArray(item.subset)?item.subset.slice():[],
   labels:Array.isArray(item.labels)?item.labels.slice():[],
   matchCount:Number(item.matchCount)||0,
   validCount:Number(item.validCount)||0,
   jointHits:Number(item.jointHits)||0,
   jointPercent:Number(item.jointPercent)||0,
   method:String(item.method||"")
  }));
  const compactRecord={
   signature,
   createdAt:String(savedRecord?.createdAt||new Date().toISOString()),
   archiveCount:Number(savedRecord?.archiveCount)||0,
   match:savedRecord?.match&&typeof savedRecord.match==="object"?{
    id:String(savedRecord.match.id||""),
    date:String(savedRecord.match.date||""),
    time:String(savedRecord.match.time||""),
    league:String(savedRecord.match.league||""),
    home:String(savedRecord.match.home||""),
    away:String(savedRecord.match.away||"")
   }:{},
   results:compactResults
  };
  const compactHistory=history.map(item=>({
   signature:String(item?.signature||""),
   createdAt:String(item?.createdAt||""),
   archiveCount:Number(item?.archiveCount)||0,
   match:item?.match&&typeof item.match==="object"?{
    id:String(item.match.id||""),date:String(item.match.date||""),time:String(item.match.time||""),
    league:String(item.match.league||""),home:String(item.match.home||""),away:String(item.match.away||"")
   }:{},
   results:(Array.isArray(item?.results)?item.results:[]).slice(0,100).map(result=>({
    subset:Array.isArray(result?.subset)?result.subset.slice():[],
    labels:Array.isArray(result?.labels)?result.labels.slice():[],
    matchCount:Number(result?.matchCount)||0,
    validCount:Number(result?.validCount)||0,
    jointHits:Number(result?.jointHits)||0,
    jointPercent:Number(result?.jointPercent)||0,
    method:String(result?.method||"")
   }))
  })).filter(item=>item.signature!==signature);
  compactHistory.unshift(compactRecord);
  for(let keep=Math.min(compactHistory.length,30);keep>=1;keep=Math.floor(keep/2)){
   try{localStorage.setItem(storageKey,JSON.stringify(compactHistory.slice(0,keep)));return true;}
   catch(error){if(error?.name!=="QuotaExceededError"&&error?.code!==22)throw error;}
  }
  console.warn("Kademeli analiz geçmişi kaydedilemedi: Tarayıcı depolama alanı dolu.");
  return false;
 }catch(e){console.warn("Kademeli analiz tarayıcıya kaydedilemedi:",e);return false;}
}
export function renderSteppedAnalysis(context){
 const {kademeliPanel,matchLabel,selectedMatch,kademeliLimitAsildi,MAX_KADEMELI_ORAN,limitAsilanMarketler,arsivSatirlari,now,aktifKeys,kademeliSonuclar,storageKey,marketSonuclari,gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets,oranIndeksleri,grupByKey,onSelectRows}=context;
 if (kademeliSonuclar.length) {
      const record=document.createElement("details");record.className="kademeli-record";
      const heading=document.createElement("summary");heading.className="kademeli-analysis-heading";
      const title=document.createElement("span");title.className="recommendation-title";
      title.textContent="Kademeli Oran Eşleşme Analizi"+(matchLabel?" - Seçilen maç: "+matchLabel:"")+(selectedMatch.date?" · "+selectedMatch.date:"")+(selectedMatch.league?" · "+selectedMatch.league:"");
      heading.appendChild(title);record.appendChild(heading);kademeliPanel.appendChild(record);
      const recordBody=document.createElement("div");recordBody.className="kademeli-record-body";record.appendChild(recordBody);
      const subtitle=document.createElement("div");subtitle.className="recommendation-subtitle";
      subtitle.textContent=(kademeliLimitAsildi?"Performans sınırı: en fazla "+MAX_KADEMELI_ORAN+" oranlı kombinasyonlar taranır. ":"")+"Farklı marketlerin çapraz kombinasyonları aranır. Aynı marketin alternatif sonuçları birlikte eşleşebilir; sonuç dağılımları market bazında ayrıdır. Her kombinasyonda önce tüm oranlarda birebir eşleşme aranır; yoksa her oran için ±0,05 tolerans uygulanır."+(limitAsilanMarketler.length?" Taranmayan marketler: "+limitAsilanMarketler.join(", ")+".":"");
      recordBody.appendChild(subtitle);
      const meta=document.createElement("div");meta.className="recommendation-meta";meta.textContent="Analiz havuzu: "+arsivSatirlari.length.toLocaleString("tr-TR")+" tekil tarihsel maç · Kayıt: "+new Date(now).toLocaleString("tr-TR");recordBody.appendChild(meta);
      let ilkSeviyeAcildi=false;
      for(let size=aktifKeys.length;size>=1;size--){
        const levelItems=kademeliSonuclar.filter(item=>item.subset.length===size);
        if(!levelItems.length)continue;
        const level=document.createElement("section");
        level.className="recommendation-meta";
        level.style.marginTop="12px";
        level.style.padding="10px 0";
        const levelHeading=document.createElement("div");
        levelHeading.textContent=size+"/"+aktifKeys.length+" oran kombinasyonları · "+levelItems.length.toLocaleString("tr-TR")+" kart";
        levelHeading.style.fontWeight="800";
        levelHeading.style.marginBottom="9px";
        level.appendChild(levelHeading);
        const levelBody=document.createElement("div");
        levelBody.style.display="grid";
        levelBody.style.gap="10px";
        level.appendChild(levelBody);
        for(const market of levelItems){
          const card=document.createElement("div");
          card.className="market-analysis-card";
          card.style.cursor="pointer";
          card.tabIndex=0;
          card.setAttribute("role","button");
          card.setAttribute("aria-label","Bu KDO kombinasyonuna göre alttaki market sonuçlarını göster");
          const selectKdo=(event)=>{
            if(event?.target?.closest?.("details"))return;
            if(event){event.preventDefault();event.stopPropagation();}
            const rows=Array.isArray(market.matchedRows)?market.matchedRows:[];
            if(!rows.length)return;
            const cards=document.getElementById("marketAnalysisCards");
            if(!cards)return;
            window.kartlariGoster(rows,market.labels.join(" + ")+" · "+market.subset.length+"/"+aktifKeys.length,{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets});
            document.querySelectorAll("#steppedOddsAnalysis .market-analysis-card[data-kdo-selectable='true']").forEach(item=>{
              item.classList.remove("kdo-selected");
              item.setAttribute("aria-pressed","false");
            });
            card.classList.add("kdo-selected");
            card.setAttribute("aria-pressed","true");
          };
          card.dataset.kdoSelectable="true";
          card.setAttribute("aria-pressed","false");
          card.addEventListener("click",selectKdo,true);
          card.addEventListener("keydown",event=>{
            if(event.key==="Enter"||event.key===" "){selectKdo(event);}
          });
          const head=document.createElement("div");head.className="market-analysis-head";
          const name=document.createElement("div");name.className="market-analysis-title";name.textContent=market.labels.join(" + ");
          const count=document.createElement("span");count.className="market-analysis-count";count.textContent=market.subset.length+"/"+aktifKeys.length;
          head.append(name,count);card.appendChild(head);
          if(market.subset.some(key=>["IY1","IYX","IY2"].includes(key))){
            const iyNote=document.createElement("div");
            iyNote.className="recommendation-meta";
            iyNote.style.marginTop="6px";
            iyNote.textContent="İY 1, X ve 2 aynı maçta birlikte olamaz. Bu yüzden birlikte eşleşme 0 çıkar; tekli eşleşmeler ayrıca gösterilir.";
            card.appendChild(iyNote);
          }
          const body=document.createElement("div");body.className="market-analysis-body";card.appendChild(body);
          const total=document.createElement("div");total.className="recommendation-choice";
          const deviationText=market.method==="Birebir"?"":Number.isFinite(market.meanOddsDeviation)&&Number.isFinite(market.maxOddsDeviation)?" · Ortalama oran sapması: "+market.meanOddsDeviation.toFixed(3).replace(".",",")+" (maks. "+market.maxOddsDeviation.toFixed(3).replace(".",",")+")":"";
          total.textContent="Eşleşme: "+market.matchCount.toLocaleString("tr-TR")+" / "+arsivSatirlari.length.toLocaleString("tr-TR")+" maç · "+market.validCount.toLocaleString("tr-TR")+" ortak geçerli skor · "+market.method+deviationText;
          body.appendChild(total);
          const outcomes=document.createElement("div");outcomes.className="market-analysis-outcomes";
          for(const marketStat of (market.marketStats||[])){
            const marketTitle=document.createElement("div");marketTitle.className="market-analysis-outcome-label";marketTitle.style.marginTop="7px";marketTitle.style.fontWeight="700";marketTitle.textContent=marketStat.title+" · "+marketStat.valid.toLocaleString("tr-TR")+" geçerli sonuç";
            outcomes.appendChild(marketTitle);
            for(const stat of marketStat.outcomes){
              const line=document.createElement("div");line.className="market-analysis-outcome";
              const label=document.createElement("strong");label.className="market-analysis-outcome-label";label.textContent=stat.outcome+":";
              const hits=document.createElement("span");hits.className="market-analysis-outcome-count";hits.textContent=stat.hits.toLocaleString("tr-TR")+" / "+stat.valid.toLocaleString("tr-TR")+" geçerli maç";
              const percent=document.createElement("span");percent.className="market-analysis-outcome-percent "+(stat.percent>=60?"is-high":stat.percent>=30?"is-mid":"is-low");percent.textContent="%"+stat.percent.toFixed(1).replace(".",",");
              line.append(label,hits,percent);outcomes.appendChild(line);
            }
          }
          body.appendChild(outcomes);
          const foot=document.createElement("div");foot.className="recommendation-meta";
          foot.textContent="Arşiv eşleşme oranı: %"+market.matchRate.toFixed(2).replace(".",",")+" · Her oran yüzdesi kendi geçerli sonuç sayısından hesaplanır. Aynı tarihsel maç farklı kombinasyonlarda tekrar değerlendirilebilir.";
          body.appendChild(foot);
          if(market.matchCount<30){
            const warning=document.createElement("div");warning.className="sample-warning";
            warning.textContent="⚠️ Örneklem çok sınırlı ("+market.matchCount.toLocaleString("tr-TR")+" maç). %100 gibi yüksek oranlar yanıltıcı olabilir; güven aralığı çok geniştir.";
            card.appendChild(warning);
          }
          if(market.matchedMatches&&market.matchedMatches.length){
            const details=document.createElement("details");details.className="recommendation-meta";details.style.marginTop="8px";
            const summary=document.createElement("summary");summary.textContent="Eşleşen maçları göster ("+market.matchedTotal.toLocaleString("tr-TR")+")";summary.style.cursor="pointer";summary.style.fontWeight="600";details.appendChild(summary);
            details.addEventListener("toggle",()=>{
              if(!details.open)return;
              const rows=Array.isArray(market.matchedRows)?market.matchedRows:[];
              if(!rows.length)return;
              window.kartlariGoster(rows,market.labels.join(" + ")+" · "+market.subset.length+"/"+aktifKeys.length,{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets});
              document.querySelectorAll("#steppedOddsAnalysis .market-analysis-card[data-kdo-selectable='true']").forEach(item=>{
                item.classList.remove("kdo-selected");
                item.setAttribute("aria-pressed","false");
              });
              card.classList.add("kdo-selected");
              card.setAttribute("aria-pressed","true");
              onSelectRows(rows);
            });
            const list=document.createElement("div");list.style.display="grid";list.style.gap="7px";list.style.marginTop="9px";
            const visible=market.matchedMatches.slice(0,25);
            for(const match of visible){
              const item=document.createElement("div");item.style.padding="8px 10px";item.style.border="1px solid var(--border)";item.style.borderRadius="8px";item.style.background="var(--surface-2)";
              const teams=document.createElement("div");teams.style.fontWeight="600";teams.textContent=(match.home||"Ev sahibi bilinmiyor")+" – "+(match.away||"Deplasman bilinmiyor");
              const metaLine=document.createElement("div");metaLine.style.marginTop="3px";metaLine.textContent=[match.date,match.time,match.league].filter(Boolean).join(" · ");
              const score=document.createElement("div");score.style.marginTop="3px";score.textContent="Skor: "+(match.score||"Yok")+(match.ht?" · İY: "+match.ht:"")+(match.id?" · ID: "+match.id:"");
              item.append(teams,metaLine,score);list.appendChild(item);
            }
            details.appendChild(list);
            if(market.matchedTotal>visible.length){
              const more=document.createElement("div");more.style.marginTop="7px";more.textContent="İlk 25 maç gösteriliyor. Toplam eşleşme: "+market.matchedTotal.toLocaleString("tr-TR")+".";details.appendChild(more);
            }
            body.appendChild(details);
          }
          levelBody.appendChild(card);
        }
        recordBody.appendChild(level);
      }
      const historyInfo=document.createElement("div");historyInfo.className="recommendation-meta";
      try{const history=loadSteppedHistory(storageKey);historyInfo.textContent="Bu tarayıcıda saklanan kademeli analiz kaydı: "+(Array.isArray(history)?history.length:0)+" · Aynı oranlarla yeniden analiz edildiğinde son kayıt güncellenir.";}catch(_){historyInfo.textContent="Analiz sonuçları bu tarayıcıda saklanır.";}
      recordBody.appendChild(historyInfo);
      const insertionPoint=document.getElementById("commonMarketMatches");
      kademeliPanel.style.display="block";
      if(insertionPoint&&insertionPoint.parentNode)insertionPoint.parentNode.insertBefore(kademeliPanel,insertionPoint.nextSibling);
    }else{
      const oldPanel=document.getElementById("steppedOddsAnalysis");if(oldPanel)oldPanel.remove();
      const emptyPanel=document.createElement("section");
      emptyPanel.id="steppedOddsAnalysis";
      emptyPanel.className="recommendation-panel";
      const emptyTitle=document.createElement("div");
      emptyTitle.className="recommendation-title";
      emptyTitle.textContent="Kademeli Oran Eşleşmeleri";
      emptyPanel.appendChild(emptyTitle);
      const emptyNote=document.createElement("div");
      emptyNote.className="recommendation-subtitle";
      if(kademeliLimitAsildi){
        emptyNote.textContent="Kademeli tarama başlatılmadı: "+aktifKeys.length+" oran seçilmiş. Performans sınırı "+MAX_KADEMELI_ORAN+" oran. "+MAX_KADEMELI_ORAN+" veya daha az oran seçerek yeniden analiz edin.";
      }else if(!aktifKeys.length){
        emptyNote.textContent="Kademeli eşleşme için en az bir market oranı girilmelidir.";
      }else{
        emptyNote.textContent="Seçilen oranların birlikte veya alt kombinasyonlarında tarihsel eşleşme bulunamadı. Aşağıda her oranın tek başına eşleşme sayısı gösteriliyor; böylece eşleşmeyi hangi oranın daralttığı görülebilir.";
      }
      emptyPanel.appendChild(emptyNote);
      if(!kademeliLimitAsildi&&aktifKeys.length){
        const diagnostic=document.createElement("div");
        diagnostic.className="recommendation-meta";
        diagnostic.style.display="grid";
        diagnostic.style.gap="6px";
        diagnostic.style.marginTop="12px";
        for(const key of aktifKeys){
          const index=oranIndeksleri.get(key);
          const exactCount=index?.exact.size||0;
          const nearCount=index?.near.size||0;
          const line=document.createElement("div");
          line.textContent=(grupByKey.get(key)?.title||"Market")+" · "+window.EXOR.analysisStepped.beklenenSonuc(key,grupByKey)+" · "+targets[key]+" oranı: birebir "+exactCount.toLocaleString("tr-TR")+" maç / ±0,05 "+nearCount.toLocaleString("tr-TR")+" maç";
          diagnostic.appendChild(line);
        }
        emptyPanel.appendChild(diagnostic);
      }
      emptyPanel.style.display="block";
      const insertionPoint=document.getElementById("commonMarketMatches");
      if(insertionPoint&&insertionPoint.parentNode)insertionPoint.parentNode.insertBefore(emptyPanel,insertionPoint.nextSibling);
    }
}