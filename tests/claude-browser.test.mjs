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

test("瀏覽器金鑰需確認後才生效，三槽共用一把金鑰，格式錯誤拒絕", () => {
  const storage = memoryStorage();
  const store = browserProviderStore(storage);
  assert.throws(() => store.update({ claude: fakeKey }, false), /勾選確認/);
  assert.throws(() => store.update({ claude: "not-a-key" }, true), /sk-ant-/);
  const pub = store.update({ claude: fakeKey }, true);
  assert.equal(store.credentials("claudesonnet").key, fakeKey);
  assert.ok(store.eligible("claude") && store.eligible("claudesonnet") && !store.eligible("claudehaiku"));
  assert.ok(!JSON.stringify(pub).includes(fakeKey), "公開設定不得回傳金鑰");
  assert.deepEqual(store.orderedIds(), ["claude", "claudesonnet", "claudehaiku"]);
  store.update({ claude: "" }, true);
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
