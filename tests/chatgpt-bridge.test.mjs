import test from "node:test";
import assert from "node:assert/strict";
import {
  createChatTask,
  previewChatResult,
  prepareChatPatch,
  registerChatTools,
} from "../src/lib/chatgpt-bridge.mjs";
import { makeDoc } from "../src/lib/core.mjs";
import { emptyWorkflow, briefSignature } from "../src/lib/workflow-state.mjs";
const fresh = () => {
  const d = { ...makeDoc(), collaboration: emptyWorkflow() };
  d.collaboration.request = "合成測試，驗證資料流程，不是真實新聞";
  d.collaboration.briefApproved = briefSignature(d);
  return d;
};
const result = {
  kind: "research",
  summary: "合成測試，未實際搜尋。",
  topics: [
    {
      title: "測試",
      event: "合成事件",
      eventDate: "2026-01-01",
      angle: "測試",
      reason: "測試",
      sourceUrls: ["https://example.com/"],
      duplicate: {
        risk: "pending",
        query: "",
        checkedAt: "",
        urls: "",
        note: "未查重",
        alternatives: "",
      },
    },
  ],
  sources: [],
};
const raw = (task) =>
  JSON.stringify({
    taskId: task.id,
    result,
    searchEvidence: {
      queries: ["合成測試搜尋詞"],
      urls: ["https://example.com/"],
      note: "僅驗證程式",
    },
  });
test("研究可從明確需求直接啟動，空白需求與未核准大綱仍阻擋", () => {
  const d = fresh();
  d.collaboration.briefApproved = "";
  assert.equal(createChatTask(d, "research").action, "research");
  d.collaboration.request = "";
  assert.throws(() => createChatTask(d, "research"));
  assert.throws(() => createChatTask(fresh(), "draft"));
});
test("預覽不修改稿件，任務錯配與舊稿回填遭拒", () => {
  const d = fresh(),
    task = createChatTask(d, "research"),
    before = JSON.stringify(d);
  previewChatResult(raw(task), task, d);
  assert.equal(JSON.stringify(d), before);
  assert.throws(
    () => previewChatResult(raw({ ...task, id: "wrong" }), task, d),
    /識別碼/,
  );
  assert.throws(
    () => previewChatResult(raw(task), task, { ...d, title: "已修改" }),
    /稿件已改變/,
  );
  assert.throws(() => previewChatResult("{", task, d), /完整 JSON/);
});
test("搜尋紀錄須使用者確認且具搜尋詞及來源，不能由結果自動核准", () => {
  const d = fresh(),
    task = createChatTask(d, "research"),
    p = previewChatResult(raw(task), task, d);
  const no = prepareChatPatch(p, task, d, false);
  assert.equal(no.collaboration.researchSearched, false);
  const yes = prepareChatPatch(p, task, d, true);
  assert.equal(yes.collaboration.researchSearched, true);
  assert.equal(yes.collaboration.finalAccepted, "");
  assert.equal(yes.collaboration.outlineApproved, "");
  const empty = { ...p, searchEvidence: { queries: [], urls: [], note: "" } };
  assert.equal(
    prepareChatPatch(empty, task, d, true).collaboration.researchSearched,
    false,
  );
});
test("網站工具只提供讀任務與提交預覽，沒有核准或直接套用入口", async () => {
  const tools = new Map();
  let staged = 0;
  const cleanup = registerChatTools(
    {
      registerTool: (t) => tools.set(t.name, t),
      unregisterTool: (n) => tools.delete(n),
    },
    {
      getTask: () => ({ id: "test" }),
      stageResult: () => {
        staged++;
        return { status: "preview" };
      },
    },
  );
  assert.equal(tools.size, 2);
  assert.equal(tools.get("qingbao_get_task").annotations.readOnlyHint, true);
  await tools.get("qingbao_stage_result").execute({ resultJson: "{}" });
  assert.equal(staged, 1);
  cleanup();
  assert.equal(tools.size, 0);
});
