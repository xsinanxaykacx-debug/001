export const HIGH_ODDS_THRESHOLD = 2.00;

const MARKET_LABELS = {
  MS1: "MS 1", MSX: "MS X", MS2: "MS 2", IY1: "İY 1", IYX: "İY X", IY2: "İY 2",
  KGVar: "KG Var", KGYok: "KG Yok", A05Alt: "0.5 Alt", A05Ust: "0.5 Üst",
  A15Alt: "1.5 Alt", A15Ust: "1.5 Üst", A25Alt: "2.5 Alt", A25Ust: "2.5 Üst",
  A35Alt: "3.5 Alt", A35Ust: "3.5 Üst", A45Alt: "4.5 Alt", A45Ust: "4.5 Üst",
  A55Alt: "5.5 Alt", A55Ust: "5.5 Üst", IY05Alt: "İY 0.5 Alt", IY05Ust: "İY 0.5 Üst",
  IY15Alt: "İY 1.5 Alt", IY15Ust: "İY 1.5 Üst", TGA01: "Toplam gol 0-1", TGA23: "Toplam gol 2-3",
  TGA45: "Toplam gol 4-5", TGA6: "Toplam gol 6+", IYMS11: "İY/MS 1/1", IYMS1X: "İY/MS 1/X",
  IYMS12: "İY/MS 1/2", IYMSX1: "İY/MS X/1", IYMSXX: "İY/MS X/X", IYMSX2: "İY/MS X/2",
  IYMS21: "İY/MS 2/1", IYMS2X: "İY/MS 2/X", IYMS22: "İY/MS 2/2"
};

function parseOdd(value) {
  const number = Number(String(value ?? "").trim().replace(",", "."));
  return Number.isFinite(number) && number > 1 && number < 10000 ? number : null;
}
function matchName(match) {
  return [match?.home, match?.away].filter(Boolean).join(" - ") || "Maç";
}
function marketEntry(key, value) {
  return { key, label: MARKET_LABELS[key] || key, odds: parseOdd(value) };
}

export function compareMatches(match1, match2) {
  const odds1 = match1?.odds && typeof match1.odds === "object" ? match1.odds : {};
  const odds2 = match2?.odds && typeof match2.odds === "object" ? match2.odds : {};
  const entries1 = new Map(Object.entries(odds1).map(([key, value]) => [key, marketEntry(key, value)]).filter(([, entry]) => entry.odds !== null));
  const entries2 = new Map(Object.entries(odds2).map(([key, value]) => [key, marketEntry(key, value)]).filter(([, entry]) => entry.odds !== null));
  const common = [];
  const only1 = [];
  const only2 = [];

  for (const [key, first] of entries1) {
    const second = entries2.get(key);
    if (!second) { only1.push(first); continue; }
    const difference = Number(Math.abs(first.odds - second.odds).toFixed(2));
    common.push({
      key, label: first.label, odds1: first.odds, odds2: second.odds,
      difference, bothHigh: first.odds >= HIGH_ODDS_THRESHOLD && second.odds >= HIGH_ODDS_THRESHOLD
    });
  }
  for (const [key, second] of entries2) if (!entries1.has(key)) only2.push(second);

  common.sort((a, b) => a.label.localeCompare(b.label, "tr"));
  const best = common.filter(item => item.bothHigh).slice().sort((a, b) =>
    Math.min(b.odds1, b.odds2) - Math.min(a.odds1, a.odds2)
  );

  return {
    match1: { id: String(match1?.id ?? ""), name: matchName(match1), league: String(match1?.league || "") },
    match2: { id: String(match2?.id ?? ""), name: matchName(match2), league: String(match2?.league || "") },
    common, only1, only2, best, highOddsThreshold: HIGH_ODDS_THRESHOLD
  };
}

function appendCell(row, value, className = "") {
  const cell = document.createElement("td");
  if (className) cell.className = className;
  cell.textContent = String(value ?? "—");
  row.appendChild(cell);
  return cell;
}

