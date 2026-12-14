import { CSV_ROWS, CSV_COLS, csvYukle, getCSVRowStore } from "./csv-loader.js?v=20261211-12";
import { createArchiveDatabase, getArchiveDatabaseMeta, queryArchivePage, queryArchiveFilteredRows } from "./sqlite.js?v=20261211-44";

const ARCHIVE_AUDIT_COLUMNS = [
  "Maç ID", "Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Skor", "İY Skor",
  "Maç Sonucu | 1", "Maç Sonucu | X", "Maç Sonucu | 2",
  "2,5 Alt/Üst | Alt", "2,5 Alt/Üst | Üst",
  "Karşılıklı Gol | Var", "Karşılıklı Gol | Yok",
  "1. Yarı Sonucu | 1", "1. Yarı Sonucu | X", "1. Yarı Sonucu | 2"
];

let ARSIV_FILTRI = {};
let ARSIV_SIRALAMA = "";
let ARSIV_SIRALAMA_YON = 1;
let ARSIV_SAYFA = 1;
// 394 kolonlu arşivde 500 satır aynı anda yaklaşık 197 bin hücre üretip tarayıcıyı kilitliyordu.
// Sayfalama 25 satırla sınırlandırılır; tüm kayıtlar ve kolonlar korunur.
const ARSIV_SAYFA_BOYUTU = 25;
let ARSIV_GORUNEN = [];
let ARSIV_TOPLAM = 0;
let ARSIV_QUERY_SEQ = 0;
let ARSIV_FILTER_TIMER = null;
let ARSIV_ALLOW_PARTIAL_SCORE_FILTER = false;
const ARSIV_FILTER_DEBOUNCE_MS = 350;
const EXOR_ARCHIVE_STATE_KEY = "exor_archive_view_v1";

function arsivDurumunuKaydet(){
  try{localStorage.setItem(EXOR_ARCHIVE_STATE_KEY,JSON.stringify({open:true,filters:ARSIV_FILTRI,sort:ARSIV_SIRALAMA,sortDir:ARSIV_SIRALAMA_YON,page:ARSIV_SAYFA}));}catch(_){}
}

function arsivDurumunuGeriYukle(){
  try{const v=JSON.parse(localStorage.getItem(EXOR_ARCHIVE_STATE_KEY)||"null");if(v&&v.open){ARSIV_FILTRI=v.filters&&typeof v.filters==="object"?v.filters:{};ARSIV_SIRALAMA=String(v.sort||"");ARSIV_SIRALAMA_YON=Number(v.sortDir)||1;ARSIV_SAYFA=Math.max(1,Number(v.page)||1);return true;}}catch(_){}
  return false;
}

async function arsivTablosunuYukle(){
  const btn=document.getElementById("arsivYukleBtn");
  const info=document.getElementById("arsivBilgi");
  const cancelButton=document.getElementById("archiveSqliteCancel");
  if(btn){btn.disabled=true;btn.textContent="Arşiv yükleniyor…";}
  try{
    arsivDurumunuGeriYukle();
    arsivDurumunuKaydet();
    await csvYukle();
    if(!getArchiveDatabaseMeta()){
      if(info)info.textContent="SQLite hazırlanıyor · "+CSV_ROWS.length.toLocaleString("tr-TR")+" maç.";
      if(cancelButton)cancelButton.hidden=false;
      await createArchiveDatabase(CSV_ROWS,CSV_COLS,(done,total)=>{
        if(info&&(done===total||done%5000===0))info.textContent="SQLite hazırlanıyor · "+done.toLocaleString("tr-TR")+" / "+total.toLocaleString("tr-TR");
      },null,{rowStore:getCSVRowStore()});
    }
    if(typeof window.exorArsivDenetiminiGuncelle==="function") window.exorArsivDenetiminiGuncelle();
    arsivFiltreSatiriniKur();
    arsivFiltreleVeCiz();
  }catch(e){
    if(info)info.textContent=e?.name==="AbortError"?"SQLite hazırlama işlemi iptal edildi; önceki veritabanı korundu.":"Arşiv yüklenemedi: "+(e?.message||e);
  }finally{
    if(cancelButton)cancelButton.hidden=true;
    if(btn){btn.disabled=false;btn.textContent="Arşivi Yenile";}
  }
}

