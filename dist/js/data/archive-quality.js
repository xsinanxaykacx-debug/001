const HEADER_ALIASES = {
  id: ["Maç ID", "Maç Id", "Maç id"],
  date: ["Tarih"],
  league: ["Lig/Sezon", "Lig", "Sezon"],
  home: ["Ev Sahibi"],
  away: ["Deplasman"],
  score: ["Ms Skor", "MS Skor", "Skor"],
  ms1: ["Maç Sonucu | 1", "Maç Sonucu 1"],
  msx: ["Maç Sonucu | X", "Maç Sonucu | 0", "Maç Sonucu X"],
  ms2: ["Maç Sonucu | 2"],
  under: ["2,5 Alt/Üst | Alt", "2.5 Alt/Üst | Alt"],
  over: ["2,5 Alt/Üst | Üst", "2,5 Alt/Üst | Üst", "2.5 Alt/Üst | Üst"],
  kgYes: ["Karşılıklı Gol | Var", "Karşılıklı Gol Var"],
  kgNo: ["Karşılıklı Gol | Yok", "Karşılıklı Gol Yok"]
};

function value(row, aliases) {
  if (!row) return "";
  // Compact CSV rows expose columns through prototype getters, not own properties.
  for (const key of aliases) {
    const direct = row[key];
    if (direct !== undefined && direct !== null) return String(direct).trim();
  }
  // Use the canonical CSV header list for normalized/alias matching.
  const csvColumns = typeof window !== "undefined" && Array.isArray(window.CSV_COLS) ? window.CSV_COLS : [];
  const wanted = new Set(aliases.map(normalize));
  for (const key of csvColumns) {
    if (wanted.has(normalize(key))) return String(row[key] ?? "").trim();
  }
  return "";
}
function normalize(input) {
  return String(input ?? "").normalize("NFC").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/İ/g, "i").replace(/\s+/g, " ").trim();
}
function parseDate(input) {
  const s = String(input ?? "").trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return { year: Number(m[1]), sortable: m[1] + "-" + m[2].padStart(2,"0") + "-" + m[3].padStart(2,"0") };
  m = s.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})/);
  if (m) return { year: Number(m[3]), sortable: m[3] + "-" + m[2].padStart(2,"0") + "-" + m[1].padStart(2,"0") };
  return null;
}
function validOdds(input) {
  const n = Number(String(input ?? "").replace(",", "."));
  return String(input ?? "").trim() !== "" && Number.isFinite(n) && n > 1;
}
function scoreStatus(input) {
  const s = String(input ?? "").trim();
  if (!s) return "missing";
  const m = s.match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
  if (!m) return "invalid";
  if (Number(m[1]) >= 15 || Number(m[2]) >= 15 || Number(m[1]) + Number(m[2]) >= 15) return "high";
  return "valid";
}
function identityKeys(row) {
  const id = value(row, HEADER_ALIASES.id);
  const date = parseDate(value(row, HEADER_ALIASES.date));
  const home = normalize(value(row, HEADER_ALIASES.home));
  const away = normalize(value(row, HEADER_ALIASES.away));
  const keys = [];
  if (id) keys.push("id:" + normalize(id));
  if (date && home && away) keys.push("match:" + date.sortable + "|" + home + "|" + away);
  return keys;
}
function isMissingOddsRow(row) {
  return !validOdds(value(row, HEADER_ALIASES.ms1)) ||
    !validOdds(value(row, HEADER_ALIASES.msx)) ||
    !validOdds(value(row, HEADER_ALIASES.ms2)) ||
    !validOdds(value(row, HEADER_ALIASES.under)) ||
    !validOdds(value(row, HEADER_ALIASES.over)) ||
    !validOdds(value(row, HEADER_ALIASES.kgYes)) ||
    !validOdds(value(row, HEADER_ALIASES.kgNo));
}
export function analyzeArchiveQuality(rows, columns) {
  const source = Array.isArray(rows) ? rows : [];
  const reportColumns = Array.isArray(columns) && columns.length
    ? columns
    : (typeof window !== "undefined" && Array.isArray(window.CSV_COLS) ? window.CSV_COLS : []);
  const idSeen = new Set(), tupleSeen = new Set();
  let duplicateById = 0, duplicateByMatch = 0, duplicateRows = 0;
  const scoreCounts = { valid: 0, missing: 0, invalid: 0, high: 0 };
  const missing = { ms1: 0, msx: 0, ms2: 0, totals: 0, kg: 0, any: 0 };
  const years = new Map(), leagues = new Map(), dates = [];
  const duplicateGroups = new Map();
  for (const row of source) {
    const id = normalize(value(row, HEADER_ALIASES.id));
    const date = parseDate(value(row, HEADER_ALIASES.date));
    const home = normalize(value(row, HEADER_ALIASES.home));
    const away = normalize(value(row, HEADER_ALIASES.away));
    const tuple = date && home && away ? date.sortable + "|" + home + "|" + away : "";
    if (id) { if (idSeen.has(id)) duplicateById++; idSeen.add(id); }
    if (tuple) { if (tupleSeen.has(tuple)) duplicateByMatch++; tupleSeen.add(tuple); }
    if (id || tuple) {
      const key = id ? "id:" + id : "match:" + tuple;
      duplicateGroups.set(key, (duplicateGroups.get(key) || 0) + 1);
    }
    const status = scoreStatus(value(row, HEADER_ALIASES.score));
    scoreCounts[status]++;
    if (date) { dates.push(date.sortable); years.set(String(date.year), (years.get(String(date.year)) || 0) + 1); }
    const league = value(row, HEADER_ALIASES.league) || "(Lig bilgisi yok)";
    leagues.set(league, (leagues.get(league) || 0) + 1);
    const missingMs = ["ms1","msx","ms2"].filter(k => !validOdds(value(row, HEADER_ALIASES[k])));
    const missingTotals = !validOdds(value(row, HEADER_ALIASES.under)) || !validOdds(value(row, HEADER_ALIASES.over));
    const missingKg = !validOdds(value(row, HEADER_ALIASES.kgYes)) || !validOdds(value(row, HEADER_ALIASES.kgNo));
    missing.ms1 += missingMs.includes("ms1") ? 1 : 0;
    missing.msx += missingMs.includes("msx") ? 1 : 0;
    missing.ms2 += missingMs.includes("ms2") ? 1 : 0;
    missing.totals += missingTotals ? 1 : 0;
    missing.kg += missingKg ? 1 : 0;
    missing.any += missingMs.length > 0 || missingTotals || missingKg ? 1 : 0;
  }
  // Count repeated rows across either identity rule, without double-counting a row that matches both.
  const duplicateIndexes = new Set(), idFirst = new Map(), tupleFirst = new Map();
  source.forEach((row, i) => {
    const id = normalize(value(row, HEADER_ALIASES.id));
    const d = parseDate(value(row, HEADER_ALIASES.date));
    const h = normalize(value(row, HEADER_ALIASES.home)), a = normalize(value(row, HEADER_ALIASES.away));
    const tuple = d && h && a ? d.sortable + "|" + h + "|" + a : "";
    if (id && idFirst.has(id)) duplicateIndexes.add(i); else if (id) idFirst.set(id, i);
    if (tuple && tupleFirst.has(tuple)) duplicateIndexes.add(i); else if (tuple) tupleFirst.set(tuple, i);
  });
  duplicateRows = duplicateIndexes.size;
  const populated = {};
  for (const col of reportColumns) {
    let count = 0;
    for (const row of source) if (String(row?.[col] ?? "").trim() !== "") count++;
    populated[col] = { count, percent: source.length ? count / source.length * 100 : 0 };
  }
  const sortedDates = dates.sort();
  return {
    total: source.length, duplicateRows, duplicateById, duplicateByMatch,
    scoreCounts, missingOdds: missing,
    oldestDate: sortedDates[0] || "-", newestDate: sortedDates[sortedDates.length - 1] || "-",
    leagues: Array.from(leagues, ([name,count]) => ({ name,count })).sort((a,b) => b.count-a.count || a.name.localeCompare(b.name,"tr")).slice(0,20),
    years: Array.from(years, ([year,count]) => ({ year,count })).sort((a,b) => a.year.localeCompare(b.year)),
    columns: Object.entries(populated).map(([name,stats]) => ({ name,...stats })).sort((a,b) => a.percent-b.percent)
  };
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}
export function renderArchiveQuality(host, rows, columns) {
  if (!host) return null;
  const report = analyzeArchiveQuality(rows, columns);
  const section = el("section", "archive-quality-report");
  section.appendChild(el("h3", "archive-audit-heading", "Genişletilmiş veri kalitesi raporu"));
  const cards = [
    ["Yinelenen kayıt", report.duplicateRows],
    ["Skoru hatalı", report.scoreCounts.invalid],
    ["Oranı eksik maç", report.missingOdds.any],
    ["Tarih aralığı", report.oldestDate + " – " + report.newestDate]
  ];
  const grid = el("div", "archive-audit-grid");
  cards.forEach(([label,v]) => {
    const card = el("div", "archive-audit-card");
    card.append(el("div","archive-audit-label",label),el("div","archive-audit-value",typeof v === "number" ? v.toLocaleString("tr-TR") : v));
    grid.appendChild(card);
  });
  section.appendChild(grid);
  const details = el("div","archive-quality-details");
  const scoreLine = el("p","", "Skorlar — geçerli: " + report.scoreCounts.valid.toLocaleString("tr-TR") + " · boş: " + report.scoreCounts.missing.toLocaleString("tr-TR") + " · biçim hatalı: " + report.scoreCounts.invalid.toLocaleString("tr-TR") + " · 15+ gol: " + report.scoreCounts.high.toLocaleString("tr-TR"));
  const duplicateLine = el("p","", "Maç ID tekrarı: " + report.duplicateById.toLocaleString("tr-TR") + " · Tarih + ev + deplasman tekrarı: " + report.duplicateByMatch.toLocaleString("tr-TR"));
  const oddsLine = el("p","", "Eksik oran — MS 1: " + report.missingOdds.ms1.toLocaleString("tr-TR") + " · MS X: " + report.missingOdds.msx.toLocaleString("tr-TR") + " · MS 2: " + report.missingOdds.ms2.toLocaleString("tr-TR") + " · 2,5 Alt/Üst: " + report.missingOdds.totals.toLocaleString("tr-TR") + " · KG: " + report.missingOdds.kg.toLocaleString("tr-TR"));
  details.append(scoreLine,duplicateLine,oddsLine);
  section.appendChild(details);
  const yearTitle = el("h4","archive-audit-heading","Yıllara göre maç dağılımı");
  section.appendChild(yearTitle);
  const yearList = el("div","archive-quality-list");
  report.years.forEach(item => yearList.appendChild(el("div","archive-quality-row",item.year + " — " + item.count.toLocaleString("tr-TR"))));
  section.appendChild(yearList);
  const leagueTitle = el("h4","archive-audit-heading","İlk 20 lig");
  section.appendChild(leagueTitle);
  const leagueList = el("div","archive-quality-list");
  report.leagues.forEach(item => leagueList.appendChild(el("div","archive-quality-row",item.name + " — " + item.count.toLocaleString("tr-TR"))));
  section.appendChild(leagueList);
  const columnTitle = el("h4","archive-audit-heading","Kolon doluluk oranı");
  section.appendChild(columnTitle);
  const table = el("table","archive-quality-columns");
  const head = el("tr");
  ["Kolon","Dolu kayıt","Doluluk"].forEach(label => head.appendChild(el("th","",label)));
  table.appendChild(head);
  report.columns.forEach(item => {
    const tr = el("tr");
    tr.append(el("td","",item.name),el("td","",item.count.toLocaleString("tr-TR")),el("td","",item.percent.toFixed(1).replace(".",",") + "%"));
    table.appendChild(tr);
  });
  section.appendChild(table);
  host.appendChild(section);
  return report;
}
export { isMissingOddsRow, scoreStatus, parseDate };
