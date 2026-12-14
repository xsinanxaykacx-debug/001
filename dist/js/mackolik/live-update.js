let timerId = null;
let active = false;

export function compareOddsChanges(previousOdds = {}, nextOdds = {}) {
  const changes = {};
  for (const key of Object.keys(nextOdds || {})) {
    const before = Number(String(previousOdds?.[key] ?? "").replace(",", "."));
    const after = Number(String(nextOdds?.[key] ?? "").replace(",", "."));
    if (Number.isFinite(before) && before > 1 && Number.isFinite(after) && after > 1 && before !== after) {
      changes[key] = { direction: after > before ? "up" : "down", from: previousOdds[key], to: nextOdds[key] };
    }
  }
  return changes;
}

export function startLiveUpdate(callback, intervalMs = 60000) {
  if (typeof callback !== "function") throw new TypeError("Live update callback must be a function");
  const delay = Number(intervalMs);
  if (!Number.isFinite(delay) || delay < 1) throw new RangeError("Live update interval must be a positive number");
  stopLiveUpdate();
  active = true;
  timerId = setInterval(() => {
    Promise.resolve().then(callback).catch(error => {
      if (typeof console !== "undefined" && typeof console.error === "function") console.error("[EXOR] Live bulletin refresh failed", error);
    });
  }, delay);
  return true;
}

export function stopLiveUpdate() {
  if (timerId !== null) clearInterval(timerId);
  timerId = null;
  active = false;
  return false;
}

export function isLiveUpdateActive() {
  return active;
}
