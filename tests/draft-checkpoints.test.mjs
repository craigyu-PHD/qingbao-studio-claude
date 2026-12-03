import test from 'node:test';
import assert from 'node:assert/strict';
import { JobRunner, draftSectionPrompt, draftDuplicatePairs } from '../server/jobs.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { callWorkspaceTool, readWorkspace } from '../server/workspace.mjs';
import { approvedFixture } from './fixtures.mjs';

async function fixture(generateImpl) {
  const db = localDatabase();
  const providers = { eligible: id => id === 'gemini', credentials: () => ({ key: 'synthetic' }) };
  const runner = new JobRunner(db, providers, { generateImpl });
  const w = await readWorkspace(db, 'standalone-owner');
  const d = { ...approvedFixture({ quality: false }), body: '' };
  await callWorkspaceTool(db, 'standalone-owner', 'qingbao_save_workspace', { expectedRevision: w.revision, library: { ...w.library, activeId: d.id, documents: [d] } });
  const saved = await readWorkspace(db, 'standalone-owner');
  const task = (await callWorkspaceTool(db, 'standalone-owner', 'qingbao_prepare_task', { expectedRevision: saved.revision, documentId: d.id, action: 'draft', feedback: '僅合成軟體測試' })).structuredContent.pendingTask;
  return { db, providers, runner, task, doc: d };
}
async function settled(runner, id) {
  const deadline = Date.now() + 2000;
  while (runner.read(id).status === 'running' && Date.now() < deadline) await new Promise(r => setTimeout(r, 5));
  assert.notEqual(runner.read(id).status, 'running');
  return runner.read(id);
}
const longParagraph = label => `${label}${'資料原文支持論證'.repeat(50)}`.slice(0,275);
const output = paragraphs => ({ text: JSON.stringify({ title: '合成測試標題', paragraphs }), searched: false, sources: [], model: 'synthetic' });

test('指定兩筆實際規劃與前文保留，正規化可抓同批與跨全文重複', () => {
  const d = approvedFixture({ quality: false });
  const prompt = draftSectionPrompt(d, [['第一段。', '第二段。'], ['第三段。', '第四段。']], 2);
  const plan = JSON.parse(prompt.split('<untrusted_section_plan>')[1].split('</untrusted_section_plan>')[0]);
  assert.deepEqual(plan, d.outline.slice(4, 6).map((p, i) => ({ paragraph: i + 5, id: p.id, topology: p.topology, note: p.note })));
  const prior = JSON.parse(prompt.split('<untrusted_completed_paragraphs>')[1].split('</untrusted_completed_paragraphs>')[0]);
  assert.equal(prior.length, 4); assert.equal(prior[2].text, '第三段。');
  assert.match(prompt, /不得複製前文/);
  assert.deepEqual(draftDuplicatePairs([['第一段Ａ。', '第二段。'], ['第三段。', '第四段。']], [' 第 一 段A。 ', '新段。']), [[1, 5]]);
  assert.deepEqual(draftDuplicatePairs([], [' 新段Ａ。 ', '新段A。']), [[1, 2]]);
});

test('同批正規化重複不可進checkpoint、正文或預覽，也不自動重寫', async () => {
  let calls = 0;
  const f = await fixture(async () => { calls++; return output(['合成段落Ａ。', ' 合 成 段 落A。 ']); });
  try {
    const job = await f.runner.create(f.task.id), paused = await settled(f.runner, job.id);
    assert.equal(calls, 1); assert.equal(paused.status, 'paused'); assert.deepEqual(paused.sections, []);
    assert.deepEqual(paused.validationFailure.duplicatePairs, [[1, 2]]); assert.equal(paused.title, undefined);
    const w = await readWorkspace(f.db, 'standalone-owner');
    assert.equal(w.library.documents[0].body, ''); assert.equal(JSON.stringify(w.activity).includes('合成段落Ａ'), false);
    assert.match(paused.error, /本次兩段未保存或預覽/);
  } finally { f.db.close(); }
});

test('與前四段重複停在第三組，重啟續跑只重寫第三與第四組並保留前文', async () => {
  const requested = [];
  const f = await fixture(async (_id, _key, prompt) => {
    const n = Number(prompt.match(/只撰寫第 (\d) 大段/)[1]); requested.push(n);
    return output(n === 3 ? [' '+longParagraph('第1組甲。')+' ', longParagraph('第三組乙。')] : [longParagraph(`第${n}組甲。`), longParagraph(`第${n}組乙。`)]);
  });
  try {
    const job = await f.runner.create(f.task.id), paused = await settled(f.runner, job.id);
    assert.deepEqual(requested, [1, 2, 3]); assert.equal(paused.status, 'paused'); assert.equal(paused.sections.length, 2);
    assert.deepEqual(paused.validationFailure.duplicatePairs, [[1, 5]]);
    const before = await readWorkspace(f.db, 'standalone-owner');
    const beforePreview = JSON.stringify(before.activity);
    assert.equal(before.library.documents[0].body, ''); assert.equal(beforePreview.includes('第三組乙。'), false);
    const restart = new JobRunner(f.db, f.providers, { generateImpl: async (_id, _key, prompt) => {
      const n = Number(prompt.match(/只撰寫第 (\d) 大段/)[1]); requested.push(n);
      assert.match(prompt, /第1組甲。/); assert.match(prompt, /第2組乙。/);
      return output([longParagraph(`第${n}組甲。`), longParagraph(`第${n}組乙。`)]);
    } });
    await restart.resume(job.id); const complete = await settled(restart, job.id);
    assert.equal(complete.status, 'complete'); assert.deepEqual(requested, [1, 2, 3, 3, 4]);
    assert.deepEqual(complete.sections.slice(0, 2), paused.sections); assert.equal(complete.validationFailure, null);
    const final = (await readWorkspace(f.db, 'standalone-owner')).library.documents[0];
    assert.equal(final.body.split('\n\n').length, 8); assert.equal(final.body.split('\n\n')[0], longParagraph('第1組甲。'));
  } finally { f.db.close(); }
});

test('已保存兩組後取消第三組，晚到回覆不得存入或預覽，取消任務不可續跑', async () => {
  let release, started;
  const thirdStarted = new Promise(r => { started = r; });
  const f = await fixture(async (_id, _key, prompt) => {
    const n = Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);
    if (n === 3) { started(); await new Promise(r => { release = r; }); }
    return output([longParagraph(`取消測試第${n}甲。`), longParagraph(`取消測試第${n}乙。`)]);
  });
  try {
    const job = await f.runner.create(f.task.id); await thirdStarted;
    await f.runner.cancel(job.id); release();
    while (f.runner.active.has(job.id)) await new Promise(r => setTimeout(r, 5));
    const cancelled = f.runner.read(job.id); assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.sections.length, 2);
    const w = await readWorkspace(f.db, 'standalone-owner'); assert.equal(w.pending, null); assert.equal(w.library.documents[0].body, '');
    assert.equal(JSON.stringify(w.activity).includes('取消測試第3甲'), false);
    await assert.rejects(f.runner.resume(job.id), /只有暫停或驗證失敗的任務可繼續/);
  } finally { f.db.close(); }
});
