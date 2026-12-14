import { showProgress, updateProgress, hideProgress, showSkeleton, hideSkeleton } from "../ui/progress.js?v=20261210-2";
import { fetchBulletin } from "../iddaa/provider.js";
import { referansCek, durumMesajiGoster, mackolikProxyJson, mackolikTarihFormatla, mackolikSayi } from "./scraper.js";
import { applyBulkRefCheckSnapshot } from "../filters/bulk-selection.js";
import { startLiveUpdate, stopLiveUpdate, isLiveUpdateActive, compareOddsChanges } from "./live-update.js";
import { compareMatches, renderComparePanel } from "../analysis/compare.js";

export let MACKOLIK_BULTEN_MACLARI = [];
export function mackolikOranDegisimleriniHesapla(previousMatches, nextMatches) {
  const previous = new Map((Array.isArray(previousMatches) ? previousMatches : []).map(match => [String(match.id), match.odds || {}]));
  return (Array.isArray(nextMatches) ? nextMatches : []).map(match => {
    const oldOdds = previous.get(String(match.id)) || {};
    const newOdds = match.odds && typeof match.odds === "object" ? match.odds : {};
    return { ...match, oddsChanges: compareOddsChanges(oldOdds, newOdds) };
  });
}
function mackolikCanliDurumunuGuncelle() {
  const button = document.getElementById("bulletinLiveToggle");
  const badge = document.getElementById("bulletinLiveBadge");
  if (button) button.textContent = isLiveUpdateActive() ? "Durdur" : "Ba\u015flat";
  if (badge) { badge.classList.toggle("is-paused", !isLiveUpdateActive()); const label = badge.querySelector(".bulletin-live-label"); if (label) label.textContent = isLiveUpdateActive() ? "Canl\u0131" : "Duraklat\u0131ld\u0131"; }
}
export function mackolikCanliGuncellemeyiDurdur() { stopLiveUpdate(); mackolikCanliDurumunuGuncelle(); }
export function mackolikCanliGuncellemeyiBaslat() {
  if (!MACKOLIK_BULTEN_MACLARI.length) { mackolikBulteniniCek(); return; }
  startLiveUpdate(() => mackolikBulteniniCek({ silent: true }), 60000);
  mackolikCanliDurumunuGuncelle();
}
export function mackolikCanliGuncellemeyiDegistir() { if (isLiveUpdateActive()) mackolikCanliGuncellemeyiDurdur(); else mackolikCanliGuncellemeyiBaslat(); }

let MACKOLIK_COMPARE_SELECTED = [];
let compareCloseBound = false;
function compareSecimDurumunuGuncelle() {
  document.querySelectorAll(".compare-match-button").forEach(button => {
    const index = MACKOLIK_COMPARE_SELECTED.findIndex(match => String(match.id) === button.dataset.matchId);
    button.textContent = index >= 0 ? (index + 1) + ". Maç" : "Karşılaştır";
    button.classList.toggle("is-selected", index >= 0);
    button.setAttribute("aria-pressed", String(index >= 0));
  });
}
function compareSeciminiSifirla() { MACKOLIK_COMPARE_SELECTED = []; compareSecimDurumunuGuncelle(); }
function compareMacSeciminiDegistir(match) {
  const id = String(match.id);
  const existing = MACKOLIK_COMPARE_SELECTED.findIndex(item => String(item.id) === id);
  if (existing >= 0) MACKOLIK_COMPARE_SELECTED.splice(existing, 1);
  else { if (MACKOLIK_COMPARE_SELECTED.length >= 2) MACKOLIK_COMPARE_SELECTED = []; MACKOLIK_COMPARE_SELECTED.push(match); }
  compareSecimDurumunuGuncelle();
  const panel = document.getElementById("comparePanel");
  if (!panel) return;
  if (!compareCloseBound) { panel.addEventListener("compare:close", compareSeciminiSifirla); compareCloseBound = true; }
  if (MACKOLIK_COMPARE_SELECTED.length === 2) { renderComparePanel(panel, compareMatches(MACKOLIK_COMPARE_SELECTED[0], MACKOLIK_COMPARE_SELECTED[1])); panel.hidden = false; panel.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }
  else { panel.hidden = true; panel.replaceChildren(); }
}

export let MACKOLIK_SECILI_MACLAR = new Set();
let MACKOLIK_SECILI_LIGLER = new Set();

export let MACKOLIK_TOPLU_ANALIZ_SONUCLARI = [];

export function setMackolikBultenMaclari(maclar) {
  MACKOLIK_BULTEN_MACLARI = maclar;
  if (MACKOLIK_COMPARE_SELECTED.length) {
    const byId = new Map((Array.isArray(maclar) ? maclar : []).map(match => [String(match.id), match]));
    MACKOLIK_COMPARE_SELECTED = MACKOLIK_COMPARE_SELECTED.map(match => byId.get(String(match.id)) || match);
    const panel = document.getElementById("comparePanel");
    if (panel && !panel.hidden && MACKOLIK_COMPARE_SELECTED.length === 2) renderComparePanel(panel, compareMatches(MACKOLIK_COMPARE_SELECTED[0], MACKOLIK_COMPARE_SELECTED[1]));
  }
}

export function setMackolikSeciliMaclar(maclar) { MACKOLIK_SECILI_MACLAR = maclar; }

export function setMackolikTopluAnalizSonuclari(sonuclar) { MACKOLIK_TOPLU_ANALIZ_SONUCLARI = sonuclar; }

for (const key of ["MACKOLIK_BULTEN_MACLARI", "MACKOLIK_SECILI_MACLAR", "MACKOLIK_TOPLU_ANALIZ_SONUCLARI"]) {

  Object.defineProperty(window, key, { configurable:true, enumerable:true, get:() => key === "MACKOLIK_BULTEN_MACLARI" ? MACKOLIK_BULTEN_MACLARI : key === "MACKOLIK_SECILI_MACLAR" ? MACKOLIK_SECILI_MACLAR : MACKOLIK_TOPLU_ANALIZ_SONUCLARI, set:value => { if (key === "MACKOLIK_BULTEN_MACLARI") setMackolikBultenMaclari(value); else if (key === "MACKOLIK_SECILI_MACLAR") setMackolikSeciliMaclar(value); else setMackolikTopluAnalizSonuclari(value); } });

}