function arsivFiltreSatiriniKur(){
  const area=document.getElementById("arsivTabloAlani");
  if(!area||!Array.isArray(CSV_COLS)||!CSV_ROWS)return;
  const table=document.createElement("table");
  table.id="arsivVeriTablosu";
  const thead=document.createElement("thead");
  const head=document.createElement("tr");
  CSV_COLS.forEach((col,i)=>{
    const th=document.createElement("th");
    th.textContent=col+" ↕";
    th.title="Sıralamak için tıkla";
    th.addEventListener("click",()=>arsivSirala(col));
    head.appendChild(th);
  });
  thead.appendChild(head);
  const filters=document.createElement("tr");
  filters.className="archive-filter-row";
  CSV_COLS.forEach(col=>{
    const th=document.createElement("th");
    const input=document.createElement("input");
    input.type="search";input.className="archive-filter";
    input.placeholder="Filtrele…";input.setAttribute("aria-label",col+" filtresi");
    input.dataset.column=col;
    input.value=ARSIV_FILTRI[col]||"";
    input.addEventListener("input",()=>{
      ARSIV_FILTRI[col]=input.value;
      ARSIV_SAYFA=1;
      ARSIV_ALLOW_PARTIAL_SCORE_FILTER=false;
      arsivDurumunuKaydet();
      clearTimeout(ARSIV_FILTER_TIMER);
      const scoreFilter = col === "Skor" || col === "İY Skor";
      const scoreValue = String(input.value || "").trim();
      if (scoreFilter && scoreValue && !/^[0-9]{1,2} *[-:] *[0-9]{1,2}$/.test(scoreValue)) {
        const info=document.getElementById("arsivBilgi");
        if(info)info.textContent="Tam skor filtresi için 2-1 biçiminde yaz. Kısmi skor araması için Enter tuşuna bas.";
        return;
      }
      ARSIV_FILTER_TIMER=setTimeout(arsivFiltreleVeCiz,ARSIV_FILTER_DEBOUNCE_MS);
    });
    input.addEventListener("keydown",event=>{
      if(event.key!=="Enter"||(col!=="Skor"&&col!=="İY Skor"))return;
      const scoreValue=String(input.value||"").trim();
      if(!scoreValue||/^[0-9]{1,2} *[-:] *[0-9]{1,2}$/.test(scoreValue))return;
      ARSIV_ALLOW_PARTIAL_SCORE_FILTER=true;
      clearTimeout(ARSIV_FILTER_TIMER);
      ARSIV_FILTER_TIMER=setTimeout(arsivFiltreleVeCiz,0);
    });
    th.appendChild(input);filters.appendChild(th);
  });
  thead.appendChild(filters);
  const tbody=document.createElement("tbody");
  table.append(thead,tbody);
  area.replaceChildren(table);
}

function arsivFiltreleVeCiz(){
  if(!CSV_ROWS||!CSV_COLS||!getArchiveDatabaseMeta())return;
  const hasPartialScoreFilter=["Skor","İY Skor"].some(column=>{
    const value=String(ARSIV_FILTRI[column]||"").trim();
    return value&&!/^[0-9]{1,2} *[-:] *[0-9]{1,2}$/.test(value);
  });
  if(hasPartialScoreFilter&&!ARSIV_ALLOW_PARTIAL_SCORE_FILTER)return;
  ARSIV_ALLOW_PARTIAL_SCORE_FILTER=false;
  const sequence=++ARSIV_QUERY_SEQ;
  const filters={...ARSIV_FILTRI};
  let result;
  try{
    result=queryArchivePage({
      columns:CSV_COLS,
      filters,
      sort:ARSIV_SIRALAMA,
      direction:ARSIV_SIRALAMA_YON<0?"DESC":"ASC",
      page:ARSIV_SAYFA,
      pageSize:ARSIV_SAYFA_BOYUTU
    });
  }catch(error){
    const info=document.getElementById("arsivBilgi");
    if(info)info.textContent="Arşiv sorgusu başarısız: "+(error?.message||error);
    return;
  }
  if(sequence!==ARSIV_QUERY_SEQ)return;
  ARSIV_SAYFA=Math.min(ARSIV_SAYFA,result.pageCount);
  if(ARSIV_SAYFA!==result.page){
    return arsivFiltreleVeCiz();
  }
  ARSIV_GORUNEN=result.rows;
  ARSIV_TOPLAM=result.total;
  if(typeof window.exorArsivDenetiminiGuncelle==="function"){
    const filteredRows = Object.keys(filters).length
      ? queryArchiveFilteredRows(filters, ARCHIVE_AUDIT_COLUMNS)
      : CSV_ROWS;
    window.exorArsivDenetiminiGuncelle(filteredRows);
  }
  const tbody=document.querySelector("#arsivVeriTablosu tbody");
  if(!tbody)return;
  const frag=document.createDocumentFragment();
  result.rows.forEach(row=>{
    const tr=document.createElement("tr");
    CSV_COLS.forEach(col=>{const td=document.createElement("td");td.textContent=row[col]??"";tr.appendChild(td);});
    frag.appendChild(tr);
  });
  tbody.replaceChildren(frag);
  const info=document.getElementById("arsivBilgi");
  if(info)info.textContent=
    "Tüm arşiv: "+CSV_ROWS.length.toLocaleString("tr-TR")+" maç · Filtre sonucu: "+result.total.toLocaleString("tr-TR")+" maç · "+CSV_COLS.length+" kolon · Sayfada "+result.rows.length+" satır";
  const pager=document.getElementById("arsivSayfalama");
  if(pager){
    pager.hidden=result.total<=ARSIV_SAYFA_BOYUTU;
    const pageInfo=document.getElementById("arsivSayfaBilgi");
    if(pageInfo)pageInfo.textContent="Sayfa "+ARSIV_SAYFA+" / "+result.pageCount;
    const buttons=pager.querySelectorAll("button");
    if(buttons[0])buttons[0].disabled=ARSIV_SAYFA===1;
    if(buttons[1])buttons[1].disabled=ARSIV_SAYFA===result.pageCount;
  }
}

