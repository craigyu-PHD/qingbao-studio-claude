// 以 PIN 碼加密 API 金鑰：PBKDF2-SHA256 推導 AES-GCM-256 金鑰；瀏覽器只保存密文、鹽與 IV。
// 解密後的金鑰只放在記憶體，關閉或重新整理網頁即需重新輸入 PIN。
const ITERATIONS = 600000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export const PIN_RULE = "PIN 碼至少 6 個字元（建議 8 個以上並混合英文與數字）。";
export function checkPin(pin) {
  if (typeof pin !== "string" || pin.length < 6 || pin.length > 64 || /[\r\n]/.test(pin)) throw Error(PIN_RULE);
}

async function derive(pin, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function sealKey(secret, pin) {
  checkPin(pin);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(pin, salt, ITERATIONS);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(secret));
  return { v: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

export async function openKey(sealed, pin) {
  if (!sealed?.ct) throw Error("此瀏覽器尚未設定金鑰。");
  try {
    const key = await derive(pin, unb64(sealed.salt), sealed.iterations || ITERATIONS);
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(sealed.iv) }, key, unb64(sealed.ct)));
  } catch { throw Error("PIN 碼錯誤，無法解鎖金鑰。"); }
}
