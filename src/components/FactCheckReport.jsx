import React from 'react';
import {QUALITY_GROUPS} from '../lib/quality-review.mjs';
const labels={supported:'有原文支持',partial:'部分支持',missing:'資料缺失',conflict:'資料衝突',unsupported:'不支持',unverified:'尚未查證',aligned:'方向一致',mismatch:'方向不符'};
export default function FactCheckReport({doc,result,quality}) {
  const sourceName=id=>doc.sources.find(s=>s.id===id)?.title||id;
  if(!result) return <div className="quality-standard">
    <h3>檢核標準 · 100 分</h3><div className="quality-groups">{QUALITY_GROUPS.map(g=><article key={g.id}><b>{g.max}<small>分</small></b><span>{g.label}</span></article>)}</div>
    <p>逐段核對人物、日期、數字、引文、來源與事件方向。未查證、資料衝突或原文不支持，會標記待修正並阻擋定稿。</p>
  </div>;
  const groups=quality.groupedScores||QUALITY_GROUPS.map(g=>({...g,score:g.keys.reduce((n,k)=>n+(result.scores[k]||0),0)}));
  return <section className="fact-report" aria-label="事實與事件查核報告">
    <div className="quality-groups">{groups.map(g=><article key={g.id}><b>{g.score}<small> / {g.max}</small></b><span>{g.label}</span></article>)}</div>
    <div className={'check-verdict '+(quality.readyForSubmission?'passed':'pending')}><b>{quality.readyForSubmission?'本篇檢核通過':'需要核對與修正'}</b><span>{quality.blockers?.length||0} 項未完成 · 分數不是事實正確率</span></div>
    {result.eventCheck&&<article className="event-verification"><h3>事件與寫作方向 <em>{labels[result.eventCheck.status]}</em></h3><b>{result.eventCheck.topic} · {result.eventCheck.eventDate}</b><p>{result.eventCheck.direction}</p><p>{result.eventCheck.evidence}</p>{result.eventCheck.advice&&<small>{result.eventCheck.advice}</small>}</article>}
    <h3>逐段事實查核</h3>
    <div className="fact-check-list">{(result.factChecks||[]).map(f=><article key={f.id} data-status={f.status}><header><b>第 {f.paragraph} 段</b><em>{labels[f.status]}</em></header><p>{f.text}</p><small>{f.evidence}</small><span className="check-sources">{f.sourceIds.map(sourceName).join(' · ')||'缺少來源'}</span>{f.advice&&<p className="check-advice">{f.advice}</p>}</article>)}</div>
    <h3>來源閱讀證據</h3><div className="source-proof-list">{result.sourceChecks.map((s,i)=><article key={s.id+'-'+i}><header><b>{sourceName(s.id)}</b><em>{s.originalRead?'引文已核對原文':'原文尚未核實'}</em></header>{s.quote&&<blockquote>{s.quote}</blockquote>}<small>{s.locator} · {labels[s.status]}</small></article>)}</div>
    {!!quality.blockers?.length&&<div className="quality-blockers"><h3>定稿前待處理</h3>{quality.blockers.map((b,i)=><p key={b.code||i}>{b.paragraph?`第 ${b.paragraph} 段 · `:''}{b.message}</p>)}</div>}
  </section>;
}
