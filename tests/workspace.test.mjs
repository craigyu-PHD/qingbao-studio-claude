import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../scripts/local-db.mjs";
import {
  callWorkspaceTool,
  toolDefinitions,
  UI_URI,
  readWorkspace,
} from "../server/workspace.mjs";
import { handleRequest } from "../server/handler.mjs";
import {
  briefSignature,
  topicSignature,
  planSignature,
  articleSignature,
  QUALITY_WEIGHTS,
} from "../src/lib/workflow-state.mjs";
import { applyResearchTopic } from "../src/lib/collaboration.mjs";
import { makeDoc, makeSource, uid, emptyReview } from "../src/lib/core.mjs";
const invoke = (db, name, args = {}, owner = "owner-A") =>
  callWorkspaceTool(db, owner, name, args);
const get = async (db, owner) =>
  (await invoke(db, "qingbao_get_workspace", {}, owner))._meta.workspace;
const save = async (db, w, owner) =>
  (
    await invoke(
      db,
      "qingbao_save_workspace",
      { expectedRevision: w.revision, library: w.library },
      owner,
    )
  )._meta.workspace;
const doc = (w) => w.library.documents.find((d) => d.id === w.library.activeId);
const source = {
  title: "合成資料 · 非真實新聞",
  publisher: "驗收機構",
  url: "https://example.com/evidence",
  date: "2026-10-01",
  tier: "1",
  excerpt: "這是合成測試材料，僅用於驗證軟體資料流程。",
};
const research = {
  kind: "research",
  summary: "合成測試，沒有實際搜尋。",
  topics: [
    {
      title: "合成題目",
      event: "合成事件",
      eventDate: "2026-10-01",
      angle: "驗證資料是否保留",
      reason: "軟體驗收",
      sourceUrls: [source.url],
      duplicate: {
        risk: "pending",
        query: "",
        checkedAt: "",
        urls: "",
        note: "尚未查重",
        alternatives: "",
      },
    },
  ],
  sources: [source],
};
research.topics = Array.from({ length: 5 }, (_, i) => ({
  ...research.topics[0],
  title: i ? `合成題目${i + 1}` : "合成題目",
}));
research.recommendation = {
  index: 0,
  reason: "合成軟體驗收的推薦，不是實際寫作判斷。",
};
const submit = (id, result, extra = {}) => ({
  taskId: id,
  resultJson: JSON.stringify(result),
  searched: true,
  citations: [{ title: "合成測試", url: source.url }],
  model: "test-fixture",
  ...extra,
});
test("模型結果格式錯誤回 422 並保留任務，修正後可直接重送", async () => {
  const db = localDatabase();
  try {
    let w = await goal(db);
    Object.assign(doc(w), applyResearchTopic(doc(w), research, 0));
    doc(w).collaboration.topicApproved = topicSignature(doc(w));
    w = await save(db, w);
    w = (
      await invoke(db, "qingbao_prepare_task", {
        expectedRevision: w.revision,
        documentId: doc(w).id,
        action: "outline",
      })
    )._meta.workspace;
    const valid = {
      kind: "outline",
      thesis: "合成驗收命題",
      concepts: "同步",
      titles: ["中共政策目標 檢驗執行成本"],
      sectionHeadings: ["中共調整政策 檢查操作條件", "官方部署工具 中方核對結果", "政策成本攀升 中共資源受限", "中方治理承壓 回饋機制待查"],
      claims: [
        {
          text: "本稿僅供測試",
          kind: "限定",
          sourceUrls: [source.url],
          contested: false,
        },
      ],
      outline: Array.from({ length: 8 }, () => ({
        topology: "I",
        note: "說明測試用途",
      })),
      concerns: [],
    };
    const missing = structuredClone(valid);
    delete missing.claims[0].contested;
    for (const invalid of [
      { ...valid, outline: [{ topology: "概念界定", note: "說明測試用途" }] },
      missing,
    ]) {
      const response = await handleRequest(
        new Request("https://site.example/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "oai-authenticated-user-id": "owner-A",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
              name: "qingbao_submit_result",
              arguments: submit(w.pending.id, invalid, {
                searched: false,
                citations: [],
              }),
            },
          }),
        }),
        { DB: db },
      );
      const result = (await response.json()).result;
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent.status, 422);
      assert.match(
        result.content[0].text,
        /outline.0.topology|claims.0.contested/,
      );
      const unchanged = await get(db);
      assert.equal(unchanged.revision, w.revision);
      assert.equal(unchanged.pending.id, w.pending.id);
      assert.deepEqual(doc(unchanged).outline, []);
    }
    const accepted = await invoke(
      db,
      "qingbao_submit_result",
      submit(w.pending.id, valid, { searched: false, citations: [] }),
    );
    assert.equal(accepted._meta.workspace.pending, null);
    assert.equal(accepted._meta.workspace.revision, w.revision + 1);
  } finally {
    db.close();
  }
});
async function goal(db) {
  let w = await get(db);
  doc(w).collaboration.request = "合成測試：驗證工作台與對話同步";
  doc(w).collaboration.briefApproved = briefSignature(doc(w));
  return save(db, w);
}
test("無身分的資料呼叫遭拒，公開發現不含稿件；MCP UI 使用正式側欄入口", async () => {
  const db = localDatabase();
  try {
    const request = (method, params = {}, owner) =>
      new Request("https://site.example/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(owner ? { "oai-authenticated-user-id": owner } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
    const r = await handleRequest(
      request("tools/call", { name: "qingbao_get_workspace" }),
      { DB: db },
    );
    assert.equal(r.status, 401);
    const listed = await (
      await handleRequest(request("tools/list"), { DB: db })
    ).json();
    assert.equal(listed.result.tools.length, 8);
    assert.equal(JSON.stringify(listed).includes("合成測試："), false);
    const open = toolDefinitions.find(
      (t) => t.name === "qingbao_open_workspace",
    );
    assert.deepEqual(open._meta["openai/ui"].entrypoints, [
      { type: "thread" },
      { type: "global" },
    ]);
    assert.deepEqual(
      toolDefinitions.find((t) => t.name === "qingbao_save_workspace")._meta.ui
        .visibility,
      ["app"],
    );
    const html = await (
      await handleRequest(
        request("resources/read", { uri: UI_URI }),
        { DB: db },
        { html: "<html>ui</html>" },
      )
    ).json();
    assert.equal(html.result.contents[0].mimeType, "text/html;profile=mcp-app");
  } finally {
    db.close();
  }
});
test("使用者隔離、第一筆並行新增與樂觀鎖拒絕覆寫", async () => {
  const db = localDatabase();
  try {
    const a = await get(db),
      stale = structuredClone(a);
    doc(a).title = "甲的私人稿件";
    const saved = await save(db, a);
    assert.equal(saved.revision, 1);
    await assert.rejects(save(db, stale), /版本已變更/);
    assert.equal(doc(await get(db, "owner-B")).title, "");
    const b = await get(db, "owner-B");
    doc(b).title = "乙的稿件";
    await save(db, b, "owner-B");
    assert.equal(doc(await get(db)).title, "甲的私人稿件");
  } finally {
    db.close();
  }
});
test("從研究、大綱到正文直接回填，核准必須保留給作者；重送不重複寫入", async () => {
  const db = localDatabase();
  try {
    let w = await goal(db);
    const start = async (action) => {
      const r = await invoke(db, "qingbao_prepare_task", {
        expectedRevision: w.revision,
        documentId: doc(w).id,
        action,
      });
      w = r._meta.workspace;
      return w.pending.id;
    };
    let id = await start("research");
    const done = await invoke(
      db,
      "qingbao_submit_result",
      submit(id, research),
    );
    w = done._meta.workspace;
    assert.equal(doc(w).collaboration.topicApproved, "");
    assert.equal(w.pending, null);
    const duplicate = await invoke(
      db,
      "qingbao_submit_result",
      submit(id, research),
    );
    assert.equal(duplicate._meta.workspace.revision, w.revision);
    Object.assign(doc(w), applyResearchTopic(doc(w), research, 0));
    doc(w).collaboration.topicApproved = topicSignature(doc(w));
    w = await save(db, w);
    id = await start("outline");
    const outline = {
      kind: "outline",
      thesis: "合成命題",
      concepts: "資料一致性",
      titles: ["中共政策目標 檢驗執行成本"],
      sectionHeadings: ["中共調整政策 檢查操作條件", "官方部署工具 中方核對結果", "政策成本攀升 中共資源受限", "中方治理承壓 回饋機制待查"],
      claims: [
        {
          text: "這是合成證據對照",
          kind: "事實",
          sourceUrls: [source.url],
          contested: false,
        },
      ],
      outline: Array.from({ length: 8 }, () => ({
        topology: "A",
        note: "交代驗收目的與測試範圍",
      })),
      concerns: [],
    };
    w = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(id, outline, { searched: false, citations: [] }),
      )
    )._meta.workspace;
    assert.equal(doc(w).claims[0].sourceIds[0], doc(w).sources[0].id);
    await assert.rejects(start("draft"), /大綱尚未/);
    doc(w).collaboration.outlineApproved = planSignature(doc(w));
    doc(w).body = "作者原稿";
    w = await save(db, w);
    id = await start("draft");
    w = (
      await invoke(
        db,
        "qingbao_submit_result",
        submit(
          id,
          {
            kind: "article",
            title: "中共政策目標 檢驗執行成本",
            body: Array.from({length:8},(_,i)=>`${"甲乙丙丁戊己庚辛"[i]}測試正文僅驗證工具結果可直接更新${"原文證據支持分析".repeat(50)}`.slice(0,275)).join("\n\n"),
          },
          { searched: false, citations: [] },
        ),
      )
    )._meta.workspace;
    assert.equal(doc(w).history[0].body, "作者原稿");
    assert.match(doc(w).body, /工具結果/);
    assert.equal(doc(w).collaboration.finalAccepted, "");
    id = await start("quality");
    const quality = {
      kind: "quality",
      summary: "所有事實皆完整支持，無未核實之處。",
      scores: QUALITY_WEIGHTS,
      findings: [],
      sourceChecks: [],
    };
    w = (await invoke(db, "qingbao_submit_result", submit(id, quality)))._meta
      .workspace;
    assert.equal(
      doc(w).collaboration.quality.signature,
      articleSignature(doc(w)),
    );
    assert.equal(doc(w).collaboration.finalAccepted, "");
    assert.match(w.lastResponse.text, /待核對或改善/);
    assert.doesNotMatch(w.lastResponse.text, /無未核實/);
    assert.equal(doc(w).collaboration.quality.result.summary, quality.summary);
  } finally {
    db.close();
  }
});
test("編輯中止舊任務；偽造核准、其他帳號任務與無搜尋紀錄均遭拒", async () => {
  const db = localDatabase();
  try {
    let w = await goal(db);
    await assert.rejects(
      invoke(db, "qingbao_set_brief", {
        expectedRevision: w.revision,
        request: "新目標",
        outlineApproved: "forged",
      }),
      /輸入/,
    );
    w = (
      await invoke(db, "qingbao_prepare_task", {
        expectedRevision: w.revision,
        documentId: doc(w).id,
        action: "research",
      })
    )._meta.workspace;
    const id = w.pending.id;
    await assert.rejects(
      invoke(db, "qingbao_submit_result", submit(id, research), "owner-B"),
      /任務/,
    );
    await assert.rejects(
      invoke(
        db,
        "qingbao_submit_result",
        submit(id, research, { searched: false, citations: [] }),
      ),
      /實際搜尋/,
    );
    doc(w).title = "使用者同時修改的標題";
    w = await save(db, w);
    assert.equal(w.pending, null);
    await assert.rejects(
      invoke(db, "qingbao_submit_result", submit(id, research)),
      /任務/,
    );
    assert.equal(doc(await get(db)).title, "使用者同時修改的標題");
  } finally {
    db.close();
  }
});
test("資料不足以 clarification 回填、不變更原稿；跨來源與超大請求拒絕", async () => {
  const db = localDatabase();
  try {
    let w = await goal(db);
    w = (
      await invoke(db, "qingbao_prepare_task", {
        expectedRevision: w.revision,
        documentId: doc(w).id,
        action: "research",
      })
    )._meta.workspace;
    const r = await invoke(
      db,
      "qingbao_submit_result",
      submit(
        w.pending.id,
        {
          kind: "clarification",
          summary: "無法讀取原文",
          questions: ["請提供來源範圍。"],
        },
        { searched: false, citations: [] },
      ),
    );
    assert.equal(r._meta.workspace.clarification.summary, "無法讀取原文");
    assert.equal(doc(r._meta.workspace).body, "");
    const req = new Request("https://site.example/api/tool", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.example",
        "oai-authenticated-user-id": "owner-A",
      },
      body: JSON.stringify({ name: "qingbao_get_workspace" }),
    });
    assert.equal((await handleRequest(req, { DB: db })).status, 403);
    const large = new Request("https://site.example/api/tool", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "2000001",
      },
      body: "{}",
    });
    assert.equal((await handleRequest(large, { DB: db })).status, 413);
  } finally {
    db.close();
  }
});

