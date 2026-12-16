import "../analysis/state.js";
// Faz 6: sonu? tablosu, filtre ve d??a aktarma render katman?.
let SINIR_CACHE_LISTE=null, SINIR_CACHE_BASLIKLAR="", SINIR_CACHE={};
function normalizeScoreHeader(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("tr-TR").replace(/[^a-z0-9]/g, "");
}
const SCORE_HEADER_ALIASES = {
  "İY Skor": ["İY Skor", "1y Skor", "1. Yarı Skor", "Ilk Yari Skor", "HT Skor"],
  "MS Skor": ["Ms Skor", "MS Skor", "Skor", "FT Skor", "Mac Sonucu Skor"]
};
function scoreSourceColumn(canonical) {
  const headers = window.CSV_COLS || [];
  for (const alias of SCORE_HEADER_ALIASES[canonical] || []) {
    const found = headers.find(header => normalizeScoreHeader(header) === normalizeScoreHeader(alias));
    if (found) return found;
  }
  return "";
}
function scoreDisplayColumns() {
  return ["İY Skor", "MS Skor"].filter(canonical => Boolean(scoreSourceColumn(canonical)));
}
function resultCellValue(row, column) {
  if (column === "İY Skor" || column === "MS Skor") {
    const source = scoreSourceColumn(column);
    return source ? (row[source] ?? "") : "";
  }
  return row[column] ?? "";
}
function resultColumns(sourceColumns) {
  const scoreAliases = new Set(Object.values(SCORE_HEADER_ALIASES).flat().map(normalizeScoreHeader));
  const base = sourceColumns.filter(column => !scoreAliases.has(normalizeScoreHeader(column)));
  const scores = scoreDisplayColumns();
  const fixed = ["Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman"];
  const selected = base.filter(column => fixed.includes(column) || window.ORAN_SUTUNLARI.includes(column) || window.aktifCsvKutulariniAl().some(item => item.baslik === column));
  return [...base.filter(column => fixed.includes(column)), ...scores, ...selected.filter(column => !fixed.includes(column))];
}
function statChipDurumunuGuncelle(aktifChip = null) {
  document.querySelectorAll(".stat-chip.clickable").forEach(chip => {
    const aktif = chip === aktifChip;
    chip.classList.toggle("active", aktif);
    chip.setAttribute("aria-pressed", String(aktif));
  });
}
export function satirKartFiltreyeUygunMu(row, filtre) {
  if (!filtre) return true;
  const [tip, deger] = filtre.split(":");
  const skorParcala = window.EXOR.score.skorParcala;
  const sonucKodu = window.EXOR.score.skorSonucKodu;
  const ms = skorParcala(row["Skor"]);
  const iy = skorParcala(row["İY Skor"]);
  if (!ms) return false;
  const [ev, dep] = ms;
  const msKod = sonucKodu(ev, dep);
  const iyKod = iy ? sonucKodu(iy[0], iy[1]) : "";
  const toplam = ev + dep;
  const golBilgi = window.EXOR.score.skorGolBilgisi(row["Skor"]);

  if (tip === "iy") return iyKod === deger;
  if (tip === "ms") return msKod === deger;
  if (tip === "au25") return golBilgi && golBilgi.au25 === deger;
  if (tip === "kg") return golBilgi && golBilgi.kg === deger;
  if (tip === "kg25ust") return ev > 0 && dep > 0 && toplam > 2;
  if (tip === "tga") return golBilgi && golBilgi.tga === deger;
  if (tip === "iyms") return iy && (iyKod + msKod) === deger;
  if (tip === "ms25") return (msKod + (toplam <= 2 ? "Alt" : "Ust")) === deger;
  if (tip === "ms15") return (msKod + (toplam <= 1 ? "Alt" : "Ust")) === deger;
  return true;
}

export function kartFiltrele(filtre, el) {
  if (window.AKTIF_KART_FILTRE === filtre) {
    kartFiltreSifirla();
    return;
  }
  window.AKTIF_KART_FILTRE = filtre;
  statChipDurumunuGuncelle(el);
  const btn = document.getElementById("btnKartTemizle");
  if (btn) btn.style.display = "inline-flex";
  window.GORUNEN_ESLESENLER = window.TUM_ESLESENLER.filter(r => satirKartFiltreyeUygunMu(r, window.AKTIF_KART_FILTRE));
  window.analizPaneliniGuncelle(window.GORUNEN_ESLESENLER);
  window.GUNCEL_SAYFA = 1;
  cizSayfa();
  const sayacEl = document.getElementById("sayac");
  if (sayacEl) sayacEl.textContent = `— ${window.GORUNEN_ESLESENLER.length} / ${window.TUM_ESLESENLER.length} maç`;
}

