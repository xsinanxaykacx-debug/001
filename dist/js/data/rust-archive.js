const getApiBase = () => (typeof window !== "undefined" && window.EXOR_CONFIG?.rustApi) || "http://127.0.0.1:8001";
const PAGE_SIZE = 500;
const ROW_HEIGHT = 34;
const DEFAULT_COLUMN_WIDTH = 112;
const HEADER_HEIGHT = 72;
const VIRTUAL_OVERSCAN = 8;
const VIRTUAL_CORE_URL = "https://esm.sh/@tanstack/virtual-core@3.13.12";

import { getCurrentBulletin } from "../iddaa/provider.js";

export const state = {
  page: 1,
  total: 0,
  markets: [],
  sourceColumns: [],
  sourceRows: [],
  columnWidths: [],
  columnFilters: Object.create(null),
  exactColumnFilters: new Set(),
  filterHistory: [],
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
  canvas: null,
  teamPerformanceTimer: null,
  teamPerformanceController: null,
  bulletinMatchActive: false,
  bulletinMatchRows: [],
  bulletinMatchCandidates: [],
  bulletinMatchOdds: [],
  bulletinMatchTolerance: 0.03,
  bulletinFilterOrdinals: new Set(),
  bulletinMatchedOrdinals: new Set()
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
  const response = await fetch(getApiBase() + path, {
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

export function renderFilterHistory() {
  const host = byId("rustArchiveFilterHistory");
  const list = byId("rustArchiveFilterList");
  const count = byId("rustArchiveFilterCount");
  if (!host || !list || !count) return;
  list.replaceChildren();
  count.textContent = state.filterHistory.length + " filtre";
  host.hidden = state.filterHistory.length === 0;
  for (const item of state.filterHistory) {
    const row = document.createElement("div");
    row.className = "rust-archive-filter-item" + (state.bulletinMatchedOrdinals.has(Number(item.ordinal)) ? " is-bulletin-match" : "");
    const content = document.createElement("div");
    content.className = "rust-archive-filter-content";
    const label = document.createElement("span");
    label.className = "rust-archive-filter-label";
    label.textContent = item.name;
    const value = document.createElement("strong");
    value.textContent = item.value;
    content.append(label, value);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "rust-archive-filter-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", item.name + " filtresini kaldır");
    remove.addEventListener("click", () => {
      delete state.columnFilters[item.ordinal];
      state.exactColumnFilters.delete(item.ordinal);
      state.filterHistory = state.filterHistory.filter(entry => entry.ordinal !== item.ordinal);
      state.page = 1;
      renderFilterHistory();
      renderVirtualGrid();
      void runQuery();
    });
    row.append(content, remove);
    list.appendChild(row);
  }
}

export function renderVirtualGrid() {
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
    filterCell.className = "rust-source-filter-cell" + (state.bulletinMatchedOrdinals.has(Number(column.ordinal)) ? " is-bulletin-match" : "");
    setCellPosition(filterCell, item.start, 34, item.size, 38);
    const input = document.createElement("input");
    input.type = "search";
    input.placeholder = "Filtrele…";
    input.setAttribute("aria-label", column.name + " filtresi");
    input.value = state.columnFilters[column.ordinal] || "";
    if (state.bulletinMatchedOrdinals.has(Number(column.ordinal))) input.classList.add("is-bulletin-match");
    input.addEventListener("input", () => {
      const value = input.value.trim();
      if (value) state.columnFilters[column.ordinal] = value;
      else delete state.columnFilters[column.ordinal];
      state.filterHistory = state.filterHistory.filter(item => item.ordinal !== column.ordinal);
      renderFilterHistory();
      state.exactColumnFilters.delete(column.ordinal);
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
      cell.title = cell.textContent ? column.name + ": " + cell.textContent + " · filtreye aktarmak için tıkla" : column.name;
      if (cell.textContent.trim()) {
        cell.classList.add("is-clickable");
        cell.tabIndex = 0;
        cell.setAttribute("role", "button");
        cell.setAttribute("aria-label", column.name + " filtresini " + cell.textContent + " değeriyle doldur");
        const applyCellFilter = () => {
          const value = cell.textContent.trim();
          if (!value) return;
          state.columnFilters[column.ordinal] = value;
          const historyItem = { ordinal: column.ordinal, name: column.name, value };
          const historyIndex = state.filterHistory.findIndex(item => item.ordinal === column.ordinal);
          if (historyIndex >= 0) state.filterHistory[historyIndex] = historyItem;
          else state.filterHistory.push(historyItem);
          renderFilterHistory();
          if (/^[-+]?\d+(?:[.,]\d+)?$/.test(value)) state.exactColumnFilters.add(column.ordinal);
          else state.exactColumnFilters.delete(column.ordinal);
          state.page = 1;
          if (state.scrollElement) state.scrollElement.scrollTop = 0;
          renderVirtualGrid();
          const filterLabel = column.name + " filtresi";
          const filterInput = Array.from(state.canvas?.querySelectorAll(".rust-source-filter-cell input") || [])
            .find(input => input.getAttribute("aria-label") === filterLabel);
          filterInput?.focus({ preventScroll: true });
          void runQuery();
        };
        cell.addEventListener("click", applyCellFilter);
        cell.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            applyCellFilter();
          }
        });
      }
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

export function buildSourceQuery(options = {}) {
  const sourceColumns = options.sourceColumns ?? state.sourceColumns;
  const columnFilters = options.columnFilters ?? state.columnFilters;
  const exactColumnFilters = options.exactColumnFilters ?? state.exactColumnFilters;
  const markets = options.markets ?? state.markets;
  const page = options.page ?? state.page;
  const sortOrdinal = options.sortOrdinal ?? state.sortOrdinal;
  const sortDirection = options.sortDirection ?? state.sortDirection;
  const fields = options.fields || {};
  const fieldValue = id => fields[id] ?? byId(id)?.value;
  const ordinalFor = name => sourceColumns.find(column => column.name === name)?.ordinal;
  const params = new URLSearchParams();
  const addContains = (name, value) => {
    const ordinal = ordinalFor(name);
    if (ordinal !== undefined && value) params.set("filter." + ordinal, value);
  };
  const addRange = (name, min, max) => {
    const ordinal = ordinalFor(name);
    if (ordinal === undefined) return;
    if (min) params.set("filter_min." + ordinal, min.replace(",", "."));
    if (max) params.set("filter_max." + ordinal, max.replace(",", "."));
  };

  for (const [ordinal, value] of Object.entries(columnFilters)) {
    if (!value) continue;
    const columnName = sourceColumns.find(column => Number(column.ordinal) === Number(ordinal))?.name || "";
    const normalizedName = columnName.toLocaleLowerCase("tr-TR").replace(/[ıİ]/g, "i").replace(/[^a-z]/g, "");
    const isGoalCountColumn = ["evgol", "depgol", "iyevgol", "iydepgol", "homescore", "awayscore", "homegoals", "awaygoals", "ht_home_goals", "ht_away_goals"].includes(normalizedName);
    const numericValue = /^[-+]?\d+(?:[.,]\d+)?$/.test(value);
    const exactNumeric = numericValue && (exactColumnFilters.has(Number(ordinal)) || isGoalCountColumn);
    params.set("filter." + ordinal, exactNumeric ? "=" + value.replace(",", ".") : value);
  }
  addRange("Tarih", fieldValue("rustArchiveDateFrom"), fieldValue("rustArchiveDateTo"));
  addContains("Lig", String(fieldValue("rustArchiveLeague") || "").trim());
  const team = String(fieldValue("rustArchiveTeam") || "").trim();
  if (team) params.set("team", team);
  addContains("Ms Skor", String(fieldValue("rustArchiveScore") || "").trim());
  addContains("1y Skor", String(fieldValue("rustArchiveHtScore") || "").trim());

  const selectedMarket = fieldValue("rustArchiveMarket");
  if (selectedMarket) {
    const market = markets.find(item => String(item.ordinal) === String(selectedMarket));
    if (market) {
      addRange(market.name, String(fieldValue("rustArchiveOddsMin") || "").trim(), String(fieldValue("rustArchiveOddsMax") || "").trim());
    }
  }

  params.set("sort_ordinal", String(sortOrdinal));
  params.set("direction", sortDirection);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  return params;
}


const BULLETIN_ODDS_KEYS = {
  MS1:["ms1","macsonucu1","ms1oran","macsonucu1oran"], MSX:["msx","msxoran","macsonucux","macsonucuxoran"], MS2:["ms2","ms2oran","macsonucu2","macsonucu2oran"],
  IY1:["iy1","ilk yari1","iy1oran"], IYX:["iyx","iyxoran","ilk yarix"], IY2:["iy2","iy2oran","ilk yari2"],
  KGVar:["kgvar","karsilikligolvar","kgvaroran"], KGYok:["kgyok","karsilikligolyok","kgyokoran"],
  IY05Alt:["iy05alt","iy0.5alt","ilk yari05alt"], IY05Ust:["iy05ust","iy0.5ust","ilk yari05ust"],
  TGA01:["tga01","toplamgol01"], TGA23:["tga23","toplamgol23"], TGA45:["tga45","toplamgol45"], TGA6:["tga6","toplamgol6"]
};
for (const line of ["05","15","25","35","45","55","65","75","85","95"]) {
  const n=(Number(line)/10).toFixed(1);
  BULLETIN_ODDS_KEYS["A"+line+"Alt"]=[line+"alt",n+"alt","ms"+line+"alt"];
  BULLETIN_ODDS_KEYS["A"+line+"Ust"]=[line+"ust",n+"ust","ms"+line+"ust"];
}
function normalizeOddsColumnName(value) {
  return String(value||"").toLocaleLowerCase("tr-TR").replace(/ı/g,"i").replace(/ü/g,"u").replace(/ş/g,"s").replace(/ğ/g,"g").replace(/ö/g,"o").replace(/ç/g,"c").replace(/[^a-z0-9]/g,"");
}
export function getArchiveOddsColumns(sourceColumns = state.sourceColumns) {
  const aliases=new Map();
  for (const [key,names] of Object.entries(BULLETIN_ODDS_KEYS)) for (const name of names) aliases.set(normalizeOddsColumnName(name),key);
  const found=[], excluded=/^(tarih|date|saat|time|lig|league|evsahibi|deplasman|home|away|skor|score|sezon|season)$/;
  const hints=/(oran|odds|ms1|msx|ms2|iy|kg|alt|ust|over|under|handikap|handicap|korner|corner|kart|card|cifte|sans|gol|goal|devre|yari)/;
  for(let index=0;index<sourceColumns.length;index++){
    const column=sourceColumns[index], normalized=normalizeOddsColumnName(column.name);
    if(!normalized||excluded.test(normalized)) continue;
    let key=aliases.get(normalized);
    if(!key) key=Object.keys(BULLETIN_ODDS_KEYS).find(candidate=>{
      const compact=normalizeOddsColumnName(candidate);
      return normalized===compact||normalized===compact+"oran"||(normalized.startsWith(compact)&&/oran|odds/.test(normalized));
    });
    if(!key&&hints.test(normalized)&&/(oran|odds)/.test(normalized)) key="COL_"+normalized;
    if(key) found.push({key,index,name:column.name,ordinal:column.ordinal});
  }
  return found;
}

export function resolveBulletinOdd(odds, column, markets = []) {
  if (odds[column.key] != null) return odds[column.key];
  const columnName = normalizeOddsColumnName(column.name);
  const aliases = BULLETIN_ODDS_KEYS[column.key] || [];
  for (const alias of aliases) {
    const value = odds[alias] ?? odds[normalizeOddsColumnName(alias)];
    if (value != null) return value;
  }
  for (const [key, value] of Object.entries(odds || {})) {
    if (!key.startsWith("MKT_")) continue;
    const parts = key.split("_").slice(1).filter(Boolean);
    if (parts.length >= 2 && parts.every(part => columnName.includes(part))) return value;
  }
  const token = value => normalizeOddsColumnName(value);
  for (const market of Array.isArray(markets) ? markets : []) {
    const t = Number(market.t), st = Number(market.st);
    const line = String(market.sov ?? "").replace(/\\.0$/, "").replace(",", ".");
    const label = market.marketName || market.mn || market.name || market.n || market.label || market.desc || market.d || "";
    for (const outcome of Array.isArray(market.o) ? market.o : []) {
      const outcomeName = String(outcome.n || "").trim();
      const outcomeToken = token(outcomeName);
      const lineToken = token(line);
      const labelToken = token(label);
      const candidates = [];
      if (labelToken) {
        candidates.push(labelToken + lineToken + outcomeToken, labelToken + outcomeToken);
      }
      if (t === 1 && st === 1) {
        const result = ({ "1":"ms1", "0":"msx", "2":"ms2" })[outcomeName];
        if (result) candidates.push(result, "macsonucu" + (outcomeName === "0" ? "x" : outcomeName));
      }
      if (t === 2 && st === 89) candidates.push("karsilikligol" + outcomeToken, "kg" + outcomeToken);
      if (t === 2 && st === 88) candidates.push("iy" + outcomeToken, "ilkyari" + outcomeToken);
      if (t === 2 && st === 60) candidates.push("iy" + token(line) + outcomeToken, "ilkyari" + token(line) + outcomeToken);
      if (t === 4 && (st === 14 || st === 203)) candidates.push(token(line) + outcomeToken, "ms" + token(line) + outcomeToken, "toplamgol" + token(line) + outcomeToken);
      if (t === 2 && st === 90) candidates.push("iyms" + token(outcomeName).replace(/x/g, "x"));
      if (t === 2 && st === 4) candidates.push("tga" + token(outcomeName).replace(/gol/g, ""));
      if (candidates.some(candidate => candidate && (columnName === candidate || columnName.includes(candidate) || candidate.includes(columnName)))) {
        return outcome.odd;
      }
    }
  }
  return undefined;
}

export async function applyBulletinMatchOdds(match) {
  if (!match) return false;

  // The legacy archive table can return rows even when the initial
  // /api/source-columns request failed. Rehydrate the column schema before
  // rejecting the bulletin action.
  if (!state.sourceColumns.length) {
    try {
      const columns = await api("/api/source-columns");
      if (Array.isArray(columns) && columns.length) {
        state.sourceColumns = columns;
      }
    } catch {
      // Try the source-query response below; it also carries the schema.
    }
  }
  if (!state.sourceColumns.length) {
    try {
      const result = await api("/api/source-query?limit=1&offset=0");
      if (Array.isArray(result.columns) && result.columns.length) {
        state.sourceColumns = result.columns;
      }
    } catch {
      // The detailed error is shown by the final readiness message.
    }
  }
  if (!state.sourceColumns.length) {
    setStatus("Arşiv sütunları API'den alınamadı. Rust API bağlantısını yenile.", "warning");
    byId("rustArchivePanel")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    return false;
  }

  const columns = getArchiveOddsColumns();
  const odds = match.odds && typeof match.odds === "object" ? match.odds : {};
  const updates = [];
  for (const column of columns) {
    const raw = resolveBulletinOdd(odds, column, match.markets);
    const numeric = Number(String(raw ?? "").trim().replace(",", "."));
    if (!Number.isFinite(numeric) || numeric <= 1) continue;
    updates.push({
      column,
      value: numeric.toFixed(2).replace(".", ","),
      odd: numeric
    });
  }

  if (!updates.length) {
    setStatus(match.home + " – " + match.away + ": arşiv sütunlarıyla eşleşen geçerli oran bulunamadı.", "warning");
    return false;
  }

  for (const item of updates) {
    const ordinal = Number(item.column.ordinal);
    state.columnFilters[ordinal] = item.value;
    state.exactColumnFilters.add(ordinal);
    const historyItem = { ordinal, name: item.column.name, value: item.value };
    const historyIndex = state.filterHistory.findIndex(entry => Number(entry.ordinal) === ordinal);
    if (historyIndex >= 0) state.filterHistory[historyIndex] = historyItem;
    else state.filterHistory.push(historyItem);
  }

  state.bulletinMatchActive = true;
  state.bulletinMatchedOrdinals = new Set();
  state.bulletinMatchOdds = updates.map(item => ({
    name: item.column.name,
    odd: item.odd,
    index: item.column.index,
    ordinal: Number(item.column.ordinal)
  }));
  state.bulletinMatchRows = [];
  state.page = 1;
  if (state.scrollElement) state.scrollElement.scrollTop = 0;
  renderFilterHistory();
  renderVirtualGrid();
  byId("rustArchivePanel")?.scrollIntoView?.({ behavior: "smooth", block: "start" });

  setStatus(
    match.home + " – " + match.away + " · " + updates.length +
    " market oranı filtre alanlarına aktarıldı · 5/5 eşleşme aranıyor…",
    "info"
  );
  await runArchiveBulletinMatch(match);
  return true;
}

export function summarizeBulletinRows(rows, columns) {
  const normalized = name => String(name || "").toLocaleLowerCase("tr-TR")
    .replace(/[ıİ]/g, "i").replace(/[^a-z0-9]/g, "");
  const names = columns.map(column => normalized(column.name));
  const findExact = aliases => aliases.map(alias => names.indexOf(alias)).find(index => index >= 0) ?? -1;
  const findPrefix = aliases => names.findIndex(name => aliases.some(alias => name.startsWith(alias)));
  const indexes = {
    league: findExact(["lig", "ligsezon", "league"]),
    date: findExact(["tarih", "date", "tarihsaat", "datetime"]),
    home: findExact(["evsahibi", "hometeam"]),
    away: findExact(["deplasman", "awayteam"]),
    ft: findExact(["msskor", "ftscore", "score", "skor"]),
    ht: findExact(["iyskor", "1yskor", "htscore"])
  };
  if (indexes.league < 0) indexes.league = findPrefix(["lig", "league"]);
  if (indexes.date < 0) indexes.date = findPrefix(["tarih", "date"]);
  if (indexes.home < 0) indexes.home = findPrefix(["evsahibi", "hometeam"]);
  if (indexes.away < 0) indexes.away = findPrefix(["deplasman", "awayteam"]);
  if (indexes.ft < 0) indexes.ft = names.findIndex(name => name.includes("msskor") || name.includes("ftscore"));
  if (indexes.ht < 0) indexes.ht = names.findIndex(name => name.includes("iyskor") || name.includes("htscore"));
  const value = (row, index) => index < 0 ? "" : String(row.values?.[index] ?? "").trim();
  const parseScore = raw => {
    const match = String(raw).match(/(\d+)\s*[-:]\s*(\d+)/);
    return match ? [Number(match[1]), Number(match[2])] : null;
  };
  const summary = { matches: rows.length, leagues: 0, seasons: 0, teams: 0, total_goals: 0,
    scored_matches: 0, ms1: 0, msx: 0, ms2: 0, kg_yes: 0, kg_no: 0,
    under15: 0, over15: 0, under25: 0, over25: 0, under35: 0, over35: 0,
    ht_scored: 0, ht1: 0, htx: 0, ht2: 0, ht_under05: 0, ht_over05: 0,
    tg01: 0, tg23: 0, tg45: 0, tg6plus: 0 };
  const leagues = new Set(), seasons = new Set(), teams = new Set();
  for (const row of rows) {
    const league = value(row, indexes.league), date = value(row, indexes.date);
    if (league) leagues.add(league);
    const year = date.match(/(?:19|20)\d{2}/)?.[0];
    if (year) seasons.add(year);
    for (const index of [indexes.home, indexes.away]) {
      const team = value(row, index);
      if (team) teams.add(team);
    }
    const ft = parseScore(value(row, indexes.ft));
    if (ft) {
      const goals = ft[0] + ft[1];
      summary.scored_matches++;
      summary.total_goals += goals;
      if (ft[0] > ft[1]) summary.ms1++;
      else if (ft[0] === ft[1]) summary.msx++;
      else summary.ms2++;
      if (ft[0] > 0 && ft[1] > 0) summary.kg_yes++;
      else summary.kg_no++;
      if (goals <= 1) summary.under15++; else summary.over15++;
      if (goals <= 2) summary.under25++; else summary.over25++;
      if (goals <= 3) summary.under35++; else summary.over35++;
      if (goals <= 1) summary.tg01++;
      else if (goals <= 3) summary.tg23++;
      else if (goals <= 5) summary.tg45++;
      else summary.tg6plus++;
    }
    const ht = parseScore(value(row, indexes.ht));
    if (ht) {
      const goals = ht[0] + ht[1];
      summary.ht_scored++;
      if (ht[0] > ht[1]) summary.ht1++;
      else if (ht[0] === ht[1]) summary.htx++;
      else summary.ht2++;
      if (goals === 0) summary.ht_under05++;
      else summary.ht_over05++;
    }
  }
  summary.leagues = leagues.size;
  summary.seasons = seasons.size;
  summary.teams = teams.size;
  return summary;
}

export function renderArchiveBulletinAction() {
  const pager = byId("rustArchiveCount")?.closest(".rust-archive-pager");
  if (!pager) return;
  let section = byId("rustArchiveBulletinProfile");
  if (!section) {
    section = document.createElement("section");
    section.id = "rustArchiveBulletinProfile";
    section.className = "recommendation-panel";
    pager.insertAdjacentElement("afterend", section);
  }
  section.replaceChildren();
  if (!state.total || !state.sourceRows.length || !state.sourceGridActive) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn-primary";
  button.textContent = "Bültende Eşleşen Maçları Bul";
  button.addEventListener("click", () => runArchiveBulletinProfileMatch(section, button));
  section.appendChild(button);
}

export function renderArchiveBulletinMatches(section, found, keys, archiveCount) {
  const results = document.createElement("div");
  results.className = "recommendation-list";
  const summary = document.createElement("div");
  summary.className = "recommendation-subtitle";
  summary.textContent = "Arşiv filtresinde " + formatNumber(archiveCount) +
    " maç · Oran profili karşılaştırmasında " + keys.length +
    " market · Bülten eşleşmesi " + found.length;
  results.appendChild(summary);
  if (!found.length) {
    const empty = document.createElement("div");
    empty.className = "recommendation-empty";
    empty.textContent = "MS1, MSX, MS2, KG Var veya KG Yok oranlarından hiçbiri ±0,05 toleransla arşivde eşleşmedi.";
    results.appendChild(empty);
  } else {
    for (const item of found) {
      const card = document.createElement("article");
      card.className = "recommendation-item";
      const heading = document.createElement("div");
      heading.className = "recommendation-market";
      heading.textContent = item.match.league + " · " + item.match.date + " " + item.match.time;
      const teams = document.createElement("div");
      teams.className = "recommendation-choice";
      teams.textContent = item.match.home + " – " + item.match.away;
      const odds = document.createElement("div");
      odds.className = "recommendation-meta";
      odds.textContent = item.values.map(value => value.key + " " + value.odd).join(" · ");
      const historical = document.createElement("div");
      historical.className = "recommendation-meta";
      historical.textContent = "En yakın arşiv oran profili farkı: " +
        item.difference.toFixed(3).replace(".", ",");
      card.append(heading, teams, odds, historical);
      results.appendChild(card);
    }
  }
  section.appendChild(results);
}

function runArchiveBulletinProfileMatch(section, button) {
  // Karşılaştırma yalnızca Rust arşiv tablosunda şu anda yüklenmiş sayfa satırlarını kullanır.
  button.disabled = true;
  button.textContent = "Bülten oranları karşılaştırılıyor…";
  try {
    // This bulletin comparison intentionally uses only the five 1X2 / BTTS outcomes.
    const columns = getArchiveOddsColumns().filter(column =>
      ["MS1", "MSX", "MS2", "KGVar", "KGYok"].includes(column.key)
    );
    if (!columns.length) {
      throw new Error("Arşivde MS1, MSX, MS2, KG Var veya KG Yok oran sütunu bulunamadı.");
    }

    const toOdd = raw => {
      const number = Number(String(raw ?? "").trim().replace(",", "."));
      return Number.isFinite(number) && number > 1 ? number : null;
    };

    const archiveProfiles = [];
    for (const row of state.sourceRows) {
      const profile = Object.create(null);
      for (const column of columns) {
        const odd = toOdd(row.values?.[column.index]);
        if (odd != null) profile[String(column.ordinal)] = odd;
      }
      if (Object.keys(profile).length) archiveProfiles.push(profile);
    }
    if (!archiveProfiles.length) {
      throw new Error("Mevcut arşiv sayfasındaki satırlarda bu beş marketten geçerli oran bulunamadı.");
    }

    const bulletin = getCurrentBulletin().filter(match => match && !match.finished);
    if (!bulletin.length) throw new Error("Önce Bülten bölümünden İddaa.com bültenini çek.");

    const found = [];
    for (const match of bulletin) {
      const odds = match.odds && typeof match.odds === "object" ? match.odds : {};
      const bulletinProfile = Object.create(null);
      for (const column of columns) {
        const odd = toOdd(resolveBulletinOdd(odds, column, match.markets));
        if (odd != null) bulletinProfile[String(column.ordinal)] = odd;
      }
      if (!Object.keys(bulletinProfile).length) continue;

      let best = null;
      for (const profile of archiveProfiles) {
        const common = Object.keys(bulletinProfile).filter(key => profile[key] != null);
        const matched = common
          .map(key => ({ key, difference: Math.abs(bulletinProfile[key] - profile[key]) }))
          .filter(item => item.difference <= 0.0500001);
        // Any one of MS1 / MSX / MS2 / KG Var / KG Yok is sufficient.
        if (!matched.length) continue;
        const average = matched.reduce((sum, item) => sum + item.difference, 0) / matched.length;
        if (!best || matched.length > best.values.length ||
            (matched.length === best.values.length && average < best.difference)) {
          best = {
            difference: average,
            values: matched.map(item => {
              const column = columns.find(entry => String(entry.ordinal) === item.key);
              return { key: column?.name || item.key, odd: bulletinProfile[item.key] };
            })
          };
        }
      }
      if (best) found.push({ match, ...best });
    }

    found.sort((a, b) => b.values.length - a.values.length || a.difference - b.difference);
    renderArchiveBulletinMatches(section, found, columns, state.total);
  } catch (error) {
    const message = document.createElement("div");
    message.className = "recommendation-empty";
    message.textContent = error?.message || String(error);
    section.appendChild(message);
  } finally {
    button.disabled = false;
    button.textContent = "Bültende Eşleşen Maçları Bul";
  }
}

export async function searchArchiveBulletinCombinations({
  odds = [],
  baseParams = new URLSearchParams(),
  columns = [],
  request = api,
  onProgress = () => {}
} = {}) {
  const count = odds.length;
  const paramsBase = new URLSearchParams(baseParams);
  for (const item of odds) {
    paramsBase.delete("filter." + item.ordinal);
    paramsBase.delete("filter_min." + item.ordinal);
    paramsBase.delete("filter_max." + item.ordinal);
  }
  const makeCombinations = (items, size) => {
    const output = [];
    const visit = (start, picked) => {
      if (picked.length === size) { output.push(picked.slice()); return; }
      for (let i = start; i <= items.length - (size - picked.length); i++) {
        picked.push(items[i]); visit(i + 1, picked); picked.pop();
      }
    };
    visit(0, []);
    return output;
  };
  let matchedRows = [], matchedLevel = 0, resolvedColumns = columns, checkedQueries = 0;
  let matchedOrdinals = new Set();
  for (let level = count; level >= 2; level--) {
    const combinations = makeCombinations(odds, level);
    const rowMap = new Map();
    let bestCombinationCount = 0, bestCombination = [];
    for (const combination of combinations) {
      const combinationRows = new Map();
      const params = new URLSearchParams(paramsBase);
      for (const item of combination) params.set("filter." + item.ordinal, "=" + item.odd.toFixed(2));
      let offset = 0, total = 0;
      do {
        params.set("limit", "500");
        params.set("offset", String(offset));
        const result = await request("/api/source-query?" + params.toString());
        total = Number(result.total || 0);
        if (Array.isArray(result.columns) && result.columns.length) resolvedColumns = result.columns;
        const rows = Array.isArray(result.rows) ? result.rows : [];
        for (const row of rows) {
          if (!row || row.id == null || !Array.isArray(row.values)) continue;
          const exactCombinationMatch = combination.every(item => {
            const raw = row.values[item.index];
            const value = Number(String(raw ?? "").trim().replace(",", "."));
            return Number.isFinite(value) && Math.abs(value - item.odd) < 0.000001;
          });
          if (!exactCombinationMatch) continue;
          const id = String(row.id);
          combinationRows.set(id, row);
          rowMap.set(id, row);
        }
        offset += rows.length;
        checkedQueries++;
        onProgress({ level, count, rowCount: rowMap.size, checkedQueries });
        if (!rows.length) break;
      } while (offset < total);
      if (combinationRows.size > bestCombinationCount) {
        bestCombinationCount = combinationRows.size;
        bestCombination = combination.slice();
      }
    }
    if (rowMap.size) {
      matchedRows = Array.from(rowMap.values());
      matchedOrdinals = new Set(bestCombination.map(item => Number(item.ordinal)));
      matchedLevel = matchedOrdinals.size;
      break;
    }
  }
  return { matchedRows, matchedLevel, columns: resolvedColumns, checkedQueries, matchedOrdinals };
}

export async function runArchiveBulletinMatch(match) {
  const odds = state.bulletinMatchOdds || [];
  const count = odds.length;
  if (count < 2) {
    setStatus("Karşılaştırma için en az iki geçerli oran gerekli.", "warning");
    return;
  }
  try {
    const result = await searchArchiveBulletinCombinations({
      odds,
      baseParams: buildSourceQuery(),
      columns: state.sourceColumns,
      onProgress: progress => setStatus(
        match.home + " – " + match.away + " · " + progress.level + "/" + progress.count +
        " oran eşleşmesi aranıyor · " + formatNumber(progress.rowCount) + " maç bulundu",
        "info"
      )
    });
    const { matchedRows, matchedLevel, columns, checkedQueries } = result;
    state.bulletinMatchedOrdinals = result.matchedOrdinals;
    state.sourceColumns = columns;
    state.sourceRows = matchedRows;
    state.total = matchedRows.length;
    // The filter chips were rendered before the asynchronous search started.
    // Re-render them now that the successful matching ordinals are known.
    renderFilterHistory();
    renderSummary(summarizeBulletinRows(matchedRows, columns));
    state.page = 1;
    state.bulletinMatchRows = matchedRows;
    measureSourceColumnWidths();
    // Recreate the virtual grid after replacing the result set. Updating
    // only the virtualizer count can leave stale virtual items/DOM from the
    // previous full archive visible even though sourceRows contains fewer rows.
    await activateSourceGrid();
    updatePager();
    renderArchiveBulletinAction();
    text("rustArchiveTiming", checkedQueries + " sorgu · mevcut arşiv filtre motoru");
    setStatus(
      matchedLevel
        ? match.home + " – " + match.away + " · " + matchedLevel + "/" + count +
          " tam oran eşleşmesi · " + formatNumber(matchedRows.length) + " maç tabloda gösteriliyor"
        : match.home + " – " + match.away + " · 2/ " + count +
          " seviyesine kadar tam oran eşleşmesi bulunamadı",
      matchedLevel ? "success" : "warning"
    );
  } catch (error) {
    setStatus("Bülten oran karşılaştırması başarısız: " + (error?.message || error), "error");
  }
}

export function renderRows(matches) {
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

export function renderDistribution(containerId, items, total) {
  const container = byId(containerId);
  if (!container) return;
  container.replaceChildren();
  for (const item of items) {
    const count = Number(item.count || 0);
    const percent = total > 0 ? (count / total) * 100 : 0;
    const row = document.createElement("div");
    row.className = "rust-archive-dist-row" + (item.color ? " is-" + item.color : "");
    const heading = document.createElement("div");
    heading.className = "rust-archive-dist-heading";
    const name = document.createElement("span");
    name.textContent = item.label;
    const value = document.createElement("strong");
    const percentage = document.createElement("span");
    percentage.className = "rust-archive-dist-percent";
    percentage.textContent = "%" + percent.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    value.append(document.createTextNode(formatNumber(count) + " · "), percentage);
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

export function renderSummary(summary = {}) {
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
  renderDistribution("rustArchiveSummary15", [
    { label: "1,5 Alt", count: summary.under15, color: "info" },
    { label: "1,5 Üst", count: summary.over15, color: "warning" }
  ], scored);
  renderDistribution("rustArchiveSummary25", [
    { label: "2,5 Alt", count: summary.under25, color: "info" },
    { label: "2,5 Üst", count: summary.over25, color: "warning" }
  ], scored);
  renderDistribution("rustArchiveSummary35", [
    { label: "3,5 Alt", count: summary.under35, color: "info" },
    { label: "3,5 Üst", count: summary.over35, color: "warning" }
  ], scored);
  const htGoalsScored = Number(summary.ht_scored || 0);
  text("rustArchiveSummaryHTGoalsScored", formatNumber(htGoalsScored) + " devre skorlu maç");
  renderDistribution("rustArchiveSummaryHT05", [
    { label: "İY 0,5 Alt", count: summary.ht_under05, color: "info" },
    { label: "İY 0,5 Üst", count: summary.ht_over05, color: "warning" }
  ], htGoalsScored);
  const htScored = Number(summary.ht_scored || 0);
  text("rustArchiveSummaryHTScored", formatNumber(htScored) + " devre skorlu maç");
  renderDistribution("rustArchiveSummaryHT", [
    { label: "İY 1", count: summary.ht1, color: "success" },
    { label: "İY X", count: summary.htx, color: "warning" },
    { label: "İY 2", count: summary.ht2, color: "danger" }
  ], htScored);
  renderDistribution("rustArchiveSummaryTG", [
    { label: "0–1 Gol", count: summary.tg01, color: "info" },
    { label: "2–3 Gol", count: summary.tg23, color: "success" },
    { label: "4–5 Gol", count: summary.tg45, color: "warning" },
    { label: "6+ Gol", count: summary.tg6plus, color: "danger" }
  ], scored);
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
  state.bulletinMatchActive = false;
  const result = await api("/api/source-query?" + buildSourceQuery().toString(), { signal: controller.signal });
  state.total = Number(result.total || 0);
  renderSummary(result.summary || { matches: state.total });
  state.sourceColumns = result.columns || state.sourceColumns;
  state.sourceRows = result.rows || [];
  measureSourceColumnWidths();
  // Replace the virtual grid whenever a fresh source-query result arrives.
  // This also removes stale rows left behind by a previous bulletin match.
  await activateSourceGrid();
  updatePager();
  renderArchiveBulletinAction();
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

export async function prepareMemoryEngine() {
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

export async function runSourceBenchmark() {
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
  state.bulletinMatchActive = false;
  state.bulletinMatchCandidates = [];
  state.bulletinMatchRows = [];
  state.bulletinFilterOrdinals = new Set();
  state.bulletinMatchedOrdinals = new Set();
  for (const id of [
    "rustArchiveDateFrom", "rustArchiveDateTo", "rustArchiveLeague",
    "rustArchiveTeam", "rustArchiveScore", "rustArchiveHtScore",
    "rustArchiveOddsMin", "rustArchiveOddsMax"
  ]) {
    const node = byId(id);
    if (node) node.value = "";
  }
  state.columnFilters = Object.create(null);
  state.exactColumnFilters = new Set();
  state.filterHistory = [];
  renderFilterHistory();
  byId("rustArchiveBulletinProfile")?.remove();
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
      if (state.bulletinMatchActive) renderBulletinMatchPage();
      else void runQuery();
    }
  });
  byId("rustArchiveNext")?.addEventListener("click", () => {
    if (state.page * PAGE_SIZE < state.total) {
      state.page += 1;
      if (state.scrollElement) state.scrollElement.scrollTop = 0;
      if (state.bulletinMatchActive) renderBulletinMatchPage();
      else void runQuery();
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
