import test from "node:test";
import assert from "node:assert/strict";
import { calculateReliability, reliabilityLevel } from "../dist/js/analysis/reliability.js";

test("reliability score is bounded and rewards larger samples", () => {
  const small = calculateReliability(10, 0.6, 1.8, 0.24);
  const large = calculateReliability(1000, 0.6, 1.8, 0.24);
  assert.ok(small >= 0 && small <= 100);
  assert.ok(large > small);
});

test("win rate accepts fraction and percentage formats", () => {
  assert.equal(
    calculateReliability(250, 0.6, 1.67, 0.24),
    calculateReliability(250, 60, 1.67, 0.24)
  );
});

test("market proximity component penalizes rates far from implied probability", () => {
  const near = calculateReliability(500, 0.5, 2, 0.25);
  const far = calculateReliability(500, 0.9, 2, 0.25);
  assert.ok(near > far);
});

test("invalid inputs never produce NaN or out-of-range scores", () => {
  for (const args of [
    [0, null, null, null],
    [-1, 0.5, 1, -1],
    [100, "bad", "bad", "bad"]
  ]) {
    const score = calculateReliability(...args);
    assert.ok(Number.isInteger(score));
    assert.ok(score >= 0 && score <= 100);
  }
});

test("reliability levels use the requested boundaries", () => {
  assert.deepEqual(reliabilityLevel(80), { label: "Yüksek Güven", tone: "high" });
  assert.deepEqual(reliabilityLevel(100), { label: "Yüksek Güven", tone: "high" });
  assert.deepEqual(reliabilityLevel(50), { label: "Orta Güven", tone: "medium" });
  assert.deepEqual(reliabilityLevel(79), { label: "Orta Güven", tone: "medium" });
  assert.deepEqual(reliabilityLevel(49), { label: "Düşük Güven", tone: "low" });
  assert.deepEqual(reliabilityLevel(0), { label: "Düşük Güven", tone: "low" });
});
