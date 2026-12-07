// 即時活動串流：Claude 呼叫層把「搜尋、讀取、思考、撰寫」事件丟進來，對話視窗訂閱後即時顯示。
// 只在記憶體，不寫入儲存（避免每個字都寫 localStorage 拖慢速度）。
const listeners = new Set();
let state = blank();

function blank() { return { active: false, model: "", effort: "", startedAt: 0, thinking: 0, text: 0, tail: "", calls: 0, steps: [], output: 0, lastAt: 0, tools: false, searches: 0, found: 0, reads: 0, pulse: "" }; }
const step = (s, icon, label) => ({ ...s, steps: [...s.steps, { icon, label, at: Date.now() }].slice(-12) });

export function publishLive(e) {
  let s = state;
  if (e.type === "start") {
    s = { ...s, active: true, model: e.model, effort: e.effort, startedAt: s.active ? s.startedAt : e.at, calls: s.calls + 1, thinking: 0, text: 0, tail: "", tools: !!e.tools };
    s = step(s, "spark", `呼叫 ${prettyModel(e.model)}${e.effort ? `（強度${EFFORT[e.effort] || e.effort}）` : ""}${e.tools ? "，可上網搜尋" : ""}`);
  } else if (e.type === "thinking") s = { ...s, thinking: e.chars };
  else if (e.type === "text") s = { ...s, text: e.chars, tail: e.tail };
  else if (e.type === "search") s = step({ ...s, searches: s.searches + 1, pulse: "search" }, "search", `搜尋「${e.query}」`);
  else if (e.type === "results") s = step({ ...s, found: s.found + (e.count || 0), pulse: "found" }, "list", `找到 ${e.count} 筆結果${e.titles?.length ? "：" + e.titles.slice(0, 2).join("、") : ""}`);
  else if (e.type === "fetch") s = step(s, "doc", `讀取原文 ${shortUrl(e.url)}`);
  else if (e.type === "fetched") s = step({ ...s, reads: s.reads + 1, pulse: "found" }, "doc", `已讀完 ${e.title ? "《" + String(e.title).slice(0, 40) + "》" : "原文"}`);
  else if (e.type === "done") s = step({ ...s, output: s.output + (e.output || 0) }, "check", `${prettyModel(e.model)} 回覆完成（${Math.round(e.ms / 1000)} 秒${e.output ? `，${e.output.toLocaleString()} tokens` : ""}）`);
  else if (e.type === "error") s = step(s, "alert", e.message);
  state = { ...s, lastAt: e.at || Date.now() };
  for (const fn of listeners) fn(state);
}
export function resetLive() { state = blank(); for (const fn of listeners) fn(state); }
export function subscribeLive(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); }
export const EFFORT = { low: "低", medium: "中", high: "高", xhigh: "很高", max: "最高" };
export function prettyModel(id = "") {
  return id.replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/-(\d+)$/, " $1").replace(/^\w/, c => c.toUpperCase());
}
function shortUrl(u) { try { const x = new URL(u); return x.hostname.replace(/^www\./, ""); } catch { return String(u).slice(0, 40); } }

/** 依任務類型與目前呼叫狀態說出「正在做什麼」：讀、想、排、寫、核對分開講，不把整理資料說成寫稿。 */
export function livePhase(live, action = "") {
  if (!live?.active) return { verb: "準備", text: "準備中，馬上開始" };
  const n = v => Number(v || 0).toLocaleString("zh-TW");
  if (action === "research") {
    if (live.tools) return live.text > 0 ? { verb: "讀", text: `正在讀新聞並做摘要` } : { verb: "讀", text: live.searches ? `正在搜尋新聞（第 ${live.searches} 次）` : "正在搜尋新聞" };
    return live.text > 0 ? { verb: "整理", text: "正在整理五個候選主題" } : { verb: "想", text: "正在比較哪些題目值得寫" };
  }
  if (action === "quality") {
    if (live.tools) return { verb: "讀", text: live.reads ? `正在讀原文核對（已讀 ${live.reads} 篇）` : "正在讀原文核對" };
    return live.text > 0 ? { verb: "寫", text: "正在寫查核報告" } : { verb: "想", text: "正在逐段比對來源" };
  }
  if (action === "outline") return live.text > 0 ? { verb: "排", text: `正在排大綱，已排 ${n(live.text)} 字` } : { verb: "想", text: live.thinking ? `正在構思，已想了 ${n(live.thinking)} 字` : "正在構思題目與段落" };
  if (["draft", "compose", "revise"].includes(action)) return live.text > 0 ? { verb: "寫", text: `正在寫，已經 ${n(live.text)} 字` } : { verb: "想", text: live.thinking ? `正在構思，已想了 ${n(live.thinking)} 字` : "正在構思" };
  return live.text > 0 ? { verb: "回覆", text: "正在回覆你" } : { verb: "想", text: "正在思考你的問題" };
}
