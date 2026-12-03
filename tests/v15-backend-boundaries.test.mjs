import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { fixture } from './cloud-fixture.mjs';

const inheritedNames = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];
const providerStub = { eligible: () => false, version: 0 };

test('Cloud job lookup never treats inherited object properties as tenant jobs', async () => {
  const f = fixture(), runner = new CloudJobRunner(f.store, providerStub);
  for (const id of inheritedNames) assert.equal(await runner.read(id), null, id);
});

test('Cloud cancel rejects inherited job IDs without changing shared prototypes', async () => {
  const f = fixture(), runner = new CloudJobRunner(f.store, providerStub);
  const keys = ['status', 'stage', 'error', 'runtime', 'updatedAt', 'leaseUntil'];
  const before = Object.getOwnPropertyDescriptors(Object.prototype);
  try {
    await assert.rejects(runner.cancel('__proto__'), error => error.status === 404);
    assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype), before);
    assert.equal(f.blob.blobs.size, 0, 'invalid task must not create a snapshot');
  } finally {
    // Keep the deliberately failing pre-fix regression isolated from other tests.
    for (const key of keys) {
      if (Object.hasOwn(before, key)) Object.defineProperty(Object.prototype, key, before[key]);
      else delete Object.prototype[key];
    }
  }
});

test('Authenticated cloud routes reject inherited job and tool names with no data mutation', async () => {
  const f = fixture(), handle = createCloudHandler({ store: f.store, environment: f.environment });
  const login = await handle(new Request('https://qingbao.example/api/session', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: f.environment.QINGBAO_ACCESS_CODE }),
  }));
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0], { csrfToken } = await login.json();
  const before = await f.store.read();
  for (const id of inheritedNames) {
    const response = await handle(new Request(`https://qingbao.example/api/jobs/${id}/resume`, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken }, body: '{}',
    }));
    assert.equal(response.status, 404, id);
    const tool = await handle(new Request('https://qingbao.example/api/tool', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken }, body: JSON.stringify({ name: id, arguments: {} }),
    }));
    assert.equal(tool.status, 404, id);
  }
  assert.deepEqual(await f.store.read(), before);
});
