import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM(`<!doctype html><body>
  <div id="bulkStatus"></div>
  <div id="bulkToolbar"></div>
  <button id="bulkAnalyzeBtn"></button>
  <div id="bulkProgress" hidden></div>
  <div id="bulkRecommendations"></div>
  <input id="refMS1" value="2,10">
  <input id="refA25Ust" value="1.95">
  <input id="refIYMS1X" value="3.20">
  <input id="refKGVar" value="1">
  <input class="bulletin-pick" type="checkbox" checked>
  <input class="bulletin-pick" type="checkbox" checked>
</body>`, { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.alert = message => { globalThis.lastAlert = message; };

const bulletin = await import("../dist/js/mackolik/bulletin.js");

function makeRow({ id = "m1", state = 0, status = "", sport = 1 } = {}) {
  const row = Array(37).fill("");
  row[0] = id;
  row[2] = "Ev Takımı";
  row[4] = "Deplasman";
  row[5] = state;
  row[6] = status;
  row[16] = "9:05";
  row[18] = "2,10";
  row[19] = "3.20";
  row[20] = "4.50";
  row[21] = "1.85";
  row[22] = "1.95";
  row[23] = sport;
  row[35] = "17/12/2026";
  row[36] = ["", "Türkiye", "", "Süper Lig"];
  return row;
}

test("bulk odds reader maps market choices to normalized input values", () => {
  assert.equal(bulletin.mackolikTopluOranOku("MS · Maç Sonucu", "1"), 2.1);
  assert.equal(bulletin.mackolikTopluOranOku("2,5 Alt / Üst", "Üst"), 1.95);
  assert.equal(bulletin.mackolikTopluOranOku("İY / MS", "1/X"), 3.2);
  assert.equal(bulletin.mackolikTopluOranOku("KG · Karşılıklı Gol", "Var"), null);
  assert.equal(bulletin.mackolikTopluOranOku("Tanımsız Market", "1"), null);
});

test("sample size labels cover all confidence boundaries", () => {
  assert.equal(bulletin.firoOrneklemDegerlendir(0).level, "insufficient");
  assert.equal(bulletin.firoOrneklemDegerlendir(29).level, "insufficient");
  assert.equal(bulletin.firoOrneklemDegerlendir(30).level, "low");
  assert.equal(bulletin.firoOrneklemDegerlendir(100).level, "medium");
  assert.equal(bulletin.firoOrneklemDegerlendir(300).level, "good");
  assert.equal(bulletin.firoOrneklemDegerlendir(1000).level, "strong");
  assert.equal(bulletin.firoOrneklemDegerlendir("x").level, "insufficient");
});

test("Maçkolik row parser rejects invalid sports and maps match, league and odds fields", () => {
  assert.equal(bulletin.mackolikSatirMaciniHazirla(null), null);
  assert.equal(bulletin.mackolikSatirMaciniHazirla(makeRow({ sport: 2 })), null);
  const match = bulletin.mackolikSatirMaciniHazirla(makeRow());
  assert.equal(match.id, "m1");
  assert.equal(match.home, "Ev Takımı");
  assert.equal(match.away, "Deplasman");
  assert.equal(match.league, "Türkiye · Süper Lig");
  assert.equal(match.time, "9:05");
  assert.equal(match.state, "Başlamadı");
  assert.deepEqual(match.odds, { MS1: "2.10", MSX: "3.20", MS2: "4.50", A25Alt: "1.85", A25Ust: "1.95" });
});

test("Maçkolik row parser distinguishes live and finished match states", () => {
  const live = bulletin.mackolikSatirMaciniHazirla(makeRow({ id: "live", state: 1, status: "34'" }));
  const finished = bulletin.mackolikSatirMaciniHazirla(makeRow({ id: "done", state: 4, status: "MS" }));
  const postponed = bulletin.mackolikSatirMaciniHazirla(makeRow({ id: "postponed", state: 0, status: "Ert." }));
  assert.equal(live.live, true);
  assert.equal(live.finished, false);
  assert.equal(live.state, "34'");
  assert.equal(finished.live, false);
  assert.equal(finished.finished, true);
  assert.equal(finished.state, "Bitti");
  assert.equal(postponed.finished, true);
});

test("Maçkolik time normalization handles padded and malformed values", () => {
  assert.equal(bulletin.mackolikSaatNormalize("9:05"), "09:05");
  assert.equal(bulletin.mackolikSaatNormalize("19:45:30"), "19:45");
  assert.equal(bulletin.mackolikSaatNormalize("başlama saati yok"), "");
  assert.equal(bulletin.mackolikSaatNormalize(null), "");
});

test("bulk selection enforces the 25-match limit and updates toolbar state", () => {
  const selected = new Set(Array.from({ length: 25 }, (_, index) => "m" + index));
  bulletin.setMackolikSeciliMaclar(selected);
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = true;
  bulletin.mackolikBultenSecimDegistir({ id: "m26" }, checkbox);
  assert.equal(checkbox.checked, false);
  assert.equal(bulletin.MACKOLIK_SECILI_MACLAR.size, 25);
  assert.match(document.getElementById("bulkStatus").textContent, /En fazla 25/);

  checkbox.checked = false;
  bulletin.mackolikBultenSecimDegistir({ id: "m0" }, checkbox);
  assert.equal(bulletin.MACKOLIK_SECILI_MACLAR.size, 24);
  assert.equal(document.getElementById("bulkAnalyzeBtn").disabled, false);
  assert.match(document.getElementById("bulkAnalyzeBtn").textContent, /24/);
});

test("clearing bulk selection synchronizes checkboxes, toolbar, progress and optional results", () => {
  bulletin.setMackolikSeciliMaclar(new Set(["m1", "m2"]));
  bulletin.setMackolikTopluAnalizSonuclari([{ match: { id: "m1" } }]);
  document.getElementById("bulkToolbar").style.display = "flex";
  document.getElementById("bulkAnalyzeBtn").disabled = false;
  document.getElementById("bulkProgress").hidden = false;

  bulletin.mackolikBultenSecimleriniTemizle({ clearResults: false });
  assert.equal(bulletin.MACKOLIK_SECILI_MACLAR.size, 0);
  assert.ok([...document.querySelectorAll(".bulletin-pick")].every(node => !node.checked));
  assert.equal(document.getElementById("bulkToolbar").style.display, "none");
  assert.equal(document.getElementById("bulkAnalyzeBtn").disabled, true);
  assert.equal(document.getElementById("bulkProgress").hidden, true);
  assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI.length, 1);

  bulletin.mackolikBultenSecimleriniTemizle();
  assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI.length, 0);
});

