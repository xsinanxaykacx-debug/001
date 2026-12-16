
function renderCompetitionPerformancePanel(host, performance) {
  if (!host || !performance) return;
  const panel = document.createElement("section");
  panel.className = "analysis-extra competition-performance-panel";
  panel.style.cssText = "grid-column:1 / -1;margin:0 0 14px";
  const heading = document.createElement("div");
  heading.className = "analysis-extra-title";
  heading.textContent = "Lig / Sezon Geçmiş Performansı";
  panel.appendChild(heading);
  if (performance.status !== "OK") {
    const note = document.createElement("div");
    note.className = "analysis-extra-content";
    note.textContent = performance.reason || "Bu analiz için lig/sezon ve ev sahibi/deplasman takımlarının tam eşleşmesi gerekli. Kısmi lig adıyla istatistik birleştirilmedi.";
    panel.appendChild(note);
    host.appendChild(panel);
    host.style.display = "grid";
    return;
  }
  const meta = document.createElement("div");
  meta.className = "analysis-extra-content";
  meta.style.marginBottom = "10px";
  meta.textContent = performance.leagueSeason + " · " + performance.homeTeam + " – " + performance.awayTeam + " · Her bölüm kendi geçerli skor örneklemiyle hesaplandı.";
  panel.appendChild(meta);
  const labels = [
    ["leagueSeason", "Lig + sezon geneli"],
    ["homeAtHome", "Ev sahibi takım · iç saha"],
    ["awayAway", "Deplasman takımı · deplasman"],
    ["headToHead", "Karşılıklı maçlar"]
  ];
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px";
  const fmt = value => Number(value).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  for (const [key, label] of labels) {
    const data = performance.segments[key];
    const card = document.createElement("div");
    card.style.cssText = "padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2);min-width:0";
    const title = document.createElement("strong");
    title.style.cssText = "display:block;font-size:12px;margin-bottom:6px;color:var(--text)";
    title.textContent = label;
    card.appendChild(title);
    const count = document.createElement("div");
    count.style.cssText = "font-size:10px;color:var(--muted);margin-bottom:8px";
    count.textContent = data.validScoreCount.toLocaleString("tr-TR") + " geçerli skor / " + data.matchCount.toLocaleString("tr-TR") + " maç · " + (data.sampleStatus === "SUFFICIENT" ? "Örneklem yeterli" : "Düşük örneklem");
    card.appendChild(count);
    if (!data.validScoreCount) {
      const empty = document.createElement("div");
      empty.className = "analysis-extra-content";
      empty.textContent = "Hesaplanabilir skor bulunamadı.";
      card.appendChild(empty);
    } else {
      for (const [marketKey, marketLabel] of [["1_5","1,5"],["2_5","2,5"],["3_5","3,5"]]) {
        const market = data.markets[marketKey];
        const line = document.createElement("div");
        line.style.cssText = "display:flex;justify-content:space-between;gap:8px;padding:3px 0;font-size:11px;border-top:1px solid var(--border)";
        const name = document.createElement("span");
        name.textContent = marketLabel + " Alt / Üst";
        const value = document.createElement("strong");
        value.style.whiteSpace = "nowrap";
        value.textContent = "A " + fmt(market.under.percent) + "% (" + market.under.count + ") · Ü " + fmt(market.over.percent) + "% (" + market.over.count + ")";
        line.append(name, value);
        card.appendChild(line);
      }
      const btts = document.createElement("div");
      btts.style.cssText = "font-size:11px;padding-top:5px;color:var(--muted)";
      btts.textContent = "KG Var " + fmt(data.btts.yes.percent) + "% · KG Yok " + fmt(data.btts.no.percent) + "%";
      card.appendChild(btts);
      const avg = document.createElement("div");
      avg.style.cssText = "font-size:11px;color:var(--muted)";
      avg.textContent = "Ort. gol " + fmt(data.averageGoals);
      card.appendChild(avg);
    }
    grid.appendChild(card);
  }
  panel.appendChild(grid);
  const disclaimer = document.createElement("div");
  disclaimer.className = "analysis-extra-content";
  disclaimer.style.marginTop = "8px";
  disclaimer.textContent = "Bunlar gerçekleşmiş maç sonuçlarının frekanslarıdır; gelecek maç olasılığı veya bahis önerisi değildir. Sezon/lig eşleşmesi tam değilse veri karıştırılmaz.";
  panel.appendChild(disclaimer);
  host.appendChild(panel);
  host.style.display = "grid";
}

