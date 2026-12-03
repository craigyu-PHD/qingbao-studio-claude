import React from 'react';
import { BookOpen, ExternalLink, Clock3 } from 'lucide-react';
import { SectionHead, Notice, Tag } from './UI.jsx';
import { ACTIONS, fingerprint, safeUrl } from '../lib/core.mjs';
import { assistantRecords } from '../lib/notebook.mjs';

function SourceLink({ url, children }) {
  const href = safeUrl(url);
  return href ? <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">{children || '開啟依據'}<ExternalLink size={14}/></a> : null;
}

export function ResearchNotebook({ doc }) {
  const notes = assistantRecords(doc);
  if (!notes.length) return null;
  const currentFingerprint = fingerprint(doc);
  return <section className="subsection research-notebook" aria-label="研究與查核紀錄">
    <SectionHead kicker="保留研究脈絡" title="每一次查核，都留下可回看的紀錄。" action={<span className="notebook-count"><BookOpen size={17}/>{notes.length} 份紀錄</span>}>
      保留最近12份助手選題或查核結果。關閉視窗、重新整理與匯出 JSON 後仍可回看；它們不是人工核對認證。
    </SectionHead>
    <div className="notebook-list">{notes.map((note, index) => <details className="notebook-entry" key={note.id} open={index === 0}>
      <summary><span className="notebook-icon"><BookOpen size={18}/></span><span className="notebook-summary"><strong>{ACTIONS[note.action] || '研究紀錄'}</strong><small><Clock3 size={12}/>{Number.isNaN(Date.parse(note.date)) ? '日期未記錄' : new Date(note.date).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}（臺北）</small></span><Tag tone={note.origin === 'api-search' ? 'green' : 'amber'}>{note.origin === 'api-search' ? '有搜尋執行紀錄' : note.origin === 'manual' ? '手動貼回，未由本站查證' : '未確認搜尋完成'}</Tag></summary>
      <div className="notebook-content">
        {!note.data ? <Notice type="warning">這份歷史結果的格式無法解析。原始內容仍保留於 JSON 備份，不會自動覆蓋稿件或當成已查核。</Notice> : <>
          {note.fingerprint && note.fingerprint !== currentFingerprint && <Notice type="warning">稿件或來源已在這份紀錄建立後變更。本紀錄僅供回顧，請以最新材料重新核對。</Notice>}
          <p className="prewrap notebook-abstract">{note.data.summary}</p>
          {note.data.kind === 'research' && note.data.topics.map((topic, i) => <article className="notebook-finding" key={i}>
            <span className="eyebrow">選題 {String(i + 1).padStart(2, '0')}</span><h3>{topic.title}</h3>
            <p>{topic.event}</p><p>{topic.angle}</p>{topic.reason && <p><strong>提案理由：</strong>{topic.reason}</p>}
            <p className="field-hint">助手提供的查重描述：{topic.risk}。請自行閱讀檢索資料確認。</p>
            <div className="notebook-links">{topic.sources.map((url, j) => <SourceLink url={url} key={j}>候選依據 {j + 1}</SourceLink>)}</div>
          </article>)}
          {note.data.kind === 'review' && note.data.findings.map((finding, i) => <article className="notebook-finding" key={i}>
            <div className="meta-row"><span className="mini-index">主張 {String(i + 1).padStart(2, '0')}</span><Tag>{finding.status}</Tag></div>
            <h3>{finding.claim}</h3><p><strong>依據與限制：</strong>{finding.evidence || '尚未提供'}</p>
            <p><strong>修改建議：</strong>{finding.suggestion || '尚未提供'}</p><SourceLink url={finding.url}/>
          </article>)}
          {note.citations.length > 0 && <div className="notebook-citations"><strong>服務回傳的來源連結</strong>{note.citations.map((citation, i) => <SourceLink key={i} url={citation.url}>{citation.title}</SourceLink>)}</div>}
        </>}
      </div>
    </details>)}</div>
    <p className="field-hint">紀錄完整保存在 JSON 備份；Word 審閱版保留已整理的來源與人工審查資料，不會把未採用的 AI 提案混入正文。</p>
  </section>;
}
