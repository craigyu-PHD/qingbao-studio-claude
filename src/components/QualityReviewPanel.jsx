import React, { useId, useState } from 'react';
import FactCheckReport from './FactCheckReport.jsx';
import { CONTENT_DIMENSIONS, QUALITY_STANDARD_VERSION, QUALITY_WEIGHTS, QUALITY_SCORE_LABELS, buildQualityRefinementPrompt } from '../lib/quality-review.mjs';
import { inspectDraftLength, inspectSectionHeadings } from '../lib/writing-contract.mjs';

const location = paragraphs => paragraphs.map(n => n ? `第 ${n} 段` : '標題與小標').join('、');
const stateLabel = { satisfactory: '已符合', 'needs-work': '待改善', unverified: '待確認' };

export default function QualityReviewPanel({ doc, result, quality = {}, report, disabled = false, onReview, onRevise }) {
  const [instruction, setInstruction] = useState('');
  const inputId = useId();
  const current = !!result && result.standardVersion === QUALITY_STANDARD_VERSION && quality.current !== false;
  const local = quality.localChecks || { length: inspectDraftLength(doc, doc.body), headings: inspectSectionHeadings(doc.sectionHeadings || [], doc.column) };
  const localIssues = [...local.length.issues, ...local.headings.issues];
  const extraIssues = report?.issues || [];
  const rows = result?.contentChecks || [];
  const findings = (result?.findings || []).filter(f => f.severity !== 'info');
  const refine = () => {
    const context = { ...quality, current, blockers: [...(quality.blockers || []), ...extraIssues] };
    onRevise?.(buildQualityRefinementPrompt(doc, result, instruction, context));
  };
  return <section className="quality-review-panel" aria-label="文章內容品質審閱">
    <header className="quality-review-header"><div><h3>文章內容品質檢核</h3><p>逐段檢視內容、推論與作者風格，每項分數保留判定理由。</p></div><button type="button" className="quality-review-run" disabled={disabled || !doc.body?.trim() || !onReview} onClick={onReview}>執行檢核</button></header>
    <div className="quality-review-status" role="status">
      <strong>{!result ? '尚未執行 AI 品質檢核' : !current ? '舊檢核已過時，請重新檢核' : quality.readyForSubmission ? '本次檢核符合投稿門檻，待作者確認' : '仍有待核對或改善項目'}</strong>
      <span>{current ? `${quality.total ?? Object.values(result.scores).reduce((a, b) => a + b, 0)}／100` : '目前品質分數：尚未確認'} · 分數評文章編輯品質</span>
      {result && <p>AI 審閱摘要（以下方實際檢核為準）：{result.summary}</p>}
    </div>
    <section className="quality-review-local" aria-label="本機字數與小標檢查"><h4>本機規則檢查</h4><p>正文 {local.length.words} 字 · 目標 {local.length.minWords}–{local.length.maxWords} 字 · {local.length.passed ? '字數符合' : '字數須調整'} · {local.headings.passed ? '四小標格式符合' : '小標格式須調整'}</p>{localIssues.map((issue, i) => <p key={`${issue.code}-${i}`} className="quality-review-warning">{issue.message}</p>)}</section>
    {result && <>
      <section className="score-reasons" aria-label="八項分數判定依據"><h4>{current ? '每項分數與理由' : '舊分數與理由，僅供修稿參考'}</h4>{Object.entries(QUALITY_WEIGHTS).map(([key, max]) => {
        const reason = (result.scoreReasons || []).find(r => r.key === key);
        return <article className="score-reason" key={key}><header><strong>{QUALITY_SCORE_LABELS[key]}</strong><b>{result.scores[key]}／{max}</b></header>{reason ? <><small>{location(reason.paragraphs)}</small><p>{reason.awardedReason ? `得分依據：${reason.awardedReason}` : reason.evidence}</p>{reason.deductionReason && <p className="score-reason-deduction">扣分理由：{reason.deductionReason}</p>}{result.scores[key] < max && !reason.deductionReason && <p className="quality-review-warning">缺少具體扣分理由，需重新檢核。</p>}<details><summary>查看判定用的原句與證據</summary>{(reason.quotes || []).map((q, i) => <blockquote key={i}><small>{location([q.paragraph])}</small>{q.text}</blockquote>)}<p>{reason.evidence}</p><small>來源：{reason.sourceIds.map(id => doc.sources.find(s => s.id === id)?.title || id).join('、') || '本文文字判斷'}</small></details></> : <p className="quality-review-warning">缺少此項判定理由。</p>}</article>;
      })}</section>
      <section className="content-review" aria-label="逐段內容改善清單"><h4>逐段內容審閱</h4><p>分析深度、因果、段落功能、主線、證據到判斷、具體機制、重複、評論深度與作者指紋。</p>{!rows.length && <p className="quality-review-warning">舊報告沒有逐段內容判斷，請重新檢核。</p>}{rows.map((row, index) => {
        const weak = row.checks.filter(c => c.status !== 'satisfactory');
        const good = row.checks.filter(c => c.status === 'satisfactory');
        return <article className="content-review-paragraph" key={`${row.paragraph}-${index}`}><header><strong>第 {row.paragraph} 段</strong><span>{weak.length ? `${weak.length} 項待改善或確認` : '已符合本次內容檢核'}</span></header><p className="content-review-function">段落任務：{row.function}</p>{weak.map(c => <div className={`content-review-issue ${c.severity}`} key={c.key}><b>{CONTENT_DIMENSIONS.find(d => d.key === c.key)?.label || c.key} · {stateLabel[c.status]}</b><blockquote>{c.quote}</blockquote><p>{c.reason}</p><p className="content-review-advice">建議：{c.advice || '補足具體修改建議後重新檢核。'}</p></div>)}{!!good.length && <details className="content-review-good"><summary>查看 {good.length} 項已符合的簡短理由</summary>{good.map(c => <p key={c.key}><b>{CONTENT_DIMENSIONS.find(d => d.key === c.key)?.label}：</b>{c.reason}</p>)}</details>}</article>;
      })}</section>
      {!!findings.length && <section className="quality-review-findings" aria-label="其他全文修改建議"><h4>其他全文建議</h4>{findings.map((f, i) => <article key={i}><strong>{f.paragraph ? `第 ${f.paragraph} 段 · ` : ''}{f.area}</strong><p>{f.message}</p><p>{f.advice}</p></article>)}</section>}
      <details className="quality-review-facts"><summary>事實、事件與來源原文查核</summary><FactCheckReport doc={doc} result={result} quality={{ ...quality, readyForSubmission: current && !!quality.readyForSubmission }}/></details>
    </>}
    {!!extraIssues.length && <details className="quality-review-extra"><summary>全文本機規則 · {extraIssues.length} 項</summary>{extraIssues.map((issue, i) => <p key={i}>{issue.message}{issue.advice ? ` ${issue.advice}` : ''}</p>)}</details>}
    <section className="quality-refinement"><label htmlFor={inputId}>我的修改建議</label><textarea id={inputId} aria-label="我的修改建議" rows={4} maxLength={16000} value={instruction} onChange={e => setInstruction(e.target.value)} placeholder="補充希望加深的論點、段落或表述方式"/><p>依建議精修會改寫全稿，合併所有 AI 待改善項目與你的建議，保留主線、有效證據及投稿規則；完成後請重新檢核。</p><button type="button" className="quality-refinement-run" disabled={disabled || !doc.body?.trim() || !onRevise || (!result && !instruction.trim())} onClick={refine}>依建議精修</button></section>
  </section>;
}
