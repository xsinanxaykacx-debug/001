import "./analysis/odds-explorer.js?v=8";
// EXOR Faz 1 — ortak çekirdek ve eski global API köprüleri
import * as stats from "./core/stats.js";
import { initExorAnimations } from "./ui/animations.js?v=20261214-anim1";
import * as score from "./core/score.js";
import * as dom from "./core/dom.js";
import * as storage from "./core/storage.js";
import * as csvParser from "./data/csv-parser.js";
import * as csvLoader from "./data/csv-loader.js?v=20261216-persist-clean-cache";
import { buildIndexes, queryCandidates } from "./data/indexes.js";
import * as archive from "./data/archive.js?v=20261211-46";
import * as filterMatrix from "./filters/matrix.js?v=20261216-persist-clean-cache";
import * as filterSaved from "./filters/saved.js";
import * as scraper from "./mackolik/scraper.js";
import * as bulletin from "./mackolik/bulletin.js?v=20261217-archive-odds-transfer-fix1";
import * as analysisGroups from "./analysis/groups.js?v=20261216-score-aliases";
import * as analysisCompare from "./analysis/compare.js";
import * as analysisMatcher from "./analysis/matcher.js?v=20261216-score-aliases";
import * as analysisStepped from "./analysis/stepped.js?v=20261216-score-aliases";
import * as analysisRecommendations from "./analysis/recommendations.js";
import * as mlModel from "./analysis/ml-model.js?v=20261216-data-csv-schema";
import { initModelLaboratoryPanel } from "./analysis/model-laboratory.js?v=20261216-multi-market-lab";
import * as uiCards from "./ui/render-cards.js?v=20261211-30";
import * as uiTable from "./ui/render-table.js?v=20261216-score-autofit";
import * as uiDashboard from "./ui/render-dashboard.js?v=20261211-1";
import * as uiHistory from "./ui/render-history.js?v=20261211-33";
import { enableSwipe } from "./ui/swipe.js";
import * as uiTheme from "./ui/theme.js";
import { eslestir } from "./analysis/eslestir.js?v=20261216-score-autofit";
import { initForwardValidationPanel } from "./analysis/forward-validation-ui.js?v=20261209-7";
import { initBacktestPanel } from "./ui/render-backtest.js?v=20261211-30";
import { initArchiveTools } from "./data/archive-import.js?v=20261211-48";
import { createArchiveDatabase, cancelArchiveDatabaseCreation, compareArchiveQuery, getArchiveDatabaseMeta, queryArchiveSql, queryArchiveByFilters, queryArchivePage, readArchiveRows } from "./data/sqlite.js?v=20261216-data-csv-cache";
import { initRustArchivePanel } from "./data/rust-archive.js?v=20261217-bulletin-ms-kg-any";
import { analyzeArchiveQuality, isMissingOddsRow } from "./data/archive-quality.js";

window.EXOR = { ...(window.EXOR || {}), stats, score, dom, storage, csvParser, csvLoader, archive, filterMatrix, filterSaved, scraper, bulletin, analysisGroups, analysisCompare, analysisMatcher, analysisStepped, analysisRecommendations, mlModel };
window.temaUygula = uiTheme.temaUygula;
window.temaDegistir = uiTheme.temaDegistir;

