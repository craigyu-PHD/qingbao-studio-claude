import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../scripts/local-db.mjs";
import { callWorkspaceTool } from "../server/workspace.mjs";
import { readActivity } from "../server/activity.mjs";
import { makeDoc } from "../src/lib/core.mjs";
import {
  authorInstructions,
  researchInstructions,
} from "../src/lib/collaboration.mjs";
import {
  isTopicRequest,
  preferredTopicCount,
  taskPresentation,
} from "../src/lib/interaction-sites.mjs";
import { researchFixture, citationFixture } from "./fixtures.mjs";
const call = (db, name, args = {}) => callWorkspaceTool(db, "v8", name, args);
const get = async (db) =>
  (await call(db, "qingbao_get_workspace"))._meta.workspace;
const result = {
  ...researchFixture,
  topics: Array.from({ length: 5 }, (_, i) => ({
    ...researchFixture.topics[0],
    title: `合成候選${i + 1}`,
  })),
  recommendation: { index: 2, reason: "合成推薦理由，僅測試結果契約。" },
};
const submit = (taskId, value) => ({
  taskId,
  resultJson: JSON.stringify(value),
  searched: true,
  citations: citationFixture,
});
async function prepare(
  db,
  action = "discuss",
  feedback = "幫我找一個主題",
  extra = {},
) {
  const w = await get(db);
  return call(db, "qingbao_prepare_task", {
    expectedRevision: w.revision,
    documentId: w.library.activeId,
    action,
    feedback,
    ...extra,
  });
}
test("自然找題預設五題，明確少量例外；已選候選與否定搜尋不誤判", () => {
  assert.equal(isTopicRequest("幫我找一個主題"), true);
  assert.equal(preferredTopicCount("幫我找一個主題"), 5);
  assert.equal(preferredTopicCount("只要兩個主題"), 2);
  assert.equal(isTopicRequest("我選第3個主題，請寫全文"), false);
  assert.equal(isTopicRequest("不要找主題，先改正文"), false);
});
test("本次自然指令取代舊驗收需求，研究規範較精簡並保留全文規範", async () => {
  const db = localDatabase();
  try {
    let w = await get(db);
    w = (
      await call(db, "qingbao_set_brief", {
        expectedRevision: w.revision,
        request: "舊V4字型驗收，不能搜尋新聞",
      })
    )._meta.workspace;
    const response = await prepare(db);
    w = response._meta.workspace;
    assert.equal(w.pending.action, "research");
    assert.equal(w.pending.topicCount, 5);
    assert.equal(
      w.library.documents[0].collaboration.request,
      "幫我找一個主題",
    );
    const details = response.structuredContent.pendingTask;
    assert.match(details.prompt, /青年日報/);
    assert.match(details.prompt, /本次需提供5個/);
    assert.doesNotMatch(details.prompt, /舊V4字型驗收/);
    assert.ok(researchInstructions().length < authorInstructions().length / 2);
    assert.match(authorInstructions(), /syntax_family_filters/);
  } finally {
    db.close();
  }
});
test("所有新研究任務要求五題與推薦，失敗保留原稿；明確兩題可回填", async () => {
  const db = localDatabase();
  try {
    let w = await get(db);
    await call(db, "qingbao_set_brief", {
      expectedRevision: w.revision,
      request: "研究青年日報主題",
    });
    w = (await prepare(db, "research", ""))._meta.workspace;
    assert.equal(w.pending.topicCount, 5);
    for (const bad of [
      researchFixture,
      { ...result, recommendation: undefined },
      {
        ...result,
        recommendation: { index: 4, reason: "測試" },
        topics: result.topics.slice(0, 2),
      },
    ]) {
      await assert.rejects(
        call(db, "qingbao_submit_result", submit(w.pending.id, bad)),
        /5個候選/,
      );
      const current = await get(db);
      assert.deepEqual(current.library, w.library);
      assert.equal(current.pending.id, w.pending.id);
    }
    w = (await call(db, "qingbao_submit_result", submit(w.pending.id, result)))
      ._meta.workspace;
    assert.equal(w.pending, null);
    await assert.rejects(
      prepare(db, "research", "幫我找主題", { topicCount: 1 }),
      /明確要求/,
    );
    w = (await prepare(db, "research", "只要兩個主題"))._meta.workspace;
    assert.equal(w.pending.topicCount, 2);
    w = (
      await call(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, {
          ...result,
          topics: result.topics.slice(0, 2),
          recommendation: { index: 0, reason: "合成理由" },
        }),
      )
    )._meta.workspace;
    assert.equal(w.pending, null);
  } finally {
    db.close();
  }
});
test("資料不足明確釐清並保留原稿，不以單題冒充完成", async () => {
  const db = localDatabase();
  try {
    const w = (await prepare(db))._meta.workspace;
    const next = (
      await call(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, {
          kind: "clarification",
          summary: "原文不足，無法提供五題。",
          questions: ["是否擴大期間？"],
        }),
      )
    )._meta.workspace;
    assert.deepEqual(next.library, w.library);
    assert.equal(next.pending, null);
    assert.match(next.clarification.summary, /原文不足/);
  } finally {
    db.close();
  }
});
test("收到進度顯示最新回報，不推定模型正在執行；逾30秒停留等回報", () => {
  const base = {
    task: { createdAt: "2026-10-04T01:00:00Z" },
    latest: { at: "2026-10-04T01:00:10Z", summary: "已讀兩筆來源" },
    now: Date.parse("2026-10-04T01:00:12Z"),
  };
  assert.deepEqual(taskPresentation(base), {
    label: "最新回報",
    detail: "已讀兩筆來源",
    moving: false,
  });
  const stale = taskPresentation({
    ...base,
    now: Date.parse("2026-10-04T01:00:45Z"),
  });
  assert.equal(stale.label, "久未回報");
  assert.equal(stale.moving, false);
  assert.match(stale.detail, /ChatGPT 已暫停/);
  const waiting = taskPresentation({ ...base, latest: null });
  assert.equal(waiting.label, "等待回報");
  assert.equal(waiting.moving, false);
});
test("取消後開空白新稿保留舊稿與對話，重讀保持新稿並拒絕遲到結果", async () => {
  const db = localDatabase();
  try {
    let w = (await prepare(db))._meta.workspace;
    const old = structuredClone(w.library.documents),
      task = w.pending;
    w = (
      await call(db, "qingbao_cancel_task", { expectedRevision: w.revision })
    )._meta.workspace;
    const d = makeDoc();
    w = (
      await call(db, "qingbao_save_workspace", {
        expectedRevision: w.revision,
        library: {
          ...w.library,
          activeId: d.id,
          documents: [d, ...w.library.documents],
        },
      })
    )._meta.workspace;
    assert.deepEqual(w.library.documents.slice(1), old);
    assert.equal((await get(db)).library.activeId, d.id);
    assert.equal(w.library.documents[0].body, "");
    assert.equal(w.activity.events.length, 0);
    assert.ok(
      (await readActivity(db, "v8", task.documentId)).events.some(
        (e) => e.taskId === task.id,
      ),
    );
    await assert.rejects(
      call(db, "qingbao_submit_result", submit(task.id, result)),
      /取消|過期/,
    );
  } finally {
    db.close();
  }
});
