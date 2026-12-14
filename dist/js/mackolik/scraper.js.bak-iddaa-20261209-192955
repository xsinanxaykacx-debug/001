import { showProgress, updateProgress, hideProgress } from "../ui/progress.js";
import { h } from "../core/dom.js";

const PROXY = "/proxy?url=";

export function takimAdiTemizle(s) {
  return String(s || "")
    .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, " ")
    .replace(/\b(?:MS|İY|1\.?\s*Yarı|2\.?\s*Yarı|Maç\s*Sonucu|Canlı|Bitti|Ertelendi)\b.*$/i, " ")
    .replace(/\s*(?:Maç Detayları|İstatistikleri|Oranları|Canlı Sonuçlar|Maç Özeti|-\s*Mackolik).*$/i, " ")
    .replace(/^\d{1,2}\s+/, "")
    .replace(/\s+\d{1,2}$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function takimIsimleriniAyikla(doc, html) {
  const evEl = doc.querySelector(".team-left, .home-team, .team-home, [class*='home'] .team-name, [class*='ev'] .team-name");
  const depEl = doc.querySelector(".team-right, .away-team, .team-away, [class*='away'] .team-name, [class*='dep'] .team-name");
  if (evEl && depEl) {
    const ev = takimAdiTemizle(evEl.textContent);
    const dep = takimAdiTemizle(depEl.textContent);
    if (ev && dep) return { ev, dep };
  }

  const adayMetinler = [
    doc.querySelector("meta[property='og:title']")?.getAttribute("content") || "",
    doc.querySelector("title")?.textContent || "",
    doc.querySelector("h1")?.textContent || "",
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ""
  ];

  for (const raw of adayMetinler) {
    const temiz = String(raw || "")
      .replace(/\s+/g, " ")
      .replace(/\s*(?:Maç Detayları|İstatistikleri|Oranları|Canlı Sonuçlar|Maç Özeti|-\s*Mackolik).*$/i, "")
      .trim();
    const m = temiz.match(/^(.+?)\s+(?:vs\.?|–|-|—)\s+(.+?)(?:\s+\d+\s*[-:]\s*\d+|\s*\||$)/i);
    if (m) {
      const ev = takimAdiTemizle(m[1]);
      const dep = takimAdiTemizle(m[2]);
      if (ev && dep && ev.length < 60 && dep.length < 60) {
        return { ev, dep };
      }
    }
  }

  const takimLinkleri = [];
  const gorulen = new Set();
  doc.querySelectorAll("a[href]").forEach(a => {
    const href = a.getAttribute("href") || "";
    if (!/(?:\/Takim\/|\/Team\/|TakimId=|TeamId=)/i.test(href)) return;
    if (a.closest("table, .md, #tblOdds, .detail-title")) return;
    const ad = takimAdiTemizle(a.textContent);
    if (!ad || ad.length < 2 || ad.length > 50) return;
    if (/^\d+$/.test(ad)) return;
    const anahtar = window.EXOR.score.trLower(ad);
    if (gorulen.has(anahtar)) return;
    gorulen.add(anahtar);
    takimLinkleri.push(ad);
  });

  if (takimLinkleri.length >= 2) {
    return { ev: takimLinkleri[0], dep: takimLinkleri[1] };
  }

  return { ev: "", dep: "" };
}

export function referansMacOzetiAyikla(doc, html, takimlar) {
  const skorAlanlari = Array.from(doc.querySelectorAll(
    ".match-score, .score, #dvScore, #spScore, [id*='Score'], [class*='score'], .match-result, .result"
  ))
    .filter(el => !el.closest("table, .md, #tblOdds, .detail-title"))
    .map(el => String(el.textContent || "").trim())
    .filter(Boolean);

  let msSkor = "-";
  for (const txt of skorAlanlari) {
    const m = txt.match(/\b(\d{1,2})\s*[-–—:]\s*(\d{1,2})\b/);
    if (m && window.EXOR.score.gecerliGolSkoruMu(Number(m[1]), Number(m[2]))) {
      msSkor = `${Number(m[1])}-${Number(m[2])}`;
      break;
    }
  }

  const metin = String(doc.body?.textContent || html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
  if (msSkor === "-") {
    const msEtiket = metin.match(/\b(?:MS|Maç Sonucu)\s*:?\s*(\d{1,2})\s*[-–—:]\s*(\d{1,2})\b/i);
    if (msEtiket && window.EXOR.score.gecerliGolSkoruMu(Number(msEtiket[1]), Number(msEtiket[2]))) {
      msSkor = `${Number(msEtiket[1])}-${Number(msEtiket[2])}`;
    }
  }

  let iySkor = "-";
  const iyEtiket = metin.match(/\b(?:İY|İlk Yarı)\s*:?\s*(\d{1,2})\s*[-–—:]\s*(\d{1,2})\b/i);
  if (iyEtiket && window.EXOR.score.gecerliGolSkoruMu(Number(iyEtiket[1]), Number(iyEtiket[2]))) {
    iySkor = `${Number(iyEtiket[1])}-${Number(iyEtiket[2])}`;
  }

  const tarihAlanlari = Array.from(doc.querySelectorAll(
    ".match-date, .date, [class*='date'], [id*='Date'], .match-info, .match-header"
  ))
    .filter(el => !el.closest("table, .md, #tblOdds, .detail-title"))
    .map(el => String(el.textContent || "").trim())
    .join(" ");

  const tarihMatch = (tarihAlanlari || metin).match(/\b(\d{2}[./-]\d{2}[./-]\d{4})\b/);
  const ligEl = doc.querySelector(".league-name, .match-league, [class*='league'], .breadcrumb");
  const lig = ligEl ? takimAdiTemizle(ligEl.textContent).slice(0, 45) : "";

  return {
    ev: takimlar.ev || "",
    dep: takimlar.dep || "",
    iySkor,
    msSkor,
    tarih: tarihMatch ? tarihMatch[1] : "-",
    lig: lig || "-"
  };
}

export function referansOzetGoster(ozet) {
  const bar = document.getElementById("refOzetBar");
  if (!bar) return;
  const baslik = (ozet.ev || ozet.dep) ? `${ozet.ev || "?"} - ${ozet.dep || "?"}` : "Referans Maç";
  const badges = [
    h("span", { className: "ref-badge" }, baslik),
    h("span", { className: "ref-badge" }, `\u0130Y: ${ozet.iySkor ?? ""}`),
    h("span", { className: "ref-badge" }, `MS: ${ozet.msSkor ?? ""}`),
    h("span", { className: "ref-badge" }, String(ozet.tarih ?? ""))
  ];
  if (ozet.lig !== "-") badges.push(h("span", { className: "ref-badge" }, String(ozet.lig ?? "")));
  bar.replaceChildren(...badges);
  bar.style.display = "flex";
}

export function mackolikTarihFormatla(value) {
  const parts = String(value || "").split("-");
  if (parts.length !== 3) throw new Error("Geçerli bir bülten tarihi seçin.");
  return parts[2] + "/" + parts[1] + "/" + parts[0];
}

export function mackolikSayi(value) {
  const n = Number(String(value ?? "").replace(",", ".").trim());
  return Number.isFinite(n) && n > 1 ? n.toFixed(2) : "";
}

export async function mackolikProxyJson(url) {
  const response = await fetch(PROXY + encodeURIComponent(url), {
    headers: { "Accept": "application/json, text/plain, */*" },
    cache: "no-store"
  });
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.text()).slice(0, 180); } catch (_) {}
    throw new Error("Maçkolik bağlantısı başarısız: HTTP " + response.status + (detail ? " · " + detail : ""));
  }
  const payload = await response.json();
  if (!payload || !Array.isArray(payload.m)) {
    throw new Error("Maçkolik bülten yanıtı beklenen maç listesini içermiyor.");
  }
  return payload;
}

