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
      if (picked.length === size) {
        output.push(picked.slice());
        return;
      }
      for (let i = start; i <= items.length - (size - picked.length); i++) {
        picked.push(items[i]);
        visit(i + 1, picked);
        picked.pop();
      }
    };
    visit(0, []);
    return output;
  };

  let matchedRows = [];
  let matchedLevel = 0;
  let resolvedColumns = columns;
  let checkedQueries = 0;
  let matchedOrdinals = new Set();

  for (let level = count; level >= 2; level--) {
    const combinations = makeCombinations(odds, level);
    const rowMap = new Map();
    let bestCombinationCount = 0;
    let bestCombination = [];

    for (const combination of combinations) {
      const combinationRows = new Map();
      const params = new URLSearchParams(paramsBase);
      for (const item of combination) {
        params.set("filter." + item.ordinal, "=" + item.odd.toFixed(2));
      }

      let offset = 0;
      let total = 0;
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
