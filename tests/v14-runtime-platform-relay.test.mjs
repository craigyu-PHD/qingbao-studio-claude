import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner, outputTokenBudget as cloudOutputTokenBudget } from '../server/cloud-jobs.mjs';
import { JobRunner, outputTokenBudget } from '../server/jobs.mjs';
import { ProviderError, PROVIDERS, providerCredentialId } from '../server/providers.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';
const reply = { text: JSON.stringify({ kind: 'message', text: '合成平台接力完成；不涉及真實帳號。' }), model: 'synthetic', sources: [], searched: false };
async function setup(kind, options) {
  const cloud = kind === 'cloud', f = cloud ? fixture() : null, s = cloud ? scheduler() : null;
  const db = cloud ? f.db : localDatabase(), owner = cloud ? f.store.owner : 'standalone-owner';
  const w = await readWorkspace(db, owner), task = (await callWorkspaceTool(db, owner, 'qingbao_prepare_task', { expectedRevision: w.revision, documentId: w.library.activeId, action: 'discuss', feedback: options.feedback || '請回答目前工作流程' })).structuredContent.pendingTask.id;
  const calls = [], budgets = [], order = [...options.order], eligible = options.eligible || (() => true);
  const runner = new (cloud ? CloudJobRunner : JobRunner)(cloud ? f.store : db, { version: 0, orderedIds: () => order, eligible, credentials: () => ({ key: 'PRIVATE_V14_PLATFORM_KEY' }) }, {
    ...(cloud ? { schedule: s.schedule } : {}), callTimeoutMs: 20, budgetMs: 2000,
    generateImpl: async (id, _key, _input, callOptions) => { calls.push(id); budgets.push(callOptions.maxOutputTokens); return options.generate(id, calls.length); },
  });
  return { runner, db, owner, task, calls, budgets, order, async settle() { if (cloud) await s.settle(); else { for (let i = 0; i < 1200 && runner.active.size; i++) await new Promise(resolve => setTimeout(resolve, 2)); assert.equal(runner.active.size, 0); } }, async close() { const job = await runner.current(); if (job && !['complete', 'cancelled'].includes(job.status)) await runner.cancel(job.id); if (!cloud) db.close(); } };
}
test('Groq model aliases keep the established task output token budgets', () => {
  for (const budget of [outputTokenBudget, cloudOutputTokenBudget]) for (const id of ['groq', 'groq20b', 'groqqwen']) { assert.equal(budget(id, 'outline'), 4096); assert.equal(budget(id, 'draft'), 2048); assert.equal(budget(id, 'quality'), 8192); }
});
for (const kind of ['cloud', 'local']) {
  test(`v14 ${kind} Groq model aliases cannot bypass the unchanged12000byte input guard`, async () => {
    const f = await setup(kind, { order: ['groq20b', 'groqqwen'], feedback: '字'.repeat(5000), generate: async () => { throw Error('oversized input must not be sent'); } });
    try { await f.runner.create(f.task); await f.settle(); const paused = await f.runner.current(); assert.equal(paused.status, 'paused'); assert.deepEqual(f.calls, []); assert.match(paused.error, /12000 bytes/); }
    finally { await f.close(); }
  });
  for (const [name, error] of [['quota429', () => new ProviderError('PRIVATE_V14_PLATFORM_ERROR', 429, 30000)], ['busy503', () => new ProviderError('PRIVATE_V14_PLATFORM_ERROR', 503)], ['timeout', () => null]]) test(`v14 ${kind} ${name} chooses an untried account before sibling Groq models without changing user order`, async () => {
    const order = ['groq', 'groq20b', 'groqqwen', 'gemini', 'cloudflare'];
    const f = await setup(kind, { order, generate: async id => { if (id === 'groq') { const failure = error(); if (failure) throw failure; return new Promise(() => {}); } return reply; } });
    try { const started = await f.runner.create(f.task); await f.settle(); const done = await f.runner.current(); assert.deepEqual(f.calls, ['groq', 'gemini']); assert.equal(done.status, 'complete'); assert.equal(done.taskId, f.task); assert.equal(done.id, started.id); assert.equal(done.model, PROVIDERS.gemini.model); assert.deepEqual(f.order, order); const raw = await f.runner.read(started.id); assert.ok(raw.cooldowns.groq > Date.now()); assert.equal(raw.cooldowns.groq20b, undefined); assert.equal(raw.cooldowns.groqqwen, undefined); assert.doesNotMatch(JSON.stringify(done), /PRIVATE_V14_PLATFORM/); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} shared Cloudflare account aliases also prefer another account on quota failure`, async () => {
    assert.equal(providerCredentialId('cloudflare70b'), 'cloudflare'); assert.equal(providerCredentialId('cloudflareqwen'), 'cloudflare');
    const f = await setup(kind, { order: ['cloudflare', 'cloudflare70b', 'cloudflareqwen', 'groq'], generate: async id => { if (id === 'cloudflare') throw new ProviderError('PRIVATE_V14_PLATFORM_ERROR', 429, 30000); return reply; } });
    try { await f.runner.create(f.task); await f.settle(); assert.deepEqual(f.calls, ['cloudflare', 'groq']); assert.equal((await f.runner.current()).status, 'complete'); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} all untried accounts are visited before usable sibling models remain available`, async () => {
    const f = await setup(kind, { order: ['groq', 'groq20b', 'gemini', 'cloudflare'], generate: async id => { if (id === 'groq20b') return reply; throw new ProviderError('PRIVATE_V14_PLATFORM_ERROR', id === 'groq' ? 429 : 503, 30000); } });
    try { const started = await f.runner.create(f.task); await f.settle(); assert.deepEqual(f.calls, ['groq', 'gemini', 'cloudflare', 'groq20b']); assert.equal((await f.runner.current()).status, 'complete'); assert.equal((await f.runner.read(started.id)).cooldowns.groq20b, undefined); }
    finally { await f.close(); }
  });
  test(`v14 ${kind} sibling models remain eligible when other accounts are disabled and no platform-wide ban is applied`, async () => {
    const f = await setup(kind, { order: ['groq', 'gemini', 'groq20b', 'groqqwen'], eligible: id => id !== 'gemini', generate: async id => { if (id === 'groq') throw new ProviderError('PRIVATE_V14_PLATFORM_ERROR', 429, 30000); return reply; } });
    try { const started = await f.runner.create(f.task); await f.settle(); assert.deepEqual(f.calls, ['groq', 'groq20b']); assert.deepEqual(f.budgets, [2048, 2048]); assert.equal((await f.runner.current()).status, 'complete'); const raw = await f.runner.read(started.id); assert.equal(raw.cooldowns.groqqwen, undefined); assert.equal(raw.cooldowns.groq20b, undefined); }
    finally { await f.close(); }
  });
}
