export function isTopicRequest(value = "") {
  return (
    !/(?:不要|不必|不用|不需要).{0,6}(?:找|搜尋|推薦)/.test(value) &&
    !/(?:選|挑).{0,2}第[1-5一二三四五]/.test(value) &&
    /(?:找|搜尋|推薦|挑|選).{0,14}(?:主題|題目|選題|切角)/.test(value)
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
export function taskPresentation({
  task,
  latest,
  now = Date.now(),
  delivery,
  research,
  planned,
  hasBody,
  clarification,
}) {
  if (!task) {
    if (clarification)
      return {
        label: "等你補充",
        detail: clarification.summary,
        moving: false,
      };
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
      detail: "ChatGPT 未接受啟動訊息；可更新狀態後重送。",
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
          ? `已有${age}秒沒有新回報。若旁邊 ChatGPT 已暫停，請按「停止接收」或「清空畫面」重新開始。`
          : "任務已建立，尚未收到新進度；這不代表 ChatGPT 持續執行。",
      moving: false,
    };
  return { label: "最新回報", detail: latest.summary, moving: false };
}
