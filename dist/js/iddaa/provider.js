const API = "/iddaa-api?path=";
const BASE = "/sportsbook";
const cache = new Map();
let competitionsPromise = null;
let currentBulletin = [];

export function getCurrentBulletin() {
  return currentBulletin.slice();
}

function countryName(code) {
  const value = String(code || "").trim().toUpperCase();
  if (!value) return "";
  if (value === "INT") return "Uluslaras\u0131";
  if (value === "EUR") return "Avrupa";
  if (value === "WW") return "D\u00fcnya";
  try { return new Intl.DisplayNames(["tr"], { type: "region" }).of(value) || value; }
  catch { return value; }
}

async function request(path, params = {}) {
  const query = new URLSearchParams(params);
  const url = API + encodeURIComponent(path + (query.size ? "?" + query.toString() : ""));
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error("\u0130ddaa API HTTP " + response.status);
  const json = await response.json();
  if (!json || json.isSuccess !== true) throw new Error(json?.message || "\u0130ddaa API ge\u00e7ersiz yan\u0131t verdi.");
  return json.data;
}

async function competitions() {
  if (!competitionsPromise) {
    competitionsPromise = request(BASE + "/competitions").then(rows => {
      const map = new Map();
      for (const item of Array.isArray(rows) ? rows : []) {
        map.set(Number(item.i), {
          name: String(item.n || item.sn || "Di\u011fer Lig"),
          country: countryName(item.cid)
        });
      }
      return map;
    }).catch(error => { competitionsPromise = null; throw error; });
  }
  return competitionsPromise;
}

function validOdd(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 1 && n < 10000 ? n.toFixed(2) : "";
}
function marketToken(value) {
  return String(value||"").toLocaleLowerCase("tr-TR").replace(/ı/g,"i").replace(/ü/g,"u").replace(/ş/g,"s").replace(/ğ/g,"g").replace(/ö/g,"o").replace(/ç/g,"c").replace(/[^a-z0-9]/g,"");
}
export function normalizeMarkets(markets) {
  const odds = {};
  const put = (key, value) => { const n = validOdd(value); if (n) odds[key] = n; };
  for (const market of Array.isArray(markets) ? markets : []) {
    const t = Number(market.t), st = Number(market.st);
    const line = String(market.sov ?? "").replace(/\.0$/, "");
    for (const outcome of Array.isArray(market.o) ? market.o : []) {
      const name = String(outcome.n || "").trim();
      const normalizedName = name.replace(/\uFFFD/g, "\u00dc");
      const marketLabel = String(market.marketName || market.mn || market.name || market.n || market.label || "");
      if (marketLabel) put("MKT_" + marketToken(marketLabel) + "_" + marketToken(line) + "_" + marketToken(name), outcome.odd);
      if (t === 1 && st === 1) {
        const key = ({ "1": "MS1", "0": "MSX", "2": "MS2" })[name];
        if (key) put(key, outcome.odd);
      }
      if (t === 4 && (st === 14 || st === 203)) {
        // Maç toplam gol marketleri: 0.5 / 1.5 / 2.5 / 3.5 Alt-Üst.
        const totalLine = Number(line.replace(",", "."));
        const lineCode = Number.isFinite(totalLine) && totalLine >= 0.5 && totalLine <= 9.5 && Number.isInteger(totalLine * 2) ? String(Math.round(totalLine * 10)).padStart(2, "0") : "";
        const side = normalizedName.replace(/Üost/gi, "Üst").toLocaleLowerCase("tr-TR").replace(/ü/g, "u");
        if (lineCode && side === "alt" && (st === 14 || !odds["A" + lineCode + "Alt"])) put("A" + lineCode + "Alt", outcome.odd);
        if (lineCode && side === "ust" && (st === 14 || !odds["A" + lineCode + "Ust"])) put("A" + lineCode + "Ust", outcome.odd);
      }
      if (t === 2 && st === 60 && line === "0.5") {
        if (name === "Alt") put("IY05Alt", outcome.odd);
        if (normalizedName === "\u00dcst" || normalizedName === "Ust") put("IY05Ust", outcome.odd);
      }
      if (t === 2 && st === 89) {
        if (name === "Var") put("KGVar", outcome.odd);
        if (name === "Yok") put("KGYok", outcome.odd);
      }
      if (t === 2 && st === 88) {
        const key = ({ "1": "IY1", "0": "IYX", "2": "IY2" })[name];
        if (key) put(key, outcome.odd);
      }
      if (t === 2 && st === 90 && name.includes("/")) put("IYMS" + name.replace(/\s/g, "").replace("/", ""), outcome.odd);
      if (t === 2 && st === 4) {
        const key = ({ "0-1 gol": "TGA01", "2-3 gol": "TGA23", "4-5 gol": "TGA45", "6+ gol": "TGA6" })[name.toLocaleLowerCase("tr-TR")];
        if (key) put(key, outcome.odd);
      }
    }
  }
  return odds;
}
function normalizeEvent(event, leagueMap) {
  if (!event || Number(event.sid) !== 1 || !event.i || !event.hn || !event.an) return null;
  const timestamp = Number(event.d) * 1000;
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  const dateText = [String(date.getDate()).padStart(2, "0"), String(date.getMonth() + 1).padStart(2, "0"), date.getFullYear()].join("/");
  const time = [String(date.getHours()).padStart(2, "0"), String(date.getMinutes()).padStart(2, "0")].join(":");
  const competition = leagueMap.get(Number(event.ci)) || {};
  const live = Number(event.s) === 1;
  return {
    id: String(event.i), home: String(event.hn), away: String(event.an),
    league: competition.name || "Di\u011fer Lig", country: competition.country || "",
    date: dateText, time, timestamp, live, finished: false,
    state: live ? "Canl\u0131" : "Ba\u015flamad\u0131", score: "",
    odds: normalizeMarkets(event.m), markets: Array.isArray(event.m) ? event.m : [],
    source: "iddaa.com", mbs: Number(event.mbc) || null
  };
}

