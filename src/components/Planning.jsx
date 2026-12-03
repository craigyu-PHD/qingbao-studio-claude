import React, { useState } from 'react';
import { Globe2, Landmark, Sparkles, Plus, Search, ExternalLink, Pencil, Trash2, Link2, Layers3, ArrowUp, ArrowDown, ShieldCheck, FileSearch, Lightbulb } from 'lucide-react';
import { Button, Field, Notice, Empty, Dialog, SectionHead, Tag } from './UI.jsx';
import { TASKS, today, safeUrl, sourceProblems, makeSource, makeClaim, outlineTemplate, TOPOLOGIES } from '../lib/core.mjs';
import { ResearchNotebook } from './ResearchNotebook.jsx';

export function TopicStage({ doc: d, updateDoc, openAssistant }) {
  let research;
  try { research = d.research ? JSON.parse(d.research) : null; } catch { research = null; }
  return <div className="stage-body">
    <SectionHead kicker="第一步 · 選定一件值得分析的事" title="好文章，從一個好問題開始。" action={<Button icon={Sparkles} onClick={() => openAssistant('research')}>協助找題目</Button>}>把「想談的議題」收斂成「具體事件、主要矛盾與分析問題」。</SectionHead>
    <div className="column-choices" role="group" aria-label="投稿專欄">
      {[['兩岸論壇', Landmark, '從中共自身的目標、手段與制度矛盾切入。'], ['國際瞭望', Globe2, '從行為者利益、戰略限制與國際影響切入。']].map(([name, Icon, description]) => <button key={name} className={`column-choice ${d.column === name ? 'selected' : ''}`} aria-pressed={d.column === name} onClick={() => updateDoc({ column: name, taiwanMode: false })}><div className="column-icon"><Icon size={23}/></div><div><span className="choice-title">{name}</span><span>{description}</span></div><span className="radio-mark"/></button>)}
    </div>
    <div className="planning-grid"><div className="stack">
      <Field label="核心事件" required hint="交代誰、何時、做了什麼。不要只寫「中國經濟」或「國際局勢」。"><textarea rows={3} maxLength={4000} value={d.topic} placeholder="例如：某機構於某日公布一項政策，具體改變了哪些規則或資源配置？" onChange={e => updateDoc({ topic: e.target.value })}/></Field>
      <div className="form-grid"><Field label="事件日期" required hint="事件發生日期，不一定等於新聞發布日期。"><input type="date" value={d.eventDate} onChange={e => updateDoc({ eventDate: e.target.value })}/></Field><Field label="本次任務"><select value={d.task} onChange={e => updateDoc({ task: e.target.value })}>{TASKS.map(t => <option key={t}>{t}</option>)}</select></Field></div>
      {d.eventDate > today() && <Notice type="warning">這是未來日期。請將事件寫為「預定」或「計畫」，不要當作已经發生。</Notice>}
      <Field label="主要矛盾／分析問題" required hint="希望達成什麼？什麼條件、成本或機制可能讓結果偏離目標？"><textarea rows={3} maxLength={4000} value={d.conflict} placeholder="目標與手段之間，最需要證據釐清的是什麼？" onChange={e => updateDoc({ conflict: e.target.value })}/></Field>
      <details className="settings-details"><summary>稿件規格與進階設定</summary><div className="stack">
        <Field label="品質模式"><select value={d.mode} onChange={e => updateDoc({ mode: e.target.value })}><option value="strict">嚴格投稿｜需完成91分人工審查</option><option value="balanced">均衡討論｜字數與段數改為提醒</option></select></Field>
        <div className="form-grid"><Field label="正文最少字數"><input type="number" min={100} max={15000} value={d.minWords} onChange={e => { const n = Number(e.target.value); if (n >= 100 && n <= 15000) updateDoc({ minWords: n, maxWords: Math.max(n, d.maxWords) }); }}/></Field><Field label="正文最多字數"><input type="number" min={d.minWords} max={20000} value={d.maxWords} onChange={e => { const n = Number(e.target.value); if (n >= d.minWords && n <= 20000) updateDoc({ maxWords: n }); }}/></Field></div>
        <p className="field-hint">預設2100–2300字、7–9段，來自你的附件，不是已查核的報社最新官方規定。字數只計文字與數字，不含標題、標點及空白。</p>
        {d.column === '兩岸論壇' && <label className="check-line"><input type="checkbox" checked={d.taiwanMode} onChange={e => updateDoc({ taiwanMode: e.target.checked })}/><span>本次明確採用「傳統心防型」，需要討論臺灣、國軍或政策因應。</span></label>}
      </div></details>
    </div><aside className="editorial-note"><span className="note-number">01</span><span className="eyebrow">寫作的起點</span><h3>先問問題，<br/>不要先下結論。</h3><div className="note-rule"/><p>一個核心事件<br/><span>＋</span> 一個主要矛盾<br/><span>＋</span> 一個制度或戰略問題</p><blockquote>「立場不得凌駕事實，批判不得取代證據。」</blockquote><span className="note-caption">依你的作者指紋與寫作準則</span></aside></div>
    {research?.kind === 'research' && <section className="research-results"><SectionHead title="保留的選題提案" action={<Button icon={Sparkles} onClick={() => openAssistant('more')}>再找五個</Button>}>以下為待審閱提案，風險描述不等於本站已完成查重。</SectionHead><p className="prewrap">{research.summary}</p><div className="proposal-grid">{research.topics.map((t, i) => <article className="proposal" key={i}><Tag>{t.risk || '待查重'}</Tag><h3>{t.title}</h3><p>{t.event}</p><p>{t.angle}</p><Button onClick={() => updateDoc({ topic: t.event.slice(0, 4000), conflict: t.angle.slice(0, 4000), duplicate: { ...d.duplicate, risk: 'pending' } })}>採用此事件與切角</Button></article>)}</div></section>}
  </div>;
}

