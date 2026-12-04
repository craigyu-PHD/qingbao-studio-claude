import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as netServer } from "node:net";
import { request as httpRequest } from "node:http";
import { createLocalServer, localDataRoot } from "../server/index.mjs";
import { compactTaskPrompt } from "../server/jobs.mjs";
import { ProviderError, generate } from "../server/providers.mjs";
import { callWorkspaceTool, readWorkspace, newWorkspace } from "../server/workspace.mjs";
import { briefSignature, topicSignature, planSignature } from "../src/lib/workflow-state.mjs";
import { makeSource } from "../src/lib/core.mjs";
import { buildCollaborationPrompt } from "../src/lib/collaboration.mjs";

async function freePort() { const s = netServer(); await new Promise(r => s.listen(0, "127.0.0.1", r)); const port = s.address().port; await new Promise(r => s.close(r)); return port; }
async function fixture(generateImpl) {
  const dir = mkdtempSync(join(tmpdir(), "qingbao-api-"));
  const port = await freePort();
  const local = await createLocalServer({ port, dbPath: join(dir, "data.sqlite"), keyPath: join(dir, "providers.json"), generateImpl, environment: {} });
  const server = local.app.listen(port, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  const base = `http://127.0.0.1:${port}`;
  const health = await (await fetch(base + "/api/health")).json();
  const request = async (path, method = "GET", body, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(method === "GET" ? {} : { "content-type": "application/json", "x-csrf-token": health.csrfToken }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, data: await res.json() };
  };
  return { ...local, dir, port, request, async stop() { await new Promise(r => server.close(r)); await local.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function prepare(f, action = "discuss") {
  const w = await readWorkspace(f.db, "standalone-owner");
  const out = await callWorkspaceTool(f.db, "standalone-owner", "qingbao_prepare_task", { expectedRevision: w.revision, documentId: w.library.activeId, action, feedback: "請說明目前稿件狀態" });
  return out.structuredContent.pendingTask.id;
}
async function settle(f, predicate, timeout = 2000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { const job = (await f.request("/api/jobs")).data.current; if (predicate(job)) return job; await new Promise(r => setTimeout(r, 10)); }
  throw Error("job timeout");
}

test("API only accepts local same-origin writes and never returns keys", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request("/api/providers", "PUT", { keys: { gemini: "private-key" }, freeTierConfirmed: true }, { origin: "https://other.example" })).status, 403);
    assert.equal((await f.request("/api/providers", "PUT", { keys: { gemini: "private-key" }, freeTierConfirmed: true }, { "x-csrf-token": "wrong" })).status, 403);
    assert.equal((await f.request("/api/providers", "PUT", { keys: { gemini: "private-key" } })).status, 400);
    assert.equal((await f.request("/api/providers", "PUT", { keys: { gemini: "private-key" }, freeTierConfirmed: true })).status, 200);
    assert.equal(statSync(join(f.dir, "providers.json")).mode & 0o777, 0o600);
    const list = await f.request("/api/providers");
    assert.equal(list.data.providers.find(x => x.id === "gemini").configured, true);
    assert.equal(JSON.stringify(list.data).includes("private-key"), false);
    assert.equal((await new Promise(resolve => { const req = httpRequest({ hostname: "127.0.0.1", port: f.port, path: "/api/health", headers: { host: "attacker.example" } }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); }); req.end(); })), 403);
    const original = await readWorkspace(f.db, "standalone-owner");
    await callWorkspaceTool(f.db, "standalone-owner", "qingbao_set_brief", { expectedRevision: original.revision, request: "私人草稿需求" });
    const other = await readWorkspace(f.db, "another-owner");
    assert.equal(other.library.documents[0].collaboration.request, "");
  } finally { await f.stop(); }
});

