// 「記住這台裝置」：在 IndexedDB 保存一把由瀏覽器產生、不可匯出（extractable:false）的 AES-GCM 金鑰，
// 用它加密 API 金鑰後存進 localStorage。任何程式都無法把這把裝置金鑰本身讀出來或拷到別台電腦；
// 但同網域的網頁仍能「使用」它解密，所以安全等級低於 PIN（換取免輸入的便利）。
const DB = "qingbao-device-vault", STORE = "keys", ID = "device-aes";
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(req?.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}

async function deviceKey(create) {
  let key = await idb("readonly", s => s.get(ID));
  if (!key && create) {
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await idb("readwrite", s => s.put(key, ID));
    navigator.storage?.persist?.().catch(() => {}); // 請瀏覽器盡量不要自動清除
  }
  return key;
}

export const browserDeviceVault = {
  async seal(text) {
    const key = await deviceKey(true), iv = crypto.getRandomValues(new Uint8Array(12));
    return { v: 1, iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text))) };
  },
  async open(sealed) {
    const key = await deviceKey(false);
    if (!key || !sealed?.ct) throw Error("這台裝置的記憶已失效，請重新設定。");
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(sealed.iv) }, key, unb64(sealed.ct)));
  },
  async forget() { try { await idb("readwrite", s => s.delete(ID)); } catch {} },
};