test("bulk duration formatter handles seconds, minutes and negative elapsed time", () => {
  assert.equal(bulletin.formatMackolikTopluSure(1000, 2500), "0 dk 01,5 sn");
  assert.equal(bulletin.formatMackolikTopluSure(0, 125000), "2 dk 05,0 sn");
  assert.equal(bulletin.formatMackolikTopluSure(100, 50), "0 dk 00,0 sn");
});

test("bulk Excel export reports empty results and missing XLSX dependency", () => {
  bulletin.setMackolikTopluAnalizSonuclari([]);
  bulletin.mackolikTopluXlsxIndir();
  assert.match(globalThis.lastAlert, /İndirilecek toplu analiz/);
  bulletin.setMackolikTopluAnalizSonuclari([{ match: { id: "m1" } }]);
  bulletin.mackolikTopluXlsxIndir();
  assert.match(globalThis.lastAlert, /Excel dışa aktarma bileşeni/);
});


test("single bulletin analysis transfers only explicitly selected market odds", async () => {
  for (const [id, value] of [
    ["refEvSahibi", ""], ["refDeplasman", ""], ["url", ""], ["durum", ""]
  ]) {
    if (!document.getElementById(id)) {
      const node = document.createElement(id === "durum" ? "div" : "input");
      node.id = id;
      node.value = value;
      document.body.appendChild(node);
    }
  }
  const marketCheck = document.createElement("input");
  marketCheck.type = "checkbox";
  marketCheck.className = "market-fetch-check";
  marketCheck.dataset.marketId = "MS1";
  marketCheck.checked = true;
  document.body.appendChild(marketCheck);
  const button = document.createElement("button");
  globalThis.eslestir = async match => { globalThis.lastAnalyzedMatch = match; };

  try {
    await bulletin.mackolikBultenMaciniSec({
      id: "single-1", home: "Ev", away: "Dep", league: "Lig",
      odds: { MS1: "2.15", MSX: "3.20" }
    }, button, { silent: true });
    assert.equal(button.disabled, false);
    assert.equal(document.getElementById("refMS1").value, "2.15");
    assert.equal(document.getElementById("refMSX")?.value || "", "");
    assert.equal(document.getElementById("refEvSahibi").value, "Ev");
    assert.equal(document.getElementById("refDeplasman").value, "Dep");
    assert.equal(globalThis.lastAnalyzedMatch.id, "single-1");
    assert.match(document.getElementById("bulletinStatus")?.textContent || document.getElementById("durum").textContent, /oran aktarıldı/);
  } finally {
    delete globalThis.eslestir;
    delete globalThis.lastAnalyzedMatch;
    marketCheck.remove();
  }
});

