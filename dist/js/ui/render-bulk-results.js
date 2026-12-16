const MARKET_COLUMNS = [
  { id: "iy", title: "İY", market: "İY · İlk Yarı Sonucu" },
  { id: "iy05", title: "İY 0,5 AÜ", market: "İY 0,5 Alt / Üst" },
  { id: "au25", title: "2,5 AÜ", market: "2,5 Alt / Üst" },
  { id: "kg", title: "KG V/Y", market: "KG · Karşılıklı Gol" },
  { id: "ms", title: "MS", market: "MS · Maç Sonucu" }
];

const OUTCOMES = ["1", "X", "2"];

function percentText(value) {
  return Number(value).toFixed(1).replace(".", ",");
}

function formatPick(item) {
  if (!item || !Number.isFinite(Number(item.percent))) return "—";
  return String(item.choice || "") + " · %" + percentText(item.percent);
}

function bestRecommendation(group, marketTitle) {
  return (group?.recommendations || []).find(item => item.market === marketTitle) || null;
}

function archiveMSOutcomes(group, selected) {
  const all = (group?.allRecommendations || []).filter(item => item.market === "MS · Maç Sonucu");
  const sameCohort = all.filter(item =>
    (selected?.matchLevel == null || item.matchLevel === selected.matchLevel) &&
    (selected?.selectedCount == null || item.selectedCount === selected.selectedCount) &&
    (selected?.cohortMatchCount == null || item.cohortMatchCount === selected.cohortMatchCount)
  );
  const source = sameCohort.length ? sameCohort : all;
  const result = new Map();
  for (const choice of OUTCOMES) {
    const candidates = source.filter(item => item.choice === choice && Number.isFinite(Number(item.percent)) && Number(item.count) > 0);
    candidates.sort((a, b) => Number(b.count) - Number(a.count) || Number(b.percent) - Number(a.percent));
    if (candidates[0]) result.set(choice, Number(candidates[0].percent));
  }
  return result;
}

function aiMSOutcomes(prediction) {
  if (!prediction || prediction.error || !prediction.probabilities) return new Map();
  const probabilities = Array.from(prediction.probabilities, Number);
  if (probabilities.length !== 3 || probabilities.some(value => !Number.isFinite(value) || value < 0 || value > 1)) return new Map();
  return new Map(OUTCOMES.map((choice, index) => [choice, probabilities[index] * 100]));
}

function strongestOutcome(values) {
  let best = null;
  for (const [choice, percent] of values) {
    if (!Number.isFinite(percent)) continue;
    if (!best || percent > best.percent) best = { choice, percent };
  }
  return best;
}

function displayOutcome(item) {
  return item ? String(item.choice) + " · %" + percentText(item.percent) : "—";
}

export function buildBulkResultRow(group) {
  const match = group?.match || {};
  const archive = MARKET_COLUMNS.map(column => bestRecommendation(group, column.market));
  const aiValues = aiMSOutcomes(group?.aiPrediction);
  const aiTop = strongestOutcome(aiValues);
  const archiveMS = archiveMSOutcomes(group, archive[4]);
  const averageValues = new Map();
  if (archiveMS.size === 3 && aiValues.size === 3) {
    for (const choice of OUTCOMES) averageValues.set(choice, (archiveMS.get(choice) + aiValues.get(choice)) / 2);
  }
  const averageTop = strongestOutcome(averageValues);

  return {
    match: {
      date: String(match.date || ""),
      time: String(match.time || ""),
      league: String(match.league || ""),
      home: String(match.home || ""),
      away: String(match.away || "")
    },
    archive: archive.map(formatPick),
    ai: ["—", "—", "—", "—", displayOutcome(aiTop)],
    average: ["—", "—", "—", "—", displayOutcome(averageTop)],
    failed: Boolean(group?.failed)
  };
}

export function buildBulkResultsExportRows(groups) {
  const groupHead = [
    "TARİH", "SAAT", "LİG", "EV SAHİBİ", "DEPLASMAN",
    "ANALİZ", "", "", "", "",
    "EXOR AI", "", "", "", "",
    "ORTALAMA", "", "", "", ""
  ];
  const marketHead = [
    "", "", "", "", "",
    ...MARKET_COLUMNS.map(item => item.title),
    ...MARKET_COLUMNS.map(item => item.title),
    ...MARKET_COLUMNS.map(item => item.title)
  ];
  const rows = (Array.isArray(groups) ? groups : []).map(group => {
    const row = buildBulkResultRow(group);
    return [
      row.match.date, row.match.time, row.match.league, row.match.home, row.match.away,
      ...row.archive, ...row.ai, ...row.average
    ];
  });
  return {
    rows: [groupHead, marketHead, ...rows],
    merges: [
      ...Array.from({ length: 5 }, (_, col) => ({ s: { r: 0, c: col }, e: { r: 1, c: col } })),
      { s: { r: 0, c: 5 }, e: { r: 0, c: 9 } },
      { s: { r: 0, c: 10 }, e: { r: 0, c: 14 } },
      { s: { r: 0, c: 15 }, e: { r: 0, c: 19 } }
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
    th.colSpan = 5;
    th.scope = "colgroup";
    th.className = "bulk-results-group-head bulk-results-" + className;
    th.textContent = label;
    groupRow.appendChild(th);
  }
  const marketRow = document.createElement("tr");
  for (const className of ["analysis", "ai", "average"]) {
    for (const market of MARKET_COLUMNS) {
      const th = document.createElement("th");
      th.scope = "col";
      th.className = "bulk-results-market-head bulk-results-" + className;
      th.textContent = market.title;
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
      for (let index = 0; index < 5; index++) {
        const td = document.createElement("td");
        td.className = "bulk-results-value-cell bulk-results-" + className;
        td.textContent = data[source][index];
        if (source !== "archive" && index < 4) {
          td.title = "Bu market için henüz ayrı bir EXOR AI tahmin modeli bulunmuyor.";
        } else if (source === "average" && index === 4 && data.average[index] === "—") {
          td.title = "Ortalama için arşiv ve EXOR AI olasılıklarının ikisi de gerekli.";
        }
        tr.appendChild(td);
      }
    }
    tbody.appendChild(tr);
  }
  if (!tbody.children.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 20;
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
  note.textContent = "Not: Arşiv yüzdesi geçmiş eşleşmelerin gerçekleşme sıklığıdır. Mevcut EXOR AI modeli MS 1/X/2 tahmini üretir; diğer marketlerde AI ve ortalama hücreleri yeni market modelleri eklenene kadar boş bırakılır.";
  host.appendChild(note);
}
