import React, { useEffect, useRef, useState } from 'react';
import { Scan, ZoomIn, ZoomOut } from 'lucide-react';
import './canvas.css';

// Offsets are UTF-16 code units, matching textarea.selectionStart and String.slice.
export function paragraphRanges(body = '') {
  const out = [];
  const re = /[^\n]+/g;
  let m;
  while ((m = re.exec(body))) out.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  return out;
}

export function replaceParagraph(body, index, value) {
  const ranges = paragraphRanges(body);
  const at = ranges[index];
  if (at) return body.slice(0, at.start) + value + body.slice(at.end);
  const suffix = value ? `${body.trim() ? '\n\n' : ''}${value}` : '';
  return body + suffix;
}

export function textareaSelection(body, index, start, end) {
  const p = paragraphRanges(body)[index];
  if (!p || end <= start) return null;
  const from = p.start + start, to = p.start + end;
  if (from < p.start || to > p.end) return null;
  return { start: from, end: to, text: body.slice(from, to) };
}

function bodyLayout(body) {
  const ranges = paragraphRanges(body);
  return {
    prefix: body.slice(0, ranges[0]?.start ?? body.length),
    gaps: ranges.slice(1).map((p, i) => body.slice(ranges[i].end, p.start)),
    suffix: ranges.length ? body.slice(ranges.at(-1).end) : '',
  };
}

function serializeSlots(slots, layout, targetIndex = -1) {
  let text = layout.prefix, targetStart = -1, previous = -1;
  slots.forEach((value, index) => {
    if (!value) return;
    if (previous >= 0) text += layout.gaps.slice(previous, index).join('') || '\n\n';
    if (index === targetIndex) targetStart = text.length;
    text += value;
    previous = index;
  });
  return { body: text + layout.suffix, targetStart };
}

