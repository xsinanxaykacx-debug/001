import { showProgress, updateProgress, hideProgress } from "../ui/progress.js";
import { queryCandidates } from "../data/indexes.js";
// Faz 7: analiz e?le?tirme ak??? ve ?neri ?reticisi.
import { CSV_ROWS, CSV_COLS, CSV_META, veriKapsaminiGoster, csvYukle, satirSutunDegeriAl } from "../data/csv-loader.js";
import { gruplar, cols, ORAN_SUTUNLARI, setAktifGruplar } from "./groups.js";
import { kartlariGoster, firoMarketTone } from "../ui/render-cards.js";
import { cizSayfa } from "../ui/render-table.js";
import { analizPaneliniGuncelle, hesaplaIstatistik, oranFrekansiniGoster, eslesenSkorIsiHaritasiniGuncelle } from "../ui/render-dashboard.js";
import { exorAnalizGecmisineEkle } from "../ui/render-history.js";
import { durumMesajiGoster } from "../mackolik/scraper.js";
import { h } from "../core/dom.js";
import { renderBacktest } from "./backtest.js";

export let TUM_ESLESENLER = [];
export let GORUNEN_ESLESENLER = [];
export let SON_ARAMA_ORAN_ESLESTIRMESI = false;
export let AKTIF_KART_FILTRE = "";
export let SIRALAMA_SUTUN = "";
export let SIRALAMA_YON = 1;
export let GUNCEL_SAYFA = 1;
export const SAYFA_BASI = 500;
let SINIR_CACHE_LISTE = null, SINIR_CACHE_BASLIKLAR = "", SINIR_CACHE = {};

Object.defineProperties(window, {
 TUM_ESLESENLER:{configurable:true,get:()=>TUM_ESLESENLER,set:v=>{TUM_ESLESENLER=v;}},
 GORUNEN_ESLESENLER:{configurable:true,get:()=>GORUNEN_ESLESENLER,set:v=>{GORUNEN_ESLESENLER=v;}},
 SON_ARAMA_ORAN_ESLESTIRMESI:{configurable:true,get:()=>SON_ARAMA_ORAN_ESLESTIRMESI,set:v=>{SON_ARAMA_ORAN_ESLESTIRMESI=v;}},
 AKTIF_KART_FILTRE:{configurable:true,get:()=>AKTIF_KART_FILTRE,set:v=>{AKTIF_KART_FILTRE=v;}},
 SIRALAMA_SUTUN:{configurable:true,get:()=>SIRALAMA_SUTUN,set:v=>{SIRALAMA_SUTUN=v;}},
 SIRALAMA_YON:{configurable:true,get:()=>SIRALAMA_YON,set:v=>{SIRALAMA_YON=v;}},
 GUNCEL_SAYFA:{configurable:true,get:()=>GUNCEL_SAYFA,set:v=>{GUNCEL_SAYFA=v;}},
 SAYFA_BASI:{configurable:true,get:()=>SAYFA_BASI}
});