test("single bulletin analysis reports missing selected odds and always re-enables its button", async () => {
  const status = document.getElementById("bulletinStatus") || document.createElement("div");
  status.id = "bulletinStatus";
  if (!status.isConnected) document.body.appendChild(status);
  const button = document.createElement("button");
  button.disabled = false;
  await bulletin.mackolikBultenMaciniSec({
    id: "empty-odds", home: "Ev", away: "Dep", league: "Lig", odds: {}
  }, button, { silent: true });
  assert.equal(button.disabled, false);
  assert.match(status.textContent, /oranı bulunamadı/);
});


test("bulletin renderer groups leagues, sorts kickoff times, shows odds changes and selected states", () => {
  document.getElementById("bulletinList")?.remove();
  document.getElementById("bulletinStatus")?.remove();
  document.getElementById("bulletinLeagueFilter")?.remove();
  const list = document.createElement("div");
  list.id = "bulletinList";
  const status = document.createElement("div");
  status.id = "bulletinStatus";
  const league = document.createElement("select");
  league.id = "bulletinLeagueFilter";
  league.innerHTML = '<option value="">All</option><option value="Lig A" selected>Lig A</option>';
  league.value = "Lig A";
  document.body.append(list, status, league);
  bulletin.setMackolikSeciliMaclar(new Set(["a-late"]));
  bulletin.setMackolikBultenMaclari([
    {
      id: "a-late", home: "Ev 2", away: "Dep 2", league: "Lig A",
      date: "17/12/2026", time: "20:30", odds: { MS1: "2.20", MSX: "3.10", MS2: "4.00" },
      oddsChanges: { MS1: { direction: "up", from: "2.10", to: "2.20" } }
    },
    {
      id: "a-early", home: "Ev 1", away: "Dep 1", league: "Lig A",
      date: "17/12/2026", time: "19:00", live: true,
      odds: { MS1: "1.80" }
    },
    {
      id: "b-other", home: "Other", away: "Other 2", league: "Lig B",
      date: "17/12/2026", time: "18:00", odds: {}
    }
  ]);
  bulletin.mackolikBulteniniGoster();
  const matches = [...list.querySelectorAll(".bulletin-match")];
  assert.equal(matches.length, 2);
  assert.match(matches[0].textContent, /Ev 1 - Dep 1/);
  assert.ok(matches[0].classList.contains("is-live"));
  assert.match(matches[0].querySelector(".bulletin-match-live").textContent, /Canlı/);
  assert.match(matches[1].querySelector(".odds-up").textContent, /2.10 → 2.20/);
  assert.equal(matches[1].querySelector(".bulletin-pick").checked, true);
  assert.match(status.textContent, /3 futbol maçı · Gösterilen 2/);
  assert.equal(list.querySelectorAll(".bulletin-group").length, 1);
});

