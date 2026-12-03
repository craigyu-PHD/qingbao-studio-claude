import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Upload, Save, History, Eye, Pencil, FileDown, Download, Copy, ShieldCheck, AlertTriangle, ArrowRight, Check, RotateCcw, FileText, BookCheck, Maximize2, Minimize2 } from 'lucide-react';
import { Button, Field, Notice, Dialog, SectionHead, Tag, copyText } from './UI.jsx';
import { countWords, paragraphs, titleParts, snapshot, submission, RUBRIC, ATTESTATIONS, emptyReview, today } from '../lib/core.mjs';

export function EditorStage({ doc: d, updateDoc, openAssistant, confirm, notify, jump, focusMode, onFocusChange }) {
  const [preview, setPreview] = useState(false);
  const [fontSize, setFontSize] = useState(19);
  const [versions, setVersions] = useState(false);
  const [versionLabel, setVersionLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef(null), editor = useRef(null);
  const words = countWords(d.body), ps = paragraphs(d.body), parts = titleParts(d.title);
  useEffect(() => {
    if (!jump) return;
    setPreview(false);
    const timer = setTimeout(() => {
      if (!editor.current) return;
      const lines = d.body.split('\n'); let n = 0, start = 0;
      for (const text of lines) { if (text.trim()) n++; if (n === jump) break; start += text.length + 1; }
      const end = d.body.indexOf('\n', start);
      editor.current.focus(); editor.current.setSelectionRange(start, end === -1 ? d.body.length : end);
      editor.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
    return () => clearTimeout(timer);
  }, [jump]);
  async function importText(file) {
    if (!file) return;
    setBusy(true);
    try {
      const { extractFile } = await import('../lib/export.mjs');
      const text = await extractFile(file);
      const apply = () => { updateDoc(doc => ({ body: text, history: snapshot(doc, `匯入 ${file.name.slice(0, 120)} 前`) })); notify('文字已匯入正文，原標題保留。請核對段落、事實與來源。'); };
      if (d.body.trim()) confirm({ title: '以匯入文字替換正文？', message: '只匯入純文字，不保留原 Word 樣式、圖片、表格版面或註腳結構。原稿會先保存到版本紀錄。', onConfirm: apply }); else apply();
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  function saveVersion() {
    if (!d.title && !d.body) { notify('先填寫標題或正文，再保存版本。', 'error'); return; }
    updateDoc(doc => ({ history: snapshot(doc, versionLabel.trim() || '手動保存版本') })); setVersionLabel(''); notify('已保存標題與正文快照，最多保留最近15個版本。');
  }
  useEffect(() => {
    function keydown(event) {
      if (document.querySelector('dialog[open]') || event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault(); saveVersion();
      }
      if (event.key === 'Escape' && focusMode) { event.preventDefault(); onFocusChange(false); }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [d, versionLabel, focusMode, onFocusChange]);
  return <div className="stage-body editor-stage">
    <SectionHead kicker="第四步 · 讓材料推進成文章" title="寫下有證據、有分寸的判斷。" action={<Button variant="primary" icon={Sparkles} onClick={() => openAssistant(d.task === '壓縮' ? 'shorten' : d.task === '擴寫' ? 'expand' : d.task === '續寫' ? 'continue' : d.task === '改投專欄' ? 'recast' : 'draft')}>開啟寫作助手</Button>}>原稿保留、先預覽後套用；每段新增資訊，而不是只是換一種說法。</SectionHead>
    <div className="editor-toolbar"><div className="button-row"><Button variant="ghost" icon={Upload} busy={busy} onClick={() => input.current?.click()}>匯入原稿</Button><Button variant="ghost" icon={History} onClick={() => setVersions(true)}>版本紀錄 <span className="small-count">{d.history.length}</span></Button><Button variant="ghost" icon={Save} onClick={saveVersion} title="⌘ / Ctrl + S">保存快照</Button><Button variant={focusMode ? 'primary' : 'ghost'} icon={focusMode ? Minimize2 : Maximize2} aria-pressed={focusMode} onClick={() => onFocusChange(!focusMode)}>{focusMode ? '離開專注模式' : '專注寫作'}</Button></div><div className="segmented small" role="tablist" aria-label="文章顯示方式"><button role="tab" aria-selected={!preview} className={!preview ? 'active' : ''} onClick={() => setPreview(false)}><Pencil size={15}/>編輯</button><button role="tab" aria-selected={preview} className={preview ? 'active' : ''} onClick={() => setPreview(true)}><Eye size={15}/>預覽</button></div><input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label="匯入原稿檔案" accept=".txt,.md,.docx" onChange={e => importText(e.target.files?.[0])}/></div>
    {focusMode && <div className="focus-context"><span><Pencil size={15}/>專心寫作，稿件照常自動儲存。</span><span><kbd>Esc</kbd> 離開專注 · <kbd>⌘ / Ctrl + S</kbd> 保存快照</span></div>}
    {d.titles.length > 0 && <details className="title-candidates" open><summary>標題提案 · 選擇一個，仍可自行修改</summary><div>{d.titles.map((t, i) => <button key={i} onClick={() => updateDoc(doc => ({ title: t, history: snapshot(doc, '更換標題前') }))}><span>{String(i + 1).padStart(2, '0')}</span>{t}</button>)}</div></details>}
    <div className="manuscript-shell">
      <div className="manuscript-meta"><span>{d.column} · {d.mode === 'strict' ? '嚴格投稿' : '均衡討論'}</span><label>閱讀字級 <select aria-label="閱讀字級" value={fontSize} onChange={e => setFontSize(Number(e.target.value))}><option value="17">標準</option><option value="19">舒適</option><option value="22">加大</option></select></label></div>
      {preview ? <article className="reading-preview manuscript-preview" style={{ fontSize }}><h1>{d.title || '未命名的文章'}</h1>{ps.length ? ps.map((p, i) => <p key={i}>{p}</p>) : <p className="muted">尚無正文。切換編輯，從一個具體事件開始。</p>}</article> : <>
        <Field label="文章標題" className="title-field"><input value={d.title} maxLength={500} placeholder={d.column === '兩岸論壇' ? '前句六或七字 後句六或七字' : '寫下能讓讀者理解核心切角的標題'} onChange={e => updateDoc({ title: e.target.value })}/></Field>
        <div className="title-meter"><span>{parts.length ? parts.map(p => p.count).join(' ＋ ') : '尚未設定'}{parts.length ? ' 字' : ''}</span><span>{d.column === '兩岸論壇' ? '兩岸論壇：前後兩句，以空格分開，採6＋6或7＋7。' : '國際瞭望：事件與戰略問題清楚，不必強套6＋6。'}</span><button onClick={() => openAssistant('titles')}>提案五個標題 <Sparkles size={13}/></button></div>
        <textarea ref={editor} className="body-editor" aria-label="文章正文" value={d.body} style={{ fontSize }} maxLength={60000} spellCheck={false} placeholder={'從具體的日期、機構與事件開始。\n\n接著區分公開目標、操作方式與可觀察的結果，讓證據帶出你的判斷。\n\n一段完成一項必要功能，按 Enter 開始新段落。'} onChange={e => updateDoc({ body: e.target.value })}/>
      </>}
      <footer className="editor-counter"><span className={words && (words < d.minWords || words > d.maxWords) ? 'text-amber' : ''}><strong>{words.toLocaleString()}</strong>／{d.minWords}–{d.maxWords} 字</span><span>{ps.length} 個自然段 <small>建議7–9段</small></span><span className="counter-note">不含標題、標點與空白</span></footer>
    </div>
    <div className="editor-assist-bar"><span><Sparkles size={17}/>精修，不只換詞</span><div className="button-row"><Button variant="ghost" onClick={() => openAssistant('deepen')}>加深論證</Button><Button variant="ghost" onClick={() => openAssistant('natural')}>修整生成慣性</Button><Button variant="ghost" onClick={() => openAssistant('voice')}>校準作者風格</Button></div></div>
    {versions && <Dialog title="文章版本紀錄" subtitle="保存標題與正文的快照；完整來源與工作設定請使用 JSON 備份。" onClose={() => setVersions(false)} wide><div className="version-save"><input aria-label="版本名稱" maxLength={200} placeholder="為目前版本取個名字（可留空）" value={versionLabel} onChange={e => setVersionLabel(e.target.value)}/><Button icon={Save} onClick={saveVersion}>保存目前版本</Button></div>{!d.history.length && <Notice>尚無快照。套用 AI 結果、匯入原稿或更換標題前，也會自動保存一份。</Notice>}{d.history.map(h => <div key={h.id} className="history-item"><div><strong>{h.label}</strong><span>{new Date(h.date).toLocaleString('zh-TW')} · {countWords(h.body)}字</span><p>{h.title || '未命名稿件'}</p></div><Button icon={RotateCcw} onClick={() => confirm({ title: '還原這個文章版本？', message: '會先保存目前標題與正文，再載入此快照。來源、命題與段落規劃不會還原，請重新核對；人工審查會失效。', onConfirm: () => { updateDoc(doc => ({ title: h.title, body: h.body, history: snapshot(doc, '還原版本前') })); setVersions(false); notify('已還原文章，請重新對照來源與段落規劃。'); } })}>還原</Button></div>)}</Dialog>}
  </div>;
}

export function ReviewStage({ doc: d, updateReview, onIssue, openAssistant }) {
  const report = submission(d);
  const [filter, setFilter] = useState('all');
  const list = report.issues.filter(x => filter === 'all' || x.severity === filter);
  function setScore(key, value, max) {
    updateReview(r => { const scores = { ...r.scores }; if (value === '') delete scores[key]; else scores[key] = Math.max(0, Math.min(max, Number(value))); return { scores }; });
  }
  return <div className="stage-body">
    <SectionHead kicker="第五步 · 規則先檢查，內容由人判斷" title="不讓漂亮的文字，掩蓋證據缺口。" action={<Button icon={Sparkles} onClick={() => openAssistant('verify')}>逐項查證助手</Button>}>自動檢查只辨識可計算的格式與文字風險；它不會判定新聞真假，也不會計算「AI 比例」。</SectionHead>
    <div className="review-summary"><div className={`review-status-icon ${report.ready ? 'ready' : ''}`}>{report.ready ? <ShieldCheck size={36}/> : <BookCheck size={36}/>}</div><div><span className="eyebrow">目前審閱狀態</span><h3>{report.ready ? '已完成本篇投稿閘門' : report.blocking.length ? '先修正阻斷，再做最終審閱' : '規則檢查通過，等待人工審閱'}</h3><p>{report.blocking.length} 項須修正 · {report.warnings.length} 項提醒 · {report.reviewed ? '人工審閱已記錄' : '人工審閱尚未完成'}</p></div><div className="manual-total"><strong>{report.completeScores ? report.total : '—'}<small>／100</small></strong><span>人工評量，不是機器評分</span></div></div>
    <div className="filter-row" role="group" aria-label="檢核項目篩選">{[['all', '全部', report.issues.length], ['block', '須修正', report.blocking.length], ['warn', '提醒', report.warnings.length]].map(([key, name, count]) => <button key={key} className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{name}<span>{count}</span></button>)}</div>
    <div className="issues-list">{list.length ? list.map((issue, i) => <button key={`${issue.code}-${i}`} className={`issue issue-${issue.severity}`} onClick={() => onIssue(issue)}><span className="issue-icon">{issue.severity === 'block' ? <AlertTriangle size={18}/> : <Eye size={18}/>}</span><span><strong>{issue.message}</strong>{issue.advice && <small>{issue.advice}</small>}<em>前往第 {issue.step + 1} 步{issue.paragraph ? ` · 第${issue.paragraph}段` : ''}</em></span><ArrowRight size={17}/></button>) : <Notice type="success">這個篩選沒有待處理項目。仍需逐項完成下方人工評量。</Notice>}</div>
    <section className="subsection"><SectionHead title="人工編輯評量" action={<Button variant="ghost" onClick={() => updateReview(emptyReview())}>清除本次評量</Button>}>八個面向由你閱讀全文後填寫。嚴格模式須達91分，且沒有任何阻斷；任何內容或證據變更都會清除舊評量。</SectionHead>
      <div className="rubric-grid">{RUBRIC.map(([key, name, max], i) => <label className="rubric-item" key={key}><span className="rubric-number">{String(i + 1).padStart(2, '0')}</span><span>{name}</span><div><input aria-label={`${name}分數`} type="number" min={0} max={max} step={1} placeholder="未評" value={d.review.scores[key] ?? ''} onChange={e => setScore(key, e.target.value, max)}/><span>／{max}</span></div></label>)}</div>
      <div className="form-grid"><Field label="審閱者" required><input maxLength={200} value={d.review.reviewer} onChange={e => updateReview({ reviewer: e.target.value })} placeholder="記錄本次實際審閱者"/></Field><Field label="審查依據與仍須注意之處" required hint="至少12字。說明資料、推論與文章結構如何支持你的評量。"><textarea rows={3} maxLength={5000} value={d.review.note} onChange={e => updateReview({ note: e.target.value })} placeholder="不是只寫「通過」或「很好」，而是留下可回看的判斷依據。"/></Field></div>
      <div className="attestations">{ATTESTATIONS.map(([key, label]) => <label className="check-line" key={key}><input type="checkbox" checked={d.review.attest[key] || false} onChange={e => updateReview(r => ({ attest: { ...r.attest, [key]: e.target.checked } }))}/><span>{label}</span></label>)}</div>
      <Notice type={report.ready ? 'success' : 'info'}>{report.ready ? '已符合本工作台的投稿匯出條件。這是你的人工審閱紀錄，不代表報社採用或第三方事實認證。' : `目前尚未符合純投稿版條件。${d.mode === 'strict' ? '需無阻斷、八項總分至少91分、完整核對聲明與審查紀錄。' : '需無阻斷、完整人工評量、核對聲明與審查紀錄。'}仍可在下一步匯出審閱草稿。`}</Notice>
    </section>
  </div>;
}

export function ExportStage({ doc: d, library, notify, goTo }) {
  const report = submission(d);
  const [busy, setBusy] = useState('');
  async function word(mode) {
    setBusy(mode);
    try { const { exportWord } = await import('../lib/export.mjs'); await exportWord(d, mode); notify(`已產生${mode === 'submission' ? '純投稿版' : '審閱版'} Word 檔案。`); }
    catch (e) { notify(e.message, 'error'); } finally { setBusy(''); }
  }
  async function backup() {
    try { const { exportBackup } = await import('../lib/export.mjs'); exportBackup(library); notify('已匯出全部稿件的 JSON 備份，不包含 API 金鑰。'); } catch (e) { notify(e.message, 'error'); }
  }
  async function copy() { try { await copyText(`${d.title}\n\n${d.body}`); notify('已複製標題與正文。複製文字不等於通過投稿審查。'); } catch (e) { notify(e.message, 'error'); } }
  return <div className="stage-body">
    <SectionHead kicker="第六步 · 從工作台，到你的下一份作品" title="把文章，交到該去的地方。">真正的 Word 格式，不是改副檔名的網頁。投稿正文與研究紀錄，分開輸出。</SectionHead>
    <div className="export-grid">
      <article className="export-card"><div className="document-illustration"><div className="paper-mini"><span/><b/><i/><i/><i/><div className="docx-seal">DOCX</div></div></div><Tag>隨時整理工作進度</Tag><h3>審閱版 Word</h3><p>標題與正文，附上來源、原文摘錄、命題對照、查重紀錄與檢核報告。</p><div className="export-detail"><Check size={15}/>未完成稿會清楚標示審閱草稿</div><div className="export-detail"><Check size={15}/>A4版面、可編輯中文正文</div><Button variant="primary" icon={FileDown} busy={busy === 'review'} disabled={!d.title.trim() || !d.body.trim() || !!busy} onClick={() => word('review')}>匯出審閱版 .docx</Button></article>
      <article className={`export-card ${report.ready ? 'submission-ready' : ''}`}><div className="document-illustration"><div className="paper-mini clean"><b/><i/><i/><i/><div className="docx-seal"><ShieldCheck size={23}/></div></div></div><Tag tone={report.ready ? 'green' : 'amber'}>{report.ready ? '已通過本篇投稿閘門' : '需要先完成投稿檢核'}</Tag><h3>純投稿版 Word</h3><p>只保留標題與正文，不混入評分、來源清單、工作台資訊或審閱附錄。</p><div className="export-detail"><Check size={15}/>正文以外的工作資料不會混入</div><div className="export-detail"><Check size={15}/>嚴格模式須91分以上及無阻斷</div><Button variant="primary" icon={FileDown} busy={busy === 'submission'} disabled={!report.ready || !!busy} onClick={() => word('submission')}>匯出純投稿版 .docx</Button></article>
    </div>
    {!d.title.trim() || !d.body.trim() ? <Notice type="warning">目前尚無完整標題與正文。<button className="inline-link" onClick={() => goTo(3)}>前往編輯器</button>後即可匯出審閱版。</Notice> : !report.ready ? <Notice type="warning">尚有 {report.blocking.length} 項阻斷，人工審閱{report.reviewed ? '已記錄' : '未完成'}。<button className="inline-link" onClick={() => goTo(4)}>查看檢核結果</button>；審閱版仍可正常匯出。</Notice> : <Notice type="success">本篇符合你設定的投稿門檻。匯出前仍應確認實際投稿方式與編輯部最新規定。</Notice>}
    <div className="export-utilities"><div><h3>也為下一次修改，留一份備份。</h3><p>JSON 包含所有稿件、來源、命題、段落規劃、快照與評量。資料保存在這個瀏覽器，不會自動同步到 Google Drive。</p></div><div className="button-row"><Button icon={Download} onClick={backup}>完整 JSON 備份</Button><Button icon={Copy} disabled={!d.body.trim()} onClick={copy}>複製標題與正文</Button></div></div>
    <details className="settings-details"><summary>Word 格式與匯出限制</summary><p>預設 A4、四邊約2.54公分邊界、正文12點、1.5倍行距、首行縮排與18點置中標題。純投稿版沒有頁首、頁尾與查核附錄；審閱版附有工作稿標記與頁碼。字型使用系統可用的中文字型回退，未嵌入字型檔。</p><p>輸出的 Word 可在文字處理軟體編輯；不同軟體或字型環境可能重新分頁。本站不能保證文章獲刊登，也不會替你寄出投稿。</p></details>
  </div>;
}