export function durumMesajiGoster(metin, sinif = "status-msg") {
  const hedef = document.getElementById("durum");
  if (hedef) { hedef.className = sinif; hedef.textContent = metin; return; }
  const yedek = document.getElementById("refOzetBar") || document.getElementById("bulletinStatus");
  if (yedek) yedek.textContent = metin;
  else console.warn("FIRO durum mesajı:", metin);
}

export async function referansCek() {
  const durum = document.getElementById("durum");
  durumMesajiGoster("Çekiliyor...");
  
  const selectedChecks = Array.from(document.querySelectorAll('.market-fetch-check:checked'));
  const selectedMarkets = selectedChecks.map(cb => cb.dataset.marketId);
  const selectedMarketLabels = selectedChecks.map(cb => cb.dataset.marketLabel).filter(Boolean);
  const checkAll = selectedChecks.length === 0;
  window.EXOR_MACKOLIK_DYNAMIC_ODDS = {};
  // Önceki maçtan kalan, seçilmeyen kategori oranları analize karışmasın.
  window.ORAN_CEKIM_MARKETLERI.forEach(market => {
    const alan = document.getElementById("ref" + market.id.replace("chk_", ""));
    if (alan) alan.value = "";
  });

  showProgress("Maçkolik oranları çekiliyor...", 100);
  try {
    const link = document.getElementById("url").value.trim();
    const m = link.match(/[?&]id=(\d+)/) || link.match(/^(\d+)$/);
    if (!m) throw new Error("Geçerli bir Mackolik maç URL’si veya sayısal maç ID’si girin.");
    const macId = m[1];
    const target = `https://arsiv.mackolik.com/Match/Default.aspx?id=${encodeURIComponent(macId)}`;
    await updateProgress(15, 100, "Maç sayfası indiriliyor...");
    const res = await fetch(PROXY + encodeURIComponent(target));
    if (!res.ok) throw new Error("Proxy hatası: " + res.status);
    const html = await res.text();
    await updateProgress(45, 100, "Oranlar ayrıştırılıyor...");
    const doc = new DOMParser().parseFromString(html, "text/html");

    const takimlar = takimIsimleriniAyikla(doc, html);
    const evInput = document.getElementById("refEvSahibi");
    const depInput = document.getElementById("refDeplasman");
    if (evInput) evInput.value = takimlar.ev;
    if (depInput) depInput.value = takimlar.dep;

    const ozet = referansMacOzetiAyikla(doc, html, takimlar);
    referansOzetGoster(ozet);

    const markets = {
      "Maç Sonucu": {},
      "Karşılıklı Gol": {},
      "0,5 Alt/Üst": {},
      "1,5 Alt/Üst": {},
      "2,5 Alt/Üst": {},
      "3,5 Alt/Üst": {},
      "4,5 Alt/Üst": {},
      "5,5 Alt/Üst": {},
      "1. Yarı Sonucu": {},
      "1. Yarı 0,5 Alt/Üst": {},
      "1. Yarı 1,5 Alt/Üst": {},
      "Toplam Gol Aralığı": {},
      "İlk Yarı/Maç Sonucu": {},
      "Maç Sonucu ve (2,5) Alt/Üst": {},
      "Maç Sonucu ve (1,5) Alt/Üst": {}
    };

    doc.querySelectorAll("div.md").forEach(blok => {
      const titleEl = blok.querySelector(".detail-title");
      if (!titleEl) return;
      let market = "";
      for (const n of titleEl.childNodes) if (n.nodeType === 3) market += n.textContent;
      market = market.replace(/\s+/g, " ").trim();
      if (!markets.hasOwnProperty(market)) return;

      const tablo = blok.querySelector("table#tblOdds");
      if (tablo) {
        tablo.querySelectorAll("td").forEach(td => {
          const secEl = td.querySelector(".market"); if (!secEl) return;
          const sec = secEl.textContent.trim();
          let oran = "";
          for (const d of td.querySelectorAll("div")) {
            if (d.classList.contains("market")) continue;
            const t = d.textContent.trim();
            if (/^\d+[.,]\d+$/.test(t)) { oran = t; break; }
          }
          if(oran) markets[market][sec] = oran;
        });      }
      blok.querySelectorAll(".sgoutcome-name").forEach(isimEl => {
        const sec = isimEl.textContent.trim();
        const wrap = isimEl.parentElement;
        const valEl = wrap?.querySelector(".sgoutcome-value a") || wrap?.querySelector(".sgoutcome-value");
        if (!valEl) return;
        const oran = valEl.textContent.trim();
        if (/^\d+[.,]\d+$/.test(oran)) markets[market][sec] = oran;
      });
    });

    // CSV arşivindeki bütün futbol market başlıklarını Maçkolik pazar adı + seçenek adıyla eşleştir.
    const normMarketText = value => String(value || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
    const dynamicOdds = {};
    doc.querySelectorAll("div.md").forEach(blok => {
      const titleEl = blok.querySelector(".detail-title");
      if (!titleEl) return;
      let marketTitle = "";
      for (const node of titleEl.childNodes) if (node.nodeType === 3) marketTitle += node.textContent;
      marketTitle = marketTitle.replace(/\\s+/g, " ").trim();
      if (!marketTitle) return;
      const outcomes = [];
      const table = blok.querySelector("table#tblOdds");
      if (table) table.querySelectorAll("td").forEach(td => {
        const name = td.querySelector(".market")?.textContent.trim();
        let odd = "";
        for (const node of td.querySelectorAll("div")) {
          if (node.classList.contains("market")) continue;
          const value = node.textContent.trim();
          if (/^\\d+[.,]\\d+$/.test(value)) { odd = value; break; }
        }
        if (name && odd) outcomes.push([name, odd]);
      });
      blok.querySelectorAll(".sgoutcome-name").forEach(nameEl => {
        const name = nameEl.textContent.trim();
        const valueEl = nameEl.parentElement?.querySelector(".sgoutcome-value a") || nameEl.parentElement?.querySelector(".sgoutcome-value");
        const odd = valueEl?.textContent.trim() || "";
        if (name && /^\\d+[.,]\\d+$/.test(odd)) outcomes.push([name, odd]);
      });
      outcomes.forEach(([outcome, odd]) => {
        const normalized = normMarketText(marketTitle + " | " + outcome);
        const csvHeader = window.FUTBOL_CSV_BASLIKLARI.find(header => normMarketText(header) === normalized);
        if (!csvHeader || (!checkAll && !selectedMarketLabels.includes(csvHeader))) return;
        dynamicOdds[csvHeader] = odd;
      });
    });
    window.EXOR_MACKOLIK_DYNAMIC_ODDS = dynamicOdds;
    await updateProgress(80, 100, "Oran alanları eşleştiriliyor...");
    const dynamicMarketCount = Object.keys(dynamicOdds).length;
    const cekilenOranlar = Object.values(markets).reduce((n, market) => n + Object.keys(market).length, 0) + dynamicMarketCount;
    const cekilenPazarlar = Object.values(markets).filter(market => Object.keys(market).length > 0).length + dynamicMarketCount;
    const fill = (id, val) => {
      if (checkAll || selectedMarkets.includes(id)) {
        const alan = document.getElementById("ref" + id);
        if (alan) alan.value = val || "";
      }
    };

    fill("MS1", markets["Maç Sonucu"]["1"]);
    fill("MSX", markets["Maç Sonucu"]["X"]);
    fill("MS2", markets["Maç Sonucu"]["2"]);
    
    fill("KGVar", markets["Karşılıklı Gol"]["Var"]);
    fill("KGYok", markets["Karşılıklı Gol"]["Yok"]);

    fill("A05Alt", markets["0,5 Alt/Üst"]["Alt"]);
    fill("A05Ust", markets["0,5 Alt/Üst"]["Üst"]);
    fill("A15Alt", markets["1,5 Alt/Üst"]["Alt"]);
    fill("A15Ust", markets["1,5 Alt/Üst"]["Üst"]);
    
    fill("A25Alt", markets["2,5 Alt/Üst"]["Alt"]);
    fill("A25Ust", markets["2,5 Alt/Üst"]["Üst"]);

    fill("A35Alt", markets["3,5 Alt/Üst"]["Alt"]);
    fill("A35Ust", markets["3,5 Alt/Üst"]["Üst"]);
    fill("A45Alt", markets["4,5 Alt/Üst"]["Alt"]);
    fill("A45Ust", markets["4,5 Alt/Üst"]["Üst"]);
    fill("A55Alt", markets["5,5 Alt/Üst"]["Alt"]);
    fill("A55Ust", markets["5,5 Alt/Üst"]["Üst"]);

    fill("IY1", markets["1. Yarı Sonucu"]["1"]);
    fill("IYX", markets["1. Yarı Sonucu"]["X"]);
    fill("IY2", markets["1. Yarı Sonucu"]["2"]);

    fill("IY05Alt", markets["1. Yarı 0,5 Alt/Üst"]["Alt"]);
    fill("IY05Ust", markets["1. Yarı 0,5 Alt/Üst"]["Üst"]);

    fill("IY15Alt", markets["1. Yarı 1,5 Alt/Üst"]["Alt"]);
    fill("IY15Ust", markets["1. Yarı 1,5 Alt/Üst"]["Üst"]);

    fill("TGA01", markets["Toplam Gol Aralığı"]["0-1 Gol"]);
    fill("TGA23", markets["Toplam Gol Aralığı"]["2-3 Gol"]);
    fill("TGA45", markets["Toplam Gol Aralığı"]["4-5 Gol"]);
    fill("TGA6", markets["Toplam Gol Aralığı"]["6+ Gol"]);

    for (const kod of ["1/1","1/X","1/2","X/1","X/X","X/2","2/1","2/X","2/2"]) {
      fill("IYMS" + kod.replace("/", ""), markets["İlk Yarı/Maç Sonucu"][kod]);
    }
    for (const sec of ["1 ve Alt","X ve Alt","2 ve Alt","1 ve Üst","X ve Üst","2 ve Üst"]) {
      const keySuffix = sec.replace(/\s+ve\s+/g, "").replace("Üst", "Ust").replace("Alt", "Alt");
      fill("MS25_" + keySuffix, markets["Maç Sonucu ve (2,5) Alt/Üst"][sec]);
      fill("MS15_" + keySuffix, markets["Maç Sonucu ve (1,5) Alt/Üst"][sec]);
    }

    durumMesajiGoster(cekilenOranlar > 0 ? cekilenPazarlar + " pazar / " + cekilenOranlar + " oran bulundu." : "Sayfa açıldı ancak okunabilir oran bulunamadı; Mackolik sayfa yapısı değişmiş olabilir.", cekilenOranlar > 0 ? "status-msg status-ok" : "status-msg status-warn");
    await updateProgress(100, 100, "Oranlar alındı");
  } catch (e) {
    durumMesajiGoster("Hata: " + e.message, "status-msg status-err");
  } finally {
    hideProgress();
  }
}
