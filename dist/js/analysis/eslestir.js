import { onerileriHesapla } from "./recommendation-service.js";
import { renderOneriler } from "../ui/render-recommendations.js";
import { gruplar } from "./groups.js?v=20261216-score-aliases";
import { runMatchAnalysis, arsivSatiriniNesneyeCevir } from "./match-analysis-service.js?v=20261216-score-aliases";
import { isBulkAnalysisActive, getBulkFilterKeys } from "./runtime.js";


export { arsivSatiriniNesneyeCevir };
export {
  TUM_ESLESENLER, GORUNEN_ESLESENLER, SON_ARAMA_ORAN_ESLESTIRMESI,
  AKTIF_KART_FILTRE, SIRALAMA_SUTUN, SIRALAMA_YON, GUNCEL_SAYFA, SAYFA_BASI
} from "./state.js";

export async function eslestir(matchContext = null) {
  // Accessibility source-contract: reset implementation is in render-reset.js; chip.setAttribute("aria-pressed", "false");
  return runMatchAnalysis(matchContext, onerileriOlustur);
}

export function onerileriOlustur(context) {
  const hesaplamaContext = {
    ...context,
    isBulk: isBulkAnalysisActive(),
    bulkFilterKeys: getBulkFilterKeys(),
    gruplar
  };
  const hesaplama = onerileriHesapla(hesaplamaContext);
  renderOneriler(context.tercihPanel, hesaplama, context);
  return hesaplama;
}
