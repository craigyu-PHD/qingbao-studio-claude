import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, ProviderError, PROVIDERS } from '../server/providers.mjs';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { JobRunner } from '../server/jobs.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { briefSignature, topicSignature } from '../src/lib/workflow-state.mjs';
import { guestQuota } from '../server/cloud-handler.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';

const headings = ['中共調整政策 檢查操作條件', '官方部署工具 中方核對結果', '政策成本攀升 中共資源受限', '中方治理承壓 回饋機制待查'];
const plan = { ...outlineFixture, titles: [headings[0]], sectionHeadings: headings };
const broken = stage => ({ ...plan, ...(stage === 'title' ? { titles: ['短'] } : { sectionHeadings: ['中共調整政策 檢查操作條件不足', ...headings.slice(1)] }) });
const patch = stage => stage === 'title' ? { titles: [headings[0]] } : { sectionHeadings: headings };
const reply = value => ({ text: JSON.stringify(value), model: 'synthetic', sources: [], searched: false });
const response = value => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }));
const rejected = () => new Response(JSON.stringify({ error: { message: 'PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR' } }), { status: 400 });
async function until(check) {
  for (let i = 0; i < 600; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 2)); }
  throw Error('synthetic schema fallback runner did not settle');
}
async function setup(kind, options = {}) {
  const cloud = kind === 'cloud', f = cloud ? fixture() : null, s = cloud ? scheduler() : null;
  const db = cloud ? f.db : localDatabase(), owner = cloud ? f.store.owner : 'standalone-owner';
  const d = { ...approvedFixture({ quality: false }), column: '兩岸論壇', body: '' };
  d.collaboration.briefApproved = briefSignature(d); d.collaboration.topicApproved = topicSignature(d);
  const w = await readWorkspace(db, owner);
  await callWorkspaceTool(db, owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library: { ...w.library, activeId: d.id, documents: [d] } });
  const fresh = await readWorkspace(db, owner);
  const task = (await callWorkspaceTool(db, owner, 'qingbao_prepare_task', { expectedRevision: fresh.revision, documentId: d.id, action: 'outline' })).structuredContent.pendingTask.id;
  let quota;
  if (cloud) { quota = guestQuota(f.store, 'guest:' + 'd'.repeat(32), f.environment); await quota.reserveTask(task); }
  const runner = new (cloud ? CloudJobRunner : JobRunner)(cloud ? f.store : db, {
    version: 0, orderedIds: () => ['gemini', 'groq'], eligible: id => options.relay ? ['gemini', 'groq'].includes(id) : id === 'gemini', credentials: () => ({ key: 'PRIVATE_SYNTHETIC_REPAIR_SCHEMA_KEY' }),
  }, { ...(cloud ? { schedule: s.schedule, beforeGeneration: quota.reserveCall } : {}), ...options });
  const runtime = [], save = runner.save.bind(runner);
  runner.save = async job => { runtime.push(structuredClone(job.runtime)); return save(job); };
  return { db, owner, runner, task, quota, runtime, settle: () => cloud ? s.settle() : until(() => !runner.active.size), async close() { const job = await runner.current(); if (job && !['complete', 'cancelled'].includes(job.status)) await runner.cancel(job.id); if (!cloud) db.close(); } };
}

