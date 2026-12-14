/**
 * EXOR presentation-only animations.
 * Motion handles page-section entrances; Anime.js handles result-table rows
 * and small odds-selection feedback. No business/data logic lives here.
 *
 * Both libraries are optional runtime enhancements. If the CDN is unavailable,
 * EXOR continues normally without animations.
 */
export async function initExorAnimations() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return false;

  const [motionResult, animeResult] = await Promise.allSettled([
    import("https://cdn.jsdelivr.net/npm/motion@15.0.2/+esm"),
    import("https://cdn.jsdelivr.net/npm/animejs@4.5.0/+esm")
  ]);

  const motion = motionResult.status === "fulfilled" ? motionResult.value : null;
  const anime = animeResult.status === "fulfilled" ? animeResult.value : null;
  let initialized = false;

  // Animate only top-level page sections, never individual archive records.
  const isAnalysisPage = Boolean(document.querySelector(".app-shell"));
  const sectionSelector = isAnalysisPage
    ? ".app-shell > section.card"
    : ".shell > .topbar, .shell > .nav, .shell > .toolbar, .shell > .layout";
  if (motion?.animate && motion?.stagger) {
    const sections = Array.from(document.querySelectorAll(sectionSelector))
      .filter(section => !section.hidden);
    if (sections.length) {
      try {
        motion.animate(
          sections,
          { opacity: [0, 1], y: [10, 0] },
          { duration: 0.36, delay: motion.stagger(0.045), ease: "easeOut" }
        );
        initialized = true;
      } catch (error) {
        console.warn("[EXOR] Motion animasyonu ba┼şlat─▒lamad─▒:", error);
      }
    }
  }

  // cizSayfa() renders one page at a time. Animate only newly inserted rows
  // in the visible result table; never traverse or animate the full archive.
  const resultBody = document.querySelector("#sonucTablosu tbody");
  if (anime?.animate && anime?.stagger && resultBody) {
    let pendingRows = new Set();
    let frameQueued = false;

    const flushRows = () => {
      frameQueued = false;
      const rows = Array.from(pendingRows).filter(row => row.isConnected);
      pendingRows.clear();
      if (!rows.length) return;
      try {
        anime.animate(rows, {
          opacity: [0, 1],
          translateY: [5, 0],
          delay: anime.stagger(12),
          duration: 190,
          ease: "outQuad"
        });
        initialized = true;
      } catch (error) {
        console.warn("[EXOR] Anime.js sat─▒r animasyonu ba┼şlat─▒lamad─▒:", error);
      }
    };

    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1 && node.matches?.("tr")) pendingRows.add(node);
        }
      }
      if (pendingRows.size && !frameQueued) {
        frameQueued = true;
        window.requestAnimationFrame(flushRows);
      }
    });
    observer.observe(resultBody, { childList: true });
    initialized = true;
  }

  // The match-center page has its own inline renderer. Add only a lightweight
  // press response to odds buttons; selection and coupon logic remain intact.
  if (anime?.animate && !isAnalysisPage && document.querySelector(".shell")) {
    document.addEventListener("click", event => {
      const odd = event.target.closest?.(".odd");
      if (!odd) return;
      try {
        anime.animate(odd, {
          scale: [1, 1.035, 1],
          duration: 190,
          ease: "outQuad"
        });
      } catch (error) {
        console.warn("[EXOR] Anime.js oran vurgusu ba┼şlat─▒lamad─▒:", error);
      }
    }, { passive: true });
    initialized = true;
  }

  if (initialized) {
    console.info("[EXOR] Animasyon katman─▒ haz─▒r", {
      motion: Boolean(motion?.animate),
      anime: Boolean(anime?.animate)
    });
  }
  return initialized;
}
