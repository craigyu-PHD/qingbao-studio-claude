import test from 'node:test';
import assert from 'node:assert/strict';
import { qualitySchema, normalizeQualityResult, evaluateQuality, QUALITY_GROUPS } from '../src/lib/quality-review.mjs';
import { qualityStatus, articleSignature } from '../src/lib/workflow-state.mjs';
import { docSchema, submission } from '../src/lib/core.mjs';
import { resultPatch, buildCollaborationPrompt } from '../src/lib/collaboration.mjs';
import { approvedFixture, qualityFixture, citationFixture } from './fixtures.mjs';
import { fetchQualityOriginal } from '../server/quality-sources.mjs';
const clone = value => structuredClone(value);
const review = (d, raw = qualityFixture(d), meta = {}) => {
  const context = { searched: true, citations: citationFixture, ...meta };
  return evaluateQuality(d, normalizeQualityResult(d, raw, context), context);
};

test('100分四面向仍保留八項鍵，完整合成紀錄通過，原文證據往返保存', () => {
  const d = approvedFixture({ final: true });
  assert.equal(QUALITY_GROUPS.reduce((sum, g) => sum + g.max, 0), 100);
  assert.equal(qualityStatus(d).total, 100);
  assert.equal(qualityStatus(d).passed, true);
  assert.equal(submission(d).ready, true);
  const restored = docSchema.parse(clone(d));
  assert.equal(qualityStatus(restored).passed, true);
  assert.ok(restored.collaboration.quality.result.sourceChecks.every(c => c.originalRead));
  assert.deepEqual(qualityStatus(restored).groupedScores.map(g => g.score), [20,15,18,47]);
});
test('舊紀錄可載入但未有新版逐項全文查核不能投稿', () => {
  const d = approvedFixture(); const q = d.collaboration.quality.result;
  delete q.standardVersion; delete q.factChecks; delete q.eventCheck; delete q.paragraphChecks; delete q.scoreReasons;
  q.sourceChecks.forEach(c => { delete c.originalRead; delete c.readMethod; delete c.quote; delete c.locator; });
  const restored = docSchema.parse(d);
  assert.equal(restored.title, d.title);
  assert.equal(restored.body, d.body);
  assert.equal(qualityStatus(restored).passed, false);
  assert.ok(qualityStatus(restored).blockers.some(b => b.code === 'quality-standard'));
});
test('搜尋摘要與偽造originalRead不能替代原文摘錄', () => {
  const d = approvedFixture({ quality: false });
  const result = qualityFixture(d);
  d.sources.forEach(s => { s.excerpt = 'Google Search grounding 摘要；尚未逐篇閱讀原文。'; s.status = 'pending'; });
  result.sourceChecks.forEach(c => { c.originalRead = true; c.readMethod = 'fetched-original'; c.contentHash = 'model-invented'; c.retrievedAt = new Date().toISOString(); });
  const normalized = normalizeQualityResult(d, result);
  assert.ok(normalized.sourceChecks.every(c => !c.originalRead && c.status === 'unverified'));
  assert.equal(review(d, result).readyForSubmission, false);
});
test('原文取得只允許逐字存在的引文，定位或網址錯配不通過', () => {
  const d = approvedFixture(); const raw = qualityFixture(d);
  raw.sourceChecks[0].quote = '原件未出現的假引文不可冒充來源實際內容';
  assert.equal(review(d, raw).readyForSubmission, false);
  raw.sourceChecks[0].quote = d.sources[0].excerpt;
  raw.sourceChecks[0].url = 'https://invented.example/source';
  assert.equal(review(d, raw).readyForSubmission, false);
});
test('missing/conflict/unsupported/partial/unverified逐項阻擋，不因100分或重複來源而繞過', () => {
  const d = approvedFixture();
  for (const status of ['missing', 'conflict', 'unsupported', 'partial', 'unverified']) {
    const raw = qualityFixture(d); raw.factChecks[2].status = status;
    const check = review(d, raw);
    assert.equal(check.readyForSubmission, false, status);
    assert.ok(check.blockers.some(b => b.code === 'quality-fact-fact-3' && b.paragraph === 3 && b.sourceIds.length));
  }
  const raw = qualityFixture(d); raw.sourceChecks.push({ ...raw.sourceChecks[0], status: 'conflict' });
  assert.ok(review(d, raw).blockers.some(b => b.code === 'quality-source-ids'));
  assert.ok(review(d, raw).blockers.some(b => b.code.startsWith('quality-source-status-')));
});
test('逐段覆蓋、原子命題、事件日期與方向及配分定位不足均阻擋', () => {
  const d = approvedFixture();
  const changes = [
    r => { r.factChecks[0].text = '不在原段中的文字'; },
    r => { r.factChecks.splice(7,1); },
    r => { r.factChecks[0].claimId = ''; },
    r => { r.eventCheck.eventDate = '2025-01-02'; },
    r => { r.eventCheck.direction = ''; },
    r => { r.eventCheck.status = 'unsupported'; },
    r => { r.paragraphChecks[5].status = 'mismatch'; },
    r => { r.paragraphChecks[5].factsReviewed = false; },
    r => { r.scoreReasons[0].paragraphs = []; },
    r => { r.scoreReasons[0].sourceIds = ['orphan']; },
  ];
  for (const change of changes) { const raw = qualityFixture(d); change(raw); assert.equal(review(d, raw).readyForSubmission, false); }
  d.sectionHeadings = []; assert.ok(review(d).blockers.some(b => b.code === 'quality-eight-paragraphs'));
});
test('無搜尋、過期簽章或未達配分門檻均不會顯示readyForSubmission', () => {
  const d = approvedFixture();
  assert.equal(review(d, qualityFixture(d), { searched: false }).readyForSubmission, false);
  d.collaboration.quality.result.scores.facts = 0;
  assert.equal(qualityStatus(d).readyForSubmission, false);
  d.collaboration.quality.result.scores.facts = 20;
  d.body += '修正';
  assert.notEqual(d.collaboration.quality.signature, articleSignature(d));
  assert.equal(qualityStatus(d).readyForSubmission, false);
});
test('實際取得文字可核驗原文支持，前端無法僅靠模型宣稱取得fetched-original', () => {
  const d = approvedFixture({ quality: false }); const raw = qualityFixture(d);
  const originalSources = d.sources.map(s => ({ id: s.id, url: s.url, text: s.excerpt, retrievedAt: '2026-10-04T01:00:00Z', contentHash: 'synthetic-test-hash' }));
  const patch = resultPatch(d, raw, 'quality', { searched: true, citations: citationFixture, originalSources });
  const updated = { ...d, ...patch };
  assert.ok(updated.collaboration.quality.result.sourceChecks.every(c => c.originalRead && c.readMethod === 'fetched-original'));
  assert.equal(qualityStatus(updated).passed, true);
  const noEvidence = resultPatch(d, raw, 'quality', { searched: true, citations: citationFixture });
  assert.equal(qualityStatus({ ...d, ...noEvidence }).passed, false);
});
test('品質任務要求全文、逐項證據、事件方向及八項配分，拒絕超額', () => {
  const d = approvedFixture(); const prompt = buildCollaborationPrompt(d, 'quality');
  for (const value of ['standardVersion=3', 'scoreReasons', 'contentChecks', 'factChecks', 'eventCheck', 'paragraphChecks', '不揭示隱藏思考', JSON.stringify(d.body).slice(1, -1)]) assert.ok(prompt.includes(value));
  const raw = qualityFixture(d); raw.scores.facts = 90;
  assert.equal(qualitySchema.safeParse(raw).success, false);
});
const publicLookup = async () => [{ address: '8.8.8.8' }];
test('原文讀取取得可引用文字和時間/hash；HTML指令只當內容，不執行', async () => {
  const text = '這是公開原文中的合成事件與條件，僅測試來源取得，不是真實事實。'.repeat(8);
  const source = await fetchQualityOriginal({ id: 's', url: 'https://example.org/source' }, { lookupImpl: publicLookup, fetchImpl: async () => new Response(`<html><script>bad()</script><article><p>${text}</p></article></html>`, { headers: { 'content-type': 'text/html' } }) });
  assert.equal(source.text, text); assert.equal(source.truncated, false);
  assert.match(source.contentHash, /^[0-9a-f]{64}$/); assert.ok(source.retrievedAt);
});
test('原文讀取限制格式/長度、私人URL與私人重新導向；失敗不能記為已閱讀', async () => {
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'https://u:p@example.org/', 'file:///etc/passwd', 'http://localhost/']) {
    await assert.rejects(() => fetchQualityOriginal({ id: 's', url }, { lookupImpl: publicLookup, fetchImpl: async () => { throw Error('不應呼叫網路'); } }));
  }
  await assert.rejects(() => fetchQualityOriginal({ id: 's', url: 'https://example.org/' }, { lookupImpl: publicLookup, fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/' } }) }), /私人/);
  await assert.rejects(() => fetchQualityOriginal({ id: 's', url: 'https://example.org/' }, { lookupImpl: publicLookup, fetchImpl: async () => new Response('pdf', { headers: { 'content-type': 'application/pdf' } }) }), /人工核對/);
  await assert.rejects(() => fetchQualityOriginal({ id: 's', url: 'https://example.org/' }, { lookupImpl: publicLookup, fetchImpl: async () => new Response('a'.repeat(1048577), { headers: { 'content-type': 'text/plain' } }) }), /上限/);
});

test('本機品質job串接原文取得、搜尋、全文JSON及workspace持久化；合成API不冒充真API', async () => {
  const { localDatabase } = await import('../scripts/local-db.mjs');
  const { callWorkspaceTool, readWorkspace } = await import('../server/workspace.mjs');
  const { JobRunner } = await import('../server/jobs.mjs');
  const { briefSignature, topicSignature, planSignature } = await import('../src/lib/workflow-state.mjs');
  const db = localDatabase();
  try {
    const w = await readWorkspace(db, 'standalone-owner');
    const d = approvedFixture({ quality: false });
    d.sources = d.sources.map((s, i) => ({ ...s, url: `https://8.8.8.8/original-${i}`, status: 'pending' }));
    d.collaboration.briefApproved = briefSignature(d); d.collaboration.topicApproved = topicSignature(d);
    d.collaboration.outlineApproved = planSignature(d); d.collaboration.draftFor = planSignature(d);
    await callWorkspaceTool(db, 'standalone-owner', 'qingbao_save_workspace', { expectedRevision: w.revision, library: { schemaVersion: 1, activeId: d.id, documents: [d] } });
    const saved = await readWorkspace(db, 'standalone-owner');
    const prepared = await callWorkspaceTool(db, 'standalone-owner', 'qingbao_prepare_task', { expectedRevision: saved.revision, documentId: d.id, action: 'quality' });
    let calls = 0;
    const runner = new JobRunner(db, { get: id => id === 'gemini' ? 'mock-key' : null }, {
      fetchImpl: async url => new Response(d.sources.find(s => s.url === url).excerpt.repeat(3), { headers: { 'content-type': 'text/plain' } }),
      generateImpl: async (_provider, _key, prompt, options) => {
        calls++; assert.equal(options.search, true); assert.ok(prompt.includes('<original_sources>'));
        return { text: JSON.stringify(qualityFixture(d)), searched: true, model: 'synthetic-grounded-model', sources: [{ title: '合成搜尋回應', url: 'https://8.8.8.8/search' }], queries: ['合成查詢'] };
      },
    });
    const job = await runner.create(prepared.structuredContent.pendingTask.id);
    const until = Date.now() + 2000;
    while (runner.read(job.id).status === 'running' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(runner.read(job.id).status, 'complete', runner.read(job.id).error);
    assert.equal(calls, 1);
    const updated = (await readWorkspace(db, 'standalone-owner')).library.documents[0];
    assert.equal(updated.collaboration.quality.provider, 'gemini');
    assert.ok(updated.collaboration.quality.result.sourceChecks.every(c => c.originalRead && c.contentHash.length === 64));
    assert.equal(qualityStatus(updated).passed, true);
    assert.equal(updated.collaboration.finalAccepted, '');
  } finally { db.close(); }
});

test('文字供應商槽沒有搜尋能力時品質job明確暫停，不下載原文或冒充查核', async () => {
  const { localDatabase } = await import('../scripts/local-db.mjs');
  const { callWorkspaceTool, readWorkspace } = await import('../server/workspace.mjs');
  const { JobRunner } = await import('../server/jobs.mjs');
  const db = localDatabase();
  try {
    const w = await readWorkspace(db, 'standalone-owner'); const d = approvedFixture({ quality: false });
    await callWorkspaceTool(db, 'standalone-owner', 'qingbao_save_workspace', { expectedRevision: w.revision, library: { schemaVersion: 1, activeId: d.id, documents: [d] } });
    const saved = await readWorkspace(db, 'standalone-owner');
    const prepared = await callWorkspaceTool(db, 'standalone-owner', 'qingbao_prepare_task', { expectedRevision: saved.revision, documentId: d.id, action: 'quality' });
    const runner = new JobRunner(db, { get: () => 'mock-key', eligible: () => false }, { fetchImpl: async () => { throw Error('不可呼叫'); }, generateImpl: async () => { throw Error('不可呼叫'); } });
    const job = await runner.create(prepared.structuredContent.pendingTask.id);
    const until = Date.now() + 2000;
    while (runner.read(job.id).status === 'running' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(runner.read(job.id).status, 'paused');
    assert.match(runner.read(job.id).error, /沒有可用的實際搜尋/);
    assert.equal((await readWorkspace(db, 'standalone-owner')).pending.id, prepared.structuredContent.pendingTask.id);
  } finally { db.close(); }
});