test("429 switches from Gemini to Groq for discussion", async () => {
  const calls = [];
  const f = await fixture(async provider => { calls.push(provider); if (provider === "gemini") throw new ProviderError("rate", 429, 60000); return { text: JSON.stringify({ kind: "message", text: "已讀取稿件。" }), sources: [], searched: false, model: "mock-groq" }; });
  try {
    await f.request("/api/providers", "PUT", { keys: { gemini: "g", groq: "q" }, freeTierConfirmed: true });
    const taskId = await prepare(f);
    assert.equal((await f.request("/api/jobs", "POST", { taskId })).status, 202);
    const job = await settle(f, x => x?.status === "complete");
    assert.deepEqual(calls, ["gemini", "groq"]);
    assert.equal(job.provider, "groq");
    assert.equal(JSON.stringify(job).includes("private"), false);
  } finally { await f.stop(); }
});

test("all free providers exhausted pauses, restart keeps checkpoint, resume completes", async () => {
  let available = false;
  const f = await fixture(async provider => { if (!available) throw new ProviderError("rate", 429, 1000); return { text: JSON.stringify({ kind: "message", text: "續跑完成。" }), sources: [], searched: false, model: provider }; });
  try {
    await f.request("/api/providers", "PUT", { keys: { gemini: "g", groq: "q" }, freeTierConfirmed: true });
    const taskId = await prepare(f);
    await f.request("/api/jobs", "POST", { taskId });
    const paused = await settle(f, x => x?.status === "paused");
    assert.ok(paused.nextAttemptAt);
    assert.equal((await readWorkspace(f.db, "standalone-owner")).pending.id, taskId);
    available = true;
    const restarted = new (f.jobs.constructor)(f.db, f.providers, { generateImpl: async provider => ({ text: JSON.stringify({ kind: "message", text: "續跑完成。" }), sources: [], searched: false, model: provider }) });
    const stored = restarted.read(paused.id); stored.cooldowns = {}; restarted.save(stored);
    await restarted.resume(paused.id);
    const until = Date.now() + 2000;
    while (Date.now() < until && restarted.read(paused.id).status !== "complete") await new Promise(r => setTimeout(r, 10));
    assert.equal(restarted.read(paused.id).status, "complete");
  } finally { await f.stop(); }
});

test("empty Groq content with length finish reason immediately relays to another available configured slot", async () => {
  const calls = [];
  const f = await fixture((id, key, prompt, options) => generate(id, key, prompt, { ...options, fetchImpl: async (_url, request) => {
    calls.push(id);
    const body = JSON.parse(request.body);
    if (id === "groq") {
      assert.deepEqual(body.response_format, { type: "json_object" });
      assert.equal(body.reasoning_effort, "low");
      assert.equal(body.include_reasoning, false);
      return new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: null, reasoning: "synthetic-private-reasoning" } }] }));
    }
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"message","text":"已使用另一個文字槽。"}' } }] }));
  } }));
  try {
    await f.request("/api/providers", "PUT", { keys: { groq: "q", openrouter: "r" }, freeTierConfirmed: true });
    const taskId = await prepare(f);
    await f.request("/api/jobs", "POST", { taskId });
    const job = await settle(f, x => x?.status === "complete");
    assert.deepEqual(calls, ["groq", "openrouter"]);
    assert.equal(job.provider, "openrouter");
    assert.equal((await readWorkspace(f.db, "standalone-owner")).pending, null);
    assert.equal(JSON.stringify(f.jobs.read(job.id)).includes("synthetic-private-reasoning"), false);
  } finally { await f.stop(); }
});

test("JSON syntax without message text pauses and preserves the pending task and manuscript", async () => {
  let calls = 0;
  const f = await fixture((id, key, prompt, options) => generate(id, key, prompt, { ...options, fetchImpl: async () => {
    calls++;
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"message"}', reasoning: "synthetic-private-reasoning" } }] }));
  } }));
  try {
    await f.request("/api/providers", "PUT", { keys: { groq: "q" }, freeTierConfirmed: true });
    const before = await readWorkspace(f.db, "standalone-owner");
    const taskId = await prepare(f);
    await f.request("/api/jobs", "POST", { taskId });
    const job = await settle(f, x => x?.status === "paused");
    assert.match(job.error, /text/);
    assert.equal(calls, 1);
    const after = await readWorkspace(f.db, "standalone-owner");
    assert.equal(after.pending.id, taskId);
    assert.equal(after.library.documents[0].body, before.library.documents[0].body);
    assert.equal(JSON.stringify(job).includes("synthetic-private-reasoning"), false);
  } finally { await f.stop(); }
});

