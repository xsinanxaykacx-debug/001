const API_BASE = "http://127.0.0.1:8001";
const PAGE_SIZE = 500;
const ROW_HEIGHT = 34;
const DEFAULT_COLUMN_WIDTH = 112;
const HEADER_HEIGHT = 72;
const VIRTUAL_OVERSCAN = 8;
const VIRTUAL_CORE_URL = "https://esm.sh/@tanstack/virtual-core@3.13.12";

const state = {
  page: 1,
  total: 0,
  markets: [],
  sourceColumns: [],
  sourceRows: [],
  columnWidths: [],
  columnFilters: Object.create(null),
  sortOrdinal: 0,
  sortDirection: "desc",
  virtualCore: null,
  rowVirtualizer: null,
  columnVirtualizer: null,
  sourceGridActive: false,
  memoryEngineReady: false,
  busy: false,
  benchmarkBusy: false,
  controller: null,
  filterTimer: null,
  gridHost: null,
  scrollElement: null,
  canvas: null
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

function sourceOrdinal(name) {
  return state.sourceColumns.find(column => column.name === name)?.ordinal;
}

async function loadMetadata() {
  const [health, meta, markets] = await Promise.all([
    api("/health"),
    api("/api/archive/meta"),
    api("/api/markets")
  ]);
  state.markets = Array.isArray(markets) ? markets.filter(item => item.searchable) : [];
  try {
    const columns = await api("/api/source-columns");
    state.sourceColumns = Array.isArray(columns) ? columns : [];
  } catch {
    state.sourceColumns = [];
  }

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
      (meta.first_date && meta.last_date ? " · " + meta.first_date + " – " + meta.last_date : "") +
      (state.sourceColumns.length ? " · " + state.sourceColumns.length + " kaynak sütunu" : "")
  );
  try {
    const motor = await api("/api/motor-durumu");
    state.memoryEngineReady = Boolean(motor.ready);
    setStatus(
      state.memoryEngineReady
        ? "RAM motoru hazır · " + formatNumber(motor.matches) + " maç · " +
          formatNumber(motor.odds_values) + " oran · " +
          (Number(motor.memory_bytes || 0) / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " MB"
        : "Rust API bağlı · RAM motoru henüz hazırlanmadı",
      "success"
    );
  } catch {
    state.memoryEngineReady = false;
    setStatus("Rust motoru bağlı · " + health.service, "success");
  }
}

function setCellPosition(node, left, top, width, height) {
  node.style.left = left + "px";
  node.style.top = top + "px";
  node.style.width = width + "px";
  node.style.height = height + "px";
}

function measureSourceColumnWidths() {
  const measureCanvas = document.createElement("canvas");
  const context = measureCanvas.getContext("2d");
  if (!context) {
    state.columnWidths = state.sourceColumns.map(() => DEFAULT_COLUMN_WIDTH);
    return;
  }

  context.font = "400 12px Arial";
  state.columnWidths = state.sourceColumns.map((column, index) => {
    const name = String(column.name || "");
    const values = state.sourceRows
      .slice(0, 100)
      .map(row => String(row.values?.[index] ?? "").trim())
      .filter(Boolean);

    const numericCount = values.filter(value =>
      /^[-+]?\d+(?:[.,]\d+)?$/.test(value)
    ).length;
    const numericRatio = values.length ? numericCount / values.length : 0;
    const isDate = /^(tarih|date)$/i.test(name);
    const isTime = /^(saat|time)$/i.test(name);
    const isTeam = /ev sahibi|deplasman|home|away/i.test(name);
    const isLeague = /lig|league|sezon/i.test(name);
    const isScore = /skor|score/i.test(name);
    const isCompactNumeric = numericRatio >= 0.7 || /oran|odds|ms\s*[1x2]|kg|alt|üst|ust/i.test(name);

    if (isDate) return 94;
    if (isTime) return 68;
    if (isCompactNumeric) return 68;
    if (isScore) return 66;

    let maxTextWidth = context.measureText(name).width;
    for (const value of values) {
      maxTextWidth = Math.max(maxTextWidth, context.measureText(value).width);
    }
    const padding = isTeam ? 22 : 18;
    const minWidth = isTeam ? 96 : isLeague ? 90 : 58;
    const maxWidth = isTeam ? 174 : isLeague ? 190 : 156;
    return Math.max(minWidth, Math.min(maxWidth, Math.ceil(maxTextWidth + padding)));
  });
}

function renderVirtualGrid() {
  const { canvas, rowVirtualizer, columnVirtualizer, sourceRows, sourceColumns } = state;
  if (!canvas || !rowVirtualizer || !columnVirtualizer) return;

  const rowItems = rowVirtualizer.getVirtualItems();
  const columnItems = columnVirtualizer.getVirtualItems();
  const totalWidth = Math.max(columnVirtualizer.getTotalSize(), state.scrollElement?.clientWidth || 0);
  const totalHeight = HEADER_HEIGHT + Math.max(rowVirtualizer.getTotalSize(), state.scrollElement?.clientHeight || 0);
  canvas.style.width = totalWidth + "px";
  canvas.style.height = totalHeight + "px";

  const header = document.createElement("div");
  header.className = "rust-source-header";
  header.style.width = totalWidth + "px";
  for (const item of columnItems) {
    const column = sourceColumns[item.index];
    if (!column) continue;
    const title = document.createElement("div");
    title.className = "rust-source-head-cell";
    title.textContent = column.name + (state.sortOrdinal === column.ordinal ? (state.sortDirection === "asc" ? " ▲" : " ▼") : "");
    title.title = column.name + " · sıralamak için tıkla";
    title.tabIndex = 0;
    title.setAttribute("role", "button");
    const sortByColumn = () => {
      if (state.sortOrdinal === column.ordinal) state.sortDirection = state.sortDirection === "asc" ? "desc" : "asc";
      else { state.sortOrdinal = column.ordinal; state.sortDirection = "asc"; }
      state.page = 1;
      void runQuery();
    };
    title.addEventListener("click", sortByColumn);
    title.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); sortByColumn(); } });
    setCellPosition(title, item.start, 0, item.size, 34);

    const filterCell = document.createElement("div");
    filterCell.className = "rust-source-filter-cell";
    setCellPosition(filterCell, item.start, 34, item.size, 38);
    const input = document.createElement("input");
    input.type = "search";
    input.placeholder = "Filtrele…";
    input.setAttribute("aria-label", column.name + " filtresi");
    input.value = state.columnFilters[column.ordinal] || "";
    input.addEventListener("input", () => {
      const value = input.value.trim();
      if (value) state.columnFilters[column.ordinal] = value;
      else delete state.columnFilters[column.ordinal];
      state.page = 1;
      clearTimeout(state.filterTimer);
      state.filterTimer = setTimeout(() => void runQuery(), 320);
    });
    filterCell.appendChild(input);
    header.append(title, filterCell);
  }

  const fragment = document.createDocumentFragment();
  fragment.appendChild(header);
  for (const rowItem of rowItems) {
    const record = sourceRows[rowItem.index];
    if (!record) continue;
    for (const columnItem of columnItems) {
      const column = sourceColumns[columnItem.index];
      if (!column) continue;
      const cell = document.createElement("div");
      cell.className = "rust-source-data-cell" + (rowItem.index % 2 ? " is-even" : "");
      if (column.name === "Ev Sahibi" || column.name === "Deplasman") cell.classList.add("is-match");
      cell.textContent = record.values[columnItem.index] ?? "";
      cell.title = cell.textContent;
      setCellPosition(
        cell,
        columnItem.start,
        HEADER_HEIGHT + rowItem.start,
        columnItem.size,
        rowItem.size
      );
      fragment.appendChild(cell);
    }
  }
  canvas.replaceChildren(fragment);
}

