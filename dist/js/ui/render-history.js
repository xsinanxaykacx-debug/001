// Faz 6: analiz ge?mi?i state ve i?lemleri.
export const EXOR_ANALIZ_GECMISI_KEY="exor_analiz_gecmisi_v1";
export let EXOR_ANALIZ_GECMISI_CACHE=[];try{const legacyCache=JSON.parse(localStorage.getItem(EXOR_ANALIZ_GECMISI_KEY)||"[]");if(Array.isArray(legacyCache))EXOR_ANALIZ_GECMISI_CACHE=legacyCache;}catch(_){}
const HISTORY_DB_NAME="exor-analysis-history";
const HISTORY_DB_STORE="records";
const HISTORY_DB_KEY="bulk-history";
function openHistoryDb(){
  return new Promise((resolve,reject)=>{
    if(!window.indexedDB){reject(new Error("IndexedDB desteklenmiyor"));return;}
    const request=window.indexedDB.open(HISTORY_DB_NAME,1);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(HISTORY_DB_STORE))request.result.createObjectStore(HISTORY_DB_STORE);};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error("IndexedDB açılamadı"));
  });
}
async function readHistoryFallback(){
  const db=await openHistoryDb();
  return new Promise((resolve,reject)=>{
    const request=db.transaction(HISTORY_DB_STORE,"readonly").objectStore(HISTORY_DB_STORE).get(HISTORY_DB_KEY);
    request.onsuccess=()=>{db.close();resolve(Array.isArray(request.result)?request.result:null);};
    request.onerror=()=>{const error=request.error;db.close();reject(error);};
  });
}
async function writeHistoryFallback(value){
  const db=await openHistoryDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(HISTORY_DB_STORE,"readwrite");
    tx.objectStore(HISTORY_DB_STORE).put(value,HISTORY_DB_KEY);
    tx.oncomplete=()=>{db.close();resolve(true);};
    tx.onerror=()=>{const error=tx.error;db.close();reject(error||new Error("IndexedDB yazma hatası"));};
    tx.onabort=()=>{const error=tx.error;db.close();reject(error||new Error("IndexedDB kaydı iptal edildi"));};
  });
}
async function loadHistoryFallback(){
  if(!window.indexedDB)return;
  try{
    const saved=await readHistoryFallback();
    if(Array.isArray(saved)){
      EXOR_ANALIZ_GECMISI_CACHE=saved;
      exorAnalizGecmisiniCiz();
    }
  }catch(error){console.warn("Analiz geçmişi yedek depodan okunamadı:",error);}
}