test("cancel aborts in-flight request and rejects late result", async () => {
  let release;
  const f = await fixture(async () => new Promise(r => { release = r; }));
  try {
    await f.request("/api/providers", "PUT", { keys: { gemini: "g" }, freeTierConfirmed: true });
    const taskId = await prepare(f);
    await f.request("/api/jobs", "POST", { taskId });
    await settle(f, x => x?.status === "running" && !!release);
    const id = (await f.request("/api/jobs")).data.current.id;
    assert.equal((await f.request(`/api/jobs/${id}/cancel`, "POST", {})).data.job.status, "cancelled");
    release({ text: JSON.stringify({ kind: "message", text: "遲到結果" }), sources: [], searched: false, model: "mock" });
    await new Promise(r => setTimeout(r, 30));
    assert.equal((await readWorkspace(f.db, "standalone-owner")).pending, null);
    assert.equal((await f.request("/api/jobs")).data.current.status, "cancelled");
  } finally { await f.stop(); }
});

test("missing research key pauses clearly and preserves pending task", async () => {
  const f = await fixture();
  try {
    const w = await readWorkspace(f.db, "standalone-owner");
    await callWorkspaceTool(f.db, "standalone-owner", "qingbao_set_brief", { expectedRevision: w.revision, request: "請查近期公開資料" });
    const next = await readWorkspace(f.db, "standalone-owner");
    const task = await callWorkspaceTool(f.db, "standalone-owner", "qingbao_prepare_task", { expectedRevision: next.revision, documentId: next.library.activeId, action: "research", feedback: "請查近期公開資料" });
    await f.request("/api/jobs", "POST", { taskId: task.structuredContent.pendingTask.id });
    const job = await settle(f, x => x?.status === "paused");
    assert.match(job.error, /Claude API 金鑰/);
    assert.ok((await readWorkspace(f.db, "standalone-owner")).pending);
  } finally { await f.stop(); }
});

