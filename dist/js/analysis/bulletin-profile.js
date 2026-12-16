import { satirSkorunuAl, skorParcala, skorSonucKodu } from "../core/score.js";

let activeProfile = null;

const ODDS_LABELS = {
  MS1:"MS 1", MSX:"MS X", MS2:"MS 2",
  IY1:"İY 1", IYX:"İY X", IY2:"İY 2",
  KGVar:"KG Var", KGYok:"KG Yok",
  A05Alt:"0,5 Alt", A05Ust:"0,5 Üst",
  A15Alt:"1,5 Alt", A15Ust:"1,5 Üst",
  A25Alt:"2,5 Alt", A25Ust:"2,5 Üst",
  A35Alt:"3,5 Alt", A35Ust:"3,5 Üst",
  IY05Alt:"İY 0,5 Alt", IY05Ust:"İY 0,5 Üst",
  IY15Alt:"İY 1,5 Alt", IY15Ust:"İY 1,5 Üst"
};

function outcomeConfig(keys) {
  const key = keys[0] || "";
  if (/^MS[1X2]$/.test(key)) return { period:"ms", type:"result", labels:["1","X","2"] };
  if (/^IY[1X2]$/.test(key)) return { period:"iy", type:"result", labels:["1","X","2"] };
  if (/^KG/.test(key)) return { period:"ms", type:"kg", labels:["Var","Yok"] };
  const iy = key.startsWith("IY");
  const lineKey = key.replace(/^IY/,"").replace(/^A/,"").replace(/(Alt|Ust)$/,"");
  const line = ({ "05":0.5, "15":1.5, "25":2.5, "35":3.5 })[lineKey];
  return Number.isFinite(line) ? { period:iy?"iy":"ms", type:"total", line, labels:["Alt","Üst"] } : null;
}

function getArchiveDistribution(rows, keys) {
  const config = outcomeConfig(keys);
  if (!config) return null;
  const counts = Object.fromEntries(config.labels.map(label => [label,0]));
  let valid = 0;
  for (const row of rows || []) {
    const score = skorParcala(satirSkorunuAl(row, config.period));
    if (!score) continue;
    valid++;
    let label;
    if (config.type === "result") label = skorSonucKodu(score);
    else if (config.type === "kg") label = score[0] > 0 && score[1] > 0 ? "Var" : "Yok";
    else label = score[0] + score[1] < config.line ? "Alt" : "Üst";
    if (Object.hasOwn(counts,label)) counts[label]++;
  }
  return { valid, counts, labels:config.labels };
}

export function setBulletinProfile({ targets, marketResults, matchedCount, filterSummary = "" } = {}) {
  const groups = (Array.isArray(marketResults) ? marketResults : [])
    .filter(group => Array.isArray(group.aktifKeys) && group.aktifKeys.length && Array.isArray(group.rows) && group.rows.length)
    .map(group => ({
      title:group.title || group.id || "Market",
      keys:group.aktifKeys.slice(),
      rows:group.rows,
      distribution:getArchiveDistribution(group.rows,group.aktifKeys)
    }))
    .filter(group => group.keys.every(key => Number.isFinite(Number(targets?.[key]))));
  activeProfile = groups.length ? {
    targets:{...targets}, groups, matchedCount:Number(matchedCount)||0, filterSummary
  } : null;
  window.dispatchEvent(new Event("exor:bulletin-profile-updated"));
  return activeProfile;
}

function evaluateMatch(match) {
  const odds = match?.odds && typeof match.odds === "object" ? match.odds : {};
  const matches = [];
  for (const group of activeProfile.groups) {
    let difference = 0;
    let valid = true;
    for (const key of group.keys) {
      const actual = Number(String(odds[key] ?? "").replace(",","."));
      const target = Number(activeProfile.targets[key]);
      if (!Number.isFinite(actual) || actual <= 1 || Math.abs(actual-target) > 0.0500001) {
        valid = false;
        break;
      }
      difference += Math.abs(actual-target);
    }
    if (valid) matches.push({ ...group, difference:difference/group.keys.length });
  }
  return matches;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}


let currentBulletinMatches = [];

export function setBulletinMatches(matches) {
  currentBulletinMatches = Array.isArray(matches) ? matches.slice() : [];
}

export function renderBulletinProfileButton(container) {
  if (!container || !activeProfile) return;
  const old = document.getElementById("exorBulletinProfileAction");
  if (old) old.remove();

  const wrap = element("section", "recommendation-panel");
  wrap.id = "exorBulletinProfileAction";
  const button = element("button", "btn-primary", "Bültende Eşleşen Maçları Bul");
  button.type = "button";
  button.addEventListener("click", () => renderBulletinProfileResults(wrap));
  wrap.appendChild(button);
  container.appendChild(wrap);
}

function renderBulletinProfileResults(container) {
  const old = container.querySelector("#exorBulletinProfileResults");
  if (old) old.remove();

  const panel = element("div", "recommendation-list");
  panel.id = "exorBulletinProfileResults";
  const found = [];
  for (const match of currentBulletinMatches) {
    if (!match || match.finished) continue;
    const groups = evaluateMatch(match);
    if (groups.length) found.push({ match, groups, difference:Math.min(...groups.map(group => group.difference)) });
  }
  found.sort((a,b) => a.difference - b.difference);

  panel.appendChild(element("div", "recommendation-subtitle",
    "Arşiv filtresinde " + activeProfile.matchedCount.toLocaleString("tr-TR") +
    " maç eşleşti · Güncel bültende " + found.length.toLocaleString("tr-TR") + " maç bulundu"));

  if (!found.length) {
    panel.appendChild(element("div", "recommendation-empty",
      "Seçili oranların tamamı ±0,05 aralığında eşleşen güncel bülten maçı bulunamadı. Eksik oranlar eşleşme sayılmaz."));
  } else {
    for (const item of found) {
      const card = element("article", "recommendation-item");
      card.append(
        element("div", "recommendation-market", (item.match.league || "Lig") + " · " + (item.match.date || "") + " " + (item.match.time || "")),
        element("div", "recommendation-choice", (item.match.home || "Ev sahibi") + " – " + (item.match.away || "Deplasman")),
        element("div", "recommendation-meta", "Eşleşen market: " + item.groups.map(group => group.title).join(" / "))
      );
      for (const group of item.groups) {
        const oddsText = group.keys.map(key => (ODDS_LABELS[key] || key) + " " + item.match.odds[key]).join(" · ");
        card.appendChild(element("div", "recommendation-meta", oddsText));
        if (group.distribution?.valid) {
          const resultText = group.distribution.labels.map(label => {
            const count = group.distribution.counts[label];
            return label + " %" + (count / group.distribution.valid * 100).toFixed(1).replace(".", ",");
          }).join(" · ");
          card.appendChild(element("div", "recommendation-meta",
            "Arşiv gerçekleşmesi (" + group.distribution.valid.toLocaleString("tr-TR") + " geçerli skor): " + resultText));
        }
      }
      panel.appendChild(card);
    }
  }
  container.appendChild(panel);
}
