// 文章雲端存檔：Google 雲端硬碟（Google Identity Services 權杖＋Drive v3 REST）。
// 權限只用 drive.file：這個網站只看得到「自己建立的檔案」，碰不到你雲端硬碟裡的其他東西。
// 權杖只在記憶體、約 1 小時有效；不保存任何密鑰。
export const GOOGLE_CLIENT_ID = "651658123642-vbagj8h3bo5f1joen9ab598bst01arkl.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const STATE = "qingbao-drive-v2"; // {connected, folderId, files:{docId:fileId}}
// 雲端硬碟路徑：我的雲端硬碟／011-寫作專區／001_青報寫作室
export const ZONE_FOLDER = "011-寫作專區", PROJECT_FOLDER = "001_青報寫作室";
const API = "https://www.googleapis.com";

export class DriveAuthError extends Error { constructor(m = "Google 連線已過期，請點「連接 Google」重新授權。") { super(m); this.auth = true; } }

let token = null, expires = 0, tokenClient = null, pending = null;
const read = () => { try { return JSON.parse(localStorage.getItem(STATE) || "{}") || {}; } catch { return {}; } };
const write = v => { try { localStorage.setItem(STATE, JSON.stringify({ ...read(), ...v })); } catch {} };
export const driveConnected = () => read().connected === true;
export const driveReady = () => !!token && Date.now() < expires - 60000;

/** 開頁就先載入 Google 登入程式，讓之後的點擊能「同步」開出授權視窗（iOS 才不會擋）。 */
export function prepareDrive() {
  if (tokenClient || typeof document === "undefined") return;
  const init = () => {
    if (tokenClient || !globalThis.google?.accounts?.oauth2) return;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID, scope: SCOPE,
      callback: r => { const p = pending; pending = null; if (r.error) return p?.reject(new Error(r.error === "access_denied" ? "你取消了 Google 授權。" : `Google 授權失敗：${r.error}`)); token = r.access_token; expires = Date.now() + (Number(r.expires_in) || 3600) * 1000; write({ connected: true }); p?.resolve(token); },
      error_callback: e => { const p = pending; pending = null; p?.reject(new Error(e?.type === "popup_closed" ? "授權視窗被關閉了。" : e?.type === "popup_failed_to_open" ? "瀏覽器擋住了 Google 授權視窗，請允許彈出視窗後再按一次。" : "Google 授權沒有完成。")); },
    });
  };
  if (globalThis.google?.accounts?.oauth2) return init();
  if (document.getElementById("gis-script")) return;
  const s = document.createElement("script");
  s.id = "gis-script"; s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = init;
  document.head.append(s);
}

