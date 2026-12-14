const API_BASE = "http://127.0.0.1:8001";
const PAGE_SIZE = 50;

const state = {
  page: 1,
  total: 0,
  markets: [],
  busy: false,
  controller: null
};

const byId = id => document.getElementById(id);
const text = (id, value) => {
  const node = byId(id);
  if (node) node.textContent = value;
};

function formatNumber(value) {
  return Number(value || 0).toLocaleString("tr-TR");
}

function makeCell(value, className = "") {
  const cell = document.createElement("td");
  cell.textContent = value == null ? "" : String(value);
  if (className) cell.className = className;
  return cell;
}

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    method: "GET",
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: options.signal
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Rust API geçerli JSON yanıtı döndürmedi.");
  }
  if (!response.ok) throw new Error(payload?.error || ("HTTP " + response.status));
  return payload;
}

function setBusy(busy) {
  state.busy = busy;
  const button = byId("rustArchiveSearch");
  const refresh = byId("rustArchiveRefresh");
  if (button) button.disabled = busy;
  if (refresh) refresh.disabled = busy;
}

function setStatus(message, kind = "info") {
  const node = byId("rustArchiveStatus");
  if (!node) return;
  node.textContent = message;
  node.dataset.state = kind;
}

async function loadMetadata() {
  const [health, meta, markets] = await Promise.all([
    api("/health"),
    api("/api/archive/meta"),
    api("/api/markets")
  ]);
  state.markets = Array.isArray(markets) ? markets.filter(item => item.searchable) : [];
  const select = byId("rustArchiveMarket");
  if (select) {
    const previous = select.value;
    select.replaceChildren(new Option("Market seçme (tüm maçlar)", ""));
    for (const market of state.markets) {
      select.add(new Option(market.name, String(market.ordinal)));
    }
    if (previous && state.markets.some(item => String(item.ordinal) === previous)) {
      select.value = previous;
    }
  }
  text(
    "rustArchiveMeta",
    formatNumber(meta.matches) + " maç · " +
      formatNumber(meta.market_columns) + " market · " +
      formatNumber(meta.normalized_odds) + " oran kaydı" +
      (meta.first_date && meta.last_date ? " · " + meta.first_date + " – " + meta.last_date : "")
  );
  setStatus("Rust motoru bağlı · " + health.service, "success");
}

function buildQuery() {
  const params = new URLSearchParams();
  const fields = [
    ["date_from", "rustArchiveDateFrom"],
    ["date_to", "rustArchiveDateTo"],
    ["league", "rustArchiveLeague"],
    ["team", "rustArchiveTeam"],
    ["score", "rustArchiveScore"],
    ["ht_score", "rustArchiveHtScore"]
  ];
  for (const [key, id] of fields) {
    const value = byId(id)?.value?.trim();
    if (value) params.set(key, value);
  }

  const marketOrdinal = byId("rustArchiveMarket")?.value;
  const oddsMin = byId("rustArchiveOddsMin")?.value?.trim();
  const oddsMax = byId("rustArchiveOddsMax")?.value?.trim();
  if (marketOrdinal && (oddsMin || oddsMax)) {
    params.set("odds_ordinal", marketOrdinal);
    if (oddsMin) params.set("odds_min", oddsMin.replace(",", "."));
    if (oddsMax) params.set("odds_max", oddsMax.replace(",", "."));
  } else if (marketOrdinal) {
    params.set("odds_ordinal", marketOrdinal);
  }

  params.set("sort", byId("rustArchiveSort")?.value || "date");
  params.set("direction", byId("rustArchiveDirection")?.value || "desc");
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((state.page - 1) * PAGE_SIZE));
  return params;
}

function renderRows(matches) {
  const body = byId("rustArchiveRows");
  if (!body) return;
  const fragment = document.createDocumentFragment();
  for (const match of matches) {
    const row = document.createElement("tr");
    row.append(
      makeCell(match.date),
      makeCell(match.time),
      makeCell(match.league),
      makeCell(match.home_team + " – " + match.away_team, "rust-archive-match"),
      makeCell(match.ht_score),
      makeCell(match.score),
      makeCell(match.matched_odds == null ? "" : Number(match.matched_odds).toLocaleString("tr-TR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 3
      }))
    );
    fragment.appendChild(row);
  }
  body.replaceChildren(fragment);
  if (!matches.length) {
    const row = document.createElement("tr");
    const cell = makeCell("Filtrelerle eşleşen maç bulunamadı.");
    cell.colSpan = 7;
    row.appendChild(cell);
    body.appendChild(row);
  }
}

