// 瀏覽器內的「本機 API」：沿用原本機版 /api/* 路由與後端邏輯，只把儲存換成 localStorage、模型換成 Claude。
import { browserDatabase } from "./db.mjs";
import { browserProviderStore } from "./provider-store.mjs";
import { createClaudeSearch, claudeFetchOriginal } from "./claude-research.mjs";
import { listClaudeModels, setClaudeObserver } from "../../server/claude.mjs";
import { publishLive, resetLive } from "../lib/live-feed.mjs";
import { verifyArchive, saveArticle, listArticles, readArticle, articlePath, articleMarkdown } from "./github-archive.mjs";
import { JobRunner } from "../../server/jobs.mjs";
import { testProviderConnection } from "../../server/provider-test.mjs";
import { callWorkspaceTool, WorkspaceError } from "../../server/workspace.mjs";

const OWNER = "standalone-owner";
let runtime;
function boot() {
  if (!runtime) {
    setClaudeObserver(publishLive);
    const db = browserDatabase();
    const providers = browserProviderStore();
    const jobs = new JobRunner(db, providers, {
      publicSearchImpl: createClaudeSearch(providers),
      fetchOriginalImpl: claudeFetchOriginal,
      budgetMs: 900000, maxBudgetMs: 900000,
      callTimeoutMs: 300000, maxCallTimeoutMs: 300000,
      maxOriginalSources: 10,
    });
    runtime = { db, providers, jobs, csrfToken: "browser" };
  }
  return runtime;
}

const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

export async function browserFetch(path, { method = "GET", body } = {}) {
  const { db, providers, jobs, csrfToken } = boot();
  await providers.autoUnlock(); // 已記住的裝置：開頁即自動解鎖
  const input = body ? JSON.parse(body) : {};
  const url = new URL(path, "http://browser.local");
  const p = url.pathname;
  try {
    if (method === "GET" && p === "/api/health") return reply(200, { ok: true, version: "claude-browser-1.0.0", csrfToken });
    if (method === "GET" && p === "/api/providers") return reply(200, providers.public());
    if (method === "PUT" && p === "/api/providers") {
      try { return reply(200, await providers.update(input.keys, input.freeTierConfirmed, { enabled: input.enabled, order: input.order, pin: input.pin, models: input.models, effort: input.effort, remember: input.remember, github: input.github })); }
      catch (e) { throw new WorkspaceError(e.message, 400); }
    }
    if (method === "POST" && p === "/api/providers/unlock") {
      try { return reply(200, await providers.unlock(input.pin, { remember: input.remember === true })); }
      catch (e) { throw new WorkspaceError(e.message, 400); }
    }
    if (method === "POST" && p === "/api/providers/lock") return reply(200, providers.lock());
    if (method === "POST" && p === "/api/providers/forget-device") return reply(200, await providers.forgetDevice());
    if (p.startsWith("/api/archive")) {
      const cfg = providers.github();
      if (method === "POST" && p === "/api/archive/verify") {
        const token = typeof input.token === "string" && input.token.trim() ? input.token.trim() : cfg.token;
        if (!token || !input.repo) throw new WorkspaceError("請填入 GitHub 權杖與儲存庫名稱。", 400);
        try { return reply(200, await verifyArchive({ token, repo: String(input.repo).trim() })); }
        catch (e) { throw new WorkspaceError(e.message, 400); }
      }
      if (!cfg.token || !cfg.repo) throw new WorkspaceError(providers.public().locked ? "請先解鎖金鑰。" : "尚未設定雲端存檔：請到「雲端存檔」貼上 GitHub 權杖。", 409);
      try {
        if (method === "GET" && p === "/api/archive") return reply(200, { repo: cfg.repo, articles: await listArticles(cfg) });
        if (method === "POST" && p === "/api/archive/read") return reply(200, { markdown: await readArticle(cfg, String(input.path || "")) });
        if (method === "POST" && p === "/api/archive/save") {
          const doc = input.doc || {};
          if (!doc.id || !String(doc.title || "").trim() || !String(doc.body || "").trim() || typeof input.markdown !== "string") throw new WorkspaceError("文章需要標題與正文才能存檔。", 400);
          const path = articlePath(doc);
          return reply(200, await saveArticle(cfg, { path, content: articleMarkdown(doc, input.markdown, { model: input.model }), message: `存檔：${String(doc.title).slice(0, 60)}` }));
        }
      } catch (e) { if (e instanceof WorkspaceError) throw e; throw new WorkspaceError(e.message, e.status === 401 || e.status === 403 || e.status === 404 ? 400 : 502); }
    }
    if (method === "POST" && p === "/api/providers/models") {
      // 有帶 key＝設定精靈驗證新金鑰；沒帶＝用已解鎖的金鑰查詢。
      const key = typeof input.key === "string" && input.key.trim() ? input.key.trim() : providers.credentials("claude").key;
      if (!key) throw new WorkspaceError("請先解鎖或貼上金鑰。", 400);
      if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) throw new WorkspaceError("這看起來不是 Anthropic API 金鑰：應以 sk-ant- 開頭，請整串複製貼上。", 400);
      try { return reply(200, { models: await listClaudeModels(key) }); }
      catch (e) { throw new WorkspaceError(e.status === 401 ? "金鑰無效：Anthropic 不接受這把金鑰，請確認整串都有複製到。" : e.message, 400); }
    }
    let m;
    if (method === "POST" && (m = p.match(/^\/api\/providers\/([^/]+)\/test$/))) {
      const result = await testProviderConnection(providers, decodeURIComponent(m[1]), { timeoutMs: 20000 });
      return reply(result.statusCode, { test: result.test });
    }
    if (method === "POST" && p === "/api/tool") return reply(200, await callWorkspaceTool(db, OWNER, input.name, input.arguments || {}));
    if (method === "GET" && p === "/api/jobs") return reply(200, { current: jobs.current() });
    if (method === "POST" && p === "/api/jobs") resetLive();
    if (method === "POST" && /\/resume$/.test(p)) resetLive();
    if (method === "POST" && p === "/api/jobs") return reply(202, { job: await jobs.create(input.taskId) });
    if (method === "POST" && (m = p.match(/^\/api\/jobs\/([^/]+)\/cancel$/))) return reply(200, { job: await jobs.cancel(decodeURIComponent(m[1])) });
    if (method === "POST" && (m = p.match(/^\/api\/jobs\/([^/]+)\/resume$/))) return reply(202, { job: await jobs.resume(decodeURIComponent(m[1])) });
    return reply(404, { error: "找不到此功能。" });
  } catch (err) {
    const status = err instanceof WorkspaceError ? err.status : 503;
    if (status === 503) console.error("browser_api_error", err);
    return reply(status, { error: status === 503 ? `處理失敗：${err?.message || "未知錯誤"}；資料已保留。` : err.message, status });
  }
}