export function mackolikTopluOranOku(market, choice) {
  const secim = String(choice || "").trim();
  const keyMap = {
    "MS · Maç Sonucu": { "1":"MS1", "X":"MSX", "2":"MS2" },
    "İY · İlk Yarı Sonucu": { "1":"IY1", "X":"IYX", "2":"IY2" },
    "KG · Karşılıklı Gol": { "Var":"KGVar", "Yok":"KGYok" },
    "0,5 Alt / Üst": { "Alt":"A05Alt", "Üst":"A05Ust" },
    "1,5 Alt / Üst": { "Alt":"A15Alt", "Üst":"A15Ust" },
    "2,5 Alt / Üst": { "Alt":"A25Alt", "Üst":"A25Ust" },
    "3,5 Alt / Üst": { "Alt":"A35Alt", "Üst":"A35Ust" },
    "4,5 Alt / Üst": { "Alt":"A45Alt", "Üst":"A45Ust" },
    "5,5 Alt / Üst": { "Alt":"A55Alt", "Üst":"A55Ust" },
    "İY 0,5 Alt / Üst": { "Alt":"IY05Alt", "Üst":"IY05Ust" },
    "İY 1,5 Alt / Üst": { "Alt":"IY15Alt", "Üst":"IY15Ust" },
    "TG01 · 0-1 Gol": { "0-1 Gol":"TGA01" },
    "TG23 · 2-3 Gol": { "2-3 Gol":"TGA23" },
    "TG45 · 4-5 Gol": { "4-5 Gol":"TGA45" },
    "TG6+ · 6+ Gol": { "6+ Gol":"TGA6" },
    "Toplam Gol Aralığı": { "0-1 Gol":"TGA01", "2-3 Gol":"TGA23", "4-5 Gol":"TGA45", "6+ Gol":"TGA6" }
  };
  let inputKey = keyMap[market]?.[secim] || "";
  if (market === "İY / MS") inputKey = "IYMS" + secim.replace("/", "");
  if (market === "MS + 2,5 Alt / Üst" || market === "MS + 1,5 Alt / Üst") {
    const prefix = market.includes("2,5") ? "MS25_" : "MS15_";
    const match = secim.match(/^([1X2]) ve (Alt|Üst)$/);
    if (match) inputKey = prefix + match[1] + (match[2] === "Üst" ? "Ust" : "Alt");
  }
  if (!inputKey) return null;
  const input = document.getElementById("ref" + inputKey);
  const value = String(input?.value || "").trim().replace(",", ".");
  const number = Number(value);
  return value && Number.isFinite(number) && number > 1 ? number : null;
}

export function firoOrneklemDegerlendir(count) {
  const n=Number(count);
  if(!Number.isFinite(n)||n<1)return {label:"Yetersiz veri",level:"insufficient",note:"1–29 maç"};
  if(n<30)return {label:"Yetersiz veri",level:"insufficient",note:"1–29 maç"};
  if(n<100)return {label:"Düşük güven",level:"low",note:"30–99 maç"};
  if(n<300)return {label:"Orta güven",level:"medium",note:"100–299 maç"};
  if(n<1000)return {label:"İyi örneklem",level:"good",note:"300–999 maç"};
  return {label:"Güçlü örneklem",level:"strong",note:"1.000+ maç"};
}

export function mackolikTopluXlsxIndir() {
  const groups = MACKOLIK_TOPLU_ANALIZ_SONUCLARI;
  if (!Array.isArray(groups) || !groups.length) {
    alert("İndirilecek toplu analiz sonucu bulunamadı.");
    return;
  }
  if (typeof XLSX === "undefined") {
    alert("Excel dışa aktarma bileşeni yüklenemedi. İnternet bağlantısını kontrol edip sayfayı yenileyin.");
    return;
  }

  const data = [[
    "Maç Sırası","Tercih Sırası","Oran Eşleşmesi","Eşleşen Geçmiş Maç","Tarih","Saat","Lig","Ev Sahibi","Deplasman","Market","Tercih",
    "Güncel Oran","Tarihsel Gerçekleşme (%)","Geçerli Tarihsel Maç",
    "Eşleşme Türü","Eşleşme Yöntemi","Örneklem Düzeyi","Örneklem Değerlendirmesi","%95 Güven Aralığı",
    "Marjdan Arındırılmış Piyasa Olasılığı (%)","Analiz Durumu"
  ]];
  groups.forEach((group, matchIndex) => {
    const match = group.match || {};
    if (group.failed) {
      data.push([
        matchIndex + 1,"","","",match.date || "",match.time || "",match.league || "",
        match.home || "",match.away || "","","",null,null,null,
        "","","","",null,group.reason || "Analiz tamamlanamadı"
      ]);
      return;
    }
    (group.recommendations || []).forEach((item, pickIndex) => {
      const sample = firoOrneklemDegerlendir(item.count);
      const sampleLevel = sample.label;
      data.push([
        matchIndex + 1,pickIndex + 1,(item.matchLevel??"")+"/"+(item.selectedCount??""),item.cohortMatchCount??null,
        match.date || "",match.time || "",match.league || "",match.home || "",match.away || "",
        item.market || "",item.choice || "",item.currentOdds ?? null,item.percent / 100,item.count,
        item.matchType || "",item.method || "",sampleLevel,sample.note,item.confidence || "",
        item.noVigPercent !== null && item.noVigPercent !== undefined ? item.noVigPercent / 100 : null,
        "Tercih bulundu"
      ]);
    });
  });

  const sheet = XLSX.utils.aoa_to_sheet(data);
  sheet["!cols"] = [
    {wch:12},{wch:13},{wch:16},{wch:22},{wch:13},{wch:9},{wch:28},{wch:24},{wch:24},{wch:25},
    {wch:16},{wch:13},{wch:20},{wch:22},{wch:17},{wch:34},{wch:22},{wch:24},{wch:30},{wch:22},{wch:38}
  ];
  sheet["!autofilter"] = { ref: XLSX.utils.encode_range({s:{r:0,c:0},e:{r:data.length-1,c:data[0].length-1}}) };
  sheet["!freeze"] = { xSplit:0, ySplit:1, topLeftCell:"A2", activePane:"bottomLeft", state:"frozen" };
  for (let row = 1; row < data.length; row++) {
    const percentCell = sheet[XLSX.utils.encode_cell({r:row,c:12})];
    if (percentCell && typeof percentCell.v === "number") percentCell.z = "0.0%";
    const oddCell = sheet[XLSX.utils.encode_cell({r:row,c:11})];
    if (oddCell && typeof oddCell.v === "number") oddCell.z = "0.00";
    const noVigCell = sheet[XLSX.utils.encode_cell({r:row,c:18})];
    if (noVigCell && typeof noVigCell.v === "number") noVigCell.z = "0.0%";
  }

  const notes = [
    ["Açıklama",""],
    ["Tercih sırası","Her maçta 5/5, 4/5, 3/5 gibi her eşleşme grubu ayrı analiz edilir; her grubun bütün marketlerinden en güçlü 5 tercih gösterilir."],
    ["Oran eşleşmesi","Seçili referans oranlarından kaçının geçmiş maçta eşleştiğini gösterir. Her eşleşme grubunun örneklemi ayrıdır."],
    ["Tarihsel gerçekleşme","Geçmiş eşleşmelerde tercih edilen sonucun görülme yüzdesidir; gelecek maç için garanti veya kesin olasılık değildir."],
    ["Güncel oran","İddaa.com bülteninden okunan seçili market oranıdır. Sağlanmayan market boş bırakılır."],
    ["Örneklem değerlendirmesi","1–29: Yetersiz veri; 30–99: Düşük güven; 100–299: Orta güven; 300–999: İyi örneklem; 1.000+: Güçlü örneklem. Bu sınıflar karar desteğidir, güven garantisi değildir."],
    ["Eşleşme türü","Tam: oran birebir eşleşti. Yakın: birebir eşleşme bulunmayınca yakın oran aralığı kullanıldı."],
    ["Güven aralığı","%95 Wilson güven aralığı, geçmiş örneklem yüzdesinin istatistiksel belirsizliğini gösterir. Tek başına gelecekteki başarı olasılığı değildir."],
    ["Veri dönemi uyarısı","Arşiv veri kapsamının tarih aralığını kontrol edin. Eski dönem verileri güncel takım gücünü ve kadroları temsil etmeyebilir. İleriye dönük, zamana göre ayrılmış test yapılmadan tahmin gücü kanıtlanmış sayılmaz."],
    ["Marjsız piyasa olasılığı","Aynı marketin karşılıklı tüm oranları okunabildiyse normalize edilmiş piyasa olasılığıdır."]
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "Toplu Analiz");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(notes), "Açıklamalar");
  const now = new Date();
  const pad = value => String(value).padStart(2,"0");
  const date = now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
  const time = pad(now.getHours())+"-"+pad(now.getMinutes())+"-"+pad(now.getSeconds())+"-"+String(now.getMilliseconds()).padStart(3,"0");
  const filename="toplu_mac_analizi_"+date+"_"+time+".xlsx";if(!EXORStorage.ready){alert("Excel dosyasını KAYITLAR\\EXCEL klasörüne kaydetmek için önce üstteki Kayıt klasörünü bağla.");return;}const bytes=XLSX.write(wb,{bookType:"xlsx",type:"array"});EXORStorage.writeBlob("KAYITLAR/EXCEL/"+filename,new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})).then(()=>EXORStorage.status("Excel kaydedildi: KAYITLAR/EXCEL/"+filename)).catch(e=>alert("Excel kaydedilemedi: "+e.message));
}

