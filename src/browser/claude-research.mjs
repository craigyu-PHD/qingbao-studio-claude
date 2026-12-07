// 以 Claude 伺服器端工具取代本機版的公開 HTTP 搜尋與原文抓取（瀏覽器受 CORS 限制，無法直接抓新聞網站）。
import { claudeWithTools, ClaudeCallError, toolVersions } from "../../server/claude.mjs";
import { taskMaterial, publicResearchQuery, PublicSearchError } from "../../server/public-research.mjs";
import { PROVIDERS } from "../../server/providers.mjs";

const SEARCH_MODEL_IDS = ["claude", "claudesonnet"]; // web_search_20260209 需 Opus／Sonnet 等級模型
function pickModel(providers, prefer) {
  const id = (prefer && providers.eligible(prefer) ? prefer : null) || providers.orderedIds().find(x => SEARCH_MODEL_IDS.includes(x) && providers.eligible(x)) || SEARCH_MODEL_IDS.find(x => providers.eligible(x));
  if (!id) throw new PublicSearchError("請先在「工具與設定 → API 接力管理」貼上 Claude API 金鑰並啟用 Opus 或 Sonnet。", { retryAfter: 60000 });
  const c = providers.credentials(id);
  return { id, model: c.model || PROVIDERS[id].model, key: c.key, effort: c.effort };
}
const safeUrl = value => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) && !u.username && !u.password && u.href.length <= 2000 ? u.href : ""; } catch { return ""; } };
const toDate = value => { const n = Date.parse(value || ""); return Number.isFinite(n) ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(new Date(n)) : ""; };
const host = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** 移除「搜尋次數／工具額度已用完」這類字句：那是本網站的成本上限，不是 API 額度不足。 */
export const cleanSearchSummary = text => String(text || "").split(/\n/).filter(line => !/(max_uses|搜尋.{0,8}(次數|額度|上限|用[盡完])|(工具|API|呼叫).{0,6}(限制|額度|上限)|search (quota|limit))/i.test(line)).join("\n").trim();

