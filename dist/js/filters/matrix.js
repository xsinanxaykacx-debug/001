import { CSV_KUTU_MAP as csvLoaderKutuMap, aktifCsvKutulariniAl } from "../data/csv-loader.js?v=20261216-persist-clean-cache";
import { h } from "../core/dom.js";
import { FUTBOL_CSV_BASLIKLARI, HARIC_TUTULAN_SUTUNLAR, futbolBaslikMi } from "../data/csv-parser.js";

export { FUTBOL_CSV_BASLIKLARI, HARIC_TUTULAN_SUTUNLAR, futbolBaslikMi, aktifCsvKutulariniAl };

export let CSV_KUTU_MAP = csvLoaderKutuMap;
export function setCSVKutuMap(map = csvLoaderKutuMap) {
  if (map !== csvLoaderKutuMap) throw new TypeError("CSV_KUTU_MAP csv-loader ile aynı Map olmalı.");
  CSV_KUTU_MAP = csvLoaderKutuMap;
  window.CSV_KUTU_MAP = CSV_KUTU_MAP;
  return CSV_KUTU_MAP;
}
window.CSV_KUTU_MAP = CSV_KUTU_MAP;

export let KATEGORI_ACIK_DURUM = {};

function kategoriSiniflandir(baslik) {
  const b = String(baslik || "");
  if (/Korner|Kart/i.test(b)) return "korner_kart";
  if (/Maç Sonucu ve \(\d,\d\) Alt\/Üst/i.test(b)) return "ms_au";
  if (/İlk Yarı\/Maç Sonucu/i.test(b)) return "iyms";
  if (/^1\.\s*Yarı/i.test(b) || /1\.Yarı/i.test(b)) return "iy";
  if (/Maç Sonucu|Çifte Şans|Handikaplı Maç Sonucu|Maç Skoru/i.test(b)) return "ms";
  return "goller";
}

function kategoriToggle(key) {
  KATEGORI_ACIK_DURUM[key] = !KATEGORI_ACIK_DURUM[key];
  const item = document.querySelector(`.acc-item[data-kat="${key}"]`);
  if (!item) return;
  const acik = Boolean(KATEGORI_ACIK_DURUM[key]);
  item.classList.toggle("open", acik);
  item.querySelector(".acc-header")?.setAttribute("aria-expanded", String(acik));
}

function tumKategorileriAcKapat(acik) {
  document.querySelectorAll(".acc-item").forEach(item => {
    const key = item.getAttribute("data-kat");
    KATEGORI_ACIK_DURUM[key] = acik;
    item.classList.toggle("open", acik);
    item.querySelector(".acc-header")?.setAttribute("aria-expanded", String(acik));
  });
}

