import test from "node:test";
import assert from "node:assert/strict";
import {
  initializeHost,
  callTool,
  workspaceOf,
  sendTaskMessage,
  getJobs,
  cancelJob,
  resumeJob,
  getProviders,
  saveProviders,
} from "../src/lib/host-bridge.mjs";

const reply = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

test("本機 bridge 先取得 CSRF，工具、任務與金鑰設定走同源 API", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (path, options = {}) => {
    calls.push({ path, ...options });
    if (path === "/api/health")
      return reply({ ok: true, csrfToken: "local-csrf" });
    if (path === "/api/tool")
      return reply({ _meta: { workspace: { revision: 2 } } });
    if (path === "/api/jobs" && options.method === "POST")
      return reply({ job: { id: "job-1", taskId: "task-1", status: "running" } }, 202);
    if (path === "/api/jobs")
      return reply({ current: { id: "job-1", taskId: "task-1", status: "paused" } });
    if (path === "/api/jobs/job-1/cancel")
      return reply({ job: { id: "job-1", status: "cancelled" } });
    if (path === "/api/jobs/job-1/resume")
      return reply({ job: { id: "job-1", status: "running" } }, 202);
    if (path === "/api/providers" && options.method === "PUT")
      return reply({ providers: [{ id: "gemini", configured: true }], freeTierConfirmed: true });
    if (path === "/api/providers")
      return reply({ providers: [{ id: "gemini", configured: false }], freeTierConfirmed: false });
    throw Error(`unexpected path: ${path}`);
  };
  try {
    assert.equal((await initializeHost()).csrfToken, "local-csrf");
    assert.equal(workspaceOf(await callTool("qingbao_get_workspace")).revision, 2);
    assert.equal((await sendTaskMessage({ id: "task-1" })).job.taskId, "task-1");
    assert.equal((await getJobs()).current.status, "paused");
    assert.equal((await cancelJob("job-1")).job.status, "cancelled");
    assert.equal((await resumeJob("job-1")).job.status, "running");
    assert.equal((await getProviders()).providers[0].configured, false);
    assert.equal((await saveProviders({ gemini: "example" }, true)).freeTierConfirmed, true);
    assert.equal(calls.filter((c) => c.path === "/api/health").length, 1);
    for (const c of calls.filter((c) => c.method && c.method !== "GET"))
      assert.equal(c.headers["x-csrf-token"], "local-csrf");
    assert.deepEqual(JSON.parse(calls.find((c) => c.path === "/api/jobs" && c.method === "POST").body), { taskId: "task-1" });
    assert.deepEqual(JSON.parse(calls.find((c) => c.path === "/api/providers" && c.method === "PUT").body), {
      keys: { gemini: "example" },
      freeTierConfirmed: true,
    });
  } finally {
    globalThis.fetch = original;
  }
});

test("後端明確拒絕與連線未確認保留不同錯誤類型", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => reply({ error: "找不到目前待執行任務。" }, 409);
    await assert.rejects(sendTaskMessage({ id: "missing" }), (error) =>
      error.code === "LOCAL_REJECTED" && error.status === 409);
    globalThis.fetch = async () => { throw Error("network down"); };
    await assert.rejects(sendTaskMessage({ id: "task-1" }), (error) =>
      error.code === "LOCAL_UNCONFIRMED");
  } finally {
    globalThis.fetch = original;
  }
});