async function loadVirtualCore() {
  if (state.virtualCore) return state.virtualCore;
  const core = await import(VIRTUAL_CORE_URL);
  if (!core?.Virtualizer || !core?.observeElementRect || !core?.observeElementOffset || !core?.elementScroll) {
    throw new Error("TanStack Virtual Core API beklenen dışa aktarımları sağlamadı.");
  }
  state.virtualCore = core;
  return core;
}

async function activateSourceGrid() {
  if (!state.sourceColumns.length) return false;
  const host = byId("rustArchiveSourceGrid");
  const table = byId("rustArchiveTable");
  if (!host || !table) return false;

  const core = await loadVirtualCore();
  host.hidden = false;
  table.hidden = true;
  host.replaceChildren();

  const scroll = document.createElement("div");
  scroll.className = "rust-source-scroll";
  const canvas = document.createElement("div");
  canvas.className = "rust-source-canvas";
  scroll.appendChild(canvas);
  host.appendChild(scroll);

  state.gridHost = host;
  state.scrollElement = scroll;
  state.canvas = canvas;

  const render = () => renderVirtualGrid();
  const common = {
    getScrollElement: () => scroll,
    overscan: VIRTUAL_OVERSCAN,
    observeElementRect: core.observeElementRect,
    observeElementOffset: core.observeElementOffset,
    scrollToFn: core.elementScroll,
    onChange: render
  };
  state.rowVirtualizer = new core.Virtualizer({
    ...common,
    count: state.sourceRows.length,
    estimateSize: () => ROW_HEIGHT
  });
  state.columnVirtualizer = new core.Virtualizer({
    ...common,
    count: state.sourceColumns.length,
    horizontal: true,
    estimateSize: index => state.columnWidths[index] || DEFAULT_COLUMN_WIDTH
  });
  // The headless core has no framework adapter to invoke its lifecycle hooks.
  // Attach the scroll element before mounting observers.
  state.rowVirtualizer._willUpdate?.();
  state.columnVirtualizer._willUpdate?.();
  state.rowVirtualizer._didMount();
  state.columnVirtualizer._didMount();
  renderVirtualGrid();
  return true;
}