const ORAN_CEKIM_MARKETLERI_TUMU = [{"label":"İY 1","id":"chk_IY1"},{"label":"İY X","id":"chk_IYX"},{"label":"İY 2","id":"chk_IY2"},{"label":"İY 0.5 Alt","id":"chk_IY05Alt"},{"label":"İY 0.5 Üst","id":"chk_IY05Ust"},{"label":"İY 1.5 Alt","id":"chk_IY15Alt"},{"label":"İY 1.5 Üst","id":"chk_IY15Ust"},{"label":"MS 1","id":"chk_MS1"},{"label":"MS X","id":"chk_MSX"},{"label":"MS 2","id":"chk_MS2"},{"label":"TGA 0-1","id":"chk_TGA01"},{"label":"TGA 2-3","id":"chk_TGA23"},{"label":"TGA 4-5","id":"chk_TGA45"},{"label":"TGA 6+","id":"chk_TGA6"},{"label":"0.5 Alt","id":"chk_A05Alt"},{"label":"0.5 Üst","id":"chk_A05Ust"},{"label":"4.5 Alt","id":"chk_A45Alt"},{"label":"4.5 Üst","id":"chk_A45Ust"},{"label":"5.5 Alt","id":"chk_A55Alt"},{"label":"5.5 Üst","id":"chk_A55Ust"},{"label":"1.5 Alt","id":"chk_A15Alt"},{"label":"1.5 Üst","id":"chk_A15Ust"},{"label":"2.5 Alt","id":"chk_A25Alt"},{"label":"2.5 Üst","id":"chk_A25Ust"},{"label":"3.5 Alt","id":"chk_A35Alt"},{"label":"3.5 Üst","id":"chk_A35Ust"},{"label":"KG Var","id":"chk_KGVar"},{"label":"KG Yok","id":"chk_KGYok"},{"label":"1/1","id":"chk_IYMS11"},{"label":"1/X","id":"chk_IYMS1X"},{"label":"1/2","id":"chk_IYMS12"},{"label":"X/1","id":"chk_IYMSX1"},{"label":"X/X","id":"chk_IYMSXX"},{"label":"X/2","id":"chk_IYMSX2"},{"label":"2/1","id":"chk_IYMS21"},{"label":"2/X","id":"chk_IYMS2X"},{"label":"2/2","id":"chk_IYMS22"},{"label":"1 & 2.5 Alt","id":"chk_MS25_1Alt"},{"label":"X & 2.5 Alt","id":"chk_MS25_XAlt"},{"label":"2 & 2.5 Alt","id":"chk_MS25_2Alt"},{"label":"1 & 2.5 Üst","id":"chk_MS25_1Ust"},{"label":"X & 2.5 Üst","id":"chk_MS25_XUst"},{"label":"2 & 2.5 Üst","id":"chk_MS25_2Ust"},{"label":"1 & 1.5 Alt","id":"chk_MS15_1Alt"},{"label":"X & 1.5 Alt","id":"chk_MS15_XAlt"},{"label":"2 & 1.5 Alt","id":"chk_MS15_2Alt"},{"label":"1 & 1.5 Üst","id":"chk_MS15_1Ust"},{"label":"X & 1.5 Üst","id":"chk_MS15_XUst"},{"label":"2 & 1.5 Üst","id":"chk_MS15_2Ust"}];
const KALDIRILAN_PAZAR_IDLERI = new Set([
  "chk_IYMS11","chk_IYMS1X","chk_IYMS12","chk_IYMSX1","chk_IYMSXX","chk_IYMSX2","chk_IYMS21","chk_IYMS2X","chk_IYMS22",
  "chk_MS25_1Alt","chk_MS25_XAlt","chk_MS25_2Alt","chk_MS25_1Ust","chk_MS25_XUst","chk_MS25_2Ust",
  "chk_MS15_1Alt","chk_MS15_XAlt","chk_MS15_2Alt","chk_MS15_1Ust","chk_MS15_XUst","chk_MS15_2Ust"
]);
const ORAN_CEKIM_MARKETLERI = ORAN_CEKIM_MARKETLERI_TUMU.filter(market => !KALDIRILAN_PAZAR_IDLERI.has(market.id));