test("本機重啟的明確CSRF403刷新health並重試相同寫入一次，成功只通知一次", async () => {
  const original = globalThis.fetch;
  const bridge = await import('../src/lib/host-bridge.mjs?csrf-restart');
  const calls = []; let serverToken = 'old-token', applied = 0, notified = 0;
  const request = { expectedRevision: 4, library: { activeId: 'draft', documents: [{ id: 'draft', body: '保留使用者正在編輯的原稿。' }] } };
  const before = structuredClone(request);
  const unsubscribe = bridge.onToolResult(() => { notified++; });
  globalThis.fetch = async (path, options = {}) => {
    calls.push({ path, ...options });
    if (path === '/api/health') return reply({ ok: true, csrfToken: serverToken });
    if (options.headers['x-csrf-token'] !== serverToken) return reply({ error: 'CSRF 驗證失敗。' }, 403);
    applied++;
    return reply({ _meta: { workspace: { revision: 5 } } });
  };
  try {
    await bridge.initializeHost(); serverToken = 'after-restart';
    assert.equal(bridge.workspaceOf(await bridge.callTool('qingbao_save_workspace', request)).revision, 5);
    const writes = calls.filter(c => c.path === '/api/tool');
    assert.equal(writes.length, 2); assert.equal(calls.filter(c => c.path === '/api/health').length, 2);
    assert.deepEqual(writes.map(c => c.headers['x-csrf-token']), ['old-token', 'after-restart']);
    assert.equal(writes[0].body, writes[1].body); assert.ok(writes.every(c => c.method === 'POST'));
    assert.deepEqual(request, before); assert.equal(applied, 1); assert.equal(notified, 1);
  } finally { unsubscribe(); globalThis.fetch = original; }
});

test("其他403不得刷新後重試，保留拒絕類型及使用者資料", async () => {
  const original = globalThis.fetch;
  const bridge = await import('../src/lib/host-bridge.mjs?forbidden-origin');
  let healthReads = 0, writes = 0;
  globalThis.fetch = async path => {
    if (path === '/api/health') { healthReads++; return reply({ ok: true, csrfToken: 'token' }); }
    writes++; return reply({ error: '不接受跨來源請求。' }, 403);
  };
  const args = { expectedRevision: 3, library: { documents: [{ body: '拒絕後仍保留原稿。' }] } };
  const before = structuredClone(args);
  try {
    await assert.rejects(bridge.callTool('qingbao_save_workspace', args), error => error.code === 'LOCAL_REJECTED' && error.status === 403 && /跨來源/.test(error.message));
    assert.equal(healthReads, 1); assert.equal(writes, 1); assert.deepEqual(args, before);
  } finally { globalThis.fetch = original; }
});

test("CSRF刷新後再次403只重試一次，PUT內容與原稿保留且錯誤仍回報", async () => {
  const original = globalThis.fetch;
  const bridge = await import('../src/lib/host-bridge.mjs?csrf-retry-limit');
  const calls = [];
  globalThis.fetch = async (path, options = {}) => {
    calls.push({ path, ...options });
    return path === '/api/health' ? reply({ ok: true, csrfToken: `fresh-${calls.length}` }) : reply({ error: 'CSRF 驗證失敗。' }, 403);
  };
  const keys = { gemini: 'synthetic-test-key' }, before = structuredClone(keys);
  try {
    await assert.rejects(bridge.saveProviders(keys, true), error => error.code === 'LOCAL_REJECTED' && error.status === 403 && /CSRF/.test(error.message));
    const writes = calls.filter(c => c.path === '/api/providers');
    assert.equal(writes.length, 2); assert.ok(writes.every(c => c.method === 'PUT'));
    assert.equal(calls.filter(c => c.path === '/api/health').length, 2);
    assert.equal(writes[0].body, writes[1].body); assert.deepEqual(keys, before);
  } finally { globalThis.fetch = original; }
});

test("CSRF拒絕後health無法連線不再寫入，明確告知青報服務並保留輸入", async () => {
  const original = globalThis.fetch;
  const bridge = await import('../src/lib/host-bridge.mjs?csrf-refresh-offline');
  let healthReads = 0, writes = 0;
  globalThis.fetch = async path => {
    if (path === '/api/health') {
      if (++healthReads === 1) return reply({ ok: true, csrfToken: 'old-token' });
      throw Error('network down');
    }
    writes++; return reply({ error: 'CSRF 驗證失敗。' }, 403);
  };
  const task = { id: 'preserved-task' };
  try {
    await assert.rejects(bridge.sendTaskMessage(task), error => error.code === 'LOCAL_UNCONFIRMED' && /青報寫作室/.test(error.message));
    assert.equal(writes, 1); assert.equal(healthReads, 2); assert.deepEqual(task, { id: 'preserved-task' });
  } finally { globalThis.fetch = original; }
});
