import { selectionSchema, replaceSelection } from "../src/lib/selection.mjs";
import { snapshot } from "../src/lib/core.mjs";
import {
  readActivity,
  appendActivity,
  progressSchema,
  PROGRESS_INSTRUCTIONS,
} from "./activity.mjs";
import { z } from "zod";
import {
  isTopicRequest,
  declinesResearch,
  preferredTopicCount,
} from "../src/lib/interaction.mjs";
import {
  librarySchema,
  makeDoc,
  uid,
  docSchema,
  fingerprint,
  emptyReview,
  parseBackup,
} from "../src/lib/core.mjs";
import {
  emptyWorkflow,
  articleSignature,
  planSignature,
  actionProblem,
  qualityStatus,
} from "../src/lib/workflow-state.mjs";
import {
  COLLAB_ACTIONS,
  authorInstructions,
  researchInstructions,
  buildCollaborationPrompt,
  parseCollaborationResult,
  resultPatch,
  validatePatch,
  validatePlanningResult,
} from "../src/lib/collaboration.mjs";

export const UI_URI = "ui://qingbao/workspace-v8.html";
function checkedSelection(...args) {
  try {
    return replaceSelection(...args);
  } catch (e) {
    throw new WorkspaceError(e.message, 422);
  }
}
const revision = z.number().int().nonnegative();
const id = z.string().min(1).max(100);
export const schemas = {
  qingbao_open_workspace: z.object({}).strict(),
  qingbao_get_workspace: z.object({}).strict(),
  qingbao_refresh_workspace: z.object({}).strict(),
  qingbao_set_brief: z
    .object({
      expectedRevision: revision,
      request: z.string().min(1).max(6000),
      column: z.enum(["兩岸論壇", "國際瞭望"]).optional(),
      purpose: z.enum(["找主題", "找資料", "撰寫文章", "修改原稿"]).optional(),
    })
    .strict(),
  qingbao_prepare_task: z
    .object({
      expectedRevision: revision,
      documentId: id,
      action: z.enum([
        "research",
        "outline",
        "draft",
        "compose",
        "revise",
        "quality",
        "discuss",
      ]),
      feedback: z.string().max(60000).default(""),
      topicCount: z.number().int().min(1).max(5).optional(),
      selection: selectionSchema.optional(),
    })
    .strict(),
  qingbao_submit_result: z
    .object({
      taskId: id,
      resultJson: z.string().max(200000),
      searched: z.boolean(),
      citations: z
        .array(
          z.object({
            title: z.string().max(500),
            url: z.string().url().max(2000),
          }),
        )
        .max(100),
      model: z.string().max(100).default("未提供"),
    })
    .strict(),
  qingbao_save_workspace: z
    .object({ expectedRevision: revision, library: librarySchema })
    .strict(),
  qingbao_cancel_task: z.object({ expectedRevision: revision }).strict(),
};
const descriptions = {
  qingbao_refresh_workspace: "供介面讀取最新狀態。",
  qingbao_open_workspace:
    "開啟青報寫作工作台，讓使用者在對話側欄研究、編輯與匯出。回傳目前稿件；不得替使用者核准題目、大綱或定稿。",
  qingbao_get_workspace:
    "使用者詢問青報寫作時先開啟 qingbao_open_workspace。讀取目前稿件、版本號、公開執行紀錄與待辦。每次修改前先讀取。若有 pendingTask，依其 instructions 和 prompt 執行，完成後呼叫 qingbao_submit_result。",
  qingbao_set_brief:
    "依使用者命令填入寫作需求。更新目標後可直接研究；題目、大綱與定稿仍由作者確認。",
  qingbao_prepare_task:
    "建立同頁研究/大綱/撰稿/精修/檢核任務；使用者明確選用候選題並要求直接全文時用 compose 產生含大綱的待審草稿，或 discuss 自然語言協作。先讀取工作台版本。回傳作者規範、實際材料與結果格式；請完成任務後用 qingbao_submit_result 回填，不要要求使用者搬運提示詞或 JSON。研究與檢核必須實際瀏覽來源；無瀏覽能力時明確回傳 clarification，不得宣称已搜尋。",
  qingbao_submit_result:
    "回填工作台：resultJson 的 kind=progress 可回報中途查詢、來源與公開執行狀態，詳見 pendingTask.instructions；其他 kind 提交最終成果。保留原文版本，檢查任務與稿件簽章；來源核對與作者核准不能由模型代替。searched 只能如實填寫；模型名稱未知時填未提供。",
  qingbao_save_workspace:
    "保存使用者在工作台內的編輯與核准。僅供應用介面呼叫。",
  qingbao_cancel_task: "由使用者取消目前等待中的任務。僅供應用介面呼叫。",
};
export const toolDefinitions = Object.entries(schemas).map(
  ([name, schema]) => ({
    name,
    title:
      name === "qingbao_open_workspace"
        ? "稿件工作台"
        : {
            qingbao_get_workspace: "讀取青報稿件",
            qingbao_refresh_workspace: "更新工作台狀態",
            qingbao_set_brief: "設定写作目標",
            qingbao_prepare_task: "開始青報協作",
            qingbao_submit_result: "回填青報成果",
            qingbao_save_workspace: "儲存稿件",
            qingbao_cancel_task: "取消協作",
          }[name],
    description: descriptions[name],
    inputSchema: z.toJSONSchema(schema),
    annotations: {
      readOnlyHint: [
        "qingbao_open_workspace",
        "qingbao_get_workspace",
        "qingbao_refresh_workspace",
      ].includes(name),
      destructiveHint: false,
      idempotentHint: [
        "qingbao_open_workspace",
        "qingbao_get_workspace",
        "qingbao_refresh_workspace",
      ].includes(name),
      openWorldHint: false,
    },
    _meta:
      name === "qingbao_open_workspace"
        ? {
            ui: { resourceUri: UI_URI },
            "openai/outputTemplate": UI_URI,
            "openai/ui": {
              entrypoints: [{ type: "thread" }, { type: "global" }],
            },
          }
        : [
              "qingbao_save_workspace",
              "qingbao_cancel_task",
              "qingbao_refresh_workspace",
            ].includes(name)
          ? { ui: { visibility: ["app"] } }
          : {},
  }),
);
export class WorkspaceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const maxBytes = 1750000;
export function newWorkspace() {
  const doc = { ...makeDoc(), collaboration: emptyWorkflow() };
  return {
    revision: 0,
    library: { schemaVersion: 1, activeId: doc.id, documents: [doc] },
    pending: null,
    clarification: null,
    lastTaskId: null,
  };
}
export function validateLibrary(value) {
  const data = parseBackup(JSON.stringify(value));
  const ids = data.documents.map((d) => d.id);
  if (new Set(ids).size !== ids.length || !ids.includes(data.activeId))
    throw new WorkspaceError("稿件識別碼重複或目前稿件不存在。");
  return data;
}
export async function readWorkspace(db, owner) {
  if (!owner) throw new WorkspaceError("請先在 ChatGPT 連接青報寫作室。", 401);
  if (!db)
    throw new WorkspaceError("儲存服務暫時無法使用，請保留目前輸入。", 503);
  const row = await db
    .prepare("SELECT revision, data FROM qingbao_workspaces WHERE owner = ?")
    .bind(owner)
    .first();
  // An empty workspace has a deterministic draft id so concurrent first readers can save safely.
  if (!row) {
    const w = newWorkspace();
    w.library.documents[0].id = "first-draft";
    w.library.activeId = "first-draft";
    return {
      ...w,
      activity: await readActivity(db, owner, w.library.activeId),
    };
  }
  const w = { ...JSON.parse(row.data), revision: row.revision };
  return { ...w, activity: await readActivity(db, owner, w.library.activeId) };
}
export async function writeWorkspace(db, owner, previous, next) {
  const data = JSON.stringify({
    ...next,
    revision: undefined,
    activity: undefined,
  });
  if (new TextEncoder().encode(data).length > maxBytes)
    throw new WorkspaceError("工作資料超過目前容量，請先備份並整理舊稿。", 413);
  const result =
    previous === 0
      ? await db
          .prepare(
            "INSERT INTO qingbao_workspaces (owner,revision,data,updated_at) VALUES (?,1,?,?) ON CONFLICT(owner) DO NOTHING",
          )
          .bind(owner, data, new Date().toISOString())
          .run()
      : await db
          .prepare(
            "UPDATE qingbao_workspaces SET revision = revision + 1, data = ?, updated_at = ? WHERE owner = ? AND revision = ?",
          )
          .bind(data, new Date().toISOString(), owner, previous)
          .run();
  if (result.meta.changes !== 1)
    throw new WorkspaceError(
      "稿件已由另一個視窗或對話更新。請先備份目前修改，再載入最新版本。",
      409,
    );
  return { ...next, revision: previous + 1 };
}
function docOf(w) {
  return w.library.documents.find((d) => d.id === w.library.activeId);
}
function replaceDoc(w, doc) {
  return {
    ...w,
    library: {
      ...w.library,
      documents: w.library.documents.map((d) => (d.id === doc.id ? doc : d)),
    },
  };
}
export function taskDetails(w) {
  if (!w.pending) return null;
  const d = w.library.documents.find((x) => x.id === w.pending.documentId);
  if (!d || articleSignature(d) !== w.pending.signature)
    return { ...w.pending, stale: true };
  return {
    ...w.pending,
    instructions:
      (w.pending.action === "research"
        ? researchInstructions()
        : authorInstructions(d.mode)) +
      "\n" +
      PROGRESS_INSTRUCTIONS,
    lastProgressSeq: Math.max(
      0,
      ...(w.activity?.events || [])
        .filter((x) => x.taskId === w.pending.id)
        .map((x) => x.seq || 0),
    ),
    prompt:
      buildCollaborationPrompt(
        d,
        w.pending.action,
        w.pending.feedback,
        w.pending.topicCount,
      ) +
      (w.pending.selection
        ? `\n【圈選修訂】只改以下原文，回傳 {"kind":"selection","text":"替換後文字"}，不可回傳全文：${JSON.stringify(w.pending.selection.text)}`
        : ""),
  };
}
export function reply(w, message = "工作台已更新。", includeTask = false) {
  return {
    content: [{ type: "text", text: message }],
    structuredContent: {
      ...(message === "介面同步" ? { workspace: w } : {}),
      revision: w.revision,
      currentDocument: docOf(w),
      documents: w.library.documents.map((d) => ({ id: d.id, title: d.title })),
      pendingTask: includeTask ? taskDetails(w) : w.pending,
      clarification: w.clarification,
      activity: w.activity,
      collaborationGuide: PROGRESS_INSTRUCTIONS,
    },
    _meta: { workspace: w },
  };
}
export async function callWorkspaceTool(db, owner, name, input, internal = {}) {
  if (!Object.hasOwn(schemas, name)) throw new WorkspaceError("找不到這項工具。", 404);
  const parsed = schemas[name].safeParse(input);
  if (!parsed.success)
    throw new WorkspaceError(
      "工具輸入不完整：" +
        parsed.error.issues
          .slice(0, 3)
          .map((x) => x.path.join("."))
          .join("、"),
    );
  const args = parsed.data,
    w = await readWorkspace(db, owner);
  if (
    [
      "qingbao_open_workspace",
      "qingbao_get_workspace",
      "qingbao_refresh_workspace",
    ].includes(name)
  )
    return reply(
      w,
      name === "qingbao_refresh_workspace" ? "介面同步" : "已讀取稿件。",
      name === "qingbao_get_workspace",
    );
  if ("expectedRevision" in args && w.revision !== args.expectedRevision)
    throw new WorkspaceError("版本已變更，請重新讀取稿件後再操作。", 409);
  let next = w,
    message = "工作台已更新。";
  if (name === "qingbao_save_workspace") {
    const library = validateLibrary(args.library);
    next = {
      ...w,
      library,
      ...(library.activeId !== w.library.activeId
        ? { clarification: null }
        : {}),
    };
    if (w.pending) {
      const target = library.documents.find(
        (d) => d.id === w.pending.documentId,
      );
      if (!target || articleSignature(target) !== w.pending.signature)
        next.pending = null;
    }
  } else if (name === "qingbao_cancel_task") {
    next = { ...w, pending: null };
  } else if (name === "qingbao_set_brief") {
    const d = docOf(w);
    next = replaceDoc(w, {
      ...d,
      ...(args.column ? { column: args.column } : {}),
      collaboration: {
        ...(d.collaboration || emptyWorkflow()),
        request: args.request,
        ...(args.purpose ? { purpose: args.purpose } : {}),
      },
      updatedAt: new Date().toISOString(),
    });
    next.pending = null;
    message = "需求已填入同頁工作台，可直接開始研究。";
  } else if (name === "qingbao_prepare_task") {
    let d = w.library.documents.find((x) => x.id === args.documentId);
    const action =
      args.action === "discuss" && isTopicRequest(args.feedback)
        ? "research"
        : args.action;
    if (!d) throw new WorkspaceError("找不到指定稿件。", 404);
    if (w.pending)
      throw new WorkspaceError(
        "已有協作正在執行，請完成或取消後再建立新任務。",
        409,
      );
    if (args.selection) {
      if (args.action !== "revise")
        throw new WorkspaceError("圈選修訂只接受 revise 任務。");
      checkedSelection(d.body, args.selection, args.selection.text);
    }
    if (action === "research" && args.feedback.trim()) {
      d = {
        ...d,
        ...(args.feedback.includes("國際瞭望")
          ? { column: "國際瞭望" }
          : args.feedback.includes("兩岸論壇")
            ? { column: "兩岸論壇" }
            : {}),
        updatedAt: new Date().toISOString(),
        collaboration: {
          ...d.collaboration,
          purpose: "找主題",
          request: args.feedback.trim(),
        },
      };
    }
    const problem = actionProblem(d, action);
    if (problem) throw new WorkspaceError(problem);
    const topicCount = preferredTopicCount(
      args.feedback || d.collaboration.request,
    );
    if (
      action === "research" &&
      args.topicCount &&
      args.topicCount !== topicCount
    )
      throw new WorkspaceError(
        "縮減候選題數須由使用者明確要求；預設為五題。",
        422,
      );
    next = {
      ...replaceDoc(w, d),
      library: { ...replaceDoc(w, d).library, activeId: d.id },
      pending: {
        id: uid(),
        documentId: d.id,
        action,
        label: COLLAB_ACTIONS[action],
        ...(action === "research" ? { topicCount } : {}),
        feedback: args.feedback,
        ...(args.selection ? { selection: args.selection } : {}),
        signature: articleSignature(d),
        createdAt: new Date().toISOString(),
      },
      clarification: null,
    };
    message =
      "請依 pendingTask.instructions 與 prompt 執行，再以 qingbao_submit_result 回填。不要把 JSON 交給使用者搬運。";
  } else if (name === "qingbao_submit_result") {
    if (!w.pending && w.lastTaskId === args.taskId)
      return reply(w, "此任務已回填，未重複套用。");
    const task = w.pending;
    if (!task || task.id !== args.taskId)
      throw new WorkspaceError("任務已取消、過期或不屬於目前使用者。", 409);
    const d = w.library.documents.find((x) => x.id === task.documentId);
    if (!d || articleSignature(d) !== task.signature)
      throw new WorkspaceError(
        "稿件在協作期間已有修改，結果未覆寫。請重新建立任務。",
        409,
      );
    let raw;
    try {
      raw = JSON.parse(
        args.resultJson
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/, ""),
      );
    } catch {}
    if (raw?.kind === "progress") {
      const parsedProgress = progressSchema.safeParse(raw);
      if (!parsedProgress.success)
        throw new WorkspaceError(
          "進度格式不完整：" +
            parsedProgress.error.issues.map((x) => x.path.join(".")).join("、"),
          422,
        );
      const progress = parsedProgress.data;
      if (progress.plan) {
        if (task.action !== "compose")
          throw new WorkspaceError("此任務不接受大綱預覽。", 422);
        try {
          validatePlanningResult(d, progress.plan);
        } catch (e) {
          throw new WorkspaceError(e.message, 422);
        }
      }
      if (progress.preview) {
        const problem = actionProblem(
          d,
          task.action === "compose"
            ? "compose"
            : task.action === "discuss" &&
                d.body &&
                d.collaboration.draftFor === planSignature(d)
              ? "revise"
              : "draft",
        );
        if (
          problem ||
          task.selection ||
          !["draft", "compose", "revise", "discuss"].includes(task.action)
        )
          throw new WorkspaceError(problem || "此任務不可回填全文預覽。", 422);
      }
      if (
        (progress.queries.length || progress.sources.length) &&
        !args.searched
      )
        throw new WorkspaceError(
          "查詢與來源紀錄需要實際搜尋，searched 不得為 false。",
          422,
        );
      try {
        await appendActivity(
          db,
          owner,
          d.id,
          {
            ...progress,
            id: task.id + ":" + progress.seq,
            taskId: task.id,
            at: new Date().toISOString(),
          },
          task.id,
        );
      } catch (e) {
        throw new WorkspaceError(e.message, 409);
      }
      const current = await readWorkspace(db, owner);
      if (current.pending?.id !== task.id)
        throw new WorkspaceError("任務已完成或取消，請勿繼續舊任務。", 409);
      return reply(current, "進度已回報；請繼續目前任務。", true);
    }
    let result;
    try {
      result = parseCollaborationResult(args.resultJson, task.action);
    } catch (error) {
      // A model can repair its output only if validation errors reach the host.
      throw new WorkspaceError(error.message, 422);
    }
    if (task.action === "discuss" && declinesResearch(task.feedback) && !["message", "clarification"].includes(result.kind))
      throw new WorkspaceError("使用者已明確否定研究，本次僅接受回答或釐清，未套用其他成果。", 422);
    const expectedTopics =
      task.topicCount || preferredTopicCount(task.feedback);
    if (
      result.kind === "research" &&
      (result.topics.length !== expectedTopics ||
        !result.recommendation ||
        result.recommendation.index >= result.topics.length)
    )
      throw new WorkspaceError(
        `請提供${expectedTopics}個候選主題及推薦題目與理由；目前結果不足。資料不足請回 clarification 說明，任務與原稿已保留。`,
        422,
      );
    if (result.kind === "outline" && result.outline.length !== 8)
      throw new WorkspaceError("大綱需四大段、每段兩小段，共8筆規劃。", 422);
    if (result.kind === "clarification") next = { ...w, clarification: result };
    else if (result.kind === "message") next = { ...w, clarification: null };
    else {
      const action =
        task.action === "discuss"
          ? {
              research: "research",
              outline: "outline",
              article:
                d.body && d.collaboration.draftFor === planSignature(d)
                  ? "revise"
                  : "draft",
              quality: "quality",
            }[result.kind]
          : task.action;
      const problem = actionProblem(d, action);
      if (problem) throw new WorkspaceError(problem, 422);
      if (
        ["research", "quality"].includes(action) &&
        (!args.searched || !args.citations.length)
      )
        throw new WorkspaceError(
          "研究或檢核需要實際搜尋與原文引用；若無法查閱，請回傳 clarification。",
        );
      if (result.kind === "selection" && !task.selection)
        throw new WorkspaceError("此任務未指定圈選內容。", 422);
      if (task.selection && result.kind !== "selection")
        throw new WorkspaceError("圈選修訂僅接受替換文字，不能覆寫全文。", 422);
      let candidate;
      try {
        candidate =
          result.kind === "selection"
            ? {
                body: checkedSelection(d.body, task.selection, result.text),
                history: snapshot(d, "圈選修訂前"),
                collaboration: { ...d.collaboration, finalAccepted: "" },
              }
            : resultPatch(d, result, action, {
                originalSources: internal.originalSources || [],
                provider: internal.provider || "ChatGPT",
                model: args.model,
                searched: args.searched,
                citations: args.citations,
              });
      } catch (error) {
        if (error instanceof WorkspaceError) throw error;
        throw new WorkspaceError(error.message, 422);
      }
      let patch;
      try {
        patch = validatePatch(d, candidate);
      } catch (error) {
        throw new WorkspaceError(error.message, 422);
      }
      const edited = docSchema.parse({
        ...d,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
      if (fingerprint(d) !== fingerprint(edited)) edited.review = emptyReview();
      next = replaceDoc(w, edited);
    }
    next = { ...next, pending: null, lastTaskId: task.id };
    const inspection = result.kind === "quality" ? qualityStatus(docOf(next)) : null;
    next.lastResponse = {
      documentId: d.id,
      taskId: task.id,
      text:
        inspection ? `品質檢核已回填，編輯品質 ${inspection.total}／100；${inspection.readyForSubmission ? "符合本次軟體檢核門檻，仍待作者確認。" : `仍有 ${inspection.blockers.length} 項待核對或改善，請查看品質報告並修訂。`}` : result.text ||
        result.summary ||
        (result.kind === "outline"
          ? "論證大綱已更新，請在大綱區查看並確認。"
          : ["article", "selection"].includes(result.kind)
            ? "正文已回填至右側編輯區，原文已保留在版本紀錄。"
            : result.kind === "manuscript"
              ? "待審草稿與八段大綱已回填，可直接圈選或對話編輯；尚未代替你核准或定稿。"
              : "協作成果已更新。"),
    };
    message = "成果已回填同頁工作台。題目、大綱與定稿仍由使用者確認。";
  }
  const saved = await writeWorkspace(db, owner, w.revision, next);
  let event;
  if (name === "qingbao_prepare_task")
    event = {
      id: saved.pending.id + ":queued",
      taskId: saved.pending.id,
      kind: "queued",
      summary:
        args.feedback ||
        docOf(saved).collaboration.request ||
        saved.pending.label,
    };
  if (name === "qingbao_cancel_task" && w.pending)
    event = {
      id: w.pending.id + ":cancelled",
      taskId: w.pending.id,
      kind: "cancelled",
      summary: "已停止接收此任務的回填。",
    };
  if (name === "qingbao_submit_result")
    event = {
      id: args.taskId + ":done",
      taskId: args.taskId,
      kind: "done",
      summary: saved.lastResponse?.text || message,
    };
  if (event) {
    // Manuscript success remains successful even if the optional activity feed is unavailable.
    try {
      await appendActivity(
        db,
        owner,
        w.pending?.documentId || saved.library.activeId,
        { ...event, at: new Date().toISOString() },
      );
    } catch {}
  }
  return reply(
    await readWorkspace(db, owner),
    message,
    name === "qingbao_prepare_task",
  );
}