const ORAN_CSV_BASLIK_MAP = {
  "Maç Sonucu | 1": "MS1",
  "Maç Sonucu | X": "MSX",
  "Maç Sonucu | 2": "MS2",
  "İlk Yarı Sonucu | 1": "IY1",
  "İlk Yarı Sonucu | X": "IYX",
  "İlk Yarı Sonucu | 2": "IY2",
  "1. Yarı Sonucu | 1": "IY1",
  "1. Yarı Sonucu | X": "IYX",
  "1. Yarı Sonucu | 2": "IY2",
  "Karşılıklı Gol | Var": "KGVar",
  "Karşılıklı Gol | Yok": "KGYok",
  "0,5 Alt/Üst | Alt": "A05Alt",
  "0,5 Alt/Üst | Üst": "A05Ust",
  "1,5 Alt/Üst | Alt": "A15Alt",
  "1,5 Alt/Üst | Üst": "A15Ust",
  "2,5 Alt/Üst | Alt": "A25Alt",
  "2,5 Alt/Üst | Üst": "A25Ust",
  "3,5 Alt/Üst | Alt": "A35Alt",
  "3,5 Alt/Üst | Üst": "A35Ust",
  "4,5 Alt/Üst | Alt": "A45Alt",
  "4,5 Alt/Üst | Üst": "A45Ust",
  "5,5 Alt/Üst | Alt": "A55Alt",
  "5,5 Alt/Üst | Üst": "A55Ust",
  "1. Yarı 0,5 Alt/Üst | Alt": "IY05Alt",
  "1. Yarı 0,5 Alt/Üst | Üst": "IY05Ust",
  "1. Yarı 1,5 Alt/Üst | Alt": "IY15Alt",
  "1. Yarı 1,5 Alt/Üst | Üst": "IY15Ust",
  "Toplam Gol Aralığı | 0-1 Gol": "TGA01",
  "Toplam Gol Aralığı | 2-3 Gol": "TGA23",
  "Toplam Gol Aralığı | 4-5 Gol": "TGA45",
  "Toplam Gol Aralığı | 6+ Gol": "TGA6",
  "İlk Yarı/Maç Sonucu | 1/1": "IYMS11",
  "İlk Yarı/Maç Sonucu | 1/X": "IYMS1X",
  "İlk Yarı/Maç Sonucu | 1/2": "IYMS12",
  "İlk Yarı/Maç Sonucu | X/1": "IYMSX1",
  "İlk Yarı/Maç Sonucu | X/X": "IYMSXX",
  "İlk Yarı/Maç Sonucu | X/2": "IYMSX2",
  "İlk Yarı/Maç Sonucu | 2/1": "IYMS21",
  "İlk Yarı/Maç Sonucu | 2/X": "IYMS2X",
  "İlk Yarı/Maç Sonucu | 2/2": "IYMS22",
  "Maç Sonucu ve (2,5) Alt/Üst | 1 ve Alt": "MS25_1Alt",
  "Maç Sonucu ve (2,5) Alt/Üst | X ve Alt": "MS25_XAlt",
  "Maç Sonucu ve (2,5) Alt/Üst | 2 ve Alt": "MS25_2Alt",
  "Maç Sonucu ve (2,5) Alt/Üst | 1 ve Üst": "MS25_1Ust",
  "Maç Sonucu ve (2,5) Alt/Üst | X ve Üst": "MS25_XUst",
  "Maç Sonucu ve (2,5) Alt/Üst | 2 ve Üst": "MS25_2Ust",
  "Maç Sonucu ve (1,5) Alt/Üst | 1 ve Alt": "MS15_1Alt",
  "Maç Sonucu ve (1,5) Alt/Üst | X ve Alt": "MS15_XAlt",
  "Maç Sonucu ve (1,5) Alt/Üst | 2 ve Alt": "MS15_2Alt",
  "Maç Sonucu ve (1,5) Alt/Üst | 1 ve Üst": "MS15_1Ust",
  "Maç Sonucu ve (1,5) Alt/Üst | X ve Üst": "MS15_XUst",
  "Maç Sonucu ve (1,5) Alt/Üst | 2 ve Üst": "MS15_2Ust"
};
function csvBasligindanMarketId(baslik) {
  const key = ORAN_CSV_BASLIK_MAP[baslik];
  return key && ORAN_CEKIM_MARKETLERI_TUMU.some(m => m.id === "chk_" + key) ? key : "";
}

