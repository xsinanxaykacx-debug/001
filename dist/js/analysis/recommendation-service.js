import { wilsonInterval, wilsonLower } from "../core/stats.js";
import { marjdanArindirilmisOlasiliklar } from "./matcher.js";
import { tekilMarketEslestirmeleri, onerileriHavuzaEkle } from "./recommendations.js";

export function onerileriHesapla(context) {
  const {
    aktifGruplar, eslesenler, aktifKeys, kademeliSonuclar, grupByKey,
    marketSonuclari, targets, adaylar, cols, mackolikTopluOranOku,
    isBulk, bulkFilterKeys, gruplar
  } = context;
  const MIN_ORNEKLEM = 30;

  if (!isBulk && (!aktifGruplar.length || !eslesenler.length)) {
    return { isBulk: false, shouldRender: false };
  }

  if (isBulk) {
    const selectedKeys = aktifKeys.filter(key => !Array.isArray(bulkFilterKeys) || bulkFilterKeys.includes(key));
    const bulkCohorts = kademeliSonuclar.filter(cohort => cohort.subset.every(key => selectedKeys.includes(key)) && cohort.scope === "market");
    const cohortCandidates = bulkCohorts.map(cohort => {
      const marketSelectedCount = selectedKeys.filter(key => grupByKey.get(key)?.id === cohort.marketId).length;
      const allRecommendations = [];
      const sourceMarket = gruplar.find(item => item.id === cohort.marketId);
      const noVig = sourceMarket ? marjdanArindirilmisOlasiliklar(sourceMarket, targets) : null;
      for (const market of (cohort.marketStats || [])) for (const outcome of market.outcomes) {
        const noVigPercent = noVig instanceof Map && noVig.has(outcome.outcome) ? noVig.get(outcome.outcome) : null;
        const percent = outcome.percent;
        allRecommendations.push({
          market: market.title, choice: outcome.outcome, percent, count: outcome.valid, hits: outcome.hits,
          noVigPercent, edgePercent: Number.isFinite(noVigPercent) ? percent - noVigPercent : null,
          currentOdds: mackolikTopluOranOku(market.title, outcome.outcome),
          method: (cohort.marketTitle || "Market") + " · " + cohort.subset.length + "/" + marketSelectedCount + " oran eşleşmesi · " + cohort.method,
          type: "Market bazlı", matchLevel: cohort.subset.length, selectedCount: marketSelectedCount, cohortMatchCount: cohort.matchCount
        });
      }
      const best = allRecommendations.reduce((winner, item) => {
        const score = wilsonLower(item);
        return !winner || score > wilsonLower(winner) ||
          (score === wilsonLower(winner) && item.count > winner.count) ? item : winner;
      }, null);
      return {
        scope: "market", marketId: cohort.marketId || "", marketTitle: cohort.marketTitle || "", marketChoice: cohort.marketChoice || "",
        jointEligible: false, matchedCount: cohort.subset.length, selectedCount: marketSelectedCount, matchCount: cohort.matchCount,
        validCount: cohort.validCount, jointHits: cohort.jointHits, jointPercent: cohort.jointPercent,
        subset: cohort.subset.slice(), recommendations: best ? [best] : [], allRecommendations
      };
    });

    // Tüm kombinasyonlar değerlendirilir; sonuç kartında her marketin Wilson'a göre
    // en güçlü tek tercihi gösterilir. Tüm adaylar genel ilk 5 sıralaması için korunur.
    const bestByMarket = new Map();
    for (const candidate of cohortCandidates) {
      const id = candidate.marketId;
      let entry = bestByMarket.get(id);
      if (!entry) {
        entry = { ...candidate, allRecommendations: [], _bestWilson: -1 };
        bestByMarket.set(id, entry);
      }
      entry.allRecommendations.push(...candidate.allRecommendations);
      const pick = candidate.recommendations[0];
      if (pick) {
        const score = wilsonLower(pick), previous = entry.recommendations[0];
        if (!previous || score > entry._bestWilson ||
          (score === entry._bestWilson && pick.count > previous.count)) {
          entry.marketChoice = candidate.marketChoice;
          entry.matchedCount = candidate.matchedCount;
          entry.selectedCount = candidate.selectedCount;
          entry.matchCount = candidate.matchCount;
          entry.validCount = candidate.validCount;
          entry.subset = candidate.subset.slice();
          entry.recommendations = [pick];
          entry._bestWilson = score;
        }
      }
    }
    const cohortGroups = Array.from(bestByMarket.values()).map(({ _bestWilson, ...group }) => group);
    return {
      isBulk: true,
      shouldRender: false,
      _bulkOneriGruplari: cohortGroups,
      _bulkOneriler: cohortGroups.flatMap(group => group.allRecommendations)
    };
  }

  // Tekli analizde mevcut davranış korunur.
  const oneriler = [];
  const tekilMarket = (market, key) => tekilMarketEslestirmeleri(market, key, { targets, adaylar, cols });
  const onerileriEkle = (market, rows, method, onlyOutcome = null) =>
    onerileriHavuzaEkle({ ...market, noVig: marjdanArindirilmisOlasiliklar(market, targets) }, rows, method, onlyOutcome, oneriler);

  for (const market of aktifGruplar) {
    const combined = marketSonuclari.find(item => item.id === market.id);
    if (combined && combined.rows.length) {
      onerileriEkle(market, combined.rows,
        combined.type === "Tam" ? "Birlikte birebir eşleşme" : "Birlikte ±0,05 eşleşme");
      continue;
    }
    // Birlikte eşleşme yoksa marketteki her seçili oran kendi tarihsel havuzunu kullanır.
    for (const key of market.aktifKeys) {
      const individual = tekilMarket(market, key);
      if (individual.rows.length) {
        const selectedOutcome = market.outcomes[market.keys.indexOf(key)];
        if (selectedOutcome !== undefined) {
          onerileriEkle(market, individual.rows, individual.method, selectedOutcome);
        }
      }
    }
  }

  // Aynı markette birden fazla zıt sonuç önerilmez (ör. MS 1 ve MS X).
  // Tekli eşleşmelerin örneklem havuzları farklı olabileceğinden, market içindeki
  // tercihleri gerçekleşme yüzdesi; eşitlikte örneklem ve isabet sayısıyla karşılaştır.
  const marketinEnGucluTercihi = new Map();
  for (const item of oneriler) {
    item.wilsonLower = wilsonLower(item);
    item.sampleLimited = item.count < MIN_ORNEKLEM;
    const key = String(item.market || "").trim().toLocaleLowerCase("tr-TR");
    const previous = marketinEnGucluTercihi.get(key);
    if (!previous || item.wilsonLower > previous.wilsonLower ||
        (item.wilsonLower === previous.wilsonLower && item.count > previous.count) ||
        (item.wilsonLower === previous.wilsonLower && item.count === previous.count && item.hits > previous.hits)) marketinEnGucluTercihi.set(key, item);
  }
  oneriler.splice(0, oneriler.length, ...marketinEnGucluTercihi.values());
  oneriler.sort((a, b) => wilsonLower(b) - wilsonLower(a) || b.count - a.count || b.percent - a.percent);

  return {
    isBulk: false,
    shouldRender: true,
    minSampleCount: MIN_ORNEKLEM,
    oneriler,
    _bulkOneriler: oneriler.slice(),
    renderItems: oneriler.map(item => ({ item, aralik: wilsonInterval(item.hits, item.count) }))
  };
}
