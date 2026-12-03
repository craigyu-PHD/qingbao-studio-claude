import test from 'node:test';
import assert from 'node:assert/strict';
import { BlobError, BlobAccessError, BlobStoreNotFoundError, BlobStoreSuspendedError, BlobServiceNotAvailable, BlobServiceRateLimited, BlobRequestAbortedError } from '@vercel/blob';
import { CloudStore } from '../server/cloud-store.mjs';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { syntheticEnv } from './cloud-fixture.mjs';

const marker = 'synthetic-private-value-must-not-leak';
const cases = [
  [new BlobError(`Failed to fetch blob: 402 ${marker}`), 'HTTP_402'],
  [new BlobError(`Failed to fetch blob: 403 ${marker}`), 'HTTP_403'],
  [new BlobError(`Failed to fetch blob: 429 ${marker}`), 'HTTP_429'],
  [new BlobError(`Failed to fetch blob: 503 ${marker}`), 'HTTP_503'],
  [new BlobAccessError(), 'ACCESS_DENIED'],
  [new BlobStoreNotFoundError(), 'STORE_NOT_FOUND'],
  [new BlobStoreSuspendedError(), 'STORE_SUSPENDED'],
  [new BlobServiceNotAvailable(), 'SERVICE_UNAVAILABLE'],
  [new BlobServiceRateLimited(30), 'RATE_LIMITED'],
  [new BlobRequestAbortedError(), 'ABORTED'],
  [new BlobError(`No blob credentials found. ${marker}`), 'CONFIGURATION'],
  [new BlobError(`Invalid token: unable to extract store ID ${marker}`), 'CONFIGURATION'],
  [new BlobError(marker), 'SDK_ERROR'],
  [Object.assign(new TypeError(marker), { cause: { code: 'ENOTFOUND', hostname: marker } }), 'NETWORK'],
];

for (const stage of ['READ', 'WRITE']) test(`Blob ${stage} diagnostics identify only fixed SDK/network categories without private details`, async () => {
  for (const [error, category] of cases) {
    const store = new CloudStore('isolated-diagnostic', { blob: { async get() { throw error; }, async put() { throw error; } } });
    await assert.rejects(stage === 'READ' ? store.read() : store.write({}, null), received => {
      assert.equal(received.status, 503);
      assert.ok(received.message.startsWith(`[BLOB_${stage}_${category}]`), received.message);
      assert.equal(received.message.includes(marker), false);
      assert.equal(received.message.includes('Bearer'), false);
      return true;
    });
  }
});

test('Unauthenticated session GET does not prove Blob availability; owner POST returns safe failure stage', async () => {
  for (const stage of ['READ', 'WRITE']) {
    let reads = 0, writes = 0;
    const store = new CloudStore('isolated-diagnostic', { blob: {
      async get() { reads++; if (stage === 'READ') throw new BlobError(`Failed to fetch blob: 403 ${marker}`); return null; },
      async put() { writes++; throw new BlobStoreSuspendedError(); },
    } });
    const environment = syntheticEnv(), handle = createCloudHandler({ store, environment });
    const session = await handle(new Request('https://qingbao.example/api/session'));
    assert.equal(session.status, 200); assert.equal((await session.json()).authenticated, false);
    assert.equal(reads, 0); assert.equal(writes, 0);
    const login = await handle(new Request('https://qingbao.example/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: environment.QINGBAO_ACCESS_CODE }) }));
    const payload = await login.json();
    assert.equal(login.status, 503); assert.equal(login.headers.get('set-cookie'), null);
    assert.match(payload.error, new RegExp(`^\\[BLOB_${stage}_${stage === 'READ' ? 'HTTP_403' : 'STORE_SUSPENDED'}\\]`));
    assert.equal(JSON.stringify(payload).includes(marker), false);
    assert.equal(reads, 1); assert.equal(writes, stage === 'WRITE' ? 1 : 0);
  }
});

test('Unknown errors stay generic and invalid JSON is classified without exposing stored bytes', async () => {
  for (const invalidJSON of [false, true]) {
    const store = new CloudStore('isolated-diagnostic', { blob: { async get() {
      if (!invalidJSON) throw Error(marker);
      return { statusCode: 200, stream: new Response(`invalid ${marker}`).body, blob: { etag: 'synthetic-etag', size: 0 } };
    } } });
    const environment = syntheticEnv(), handle = createCloudHandler({ store, environment });
    const response = await handle(new Request('https://qingbao.example/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: environment.QINGBAO_ACCESS_CODE }) }));
    const payload = await response.json();
    assert.equal(response.status, 503); assert.equal(JSON.stringify(payload).includes(marker), false);
    assert.equal(payload.error.includes('[BLOB_READ_INVALID_JSON]'), invalidJSON);
  }
});
