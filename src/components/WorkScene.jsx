import React, { useEffect, useRef, useState } from "react";
import Mascot from "./Mascot.jsx";
import Ticker from "./Ticker.jsx";
import { subscribeLive, prettyModel, EFFORT, livePhase } from "../lib/live-feed.mjs";

const mm = s => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const ACTION = { read: "research", plan: "outline", write: "draft", check: "quality" };

/** 稿台上的「製作中」場景。小青的動作跟著真實事件走：每搜尋一次就拿起放大鏡、找到結果就高興一下，
 *  旁邊的剪報牆一則則疊上實際搜尋的關鍵詞；數字（搜尋次數、找到筆數、字數）都是真的。
 *  停止鈕統一放在右側輸入框，這裡不重複放。 */
export default function WorkScene({ mode = "walk", title, hint, fallback = "", elapsed = 0, compact = false }) {
  const [live, setLive] = useState(null);
  const [, tick] = useState(0);
  const [pose, setPose] = useState(mode);
  const lastPulse = useRef(0), timer = useRef(0);
  useEffect(() => {
    const off = subscribeLive(setLive);
    const t = setInterval(() => tick(x => x + 1), 1000);
    return () => { off(); clearInterval(t); clearTimeout(timer.current); };
  }, []);
  // 事件驅動的姿勢：搜尋時拿放大鏡、有結果時歡呼一下，之後回到本步驟的動作。
  useEffect(() => {
    const steps = live?.steps?.length || 0;
    if (!live || steps === lastPulse.current) return;
    lastPulse.current = steps;
    const kind = live.steps.at(-1)?.icon;
    const next = kind === "search" ? "check" : (kind === "list" || kind === "doc") ? "cheer" : mode;
    if (next === mode) return;
    setPose(next); clearTimeout(timer.current);
    timer.current = setTimeout(() => setPose(mode), next === "cheer" ? 900 : 1600);
  }, [live?.steps?.length, mode]);
  useEffect(() => setPose(mode), [mode]);
  const now = Date.now();
  const secs = live?.startedAt ? Math.max(0, Math.round((now - live.startedAt) / 1000)) : elapsed;
  const quiet = live?.lastAt ? Math.round((now - live.lastAt) / 1000) : 0;
  const action = ACTION[mode] || "";
  const phase = livePhase(live, action);
  const clips = (live?.steps || []).filter(s => s.icon === "search" || s.icon === "doc").slice(-6);
  const steps = (live?.steps || []).slice(compact ? -2 : -4);
  return <section className={"dk-scene" + (compact ? " compact" : "")} data-mode={mode} role="status" aria-live="polite">
    <div className="dk-scene-art" aria-hidden="true">
      <span className="dk-bubble" key={phase.text.slice(0, 6)}>{phase.text}</span>
      <Mascot mode={pose} size={compact ? 110 : 230}/>
      {!compact && mode === "read" && clips.length > 0 && <ul className="dk-clips">{clips.map((c, i) => <li key={c.at + c.label} style={{ "--i": clips.length - 1 - i }}>{c.label.replace(/^搜尋「|」$/g, "").replace(/^讀取原文 /, "")}</li>)}</ul>}
    </div>
    <div className="dk-scene-text">
      <h2>{title}</h2>
      {hint && <p>{hint}</p>}
      <dl className="dk-scene-stats">
        <div><dt>經過</dt><dd><time>{mm(secs)}</time></dd></div>
        {mode === "read" && <><div><dt>搜尋</dt><dd><Ticker value={live?.searches || 0}/> 次</dd></div><div><dt>找到</dt><dd><Ticker value={live?.found || 0}/> 筆</dd></div></>}
        {mode === "check" && <div><dt>讀原文</dt><dd><Ticker value={live?.reads || 0}/> 篇</dd></div>}
        {(mode === "write" || mode === "plan") && <div><dt>{mode === "write" ? "已寫" : "已排"}</dt><dd><Ticker value={live?.text || 0}/> 字</dd></div>}
        {live?.model && <div><dt>模型</dt><dd>{prettyModel(live.model)}{live.effort ? `・${EFFORT[live.effort] || live.effort}` : ""}</dd></div>}
      </dl>
      {steps.length ? <ol className="dk-scene-steps">{steps.map((s, i) => <li key={s.at + s.label} data-last={i === steps.length - 1}>{s.label}</li>)}</ol>
        : fallback ? <p className="dk-scene-fallback">{fallback}</p> : null}
      {quiet >= 25 && <p className="dk-scene-quiet">已經 {quiet} 秒沒有新消息；長篇思考常需要 1～3 分鐘，不是當機。</p>}
    </div>
  </section>;
}
