export function declinesResearch(value = "") {
  return /(?:不要|不必|不用|不需要|無須|無需|禁止|避免|不(?!但|只|僅))[^，,。；;！？!?\n]{0,6}(?:找|搜尋|推薦|挑選|選題|啟動研究|進行研究)/.test(value);
}
export function isTopicRequest(value = "") {
  return (
    !declinesResearch(value) &&
    !/(?:選|挑).{0,2}第[1-5一二三四五]/.test(value) &&
    /(?<!候)(?:找|搜尋|推薦|挑|選).{0,40}(?:主題|題目|選題|切角)/.test(value)
  );
}
export function preferredTopicCount(value = "") {
  const match = value.match(
    /(?:只要|只需|只提供|僅提供|僅要)\s*([1-5一二兩三四五])\s*(?:個|項|題)?/,
  );
  if (!match) return 5;
  return /^[1-5]$/.test(match[1])
    ? Number(match[1])
    : match[1] === "兩"
      ? 2
      : "一二三四五".indexOf(match[1]) + 1;
}
export function defaultResearchRequest(column = "兩岸論壇", days = 30) {
  return `請找近${days}天適合《青年日報》〈${column}〉的5個候選主題，列出寫作方向與原文依據；推薦一題並說明理由，讓我選用。`;
}
export function conversationSummary(summary = "") {
  const material = summary.match(/<revision_material>([\s\S]*?)<\/revision_material>/)?.[1];
  if (!material) return summary;
  try {
    const { suggestions = [], userInstruction = "" } = JSON.parse(material);
    const rows = suggestions.map(s => `${s.paragraph ? `第 ${s.paragraph} 段 · ` : s.paragraphs?.length ? `${s.paragraphs.map(n => n ? `第 ${n} 段` : "標題").join("、")} · ` : ""}${s.area || "全文"}：${s.reason || ""}${s.advice ? ` 建議：${s.advice}` : ""}`);
    return `依建議精修全稿\nAI 建議：\n${rows.length ? rows.join("\n") : "尚無 AI 檢核建議。"}\n\n我的建議：\n${userInstruction || "依 AI 建議修訂。"}`;
  } catch { return summary; }
}
export function taskPresentation({
  task,
  latest,
  now = Date.now(),
  delivery,
  research,
  selected = false,
  hasPlan = false,
  planned,
  hasBody,
  clarification,
  job,
}) {
  if (task && job && job.taskId === task.id) {
    if (job.status === "paused") return {label:"已保存・暫停", detail:job.error || "等待可用額度，按續跑從中斷處繼續。", moving:false};
    if (["running","queued"].includes(job.status)) return {label:job.provider ? `執行中・${job.providerName || (job.provider === "gemini" ? "Gemini" : job.provider === "groq" ? "Groq" : "AI")}` : "準備處理",detail:latest?.summary || "本機任務正在啟動，已保存你的要求。",moving:true};
    if (job.status === "cancelled") return {label:"已停止",detail:"本次工作已停止，原稿保留。",moving:false};
  }
  if (!task) {
    if (planned && !hasBody) return {label:"大綱已確認",detail:"按大綱底部「開始撰寫全文」，依目前編輯內容逐段生成。",moving:false};
    if (clarification)
      return {
        label: "等你補充",
        detail: clarification.summary,
        moving: false,
      };
    if (selected && !hasBody) return {label:hasPlan ? "等你核准大綱" : "準備規劃",detail:hasPlan ? "在中間直接修改四個小標與八段，核准後開始撰寫。" : "主題已選定，可在中間產生文章規劃。",moving:false};
    if (research?.topics?.length && !hasBody)
      return {
        label: "等你選題",
        detail: `已提供${research.topics.length}個候選主題，請在中間選用；推薦理由列在候選區。`,
        moving: false,
      };
    if (hasBody)
      return {
        label: "等你審閱",
        detail: planned
          ? "全文已就緒，可圈選修訂或匯出 Word。"
          : "待審全文已就緒；請核對大綱與全文。",
        moving: false,
      };
    return {
      label: "準備開始",
      detail: "說「幫我找主題」，會依《青年日報》提供五個方向與一題推薦。",
      moving: false,
    };
  }
  if (delivery?.status === "failed")
    return {
      label: "訊息未送達",
      detail: "本機尚未接受啟動訊息；可更新狀態後重送。",
      moving: false,
    };
  if (delivery?.status === "sending")
    return {
      label: "正在傳送",
      detail: "正在傳送這次要求，輸入與原稿均已保留。",
      moving: false,
    };
  const age = Math.max(
    0,
    Math.floor((now - new Date(latest?.at || task.createdAt).getTime()) / 1000),
  );
  if (delivery?.status === "unconfirmed" || !latest || age >= 30)
    return {
      label: age >= 30 ? "久未回報" : "等待回報",
      detail:
        age >= 30
          ? `已有${age}秒沒有新回報。請更新狀態，或停止本次任務後重新開始。`
          : "任務已建立，尚未收到新進度；請查看本機任務狀態。",
      moving: false,
    };
  return { label: "最新回報", detail: latest.summary, moving: false };
}