function renderTeamPerformancePanel(host, performance) {
  if (!host || !performance || performance.status === "NO_TEAM_FILTER") return;
  const panel = document.createElement("section");
  panel.className = "analysis-extra team-performance-panel";
  panel.style.cssText = "grid-column:1 / -1;margin:0 0 14px";
  const heading = document.createElement("div");
  heading.className = "analysis-extra-title";
  heading.textContent = "Filtrelenen Takımın Lig / Sezon Performansı";
  panel.appendChild(heading);
  if (performance.status !== "OK") {
    const note = document.createElement("div");
    note.className = "analysis-extra-content";
    note.textContent = performance.reason || "Takım ve tekil Lig/Sezon eşleşmesi doğrulanamadı.";
    panel.appendChild(note);
    host.appendChild(panel);
    host.style.display = "grid";
    return;
  }
  const intro = document.createElement("div");
  intro.className = "analysis-extra-content";
  intro.style.marginBottom = "9px";
  intro.textContent = performance.leagueSeason + " · Takımın iç saha ve deplasman maçları birlikte değerlendirilir.";
  panel.appendChild(intro);
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:8px";
  const fmt = value => value == null ? "—" : "%" + Number(value).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  const line = (card, label, stat) => {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid var(--border);font-size:11px";
    const name = document.createElement("span");
    name.textContent = label;
    const value = document.createElement("strong");
    value.style.whiteSpace = "nowrap";
    value.textContent = fmt(stat?.percent) + " (" + (stat?.count ?? 0) + "/" + (stat?.total ?? 0) + ")";
    row.append(name, value);
    card.appendChild(row);
  };
  for (const data of performance.teams) {
    const card = document.createElement("div");
    card.style.cssText = "padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2);min-width:0";
    const title = document.createElement("strong");
    title.style.cssText = "display:block;font-size:13px;margin-bottom:4px;color:var(--text)";
    title.textContent = data.teamName;
    card.appendChild(title);
    const meta = document.createElement("div");
    meta.style.cssText = "font-size:10px;color:var(--muted);margin-bottom:7px";
    meta.textContent = data.matchCount.toLocaleString("tr-TR") + " maç · İY skorlu " + data.halfTimeScoreCount + " · MS skorlu " + data.fullTimeScoreCount + " · " + (data.sampleStatus === "SUFFICIENT" ? "Örneklem yeterli" : "Düşük örneklem");
    card.appendChild(meta);
    const section = (label) => {
      const heading = document.createElement("div");
      heading.style.cssText = "font-size:11px;font-weight:700;margin-top:7px;padding-top:5px;color:var(--text)";
      heading.textContent = label;
      card.appendChild(heading);
    };
    section("İlk Yarı 1X2");
    for (const key of ["1","X","2"]) line(card, "İY " + key, data.halfTime.result1X2[key]);
    section("İY · Takım açısından");
    line(card, "Galibiyet", data.halfTime.teamResult.win);
    line(card, "Beraberlik", data.halfTime.teamResult.draw);
    line(card, "Mağlubiyet", data.halfTime.teamResult.loss);
    section("Maç Sonucu 1X2");
    for (const key of ["1","X","2"]) line(card, "MS " + key, data.fullTime.result1X2[key]);
    section("MS · Takım açısından");
    line(card, "Galibiyet", data.fullTime.teamResult.win);
    line(card, "Beraberlik", data.fullTime.teamResult.draw);
    line(card, "Mağlubiyet", data.fullTime.teamResult.loss);
    section("Karşılıklı Gol");
    line(card, "KG Var", data.btts.yes);
    line(card, "KG Yok", data.btts.no);
    section("Toplam Gol Alt / Üst");
    for (const [key,label] of [["1_5","1,5"],["2_5","2,5"],["3_5","3,5"]]) {
      line(card, label + " Alt", data.goalMarkets[key].under);
      line(card, label + " Üst", data.goalMarkets[key].over);
    }
    section("Toplam Gol Aralığı");
    for (const [key,label] of [["0_1","0–1"],["2_3","2–3"],["4_5","4–5"],["6_plus","6+"]]) line(card, label + " gol", data.totalGoals[key]);
    grid.appendChild(card);
  }
  panel.appendChild(grid);
  const note = document.createElement("div");
  note.className = "analysis-extra-content";
  note.style.marginTop = "8px";
  note.textContent = "1X2 yüzdeleri maçın ev sahibi/deplasman yönüne göredir. Her market kendi geçerli skor sayısını payda alır; eksik İY/MS skorları ilgili yüzdeye katılmaz. Bunlar tarihsel gerçekleşme frekanslarıdır, tahmin değildir.";
  panel.appendChild(note);
  host.appendChild(panel);
  host.style.display = "grid";
}

export function renderMarketResults(context) {
 const {marketSonuclari,gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets,aktifKeys,adaylar,tekilMap,ortakOranAnalizi}=context;
    window.kartlariGoster(null,"",{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets});
    renderCompetitionPerformancePanel(marketCardsEl, context.competitionPerformance);
    renderTeamPerformancePanel(marketCardsEl, context.teamPerformance);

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
 theadRow.replaceChildren(...columns.map(c=>{const th=document.createElement("th");th.textContent=c;th.dataset.column=c;th.title=c;th.addEventListener("click",()=>window.sutunSirala(c));return th;}));
}
export function renderEmptyMatchTable(tbody,columnCount) {
 const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=columnCount;
 td.style.cssText="text-align:center;color:var(--muted);padding:28px";td.textContent="E?le?en ma? bulunamad?.";tr.appendChild(td);tbody.replaceChildren(tr);
}