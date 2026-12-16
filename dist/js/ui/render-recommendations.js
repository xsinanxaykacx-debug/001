import { satirSkorunuAl, skorParcala, skorSonucKodu } from "../core/score.js";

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
  const { firoMarketTone, archiveRows = [] } = context;
  panel._bulkOneriler = hesaplamaSonucu._bulkOneriler;

  const head = document.createElement("div");
  head.className = "recommendation-head";
  const intro = document.createElement("div");
  const title = document.createElement("div");
  title.className = "recommendation-title";
  title.textContent = "Maç Analizi Tercihleri";
  const subtitle = document.createElement("div");
  subtitle.className = "recommendation-subtitle";
  subtitle.textContent = "Her markette seçili oranların tamamı önce birlikte eşleştirilir; eşleşme yoksa oranlar tek tek (birebir, ardından ±0,05) aranır. Eşleşme bulunan tüm marketler gösterilir; her markette en yüksek gerçekleşme yüzdesine sahip tercih listelenir. Yüzdeler ilgili marketin kendi tarihsel eşleşme havuzundan hesaplanır.";
  intro.append(title, subtitle);
  head.appendChild(intro);
  panel.appendChild(head);

  // Archive outcome frequencies are computed from the full comparable archive cohort,
  // not from the single legacy recommendation retained per market.
  const ai = context.multiMarketAIPredictions;
  const hasAI = Boolean(ai?.markets);
  if (hasAI) {
    const marketMap = {
      ms: { title: "MS · Maç Sonucu", outcomes: ["1", "X", "2"], period: "ms" },
      iy: { title: "İY · İlk Yarı Sonucu", outcomes: ["1", "X", "2"], period: "iy" },
      kg: { title: "KG · Karşılıklı Gol", outcomes: ["Yok", "Var"], period: "ms" },
      au05: { title: "0,5 Alt / Üst", outcomes: ["Alt", "Üst"], period: "ms", line: 0.5 },
      au15: { title: "1,5 Alt / Üst", outcomes: ["Alt", "Üst"], period: "ms", line: 1.5 },
      au25: { title: "2,5 Alt / Üst", outcomes: ["Alt", "Üst"], period: "ms", line: 2.5 },
      au35: { title: "3,5 Alt / Üst", outcomes: ["Alt", "Üst"], period: "ms", line: 3.5 }
    };
    const archiveStats = new Map();
    for (const [marketId, config] of Object.entries(marketMap)) {
      const counts = new Map(config.outcomes.map(outcome => [outcome, 0]));
      let valid = 0;
      for (const row of archiveRows) {
        const score = skorParcala(satirSkorunuAl(row, config.period));
        if (!score) continue;
        valid++;
        let outcome;
        if (marketId === "ms" || marketId === "iy") {
          outcome = skorSonucKodu(score);
        } else if (marketId === "kg") {
          outcome = score[0] > 0 && score[1] > 0 ? "Var" : "Yok";
        } else {
          outcome = score[0] + score[1] < config.line ? "Alt" : "Üst";
        }
        if (counts.has(outcome)) counts.set(outcome, counts.get(outcome) + 1);
      }
      archiveStats.set(marketId, { valid, counts });
    }

    const candidates = [];
    for (const [marketId, config] of Object.entries(marketMap)) {
      const prediction = ai.markets[marketId];
      if (prediction?.status !== "ready") continue;
      const stats = archiveStats.get(marketId);
      for (const outcome of prediction.outcomes || []) {
        const aiPercent = Number(outcome.probability) * 100;
        const archiveHits = stats?.counts.get(outcome.label);
        if (!stats?.valid || !Number.isFinite(aiPercent) || archiveHits === undefined) continue;
        const archivePercent = archiveHits / stats.valid * 100;
        const averagePercent = (archivePercent + aiPercent) / 2;
        candidates.push({
          market: config.title, choice: outcome.label, aiPercent,
          archivePercent, averagePercent, score: averagePercent,
          count: stats.valid, hits: archiveHits
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score || b.count - a.count);

    const section = document.createElement("section");
    section.className = "recommendation-ai-section";
    const sectionTitle = document.createElement("div");
    sectionTitle.className = "recommendation-title";
    sectionTitle.textContent = "EXOR AI · En Yüksek 5 Tercih";
    const sectionInfo = document.createElement("div");
    sectionInfo.className = "recommendation-subtitle";
    sectionInfo.textContent =
      "Arşiv yüzdesi, karşılaştırılabilir arşiv maçlarının gerçek skorlarından her market için ayrı hesaplanır. Birleşik olasılık = (Arşiv + EXOR AI) / 2. Sıralama birleşik olasılığa göredir.";
    section.append(sectionTitle, sectionInfo);

    const list = document.createElement("div");
    list.className = "recommendation-list";
    if (!candidates.length) {
      const empty = document.createElement("div");
      empty.className = "recommendation-empty";
      empty.textContent = "Karşılaştırılabilir arşiv skoru veya AI tahmini bulunamadı; birleşik sıralama oluşturulmadı.";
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
      const average = document.createElement("div");
      average.className = "recommendation-percent";
      average.textContent = "Birleşik: %" + item.averagePercent.toFixed(1).replace(".", ",");
      const aiValue = document.createElement("div");
      aiValue.className = "recommendation-meta";
      aiValue.textContent = "EXOR AI: %" + item.aiPercent.toFixed(1).replace(".", ",");
      const archiveValue = document.createElement("div");
      archiveValue.className = "recommendation-meta";
      archiveValue.textContent = "Arşiv: %" + item.archivePercent.toFixed(1).replace(".", ",") +
        " · " + item.hits.toLocaleString("tr-TR") + "/" + item.count.toLocaleString("tr-TR") + " maç";
      card.append(market, choice, average, aiValue, archiveValue);
      list.appendChild(card);
    }
    section.appendChild(list);
    panel.appendChild(section);
  }

  if (!hasAI && !oneriler.length) {
    const empty = document.createElement("div");
    empty.className = "recommendation-empty";
    empty.textContent = "Eşleşen maç havuzunda en az " + MIN_ORNEKLEM + " geçerli sonuç içeren tercih bulunamadı.";
    panel.appendChild(empty);
  } else if (!hasAI) {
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
  foot.textContent = hasAI ? "İlk 5 sıralaması arşiv ve EXOR AI olasılıklarının eşit ağırlıklı ortalamasına dayanır. Arşiv örneklemi her markette yalnızca geçerli skor kayıtlarından hesaplanır. Yüzdeler tarihsel frekans ve model tahminidir; sonuç garantisi değildir." : "Sıralama %95 Wilson alt sınırına göre yapılır; ham gerçekleşme yüzdesi de gösterilir. En az " + MIN_ORNEKLEM + " geçerli sonuç eşiği altında kalan tercihler gizlenmez, düşük örneklem olarak işaretlenir. Marjsız piyasa farkı yalnızca marketin tüm karşılıklı oranları mevcutsa hesaplanır. Yüzdeler tarihsel frekanstır, tahmin veya garanti değildir.";
  panel.appendChild(foot);
  panel.style.display = "block";
}
