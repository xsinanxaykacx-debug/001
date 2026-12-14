export function renderOneriler(panel, hesaplamaSonucu, context) {
  panel.replaceChildren();
  panel.style.display = "none";

  if (hesaplamaSonucu.isBulk) {
    panel._bulkOneriGruplari = hesaplamaSonucu._bulkOneriGruplari;
    panel._bulkOneriler = hesaplamaSonucu._bulkOneriler;
    return;
  }

  if (!hesaplamaSonucu.shouldRender) return;

  const { minSampleCount: MIN_ORNEKLEM, oneriler, renderItems } = hesaplamaSonucu;
  const { firoMarketTone } = context;
  panel._bulkOneriler = hesaplamaSonucu._bulkOneriler;

  const head = document.createElement("div");
  head.className = "recommendation-head";
  const intro = document.createElement("div");
  const title = document.createElement("div");
  title.className = "recommendation-title";
  title.textContent = "Maçın Öne Çıkan Tercihleri";
  const subtitle = document.createElement("div");
  subtitle.className = "recommendation-subtitle";
  subtitle.textContent = "Her markette seçili oranların tamamı önce birlikte eşleştirilir; eşleşme yoksa oranlar tek tek (birebir, ardından ±0,05) aranır. Eşleşme bulunan tüm marketler gösterilir; her markette en yüksek gerçekleşme yüzdesine sahip tercih listelenir. Yüzdeler ilgili marketin kendi tarihsel eşleşme havuzundan hesaplanır.";
  intro.append(title, subtitle);
  head.appendChild(intro);
  panel.appendChild(head);

  if (!oneriler.length) {
    const empty = document.createElement("div");
    empty.className = "recommendation-empty";
    empty.textContent = "Eşleşen maç havuzunda en az " + MIN_ORNEKLEM + " geçerli sonuç içeren tercih bulunamadı.";
    panel.appendChild(empty);
  } else {
    const list = document.createElement("div");
    list.className = "recommendation-list";
    for (const [rank, renderItem] of renderItems.entries()) {
      const { item, aralik } = renderItem;
      const card = document.createElement("article");
      const orneklemDuzeyi = item.count >= 300 ? "Geniş" : item.count >= 100 ? "Orta" : "Sınırlı";
      card.className = "recommendation-item rank-" + (rank + 1) + " " + firoMarketTone(item.market);
      if (item.count < MIN_ORNEKLEM) card.classList.add("sample-limited");
      const marketName = document.createElement("div");
      marketName.className = "recommendation-market";
      marketName.textContent = item.market;
      const choice = document.createElement("div");
      choice.className = "recommendation-choice";
      choice.textContent = item.choice;
      const percent = document.createElement("div");
      percent.className = "recommendation-percent";
      percent.textContent = "%" + item.percent.toFixed(1).replace(".", ",");
      const meta = document.createElement("div");
      meta.className = "recommendation-meta";
      meta.textContent = item.hits.toLocaleString("tr-TR") + " isabet / " + item.count.toLocaleString("tr-TR") + " geçerli maç · " + item.method;
      const guven = document.createElement("div");
      guven.className = "recommendation-meta";
      guven.textContent = "Örneklem düzeyi: " + orneklemDuzeyi + " · %95 güven aralığı: %" + aralik[0].toFixed(1).replace(".", ",") + "–%" + aralik[1].toFixed(1).replace(".", ",") + (item.sampleLimited ? " · Düşük örneklem: en az " + MIN_ORNEKLEM + " sonuç eşiğinin altında" : "");
      const marketEdge = document.createElement("div");
      marketEdge.className = "recommendation-meta";
      marketEdge.textContent = Number.isFinite(item.noVigPercent) ? "Marjsız piyasa: %" + item.noVigPercent.toFixed(1).replace(".", ",") + " · Tarihsel fark: " + (item.edgePercent > 0 ? "+" : "") + item.edgePercent.toFixed(1).replace(".", ",") + " yüzde puan" : "Marjsız piyasa karşılaştırması için marketin tüm karşılıklı oranları gerekli.";
      card.append(marketName, choice, percent, meta, guven, marketEdge);
      list.appendChild(card);
    }
    panel.appendChild(list);
  }

  const foot = document.createElement("div");
  foot.className = "recommendation-subtitle";
  foot.style.marginTop = "12px";
  foot.textContent = "Sıralama %95 Wilson alt sınırına göre yapılır; ham gerçekleşme yüzdesi de gösterilir. En az " + MIN_ORNEKLEM + " geçerli sonuç eşiği altında kalan tercihler gizlenmez, düşük örneklem olarak işaretlenir. Marjsız piyasa farkı yalnızca marketin tüm karşılıklı oranları mevcutsa hesaplanır. Yüzdeler tarihsel frekanstır, tahmin veya garanti değildir.";
  panel.appendChild(foot);
  panel.style.display = "block";
}
