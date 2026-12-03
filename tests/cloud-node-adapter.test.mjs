import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeHandler, externalRequestURL } from '../api/index.mjs';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { fixture } from './cloud-fixture.mjs';

test('Node adapter keeps OAuth session and transient cookies as distinct response headers', async () => {
  let seen;
  const dispatch = async request => {
    seen = request;
    const response = new Response(null, { status: 303, headers: { location: '/' } });
    response.headers.append('set-cookie', '__Host-qingbao-session=synthetic; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200');
    response.headers.append('set-cookie', '__Host-qingbao-oauth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
    return response;
  };
  const values = {};
  const res = { setHeader: (name, value) => { values[name] = value; }, end: () => {} };
  await createNodeHandler(dispatch)({ method: 'GET', url: '/api/index?path=auth%2Fgoogle%2Fcallback&code=synthetic&state=synthetic', headers: { host: 'qingbao-writing-studio.vercel.app', 'x-forwarded-proto': 'https' } }, res);
  assert.equal(seen.url, 'https://qingbao-writing-studio.vercel.app/api/auth/google/callback?code=synthetic&state=synthetic');
  assert.equal(res.statusCode, 303);
  assert.equal(values['set-cookie'].length, 2);
  assert.match(values['set-cookie'][0], /Max-Age=43200/);
  assert.doesNotMatch(values['set-cookie'][0], /Max-Age=0/);
  assert.match(values['set-cookie'][1], /Max-Age=0/);
});

test('OAuth rewrite normalization retains canonical origin and never promotes arbitrary path hints', () => {
  const origin = 'https://qingbao-writing-studio.vercel.app';
  assert.equal(externalRequestURL('/api/index?path=auth/google/start&expectedIdentity=member%3A123', origin).pathname, '/api/auth/google/start');
  assert.equal(externalRequestURL('/api/index?path=tool', origin).pathname, '/api/index');
  assert.equal(externalRequestURL('/api/tool?path=auth/google/callback', origin).pathname, '/api/tool');
  assert.equal(externalRequestURL('/api/auth/google/callback?path=auth/google/callback', origin).searchParams.has('path'), false);
  assert.equal(externalRequestURL('/api/index?path=auth/google/callback', 'https://other.example').origin, 'https://other.example');
});

test('OAuth normalization handles matching original/rewrite paths without dropping code, state or recovery identity', () => {
  const origin = 'https://qingbao-writing-studio.vercel.app';
  for (const route of ['auth/google/start', 'auth/google/callback']) {
    for (const pathname of ['/api/index', '/api/index.mjs', '/api/' + route]) {
      const normalized = externalRequestURL(pathname + '?path=' + encodeURIComponent(route) + '&code=synthetic&state=synthetic&expectedIdentity=member%3A123', origin);
      assert.equal(normalized.pathname, '/api/' + route);
      assert.equal(normalized.searchParams.has('path'), false);
      assert.equal(normalized.searchParams.get('code'), 'synthetic');
      assert.equal(normalized.searchParams.get('state'), 'synthetic');
      assert.equal(normalized.searchParams.get('expectedIdentity'), 'member:123');
      assert.equal(normalized.origin, origin);
    }
  }
  const ordinary = externalRequestURL('/api/auth/google/callback?state=synthetic', origin);
  assert.equal(ordinary.pathname, '/api/auth/google/callback'); assert.equal(ordinary.searchParams.get('state'), 'synthetic');
});
test('OAuth normalization leaves mismatched, duplicate, unknown and absolute foreign-origin hints untouched', () => {
  const origin = 'https://qingbao-writing-studio.vercel.app';
  const malformed = [
    '/api/auth/google/start?path=auth/google/callback',
    '/api/auth/google/callback?path=auth/google/start',
    '/api/auth/google/callback?path=tool',
    '/api/tool?path=auth/google/callback',
    '/api/index?path=auth/google/callback&path=tool',
    '/api/auth/google/callback?path=auth/google/callback&path=auth/google/callback',
    '/api/index?path=auth/google/callback/',
    'https://other.example/api/auth/google/callback?path=auth/google/callback',
  ];
  for (const raw of malformed) assert.equal(externalRequestURL(raw, origin).href, new URL(raw, origin).href);
});
test('Node adapter reaches canonical Google failure callback for original URLs with Vercel hints, including cross-site navigation', async () => {
  const f = fixture(); Object.assign(f.environment, { QINGBAO_GOOGLE_CLIENT_ID: 'synthetic-client', QINGBAO_GOOGLE_CLIENT_SECRET: 'synthetic-client-secret', QINGBAO_GOOGLE_REDIRECT_URI: 'https://qingbao-writing-studio.vercel.app/api/auth/google/callback' });
  const adapter = createNodeHandler(createCloudHandler({ store: f.store, environment: f.environment }));
  for (const pathname of ['/api/index', '/api/index.mjs', '/api/auth/google/callback']) {
    for (const crossSite of [false, true]) {
      const values = {}; let responseBody;
      const res = { setHeader: (name, value) => { values[name] = value; }, end: value => { responseBody = value; } };
      await adapter({ method: 'GET', url: pathname + '?path=auth%2Fgoogle%2Fcallback&state=invalid&code=synthetic-invalid', headers: { host: 'qingbao-writing-studio.vercel.app', 'x-forwarded-proto': 'https', ...(crossSite ? { 'sec-fetch-site': 'cross-site' } : {}) } }, res);
      assert.equal(res.statusCode, 303); assert.equal(values.location, '/?authError=google');
      assert.equal(values['set-cookie'].length, 1); assert.match(values['set-cookie'][0], /^__Host-qingbao-oauth=;/);
      assert.equal(values['set-cookie'].some(value => value.startsWith('__Host-qingbao-session=')), false);
      assert.equal(responseBody.length, 0);
    }
  }
});
test('Node adapter does not grant the callback cross-site exception to arbitrary routes, mismatched hints or other hosts', async () => {
  const f = fixture(); Object.assign(f.environment, { QINGBAO_GOOGLE_CLIENT_ID: 'synthetic-client', QINGBAO_GOOGLE_CLIENT_SECRET: 'synthetic-client-secret', QINGBAO_GOOGLE_REDIRECT_URI: 'https://qingbao-writing-studio.vercel.app/api/auth/google/callback' });
  const adapter = createNodeHandler(createCloudHandler({ store: f.store, environment: f.environment }));
  const invalidRequests = [
    { pathname: '/api/tool?path=auth/google/callback', host: 'qingbao-writing-studio.vercel.app' },
    { pathname: '/api/auth/google/start?path=auth/google/callback', host: 'qingbao-writing-studio.vercel.app' },
    { pathname: '/api/auth/google/callback?path=auth/google/start', host: 'qingbao-writing-studio.vercel.app' },
    { pathname: '/api/auth/google/callback?path=auth/google/callback&path=tool', host: 'qingbao-writing-studio.vercel.app' },
    { pathname: '/api/auth/google/callback?path=auth/google/callback', host: 'other.example' },
    { pathname: '/api/index?path=auth/google/callback', host: 'other.example' },
  ];
  for (const invalid of invalidRequests) {
    const values = {}, res = { setHeader: (name, value) => { values[name] = value; }, end: () => {} };
    await adapter({ method: 'GET', url: invalid.pathname + '&state=invalid&code=synthetic-invalid', headers: { host: invalid.host, 'x-forwarded-proto': 'https', 'sec-fetch-site': 'cross-site' } }, res);
    assert.equal(res.statusCode, 403); assert.equal(values['set-cookie'], undefined); assert.equal(values.location, undefined);
  }
});