export function eslesenMaclariTemizle() {
  // Yalnızca Eşleşen Maçlar kartının sonuçlarını temizle; oran girişlerine dokunma.
  window.TUM_ESLESENLER = [];
  window.GORUNEN_ESLESENLER = [];
  window.SON_ARAMA_ORAN_ESLESTIRMESI = false;
  const heatmapPanel = document.getElementById("scoreHeatmapPanel");
  if (heatmapPanel) heatmapPanel.style.display = "none";
  window.AKTIF_KART_FILTRE = "";
  window.SIRALAMA_SUTUN = "";
  window.SIRALAMA_YON = 1;
  window.GUNCEL_SAYFA = 1;

  const tbody = document.querySelector("#sonucTablosu tbody");
  if (tbody) tbody.replaceChildren();
  const thead = document.getElementById("theadRow");
  if (thead) thead.replaceChildren();
  const sayac = document.getElementById("sayac");
  if (sayac) sayac.textContent = "";

  statChipDurumunuGuncelle();
  const filtreBtn = document.getElementById("btnKartTemizle");
  if (filtreBtn) filtreBtn.style.display = "none";

  // İstatistikler paneli sabit DOM alanları içerir; çocuklarını silmek
  // sonraki analizde hesaplaIstatistik() erişimlerini null bırakır.
  ["istatistikler", "veriKapsami", "oranFrekans", "matchRecommendations", "commonMarketMatches", "marketAnalysisCards", "aiPredictionPanel"].forEach(id => {
    const panel = document.getElementById(id);
    if (!panel) return;
    if (id !== "istatistikler") panel.replaceChildren();
    panel.style.display = "none";
  });
  const steppedPanel = document.getElementById("steppedOddsAnalysis");
  if (steppedPanel) steppedPanel.remove();

  const pagination = document.getElementById("sayfalama");
  if (pagination) pagination.style.display = "none";
  const durum = document.getElementById("durum");
  window.durumMesajiGoster("");
}

export function kartFiltreSifirla() {
  window.AKTIF_KART_FILTRE = "";
  statChipDurumunuGuncelle();
  const btn = document.getElementById("btnKartTemizle");
  if (btn) btn.style.display = "none";
  window.GORUNEN_ESLESENLER = [...window.TUM_ESLESENLER];
  window.analizPaneliniGuncelle(window.GORUNEN_ESLESENLER);
  window.GUNCEL_SAYFA = 1;
  cizSayfa();
  const sayacEl = document.getElementById("sayac");
  if (sayacEl) sayacEl.textContent = `— ${window.TUM_ESLESENLER.length} maç`;
}

export function sutunSirala(kolon) {
  if (window.SIRALAMA_SUTUN === kolon) {
    window.SIRALAMA_YON *= -1;
  } else {
    window.SIRALAMA_SUTUN = kolon;
    window.SIRALAMA_YON = 1;
  }
  window.GORUNEN_ESLESENLER.sort((a, b) => {
    const va = kolon === "Eşleşme" ? (a["__eslesmeEtiketi"] ?? "") : resultCellValue(a, kolon);
    const vb = kolon === "Eşleşme" ? (b["__eslesmeEtiketi"] ?? "") : resultCellValue(b, kolon);
    const na = parseFloat(String(va).replace(",", "."));
    const nb = parseFloat(String(vb).replace(",", "."));
    if (!isNaN(na) && !isNaN(nb) && String(va).trim() !== "" && String(vb).trim() !== "") {
      return (na - nb) * window.SIRALAMA_YON;
    }
    return String(va).localeCompare(String(vb), "tr-TR") * window.SIRALAMA_YON;
  });
  window.GUNCEL_SAYFA = 1;
  cizSayfa();
}

