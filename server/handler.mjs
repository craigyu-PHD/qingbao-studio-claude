import {
  callWorkspaceTool,
  toolDefinitions,
  UI_URI,
  WorkspaceError,
} from "./workspace.mjs";
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
export async function handleRequest(request, env, { html = "", assets } = {}) {
  const path = new URL(request.url).pathname;
  if (path !== "/mcp" && path !== "/api/tool") {
    if (request.method !== "GET")
      return new Response("Method not allowed", { status: 405 });
    if (path === "/health") return json({ ok: true, version: "4.0.0" });
    if (assets) return assets.fetch(request);
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }
  if (request.method !== "POST")
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: "POST" },
    });
  if (!request.headers.get("content-type")?.includes("application/json"))
    return json({ error: "需要 JSON 請求。" }, 415);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return json({ error: "不允許跨網站請求。" }, 403);
  if (Number(request.headers.get("content-length") || 0) > 2000000)
    return json({ error: "請求過大。" }, 413);
  let data;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 2000000)
      return json({ error: "請求過大。" }, 413);
    data = JSON.parse(raw);
  } catch {
    return json({ error: "無法解析請求。" }, 400);
  }
  const rpc = path === "/mcp",
    id = data.id ?? null;
  try {
    if (rpc) {
      if (data.jsonrpc !== "2.0" || typeof data.method !== "string")
        return json(
          {
            jsonrpc: "2.0",
            id,
            error: { code: -32600, message: "Invalid Request" },
          },
          400,
        );
      if (data.method === "notifications/initialized")
        return new Response(null, { status: 202 });
      let result;
      if (data.method === "initialize")
        result = {
          protocolVersion: [
            "2026-07-28",
            "2025-11-25",
            "2025-06-18",
            "2025-03-26",
            "2024-11-05",
          ].includes(data.params?.protocolVersion)
            ? data.params.protocolVersion
            : "2025-11-25",
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: "qingbao-writing-studio", version: "4.0.0" },
          instructions:
            "使用者詢問青報寫作時先 qingbao_open_workspace 開啟同頁工作台。先讀取目前版本，以 discuss 任務回答一般問題，或按需求選研究/大綱/撰稿任務。執行中依 pendingTask.instructions 用 qingbao_submit_result 的 kind=progress 回報實際查詢、來源與公開進展，最後回填正式成果；不可代替作者核准。",
        };
      else if (data.method === "ping") result = {};
      else if (data.method === "tools/list")
        result = { tools: toolDefinitions };
      else if (data.method === "resources/list")
        result = {
          resources: [
            {
              uri: UI_URI,
              name: "青報稿件工作台",
              mimeType: "text/html;profile=mcp-app",
            },
          ],
        };
      else if (data.method === "resources/templates/list")
        result = { resourceTemplates: [] };
      else if (data.method === "resources/read") {
        if (
          ![
            UI_URI,
            "ui://qingbao/workspace-v5-2.html",
            "ui://qingbao/workspace-v6.html",
            "ui://qingbao/workspace-v7.html",
            "ui://qingbao/workspace-v7-1.html",
            "ui://qingbao/workspace-v5.html",
            "ui://qingbao/workspace-v4-2.html",
            "ui://qingbao/workspace-v4-1.html",
            "ui://qingbao/workspace-v4.html",
            "ui://qingbao/workspace-v2.html",
          ].includes(data.params?.uri)
        )
          throw new WorkspaceError("找不到資源。", 404);
        result = {
          contents: [
            {
              uri: UI_URI,
              mimeType: "text/html;profile=mcp-app",
              text: html,
              _meta: {
                ui: {
                  prefersBorder: false,
                  csp: { connectDomains: [], resourceDomains: [] },
                },
                "openai/ui": {
                  availableDisplayModes: ["inline", "fullscreen"],
                  preferredDisplayMode: "fullscreen",
                },
                "openai/widgetDescription":
                  "青報的研究、證據、大綱、正文、品質與匯出工作台。結果直接回填；保留作者核准。",
              },
            },
          ],
        };
      } else if (data.method === "tools/call") {
        const owner = request.headers.get("oai-authenticated-user-id");
        if (!owner)
          throw new WorkspaceError(
            "請在 ChatGPT 連接青報寫作室後再讀取稿件。",
            401,
          );
        result = await callWorkspaceTool(
          env.DB,
          owner,
          data.params?.name,
          data.params?.arguments || {},
        );
      } else
        return json({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: "Method not found" },
        });
      return json({ jsonrpc: "2.0", id, result });
    }
    const owner = request.headers.get("oai-authenticated-user-id");
    if (!owner)
      throw new WorkspaceError(
        "請先登入網站，或從 ChatGPT 開啟青報寫作室。",
        401,
      );
    return json(
      await callWorkspaceTool(env.DB, owner, data.name, data.arguments || {}),
    );
  } catch (e) {
    const known = e instanceof WorkspaceError,
      status = known ? e.status : 503,
      message = known
        ? e.message
        : "儲存服務暫時無法使用。輸入已保留，請稍後重試。";
    if (!known) console.error("qingbao_request_failed", e?.name);
    if (rpc && status !== 401 && status !== 403)
      return json({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: message }],
          structuredContent: { error: message, status },
        },
      });
    return json({ error: message, status }, status);
  }
}