export function SourceDialog({ source, onSave, onClose }) {
  const [form, setForm] = useState({ ...source });
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(source);
  function requestClose() { if (dirty) setDiscard(true); else onClose(); }
  function change(key, value) {
    setDiscard(false);
    setForm(f => ({ ...f, [key]: value, ...(key !== 'status' && f.status === 'verified' ? { status: 'pending' } : {}) }));
  }
  function submit(e) {
    e.preventDefault();
    if (!form.title.trim()) return setError('請先填寫來源標題。');
    if (form.url && !safeUrl(form.url)) return setError('來源網址必須為有效的 HTTP(S) 網址，不能包含帳號或密碼。');
    if (form.status === 'verified') {
      const problems = sourceProblems(form);
      if (problems.length) return setError(`還不能標成已核對：${problems.join('；')}。`);
    }
    onSave(form);
  }
  return <Dialog title="整理一筆證據來源" subtitle="摘錄、核對與判斷，保留在同一個地方。" onClose={requestClose} wide><form onSubmit={submit} className="stack">
    <Field label="來源標題" required><input maxLength={500} value={form.title} onChange={e => change('title', e.target.value)} placeholder="原始新聞、報告或文件的標題"/></Field>
    <div className="form-grid"><Field label="原始發布機構" hint="轉載同一報導，不應被當成兩個獨立來源。"><input maxLength={300} value={form.publisher} onChange={e => change('publisher', e.target.value)} placeholder="發布機構或原始媒體"/></Field><Field label="發布日期"><input type="date" max={today()} value={form.date} onChange={e => change('date', e.target.value)}/></Field></div>
    <Field label="原文網址"><input type="text" inputMode="url" maxLength={2000} value={form.url} onChange={e => change('url', e.target.value)} placeholder="https://…"/></Field>
    <Field label="來源分級" hint="分級是取材優先順序，不等於內容一定正確。"><select value={form.tier} onChange={e => change('tier', e.target.value)}><option value="1">第一級｜官方、政策、法律、統計與國際組織</option><option value="2">第二級｜主要國際通訊社與媒體</option><option value="3">第三級｜研究機構、大學與學術期刊</option><option value="4">第四級｜產業媒體與其他專業公開資料</option></select></Field>
    <Field label="支持主張的原文摘錄" hint="至少10字才可標示人工已核對。摘錄只是證據，仍須確認上下文。"><textarea rows={4} maxLength={20000} value={form.excerpt} onChange={e => change('excerpt', e.target.value)} placeholder="貼上你實際讀到、可支持本篇主張的段落。"/></Field>
    <Field label="人工核對紀錄" hint="記錄你核對了哪些日期、數字、引言或上下文，以及仍有什麼限制。"><textarea rows={3} maxLength={5000} value={form.verificationNote} onChange={e => change('verificationNote', e.target.value)} placeholder="例如核對段落位置、發布日期與引用範圍；至少8字。"/></Field>
    <Field label="核對狀態" hint="修改已核對來源的內容，會自動退回待核對；完成核對後再選取已核對。"><select value={form.status} onChange={e => change('status', e.target.value)}><option value="pending">待核對｜尚未完成原文確認</option><option value="verified">人工已核對｜由我確認並留下紀錄</option><option value="conflict">資料有矛盾｜需要釐清</option><option value="excluded">排除｜不作為本篇證據</option></select></Field>
    {error && <Notice type="danger">{error}</Notice>}
    {discard && <Notice type="warning" title="這筆來源還有尚未儲存的修改。"><p>繼續編輯並儲存，或明確選擇放棄；按 Esc 或點擊背景不會直接清掉內容。</p><div className="button-row"><Button type="button" variant="primary" onClick={() => setDiscard(false)}>繼續編輯</Button><Button type="button" variant="danger" onClick={onClose}>放棄這次修改</Button></div></Notice>}
    <div className="dialog-actions"><Button type="button" onClick={requestClose}>取消</Button><Button type="submit" variant="primary" icon={ShieldCheck}>儲存來源</Button></div>
  </form></Dialog>;
}

