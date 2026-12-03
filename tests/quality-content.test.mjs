import test from 'node:test';
import assert from 'node:assert/strict';
import { qualitySchema, normalizeQualityResult, evaluateQuality, QUALITY_STANDARD_VERSION, CONTENT_DIMENSIONS, buildQualityRefinementPrompt, QUALITY_PROMPT } from '../src/lib/quality-review.mjs';
import { approvedFixture, qualityFixture, citationFixture } from './fixtures.mjs';

function sample() {
  const doc = approvedFixture({ quality: false });
  doc.sources.forEach(s => { s.status = 'verified'; });
  doc.sectionHeadings = ['檢視公開材料 辨明政策目的', '比較執行手段 核對能力限制', '串聯實際結果 追查制度成本', '保留證據界線 收束核心判斷'];
  const ps = doc.body.split(/\n\s*\n|\n/).filter(Boolean);
  const raw = qualityFixture(doc);
  raw.standardVersion = QUALITY_STANDARD_VERSION;
  raw.scoreReasons = raw.scoreReasons.map(r => ({ ...r, awardedReason: '本文保留資料適用邊界與可核對來源，足以支持本項得分。', deductionReason: '', quotes: [{ paragraph: 1, text: ps[0].slice(0, 20) }] }));
  raw.contentChecks = ps.map((p, i) => ({ paragraph: i + 1, function: '比較公開材料並限定主張適用範圍', sourceIds: doc.sources.map(s => s.id), checks: CONTENT_DIMENSIONS.map(d => ({ key: d.key, status: 'satisfactory', severity: 'info', quote: p.slice(0, 20), reason: '此段資料先於判斷，區分資料與推論並限定適用範圍。', advice: '' })) }));
  return { doc, raw };
}
const review = (doc, raw) => evaluateQuality(doc, normalizeQualityResult(doc, raw), { searched: true, citations: citationFixture });
test('品質提示明列逐字引句、段落定位及可驗證理由最低字數，不以改寫冒充quote', () => {
  for (const required of ['逐字連續至少4字', 'reason至少12個文字或數字', 'advice至少8個文字或數字', 'scoreReasons.evidence至少12個文字或數字', 'awardedReason至少8個文字或數字', 'deductionReason至少8個文字或數字', '八項scoreReasons的quotes', '不能用改寫或摘要當quote', '正文段落1–8', '標題或小標定位0']) assert.ok(QUALITY_PROMPT.includes(required), required);
});
test('第3版保留八項100分及逐段九項內容判斷，完整證據可通過', () => {
  assert.equal(QUALITY_STANDARD_VERSION, 3);
  const { doc, raw } = sample();
  assert.equal(CONTENT_DIMENSIONS.length, 9);
  assert.equal(review(doc, raw).readyForSubmission, true);
  assert.equal(qualitySchema.parse(raw).contentChecks.length, 8);
});
test('第2版可載入與原文證據往返，但舊分數不能通過新標準', () => {
  const { doc, raw } = sample(); raw.standardVersion = 2; delete raw.contentChecks;
  assert.equal(qualitySchema.safeParse(raw).success, true);
  assert.ok(review(doc, raw).blockers.some(b => b.code === 'quality-standard'));
});
test('本機獨立計數，模型滿分仍阻擋1482字稿件', () => {
  const { doc, raw } = sample();
  doc.minWords = 2100; doc.maxWords = 2300;
  doc.body = '甲'.repeat(1482);
  const check = review(doc, raw);
  assert.equal(check.localChecks.words, 1482);
  assert.equal(check.localChecks.length.passed, false);
  assert.ok(check.blockers.some(b => b.code.startsWith('quality-writing-contract-') && /1482/.test(b.message)));
});
test('本機阻擋小標字數不對稱及兩岸禁詞，不因AI滿分通過', () => {
  const { doc, raw } = sample(); doc.column = '兩岸論壇';
  doc.sectionHeadings[0] = '臺灣強化國軍 中共戰略成本';
  assert.equal(review(doc, raw).localChecks.headings.passed, false);
});
test('缺段、重複段、缺面向與不存在段落不能冒充完整內容檢核', () => {
  for (const mutate of [r => r.contentChecks.pop(), r => r.contentChecks[1].paragraph = 1, r => r.contentChecks[3].checks.pop(), r => r.contentChecks[0].paragraph = 9]) {
    const { doc, raw } = sample(); mutate(raw);
    assert.equal(review(doc, raw).readyForSubmission, false);
    assert.ok(review(doc, raw).blockers.some(b => b.code.startsWith('quality-content-')));
  }
});
test('每項內容判斷要求正文逐字位置、具體理由；不佳判斷要可執行建議', () => {
  for (const mutate of [c => c.quote = '正文並沒有這句', c => c.reason = '很好', c => { c.status = 'needs-work'; c.advice = ''; }]) {
    const { doc, raw } = sample(); mutate(raw.contentChecks[0].checks[0]);
    assert.equal(review(doc, raw).readyForSubmission, false);
  }
});
test('因果不足等關鍵缺失阻擋，輕微待改仍列出逐段建議', () => {
  const { doc, raw } = sample();
  const c = raw.contentChecks[2].checks.find(c => c.key === 'causality');
  Object.assign(c, { status: 'needs-work', severity: 'block', reason: '第三段把時間先後當成政策造成成本的因果，缺少中介證據。', advice: '對照政策時序與替代原因，資料不足時降低因果主張。' });
  assert.ok(review(doc, raw).blockers.some(b => b.code === 'quality-content-3-causality' && b.paragraph === 3));
  c.severity = 'warn';
  assert.ok(review(doc, raw).contentIssues.some(b => b.paragraph === 3 && b.advice === c.advice));
});
test('每項分數必須有得分理由，扣分理由及正文逐字引句', () => {
  for (const mutate of [r => r.awardedReason = '', r => r.quotes = [], r => r.quotes[0].text = '原文無此話', r => r.deductionReason = '']) {
    const { doc, raw } = sample(); raw.scores.argument = 12;
    raw.scoreReasons.find(r => r.key === 'argument').deductionReason = '第三段因果鏈缺少中介證據，因此本項扣六分。';
    mutate(raw.scoreReasons.find(r => r.key === 'argument'));
    assert.ok(review(doc, raw).blockers.some(b => b.code === 'quality-score-argument'));
  }
});
test('AI缺失與作者文字合併成全稿精修指令，保留來源與寫作限制', () => {
  const { doc, raw } = sample();
  raw.contentChecks[2].checks[0] = { ...raw.contentChecks[2].checks[0], status: 'needs-work', severity: 'warn', reason: '第三段只有重述資料，缺少制度比較。', advice: '補入官方目的與實際成本的比較及中介機制。' };
  raw.findings.push({ severity: 'warn', paragraph: 4, area: '重複', message: '第四段重複前段結論。', advice: '刪除同義重述，保留新增證據。' });
  const prompt = buildQualityRefinementPrompt(doc, raw, '請加強結尾的限定', review(doc, raw));
  for (const value of ['全稿', '第三段只有重述資料', '補入官方目的', '刪除同義重述', '請加強結尾的限定', '2100', '2300', '6＋6', '7＋7', '8＋8', '精確性', doc.sources[0].url]) assert.ok(prompt.includes(value), value);
});
test('尚無AI檢核時只採作者建議，明示沒有檢核報告', () => {
  const { doc } = sample();
  const prompt = buildQualityRefinementPrompt(doc, null, '請增加證據比較');
  assert.match(prompt, /尚無AI品質檢核報告/);
  assert.match(prompt, /請增加證據比較/);
  assert.doesNotMatch(prompt, /檢核通過/);
});
