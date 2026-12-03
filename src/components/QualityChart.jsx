import React, { useState } from "react";
import { QUALITY_WEIGHTS } from "../lib/workflow-state.mjs";
const metrics = [
  ["facts", "事實與證據", "核對來源、事實與證據的支持程度。", "#5368df"],
  ["argument", "論證完整", "檢視命題、證據及推論是否銜接。", "#2198a5"],
  ["coherence", "事件方向與日期", "逐段核對事件日期、研究期間與選定問題是否一致。", "#9965cd"],
  ["syntax", "句法", "檢視句子結構、主詞及表述的清晰度。", "#df8160"],
  ["vocabulary", "用詞", "檢視詞義、術語及台灣用語的一致性。", "#587acd"],
  ["genre", "文體", "檢視專欄文體與投稿格式的適切性。", "#269d8b"],
  ["voice", "作者風格", "檢視作者語氣、論述節奏及既有規範。", "#9d69c0"],
  ["efficiency", "資訊效率", "檢視重複、冗語與每段的資訊價值。", "#d98550"],
];
export default function QualityChart({ result, quality }) {
  const [selected, setSelected] = useState("facts");
  const item = metrics.find((x) => x[0] === selected);
  const total = Math.max(0, Math.min(100, quality.total));
  return (
    <div className="quality-dashboard">
      <div className="quality-overview">
        <div
          className="score-orbit"
          role="img"
          aria-label={`總分 ${quality.total}，滿分 100`}
        >
          <svg viewBox="0 0 140 140" aria-hidden="true">
            <defs>
              <linearGradient id="score-gradient" x1="0" x2="1" y1="0" y2="1">
                <stop stopColor="#6b6cf0" />
                <stop offset=".55" stopColor="#a280e5" />
                <stop offset="1" stopColor="#f2a484" />
              </linearGradient>
            </defs>
            <circle className="orbit-track" cx="70" cy="70" r="59" />
            <circle
              className="orbit-value"
              cx="70"
              cy="70"
              r="59"
              pathLength="100"
              strokeDasharray={`${total} 100`}
            />
          </svg>
          <div>
            <strong>{quality.total}</strong>
            <span>總分 / 100</span>
          </div>
        </div>
        <div className="quality-summary">
          <span className="eyebrow">本次品質評估</span>
          <h3>
            {quality.current ? "目前版本的審閱結果" : "文章已更新，請重新檢核"}
          </h3>
          <p>{result.summary}</p>
          <span className="quality-threshold">
            {quality.current ? "目前版本" : "舊版結果"} · 投稿門檻{" "}
            {quality.threshold} 分
          </span>
        </div>
      </div>
      <div className="score-chart" aria-label="八項品質評分">
        <div className="chart-heading">
          <h3>品質輪廓</h3>
          <span>各色代表評估面向・點選查看</span>
        </div>
        {metrics.map(([key, label, , color]) => (
          <button
            key={key}
            type="button"
            className={"score-row " + (selected === key ? "selected" : "")}
            style={{ "--metric": color }}
            aria-pressed={selected === key}
            onClick={() => setSelected(key)}
          >
            <span>{label}</span>
            <span className="bar-track">
              <i
                style={{
                  width: `${Math.max(0, Math.min(100, (result.scores[key] / QUALITY_WEIGHTS[key]) * 100))}%`,
                }}
              />
            </span>
            <b>
              {result.scores[key]}
              <small> / {QUALITY_WEIGHTS[key]}</small>
            </b>
          </button>
        ))}
        <div
          className="metric-detail"
          aria-live="polite"
          style={{ "--metric": item[3] }}
        >
          <b>{item[1]}</b>
          <span>{item[2]}</span>
        </div>
      </div>
    </div>
  );
}