// Inline onclick ve klasik script uyumluluğu: Faz 6'ya kadar korunacak.
window.parseCSV = csvParser.parseCSV;
window.parseCSVAsync = csvParser.parseCSVAsync;
window.futbolBaslikMi = csvParser.futbolBaslikMi;
window.HARIC_TUTULAN_SUTUNLAR = csvParser.HARIC_TUTULAN_SUTUNLAR;
window.FUTBOL_CSV_BASLIKLARI = csvParser.FUTBOL_CSV_BASLIKLARI;
window.csvYukle = csvLoader.csvYukle;
window.buildIndexes = buildIndexes;
window.queryCandidates = queryCandidates;
window.futbolMacimiMi = csvLoader.futbolMacimiMi;
window.veriKapsaminiGoster = csvLoader.veriKapsaminiGoster;
window.satirSutunDegeriAl = csvLoader.satirSutunDegeriAl;
filterMatrix.setCSVKutuMap(csvLoader.CSV_KUTU_MAP);
window.CSV_KUTU_MAP = filterMatrix.CSV_KUTU_MAP;
window.filtreMatrisiniKur = filterMatrix.filtreMatrisiniKur;
window.aktifCsvKutulariniAl = filterMatrix.aktifCsvKutulariniAl;
window.kategoriToggle = filterMatrix.kategoriToggle;
window.tumKategorileriAcKapat = filterMatrix.tumKategorileriAcKapat;
window.tumMarketTikleriniSec = filterMatrix.tumMarketTikleriniSec;
window.tumMarketTikleriniTemizle = filterMatrix.tumMarketTikleriniTemizle;
window.isaretliMarketleriTemizle = filterMatrix.isaretliMarketleriTemizle;
window.ustFiltreleriTemizle = filterMatrix.ustFiltreleriTemizle;
window.ORAN_CEKIM_MARKETLERI = filterMatrix.ORAN_CEKIM_MARKETLERI;
window.FUTBOL_CSV_BASLIKLARI = filterMatrix.FUTBOL_CSV_BASLIKLARI;
window.HARIC_TUTULAN_SUTUNLAR = filterMatrix.HARIC_TUTULAN_SUTUNLAR;
window.futbolBaslikMi = filterMatrix.futbolBaslikMi;
window.kayitliFiltreleriOku = filterSaved.kayitliFiltreleriOku;
window.kayitliFiltreyiBul = filterSaved.kayitliFiltreyiBul;
window.kayitliFiltreDurumunuTopla = filterSaved.kayitliFiltreDurumunuTopla;
window.kayitliFiltreListesiniGuncelle = filterSaved.kayitliFiltreListesiniGuncelle;
window.kayitliFiltreKaydet = filterSaved.kayitliFiltreKaydet;
window.kayitliFiltreUygula = filterSaved.kayitliFiltreUygula;
window.kayitliFiltreSil = filterSaved.kayitliFiltreSil;
Object.defineProperty(window, "AKTIF_KAYITLI_FILTR", { configurable: true, get: () => filterSaved.AKTIF_KAYITLI_FILTR, set: value => filterSaved.setAktifKayitliFiltre(value) });
window.referansCek = scraper.referansCek;
window.durumMesajiGoster = scraper.durumMesajiGoster;
window.takimAdiTemizle = scraper.takimAdiTemizle;
window.takimIsimleriniAyikla = scraper.takimIsimleriniAyikla;
window.referansMacOzetiAyikla = scraper.referansMacOzetiAyikla;
window.referansOzetGoster = scraper.referansOzetGoster;
window.mackolikProxyJson = scraper.mackolikProxyJson;
window.mackolikTarihFormatla = scraper.mackolikTarihFormatla;
window.mackolikSayi = scraper.mackolikSayi;
window.mackolikTopluOranOku = bulletin.mackolikTopluOranOku;
window.mackolikTopluXlsxIndir = bulletin.mackolikTopluXlsxIndir;
window.mackolikSatirMaciniHazirla = bulletin.mackolikSatirMaciniHazirla;
window.mackolikSaatNormalize = bulletin.mackolikSaatNormalize;
window.mackolikBultenFiltreleriniKur = bulletin.mackolikBultenFiltreleriniKur;
window.mackolikBulteniniGoster = bulletin.mackolikBulteniniGoster;
window.mackolikBulteniniCek = bulletin.mackolikBulteniniCek;
window.mackolikCanliGuncellemeyiDegistir = bulletin.mackolikCanliGuncellemeyiDegistir;
window.mackolikBultenSecimDegistir = bulletin.mackolikBultenSecimDegistir;
window.mackolikBultenMaciniSec = bulletin.mackolikBultenMaciniSec;
window.mackolikSecilenleriTopluAnalizEt = bulletin.mackolikSecilenleriTopluAnalizEt;
window.mackolikTopluAnalizTemizle = bulletin.mackolikTopluAnalizTemizle;

