import { durumMesajiGoster } from "../mackolik/scraper.js";
export function resetMatchResultsUI() {
 const durum=document.getElementById("durum");
 const tbody=document.querySelector("#sonucTablosu tbody");
 const theadRow=document.getElementById("theadRow");
 const marketCardsEl=document.getElementById("marketAnalysisCards");
 tbody.replaceChildren(); theadRow.replaceChildren();
 const sayacEl=document.getElementById("sayac"); if(sayacEl)sayacEl.textContent="";
 const statisticsPanel=document.getElementById("istatistikler"); if(statisticsPanel)statisticsPanel.hidden=true;
 document.getElementById("genelBakis").style.display="none";
 document.getElementById("sayfalama").style.display="none";
 marketCardsEl.replaceChildren(); marketCardsEl.style.display="none";
 const recommendationPanel=document.getElementById("matchRecommendations");
 if(recommendationPanel){recommendationPanel.replaceChildren();recommendationPanel.style.display="none";}
 document.querySelectorAll(".stat-chip.clickable").forEach(chip=>{chip.classList.remove("active");chip.setAttribute("aria-pressed","false");});
 const btnKartTemizle=document.getElementById("btnKartTemizle");if(btnKartTemizle)btnKartTemizle.style.display="none";
 durumMesajiGoster("");
 return {durum,tbody,theadRow,marketCardsEl,sayacEl};
}