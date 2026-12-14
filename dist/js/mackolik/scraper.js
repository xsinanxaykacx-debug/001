import { showProgress, updateProgress, hideProgress } from "../ui/progress.js";
import { h } from "../core/dom.js";
import { fetchBulletin } from "../iddaa/provider.js";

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
  try {
    const link = document.getElementById("url")?.value.trim() || "";
    const idMatch = link.match(/[?&](?:id|eventId|matchId)=(\d+)/i)
      || link.match(/\/(?:event|match)\/(\d+)/i)
      || link.match(/^(\d+)$/)
      || link.match(/(\d{6,})/);
    if (!idMatch) throw new Error("İddaa maç ID'si veya URL içinde sayısal maç ID'si bulunamadı. Aktif maçları Bülten sekmesinden de seçebilirsin.");

    const matchId = idMatch[1];
    durumMesajiGoster("İddaa bülteninde maç aranıyor...", "status-msg");
    showProgress("İddaa.com bülteni kontrol ediliyor...", 100);
    const matches = await fetchBulletin();
    const match = matches.find(item => String(item.id) === String(matchId));
    if (!match) throw new Error("Bu maç ID'si güncel İddaa bülteninde bulunamadı. Maç başlamış/eski olabilir; Bülten sekmesinden aktif maç seç.");

    const selectedChecks = Array.from(document.querySelectorAll(".market-fetch-check:checked"));
    const selectedMarkets = selectedChecks.map(cb => cb.dataset.marketId);
    const checkAll = selectedChecks.length === 0;
    const inputKeys = [
      "MS1","MSX","MS2","IY1","IYX","IY2","KGVar","KGYok",
      "A05Alt","A05Ust","A15Alt","A15Ust","A25Alt","A25Ust","A35Alt","A35Ust",
      "A45Alt","A45Ust","A55Alt","A55Ust","IY05Alt","IY05Ust","IY15Alt","IY15Ust",
      "TGA01","TGA23","TGA45","TGA6",
      "IYMS11","IYMS1X","IYMS12","IYMSX1","IYMSXX","IYMSX2","IYMS21","IYMS2X","IYMS22"
    ];

    window.EXOR_MACKOLIK_DYNAMIC_ODDS = {};
    window.EXOR_IDDAA_DYNAMIC_ODDS = Array.isArray(match.markets) ? match.markets : [];
    for (const key of inputKeys) {
      const input = document.getElementById("ref" + key);
      if (!input) continue;
      input.value = "";
      if (checkAll || selectedMarkets.includes(key)) input.value = match.odds?.[key] || "";
    }

    const home = document.getElementById("refEvSahibi");
    const away = document.getElementById("refDeplasman");
    if (home) home.value = match.home;
    if (away) away.value = match.away;

    const available = inputKeys.filter(key => {
      const input = document.getElementById("ref" + key);
      return input && input.value && Number(input.value.replace(",", ".")) > 1;
    }).length;
    durumMesajiGoster(available
      ? "İddaa.com bülteninden " + available + " oran aktarıldı."
      : "Maç bulundu ancak seçili marketlerde okunabilir oran yok.",
      available ? "status-msg status-ok" : "status-msg status-warn");
    await updateProgress(100, 100, "İddaa oranları alındı");
  } catch (error) {
    durumMesajiGoster("İddaa.com: " + error.message, "status-msg status-err");
  } finally {
    hideProgress();
  }
}