test("bulletin renderer distinguishes an empty bulletin from a filter with no matches", () => {
  document.getElementById("bulletinList")?.remove();
  document.getElementById("bulletinStatus")?.remove();
  document.getElementById("bulletinLeagueFilter")?.remove();
  const list = document.createElement("div");
  list.id = "bulletinList";
  const status = document.createElement("div");
  status.id = "bulletinStatus";
  document.body.append(list, status);
  bulletin.setMackolikBultenMaclari([]);
  bulletin.mackolikBulteniniGoster();
  assert.match(list.textContent, /Seçilen tarihte listelenecek futbol maçı bulunamadı/);
  bulletin.setMackolikBultenMaclari([
    { id: "one", home: "Ev", away: "Dep", league: "Lig A", time: "20:00", date: "17/12/2026", odds: {} }
  ]);
  const league = document.createElement("select");
  league.id = "bulletinLeagueFilter";
  const option = document.createElement("option");
  option.value = "Lig B";
  option.textContent = "Lig B";
  league.appendChild(option);
  document.body.appendChild(league);
  if (!league.querySelector('option[value="Lig B"]')) {
    const option = document.createElement("option");
    option.value = "Lig B";
    option.textContent = "Lig B";
    league.appendChild(option);
  }
  league.value = "Lig B";
  bulletin.mackolikBulteniniGoster();
  assert.match(list.textContent, /Seçilen lig ve saat aralığında maç bulunamadı/);
});

test("bulletin live refresh controls update the button and badge state", () => {
  const button = document.createElement("button");
  button.id = "bulletinLiveToggle";
  const badge = document.createElement("div");
  badge.id = "bulletinLiveBadge";
  const label = document.createElement("span");
  label.className = "bulletin-live-label";
  badge.appendChild(label);
  document.body.append(button, badge);
  bulletin.setMackolikBultenMaclari([
    { id: "live-test", home: "Ev", away: "Dep", league: "Lig", odds: {} }
  ]);
  bulletin.mackolikCanliGuncellemeyiBaslat();
  assert.equal(button.textContent, "Durdur");
  assert.equal(label.textContent, "Canlı");
  assert.equal(badge.classList.contains("is-paused"), false);
  bulletin.mackolikCanliGuncellemeyiDurdur();
  assert.equal(button.textContent, "Başlat");
  assert.equal(label.textContent, "Duraklatıldı");
  assert.equal(badge.classList.contains("is-paused"), true);
});

test("bulk Excel export builds workbook and writes it to the selected EXOR folder", async () => {
  const originalXlsx = globalThis.XLSX;
  const originalStorage = globalThis.EXORStorage;
  const writes = [];
  const sheets = [];
  const workbook = { SheetNames: [], Sheets: {} };
  globalThis.XLSX = {
    utils: {
      aoa_to_sheet: rows => ({ rows }),
      book_new: () => workbook,
      book_append_sheet: (wb, sheet, name) => { sheets.push({ sheet, name }); wb.SheetNames.push(name); },
      encode_range: range => range
    },
    write: (wb, options) => { writes.push({ wb, options }); return new Uint8Array([1, 2, 3]); }
  };
  globalThis.EXORStorage = {
    ready: true,
    writeBlob: async (path, blob) => { writes.push({ path, blob }); },
    status: message => { globalThis.lastStorageStatus = message; }
  };
  bulletin.setMackolikTopluAnalizSonuclari([{
    match: { date: "17/12/2026", time: "20:00", league: "Lig", home: "Ev", away: "Dep" },
    recommendations: [], allRecommendations: [], aiPrediction: null
  }]);
  try {
    bulletin.mackolikTopluXlsxIndir();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(sheets.length, 2);
    assert.equal(sheets[0].name, "Toplu Analiz");
    assert.equal(sheets[1].name, "Açıklamalar");
    assert.equal(writes[0].options.bookType, "xlsx");
    assert.match(writes[1].path, /^KAYITLAR\/EXCEL\/toplu_mac_analizi_.*\.xlsx$/);
    assert.ok(writes[1].blob.size > 0);
    assert.match(globalThis.lastStorageStatus, /Excel kaydedildi/);
  } finally {
    globalThis.XLSX = originalXlsx;
    globalThis.EXORStorage = originalStorage;
    delete globalThis.lastStorageStatus;
  }
});

