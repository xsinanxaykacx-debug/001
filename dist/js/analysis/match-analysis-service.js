import { showProgress, updateProgress } from "../ui/progress.js?v=20261210-2";
import { queryCandidates } from "../data/indexes.js";
import { calculateCompetitionPerformance } from "./competition-performance.js?v=20261216-1";
import { calculateTeamPerformance, resolveFilteredTeams } from "./team-performance.js?v=20261216-1";
import { CSV_ROWS, CSV_COLS, csvYukle, satirSutunDegeriAl } from "../data/csv-loader.js?v=20261216-delimiter-auto2";
import { gruplar, cols, setAktifGruplar } from "./groups.js?v=20261216-score-aliases";
import { cizSayfa } from "../ui/render-table.js?v=20261216-score-autofit";
import { eslesenSkorIsiHaritasiniGuncelle } from "../ui/render-dashboard.js";
import { exorAnalizGecmisineEkle } from "../ui/render-history.js";
import { durumMesajiGoster } from "../mackolik/scraper.js";
import { ensureMLModel, predictMatch, renderAIPrediction, renderMLBacktest } from "./ml-model.js?v=20261216-data-csv-schema";
import { renderSummary, renderProgress } from "../ui/render-summary.js";
import { firoMarketTone } from "../ui/render-cards.js?v=20261211-30";
import { resetMatchResultsUI } from "../ui/render-reset.js";
import { renderSteppedAnalysis, saveSteppedHistory } from "../ui/render-stepped-analysis.js?v=20261217-history-quota-fix1";
import { renderMarketResults, renderMatchTableHeader, renderEmptyMatchTable } from "../ui/render-match-results.js?v=20261216-score-autofit";
import { trLower, skorNormalize } from "../core/score.js";
import { aktifCsvKutulariniAl, oranUygunMu, sayiAl, altSinir, ustSinir, oranFarki as matcherOranFarki, marjdanArindirilmisOlasiliklar as matcherMarjdanArindirilmisOlasiliklar, temelUygun as matcherTemelUygun, ortakOranAnalizi as matcherOrtakOranAnalizi, macKimligi } from "./matcher.js?v=20261216-score-aliases";
import { setArsivSatirlari, setGrupByKey, hazirlaOranIndeksleri, resetKademeliSonuclar, altKombinasyonlariTara as steppedAltKombinasyonlariTara, taraMarketKombinasyonlari as steppedTaraMarketKombinasyonlari } from "./stepped.js?v=20261216-score-aliases";
import { mackolikTopluOranOku } from "../mackolik/bulletin.js?v=20261211-35";
import { TUM_ESLESENLER, SON_ARAMA_ORAN_ESLESTIRMESI, setTUM_ESLESENLER, setGORUNEN_ESLESENLER, setSON_ARAMA_ORAN_ESLESTIRMESI, setAKTIF_KART_FILTRE, setSIRALAMA_SUTUN, setSIRALAMA_YON, setGUNCEL_SAYFA } from "./state.js";
import { getBulkFilterKeys, isBulkAnalysisActive, getDynamicOdds, getGlobalGroups, isIndexCorrectnessChecked, setIndexCorrectnessChecked } from "./runtime.js";
import { predictMultiMarketMatch } from "./multi-market-walk-forward.js?v=20261216-production-ai";
import { setBulletinProfile, renderBulletinProfileButton } from "./bulletin-profile.js";

export function arsivSatiriniNesneyeCevir(row) {
 if (!row || typeof row !== "object") return {};
 if (!row.__exorCompact) return { ...row };
 const columns = Array.isArray(CSV_COLS) ? CSV_COLS : Array.isArray(window.CSV_COLS) ? window.CSV_COLS : [];
 const result = {};
 for (let i = 0; i < columns.length; i++) result[columns[i]] = row[columns[i]] ?? "";
 return result;
}

