import { z } from "zod";
import { compositionPlanSchema } from "../src/lib/collaboration.mjs";
const httpUrl = z
  .string()
  .url()
  .max(2000)
  .refine(
    (s) =>
      /^https?:\/\//i.test(s) && !new URL(s).username && !new URL(s).password,
    "只接受 http(s) 原文網址",
  );
export const progressSchema = z
  .object({
    kind: z.literal("progress"),
    seq: z.number().int().min(1).max(1000000),
    stage: z.enum([
      "searching",
      "sources",
      "outlining",
      "writing",
      "checking",
      "message",
    ]),
    summary: z.string().min(1).max(2000),
    preview: z
      .object({
        title: z.string().max(500).default(""),
        body: z.string().max(60000),
        sectionHeadings: z.array(z.string().max(500)).max(4).optional(),
      })
      .optional(),
    plan: compositionPlanSchema.optional(),
    queries: z.array(z.string().min(1).max(500)).max(10).default([]),
    sources: z
      .array(
        z.object({
          title: z.string().min(1).max(500),
          url: httpUrl,
          publisher: z.string().max(300).default(""),
          excerpt: z.string().max(4000).default(""),
        }),
      )
      .max(20)
      .default([]),
  })
  .strict();
export const PROGRESS_INSTRUCTIONS = `【同頁協作回報】先回報已收到本次要求及接下來做什麼，再開始查閱，避免畫面長時間無回答。工作台只呈現公開工作摘要、來源及下一步，不呈現隱藏思考。每次實際搜尋或讀取返回後、整理大綱等有意義進展時，呼叫 qingbao_submit_result；resultJson 填 {"kind":"progress","seq":1,"stage":"searching","summary":"開始查找官方資料","queries":[],"sources":[]}。後續 seq 遞增；stage 可用 searching/sources/outlining/writing/checking/message。queries 只填實際已執行的查詢，sources 只填實際找到的原文標題與 http(s) URL。回報已執行查詢或找到來源時 searched 必須如實為 true。尚未執行搜尋可先回報 searching，queries/sources 保持空白。不要捏造工具行為、百分比、查核結果或隱藏思考。這些 progress 不結束任務；compose 任務整理完大綱時先回報 plan（thesis、concepts、titles、claims、8筆outline、concerns），僅供預覽。撰寫正文時每完成一大段，加入 preview:{title:"標題",body:"目前累積的完整正文"}，只供預覽、不改正式稿；最後仍以 prompt 中的正式結果格式提交。來源可加 excerpt 呈現實際證據與限制。使用者直接在聊天詢問青報寫作時先 qingbao_open_workspace；回答要回填工作台（一般回答用 discuss 任務的 message 結果），不要只留在聊天。`;
export async function readActivity(db, owner, documentId) {
  const row = await db
    .prepare(
      "SELECT version,data FROM qingbao_activity WHERE owner=? AND document_id=?",
    )
    .bind(owner, documentId)
    .first();
  return row
    ? { ...JSON.parse(row.data), version: row.version }
    : { version: 0, events: [] };
}
export async function appendActivity(
  db,
  owner,
  documentId,
  event,
  activeTaskId = null,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const prior = await readActivity(db, owner, documentId);
    const same = prior.events.find((x) => x.id === event.id);
    if (same) {
      const stable = (x) => JSON.stringify({ ...x, at: undefined });
      if (stable(same) !== stable(event))
        throw new Error("同一筆進度序號已有不同內容，請使用下一個 seq。");
      return prior;
    }
    if (
      event.seq &&
      prior.events.some((x) => x.taskId === event.taskId && x.seq >= event.seq)
    )
      throw new Error("進度序號已過期，請使用更大的 seq。");
    const events = [...prior.events, event].slice(-160);
    // Limit the feed separately from author documents; trimming affects only old activity.
    while (JSON.stringify(events).length > 160000 && events.length > 1)
      events.shift();
    const data = JSON.stringify({ events });
    const guard = activeTaskId
      ? " AND EXISTS (SELECT 1 FROM qingbao_workspaces WHERE owner=? AND json_extract(data, '$.pending.id')=?)"
      : "";
    const guardArgs = activeTaskId ? [owner, activeTaskId] : [];
    const result =
      prior.version === 0
        ? await db
            .prepare(
              "INSERT INTO qingbao_activity (owner,document_id,version,data) SELECT ?,?,1,? WHERE 1=1" +
                guard +
                " ON CONFLICT(owner,document_id) DO NOTHING",
            )
            .bind(owner, documentId, data, ...guardArgs)
            .run()
        : await db
            .prepare(
              "UPDATE qingbao_activity SET version=version+1,data=? WHERE owner=? AND document_id=? AND version=?" +
                guard,
            )
            .bind(data, owner, documentId, prior.version, ...guardArgs)
            .run();
    if (result.meta.changes === 1)
      return { version: prior.version + 1, events };
    if (activeTaskId) {
      const active = await db
        .prepare(
          "SELECT revision FROM qingbao_workspaces WHERE owner=? AND json_extract(data, '$.pending.id')=?",
        )
        .bind(owner, activeTaskId)
        .first();
      if (!active) throw new Error("任務已完成或取消，未寫入遲到進度。");
    }
  }
  throw new Error("另一筆執行紀錄正在更新，請重試。");
}
