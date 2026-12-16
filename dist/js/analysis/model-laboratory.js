import {
  evaluateWalkForward,
  evaluateResidualWalkForward
} from "./ml-model.js";

const METRICS = [
  { key: "accuracy", label: "Accuracy", higherIsBetter: true },
  { key: "logLoss", label: "Log Loss", higherIsBetter: false },
  { key: "brier", label: "Brier", higherIsBetter: false },
  { key: "ece", label: "Kalibrasyon (ECE)", higherIsBetter: false }
];

function metricValue(metrics, key) {
  return key === "ece" ? metrics.calibration?.ece : metrics[key];
}

function aggregateMetrics(folds, key) {
  const total = folds.reduce((sum, fold) => sum + fold[key].count, 0);
  if (!total) throw new Error("Model Laboratuvarı: birleştirilecek test örneği yok.");

  let accuracy = 0;
  let logLoss = 0;
  let brier = 0;
  const bins = Array.from({ length: 10 }, (_, index) => ({
    lower: index / 10,
    upper: (index + 1) / 10,
    count: 0,
    confidenceSum: 0,
    correct: 0
  }));

  for (const fold of folds) {
    const metrics = fold[key];
    accuracy += metrics.accuracy * metrics.count;
    logLoss += metrics.logLoss * metrics.count;
    brier += metrics.brier * metrics.count;
    for (let index = 0; index < bins.length; index++) {
      const source = metrics.calibration?.bins?.[index];
      if (!source) throw new Error("Model Laboratuvarı: kalibrasyon verisi eksik.");
      bins[index].count += source.count;
      bins[index].confidenceSum += source.meanConfidence * source.count;
      bins[index].correct += source.accuracy * source.count;
    }
  }

  let ece = 0;
  const calibrationBins = bins.map(bin => {
    const meanConfidence = bin.count ? bin.confidenceSum / bin.count : 0;
    const binAccuracy = bin.count ? bin.correct / bin.count : 0;
    const gap = bin.count ? Math.abs(meanConfidence - binAccuracy) : 0;
    ece += bin.count / total * gap;
    return {
      lower: bin.lower,
      upper: bin.upper,
      count: bin.count,
      meanConfidence,
      accuracy: binAccuracy,
      gap
    };
  });

  return {
    count: total,
    accuracy: accuracy / total,
    logLoss: logLoss / total,
    brier: brier / total,
    calibration: { ece, bins: calibrationBins }
  };
}

function assertSameNumber(left, right, label) {
  if (Math.abs(Number(left) - Number(right)) > 1e-12) {
    throw new Error("Model Laboratuvarı: " + label + " aynı değil.");
  }
}

function assertSameFoldIdentity(logistic, residual) {
  if (logistic.signature !== residual.signature ||
      logistic.trainingCutoffDate !== residual.trainingCutoffDate ||
      logistic.folds.length !== residual.folds.length ||
      logistic.blocks.length !== residual.blocks.length) {
    throw new Error("Model Laboratuvarı: modeller aynı veri bölünmesini kullanmıyor.");
  }

  for (let index = 0; index < logistic.blocks.length; index++) {
    const left = logistic.blocks[index];
    const right = residual.blocks[index];
    for (const key of ["block", "startDate", "endDate", "matches", "days", "oddsSamples"]) {
      if (left[key] !== right[key]) {
        throw new Error("Model Laboratuvarı: " + (index + 1) + ". kronolojik blok uyuşmuyor (" + key + ").");
      }
    }
  }

  for (let index = 0; index < logistic.folds.length; index++) {
    const left = logistic.folds[index];
    const right = residual.folds[index];
    for (const key of [
      "fold", "trainingStartDate", "trainingEndDate",
      "validationStartDate", "validationEndDate",
      "trainingArchiveMatches", "validationArchiveMatches",
      "trainingSamples", "validationSamples"
    ]) {
      if (left[key] !== right[key]) {
        throw new Error("Model Laboratuvarı: " + (index + 1) + ". fold uyuşmuyor (" + key + ").");
      }
    }

    const logisticIds = left.validationMatchKeys || [];
    const residualIds = residual.pairedPredictions
      .filter(item => item.fold === left.fold)
      .map(item => item.matchKey);
    if (!logisticIds.length || logisticIds.length !== residualIds.length ||
        logisticIds.some((id, idIndex) => id !== residualIds[idIndex])) {
      throw new Error("Model Laboratuvarı: " + (index + 1) + ". fold test maçları birebir aynı değil.");
    }

    for (const metric of ["accuracy", "logLoss", "brier"]) {
      assertSameNumber(left.exor[metric], right.exor[metric], (index + 1) + ". fold EXOR " + metric);
    }
    assertSameNumber(left.exor.calibration?.ece, right.exor.calibration?.ece,
      (index + 1) + ". fold EXOR ECE");
  }
}