export function istatistikKutulariniRenklendir() {
  const siniflar = ["chip-kirmizi", "chip-turuncu", "chip-yesil"];
  document.querySelectorAll(".stats-chips").forEach(grup => {
    const kartlar = Array.from(grup.querySelectorAll(".stat-chip.clickable")).map(chip => {
      chip.classList.remove("chip-kirmizi", "chip-turuncu", "chip-yesil");
      const sayiSpan = chip.querySelector("span:first-of-type");
      const deger = Number(sayiSpan ? sayiSpan.textContent.trim() : 0);
      return { chip, deger: isNaN(deger) ? 0 : deger };
    });

    const benzersizYuksekler = Array.from(
      new Set(kartlar.filter(k => k.deger > 0).map(k => k.deger))
    ).sort((a, b) => b - a).slice(0, 3);

    kartlar.forEach(k => {
      const sira = benzersizYuksekler.indexOf(k.deger);
      if (sira !== -1 && siniflar[sira]) {
        k.chip.classList.add(siniflar[sira]);      }
    });
  });
}
export function oranRenkSinifiBul(val, minVal, maxVal) {
  if (isNaN(val) || minVal === null || maxVal === null) return "";
  if (maxVal <= minVal) return "oran-turuncu";
  const oranKonum = (val - minVal) / (maxVal - minVal);
  if (oranKonum <= 0.25) return "oran-mavi";
  if (oranKonum <= 0.50) return "oran-yesil";
  if (oranKonum <= 0.75) return "oran-turuncu";
  return "oran-kirmizi";
}
export function cizSayfa() {
  const tbody = document.querySelector("#sonucTablosu tbody");
  tbody.replaceChildren();

  const toplamSayfa = Math.ceil(window.GORUNEN_ESLESENLER.length / window.SAYFA_BASI) || 1;
  if (window.GUNCEL_SAYFA > toplamSayfa) window.GUNCEL_SAYFA = toplamSayfa;

  const start = (window.GUNCEL_SAYFA - 1) * window.SAYFA_BASI;
  const end = start + window.SAYFA_BASI;
  const sayfaVerisi = window.GORUNEN_ESLESENLER.slice(start, end);

  const aktifBaslikAdlari = window.aktifCsvKutulariniAl().map(k => k.baslik);
  const temelGoster = resultColumns(window.CSV_COLS || []);
  const goster = window.SON_ARAMA_ORAN_ESLESTIRMESI ? ["Eşleşme", "Ortalama Oran Farkı", ...temelGoster] : temelGoster;

  const cacheBasliklari = [...window.ORAN_SUTUNLARI, ...aktifBaslikAdlari].join("|");
  if (SINIR_CACHE_LISTE !== window.GORUNEN_ESLESENLER || SINIR_CACHE_BASLIKLAR !== cacheBasliklari) {
    SINIR_CACHE = {};
    for (const c of [...new Set([...window.ORAN_SUTUNLARI, ...aktifBaslikAdlari])]) {
      let min = Infinity, max = -Infinity;
      for (const row of window.GORUNEN_ESLESENLER) {        const n = parseFloat(String(row[c] ?? "").replace(",", "."));
        if (Number.isFinite(n)) { if (n < min) min = n; if (n > max) max = n; }
      }
      if (min !== Infinity && max !== -Infinity) SINIR_CACHE[c] = { min, max };
    }
    SINIR_CACHE_LISTE = window.GORUNEN_ESLESENLER; SINIR_CACHE_BASLIKLAR = cacheBasliklari;
  }
  const sutunSinirlari = SINIR_CACHE;

  for (const row of sayfaVerisi) {
    const tr = tbody.insertRow();
    for (const c of goster) {
      const td = tr.insertCell();
      const hamDeger = c === "Eşleşme" ? (row["__eslesmeEtiketi"] ?? "") : c === "Ortalama Oran Farkı" ? (Number.isFinite(row["__oranFarki"]) ? row["__oranFarki"].toFixed(3) : "—") : resultCellValue(row, c);
      td.textContent = hamDeger;
      td.dataset.column = c;
      if (String(hamDeger).length > 0) td.title = String(hamDeger);
      if (window.ORAN_SUTUNLARI.includes(c) || aktifBaslikAdlari.includes(c)) {
        const sayisal = parseFloat(String(hamDeger).replace(",", "."));
        const sinir = sutunSinirlari[c];
        if (!isNaN(sayisal) && sinir) {
          td.className = `oran ${oranRenkSinifiBul(sayisal, sinir.min, sinir.max)}`;        } else {
          td.className = "oran";
        }
      }
    }
  }

  if (window.GORUNEN_ESLESENLER.length > window.SAYFA_BASI) {
    document.getElementById("sayfalama").style.display = "flex";
    document.getElementById("sayfaBilgi").textContent = `Sayfa ${window.GUNCEL_SAYFA} / ${toplamSayfa}`;
    document.getElementById("btnPrev").disabled = (window.GUNCEL_SAYFA === 1);
    document.getElementById("btnNext").disabled = (window.GUNCEL_SAYFA === toplamSayfa);
  } else {
    document.getElementById("sayfalama").style.display = "none";
  }
}

