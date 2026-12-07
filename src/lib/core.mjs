import { z } from 'zod';
import { workflowSchema, aiSupportedSources, qualityStatus, workflowStatus } from './workflow-state.mjs';

export const VERSION = '1.0.0';
export const STORAGE_KEY = 'qingbao-studio-v1';
export const STEPS = ['定位題目', '整理證據', '搭建論證', '撰寫文章', '品質檢核', '匯出交付'];
export const TOPOLOGIES = {
  A: '事件 → 判準 → 初步判斷', B: '證據 → 比較 → 推論', C: '官方說法 → 現實條件 → 落差',
  D: '目標 → 手段 → 限制 → 結果', E: '案例 → 操作機制 → 制度診斷', F: '歷史背景 → 近期變化 → 新問題',
  G: '能力 → 使用條件 → 戰略限制', H: '反方解釋 → 檢驗 → 修正判斷', I: '必要的短承接段',
};
export const RUBRIC = [
  ['facts', '真實性與可驗證性', 20], ['argument', '論證完整性', 18], ['coherence', '跨段一致性', 15],
  ['syntax', '句法自然與去同步', 12], ['vocabulary', '詞彙自然度', 10], ['genre', '投稿文體適配', 10],
  ['voice', '作者指紋', 10], ['efficiency', '結構與文字效率', 5],
];
export const ATTESTATIONS = [
  ['facts', '已逐項核對人、事、時、地、數字與引言，沒有虛構資訊。'],
  ['evidence', '已核對來源實際支持各項主張，推論有保留限定，沒有把關聯當因果。'],
  ['structure', '已閱讀全文確認段落功能與規劃相符，沒有概念、主體、時間或分析層級漂移。'],
  ['voice', '已確認原作者觀點、證據加工與結論一致，不是新聞摘要、情緒口號或換詞改寫。'],
];
export const TASKS = ['找題目', '新寫', '改寫', '續寫', '擴寫', '壓縮', '查證', '改投專欄'];
export const ACTIONS = {
  research: '研究選題', more: '再找五個題目', titles: '提案五個標題', draft: '撰寫全文',
  deepen: '加深論證', natural: '修整生成慣性', voice: '校準作者風格', verify: '逐項查證',
  shorten: '壓縮文章', expand: '擴寫文章', continue: '接續寫作', recast: '依目前專欄改投',
};
export const uid = () => globalThis.crypto?.randomUUID?.() ?? `d${Date.now()}${Math.random().toString(36).slice(2)}`;
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const countWords = (s = '') => (s.match(/[\p{L}\p{N}]/gu) || []).length;
export const paragraphs = (s = '') => s.split(/\n\s*\n|\n/).map(p => p.trim()).filter(Boolean);
export const titleParts = (title = '') => title.trim().split(/[\s，,、]+/u).filter(Boolean).map(t => ({ text: t, count: countWords(t) }));
export function safeUrl(value) {
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; }
}
export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value;
}
const s = (max = 5000) => z.string().max(max);
const sourceSchema = z.object({
  id: s(100), title: s(500), publisher: s(300), url: s(2000), date: s(30), tier: z.enum(['1', '2', '3', '4']),
  excerpt: s(20000), status: z.enum(['pending', 'verified', 'conflict', 'excluded']), verificationNote: s(5000),
});
const claimSchema = z.object({ id: s(100), text: s(3000), kind: z.enum(['事實', '推論', '背景', '比較', '限定', '反例', '結果']), sourceIds: z.array(s(100)).max(100), contested: z.boolean() });
const outlineSchema = z.object({ id: s(100), topology: z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']), note: s(5000) });
const reviewSchema = z.object({ reviewer: s(200), note: s(5000), scores: z.record(z.string(), z.number().min(0).max(20)), attest: z.record(z.string(), z.boolean()), fingerprint: s(100) });
export const docSchema = z.object({
  id: s(100), createdAt: s(50), updatedAt: s(50), stage: z.number().int().min(0).max(5),
  title: s(500), body: s(60000), sectionHeadings: z.array(s(500)).max(4).default([]), bodyFontSize: z.number().int().min(10).max(32).default(16), topic: s(4000), eventDate: s(30), conflict: s(4000), thesis: s(4000), concepts: s(2000),
  column: z.enum(['兩岸論壇', '國際瞭望']), task: z.enum(TASKS), mode: z.enum(['strict', 'balanced']), taiwanMode: z.boolean(),
  minWords: z.number().int().min(100).max(15000), maxWords: z.number().int().min(100).max(20000), demo: z.boolean(),
  sources: z.array(sourceSchema).max(100), claims: z.array(claimSchema).max(100), outline: z.array(outlineSchema).max(20),
  duplicate: z.object({ risk: z.enum(['pending', 'low', 'medium', 'high']), query: s(2000), checkedAt: s(30), urls: s(10000), note: s(5000), alternatives: s(5000) }),
  review: reviewSchema,
  history: z.array(z.object({ id: s(100), date: s(50), label: s(200), title: s(500), body: s(60000), sectionHeadings: z.array(s(500)).max(4).optional(), bodyFontSize: z.number().int().min(10).max(32).optional() })).max(15),
  titles: z.array(s(500)).max(20), research: s(60000),
  collaboration: workflowSchema.optional(),
  // Additive V1 field: older backups receive an empty notebook, without losing their drafts.
  assistantNotes: z.array(z.object({
    id: s(100), date: s(50), action: s(80), fingerprint: s(100),
    origin: z.enum(['manual', 'api-search', 'api-unconfirmed']), result: s(60000),
    citations: z.array(z.object({ title: s(500), url: s(2000) })).max(50),
  })).max(12).default([]),
}).refine(d => d.minWords <= d.maxWords, { message: '字數下限不可大於上限。' });
export const librarySchema = z.object({ schemaVersion: z.literal(1), activeId: s(100), documents: z.array(docSchema).min(1).max(100) });
export const emptyReview = () => ({ reviewer: '', note: '', scores: {}, attest: {}, fingerprint: '' });
export const makeSource = () => ({ id: uid(), title: '', publisher: '', url: '', date: '', tier: '1', excerpt: '', status: 'pending', verificationNote: '' });
export const makeClaim = () => ({ id: uid(), text: '', kind: '事實', sourceIds: [], contested: false });
export function makeDoc() {
  const time = new Date().toISOString();
  return {
    id: uid(), createdAt: time, updatedAt: time, stage: 0, title: '', body: '', sectionHeadings: [], bodyFontSize: 16, topic: '', eventDate: today(), conflict: '', thesis: '', concepts: '',
    column: '兩岸論壇', task: '新寫', mode: 'strict', taiwanMode: false, minWords: 2100, maxWords: 2300, demo: false,
    sources: [], claims: [], outline: [], duplicate: { risk: 'pending', query: '', checkedAt: '', urls: '', note: '', alternatives: '' },
    review: emptyReview(), history: [], titles: [], research: '', assistantNotes: [],
  };
}
export function outlineTemplate() {
  return ['A', 'C', 'D', 'B', 'G', 'H', 'I', 'E'].map(topology => ({ id: uid(), topology, note: '' }));
}
export function fingerprint(d) {
  const fields = ['title', 'body', 'sectionHeadings', 'topic', 'eventDate', 'conflict', 'thesis', 'concepts', 'column', 'mode', 'taiwanMode', 'minWords', 'maxWords', 'demo', 'sources', 'claims', 'outline', 'duplicate'];
  const text = JSON.stringify(fields.map(k => d[k]));
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
export function snapshot(d, label) {
  return [{ id: uid(), date: new Date().toISOString(), label, title: d.title, body: d.body, sectionHeadings: [...(d.sectionHeadings || [])], bodyFontSize: d.bodyFontSize || 16 }, ...d.history].slice(0, 15);
}
export function sourceProblems(source) {
  const errors = [];
  if (!source.title.trim()) errors.push('請填寫來源標題');
  if (!source.publisher.trim()) errors.push('請填寫原始發布機構；轉載請填原始來源');
  if (!safeUrl(source.url)) errors.push('請填寫有效的 HTTP(S) 原文網址');
  if (!validDate(source.date) || source.date > today()) errors.push('發布日期必須有效，且不能晚於今天');
  if (source.excerpt.trim().length < 10) errors.push('請貼上至少10字原文摘錄');
  if (source.verificationNote.trim().length < 8) errors.push('請記錄至少8字的核對依據，而非只勾選已查證');
  return errors;
}
export function stepProblems(d, step) {
  if (step === 0) return [!d.topic.trim() && '先寫下本篇的具體事件。', !validDate(d.eventDate) && '請填入有效事件日期。', !d.conflict.trim() && '請填寫主要矛盾或分析問題。'].filter(Boolean);
  if (step === 1) return [!d.sources.filter(x => x.status !== 'excluded').length && '請至少整理一個來源；尚未核實也可以先加入。'].filter(Boolean);
  if (step === 2) return [!d.thesis.trim() && '請寫下這篇文章要證明的核心命題。', !d.claims.some(c => c.text.trim()) && '請至少建立一項原子命題。', !d.outline.length && '請建立段落規劃。'].filter(Boolean);
  if (step === 3) return [!d.title.trim() && '請填寫標題。', !d.body.trim() && '請撰寫或匯入正文。'].filter(Boolean);
  return [];
}
export function audit(d) {
  // AI evidence checks remain distinct from human verification in stored data.
  const supported = aiSupportedSources(d);
  if (supported.size) d = { ...d, sources: d.sources.map(s => s.status !== 'excluded' && supported.has(s.id) ? { ...s, status: 'verified', verificationNote: supported.get(s.id) } : s) };
  const issues = [];
  const add = (code, severity, message, step, paragraph = null, advice = '') => issues.push({ code, severity, message, step, paragraph, advice });
  const strict = d.mode === 'strict';
  const ps = paragraphs(d.body), words = countWords(d.body), ts = titleParts(d.title);
  if (!d.topic.trim()) add('topic', 'block', '尚未設定具體事件。', 0);
  if (!validDate(d.eventDate)) add('event-date', 'block', '事件日期無效。', 0);
  if (d.eventDate > today()) add('future-event', 'warn', '事件日期在未來，請明確寫為預定事件，不可當作已發生。', 0);
  if (!d.conflict.trim() || !d.thesis.trim()) add('thesis', 'block', '主要矛盾或核心命題尚未完成。', !d.conflict.trim() ? 0 : 2);
  if (!d.title.trim()) add('title', 'block', '尚無文章標題。', 3);
  if (!d.body.trim()) add('body', 'block', '尚無正文。', 3);
  if (words && (words < d.minWords || words > d.maxWords)) add('length', strict ? 'block' : 'warn', `正文 ${words} 字，目標為 ${d.minWords}–${d.maxWords} 字。`, 3, null, '依使用者字數設定調整；只計文字與數字，不含標點、空白及標題。');
  if (ps.length && (ps.length < 7 || ps.length > 9)) add('paragraph-count', strict ? 'block' : 'warn', `目前 ${ps.length} 個自然段，附件預設為7–9段。`, 3);
  if (d.column === '兩岸論壇' && d.title.trim()) {
    if (ts.length !== 2 || !([6, 7].includes(ts[0]?.count) && ts[0]?.count === ts[1]?.count)) add('title-meter', strict ? 'block' : 'warn', '兩岸論壇標題請用空格分開前後兩句，採6＋6或7＋7。', 3);
    if (!d.title.includes('中') || /[：:？?]|臺灣|台灣|我國|(?<!中」?)國軍/u.test(d.title)) add('title-rule', 'block', '標題須含「中」，且不得含冒號、問號、臺灣、我國或國軍。', 3);
  }
  if (d.demo) add('demo', 'block', '這是教學示例，不是真實新聞稿，不能匯出正式投稿版。', 0);
  if (/【[^】]*(?:待|示例|教學)[^】]*】|\[(?:待補|待查)|TODO|待補來源/.test(d.body)) add('placeholder', 'block', '正文仍有教學或待補占位內容。', 3);
  const active = d.sources.filter(s => s.status !== 'excluded');
  if (!active.length) add('no-source', 'block', '沒有可用的證據來源。', 1);
  active.forEach((s, i) => {
    if (s.status !== 'verified' || sourceProblems(s).length) add(`source-${s.id}`, 'block', `來源「${s.title || `第${i + 1}筆`}」${s.status === 'conflict' ? '有矛盾待釐清' : '尚未完成原文與核對紀錄'}。`, 1);
  });
  const independent = new Set(active.filter(s => s.status === 'verified').map(s => s.publisher.trim().toLowerCase()));
  if (active.length && independent.size < 2) add('independence', 'warn', '獨立來源不足兩個。單一來源應具名歸因；高爭議命題必須另行交叉核對。', 1);
  if (!d.claims.some(c => c.text.trim())) add('no-claims', 'block', '尚未建立原子命題與證據對照。', 2);
  d.claims.forEach((c, i) => {
    const linked = c.sourceIds.map(id => active.find(s => s.id === id)).filter(Boolean);
    if (!c.text.trim()) add(`empty-claim-${c.id}`, 'block', `第${i + 1}項命題尚未填寫。`, 2);
    if (!linked.length) add(`claim-${c.id}`, 'block', `第${i + 1}項命題沒有對應來源；推論也需要可檢視的依據。`, 2);
    if (c.sourceIds.some(id => !active.some(s => s.id === id))) add(`orphan-${c.id}`, 'block', `第${i + 1}項命題連到已刪除或排除的來源。`, 2);
    if (c.contested) {
      const pubs = new Set(linked.filter(s => s.status === 'verified' && s.tier !== '4').map(s => s.publisher.trim().toLowerCase()));
      if (pubs.size < 2) add(`contested-${c.id}`, 'block', `第${i + 1}項為高爭議命題，需要至少兩個不同原始機構的一至三級已核對來源。`, 2);
    }
  });
  if (!d.outline.length || d.outline.some(p => !p.note.trim())) add('outline', strict ? 'block' : 'warn', '段落規劃尚未完成，每段請寫出新增資訊或論證功能。', 2);
  if (d.outline.length && ps.length && d.outline.length !== ps.length) add('outline-match', strict ? 'block' : 'warn', '段落規劃數量與正文自然段數不同，請重新對照。', 2);
  d.outline.forEach((p, i) => {
    if (i > 1 && p.topology === d.outline[i - 1].topology && p.topology === d.outline[i - 2].topology) add(`topology-${i}`, 'block', `規劃中第${i - 1}–${i + 1}段使用相同拓撲。`, 2, i + 1);
  });
  const dup = d.duplicate;
  if (dup.risk === 'pending' || !dup.note.trim() || !dup.query.trim() || !validDate(dup.checkedAt) || dup.checkedAt > today() || !dup.urls.split(/\s+/).some(safeUrl)) add('duplicate', 'block', '尚未完成查重紀錄：搜尋詞、日期、檢索網址、風險與判斷依據都不可空白。', 1);
  if (dup.risk === 'high') add('duplicate-high', 'block', '查重為高風險，請提出至少三個替代切角、重定主題後重新查重。', 1);
  const connector = /^(然而|因此|此外|再者|換言之|故而|於是|同時|總體而言)/;
  let consecutive = 0;
  ps.forEach((p, i) => {
    const n = i + 1;
    const contrasts = p.match(/(?:不是|並非)[^。！？\n]{0,80}?而是|與其[^。！？\n]{0,80}?不如|問題不在[^。！？\n]{0,80}?而在/g) || [];
    if (contrasts.length > 1) add(`contrast-${n}`, 'block', `第${n}段二元否定轉向重複${contrasts.length}次。`, 3, n, '直接陳述正向命題，或改為條件與證據比較。');
    if ((p.match(/此一/g) || []).length > 1) add(`this-${n}`, 'block', `第${n}段「此一」出現超過一次。`, 3, n, '改用具體主詞或刪掉多餘指稱，不以「上述／前述」假性換詞。');
    const sentences = p.split(/[。！？]+/).map(x => x.trim()).filter(Boolean);
    sentences.forEach(x => {
      consecutive = connector.test(x) ? consecutive + 1 : 0;
      if (consecutive === 3) add(`connectors-${n}`, 'block', `第${n}段附近連續三句以顯性連接詞起手。`, 3, n);
    });
    if (sentences.some(x => countWords(x) > 110)) add(`long-${n}`, 'warn', `第${n}段有超過110字的長句，請檢查是否承擔過多因果節點。`, 3, n);
    const repeated = ['影響', '形成', '改變', '問題', '結果', '作用', '重要', '關鍵', '顯示', '反映'].filter(w => !d.concepts.includes(w) && p.split(w).length > 3);
    if (repeated.length) add(`roots-${n}`, 'warn', `第${n}段非鎖定核心詞過密：${repeated.join('、')}。`, 3, n, '先刪重意、合併或重構句法，最後才換詞。');
    if (/必然|毫無疑問|顯然|無疑/.test(p)) add(`absolute-${n}`, 'warn', `第${n}段有強斷言，請核對證據強度。`, 3, n);
    if ((p.match(/不僅|不只/g) || []).length > 1 || (p.match(/表面上|實際上|看似|實則/g) || []).length > 2) add(`template-${n}`, 'warn', `第${n}段有重複的遞進或表面—實質模板。`, 3, n);
    if (/值得注意|不可忽視|具有重要意義|提供嶄新視角|本文將首先/.test(p)) add(`empty-${n}`, 'warn', `第${n}段有空泛提示或論文章節預告。`, 3, n);
  });
  if (/^(隨著|近年來|在.{0,30}背景下)/.test(ps[0] || '')) add('opening', 'warn', '首段使用泛化背景，建議從具體事件、政策或數據起手。', 3, 1);
  if (/綜上所述|重大歷史意義|深遠影響|提高警覺|守護家園|團結一致/.test(ps.at(-1) || '')) add('ending', 'warn', '結尾可能是摘要、宏大昇華或制式口號，請以正文支持的機制判斷收束。', 3, ps.length);
  return { issues, words, paragraphs: ps.length, blocking: issues.filter(x => x.severity === 'block'), warnings: issues.filter(x => x.severity === 'warn') };
}
export function submission(d) {
  const checks = audit(d);
  if (d.collaboration?.enabled) {
    const quality = qualityStatus(d), workflow = workflowStatus(d, checks.blocking.length);
    return { ...checks, total: quality.total, threshold: quality.threshold, completeScores: quality.current,
      reviewed: workflow.reviewed, ready: workflow.accepted, ai: true, workflow };
  }
  const completeScores = RUBRIC.every(([k, , max]) => Number.isFinite(d.review.scores[k]) && d.review.scores[k] >= 0 && d.review.scores[k] <= max);
  const total = RUBRIC.reduce((n, [k]) => n + (Number.isFinite(d.review.scores[k]) ? d.review.scores[k] : 0), 0);
  const attest = ATTESTATIONS.every(([k]) => d.review.attest[k] === true);
  const reviewed = completeScores && attest && d.review.reviewer.trim() && d.review.note.trim().length >= 12 && d.review.fingerprint === fingerprint(d);
  const threshold = d.mode === 'strict' ? 91 : 0;
  const ready = checks.blocking.length === 0 && !!reviewed && total >= threshold;
  return { ...checks, total, completeScores, reviewed: !!reviewed, ready, threshold };
}
export function parseBackup(text) {
  if (new TextEncoder().encode(text).length > 25 * 1024 * 1024) throw new Error('備份超過25 MB，請分篇匯入。');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('不是有效的 JSON 備份，原稿沒有變更。'); }
  const parsed = librarySchema.safeParse(data);
  if (!parsed.success) throw new Error('備份格式或版本不相容，請匯入青報寫作室 V1 匯出的 JSON。原稿沒有變更。');
  const docs = parsed.data.documents;
  if (new Set(docs.map(d => d.id)).size !== docs.length) throw new Error('備份中有重複稿件識別碼，已拒絕匯入。');
  for (const d of docs) {
    for (const key of ['sources', 'claims', 'outline', 'history', 'assistantNotes']) {
      const entries = d[key] || [];
      if (entries.some(x => !x.id.trim()) || new Set(entries.map(x => x.id)).size !== entries.length) {
        throw new Error('備份內部項目有空白或重複識別碼，可能造成來源錯連，已拒絕匯入。');
      }
    }
  }
  if (!docs.some(d => d.id === parsed.data.activeId)) parsed.data.activeId = docs[0].id;
  return parsed.data;
}
export function makeDemo() {
  const d = makeDoc(); d.demo = true;
  d.topic = '以一項政策的公開目標與執行成本，練習建立評論的證據鏈。';
  d.conflict = '政策目標與執行條件之間可能存在落差，須用原文與結果資料驗證。';
  d.thesis = '只有比較公開目標、操作工具與可觀察結果，才能形成有證據限制的制度判斷。';
  d.title = '中共政策目標 檢驗執行成本';
  d.concepts = '政策目標、執行成本';
  d.body = '【教學示例｜不是時事文章，以下沒有真實新聞主張】\n\n先選定一項具體事件，記錄日期、發布機構與行動內容。不要只用寬廣的議題名稱當作選題，也不要在沒有材料時先寫結論。\n\n將公開宣稱的政策目標與可觀察的操作方式分開整理。前者回答行為者希望取得什麼，後者說明它實際採用哪些工具。\n\n每項事實命題都需要可開啟的來源、原文摘錄與核對紀錄。來源等級提供取材順序，卻不能代替閱讀與交叉確認。\n\n再比較目標與執行條件。若資料僅能證明兩者同時出現，不要把它直接寫成確定的因果關係。\n\n納入另一種可能解釋，指出它合理的部分與仍無法說明的地方。保留不確定性，並不等於放棄分析。\n\n逐段檢查是否增加新資訊，讓材料、比較與判斷各有功能。避免只改同義詞，卻重複相同意思。\n\n結尾只保留正文能支持的制度或戰略判斷。正式投稿前完成查重、來源核對與人工評量；本示例只供操作教學。';
  d.outline = outlineTemplate().map((p, i) => ({ ...p, note: ['標示教學用途', '界定具體事件', '區分目標與工具', '整理證據限制', '比較執行條件', '檢驗替代解釋', '刪除跨段重複', '收束到可支持的判斷'][i] }));
  return d;
}