export function exorAnalizGecmisiniOku(){return EXOR_ANALIZ_GECMISI_CACHE;}
if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("exor-storage-ready",async()=>{try{const disk=await EXORStorage.readJSON("KAYITLAR/ANALIZLER/gecmis.json",null);if(Array.isArray(disk))EXOR_ANALIZ_GECMISI_CACHE=disk;else{try{const legacy=JSON.parse(localStorage.getItem(EXOR_ANALIZ_GECMISI_KEY)||"[]");if(Array.isArray(legacy)&&legacy.length){EXOR_ANALIZ_GECMISI_CACHE=legacy;await EXORStorage.writeJSON("KAYITLAR/ANALIZLER/gecmis.json",legacy);}}catch(_){}}exorAnalizGecmisiniCiz();}catch(e){EXORStorage.status("Analiz geçmişi okunamadı: "+e.message,true);}});
export async function exorAnalizGecmisiniDiskeYaz(){
  if(EXORStorage.ready){
    try{
      await EXORStorage.writeJSON("KAYITLAR/ANALIZLER/gecmis.json",EXOR_ANALIZ_GECMISI_CACHE);
      EXORStorage.status("Analiz geçmişi diske kaydedildi.");
      return true;
    }catch(error){console.warn("EXOR klasörüne analiz geçmişi yazılamadı:",error);}
  }
  try{
    await writeHistoryFallback(EXOR_ANALIZ_GECMISI_CACHE);
    EXORStorage.status("Analiz geçmişi tarayıcı IndexedDB alanına kaydedildi.");
    return true;
  }catch(indexedDbError){
    try{
      localStorage.setItem(EXOR_ANALIZ_GECMISI_KEY,JSON.stringify(EXOR_ANALIZ_GECMISI_CACHE));
      EXORStorage.status("Analiz geçmişi yerel tarayıcı kaydına yazıldı.");
      return true;
    }catch(storageError){
      EXORStorage.status("Analiz geçmişi kaydedilemedi: "+(storageError?.message||indexedDbError?.message||"Depolama alanı kullanılamıyor"),true);
      return false;
    }
  }
}
export function exorAnalizGecmisiSil(id){EXOR_ANALIZ_GECMISI_CACHE=EXOR_ANALIZ_GECMISI_CACHE.filter(item=>String(item.id)!==String(id));exorAnalizGecmisiniDiskeYaz();exorAnalizGecmisiniCiz();}
export function exorAnalizDurumunuTopla(){const fields={};document.querySelectorAll("input[id],select[id],textarea[id]").forEach(el=>{if(["button","submit","file"].includes(el.type))return;fields[el.id]={value:el.value,checked:el.type==="checkbox"?el.checked:undefined};});return fields;}
export function exorAnalizGecmisiniCiz(){const host=document.getElementById("exorAnalysisHistoryList");if(!host)return;const items=exorAnalizGecmisiniOku();host.replaceChildren();if(!items.length){const e=document.createElement("div");e.className="analysis-empty";e.textContent="Henüz kaydedilmiş analiz yok. Başarılı analizler burada otomatik saklanır.";host.appendChild(e);return;}items.forEach(item=>{const row=document.createElement("div");row.className="exor-history-item";const meta=document.createElement("div");meta.className="exor-history-meta";const name=document.createElement("div");name.className="exor-history-name";name.textContent=item.name||"Oran analizi";const sub=document.createElement("div");sub.className="exor-history-sub";sub.textContent=(item.createdAt?new Date(item.createdAt).toLocaleString("tr-TR"):"Tarih bilinmiyor")+" · "+Number(item.count||0).toLocaleString("tr-TR")+" tekil eşleşme · "+(item.matchType||"Filtre analizi");meta.append(name,sub);const actions=document.createElement("div");actions.className="exor-history-actions";const run=document.createElement("button");run.type="button";run.className="btn-secondary btn-sm";run.textContent="Yeniden Çalıştır";run.addEventListener("click",()=>exorAnalizGecmisiniTekrarla(item.id));const del=document.createElement("button");del.type="button";del.className="btn-secondary btn-sm";del.textContent="Sil";del.addEventListener("click",()=>exorAnalizGecmisiSil(item.id));actions.append(run,del);row.append(meta,actions);host.appendChild(row);});}
export async function exorAnalizTopluGecmisineEkle(matches,summary,topFive){
  const savedMatches=matches.slice(0,25).map(match=>({id:String(match.id||""),home:String(match.home||""),away:String(match.away||""),league:String(match.league||""),date:String(match.date||""),odds:{MS1:match.odds?.MS1||"",MSX:match.odds?.MSX||"",MS2:match.odds?.MS2||"",A25Alt:match.odds?.A25Alt||"",A25Ust:match.odds?.A25Ust||""}}));
  const savedTopFive=(topFive||[]).slice(0,5).map(item=>({matchName:String(item.matchName||""),market:String(item.market||""),choice:String(item.choice||""),percent:Number(item.percent)||0,hits:Number(item.hits)||0,count:Number(item.count)||0,wilson:Number(item.wilson)||0,matchLevel:Number(item.matchLevel)||0,selectedCount:Number(item.selectedCount)||0}));
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  const item={id,name:savedMatches.length+" maçlık toplu analiz",createdAt:new Date().toISOString(),count:savedMatches.length,matchType:"Toplu analiz · "+summary.completed+"/"+savedMatches.length+" maçta eşleşme · "+summary.cohorts+" grup · "+summary.picks+" tercih · İlk 5 sonuç saklandı",fields:exorAnalizDurumunuTopla(),bulkMatches:savedMatches,topFive:savedTopFive,summary:{completed:summary.completed,cohorts:summary.cohorts,picks:summary.picks}};
  const previous=exorAnalizGecmisiniOku().filter(entry=>entry.id!==id);
  EXOR_ANALIZ_GECMISI_CACHE=[item,...previous].slice(0,20);
  const saved=await exorAnalizGecmisiniDiskeYaz();
  if(!saved){
    console.error("EXOR toplu analiz geçmişi hiçbir depolama katmanına yazılamadı.");
    const status=document.getElementById("bulkStatus");
    if(status)status.textContent="Toplu analiz tamamlandı; ancak analiz geçmişi tarayıcı depolamasına yazılamadı.";
  }else{
    const status=document.getElementById("bulkStatus");
    if(status)status.textContent="Toplu analiz tamamlandı · Analiz geçmişi kaydedildi.";
  }
  exorAnalizGecmisiniCiz();
  return saved;
}
export function exorAnalizGecmisineEkle(){const fields=exorAnalizDurumunuTopla();const val=id=>String(fields[id]?.value||"").trim();const name=[val("mackolikEvSahibi")||val("filterEvSahibi"),val("mackolikDeplasman")||val("filterDeplasman")].filter(Boolean).join(" - ")||"Oran analizi";const status=String(document.getElementById("durum")?.textContent||"");const matchType=/yuvarlanmış|yakın eşleşme/i.test(status)?"Tam + yakın eşleşme":/tam market|birebir/i.test(status)?"Birebir / market eşleşmesi":"Filtre eşleşmesi";const item={id:Date.now().toString(36)+Math.random().toString(36).slice(2,7),name,createdAt:new Date().toISOString(),count:Array.isArray(window.TUM_ESLESENLER)?window.TUM_ESLESENLER.length:0,matchType,fields};const items=exorAnalizGecmisiniOku();EXOR_ANALIZ_GECMISI_CACHE=[item,...items].slice(0,20);exorAnalizGecmisiniDiskeYaz();exorAnalizGecmisiniCiz();}
export async function exorAnalizGecmisiniTekrarla(id){const item=exorAnalizGecmisiniOku().find(x=>String(x.id)===String(id));if(!item||!item.fields)return;Object.entries(item.fields).forEach(([id,state])=>{const el=document.getElementById(id);if(!el)return;if(el.type==="checkbox")el.checked=Boolean(state.checked);else if(state.value!==undefined)el.value=state.value;});if(Array.isArray(item.bulkMatches)&&item.bulkMatches.length){const saved=new Map(item.bulkMatches.map(match=>[String(match.id),match]));MACKOLIK_BULTEN_MACLARI=[...MACKOLIK_BULTEN_MACLARI.filter(match=>!saved.has(String(match.id))),...item.bulkMatches];MACKOLIK_SECILI_MACLAR.clear();item.bulkMatches.forEach(match=>MACKOLIK_SECILI_MACLAR.add(String(match.id)));mackolikBultenFiltreleriniKur();mackolikBulteniniGoster();const toolbar=document.getElementById("bulkToolbar");const button=document.getElementById("bulkAnalyzeBtn");if(toolbar)toolbar.style.display="flex";if(button){button.disabled=false;button.textContent="Seçilenleri Toplu Analiz Et ("+item.bulkMatches.length+")";}await mackolikSecilenleriTopluAnalizEt();document.getElementById("bulkRecommendations")?.scrollIntoView({behavior:"smooth",block:"start"});return;}await eslestir();document.getElementById("macSonuclari")?.scrollIntoView({behavior:"smooth",block:"start"});}

export function exorAnalizGecmisiniTemizle(){EXOR_ANALIZ_GECMISI_CACHE=[];exorAnalizGecmisiniDiskeYaz();exorAnalizGecmisiniCiz();}
if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("DOMContentLoaded",exorAnalizGecmisiniCiz);
loadHistoryFallback();
