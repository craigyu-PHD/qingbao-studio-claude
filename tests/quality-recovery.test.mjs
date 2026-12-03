import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { CONTENT_DIMENSIONS, qualitySchema, evaluateQuality, qualityRecoveryDiagnostics, qualityRecoveryPatchSchema, mergeQualityRecoveryPatch } from '../src/lib/quality-review.mjs';
import { approvedFixture, qualityFixture, citationFixture } from './fixtures.mjs';

function fixture() {
  const doc = approvedFixture({ quality: false });
  const result = qualityFixture(doc), ps = doc.body.split(/\n\s*\n|\n/).filter(Boolean);
  result.standardVersion = 3;
  result.scoreReasons.forEach(r => Object.assign(r, { awardedReason: '合成本文保留可核對來源與適用範圍。', deductionReason: '', quotes: [{ paragraph: 1, text: ps[0].slice(0, 20) }] }));
  result.contentChecks = ps.map((p, i) => ({ paragraph: i + 1, function: '依合成大綱比較材料與限定適用範圍', sourceIds: doc.sources.map(s => s.id), checks: CONTENT_DIMENSIONS.map(d => ({ key: d.key, status: 'satisfactory', severity: 'info', quote: p.slice(0, 20), reason: '這是合成資料欄位檢查，正文材料與段落功能可對照。', advice: '' })) }));
  return { doc, result: qualitySchema.parse(result), ps };
}
function completePatch(doc, result) {
  const d = qualityRecoveryDiagnostics(doc, result), ps = doc.body.split(/\n\s*\n|\n/).filter(Boolean);
  const patch = { kind: 'quality-evidence-patch', contentFixes: d.contentFixes.map(f => ({ paragraph: f.paragraph, key: f.key, ...Object.fromEntries(f.fields.map(field => [field, field === 'quote' ? ps[f.paragraph - 1].slice(0, 20) : field === 'advice' ? '對照可定位正文與原件後重新核對此項。' : '此段是固定合成資料，保留來源與段落功能的可核對關係。'])) })), scoreFixes: d.scoreFixes.map(f => ({ key: f.key, ...Object.fromEntries(f.fields.map(field => [field, field === 'paragraphs' ? [1] : field === 'quotes' ? [{ paragraph: 1, text: ps[0].slice(0, 20) }] : '合成測試材料保留來源與段落功能以核對本項依據。'])) })), factAdditions: d.factParagraphs.map(paragraph => ({ id: `recovery-${paragraph}`, claimId: '', paragraph, text: ps[paragraph - 1].slice(0, 20), sourceIds: [doc.sources[0].id], status: 'unverified', evidence: '此命題只是補齊正文定位，尚未完成原件支持與事實核對。', advice: '請依原件核對此命題，未核實前保留阻擋。' })) };
  if (d.eventIdentity) patch.eventIdentity = { topic: doc.topic, eventDate: doc.eventDate };
  return patch;
}
test('診斷只列客觀證據缺口；既有unverified語義不觸發補件', () => {
  const { doc, result } = fixture();
  result.contentChecks[0].checks[0].status = 'unverified';
  result.contentChecks[0].checks[0].advice = '合成資料待人工核對，不能直接作事實支持。';
  assert.equal(qualityRecoveryDiagnostics(doc, result).repairable, false);
});
test('一次定向補件保留原文、分數、語義、sourceChecks與來源身份且不mutate', () => {
  const { doc, result } = fixture();
  Object.assign(result.contentChecks[1].checks[5], { quote: '改寫機制不能冒充正文', reason: '很好', status: 'needs-work', severity: 'block', advice: '' });
  const before = structuredClone(result), docBefore = structuredClone(doc);
  const diagnostics = qualityRecoveryDiagnostics(doc, result);
  assert.deepEqual(diagnostics.contentFixes, [{ paragraph: 2, key: 'mechanism', fields: ['quote', 'reason', 'advice'] }]);
  const merged = mergeQualityRecoveryPatch(doc, result, completePatch(doc, result));
  assert.deepEqual(result, before); assert.deepEqual(doc, docBefore);
  assert.deepEqual(merged.scores, result.scores); assert.deepEqual(merged.sourceChecks, result.sourceChecks);
  assert.equal(merged.contentChecks[1].checks[5].status, 'needs-work');
  assert.equal(merged.contentChecks[1].checks[5].severity, 'block');
  assert.deepEqual(merged.contentChecks[1].sourceIds, result.contentChecks[1].sourceIds);
  assert.equal(qualityRecoveryDiagnostics(doc, merged).repairable, false);
  assert.ok(evaluateQuality(doc, merged, { searched: true, citations: citationFixture }).blockers.some(b => b.code === 'quality-content-2-mechanism'));
});
test('配分理由定向補件不能變動已有分數', () => {
  const { doc, result } = fixture(); result.scores.argument = 12;
  const r = result.scoreReasons.find(r => r.key === 'argument');
  Object.assign(r, { evidence: '', awardedReason: '', deductionReason: '', quotes: [], paragraphs: [] });
  const merged = mergeQualityRecoveryPatch(doc, result, completePatch(doc, result));
  assert.equal(merged.scores.argument, 12);
  assert.deepEqual(merged.scoreReasons.find(r => r.key === 'argument').sourceIds, r.sourceIds);
  assert.equal(qualityRecoveryDiagnostics(doc, merged).scoreFixes.length, 0);
});
test('patch JSON Schema拒絕分數、status/severity、來源身份与陌生欄位', () => {
  const { doc, result } = fixture(); result.contentChecks[0].checks[0].reason = '';
  for (const extra of [{ scores: { facts: 0 } }, { status: 'supported' }, { severity: 'info' }, { sourceIds: ['made-up'] }]) {
    const patch = completePatch(doc, result);
    Object.assign(patch.contentFixes[0], extra);
    assert.throws(() => qualityRecoveryPatchSchema(doc).parse(patch));
  }
});
test('未診斷欄位、跨段改寫quote、缺漏与重複patch全部拒絕，不部分回填', () => {
  const { doc, result } = fixture(); result.contentChecks[0].checks[0].reason = '';
  for (const mutate of [p => p.contentFixes[0].quote = '未診斷欄位不可改', p => p.contentFixes = [], p => p.contentFixes.push({ ...p.contentFixes[0] }), p => p.contentFixes[0].reason = '　　　　　']) {
    const patch = completePatch(doc, result); mutate(patch); assert.throws(() => mergeQualityRecoveryPatch(doc, result, patch));
  }
  result.contentChecks[0].checks[0].quote = '原句不存在';
  const patch = completePatch(doc, result); patch.contentFixes[0].quote = '其他段落或外部改寫句子';
  assert.throws(() => mergeQualityRecoveryPatch(doc, result, patch));
});
test('缺段fact僅新增unverified，拒絕supported、陌生來源、既有id与跨段正文', () => {
  const { doc, result } = fixture(); result.factChecks = result.factChecks.filter(f => f.paragraph !== 8);
  const merged = mergeQualityRecoveryPatch(doc, result, completePatch(doc, result));
  assert.equal(merged.factChecks.at(-1).status, 'unverified');
  assert.ok(evaluateQuality(doc, merged).blockers.some(b => b.code === 'quality-fact-recovery-8'));
  for (const mutate of [f => f.status = 'supported', f => f.sourceIds = ['not-a-source'], f => f.id = result.factChecks[0].id, f => f.text = '沒有這句正文']) {
    const patch = completePatch(doc, result); mutate(patch.factAdditions[0]); assert.throws(() => mergeQualityRecoveryPatch(doc, result, patch));
  }
});
test('事件identity必須逐字回到輸入；空事件日期永遠阻擋不變supported語義', () => {
  const { doc, result } = fixture(); doc.eventDate = ''; result.eventCheck.eventDate = '2026-10-04';
  result.eventCheck.topic = '模型錯誤另選主題';
  const patch = completePatch(doc, result), merged = mergeQualityRecoveryPatch(doc, result, patch);
  assert.equal(merged.eventCheck.eventDate, ''); assert.equal(merged.eventCheck.topic, doc.topic);
  assert.equal(merged.eventCheck.status, result.eventCheck.status);
  assert.ok(evaluateQuality(doc, merged).blockers.some(b => b.code === 'quality-event-date-missing'));
  assert.equal(qualityRecoveryDiagnostics(doc, merged).repairable, false);
  patch.eventIdentity.eventDate = '2026-10-04'; assert.throws(() => mergeQualityRecoveryPatch(doc, result, patch));
});
test('沒有回復範圍、缺語義項目或陌生來源不可冒充證據修復', () => {
  const { doc, result } = fixture();
  assert.throws(() => mergeQualityRecoveryPatch(doc, result, { kind: 'quality-evidence-patch' }));
  result.contentChecks[0].checks.pop(); result.scoreReasons[0].sourceIds = ['foreign'];
  const d = qualityRecoveryDiagnostics(doc, result);
  assert.ok(d.unrecoverable.includes('content-item-1-voice'));
  assert.ok(d.unrecoverable.includes(`score-row-${result.scoreReasons[0].key}`));
  assert.equal(d.repairable, false);
});
test('動態Schema零項可轉JSON Schema且禁止任何未診斷內容/配分/event/fact', () => {
  const { doc, result } = fixture(), schema = qualityRecoveryPatchSchema(doc, qualityRecoveryDiagnostics(doc, result));
  const json = z.toJSONSchema(schema), empty = { kind: 'quality-evidence-patch', contentFixes: [], scoreFixes: [], factAdditions: [] };
  assert.deepEqual(schema.parse(empty), empty); assert.equal(json.properties.contentFixes.maxItems, 0);
  for (const extra of [{ contentFixes: [{ paragraph: 1, key: 'depth', reason: '此欄位雖然很長但並未經過診斷。' }] }, { scoreFixes: [{ key: 'facts', evidence: '此欄位沒有經過診斷不能修改。' }] }, { eventIdentity: { topic: doc.topic, eventDate: doc.eventDate } }, { factAdditions: [{ paragraph: 1 }] }]) assert.equal(schema.safeParse({ ...empty, ...extra }).success, false);
});
test('動態Schema單項literal與確切必填欄位可轉JSON Schema；不接受多填少填', () => {
  const { doc, result } = fixture(); result.contentChecks[0].checks[0].reason = '';
  const schema = qualityRecoveryPatchSchema(doc, qualityRecoveryDiagnostics(doc, result)), json = z.toJSONSchema(schema), patch = completePatch(doc, result);
  assert.equal(schema.safeParse(patch).success, true);
  const item = json.properties.contentFixes.items;
  assert.deepEqual(item.required, ['paragraph', 'key', 'reason']); assert.equal(item.properties.paragraph.const, 1); assert.equal(item.properties.key.const, 'depth'); assert.equal(item.additionalProperties, false);
  for (const mutate of [p => p.contentFixes[0].quote = doc.body.slice(0, 20), p => delete p.contentFixes[0].reason, p => p.contentFixes[0].paragraph = 2, p => p.contentFixes[0].key = 'mechanism']) { const bad = structuredClone(patch); mutate(bad); assert.equal(schema.safeParse(bad).success, false); }
});
test('動態Schema多項union及event/fact只允許預期身份，JSON Schema可序列化', () => {
  const { doc, result } = fixture();
  result.contentChecks[0].checks[0].quote = '改寫不可當引句'; result.contentChecks[2].checks[5].reason = '';
  result.scoreReasons[0].awardedReason = ''; result.scoreReasons[1].evidence = '';
  result.eventCheck.topic = '錯誤主題'; result.factChecks = result.factChecks.filter(f => f.paragraph !== 7 && f.paragraph !== 8);
  const d = qualityRecoveryDiagnostics(doc, result), schema = qualityRecoveryPatchSchema(doc, d), json = z.toJSONSchema(schema), patch = completePatch(doc, result);
  assert.equal(schema.safeParse(patch).success, true);
  assert.equal(json.properties.contentFixes.items.anyOf.length, 2); assert.equal(json.properties.scoreFixes.items.anyOf.length, 2); assert.equal(json.properties.factAdditions.items.anyOf.length, 2);
  assert.equal(json.properties.eventIdentity.properties.topic.const, doc.topic); assert.ok(json.required.includes('eventIdentity'));
  assert.doesNotThrow(() => JSON.stringify(json));
  for (const mutate of [p => p.eventIdentity.eventDate = '2026-10-04', p => delete p.eventIdentity, p => p.factAdditions[0].paragraph = 1, p => p.contentFixes.pop(), p => p.scoreFixes[0].quotes = [{ paragraph: 1, text: doc.body.slice(0, 20) }]]) { const bad = structuredClone(patch); mutate(bad); assert.equal(schema.safeParse(bad).success, false); }
});