function arsivSirala(col){
  if(ARSIV_SIRALAMA===col)ARSIV_SIRALAMA_YON*=-1;
  else{ARSIV_SIRALAMA=col;ARSIV_SIRALAMA_YON=1;}
  arsivDurumunuKaydet();
  arsivFiltreleVeCiz();
}

function arsivSayfaDegistir(dir){ARSIV_SAYFA+=dir;arsivDurumunuKaydet();arsivFiltreleVeCiz();}

async function arsivKayitliOnbellektenAc(){
  try{
    await csvYukle({cacheOnly:true});
    if(!CSV_ROWS||!CSV_COLS)return false;
    arsivDurumunuGeriYukle();
    if(typeof window.exorArsivDenetiminiGuncelle==="function")window.exorArsivDenetiminiGuncelle();
    arsivFiltreSatiriniKur();
    arsivFiltreleVeCiz();
    const btn=document.getElementById("arsivYukleBtn");
    if(btn)btn.textContent="Arşivi Yenile";
    return true;
  }catch(error){
    const status=document.getElementById("archiveSqliteStatus");
    if(status)status.textContent="Kayıtlı SQLite geri yüklenemedi: "+(error?.message||error)+". Arşivi Aç düğmesiyle CSV'den yeniden yükleyebilirsin.";
    console.warn("[EXOR] Açılışta kayıtlı arşiv geri yüklenemedi:",error);
    return false;
  }
}

function arsivFiltreleriniTemizle(){
  ARSIV_FILTRI={};ARSIV_SAYFA=1;arsivDurumunuKaydet();
  document.querySelectorAll("#arsivTablosu .archive-filter").forEach(input=>input.value="");
  if(CSV_ROWS)arsivFiltreleVeCiz();
}

async function arsivCSVIndir(){
  if(!getArchiveDatabaseMeta()||!ARSIV_TOPLAM){alert("Aktarılacak maç yok.");return;}
  const filters={...ARSIV_FILTRI};
  const first=queryArchivePage({columns:CSV_COLS,filters,sort:ARSIV_SIRALAMA,direction:ARSIV_SIRALAMA_YON<0?"DESC":"ASC",page:1,pageSize:200});
  if(!first.rows.length){alert("Aktarılacak maç yok.");return;}
  const esc=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const chunks=["\uFEFF"+CSV_COLS.map(esc).join(";")];
  let rowBuffer=[];
  const flushRows=()=>{if(!rowBuffer.length)return;chunks.push("\n",rowBuffer.join("\n"));rowBuffer=[];};
  const appendRows=pageRows=>{for(const row of pageRows){rowBuffer.push(CSV_COLS.map(col=>esc(row[col])).join(";"));if(rowBuffer.length>=1000)flushRows();}};
  appendRows(first.rows);
  for(let page=2;page<=first.pageCount;page++){
    const part=queryArchivePage({columns:CSV_COLS,filters,sort:ARSIV_SIRALAMA,direction:ARSIV_SIRALAMA_YON<0?"DESC":"ASC",page,pageSize:200});
    appendRows(part.rows);
    if(page%20===0){flushRows();await new Promise(resolve=>setTimeout(resolve,0));}
  }
  flushRows();
  const blob=new Blob(chunks,{type:"text/csv;charset=utf-8;"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download="firo_tarihsel_arsiv_filtrelenmis.csv";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export { arsivTablosunuYukle, arsivFiltreleriniTemizle, arsivCSVIndir, arsivSayfaDegistir, arsivDurumunuKaydet, arsivDurumunuGeriYukle, arsivFiltreSatiriniKur, arsivFiltreleVeCiz, arsivSirala, arsivKayitliOnbellektenAc };