test("bulk Excel export refuses to write when the EXOR folder is not connected", () => {
  const originalXlsx = globalThis.XLSX;
  const originalStorage = globalThis.EXORStorage;
  globalThis.XLSX = {
    utils: {
      aoa_to_sheet: rows => ({ rows }),
      book_new: () => ({}),
      book_append_sheet: () => {},
      encode_range: range => range
    },
    write: () => new Uint8Array([1])
  };
  globalThis.EXORStorage = { ready: false };
  bulletin.setMackolikTopluAnalizSonuclari([{
    match: { date: "", time: "", league: "", home: "Ev", away: "Dep" },
    recommendations: [], allRecommendations: [], aiPrediction: null
  }]);
  try {
    bulletin.mackolikTopluXlsxIndir();
    assert.match(globalThis.lastAlert, /Kayıt klasörünü bağla/);
  } finally {
    globalThis.XLSX = originalXlsx;
    globalThis.EXORStorage = originalStorage;
  }
});


test("bulletin fetch fills today's date, loads matches and starts live refresh", async () => {
  for (const id of ["bulletinList","bulletinStatus","bulletinDate","bulletinLoadBtn","bulletinLastUpdated","bulletinLiveToggle","bulletinLiveBadge","bulletinLeagueFilter","bulletinLeagueOptions","bulletinFilters"]) document.getElementById(id)?.remove();
  const filterWrap = document.createElement("div");
  filterWrap.id = "bulletinFilters";
  const leagueFilter = document.createElement("select");
  leagueFilter.id = "bulletinLeagueFilter";
  filterWrap.appendChild(leagueFilter);
  document.body.appendChild(filterWrap);
  bulletin.setMackolikBultenMaclari([]);
  bulletin.mackolikBultenFiltreleriniKur();
  const list = document.createElement("div");
  list.id = "bulletinList";
  const status = document.createElement("div");
  status.id = "bulletinStatus";
  const date = document.createElement("input");
  date.id = "bulletinDate";
  const button = document.createElement("button");
  button.id = "bulletinLoadBtn";
  const updated = document.createElement("div");
  updated.id = "bulletinLastUpdated";
  const liveButton = document.createElement("button");
  liveButton.id = "bulletinLiveToggle";
  const liveBadge = document.createElement("div");
  liveBadge.id = "bulletinLiveBadge";
  const liveLabel = document.createElement("span");
  liveLabel.className = "bulletin-live-label";
  liveBadge.appendChild(liveLabel);
  document.body.append(list, status, date, button, updated, liveButton, liveBadge);
  const now = new Date();
  const eventDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const event = {
    sid: 1, i: 99123, hn: "Ev Takımı", an: "Deplasman", d: Math.floor(eventDate.getTime() / 1000),
    ci: 77, s: 0, m: [{ t: 1, st: 1, o: [
      { n: "1", odd: "2.10" }, { n: "0", odd: "3.20" }, { n: "2", odd: "4.50" }
    ] }]
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    const url = new URL(String(input), "http://localhost");
    const path = decodeURIComponent(url.searchParams.get("path") || "");
    let data = [];
    if (path === "/sportsbook/competitions") data = [{ i: 77, n: "Süper Lig", cid: "TR" }];
    else if (path.startsWith("/sportsbook/events?st=1&type=0")) data = { events: [event] };
    else if (path.startsWith("/sportsbook/events?st=1&type=1")) data = { events: [] };
    return { ok: true, json: async () => ({ isSuccess: true, data }) };
  };
  try {
    await bulletin.mackolikBulteniniCek({ silent: true });
    assert.match(date.value, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(list.textContent, /Ev Takımı - Deplasman/);
    assert.match(status.textContent, /1 futbol maçı/);
    assert.notEqual(updated.textContent, "");
    assert.equal(button.disabled, false);
    assert.equal(liveButton.textContent, "Durdur");
    assert.equal(liveLabel.textContent, "Canlı");
  } finally {
    bulletin.mackolikCanliGuncellemeyiDurdur();
    globalThis.fetch = originalFetch;
  }
});

test("silent bulletin refresh preserves the last visible data after an API failure", async () => {
  for (const id of ["bulletinList","bulletinStatus","bulletinDate","bulletinLoadBtn"]) document.getElementById(id)?.remove();
  const list = document.createElement("div");
  list.id = "bulletinList";
  list.textContent = "Önceki bülten verisi";
  const status = document.createElement("div");
  status.id = "bulletinStatus";
  const date = document.createElement("input");
  date.id = "bulletinDate";
  date.value = "2026-12-17";
  const button = document.createElement("button");
  button.id = "bulletinLoadBtn";
  document.body.append(list, status, date, button);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ message: "Servis geçici olarak kapalı" }) });
  try {
    await bulletin.mackolikBulteniniCek({ silent: true });
    assert.equal(list.textContent, "Önceki bülten verisi");
    assert.match(status.textContent, /Otomatik yenileme başarısız/);
    assert.equal(button.disabled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("bulk progress renderer clamps percentages and supports custom labels", () => {
  document.querySelectorAll("#bulkProgress, #bulkProgressBar, #bulkProgressText, #bulkProgressPercent").forEach(node => node.remove());
  const progress = document.createElement("div");
  progress.id = "bulkProgress";
  const track = document.createElement("div");
  track.className = "bulk-progress-track";
  progress.appendChild(track);
  const bar = document.createElement("div");
  bar.id = "bulkProgressBar";
  const text = document.createElement("div");
  text.id = "bulkProgressText";
  const percent = document.createElement("div");
  percent.id = "bulkProgressPercent";
  document.body.append(progress, bar, text, percent);
  bulletin.bulkIlerlemeGuncelle(3, 4, "Üç maç tamamlandı");
  assert.equal(progress.hidden, false);
  assert.equal(bar.style.width, "75%");
  assert.equal(track.getAttribute("aria-valuenow"), "75");
  assert.equal(percent.textContent, "75%");
  assert.equal(text.textContent, "Üç maç tamamlandı");
  bulletin.bulkIlerlemeGuncelle(99, 4);
  assert.equal(bar.style.width, "100%");
  assert.equal(text.textContent, "4 / 4 maç tamamlandı");
});

test("bulk analysis exits without touching the UI when no matches are selected", async () => {
  const previousResults = bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI;
  bulletin.setMackolikBultenMaclari([{ id: "not-selected", home: "Ev", away: "Dep" }]);
  bulletin.setMackolikSeciliMaclar(new Set());
  await bulletin.mackolikSecilenleriTopluAnalizEt();
  assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI, previousResults);
});


function prepareBulkAnalysisDom() {
  for (const id of ["bulkAnalyzeBtn", "bulkStatus", "bulkRecommendations", "matchRecommendations", "bulkProgress", "bulkProgressBar", "bulkProgressText", "bulkProgressPercent", "refMS1", "refMSX", "refMS2", "refEvSahibi", "refDeplasman", "url"]) {
    document.getElementById(id)?.remove();
  }
  const runButton = document.createElement("button");
  runButton.id = "bulkAnalyzeBtn";
  const status = document.createElement("div");
  status.id = "bulkStatus";
  const output = document.createElement("div");
  output.id = "bulkRecommendations";
  const recommendations = document.createElement("div");
  recommendations.id = "matchRecommendations";
  const progress = document.createElement("div");
  progress.id = "bulkProgress";
  const bar = document.createElement("div");
  bar.id = "bulkProgressBar";
  const text = document.createElement("div");
  text.id = "bulkProgressText";
  const percent = document.createElement("div");
  percent.id = "bulkProgressPercent";
  const track = document.createElement("div");
  track.className = "bulk-progress-track";
  progress.appendChild(track);
  const ms1 = document.createElement("input");
  ms1.id = "refMS1";
  ms1.value = "2.10";
  const msx = document.createElement("input");
  msx.id = "refMSX";
  msx.value = "3.20";
  const ms2 = document.createElement("input");
  ms2.id = "refMS2";
  ms2.value = "4.50";
  const home = document.createElement("input");
  home.id = "refEvSahibi";
  const away = document.createElement("input");
  away.id = "refDeplasman";
  const url = document.createElement("input");
  url.id = "url";
  document.body.append(runButton, status, output, recommendations, progress, bar, text, percent, ms1, msx, ms2, home, away, url);
  return { runButton, status, output, recommendations, progress, text };
}

function configureBulkAnalysisGlobals() {
  window.EXOR = {
    stats: {
      wilsonLower: () => 50,
      wilsonInterval: () => null
    },
    mlModel: {
      predictMatch: () => ({ probabilities: [0.3, 0.6, 0.1] })
    }
  };
  window.FIRO_TOPLU_ANALIZ_AKTIF = false;
  window.FIRO_TOPLU_FILTR_KEYS = ["before"];
  window.FIRO_TOPLU_REF_CHECK_IDS = ["before"];
}

test("bulk analysis processes selected matches, renders results and restores global/UI state", async () => {
  const ui = prepareBulkAnalysisDom();
  configureBulkAnalysisGlobals();
  const match = {
    id: "bulk-success", home: "Ev Takımı", away: "Deplasman", league: "Test Lig",
    date: "18/12/2026", time: "20:00", odds: { MS1: "2.10", MSX: "3.20", MS2: "4.50" }
  };
  bulletin.setMackolikBultenMaclari([match]);
  bulletin.setMackolikSeciliMaclar(new Set([match.id]));
  let selectedMatch = null;
  globalThis.eslestir = async selected => {
    selectedMatch = selected;
    ui.recommendations._bulkOneriGruplari = [{
      matchedCount: 1, selectedCount: 1, matchCount: 80, validCount: 80,
      recommendations: [
        { market: "MS · Maç Sonucu", choice: "1", percent: 60, count: 80, hits: 48, method: "Birebir", noVigPercent: 55, edgePercent: 5 },
        { market: "MS · Maç Sonucu", choice: "X", percent: 30, count: 80, hits: 24, method: "Birebir" },
        { market: "MS · Maç Sonucu", choice: "2", percent: 10, count: 80, hits: 8, method: "Birebir" }
      ],
      allRecommendations: [
        { market: "MS · Maç Sonucu", choice: "1", percent: 60, count: 80, hits: 48, method: "Birebir" },
        { market: "MS · Maç Sonucu", choice: "X", percent: 30, count: 80, hits: 24, method: "Birebir" },
        { market: "MS · Maç Sonucu", choice: "2", percent: 10, count: 80, hits: 8, method: "Birebir" }
      ]
    }, {
      matchedCount: 0, selectedCount: 1, matchCount: 0, validCount: 0,
      subset: "not-an-array", scope: "", marketId: "", marketTitle: "", marketChoice: "",
      recommendations: [{
        percent: 40, count: 0, market: "", choice: "", method: "",
        noVigPercent: 50, edgePercent: 0
      }],
      allRecommendations: []
    }];
  };

  try {
    await bulletin.mackolikSecilenleriTopluAnalizEt();
    assert.equal(selectedMatch, match);
    assert.equal(ui.runButton.disabled, false);
    assert.match(ui.output.textContent, /Toplu Analiz/);
    assert.match(ui.output.textContent, /1 maç analiz edildi/);
    assert.equal(ui.recommendations.style.display, "block");
    assert.match(ui.recommendations.textContent, /Toplu Analizin Genel İlk 5 Tercihi/);
    assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI.length, 1);
    assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI[0].failed, false);
    assert.equal(window.FIRO_TOPLU_ANALIZ_AKTIF, false);
    assert.equal(window.FIRO_TOPLU_FILTR_KEYS, null);
    assert.equal(window.FIRO_TOPLU_REF_CHECK_IDS, null);
    assert.equal(ui.text.textContent, "Toplu analiz tamamlandı");
  } finally {
    delete globalThis.eslestir;
    delete window.EXOR;
    ui.runButton.remove();
    ui.status.remove();
    ui.output.remove();
    ui.recommendations.remove();
  }
});