function filtreMatrisiniKur(ekBasliklar = []) {
  const container = document.getElementById("filtreKategorileri");
  if (!container) return;

  CSV_KUTU_MAP.clear();

  const metaKutular = [
    { type: "date-range", label: "Tarih Baş - Bit", id1: "dateStart", id2: "dateEnd" },
    { type: "text", label: "Sezon / Lig", id: "filterLig", ph: "Lig veya Sezon" },
    { type: "text", label: "Ev Sahibi", id: "filterEvSahibi", ph: "Ev Sahibi" },
    { type: "text", label: "Deplasman", id: "filterDeplasman", ph: "Deplasman" }
  ];

  metaKutular.push({ type: "text", label: "Min. Oran", id: "filterMinOdds", ph: "2,50" });

  const iySabit = [
    { type: "text", label: "İY Skor", id: "filterIYSKor", ph: "1-0" },
    { type: "select", label: "İY Sonuç", id: "filterIYSonuc", opts: [["", "Tümü"], ["1", "İY 1"], ["X", "İY X"], ["2", "İY 2"]] }
  ];

  const msSabit = [
    { type: "text", label: "MS Skor", id: "filterMSSkor", ph: "2-1" },
    { type: "select", label: "MS Sonuç", id: "filterMSSonuc", opts: [["", "Tümü"], ["1", "MS 1"], ["X", "MS X"], ["2", "MS 2"]] }
  ];

  const golSabit = [
    { type: "select", label: "2.5 Alt/Üst", id: "filter25AU", opts: [["", "Tümü"], ["Alt", "2.5 Alt"], ["Ust", "2.5 Üst"]] },
    { type: "select", label: "KG Var/Yok", id: "filterKG", opts: [["", "Tümü"], ["Var", "KG Var"], ["Yok", "KG Yok"]] },
    { type: "select", label: "Top. Gol", id: "filterToplamGol", opts: [["", "Tümü"], ["0-1", "0-1 Gol"], ["2-3", "2-3 Gol"], ["4-5", "4-5 Gol"], ["6+", "6+ Gol"]] }
  ];

  const kornerKartSabit = [
    { type: "text", label: "İY Korner", id: "filterIYKorner", ph: "4-1" },
    { type: "text", label: "MS Korner", id: "filterMSKorner", ph: "9-3" },
    { type: "text", label: "Sarı Kart", id: "filterSariKart", ph: "3-2" },
    { type: "text", label: "Kırmızı Kart", id: "filterKirmiziKart", ph: "0-1" }
  ];

  const dinamikBasliklar = Array.from(new Set([
    ...FUTBOL_CSV_BASLIKLARI,
    ...ekBasliklar.map(s => String(s || "").trim()).filter(Boolean)
  ])).filter(futbolBaslikMi);

  const gruplar = {
    iy: [...iySabit],
    ms: [...msSabit],
    iyms: [],
    goller: [...golSabit],
    ms_au: [],
    korner_kart: [...kornerKartSabit]
  };

  for (const baslik of dinamikBasliklar) {
    const k = kategoriSiniflandir(baslik);
    gruplar[k].push({ type: "csv", label: baslik });
  }

  const kategoriListesi = [
    { key: "meta", baslik: "1. Maç Metası (Tarih, Sezon, Lig, Takımlar)", kutular: metaKutular },
    { key: "iy", baslik: "2. İlk Yarı (İY)", kutular: gruplar.iy },
    { key: "ms", baslik: "3. Maç Sonu (MS)", kutular: gruplar.ms },
    { key: "iyms", baslik: "4. İlk Yarı / Maç Sonu (İY/MS)", kutular: gruplar.iyms },
    { key: "goller", baslik: "5. Goller & Takım Golleri", kutular: gruplar.goller },
    { key: "ms_au", baslik: "6. MS + Alt/Üst Sonuçları", kutular: gruplar.ms_au },
    { key: "korner_kart", baslik: "7. İY & MS Kornerler ve Sarı / Kırmızı Kartlar", kutular: gruplar.korner_kart }
  ];

  let kutuSayac = 0;
  const kategoriDugumleri = kategoriListesi.map(kat => {
    const isOpen = Boolean(KATEGORI_ACIK_DURUM[kat.key]);
    const cells = kat.kutular.map(cfg => {
      if (cfg.type === "date-range") return h("div", { className: "fcell fcell-date-range" }, h("label", { title: cfg.label }, cfg.label), h("div", { className: "fcell-pair" }, h("input", { type: "date", id: cfg.id1, min: "2010-01-01", max: "2030-12-31" }), h("input", { type: "date", id: cfg.id2, min: "2010-01-01", max: "2030-12-31" })));
      if (cfg.type === "text") return h("div", { className: "fcell" }, h("label", { title: cfg.label }, cfg.label), h("input", { type: "text", id: cfg.id, placeholder: cfg.ph || "" }));
      if (cfg.type === "select") return h("div", { className: "fcell" }, h("label", { title: cfg.label }, cfg.label), h("select", { id: cfg.id }, cfg.opts.map(([val, txt]) => h("option", { value: val }, txt))));
      const inputId = `csv_kutu_${kutuSayac++}`;
      const index = kutuSayac - 1;
      CSV_KUTU_MAP.set(inputId, cfg.label);
      const marketId = csvBasligindanMarketId(cfg.label) || `CSV_${index}`;
      const ariaLabel = `${cfg.label} oran\u0131n\u0131 analize dahil et`;
      return h("div", { className: "fcell" },
        h("div", { className: "fcell-label-row" },
          h("label", { title: cfg.label }, cfg.label),
          h("label", { className: "fcell-market-check", title: `${cfg.label} oran\u0131n\u0131 Ma\u00e7kolik'ten \u00e7ek ve analizde kullan` },
            h("input", { type: "checkbox", className: "ref-check market-fetch-check", id: `chk_csv_${index}`, "data-market-id": marketId, "data-market-label": cfg.label, "aria-label": ariaLabel }),
            h("span", {}, "Oran\u0131 \u00e7ek")
          )
        ),
        h("input", { type: "text", id: inputId, placeholder: "De\u011fer", title: cfg.label })
      );
    });
    return h("div", { className: `acc-item ${isOpen ? "open" : ""}`, "data-kat": kat.key },
      h("div", { className: "acc-header-row" },
        h("button", { type: "button", className: "acc-header", "aria-expanded": String(isOpen), "aria-controls": `acc-body-${kat.key}`, onClick: () => kategoriToggle(kat.key) },
          h("span", { className: "acc-left" }, h("span", { className: "acc-arrow" }, ">"), h("span", {}, kat.baslik)),
          h("span", { className: "acc-meta" }, `${kat.kutular.length} kutu`)
        )
      ),
      h("div", { className: "acc-body", id: `acc-body-${kat.key}` }, h("div", { className: "filter-grid-10" }, cells))
    );
  });
  container.replaceChildren(...kategoriDugumleri);
  // Saved filters are applied only by explicit user action, never during matrix rendering.
}