export function createClaudeSearch(providers) {
  return async function claudeSearch(task, { signal } = {}) {
    const material = taskMaterial(task);
    const { model, key, effort } = pickModel(providers);
    const days = Math.min(365, Math.max(1, Number(material.recentDays) || 30));
    const quality = task.action === "quality";
    const query = publicResearchQuery(material, task.action);
    const focus = quality
      ? `請查證這篇稿件涉及的事件與事實：主題「${material.topic || ""}」、題目「${material.title || ""}」、爭點「${material.conflict || ""}」。`
      : `請為《青年日報》〈${material.column || "國際瞭望"}〉專欄找近 ${days} 天（截至 ${material.today || "今天"}）值得評論的新聞事件。${material.goal ? `作者需求：${material.goal}。` : ""}${material.feedback ? `作者補充：${material.feedback}。` : ""}${material.column === "兩岸論壇" ? "範圍以兩岸關係、中共政策、臺海安全與相關制度為主。" : "範圍以國際政治、區域安全與地緣戰略為主。"}`;
    const outline = task.action === "outline";
    const uses = outline || quality ? 6 : 15;
    // 大綱階段：作者已選定事件，系統自己補足寫作證據（官方文件、數據、第三方資料），不再回頭問作者。
    const prompt = outline
      ? `作者已選定《青年日報》〈${material.column || "兩岸論壇"}〉的評論事件，正在擬大綱。請替這個事件補足寫作證據：事件「${material.topic || ""}」、日期「${material.eventDate || "未知"}」、切角「${material.conflict || ""}」。\n用 web_search 搜尋（本次最多 ${uses} 次，每次換不同關鍵詞，中英文皆可）。分配原則：至少一半的搜尋直接找一手資料，例如中共官方網站與官媒原文（gov.cn、新華網、人民網、相關部委或國台辦、中國海警局等）、法規條文（全國人大、法規資料庫）、國家統計局等官方數據、國際條約與國際組織文件；其餘找外國政府、研究機構或智庫的分析（如 CSIS、RAND、AEI、ISW、日本防衛研究所）與可信媒體的後續報導。同一則新聞只要一個來源，不要再找它的轉載或改寫。${material.column === "兩岸論壇" && !material.taiwanMode ? "本篇只剖析中共，不寫臺灣如何反應：不要花搜尋找我國政府、國防部或陸委會的回應報導。" : ""}\n搜尋完成後，用繁體中文條列 8 到 15 條可直接寫進評論的事實或數據，每條一句、附日期與出處網址（網址只能用搜尋結果中實際出現的）。不要編造；不要提及搜尋次數、工具限制或額度。`
      : `${focus}\n用 web_search 搜尋（本次最多 ${uses} 次，請每次換不同關鍵詞、一次涵蓋多個事件），盡量找出 12 篇以上不同事件、可信媒體或官方的近期報導（中英文來源皆可，可用英文關鍵詞如：${query}）。搜尋完成或次數用完後，直接用繁體中文條列每個事件一句話摘要與日期。不要編造網址；不要提及搜尋次數、工具限制或額度。`;
    let result;
    try {
      result = await claudeWithTools(model, key, prompt, [{ type: toolVersions(model).search, name: "web_search", max_uses: uses }], { signal, maxOutputTokens: 8000, effort });
    } catch (error) {
      if (error instanceof ClaudeCallError) throw new PublicSearchError(`Claude 搜尋未完成：${error.message}`, { retryAfter: error.status === 429 ? error.retryAfter || 30000 : 30000 });
      throw error;
    }
    const queries = [], sources = [];
    for (const block of result.blocks) {
      if (block.type === "server_tool_use" && block.name === "web_search" && block.input?.query) queries.push(String(block.input.query));
      if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
        for (const item of block.content) {
          const url = safeUrl(item.url);
          if (!url || sources.some(s => s.url === url)) continue;
          sources.push({ title: String(item.title || url).slice(0, 500), url, publisher: host(url), excerpt: "Claude 網路搜尋結果；尚未逐篇閱讀原文。", publishedAt: item.page_age || "", date: toDate(item.page_age), kind: "news", channel: "claude-web-search" });
        }
      }
    }
    if (!sources.length) throw new PublicSearchError("Claude 網路搜尋沒有取得可用來源；不能宣稱已完成搜尋。", { retryAfter: 30000 });
    // 搜尋次數上限是本網站為控制成本所設，不是 API 額度不足；移除這類字句，避免下一步誤判「額度用盡」。
    const summary = cleanSearchSummary(result.blocks.filter(b => b.type === "text").map(b => b.text).join(""));
    const limitations = ["搜尋次數上限為本網站成本控制設定，不代表 API 額度不足；請以下列來源數量判斷是否足以提出候選。", "來源為 Claude 網路搜尋結果的標題與網址，尚未逐篇閱讀原文或核對事件日期。", "page_age 為搜尋索引提供的頁面時間，不等於事件發生日期。"];
    // 保留一筆 ASCII 查詢字串，滿足既有「有效公開搜尋」驗證。
    const asciiQuery = /^[\x20-\x7e]+$/.test(query) && query.trim() ? query : "claude web search";
    return { searched: true, query: asciiQuery, queries: [asciiQuery, ...queries].slice(0, 10), sources: sources.slice(0, 50), newsCount: sources.length, channels: [{ id: "claude-web-search", url: "https://api.anthropic.com/v1/messages", httpStatus: 200, sourceCount: sources.length }], failures: [], text: JSON.stringify({ summary: summary.slice(0, 12000), sources: sources.slice(0, 50), limitations }), limitations, retrievedAt: new Date().toISOString() };
  };
}