function updatePager() {
  const pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
  const previous = byId("rustArchivePrev");
  const next = byId("rustArchiveNext");
  if (previous) previous.disabled = state.page <= 1 || state.busy;
  if (next) next.disabled = state.page >= pages || state.busy;
  text("rustArchivePageInfo", "Sayfa " + state.page + " / " + pages);
  text("rustArchiveCount", formatNumber(state.total) + " eşleşme");
}

async function runQuery() {
  if (state.busy) return;
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  setBusy(true);
  setStatus("Rust arşiv sorgusu çalışıyor…");
  try {
    const params = buildQuery();
    const result = await api("/api/matches?" + params.toString(), { signal: controller.signal });
    state.total = Number(result.total || 0);
    renderRows(result.matches || []);
    updatePager();
    text("rustArchiveTiming", Number(result.elapsed_ms || 0).toLocaleString("tr-TR") + " ms SQLite sorgusu");
    setStatus("Sorgu tamamlandı · " + formatNumber(result.matches?.length || 0) + " satır döndü.", "success");
  } catch (error) {
    if (error?.name !== "AbortError") {
      setStatus("Rust sorgusu başarısız: " + (error?.message || error), "error");
    }
  } finally {
    if (state.controller === controller) {
      setBusy(false);
      updatePager();
    }
  }
}

function resetFilters() {
  for (const id of [
    "rustArchiveDateFrom", "rustArchiveDateTo", "rustArchiveLeague",
    "rustArchiveTeam", "rustArchiveScore", "rustArchiveHtScore",
    "rustArchiveOddsMin", "rustArchiveOddsMax"
  ]) {
    const node = byId(id);
    if (node) node.value = "";
  }
  const market = byId("rustArchiveMarket");
  if (market) market.value = "";
  const sort = byId("rustArchiveSort");
  if (sort) sort.value = "date";
  const direction = byId("rustArchiveDirection");
  if (direction) direction.value = "desc";
  state.page = 1;
  void runQuery();
}

export function initRustArchivePanel() {
  if (!byId("rustArchivePanel")) return;
  byId("rustArchiveSearch")?.addEventListener("click", () => {
    state.page = 1;
    void runQuery();
  });
  byId("rustArchiveReset")?.addEventListener("click", resetFilters);
  byId("rustArchiveRefresh")?.addEventListener("click", async () => {
    try {
      setStatus("Rust API bağlantısı kontrol ediliyor…");
      await loadMetadata();
      state.page = 1;
      await runQuery();
    } catch (error) {
      setStatus("Rust API bağlantısı kurulamadı: " + (error?.message || error) +
        " · proje kökündeki start-exor.ps1 dosyasını çalıştır.", "error");
    }
  });
  byId("rustArchivePrev")?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      void runQuery();
    }
  });
  byId("rustArchiveNext")?.addEventListener("click", () => {
    if (state.page * PAGE_SIZE < state.total) {
      state.page += 1;
      void runQuery();
    }
  });
  for (const id of [
    "rustArchiveDateFrom", "rustArchiveDateTo", "rustArchiveLeague",
    "rustArchiveTeam", "rustArchiveScore", "rustArchiveHtScore",
    "rustArchiveMarket", "rustArchiveOddsMin", "rustArchiveOddsMax",
    "rustArchiveSort", "rustArchiveDirection"
  ]) {
    byId(id)?.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        state.page = 1;
        void runQuery();
      }
    });
  }
  void loadMetadata()
    .then(() => runQuery())
    .catch(error => {
      setStatus("Rust API çevrimdışı: " + (error?.message || error) +
        " · API'yi rust-engine/start-server.ps1 ile başlat. Eski arşiv görünümü çalışmaya devam eder.", "warning");
    });
}
