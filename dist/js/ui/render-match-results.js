export function renderMarketResults(context) {
 const {marketSonuclari,gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets,aktifKeys,adaylar,tekilMap,ortakOranAnalizi}=context;
    window.kartlariGoster(null,"",{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets});

    // Eşleşme kalitesi: market başına oran kapsamı, eşleşme tipi ve skor örneklemi.
    // Düşük örneklem gizlenmez; yalnızca güvenilirlik seviyesi açıkça belirtilir.
    if(marketSonuclari.length){
      const quality=document.createElement("section");
      quality.className="analysis-extra";
      quality.style.gridColumn="1 / -1";
      quality.style.margin="0 0 14px";
      const qTitle=document.createElement("div");
      qTitle.className="analysis-extra-title";
      qTitle.textContent="Eşleşme Kalitesi ve Örneklem";
      quality.appendChild(qTitle);
      const qIntro=document.createElement("div");
      qIntro.className="analysis-extra-content";
      qIntro.style.marginBottom="10px";
      qIntro.textContent=aktifKeys.length+" seçili oran · "+adaylar.length.toLocaleString("tr-TR")+" filtreye uygun arşiv maçı · "+tekilMap.size.toLocaleString("tr-TR")+" tekil eşleşen maç";
      quality.appendChild(qIntro);
      const qGrid=document.createElement("div");
      qGrid.style.display="grid";
      qGrid.style.gridTemplateColumns="repeat(auto-fit,minmax(300px,1fr))";
      qGrid.style.gap="5px";
      const sampleLevel=n=>n<10?"Çok sınırlı":n<50?"Sınırlı":n<200?"Orta":"Geniş";
      for(const market of marketSonuclari){
        const validRows=market.rows.filter(row=>Boolean(market.getOutcome(row)));
        const missingScore=Math.max(0,market.matched-validRows.length);
        const matchedOdds=market.diagnostics.filter(d=>d.rangeCount>0).length;
        const item=document.createElement("div");
        item.style.cssText="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--surface-2);min-width:0";
        const name=document.createElement("strong");
        name.style.cssText="font-size:11px;color:var(--text);font-weight:600";
        name.textContent=market.title;
        const details=document.createElement("span");
        details.style.cssText="font-size:10px;line-height:1.4;color:var(--muted)";
        details.textContent=market.matched.toLocaleString("tr-TR")+" maç · "+
          (market.type==="Tam"?"Birebir":"±0,05 tolerans")+
          " · Oran "+matchedOdds+"/"+market.aktifKeys.length+
          " · Skorlu "+validRows.length.toLocaleString("tr-TR")+
          (missingScore?" · Skor eksik "+missingScore.toLocaleString("tr-TR"):"");
        const level=document.createElement("span");
        level.style.cssText="font-size:10px;padding:2px 6px;border-radius:10px;background:var(--surface);color:var(--muted);white-space:nowrap";
        level.textContent="Örneklem: "+sampleLevel(validRows.length);
        item.append(name,details,level);
        if(sampleLevel(validRows.length)==="Geniş"&&market.type!=="Tam"){
          const toleranceNote=document.createElement("span");
          toleranceNote.style.cssText="flex-basis:100%;font-size:10px;color:var(--muted)";
          toleranceNote.textContent="Geniş örneklem, ancak ±0,05 tolerans etkili; birebir eşleşme daha güçlüdür.";
          item.appendChild(toleranceNote);
        }
        qGrid.appendChild(item);
      }
      quality.appendChild(qGrid);
      const qNote=document.createElement("div");
      qNote.className="analysis-extra-content";
      qNote.style.marginTop="9px";
      qNote.textContent="Örneklem sınıfları yalnızca veri miktarını tanımlar; eşleşme sayısına alt sınır uygulanmaz. Yüzdeler gerçekleşmiş tarihsel sonuçlardır, garanti veya doğrudan gelecek maç olasılığı değildir.";
      quality.appendChild(qNote);
      marketCardsEl.insertBefore(quality,marketCardsEl.firstChild);
    }

    const ortakPanel=document.getElementById("commonMarketMatches");
    const ortak=ortakOranAnalizi();
    if(ortakPanel&&ortak){
      ortakPanel.replaceChildren();
      const head=document.createElement("div");head.className="recommendation-head";
      const title=document.createElement("div");title.className="recommendation-title";title.textContent="Ortak Market Eşleşmesi";
      const intro=document.createElement("div");intro.className="recommendation-subtitle";
      intro.textContent=aktifKeys.length+" seçili oran, "+ortak.candidateCount.toLocaleString("tr-TR")+" tekil tarihsel maçta ayrı ayrı kontrol edildi. Her oran için birebir eşleşme varsa yalnızca birebir; yoksa ±0,05 aralığı kullanıldı. Dağılım 0/"+aktifKeys.length+" eşleşmeyen maçları da içerir.";
      head.append(title);ortakPanel.append(head,intro);
      if(!ortak.max){
        const empty=document.createElement("div");empty.className="recommendation-empty";empty.style.marginTop="10px";empty.textContent="Seçili oranlardan en az biriyle eşleşen tarihsel maç bulunamadı.";ortakPanel.appendChild(empty);
      }else{
        const summary=document.createElement("div");summary.className="recommendation-choice";summary.style.marginTop="12px";
        summary.textContent="En yüksek ortaklık: "+ortak.max+"/"+aktifKeys.length+" oran · "+ortak.topRows.length.toLocaleString("tr-TR")+" tekil tarihsel maç";
        ortakPanel.appendChild(summary);
        const list=document.createElement("div");list.className="common-overlap-list";
        [...ortak.dagilim.entries()].sort((a,b)=>b[0]-a[0]).forEach(([count,total])=>{
          const item=document.createElement("div");item.className="common-overlap-item";
          const strong=document.createElement("strong");strong.textContent=count+"/"+aktifKeys.length;
          const small=document.createElement("span");small.textContent=total.toLocaleString("tr-TR")+" maç";
          item.append(strong,small);list.appendChild(item);
        });
        ortakPanel.appendChild(list);
        const note=document.createElement("div");note.className="recommendation-meta";
        const sifirEslesme=ortak.dagilim.get(0)||0;
        const dagilimToplami=Array.from(ortak.dagilim.values()).reduce((sum,count)=>sum+count,0);
        const dagilimAciklama="Dağılım toplamı: "+dagilimToplami.toLocaleString("tr-TR")+" tekil maç; "+(ortak.matchedAny||0).toLocaleString("tr-TR")+" maçta en az bir oran eşleşti, "+sifirEslesme.toLocaleString("tr-TR")+" maçta hiçbir oran eşleşmedi. Bu dağılım kısmi oran benzerliklerini de içerir; üstteki tekil maç listesi ise her markette seçili oranların tamamını birlikte sağlayan maçların birleşimidir.";
        if(ortak.conflict){
          note.textContent="Birlikte kazanma yüzdesi hesaplanmadı: aynı markette birden fazla zıt/alternatif sonuç seçilmiş. Örneğin KG Var + KG Yok, MS 1 + X veya 2, aynı gol çizgisinde Alt + Üst. "+dagilimAciklama;
        }else if(ortak.valid){
          note.textContent="En yüksek ortaklık grubunda birlikte kazanma: "+ortak.wins+"/"+ortak.valid+" geçerli sonuç · %"+ortak.percent.toFixed(1).replace(".",",")+". Payda yalnızca bu grupta eşleşen ve sonucu okunabilen maçlardır; "+(ortak.topRows.length-ortak.valid)+" maçın skoru/sonucu hesaplanamadı. "+dagilimAciklama;
        }else{
          note.textContent="Oran eşleşmeleri bulundu ancak en yüksek ortaklık grubunda sonuç yüzdesi hesaplanacak okunabilir skor bulunamadı. "+dagilimAciklama;
        }
        ortakPanel.appendChild(note);
      }
      ortakPanel.style.display="block";
    }else if(ortakPanel){ortakPanel.style.display="none";ortakPanel.replaceChildren();}
}
export function renderMatchTableHeader(theadRow,columns) {
 theadRow.replaceChildren(...columns.map(c=>{const th=document.createElement("th");th.textContent=c;th.addEventListener("click",()=>window.sutunSirala(c));return th;}));
}
export function renderEmptyMatchTable(tbody,columnCount) {
 const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=columnCount;
 td.style.cssText="text-align:center;color:var(--muted);padding:28px";td.textContent="E?le?en ma? bulunamad?.";tr.appendChild(td);tbody.replaceChildren(tr);
}