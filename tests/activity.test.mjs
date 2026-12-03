import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../scripts/local-db.mjs";
import { callWorkspaceTool } from "../server/workspace.mjs";
const call = (db, name, args = {}, owner = "A") =>
  callWorkspaceTool(db, owner, name, args);
const get = async (db, owner = "A") =>
  (await call(db, "qingbao_get_workspace", {}, owner))._meta.workspace;
async function start(db, owner = "A") {
  let w = await get(db, owner);
  w = (
    await call(
      db,
      "qingbao_prepare_task",
      {
        expectedRevision: w.revision,
        documentId: w.library.activeId,
        action: "discuss",
        feedback: "本機合成驗收",
      },
      owner,
    )
  )._meta.workspace;
  return w;
}
const progress = (w, seq = 1, extra = {}) => ({
  taskId: w.pending.id,
  resultJson: JSON.stringify({
    kind: "progress",
    seq,
    stage: "searching",
    summary: "合成搜尋進度，未查詢外網",
    queries: [],
    sources: [],
    ...extra,
  }),
  searched: false,
  citations: [],
  model: "test",
});
test("公開進度獨立增版；不修改稿件版本或正文，重送同序號保持冪等", async () => {
  const db = localDatabase();
  try {
    const w = await start(db),
      before = JSON.stringify(w.library);
    const first = (await call(db, "qingbao_submit_result", progress(w)))._meta
      .workspace;
    assert.equal(first.revision, w.revision);
    assert.equal(JSON.stringify(first.library), before);
    assert.equal(first.pending.id, w.pending.id);
    assert.equal(first.activity.events.at(-1).stage, "searching");
    const again = (await call(db, "qingbao_submit_result", progress(w)))._meta
      .workspace;
    assert.equal(again.activity.version, first.activity.version);
    await assert.rejects(
      call(
        db,
        "qingbao_submit_result",
        progress(w, 1, { summary: "不同內容" }),
      ),
      /不同內容/,
    );
    // An edit based on the revision from BEFORE the progress call remains valid.
    w.library.documents[0].title = "作者同時編輯的標題";
    const saved = (
      await call(db, "qingbao_save_workspace", {
        expectedRevision: w.revision,
        library: w.library,
      })
    )._meta.workspace;
    assert.equal(saved.library.documents[0].title, "作者同時編輯的標題");
    assert.equal(saved.pending, null);
    await assert.rejects(
      call(db, "qingbao_submit_result", progress(w, 2)),
      /取消|過期/,
    );
  } finally {
    db.close();
  }
});
test("拒絕其他帳號、取消後、逆序、偽稱搜尋及不安全的來源紀錄", async () => {
  const db = localDatabase();
  try {
    const w = await start(db);
    await assert.rejects(
      call(db, "qingbao_submit_result", progress(w), "B"),
      /不屬於/,
    );
    assert.deepEqual((await get(db, "B")).activity.events, []);
    await assert.rejects(
      call(
        db,
        "qingbao_submit_result",
        progress(w, 1, { queries: ["並未真的查詢"] }),
      ),
      /實際搜尋/,
    );
    await assert.rejects(
      call(db, "qingbao_submit_result", {
        ...progress(w, 1, {
          sources: [{ title: "bad", url: "javascript:alert(1)" }],
        }),
        searched: true,
      }),
      /格式/,
    );
    await assert.rejects(
      call(db, "qingbao_submit_result", {
        ...progress(w, 1, {
          sources: [{ title: "bad", url: "https://user:secret@example.com" }],
        }),
        searched: true,
      }),
      /格式/,
    );
    await call(db, "qingbao_submit_result", progress(w, 2));
    await assert.rejects(
      call(db, "qingbao_submit_result", progress(w, 1)),
      /過期/,
    );
    await call(db, "qingbao_cancel_task", { expectedRevision: w.revision });
    await assert.rejects(
      call(db, "qingbao_submit_result", progress(w, 3)),
      /取消|過期/,
    );
  } finally {
    db.close();
  }
});
test("一般問答回填同頁回答、不改文章；新的待辦不能覆蓋執行中的任務", async () => {
  const db = localDatabase();
  try {
    const w = await start(db),
      body = w.library.documents[0].body;
    await assert.rejects(
      call(db, "qingbao_prepare_task", {
        expectedRevision: w.revision,
        documentId: w.library.activeId,
        action: "discuss",
      }),
      /已有協作/,
    );
    const r = await call(db, "qingbao_submit_result", {
      taskId: w.pending.id,
      resultJson: JSON.stringify({
        kind: "message",
        text: "請先整理來源，再明確界定可支持的命題。",
      }),
      searched: false,
      citations: [],
      model: "test",
    });
    const done = r._meta.workspace;
    assert.equal(done.pending, null);
    assert.match(done.lastResponse.text, /整理來源/);
    assert.equal(done.library.documents[0].body, body);
    assert.equal(done.activity.events.at(-1).kind, "done");
    const retry = await call(db, "qingbao_submit_result", {
      taskId: w.pending.id,
      resultJson: "{}",
      searched: false,
      citations: [],
    });
    assert.equal(retry._meta.workspace.revision, done.revision);
  } finally {
    db.close();
  }
});
test("自由指令不能繞過作者大綱核准，也不能偽造無搜尋的研究結果", async () => {
  const db = localDatabase();
  try {
    const w = await start(db);
    await assert.rejects(
      call(db, "qingbao_submit_result", {
        taskId: w.pending.id,
        resultJson: JSON.stringify({
          kind: "article",
          title: "未核准",
          body: "不可回填",
        }),
        searched: false,
        citations: [],
      }),
      /目的|大綱/,
    );
    assert.equal((await get(db)).pending.id, w.pending.id);
  } finally {
    db.close();
  }
});
test("取消恰好發生於驗證與寫入之间：原子防護拒絕遲到進度", async () => {
  const db = localDatabase();
  try {
    const w = await start(db);
    let paused = false;
    const raced = {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          bind(...args) {
            const bound = statement.bind(...args);
            return {
              ...bound,
              run: async () => {
                if (!paused && sql.startsWith("UPDATE qingbao_activity")) {
                  paused = true;
                  await call(db, "qingbao_cancel_task", {
                    expectedRevision: w.revision,
                  });
                }
                return bound.run();
              },
            };
          },
        };
      },
    };
    await assert.rejects(
      call(raced, "qingbao_submit_result", progress(w)),
      /完成|取消/,
    );
    const latest = await get(db);
    assert.equal(latest.pending, null);
    assert.equal(latest.activity.events.at(-1).kind, "cancelled");
    assert.equal(
      latest.activity.events.some((e) => e.kind === "progress"),
      false,
    );
  } finally {
    db.close();
  }
});
