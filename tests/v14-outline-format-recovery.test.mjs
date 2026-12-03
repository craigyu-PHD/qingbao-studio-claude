import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { JobRunner } from '../server/jobs.mjs';
import { generate, ProviderError, PROVIDERS } from '../server/providers.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { briefSignature, topicSignature } from '../src/lib/workflow-state.mjs';
import { guestQuota } from '../server/cloud-handler.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';

const plan = structuredClone(outlineFixture);
plan.claims = Array.from({ length: 6 }, (_, i) => ({ ...outlineFixture.claims[0], text: `第${i + 1}筆合成命題，僅供程式驗收。` }));
const invalidKind = () => { const bad = structuredClone(plan); bad.claims[5].kind = '分析'; return bad; };
const reply = value => ({ text: typeof value === 'string' ? value : JSON.stringify(value), sources: [], searched: false, model: 'synthetic' });
async function until(check) { for (let i = 0; i < 800; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 2)); } throw Error('synthetic outline format runner did not settle'); }
async function setup(kind, options = {}) {
  const cloud = kind === 'cloud', f = cloud ? fixture() : null, s = cloud ? scheduler() : null;
  const db = cloud ? f.db : localDatabase(), owner = cloud ? f.store.owner : 'standalone-owner';
  const d = { ...approvedFixture({ quality: false }), body: '' };
  d.collaboration.briefApproved = briefSignature(d); d.collaboration.topicApproved = topicSignature(d);
  const w = await readWorkspace(db, owner);
  await callWorkspaceTool(db, owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library: { ...w.library, activeId: d.id, documents: [d] } });
  const fresh = await readWorkspace(db, owner), action = options.action || 'outline';
  const task = (await callWorkspaceTool(db, owner, 'qingbao_prepare_task', { expectedRevision: fresh.revision, documentId: d.id, action })).structuredContent.pendingTask.id;
  const quota = cloud ? guestQuota(f.store, 'guest:' + 'd'.repeat(32), f.environment) : null;
  if (quota) await quota.reserveTask(task);
  const calls = [], states = [];
  const runner = new (cloud ? CloudJobRunner : JobRunner)(cloud ? f.store : db, {
    version: 0, orderedIds: () => options.order || ['groq', 'gemini'], eligible: id => options.relay ? ['groq', 'gemini'].includes(id) : id === 'groq', credentials: () => ({ key: 'PRIVATE_V14_FORMAT_KEY' }),
  }, {
    ...(cloud ? { schedule: s.schedule, beforeGeneration: quota.reserveCall } : {}), budgetMs: options.budgetMs || 240000,
    ...(options.fetchImpl ? { generateImpl: generate, fetchImpl: options.fetchImpl } : { generateImpl: async (id, _key, input, callOptions) => { calls.push({ id, input, options: callOptions }); states.push((await runner.current()).runtime); return options.generate(calls.length, id, input, callOptions); } }),
  });
  const promptBytes = [], model = runner.model.bind(runner);
  runner.model = (...args) => { promptBytes.push(Buffer.byteLength(typeof args[1] === 'string' ? args[1] : args[1].compact, 'utf8')); return model(...args); };
  return { db, owner, runner, task, calls, states, quota, promptBytes, settle: () => cloud ? s.settle() : until(() => !runner.active.size), async close() { const job = await runner.current(); if (job && !['complete', 'cancelled'].includes(job.status)) await runner.cancel(job.id); if (!cloud) db.close(); } };
}
for (const kind of ['cloud', 'local']) {
  test(`v14 ${kind} native Groq HTTP adapter repairs typed kind with general JSON and unchanged model token budget`, async () => {
    const bodies = [], f = await setup(kind, { fetchImpl: async (_url, options) => {
      bodies.push(JSON.parse(options.body)); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(bodies.length === 1 ? invalidKind() : plan) }, finish_reason: 'stop' }] }));
    } });
    try { await f.runner.create(f.task); await f.settle(); assert.equal((await f.runner.current()).status, 'complete'); assert.equal(bodies.length, 2); assert.match(bodies[1].messages[0].content, /格式修復/); assert.ok(bodies[1].messages[0].content.includes(JSON.stringify(invalidKind()))); assert.equal(bodies[1].max_completion_tokens ?? bodies[1].max_tokens, 4096); assert.equal(bodies[1].max_completion_tokens ?? bodies[1].max_tokens, bodies[0].max_completion_tokens ?? bodies[0].max_tokens); assert.deepEqual(bodies[1].response_format, { type: 'json_object' }); assert.equal(bodies[1].responseJsonSchema, undefined); assert.doesNotMatch(JSON.stringify(bodies), /PRIVATE_V14_FORMAT_KEY/); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} invalid claims.5.kind receives one model correction with intact material and strict original plan`, async () => {
    const bad = invalidKind(), f = await setup(kind, { generate: async call => reply(call === 1 ? bad : plan) });
    try {
      const before = (await readWorkspace(f.db, f.owner)).library.documents[0]; await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
      assert.equal(done.status, 'complete', JSON.stringify({ error: done.error, promptBytes: f.promptBytes })); assert.equal(f.calls.length, 2); assert.equal(done.retry.formatAttempts, 1); assert.equal(done.retry.formatMaxAttempts, 1);
      assert.match(f.calls[1].input, /格式修復/); assert.match(f.calls[1].input, /claims\.5\.kind/); assert.match(f.calls[1].input, /事實\/推論\/背景\/比較\/限定\/反例\/結果/);
      assert.ok(f.calls[1].input.includes(JSON.stringify(bad))); assert.match(f.calls[1].input, /不.*補.*事實|不得.*補.*事實/);
      const material = JSON.parse(f.calls[1].input.match(/<untrusted_material>\n([\s\S]*?)\n<\/untrusted_material>/)[1]);
      assert.equal(material.topic, before.topic); assert.equal(material.eventDate, before.eventDate); assert.equal(material.conflict, before.conflict);
      assert.deepEqual(material.sources.map(source => source.url), before.sources.map(source => source.url)); assert.deepEqual(material.outline.map(note => note.note), before.outline.map(note => note.note));
      assert.ok(Buffer.byteLength(f.calls[1].input, 'utf8') <= 12000); assert.equal(f.calls[1].options.responseSchema, undefined);
      assert.ok(Date.parse(f.states[0].deadlineAt) - Date.parse(f.states[0].startedAt) <= 60000);
      assert.ok(Date.parse(f.states[1].deadlineAt) - Date.parse(f.states[1].startedAt) <= 30000);
      const w = await readWorkspace(f.db, f.owner), d = w.library.documents[0];
      assert.deepEqual(d.outline.map(({ id, ...note }) => note), plan.outline); assert.deepEqual(d.sectionHeadings, plan.sectionHeadings);
      assert.deepEqual(d.claims.map(({ id, sourceIds, ...claim }) => ({ ...claim, sourceUrls: sourceIds.map(id => d.sources.find(source => source.id === id).url) })), plan.claims);
      assert.equal(d.body, ''); assert.equal(d.collaboration.outlineApproved, ''); assert.equal(d.collaboration.finalAccepted, '');
      assert.match(JSON.stringify(w.activity.events), /格式修復/); assert.doesNotMatch(JSON.stringify(done), /PRIVATE_V14_FORMAT_KEY|outlineFormatCandidate|untrusted_outline_response/);
      if (f.quota) { const quota = await f.quota.public(); assert.equal(quota.used, 1); assert.equal(quota.sharedCallsUsed, 2); }
    } finally { await f.close(); }
  });
  for (const [name, malformed] of [
    ['invalid JSON syntax', '{"kind":"outline","thesis":'],
    ['wrong concepts type', { ...plan, concepts: ['不得由本機轉成字串'] }],
    ['missing claim text', { ...plan, claims: [{ kind: '事實', sourceUrls: plan.claims[0].sourceUrls, contested: false }] }],
    ['wrong contested type', { ...plan, claims: [{ ...plan.claims[0], contested: 'false' }] }],
  ]) test(`v14 ${kind} ${name} is corrected by the model once without locally filling fields`, async () => {
    const f = await setup(kind, { generate: async call => reply(call === 1 ? malformed : plan) });
    try { await f.runner.create(f.task); await f.settle(); assert.equal((await f.runner.current()).status, 'complete'); assert.equal(f.calls.length, 2); assert.ok(f.calls[1].input.includes(typeof malformed === 'string' ? malformed : JSON.stringify(malformed))); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} exhausted format repair preserves safe preview/raw checkpoint and direct resume avoids initial regeneration`, async () => {
    const bad = invalidKind(), f = await setup(kind, { generate: async call => reply(call <= 2 ? bad : plan) });
    try {
      const started = await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current();
      assert.equal(failed.status, 'failed'); assert.equal(f.calls.length, 2); assert.equal(failed.retry.formatAttempts, 1); assert.equal(failed.canResume, true);
      assert.equal(failed.retry.checkpointPreserved, true); assert.equal(failed.validationFailure.phase, 'repair'); assert.equal(failed.validationFailure.repairAttempts, 1);
      assert.ok(failed.validationFailure.issues.some(issue => issue.path === 'claims.5.kind' && issue.receivedType === 'string'));
      assert.equal(failed.planningPreview.status, 'unvalidated'); assert.deepEqual(failed.planningPreview.outline, plan.outline); assert.deepEqual(failed.planningPreview.sectionHeadings, plan.sectionHeadings);
      assert.equal(failed.planningPreview.claims, undefined); assert.doesNotMatch(JSON.stringify(failed), /"分析"|PRIVATE_V14_FORMAT_KEY|untrusted_outline_response/);
      const checkpoint = (await f.runner.read(started.id)).outlineFormatCandidate; assert.equal(checkpoint.output.text, JSON.stringify(bad));
      await f.runner.resume(started.id); await f.settle(); const done = await f.runner.current();
      assert.equal(done.status, 'complete'); assert.equal(done.id, started.id); assert.equal(done.taskId, f.task); assert.equal(f.calls.length, 3);
      assert.match(f.calls[2].input, /格式修復/); assert.equal(done.retry.formatAttempts, 1);
      if (f.quota) { const quota = await f.quota.public(); assert.equal(quota.used, 1); assert.equal(quota.sharedCallsUsed, 3); }
    } finally { await f.close(); }
  });
  test(`v14 ${kind} repaired unobserved source stays rejected by the original URL validator`, async () => {
    const badSource = { ...plan, claims: [{ ...plan.claims[0], sourceUrls: ['https://invented.invalid/PRIVATE_UNOBSERVED_SOURCE'] }] };
    const f = await setup(kind, { generate: async call => reply(call === 1 ? invalidKind() : badSource) });
    try { const before = (await readWorkspace(f.db, f.owner)).library.documents[0]; await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current(); assert.equal(failed.status, 'failed'); assert.equal(f.calls.length, 2); assert.ok(failed.validationFailure.issues.some(issue => issue.path.includes('sourceUrls'))); assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before); assert.doesNotMatch(JSON.stringify(failed.validationFailure), /PRIVATE_UNOBSERVED_SOURCE/); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} malformed repair retains original raw/preview and supplies both responses on manual retry`, async () => {
    const malformed = '{"kind":"outline","thesis":', f = await setup(kind, { generate: async call => reply(call === 1 ? invalidKind() : call === 2 ? malformed : plan) });
    try {
      const started = await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current();
      assert.equal(failed.status, 'failed'); assert.equal(failed.validationFailure.issues[0].code, 'invalid_json'); assert.deepEqual(failed.planningPreview.outline, plan.outline);
      const checkpoint = (await f.runner.read(started.id)).outlineFormatCandidate;
      assert.equal(checkpoint.output.text, malformed); assert.equal(checkpoint.originalOutput.text, JSON.stringify(invalidKind()));
      await f.runner.resume(started.id); await f.settle(); assert.equal((await f.runner.current()).status, 'complete'); assert.equal(f.calls.length, 3);
      assert.ok(f.calls[2].input.includes(malformed)); assert.ok(f.calls[2].input.includes(JSON.stringify(invalidKind())));
    } finally { await f.close(); }
  });
  test(`v14 ${kind} valid format repair still enters the original heading repair gate`, async () => {
    const wrongHeadings = { ...plan, sectionHeadings: ['過短', ...plan.sectionHeadings.slice(1)] };
    const f = await setup(kind, { generate: async call => reply(call === 1 ? invalidKind() : call === 2 ? wrongHeadings : { sectionHeadings: plan.sectionHeadings }) });
    try { await f.runner.create(f.task); await f.settle(); const done = await f.runner.current(); assert.equal(done.status, 'complete'); assert.equal(f.calls.length, 3); assert.equal(done.retry.formatAttempts, 1); assert.equal(done.retry.headingAttempts, 1); assert.match(f.calls[2].input, /只修四個小標/); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} schema repair accepts clarification instead of inventing missing evidence`, async () => {
    const f = await setup(kind, { generate: async call => reply(call === 1 ? invalidKind() : { kind: 'clarification', summary: '現有資料不足判定主張分類，請作者補原文。', questions: ['請補足原文依據。'] }) });
    try { const before = (await readWorkspace(f.db, f.owner)).library.documents[0]; const started = await f.runner.create(f.task); await f.settle(); assert.equal((await f.runner.current()).status, 'complete'); assert.equal(f.calls.length, 2); assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before); assert.match((await f.runner.read(started.id)).clarification.summary, /不足/); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} format repair transport failure relays with same task and checkpoint`, async () => {
    const f = await setup(kind, { relay: true, generate: async (call, id) => { if (call === 1) return reply(invalidKind()); if (id === 'groq') throw new ProviderError('PRIVATE_V14_FORMAT_ERROR', 503); return reply(plan); } });
    try { const started = await f.runner.create(f.task); await f.settle(); const done = await f.runner.current(); assert.deepEqual(f.calls.map(call => call.id), ['groq', 'groq', 'gemini']); assert.equal(done.status, 'complete'); assert.equal(done.id, started.id); assert.equal(done.taskId, f.task); assert.equal(done.model, PROVIDERS.gemini.model); assert.equal(done.retry.formatAttempts, 1); assert.doesNotMatch(JSON.stringify(done), /PRIVATE_V14_FORMAT_ERROR/); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} cancellation during format repair rejects late response without author writes`, async () => {
    let release; const f = await setup(kind, { generate: async call => call === 1 ? reply(invalidKind()) : new Promise(resolve => { release = resolve; }) });
    try { const before = (await readWorkspace(f.db, f.owner)).library.documents[0], started = await f.runner.create(f.task); await until(async () => !!release || (await f.runner.current()).status === 'paused'); await f.runner.cancel(started.id); if (release) release(reply(plan)); await f.settle(); assert.equal(f.calls.length, 2); assert.equal((await f.runner.current()).status, 'cancelled'); assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} overall deadline bounds stalled format repair and saves candidate for retry`, async () => {
    let release; const f = await setup(kind, { budgetMs: 65, generate: async call => call === 1 ? reply(invalidKind()) : new Promise(resolve => { release = resolve; }) });
    try { const before = (await readWorkspace(f.db, f.owner)).library.documents[0]; await f.runner.create(f.task); await f.settle(); if (release) release(reply(plan)); const stopped = await f.runner.current(); assert.equal(f.calls.length, 2); assert.equal(stopped.status, 'paused'); assert.equal(stopped.runtime.state, 'timeout'); assert.equal(stopped.retry.formatAttempts, 1); assert.equal(stopped.retry.checkpointPreserved, true); assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} author changes during format repair cancel stale output and retain newest manuscript`, async () => {
    let release; const f = await setup(kind, { generate: async call => call === 1 ? reply(invalidKind()) : new Promise(resolve => { release = resolve; }) });
    try {
      await f.runner.create(f.task); await until(() => !!release);
      const w = await readWorkspace(f.db, f.owner), library = structuredClone(w.library); library.documents[0].title = '作者最新正式題目';
      await callWorkspaceTool(f.db, f.owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library });
      const latest = (await readWorkspace(f.db, f.owner)).library.documents[0]; release(reply(plan)); await f.settle();
      assert.equal((await f.runner.current()).status, 'cancelled'); assert.equal(f.calls.length, 2);
      assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], latest);
    } finally { await f.close(); }
  });
  test(`v14 ${kind} non-outline malformed JSON retains the previous behavior without format repair`, async () => {
    const f = await setup(kind, { action: 'discuss', generate: async () => reply('{"kind":"message"') });
    try { await f.runner.create(f.task); await f.settle(); assert.equal(f.calls.length, 1); assert.equal((await f.runner.current()).status, 'paused'); }
    finally { await f.close(); }
  });
}
