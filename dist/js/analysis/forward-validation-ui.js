import { gruplar } from "./groups.js";
import { runForwardSimilarityTest } from "./forward-validation.js?v=20261209-7";

const number = value => Number(value).toLocaleString("tr-TR");
const percent = value => value === null || !Number.isFinite(value) ? "—" : "%" + (value * 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const metric = (label, value, note = "") => {
  const card = document.createElement("div");
  card.className = "forward-metric";
  const name = document.createElement("span");
  name.className = "forward-metric-label";
  name.textContent = label;
  const result = document.createElement("strong");
  result.className = "forward-metric-value";
  result.textContent = value;
  card.append(name, result);
  if (note) {
    const detail = document.createElement("small");
    detail.textContent = note;
    card.appendChild(detail);
  }
  return card;
};

function createTable(title, headers, rows) {
  const section = document.createElement("section");
  section.className = "forward-report-section";
  const heading = document.createElement("h4");
  heading.textContent = title;
  section.appendChild(heading);
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "analysis-empty";
    empty.textContent = "Yeterli test sonucu yok.";
    section.appendChild(empty);
    return section;
  }
  const wrap = document.createElement("div");
  wrap.className = "backtest-table-wrap";
  const table = document.createElement("table");
  table.className = "backtest-table";
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  headers.forEach(value => {
    const th = document.createElement("th");
    th.textContent = value;
    head.appendChild(th);
  });
  thead.appendChild(head);
  const tbody = document.createElement("tbody");
  rows.forEach(row => {
    const tr = document.createElement("tr");
    row.forEach(value => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.append(thead, tbody);
  wrap.appendChild(table);
  section.appendChild(wrap);
  return section;
}

function renderResult(host, result) {
  host.replaceChildren();
  const summary = document.createElement("div");
  summary.className = "forward-summary";
  summary.textContent = `${result.group.title} · ${number(result.matches)} tahmin · ${result.testStart} – ${result.testEnd}`;
  host.appendChild(summary);

  const grid = document.createElement("div");
  grid.className = "forward-metrics-grid";
  const interval = result.accuracyInterval
    ? `%95 GA: ${percent(result.accuracyInterval[0] / 100)} – ${percent(result.accuracyInterval[1] / 100)}`
    : "Güven aralığı hesaplanamadı";
  grid.append(
    metric("En yüksek olasılık isabeti", percent(result.accuracy), interval),
    metric("Brier skoru", result.brier === null ? "—" : result.brier.toFixed(4), "Düşük değer daha iyi"),
    metric("Piyasa Brier", result.marketBrier === null ? "—" : result.marketBrier.toFixed(4), "Marjdan arındırılmış oranlar"),
    metric("Brier Skill", result.brierSkill === null ? "—" : result.brierSkill.toFixed(4), "Pozitif değer piyasa baz çizgisinden iyi"),
    metric("Log Loss", result.logLoss === null ? "—" : result.logLoss.toFixed(4), "Düşük değer daha iyi"),
    metric("Benzer maç ortalaması", result.averageSimilarMatchesAcrossTests.toFixed(1), "Tahmin üretilsin veya üretilmesin tüm test maçları; yalnızca geçmiş maçlar"),
    metric("Değer eşiğini geçen bahis", number(result.bets), `${number(result.betWins)} kazanç · ${number(result.bets - result.betWins)} kayıp`),
    metric("Sabit 1 birim ROI", result.roi === null ? "—" : (result.roi >= 0 ? "+" : "") + "%" + result.roi.toFixed(2), "Komisyon ve oran kayması hariç")
  );
  host.appendChild(grid);

  const cutoff = String(result.trainingCutoffDate);
  const cutoffLabel = cutoff.length === 8 ? `${cutoff.slice(0, 4)}-${cutoff.slice(4, 6)}-${cutoff.slice(6, 8)}` : cutoff;
  const latestTraining = String(result.latestTrainingDateForLastTest || "");
  const latestTrainingLabel = latestTraining.length === 8 ? `${latestTraining.slice(0, 4)}-${latestTraining.slice(4, 6)}-${latestTraining.slice(6, 8)}` : (latestTraining || "—");
  const warning = document.createElement("p");
  warning.className = "analysis-detail-note forward-warning";
  warning.textContent = `Arşivde ${number(result.archiveEligible)} geçerli maç · Başlangıç eğitim eşiği ${cutoffLabel} (${number(result.settings.initialTrainSize)} maç) · Son test için en güncel eğitim günü ${latestTrainingLabel} · Test edilen ${number(result.testCount)} maç · Benzerlik toleransı ±${result.settings.tolerance.toFixed(2)} · Minimum benzer örnek ${number(result.settings.minSample)} · Minimum piyasa üstü fark ${(result.settings.minEdge * 100).toFixed(1)} puan · Kapsam: ${result.settings.scope === "season" ? "aynı lig/sezon" : result.settings.scope === "league" ? "aynı lig (sezonlar birlikte)" : "tüm ligler"}. Eğitim havuzu her test tarihi için geçmişe doğru genişler; aynı takvim günündeki maçlar dışarıda bırakılır.`;
  host.appendChild(warning);
  if (result.belowMinimumSampleCount > 0) {
    const sampleNote = document.createElement("p");
    sampleNote.className = "analysis-detail-note forward-warning";
    sampleNote.textContent = result.matches === 0
      ? `${number(result.testCount)} test maçının ${number(result.belowMinimumSampleCount)} tanesinde minimum ${number(result.settings.minSample)} benzer geçmiş maça ulaşılamadı. Test maçları içindeki en yüksek benzer örnek sayısı ${number(result.maxSimilarMatches)}; bu nedenle tahmin üretilemedi. Toleransı artırmak veya minimum örnek eşiğini düşürmek daha fazla tahmin üretebilir; ancak karşılaştırmanın güvenilirliğini azaltabilir.`
      : `${number(result.belowMinimumSampleCount)} test maçında minimum ${number(result.settings.minSample)} benzer geçmiş maça ulaşılamadığı için tahmin üretilmedi. En yüksek benzer örnek sayısı: ${number(result.maxSimilarMatches)}.`;
    host.appendChild(sampleNote);
  }
  if (result.matches > 0 && result.matches < 100) {
    const lowSample = document.createElement("p");
    lowSample.className = "analysis-detail-note forward-warning";
    lowSample.textContent = `Düşük örneklem uyarısı: yalnızca ${number(result.matches)} tahmin üretildi. Başarı yüzdesi ve ROI güvenilir performans kanıtı sayılmaz; güven aralığı geniştir.`;
    host.appendChild(lowSample);
  }

  host.appendChild(createTable("Lig / sezon performansı (en az 20 test)", ["Lig / Sezon", "Tahmin", "İsabet", "Brier", "ROI", "Bahis"], result.leagues.filter(item => item.matches >= 20).slice(0, 15).map(item => [
    item.name, number(item.matches), percent(item.accuracy), item.brier.toFixed(4),
    item.roi === null ? "—" : "%" + item.roi.toFixed(2), number(item.bets)
  ])));
  host.appendChild(createTable("Yıla göre performans", ["Yıl", "Tahmin", "İsabet", "Brier", "ROI", "Bahis"], result.years.map(item => [
    item.name, number(item.matches), percent(item.accuracy), item.brier.toFixed(4),
    item.roi === null ? "—" : "%" + item.roi.toFixed(2), number(item.bets)
  ])));
  host.appendChild(createTable("Olasılık kalibrasyonu", ["Tahmin güven bandı", "Örnek", "Ortalama tahmin", "Gerçekleşme"], result.calibration.map(item => [
    item.band, number(item.count), percent(item.averageConfidence), percent(item.hitRate)
  ])));

  const footnote = document.createElement("p");
  footnote.className = "analysis-detail-note";
  footnote.textContent = "Model olasılıkları, seçilen markette tüm oranları ± tolerans içinde benzer olan geçmiş maçların Laplace düzeltmeli sonuç frekansıdır. Brier ve Log Loss olasılık kalitesini ölçer; ROI yalnızca model olasılığı marjdan arındırılmış piyasa olasılığını belirlenen fark kadar aştığında hesaplanır. Sonuçlar geçmiş dönem testidir; geleceğe yönelik garanti değildir.";
  host.appendChild(footnote);
}

export function initForwardValidationPanel(container) {
  if (!container || container.dataset.initialized === "true") return;
  container.dataset.initialized = "true";
  const supported = gruplar.filter(group => group.keys.length >= 2);
  const controls = document.createElement("div");
  controls.className = "forward-controls";

  const addField = (labelText, element) => {
    const label = document.createElement("label");
    label.className = "forward-field";
    const title = document.createElement("span");
    title.textContent = labelText;
    label.append(title, element);
    controls.appendChild(label);
  };

  const groupSelect = document.createElement("select");
  groupSelect.id = "forwardGroup";
  supported.forEach(group => {
    const option = document.createElement("option");
    option.value = group.id;
    option.textContent = group.title;
    groupSelect.appendChild(option);
  });
  groupSelect.value = "ms";
  addField("Market grubu", groupSelect);
  const scopeSelect = document.createElement("select");
  scopeSelect.id = "forwardScope";
  const allLeagues = document.createElement("option");
  allLeagues.value = "all";
  allLeagues.textContent = "Tüm ligler";
  const sameLeague = document.createElement("option");
  sameLeague.value = "league";
  sameLeague.textContent = "Aynı lig (sezonlar birlikte)";
  const sameSeason = document.createElement("option");
  sameSeason.value = "season";
  sameSeason.textContent = "Aynı lig / sezon";
  scopeSelect.append(allLeagues, sameLeague, sameSeason);
  addField("Eşleşme kapsamı", scopeSelect);

  const input = (id, value, step = "1", min = "0") => {
    const element = document.createElement("input");
    element.type = "number";
    element.id = id;
    element.value = String(value);
    element.step = step;
    element.min = min;
    return element;
  };
  const train = input("forwardTrain", 1000);
  const sample = input("forwardMinSample", 20);
  const tolerance = input("forwardTolerance", 0.05, "0.01");
  const maxMatches = input("forwardMaxMatches", 5000);
  const edge = input("forwardMinEdge", 3, "0.5");
  addField("Başlangıç eğitim maç sayısı", train);
  addField("Minimum benzer maç", sample);
  addField("Oran toleransı (±)", tolerance);
  addField("Test maç sınırı (0 = tümü)", maxMatches);
  addField("Minimum piyasa üstü fark (puan)", edge);

  const actions = document.createElement("div");
  actions.className = "forward-actions";
  const runButton = document.createElement("button");
  runButton.type = "button";
  runButton.className = "btn-primary btn-sm";
  runButton.textContent = "Forwardtest Başlat";
  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "btn-secondary btn-sm";
  clearButton.textContent = "Sonuçları Temizle";
  const progress = document.createElement("progress");
  progress.max = 100;
  progress.value = 0;
  progress.hidden = true;
  const status = document.createElement("span");
  status.className = "forward-status";
  status.setAttribute("role", "status");
  actions.append(runButton, clearButton, progress, status);

  const resultHost = document.createElement("div");
  resultHost.className = "forward-results";
  const note = document.createElement("p");
  note.className = "analysis-detail-note";
  note.textContent = "Bu test mevcut analiz sonuçlarını değiştirmez. Test maçının kendi oranı/sonucu ve aynı gündeki maçlar benzer geçmiş havuzuna alınmaz. Varsayılan olarak en son 5.000 uygun maç test edilir. Arşivi genişletmek için gerçek kaynak CSV dosyanı içe aktar, ardından birleşik arşivi indirip dist/birlesik.csv dosyasının yerine koy.";
  container.append(controls, actions, note, resultHost);

  clearButton.addEventListener("click", () => {
    if (runButton.disabled) return;
    resultHost.replaceChildren();
    progress.hidden = true;
    progress.value = 0;
    status.textContent = "İleriye dönük test sonuçları temizlendi.";
  });

  runButton.addEventListener("click", async () => {
    runButton.disabled = true;
    progress.hidden = false;
    progress.value = 0;
    resultHost.replaceChildren();
    status.textContent = "Arşiv hazırlanıyor...";
    try {
      if (!Array.isArray(window.CSV_ROWS)) await window.csvYukle();
      const result = await runForwardSimilarityTest(window.CSV_ROWS || [], {
        groupId: groupSelect.value,
        initialTrainSize: Number(train.value),
        minSample: Number(sample.value),
        tolerance: Number(tolerance.value),
        maxTestMatches: Number(maxMatches.value),
        minEdge: Number(edge.value) / 100,
        scope: scopeSelect.value,
        onProgress: ({ processed, total }) => {
          progress.value = total ? processed / total * 100 : 0;
          status.textContent = `Test ediliyor: ${number(processed)} / ${number(total)}`;
        }
      });
      renderResult(resultHost, result);
      progress.value = 100;
      status.textContent = `Tamamlandı · ${number(result.matches)} tahmin`;
    } catch (error) {
      status.textContent = "Test çalıştırılamadı.";
      const message = document.createElement("p");
      message.className = "analysis-empty";
      message.textContent = error?.message || String(error);
      resultHost.replaceChildren(message);
    } finally {
      runButton.disabled = false;
    }
  });
}
