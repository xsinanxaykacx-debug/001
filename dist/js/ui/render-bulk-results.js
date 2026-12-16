const MARKET_COLUMNS = [
  { id: "ms", title: "MS", market: "MS · Maç Sonucu", choices: ["1", "X", "2"] },
  { id: "iy", title: "İY", market: "İY · İlk Yarı Sonucu", choices: ["1", "X", "2"] },
  { id: "kg", title: "KG", market: "KG · Karşılıklı Gol", choices: ["Var", "Yok"] },
  { id: "au05", title: "0,5 AÜ", market: "0,5 Alt / Üst", choices: ["Alt", "Üst"] },
  { id: "au15", title: "1,5 AÜ", market: "1,5 Alt / Üst", choices: ["Alt", "Üst"] },
  { id: "au25", title: "2,5 AÜ", market: "2,5 Alt / Üst", choices: ["Alt", "Üst"] },
  { id: "au35", title: "3,5 AÜ", market: "3,5 Alt / Üst", choices: ["Alt", "Üst"] }
];

const OUTCOME_COLUMNS = MARKET_COLUMNS.flatMap(market =>
  market.choices.map(choice => ({ ...market, choice, key: market.id + ":" + choice }))
);
const COLUMN_COUNT = 5 + OUTCOME_COLUMNS.length * 3;

function percentText(value) {
  return Number(value).toFixed(1).replace(".", ",");
}

function formatPercent(choice, percent) {
  return Number.isFinite(percent) ? String(choice) + " · %" + percentText(percent) : "—";
}

function bestRecommendation(group, marketTitle) {
  return (group?.recommendations || []).find(item => item.market === marketTitle) || null;
}

function archiveMarketOutcomes(group, market) {
  const all = (group?.allRecommendations || []).filter(item =>
    item.market === market.market && market.choices.includes(String(item.choice))
  );
  const selected = bestRecommendation(group, market.market);
  const sameCohort = all.filter(item =>
    (selected?.matchLevel == null || item.matchLevel === selected.matchLevel) &&
    (selected?.selectedCount == null || item.selectedCount === selected.selectedCount) &&
    (selected?.cohortMatchCount == null || item.cohortMatchCount === selected.cohortMatchCount)
  );
  const source = sameCohort.length ? sameCohort : all;
  return new Map(market.choices.map(choice => {
    const candidates = source.filter(item =>
      item.choice === choice && Number.isFinite(Number(item.percent)) && Number(item.count) > 0
    );
    candidates.sort((a, b) => Number(b.count) - Number(a.count) || Number(b.percent) - Number(a.percent));
    return [choice, candidates.length ? Number(candidates[0].percent) : NaN];
  }));
}

function aiMarketOutcomes(prediction, market) {
  if (!prediction || prediction.error) return new Map();
  let source = prediction.markets?.[market.id];
  if (!source && market.id === "ms" && Array.isArray(prediction.probabilities)) {
    source = { choices: ["1", "X", "2"], probabilities: prediction.probabilities };
  }
  if (!source) return new Map();

  if (Array.isArray(source.outcomes)) {
    const values = new Map(source.outcomes.map(item => [
      String(item?.label ?? item?.choice ?? ""),
      Number(item?.probability)
    ]));
    return new Map(market.choices.map(choice => {
      const probability = values.get(choice);
      return [choice, Number.isFinite(probability) && probability >= 0 && probability <= 1
        ? probability * 100 : NaN];
    }));
  }

  if (!Array.isArray(source.probabilities) ||
      source.probabilities.length !== market.choices.length) return new Map();
  const labels = Array.isArray(source.choices) &&
    source.choices.length === source.probabilities.length
    ? source.choices.map(String) : market.choices;
  const values = new Map(labels.map((choice, index) => [choice, Number(source.probabilities[index])]));
  return new Map(market.choices.map(choice => {
    const probability = values.get(choice);
    return [choice, Number.isFinite(probability) && probability >= 0 && probability <= 1
      ? probability * 100 : NaN];
  }));
}