/** 必須在點擊事件裡「直接」呼叫（不能先 await），否則瀏覽器會擋授權視窗。 */
export function requestDriveToken() {
  if (driveReady()) return Promise.resolve(token);
  if (!tokenClient) { prepareDrive(); return Promise.reject(new Error("Google 登入元件還在載入，請稍候 2 秒再按一次。")); }
  return new Promise((resolve, reject) => { pending = { resolve, reject }; tokenClient.requestAccessToken({ prompt: driveConnected() ? "" : "consent" }); });
}
export function disconnectDrive() {
  if (token && globalThis.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
  token = null; expires = 0; try { localStorage.removeItem(STATE); } catch {}
}

async function api(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  if (!driveReady()) throw new DriveAuthError();
  let res;
  try { res = await fetch(API + path, { method, body, headers: { authorization: `Bearer ${token}`, ...headers } }); }
  catch { throw new Error("無法連線到 Google 雲端硬碟，請確認網路。"); }
  if (res.status === 401) { token = null; throw new DriveAuthError(); }
  if (!res.ok) { let m = ""; try { m = (await res.json()).error?.message || ""; } catch {} const e = new Error(`Google 雲端硬碟回應錯誤（HTTP ${res.status}）${m ? "：" + m.slice(0, 160) : ""}`); e.status = res.status; throw e; }
  return raw ? res.text() : res.status === 204 ? null : res.json();
}
const q = s => encodeURIComponent(s);

async function findOrCreateFolder(name, tag, parent) {
  const where = `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='qingbao' and value='${tag}' }${parent ? ` and '${parent}' in parents` : ""}`;
  const found = await api(`/drive/v3/files?q=${q(where)}&fields=files(id)`);
  if (found.files?.[0]?.id) return found.files[0].id;
  return (await api("/drive/v3/files?fields=id", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", appProperties: { qingbao: tag }, ...(parent ? { parents: [parent] } : {}) }) })).id;
}
/** 確保「011-寫作專區／001_青報寫作室」存在（由本網站建立，drive.file 權限才看得到）。 */
async function folderId() {
  const saved = read().folderId;
  if (saved) return saved;
  const zone = await findOrCreateFolder(ZONE_FOLDER, "zone");
  const id = await findOrCreateFolder(PROJECT_FOLDER, "root", zone);
  write({ folderId: id });
  return id;
}
export const ensureDriveFolders = folderId;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// 段落內只轉換本站匯出會用到的兩種行內格式：**粗體**與[文字](https 連結)。
const inline = s => esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
/** Markdown（# 標題、## 小標、段落、---、參考來源連結）轉成 Google 文件可匯入的 HTML。 */
export function markdownToHtml(md) {
  const body = md.trim().split(/\n{2,}/).map(b => { const t = b.trim(), m = /^(#{1,3})\s+(.*)$/.exec(t); return t === "---" ? "<hr>" : m ? `<h${m[1].length}>${esc(m[2])}</h${m[1].length}>` : `<p>${inline(t).replace(/\n/g, "<br>")}</p>`; }).join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`;
}
const taipeiDate = (at = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(at);

function multipart(meta, html) {
  const b = "qingbao" + Math.random().toString(36).slice(2);
  return { headers: { "content-type": `multipart/related; boundary=${b}` }, body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n${html}\r\n--${b}--` };
}

/** 存一篇文章成 Google 文件；同一篇（docId）覆寫同一個檔。 */
export async function saveToDrive(doc, markdown, { column = "", model = "" } = {}) {
  const state = read(), files = state.files || {};
  const name = `${taipeiDate()}｜${(doc.title || "未命名稿件").trim().slice(0, 80)}`;
  const appProperties = { qingbao: "1", docId: String(doc.id), column: String(column || ""), model: String(model || "").slice(0, 60), words: String((doc.body || "").replace(/\s/g, "").length) };
  const html = markdownToHtml(markdown);
  const existing = files[doc.id];
  if (existing) {
    try {
      const out = await api(`/upload/drive/v3/files/${existing}?uploadType=multipart&fields=id,webViewLink`, { method: "PATCH", ...multipart({ name, appProperties }, html) });
      return { id: out.id, url: out.webViewLink, updated: true };
    } catch (e) {
      if (e.auth) throw e;
      // 舊檔不見或無法覆寫：改建新檔，並把舊檔移到垃圾桶（可在雲端硬碟復原）。
      if (e.status !== 404) await api(`/drive/v3/files/${existing}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trashed: true }) }).catch(() => {});
    }
  }
  const out = await api("/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink", { method: "POST", ...multipart({ name, mimeType: "application/vnd.google-apps.document", parents: [await folderId()], appProperties }, html) });
  write({ files: { ...read().files, [doc.id]: out.id } });
  return { id: out.id, url: out.webViewLink, updated: false };
}

/** 列出這個網站存過的所有文章（新到舊）。 */
export async function listDriveArticles() {
  const out = []; let page = "";
  do {
    const r = await api(`/drive/v3/files?q=${q(`appProperties has { key='qingbao' and value='1' } and trashed=false`)}&orderBy=modifiedTime desc&pageSize=100&fields=nextPageToken,files(id,name,createdTime,modifiedTime,appProperties,webViewLink)${page ? `&pageToken=${q(page)}` : ""}`);
    out.push(...(r.files || [])); page = r.nextPageToken || "";
  } while (page && out.length < 2000);
  return out.map(f => {
    const m = /^(\d{4}-\d{2}-\d{2})｜(.*)$/.exec(f.name || "");
    return { id: f.id, title: m?.[2] || f.name, date: m?.[1] || (f.createdTime || "").slice(0, 10), modified: f.modifiedTime, column: f.appProperties?.column || "未分類", words: Number(f.appProperties?.words || 0), url: f.webViewLink };
  });
}
export async function readDriveArticle(id) {
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw new Error("檔案編號不正確。");
  return (await api(`/drive/v3/files/${id}/export?mimeType=text/plain`, { raw: true })).replace(/^﻿/, "");
}