function dateFilterText(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? match[3] + "/" + match[2] + "/" + match[1] : text;
}

export async function fetchLiveScoreboard() {
  const [payload, marketPayload] = await Promise.all([
    request("/sportsbook/live-events-for-widget"),
    request(BASE + "/events", { st: 1, type: 1, version: 0 })
  ]);
  const events = Array.isArray(payload) ? payload : (Array.isArray(payload?.events) ? payload.events : []);
  const liveEvents = events.filter(event => Number(event?.sid) === 1 && Number(event?.s) === 1 && event?.i);
  const byId = new Map(liveEvents.map(event => [String(event.i), event]));
  const marketEvents = Array.isArray(marketPayload?.events) ? marketPayload.events : [];
  const missing = marketEvents.filter(event => Number(event?.sid) === 1 && Number(event?.s) === 1 && event?.i && !byId.get(String(event.i))?.sc);
  const details = await Promise.all(missing.map(async event => {
    try {
      const payload = await request(BASE + "/event/" + encodeURIComponent(String(event.i)));
      const detail = payload?.event || payload;
      return detail?.sc ? { ...event, ...detail } : null;
    } catch { return null; }
  }));
  for (const detail of details) if (detail?.i) byId.set(String(detail.i), detail);
  return [...byId.values()];
}

export async function fetchLiveMarkets() {
  const payload = await request(BASE + "/events", { st: 1, type: 1, version: 0 });
  const events = Array.isArray(payload?.events) ? payload.events : [];
  return events.filter(event => Number(event?.sid) === 1 && Number(event?.s) === 1 && event?.i);
}

export function filterExpiredHalfMarkets(markets, minute, finished = false) {
  const elapsed = Number(minute);
  const expired = new Set(["2/36", "2/88", "4/47", "4/321", "4/707", "2/720", "2/722", "2/723", "4/790", "4/199"]);
  if (!finished && (!Number.isFinite(elapsed) || elapsed <= 45)) return Array.isArray(markets) ? markets : [];
  return (Array.isArray(markets) ? markets : []).filter(market => {
    const key = Number(market?.t) + "/" + Number(market?.st);
    const label = String(market?.marketName || market?.name || market?.mn || market?.n || "").trim();
    const secondHalf = /(?:2\.?\s*yar|ikinci\s*yar)/i.test(label);
    const firstHalfLabel = /yar/i.test(label) && !secondHalf;
    return !expired.has(key) && !firstHalfLabel;
  });
}