test("Gemini text generation uses the current model without claiming grounding and respects Retry-After", async () => {
  let body, requestedUrl;
  const mockFetch = async (url, options) => {
    requestedUrl = url; body = JSON.parse(options.body);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"kind":"message","text":"ok"}' }] }, groundingMetadata: { webSearchQueries: ["untrusted legacy metadata"], groundingChunks: [{ web: { title: "unverified", uri: "https://example.org/source" } }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const out = await generate("gemini", "fake", "prompt", { fetchImpl: mockFetch });
  assert.match(requestedUrl, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(body.tools, undefined);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.equal(out.text, '{"kind":"message","text":"ok"}');
  assert.equal(out.searched, false);
  assert.deepEqual(out.sources, []);
  assert.deepEqual(out.queries, []);
  await assert.rejects(() => generate("gemini", "fake", "prompt", { search: true, fetchImpl: mockFetch }), e => e.status === 400);
  await assert.rejects(() => generate("groq", "fake", "prompt", { fetchImpl: async () => new Response("{}", { status: 429, headers: { "retry-after": "2" } }) }), e => e.status === 429 && e.retryAfter === 2000);
});

test("four draft sections checkpoint and restart without repeating completed sections", async () => {
  let calls = 0;
  let blocked = true;
  const generateDraft = async () => {
    calls++;
    if (blocked && calls === 3) throw new ProviderError("rate", 429, 1000);
    return { text: JSON.stringify({ title: "現勢 分析", paragraphs: [`第${calls}節第一自然段${"核對原文保存證據".repeat(50)}`.slice(0,275), `第${calls}節第二自然段${"論證保留分析界線".repeat(50)}`.slice(0,275)] }), sources: [], searched: false, model: "mock-groq" };
  };
  const f = await fixture(generateDraft);
  try {
    await f.request("/api/providers", "PUT", { keys: { groq: "q" }, freeTierConfirmed: true, enabled: { groq20b: false, groqqwen: false } });
    const w = await readWorkspace(f.db, "standalone-owner");
    let d = { ...w.library.documents[0], collaboration: { ...w.library.documents[0].collaboration, request: "依證據撰稿" } };
    d.collaboration.briefApproved = briefSignature(d);
    d = { ...d, topic: "測試主題", conflict: "測試問題", sources: [{ ...makeSource(), title: "測試來源", publisher: "來源機構", url: "https://example.org/source", date: "2026-01-01", excerpt: "只供測試使用的原始資料", status: "pending" }] };
    d.collaboration.topicApproved = topicSignature(d);
    d = { ...d, thesis: "測試命題", sectionHeadings: ["第一", "第二", "第三", "第四"], outline: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, topology: "A", note: `第${i + 1}段依據來源` })) };
    d.collaboration.outlineApproved = planSignature(d);
    await callWorkspaceTool(f.db, "standalone-owner", "qingbao_save_workspace", { expectedRevision: w.revision, library: { ...w.library, documents: [d] } });
    const updated = await readWorkspace(f.db, "standalone-owner");
    const task = await callWorkspaceTool(f.db, "standalone-owner", "qingbao_prepare_task", { expectedRevision: updated.revision, documentId: d.id, action: "draft", feedback: "按核准大綱撰寫" });
    await f.request("/api/jobs", "POST", { taskId: task.structuredContent.pendingTask.id });
    const paused = await settle(f, x => x?.status === "paused");
    assert.equal(paused.checkpoint.sectionsCompleted, 2);
    assert.equal((await readWorkspace(f.db, "standalone-owner")).library.documents[0].body, "");
    blocked = false;
    const restarted = new (f.jobs.constructor)(f.db, f.providers, { generateImpl: generateDraft });
    const stored = restarted.read(paused.id); stored.cooldowns = {}; restarted.save(stored);
    await restarted.resume(paused.id);
    const until = Date.now() + 2000;
    while (Date.now() < until && restarted.read(paused.id).status !== "complete") await new Promise(r => setTimeout(r, 10));
    assert.equal(restarted.read(paused.id).status, "complete");
    assert.equal(calls, 5);
    const final = (await readWorkspace(f.db, "standalone-owner")).library.documents[0];
    assert.equal(final.body.split("\n\n").length, 8);
    assert.deepEqual(final.sectionHeadings, ["第一", "第二", "第三", "第四"]);
  } finally { await f.stop(); }
});

test("research rejects URLs absent from actual grounding metadata", async () => {
  const f = await fixture(async () => ({
    text: JSON.stringify({
      kind: "research", summary: "模擬來源查核", recommendation: { index: 0, reason: "來源較多" },
      topics: Array.from({ length: 5 }, (_, i) => ({ title: `題${i}`, event: "事件", eventDate: "2026-01-01", angle: "問題", reason: "可討論", sourceUrls: ["https://invented.example/a", "https://invented.example/b"], duplicate: { risk: "pending", query: "實際查詢", checkedAt: "2026-01-01", urls: "", note: "尚未完成查重" } })),
      sources: [{ title: "虛構", publisher: "不明", url: "https://invented.example/a", date: "2026-01-01", tier: "4", excerpt: "未讀全文" }],
    }),
    sources: [{ title: "真實搜尋回應", url: "https://example.org/real" }], queries: ["實際查詢"], searched: true, model: "mock-gemini",
  }));
  try {
    await f.request("/api/providers", "PUT", { keys: { gemini: "g" }, freeTierConfirmed: true });
    const w = await readWorkspace(f.db, "standalone-owner");
    const task = await callWorkspaceTool(f.db, "standalone-owner", "qingbao_prepare_task", { expectedRevision: w.revision, documentId: w.library.activeId, action: "research", feedback: "請找近期五題" });
    await f.request("/api/jobs", "POST", { taskId: task.structuredContent.pendingTask.id });
    await settle(f, x => x?.status === "complete");
    const saved = await readWorkspace(f.db, "standalone-owner");
    assert.equal(saved.library.documents[0].collaboration.researchResult, "");
    assert.match(saved.clarification.summary, /公開搜尋/);
  } finally { await f.stop(); }
});

