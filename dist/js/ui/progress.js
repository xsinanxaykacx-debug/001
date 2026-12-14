/**
 * Global progress UI for long-running archive and analysis tasks.
 * Nested operations share one visible bar; hideProgress only closes it
 * when the outermost operation finishes.
 */
let progressDepth = 0;
let root = null;
let bar = null;
let text = null;
let cancelButton = null;
let cancelHandler = null;

function ensureProgress() {
  if (root && root.isConnected) return;
  root = document.createElement("div");
  root.id = "exor-progress";
  root.className = "exor-progress";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  bar = document.createElement("div");
  bar.id = "exor-progress-bar";
  bar.className = "exor-progress-bar";
  const line = document.createElement("div");
  line.className = "exor-progress-line";
  line.appendChild(bar);
  const details = document.createElement("div");
  details.className = "exor-progress-details";
  text = document.createElement("span");
  text.id = "exor-progress-text";
  cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "exor-progress-cancel";
  cancelButton.textContent = "İptal";
  cancelButton.hidden = true;
  cancelButton.addEventListener("click", () => cancelHandler?.());

  const close = document.createElement("button");
  close.type = "button";
  close.className = "exor-progress-close";
  close.textContent = "Kapat";
  close.setAttribute("aria-label", "İlerleme çubuğunu gizle");
  close.addEventListener("click", () => { if (root) root.classList.add("is-dismissed"); });
  details.append(text, cancelButton, close);
  root.append(line, details);
  document.body.appendChild(root);
}

export function setProgressCancelHandler(handler) {
  ensureProgress();
  cancelHandler = typeof handler === "function" ? handler : null;
  cancelButton.hidden = !cancelHandler;
}

export function showProgress(message, total = 0) {
  progressDepth += 1;
  ensureProgress();
  root.classList.remove("is-dismissed", "is-indeterminate");
  root.style.display = "block";
  const knownTotal = Number(total) > 0;
  root.classList.toggle("is-indeterminate", !knownTotal);
  bar.style.width = knownTotal ? "0%" : "35%";
  text.textContent = String(message || "İşlem sürüyor...");
  text.dataset.percent = knownTotal ? "0" : "";
}

export function updateProgress(current, total, label = "") {
  ensureProgress();
  const knownTotal = Number(total) > 0;
  const percent = knownTotal ? Math.max(0, Math.min(100, (Number(current) / Number(total)) * 100)) : 0;
  root.classList.toggle("is-indeterminate", !knownTotal);
  bar.style.width = knownTotal ? percent + "%" : "35%";
  const percentText = knownTotal ? Math.round(percent) + "%" : "";
  text.textContent = [percentText, String(label || "").trim()].filter(Boolean).join(" · ") || "İşlem sürüyor...";
  text.dataset.percent = percentText;
  return new Promise(resolve => {
    let settled = false;
    let fallbackTimer = null;
    let frameId = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      document.removeEventListener?.("visibilitychange", onVisibilityChange);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      if (frameId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameId);
      resolve();
    };
    // A tab can become hidden AFTER requestAnimationFrame was queued. Chrome
    // may then suspend both rAF and timers; resolve immediately on visibility
    // change so the bulk-analysis loop never waits for a throttled timer.
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") finish();
    };
    document.addEventListener?.("visibilitychange", onVisibilityChange);
    if (document.visibilityState !== "visible") {
      finish();
      return;
    }
    if (typeof requestAnimationFrame === "function") frameId = requestAnimationFrame(finish);
    fallbackTimer = setTimeout(finish, 80);
  });
}

export function hideProgress() {
  if (progressDepth > 1) { progressDepth -= 1; return; }
  progressDepth = 0;
  if (root) root.style.display = "none";
}

export function showSkeleton(container, count = 3) {
  if (!container) return null;
  hideSkeleton(container);
  const wrap = document.createElement("div");
  wrap.className = "exor-skeleton-list";
  wrap.setAttribute("aria-label", "İçerik yükleniyor");
  for (let i = 0; i < Math.max(1, Number(count) || 1); i += 1) {
    const item = document.createElement("div");
    item.className = "exor-skeleton-item";
    const wide = document.createElement("span");
    wide.className = "exor-skeleton-wide";
    const short = document.createElement("span");
    short.className = "exor-skeleton-short";
    item.append(wide, short);
    wrap.appendChild(item);
  }
  container.appendChild(wrap);
  return wrap;
}

export function hideSkeleton(container) {
  container?.querySelectorAll(":scope > .exor-skeleton-list").forEach(item => item.remove());
}