function compareMetrics(logistic, residual) {
  return METRICS.map(metric => {
    const logisticValue = metricValue(logistic, metric.key);
    const residualValue = metricValue(residual, metric.key);
    if (!Number.isFinite(logisticValue) || !Number.isFinite(residualValue)) {
      throw new Error("Model Laboratuvarı: " + metric.label + " karşılaştırması için geçerli değer yok.");
    }
    const delta = residualValue - logisticValue;
    const outcome = Math.abs(delta) <= 1e-12
      ? "equal"
      : (metric.higherIsBetter ? delta > 0 : delta < 0) ? "residual" : "logistic";
    return {
      key: metric.key,
      label: metric.label,
      logistic: logisticValue,
      residual: residualValue,
      delta,
      better: outcome
    };
  });
}

export async function evaluateModelLaboratory(rows, {
  trainingCutoffDate = "2025-04-12",
  onProgress = null
} = {}) {
  const [logistic, residual] = await Promise.all([
    evaluateWalkForward(rows, {
      trainingCutoffDate,
      onProgress: progress => onProgress?.({ ...progress, model: "logistic" })
    }),
    evaluateResidualWalkForward(rows, {
      trainingCutoffDate,
      onProgress: progress => onProgress?.({ ...progress, model: "residual" })
    })
  ]);

  assertSameFoldIdentity(logistic, residual);

  const logisticMetrics = aggregateMetrics(logistic.folds, "ai");
  const residualMetrics = aggregateMetrics(residual.folds, "ai");
  const oddsMetrics = aggregateMetrics(logistic.folds, "exor");
  const comparisons = compareMetrics(logisticMetrics, residualMetrics);
  const residualWins = comparisons.filter(item => item.better === "residual").length;
  const logisticWins = comparisons.filter(item => item.better === "logistic").length;
  const tied = comparisons.filter(item => item.better === "equal").length;

  let verdict;
  if (residualWins === comparisons.length) {
    verdict = "Residual modeli dört ölçümün tamamında daha iyi.";
  } else if (logisticWins === comparisons.length) {
    verdict = "Lojistik Regresyon dört ölçümün tamamında daha iyi.";
  } else if (residualWins && logisticWins) {
    verdict = "Sonuçlar karışık; tek bir model tüm ölçümlerde üstün değil.";
  } else if (residualWins) {
    verdict = "Residual bazı ölçümlerde daha iyi; kalan ölçümlerde eşit.";
  } else if (logisticWins) {
    verdict = "Lojistik Regresyon bazı ölçümlerde daha iyi; kalan ölçümlerde eşit.";
  } else {
    verdict = "İki model dört ölçümde de eşit sonuç verdi.";
  }

  return {
    experiment: "exor-model-laboratory-v1",
    trainingCutoffDate: logistic.trainingCutoffDate,
    signature: logistic.signature,
    archiveMatches: logistic.archiveMatches,
    oddsSamples: logistic.oddsSamples,
    validationSamples: logisticMetrics.count,
    foldCount: logistic.folds.length,
    folds: logistic.folds.map((fold, index) => ({
      fold: fold.fold,
      validationStartDate: fold.validationStartDate,
      validationEndDate: fold.validationEndDate,
      trainingSamples: fold.trainingSamples,
      validationSamples: fold.validationSamples,
      logistic: fold.ai,
      residual: residual.folds[index].ai,
      odds: fold.exor
    })),
    models: {
      logistic: { config: logistic.modelConfig, metrics: logisticMetrics },
      residual: { config: residual.modelConfig, metrics: residualMetrics },
      odds: { metrics: oddsMetrics }
    },
    comparisons,
    verdict,
    decision: {
      residualWins,
      logisticWins,
      ties: tied,
      adoptResidual: residualWins === comparisons.length
    }
  };
}