export default function A4Editor({ doc, preview, disabled, editPlanFields = true, onChange, onSelection }) {
  const viewport = useRef(null);
  const composing = useRef(false);
  const [size, setSize] = useState({ w: 800, h: 700 });
  const [zoom, setZoom] = useState('width');
  const [view, setView] = useState('workspace');
  const [slots, setSlots] = useState(() => paragraphRanges(doc.body).map(p => p.text));
  const [layout, setLayout] = useState(() => bodyLayout(doc.body));
  const lastEmitted = useRef(null);
  const lastDocId = useRef(doc.id);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { onSelection(null); }, [doc.id, disabled]);
  useEffect(() => {
    if (doc.id !== lastDocId.current || doc.body !== lastEmitted.current) {
      setSlots(paragraphRanges(doc.body).map(p => p.text));
      setLayout(bodyLayout(doc.body));
      lastDocId.current = doc.id;
      lastEmitted.current = doc.body;
    }
  }, [doc.id, doc.body]);

  const source = preview || doc;
  const body = source.body || '';
  const ps = paragraphRanges(body);
  const headings = source.sectionHeadings || [];
  const fontSize = Math.max(10, Math.min(32, Number(doc.bodyFontSize) || 16));
  const scale = view === 'workspace' ? 1 : zoom === 'page'
    ? Math.max(.25, Math.min((size.w - 36) / 794, (size.h - 32) / 1123, 1))
    : typeof zoom === 'number' ? zoom : Math.min(1, (size.w - 36) / 794);
  const pages = [[]];
  let height = 135;
  for (const [index, p] of ps.entries()) {
    const lines = Math.max(1, Math.ceil(p.text.length * fontSize / 570));
    const needed = lines * fontSize * 1.85 + 18 + (index % 2 === 0 && headings[Math.floor(index / 2)] ? 47 : 0);
    if (height + needed > 930 && pages.at(-1).length) { pages.push([]); height = 0; }
    pages.at(-1).push({ ...p, index });
    height += needed;
  }
  const pageList = view === 'workspace' ? [preview ? ps.map((p, index) => ({ ...p, index })) : Array.from({ length: Math.max(8, slots.length) }, (_, index) => ({ text: slots[index] || '', index }))] : pages;
  function selectText(event, index) {
    if (disabled || preview || composing.current) return;
    const start = event.target.selectionStart, end = event.target.selectionEnd;
    if (end <= start || !slots[index]) { onSelection(null); return; }
    const { body: currentBody, targetStart: offset } = serializeSlots(slots, layout, index);
    onSelection({ start: offset + start, end: offset + end, text: currentBody.slice(offset + start, offset + end) });
  }
  function updateParagraph(index, value) {
    const next = [...slots];
    while (next.length <= index) next.push('');
    next[index] = value;
    setSlots(next);
    const nextBody = serializeSlots(next, layout).body;
    lastEmitted.current = nextBody;
    onChange({ body: nextBody });
  }
  function updateHeading(index, value) {
    const next = [...(doc.sectionHeadings || [])];
    while (next.length <= index) next.push('');
    next[index] = value;
    onChange({ sectionHeadings: next });
  }
  return <>
    <div className="paper-controls canvas-controls">
      <div className="view-choice" role="group" aria-label="正文顯示方式">
        <button type="button" aria-pressed={view === 'workspace'} onClick={() => setView('workspace')}>工作稿</button>
        <button type="button" aria-pressed={view === 'a4'} onClick={() => setView('a4')}>A4</button>
      </div>
      <span>{preview ? '草稿預覽' : view === 'a4' ? '閱讀分頁' : editPlanFields ? '點選文字即可編輯' : '正文可直接編輯'}</span>
      {!preview && !disabled && <label className="canvas-font-control">正文字級 <select aria-label="正文字級" value={fontSize} onChange={e => onChange({ bodyFontSize: Number(e.target.value) })}>{[10,12,14,16,18,20,22,24,26,28,30,32].map(n => <option key={n} value={n}>{n}px</option>)}</select></label>}
      {view === 'a4' && <div className="canvas-zoom">
        <button type="button" aria-label="縮小預覽" onClick={() => setZoom(Math.max(.3, scale - .1))}><ZoomOut size={14}/></button>
        <button type="button" onClick={() => setZoom('width')}>{Math.round(scale * 100)}%</button>
        <button type="button" aria-label="放大預覽" onClick={() => setZoom(Math.min(1.5, scale + .1))}><ZoomIn size={14}/></button>
        <button type="button" onClick={() => setZoom(zoom === 'page' ? 'width' : 'page')}><Scan size={14}/>{zoom === 'page' ? '適合寬度' : '整頁'}</button>
      </div>}
    </div>
    <div ref={viewport} className="paper-viewport manuscript-canvas" data-view={view}>
      {pageList.map((page, pageIndex) => <div className="paper-slot" key={pageIndex} style={{ width: view === 'a4' ? 794 * scale : undefined, minHeight: view === 'a4' ? 1123 * scale : undefined }}>
        <article className="a4-paper canvas-paper" style={view === 'a4' ? { zoom: scale, '--body-size': `${fontSize}px` } : { '--body-size': `${fontSize}px` }} aria-label={view === 'workspace' ? '全文工作稿' : `A4 閱讀第 ${pageIndex + 1} 頁`}>
          {pageIndex === 0 && (view === 'workspace' && !preview && !disabled && editPlanFields ? <input className="paper-title canvas-title-input" maxLength={500} aria-label="文章標題" placeholder="在此輸入文章標題" value={doc.title} onChange={e => onChange({ title: e.target.value })}/> : <h1 className="canvas-title">{source.title || '文章標題'}</h1>)}
          {page.map(({ index, text }) => <React.Fragment key={index}>
            {index % 2 === 0 && (view === 'workspace' && !preview && !disabled && editPlanFields ? <input className="canvas-section-heading-input" maxLength={500} aria-label={`第 ${Math.floor(index / 2) + 1} 個小標題`} placeholder={`小標題 ${Math.floor(index / 2) + 1}`} value={headings[Math.floor(index / 2)] || ''} onChange={e => updateHeading(Math.floor(index / 2), e.target.value)}/> : headings[Math.floor(index / 2)] ? <h2 className="canvas-section-heading">{headings[Math.floor(index / 2)]}</h2> : null)}
            {view === 'workspace' && !preview && !disabled ? <textarea className="canvas-paragraph-input" maxLength={60000} aria-label={`正文第 ${index + 1} 段`} placeholder={`第 ${index + 1} 段正文`} rows={Math.max(2, Math.ceil((text || '').length * fontSize / 560))} value={text || ''} onChange={e => updateParagraph(index, e.target.value)} onSelect={e => selectText(e, index)} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={e => { composing.current = false; selectText(e, index); }}/>
              : text ? <p className="canvas-paragraph">{text}</p> : null}
          </React.Fragment>)}
          {view === 'a4' && <div className="paper-page">{pageIndex + 1} / {pages.length}</div>}
        </article>
      </div>)}
    </div>
  </>;
}
