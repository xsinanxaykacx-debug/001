import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateModelLaboratory,
  initModelLaboratoryPanel
} from "../dist/js/analysis/model-laboratory.js";

function match(date, home, away, score, extra = {}) {
  return {
    Tarih: date,
    Saat: "15:00",
    "Ev Sahibi": home,
    Deplasman: away,
    Skor: score,
    "Maç ID": [date, home, away].join("|"),
    "Maç Sonucu | 1": "2.00",
    "Maç Sonucu | X": "4.00",
    "Maç Sonucu | 2": "4.00",
    ...extra
  };
}

function archive() {
  const rows = [];
  for (let day = 1; day <= 10; day++) {
    const date = "2024-01-" + String(day).padStart(2, "0");
    rows.push(match(date, "Home" + day, "Away" + day,
      day % 3 === 0 ? "2-0" : day % 3 === 1 ? "1-1" : "0-2"));
    rows.push(match(date, "OtherHome" + day, "OtherAway" + day,
      day % 2 ? "1-0" : "0-1"));
  }
  return rows;
}

test("Model Laboratuvarı compares both models on identical chronological match IDs", async () => {
  const rows = archive();
  const result = await evaluateModelLaboratory(rows, {
    trainingCutoffDate: "2024-01-11"
  });

  assert.equal(result.experiment, "exor-model-laboratory-v1");
  assert.equal(result.trainingCutoffDate, "2024-01-11");
  assert.equal(result.archiveMatches, 20);
  assert.equal(result.oddsSamples, 20);
  assert.equal(result.validationSamples, 16);
  assert.equal(result.foldCount, 4);
  assert.equal(result.folds.length, 4);
  assert.equal(result.models.logistic.metrics.count, 16);
  assert.equal(result.models.residual.metrics.count, 16);
  assert.equal(result.models.odds.metrics.count, 16);
  assert.equal(result.comparisons.length, 4);
  assert.ok(result.comparisons.every(item =>
    Number.isFinite(item.logistic) && Number.isFinite(item.residual) &&
    ["logistic", "residual", "equal"].includes(item.better)
  ));
  assert.ok(result.folds.every(fold =>
    fold.logistic.count === fold.validationSamples &&
    fold.residual.count === fold.validationSamples &&
    fold.odds.count === fold.validationSamples
  ));
});

test("Model Laboratuvarı rejects duplicated validation match IDs", async () => {
  const rows = archive();
  rows[18]["Maç ID"] = rows[19]["Maç ID"];
  await assert.rejects(
    evaluateModelLaboratory(rows, { trainingCutoffDate: "2024-01-11" }),
    /Tekrarlanan Maç ID/
  );
});

test("Model Laboratuvarı rejects invalid chronological cutoff", async () => {
  await assert.rejects(
    evaluateModelLaboratory(archive(), { trainingCutoffDate: "not-a-date" }),
    /geçerli bir eğitim bitiş tarihi/
  );
});

test("Model Laboratuvarı UI runs only on request and displays all three references", async () => {
  const makeNode = tagName => ({
    tagName,
    children: [],
    dataset: {},
    listeners: {},
    textContent: "",
    disabled: false,
    className: "",
    appendChild(child) { this.children.push(child); return child; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    addEventListener(name, callback) { this.listeners[name] = callback; },
    querySelector(selector) { return this.selectors?.[selector] || null; }
  });
  const collectText = node => [node.textContent, ...(node.children || []).map(collectText)].join(" ");
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: makeNode };
  let loaded = false;
  try {
    const button = makeNode("button");
    const status = makeNode("div");
    const output = makeNode("div");
    const host = makeNode("section");
    host.selectors = {
      "#runModelLaboratory": button,
      "#modelLaboratoryStatus": status,
      "#modelLaboratoryResults": output
    };
    initModelLaboratoryPanel(host, {
      loadRows: async () => { loaded = true; },
      getRows: archive,
      trainingCutoffDate: "2024-01-11"
    });
    assert.equal(status.textContent, "");
    await button.listeners.click();
    assert.equal(loaded, true);
    assert.equal(status.textContent, "Model karşılaştırması tamamlandı.");
    const rendered = collectText(output);
    assert.match(rendered, /Lojistik Regresyon/);
    assert.match(rendered, /Residual Model/);
    assert.match(rendered, /EXOR Oran Referansı/);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