export function mackolikSatirMaciniHazirla(row) {
  if (!Array.isArray(row) || row.length < 37 || !row[0] || !row[2] || !row[4]) return null;

  // Maçkolik livedata satırındaki 23. alan futbol maçları için 1 değerini taşır.
  if (Number(row[23]) !== 1) return null;

  const leagueRow = Array.isArray(row[36]) ? row[36] : [];
  const league = String(leagueRow[3] || leagueRow[9] || "Diğer Lig");
  const country = String(leagueRow[1] || "");
  const dateText = String(row[35] || "");
  const timeText = String(row[16] || "");
  const state = Number(row[5]);
  const statusText = String(row[6] || "").trim();
  const finished = state === 4 || ["MS", "Ert.", "İpt.", "Tatil", "Hük."].includes(statusText);
  const live = [1, 2, 3].includes(state) || (!!statusText && !finished);

  return {
    id: String(row[0]),
    home: String(row[2]),
    away: String(row[4]),
    league: country && !league.toLocaleLowerCase("tr-TR").includes(country.toLocaleLowerCase("tr-TR"))
      ? country + " · " + league : league,
    date: dateText,
    time: timeText,
    state: finished ? "Bitti" : live ? (statusText || "Canlı") : "Başlamadı",
    live,
    finished,
    odds: {
      MS1: mackolikSayi(row[18]),
      MSX: mackolikSayi(row[19]),
      MS2: mackolikSayi(row[20]),
      A25Alt: mackolikSayi(row[21]),
      A25Ust: mackolikSayi(row[22])
    }
  };
}

export function mackolikSaatNormalize(value) {
  const match = String(value || "").match(/(\d{1,2}):(\d{2})/);
  return match ? String(Number(match[1])).padStart(2,"0") + ":" + match[2] : "";
}

export function mackolikBultenFiltreleriniKur() {
  const wrap = document.getElementById("bulletinFilters");
  const leagueSelect = document.getElementById("bulletinLeagueFilter");
  if (!wrap || !leagueSelect) return;

  const leagues = [...new Set(MACKOLIK_BULTEN_MACLARI.map(match => match.league).filter(Boolean))]
    .sort((a,b) => a.localeCompare(b,"tr"));
  MACKOLIK_SECILI_LIGLER = new Set([...MACKOLIK_SECILI_LIGLER].filter(league => leagues.includes(league)));
  leagueSelect.replaceChildren();

  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "Tüm ligler (" + leagues.length + ")";
  leagueSelect.appendChild(allOption);
  for (const leagueName of leagues) {
    const option = document.createElement("option");
    option.value = leagueName;
    option.textContent = leagueName;
    leagueSelect.appendChild(option);
  }

  leagueSelect.value = "";
  wrap.style.display = "flex";

  const toggle = document.getElementById("bulletinLeagueToggle");
  const menu = document.getElementById("bulletinLeagueMenu");
  const search = document.getElementById("bulletinLeagueSearch");
  const options = document.getElementById("bulletinLeagueOptions");
  const label = document.getElementById("bulletinLeagueLabel");
  if (toggle && menu && search && options && label) {
    const updateLabel = () => {
      if (!MACKOLIK_SECILI_LIGLER.size) label.textContent = "Tüm ligler (" + leagues.length + ")";
      else if (MACKOLIK_SECILI_LIGLER.size === 1) label.textContent = [...MACKOLIK_SECILI_LIGLER][0];
      else label.textContent = MACKOLIK_SECILI_LIGLER.size + " lig seçildi";
    };
    const renderOptions = () => {
      const query = search.value.trim().toLocaleLowerCase("tr");
      options.replaceChildren();
      for (const leagueName of leagues) {
        if (query && !leagueName.toLocaleLowerCase("tr").includes(query)) continue;
        const option = document.createElement("label");
        option.className = "bulletin-league-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = leagueName;
        checkbox.checked = MACKOLIK_SECILI_LIGLER.has(leagueName);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) MACKOLIK_SECILI_LIGLER.add(leagueName);
          else MACKOLIK_SECILI_LIGLER.delete(leagueName);
          updateLabel();
          mackolikBulteniniGoster();
        });
        const text = document.createElement("span");
        text.textContent = leagueName;
        option.append(checkbox, text);
        options.appendChild(option);
      }
    };
    renderOptions();
    updateLabel();

    toggle.onclick = null;
    toggle.onclick = () => {
      const open = menu.hidden;
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) { search.value = ""; renderOptions(); search.focus(); }
    };
    search.oninput = renderOptions;
    const selectAll = document.getElementById("bulletinLeagueSelectAll");
    const clear = document.getElementById("bulletinLeagueClear");
    if (selectAll) selectAll.onclick = () => {
      MACKOLIK_SECILI_LIGLER = new Set(leagues);
      renderOptions();
      updateLabel();
      mackolikBulteniniGoster();
    };
    if (clear) clear.onclick = () => {
      MACKOLIK_SECILI_LIGLER.clear();
      renderOptions();
      updateLabel();
      mackolikBulteniniGoster();
    };
  }
  if (!wrap.dataset.bound) {
    leagueSelect.addEventListener("change", () => {
      MACKOLIK_SECILI_LIGLER = leagueSelect.value ? new Set([leagueSelect.value]) : new Set();
      mackolikBulteniniGoster();
    });
    document.addEventListener("click", event => {
      const picker = event.target.closest(".bulletin-league-picker");
      if (!picker) {
        const menu = document.getElementById("bulletinLeagueMenu");
        const toggle = document.getElementById("bulletinLeagueToggle");
        if (menu && toggle && !menu.hidden) { menu.hidden = true; toggle.setAttribute("aria-expanded", "false"); }
      }
    });
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      const menu = document.getElementById("bulletinLeagueMenu");
      const toggle = document.getElementById("bulletinLeagueToggle");
      if (menu && toggle && !menu.hidden) { menu.hidden = true; toggle.setAttribute("aria-expanded", "false"); toggle.focus(); }
    });
    wrap.dataset.bound = "1";
  }
}