window.arsivTablosunuYukle = archive.arsivTablosunuYukle;
window.arsivFiltreleriniTemizle = archive.arsivFiltreleriniTemizle;
window.arsivCSVIndir = archive.arsivCSVIndir;
window.arsivSayfaDegistir = archive.arsivSayfaDegistir;
window.exorArchiveQuality = analyzeArchiveQuality;
window.exorIsMissingOddsRow = isMissingOddsRow;
window.exorSQLiteMeta = getArchiveDatabaseMeta;
window.exorQueryArchiveSql = queryArchiveSql;
window.exorReadArchiveRows = readArchiveRows;
window.exorQueryArchiveByFilters = queryArchiveByFilters;
window.exorQueryArchivePage = queryArchivePage;

window.skorNormalize = score.skorNormalize;
window.skorSonucKodu = score.skorSonucKodu;
window.skorGolBilgisi = score.skorGolBilgisi;
window.gecerliGolSkoruMu = score.gecerliGolSkoruMu;
window.skorParcala = score.skorParcala;
window.sonucKodu = score.skorSonucKodu;
window.trLower = score.trLower;
window.customRound = stats.customRound;
window.wilsonAltSiniri = stats.wilsonLower;
window.wilsonAraligi = stats.wilsonInterval;

console.info("[EXOR] core modülleri yüklendi");

// Faz 5: analiz mod�lleri ve klasik inline onclick uyumluluk k�pr�leri.
window.cols = analysisGroups.cols;
window.gruplar = analysisGroups.gruplar;
window.ORAN_SUTUNLARI = analysisGroups.ORAN_SUTUNLARI;
window.FUTBOL_TANIMA_SUTUNLARI = analysisGroups.FUTBOL_TANIMA_SUTUNLARI;
Object.defineProperty(window, "aktifGruplar", { configurable: true, get: () => analysisGroups.aktifGruplar });
window.ortakOranAnalizi = analysisMatcher.ortakOranAnalizi;
window.aktifCsvKutulariniAl = analysisMatcher.aktifCsvKutulariniAl;
window.temelUygun = analysisMatcher.temelUygun;
window.alanEslesiyorMu = analysisMatcher.alanEslesiyorMu;
window.oranUygunMu = analysisMatcher.oranUygunMu;
window.sayiAl = analysisMatcher.sayiAl;
window.skorAl = analysisMatcher.skorAl;
window.golAraligi = analysisMatcher.golAraligi;
window.altSinir = analysisMatcher.altSinir;
window.ustSinir = analysisMatcher.ustSinir;
window.marjdanArindirilmisOlasiliklar = analysisMatcher.marjdanArindirilmisOlasiliklar;
window.oranFarki = analysisMatcher.oranFarki;
window.altKombinasyonlariTara = analysisStepped.altKombinasyonlariTara;
window.kayitSonucuOlustur = analysisStepped.kayitSonucuOlustur;
Object.defineProperty(window, "kademeliSonuclar", { configurable: true, get: () => analysisStepped.kademeliSonuclar });
Object.defineProperty(window, "arsivSatirlari", { configurable: true, get: () => analysisStepped.arsivSatirlari });
Object.defineProperty(window, "arsivTekil", { configurable: true, get: () => analysisStepped.arsivTekil });
window.tekilMarketEslestirmeleri = analysisRecommendations.tekilMarketEslestirmeleri;
window.onerileriHavuzaEkle = analysisRecommendations.onerileriHavuzaEkle;
Object.defineProperty(window, "grupByKey", { configurable: true, get: () => analysisStepped.grupByKey });
Object.defineProperty(window, "oranIndeksleri", { configurable: true, get: () => analysisStepped.oranIndeksleri });
window.beklenenSonuc = analysisStepped.beklenenSonuc;
window.kesisim = analysisStepped.kesisim;
window.kademeliMacKimligi = analysisStepped.kademeliMacKimligi;
window.normMacKey = analysisStepped.normMacKey;
window.taraMarketKombinasyonlari = analysisStepped.taraMarketKombinasyonlari;