export function SourcesStage({ doc: d, updateDoc, openAssistant, confirm }) {
  const [editing, setEditing] = useState(null);
  const dup = d.duplicate;
  const query = dup.query || `${d.topic.slice(0, 100)} 青年日報 ${d.column}`;
  const changeDup = patch => updateDoc({ duplicate: { ...dup, ...patch } });
  const status = { pending: ['待核對', 'amber'], verified: ['人工已核對', 'green'], conflict: ['有矛盾', 'red'], excluded: ['已排除', ''] };
  return <div className="stage-body">
    <SectionHead kicker="第二步 · 先有材料，再有判斷" title="讓每個主張，都找得到依據。" action={<Button variant="primary" icon={Plus} disabled={d.sources.length >= 100} onClick={() => setEditing(makeSource())}>新增來源</Button>}>保留原文摘錄與核對紀錄；搜尋到資料，不等於資料已被證實。</SectionHead>
    <div className="stats-ribbon"><span><b>{d.sources.filter(s => s.status !== 'excluded').length}</b> 使用中來源</span><span><b>{d.sources.filter(s => s.status === 'verified').length}</b> 人工已核對</span><span><b>{d.sources.filter(s => s.status === 'pending' || s.status === 'conflict').length}</b> 尚需釐清</span><Button variant="ghost" icon={Sparkles} onClick={() => openAssistant('verify')}>開啟查證助手</Button></div>
    {!d.sources.length ? <Empty icon={FileSearch} title="還沒有證據來源" action={<Button icon={Plus} onClick={() => setEditing(makeSource())}>整理第一個來源</Button>}>先從一份官方文件、原始報導或研究開始。資料不足時，保留「待核對」比假裝完整更重要。</Empty> : <div className="source-list">{d.sources.map((s, i) => <article key={s.id} className={`source-card ${s.status === 'excluded' ? 'excluded' : ''}`}><div className="source-index">{String(i + 1).padStart(2, '0')}</div><div className="source-content"><div className="meta-row"><Tag tone={status[s.status][1]}>{status[s.status][0]}</Tag><span>第{s.tier}級來源</span><span>{s.publisher || '機構未填'} · {s.date || '日期未填'}</span></div><h3>{s.title}</h3><p className="clamp-3">{s.excerpt || '尚未摘錄原文。請記錄能支持主張的段落，而不是只保留網址。'}</p>{safeUrl(s.url) && <a className="text-link" href={safeUrl(s.url)} target="_blank" rel="noopener noreferrer">開啟原文 <ExternalLink size={13}/></a>}</div><div className="card-actions"><button className="icon-btn" aria-label={`編輯來源${i + 1}`} onClick={() => setEditing(s)}><Pencil size={17}/></button><button className="icon-btn danger" aria-label={`刪除來源${i + 1}`} onClick={() => confirm({ title: '刪除這個來源？', message: '已連到此來源的命題會留下缺口，必須重新連結證據。', danger: true, onConfirm: () => updateDoc({ sources: d.sources.filter(x => x.id !== s.id) }) })}><Trash2 size={17}/></button></div></article>)}</div>}
    <section className="subsection"><SectionHead kicker="新穎度檢查" title="同一事件，是否已經被寫過？" action={<a className="btn btn-secondary" href={`https://www.google.com/search?q=${encodeURIComponent(query)}`} target="_blank" rel="noopener noreferrer"><Search size={16}/>開啟查重搜尋</a>}>會開啟外部搜尋，不會自動把結果標為低風險。請比較事件、議題與核心切角。</SectionHead>
      <div className="form-grid"><Field label="實際使用的搜尋詞"><input maxLength={2000} value={dup.query} placeholder={query.slice(0, 150)} onChange={e => changeDup({ query: e.target.value })}/></Field><Field label="查詢日期"><input type="date" max={today()} value={dup.checkedAt} onChange={e => changeDup({ checkedAt: e.target.value })}/></Field></div>
      <Field label="檢索紀錄網址" hint="可貼搜尋結果頁與相關文章網址，每行一個。沒有找到相同文章也要保留搜尋頁。"><textarea rows={2} maxLength={10000} value={dup.urls} onChange={e => changeDup({ urls: e.target.value })} placeholder="貼上你實際檢視過的網址。"/></Field>
      <div className="form-grid"><Field label="你判定的重複風險"><select value={dup.risk} onChange={e => changeDup({ risk: e.target.value })}><option value="pending">尚未完成查重</option><option value="low">低｜尚未發現高度近似切角</option><option value="medium">中｜相似議題，但有新事件、資料或機制</option><option value="high">高｜事件與核心論點高度相同</option></select></Field><Field label="判斷依據"><textarea rows={3} maxLength={5000} value={dup.note} placeholder="你讀到哪些文章？本篇新增了什麼？有哪些搜尋限制？" onChange={e => changeDup({ note: e.target.value })}/></Field></div>
      {dup.risk === 'high' && <><Notice type="danger">高風險題目不能進入正式投稿匯出。請提出至少三個替代切角，重定主題後重新查重。</Notice><Field label="替代切角" hint="每行一個，至少三個不同的分析方向。"><textarea rows={4} maxLength={5000} value={dup.alternatives} onChange={e => changeDup({ alternatives: e.target.value })}/></Field></>}
    </section>
    <ResearchNotebook doc={d}/>
    {editing && <SourceDialog source={editing} onClose={() => setEditing(null)} onSave={source => { updateDoc({ sources: d.sources.some(s => s.id === source.id) ? d.sources.map(s => s.id === source.id ? source : s) : [...d.sources, source] }); setEditing(null); }}/>}
  </div>;
}

