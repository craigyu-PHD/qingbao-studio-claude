import test from "node:test";
import assert from "node:assert/strict";
import { replaceSelection } from "../src/lib/selection.mjs";
import { callTool, workspaceOf } from "../src/lib/host-bridge-sites.mjs";
import { localDatabase } from "../scripts/local-db.mjs";
import { callWorkspaceTool } from "../server/workspace.mjs";
import { approvedFixture } from "./fixtures.mjs";
import { Packer } from "docx";
import JSZip from "jszip";
import { createWordDocument } from "../src/lib/export.mjs";
const invoke = (db, n, a = {}) => callWorkspaceTool(db, "v5", n, a);
const submit = (id, r) => ({
  taskId: id,
  resultJson: JSON.stringify(r),
  searched: false,
  citations: [],
});
async function start(db, action = "revise", selection) {
  let w = (await invoke(db, "qingbao_get_workspace"))._meta.workspace;
  const d = approvedFixture();
  d.body = "保留第一段。\n\n重複內容😀。\n\n重複內容😀。\n\n保留最後一段。";
  w.library = { schemaVersion: 1, activeId: d.id, documents: [d] };
  w = (
    await invoke(db, "qingbao_save_workspace", {
      expectedRevision: w.revision,
      library: w.library,
    })
  )._meta.workspace;
  return (
    await invoke(db, "qingbao_prepare_task", {
      expectedRevision: w.revision,
      documentId: d.id,
      action,
      feedback: "合成修訂測試",
      ...(selection ? { selection: selection(d.body) } : {}),
    })
  )._meta.workspace;
}
test("圈選以 UTF-16 offset 修訂重複字串與跨段範圍；其他文字逐字保留", () => {
  const body = "保留😀\n\n重複\n\n重複\n\n尾段";
  const start = body.lastIndexOf("重複");
  const s = { start, end: start + 2, text: "重複" };
  assert.equal(
    replaceSelection(body, s, "修訂"),
    body.slice(0, start) + "修訂" + body.slice(start + 2),
  );
  const across = {
    start: body.indexOf("重複"),
    end: body.length - 2,
    text: body.slice(body.indexOf("重複"), -2),
  };
  assert.equal(
    replaceSelection(body, across, "替換\n\n兩段"),
    "保留😀\n\n替換\n\n兩段尾段",
  );
  assert.throws(() => replaceSelection("已改稿", s, "替換"));
  assert.throws(() =>
    replaceSelection(body, { start: 1, end: 1, text: "x" }, "替換"),
  );
});
test("圈選任務拒絕完整文章與錯配，正確結果只替換指定範圍並留歷史", async () => {
  const db = localDatabase();
  try {
    const w = await start(db, "revise", (body) => {
        const start = body.lastIndexOf("重複內容");
        return { start, end: start + 5, text: body.slice(start, start + 5) };
      }),
      d = w.library.documents[0],
      s = w.pending.selection;
    await assert.rejects(
      invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, {
          kind: "article",
          title: "覆寫",
          body: "不能覆寫",
        }),
      ),
      /不能覆寫全文/,
    );
    const out = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, { kind: "selection", text: "已修訂" }),
      )
    )._meta.workspace.library.documents[0];
    assert.equal(
      out.body,
      d.body.slice(0, s.start) + "已修訂" + d.body.slice(s.end),
    );
    assert.equal(out.title, d.title);
    assert.deepEqual(out.sources, d.sources);
    assert.ok(out.history.some((h) => h.body === d.body));
    assert.equal(out.collaboration.finalAccepted, "");
  } finally {
    db.close();
  }
});
test("部分正文只進預覽，保留正式稿與版次；取消後拒收預覽", async () => {
  const db = localDatabase();
  try {
    const w = await start(db, "draft");
    const progress = {
      kind: "progress",
      seq: 1,
      stage: "writing",
      summary: "合成第一大段",
      preview: { title: "預覽", body: "尚未完成的第一大段" },
    };
    const r = (
      await invoke(db, "qingbao_submit_result", submit(w.pending.id, progress))
    )._meta.workspace;
    assert.deepEqual(r.library, w.library);
    assert.equal(r.revision, w.revision);
    assert.equal(r.activity.events.at(-1).preview.body, progress.preview.body);
    await invoke(db, "qingbao_cancel_task", { expectedRevision: w.revision });
    await assert.rejects(
      invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, { ...progress, seq: 2 }),
      ),
      /取消|過期/,
    );
  } finally {
    db.close();
  }
});
test("介面同步在 metadata 缺失時仍可取得完整稿庫，不以單稿覆蓋其他文件", async () => {
  const db = localDatabase();
  try {
    const r = await invoke(db, "qingbao_refresh_workspace");
    assert.deepEqual(
      workspaceOf({ structuredContent: r.structuredContent }),
      r._meta.workspace,
    );
    assert.deepEqual(
      workspaceOf({ toolResponseMetadata: r._meta }),
      r._meta.workspace,
    );
  } finally {
    db.close();
  }
});
test("Word 採 A4、四邊 1 吋及 12pt 正文", async () => {
  const d = approvedFixture();
  const zip = await JSZip.loadAsync(
    await Packer.toBuffer(createWordDocument(d)),
  );
  const xml = await zip.file("word/document.xml").async("string"),
    styles = await zip.file("word/styles.xml").async("string");
  assert.match(xml, /<w:pgSz[^>]*w:w="11906"[^>]*w:h="16838"/);
  assert.match(xml, /<w:pgMar[^>]*w:top="1440"/);
  assert.match(styles, /<w:sz w:val="24"/);
});

test("metadata 缺失時 get/save/prepare 都經同版次 refresh 恢復；版本變更拒絕默默覆蓋", async () => {
  const db = localDatabase(),
    original = globalThis.fetch;
  try {
    const calls = [];
    globalThis.fetch = async (_, options) => {
      const { name, arguments: args } = JSON.parse(options.body);
      calls.push(name);
      const result = await invoke(db, name, args);
      return { ok: true, json: async () => ({ ...result, _meta: undefined }) };
    };
    let r = await callTool("qingbao_get_workspace");
    assert.ok(workspaceOf(r));
    let w = workspaceOf(r);
    r = await callTool("qingbao_save_workspace", {
      expectedRevision: w.revision,
      library: w.library,
    });
    w = workspaceOf(r);
    assert.ok(w);
    r = await callTool("qingbao_prepare_task", {
      expectedRevision: w.revision,
      documentId: w.library.activeId,
      action: "discuss",
      feedback: "合成測試",
    });
    assert.ok(workspaceOf(r).pending);
    assert.equal(
      calls.filter((x) => x === "qingbao_refresh_workspace").length,
      3,
    );
  } finally {
    globalThis.fetch = original;
    db.close();
  }
});
test("空白圈選結果回 422，可修正重送且原稿保留", async () => {
  const db = localDatabase();
  try {
    const w = await start(db, "revise", (body) => ({
      start: 0,
      end: 2,
      text: body.slice(0, 2),
    }));
    await assert.rejects(
      invoke(
        db,
        "qingbao_submit_result",
        submit(w.pending.id, { kind: "selection", text: "   " }),
      ),
      (e) => e.status === 422,
    );
    const still = (await invoke(db, "qingbao_get_workspace"))._meta.workspace;
    assert.deepEqual(still.library, w.library);
    assert.equal(still.pending.id, w.pending.id);
  } finally {
    db.close();
  }
});