test("bulk analysis catches a cohort conversion error and still executes finally cleanup", async () => {
  const ui = prepareBulkAnalysisDom();
  configureBulkAnalysisGlobals();
  const match = {
    id: "bulk-error", home: "Ev Takımı", away: "Deplasman", league: "Test Lig",
    odds: { MS1: "2.10" }
  };
  bulletin.setMackolikBultenMaclari([match]);
  bulletin.setMackolikSeciliMaclar(new Set([match.id]));
  globalThis.eslestir = async () => {
    ui.recommendations._bulkOneriGruplari = new Proxy([], {
      get(target, property, receiver) {
        if (property === "map") throw new Error("cohort conversion failed");
        return Reflect.get(target, property, receiver);
      }
    });
  };

  try {
    await bulletin.mackolikSecilenleriTopluAnalizEt();
    assert.match(ui.status.textContent, /Toplu analiz durdu: cohort conversion failed/);
    assert.equal(ui.runButton.disabled, false);
    assert.equal(window.FIRO_TOPLU_ANALIZ_AKTIF, false);
    assert.equal(window.FIRO_TOPLU_FILTR_KEYS, null);
    assert.equal(window.FIRO_TOPLU_REF_CHECK_IDS, null);
    assert.equal(ui.text.textContent, "Toplu analiz tamamlandı");
  } finally {
    delete globalThis.eslestir;
    delete window.EXOR;
    ui.runButton.remove();
    ui.status.remove();
    ui.output.remove();
    ui.recommendations.remove();
  }
});


