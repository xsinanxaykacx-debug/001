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

  // EXOR_AI_AVERAGE_CARDS: Arşiv + AI eşit ağırlıklı sıralama.
  const ai = context.multiMarketAIPredictions;
  if (ai?.markets) {
    const marketMap = {
      ms: { title: "MS · Maç Sonucu", outcomes: ["1", "X", "2"] },
      iy: { title: "İY · İlk Yarı Sonucu", outcomes: ["1", "X", "2"] },
      kg: { title: "KG · Karşılıklı Gol", outcomes: ["Yok", "Var"] },
      au05: { title: "0,5 Alt / Üst", outcomes: ["Alt", "Üst"] },
      au15: { title: "1,5 Alt / Üst", outcomes: ["Alt", "Üst"] },
      au25: { title: "2,5 Alt / Üst", outcomes: ["Alt", "Üst"] },
      au35: { title: "3,5 Alt / Üst", outcomes: ["Alt", "Üst"] }
    };

    const candidates = [];
    for (const [marketId, config] of Object.entries(marketMap)) {
      const prediction = ai.markets[marketId];
      if (prediction?.status !== "ready") continue;

      for (const outcome of prediction.outcomes || []) {
        const archive = oneriler.find(item =>
          item.market === config.title && item.choice === outcome.label
        );
        const aiPercent = outcome.probability * 100;
        // The combined ranking is valid only when both probability sources exist.
        // AI-only outcomes remain visible in neither the average nor the top-five ranking.
        if (!archive || !Number.isFinite(Number(archive.percent))) continue;
        const archivePercent = Number(archive.percent);
        const averagePercent = (archivePercent + aiPercent) / 2;

        candidates.push({
          market: config.title,
          choice: outcome.label,
          aiPercent,
          archivePercent,
          averagePercent,
          score: averagePercent,
          count: archive.count ?? 0
        });
      }
    }

    candidates.sort((a, b) =>
      b.score - a.score || b.count - a.count
    );

    const section = document.createElement("section");
    section.className = "recommendation-ai-section";

    const sectionTitle = document.createElement("div");
    sectionTitle.className = "recommendation-title";
    sectionTitle.textContent = "EXOR AI · En Yüksek 5 Tercih";

    const sectionInfo = document.createElement("div");
    sectionInfo.className = "recommendation-subtitle";
    sectionInfo.textContent =
      "Arşiv analizi ve AI tahmini ayrı gösterilir. Birleşik olasılık, iki kaynağın eşit ağırlıklı ortalamasıdır. Arşiv eşleşmesi olmayan sonuçlarda ortalama hesaplanmaz.";

    section.append(sectionTitle, sectionInfo);

    const list = document.createElement("div");
    list.className = "recommendation-list";

    if (!candidates.length) {
      const empty = document.createElement("div");
      empty.className = "recommendation-empty";
      empty.textContent = "Arşiv ve EXOR AI verisi birlikte bulunan tercih yok.";
      list.appendChild(empty);
    }

    for (const [index, item] of candidates.slice(0, 5).entries()) {
      const card = document.createElement("article");
      card.className = "recommendation-item rank-" + (index + 1);

      const market = document.createElement("div");
      market.className = "recommendation-market";
      market.textContent = item.market;

      const choice = document.createElement("div");
      choice.className = "recommendation-choice";
      choice.textContent = item.choice;

      const aiValue = document.createElement("div");
      aiValue.className = "recommendation-meta";
      aiValue.textContent =
        "EXOR AI: %" + item.aiPercent.toFixed(1).replace(".", ",");

      const archiveValue = document.createElement("div");
      archiveValue.className = "recommendation-meta";
      archiveValue.textContent = item.archivePercent === null
        ? "Arşiv: Bu tercih için eşleşen tarihsel sonuç yok."
        : "Arşiv: %" + item.archivePercent.toFixed(1).replace(".", ",") +
          " · " + item.count.toLocaleString("tr-TR") + " maç";

      const average = document.createElement("div");
      average.className = "recommendation-percent";
      average.textContent = item.averagePercent === null
        ? "Ortalama hesaplanamadı"
        : "Birleşik: %" + item.averagePercent.toFixed(1).replace(".", ",");

      card.append(market, choice, average, aiValue, archiveValue);
      list.appendChild(card);
    }

    section.appendChild(list);
    panel.appendChild(section);
  }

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