function buildSourceQuery() {
  const params = new URLSearchParams();
  const addContains = (name, value) => {
    const ordinal = sourceOrdinal(name);
    if (ordinal !== undefined && value) params.set("filter." + ordinal, value);
  };
  const addRange = (name, min, max) => {
    const ordinal = sourceOrdinal(name);
    if (ordinal === undefined) return;
    if (min) params.set("filter_min." + ordinal, min.replace(",", "."));
    if (max) params.set("filter_max." + ordinal, max.replace(",", "."));
  };

  for (const [ordinal, value] of Object.entries(state.columnFilters)) {
    if (value) params.set("filter." + ordinal, value);
  }
  addRange("Tarih", byId("rustArchiveDateFrom")?.value, byId("rustArchiveDateTo")?.value);
  addContains("Lig", byId("rustArchiveLeague")?.value?.trim() || "");
  const team = byId("rustArchiveTeam")?.value?.trim();
  if (team) params.set("team", team);
  addContains("Ms Skor", byId("rustArchiveScore")?.value?.trim() || "");
  addContains("1y Skor", byId("rustArchiveHtScore")?.value?.trim() || "");

  const selectedMarket = byId("rustArchiveMarket")?.value;
  if (selectedMarket) {
    const market = state.markets.find(item => String(item.ordinal) === selectedMarket);
    if (market) {
      addRange(market.name, byId("rustArchiveOddsMin")?.value?.trim(), byId("rustArchiveOddsMax")?.value?.trim());
    }
  }

  params.set("sort_ordinal", String(state.sortOrdinal));
  params.set("direction", state.sortDirection);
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

function renderDistribution(containerId, items, total) {
  const container = byId(containerId);
  if (!container) return;
  container.replaceChildren();
  for (const item of items) {
    const count = Number(item.count || 0);
    const percent = total > 0 ? (count / total) * 100 : 0;
    const row = document.createElement("div");
    row.className = "rust-archive-dist-row";
    const heading = document.createElement("div");
    heading.className = "rust-archive-dist-heading";
    const name = document.createElement("span");
    name.textContent = item.label;
    const value = document.createElement("strong");
    value.textContent = formatNumber(count) + " · %" + percent.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    heading.append(name, value);
    const track = document.createElement("div");
    track.className = "rust-archive-dist-track";
    const bar = document.createElement("div");
    bar.className = "rust-archive-dist-bar" + (item.color ? " is-" + item.color : "");
    bar.style.width = Math.max(0, Math.min(100, percent)) + "%";
    track.appendChild(bar);
    row.append(heading, track);
    container.appendChild(row);
  }
}

function renderSummary(summary = {}) {
  text("rustArchiveSummaryMatches", formatNumber(summary.matches ?? state.total));
  text("rustArchiveSummaryLeagues", formatNumber(summary.leagues ?? 0));
  text("rustArchiveSummarySeasons", formatNumber(summary.seasons ?? 0));
  text("rustArchiveSummaryTeams", formatNumber(summary.teams ?? 0));
  text("rustArchiveSummaryGoals", formatNumber(summary.total_goals ?? 0));
  const scored = Number(summary.scored_matches || 0);
  text("rustArchiveSummaryScored", formatNumber(scored) + " skorlu maç");
  renderDistribution("rustArchiveSummaryMs", [
    { label: "MS 1", count: summary.ms1, color: "success" },
    { label: "MS X", count: summary.msx, color: "warning" },
    { label: "MS 2", count: summary.ms2, color: "danger" }
  ], scored);
  renderDistribution("rustArchiveSummaryKg", [
    { label: "KG Var", count: summary.kg_yes, color: "success" },
    { label: "KG Yok", count: summary.kg_no, color: "danger" }
  ], scored);
  renderDistribution("rustArchiveSummary25", [
    { label: "2,5 Alt", count: summary.under25, color: "info" },
    { label: "2,5 Üst", count: summary.over25, color: "warning" }
  ], scored);
}


function renderFilteredTeamCards() {
  const host = byId("rustArchiveTeamPerformance");
  if (!host) return;
  host.replaceChildren();
  const names = state.sourceColumns.map(column => String(column.name || ""));
  const indexOf = (...patterns) => names.findIndex(name => patterns.some(pattern => pattern.test(name)));
  const idx = {
    leagueSeason: indexOf(/^lig\\s*\\/\\s*sezon$/i, /^lig-sezon$/i),
    league: indexOf(/^lig$/i, /^league$/i),
    season: indexOf(/^sezon$/i, /^season$/i),
    home: indexOf(/^ev sahibi$/i, /^home team$/i),
    away: indexOf(/^deplasman$/i, /^away team$/i),
    ht: indexOf(/^1y skor$/i, /^iy skor$/i, /^ilk yarı skor$/i, /^ht score$/i),
    ft: indexOf(/^ms skor$/i, /^skor$/i, /^ft score$/i)
  };
  const teamInput = byId("rustArchiveTeam")?.value?.trim() || "";
  const homeFilter = idx.home >= 0 ? String(state.columnFilters[state.sourceColumns[idx.home].ordinal] || "").trim() : "";
  const awayFilter = idx.away >= 0 ? String(state.columnFilters[state.sourceColumns[idx.away].ordinal] || "").trim() : "";
  const teamFilter = teamInput || homeFilter || awayFilter;
  const note = document.createElement("p");
  note.className = "rust-team-performance-note";
  if (!teamFilter) {
    note.textContent = "Takım performans kartlarını görmek için Takım filtresine veya Ev Sahibi / Deplasman sütun filtresine takım adı yaz.";
    host.appendChild(note);
    return;
  }
  if (idx.home < 0 || idx.away < 0 || idx.ft < 0) {
    note.textContent = "Takım performansı için Ev Sahibi, Deplasman ve Skor sütunları bulunamadı.";
    host.appendChild(note);
    return;
  }
  const valueAt = (row, index) => index < 0 ? "" : String(row.values?.[index] ?? "").trim();
  const rawRows = state.sourceRows.map(row => ({
    leagueSeason: idx.leagueSeason >= 0 ? valueAt(row, idx.leagueSeason) :
      [valueAt(row, idx.league), valueAt(row, idx.season)].filter(Boolean).join(" · "),
    home: valueAt(row, idx.home), away: valueAt(row, idx.away),
    ht: valueAt(row, idx.ht), ft: valueAt(row, idx.ft)
  })).filter(row => row.home && row.away);
  const norm = value => String(value || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("tr-TR").replace(/\\s+/g, " ").trim();
  const candidates = new Set();
  for (const row of rawRows) for (const name of [row.home, row.away]) if (norm(name).includes(norm(teamFilter))) candidates.add(name);
  if (candidates.size !== 1) {
    note.textContent = candidates.size ? "Takım filtresi birden fazla takımla eşleşiyor. Daha belirgin takım adı yaz." : "Filtrelenen sonuçlarda bu takıma ait maç bulunamadı.";
    host.appendChild(note);
    return;
  }
  const team = [...candidates][0];
  const selectedRows = rawRows.filter(row => norm(row.home) === norm(team) || norm(row.away) === norm(team));
  const scopes = [...new Set(selectedRows.map(row => row.leagueSeason).filter(Boolean))];
  if (scopes.length !== 1) {
    note.textContent = scopes.length
      ? "Bu takım filtre sonucunda " + scopes.length + " farklı lig/sezonda görünüyor. Tek bir Lig/Sezon filtresi uygula; sezonlar birleştirilmiyor."
      : "Lig/Sezon bilgisi bulunamadı. Lig ve sezon sütunlarını kontrol et.";
    host.appendChild(note);
    return;
  }
  if (state.total > state.sourceRows.length) {
    note.textContent = "Kart hesaplaması eksik kalır: " + formatNumber(state.sourceRows.length) + " / " + formatNumber(state.total) + " satır yüklendi. Önce sonuç kümesini 500 maçın altına filtrele.";
    host.appendChild(note);
    return;
  }
  const rows = selectedRows.filter(row => row.leagueSeason === scopes[0]);
  const parse = value => {
    const match = String(value || "").match(/^(\\d+)\\s*[-:–—]\\s*(\\d+)$/);
    return match ? { h: Number(match[1]), a: Number(match[2]), total: Number(match[1]) + Number(match[2]) } : null;
  };
  const ft = rows.map(row => ({ row, score: parse(row.ft) })).filter(item => item.score);
  const ht = rows.map(row => ({ row, score: parse(row.ht) })).filter(item => item.score);
  const pct = (count, total) => total ? "%" + (count * 100 / total).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " (" + count + "/" + total + ")" : "—";
  const resultCounts = items => {
    const counts = [0,0,0];
    for (const item of items) counts[item.score.h > item.score.a ? 0 : item.score.h === item.score.a ? 1 : 2]++;
    return counts.map(count => pct(count, items.length));
  };
  const card = document.createElement("article");
  card.className = "rust-team-performance-card";
  const heading = document.createElement("div");
  heading.className = "rust-team-performance-heading";
  const title = document.createElement("strong");
  title.textContent = team + " · " + scopes[0];
  const count = document.createElement("span");
  count.textContent = rows.length + " maç · İY " + ht.length + " skorlu · MS " + ft.length + " skorlu";
  heading.append(title, count);
  card.appendChild(heading);
  const metrics = document.createElement("div");
  metrics.className = "rust-team-performance-grid";
  const addMetric = (label, value) => {
    const item = document.createElement("div");
    item.className = "rust-team-performance-metric";
    const name = document.createElement("span"); name.textContent = label;
    const val = document.createElement("strong"); val.textContent = value;
    item.append(name, val); metrics.appendChild(item);
  };
  ["1","X","2"].forEach((label,i)=>addMetric("İY "+label,resultCounts(ht)[i]));
  ["1","X","2"].forEach((label,i)=>addMetric("MS "+label,resultCounts(ft)[i]));
  const yes = ft.filter(item => item.score.h > 0 && item.score.a > 0).length;
  addMetric("KG Var",pct(yes,ft.length)); addMetric("KG Yok",pct(ft.length-yes,ft.length));
  for (const line of [1.5,2.5,3.5]) {
    const under = ft.filter(item=>item.score.total<line).length;
    addMetric(String(line).replace(".",",")+" Alt",pct(under,ft.length));
    addMetric(String(line).replace(".",",")+" Üst",pct(ft.length-under,ft.length));
  }
  for (const [label,test] of [["0–1",n=>n<=1],["2–3",n=>n>=2&&n<=3],["4–5",n=>n>=4&&n<=5],["6+",n=>n>=6]]) {
    addMetric(label+" gol",pct(ft.filter(item=>test(item.score.total)).length,ft.length));
  }
  card.appendChild(metrics);
  const foot = document.createElement("p");
  foot.className = "rust-team-performance-note";
  foot.textContent = "Yalnızca ekrandaki filtrelenmiş sonuçlar kullanıldı. Skoru eksik maçlar yüzdelerin paydasına alınmadı; bu değerler tahmin değildir.";
  card.appendChild(foot);
  host.appendChild(card);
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

async function runLegacyQuery(controller) {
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
  const result = await api("/api/matches?" + params.toString(), { signal: controller.signal });
  state.total = Number(result.total || 0);
  renderRows(result.matches || []);
  updatePager();
  text("rustArchiveTiming", Number(result.elapsed_ms || 0).toLocaleString("tr-TR") + " ms SQLite sorgusu");
  setStatus("Sorgu tamamlandı · " + formatNumber(result.matches?.length || 0) + " satır döndü.", "success");
}

async function runSourceQuery(controller) {
  const result = await api("/api/source-query?" + buildSourceQuery().toString(), { signal: controller.signal });
  state.total = Number(result.total || 0);
  renderSummary(result.summary || { matches: state.total });
  state.sourceColumns = result.columns || state.sourceColumns;
  state.sourceRows = result.rows || [];
  renderFilteredTeamCards();
  measureSourceColumnWidths();
  if (state.rowVirtualizer && state.columnVirtualizer) {
    state.rowVirtualizer.setOptions({ ...state.rowVirtualizer.options, count: state.sourceRows.length });
    state.columnVirtualizer.setOptions({
      ...state.columnVirtualizer.options,
      count: state.sourceColumns.length,
      estimateSize: index => state.columnWidths[index] || DEFAULT_COLUMN_WIDTH
    });
    state.columnVirtualizer.measure?.();
    if (state.page === 1 && state.scrollElement) state.scrollElement.scrollTop = 0;
    renderVirtualGrid();
  }
  updatePager();
  text(
    "rustArchiveTiming",
    Number(result.elapsed_ms || 0).toLocaleString("tr-TR") +
      (state.memoryEngineReady ? " ms · RAM motoru aktif / SQLite sayfa" : " ms SQLite sorgusu")
  );
  setStatus(
    (state.memoryEngineReady ? "Rust RAM/SQLite" : "Rust/SQLite") + " · " +
      formatNumber(state.total) + " eşleşme · " + state.sourceColumns.length +
      " sütun · sayfada " + state.sourceRows.length + " satır",
    "success"
  );
}

function clearSourceBenchmark() {
  if (state.benchmarkBusy) return;
  const panel = byId("rustArchiveBenchmarkPanel");
  const body = byId("rustArchiveBenchmarkRows");
  if (body) {
    const row = document.createElement("tr");
    const cell = makeCell("Ölçüm başlatılmadı.");
    cell.colSpan = 6;
    row.appendChild(cell);
    body.replaceChildren(row);
  }
  text("rustArchiveBenchmarkStatus", "Henüz ölçüm yapılmadı.");
  if (panel) panel.hidden = true;
}

async function prepareMemoryEngine() {
  const button = byId("rustArchivePrepareMemory");
  if (button) button.disabled = true;
  setStatus("RAM motoru hazırlanıyor · arşiv bir kez okunuyor…");
  try {
    const motor = await api("/api/motoru-hazirla");
    state.memoryEngineReady = Boolean(motor.ready);
    setStatus(
      "RAM motoru hazır · " + formatNumber(motor.matches) + " maç · " +
      formatNumber(motor.odds_values) + " oran · " +
      (Number(motor.memory_bytes || 0) / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " MB",
      "success"
    );
    if (state.sourceGridActive) {
      state.page = 1;
      await runQuery();
    }
  } catch (error) {
    state.memoryEngineReady = false;
    setStatus("RAM motoru hazırlanamadı: " + (error?.message || error), "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function runSourceBenchmark() {
  if (state.busy || state.benchmarkBusy) return;
  const button = byId("rustArchiveBenchmark");
  const panel = byId("rustArchiveBenchmarkPanel");
  const body = byId("rustArchiveBenchmarkRows");
  state.benchmarkBusy = true;
  if (button) button.disabled = true;
  if (panel) panel.hidden = false;
  text("rustArchiveBenchmarkStatus", state.memoryEngineReady
    ? "RAM sütun dizileri ve metin indeksleri ölçülüyor…"
    : "Sütunlar ölçülüyor… 10.000 satırlık örnek taraması; indeksli alanlarda tüm arşiv.");
  if (body) {
    const row = document.createElement("tr");
    const cell = makeCell("Benchmark çalışıyor…");
    cell.colSpan = 6;
    row.appendChild(cell);
    body.replaceChildren(row);
  }

  try {
    const result = await api("/api/source-benchmark");
    const fragment = document.createDocumentFragment();
    for (const [index, item] of (result.results || []).entries()) {
      const row = document.createElement("tr");
      row.append(
        makeCell(index + 1),
        makeCell(item.name + " · " + item.ordinal),
        makeCell(item.mode),
        makeCell(formatNumber(item.matches)),
        makeCell(Number(item.elapsed_ms || 0).toLocaleString("tr-TR", {
          minimumFractionDigits: 3,
          maximumFractionDigits: 3
        }) + " ms"),
        makeCell(item.sample || "—")
      );
      row.lastElementChild.title = item.sample || "";
      fragment.appendChild(row);
    }
    if (body) body.replaceChildren(fragment);
    const totalMs = Number(result.elapsed_ms || 0);
    text(
      "rustArchiveBenchmarkStatus",
      formatNumber(result.columns) + " sütun ölçüldü · toplam " +
      totalMs.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) +
      " ms · arşiv " + formatNumber(result.archive_matches) + " maç. Metin araması ilk " +
      formatNumber(result.sample_rows) + " satırda; FTS alanları tüm arşivde ölçüldü." +
      (state.memoryEngineReady ? " Oran sütunları RAM'den tarandı." : " En yavaş sütunlar üstte.")
    );
  } catch (error) {
    text("rustArchiveBenchmarkStatus", "Benchmark başarısız: " + (error?.message || error));
    if (body) {
      const row = document.createElement("tr");
      const cell = makeCell(error?.message || String(error));
      cell.colSpan = 6;
      row.appendChild(cell);
      body.replaceChildren(row);
    }
  } finally {
    state.benchmarkBusy = false;
    if (button) button.disabled = state.busy;
  }
}

async function runQuery() {
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  setBusy(true);
  setStatus("Rust arşiv sorgusu çalışıyor…");
  try {
    if (state.sourceGridActive) await runSourceQuery(controller);
    else await runLegacyQuery(controller);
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
  state.columnFilters = Object.create(null);
  const market = byId("rustArchiveMarket");
  if (market) market.value = "";
  state.sortOrdinal = sourceOrdinal("Tarih") ?? 0;
  state.sortDirection = "desc";
  state.page = 1;
  if (state.scrollElement) state.scrollElement.scrollTop = 0;
  void runQuery();
}

export async function initRustArchivePanel() {
  if (!byId("rustArchivePanel")) return;
  byId("rustArchiveReset")?.addEventListener("click", resetFilters);
  byId("rustArchiveBenchmark")?.addEventListener("click", () => void runSourceBenchmark());
  byId("rustArchivePrepareMemory")?.addEventListener("click", () => void prepareMemoryEngine());
  byId("rustArchiveBenchmarkClear")?.addEventListener("click", clearSourceBenchmark);
  byId("rustArchiveRefresh")?.addEventListener("click", async () => {
    try {
      setStatus("Rust API bağlantısı kontrol ediliyor…");
      await loadMetadata();
      state.page = 1;
      if (!state.sourceGridActive && state.sourceColumns.length) {
        try { await activateSourceGrid(); state.sourceGridActive = true; } catch { /* legacy table remains available */ }
      }
      await runQuery();
    } catch (error) {
      setStatus("Rust API bağlantısı kurulamadı: " + (error?.message || error) +
        " · API'yi rust-engine/start-server.ps1 ile başlat.", "error");
    }
  });
  byId("rustArchivePrev")?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      if (state.scrollElement) state.scrollElement.scrollTop = 0;
      void runQuery();
    }
  });
  byId("rustArchiveNext")?.addEventListener("click", () => {
    if (state.page * PAGE_SIZE < state.total) {
      state.page += 1;
      if (state.scrollElement) state.scrollElement.scrollTop = 0;
      void runQuery();
    }
  });
  for (const id of []) {
    byId(id)?.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        state.page = 1;
        void runQuery();
      }
    });
  }
  try {
    await loadMetadata();
    if (state.sourceColumns.length) {
      try {
        await activateSourceGrid();
        state.sourceGridActive = true;
        setStatus(
          "TanStack Virtual hazır · " + state.sourceColumns.length + " kaynak sütunu" +
          (state.memoryEngineReady ? " · RAM motoru hazır" : " · RAM motoru bekliyor"),
          "success"
        );
      } catch (error) {
        const host = byId("rustArchiveSourceGrid");
        const table = byId("rustArchiveTable");
        if (host) host.hidden = true;
        if (table) table.hidden = false;
        setStatus("TanStack Virtual yüklenemedi; klasik Rust sonuç tablosu kullanılacak: " +
          (error?.message || error), "warning");
      }
    }
    await runQuery();
  } catch (error) {
    setStatus("Rust API çevrimdışı: " + (error?.message || error) +
      " · API'yi rust-engine/start-server.ps1 ile başlat. Eski arşiv görünümü çalışmaya devam eder.", "warning");
  }
}