// Faz 6: UI render mod?lleri ve klasik inline onclick uyumluluk k?pr?leri.
window.EXOR = { ...(window.EXOR || {}), uiCards, uiTable, uiDashboard, uiHistory, uiTheme };
window.kartlariGoster = uiCards.kartlariGoster;
window.firoMarketTone = uiCards.firoMarketTone;
window.firoProbabilityTone = uiCards.firoProbabilityTone;
window.cizSayfa = uiTable.cizSayfa;
window.sayfaDegistir = uiTable.sayfaDegistir;
window.enableSwipe = enableSwipe;
window.sutunSirala = uiTable.sutunSirala;
window.compareMatches = analysisCompare.compareMatches;
window.renderComparePanel = analysisCompare.renderComparePanel;
window.kartFiltrele = uiTable.kartFiltrele;
window.kartFiltreSifirla = uiTable.kartFiltreSifirla;
window.satirKartFiltreyeUygunMu = uiTable.satirKartFiltreyeUygunMu;
window.istatistikKutulariniRenklendir = uiTable.istatistikKutulariniRenklendir;
window.oranRenkSinifiBul = uiTable.oranRenkSinifiBul;
window.temizle = () => {
  uiTable.temizle();
  bulletin.mackolikBultenSecimleriniTemizle();
};
window.eslesenMaclariTemizle = uiTable.eslesenMaclariTemizle;
window.indirCSV = uiTable.indirCSV;
window.analizPaneliniGuncelle = uiDashboard.analizPaneliniGuncelle;
window.hesaplaIstatistik = uiDashboard.hesaplaIstatistik;
window.analizOzetiniTemizle = uiDashboard.analizOzetiniTemizle;
window.exorPerformansRaporunuGuncelle = uiDashboard.exorPerformansRaporunuGuncelle;
window.oranFrekansiniGoster = uiDashboard.oranFrekansiniGoster;
window.drawBars = uiDashboard.drawBars;
window.veriKapsaminiGoster = uiDashboard.veriKapsaminiGoster;
window.exorAnalizGecmisiniOku = uiHistory.exorAnalizGecmisiniOku;
window.exorAnalizGecmisiniDiskeYaz = uiHistory.exorAnalizGecmisiniDiskeYaz;
window.exorAnalizGecmisiSil = uiHistory.exorAnalizGecmisiSil;
window.exorAnalizDurumunuTopla = uiHistory.exorAnalizDurumunuTopla;
window.exorAnalizGecmisiniDiskeYaz = uiHistory.exorAnalizGecmisiniDiskeYaz;
window.exorAnalizGecmisiniCiz = uiHistory.exorAnalizGecmisiniCiz;
window.exorAnalizTopluGecmisineEkle = uiHistory.exorAnalizTopluGecmisineEkle;
window.exorAnalizGecmisineEkle = uiHistory.exorAnalizGecmisineEkle;
window.exorAnalizGecmisiniTekrarla = uiHistory.exorAnalizGecmisiniTekrarla;
window.exorAnalizGecmisiSil = uiHistory.exorAnalizGecmisiSil;
window.exorAnalizGecmisiniTemizle = uiHistory.exorAnalizGecmisiniTemizle;
window.exorAnalizDurumunuTopla = uiHistory.exorAnalizDurumunuTopla;
Object.defineProperties(window,{EXOR_ANALIZ_GECMISI_KEY:{configurable:true,value:uiHistory.EXOR_ANALIZ_GECMISI_KEY},EXOR_ANALIZ_GECMISI_CACHE:{configurable:true,get:()=>uiHistory.EXOR_ANALIZ_GECMISI_CACHE,set:value=>{uiHistory.EXOR_ANALIZ_GECMISI_CACHE=value;}}});
window.temaDegistir = uiTheme.temaDegistir;
window.temaUygula = uiTheme.temaUygula;
let initialThemePreference="light";
try { initialThemePreference=localStorage.getItem("exor-theme") || localStorage.getItem("oranEsle?tiriciTema") || "light"; } catch (_) {}
uiTheme.temaUygula(initialThemePreference === "dark");