export function mackolikBulteniniGoster() {
  const list = document.getElementById("bulletinList");
  const status = document.getElementById("bulletinStatus");
  const leagueSelect = document.getElementById("bulletinLeagueFilter");
  if (!list || !status) return;

  const selectedLeague = leagueSelect?.value || "";
  const hasLeaguePicker = Boolean(document.getElementById("bulletinLeagueOptions"));
  const visible = MACKOLIK_BULTEN_MACLARI.filter(match => {
    if (hasLeaguePicker) return !MACKOLIK_SECILI_LIGLER.size || MACKOLIK_SECILI_LIGLER.has(match.league);
    return !selectedLeague || match.league === selectedLeague;
  }).slice().sort((a,b) => {
    const leagueOrder = String(a.league || "").localeCompare(String(b.league || ""), "tr");
    if (leagueOrder) return leagueOrder;
    return (mackolikSaatNormalize(a.time) || "99:99").localeCompare(mackolikSaatNormalize(b.time) || "99:99");
  });

  list.replaceChildren();
  if (!visible.length) {
    const empty = document.createElement("div");
    empty.className = "bulletin-empty";
    empty.textContent = MACKOLIK_BULTEN_MACLARI.length
      ? "Seçilen lig ve saat aralığında maç bulunamadı."
      : "Seçilen tarihte listelenecek futbol maçı bulunamadı.";
    list.appendChild(empty);
  } else {
    const fragment = document.createDocumentFragment();
    let currentLeague = "";
    let currentGroup = null;
    for (const match of visible) {
      if (match.league !== currentLeague) {
        currentLeague = match.league;
        currentGroup = document.createElement("section");
        currentGroup.className = "bulletin-group";
        const league = document.createElement("div");
        league.className = "bulletin-league";
        league.textContent = match.league + " · " + match.date;
        currentGroup.appendChild(league);
        fragment.appendChild(currentGroup);
      }

      const row = document.createElement("article");
      row.className = "bulletin-match";
      const meta = document.createElement("div");
      meta.className = "bulletin-meta";
      meta.textContent = match.time || "—";
      if (match.live === true) { row.classList.add("is-live"); const live = document.createElement("span"); live.className = "bulletin-match-live"; live.textContent = "Canl\u0131"; meta.appendChild(live); }

      const teams = document.createElement("div");
      teams.className = "bulletin-teams";
      teams.textContent = match.home + " - " + match.away;
      teams.title = teams.textContent;

      const matchOdds = match.odds && typeof match.odds === "object" ? match.odds : {};
      const hasOdds = [matchOdds.MS1, matchOdds.MSX, matchOdds.MS2].some(Boolean);
      let odds;
      if (hasOdds) {
        odds = document.createElement("div");
        odds.className = "bulletin-odds";
        for (const [index, value] of [matchOdds.MS1, matchOdds.MSX, matchOdds.MS2].entries()) {
          const key = ["MS1", "MSX", "MS2"][index];
          const item = document.createElement("div");
          item.className = "bulletin-odd";
          const itemValue = document.createElement("strong");
          itemValue.className = "bulletin-odd-value";
          itemValue.textContent = value || "—";
          item.appendChild(itemValue);
          const change = match.oddsChanges?.[key];
          if (change) { const indicator = document.createElement("span"); indicator.className = "bulletin-odds-change odds-" + change.direction; indicator.textContent = (change.direction === "up" ? "\u2191 " : "\u2193 ") + change.from + " \u2192 " + change.to; item.appendChild(indicator); }
          odds.appendChild(item);
        }
      } else {
        odds = document.createElement("div");
        odds.className = "bulletin-no-odds";
        odds.textContent = "Oran yok";
      }

      const pick = document.createElement("input");
      pick.type = "checkbox";
      pick.className = "bulletin-pick";
      pick.setAttribute("aria-label", match.home + " - " + match.away + " maçını toplu analize ekle");
      pick.title = "Toplu analize ekle";
      pick.checked = MACKOLIK_SECILI_MACLAR.has(String(match.id));
      pick.addEventListener("change", () => mackolikBultenSecimDegistir(match, pick));

      const select = document.createElement("button");
      select.type = "button";
      select.className = "btn-primary btn-sm bulletin-single-analyze";
      select.textContent = "Tekli Analiz";
      select.title = "Bu maçın oranlarını analiz et";
      select.addEventListener("click", () => mackolikBultenMaciniSec(match, select));

      const compare = document.createElement("button");
      compare.type = "button";
      compare.className = "btn-secondary btn-sm compare-match-button";
      compare.dataset.matchId = String(match.id);
      const compareIndex = MACKOLIK_COMPARE_SELECTED.findIndex(item => String(item.id) === String(match.id));
      compare.textContent = compareIndex >= 0 ? (compareIndex + 1) + ". Maç" : "Karşılaştır";
      compare.setAttribute("aria-pressed", String(compareIndex >= 0));
      if (compareIndex >= 0) compare.classList.add("is-selected");
      compare.addEventListener("click", () => compareMacSeciminiDegistir(match));

      const selectWrap = document.createElement("div");
      selectWrap.className = "bulletin-select-wrap";
      selectWrap.append(select, compare, pick);
      row.append(meta, teams, odds, selectWrap);
      currentGroup.appendChild(row);
    }
    list.appendChild(fragment);
  }

  const total = MACKOLIK_BULTEN_MACLARI.length.toLocaleString("tr-TR");
  const shown = visible.length.toLocaleString("tr-TR");
  status.textContent = "İddaa.com bülteni alındı · " + total + " futbol maçı · Gösterilen " + shown;
}