export function sayfaDegistir(yon) {
  window.GUNCEL_SAYFA += yon;
  cizSayfa();
}

export function indirCSV() {
  const liste = window.GORUNEN_ESLESENLER.length > 0 ? window.GORUNEN_ESLESENLER : window.TUM_ESLESENLER;
  if (liste.length === 0) { alert("İndirilecek maç yok."); return; }

  const aktifBaslikAdlari = window.aktifCsvKutulariniAl().map(k => k.baslik);
  const temelGoster = window.CSV_COLS.filter(c =>
    ["Tarih","Saat","Lig/Sezon","Ev Sahibi","Deplasman","İY Skor","Skor"].includes(c) ||
    window.ORAN_SUTUNLARI.includes(c) ||
    aktifBaslikAdlari.includes(c)
  );
  const goster = window.SON_ARAMA_ORAN_ESLESTIRMESI ? ["Eşleşme", "Ortalama Oran Farkı", ...temelGoster] : temelGoster;

  let csvIcerik = goster.join(";") + "\n";
  for (const row of liste) {
    const satir = goster.map(c => {
      const deger = c === "Eşleşme" ? (row["__eslesmeEtiketi"] ?? "") : c === "Ortalama Oran Farkı" ? (Number.isFinite(row["__oranFarki"]) ? row["__oranFarki"].toFixed(3) : "—") : (row[c] ?? "");
      return `"${String(deger).replace(/"/g, '""')}"`;
    }).join(";");
    csvIcerik += satir + "\n";
  }

  const blob = new Blob(["\uFEFF" + csvIcerik], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "oran_eslesmeleri.csv";
  link.click();
}

export function temizle() {
  document.querySelectorAll('input[type="text"]:not(#url)').forEach(el => el.value = "");
  document.querySelectorAll('input[type="number"]').forEach(el => el.value = "");
  document.querySelectorAll('input[type="date"]').forEach(el => el.value = "");
  document.querySelectorAll('select').forEach(el => el.value = "");
  document.querySelectorAll('input[type="checkbox"]').forEach(el => el.checked = false);
  statChipDurumunuGuncelle();
  document.querySelectorAll(".stat-chip.clickable").forEach(k => k.classList.remove("chip-kirmizi", "chip-turuncu", "chip-yesil"));
  const btnKartTemizle = document.getElementById("btnKartTemizle");
  if (btnKartTemizle) btnKartTemizle.style.display = "none";
  const ozetBar = document.getElementById("refOzetBar");
  if (ozetBar) { ozetBar.style.display = "none"; ozetBar.replaceChildren(); }
  window.durumMesajiGoster("");
  document.querySelector("#sonucTablosu tbody").replaceChildren();
  document.getElementById("theadRow").replaceChildren();
  const sayacEl = document.getElementById("sayac");
  if (sayacEl) sayacEl.textContent = "";
  const statisticsPanel = document.getElementById("istatistikler");
  if (statisticsPanel) statisticsPanel.hidden = true;
  document.getElementById("genelBakis").style.display = "";
  const marketCards = document.getElementById("marketAnalysisCards");
  if (marketCards) { marketCards.replaceChildren(); marketCards.style.display = "none"; }
  const recommendationPanel = document.getElementById("matchRecommendations");
  if (recommendationPanel) { recommendationPanel.replaceChildren(); recommendationPanel.style.display = "none"; }

  // Ortak market ve kademeli oran analizlerini de ana Temizle işlemine dahil et.
  const commonMarketPanel = document.getElementById("commonMarketMatches");
  if (commonMarketPanel) {
    commonMarketPanel.replaceChildren();
    commonMarketPanel.style.display = "none";
  }
  const steppedOddsPanel = document.getElementById("steppedOddsAnalysis");
  if (steppedOddsPanel) steppedOddsPanel.remove();
  try {
    localStorage.removeItem("firo_kademeli_oran_analizleri_v1");
  } catch (storageError) {
    console.warn("Kademeli analiz geçmişi temizlenemedi:", storageError);
  }

  document.getElementById("sayfalama").style.display = "none";
  window.TUM_ESLESENLER = [];
  window.GORUNEN_ESLESENLER = [];
  window.AKTIF_KART_FILTRE = "";
  window.SIRALAMA_SUTUN = "";
  window.SIRALAMA_YON = 1;
  window.GUNCEL_SAYFA = 1;
}
