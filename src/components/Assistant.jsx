import React, { useMemo, useRef, useState } from 'react';
import { Sparkles, Copy, Download, ShieldCheck, ArrowRight, Link2, X } from 'lucide-react';
import { Dialog, Button, Field, Notice, Tag, copyText } from './UI.jsx';
import { ACTIONS, fingerprint, snapshot, uid, safeUrl } from '../lib/core.mjs';
import { buildFullPrompt, parseAIResult } from '../lib/prompt.mjs';
import rules from '../data/writing-rules.md?raw';
import { makeAssistantNote } from '../lib/notebook.mjs';

export function Assistant({ doc, initialAction = 'research', updateDoc, config, setConfig, onClose, notify }) {
  const [target] = useState({ id: doc.id, fingerprint: fingerprint(doc) });
  const [action, setAction] = useState(initialAction);
  const [tab, setTab] = useState('prompt');
  const [raw, setRaw] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [meta, setMeta] = useState(null);
  const controller = useRef(null);
  const prompt = useMemo(() => buildFullPrompt(rules, doc, action), [doc, action]);
  const stale = doc.id !== target.id || fingerprint(doc) !== target.fingerprint;
  function close() { controller.current?.abort(); onClose(); }
  async function copyPrompt() { try { await copyText(prompt); notify('已複製完整規則與本篇材料。貼到你使用的 AI，完成後將 JSON 結果貼回。'); } catch (e) { setError(e.message); } }
  async function downloadPrompt() {
    try { const { downloadBlob } = await import('../lib/export.mjs');
      downloadBlob(new Blob([prompt], { type: 'text/plain;charset=utf-8' }), `青報寫作提示詞_${ACTIONS[action]}.txt`);
    } catch (e) { setError(e.message); }
  }
  async function downloadResult() {
    try { const { downloadBlob } = await import('../lib/export.mjs');
      downloadBlob(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json;charset=utf-8' }), `青報助手結果_${ACTIONS[action]}.json`);
      notify('已保存單次助手結果；這不是全部稿件的工作備份。');
    } catch (e) { setError(e.message); }
  }
  function preview(text = raw) {
    try { setResult(parseAIResult(text)); setError(''); } catch (e) { setError(e.message); setResult(null); }
  }
  async function requestAI() {
    setError(''); setResult(null); setMeta(null); setBusy(true);
    const abort = new AbortController(); controller.current = abort;
    const timeout = setTimeout(() => abort.abort(), 185000);
    try {
      const healthResponse = await fetch('/api/health', { signal: abort.signal });
      if (!healthResponse.ok) throw new Error('本機服務未連線，請從「點我啟動青報寫作室.command」啟動。');
      const health = await healthResponse.json();
      const response = await fetch('/api/assist', { method: 'POST', signal: abort.signal, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': health.csrfToken, ...(config.key.trim() ? { 'X-API-Key': config.key.trim() } : {}) }, body: JSON.stringify({ action, document: { ...doc, history: [], assistantNotes: [] }, model: config.model, consent }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '服務發生錯誤，原稿沒有變更。');
      setRaw(data.text); setMeta(data); preview(data.text);
    } catch (e) { setError(e.name === 'AbortError' ? '請求已取消或連線逾時。原稿沒有變更。' : e.message); }
    finally { clearTimeout(timeout); setBusy(false); controller.current = null; }
  }
  function apply() {
    if (stale) { setError('稿件已在結果產生後變更。請關閉助手並重新以最新材料執行，避免覆蓋新進度。'); return; }
    if (result.kind === 'article') {
      if (result.body.length > 60000) { setError('文章超過60,000字元，請先縮減內容。'); return; }
      updateDoc(d => ({ title: result.title, body: result.body, stage: 3, history: snapshot(d, `套用「${ACTIONS[action]}」前`) }));
      notify('已套用文章；原稿已存入版本紀錄。內容變更後須重新進行人工審查。');
    } else if (result.kind === 'titles') {
      updateDoc({ titles: result.titles.map(t => t.title), stage: 3 }); notify('已加入標題提案，請在編輯器選擇要採用的一個。');
    } else {
      let note;
      try { note = makeAssistantNote(result, doc, action, meta); }
      catch (e) { setError(e.message); return; }
      const sources = [], used = new Set(doc.sources.map(s => safeUrl(s.url)).filter(Boolean));
      if (result.kind === 'research') for (const source of result.sources) {
        const url = safeUrl(source.url);
        if (url && used.has(url)) continue;
        if (url) used.add(url);
        sources.push({ ...source, url, id: uid(), status: 'pending', verificationNote: '' });
      }
      if (doc.sources.length + sources.length > 100) { setError('加入後會超過100筆來源，尚未套用。請先保存結果 JSON，整理現有來源後再加入；不會靜默丟棄材料。'); return; }
      updateDoc(d => ({
        ...(result.kind === 'research' ? { sources: [...d.sources, ...sources], research: note.result } : {}),
        assistantNotes: [note, ...(d.assistantNotes || [])].slice(0, 12),
      }));
      notify(result.kind === 'research' ? '已保留選題與待核對來源。可在第2步「研究與查核紀錄」回看完整結果。' : '已保留查核建議，可在第2步回看；不會取代既有選題，也不會自動勾選來源或評分。');
    }
    onClose();
  }
  return <Dialog title="寫作助手" subtitle="讓 AI 處理材料，讓你掌握每一次判斷。" onClose={close} wide>
    <div className="assistant-intro"><div className="assistant-mark"><Sparkles size={26}/></div><p>已載入附件的32節寫作規則，以及本篇題目、來源、命題與原稿。<strong>先預覽，後套用；不會直接覆蓋文章。</strong></p></div>
    <Field label="這次要完成什麼？"><select value={action} onChange={e => { setAction(e.target.value); setResult(null); setRaw(''); setMeta(null); }} disabled={busy}>{Object.entries(ACTIONS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
    <div className="segmented" role="tablist" aria-label="助手使用方式">{[['prompt', '複製提示詞'], ['api', '直接連線 AI'], ['paste', '貼回 AI 結果']].map(([key, name]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{name}</button>)}</div>
    {tab === 'prompt' && <div className="stack">
      <Notice title="不需要 API 金鑰">複製這份完整提示詞，到你使用的 AI 對話中執行，再切換「貼回 AI 結果」。這是手動往返，不會冒充已在本站完成研究。</Notice>
      <textarea className="prompt-preview" aria-label="完整寫作提示詞" value={prompt} readOnly spellCheck={false}/>
      <div className="button-row"><Button variant="primary" icon={Copy} onClick={copyPrompt}>複製完整提示詞</Button><Button icon={Download} onClick={downloadPrompt}>儲存 TXT</Button><Button variant="ghost" icon={ArrowRight} onClick={() => setTab('paste')}>貼回結果</Button></div>
    </div>}
    {tab === 'api' && <div className="stack">
      <Notice title="使用你自己的 OpenAI API">金鑰只保留在目前頁面的記憶體，重新整理即清除，不會寫進稿件、瀏覽器儲存或 JSON 備份。ChatGPT 網頁方案不等於本站的 API 授權。</Notice>
      <div className="form-grid"><Field label="API 金鑰" hint={config.configured ? '本機 .env 已設定金鑰，可留空使用。' : '尚未設定時可繼續使用提示詞往返及所有本機功能。'}><input type="password" autoComplete="off" placeholder="輸入你的 API 金鑰" value={config.key} onChange={e => setConfig(c => ({ ...c, key: e.target.value }))}/></Field><Field label="模型名稱" hint="需為帳號有權使用、支援 Responses API 的模型。"><input value={config.model} maxLength={80} onChange={e => setConfig(c => ({ ...c, model: e.target.value }))}/></Field></div>
      <label className="check-line consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/><span>我同意將本篇稿件與來源材料傳送到 OpenAI，並承擔可能產生的 API 與搜尋費用。研究選題及查證將要求網路搜尋。</span></label>
      <div className="button-row"><Button variant="primary" icon={Sparkles} busy={busy} disabled={!consent || !config.model.trim()} onClick={requestAI}>{busy ? '正在處理，原稿不會被更動' : '執行並預覽結果'}</Button>{busy && <Button icon={X} onClick={() => controller.current?.abort()}>取消連線</Button>}</div>
    </div>}
    {tab === 'paste' && <div className="stack">
      <Field label="貼上 AI 回傳的 JSON" hint="提示詞已要求結構化 JSON。一般正文可直接貼在第4步編輯器，不必強行轉成 JSON。"><textarea rows={8} value={raw} maxLength={250000} placeholder={'{"kind":"article","title":"文章標題","body":"文章正文"}'} onChange={e => { setRaw(e.target.value); setResult(null); setMeta(null); setError(''); }}/></Field>
      <Button variant="primary" icon={ShieldCheck} disabled={!raw.trim()} onClick={() => preview()}>檢查格式並預覽</Button>
    </div>}
    {error && <Notice type="danger">{error}</Notice>}
    {meta && <div className="meta-row"><Tag tone={meta.searched ? 'green' : 'amber'}>{meta.searched ? '本次有搜尋工具執行紀錄' : '本次無已完成搜尋紀錄'}</Tag><span>模型：{meta.model}</span>{meta.warning && <Notice type="warning">{meta.warning}</Notice>}</div>}
    {result && <section className="ai-result">
      <div className="section-head compact"><div><span className="eyebrow">結果預覽</span><h3>確認內容，再加入工作台</h3></div><Tag>尚未套用</Tag></div>
      {result.kind === 'article' && <article className="reading-preview"><h2>{result.title}</h2>{result.body.split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</article>}
      {result.kind === 'titles' && result.titles.map((t, i) => <div className="result-item" key={i}><strong>{i + 1}　{t.title}</strong><p>{t.angle}</p></div>)}
      {result.kind === 'research' && <><p className="prewrap">{result.summary}</p>{result.topics.map((t, i) => <div className="result-item" key={i}><Tag>{t.risk}</Tag><h3>{t.title}</h3><p>{t.event}</p><p>{t.angle}</p></div>)}<p className="muted">將加入 {result.sources.length} 筆候選來源（重複網址會略過），全部仍需人工核對。</p></>}
      {result.kind === 'review' && <><p className="prewrap">{result.summary}</p>{result.findings.map((f, i) => <div className="result-item" key={i}><Tag>{f.status}</Tag><h3>{f.claim}</h3><p>{f.evidence}</p><p>{f.suggestion}</p>{safeUrl(f.url) && <a href={safeUrl(f.url)} target="_blank" rel="noopener noreferrer">查看依據 <Link2 size={14}/></a>}</div>)}</>}
      {meta?.citations?.length > 0 && <details><summary>本次搜尋提供的來源連結</summary>{meta.citations.map((c, i) => safeUrl(c.url) && <p key={i}><a href={safeUrl(c.url)} target="_blank" rel="noopener noreferrer">{c.title}</a></p>)}</details>}
      <Notice type="warning">AI 產出不等於已查證。套用後仍須核對原文、日期、數字、引言、推論與查重；不會自動取得投稿資格。</Notice>
      {stale && <Notice type="danger">目前稿件已變更，為避免覆蓋新進度，本次結果不允許直接套用。</Notice>}
      <div className="button-row"><Button variant="primary" icon={ArrowRight} disabled={stale || busy} onClick={apply}>{result.kind === 'article' ? '保留原稿快照並套用文章' : result.kind === 'titles' ? '加入標題提案' : '保留結果與待核對材料'}</Button><Button icon={Download} onClick={downloadResult}>儲存結果 JSON</Button></div>
    </section>}
  </Dialog>;
}
