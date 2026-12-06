import React, { useEffect, useRef, useState } from "react";
import { Search, List, FileText, CheckCircle2, AlertTriangle, Sparkles, Brain, PenLine, Loader2 } from "lucide-react";
import Mascot from "./Mascot.jsx";
import { subscribeLive, prettyModel, EFFORT } from "../lib/live-feed.mjs";

const ICONS = { search: Search, list: List, doc: FileText, check: CheckCircle2, alert: AlertTriangle, spark: Sparkles };
const n = v => Number(v || 0).toLocaleString("zh-TW");

/** 對話視窗裡的「AI 正在工作」即時面板：模型、經過秒數、搜尋與讀取步驟、思考與撰寫進度。 */
export default function LiveActivity({ stage, detail, startedAt }) {
  const [live, setLive] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let frame = 0, latest;
    const off = subscribeLive(s => { latest = s; if (!frame) frame = requestAnimationFrame(() => { frame = 0; setLive(latest); }); });
    const t = setInterval(() => tick(x => x + 1), 1000);
    return () => { off(); clearInterval(t); cancelAnimationFrame(frame); };
  }, []);
  const box = useRef(null), list = useRef(null);
  const steps = live?.steps.length || 0, chars = (live?.text || 0) + (live?.thinking || 0);
  // 新步驟進來時：清單捲到最新一則；若使用者本來就在對話底部，整個對話也跟著捲到底，避免最新通知被擋在視窗外。
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    const feed = box.current?.closest(".chat-feed");
    if (feed && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 160) feed.scrollTop = feed.scrollHeight;
  }, [steps, Math.floor(chars / 400)]);
  if (!live) return null;
  const now = Date.now();
  const begin = live.startedAt || startedAt || now;
  const elapsed = Math.max(0, Math.round((now - begin) / 1000));
  const quiet = live.lastAt ? Math.round((now - live.lastAt) / 1000) : elapsed;
  const writing = live.text > 0, thinking = !writing && live.active;
  const mm = s => s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`;

  return <div ref={box} className="live-activity" role="status" aria-live="polite">
    <header>
      <span className="live-orb" aria-hidden="true"><i/></span>
      <b>{stage || "AI 正在工作"}</b>
      {live.model && <span className="live-model">{prettyModel(live.model)}{live.effort ? ` · 強度${EFFORT[live.effort] || live.effort}` : ""}</span>}
      <time>{mm(elapsed)}</time>
    </header>
    {detail && <p className="live-detail">{detail}</p>}

    <div className="live-now">
      {!live.active ? <><Loader2 size={15} className="spin"/><span>正在準備任務…</span></>
        : writing ? <><PenLine size={15}/><span>撰寫中 · 已產生 {n(live.text)} 字</span></>
        : thinking ? <><Brain size={15}/><span>{live.thinking ? `深度思考中 · 已思考 ${n(live.thinking)} 字` : "思考與整理資料中"}</span></> : null}
    </div>
    {writing && live.tail && <p className="live-tail">{live.tail.replace(/\s+/g, " ")}<span className="live-caret"/></p>}
    {quiet >= 20 && <p className="live-quiet">模型仍在處理（已 {mm(quiet)} 沒有新訊息）。長篇思考或撰寫常需 1～3 分鐘，並非當機；可在上方進度列停止。</p>}

    {live.steps.length > 0 && <ol ref={list} className="live-steps">
      {live.steps.map((s, i) => { const Icon = ICONS[s.icon] || Sparkles; return <li key={i} data-kind={s.icon}><Icon size={13}/><span>{s.label}</span></li>; })}
    </ol>}
  </div>;
}

/** 全文面板頂端的寫作進度條：第幾大段、潤飾初檢、即時字數，不必回頭看左側對話。 */
export function WritingProgress({ action, sections = 0, stage }) {
  const [live, setLive] = useState(null);
  useEffect(() => subscribeLive(setLive), []);
  const draft = action !== "revise";
  const total = draft ? 5 : 1, done = draft ? Math.min(sections, 4) : 0;
  const phase = !draft ? "依你的意見潤飾修改" : sections >= 4 ? "作者指紋潤飾與初步檢核" : `撰寫第 ${sections + 1} / 4 大段`;
  const pct = Math.round(((done + (live?.text ? 0.5 : 0.15)) / total) * 100);
  const at = draft ? Math.min(sections, 4) : 0;
  return <div className="writing-progress dk-track" role="status" aria-live="polite" style={{ "--p": `${Math.min(96, pct)}%` }}>
    <div><b>{phase}</b><span>{live?.text ? `本步已寫 ${n(live.text)} 字` : live?.thinking ? "構思中" : stage}</span></div>
    <div className="dk-track-line" aria-hidden="true">
      <i/>
      {draft && ["一", "二", "三", "四", "潤飾"].map((t, i) => <em key={t} data-s={i < at ? "done" : i === at ? "now" : "wait"} style={{ left: `${(i + 1) * 20}%` }}>{t}</em>)}
      <span className="dk-track-runner"><Mascot mode="walk" size={58}/></span>
    </div>
  </div>;
}
