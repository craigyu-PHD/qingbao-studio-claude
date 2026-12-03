import React from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { outlineTemplate } from '../lib/core.mjs';
import './inline-plan.css';

const GROUP_HINTS = ['事件背景', '作用機制', '證據檢驗', '影響與結論'];

export default function InlinePlan({ doc, preview, previewLabel, disabled = false, canRewrite = false, onChange, onRewrite, onConfirmTopic, selected = false }) {
  const shown = preview ? { ...doc, ...preview } : doc;
  const readonly = disabled || !!preview;
  const outline = shown.outline || [];
  const headings = shown.sectionHeadings || [];
  const hasCompletePlan = outline.length === 8 && outline.every(item => item.note?.trim());
  const patch = value => { if (!readonly) onChange(value); };
  const field = (label, key, options = {}) => <label className={`ip-field ${options.wide ? 'ip-wide' : ''}`} key={key}>
    <span>{label}</span>
    {options.multiline ? <textarea rows={options.rows || 2} maxLength={options.maxLength || 4000} placeholder={options.placeholder} value={shown[key] || ''} disabled={readonly} onChange={e => patch({ [key]: e.target.value })}/>
      : <input type={options.type || 'text'} maxLength={options.maxLength || 4000} placeholder={options.placeholder} value={shown[key] || ''} disabled={readonly} onChange={e => patch({ [key]: e.target.value })}/>}
  </label>;
  function updateOutline(index, part) {
    const next = outline.length ? [...outline] : outlineTemplate();
    while (next.length <= index) next.push({ ...outlineTemplate()[next.length] });
    next[index] = { ...next[index], ...part };
    patch({ outline: next });
  }
  function updateHeading(index, value) {
    const next = [...headings];
    while (next.length <= index) next.push('');
    next[index] = value;
    patch({ sectionHeadings: next });
  }
  return <section className="inline-plan plan-manuscript" aria-label="同頁文章規劃">
    <header className="ip-header">
      <div><h2>文章規劃</h2><p>直接修改題目、方向、小標題與八段安排。</p></div>
      <span className="ip-progress">{outline.filter(p => p.note?.trim()).length}/8 <small>段</small></span>
    </header>
    {preview && <div className="ip-preview-note">{previewLabel || "大綱預覽，完成後可直接編輯並核准。"}</div>}
    <div className="ip-brief plan-brief plan-context" aria-label="選定事件與分析問題">
      {field('事件', 'topic', { multiline: true, wide: true, placeholder: '誰在何時做了什麼？' })}
      {field('事件日期', 'eventDate', { type: 'date', maxLength: 30 })}
      {field('分析問題', 'conflict', { multiline: true, placeholder: '事件背後要釐清什麼？' })}
    </div>
    {!preview && !readonly && !selected && <div className="ip-confirm"><span>事件或方向已變更，請確認後繼續。</span><button type="button" onClick={onConfirmTopic}><Check size={14}/>確認修改後的事件</button></div>}
    <div className="plan-design" aria-label="正式題目、文章方向與四組大綱">
      <div className="ip-brief plan-brief">
        {field('正式題目', 'title', { wide: true, placeholder: '待 AI 與文章方向、四小標一起設計', maxLength: 500 })}
        {!shown.title?.trim() && <p className="plan-title-pending ip-wide" role="status">正式題目待 AI 重新設計；選定的事件與主題已保留。</p>}
        {field('文章方向', 'thesis', { multiline: true, wide: true, placeholder: '文章想說明什麼？證據允許判斷到哪裡？' })}
        {field('設計概念', 'concepts', { multiline: true, wide: true, placeholder: '題目、小標與八段如何共同推進文章？' })}
      </div>
    <div className="ip-section-head plan-section-head"><h3>四個小標題 · 各兩段</h3>{hasCompletePlan && (!readonly || canRewrite) && <button type="button" disabled={!canRewrite} onClick={() => { if (canRewrite) onRewrite?.('請依目前題目、來源與文章方向，重新提出四個小標題、各兩段，共八段的寫作規劃；每段交代新增資訊、推進方式與依據。由系統比對命題及原文來源，完成後交由作者修改並核准。'); }}><RotateCcw size={14}/>重新規劃</button>}</div>
    <div className="ip-groups plan-sections">{GROUP_HINTS.map((hint, groupIndex) => <article className="ip-group plan-section" key={groupIndex}>
      <div className="ip-group-top"><span className="ip-group-index">{groupIndex + 1}</span><input aria-label={`第 ${groupIndex + 1} 組小標題`} maxLength={500} placeholder={hint} value={headings[groupIndex] || ''} disabled={readonly} onChange={e => updateHeading(groupIndex, e.target.value)}/></div>
      {[0,1].map(offset => {
        const index = groupIndex * 2 + offset, item = outline[index] || { note: '' };
        return <label className="ip-paragraph plan-paragraph" key={index}>
          <span className="plan-paragraph-label">第 {index + 1} 段</span>
          <textarea aria-label={`第 ${index + 1} 段規劃`} rows={3} maxLength={5000} placeholder="本段要寫的內容與依據，以及如何推進文章。" value={item.note || ''} disabled={readonly} onChange={e => updateOutline(index, { note: e.target.value })}/>
        </label>;
      })}
    </article>)}</div>
    </div>
    <p className="plan-evidence-note">命題與原文來源由系統比對，查核結果列於品質檢核。</p>
  </section>;
}
