import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../scripts/local-db.mjs";
import { callWorkspaceTool } from "../server/workspace.mjs";
import {
  topicDocument,
  resultPatch,
  buildCollaborationPrompt,
} from "../src/lib/collaboration.mjs";
import {
  briefSignature,
  planSignature,
  actionProblem,
  workflowStatus,
} from "../src/lib/workflow-state.mjs";
import {
  DEFAULT_LAYOUT,
  normalizeLayout,
  resizeColumns,
} from "../src/lib/workspace-layout.mjs";
import {
  freshFixture,
  researchFixture,
  outlineFixture,
  articleFixture,
  approvedFixture,
} from "./fixtures.mjs";
const research = {
  ...researchFixture,
  topics: Array.from({ length: 5 }, (_, i) => ({
    ...researchFixture.topics[0],
    title: `合成第${i + 1}題`,
    event: `合成事件${i + 1}`,
    angle: `合成方向${i + 1}`,
  })),
};
function selected() {
  const d = freshFixture();
  Object.assign(d, resultPatch(d, research, "research", { searched: true }));
  return topicDocument(d, research, 2, true);
}
const plan = Object.fromEntries(
  Object.entries(outlineFixture).filter(([k]) => k !== "kind"),
);
const manuscript = { ...articleFixture, kind: "manuscript", plan };
const invoke = (db, name, args = {}, owner = "v7") =>
  callWorkspaceTool(db, owner, name, args);
