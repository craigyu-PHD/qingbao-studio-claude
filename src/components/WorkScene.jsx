import React, { useEffect, useState } from "react";
import { Square } from "lucide-react";
import Mascot from "./Mascot.jsx";
import { subscribeLive, prettyModel, EFFORT } from "../lib/live-feed.mjs";

const n = v => Number(v || 0).toLocaleString("zh-TW");
const mm = s => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/** 稿台上的「製作中」場景：小青在做事，旁邊是真實的進度（經過時間、剛做完的步驟、已寫字數）。
 *  不用骨架閃爍或轉圈，讓人一眼看出後台正在運作、做到哪裡。 */
export default function WorkScene({ mode = "walk", title, hint, fallback = "", elapsed = 0, compact = false, canStop, stopBusy, onStop }) {
  const [live, setLive] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const off = subscribeLive(setLive);
    const t = setInterval(() => tick(x => x + 1), 1000);
    return () => { off(); clearInterval(t); };
  }, []);
  const now = Date.now();
  const secs = live?.startedAt ? Math.max(0, Math.round((now - live.startedAt) / 1000)) : elapsed;
  const quiet = live?.lastAt ? Math.round((now - live.lastAt) / 1000) : 0;
  const steps = (live?.steps || []).slice(compact ? -2 : -4);
  const bubble = !live?.active ? "準備中，馬上開始"
    : live.text > 0 ? `正在寫，已經 ${n(live.text)} 字`
    : live.thinking > 0 ? `正在想，已想了 ${n(live.thinking)} 字`
    : steps.length ? "正在查資料" : "正在整理資料";
  return <section className={"dk-scene" + (compact ? " compact" : "")} role="status" aria-live="polite">
    <div className="dk-scene-art" aria-hidden="true">
      <span className="dk-bubble" key={bubble.slice(0, 4)}>{bubble}</span>
      <Mascot mode={mode} size={compact ? 110 : 230}/>
    </div>
    <div className="dk-scene-text">
      <h2>{title}</h2>
      {hint && <p>{hint}</p>}
      <div className="dk-scene-meta">
        <time title="已經過時間">{mm(secs)}</time>
        {live?.model && <span>{prettyModel(live.model)}{live.effort ? `・強度${EFFORT[live.effort] || live.effort}` : ""}</span>}
        {onStop && <button type="button" className="dk-btn quiet" disabled={stopBusy || !canStop} onClick={onStop}><Square size={11} fill="currentColor"/>先停下來</button>}
      </div>
      {steps.length ? <ol className="dk-scene-steps">{steps.map((s, i) => <li key={(live.steps.length - steps.length + i) + s.label} data-last={i === steps.length - 1}>{s.label}</li>)}</ol>
        : fallback ? <p className="dk-scene-fallback">{fallback}</p> : null}
      {quiet >= 25 && <p className="dk-scene-quiet">已經 {quiet} 秒沒有新訊息；長篇思考常需要 1～3 分鐘，不是當機。</p>}
    </div>
  </section>;
}