function tumTikleriAyarla(durum) {
  document.querySelectorAll("#filtreKategorileri .ref-check").forEach(cb => { cb.checked = durum; });
}

function tumMarketTikleriniSec() {
  tumTikleriAyarla(true);
}

function tumMarketTikleriniTemizle() {
  tumTikleriAyarla(false);
}

function isaretliMarketleriTemizle() {
  document.querySelectorAll("#filtreKategorileri .ref-check:checked").forEach(cb => {
    const cell = cb.closest(".fcell");
    const valueInput = cell?.querySelector('input[type="text"]');
    if (valueInput) valueInput.value = "";
    cb.checked = false;
  });
}

function ustFiltreleriTemizle() {
  ["dateStart", "dateEnd", "filterLig", "filterEvSahibi", "filterDeplasman", "filterIYSKor", "filterMSSkor", "filterIYSonuc", "filterMSSonuc", "filter25AU", "filterKG", "filterToplamGol", "filterIYKorner", "filterMSKorner", "filterSariKart", "filterKirmiziKart", "filterMinOdds"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  for (const inputId of CSV_KUTU_MAP.keys()) {
    const el = document.getElementById(inputId);
    if (el) el.value = "";
  }
}





export { kategoriSiniflandir, csvBasligindanMarketId, filtreMatrisiniKur, kategoriToggle, tumKategorileriAcKapat, tumTikleriAyarla, tumMarketTikleriniSec, tumMarketTikleriniTemizle, isaretliMarketleriTemizle, ustFiltreleriTemizle, ORAN_CEKIM_MARKETLERI, ORAN_CSV_BASLIK_MAP };
