import test from 'node:test';
import assert from 'node:assert/strict';
import { JobRunner } from '../server/jobs.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { briefSignature, topicSignature } from '../src/lib/workflow-state.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';

const extra = 'https://example.net/official-statistics';
async function until(check) { for (let i = 0; i < 800; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 2)); } throw Error('runner did not settle'); }
async function setup({ evidence = true, search }) {
  const db = localDatabase(), owner = 'standalone-owner';
  const d = { ...approvedFixture({ quality: false }), body: '' };
  d.collaboration.briefApproved = briefSignature(d); d.collaboration.topicApproved = topicSignature(d);
  const w = await readWorkspace(db, owner);
  await callWorkspaceTool(db, owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library: { ...w.library, activeId: d.id, documents: [d] } });
  const fresh = await readWorkspace(db, owner);
  const task = (await callWorkspaceTool(db, owner, 'qingbao_prepare_task', { expectedRevision: fresh.revision, documentId: d.id, action: 'outline' })).structuredContent.pendingTask.id;
  const prompts = [];
  const plan = structuredClone(outlineFixture);
  plan.claims = [...plan.claims, { text: '官方統計顯示的合成數據命題。', kind: '事實', sourceUrls: [extra], contested: false }];
  const runner = new JobRunner(db, { version: 0, orderedIds: () => ['gemini'], eligible: id => id === 'gemini', credentials: () => ({ key: 'SYNTHETIC' }) }, {
    outlineEvidence: evidence, publicSearchImpl: search,
    generateImpl: async (_id, _key, input) => { prompts.push(typeof input === 'string' ? input : JSON.stringify(input)); return { text: JSON.stringify(evidence ? plan : outlineFixture), sources: [], searched: false, model: 'synthetic' }; },
  });
  return { db, owner, runner, task, prompts };
}

test('大綱前系統自己補足證據：補充來源進提示與允許網址，命題引用的來源加入本篇、主題核准維持有效', async () => {
  let searched = 0;
  const f = await setup({ search: async task => { searched++; assert.equal(task.action, 'outline'); return { searched: true, sources: [{ title: '合成官方統計', url: extra, publisher: 'example.net', date: '2026-12-01' }], text: JSON.stringify({ summary: '合成摘要：官方統計數字。' }) }; } });
  try {
    await f.runner.create(f.task); await until(async () => !f.runner.active.size);
    const job = await f.runner.current();
    assert.equal(job.status, 'complete', job.error); assert.equal(searched, 1);
    assert.match(f.prompts[0], /<outline_evidence>/); assert.ok(f.prompts[0].includes(extra)); assert.match(f.prompts[0], /不要回clarification要求作者補資料/);
    const d = (await readWorkspace(f.db, f.owner)).library.documents[0];
    const added = d.sources.find(s => s.url === extra);
    assert.ok(added); assert.equal(added.status, 'pending'); assert.match(added.excerpt, /系統自動補充/);
    assert.ok(d.claims.at(-1).sourceIds.includes(added.id));
    assert.equal(d.collaboration.topicApproved, topicSignature(d));
  } finally { f.db.close(); }
});

test('補充搜尋失敗不擋大綱：改用已選來源照常產生', async () => {
  const f = await setup({ search: async () => { throw Error('合成搜尋失敗'); } });
  try {
    f.runner.outlineEvidenceEnabled = true;
    await f.runner.create(f.task); await until(async () => !f.runner.active.size);
    const job = await f.runner.current();
    assert.match(JSON.stringify((await readWorkspace(f.db, f.owner)).activity.events), /補充搜尋未完成/);
    assert.notEqual(job.status, 'running');
  } finally { f.db.close(); }
});

test('未開啟補足證據（伺服器與既有測試）時，大綱流程與提示不變', async () => {
  let searched = 0;
  const f = await setup({ evidence: false, search: async () => { searched++; return { sources: [] }; } });
  try {
    await f.runner.create(f.task); await until(async () => !f.runner.active.size);
    assert.equal((await f.runner.current()).status, 'complete'); assert.equal(searched, 0);
    assert.doesNotMatch(f.prompts[0], /outline_evidence/);
  } finally { f.db.close(); }
});

test('補足證據後模型仍回clarification：系統自動再擬一次，不把補文獻丟回作者', async () => {
  const f = await setup({ search: async () => ({ searched: true, sources: [{ title: '合成官方統計', url: extra }], text: '{"summary":"合成摘要"}' }) });
  try {
    let n = 0;
    const plan = structuredClone(outlineFixture);
    f.runner.generateImpl = async (_id, _key, input) => { f.prompts.push(input); n++; return { text: JSON.stringify(n === 1 ? { kind: 'clarification', summary: '需要更多官方數據', questions: ['請補充統計來源'] } : plan), sources: [], searched: false, model: 'synthetic' }; };
    await f.runner.create(f.task); await until(async () => !f.runner.active.size);
    const job = await f.runner.current();
    assert.equal(job.status, 'complete', job.error); assert.equal(n, 2);
    assert.match(f.prompts[1], /不得再回clarification/); assert.match(f.prompts[1], /需要更多官方數據/);
    assert.equal((await readWorkspace(f.db, f.owner)).library.documents[0].outline.length, 8);
  } finally { f.db.close(); }
});