// Faz 7: e?le?tirme mod?l? i?in klasik onclick k?pr?s?.
window.eslestir = eslestir;
window.exorAIModelState = mlModel.getMLModelState;

const resultTableSwipeTarget = document.querySelector("#sonucTablosu")?.closest(".table-wrap");
if (resultTableSwipeTarget) enableSwipe(
  resultTableSwipeTarget,
  () => { const total = Math.ceil((window.GORUNEN_ESLESENLER?.length || 0) / (window.SAYFA_BASI || 25)) || 1; if (window.GUNCEL_SAYFA < total) uiTable.sayfaDegistir(1); },
  () => { if (window.GUNCEL_SAYFA > 1) uiTable.sayfaDegistir(-1); }
);
initForwardValidationPanel(document.getElementById("ovForwardTest"));
initBacktestPanel();
initModelLaboratoryPanel(document.getElementById("modelLaboratoryPanel"), {
  loadRows: () => csvLoader.csvYukle(),
  getRows: () => csvLoader.CSV_ROWS
});
initArchiveTools();
// Diğer EXOR modülleri için ortak veri/index yüklemesi sürer; eski arşiv tablosu oluşturulmaz.
void csvLoader.csvYukle().catch(error => console.error("[EXOR] Veri yüklemesi başarısız:", error));