for (const kind of ['cloud', 'local']) {
  for (const stage of ['title', 'heading']) test(`v13 ${kind} native ${stage} schema400 retries original JSON once with clear runtime, remaining deadline and call accounting`, async () => {
    const bodies = [], states = []; let f;
    f = await setup(kind, { generateImpl: generate, fetchImpl: async (_url, options) => {
      bodies.push(JSON.parse(options.body)); states.push((await f.runner.current()).runtime);
      if (bodies.length === 1) return response(broken(stage));
      if (bodies.length === 2) { await new Promise(resolve => setTimeout(resolve, 8)); return rejected(); }
      return response(patch(stage));
    } });
    try {
      const started = await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
      assert.equal(done.status, 'complete'); assert.equal(done.taskId, f.task); assert.equal(done.id, started.id);
      assert.equal(bodies.length, 3); assert.ok(bodies[1].generationConfig.responseJsonSchema); assert.equal(bodies[2].generationConfig.responseJsonSchema, undefined);
      assert.equal(bodies[2].contents[0].parts[0].text, bodies[1].contents[0].parts[0].text); assert.equal(bodies[2].generationConfig.maxOutputTokens, 2048);
      assert.ok(Date.parse(states[2].deadlineAt) <= Date.parse(states[1].deadlineAt)); assert.match(states[2].reason, /一般JSON|一般 JSON/);
      const record = await f.runner.read(started.id); assert.deepEqual(record.structuredSchemaUnsupported, { gemini: true }); assert.equal(record.modelCalls, 3);
      assert.ok(f.runtime.some(state => state?.state === 'retrying' && /結構.*遭拒|結構.*不支援/.test(state.reason)));
      const w = await readWorkspace(f.db, f.owner); assert.match(JSON.stringify(w.activity.events), /Google Gemini.*一般\s?JSON/);
      const d = w.library.documents[0]; assert.deepEqual(d.outline.map(({ id, ...note }) => note), plan.outline); assert.deepEqual(d.sectionHeadings, headings);
      assert.equal(d.title, plan.titles[0]); assert.equal(d.body, ''); assert.equal(d.collaboration.outlineApproved, ''); assert.equal(d.collaboration.finalAccepted, '');
      assert.doesNotMatch(JSON.stringify([done, w.activity.events]), /PRIVATE_SYNTHETIC_REPAIR_SCHEMA|structuredSchemaUnsupported|\$defs|responseJsonSchema/);
      if (f.quota) { const quota = await f.quota.public(); assert.equal(quota.used, 1); assert.equal(quota.sharedCallsUsed, 3); }
    } finally { await f.close(); }
  });
  test(`v13 ${kind} schema400 capability survives failed validation/manual resume and suppresses later heading schema`, async () => {
    const calls = [], first = { ...broken('title'), sectionHeadings: broken('heading').sectionHeadings };
    const f = await setup(kind, { generateImpl: async (_id, _key, _input, options) => {
      calls.push(options);
      if (calls.length === 1) return reply(first);
      if (calls.length === 2) throw new ProviderError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR', 400);
      if (calls.length === 3) return reply({ titles: ['中共台灣政策 檢查操作條件'] });
      return reply(calls.length === 4 ? patch('title') : patch('heading'));
    } });
    try {
      const started = await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current();
      assert.equal(failed.status, 'failed'); assert.equal(calls.length, 3); assert.equal(failed.retry.titleAttempts, 1);
      assert.equal(failed.validationFailure.phase, 'repair'); assert.ok(failed.validationFailure.issues.some(issue => issue.code === 'planning-title-rule'));
      assert.deepEqual(failed.planningPreview.outline, first.outline); assert.deepEqual(failed.planningPreview.sectionHeadings, first.sectionHeadings);
      assert.deepEqual((await f.runner.read(started.id)).structuredSchemaUnsupported, { gemini: true });
      await f.runner.resume(started.id); await f.settle(); const done = await f.runner.current();
      assert.equal(done.status, 'complete'); assert.equal(done.id, started.id); assert.equal(done.taskId, f.task); assert.equal(calls.length, 5);
      assert.ok(calls[1].responseSchema); calls.slice(2).forEach(call => assert.equal(call.responseSchema, undefined));
      assert.equal((await f.runner.read(started.id)).modelCalls, 5); assert.equal(done.retry.titleAttempts, 1); assert.equal(done.retry.headingAttempts, 1);
      if (f.quota) { const quota = await f.quota.public(); assert.equal(quota.used, 1); assert.equal(quota.sharedCallsUsed, 5); }
    } finally { await f.close(); }
  });
  test(`v13 ${kind} second400 without schema pauses rather than repeating compatibility fallback`, async () => {
    const calls = [], f = await setup(kind, { generateImpl: async (_id, _key, _input, options) => { calls.push(options); if (calls.length === 1) return reply(broken('heading')); throw new ProviderError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR', 400); } });
    try {
      await f.runner.create(f.task); await f.settle(); const paused = await f.runner.current();
      assert.equal(calls.length, 3); assert.ok(calls[1].responseSchema); assert.equal(calls[2].responseSchema, undefined);
      assert.equal(paused.status, 'paused'); assert.equal(paused.retry.headingAttempts, 1); assert.ok(paused.canResume);
      assert.deepEqual(paused.planningPreview.outline, plan.outline); assert.ok(Date.parse(paused.nextAttemptAt) > Date.now());
      const events = (await readWorkspace(f.db, f.owner)).activity.events;
      assert.equal(events.filter(event => /結構.*遭拒.*相容重試僅一次/.test(event.summary)).length, 1);
      assert.doesNotMatch(JSON.stringify(paused), /PRIVATE_SYNTHETIC_REPAIR_SCHEMA/);
    } finally { await f.close(); }
  });
  test(`v13 ${kind} primary no-schema400 uses existing relay without recording repair capability`, async () => {
    const calls = [], f = await setup(kind, { relay: true, generateImpl: async (id, _key, _input, options) => { calls.push({ id, options }); if (id === 'gemini') throw new ProviderError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR', 400); return reply(plan); } });
    try {
      const started = await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
      assert.deepEqual(calls.map(call => call.id), ['gemini', 'groq']); assert.equal(done.status, 'complete'); assert.equal(done.model, PROVIDERS.groq.model);
      assert.equal((await f.runner.read(started.id)).structuredSchemaUnsupported, undefined); assert.ok(calls.every(call => call.options.responseSchema === undefined));
    } finally { await f.close(); }
  });
  for (const status of [401, 403, 402, 429, 503]) test(`v13 ${kind} repair schema${status} preserves existing immediate relay instead of compatibility retry`, async () => {
    const calls = [], f = await setup(kind, { relay: true, generateImpl: async (id, _key, _input, options) => { calls.push({ id, options }); if (calls.length === 1) return reply(broken('heading')); if (id === 'gemini') throw new ProviderError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR', status); return reply(patch('heading')); } });
    try {
      const started = await f.runner.create(f.task); await f.settle(); assert.equal((await f.runner.current()).status, 'complete');
      assert.deepEqual(calls.map(call => call.id), ['gemini', 'gemini', 'groq']); assert.ok(calls[1].options.responseSchema); assert.equal(calls[2].options.responseSchema, undefined);
      assert.equal((await f.runner.read(started.id)).structuredSchemaUnsupported, undefined);
    } finally { await f.close(); }
  });
  for (const failure of ['timeout', 'transport']) test(`v13 ${kind} repair schema ${failure} still immediately relays without recording400 capability`, async () => {
    const calls = [], f = await setup(kind, { relay: true, callTimeoutMs: 20, generateImpl: async (id, _key, _input, options) => {
      calls.push({ id, options }); if (calls.length === 1) return reply(broken('heading'));
      if (id === 'gemini') { if (failure === 'timeout') return new Promise(() => {}); throw new TypeError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR'); }
      return reply(patch('heading'));
    } });
    try {
      const started = await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
      assert.deepEqual(calls.map(call => call.id), ['gemini', 'gemini', 'groq']); assert.equal(done.status, 'complete');
      assert.ok(calls[1].options.responseSchema); assert.equal(calls[2].options.responseSchema, undefined);
      assert.equal((await f.runner.read(started.id)).structuredSchemaUnsupported, undefined); assert.doesNotMatch(JSON.stringify(done), /PRIVATE_SYNTHETIC_REPAIR_SCHEMA/);
    } finally { await f.close(); }
  });
  test(`v13 ${kind} cancelled compatibility JSON retry ignores late completion and retains author document`, async () => {
    let calls = 0, release; const f = await setup(kind, { generateImpl: async () => { if (++calls === 1) return reply(broken('heading')); if (calls === 2) throw new ProviderError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR', 400); return new Promise(resolve => { release = resolve; }); } });
    try {
      const before = (await readWorkspace(f.db, f.owner)).library.documents[0], started = await f.runner.create(f.task);
      await until(async () => !!release || ['paused', 'failed'].includes((await f.runner.current()).status));
      await f.runner.cancel(started.id); if (release) release(reply(patch('heading'))); await f.settle();
      assert.equal(calls, 3); assert.equal((await f.runner.current()).status, 'cancelled'); assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before);
    } finally { await f.close(); }
  });
  test(`v13 ${kind} compatibility retry remains within overall execution deadline and rejects late output`, async () => {
    let calls = 0, release; const f = await setup(kind, { budgetMs: 55, generateImpl: async () => { if (++calls === 1) return reply(broken('heading')); if (calls === 2) throw new ProviderError('PRIVATE_SYNTHETIC_REPAIR_SCHEMA_ERROR', 400); return new Promise(resolve => { release = resolve; }); } });
    try {
      const before = (await readWorkspace(f.db, f.owner)).library.documents[0], start = Date.now(); await f.runner.create(f.task); await f.settle();
      if (release) release(reply(patch('heading')));
      assert.equal(calls, 3); assert.ok(Date.now() - start < 1000); const paused = await f.runner.current();
      assert.equal(paused.status, 'paused'); assert.equal(paused.runtime.state, 'timeout'); assert.equal(paused.retry.headingAttempts, 1);
      assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before);
    } finally { await f.close(); }
  });
}
