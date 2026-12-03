// Both modes use their same-origin API; cloud is opt-in at build time.
export const cloud = import.meta.env?.VITE_QINGBAO_CLOUD === "1";
// GitHub Pages 版：整個後端在瀏覽器內執行，直接呼叫 Claude API（金鑰只存在本機瀏覽器）。
export const browserMode = !cloud && globalThis.__QINGBAO_BROWSER__ === true; // 由 vite.config define 注入
let browserTransport;
const transport = async (path, init) => {
  if (!browserMode) return fetch(path, init);
  browserTransport ||= import("../browser/api.mjs").then(m => m.browserFetch);
  return (await browserTransport)(path, init);
};
export const SESSION_EXPIRED_EVENT = "qingbao-session-expired";
let hostIdentity = null;
export function setHostIdentity(user) {
  hostIdentity = user ? { id: user.id, role: user.role, displayName: user.displayName, username: user.username, authMethod: user.authMethod } : null;
  initialization = undefined;
}
export function getHostIdentity() { return hostIdentity; }
export function recoveryStorageKey(identity = hostIdentity, cloudMode = cloud) {
  if (!cloudMode) return "qingbao-standalone-unsaved-v1";
  return identity?.id ? `qingbao-cloud-unsaved-v1:${encodeURIComponent(identity.id)}` : null;
}
export function recoveryStorageKeys(identity = hostIdentity, cloudMode = cloud) {
  const key = recoveryStorageKey(identity, cloudMode);
  return key ? [key, ...(cloudMode && identity?.role === "owner" ? ["qingbao-cloud-unsaved-v1"] : [])] : [];
}
export function readRecovery(storage, identity = hostIdentity, cloudMode = cloud) {
  for (const key of recoveryStorageKeys(identity, cloudMode)) {
    const raw = storage.getItem(key);
    if (raw) return raw;
  }
  return null;
}
export function resetHostSession() { initialization = undefined; }
function sessionExpired() {
  initialization = undefined;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}
export const embedded = false;
let initialization;
const listeners = new Set();