test('否定研究的對話不改研究需求，錯誤研究成果遭拒而回答可回填',async()=>{
  const db=localDatabase();
  try{
    const before=await get(db);const original=structuredClone(doc(before));
    const feedback='只回答問題，不找候選題、不啟動研究、不新增時事資訊。';
    const prepared=await invoke(db,'qingbao_prepare_task',{expectedRevision:before.revision,documentId:original.id,action:'discuss',feedback});
    const task=prepared.structuredContent.pendingTask;assert.equal(task.action,'discuss');
    const pending=await get(db);assert.equal(doc(pending).collaboration.request,original.collaboration.request);
    await assert.rejects(()=>invoke(db,'qingbao_submit_result',submit(task.id,research)),e=>e.status===422&&/明確否定研究/.test(e.message));
    const rejected=await get(db);assert.equal(rejected.pending.id,task.id);assert.deepEqual(doc(rejected),doc(pending));
    await invoke(db,'qingbao_submit_result',submit(task.id,{kind:'message',text:'來源、核准與版本各有用途。'},{searched:false,citations:[]}));
    const done=await get(db);assert.equal(done.pending,null);assert.equal(doc(done).collaboration.researchResult,original.collaboration.researchResult);assert.equal(doc(done).body,original.body);
  }finally{db.close();}
});
