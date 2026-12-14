export let TUM_ESLESENLER = [];
export let GORUNEN_ESLESENLER = [];
export let SON_ARAMA_ORAN_ESLESTIRMESI = false;
export let AKTIF_KART_FILTRE = "";
export let SIRALAMA_SUTUN = "";
export let SIRALAMA_YON = 1;
export let GUNCEL_SAYFA = 1;
export const SAYFA_BASI = typeof window !== "undefined" && Number.isFinite(window.SAYFA_BASI) && window.SAYFA_BASI > 0 ? window.SAYFA_BASI : 500;

export function setTUM_ESLESENLER(value) { TUM_ESLESENLER = value; }
export function setGORUNEN_ESLESENLER(value) { GORUNEN_ESLESENLER = value; }
export function setSON_ARAMA_ORAN_ESLESTIRMESI(value) { SON_ARAMA_ORAN_ESLESTIRMESI = value; }
export function setAKTIF_KART_FILTRE(value) { AKTIF_KART_FILTRE = value; }
export function setSIRALAMA_SUTUN(value) { SIRALAMA_SUTUN = value; }
export function setSIRALAMA_YON(value) { SIRALAMA_YON = value; }
export function setGUNCEL_SAYFA(value) { GUNCEL_SAYFA = value; }

if (typeof window !== "undefined") {
  Object.defineProperties(window, {
    TUM_ESLESENLER: { configurable: true, get: () => TUM_ESLESENLER, set: setTUM_ESLESENLER },
    GORUNEN_ESLESENLER: { configurable: true, get: () => GORUNEN_ESLESENLER, set: setGORUNEN_ESLESENLER },
    SON_ARAMA_ORAN_ESLESTIRMESI: { configurable: true, get: () => SON_ARAMA_ORAN_ESLESTIRMESI, set: setSON_ARAMA_ORAN_ESLESTIRMESI },
    AKTIF_KART_FILTRE: { configurable: true, get: () => AKTIF_KART_FILTRE, set: setAKTIF_KART_FILTRE },
    SIRALAMA_SUTUN: { configurable: true, get: () => SIRALAMA_SUTUN, set: setSIRALAMA_SUTUN },
    SIRALAMA_YON: { configurable: true, get: () => SIRALAMA_YON, set: setSIRALAMA_YON },
    GUNCEL_SAYFA: { configurable: true, get: () => GUNCEL_SAYFA, set: setGUNCEL_SAYFA },
    SAYFA_BASI: { configurable: true, get: () => SAYFA_BASI }
  });
}