const submit = (id, result) => ({
  taskId: id,
  resultJson: JSON.stringify(result),
  searched: false,
  citations: [],
});
async function start(db) {
  let w = (await invoke(db, "qingbao_get_workspace"))._meta.workspace;
  const d = selected();
  w = (
    await invoke(db, "qingbao_save_workspace", {
      expectedRevision: w.revision,
      library: { schemaVersion: 1, activeId: d.id, documents: [d] },
    })
  )._meta.workspace;
  return (
    await invoke(db, "qingbao_prepare_task", {
      expectedRevision: w.revision,
      documentId: d.id,
      action: "compose",
      feedback: "合成選題即撰寫验收",
    })
  )._meta.workspace;
}
test("五題中選第3題；舊研究拒絕，有正文時保留原稿並建空白新稿", () => {
  const original = approvedFixture(),
    copy = structuredClone(original);
  Object.assign(
    original,
    resultPatch(original, research, "research", { searched: true }),
  );
  const before = structuredClone(original),
    next = topicDocument(original, research, 2, true);
  assert.notEqual(next.id, original.id);
  assert.deepEqual(original, before);
  assert.equal(next.body, "");
  assert.deepEqual(next.outline, []);
  assert.equal(next.topic, "合成事件3");
  assert.equal(next.conflict, "合成方向3");
  assert.equal(workflowStatus(next).selected, true);
  assert.equal(workflowStatus(next).planned, false);
  assert.equal(actionProblem(next, "compose"), "");
  const stale = {
    ...next,
    collaboration: { ...next.collaboration, request: "已改需求" },
  };
  assert.throws(() => topicDocument(stale, research, 2, true), /先前需求/);
  assert.notEqual(actionProblem(stale, "compose"), "");
  assert.equal(copy.body, original.body);
  assert.match(
    buildCollaborationPrompt(freshFixture(), "research"),
    /預設提出5個/,
  );
});
test("大綱與累積全文只入公開預覽，取消後拒收；最終原子回填不冒充核准", async () => {
  const db = localDatabase();
  try {
    let w = await start(db);
    const r = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, {
          kind: "progress",
          seq: 1,
          stage: "outlining",
          summary: "合成計畫完成",
          plan,
          preview: { title: "合成預覽", body: "合成第一大段" },
        }),
      )
    )._meta.workspace;
    assert.equal(r.revision, w.revision);
    assert.deepEqual(r.library, w.library);
    assert.equal(r.activity.events.at(-1).plan.outline.length, 8);
    const out = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, manuscript),
      )
    )._meta.workspace;
    const d = out.library.documents[0];
    assert.equal(d.body, articleFixture.body);
    assert.equal(d.outline.length, 8);
    assert.equal(d.collaboration.outlineApproved, "");
    assert.equal(d.collaboration.finalAccepted, "");
    assert.equal(d.collaboration.draftFor, planSignature(d));
    assert.equal(workflowStatus(d).drafted, false);
    assert.equal(actionProblem(d, "revise"), "");
    assert.notEqual(actionProblem(d, "quality"), "");
    d.collaboration.outlineApproved = planSignature(d);
    assert.equal(workflowStatus(d).drafted, true);
    assert.equal(workflowStatus(d).accepted, false);
    w = await start(db);
    await invoke(db, "qingbao_cancel_task", { expectedRevision: w.revision });
    await assert.rejects(
      invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, {
          kind: "progress",
          seq: 2,
          stage: "writing",
          summary: "遲到",
          preview: { title: "", body: "遲到正文" },
        }),
      ),
      /取消|過期/,
    );
  } finally {
    db.close();
  }
});
test("不完整8段、未對應來源與跨帳號回填拒絕，原稿和待辦保留", async () => {
  const db = localDatabase();
  try {
    const w = await start(db);
    for (const bad of [
      { ...manuscript, body: "只有一段" },
      { ...manuscript, plan: { ...plan, outline: plan.outline.slice(0, 7) } },
      {
        ...manuscript,
        plan: {
          ...plan,
          claims: [
            { ...plan.claims[0], sourceUrls: ["https://example.com/unknown"] },
          ],
        },
      },
    ]) {
      await assert.rejects(
        invoke(db, "qingbao_submit_result", submit(w.pending.id, bad)),
      );
      const current = (await invoke(db, "qingbao_get_workspace"))._meta
        .workspace;
      assert.deepEqual(current.library, w.library);
      assert.equal(current.pending.id, w.pending.id);
    }
    await assert.rejects(
      invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, manuscript),
        "other",
      ),
      /取消|過期|不屬於/,
    );
  } finally {
    db.close();
  }
});
test("對話可修訂待審草稿並保存版本；大綱變更後不能默默修訂", async () => {
  const db = localDatabase();
  try {
    let w = await start(db);
    w = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, manuscript),
      )
    )._meta.workspace;
    const original = w.library.documents[0];
    w = (
      await invoke(db, "qingbao_prepare_task", {
        expectedRevision: w.revision,
        documentId: original.id,
        action: "discuss",
        feedback: "修改待審草稿",
      })
    )._meta.workspace;
    const body = original.body.replace("甲", "修訂");
    const out = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, { kind: "article", title: original.title, body }),
      )
    )._meta.workspace.library.documents[0];
    assert.equal(out.body, body);
    assert.ok(out.history.some((h) => h.body === original.body));
    assert.equal(out.collaboration.outlineApproved, "");
    assert.equal(out.collaboration.finalAccepted, "");
    out.outline[0].note += "變更";
    assert.notEqual(actionProblem(out, "revise"), "");
  } finally {
    db.close();
  }
});
test("欄寬拖曳保持總寬與相鄰欄最小值，偏好錯誤可恢復", () => {
  let c = resizeColumns(DEFAULT_LAYOUT.columns, 0, 120, 1200);
  assert.deepEqual(c, [50, 16, 34]);
  c = resizeColumns(c, 1, 10000, 1200);
  assert.ok(Math.abs(c.reduce((a, b) => a + b, 0) - 100) < 1e-8);
  assert.ok(c.every((x) => x >= (140 / 1200) * 100));
  assert.deepEqual(normalizeLayout({ columns: [10, 10, 80] }), DEFAULT_LAYOUT);
  assert.equal(
    normalizeLayout({ columns: [25, 30, 45], panelHeights: { chat: 999 } })
      .panelHeights.chat,
    100,
  );
});
