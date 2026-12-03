// MCP Apps postMessage bridge. No authentication token enters the iframe.
let requestId = 0,
  initialization;
const pending = new Map(),
  listeners = new Set();
export const embedded =
  typeof window !== "undefined" && window.parent !== window;
if (typeof window !== "undefined")
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") return;
    const data = event.data;
    if (data.id !== undefined && pending.has(data.id)) {
      const p = pending.get(data.id);
      clearTimeout(p.timer);
      pending.delete(data.id);
      if (data.error) {
        const error = new Error(data.error.message);
        error.code = "HOST_REJECTED";
        p.reject(error);
      } else p.resolve(data.result);
    }
    if (data.method === "ui/notifications/tool-result")
      listeners.forEach((fn) => fn(data.params));
  });
export function request(method, params = {}) {
  if (!embedded)
    return Promise.reject(new Error("請從 ChatGPT 對話開啟工作台。"));
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(() => {
      pending.delete(id);
      const error = new Error("ChatGPT 連接逾時。請保留修改並重新開啟工作台。");
      error.code = "HOST_TIMEOUT";
      reject(error);
    }, 20000);
    pending.set(id, { resolve, reject, timer });
    window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
  });
}
export async function initializeHost() {
  if (!embedded) return false;
  if (!initialization)
    initialization = request("ui/initialize", {
      appInfo: { name: "qingbao-writing-studio", version: "8.0.0" },
      appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
      protocolVersion: "2026-01-26",
    })
      .then((result) => {
        window.parent.postMessage(
          {
            jsonrpc: "2.0",
            method: "ui/notifications/initialized",
            params: {},
          },
          "*",
        );
        return result;
      })
      .catch((error) => {
        initialization = undefined;
        throw error;
      });
  return initialization;
}
export function onToolResult(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export async function callTool(name, args = {}) {
  let result;
  if (embedded) {
    await initializeHost();
    result = await request("tools/call", { name, arguments: args });
  } else {
    const response = await fetch("/api/tool", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, arguments: args }),
    });
    result = await response.json();
    if (!response.ok) throw new Error(result.error || "無法讀取稿件。");
  }
  if (result?.isError)
    throw new Error(
      result.structuredContent?.error ||
        result.content?.find((c) => c.type === "text")?.text ||
        "操作未完成。",
    );
  if (
    name !== "qingbao_refresh_workspace" &&
    !workspaceOf(result) &&
    result?.structuredContent?.currentDocument
  ) {
    const snapshot = workspaceOf(await callTool("qingbao_refresh_workspace"));
    if (!snapshot || snapshot.revision !== result.structuredContent.revision)
      throw Error(
        "工作台版本在同步期間變更，已保留本機修改；請更新工作台後重試。",
      );
    result = { ...result, _meta: { ...result._meta, workspace: snapshot } };
  }
  return result;
}
export function workspaceOf(result) {
  return (
    result?._meta?.workspace ||
    result?.toolResponseMetadata?.workspace ||
    result?.toolResponseMetadata?.mcp_tool_result?._meta?.workspace ||
    result?.structuredContent?.workspace ||
    null
  );
}
export async function sendTaskMessage(task) {
  await initializeHost();
  await request("ui/message", {
    role: "user",
    content: [
      {
        type: "text",
        text:
          "請完成青報工作台的「" +
          task.label +
          "」任務（" +
          task.id +
          "）。先使用 qingbao_get_workspace 取得最新待辦；以其中本次 feedback 與 prompt 為準，不照舊稿測試指令執行。先以 progress 回報已收到需求及範圍，再查閱。執行過程依 pendingTask.instructions，以 kind=progress 回報實際查詢、找到的來源與公開進展，讓同一頁工作台即時呈現。完成後使用 qingbao_submit_result 直接回填。若資料不足請回填 clarification，並在對話詢問。",
      },
    ],
  });
}
export function updateContext(w) {
  if (!embedded) return;
  const d = w.library.documents.find((x) => x.id === w.library.activeId);
  request("ui/update-model-context", {
    content: [
      {
        type: "text",
        text:
          "目前青報稿件：" +
          (d.title || "未命名稿件") +
          "；documentId=" +
          d.id +
          "；revision=" +
          w.revision +
          "。操作前讀取工作台；不可代替作者核准。",
      },
    ],
  }).catch(() => {});
}

export async function expandWorkspace() {
  await initializeHost();
  return request("ui/request-display-mode", { mode: "fullscreen" });
}
