import { analizPaneliniGuncelle, hesaplaIstatistik, oranFrekansiniGoster, eslesenSkorIsiHaritasiniGuncelle } from "./render-dashboard.js";
import { renderBacktest } from "../analysis/backtest.js";
import { durumMesajiGoster } from "../mackolik/scraper.js";
export function renderSummary(context) {
 const {aktifGruplar,TUM_ESLESENLER,aktifKeys,cols,sayacEl,marketSonuclari,toplamTam,toplamYuvarlanmis}=context;
 eslesenSkorIsiHaritasiniGuncelle(aktifGruplar.length>1?TUM_ESLESENLER:[]);
 if(aktifGruplar.length<=1) {
  document.getElementById("genelBakis").style.display="";
  hesaplaIstatistik(TUM_ESLESENLER);
  analizPaneliniGuncelle(TUM_ESLESENLER);
  oranFrekansiniGoster(TUM_ESLESENLER,aktifKeys,cols);
  renderBacktest(document.getElementById("ovBacktest"),TUM_ESLESENLER);
 } else {
  const statisticsPanel=document.getElementById("istatistikler");if(statisticsPanel)statisticsPanel.hidden=true;
  document.getElementById("genelBakis").style.display="none";
  const freq=document.getElementById("oranFrekans");if(freq){freq.style.display="none";freq.replaceChildren();}
 }
 cizSayfa();
 if(sayacEl)sayacEl.textContent="\u2014 "+TUM_ESLESENLER.length+" tekil ma\u00e7"+(aktifGruplar.length?" \u00b7 tam market e\u015fle\u015fmelerinin birle\u015fimi":"");
 const tekilAciklamaEl=document.getElementById("tekilMacAciklama");
 if(tekilAciklamaEl)tekilAciklamaEl.textContent=aktifGruplar.length
  ?TUM_ESLESENLER.length.toLocaleString("tr-TR")+" tekil ma\u00e7, t\u00fcm marketlerin e\u015fle\u015fmelerinin birle\u015fimidir. Ayn\u0131 tarihsel ma\u00e7 birden fazla markette e\u015fle\u015febilir."
  :"Tekil ma\u00e7 say\u0131s\u0131, filtreye uyan farkl\u0131 tarihsel ma\u00e7lar\u0131 g\u00f6sterir.";
 if(aktifGruplar.length) {
  const detay=marketSonuclari.map(m=>m.title+" "+m.matched+" ma? ("+(m.type==="Tam"?"birebir (tam oran)":"?0,05 tolerans (birebir bulunamad?)")+")").join(" ? ");
  durumMesajiGoster("Market bazl\u0131 e\u015fle\u015ftirme tamamland\u0131. "+detay+". "+toplamTam+" tam / "+toplamYuvarlanmis+" yuvarlanm\u0131\u015f market e\u015fle\u015fmesi; tabloda tekil ma\u00e7lar g\u00f6steriliyor.",toplamYuvarlanmis?"status-msg status-warn":"status-msg status-ok");
 } else durumMesajiGoster("Filtre e\u015fle\u015fmesi tamamland\u0131. "+TUM_ESLESENLER.length+" ma\u00e7 bulundu.","status-msg status-ok");
}
export function renderError(message) { durumMesajiGoster(message,"status-msg status-err"); }
export function renderProgress(action) { if(action==="hide")hideProgress(); }
import { hideProgress } from "./progress.js";
import { cizSayfa } from "./render-table.js";