export async function eslestir(matchContext = null) {
  const durum = document.getElementById("durum");
  const tbody = document.querySelector("#sonucTablosu tbody");
  const theadRow = document.getElementById("theadRow");
  const marketCardsEl = document.getElementById("marketAnalysisCards");
  tbody.replaceChildren();
  theadRow.replaceChildren();
  const sayacEl = document.getElementById("sayac");
  if (sayacEl) sayacEl.textContent = "";
  document.getElementById("istatistikler").style.display = "none";
  document.getElementById("genelBakis").style.display = "none";
  document.getElementById("sayfalama").style.display = "none";
  marketCardsEl.replaceChildren();
  marketCardsEl.style.display = "none";
  const recommendationPanel=document.getElementById("matchRecommendations");
  if(recommendationPanel){recommendationPanel.replaceChildren();recommendationPanel.style.display="none";}
  AKTIF_KART_FILTRE = "";
  SIRALAMA_SUTUN = "";
  SIRALAMA_YON = 1;
  document.querySelectorAll(".stat-chip.clickable").forEach(chip => { chip.classList.remove("active"); chip.setAttribute("aria-pressed", "false"); });
  const btnKartTemizle = document.getElementById("btnKartTemizle");
  if (btnKartTemizle) btnKartTemizle.style.display = "none";
  durumMesajiGoster("");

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
  const filterLig = window.EXOR.score.trLower(document.getElementById("filterLig")?.value.trim() || "");
  const filterEvSahibi = window.EXOR.score.trLower(document.getElementById("filterEvSahibi")?.value.trim() || "");
  const filterDeplasman = window.EXOR.score.trLower(document.getElementById("filterDeplasman")?.value.trim() || "");
  const filterIYSKor = window.EXOR.score.skorNormalize(document.getElementById("filterIYSKor")?.value.trim() || "");
  const filterMSSkor = window.EXOR.score.skorNormalize(document.getElementById("filterMSSkor")?.value.trim() || "");
  const filterIYSonuc = document.getElementById("filterIYSonuc")?.value || "";
  const filterMSSonuc = document.getElementById("filterMSSonuc")?.value || "";
  const filter25AU = document.getElementById("filter25AU")?.value || "";
  const filterKG = document.getElementById("filterKG")?.value || "";
  const filterToplamGol = document.getElementById("filterToplamGol")?.value || "";
  const filterIYKorner = window.EXOR.score.skorNormalize(document.getElementById("filterIYKorner")?.value.trim() || "");
  const filterMSKorner = window.EXOR.score.skorNormalize(document.getElementById("filterMSKorner")?.value.trim() || "");
  const filterSariKart = window.EXOR.score.skorNormalize(document.getElementById("filterSariKart")?.value.trim() || "");
  const filterKirmiziKart = window.EXOR.score.skorNormalize(document.getElementById("filterKirmiziKart")?.value.trim() || "");
  const aktifCsvKutular = window.aktifCsvKutulariniAl();

  const anyFilled = Object.values(raw).some(v=>v!=="") || Boolean(dateStart||dateEnd||filterLig||filterEvSahibi||filterDeplasman||filterIYSKor||filterMSSkor||filterIYSonuc||filterMSSonuc||filter25AU||filterKG||filterToplamGol||filterIYKorner||filterMSKorner||filterSariKart||filterKirmiziKart||aktifCsvKutular.length);
  if(!anyFilled) {
    durumMesajiGoster("En az bir oran veya filtre kriteri girin.", "status-msg status-err");
    return;
  }



  const selectedMarketKeys = new Set(Array.from(document.querySelectorAll(".market-fetch-check:checked")).map(el => el.dataset.marketId));
  const checkAllMarkets = selectedMarketKeys.size === 0;
  const targets={};
  const bulkFilterKeys=Array.isArray(window.FIRO_TOPLU_FILTR_KEYS)?new Set(window.FIRO_TOPLU_FILTR_KEYS):null;
  for(const key in raw) {
    const selectedForBulk=!window.FIRO_TOPLU_ANALIZ_AKTIF||!bulkFilterKeys||bulkFilterKeys.has(key);
    const selectedForMarket=checkAllMarkets||selectedMarketKeys.has(key);
    const parsedOdds=raw[key]!==""?parseFloat(raw[key]):NaN;
    targets[key]=selectedForBulk&&selectedForMarket&&Number.isFinite(parsedOdds)?parsedOdds:null;
  }
  const aktifKeys=Object.keys(targets).filter(k=>Number.isFinite(targets[k]));

  showProgress("Maç analizi başlıyor...", 100);
  try {
    durumMesajiGoster("CSV yükleniyor...");
    await csvYukle();
    await updateProgress(20, 100, "Adaylar filtreleniyor...");

    const {oranUygunMu,sayiAl,skorAl,sonucKodu,golAraligi,alanEslesiyorMu,altSinir,ustSinir}=window.EXOR.analysisMatcher;
    const oranFarki=(row,keys)=>window.EXOR.analysisMatcher.oranFarki(row,keys,cols,targets);
    const marjdanArindirilmisOlasiliklar=group=>window.EXOR.analysisMatcher.marjdanArindirilmisOlasiliklar(group,targets);
const dynamicOdds=window.EXOR_MACKOLIK_DYNAMIC_ODDS||{};
const dynamicOddsEntries=Object.entries(dynamicOdds).filter(([header,odd])=>Number.isFinite(Number(String(odd).replace(",",".")))&&odd!=="");
const temelUygunContext={dynamicOddsEntries,dateStart,dateEnd,filterLig,filterEvSahibi,filterDeplasman,filterIYSKor,filterMSSkor,filterIYSonuc,filterMSSonuc,filterIYKorner,filterMSKorner,filterSariKart,filterKirmiziKart,filter25AU,filterKG,filterToplamGol,aktifCsvKutular,satirSutunDegeriAl};
const temelUygun=row=>window.EXOR.analysisMatcher.temelUygun(row,temelUygunContext);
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
    if (!window.__FIRO_INDEX_CORRECTNESS_CHECKED && candidateIndexes) {
      const fullScanStart = performance.now();
      const fullScanCandidates = CSV_ROWS.filter(temelUygun);
      const fullScanDuration = performance.now() - fullScanStart;
      const same = fullScanCandidates.length === indexedCandidates.length && fullScanCandidates.every((row, index) => row === indexedCandidates[index]);
      window.__FIRO_INDEX_CORRECTNESS_CHECKED = true;
      console.info("[FIRO perf] First full-scan vs indexed comparison", { fullScanCount: fullScanCandidates.length, indexedCount: indexedCandidates.length, identical: same, fullScanMs: Number(fullScanDuration.toFixed(2)), indexedMs: Number(indexedDuration.toFixed(2)), speedup: indexedDuration > 0 ? Number((fullScanDuration / indexedDuration).toFixed(2)) : null });
      if (!same) console.error("[FIRO index] Candidate list differs from the legacy scan.");
    }
    const adaylar = indexedCandidates;
    await updateProgress(50, 100, "Market eşleşmeleri taranıyor...");

    const aktifGruplar=setAktifGruplar(targets);
    SON_ARAMA_ORAN_ESLESTIRMESI = aktifGruplar.length > 0;
    const ortakOranAnalizi=()=>window.EXOR.analysisMatcher.ortakOranAnalizi({aktifKeys,targets,adaylar,cols,aktifGruplar,gruplar});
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
      const enriched=found.map(row=>({...row,__oranEslesmesi:true,__tutanSayi:group.aktifKeys.length,__eslesmeTipi:type,__oranFarki:oranFarki(row,group.aktifKeys),__eslesmeEtiketi:group.title+" · "+type}));
      enriched.sort((a,b)=>(a.__oranFarki||0)-(b.__oranFarki||0));
      marketSonuclari.push({...group,rows:enriched,type,matched:enriched.length,tolerance:0,ranges,diagnostics});
      for(const row of enriched){
        const identity=window.EXOR.analysisMatcher.macKimligi(row);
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
      :adaylar.map(row=>({...row}));

    window.kartlariGoster(null,"",{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar});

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
      qGrid.style.gridTemplateColumns="repeat(auto-fit,minmax(220px,1fr))";
      qGrid.style.gap="8px";
      const sampleLevel=n=>n<10?"Çok sınırlı":n<50?"Sınırlı":n<200?"Orta":"Geniş";
      for(const market of marketSonuclari){
        const validRows=market.rows.filter(row=>Boolean(market.getOutcome(row)));
        const missingScore=Math.max(0,market.matched-validRows.length);
        const matchedOdds=market.diagnostics.filter(d=>d.rangeCount>0).length;
        const exactOdds=market.diagnostics.filter(d=>d.exact>0).length;
        const item=document.createElement("div");
        item.style.cssText="padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2);min-width:0";
        const name=document.createElement("div");
        name.style.cssText="font-size:12px;margin-bottom:6px;color:var(--text)";
        name.textContent=market.title;
        const details=document.createElement("div");
        details.style.cssText="font-size:11px;line-height:1.7;color:var(--muted)";
        details.textContent=
          "Eşleşme: "+market.matched.toLocaleString("tr-TR")+" maç · "+
          (market.type==="Tam"?"Birebir":"Yuvarlanan ±0,05")+
          " · Oran kapsamı: "+matchedOdds+"/"+market.aktifKeys.length+
          " (birebir bulunan oran: "+exactOdds+") · Skorlu örneklem: "+
          validRows.length.toLocaleString("tr-TR")+" · Skor eksik: "+
          missingScore.toLocaleString("tr-TR")+" · Örneklem: "+sampleLevel(validRows.length);
        item.append(name,details);
        if(sampleLevel(validRows.length)==="Geniş"&&market.type!=="Tam"){
          const toleranceNote=document.createElement("div");
          toleranceNote.className="market-analysis-note";
          toleranceNote.style.marginTop="7px";
          toleranceNote.textContent="Bu markette çok sayıda maç ±0,05 toleransla eşleşti. Geniş örneklem, ama toleransın etkisi büyük — birebir eşleşme tercih edilir.";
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

    // Toplu analizde yalnızca her seçili oran tek başına ve seçilen oranların tamamı birlikte aranır.
    // Tekli analizde mevcut tüm alt küme/kademeli analiz davranışı korunur.
    const kademeliPanel=document.createElement("section");
    kademeliPanel.id="steppedOddsAnalysis";
    kademeliPanel.className="recommendation-panel";
    const arsivSatirlari=window.EXOR.analysisStepped.setArsivSatirlari(CSV_ROWS);
const grupByKey=window.EXOR.analysisStepped.setGrupByKey(gruplar);
const oranIndeksleri=window.EXOR.analysisStepped.hazirlaOranIndeksleri({aktifKeys,targets,cols,sayiAl,oranUygunMu,altSinir,ustSinir});
const kademeliSonuclar=window.EXOR.analysisStepped.resetKademeliSonuclar();
const steppedContext={aktifKeys,targets,cols,gruplar,grupByKey,oranIndeksleri};
const altKombinasyonlariTara=(start,subset,exactSet,nearSet)=>window.EXOR.analysisStepped.altKombinasyonlariTara(start,subset,exactSet,nearSet,steppedContext);
const MAX_KADEMELI_ORAN=10;
    let kademeliLimitAsildi=false;
    const limitAsilanMarketler=[];
    if(window.FIRO_TOPLU_ANALIZ_AKTIF){
      // Toplu analizde her market kendi içinde taranır.
      // Önce marketteki seçili oranların tamamı, ardından bir eksik, sonra iki eksik... kombinasyonları aranır.
      // MS 1/X/2 veya Alt/Üst aynı marketin seçenekleridir; başka marketlerle kesiştirilmez.
      for(const market of gruplar){
        const marketKeys=aktifKeys.filter(key=>grupByKey.get(key)?.id===market.id);
        if(!marketKeys.length)continue;
        if(marketKeys.length>MAX_KADEMELI_ORAN){kademeliLimitAsildi=true;limitAsilanMarketler.push(market.title+" ("+marketKeys.length+" oran)");continue;}
        const marketSonuclari=[];
        const taraMarketKombinasyonlari=(start,subset,exactSet,nearSet)=>window.EXOR.analysisStepped.taraMarketKombinasyonlari(start,subset,exactSet,nearSet,marketKeys,steppedContext,marketSonuclari);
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
      try{
        const old=JSON.parse(localStorage.getItem(storageKey)||"[]");
        const history=Array.isArray(old)?old:[];
        const existing=history.findIndex(x=>x.signature===signature);
        if(existing>=0)history.splice(existing,1);
        history.unshift(savedRecord);
        localStorage.setItem(storageKey,JSON.stringify(history.slice(0,100)));
      }catch(storageError){console.warn("Kademeli analiz tarayıcıya kaydedilemedi:",storageError);}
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
            window.kartlariGoster(rows,market.labels.join(" + ")+" · "+market.subset.length+"/"+aktifKeys.length,{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar});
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
              window.kartlariGoster(rows,market.labels.join(" + ")+" · "+market.subset.length+"/"+aktifKeys.length,{marketSonuclari,gruplar:window.gruplar,marketCardsEl,marjdanArindirilmisOlasiliklar});
              document.querySelectorAll("#steppedOddsAnalysis .market-analysis-card[data-kdo-selectable='true']").forEach(item=>{
                item.classList.remove("kdo-selected");
                item.setAttribute("aria-pressed","false");
              });
              card.classList.add("kdo-selected");
              card.setAttribute("aria-pressed","true");
              TUM_ESLESENLER=rows;
              GORUNEN_ESLESENLER=[...rows];
              SON_ARAMA_ORAN_ESLESTIRMESI=true;
              AKTIF_KART_FILTRE="";
              SIRALAMA_SUTUN="";
              SIRALAMA_YON=1;
              GUNCEL_SAYFA=1;
              document.querySelectorAll(".stat-chip.clickable").forEach(chip=>{chip.classList.remove("active");chip.setAttribute("aria-pressed","false")});
              const clearButton=document.getElementById("btnKartTemizle");
              if(clearButton)clearButton.style.display="none";
              cizSayfa();
              const sayacEl = document.getElementById("sayac");
  if (sayacEl) sayacEl.textContent = "— " + rows.length.toLocaleString("tr-TR") + " KDO eşleşen maç";
              document.querySelector(".table-wrap")?.scrollIntoView({behavior:"smooth",block:"start"});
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
      try{const history=JSON.parse(localStorage.getItem(storageKey)||"[]");historyInfo.textContent="Bu tarayıcıda saklanan kademeli analiz kaydı: "+(Array.isArray(history)?history.length:0)+" · Aynı oranlarla yeniden analiz edildiğinde son kayıt güncellenir.";}catch(_){historyInfo.textContent="Analiz sonuçları bu tarayıcıda saklanır.";}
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

    await updateProgress(80, 100, "Öneriler oluşturuluyor...");
    const tercihPanel=document.getElementById("matchRecommendations");
    onerileriOlustur({ tercihPanel, aktifGruplar, eslesenler, aktifKeys, kademeliSonuclar, grupByKey, marketSonuclari, targets, adaylar, cols, mackolikTopluOranOku: window.mackolikTopluOranOku, firoMarketTone });

    const aktifBaslikAdlari=aktifCsvKutular.map(k=>k.baslik);
    const temelGoster=CSV_COLS.filter(c=>["Tarih","Saat","Lig/Sezon","Ev Sahibi","Deplasman","İY Skor","Skor"].includes(c)||Object.values(cols).includes(c)||aktifBaslikAdlari.includes(c));
    const goster=SON_ARAMA_ORAN_ESLESTIRMESI?["Eşleşme","Ortalama Oran Farkı",...temelGoster]:temelGoster;
    theadRow.replaceChildren(...goster.map(c => h("th", { onClick: () => window.sutunSirala(c) }, c)));

    if(!eslesenler.length){
      tbody.replaceChildren(h("tr", {}, h("td", { colSpan: goster.length, style: { textAlign: "center", color: "var(--muted)", padding: "28px" } }, "E\u015fle\u015fen ma\u00e7 bulunamad\u0131.")));
      durumMesajiGoster(aktifGruplar.length ? "Girilen marketlerin hiçbirinde eşleşen maç bulunamadı." : "Kriterlere uyan maç yok.", "status-msg status-err");
      TUM_ESLESENLER=[];GORUNEN_ESLESENLER=[];GUNCEL_SAYFA=1;
      eslesenSkorIsiHaritasiniGuncelle([]);
      return;
    }

    eslesenler.sort((a,b)=>(b.__tutanSayi||0)-(a.__tutanSayi||0)||String(a["Tarih"]).localeCompare(String(b["Tarih"])));
    TUM_ESLESENLER=eslesenler;
    eslesenSkorIsiHaritasiniGuncelle(aktifGruplar.length > 1 ? TUM_ESLESENLER : []);
    GORUNEN_ESLESENLER=[...eslesenler];
    GUNCEL_SAYFA=1;
    if(aktifGruplar.length<=1) {
      document.getElementById("genelBakis").style.display="";
      hesaplaIstatistik(TUM_ESLESENLER);
      analizPaneliniGuncelle(TUM_ESLESENLER);
      oranFrekansiniGoster(TUM_ESLESENLER,aktifKeys,cols);
      renderBacktest(document.getElementById("ovBacktest"), TUM_ESLESENLER);
    } else {
      document.getElementById("istatistikler").style.display="none";
      document.getElementById("genelBakis").style.display="none";
      const freq=document.getElementById("oranFrekans");
      if(freq){freq.style.display="none";freq.replaceChildren();}
    }
    cizSayfa();

  if (sayacEl) sayacEl.textContent = "— " + TUM_ESLESENLER.length + " tekil maç" + (aktifGruplar.length ? " · tam market eşleşmelerinin birleşimi" : "");
    const tekilAciklamaEl=document.getElementById("tekilMacAciklama");
    if(tekilAciklamaEl)tekilAciklamaEl.textContent=aktifGruplar.length
      ?TUM_ESLESENLER.length.toLocaleString("tr-TR")+" tekil maç, tüm marketlerin eşleşmelerinin birleşimidir. Aynı tarihsel maç birden fazla markette eşleşebilir. Market bazında toplam eşleşme sayısı daha yüksektir (örn. MS 42 + İY 36 + KG 40 ...)."
      :"Tekil maç sayısı, filtreye uyan farklı tarihsel maçları gösterir.";
    if(aktifGruplar.length){
      const detay=marketSonuclari.map(m=>m.title+" "+m.matched+" maç ("+(m.type==="Tam"?"birebir (tam oran)":"±0,05 tolerans (birebir bulunamadı)")+")").join(" · ");
      durumMesajiGoster("Market bazlı eşleştirme tamamlandı. " + detay + ". " + toplamTam + " tam / " + toplamYuvarlanmis + " yuvarlanmış market eşleşmesi; tabloda tekil maçlar gösteriliyor.", toplamYuvarlanmis ? "status-msg status-warn" : "status-msg status-ok");
    }else{
      durumMesajiGoster("Filtre eşleşmesi tamamlandı. " + TUM_ESLESENLER.length + " maç bulundu.", "status-msg status-ok");
    }
    if (!window.FIRO_TOPLU_ANALIZ_AKTIF) exorAnalizGecmisineEkle();
    await updateProgress(100, 100, "Analiz tamamlandı");
  } catch(e){
    console.error("[FIRO eslestir]", e);
    const errorFrame=String(e.stack||"").split("\n").slice(1,2).join("").trim();
    durumMesajiGoster("Hata: " + e.message + (errorFrame ? " | " + errorFrame : ""), "status-msg status-err");
  } finally {
    hideProgress();
  }
}

export function onerileriOlustur(context) {
 const { tercihPanel, aktifGruplar, eslesenler, aktifKeys, kademeliSonuclar, grupByKey, marketSonuclari, targets, adaylar, cols, mackolikTopluOranOku, firoMarketTone } = context;
      tercihPanel.replaceChildren();
      tercihPanel.style.display="none";
      if(!window.FIRO_TOPLU_ANALIZ_AKTIF&&(!aktifGruplar.length||!eslesenler.length))return;
      const MIN_ORNEKLEM = 30;
      const wilsonAraligi = window.EXOR.stats.wilsonInterval;
      // Bu fonksiyon onerileriOlustur kapsaminda tanımlanır; toplu analizdeki
      // market kombinasyonlarının sıralaması için ayrıca yerel Wilson hesabı gerekir.
      const wilsonAltSiniri = window.EXOR.stats.wilsonLower;
      if(window.FIRO_TOPLU_ANALIZ_AKTIF) {
        const selectedKeys=aktifKeys.filter(key=>!Array.isArray(window.FIRO_TOPLU_FILTR_KEYS)||window.FIRO_TOPLU_FILTR_KEYS.includes(key));
        const bulkCohorts=kademeliSonuclar.filter(cohort=>cohort.subset.every(key=>selectedKeys.includes(key))&&cohort.scope==="market");
        const cohortCandidates=bulkCohorts.map(cohort=>{
          const marketSelectedCount=selectedKeys.filter(key=>grupByKey.get(key)?.id===cohort.marketId).length;
          const allRecommendations=[];
          const sourceMarket=gruplar.find(item=>item.id===cohort.marketId);
          const noVig=sourceMarket?window.EXOR.analysisMatcher.marjdanArindirilmisOlasiliklar(sourceMarket,targets):null;
          for(const market of (cohort.marketStats||[]))for(const outcome of market.outcomes){
            const noVigPercent=noVig instanceof Map&&noVig.has(outcome.outcome)?noVig.get(outcome.outcome):null;
            const percent=outcome.percent;
            allRecommendations.push({market:market.title,choice:outcome.outcome,percent,count:outcome.valid,hits:outcome.hits,noVigPercent,edgePercent:Number.isFinite(noVigPercent)?percent-noVigPercent:null,
              currentOdds:mackolikTopluOranOku(market.title,outcome.outcome),
              method:(cohort.marketTitle||"Market")+" · "+cohort.subset.length+"/"+marketSelectedCount+" oran eşleşmesi · "+cohort.method,
              type:"Market bazlı",matchLevel:cohort.subset.length,selectedCount:marketSelectedCount,cohortMatchCount:cohort.matchCount});
          }
          const best=allRecommendations.reduce((winner,item)=>{
            const score=wilsonAltSiniri(item);
            return !winner||score>wilsonAltSiniri(winner)||
              (score===wilsonAltSiniri(winner)&&item.count>winner.count)?item:winner;
          },null);
          return {scope:"market",marketId:cohort.marketId||"",marketTitle:cohort.marketTitle||"",marketChoice:cohort.marketChoice||"",
            jointEligible:false,matchedCount:cohort.subset.length,selectedCount:marketSelectedCount,matchCount:cohort.matchCount,
            validCount:cohort.validCount,jointHits:cohort.jointHits,jointPercent:cohort.jointPercent,
            subset:cohort.subset.slice(),recommendations:best?[best]:[],allRecommendations};
        });
        // Tüm kombinasyonlar değerlendirilir; sonuç kartında her marketin Wilson'a göre
        // en güçlü tek tercihi gösterilir. Tüm adaylar genel ilk 5 sıralaması için korunur.
        const bestByMarket=new Map();
        for(const candidate of cohortCandidates){
          const id=candidate.marketId;
          let entry=bestByMarket.get(id);
          if(!entry){
            entry={...candidate,allRecommendations:[],_bestWilson:-1};
            bestByMarket.set(id,entry);
          }
          entry.allRecommendations.push(...candidate.allRecommendations);
          const pick=candidate.recommendations[0];
          if(pick){
            const score=wilsonAltSiniri(pick),previous=entry.recommendations[0];
            if(!previous||score>entry._bestWilson||
              (score===entry._bestWilson&&pick.count>previous.count)){
              entry.marketChoice=candidate.marketChoice;
              entry.matchedCount=candidate.matchedCount;
              entry.selectedCount=candidate.selectedCount;
              entry.matchCount=candidate.matchCount;
              entry.validCount=candidate.validCount;
              entry.subset=candidate.subset.slice();
              entry.recommendations=[pick];
              entry._bestWilson=score;
            }
          }
        }
        const cohortGroups=Array.from(bestByMarket.values()).map(({_bestWilson,...group})=>group);
        tercihPanel._bulkOneriGruplari=cohortGroups;
        tercihPanel._bulkOneriler=cohortGroups.flatMap(group=>group.allRecommendations);
        return;
      }
      // Tekli analizde mevcut davranış korunur.
      const oneriler=[];
      const tekilMarketEslestirmeleri=(market,key)=>window.EXOR.analysisRecommendations.tekilMarketEslestirmeleri(market,key,{targets,adaylar,cols});
      const onerileriHavuzaEkle=(market,rows,method,onlyOutcome=null)=>window.EXOR.analysisRecommendations.onerileriHavuzaEkle({...market,noVig:window.EXOR.analysisMatcher.marjdanArindirilmisOlasiliklar(market,targets)},rows,method,onlyOutcome,oneriler);
      for(const market of aktifGruplar){
        const combined=marketSonuclari.find(item=>item.id===market.id);
        if(combined&&combined.rows.length){
          onerileriHavuzaEkle(market,combined.rows,
            combined.type==="Tam"?"Birlikte birebir eşleşme":"Birlikte ±0,05 eşleşme");
          continue;
        }
        // Birlikte eşleşme yoksa marketteki her seçili oran kendi tarihsel havuzunu kullanır.
        for(const key of market.aktifKeys){
          const individual=tekilMarketEslestirmeleri(market,key);
          if(individual.rows.length){
            const selectedOutcome=market.outcomes[market.keys.indexOf(key)];
            if(selectedOutcome!==undefined){
              onerileriHavuzaEkle(market,individual.rows,individual.method,selectedOutcome);
            }
          }
        }
      }

      // Aynı markette birden fazla zıt sonuç önerilmez (ör. MS 1 ve MS X).
      // Tekli eşleşmelerin örneklem havuzları farklı olabileceğinden, market içindeki
      // tercihleri gerçekleşme yüzdesi; eşitlikte örneklem ve isabet sayısıyla karşılaştır.
      const marketinEnGucluTercihi = new Map();
      for (const item of oneriler) {
         item.wilsonLower=wilsonAltSiniri(item);
         item.sampleLimited=item.count<MIN_ORNEKLEM;
         const key = String(item.market || "").trim().toLocaleLowerCase("tr-TR");
         const previous = marketinEnGucluTercihi.get(key);
         if (!previous || item.wilsonLower > previous.wilsonLower ||
             (item.wilsonLower === previous.wilsonLower && item.count > previous.count) ||
             (item.wilsonLower === previous.wilsonLower && item.count === previous.count && item.hits > previous.hits)) marketinEnGucluTercihi.set(key,item);
       }
       oneriler.splice(0, oneriler.length, ...marketinEnGucluTercihi.values());
       oneriler.sort((a,b)=>wilsonAltSiniri(b)-wilsonAltSiniri(a)||b.count-a.count||b.percent-a.percent);
      tercihPanel._bulkOneriler = oneriler.slice();
      const head=document.createElement("div");head.className="recommendation-head";
      const intro=document.createElement("div");
      const title=document.createElement("div");title.className="recommendation-title";title.textContent="Maçın Öne Çıkan Tercihleri";
      const subtitle=document.createElement("div");subtitle.className="recommendation-subtitle";subtitle.textContent="Her markette seçili oranların tamamı önce birlikte eşleştirilir; eşleşme yoksa oranlar tek tek (birebir, ardından ±0,05) aranır. Eşleşme bulunan tüm marketler gösterilir; her markette en yüksek gerçekleşme yüzdesine sahip tercih listelenir. Yüzdeler ilgili marketin kendi tarihsel eşleşme havuzundan hesaplanır.";
      intro.append(title,subtitle);head.appendChild(intro);tercihPanel.appendChild(head);
      if(!oneriler.length){
        const empty=document.createElement("div");empty.className="recommendation-empty";empty.textContent=window.FIRO_TOPLU_ANALIZ_AKTIF?"Eşleşen maç havuzunda geçerli tarihsel sonucu olan tercih bulunamadı.":"Eşleşen maç havuzunda en az "+MIN_ORNEKLEM+" geçerli sonuç içeren tercih bulunamadı.";tercihPanel.appendChild(empty);
      }else{
        const list=document.createElement("div");list.className="recommendation-list";
        for(const [rank,item] of oneriler.entries()){
          const card=document.createElement("article");
          const orneklemDuzeyi=item.count>=300?"Geniş":item.count>=100?"Orta":"Sınırlı";
          card.className="recommendation-item rank-"+(rank+1)+" "+firoMarketTone(item.market);
          if(item.count<MIN_ORNEKLEM)card.classList.add("sample-limited");
          const marketName=document.createElement("div");marketName.className="recommendation-market";marketName.textContent=item.market;
          const choice=document.createElement("div");choice.className="recommendation-choice";choice.textContent=item.choice;
          const percent=document.createElement("div");percent.className="recommendation-percent";percent.textContent="%"+item.percent.toFixed(1).replace(".",",");
          const meta=document.createElement("div");meta.className="recommendation-meta";meta.textContent=item.hits.toLocaleString("tr-TR")+" isabet / "+item.count.toLocaleString("tr-TR")+" geçerli maç · "+item.method;
          const aralik=wilsonAraligi(item.hits,item.count);
          const guven=document.createElement("div");guven.className="recommendation-meta";
          guven.textContent="Örneklem düzeyi: "+orneklemDuzeyi+" · %95 güven aralığı: %"+aralik[0].toFixed(1).replace(".",",")+"–%"+aralik[1].toFixed(1).replace(".",",")+(item.sampleLimited?" · Düşük örneklem: en az "+MIN_ORNEKLEM+" sonuç eşiğinin altında":"");
          const marketEdge=document.createElement("div");marketEdge.className="recommendation-meta";marketEdge.textContent=Number.isFinite(item.noVigPercent)?"Marjsız piyasa: %"+item.noVigPercent.toFixed(1).replace(".",",")+" · Tarihsel fark: "+(item.edgePercent>0?"+":"")+item.edgePercent.toFixed(1).replace(".",",")+" yüzde puan":"Marjsız piyasa karşılaştırması için marketin tüm karşılıklı oranları gerekli.";
          card.append(marketName,choice,percent,meta,guven,marketEdge);list.appendChild(card);
        }
        tercihPanel.appendChild(list);
      }
      const foot=document.createElement("div");foot.className="recommendation-subtitle";foot.style.marginTop="12px";foot.textContent="Sıralama %95 Wilson alt sınırına göre yapılır; ham gerçekleşme yüzdesi de gösterilir. En az "+MIN_ORNEKLEM+" geçerli sonuç eşiği altında kalan tercihler gizlenmez, düşük örneklem olarak işaretlenir. Marjsız piyasa farkı yalnızca marketin tüm karşılıklı oranları mevcutsa hesaplanır. Yüzdeler tarihsel frekanstır, tahmin veya garanti değildir.";
      tercihPanel.appendChild(foot);
      tercihPanel.style.display="block";
}
