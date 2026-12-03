import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fetchQualityOriginal } from '../server/quality-sources.mjs';

const source = { id: 'synthetic-source', url: 'https://source.example/article' };
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
const content = '此為隔離測試來源文字，僅供驗證傳輸、取消與來源證據邊界。'.repeat(8);
const within = async (promise, milliseconds = 200) => {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('TEST_OPERATION_DID_NOT_SETTLE')), milliseconds); })]); }
  finally { clearTimeout(timer); }
};

test('Original cancellation settles a DNS lookup that ignores AbortSignal without starting HTTP', async () => {
  const controller = new AbortController(); let networkCalls = 0;
  const pending = fetchQualityOriginal(source, { signal: controller.signal, lookupImpl: () => new Promise(() => {}), fetchImpl: async () => { networkCalls++; throw Error('must not send'); } });
  controller.abort(Error('synthetic-source-cancelled'));
  await assert.rejects(within(pending), /synthetic-source-cancelled/);
  assert.equal(networkCalls, 0);
});

test('Original cancellation stops a stalled response stream and cancels its reader', async () => {
  const controller = new AbortController(); let reading, cancelled = false;
  const started = new Promise(resolve => { reading = resolve; });
  const response = new Response(new ReadableStream({ pull() { reading(); return new Promise(() => {}); }, cancel() { cancelled = true; } }, { highWaterMark: 0 }), { headers: { 'content-type': 'text/plain' } });
  const pending = fetchQualityOriginal(source, { signal: controller.signal, lookupImpl: publicLookup, fetchImpl: async () => response });
  await started; controller.abort(Error('synthetic-stream-cancelled'));
  await assert.rejects(within(pending), /synthetic-stream-cancelled/);
  assert.equal(cancelled, true);
});

for (const pinnedAddress of ['93.184.216.34', '2606:4700:4700::1111']) test(`Original HTTP connection pins ${pinnedAddress} while retaining Host and TLS identity`, async () => {
  const family = pinnedAddress.includes(':') ? 6 : 4;
  let requests = 0, lookups = 0;
  const result = await fetchQualityOriginal(source, {
    lookupImpl: async () => { lookups++; return [{ address: pinnedAddress, family }]; },
    requestImpl: (url, options, onResponse) => {
      requests++;
      assert.equal(url.hostname, 'source.example');
      assert.equal(options.servername, 'source.example');
      assert.equal(options.agent, false, 'do not reuse a socket outside this address validation');
      assert.equal(options.headers['accept-encoding'], 'identity');
      options.lookup('source.example', { all: true }, (error, addresses) => {
        assert.equal(error, null);
        assert.deepEqual(addresses, [{ address: pinnedAddress, family }]);
      });
      options.lookup('source.example', {}, (error, address, actualFamily) => {
        assert.equal(error, null); assert.equal(address, pinnedAddress); assert.equal(actualFamily, family);
      });
      const request = new EventEmitter(); request.end = () => queueMicrotask(() => {
        const response = new PassThrough(); response.statusCode = 200; response.headers = { 'content-type': 'text/plain' };
        onResponse(response); response.end(content);
      });
      return request;
    },
  });
  assert.equal(requests, 1); assert.equal(lookups, 1); assert.equal(result.text, content);
  assert.match(result.contentHash, /^[a-f\d]{64}$/);
});

test('Original connection refuses private IPv4/IPv6 DNS results before opening any socket', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'not-an-ip']) {
    let requests = 0;
    await assert.rejects(fetchQualityOriginal(source, { lookupImpl: async () => [{ address }], requestImpl: () => { requests++; throw Error('must not connect'); } }), /私人/);
    assert.equal(requests, 0, address);
  }
});

test('Original redirects revalidate each host and cannot reach a newly private address', async () => {
  let requests = 0;
  await assert.rejects(fetchQualityOriginal(source, {
    lookupImpl: async host => [{ address: host === 'source.example' ? '93.184.216.34' : '127.0.0.1', family: 4 }],
    fetchImpl: async () => { requests++; return new Response(null, { status: 302, headers: { location: 'https://rebound.example/internal' } }); },
  }), /私人/);
  assert.equal(requests, 1);
});
