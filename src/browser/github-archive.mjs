// 文章雲端存檔：以 GitHub Contents API 把每篇文章存成私人 repo 裡的 Markdown 檔。
// 權杖由使用者自行產生（fine-grained，只授權該 repo 的 Contents 讀寫），加密保存在瀏覽器。
const API = "https://api.github.com";
const enc = new TextEncoder();
const toB64 = text => { const bytes = enc.encode(text); let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const PATHS = "qingbao-archive-paths-v1";

export class ArchiveError extends Error { constructor(message, status = 0) { super(message); this.status = status; } }

function explain(status, detail = "") {
  if (status === 401) return "GitHub 權杖無效或已過期，請到「雲端存檔設定」重新貼上。";
  if (status === 403) return `GitHub 拒絕存取：權杖需要此 repo 的 Contents「Read and write」權限。${detail ? "（" + detail.slice(0, 120) + "）" : ""}`;
  if (status === 404) return "找不到這個 GitHub 儲存庫，或權杖沒有授權它。";
  return `GitHub 回應錯誤（HTTP ${status}）${detail ? "：" + detail.slice(0, 160) : ""}`;
}

async function gh(token, path, { method = "GET", body, raw = false, fetchImpl = globalThis.fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(API + path, { method, headers: { authorization: `Bearer ${token}`, accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  } catch { throw new ArchiveError("無法連線到 GitHub，請確認網路。", 502); }
  if (!res.ok) { let detail = ""; try { detail = (await res.json()).message || ""; } catch {} throw new ArchiveError(explain(res.status, detail), res.status); }
  return raw ? res.text() : res.status === 204 ? null : res.json();
}
const repoPath = (repo, rest) => `/repos/${repo.split("/").map(encodeURIComponent).join("/")}${rest}`;
const filePath = path => path.split("/").map(encodeURIComponent).join("/");

/** 檢查權杖與 repo：可寫入、最好是私人。 */
export async function verifyArchive({ token, repo }, opts = {}) {
  const info = await gh(token, repoPath(repo, ""), opts);
  if (info.permissions && info.permissions.push === false) throw new ArchiveError("這把權杖對此 repo 只有讀取權限，請改成 Contents「Read and write」。", 403);
  return { repo: info.full_name, private: info.private === true, branch: info.default_branch || "main", url: info.html_url };
}

const slug = title => (title || "未命名稿件").replace(/[<>:"/\\|?*#%\u0000-\u001f]/g, "").replace(/\s+/g, "-").trim().slice(0, 50) || "未命名稿件";
const taipeiDate = (at = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(at); // YYYY-MM-DD

/** 同一篇文章（docId）固定存同一個檔；標題改了也覆寫原檔。 */
export function articlePath(doc, storage = globalThis.localStorage, at = new Date()) {
  let map = {};
  try { map = JSON.parse(storage?.getItem(PATHS) || "{}") || {}; } catch {}
  if (map[doc.id]) return map[doc.id];
  const day = taipeiDate(at), [y, m] = day.split("-");
  const path = `articles/${y}/${m}/${day}_${slug(doc.title)}_${String(doc.id || "x").replace(/[^A-Za-z0-9]/g, "").slice(0, 8)}.md`;
  map[doc.id] = path;
  try { storage?.setItem(PATHS, JSON.stringify(map)); } catch {}
  return path;
}

export function articleMarkdown(doc, markdown, { model = "", at = new Date() } = {}) {
  const words = (doc.body || "").replace(/\s/g, "").length;
  const esc = v => JSON.stringify(String(v ?? ""));
  return `---\ntitle: ${esc(doc.title)}\nsaved: ${esc(at.toISOString())}\ndocId: ${esc(doc.id)}\nwords: ${words}\n${model ? `model: ${esc(model)}\n` : ""}---\n\n${markdown}`;
}

/** 新增或覆寫一個檔案；sha 過期（409／422）時重抓再試一次。 */
export async function saveArticle({ token, repo }, { path, content, message }, opts = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha;
    try { sha = (await gh(token, repoPath(repo, `/contents/${filePath(path)}`), opts)).sha; }
    catch (e) { if (e.status !== 404) throw e; }
    try {
      const out = await gh(token, repoPath(repo, `/contents/${filePath(path)}`), { ...opts, method: "PUT", body: { message, content: toB64(content), ...(sha ? { sha } : {}) } });
      return { path, url: out?.content?.html_url || "", updated: !!sha };
    } catch (e) { if (attempt === 0 && (e.status === 409 || e.status === 422)) continue; throw e; }
  }
}

/** 列出 articles/ 下所有文章（一次取整棵樹），新到舊。 */
export async function listArticles({ token, repo }, opts = {}) {
  const info = await gh(token, repoPath(repo, ""), opts);
  let tree;
  try { tree = await gh(token, repoPath(repo, `/git/trees/${encodeURIComponent(info.default_branch || "main")}?recursive=1`), opts); }
  catch (e) { if (e.status === 409 || e.status === 404) return []; throw e; }
  return (tree.tree || []).filter(n => n.type === "blob" && /^articles\/.+\.md$/.test(n.path)).map(n => {
    const name = n.path.split("/").pop().replace(/\.md$/, "");
    const m = name.match(/^(\d{4}-\d{2}-\d{2})_(.+?)(?:_[A-Za-z0-9]{1,8})?$/);
    return { path: n.path, date: m?.[1] || "", title: (m?.[2] || name).replace(/-/g, " "), size: n.size || 0, url: `${info.html_url}/blob/${info.default_branch || "main"}/${filePath(n.path)}` };
  }).sort((a, b) => b.path.localeCompare(a.path));
}

export async function readArticle({ token, repo }, path, opts = {}) {
  if (!/^articles\/[^]+\.md$/.test(path) || path.includes("..")) throw new ArchiveError("檔案路徑不正確。", 400);
  const text = await gh(token, repoPath(repo, `/contents/${filePath(path)}`), { ...opts, raw: true });
  return text.replace(/^---\n[\s\S]*?\n---\n+/, "");
}
