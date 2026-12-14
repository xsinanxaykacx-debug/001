import { CSV_KUTU_MAP } from "./matrix.js";

const KAYITLI_FILTR_KEY = "exor_kayitli_analiz_filtreleri_v1";
let AKTIF_KAYITLI_FILTR = "";

function kayitliFiltreleriOku() {
  try {
    const value = JSON.parse(localStorage.getItem(KAYITLI_FILTR_KEY) || "[]");
    return Array.isArray(value) ? value.filter(item => item && item.id && item.name) : [];
  } catch (error) { return []; }
}

function kayitliFiltreyiBul(id) {
  return kayitliFiltreleriOku().find(item => String(item.id) === String(id)) || null;
}

function kayitliFiltreDurumunuTopla() {
  const ids = [
    "dateStart","dateEnd","filterLig","filterEvSahibi","filterDeplasman",
    "filterIYSKor","filterIYSonuc","filterMSSkor","filterMSSonuc","filter25AU",
    "filterKG","filterToplamGol","filterMinOdds","filterIYKorner","filterMSKorner","filterSariKart","filterKirmiziKart"
  ];
  const fields = {};
  ids.forEach(id => { const el=document.getElementById(id); if(el) fields[id]=el.value; });
  const csvFields = {};
  for (const [inputId,label] of CSV_KUTU_MAP.entries()) {
    const el=document.getElementById(inputId);
    if(el && el.value.trim()) csvFields[label]=el.value;
  }
  const refChecks = Array.from(document.querySelectorAll(".ref-check:checked")).map(el=>el.id);
  return { fields, csvFields, refChecks };
}

function kayitliFiltreListesiniGuncelle(selectId = "") {
  const select=document.getElementById("savedFilterSelect");
  if(!select) return;
  const items=kayitliFiltreleriOku();
  select.replaceChildren();
  const empty=document.createElement("option");
  empty.value=""; empty.textContent="Kayıtlı filtre seç";
  select.appendChild(empty);
  items.forEach(item=>{
    const option=document.createElement("option");
    option.value=String(item.id); option.textContent=item.name;
    select.appendChild(option);
  });
  select.value=selectId || AKTIF_KAYITLI_FILTR || "";
}

function kayitliFiltreKaydet() {
  const name=document.getElementById("savedFilterName")?.value.trim();
  const status=document.getElementById("savedFilterStatus");
  if(!name) { if(status) status.textContent="Önce filtreye bir isim ver."; return; }
  const items=kayitliFiltreleriOku();
  const selectedId=document.getElementById("savedFilterSelect")?.value || "";
  const existing=selectedId ? items.find(item=>String(item.id)===selectedId) : null;
  const id=existing ? existing.id : String(Date.now());
  const preset={id,name,updatedAt:new Date().toISOString(),...kayitliFiltreDurumunuTopla()};
  const index=items.findIndex(item=>String(item.id)===String(id));
  if(index>=0) items[index]=preset; else items.push(preset);
  try {
    localStorage.setItem(KAYITLI_FILTR_KEY,JSON.stringify(items));
    AKTIF_KAYITLI_FILTR=id;
    kayitliFiltreListesiniGuncelle(id);
    if(status) status.textContent="“"+name+"” kaydedildi. Tekli ve çoklu analizde kullanılacak.";
  } catch(error) {
    if(status) status.textContent="Filtre kaydedilemedi: tarayıcı depolama alanı kullanılamıyor.";
  }
}

function kayitliFiltreUygula(id = "") {
  const select=document.getElementById("savedFilterSelect");
  const selectedId=id || select?.value || "";
  const preset=kayitliFiltreyiBul(selectedId);
  const status=document.getElementById("savedFilterStatus");
  if(!preset) { if(status) status.textContent="Uygulanacak kayıtlı filtre seç."; return; }
  Object.entries(preset.fields || {}).forEach(([key,value])=>{
    const el=document.getElementById(key); if(el) el.value=value ?? "";
  });
  const csvByLabel=new Map(Object.entries(preset.csvFields || {}));
  for(const [inputId,label] of CSV_KUTU_MAP.entries()) {
    const el=document.getElementById(inputId);
    if(el) el.value=csvByLabel.get(label) || "";
  }
  const selected=new Set(Array.isArray(preset.refChecks)?preset.refChecks:[]);
  document.querySelectorAll(".ref-check").forEach(box=>{box.checked=selected.has(box.id);});
  AKTIF_KAYITLI_FILTR=String(preset.id);
  try { localStorage.setItem("exor_aktif_analiz_filtre_v1",AKTIF_KAYITLI_FILTR); } catch(error) {}
  kayitliFiltreListesiniGuncelle(AKTIF_KAYITLI_FILTR);
  if(status) status.textContent="Aktif filtre: "+preset.name+" · Tekli ve çoklu analizde uygulanacak.";
}

function kayitliFiltreSil() {
  const select=document.getElementById("savedFilterSelect");
  const id=select?.value || "";
  const status=document.getElementById("savedFilterStatus");
  if(!id) { if(status) status.textContent="Silinecek kayıtlı filtreyi seç."; return; }
  const items=kayitliFiltreleriOku().filter(item=>String(item.id)!==String(id));
  try {
    localStorage.setItem(KAYITLI_FILTR_KEY,JSON.stringify(items));
    if(String(AKTIF_KAYITLI_FILTR)===String(id)) {
      AKTIF_KAYITLI_FILTR="";
      try { localStorage.removeItem("exor_aktif_analiz_filtre_v1"); } catch(error) {}
    }
    kayitliFiltreListesiniGuncelle();
    if(status) status.textContent="Kayıtlı filtre silindi. Formdaki mevcut değerler değiştirilmedi.";
  } catch(error) {
    if(status) status.textContent="Filtre silinemedi.";
  }
}


export { KAYITLI_FILTR_KEY, AKTIF_KAYITLI_FILTR, kayitliFiltreleriOku, kayitliFiltreyiBul, kayitliFiltreDurumunuTopla, kayitliFiltreListesiniGuncelle, kayitliFiltreKaydet, kayitliFiltreUygula, kayitliFiltreSil };

export function setAktifKayitliFiltre(value) { AKTIF_KAYITLI_FILTR = String(value || ""); return AKTIF_KAYITLI_FILTR; }