function appendMarketTable(container, result) {
  const wrapper = document.createElement("div");
  wrapper.className = "compare-table-wrap";
  const table = document.createElement("table");
  table.className = "compare-table";
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const label of ["Ortak market", result.match1.name, result.match2.name, "Oran farkı"]) {
    const th = document.createElement("th"); th.textContent = label; headerRow.appendChild(th);
  }
  head.appendChild(headerRow); table.appendChild(head);
  const body = document.createElement("tbody");
  for (const item of result.common) {
    const row = document.createElement("tr");
    row.className = "compare-common" + (item.bothHigh ? " compare-best" : "");
    appendCell(row, item.label);
    appendCell(row, item.odds1.toFixed(2), item.difference > 0 ? "compare-different" : "");
    appendCell(row, item.odds2.toFixed(2), item.difference > 0 ? "compare-different" : "");
    appendCell(row, item.difference.toFixed(2));
    body.appendChild(row);
  }
  table.appendChild(body); wrapper.appendChild(table); container.appendChild(wrapper);
}

function appendUniqueSection(container, title, items) {
  if (!items.length) return;
  const section = document.createElement("section"); section.className = "compare-unique-section";
  const heading = document.createElement("h4"); heading.textContent = title; section.appendChild(heading);
  const list = document.createElement("ul");
  for (const item of items) {
    const line = document.createElement("li");
    line.textContent = item.label + " · " + item.odds.toFixed(2);
    list.appendChild(line);
  }
  section.appendChild(list); container.appendChild(section);
}

export function renderComparePanel(container, result) {
  if (!container || !result) return null;
  container.replaceChildren();
  container.hidden = false;
  container.classList.add("is-open");

  const header = document.createElement("div"); header.className = "compare-panel-head";
  const title = document.createElement("h3"); title.textContent = "Maç Karşılaştırma";
  const close = document.createElement("button"); close.type = "button"; close.className = "btn-secondary btn-sm compare-close"; close.textContent = "Kapat";
  close.addEventListener("click", () => {
    container.hidden = true;
    container.classList.remove("is-open");
    container.replaceChildren();
    const EventConstructor = container.ownerDocument.defaultView?.Event || Event;
    container.dispatchEvent(new EventConstructor("compare:close"));
  });
  header.append(title, close); container.appendChild(header);

  const matches = document.createElement("div"); matches.className = "compare-match-names";
  for (const [index, match] of [result.match1, result.match2].entries()) {
    const card = document.createElement("div"); card.className = "compare-match-name";
    const label = document.createElement("span"); label.textContent = "Maç " + (index + 1);
    const name = document.createElement("strong"); name.textContent = match.name;
    const league = document.createElement("small"); league.textContent = match.league;
    card.append(label, name, league); matches.appendChild(card);
  }
  container.appendChild(matches);

  const summary = document.createElement("div"); summary.className = "compare-summary";
  summary.textContent = result.common.length + " ortak market · " + result.only1.length + " yalnızca ilk maçta · " + result.only2.length + " yalnızca ikinci maçta";
  container.appendChild(summary);
  if (result.best.length) {
    const best = document.createElement("div"); best.className = "compare-best-summary";
    best.textContent = result.best.length + " markette iki maçın da oranı " + result.highOddsThreshold.toFixed(2) + " veya üzeri.";
    container.appendChild(best);
  }
  if (result.common.length) appendMarketTable(container, result);
  else {
    const empty = document.createElement("p"); empty.className = "compare-empty"; empty.textContent = "İki maçta ortak oran marketi bulunamadı."; container.appendChild(empty);
  }
  appendUniqueSection(container, "Yalnızca ilk maçta bulunan marketler", result.only1);
  appendUniqueSection(container, "Yalnızca ikinci maçta bulunan marketler", result.only2);
  return container;
}