test("401 key correction permits immediate resume without clearing 429 policy", async () => {
  let keySeen;
  const f = await fixture(async (_provider, key) => { keySeen = key; if (key === "old") throw new ProviderError("unauthorized", 401); return { text: JSON.stringify({ kind: "message", text: "金鑰修正後完成。" }), sources: [], searched: false, model: "mock" }; });
  try {
    await f.request("/api/providers", "PUT", { keys: { gemini: "old" }, freeTierConfirmed: true });
    const taskId = await prepare(f);
    await f.request("/api/jobs", "POST", { taskId });
    const paused = await settle(f, x => x?.status === "paused");
    assert.match(paused.error, /金鑰無效/);
    await f.request("/api/providers", "PUT", { keys: { gemini: "new" }, freeTierConfirmed: true });
    await f.request(`/api/jobs/${paused.id}/resume`, "POST", {});
    const complete = await settle(f, x => x?.status === "complete");
    assert.equal(complete.status, "complete");
    assert.equal(keySeen, "new");
  } finally { await f.stop(); }
});

test("default private storage is outside Drive; compact prompts preserve materials and reject oversize Groq input", async () => {
  assert.equal(localDataRoot.includes("CloudStorage"), false);
  assert.match(localDataRoot, /Library\/Application Support\/QingbaoStudio$/);
  const w = newWorkspace();
  // A representative author-approved draft with two 500-character excerpts and eight 100-character notes.
  let d = { ...w.library.documents[0], collaboration: { ...w.library.documents[0].collaboration, request: "近期分析" } };
  d.collaboration.briefApproved = briefSignature(d);
  d = { ...d, topic: "研究事件", conflict: "分析問題", sources: [0, 1].map(i => ({ ...makeSource(), title: `來源${i}`, publisher: "機構", url: `https://example.org/${i}`, date: "2026-01-01", excerpt: "證".repeat(500) })) };
  d.collaboration.topicApproved = topicSignature(d);
  d = { ...d, thesis: "論證命題", sectionHeadings: ["背景", "機制", "檢驗", "結論"], outline: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, topology: "A", note: "段落規劃".repeat(25) })) };
  d.collaboration.outlineApproved = planSignature(d);
  const compact = compactTaskPrompt({ prompt: buildCollaborationPrompt(d, "draft", "") }, "draft", "只寫本段兩個自然段");
  assert.ok(Buffer.byteLength(compact) < 12000);
  assert.ok(compact.includes("證".repeat(500)));
  assert.ok(compact.includes("https://example.org/0"));
  assert.ok(compact.includes("https://example.org/1"));
  let calls = 0;
  const f = await fixture(async () => { calls++; throw Error("不應呼叫供應商"); });
  try {
    await f.request("/api/providers", "PUT", { keys: { groq: "q" }, freeTierConfirmed: true });
    const job = { id: "oversize", taskId: "oversize", action: "draft", status: "running", stage: "writing", sections: [], cooldowns: {}, errors: {}, seq: 0 };
    f.jobs.save(job);
    assert.equal(await f.jobs.model(job, "字".repeat(5000), false, new AbortController().signal), null);
    assert.equal(calls, 0);
    assert.match(f.jobs.read(job.id).error, /Groq/);
  } finally { await f.stop(); }
});

async function draftTaskFixture(generateImpl) {
  const f = await fixture(generateImpl);

  const w = await readWorkspace(f.db, "standalone-owner");
  let d = { ...w.library.documents[0], collaboration: { ...w.library.documents[0].collaboration, request: "依證據撰稿" } };
  d.collaboration.briefApproved = briefSignature(d);
  d = { ...d, topic: "測試主題", conflict: "測試問題", sources: [{ ...makeSource(), title: "測試來源", publisher: "來源機構", url: "https://example.org/source", date: "2026-01-01", excerpt: "只供測試使用的原始資料", status: "pending" }] };
  d.collaboration.topicApproved = topicSignature(d);
  d = { ...d, thesis: "測試命題", sectionHeadings: ["第一", "第二", "第三", "第四"], outline: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, topology: "A", note: `第${i + 1}段依據來源` })) };
  d.collaboration.outlineApproved = planSignature(d);
  await callWorkspaceTool(f.db, "standalone-owner", "qingbao_save_workspace", { expectedRevision: w.revision, library: { ...w.library, documents: [d] } });
  const updated = await readWorkspace(f.db, "standalone-owner");
  const task = await callWorkspaceTool(f.db, "standalone-owner", "qingbao_prepare_task", { expectedRevision: updated.revision, documentId: d.id, action: "draft", feedback: "按核准大綱撰寫" });
  return { f, taskId: task.structuredContent.pendingTask.id };
}
// 只有 Claude 一個槽的供應商替身（網站版的實際情況）。
const claudeOnly = { orderedIds: () => ["claude"], eligible: id => id === "claude", get: () => "test-key", credentials: () => ({ key: "test-key", model: "claude-sonnet-5-5" }) };
const sectionText = (n, tag) => `${tag}${n}${"核對原文保存證據".repeat(50)}`.slice(0, 275);