const dashboardSectionMap = [
  ["arsivTablosu", "Tüm Arşiv"],
  ["bulten", "Bülten"],
  ["filtrePaneli", "Filtreler"],
  ["macSonuclari", "Analiz"],
  ["backtestPanel", "Backtesting"],
  ["forwardValidationPanel", "İleriye Dönük Test"],
  ["exorAnalysisHistory", "Analiz Geçmişi"]
];
if ("IntersectionObserver" in window) {
  const navLinks = [...document.querySelectorAll(".main-nav a[href^='#']")];
  const observer = new IntersectionObserver(entries => {
    const visible = entries
      .filter(entry => entry.isIntersecting)
      .sort((a,b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (!visible) return;
    navLinks.forEach(link => link.classList.toggle("active", link.getAttribute("href") === "#" + visible.target.id));
  }, { rootMargin:"-18% 0px -68% 0px", threshold:[0.05, 0.25, 0.5] });
  dashboardSectionMap.forEach(([id]) => {
    const section = document.getElementById(id);
    if (section) observer.observe(section);
  });
}

const archiveActionsToggle = document.getElementById("archiveActionsToggle");
const archiveActionsMenu = document.getElementById("archiveActionsMenu");
const archiveSectionContent = document.getElementById("archiveSectionContent");
if (archiveSectionContent) archiveSectionContent.hidden = false;

function setArchiveMenuOpen(open) {
  if (!archiveActionsToggle || !archiveActionsMenu) return;
  archiveActionsMenu.hidden = !open;
  archiveActionsToggle.setAttribute("aria-expanded", String(open));
  if (open) archiveActionsMenu.querySelector("[role='menuitem']")?.focus();
}
archiveActionsToggle?.addEventListener("click", () => {
  setArchiveMenuOpen(Boolean(archiveActionsMenu?.hidden));
});
archiveActionsMenu?.addEventListener("click", event => {
  if (event.target.closest("[role='menuitem']")) setArchiveMenuOpen(false);
});
document.addEventListener("click", event => {
  if (!event.target.closest(".archive-actions")) setArchiveMenuOpen(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && archiveActionsMenu && !archiveActionsMenu.hidden) {
    setArchiveMenuOpen(false);
    archiveActionsToggle?.focus();
  }
});

const sqliteBuildButton = document.getElementById("archiveSqliteBuild");
const sqliteStatus = document.getElementById("archiveSqliteStatus");
const sqliteCancelButton = document.getElementById("archiveSqliteCancel");
sqliteCancelButton?.addEventListener("click", () => {
  const requested = cancelArchiveDatabaseCreation();
  if (sqliteStatus) sqliteStatus.textContent = requested
    ? "İptal isteği alındı; işlem güvenli noktada durdurulacak ve önceki arşiv korunacak."
    : "İptal edilecek etkin SQLite hazırlama işlemi yok.";
});
sqliteBuildButton?.addEventListener("click", async () => {
  if (!Array.isArray(csvLoader.CSV_ROWS) || !Array.isArray(csvLoader.CSV_COLS)) { if (sqliteStatus) sqliteStatus.textContent = "Önce arşivi yükleyin."; return; }
  sqliteBuildButton.disabled = true;
  if (sqliteCancelButton) sqliteCancelButton.hidden = false;
  if (sqliteStatus) sqliteStatus.textContent = "SQLite hazırlanıyor: " + csvLoader.CSV_ROWS.length.toLocaleString("tr-TR") + " maç aktarılacak. Bu işlem bellek kullanır.";
  try {
    const meta = await createArchiveDatabase(csvLoader.CSV_ROWS, csvLoader.CSV_COLS, (done,total) => { if (sqliteStatus && (done === total || done % 5000 === 0)) sqliteStatus.textContent = "SQLite aktarımı: " + done.toLocaleString("tr-TR") + " / " + total.toLocaleString("tr-TR"); }, csvLoader.CSV_META, { rowStore: csvLoader.getCSVRowStore() });
    const sampleLeague = csvLoader.CSV_ROWS.find(row => row["Lig/Sezon"]?.trim())?.["Lig/Sezon"] || "";
    const benchmark = compareArchiveQuery(csvLoader.CSV_ROWS, sampleLeague ? { league: sampleLeague } : {});
    if (sqliteStatus) sqliteStatus.textContent = "SQLite hazır · " + meta.rowCount.toLocaleString("tr-TR") + " maç · " + meta.columnCount + " kolon · " + meta.durationMs.toFixed(0) + " ms kurulum. " + (meta.cachePersisted ? "Kalıcı önbelleğe kaydedildi; sonraki açılışta hazır olacak." : "Kalıcı önbellek kaydedilemedi; bu oturumda kullanılacak.") + " Kontrol: CSV " + benchmark.csvCount + " / SQLite " + benchmark.sqliteCount + " (" + (benchmark.equal ? "eşleşiyor" : "FARK VAR") + "). Sorgu süresi: CSV " + benchmark.csvDurationMs.toFixed(2) + " ms / SQLite " + benchmark.sqliteDurationMs.toFixed(2) + " ms.";
  } catch (error) {
    if (sqliteStatus) sqliteStatus.textContent = error?.name === "AbortError"
      ? "SQLite hazırlama işlemi iptal edildi; önceki arşiv korundu."
      : "SQLite oluşturulamadı: " + (error?.message || error);
  } finally {
    if (sqliteCancelButton) sqliteCancelButton.hidden = true;
    sqliteBuildButton.disabled = false;
  }
});
void initRustArchivePanel();
void initExorAnimations();


// Oran Keşfi'ni yeni sekme yerine ana uygulamanın içerik alanında göster.
const oranKesifNavLink = document.getElementById("oranKesifNavLink");
const mainNavLinks = [...document.querySelectorAll(".main-nav a")];
oranKesifNavLink?.addEventListener("click", event => {
  event.preventDefault();
  document.body.classList.add("oran-kesif-active");
  mainNavLinks.forEach(link => link.classList.toggle("active", link === oranKesifNavLink));
  document.getElementById("oranKesifView")?.removeAttribute("hidden");
});
mainNavLinks.filter(link => link !== oranKesifNavLink && link.getAttribute("href")?.startsWith("#"))
  .forEach(link => link.addEventListener("click", () => {
    document.body.classList.remove("oran-kesif-active");
    mainNavLinks.forEach(item => item.classList.toggle("active", item === link));
  }));
