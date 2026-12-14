const activeBindings = new WeakMap();
const SWIPE_THRESHOLD = 50;

export function enableSwipe(element, onSwipeLeft, onSwipeRight) {
  if (!element || typeof element.addEventListener !== "function") throw new TypeError("Swipe target must be an event target");
  if (typeof onSwipeLeft !== "function" || typeof onSwipeRight !== "function") throw new TypeError("Swipe callbacks must be functions");
  activeBindings.get(element)?.();
  let startX = null;
  let startY = null;

  const onTouchStart = event => {
    const touch = event.touches?.[0];
    if (!touch) return;
    startX = Number(touch.clientX);
    startY = Number(touch.clientY);
  };
  const onTouchEnd = event => {
    if (startX === null || startY === null) return;
    const touch = event.changedTouches?.[0];
    if (!touch) { startX = startY = null; return; }
    const deltaX = Number(touch.clientX) - startX;
    const deltaY = Number(touch.clientY) - startY;
    startX = startY = null;
    if (Math.abs(deltaX) < SWIPE_THRESHOLD || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;
    if (deltaX < 0) onSwipeLeft();
    else onSwipeRight();
  };
  const onTouchCancel = () => { startX = startY = null; };
  element.addEventListener("touchstart", onTouchStart, { passive: true });
  element.addEventListener("touchend", onTouchEnd, { passive: true });
  element.addEventListener("touchcancel", onTouchCancel, { passive: true });

  const cleanup = () => {
    element.removeEventListener("touchstart", onTouchStart);
    element.removeEventListener("touchend", onTouchEnd);
    element.removeEventListener("touchcancel", onTouchCancel);
    activeBindings.delete(element);
  };
  activeBindings.set(element, cleanup);
  return cleanup;
}