export function buildBulkResultRow(group) {
  const match = group?.match || {};
  const archiveValues = new Map();
  const aiValues = new Map();

  for (const market of MARKET_COLUMNS) {
    for (const [choice, percent] of archiveMarketOutcomes(group, market)) {
      archiveValues.set(market.id + ":" + choice, percent);
    }
    for (const [choice, percent] of aiMarketOutcomes(group?.aiPrediction, market)) {
      aiValues.set(market.id + ":" + choice, percent);
    }
  }

  const archive = OUTCOME_COLUMNS.map(column =>
    formatPercent(column.choice, archiveValues.get(column.key))
  );
  const ai = OUTCOME_COLUMNS.map(column =>
    formatPercent(column.choice, aiValues.get(column.key))
  );
  const average = OUTCOME_COLUMNS.map(column => {
    const a = archiveValues.get(column.key);
    const b = aiValues.get(column.key);
    return Number.isFinite(a) && Number.isFinite(b)
      ? formatPercent(column.choice, (a + b) / 2)
      : "—";
  });

  const ranked = OUTCOME_COLUMNS.map(column => {
    const archivePercent = archiveValues.get(column.key);
    const aiPercent = aiValues.get(column.key);
    if (!Number.isFinite(archivePercent) || !Number.isFinite(aiPercent)) return null;

    const candidates = (group?.allRecommendations || []).filter(item =>
      item.market === column.market && String(item.choice) === column.choice &&
      Number.isFinite(Number(item.count)) && Number(item.count) > 0
    );
    candidates.sort((a, b) => Number(b.count) - Number(a.count));
    const sample = candidates[0] || {};

    return {
      market: column.market,
      choice: column.choice,
      archivePercent,
      aiPercent,
      averagePercent: (archivePercent + aiPercent) / 2,
      count: Number(sample.count) || 0,
      hits: Number(sample.hits) || 0,
      matchLevel: sample.matchLevel ?? "—",
      selectedCount: sample.selectedCount ?? "—",
      noVigPercent: Number.isFinite(Number(sample.noVigPercent))
        ? Number(sample.noVigPercent) : null,
      edgePercent: Number.isFinite(Number(sample.edgePercent))
        ? Number(sample.edgePercent) : null
    };
  }).filter(Boolean).sort((a, b) =>
    b.averagePercent - a.averagePercent ||
    b.count - a.count ||
    b.archivePercent - a.archivePercent
  );

  return {
    match: {
      date: String(match.date || ""),
      time: String(match.time || ""),
      league: String(match.league || ""),
      home: String(match.home || ""),
      away: String(match.away || "")
    },
    archive, ai, average, ranked,
    failed: Boolean(group?.failed)
  };
}
export function buildBulkResultsExportRows(groups) {
  const groupHead = [
    "TARİH", "SAAT", "LİG", "EV SAHİBİ", "DEPLASMAN",
    "ANALİZ", ...Array(OUTCOME_COLUMNS.length - 1).fill(""),
    "EXOR AI", ...Array(OUTCOME_COLUMNS.length - 1).fill(""),
    "ORTALAMA", ...Array(OUTCOME_COLUMNS.length - 1).fill("")
  ];
  const marketHead = [
    "", "", "", "", "",
    ...OUTCOME_COLUMNS.map(item => item.title + " " + item.choice),
    ...OUTCOME_COLUMNS.map(item => item.title + " " + item.choice),
    ...OUTCOME_COLUMNS.map(item => item.title + " " + item.choice)
  ];
  const rows = (Array.isArray(groups) ? groups : []).map(group => {
    const row = buildBulkResultRow(group);
    return [
      row.match.date, row.match.time, row.match.league, row.match.home, row.match.away,
      ...row.archive, ...row.ai, ...row.average
    ];
  });
  const span = OUTCOME_COLUMNS.length;
  return {
    rows: [groupHead, marketHead, ...rows],
    merges: [
      ...Array.from({ length: 5 }, (_, col) => ({ s: { r: 0, c: col }, e: { r: 1, c: col } })),
      { s: { r: 0, c: 5 }, e: { r: 0, c: 4 + span } },
      { s: { r: 0, c: 5 + span }, e: { r: 0, c: 4 + span * 2 } },
      { s: { r: 0, c: 5 + span * 2 }, e: { r: 0, c: 4 + span * 3 } }
    ]
  };
}