export async function mackolikBulteniniCek({ silent = false } = {}) {
  const button = document.getElementById("bulletinLoadBtn");
  const status = document.getElementById("bulletinStatus");
  const list = document.getElementById("bulletinList");
  const dateInput = document.getElementById("bulletinDate");
  if (button) button.disabled = true;
  if (status && !silent) status.textContent = "İddaa.com bülteni alınıyor...";
  if (list) { list.style.display = "grid"; if (!silent) list.replaceChildren(); }
  if (!dateInput || !list) { if (status) status.textContent = "Bülten alanları bulunamadı."; if (button) button.disabled = false; return; }
  if (!silent) {
    MACKOLIK_SECILI_MACLAR.clear();
    const bulkToolbar = document.getElementById("bulkToolbar");
    const bulkPanel = document.getElementById("bulkRecommendations");
    if (bulkToolbar) bulkToolbar.style.display = "none";
    if (bulkPanel) { bulkPanel.style.display = "none"; bulkPanel.replaceChildren(); }
  }
  try {
    if (!dateInput.value) {
      const now = new Date();
      dateInput.value = [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");
    }
    const selectedDate = dateInput.value;
    const matches = await fetchBulletin({ date: selectedDate });
    const unique = new Map(matches.map(match => [String(match.id), match]));
    const updatedMatches = mackolikOranDegisimleriniHesapla(MACKOLIK_BULTEN_MACLARI, [...unique.values()]);
    setMackolikBultenMaclari(updatedMatches);
    if (!silent) mackolikBultenFiltreleriniKur();
    mackolikBulteniniGoster();
    const updatedAt = document.getElementById("bulletinLastUpdated");
    if (updatedAt) updatedAt.textContent = "Son g\u00fcncelleme: " + new Date().toLocaleTimeString("tr-TR", { hour12: false });
    if (!isLiveUpdateActive()) startLiveUpdate(() => mackolikBulteniniCek({ silent: true }), 60000);
    mackolikCanliDurumunuGuncelle();
    if (status) status.textContent = "İddaa.com bülteni alındı · " + unique.size.toLocaleString("tr-TR") + " futbol maçı";
  } catch (error) {
    const empty = document.createElement("div");
    empty.className = "bulletin-empty";
    empty.textContent = "İddaa.com bülteni alınamadı: " + error.message;
    if (!silent) list.replaceChildren(empty);
    if (status) status.textContent = silent ? "Otomatik yenileme başarısız · Son veri korunuyor" : "İddaa bağlantı hatası";
  } finally {
    if (button) button.disabled = false;
  }
}
export function mackolikBultenSecimDegistir(match, checkbox) {
  const id = String(match.id);
  if (checkbox.checked && !MACKOLIK_SECILI_MACLAR.has(id) && MACKOLIK_SECILI_MACLAR.size >= 25) {
    checkbox.checked = false;
    const status = document.getElementById("bulkStatus");
    if (status) status.textContent = "En fazla 25 maç seçebilirsiniz.";
    return;
  }
  if (checkbox.checked) MACKOLIK_SECILI_MACLAR.add(id);
  else MACKOLIK_SECILI_MACLAR.delete(id);

  const toolbar = document.getElementById("bulkToolbar");
  const button = document.getElementById("bulkAnalyzeBtn");
  const status = document.getElementById("bulkStatus");
  const count = MACKOLIK_SECILI_MACLAR.size;
  if (toolbar) toolbar.style.display = count ? "flex" : "none";
  if (button) {
    button.disabled = count === 0;
    button.textContent = "Seçilenleri Toplu Analiz Et (" + count + ")";
  }
  if (status) status.textContent = count + " maç seçildi · En fazla 25 maç";
}

export function mackolikBultenSecimleriniTemizle({ clearResults = true } = {}) {
  // Keep the visible checkbox state and the selected-match Set in sync.
  MACKOLIK_SECILI_MACLAR.clear();
  document.querySelectorAll(".bulletin-pick").forEach(checkbox => {
    checkbox.checked = false;
  });

  const toolbar = document.getElementById("bulkToolbar");
  const runButton = document.getElementById("bulkAnalyzeBtn");
  const status = document.getElementById("bulkStatus");
  if (toolbar) toolbar.style.display = "none";
  if (runButton) {
    runButton.disabled = true;
    runButton.textContent = "Se\u00e7ilenleri Toplu Analiz Et (0)";
  }
  if (status) status.textContent = "0 ma\u00e7 se\u00e7ildi \u00b7 En fazla 25 ma\u00e7";
  const progress = document.getElementById("bulkProgress");
  if (progress) progress.hidden = true;

  if (clearResults) {
    const output = document.getElementById("bulkRecommendations");
    if (output) {
      output.replaceChildren();
      output.style.display = "none";
    }
    setMackolikTopluAnalizSonuclari([]);
  }
}

export function mackolikTopluAnalizTemizle() {
  mackolikBultenSecimleriniTemizle();
  const status = document.getElementById("bulkStatus");
  if (status) status.textContent = "Toplu analiz sonu\u00e7lar\u0131 ve ma\u00e7 se\u00e7imleri temizlendi.";
}

export function formatMackolikTopluSure(startedAt, endedAt = performance.now()) {
  const elapsedMs = Math.max(0, Number(endedAt) - Number(startedAt));
  const totalSeconds = elapsedMs / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (totalSeconds % 60).toFixed(1).replace(".", ",").padStart(4, "0");
  return minutes + " dk " + seconds + " sn";
}

function bulkIlerlemeGuncelle(completed, total, label = "") {
  const progress = document.getElementById("bulkProgress");
  const track = progress?.querySelector(".bulk-progress-track");
  const bar = document.getElementById("bulkProgressBar");
  const text = document.getElementById("bulkProgressText");
  const percentText = document.getElementById("bulkProgressPercent");
  const safeTotal = Math.max(1, Number(total) || 1);
  const safeCompleted = Math.max(0, Math.min(safeTotal, Number(completed) || 0));
  const percent = Math.round((safeCompleted / safeTotal) * 100);
  if (progress) progress.hidden = false;
  if (bar) bar.style.width = percent + "%";
  if (track) track.setAttribute("aria-valuenow", String(percent));
  if (percentText) percentText.textContent = percent + "%";
  if (text) text.textContent = label || safeCompleted + " / " + safeTotal + " maç tamamlandı";
}

export async function mackolikSecilenleriTopluAnalizEt() {
  // Analiz, seçimin yapıldığı aynı sayfada yürütülür; yeni sekme veya localStorage iş kuyruğu açılmaz.
  const secilenler=MACKOLIK_BULTEN_MACLARI.filter(match=>MACKOLIK_SECILI_MACLAR.has(String(match.id)));
  if(!secilenler.length)return;
  const analysisStartedAt = performance.now();
  const runButton=document.getElementById("bulkAnalyzeBtn");
  const status=document.getElementById("bulkStatus");
  const output=document.getElementById("bulkRecommendations");
  const results=[];
  // Snapshot the manual market selection before processing any bulk matches.
  window.FIRO_TOPLU_REF_CHECK_IDS=Array.from(document.querySelectorAll(".ref-check:checked")).map(box=>box.id);
  runButton.disabled=true;
  output.replaceChildren();
  output.style.display="block";

  const head=document.createElement("div");
  head.className="recommendation-head";
  const heading=document.createElement("div");
  heading.className="recommendation-title";
  heading.textContent="Toplu Analiz – Eşleşme Sayısına Göre Market Tercihleri";
  const subtitle=document.createElement("div");
  subtitle.className="recommendation-subtitle";
  subtitle.textContent="Her seçili market/oran ayrı ayrı analiz edilir. Ayrıca yalnızca seçilen oranların tamamının aynı tarihsel maçta eşleşmesi aranır; ara kombinasyonlar üretilmez.";
  subtitle.textContent="Her market kendi içinde taranır: önce seçili oranların tamamı, sonra bir eksik, ardından daha küçük kombinasyonlar. Her kombinasyon için birebir eşleşme önceliklidir; birebir yoksa ±0,05 tolerans kullanılır. Tercihler %95 Wilson alt sınırına göre karşılaştırılır.";
  head.append(heading,subtitle);
  output.appendChild(head);
  showSkeleton(output, Math.min(secilenler.length, 4));

  const wilsonAltSiniri = window.EXOR.stats.wilsonLower;

  window.FIRO_TOPLU_ANALIZ_AKTIF=true;
  showProgress("Toplu analiz başlıyor...", secilenler.length);
  bulkIlerlemeGuncelle(0, secilenler.length, "Toplu analiz hazırlanıyor...");
  try {
    for(let i=0;i<secilenler.length;i++) {
      const match=secilenler[i];
      await updateProgress(i, secilenler.length, "Hazırlanıyor: " + match.home + " - " + match.away);
      if(status)status.textContent=(i+1)+"/"+secilenler.length+" analiz ediliyor · "+match.home+" - "+match.away;
      bulkIlerlemeGuncelle(i, secilenler.length, (i + 1) + " / " + secilenler.length + " maç analiz ediliyor · " + match.home + " - " + match.away);
      const panel=document.getElementById("matchRecommendations");
      if(panel){panel.replaceChildren();panel.style.display="none";panel._bulkOneriler=[];panel._bulkOneriGruplari=[];}
      await mackolikBultenMaciniSec(match,{disabled:false},{silent:true});
      const panelAfter=document.getElementById("matchRecommendations");
      await updateProgress(i + 1, secilenler.length, "Tamamlandı: " + match.home + " - " + match.away);
      bulkIlerlemeGuncelle(i + 1, secilenler.length, (i + 1) + " / " + secilenler.length + " maç tamamlandı");
      const rawCohorts=panelAfter&&Array.isArray(panelAfter._bulkOneriGruplari)?panelAfter._bulkOneriGruplari:[];
      const cohorts=rawCohorts.map(cohort=>{
        const convert=item=>{
          const count=Number(item.count)||0;
          const percent=Number(item.percent);
          const hits=Number.isFinite(Number(item.hits))?Number(item.hits):Math.round(percent*count/100);
          const currentOdds=mackolikTopluOranOku(item.market||"",item.choice||"");
          const interval=window.EXOR.stats.wilsonInterval(hits,count);
          const lower=interval?interval[0].toFixed(1).replace(".",","):"";
          const upper=interval?interval[1].toFixed(1).replace(".",","):"";
          return {
            market:item.market||"",choice:item.choice||"",percent,count,hits,currentOdds,
            meta:hits.toLocaleString("tr-TR")+" isabet / "+count.toLocaleString("tr-TR")+" geçerli maç · "+(item.method||""),
            extra:[count?"Örneklem: "+firoOrneklemDegerlendir(count).label+" ("+firoOrneklemDegerlendir(count).note+") · %95 Wilson aralığı: %"+lower+"–%"+upper:"",Number.isFinite(item.noVigPercent)?"Marjsız piyasa: %"+item.noVigPercent.toFixed(1).replace(".",",")+" · Tarihsel fark: "+(item.edgePercent>0?"+":"")+item.edgePercent.toFixed(1).replace(".",",")+" yüzde puan":""] .filter(Boolean),
            matchType:cohort.matchedCount+"/"+cohort.selectedCount+" oran eşleşmesi",
            method:item.method||"",confidence:count?"%"+lower+"–%"+upper:"",
            noVigPercent:item.noVigPercent,edgePercent:item.edgePercent,matchLevel:cohort.matchedCount,selectedCount:cohort.selectedCount,cohortMatchCount:cohort.matchCount
          };
        };
        const valid=item=>Number.isFinite(Number(item.percent))&&Number.isFinite(Number(item.count))&&Number(item.count)>0;
        const hasCurrentOdds=item=>Number.isFinite(Number(item.currentOdds))&&Number(item.currentOdds)>1;
        return {
          matchedCount:cohort.matchedCount,selectedCount:cohort.selectedCount,matchCount:cohort.matchCount,
          subset:Array.isArray(cohort.subset)?cohort.subset.slice():[],
          scope:cohort.scope||"market",marketId:cohort.marketId||"",marketTitle:cohort.marketTitle||"",marketChoice:cohort.marketChoice||"",
          jointEligible:cohort.jointEligible!==false,
          validCount:Number(cohort.validCount)||0,jointHits:Number(cohort.jointHits)||0,jointPercent:Number(cohort.jointPercent)||0,
          recommendations:(Array.isArray(cohort.recommendations)?cohort.recommendations:[]).map(convert).filter(item=>valid(item)&&hasCurrentOdds(item)),
          allRecommendations:(Array.isArray(cohort.allRecommendations)?cohort.allRecommendations:[]).map(convert).filter(item=>valid(item)&&hasCurrentOdds(item))
        };
      }).filter(cohort=>cohort.recommendations.length>0);
      const recommendations=cohorts.flatMap(cohort=>cohort.recommendations);
      const allRecommendations=cohorts.flatMap(cohort=>cohort.allRecommendations);
      if(!recommendations.length) {
        results.push({match,failed:true,reason:"Seçilen oranlarla eşleşen geçmiş maçlarda güncel oranı bulunan geçerli market tercihi bulunamadı.",recommendations:[],allRecommendations:[],cohorts});
      } else {
        results.push({match,failed:false,recommendations,allRecommendations,cohorts});
      }
    }

    setMackolikTopluAnalizSonuclari(results.map(group=>({
      ...group,
      recommendations:(group.recommendations||[]).map(item=>({...item})),
      allRecommendations:(group.allRecommendations||group.recommendations||[]).map(item=>({...item})),
      cohorts:(group.cohorts||[]).map(cohort=>({...cohort,recommendations:cohort.recommendations.map(item=>({...item})),allRecommendations:cohort.allRecommendations.map(item=>({...item}))}))
    })));

    // Genel ilk 5: Her maç bir kez temsil edilir. Sıralama %95 Wilson güven aralığının alt sınırına göredir.
    // Kartlarda ham gerçekleşme yüzdesi korunur; düşük örneklemli sonuçların aşırı öne çıkması engellenir.
    const wilsonAltSiniri = window.EXOR.stats.wilsonLower;
    const enGucluMacTercihleri=new Map();
    for(const group of results) {
      if(group.failed) continue;
      const matchName=[group.match.home,group.match.away].filter(Boolean).join(" - ");
      const matchKey=String(group.match.id||group.match.matchId||matchName).trim().toLocaleLowerCase("tr-TR");
      for(const item of (group.allRecommendations||[])) {
        const count=Number(item.count),hits=Number(item.hits);
        if(!Number.isFinite(Number(item.percent))||!Number.isFinite(count)||count<=0||!Number.isFinite(hits)||hits<0||hits>count) continue;
        const candidate={...item,matchName,match:group.match,wilson:wilsonAltSiniri(hits,count)};
        const current=enGucluMacTercihleri.get(matchKey);
        if(!current||candidate.wilson>current.wilson||
          (candidate.wilson===current.wilson&&candidate.count>current.count)||
          (candidate.wilson===current.wilson&&candidate.count===current.count&&candidate.percent>current.percent)||
          (candidate.wilson===current.wilson&&candidate.count===current.count&&candidate.percent===current.percent&&candidate.hits>current.hits)) {
          enGucluMacTercihleri.set(matchKey,candidate);
        }
      }
    }
    const globalTopFive=Array.from(enGucluMacTercihleri.values())
      .sort((a,b)=>b.wilson-a.wilson||b.count-a.count||b.percent-a.percent||b.hits-a.hits)
      .slice(0,5);

    const exportButton=document.createElement("button");
    exportButton.type="button";exportButton.className="btn-success btn-sm bulk-export-btn";
    exportButton.textContent="Excel (.xlsx) İndir";exportButton.addEventListener("click",mackolikTopluXlsxIndir);head.appendChild(exportButton);
    const clearButton=document.createElement("button");
    clearButton.type="button";clearButton.className="btn-secondary btn-sm bulk-clear-btn";
    clearButton.textContent="Temizle";clearButton.addEventListener("click",mackolikTopluAnalizTemizle);head.appendChild(clearButton);

    const list=document.createElement("div");
    list.className="bulk-match-list";
    let totalPicks=0,totalCohorts=0;
    for(const group of results) {
      const section=document.createElement("section");
      section.className="bulk-match-group";
      const groupTitle=document.createElement("div");
      groupTitle.className="bulk-match-heading";
      const homeEl=document.createElement("span");homeEl.className="bulk-team-home";homeEl.textContent=group.match.home;
      const vsEl=document.createElement("span");vsEl.className="bulk-match-vs";vsEl.textContent="VS";
      const awayEl=document.createElement("span");awayEl.className="bulk-team-away";awayEl.textContent=group.match.away;
      groupTitle.append(homeEl,vsEl,awayEl);section.appendChild(groupTitle);
      if(group.failed) {
        const failed=document.createElement("div");failed.className="bulk-match-failed";failed.textContent=group.reason;section.appendChild(failed);
      } else {
        const cohortList=document.createElement("div");cohortList.className="bulk-cohort-list";
        for(const cohort of group.cohorts) {
          totalCohorts++;
          const cohortCard=document.createElement("div");cohortCard.className="bulk-cohort-card";
          const cohortHeading=document.createElement("div");cohortHeading.className="bulk-cohort-heading";
          cohortHeading.textContent=(cohort.scope==="joint"?"Tüm seçili marketler":(cohort.marketTitle||"Market")+" · "+(cohort.marketChoice||cohort.subset.length+" seçili oran"))+" · "+cohort.matchCount.toLocaleString("tr-TR")+" geçmiş maç";
          cohortCard.appendChild(cohortHeading);
          if(cohort.scope==="joint"&&cohort.jointEligible&&cohort.subset.length>1&&cohort.validCount>0){
            const joint=document.createElement("div");joint.className="recommendation-meta";
            joint.textContent="Seçilen tüm tercihler birlikte: "+Number(cohort.jointHits||0).toLocaleString("tr-TR")+" / "+Number(cohort.validCount||0).toLocaleString("tr-TR")+" geçerli maç · %"+Number(cohort.jointPercent||0).toFixed(1).replace(".",",");
            cohortCard.appendChild(joint);
          }
          if(!cohort.recommendations.length) {
            const empty=document.createElement("div");empty.className="recommendation-empty";
            empty.textContent="Bu grupta güncel oranı bulunan geçerli market tercihi yok.";
            cohortCard.appendChild(empty);
          } else {
            const picks=document.createElement("div");picks.className="bulk-picks-list";
            for(const item of cohort.recommendations) {
              totalPicks++;
              const pick=document.createElement("div");pick.className="bulk-pick-row "+firoMarketTone(item.market)+" "+firoProbabilityTone(item.percent);
              pick.title=[item.currentOdds?"Güncel oran: "+item.currentOdds:"Oran yok",item.meta,...item.extra].filter(Boolean).join(" · ");
              const marketEl=document.createElement("span");marketEl.className="bulk-pick-market";marketEl.textContent=item.market;
              const choiceEl=document.createElement("span");choiceEl.className="bulk-pick-choice";choiceEl.textContent=item.choice;
              const bottomEl=document.createElement("div");bottomEl.className="bulk-pick-bottom";
              const sampleQuality=firoOrneklemDegerlendir(item.count);
              const qualityEl=document.createElement("span");qualityEl.className="bulk-pick-quality quality-"+sampleQuality.level;qualityEl.textContent=sampleQuality.label;qualityEl.title=sampleQuality.note+" · Geçmiş örneklem sınıfı; gelecek maç garantisi değildir.";
              pick.appendChild(qualityEl);
              const oddsMetric=document.createElement("div");oddsMetric.className="bulk-pick-metric";
              const oddsLabel=document.createElement("span");oddsLabel.className="bulk-pick-metric-label";oddsLabel.textContent="ORAN";
              const oddsEl=document.createElement("span");oddsEl.className="bulk-pick-odds";oddsEl.textContent=item.currentOdds||"Oran yok";
              oddsMetric.append(oddsLabel,oddsEl);
              const percentMetric=document.createElement("div");percentMetric.className="bulk-pick-metric";
              const percentLabel=document.createElement("span");percentLabel.className="bulk-pick-metric-label";percentLabel.textContent="YÜZDE";
              const percentEl=document.createElement("span");percentEl.className="bulk-pick-percent";percentEl.textContent="%"+item.percent.toFixed(1).replace(".",",");
              percentMetric.append(percentLabel,percentEl);bottomEl.append(oddsMetric,percentMetric);if(Number.isFinite(item.noVigPercent)){const edgeMetric=document.createElement("div");edgeMetric.className="bulk-pick-metric";const edgeLabel=document.createElement("span");edgeLabel.className="bulk-pick-metric-label";edgeLabel.textContent="MARJSIZ / FARK";const edgeValue=document.createElement("span");edgeValue.className="bulk-pick-odds";edgeValue.textContent="%"+item.noVigPercent.toFixed(1).replace(".",",")+" / "+(item.edgePercent>0?"+":"")+item.edgePercent.toFixed(1).replace(".",",")+" yp";edgeMetric.append(edgeLabel,edgeValue);bottomEl.appendChild(edgeMetric);}
              pick.append(marketEl,choiceEl,bottomEl);picks.appendChild(pick);
            }
            cohortCard.appendChild(picks);
          }
          cohortList.appendChild(cohortCard);
        }
        section.appendChild(cohortList);
      }
      list.appendChild(section);
    }
    hideSkeleton(output);
    output.appendChild(list);
    const completed=results.filter(group=>!group.failed).length;
    const summary=document.createElement("div");summary.className="recommendation-subtitle";summary.style.marginTop="12px";
    const durationText = formatMackolikTopluSure(analysisStartedAt);
    summary.textContent=secilenler.length+" ma\u00e7 analiz edildi \u00b7 "+completed+" ma\u00e7ta e\u015fle\u015fme grubu bulundu \u00b7 "+totalCohorts+" ayr\u0131 e\u015fle\u015fme grubu \u00b7 "+totalPicks+" tercih g\u00f6sterildi \u00b7 S\u00fcre: "+durationText+". Her grubun \u00f6rneklemi ba\u011f\u0131ms\u0131zd\u0131r.";
    output.appendChild(summary);

    const recommendationPanel=document.getElementById("matchRecommendations");
    if(recommendationPanel) {
      recommendationPanel.replaceChildren();recommendationPanel.style.display="block";
      const recHead=document.createElement("div");recHead.className="recommendation-head";
      const recTitle=document.createElement("div");recTitle.className="recommendation-title";recTitle.textContent="Toplu Analizin Genel İlk 5 Tercihi";
      const recSubtitle=document.createElement("div");recSubtitle.className="recommendation-subtitle";
      recSubtitle.textContent="Sıralama %95 Wilson alt sınırına göre yapılır. Örneklem sınıfı ayrıca gösterilir; geçmiş gerçekleşme yüzdesi gelecek maç olasılığı değildir. Her maç ilk 5’te en fazla bir kez yer alır. Arşiv eski dönemleri kapsıyorsa güncel performansı temsil etmeyebilir.";
      recHead.append(recTitle,recSubtitle);recommendationPanel.appendChild(recHead);
      if(!globalTopFive.length) {
        const empty=document.createElement("div");empty.className="recommendation-empty";
        empty.textContent="Seçilen maçlarda geçerli tarihsel tercih bulunamadı.";recommendationPanel.appendChild(empty);
      } else {
        const recList=document.createElement("div");recList.className="recommendation-list";
        globalTopFive.forEach((item,rank)=>{
          const card=document.createElement("article");card.className="recommendation-item rank-"+(rank+1)+" "+firoMarketTone(item.market)+" "+firoProbabilityTone(item.percent);
          const matchName=document.createElement("div");matchName.className="recommendation-match";
          matchName.textContent=item.matchName+" · "+item.matchLevel+"/"+item.selectedCount;
          const marketName=document.createElement("div");marketName.className="recommendation-market";marketName.textContent=item.market;
          const choice=document.createElement("div");choice.className="recommendation-choice";choice.textContent=item.choice;
          const percent=document.createElement("div");percent.className="recommendation-percent";percent.textContent="%"+item.percent.toFixed(1).replace(".",",");
          const meta=document.createElement("div");meta.className="recommendation-meta";
          const sampleQuality=firoOrneklemDegerlendir(item.count);
          meta.textContent=item.hits.toLocaleString("tr-TR")+" isabet / "+item.count.toLocaleString("tr-TR")+" geçerli maç · Wilson alt sınırı %"+Number(item.wilson||0).toFixed(1).replace(".",",")+" · "+sampleQuality.label+" ("+sampleQuality.note+")"+(Number.isFinite(item.noVigPercent)?" · Marjsız %"+item.noVigPercent.toFixed(1).replace(".",",")+" · Tarihsel fark "+(item.edgePercent>0?"+":"")+item.edgePercent.toFixed(1).replace(".",",")+" yp":"");
          card.append(matchName,marketName,choice,percent,meta);recList.appendChild(card);
        });
        recommendationPanel.appendChild(recList);
      }
    }
    if(status)status.textContent="Toplu analiz tamamland\u0131 \u00b7 "+completed+"/"+secilenler.length+" ma\u00e7ta e\u015fle\u015fme grubu bulundu \u00b7 "+totalCohorts+" e\u015fle\u015fme kart\u0131 \u00b7 "+totalPicks+" tercih g\u00f6sterildi \u00b7 S\u00fcre: "+durationText;
    await exorAnalizTopluGecmisineEkle(secilenler,{completed,cohorts:totalCohorts,picks:totalPicks},globalTopFive);
  } catch(error) {
    hideSkeleton(output);
    if(status)status.textContent="Toplu analiz durdu: "+error.message+" \u00b7 Ge\u00e7en s\u00fcre: "+formatMackolikTopluSure(analysisStartedAt);
  } finally {
    hideSkeleton(output);
    hideProgress();
    const completedLabel = document.getElementById("bulkProgressText");
    if (completedLabel) completedLabel.textContent = "Toplu analiz tamamlandı";
    window.FIRO_TOPLU_ANALIZ_AKTIF=false;
    window.FIRO_TOPLU_FILTR_KEYS=null;
    window.FIRO_TOPLU_REF_CHECK_IDS=null;
    runButton.disabled=false;
  }
}

export async function mackolikBultenMaciniSec(match, button, options = {}) {
  const status = document.getElementById("bulletinStatus");
  if (button) button.disabled = true;
  if (status) status.textContent = match.home + " - " + match.away + " İddaa.com oranları aktarılıyor...";
  try {
    const refCheckboxes = Array.from(document.querySelectorAll(".ref-check"));
    if (window.FIRO_TOPLU_ANALIZ_AKTIF && Array.isArray(window.FIRO_TOPLU_REF_CHECK_IDS)) {
      applyBulkRefCheckSnapshot(refCheckboxes, window.FIRO_TOPLU_REF_CHECK_IDS);
    }
    const selectedMarketKeys = new Set(Array.from(document.querySelectorAll(".market-fetch-check:checked")).map(box => box.dataset.marketId));
    const allowAllMarkets = selectedMarketKeys.size === 0;
    document.querySelectorAll('[id^="ref"]').forEach(input => {
      if (input && "value" in input && input.id !== "refEvSahibi" && input.id !== "refDeplasman") input.value = "";
    });
    const evInput = document.getElementById("refEvSahibi");
    const depInput = document.getElementById("refDeplasman");
    const urlInput = document.getElementById("url");
    if (evInput) evInput.value = match.home;
    if (depInput) depInput.value = match.away;
    if (urlInput) urlInput.value = "https://www.iddaa.com/program";
    const inputKeys = [
      "MS1","MSX","MS2","IY1","IYX","IY2","KGVar","KGYok",
      "A05Alt","A05Ust","A15Alt","A15Ust","A25Alt","A25Ust","A35Alt","A35Ust","A45Alt","A45Ust","A55Alt","A55Ust",
      "IY05Alt","IY05Ust","IY15Alt","IY15Ust","TGA01","TGA23","TGA45","TGA6"
    ];
    const odds = match.odds && typeof match.odds === "object" ? match.odds : {};
    for (const key of inputKeys) {
      const input = document.getElementById("ref" + key);
      if (!input) continue;
      const allowed = allowAllMarkets || selectedMarketKeys.has(key);
      if (allowed && odds[key]) input.value = String(odds[key]);
    }
    if (window.FIRO_TOPLU_ANALIZ_AKTIF) window.FIRO_TOPLU_FILTR_KEYS = null;
    const available = inputKeys.filter(key => {
      const input = document.getElementById("ref" + key);
      return input && input.value && Number(input.value.replace(",", ".")) > 1;
    }).length;
    if (!available) throw new Error("İddaa.com bülteninde bu maç için seçili market oranı bulunamadı.");
    if (evInput) evInput.value = match.home;
    if (depInput) depInput.value = match.away;
    durumMesajiGoster("İddaa.com bülteninden " + available + " oran aktarıldı. Tarihsel analiz başlatılıyor...", "status-msg status-ok");
    if (status) status.textContent = "İddaa oranları aktarıldı · " + available + " oran · " + match.league;
    if (!options.silent) document.getElementById("macSonuclari")?.scrollIntoView({ behavior: "smooth", block: "start" });
    await eslestir(match);
  } catch (error) {
    if (status) status.textContent = "Maç seçimi tamamlanamadı";
    durumMesajiGoster("İddaa.com maç oranları aktarılamadı: " + error.message, "status-msg status-err");
  } finally {
    if (button) button.disabled = false;
  }
}