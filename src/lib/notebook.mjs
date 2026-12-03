import { ACTIONS, fingerprint, safeUrl, uid } from './core.mjs';
import { parseAIResult } from './prompt.mjs';

/** Keep complete structured results. Never slice serialized JSON into an unreadable record. */
export function makeAssistantNote(result, doc, action, meta = null) {
  const parsed = parseAIResult(JSON.stringify(result));
  if (!['research', 'review'].includes(parsed.kind)) throw new Error('研究紀錄僅接受選題或查核結果。');
  const serialized = JSON.stringify(parsed);
  if (serialized.length > 60000) throw new Error('這份結果超過研究紀錄的60,000字元上限，尚未套用。請先儲存原始 JSON，再請 AI 分批整理，避免截斷或遺失內容。');
  const citations = (meta?.citations || []).filter(c => safeUrl(c.url) && safeUrl(c.url).length <= 2000).slice(0, 50).map(c => ({
    title: String(c.title || c.url).slice(0, 500), url: safeUrl(c.url),
  }));
  return {
    id: uid(), date: new Date().toISOString(), action: Object.hasOwn(ACTIONS, action) ? action : 'verify',
    fingerprint: fingerprint(doc), origin: !meta ? 'manual' : meta.searched ? 'api-search' : 'api-unconfirmed',
    result: serialized, citations,
  };
}

/** V1 compatibility: expose an older single saved result without mutating the original. */
export function assistantRecords(doc) {
  const notes = [...(doc.assistantNotes || [])];
  if (notes.length < 12 && doc.research && !notes.some(note => note.result === doc.research)) {
    try {
      const result = parseAIResult(doc.research);
      if (['research', 'review'].includes(result.kind)) notes.push({
        id: 'legacy-research', date: doc.updatedAt, action: result.kind === 'research' ? 'research' : 'verify',
        fingerprint: '', origin: 'manual', result: doc.research, citations: [], legacy: true,
      });
    } catch {
      notes.push({ id: 'legacy-invalid', date: doc.updatedAt, action: 'verify', fingerprint: '', origin: 'manual', result: doc.research, citations: [], legacy: true });
    }
  }
  return notes.map(note => {
    try { return { ...note, data: parseAIResult(note.result) }; }
    catch { return { ...note, data: null }; }
  });
}
