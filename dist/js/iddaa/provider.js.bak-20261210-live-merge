const API = "/iddaa-api?path=";
const BASE = "/sportsbook";
const cache = new Map();
let competitionsPromise = null;

function countryName(code) {
  const value = String(code || "").trim().toUpperCase();
  if (!value) return "";
  if (value === "INT") return "Uluslararası";
  if (value === "EUR") return "Avrupa";
  if (value === "WW") return "Dünya";
  try { return new Intl.DisplayNames(["tr"], { type: "region" }).of(value) || value; }
  catch { return value; }
}

async function request(path, params = {}) {
  const query = new URLSearchParams(params);
  const url = API + encodeURIComponent(path + (query.size ? "?" + query.toString() : ""));
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error("İddaa API HTTP " + response.status);
  const json = await response.json();
  if (!json || json.isSuccess !== true) throw new Error(json?.message || "İddaa API geçersiz yanıt verdi.");
  return json.data;
}

async function competitions() {
  if (!competitionsPromise) {
    competitionsPromise = request(BASE + "/competitions").then(rows => {
      const map = new Map();
      for (const item of Array.isArray(rows) ? rows : []) {
        map.set(Number(item.i), {
          name: String(item.n || item.sn || "Diğer Lig"),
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

function normalizeMarkets(markets) {
  const odds = {};
  const put = (key, value) => { const n = validOdd(value); if (n) odds[key] = n; };
  for (const market of Array.isArray(markets) ? markets : []) {
    const t = Number(market.t), st = Number(market.st);
    const line = String(market.sov ?? "").replace(/\.0$/, "").replace(".", ",");
    for (const outcome of Array.isArray(market.o) ? market.o : []) {
      const name = String(outcome.n || "").trim();
      if (t === 1 && st === 1) {
        const key = ({ "1": "MS1", "0": "MSX", "2": "MS2" })[name];
        if (key) put(key, outcome.odd);
      }
      if (t === 2 && st === 101) {
        const prefix = "A" + line.replace(",", "");
        if (name === "Alt") put(prefix + "Alt", outcome.odd);
        if (name === "Üst") put(prefix + "Ust", outcome.odd);
      }
      if (t === 2 && st === 60) {
        const prefix = "IY" + line.replace(",", "");
        if (name === "Alt") put(prefix + "Alt", outcome.odd);
        if (name === "Üst") put(prefix + "Ust", outcome.odd);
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
    league: competition.name || "Diğer Lig", country: competition.country || "",
    date: dateText, time, timestamp, live, finished: false,
    state: live ? "Canlı" : "Başlamadı", score: "",
    odds: normalizeMarkets(event.m), markets: Array.isArray(event.m) ? event.m : [],
    source: "iddaa.com", mbs: Number(event.mbc) || null
  };
}

function dateFilterText(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? match[3] + "/" + match[2] + "/" + match[1] : text;
}

export async function fetchLiveBulletin() {
  return request("/sportsbook/live-events-for-widget");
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
  return [...unique.values()].sort((a, b) =>
    a.league.localeCompare(b.league, "tr") || a.timestamp - b.timestamp
  );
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
  if (!match) throw new Error("İddaa maç detayı bulunamadı.");
  cache.set(key, match);
  return match;
}

export function clearCache() { cache.clear(); }
// SADECE TEST İÇİN. Canlı maç verisi geldiğinde bu fonksiyon kullanılmaz.
export async function fetchMockLiveMatch() {
  return [{
    id: "mock-1", home: "Galatasaray", away: "Fenerbahçe", league: "Süper Lig",
    date: "10.12.2026", time: "20:00", isLive: true,
    odds: { MS1: "2.10", MSX: "3.20", MS2: "2.80", A25Alt: "1.85", A25Ust: "1.95" }
  }];
}
