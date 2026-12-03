import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const bridgeSource = await readFile(new URL('../src/lib/host-bridge.mjs', import.meta.url), 'utf8');
function bridge({ cloud = true, fetch }) {
  const events = [];
  const context = vm.createContext({
    fetch, Event, console,
    window: { dispatchEvent(event) { events.push(event.type); } },
  });
  vm.runInContext(bridgeSource.replace('import.meta.env?.VITE_QINGBAO_CLOUD === "1"', String(cloud)).replaceAll('export ', ''), context);
  return { run: code => vm.runInContext(code, context), events };
}
function response(status, body) { return { status, ok: status >= 200 && status < 300, json: async () => body }; }
test('cloud expires session without retrying mutations and reauthentication resets CSRF', async () => {
  let expired = true, healthCalls = 0, mutations = 0;
  const h = bridge({ fetch: async (path, options) => {
    assert.equal(options.credentials, 'same-origin');
    if (path === '/api/health') return response(200, { ok: true, csrfToken: `csrf-${++healthCalls}` });
    mutations++;
    if (expired) return response(401, { error: '登入失效' });
    assert.equal(options.headers['x-csrf-token'], 'csrf-2');
    return response(200, { providers: [] });
  } });
  await assert.rejects(h.run('saveProviders({})'), error => error.code === 'CLOUD_SESSION_EXPIRED' && /稿件.*保留/.test(error.message));
  assert.equal(mutations, 1);
  assert.deepEqual(h.events, ['qingbao-session-expired']);
  expired = false;
  h.run('resetHostSession()');
  await h.run('saveProviders({})');
  assert.equal(healthCalls, 2);
});
test('cloud network failure uses cloud wording and prevents filesystem export requests', async () => {
  let requests = 0;
  const h = bridge({ fetch: async () => { requests++; throw new TypeError('offline'); } });
  await assert.rejects(h.run('getProviders()'), error => error.code === 'CLOUD_UNCONFIRMED' && !error.message.includes('本機'));
  assert.throws(() => h.run('saveLocalExport({directory:"/tmp"})'), /瀏覽器匯出/);
  assert.equal(requests, 1);
});
test('local mode retains local exports and error semantics', async () => {
  const requests = [];
  const h = bridge({ cloud: false, fetch: async (path, options) => {
    requests.push([path, options]);
    return response(200, path === '/api/health' ? { ok: true, csrfToken: 'local-csrf' } : { path: '/tmp/review.docx' });
  } });
  await h.run('saveLocalExport({directory:"/tmp"})');
  assert.equal(requests[1][0], '/api/exports');
  assert.equal(JSON.parse(requests[1][1].body).directory, '/tmp');
});
