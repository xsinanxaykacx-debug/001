import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startLiveUpdate, stopLiveUpdate, isLiveUpdateActive, compareOddsChanges } from "../dist/js/mackolik/live-update.js";

let originalSetInterval;
let originalClearInterval;
let scheduled;
let cleared = [];

beforeEach(() => {
  originalSetInterval = globalThis.setInterval;
  originalClearInterval = globalThis.clearInterval;
  scheduled = null;
  cleared = [];
  globalThis.setInterval = (callback, delay) => { scheduled = { callback, delay, id: 42 }; return 42; };
  globalThis.clearInterval = id => { cleared.push(id); };
});

afterEach(() => {
  stopLiveUpdate();
  globalThis.setInterval = originalSetInterval;
  globalThis.clearInterval = originalClearInterval;
});

test("live update schedules the default 60-second refresh", () => {
  let calls = 0;
  assert.equal(startLiveUpdate(() => { calls += 1; }), true);
  assert.equal(scheduled.delay, 60000);
  assert.equal(isLiveUpdateActive(), true);
  scheduled.callback();
  return Promise.resolve().then(() => assert.equal(calls, 1));
});

test("starting again replaces the previous timer", () => {
  startLiveUpdate(() => {}, 30000);
  startLiveUpdate(() => {}, 60000);
  assert.deepEqual(cleared, [42]);
  assert.equal(scheduled.delay, 60000);
  assert.equal(isLiveUpdateActive(), true);
});

test("stop disables live updates and clears the interval", () => {
  startLiveUpdate(() => {}, 60000);
  assert.equal(stopLiveUpdate(), false);
  assert.equal(isLiveUpdateActive(), false);
  assert.deepEqual(cleared, [42]);
});

test("live update rejects invalid callbacks and intervals", () => {
  assert.throws(() => startLiveUpdate(null), /callback/);
  assert.throws(() => startLiveUpdate(() => {}, 0), /positive/);
});

test("odds comparison marks increases and decreases and ignores unchanged or invalid values", () => {
  const changes = compareOddsChanges(
    { MS1: "2,10", MSX: "3.20", MS2: "4.10", A25Alt: "1.80" },
    { MS1: "2.05", MSX: "3.40", MS2: "4.10", A25Alt: "0" }
  );
  assert.deepEqual(changes, {
    MS1: { direction: "down", from: "2,10", to: "2.05" },
    MSX: { direction: "up", from: "3.20", to: "3.40" }
  });
});

test("first bulletin load does not report changes without a previous price", () => {
  assert.deepEqual(compareOddsChanges({}, { MS1: "2.10", MSX: null }), {});
});