async function json(path, { method = "GET", body } = {}, csrfRetried = false) {
  const requestIdentity = hostIdentity?.id;
  const headers = {};
  if (cloud && requestIdentity) headers["x-qingbao-identity"] = requestIdentity;
  if (method !== "GET") {
    const health = await initializeHost();
    headers["content-type"] = "application/json";
    headers["x-csrf-token"] = health.csrfToken;
  }
  let response;
  try {
    response = await transport(path, {
      method,
      headers,
      credentials: "same-origin",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (cause) {
    const error = new Error(cloud ? "無法連接網路服務，請確認網路連線；目前稿件已保留。" : "無法連接本機服務，請確認青報寫作室仍在執行。");
    error.code = cloud ? "CLOUD_UNCONFIRMED" : "LOCAL_UNCONFIRMED";
    error.cause = cause;
    throw error;
  }
  if (cloud && requestIdentity !== hostIdentity?.id) {
    const error = new Error("身分已切換，先前工作台的回應已停止。");
    error.code = "CLOUD_IDENTITY_CHANGED";
    throw error;
  }
  if (cloud && response.status === 401) {
    sessionExpired();
    const error = new Error("登入已失效，請重新登入；目前稿件與未儲存修改已保留。");
    error.code = "CLOUD_SESSION_EXPIRED";
    error.status = 401;
    throw error;
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(cloud ? "網路服務回傳格式錯誤，請保留目前輸入。" : "本機服務回傳格式錯誤，請保留目前輸入。");
  }
  if (cloud && requestIdentity !== hostIdentity?.id) {
    const error = new Error("身分已切換，先前工作台的回應已停止。");
    error.code = "CLOUD_IDENTITY_CHANGED";
    throw error;
  }
  if (!response.ok) {
    // The CSRF middleware rejects this request before running its handler. Retry only that explicit rejection.
    if (response.status === 403 && method !== "GET" && !csrfRetried && typeof data?.error === "string" && data.error.includes("CSRF 驗證失敗")) {
      initialization = undefined;
      return json(path, { method, body }, true);
    }
    // A probe's typed rejection is its result, not a generic transport failure.
    if (method === "POST" && /^\/api\/providers\/[^/]+\/test$/.test(path) && data?.test && typeof data.test.status === "string") return data;
    const error = new Error(data?.error || (cloud ? "網路操作未完成。" : "本機操作未完成。"));
    error.code = cloud ? "CLOUD_REJECTED" : "LOCAL_REJECTED";
    error.status = response.status;
    if (response.status === 403) initialization = undefined;
    throw error;
  }
  return data;
}

export async function initializeHost() {
  if (!initialization) {
    initialization = (async () => {
      const health = await json("/api/health");
      if (!health?.ok || !health.csrfToken)
        throw new Error(cloud ? "網路服務尚未就緒，請稍後重試；目前輸入已保留。" : "本機服務尚未就緒，請重新載入工作台。");
      if (cloud && health.user && hostIdentity?.id !== health.user.id) {
        sessionExpired();
        const error = new Error("登入身分已變更，請重新登入；目前修改已保留。");
        error.code = "CLOUD_SESSION_EXPIRED";
        throw error;
      }
      return health;
    })().catch((error) => {
      initialization = undefined;
      throw error;
    });
  }
  return initialization;
}

export function onToolResult(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function callTool(name, args = {}) {
  let result = await json("/api/tool", {
    method: "POST",
    body: { name, arguments: args },
  });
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
      throw Error("工作台版本在同步期間變更，已保留目前修改；請更新工作台後重試。");
    result = { ...result, _meta: { ...result._meta, workspace: snapshot } };
  }
  listeners.forEach((fn) => fn(result));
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
  if (!task?.id) throw Error(cloud ? "任務識別碼缺失，尚未啟動網路任務。" : "任務識別碼缺失，尚未啟動本機任務。");
  return json("/api/jobs", { method: "POST", body: { taskId: task.id } });
}

export const getJobs = () => json("/api/jobs");
export const cancelJob = (id) =>
  json(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST" });
export const resumeJob = (id) =>
  json(`/api/jobs/${encodeURIComponent(id)}/resume`, { method: "POST" });
export const getProviders = () => json("/api/providers");
export const testProviderConnection = (id) => json(`/api/providers/${encodeURIComponent(id)}/test`, { method: "POST", body: {} });
export const saveProviders = (keys, freeTierConfirmed = false, options = {}) =>
  json("/api/providers", {
    method: "PUT",
    body: { keys, freeTierConfirmed, ...options },
  });

export const unlockProviders = (pin, remember = false) => json("/api/providers/unlock", { method: "POST", body: { pin, remember } });
export const forgetDevice = () => json("/api/providers/forget-device", { method: "POST", body: {} });
export const verifyArchive = (token, repo) => json("/api/archive/verify", { method: "POST", body: { token, repo } });
export const listArchive = () => json("/api/archive");
export const readArchive = (path) => json("/api/archive/read", { method: "POST", body: { path } });
export const saveToArchive = (doc, markdown, model = "") => json("/api/archive/save", { method: "POST", body: { doc: { id: doc.id, title: doc.title, body: doc.body }, markdown, model } });
export const listModels = (key) => json("/api/providers/models", { method: "POST", body: key ? { key } : {} });
export const lockProviders = () => json("/api/providers/lock", { method: "POST", body: {} });

export const saveLocalExport = (body) => {
  if (cloud || browserMode) throw new Error("網路版請使用瀏覽器匯出文件。");
  return json("/api/exports", {method:"POST",body});
};

// The local API owns the model context and page size.
export function updateContext() {}
export async function expandWorkspace() {
  if (document.fullscreenElement) return document.exitFullscreen?.();
  return document.documentElement.requestFullscreen?.();
}
