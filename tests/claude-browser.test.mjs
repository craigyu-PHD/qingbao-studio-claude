import test from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS, DEFAULT_PROVIDER_IDS, providerCredentialId } from "../server/providers.mjs";
import { browserProviderStore, BROWSER_PROVIDER_IDS } from "../src/browser/provider-store.mjs";
import { browserDatabase } from "../src/browser/db.mjs";
import { readWorkspace, callWorkspaceTool } from "../server/workspace.mjs";

const memoryStorage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), dump: () => Object.fromEntries(m) }; };
const fakeKey = "sk-ant-api03-" + "x".repeat(40);

test("Claude 模型槽可取用但不混入舊版免費接力清單", () => {
  for (const id of BROWSER_PROVIDER_IDS) {
    assert.ok(Object.hasOwn(PROVIDERS, id));
    assert.equal(providerCredentialId(id), "claude");
    assert.match(PROVIDERS[id].model, /^claude-/);
    assert.ok(!Object.keys(PROVIDERS).includes(id));
    assert.ok(!DEFAULT_PROVIDER_IDS.includes(id));
  }
});

test("金鑰以 PIN 加密保存：localStorage 無明文，重新載入需 PIN 解鎖，錯誤 PIN 拒絕", async () => {
  const storage = memoryStorage();
  const store = browserProviderStore(storage);
  await assert.rejects(store.update({ claude: fakeKey }, false, { pin: "abc12345" }), /勾選確認/);
  await assert.rejects(store.update({ claude: "not-a-key" }, true, { pin: "abc12345" }), /sk-ant-/);
  await assert.rejects(store.update({ claude: fakeKey }, true, { pin: "123" }), /至少 6/);
  const pub = await store.update({ claude: fakeKey, claudesonnet: fakeKey }, true, { pin: "abc12345" });
  assert.ok(!JSON.stringify(pub).includes(fakeKey), "公開設定不得回傳金鑰");
  assert.ok(!JSON.stringify(storage.dump()).includes(fakeKey), "localStorage 不得有明文金鑰");
  assert.equal(store.credentials("claudesonnet").key, fakeKey);
  assert.ok(store.eligible("claude") && store.eligible("claudesonnet") && !store.eligible("claudehaiku"));
  const reloaded = browserProviderStore(storage);
  assert.equal(reloaded.public().locked, true);
  assert.equal(reloaded.credentials("claude").key, "");
  assert.ok(!reloaded.eligible("claude"));
  await assert.rejects(reloaded.unlock("wrong-pin"), /PIN 碼錯誤/);
  assert.equal((await reloaded.unlock("abc12345")).locked, false);
  assert.equal(reloaded.credentials("claude").key, fakeKey);
  reloaded.lock();
  assert.equal(reloaded.credentials("claude").key, "");
  await reloaded.update({ claude: "" }, true);
  assert.equal(reloaded.public().keySealed, false);
});

test("舊版明文金鑰載入時即被移除", () => {
  const storage = memoryStorage();
  storage.setItem("qingbao-claude-providers-v1", JSON.stringify({ claude: fakeKey, freeTierConfirmed: true }));
  const store = browserProviderStore(storage);
  assert.ok(!storage.getItem("qingbao-claude-providers-v1").includes(fakeKey));
  assert.equal(store.credentials("claude").key, "");
});

test("localStorage 儲存層支援工作台樂觀鎖寫入與重新載入", async () => {
  const storage = memoryStorage();
  const db = browserDatabase(storage);
  const w = await readWorkspace(db, "owner");
  assert.equal(w.revision, 0);
  const saved = await callWorkspaceTool(db, "owner", "qingbao_get_workspace", {});
  assert.ok(saved);
  const reloaded = browserDatabase(storage);
  await reloaded.prepare("INSERT INTO qingbao_workspaces (owner,revision,data,updated_at) VALUES (?,1,?,?) ON CONFLICT(owner) DO NOTHING").bind("x", "{}", "t").run();
  const stale = await reloaded.prepare("UPDATE qingbao_workspaces SET revision = revision + 1, data = ?, updated_at = ? WHERE owner = ? AND revision = ?").bind("{}", "t", "x", 5).run();
  assert.equal(stale.meta.changes, 0);
  const ok = await reloaded.prepare("UPDATE qingbao_workspaces SET revision = revision + 1, data = ?, updated_at = ? WHERE owner = ? AND revision = ?").bind("{\"a\":1}", "t", "x", 1).run();
  assert.equal(ok.meta.changes, 1);
  assert.equal(browserDatabase(storage).sqlite.prepare("SELECT data FROM qingbao_workspaces WHERE owner=?").get("x").data, "{\"a\":1}");
});

test("Claude 槽送出完整作者規範提示詞，而非小模型壓縮版", async () => {
  const { JobRunner } = await import("../server/jobs.mjs");
  const db = browserDatabase(memoryStorage());
  const store = browserProviderStore(memoryStorage());
  await store.update({ claude: fakeKey }, true, { pin: "abc12345" });
  let sent;
  const runner = new JobRunner(db, store, { publicSearchImpl: async () => { throw Error("unused"); }, generateImpl: async (id, key, input) => { sent = input; return { text: "{}", model: "m" }; } });
  const job = { id: "j", taskId: "t", status: "running", cooldowns: {}, errors: {}, seq: 0 };
  runner.read = () => ({ status: "running" }); runner.assertCurrent = () => {}; runner.save = () => {};
  await runner.model(job, { full: "FULL-PROMPT", compact: "COMPACT-PROMPT" }, false, new AbortController().signal);
  assert.equal(sent, "FULL-PROMPT");
});

test("儲存層只保留 5 筆任務，完成任務移除大型欄位", () => {
  const storage = memoryStorage();
  const db = browserDatabase(storage);
  const sql = "INSERT INTO local_jobs (id,task_id,status,data,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,data=excluded.data,updated_at=excluded.updated_at";
  for (let i = 0; i < 8; i++) db.sqlite.prepare(sql).run(`j${i}`, `t${i}`, "complete", JSON.stringify({ status: "complete", grounding: "x".repeat(1000) }), `2026-12-03T00:00:0${i}Z`);
  const saved = JSON.parse(storage.getItem("qingbao-claude-db-v1"));
  assert.equal(Object.keys(saved.jobs).length, 5);
  assert.ok(Object.values(saved.jobs).every(j => !JSON.parse(j.data).grounding));
});

test("模型與強度：依模型給可用強度，舊模型不送強度，工具版本自動降級", async () => {
  const { effortLevels, toolVersions } = await import("../server/claude.mjs");
  assert.deepEqual(effortLevels("claude-opus-5-5"), ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(effortLevels("claude-haiku-4-5"), []);
  assert.equal(toolVersions("claude-haiku-4-5").search, "web_search_20250305");
  assert.equal(toolVersions("claude-sonnet-5-5").fetch, "web_fetch_20260209");
  const store = browserProviderStore(memoryStorage());
  await store.update({ claude: fakeKey }, true, { pin: "abc12345", models: { claude: "claude-sonnet-5-5" }, effort: { claude: "xhigh" } });
  assert.deepEqual(store.credentials("claude"), { key: fakeKey, model: "claude-sonnet-5-5", effort: "xhigh" });
  await store.update({}, true, { models: { claude: "claude-haiku-4-5" } });
  assert.equal(store.credentials("claude").effort, "");
  await assert.rejects(store.update({}, true, { effort: { claude: "ultra" } }), /強度/);
});