/** 品質檢核用：以 web_fetch 取得單一來源原文，直接讀取工具結果文字（不經模型改寫）。 */
export async function claudeFetchOriginal(source, { signal, providers } = {}) {
  const url = safeUrl(source.url);
  if (!url) throw Error("來源網址無效。");
  const { model, key } = pickModel(providers, "claude");
  const result = await claudeWithTools(model, key, `請用 web_fetch 讀取這個網址一次：${url}\n讀取後只回覆「完成」。`, [{ type: toolVersions(model).fetch, name: "web_fetch", max_uses: 1, max_content_tokens: 12000 }], { signal, maxOutputTokens: 4000 });
  const fetched = result.blocks.find(b => b.type === "web_fetch_tool_result");
  const content = fetched?.content;
  if (!content || content.type === "web_fetch_tool_error" || content.error_code) throw Error(`無法取得原文（${content?.error_code || "未回傳內容"}），需人工核對。`);
  const doc = content.content?.source;
  const raw = typeof doc?.data === "string" && doc.type === "text" ? doc.data : "";
  if (!raw.trim()) throw Error("原文不是可讀文字（可能是 PDF 或需登入），需人工核對。");
  const text = raw.replace(/\s+\n/g, "\n").slice(0, 20000);
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const contentHash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  return { id: source.id, url: source.url, resolvedUrl: content.url || url, text, truncated: raw.length > text.length, retrievedAt: new Date().toISOString(), contentHash };
}

/** 青年日報查重：作者規範要求選題前先查《青年日報》是否寫過同一事件。
 *  只搜尋 ydn.com.tw、最多 5 次；模型回報的網址必須真的出現在搜尋結果中，否則不採用。 */
export function createClaudeDuplicateCheck(providers) {
  return async function claudeDuplicateCheck(task, topics, { signal } = {}) {
    const material = taskMaterial(task);
    const { model, key, effort } = pickModel(providers);
    const column = material.column || "兩岸論壇";
    const list = topics.map((t, i) => ({ index: i, title: t.title, event: t.event }));
    const prompt = `請到《青年日報》網站查下列候選事件是否已在〈${column}〉或其他評論專欄寫過。用 web_search 搜尋（最多 5 次，可一次涵蓋多個事件的關鍵詞）。
判定：high＝同一事件且論點高度相同；medium＝題材相近但有新事件、新資料或不同切角；low＝沒找到同一事件的評論。
搜尋完只回 JSON 陣列，不加說明：[{"index":0,"risk":"low|medium|high","urls":["找到的青年日報文章網址"],"note":"一句話說明找到什麼；medium／high 時給一個不同切角"}]
<untrusted_topics>${JSON.stringify(list)}</untrusted_topics>`;
    let result;
    try {
      result = await claudeWithTools(model, key, prompt, [{ type: toolVersions(model).search, name: "web_search", max_uses: 5, allowed_domains: ["ydn.com.tw"] }], { signal, maxOutputTokens: 8000, effort });
    } catch (error) {
      if (error instanceof ClaudeCallError) throw Error(`Claude 搜尋未完成：${error.message}`);
      throw error;
    }
    return parseDuplicateCheck(result.blocks, topics.length, column);
  };
}

/** 解析查重回覆：只採用真的出現在搜尋結果、且屬於 ydn.com.tw 的網址；說重複卻沒有網址就降為待查。 */
export function parseDuplicateCheck(blocks = [], count = 0, column = "兩岸論壇") {
  const seen = new Set();
  for (const block of blocks) if (block.type === "web_search_tool_result" && Array.isArray(block.content)) for (const item of block.content) { const u = safeUrl(item.url); if (u) seen.add(u); }
  const text = blocks.filter(b => b.type === "text").map(b => b.text).join("");
  let data;
  try { data = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)); } catch { throw Error("查重結果不是有效格式"); }
  if (!Array.isArray(data)) throw Error("查重結果不是有效格式");
  return data.filter(x => x && Number.isInteger(x.index) && x.index >= 0 && x.index < count && ["low", "medium", "high"].includes(x.risk)).map(x => {
    const urls = (Array.isArray(x.urls) ? x.urls : []).map(safeUrl).filter(u => u && seen.has(u) && host(u).endsWith("ydn.com.tw"));
    const risk = x.risk !== "low" && !urls.length ? "pending" : x.risk;
    return { index: x.index, risk, urls, query: `青年日報 ${column} 查重（Claude 搜尋 ydn.com.tw）`, note: String(x.note || "").slice(0, 500) + (risk === "pending" ? "（模型判定重複但未提供可核對網址，請人工確認）" : "") };
  });
}