export function ArgumentStage({ doc: d, updateDoc, confirm }) {
  function claimPatch(id, patch) { updateDoc({ claims: d.claims.map(c => c.id === id ? { ...c, ...patch } : c) }); }
  function outlinePatch(id, patch) { updateDoc({ outline: d.outline.map(p => p.id === id ? { ...p, ...patch } : p) }); }
  function move(index, delta) { const list = [...d.outline], next = index + delta; if (next < 0 || next >= list.length) return; [list[index], list[next]] = [list[next], list[index]]; updateDoc({ outline: list }); }
  return <div className="stage-body">
    <SectionHead kicker="第三步 · 把資料轉成論證" title="這篇文章，究竟要證明什麼？">不是把新聞排在一起，而是讓證據、比較與判斷形成一條清楚主線。</SectionHead>
    <Field label="一句核心命題" required hint="這是編輯用的論證摘要，不要求正文照抄，也不是完整內部推理過程。"><textarea rows={3} maxLength={4000} value={d.thesis} placeholder="這個事件透過什麼機制，暴露哪一項制度或戰略限制？證據允許判斷到哪裡？" onChange={e => updateDoc({ thesis: e.target.value })}/></Field>
    <Field label="鎖定核心概念" hint="核心概念可以重複，不要為了去重而隨機改名。以頓號分隔。"><input maxLength={2000} value={d.concepts} placeholder="例如：政策目標、執行成本、糾錯能力" onChange={e => updateDoc({ concepts: e.target.value })}/></Field>
    <section className="subsection"><SectionHead title="原子命題與證據" action={<Button icon={Plus} disabled={d.claims.length >= 100} onClick={() => updateDoc({ claims: [...d.claims, makeClaim()] })}>新增命題</Button>}>每個命題只說一件事。推論也需要來源依據，不能只靠語氣變得可信。</SectionHead>
      {!d.claims.length && <Empty icon={Link2} title="先拆出最重要的一項主張">從已整理的材料，寫下一個事實或有條件的推論，並連結它的依據。</Empty>}
      <div className="claim-list">{d.claims.map((c, i) => <article className="claim-card" key={c.id}><header><span className="mini-index">命題 {String(i + 1).padStart(2, '0')}</span><select aria-label={`命題${i + 1}性質`} value={c.kind} onChange={e => claimPatch(c.id, { kind: e.target.value })}>{['事實', '推論', '背景', '比較', '限定', '反例', '結果'].map(k => <option key={k}>{k}</option>)}</select><button className="icon-btn danger" aria-label={`刪除命題${i + 1}`} onClick={() => confirm({ title: '刪除這項命題？', message: '這項命題與來源連結將移除，正文不會被改動。', danger: true, onConfirm: () => updateDoc({ claims: d.claims.filter(x => x.id !== c.id) }) })}><Trash2 size={16}/></button></header><textarea aria-label={`命題${i + 1}內容`} rows={2} maxLength={3000} value={c.text} placeholder="用一句話寫下一件能被檢驗的事，或保留限定的推論。" onChange={e => claimPatch(c.id, { text: e.target.value })}/><div className="claim-sources"><span className="field-label">連結證據</span>{d.sources.filter(s => s.status !== 'excluded').length ? d.sources.filter(s => s.status !== 'excluded').map(s => <label key={s.id} className="check-line"><input type="checkbox" checked={c.sourceIds.includes(s.id)} onChange={e => claimPatch(c.id, { sourceIds: e.target.checked ? [...c.sourceIds, s.id] : c.sourceIds.filter(id => id !== s.id) })}/><span>{s.title} <small>／{s.status === 'verified' ? '人工已核對' : '待釐清'}</small></span></label>) : <p className="field-hint">尚無可連結來源，請回第二步整理證據。</p>}</div><label className="check-line contested"><input type="checkbox" checked={c.contested} onChange={e => claimPatch(c.id, { contested: e.target.checked })}/><span>這是高爭議資訊（軍損、權鬥、意圖、匿名情報等），需要兩個獨立來源交叉核對。</span></label></article>)}</div>
    </section>
    <section className="subsection"><SectionHead title="段落路線圖" action={<Button icon={Layers3} onClick={() => d.outline.length ? confirm({ title: '重新建立八段規劃？', message: '這會替換目前的段落規劃與註記，正文不受影響。', onConfirm: () => updateDoc({ outline: outlineTemplate() }) }) : updateDoc({ outline: outlineTemplate() })}>{d.outline.length ? '重設八段規劃' : '建立八段規劃'}</Button>}>拓撲是思考工具，不是段落模板。每段必須新增資訊，並與實際正文對照。</SectionHead>
      {!d.outline.length && <Notice>建議7–9個自然段。按「建立八段規劃」取得可調整的起點；相鄰三段不能完全同構。</Notice>}
      <div className="outline-list">{d.outline.map((p, i) => <article key={p.id} className={`outline-row ${i > 1 && p.topology === d.outline[i - 1].topology && p.topology === d.outline[i - 2].topology ? 'outline-error' : ''}`}><span className="outline-number">{String(i + 1).padStart(2, '0')}</span><div><select aria-label={`第${i + 1}段拓撲`} value={p.topology} onChange={e => outlinePatch(p.id, { topology: e.target.value })}>{Object.entries(TOPOLOGIES).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select><input aria-label={`第${i + 1}段功能`} maxLength={5000} value={p.note} placeholder="本段新增哪些資訊，推進哪一個判斷？" onChange={e => outlinePatch(p.id, { note: e.target.value })}/></div><div className="outline-controls"><button className="icon-btn" aria-label={`第${i + 1}段上移`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15}/></button><button className="icon-btn" aria-label={`第${i + 1}段下移`} disabled={i === d.outline.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15}/></button><button className="icon-btn danger" aria-label={`移除第${i + 1}段規劃`} onClick={() => confirm({ title: '移除此段規劃？', message: '只移除規劃，不會刪除正文段落。', onConfirm: () => updateDoc({ outline: d.outline.filter(x => x.id !== p.id) }) })}><Trash2 size={15}/></button></div></article>)}</div>
      {d.outline.length > 0 && <Button icon={Plus} disabled={d.outline.length >= 20} onClick={() => updateDoc({ outline: [...d.outline, { ...outlineTemplate()[0], topology: 'I' }] })}>新增一段規劃</Button>}
    </section>
  </div>;
}
