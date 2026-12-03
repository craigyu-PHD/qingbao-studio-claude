// Synthetic technical material for deterministic software QA, not factual research or an editorial rating.
import { makeDoc, makeSource, uid } from '../src/lib/core.mjs';
import { emptyWorkflow, briefSignature, topicSignature, planSignature, articleSignature, QUALITY_WEIGHTS } from '../src/lib/workflow-state.mjs';
import { resultPatch, applyResearchTopic } from '../src/lib/collaboration.mjs';
import { CONTENT_DIMENSIONS, QUALITY_STANDARD_VERSION } from '../src/lib/quality-review.mjs';
const urls = ['https://example.com/primary-a', 'https://example.org/primary-b'];
export const citationFixture = urls.map((url, i) => ({ url, title: `合成測試來源${i+1}` }));
export const researchFixture = {
  kind: 'research', summary: '合成軟體測試材料；不是真實報導、檢索或投稿建議。',
  topics: [{ title: '中文文件交換 檢視格式邊界', event: '軟體測試以中文文件交換檢查網頁工作台的資料流程。', eventDate: '2025-01-01', angle: '來源、文件格式與驗收程序如何保持一致？', reason: '這是測試流程的可重現題目，不認證事實。', sourceUrls: urls,
    duplicate: { risk: 'low', query: '合成測試 文件交换 青年日報', checkedAt: '2025-01-02', urls: 'https://example.com/search-record', note: '此為合成測試查重紀錄，僅驗證欄位與安全閘門，不是真實查重。', alternatives: '' } }],
  sources: urls.map((url, i) => ({ title: `合成測試來源${i+1}`, publisher: `測試發布機構${i+1}`, url, date: '2025-01-01', tier: '1', excerpt: '這是原文摘錄欄位的合成測試內容，不是實際文件、新聞、統計或研究發現。' })),
};
export const outlineFixture = {
  kind: 'outline', sectionHeadings: ['檢視公開材料 辨明政策目的', '比較執行手段 核對能力限制', '串聯實際結果 追查制度成本', '保留證據界線 收束核心判斷'], thesis: '文件匯出流程的完整性須由可重現測試驗證，而不是由漂亮介面推定。', concepts: '格式一致性、證據邊界', titles: ['中文文件交換 檢視格式邊界', '建立文件流程 保留驗收紀錄'],
  claims: [{ text: '這是合成原子命題，需要兩筆獨立來源連結。', kind: '事實', sourceUrls: urls, contested: true }],
  outline: ['A','C','D','B','G','H','I','E'].map((topology,i) => ({ topology, note: `第${i+1}段：驗證資料鏈與正文流程，合成段落功能。` })), concerns: [],
};
const seed = '公開材料需要核對原文條件與適用範圍資料主張須由來源支持分析保留證據邊界';
export const articleFixture = { kind: 'article', title: '中文文件交換 檢視格式邊界', body: Array.from({ length: 8 }, (_, i) => `${'甲乙丙丁戊己庚辛'[i]}${seed.repeat(10)}`.slice(0, 275).match(/.{1,55}/gu).join('。') + '。').join('\n\n') };
export function qualityFixture(d) {
  const ps = d.body.split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean);
  const sourceIds = d.sources.map(s => s.id);
  return { kind: 'quality', standardVersion: QUALITY_STANDARD_VERSION, summary: '僅為軟體驗收回傳樣本，並非實際 AI 查核或人工評量。', scores: { ...QUALITY_WEIGHTS }, findings: [],
    scoreReasons: Object.keys(QUALITY_WEIGHTS).map(key => ({ key, paragraphs: [1], sourceIds, evidence: '合成配分依據僅用於軟體測試，定位第一段並非實際品質評分。', awardedReason: '合成樣本保留段落定位與支持資料，僅測試理由資料鏈。', deductionReason: '', quotes: [{ paragraph: 1, text: ps[0]?.slice(0, 20) || '' }] })),
    sourceChecks: d.sources.map(s => ({ id: s.id, status: 'supported', url: s.url, readMethod: 'provided-original', quote: s.excerpt, locator: '合成測試原文第一段', evidence: '此為完整可重現測試的合成核對依據，不可當作新聞事實或專業認證。' })),
    factChecks: ps.map((p, i) => ({ id: `fact-${i+1}`, claimId: i === 0 ? d.claims[0]?.id || '' : '', paragraph: i+1, text: p.slice(0, 30), sourceIds, status: 'supported', evidence: '合成測試：此段命題只供測試可定位來源與軟體阻擋機制。', advice: '' })),
    eventCheck: { topic: d.topic, eventDate: d.eventDate, status: 'supported', sourceIds, evidence: '合成事件與日期僅為固定測試欄位；沒有認證真實事件。', direction: '合成全文方向與輸入事件、大綱和命題一致，僅驗證軟體資料結構。', advice: '' },
    paragraphChecks: ps.map((_p, i) => ({ paragraph: i+1, status: 'aligned', factsReviewed: true, sourceIds, evidence: '合成段落對照已具可定位資料，沒有宣稱真實編輯品質。', advice: '' })),
    contentChecks: ps.map((p, i) => ({ paragraph: i+1, function: '合成段落功能，只驗證完整資料結構', sourceIds, checks: CONTENT_DIMENSIONS.map(d => ({ key: d.key, status: 'satisfactory', severity: 'info', quote: p.slice(0,20), reason: '合成內容判斷僅供驗證段落定位、面向覆蓋與審閱資料鏈。', advice: '' })) })),
  };
}
export function freshFixture() { const d = { ...makeDoc(), column: '國際瞭望', collaboration: emptyWorkflow() }; d.collaboration.request = '驗證中文文件交換的研究、核准、撰寫與匯出流程。'; return d; }
export function approvedFixture({ quality = true, final = false } = {}) {
  let d = freshFixture();
  d.collaboration.briefApproved = briefSignature(d);
  d = { ...d, ...resultPatch(d, researchFixture, 'research', { searched: true, citations: citationFixture }) };
  d = { ...d, ...applyResearchTopic(d, researchFixture, 0) };
  if (quality) d.sources = d.sources.map(s => ({ ...s, status: "verified", verificationNote: "合成測試核對紀錄，僅供軟體規則驗收。" }));
  d.sectionHeadings = [...outlineFixture.sectionHeadings];
  d.collaboration.topicApproved = topicSignature(d);
  d = { ...d, ...resultPatch(d, outlineFixture, 'outline') };
  d.collaboration.outlineApproved = planSignature(d);
  d = { ...d, ...resultPatch(d, articleFixture, 'draft') };
  if (quality) d = { ...d, ...resultPatch(d, qualityFixture(d), 'quality', { searched: true, provider: 'qa', model: 'contract-fixture', citations: citationFixture }) };
  if (final) d.collaboration.finalAccepted = articleSignature(d);
  return d;
}
