import express from "express";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import dotenv from "dotenv";
import { localDatabase } from "../scripts/local-db.mjs";
import { providerStore } from "./provider-store.mjs";
import { fetchQualityOriginal } from "./quality-sources.mjs";
import { JobRunner } from "./jobs.mjs";
import { testProviderConnection } from "./provider-test.mjs";
import { exportToFolder } from "./export.mjs";
import { exportSignature } from "../src/lib/export-contract.mjs";
import { callWorkspaceTool, readWorkspace, WorkspaceError } from "./workspace.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
export const localDataRoot = join(homedir(), "Library", "Application Support", "QingbaoStudio");
const localEnvPath = join(localDataRoot, "config.env");
if (existsSync(localEnvPath)) {
  if ((statSync(localDataRoot).mode & 0o077) || (statSync(localEnvPath).mode & 0o077)) throw Error("本機 config.env 或上層目錄權限過寬；請設為 0600 / 0700。");
  dotenv.config({ path: localEnvPath, quiet: true });
}
const OWNER = "standalone-owner";
const allowedHost = (port, host) => host === `127.0.0.1:${port}` || host === `localhost:${port}`;
const equal = (a, b) => { const x = Buffer.from(a || ""), y = Buffer.from(b || ""); return x.length === y.length && timingSafeEqual(x, y); };

export async function createLocalServer({ port = 5191, dbPath = join(localDataRoot, "qingbao.sqlite"), keyPath = join(localDataRoot, "providers.json"), dev = false, fetchImpl, generateImpl, providerTestOptions = {}, environment = process.env } = {}) {
  const app = express();
  const db = localDatabase(dbPath);
  const providers = providerStore(keyPath, environment);
  const jobs = new JobRunner(db, providers, { fetchImpl, generateImpl, fetchOriginalImpl: fetchQualityOriginal });
  const csrfToken = randomBytes(32).toString("hex");
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "frame-ancestors 'none'" });
    const host = req.headers.host || "";
    if (!allowedHost(port, host)) return res.status(403).json({ error: "只接受本機網站請求。" });
    const origin = req.headers.origin;
    if (origin && origin !== `http://${host}`) return res.status(403).json({ error: "不允許跨網站請求。" });
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !equal(req.headers["x-csrf-token"], csrfToken)) return res.status(403).json({ error: "CSRF 驗證失敗，請重新載入網站。" });
    next();
  });
  app.use("/api", express.json({ limit: "2mb", strict: true }));
  app.get("/api/health", (_req, res) => res.json({ ok: true, version: "standalone-0.1.0", csrfToken }));
  app.get("/api/providers", (_req, res) => res.json(providers.public()));
  app.put("/api/providers", (req, res, next) => { try { res.json(providers.update(req.body?.keys, req.body?.freeTierConfirmed, {enabled:req.body?.enabled,accounts:req.body?.accounts,order:req.body?.order})); } catch (e) { next(new WorkspaceError(e.message, 400)); } });
  app.post("/api/providers/:id/test", async (req, res, next) => {
    const controller = new AbortController();
    const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    req.once("aborted", disconnected); res.once("close", disconnected);
    try {
      if (req.headers["x-qingbao-identity"] !== undefined && req.headers["x-qingbao-identity"] !== OWNER) throw new WorkspaceError("登入身分不符，請重新載入網站。", 401);
      const result = await testProviderConnection(providers, req.params.id, { fetchImpl, generateImpl, ...providerTestOptions, signal: controller.signal });
      res.status(result.statusCode).json({ test: result.test });
    } catch (error) { next(error); }
    finally { req.removeListener("aborted", disconnected); res.removeListener("close", disconnected); }
  });
  app.post("/api/tool", async (req, res, next) => { try { res.json(await callWorkspaceTool(db, OWNER, req.body?.name, req.body?.arguments || {})); } catch (e) { next(e); } });
  app.post("/api/exports", async (req, res, next) => {
    try {
      const w = await readWorkspace(db, OWNER);
      const document = w.library.documents.find(d => d.id === req.body?.documentId);
      if (!document || req.body?.fingerprint !== exportSignature(document)) throw new WorkspaceError("稿件尚未同步，請等待儲存完成後再匯出。", 409);
      const result = await exportToFolder({document, format:req.body?.format, mode:req.body?.mode || "review", directory:req.body?.directory});
      res.json(result);
    } catch (e) { next(e instanceof WorkspaceError ? e : new WorkspaceError(e.message, 422)); }
  });
  app.get("/api/jobs", (_req, res) => res.json({ current: jobs.current() }));
  app.post("/api/jobs", async (req, res, next) => { try { res.status(202).json({ job: await jobs.create(req.body?.taskId) }); } catch (e) { next(e); } });
  app.post("/api/jobs/:id/cancel", async (req, res, next) => { try { res.json({ job: await jobs.cancel(req.params.id) }); } catch (e) { next(e); } });
  app.post("/api/jobs/:id/resume", async (req, res, next) => { try { res.status(202).json({ job: await jobs.resume(req.params.id) }); } catch (e) { next(e); } });
  app.use((err, _req, res, _next) => {
    const status = err instanceof WorkspaceError ? err.status : err.type === "entity.too.large" ? 413 : err instanceof SyntaxError ? 400 : 503;
    if (status === 503) console.error("local_api_error", err?.name, err?.message);
    res.status(status).json({ error: status === 503 ? "本機服務暫時無法處理，已保留資料。" : err.message, status });
  });
  let vite;
  if (dev) {
    const { createServer } = await import("vite");
    vite = await createServer({ root, server: { middlewareMode: true, hmr: { host: "127.0.0.1", port: port + 1 } }, appType: "spa" });
    app.use(vite.middlewares);
  } else if (existsSync(join(root, "dist"))) {
    app.use(express.static(join(root, "dist")));
    app.get("/{*path}", (_req, res) => res.sendFile(join(root, "dist", "index.html")));
  }
  return { app, db, jobs, providers, async close() { await vite?.close(); db.close(); } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dev = process.argv.includes("--dev");
  const server = await createLocalServer({ dev });
  server.app.listen(5191, "127.0.0.1", () => console.log("青報寫作室：http://127.0.0.1:5191"));
}