export function renderBulkResultsTable(host, groups) {
  if (!host) return;
  host.replaceChildren();

  const wrap = document.createElement("div");
  wrap.className = "bulk-results-table-wrap";
  const table = document.createElement("table");
  table.className = "bulk-results-table";
  table.setAttribute("aria-label", "Toplu analiz sonuçları");

  const thead = document.createElement("thead");
  const groupRow = document.createElement("tr");
  const infoHeaders = [
    ["Tarih", "date"], ["Saat", "time"], ["Lig", "league"],
    ["Ev Sahibi", "home"], ["Deplasman", "away"]
  ];
  for (const [label, key] of infoHeaders) {
    const th = document.createElement("th");
    th.textContent = label;
    th.rowSpan = 2;
    th.className = "bulk-results-info-head bulk-results-sticky-" + key;
    groupRow.appendChild(th);
  }
  for (const [label, className] of [
    ["ANALİZ", "analysis"], ["EXOR AI", "ai"], ["ORTALAMA", "average"]
  ]) {
    const th = document.createElement("th");
    th.colSpan = OUTCOME_COLUMNS.length;
    th.scope = "colgroup";
    th.className = "bulk-results-group-head bulk-results-" + className;
    th.textContent = label;
    groupRow.appendChild(th);
  }
  const marketRow = document.createElement("tr");
  for (const className of ["analysis", "ai", "average"]) {
    for (const column of OUTCOME_COLUMNS) {
      const th = document.createElement("th");
      th.scope = "col";
      th.className = "bulk-results-market-head bulk-results-" + className;
      th.textContent = column.title + " " + column.choice;
      marketRow.appendChild(th);
    }
  }
  thead.append(groupRow, marketRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const group of Array.isArray(groups) ? groups : []) {
    const data = buildBulkResultRow(group);
    const tr = document.createElement("tr");
    if (data.failed) tr.classList.add("bulk-results-row-failed");
    for (const [key, sticky] of [
      ["date", "date"], ["time", "time"], ["league", "league"],
      ["home", "home"], ["away", "away"]
    ]) {
      const td = document.createElement("td");
      td.className = "bulk-results-info-cell bulk-results-sticky-" + sticky;
      td.textContent = data.match[key] || "—";
      tr.appendChild(td);
    }
    for (const [source, className] of [
      ["archive", "analysis"], ["ai", "ai"], ["average", "average"]
    ]) {
      for (let index = 0; index < OUTCOME_COLUMNS.length; index++) {
        const td = document.createElement("td");
        td.className = "bulk-results-value-cell bulk-results-" + className;
        td.textContent = data[source][index];
        if (source !== "archive" && data[source][index] === "—") {
          td.title = source === "ai"
            ? "Bu market için geçerli tahmin üretilemedi; gerekli oran veya eğitilmiş model bulunmuyor."
            : "Ortalama için arşiv yüzdesi ve EXOR AI tahmini birlikte gerekli.";
        }
        tr.appendChild(td);
      }
    }
    tbody.appendChild(tr);
  }
  if (!tbody.children.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = COLUMN_COUNT;
    td.className = "bulk-results-empty";
    td.textContent = "Toplu analiz sonucu bulunamadı.";
    tr.appendChild(td);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  host.appendChild(wrap);

  const note = document.createElement("p");
  note.className = "bulk-results-note";
  note.textContent = "ANALİZ geçmiş eşleşmelerin gerçekleşme yüzdesini, EXOR AI kendi market modelinin tahminini gösterir. ORTALAMA iki yüzdelik değerin eşit ağırlıklı ortalamasıdır. Yeterli veri veya oran bulunmayan hücreler boş bırakılır.";
  host.appendChild(note);
}
