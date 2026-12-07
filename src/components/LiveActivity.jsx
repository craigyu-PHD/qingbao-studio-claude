import React, { useEffect, useRef, useState } from "react";
import { Search, List, FileText, CheckCircle2, AlertTriangle, Sparkles } from "lucide-react";
import Ticker from "./Ticker.jsx";
import Mascot from "./Mascot.jsx";
import { subscribeLive, prettyModel, EFFORT, livePhase } from "../lib/live-feed.mjs";

const ICONS = { search: Search, list: List, doc: FileText, check: CheckCircle2, alert: AlertTriangle, spark: Sparkles };
const mm = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `0:${String(s).padStart(2, "0")}`;

/** 對話裡的「小青正在工作」卡片。
 *  元件來源：自製技能 37 的 Magic UI（MIT）——BorderBeam 邊框光束、AnimatedList 新項目由上方彈入、NumberTicker 數字跳動；
 *  改寫成純 CSS／React，不另外安裝 motion 或 Tailwind。 */
export default function LiveActivity({ stage, action, detail, startedAt }) {
  const [live, setLive] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let frame = 0, latest;
    const off = subscribeLive(s => { latest = s; if (!frame) frame = requestAnimationFrame(() => { frame = 0; setLive(latest); }); });
    const t = setInterval(() => tick(x => x + 1), 1000);
    return () => { off(); clearInterval(t); cancelAnimationFrame(frame); };
  }, []);
  const box = useRef(null);
  if (!live) return null;
  const now = Date.now();
  const elapsed = Math.max(0, Math.round((now - (live.startedAt || startedAt || now)) / 1000));
  const quiet = live.lastAt ? Math.round((now - live.lastAt) / 1000) : elapsed;
  const phase = livePhase(live, action);
  const steps = live.steps.slice(-5).reverse();
  const research = action === "research", check = action === "quality";
  const words = live.text || 0;

  return <div ref={box} className="live-card" role="status" aria-live="polite" data-active={live.active}>
    <span className="beam" aria-hidden="true"/>
    <header>
      <b><i className="live-verb">{phase.verb}</i>{stage || "小青正在工作"}</b>
      <time title="已經過時間">{mm(elapsed)}</time>
    </header>
    <p className="live-now">{phase.text}</p>
    <dl className="live-stats">
      {(research || check) && <div><dt>搜尋</dt><dd><Ticker value={live.searches}/> 次</dd></div>}
      {research && <div><dt>找到</dt><dd><Ticker value={live.found}/> 筆</dd></div>}
      {check && <div><dt>讀原文</dt><dd><Ticker value={live.reads}/> 篇</dd></div>}
      {!research && !check && <div><dt>{["draft", "compose", "revise"].includes(action) ? "已寫" : "已產生"}</dt><dd><Ticker value={words}/> 字</dd></div>}
      {live.model && <div className="model"><dt>模型</dt><dd>{prettyModel(live.model)}{live.effort ? `・${EFFORT[live.effort] || live.effort}` : ""}</dd></div>}
    </dl>
    {detail && <p className="live-detail">{detail}</p>}
    {steps.length > 0 && <ol className="live-list">
      {steps.map((s, i) => { const Icon = ICONS[s.icon] || Sparkles; return <li key={s.at + s.label} data-kind={s.icon} data-new={i === 0}><span><Icon size={14}/></span><p>{s.label}</p></li>; })}
    </ol>}
    {quiet >= 25 && <p className="live-quiet">已 {mm(quiet)} 沒有新消息；長篇思考常需 1～3 分鐘，不是當機。要中止請按輸入框右邊的停止鈕。</p>}
  </div>;
}

/** 全文面板頂端的寫作進度條：第幾大段、潤飾初檢、即時字數。 */
export function WritingProgress({ action, sections = 0, stage }) {
  const [live, setLive] = useState(null);
  useEffect(() => subscribeLive(setLive), []);
  const draft = action !== "revise";
  const total = draft ? 5 : 1, done = draft ? Math.min(sections, 4) : 0;
  const phase = !draft ? "依你的意見修改" : sections >= 4 ? "作者筆法潤飾與初步檢核" : `撰寫第 ${sections + 1} / 4 大段`;
  const pct = Math.round(((done + (live?.text ? 0.5 : 0.15)) / total) * 100);
  const at = draft ? Math.min(sections, 4) : 0;
  return <div className="writing-progress dk-track" role="status" aria-live="polite" style={{ "--p": `${Math.min(96, pct)}%` }}>
    <div><b>{phase}</b><span>{live?.text ? <>本步已寫 <Ticker value={live.text}/> 字</> : live?.thinking ? "構思中" : stage}</span></div>
    <div className="dk-track-line" aria-hidden="true">
      <i/>
      {draft && ["一", "二", "三", "四", "潤飾"].map((t, i) => <em key={t} data-s={i < at ? "done" : i === at ? "now" : "wait"} style={{ left: `${(i + 1) * 20}%` }}>{t}</em>)}
      <span className="dk-track-runner"><Mascot mode="walk" size={58}/></span>
    </div>
  </div>;
}