export function mergeMarketSnapshots(previousMarkets, nextMarkets) {
  const merged = new Map();
  const marketKey = market => [Number(market?.t), Number(market?.st), String(market?.sov ?? "")].join("|");
  const outcomeKey = outcome => String(outcome?.i ?? outcome?.id ?? outcome?.n ?? "").trim();
  for (const market of Array.isArray(previousMarkets) ? previousMarkets : []) {
    const key = marketKey(market);
    const outcomes = new Map((Array.isArray(market?.o) ? market.o : []).map(item => [outcomeKey(item), item]));
    merged.set(key, { ...market, o: [...outcomes.values()] });
  }
  for (const market of Array.isArray(nextMarkets) ? nextMarkets : []) {
    const key = marketKey(market);
    const previous = merged.get(key);
    if (!previous) {
      merged.set(key, market);
      continue;
    }
    const incomingOutcomes = Array.isArray(market?.o) ? market.o : [];
    const previousOutcomes = new Map((Array.isArray(previous.o) ? previous.o : []).map(item => [outcomeKey(item), item]));
    const outcomes = incomingOutcomes.length
      ? incomingOutcomes.map(item => ({ ...(previousOutcomes.get(outcomeKey(item)) || {}), ...item }))
      : [...previousOutcomes.values()];
    merged.set(key, { ...previous, ...market, marketName: market?.marketName || previous?.marketName || "", o: outcomes });
  }
  return [...merged.values()];
}
export async function fetchLiveBulletin() {
  const [scoreEvents, marketEvents] = await Promise.all([fetchLiveScoreboard(), fetchLiveMarkets()]);
  const merged = new Map();
  for (const event of marketEvents) merged.set(String(event.i), event);
  for (const event of scoreEvents) {
    const previous = merged.get(String(event.i));
    const scoreMarkets = Array.isArray(event.m) ? event.m : [];
    const marketMarkets = Array.isArray(previous?.m) ? previous.m : [];
    const preferredMarkets = filterExpiredHalfMarkets(
      mergeMarketSnapshots(marketMarkets, scoreMarkets), event?.sc?.min, Number(event?.sc?.s) === 3
    );
    merged.set(String(event.i), { ...previous, ...event, m: preferredMarkets });
  }
  return [...merged.values()];
}

export async function fetchBulletin({ date } = {}) {
  const [leagueMap, prematchPayload, livePayload] = await Promise.all([
    competitions(),
    request(BASE + "/events", { st: 1, type: 0, version: 0 }),
    request(BASE + "/events", { st: 1, type: 1, version: 0 })
  ]);
  const events = [
    ...(Array.isArray(prematchPayload?.events) ? prematchPayload.events : []),
    ...(Array.isArray(livePayload?.events) ? livePayload.events.filter(event => Number(event.s) === 1) : [])
  ];
  const unique = new Map();
  for (const event of events) {
    const match = normalizeEvent(event, leagueMap);
    if (!match) continue;
    if (date && match.date !== dateFilterText(date)) continue;
    const previous = unique.get(match.id);
    if (!previous || match.live) unique.set(match.id, match);
  }
  currentBulletin = [...unique.values()].sort((a, b) =>
    a.league.localeCompare(b.league, "tr") || a.timestamp - b.timestamp
  );
  return currentBulletin;
}

export async function fetchEvent(id) {
  const key = String(id);
  if (cache.has(key)) return cache.get(key);
  const [leagueMap, data] = await Promise.all([
    competitions(),
    request(BASE + "/event/" + encodeURIComponent(key))
  ]);
  const event = data?.event || data;
  const match = normalizeEvent(event, leagueMap);
  if (!match) throw new Error("\u0130ddaa ma\u00e7 detay\u0131 bulunamad\u0131.");
  cache.set(key, match);
  return match;
}

export function clearCache() { cache.clear(); }
// SADECE TEST \u0130\u00c7\u0130N. Canl\u0131 ma\u00e7 verisi geldi\u011finde bu fonksiyon kullan\u0131lmaz.
export async function fetchMockLiveMatch() {
  return [{
    id: "mock-1", home: "Galatasaray", away: "Fenerbah\u00e7e", league: "S\u00fcper Lig",
    date: "10.12.2026", time: "20:00", isLive: true,
    odds: { MS1: "2.10", MSX: "3.20", MS2: "2.80", A25Alt: "1.85", A25Ust: "1.95" }
  }];
}
