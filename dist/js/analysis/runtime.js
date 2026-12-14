const root = () => typeof window === "undefined" ? {} : window;

export const isBulkAnalysisActive = () => Boolean(root().FIRO_TOPLU_ANALIZ_AKTIF);
export const getBulkFilterKeys = () => root().FIRO_TOPLU_FILTR_KEYS;
export const getDynamicOdds = () => root().EXOR_MACKOLIK_DYNAMIC_ODDS || {};
export const getGlobalGroups = () => root().gruplar;
export const isIndexCorrectnessChecked = () => Boolean(root().__FIRO_INDEX_CORRECTNESS_CHECKED);
export const setIndexCorrectnessChecked = value => { root().__FIRO_INDEX_CORRECTNESS_CHECKED = value; };