test("寫作螺旋：四大段後自動作者指紋潤飾與初檢，合格潤飾稿才取代原稿", async () => {
  let calls = 0, polishPromptSeen = "";
  const gen = async (_id, _key, prompt) => {
    calls++;
    if (String(prompt).includes("作者指紋潤飾與初步檢核")) {
      polishPromptSeen = String(prompt);
      return { text: JSON.stringify({ title: "現勢 分析", paragraphs: Array.from({ length: 8 }, (_, i) => sectionText(i, "潤飾後")), review: { fixed: ["刪除罐頭導引詞"], remaining: [] } }), sources: [], queries: [], searched: false, model: "mock" };
    }
    return { text: JSON.stringify({ title: "現勢 分析", paragraphs: [sectionText(calls, "值得注意的是"), sectionText(calls, "原稿")] }), sources: [], queries: [], searched: false, model: "mock" };
  };
  const { f, taskId } = await draftTaskFixture(gen);
  try {
    const runner = new (f.jobs.constructor)(f.db, claudeOnly, { generateImpl: gen, polishDraft: true });
    const job = await runner.create(taskId);
    const until = Date.now() + 3000;
    while (Date.now() < until && runner.read(job.id).status !== "complete") await new Promise(r => setTimeout(r, 10));
    const j = runner.read(job.id);
    assert.equal(j.status, "complete", JSON.stringify({ error: j.error, errors: j.errors, calls }));
    assert.equal(calls, 5);
    assert.match(polishPromptSeen, /罐頭導引詞/); // 本機掃描到的 AI 用語會交給潤飾回合清除
    const body = (await readWorkspace(f.db, "standalone-owner")).library.documents[0].body;
    assert.equal(body.split("\n\n").length, 8);
    assert.ok(body.split("\n\n").every(p => p.startsWith("潤飾後")));
  } finally { await f.stop(); }
});

test("寫作螺旋：潤飾稿段數不符時丟棄，保留四大段原稿", async () => {
  let calls = 0;
  const gen = async (_id, _key, prompt) => {
    calls++;
    if (String(prompt).includes("作者指紋潤飾與初步檢核")) return { text: JSON.stringify({ title: "x", paragraphs: ["只有一段"] }), sources: [], queries: [], searched: false, model: "mock" };
    return { text: JSON.stringify({ title: "現勢 分析", paragraphs: [sectionText(calls, "原稿甲"), sectionText(calls, "原稿乙")] }), sources: [], queries: [], searched: false, model: "mock" };
  };
  const { f, taskId } = await draftTaskFixture(gen);
  try {
    const runner = new (f.jobs.constructor)(f.db, claudeOnly, { generateImpl: gen, polishDraft: true });
    const job = await runner.create(taskId);
    const until = Date.now() + 3000;
    while (Date.now() < until && runner.read(job.id).status !== "complete") await new Promise(r => setTimeout(r, 10));
    const j = runner.read(job.id);
    assert.equal(j.status, "complete", JSON.stringify({ error: j.error, errors: j.errors, calls }));
    const body = (await readWorkspace(f.db, "standalone-owner")).library.documents[0].body;
    assert.ok(body.split("\n\n").every(p => p.startsWith("原稿")));
  } finally { await f.stop(); }
});