test("bulk analysis records a match without valid cohorts and renders the empty top-five state", async () => {
  const ui = prepareBulkAnalysisDom();
  configureBulkAnalysisGlobals();
  const match = {
    id: "bulk-no-cohort", home: "Ev Takımı", away: "Deplasman", league: "Test Lig",
    odds: { MS1: "2.10" }
  };
  bulletin.setMackolikBultenMaclari([match]);
  bulletin.setMackolikSeciliMaclar(new Set([match.id]));
  ui.recommendations.remove();
  globalThis.eslestir = async () => {};

  try {
    await bulletin.mackolikSecilenleriTopluAnalizEt();
    assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI.length, 1);
    assert.equal(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI[0].failed, true);
    assert.match(bulletin.MACKOLIK_TOPLU_ANALIZ_SONUCLARI[0].reason, /geçerli market tercihi bulunamadı/);
    assert.equal(document.getElementById("matchRecommendations"), null);
    assert.equal(ui.runButton.disabled, false);
    assert.equal(window.FIRO_TOPLU_ANALIZ_AKTIF, false);
    assert.equal(window.FIRO_TOPLU_FILTR_KEYS, null);
    assert.equal(window.FIRO_TOPLU_REF_CHECK_IDS, null);
  } finally {
    delete globalThis.eslestir;
    delete window.EXOR;
    ui.runButton.remove();
    ui.status.remove();
    ui.output.remove();
    ui.recommendations.remove();
  }
});