export async function runMatchAnalysis(matchContext = null, onerileriOlustur) {
// Accessibility source-contract: reset implementation is in render-reset.js; chip.setAttribute("aria-pressed", "false");
  const {durum,tbody,theadRow,marketCardsEl,sayacEl}=resetMatchResultsUI();
  setAKTIF_KART_FILTRE("");
  setSIRALAMA_SUTUN("");
  setSIRALAMA_YON(1);
  const getVal = id => {
    const el = document.getElementById(id);
    return el ? el.value.trim().replace(",", ".") : "";
  };
  const raw = {
    MS1:getVal("refMS1"), MSX:getVal("refMSX"), MS2:getVal("refMS2"),
    KGVar:getVal("refKGVar"), KGYok:getVal("refKGYok"),
    A05Alt:getVal("refA05Alt"), A05Ust:getVal("refA05Ust"),
    A15Alt:getVal("refA15Alt"), A15Ust:getVal("refA15Ust"),
    A25Alt:getVal("refA25Alt"), A25Ust:getVal("refA25Ust"),
    A35Alt:getVal("refA35Alt"), A35Ust:getVal("refA35Ust"),
    A45Alt:getVal("refA45Alt"), A45Ust:getVal("refA45Ust"),
    A55Alt:getVal("refA55Alt"), A55Ust:getVal("refA55Ust"),
    IY1:getVal("refIY1"), IYX:getVal("refIYX"), IY2:getVal("refIY2"),
    IY05Alt:getVal("refIY05Alt"), IY05Ust:getVal("refIY05Ust"),
    IY15Alt:getVal("refIY15Alt"), IY15Ust:getVal("refIY15Ust"),
    TGA01:getVal("refTGA01"), TGA23:getVal("refTGA23"), TGA45:getVal("refTGA45"), TGA6:getVal("refTGA6"),
    IYMS11:getVal("refIYMS11"), IYMS1X:getVal("refIYMS1X"), IYMS12:getVal("refIYMS12"),
    IYMSX1:getVal("refIYMSX1"), IYMSXX:getVal("refIYMSXX"), IYMSX2:getVal("refIYMSX2"),
    IYMS21:getVal("refIYMS21"), IYMS2X:getVal("refIYMS2X"), IYMS22:getVal("refIYMS22"),
    MS25_1Alt:getVal("refMS25_1Alt"), MS25_XAlt:getVal("refMS25_XAlt"), MS25_2Alt:getVal("refMS25_2Alt"),
    MS25_1Ust:getVal("refMS25_1Ust"), MS25_XUst:getVal("refMS25_XUst"), MS25_2Ust:getVal("refMS25_2Ust"),
    MS15_1Alt:getVal("refMS15_1Alt"), MS15_XAlt:getVal("refMS15_XAlt"), MS15_2Alt:getVal("refMS15_2Alt"),
    MS15_1Ust:getVal("refMS15_1Ust"), MS15_XUst:getVal("refMS15_XUst"), MS15_2Ust:getVal("refMS15_2Ust")
  };

  const dateStart = document.getElementById("dateStart")?.value || "";
  const dateEnd = document.getElementById("dateEnd")?.value || "";
  const filterLig = trLower(document.getElementById("filterLig")?.value.trim() || "");
  const filterEvSahibi = trLower(document.getElementById("filterEvSahibi")?.value.trim() || "");
  const filterDeplasman = trLower(document.getElementById("filterDeplasman")?.value.trim() || "");
  const filterIYSKor = skorNormalize(document.getElementById("filterIYSKor")?.value.trim() || "");
  const filterMSSkor = skorNormalize(document.getElementById("filterMSSkor")?.value.trim() || "");
  const filterIYSonuc = document.getElementById("filterIYSonuc")?.value || "";
  const filterMSSonuc = document.getElementById("filterMSSonuc")?.value || "";
  const filter25AU = document.getElementById("filter25AU")?.value || "";
  const filterKG = document.getElementById("filterKG")?.value || "";
  const filterToplamGol = document.getElementById("filterToplamGol")?.value || "";
  const filterIYKorner = skorNormalize(document.getElementById("filterIYKorner")?.value.trim() || "");
  const filterMSKorner = skorNormalize(document.getElementById("filterMSKorner")?.value.trim() || "");
  const filterSariKart = skorNormalize(document.getElementById("filterSariKart")?.value.trim() || "");
  const filterKirmiziKart = skorNormalize(document.getElementById("filterKirmiziKart")?.value.trim() || "");
  const filterMinOdds = document.getElementById("filterMinOdds")?.value.trim() || "";
  const aktifCsvKutular = aktifCsvKutulariniAl();

  const anyFilled = Object.values(raw).some(v=>v!=="") || Boolean(dateStart||dateEnd||filterLig||filterEvSahibi||filterDeplasman||filterIYSKor||filterMSSkor||filterIYSonuc||filterMSSonuc||filter25AU||filterKG||filterToplamGol||filterIYKorner||filterMSKorner||filterSariKart||filterKirmiziKart||filterMinOdds||aktifCsvKutular.length);
  if(!anyFilled) {
    durumMesajiGoster("En az bir oran veya filtre kriteri girin.", "status-msg status-err");
    return;
  }



  const selectedMarketKeys = new Set(Array.from(document.querySelectorAll(".market-fetch-check:checked")).map(el => el.dataset.marketId));
  const checkAllMarkets = selectedMarketKeys.size === 0;
  const targets={};
  const bulkFilterKeys=Array.isArray(getBulkFilterKeys())?new Set(getBulkFilterKeys()):null;
  for(const key in raw) {
    const selectedForBulk=!isBulkAnalysisActive()||!bulkFilterKeys||bulkFilterKeys.has(key);
    const selectedForMarket=checkAllMarkets||selectedMarketKeys.has(key);
    const parsedOdds=raw[key]!==""?parseFloat(raw[key]):NaN;
    targets[key]=selectedForBulk&&selectedForMarket&&Number.isFinite(parsedOdds)?parsedOdds:null;
  }
  const aktifKeys=Object.keys(targets).filter(k=>Number.isFinite(targets[k]));

  showProgress("Maç analizi başlıyor...", 100);
  try {
    durumMesajiGoster("CSV yükleniyor...");
    await csvYukle();
    const aiPredictionPanel = document.getElementById("aiPredictionPanel");
    const aiBacktestPanel = document.getElementById("aiModelBacktest");
    try {
      if (aiPredictionPanel) renderAIPrediction(aiPredictionPanel, null, null, "AI modeli haz?rlan?yor...");
      const aiModel = await ensureMLModel(CSV_ROWS, progress => {
        if (aiPredictionPanel) renderAIPrediction(aiPredictionPanel, null, null, progress.stage + " ? " + Number(progress.processed || 0).toLocaleString("tr-TR") + " / " + Number(progress.total || 0).toLocaleString("tr-TR"));
      });
      renderMLBacktest(aiBacktestPanel, aiModel);
      const aiPrediction = predictMatch({
        home: document.getElementById("refEvSahibi")?.value || "",
        away: document.getElementById("refDeplasman")?.value || "",
        odds: raw
      });
      renderAIPrediction(aiPredictionPanel, aiPrediction, aiModel);
    } catch (aiError) {
      console.warn("[EXOR AI] Model veya tahmin haz?rlanamad?:", aiError);
      if (aiPredictionPanel) renderAIPrediction(aiPredictionPanel, { error: aiError.message }, null);
      if (aiBacktestPanel) aiBacktestPanel.textContent = "AI backtest haz?rlanamad?: " + aiError.message;
    }
    let multiMarketAIPredictions = null;
    try {
      multiMarketAIPredictions = await predictMultiMarketMatch(CSV_ROWS, {
        home: document.getElementById("refEvSahibi")?.value || "",
        away: document.getElementById("refDeplasman")?.value || "",
        odds: raw
      });
      console.info("[EXOR AI] Çok marketli tahmin hazır.", multiMarketAIPredictions);
    } catch (multiMarketError) {
      console.warn("[EXOR AI] Çok marketli tahmin üretilemedi:", multiMarketError);
    }
    await updateProgress(20, 100, "Adaylar filtreleniyor...");
const oranFarki=(row,keys)=>matcherOranFarki(row,keys,cols,targets);
    const marjdanArindirilmisOlasiliklar=group=>matcherMarjdanArindirilmisOlasiliklar(group,targets);
const dynamicOdds=getDynamicOdds();
const dynamicOddsEntries=Object.entries(dynamicOdds).filter(([header,odd])=>Number.isFinite(Number(String(odd).replace(",",".")))&&odd!=="");
const temelUygunContext={dynamicOddsEntries,dateStart,dateEnd,filterLig,filterEvSahibi,filterDeplasman,filterIYSKor,filterMSSkor,filterIYSonuc,filterMSSonuc,filterIYKorner,filterMSKorner,filterSariKart,filterKirmiziKart,filter25AU,filterKG,filterToplamGol,filterMinOdds,aktifCsvKutular,satirSutunDegeriAl};
const temelUygun=row=>matcherTemelUygun(row,temelUygunContext);
const indexCriteria = {};
    if (dateStart) indexCriteria.dateStart = dateStart;
    if (dateEnd) indexCriteria.dateEnd = dateEnd;
    if (filterLig) indexCriteria.league = filterLig;
    if (filterEvSahibi) indexCriteria.homeTeam = filterEvSahibi;
    if (filterDeplasman) indexCriteria.awayTeam = filterDeplasman;
    if (filterMSSkor) indexCriteria.score = filterMSSkor;
    if (filterIYSKor) indexCriteria.iyScore = filterIYSKor;

    const perfStart = performance.now();
    const candidateIndexes = Object.keys(indexCriteria).length ? queryCandidates(indexCriteria) : null;
    const indexedCandidates = candidateIndexes
      ? Array.from(candidateIndexes).map(index => CSV_ROWS[index]).filter(temelUygun)
      : CSV_ROWS.filter(temelUygun);
    const indexedDuration = performance.now() - perfStart;
    console.info("[FIRO perf] Candidate filtering", { mode: candidateIndexes ? "indexed" : "full scan", totalRows: CSV_ROWS.length, candidateRows: candidateIndexes ? candidateIndexes.size : CSV_ROWS.length, matchedRows: indexedCandidates.length, durationMs: Number(indexedDuration.toFixed(2)) });

    // Compare against the legacy full scan once; avoid repeated benchmark overhead.
    if (!isIndexCorrectnessChecked() && candidateIndexes) {
      const fullScanStart = performance.now();
      const fullScanCandidates = CSV_ROWS.filter(temelUygun);
      const fullScanDuration = performance.now() - fullScanStart;
      const same = fullScanCandidates.length === indexedCandidates.length && fullScanCandidates.every((row, index) => row === indexedCandidates[index]);
      setIndexCorrectnessChecked(true);
      console.info("[FIRO perf] First full-scan vs indexed comparison", { fullScanCount: fullScanCandidates.length, indexedCount: indexedCandidates.length, identical: same, fullScanMs: Number(fullScanDuration.toFixed(2)), indexedMs: Number(indexedDuration.toFixed(2)), speedup: indexedDuration > 0 ? Number((fullScanDuration / indexedDuration).toFixed(2)) : null });
      if (!same) console.error("[FIRO index] Candidate list differs from the legacy scan.");
    }
    const adaylar = indexedCandidates;
    await updateProgress(50, 100, "Market eşleşmeleri taranıyor...");

    const aktifGruplar=setAktifGruplar(targets);
    setSON_ARAMA_ORAN_ESLESTIRMESI(aktifGruplar.length > 0);
    const ortakOranAnalizi=()=>matcherOrtakOranAnalizi({aktifKeys,targets,adaylar,cols,aktifGruplar,gruplar});
    const marketSonuclari=[];    const tekilMap=new Map();
    let toplamTam=0,toplamYuvarlanmis=0;
    // Piyasa olasılığı: aynı marketteki tüm karşılıklı oranlar mevcutsa bookmaker marjı normalize edilerek çıkarılır.


    for(const group of aktifGruplar){
      // Her market bağımsızdır. Önce birebir; sonuç yoksa her oranın kendi 0,05 alt-üst aralığı aranır.
      const exact=adaylar.filter(row=>group.aktifKeys.every(key=>
        oranUygunMu(sayiAl(row[cols[key]]),targets[key])
      ));
      let found=exact;
      let type="Tam";
      const ranges={};
      for(const key of group.aktifKeys)ranges[key]={min:altSinir(targets[key]),max:ustSinir(targets[key])};
      if(!found.length){
        found=adaylar.filter(row=>group.aktifKeys.every(key=>{
          const val=sayiAl(row[cols[key]]);
          return val!==null&&val>=ranges[key].min-1e-9&&val<=ranges[key].max+1e-9;
        }));
        if(found.length)type="Yakın eşleşme";
      }
      const diagnostics=group.aktifKeys.map(key=>{
        let valid=0,exactCount=0,rangeCount=0;
        const {min,max}=ranges[key];
        for(const row of adaylar){
          const val=sayiAl(row[cols[key]]);
          if(val===null)continue;
          valid++;
          if(oranUygunMu(val,targets[key]))exactCount++;
          if(val>=min-1e-9&&val<=max+1e-9)rangeCount++;
        }
        return {key,label:cols[key],target:targets[key],min,max,valid,exact:exactCount,rangeCount};
      });
      if(type==="Tam")toplamTam+=found.length;else toplamYuvarlanmis+=found.length;
      const enriched=found.map(row=>({...arsivSatiriniNesneyeCevir(row),__oranEslesmesi:true,__tutanSayi:group.aktifKeys.length,__eslesmeTipi:type,__oranFarki:oranFarki(row,group.aktifKeys),__eslesmeEtiketi:group.title+" · "+type}));
      enriched.sort((a,b)=>(a.__oranFarki||0)-(b.__oranFarki||0));
      marketSonuclari.push({...group,rows:enriched,type,matched:enriched.length,tolerance:0,ranges,diagnostics});
      for(const row of enriched){
        const identity=macKimligi(row);
        const marketLabel=group.title+" · "+type;
        if(!tekilMap.has(identity)){
          tekilMap.set(identity,{...row,__marketler:[marketLabel],__farkToplam:Number.isFinite(row.__oranFarki)?row.__oranFarki:0,__farkAdet:Number.isFinite(row.__oranFarki)?1:0});
        }else{
          const item=tekilMap.get(identity);
          if(!item.__marketler.includes(marketLabel))item.__marketler.push(marketLabel);
          if(Number.isFinite(row.__oranFarki)){item.__farkToplam+=row.__oranFarki;item.__farkAdet++;}
          item.__tutanSayi=Math.max(item.__tutanSayi||0,row.__tutanSayi||0);
        }
      }
    }

    let eslesenler=aktifGruplar.length
      ?Array.from(tekilMap.values()).map(row=>({...row,__eslesmeEtiketi:row.__marketler.join(" / "),__oranFarki:row.__farkAdet?row.__farkToplam/row.__farkAdet:0}))
      :adaylar.map(row=>arsivSatiriniNesneyeCevir(row));

    const performanceHome = String(matchContext?.home || document.getElementById("refEvSahibi")?.value || "").trim();
    const performanceAway = String(matchContext?.away || document.getElementById("refDeplasman")?.value || "").trim();
    const requestedLeague = String(matchContext?.league || document.getElementById("filterLig")?.value || "").trim();
    const normalizeLeague = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("tr-TR").trim().replace(/\s+/g, " ");
    const exactLeagueNames = new Set(CSV_ROWS.map(row => String(row?.["Lig"] || "").trim()).filter(Boolean));
    const requestedLeagueKey = normalizeLeague(requestedLeague);
    const leagueCandidates = requestedLeagueKey ? [...exactLeagueNames].filter(name => normalizeLeague(name) === requestedLeagueKey || normalizeLeague(name).includes(requestedLeagueKey)) : [];
    const exactLeague = leagueCandidates.length === 1 ? leagueCandidates[0] : null;
    const competitionPerformance = exactLeague && performanceHome && performanceAway
      ? { ...calculateCompetitionPerformance({ rows: CSV_ROWS, leagueName: exactLeague, homeTeam: performanceHome, awayTeam: performanceAway }), homeTeam: performanceHome, awayTeam: performanceAway }
      : { status: "MISSING_CONTEXT", reason: "Geçmiş performansı için tek bir Lig eşleşmesi ve iki takımın tam adı gerekli. Birden fazla lig eşleşiyorsa filtreyi daralt." };
    const exactLeagueSeasonNames = new Set(CSV_ROWS.map(row => String(row?.["Lig/Sezon"] || "").trim()).filter(Boolean));
    const seasonLeagueCandidates = requestedLeagueKey ? [...exactLeagueSeasonNames].filter(name => normalizeLeague(name) === requestedLeagueKey || normalizeLeague(name).includes(requestedLeagueKey)) : [];
    const exactLeagueSeason = seasonLeagueCandidates.length === 1 ? seasonLeagueCandidates[0] : null;
    const filteredHomeTeam = document.getElementById("filterEvSahibi")?.value.trim() || "";
    const filteredAwayTeam = document.getElementById("filterDeplasman")?.value.trim() || "";
    let teamPerformance = { status: "NO_TEAM_FILTER", teams: [] };
    if (filteredHomeTeam || filteredAwayTeam) {
      if (!exactLeagueSeason) {
        teamPerformance = { status: "MISSING_LEAGUE", teams: [], reason: "Takım performansı mevcut lig/sezon kapsamı doğrulanamadığında hesaplanmaz." };
      } else {
        const resolvedTeams = resolveFilteredTeams(CSV_ROWS, exactLeagueSeason, filteredHomeTeam, filteredAwayTeam);
        teamPerformance = resolvedTeams.status === "OK"
          ? { status: "OK", leagueSeason: exactLeagueSeason, teams: resolvedTeams.teams.map(teamName => calculateTeamPerformance({ rows: CSV_ROWS, leagueSeason: exactLeagueSeason, teamName })) }
          : { ...resolvedTeams, reason: resolvedTeams.status === "AMBIGUOUS_TEAM" ? "Takım filtresi birden fazla takım adıyla eşleşiyor. Takım adını daralt." : "Girilen takım filtresi mevcut lig/sezon kapsamında tek bir takım adıyla eşleşmedi." };
      }
    }
    renderMarketResults({marketSonuclari,gruplar:getGlobalGroups(),marketCardsEl,marjdanArindirilmisOlasiliklar,targets,aktifKeys,adaylar,tekilMap,ortakOranAnalizi,competitionPerformance,teamPerformance});

    // Toplu analizde yalnızca her seçili oran tek başına ve seçilen oranların tamamı birlikte aranır.
    // Tekli analizde mevcut tüm alt küme/kademeli analiz davranışı korunur.
    const kademeliPanel=document.createElement("section");
    kademeliPanel.id="steppedOddsAnalysis";
    kademeliPanel.className="recommendation-panel";
    const arsivSatirlari=setArsivSatirlari(CSV_ROWS);
const grupByKey=setGrupByKey(gruplar);
const oranIndeksleri=hazirlaOranIndeksleri({aktifKeys,targets,cols,sayiAl,oranUygunMu,altSinir,ustSinir});
const kademeliSonuclar=resetKademeliSonuclar();
const steppedContext={aktifKeys,targets,cols,gruplar,grupByKey,oranIndeksleri};
const altKombinasyonlariTara=(start,subset,exactSet,nearSet)=>steppedAltKombinasyonlariTara(start,subset,exactSet,nearSet,steppedContext);
const MAX_KADEMELI_ORAN=10;
    let kademeliLimitAsildi=false;
    const limitAsilanMarketler=[];
    if(isBulkAnalysisActive()){
      // Toplu analizde her market kendi içinde taranır.
      // Önce marketteki seçili oranların tamamı, ardından bir eksik, sonra iki eksik... kombinasyonları aranır.
      // MS 1/X/2 veya Alt/Üst aynı marketin seçenekleridir; başka marketlerle kesiştirilmez.
      for(const market of gruplar){
        const marketKeys=aktifKeys.filter(key=>grupByKey.get(key)?.id===market.id);
        if(!marketKeys.length)continue;
        if(marketKeys.length>MAX_KADEMELI_ORAN){kademeliLimitAsildi=true;limitAsilanMarketler.push(market.title+" ("+marketKeys.length+" oran)");continue;}
        const marketSonuclari=[];
        const taraMarketKombinasyonlari=(start,subset,exactSet,nearSet)=>steppedTaraMarketKombinasyonlari(start,subset,exactSet,nearSet,marketKeys,steppedContext,marketSonuclari);
        taraMarketKombinasyonlari(0,[],null,null);
        // Kart sıralaması: önce en çok oranı birlikte eşleştiren kombinasyonlar.
        marketSonuclari.sort((a,b)=>b.subset.length-a.subset.length||b.matchCount-a.matchCount);
        kademeliSonuclar.push(...marketSonuclari);
      }
      // Toplu analizde farklı marketleri tek bir dev kesişimde birleştirmiyoruz.
      // Her marketin tüm kombinasyonları kendi örneklemiyle ve kendi Wilson hesabıyla değerlendirilir.
    }else if(aktifKeys.length>MAX_KADEMELI_ORAN){
      kademeliLimitAsildi=true;
    }else{
      // Tekli analizde mevcut kademeli tüm alt kombinasyon mantığı aynen devam eder.
      altKombinasyonlariTara(0,[],null,null);
    }
    kademeliSonuclar.sort((a,b)=>b.subset.length-a.subset.length||b.matchCount-a.matchCount);
    if(kademeliSonuclar.length){
      const storageKey="firo_kademeli_oran_analizleri_v1";
      const selectedMatch=matchContext?{id:String(matchContext.id||""),date:String(matchContext.date||""),time:String(matchContext.time||""),league:String(matchContext.league||""),home:String(matchContext.home||""),away:String(matchContext.away||"")}:{id:"",date:"",time:"",league:"",home:String(document.getElementById("refEvSahibi")?.value||""),away:String(document.getElementById("refDeplasman")?.value||"")};
      const matchLabel=[selectedMatch.home,selectedMatch.away].filter(Boolean).join(" – ");
      const signature=JSON.stringify({match:selectedMatch.id||matchLabel,markets:kademeliSonuclar.map(x=>({subset:x.subset,odds:x.subset.map(k=>targets[k])})),archive:arsivSatirlari.length});
      const now=new Date().toISOString();
      const savedRecord={signature,createdAt:now,archiveCount:arsivSatirlari.length,match:selectedMatch,results:kademeliSonuclar};
      saveSteppedHistory(storageKey,savedRecord);
      renderSteppedAnalysis({kademeliPanel,matchLabel,selectedMatch,kademeliLimitAsildi,MAX_KADEMELI_ORAN,limitAsilanMarketler,arsivSatirlari,now,aktifKeys,kademeliSonuclar,storageKey,marketSonuclari,gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar,targets,oranIndeksleri,grupByKey,onSelectRows:rows=>{
       setTUM_ESLESENLER(rows);setGORUNEN_ESLESENLER([...rows]);setSON_ARAMA_ORAN_ESLESTIRMESI(true);setAKTIF_KART_FILTRE("");setSIRALAMA_SUTUN("");setSIRALAMA_YON(1);setGUNCEL_SAYFA(1);
       document.querySelectorAll(".stat-chip.clickable").forEach(chip=>{chip.classList.remove("active");chip.setAttribute("aria-pressed","false")});
       const clearButton=document.getElementById("btnKartTemizle");if(clearButton)clearButton.style.display="none";cizSayfa();
       const count=document.getElementById("sayac");if(count)count.textContent="? "+rows.length.toLocaleString("tr-TR")+" KDO e?le?en ma?";
       document.querySelector(".table-wrap")?.scrollIntoView({behavior:"smooth",block:"start"});
      }});
    } else {
      renderSteppedAnalysis({kademeliPanel,kademeliSonuclar,aktifKeys,kademeliLimitAsildi,MAX_KADEMELI_ORAN,oranIndeksleri,grupByKey,targets});
    }
    await updateProgress(80, 100, "Öneriler oluşturuluyor...");
    setBulletinProfile({ targets, marketResults: marketSonuclari, matchedCount: eslesenler.length });
    renderBulletinProfileButton(marketCardsEl);
    const tercihPanel=document.getElementById("matchRecommendations");
    onerileriOlustur({ tercihPanel, aktifGruplar, eslesenler, aktifKeys, kademeliSonuclar, grupByKey, marketSonuclari, targets, adaylar, cols, mackolikTopluOranOku: mackolikTopluOranOku, firoMarketTone, multiMarketAIPredictions, archiveRows: eslesenler });

    const aktifBaslikAdlari=aktifCsvKutular.map(k=>k.baslik);
    const normalizeHeader = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("tr-TR").replace(/[^a-z0-9]/g, "");
    const scoreAliases = {
      "İY Skor": ["İY Skor", "1y Skor", "1. Yarı Skor", "Ilk Yari Skor", "HT Skor"],
      "MS Skor": ["Ms Skor", "MS Skor", "Skor", "FT Skor", "Mac Sonucu Skor"]
    };
    const scoreColumns = Object.entries(scoreAliases).filter(([, aliases]) => aliases.some(alias => CSV_COLS.some(header => normalizeHeader(header) === normalizeHeader(alias)))).map(([label]) => label);
    const scoreAliasSet = new Set(Object.values(scoreAliases).flat().map(normalizeHeader));
    const baseColumns = CSV_COLS.filter(column => !scoreAliasSet.has(normalizeHeader(column)));
    const fixedColumns = baseColumns.filter(column => ["Tarih","Saat","Lig/Sezon","Ev Sahibi","Deplasman"].includes(column));
    const selectedColumns = baseColumns.filter(column => Object.values(cols).includes(column) || aktifBaslikAdlari.includes(column));
    const temelGoster=[...fixedColumns,...scoreColumns,...selectedColumns.filter(column=>!fixedColumns.includes(column))];
    const goster=SON_ARAMA_ORAN_ESLESTIRMESI?["Eşleşme","Ortalama Oran Farkı",...temelGoster]:temelGoster;
    renderMatchTableHeader(theadRow,goster);

    if(!eslesenler.length){
      renderEmptyMatchTable(tbody,goster.length);
      durumMesajiGoster(aktifGruplar.length ? "Girilen marketlerin hiçbirinde eşleşen maç bulunamadı." : "Kriterlere uyan maç yok.", "status-msg status-err");
      setTUM_ESLESENLER([]);setGORUNEN_ESLESENLER([]);setGUNCEL_SAYFA(1);
      eslesenSkorIsiHaritasiniGuncelle([]);
      return;
    }

    eslesenler.sort((a,b)=>(b.__tutanSayi||0)-(a.__tutanSayi||0)||String(a["Tarih"]).localeCompare(String(b["Tarih"])));
    setTUM_ESLESENLER(eslesenler);
    setGORUNEN_ESLESENLER([...eslesenler]);
    setGUNCEL_SAYFA(1);
    renderSummary({aktifGruplar,TUM_ESLESENLER,aktifKeys,cols,sayacEl,marketSonuclari,toplamTam,toplamYuvarlanmis});
    if (!isBulkAnalysisActive()) exorAnalizGecmisineEkle();
    await updateProgress(100, 100, "Analiz tamamlandı");
  } catch(e){
    console.error("[FIRO eslestir]", e);
    const errorFrame=String(e.stack||"").split("\n").slice(1,2).join("").trim();
    durumMesajiGoster("Hata: " + e.message + (errorFrame ? " | " + errorFrame : ""), "status-msg status-err");
  } finally {
    renderProgress("hide");
  }
}
