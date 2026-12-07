// 青年日報查重開關（全站偏好，預設開啟）：關閉後選題不再多一次網路搜尋呼叫。
// 獨立成小模組，讓介面不必載入 Claude 呼叫程式碼。
export const DUPLICATE_CHECK_KEY = "qingbao-dupcheck-v1";
export const duplicateCheckEnabled = () => { try { return localStorage.getItem(DUPLICATE_CHECK_KEY) !== "off"; } catch { return true; } };
export function setDuplicateCheck(on) { try { if (on) localStorage.removeItem(DUPLICATE_CHECK_KEY); else localStorage.setItem(DUPLICATE_CHECK_KEY, "off"); } catch { /* 無法存偏好時維持預設開啟 */ } }
