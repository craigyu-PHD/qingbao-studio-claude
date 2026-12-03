import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudHandler, guestQuota } from '../server/cloud-handler.mjs';
import { cloudAuth } from '../server/cloud-auth.mjs';
import { cloudProviderStore, decryptProviderConfig } from '../server/cloud-providers.mjs';
import { CloudStore } from '../server/cloud-store.mjs';
import { fixture, memoryBlob, scheduler } from './cloud-fixture.mjs';
import { exportSignature } from '../src/lib/export-contract.mjs';
import { ProviderError } from '../server/providers.mjs';
function client(handle) {
  let cookie = '', csrf = '', user;
  const request = (path, method = 'GET', body, extra = {}) => handle(new Request(`https://qingbao.example${path}`, { method, headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf, ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  return {
    request,
    async enter(body) { const response = await request('/api/session', 'POST', body); assert.equal(response.status, 200); const result = await response.json(); cookie = response.headers.get('set-cookie').split(';')[0]; csrf = result.csrfToken; user = result.user; return result; },
    async workspace() { const response = await request('/api/tool', 'POST', { name: 'qingbao_get_workspace' }); assert.equal(response.status, 200); return (await response.json())._meta.workspace; },
    async save(title) { const w = await this.workspace(); const doc = { ...w.library.documents[0], id: title, title, body: `${title}私人正文` }; const response = await request('/api/tool', 'POST', { name: 'qingbao_save_workspace', arguments: { expectedRevision: w.revision, library: { ...w.library, activeId: doc.id, documents: [doc] } } }); assert.equal(response.status, 200); return (await this.workspace()).library.documents[0]; },
    async prepare() { const w = await this.workspace(); const response = await request('/api/tool', 'POST', { name: 'qingbao_prepare_task', arguments: { expectedRevision: w.revision, documentId: w.library.activeId, action: 'discuss', feedback: '合成隔離測試' } }); assert.equal(response.status, 200); return (await response.json()).structuredContent.pendingTask.id; },
    get user() { return user; }, get cookie() { return cookie; }, get csrf() { return csrf; },
  };
}
test('Owner and two guest sessions isolate drafts, jobs and exports while sharing only the owner free provider pool', async () => {
  const f = fixture(), scheduled = scheduler(), generated = [];
  const handle = createCloudHandler({ store: f.store, environment: f.environment, schedule: scheduled.schedule, runnerOptions: { generateImpl: async (_id, key) => { generated.push(key); return { text: '{"kind":"message","text":"合成測試完成"}', sources: [], model: 'synthetic' }; } } });
  const owner = client(handle), a = client(handle), b = client(handle);
  await owner.enter({ code: f.environment.QINGBAO_ACCESS_CODE }); await owner.save('owner-draft');
  for (const guest of [a, b]) {
    await guest.enter({ mode: 'guest', owner: f.store.owner, tenant: f.store.owner });
    assert.equal(guest.user.role, 'guest'); assert.match(guest.user.id, /^guest:[a-f\d]{32}$/);
    const initial = await guest.workspace(); assert.equal(initial.library.documents.length, 1); assert.equal(initial.library.documents[0].body, ''); assert.equal(initial.library.documents.some(d => d.id === 'owner-draft'), false);
    const settings = await (await guest.request('/api/providers')).json(); assert.equal(settings.freeTierConfirmed, true); assert.equal(settings.readOnly, true); assert.equal(settings.shared, true); assert.equal(settings.providers.find(p => p.id === 'gemini').eligible, true);
  }
  assert.notEqual(a.user.id, b.user.id); assert.equal(owner.user.id, f.store.owner); assert.equal(owner.user.role, 'owner');
  const aDoc = await a.save('guest-a'), bDoc = await b.save('guest-b');
  for (const guest of [a, b]) assert.equal((await guest.request('/api/providers', 'PUT', { keys: { gemini: 'synthetic-forbidden-key' }, freeTierConfirmed: true })).status, 403);
  assert.equal((await cloudProviderStore(f.store, f.environment)).get('gemini'), 'synthetic-provider-key');
  assert.equal((await cloudProviderStore(f.store.forkGuest(a.user.id), f.environment)).get('gemini'), '');
  assert.equal((await cloudProviderStore(f.store.forkGuest(b.user.id), f.environment)).get('gemini'), '');
  const task = await a.prepare();
  assert.equal((await b.request('/api/jobs', 'POST', { taskId: task, tenant: a.user.id })).status, 409);
  const started = await a.request('/api/jobs', 'POST', { taskId: task }); assert.equal(started.status, 202); const job = (await started.json()).job; await scheduled.settle();
  assert.deepEqual(generated, ['synthetic-provider-key']);
  assert.equal((await (await a.request('/api/jobs')).json()).current.status, 'complete');
  assert.equal((await (await b.request('/api/jobs')).json()).current, null); assert.equal((await (await owner.request('/api/jobs')).json()).current, null);
  assert.equal((await b.request(`/api/jobs/${job.id}/cancel`, 'POST')).status, 404);
  assert.equal((await owner.request(`/api/jobs/${job.id}/resume`, 'POST')).status, 404);
  assert.equal((await b.request('/api/exports', 'POST', { documentId: aDoc.id, fingerprint: exportSignature(aDoc), format: 'md' })).status, 409);
  assert.equal((await a.request('/api/exports', 'POST', { documentId: aDoc.id, fingerprint: exportSignature((await a.workspace()).library.documents[0]), format: 'md' })).status, 200);
  assert.equal((await b.workspace()).library.documents[0].id, bDoc.id); assert.equal((await owner.workspace()).library.documents[0].id, 'owner-draft');
  for (const guest of [a, b]) { const text = await (await guest.request('/api/providers')).text(); assert.equal(text.includes('synthetic-'), false); const health = await (await guest.request('/api/health')).json(); assert.deepEqual(health.user, guest.user); assert.deepEqual((await (await guest.request('/api/session')).json()).user, guest.user); }
  assert.equal(JSON.stringify((await f.store.read()).data).includes('synthetic-guest-a-key'), false);
});
test('Independent guest stores never inherit environment credentials or owner provider ciphertext', async () => {
  const f = fixture(); f.environment.CLOUDFLARE_API_KEY = 'synthetic-owner-cloudflare'; f.environment.CLOUDFLARE_ACCOUNT_ID = 'a'.repeat(32); f.environment.COHERE_ENABLED = '1';
  const ownerProviders = await cloudProviderStore(f.store, f.environment);
  const legacyIds = ['cohere', 'nvidia', 'cerebras'];
  const legacyKeys = Object.fromEntries(legacyIds.map(id => [id, `synthetic-owner-legacy-${id}`]));
  await ownerProviders.update(legacyKeys, true, { enabled: Object.fromEntries(legacyIds.map(id => [id, true])) });
  const ownerCiphertext = (await f.store.read()).data.providers;
  const ownerConfig = decryptProviderConfig(ownerCiphertext, f.store.owner, f.environment);
  for (const id of legacyIds) { assert.equal(ownerConfig.keys[id], legacyKeys[id]); assert.equal(ownerProviders.get(id), legacyKeys[id]); assert.equal(ownerProviders.eligible(id), false); }
  assert.equal(JSON.stringify(ownerCiphertext).includes('synthetic-owner-legacy'), false);
  const guest = f.store.forkGuest('guest:' + 'b'.repeat(32)), providers = await cloudProviderStore(guest, f.environment);
  assert.equal(providers.get('gemini'), ''); assert.equal(providers.credentials('cloudflare').accountId, ''); assert.equal(providers.public().providers.some(p => legacyIds.includes(p.id)), false);
  for (const id of legacyIds) { assert.equal(providers.get(id), ''); assert.equal(providers.eligible(id), false); }
  assert.equal((await guest.read()).data.providers, null);
  await assert.rejects(providers.update({}, true), e => e.status === 403); assert.equal(providers.get('gemini'), ''); assert.equal(providers.public().providers.some(p => p.configured), false);
  await assert.rejects(providers.update({ gemini: 'synthetic-guest-key' }, true), e => e.status === 403); assert.equal(providers.eligible('gemini'), false);
  assert.deepEqual((await f.store.read()).data.providers, ownerCiphertext);
  assert.equal(JSON.stringify(providers.public()).includes('synthetic-'), false);
  assert.equal((await cloudProviderStore(f.store, f.environment)).get('cohere'), legacyKeys.cohere);
  assert.equal((await cloudProviderStore(f.store, f.environment)).get('gemini'), 'synthetic-provider-key');
});
test('Guest sessions reject forged cookies, tenant parameters, missing CSRF and cross-site login', async () => {
  const f = fixture(), handle = createCloudHandler({ store: f.store, environment: f.environment }), guest = client(handle); await guest.enter({ mode: 'guest' });
  for (const headers of [{ origin: 'https://attacker.example' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await guest.request('/api/session', 'POST', { mode: 'guest' }, headers)).status, 403);
  assert.equal((await guest.request('/api/tool', 'POST', { name: 'qingbao_get_workspace' }, { 'x-csrf-token': 'bad' })).status, 403);
  assert.equal((await guest.request(`/api/health?tenant=${f.store.owner}`, 'GET', undefined, { cookie: guest.cookie + 'tampered' })).status, 401);
  const raw = guest.cookie.split('=')[1], [payload, signature] = raw.split('.'); const forged = JSON.parse(Buffer.from(payload, 'base64url')); forged.owner = f.store.owner; forged.role = 'owner';
  assert.equal((await guest.request('/api/health', 'GET', undefined, { cookie: '__Host-qingbao-session=' + Buffer.from(JSON.stringify(forged)).toString('base64url') + '.' + signature })).status, 401);
  const before = f.blob.reads; assert.equal((await guest.request('/api/providers')).status, 200); assert.equal(f.blob.reads - before, 2);
  const auth = cloudAuth(f.store, f.environment), snapshot = auth.storeFor(await auth.session(new Request('https://qingbao.example', { headers: { cookie: guest.cookie } })));
  assert.equal(snapshot.owner, guest.user.id);
});
test('Expired signed guest session renews the same draft store and logout revokes every prior cookie', async () => {
  const f = fixture(); let at = Date.now(); const auth = () => cloudAuth(f.store, f.environment, { clock: () => at });
  const request = (cookie, method = 'GET', csrf) => new Request('https://qingbao.example/api/session', { method, headers: { ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}) } });
  const first = await auth().guest(request()), originalCookie = first.cookie.split(';')[0], tenant = auth().storeFor(first.value);
  await tenant.mutate(data => { data.jobs.saved = { id: 'saved', status: 'paused' }; });
  at += 13 * 60 * 60 * 1000; assert.equal(await auth().session(request(originalCookie)), null);
  const renewed = await auth().guest(request(originalCookie)); assert.equal(renewed.user.id, first.user.id); assert.equal(renewed.csrfToken, first.csrfToken); assert.equal((await tenant.read()).data.jobs.saved.status, 'paused');
  const repeat = await auth().guest(request(originalCookie)); assert.equal(repeat.user.id, first.user.id); assert.equal(repeat.value.expires, renewed.value.expires);
  const renewedCookie = renewed.cookie.split(';')[0]; assert.ok(await auth().session(request(renewedCookie)));
  await auth().logout(request(renewedCookie, 'DELETE', renewed.csrfToken)); assert.equal(await auth().session(request(renewedCookie)), null);
  const afterLogout = await auth().guest(request(originalCookie)); assert.notEqual(afterLogout.user.id, first.user.id); assert.equal((await tenant.read()).data.jobs.saved.status, 'paused');
});
test('Guest renewal stops after its persisted 30-day window and forged cookies never choose a store', async () => {
  const f = fixture(); let at = Date.now(); const auth = () => cloudAuth(f.store, f.environment, { clock: () => at });
  const req = cookie => new Request('https://qingbao.example/api/session', { headers: cookie ? { cookie } : {} });
  const first = await auth().guest(req()); at += 31 * 24 * 60 * 60 * 1000;
  const later = await auth().guest(req(first.cookie.split(';')[0])); assert.notEqual(later.user.id, first.user.id);
  assert.throws(() => f.store.forkGuest('../owner'), e => e.status === 401);
});
test('Anonymous guest creation has per-source, global, lifetime and per-tenant capacity bounds', async () => {
  for (const kind of ['source', 'global', 'lifetime']) {
    const f = fixture(), auth = cloudAuth(f.store, f.environment);
    if (kind === 'source') { for (let i = 0; i < 8; i++) await auth.guest(new Request('https://qingbao.example')); }
    else await f.store.mutate(data => { if (kind === 'global') data.limits['guest:global'] = { count: 20, until: Date.now() + 3600000 }; else data.guests = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`guest-${i}`, { createdAt: 0 }])); });
    await assert.rejects(auth.guest(new Request('https://qingbao.example')), e => e.status === 429);
  }
  const blob = memoryBlob(), root = new CloudStore('owner', { blob, prefix: 'custom/test' }), guest = root.forkGuest('guest:' + 'c'.repeat(32));
  assert.equal(guest.blob, root.blob); assert.equal(guest.prefix, root.prefix); assert.notEqual(guest.pathname, root.pathname);
  await assert.rejects(guest.mutate(data => { data.padding = 'x'.repeat(4 * 1024 * 1024); }), e => e.status === 413);
  assert.equal(blob.blobs.size, 0);
});
test('Guest quota defaults expose task and provider-call balances and reset at Taipei midnight', async () => {
  const f = fixture(), handle = createCloudHandler({ store: f.store, environment: f.environment }), guest = client(handle);
  const login = await guest.enter({ mode: 'guest' });
  assert.equal(login.quota.limit, 6); assert.equal(login.quota.remaining, 6); assert.equal(login.quota.sharedLimit, 20); assert.equal(login.quota.sharedCallsLimit, 80);
  const taskId = await guest.prepare();
  const quota = guestQuota(f.store, guest.user.id, f.environment);
  await quota.reserveTask(taskId); await quota.reserveTask(taskId); await quota.reserveCall({ taskId });
  const health = await (await guest.request('/api/health')).json(); assert.equal(health.quota.used, 1); assert.equal(health.quota.remaining, 5); assert.equal(health.quota.sharedUsed, 1); assert.equal(health.quota.sharedCallsUsed, 1);
  const session = await (await guest.request('/api/session')).json(); assert.deepEqual(session.quota, health.quota);
  let at = Date.parse('2026-10-07T15:59:59.000Z');
  const timed = guestQuota(f.store, guest.user.id, f.environment, { clock: () => at });
  await timed.reserveTask('taipei-before-midnight'); const before = await timed.public(); assert.equal(before.resetAt, '2026-10-07T16:00:00.000Z');
  at += 1000; assert.equal((await timed.public()).used, 0); assert.equal((await timed.public()).resetAt, '2026-10-08T16:00:00.000Z');
  await timed.reserveTask('taipei-after-midnight'); assert.equal((await timed.public()).used, 1);
});
test('Concurrent guest quota reservations cannot exceed guest, shared-task or generation caps', async () => {
  const f = fixture(), env = { ...f.environment, QINGBAO_GUEST_DAILY_TASK_LIMIT: '2', QINGBAO_GUEST_SHARED_DAILY_TASK_LIMIT: '3', QINGBAO_GUEST_SHARED_DAILY_CALL_LIMIT: '2' };
  const a = guestQuota(f.store, 'guest:' + 'a'.repeat(32), env), b = guestQuota(f.store, 'guest:' + 'b'.repeat(32), env);
  const repeated = await Promise.allSettled([a.reserveTask('one'), a.reserveTask('one')]); assert.equal(repeated.every(r => r.status === 'fulfilled'), true); assert.equal((await a.public()).used, 1);
  const limits = await Promise.allSettled([a.reserveTask('two'), a.reserveTask('three')]); assert.equal(limits.filter(r => r.status === 'fulfilled').length, 1); assert.equal(limits.find(r => r.status === 'rejected').reason.status, 429);
  await b.reserveTask('one'); await assert.rejects(b.reserveTask('two'), e => e.status === 429);
  const calls = await Promise.allSettled([a.reserveCall({ taskId: 'one' }), a.reserveCall({ taskId: 'one' }), b.reserveCall({ taskId: 'one' })]); assert.equal(calls.filter(r => r.status === 'fulfilled').length, 2);
  const state = await a.public(); assert.equal(state.used, 2); assert.equal(state.sharedUsed, 3); assert.equal(state.sharedCallsUsed, 2); assert.equal(state.sharedRemaining, 0); assert.equal(state.sharedCallsRemaining, 0);
});
test('Guest model-call exhaustion pauses its saved job, cannot be bypassed by retry, and never limits owner', async () => {
  const f = fixture(), scheduled = scheduler(); f.environment.QINGBAO_GUEST_SHARED_DAILY_CALL_LIMIT = '1'; let calls = 0;
  const handle = createCloudHandler({ store: f.store, environment: f.environment, schedule: scheduled.schedule, runnerOptions: { generateImpl: async () => { calls++; return { text: calls === 1 ? '{"kind":"message"}' : '{"kind":"message","text":"擁有者可繼續"}', sources: [], model: 'synthetic' }; } } });
  const guest = client(handle), owner = client(handle); await guest.enter({ mode: 'guest' }); await guest.save('retained-guest-draft');
  const taskId = await guest.prepare(), started = await guest.request('/api/jobs', 'POST', { taskId }); assert.equal(started.status, 202); const jobId = (await started.json()).job.id; await scheduled.settle();
  assert.equal((await (await guest.request('/api/jobs')).json()).current.status, 'paused');
  for (const operation of [() => guest.request('/api/jobs', 'POST', { taskId }), () => guest.request(`/api/jobs/${jobId}/resume`, 'POST')]) { assert.equal((await operation()).status, 202); await scheduled.settle(); }
  const stopped = (await (await guest.request('/api/jobs')).json()).current; assert.equal(stopped.status, 'paused'); assert.match(stopped.error, /共享模型呼叫次數已用完/); assert.equal(stopped.canResume, true); assert.equal(calls, 1);
  const health = await (await guest.request('/api/health')).json(); assert.equal(health.quota.used, 1); assert.equal(health.quota.sharedCallsUsed, 1);
  assert.equal((await guest.workspace()).library.documents[0].body, 'retained-guest-draft私人正文');
  assert.equal((await guest.request(`/api/jobs/${jobId}/cancel`, 'POST')).status, 200);
  assert.equal((await guest.request(`/api/jobs/${jobId}/resume`, 'POST')).status, 409); assert.equal(calls, 1);
  await owner.enter({ code: f.environment.QINGBAO_ACCESS_CODE }); const ownerTask = await owner.prepare(); assert.equal((await owner.request('/api/jobs', 'POST', { taskId: ownerTask })).status, 202); await scheduled.settle();
  assert.equal((await (await owner.request('/api/jobs')).json()).current.status, 'complete'); assert.equal(calls, 2);
});
test('Guest task quota rejects additional AI tasks but preserves drafts and read/export access', async () => {
  const f = fixture(), scheduled = scheduler(); f.environment.QINGBAO_GUEST_DAILY_TASK_LIMIT = '1';
  const handle = createCloudHandler({ store: f.store, environment: f.environment, schedule: scheduled.schedule, runnerOptions: { generateImpl: async () => ({ text: '{"kind":"message","text":"合成結果"}', sources: [], model: 'synthetic' }) } });
  const guest = client(handle); await guest.enter({ mode: 'guest' }); await guest.save('still-readable');
  const first = await guest.prepare(); assert.equal((await guest.request('/api/jobs', 'POST', { taskId: first })).status, 202); await scheduled.settle();
  const second = await guest.prepare(); assert.equal((await guest.request('/api/jobs', 'POST', { taskId: second })).status, 429);
  assert.equal((await guest.request('/api/tool', 'POST', { name: 'qingbao_cancel_task', arguments: { expectedRevision: (await guest.workspace()).revision } })).status, 200);
  const doc = (await guest.workspace()).library.documents[0]; assert.equal(doc.body, 'still-readable私人正文');
  assert.equal((await guest.request('/api/exports', 'POST', { documentId: doc.id, fingerprint: exportSignature(doc), format: 'md' })).status, 200);
  const third = await guest.prepare(); assert.equal((await guest.request('/api/jobs', 'POST', { taskId: third })).status, 429);
});
test('Every automatic provider retry consumes a shared call while one task consumes one task allowance', async () => {
  const f = fixture(), scheduled = scheduler(); let calls = 0;
  const handle = createCloudHandler({ store: f.store, environment: f.environment, schedule: scheduled.schedule, runnerOptions: { generateImpl: async () => { calls++; if (calls === 1) throw new ProviderError('合成暫時性錯誤', 500); return { text: '{"kind":"message","text":"重試完成"}', sources: [], model: 'synthetic' }; } } });
  const guest = client(handle); await guest.enter({ mode: 'guest' }); const taskId = await guest.prepare(); assert.equal((await guest.request('/api/jobs', 'POST', { taskId })).status, 202); await scheduled.settle();
  assert.equal(calls, 2); assert.equal((await (await guest.request('/api/jobs')).json()).current.status, 'complete');
  const quota = (await (await guest.request('/api/health')).json()).quota; assert.equal(quota.used, 1); assert.equal(quota.sharedUsed, 1); assert.equal(quota.sharedCallsUsed, 2);
});
test('Captured UI identity fails closed when another browser tab changes the signed session cookie', async () => {
  const f = fixture(), handle = createCloudHandler({ store: f.store, environment: f.environment });
  const a = client(handle), b = client(handle); await a.enter({ mode: 'guest' }); await b.enter({ mode: 'guest' });
  await a.save('identity-a'); await b.save('identity-b');
  const aBefore = (await f.store.forkGuest(a.user.id).read()).data, bBefore = (await f.store.forkGuest(b.user.id).read()).data;
  for (const path of ['/api/health', '/api/jobs', '/api/providers']) {
    const response = await a.request(path, 'GET', undefined, { 'x-qingbao-identity': b.user.id }); assert.equal(response.status, 401); assert.match((await response.json()).error, /登入身分已變更/);
  }
  const response = await a.request('/api/tool', 'POST', { name: 'qingbao_set_brief', arguments: { expectedRevision: (await a.workspace()).revision, request: '不得寫入其他稿庫' } }, { 'x-qingbao-identity': b.user.id });
  assert.equal(response.status, 401);
  assert.deepEqual((await f.store.forkGuest(a.user.id).read()).data, aBefore); assert.deepEqual((await f.store.forkGuest(b.user.id).read()).data, bBefore);
  assert.equal((await a.request('/api/jobs', 'GET', undefined, { 'x-qingbao-identity': a.user.id })).status, 200);
  // The hint cannot authenticate or select a tenant; old clients without it stay compatible.
  assert.equal((await a.request('/api/jobs', 'GET', undefined, { cookie: '', 'x-qingbao-identity': b.user.id })).status, 401);
  assert.equal((await b.request('/api/jobs')).status, 200);
});
test('Recovery identity rejects role changes, missing cookies and revoked guests without replacing the cookie or creating tenants', async () => {
  const f = fixture(), handle = createCloudHandler({ store: f.store, environment: f.environment });
  const a = client(handle), b = client(handle);
  await a.enter({ mode: 'guest' }); await b.enter({ mode: 'guest' }); await a.save('recovery-original');
  const before = (await f.store.read()).data;
  const requests = [
    () => a.request('/api/session', 'POST', { code: f.environment.QINGBAO_ACCESS_CODE, expectedIdentity: a.user.id }),
    () => a.request('/api/session', 'POST', { code: f.environment.QINGBAO_ACCESS_CODE, expectedIdentity: f.store.owner }),
    () => a.request('/api/session', 'POST', { mode: 'guest', expectedIdentity: f.store.owner }),
    () => a.request('/api/session', 'POST', { mode: 'guest', expectedIdentity: b.user.id }),
    () => a.request('/api/session', 'POST', { mode: 'guest', expectedIdentity: a.user.id }, { cookie: '' }),
  ];
  for (const request of requests) { const response = await request(); assert.equal(response.status, 409); assert.equal(response.headers.get('set-cookie'), null); }
  assert.deepEqual((await f.store.read()).data, before);
  assert.equal((await a.workspace()).library.documents[0].id, 'recovery-original');
  const restore = await a.request('/api/session', 'POST', { mode: 'guest', expectedIdentity: a.user.id });
  assert.equal(restore.status, 200); assert.equal((await restore.json()).user.id, a.user.id);
  const tenant = f.store.forkGuest(a.user.id);
  await tenant.mutate(data => { data.sessions = {}; });
  const revoked = await a.request('/api/session', 'POST', { mode: 'guest', expectedIdentity: a.user.id });
  assert.equal(revoked.status, 409); assert.equal(revoked.headers.get('set-cookie'), null);
  assert.deepEqual((await f.store.read()).data, before);
  // Explicit initial entry and switching remain backward compatible without a recovery identity.
  const owner = client(handle); assert.equal((await owner.enter({ code: f.environment.QINGBAO_ACCESS_CODE, expectedIdentity: f.store.owner })).user.role, 'owner');
  const switched = await owner.enter({ mode: 'guest' }); assert.equal(switched.user.role, 'guest');
});
test('Expected guest identity renews its own expired session but refuses an expired recovery window', async () => {
  const f = fixture(); let at = Date.now(); const auth = () => cloudAuth(f.store, f.environment, { clock: () => at });
  const req = cookie => new Request('https://qingbao.example/api/session', { headers: cookie ? { cookie } : {} });
  const first = await auth().guest(req()), cookie = first.cookie.split(';')[0];
  at += 13 * 60 * 60 * 1000;
  const restored = await auth().guest(req(cookie), first.user.id); assert.equal(restored.user.id, first.user.id);
  const before = (await f.store.read()).data;
  at += 31 * 24 * 60 * 60 * 1000;
  await assert.rejects(auth().guest(req(restored.cookie.split(';')[0]), first.user.id), error => error.status === 409);
  assert.deepEqual((await f.store.read()).data, before);
  assert.equal(f.blob.blobs.size, 2);
});
