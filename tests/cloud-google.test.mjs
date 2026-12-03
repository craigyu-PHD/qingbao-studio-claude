import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { createHash } from 'node:crypto';
import { cloudAuth } from '../server/cloud-auth.mjs';
import { cloudGoogle } from '../server/cloud-google.mjs';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { fixture } from './cloud-fixture.mjs';
const CALLBACK = 'https://qingbao-writing-studio.vercel.app/api/auth/google/callback';
const keys = await generateKeyPair('RS256'), jwk = { ...await exportJWK(keys.publicKey), kid: 'synthetic-key', alg: 'RS256' }, keySet = createLocalJWKSet({ keys: [jwk] });
const wrongKeys = await generateKeyPair('RS256');
const PASSWORD = 'synthetic-password-123';
const request = (path, { cookie = '', method = 'GET', csrf = '', body, headers = {} } = {}) => new Request('https://qingbao-writing-studio.vercel.app' + path, { method, headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
function setup() {
  const f = fixture(); Object.assign(f.environment, { QINGBAO_GOOGLE_CLIENT_ID: 'synthetic-client', QINGBAO_GOOGLE_CLIENT_SECRET: 'synthetic-client-secret', QINGBAO_GOOGLE_REDIRECT_URI: CALLBACK });
  let at = Date.now(), token, exchanges = 0, submitted;
  const auth = cloudAuth(f.store, f.environment, { clock: () => at });
  const googleOptions = { clock: () => at, keySet, fetchImpl: async (url, options) => { assert.equal(url, 'https://oauth2.googleapis.com/token'); assert.equal(options.redirect, 'error'); exchanges++; submitted = new URLSearchParams(options.body); return new Response(JSON.stringify({ id_token: token, access_token: 'synthetic-never-persisted' }), { headers: { 'content-type': 'application/json' } }); } };
  const google = cloudGoogle(f.store, auth, f.environment, googleOptions);
  return { ...f, auth, google, googleOptions, get exchanges() { return exchanges; }, get submitted() { return submitted; }, get at() { return at; }, advance(ms) { at += ms; },
    async start(options = {}, req = request('/api/auth/google/start')) {
      const started = await google.start(req, options), url = new URL(started.url), tx = (await f.store.read()).data.oauthTransactions[auth.hmac('state:' + url.searchParams.get('state'))];
      return { started, url, tx, cookie: started.cookie.split(';')[0], callback: '/api/auth/google/callback?state=' + url.searchParams.get('state') + '&code=synthetic-code' };
    },
    async sign(flow, patch = {}, signingKey = keys.privateKey) {
      token = await new SignJWT({ iss: 'https://accounts.google.com', aud: 'synthetic-client', sub: 'synthetic-google-sub', name: 'Google 使用者', email: 'same-owner@example.com', email_verified: true, nonce: flow.tx.nonce, iat: Math.floor(at / 1000), exp: Math.floor(at / 1000) + 3600, ...patch }).setProtectedHeader({ alg: 'RS256', kid: 'synthetic-key' }).sign(signingKey); return token;
    },
  };
}
test('Google availability requires server-only credentials and exact canonical callback; unavailable cannot start', async () => {
  const f = fixture(), auth = cloudAuth(f.store, f.environment), google = cloudGoogle(f.store, auth, f.environment);
  assert.equal(google.available(), false); await assert.rejects(google.start(request('/api/auth/google/start')), e => e.status === 503);
  const t = setup(); assert.equal(t.google.available(), true); t.environment.QINGBAO_GOOGLE_REDIRECT_URI = 'https://evil.example/api/auth/google/callback'; assert.equal(t.google.available(), false);
});
test('Google flow uses authorization-code PKCE, exact scopes, Lax transaction and Strict account session; sub maps stable member', async () => {
  const t = setup(), flow = await t.start();
  assert.match(flow.started.cookie, /HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
  assert.equal(flow.url.origin, 'https://accounts.google.com'); assert.equal(flow.url.searchParams.get('redirect_uri'), CALLBACK); assert.equal(flow.url.searchParams.get('scope'), 'openid email profile'); assert.equal(flow.url.searchParams.get('prompt'), 'select_account'); assert.equal(flow.url.searchParams.has('access_type'), false); assert.equal(flow.url.searchParams.get('response_type'), 'code');
  assert.equal(flow.url.searchParams.get('code_challenge'), createHash('sha256').update(flow.tx.verifier).digest('base64url')); assert.equal(flow.url.searchParams.get('code_challenge_method'), 'S256');
  await t.sign(flow); const login = await t.google.callback(request(flow.callback, { cookie: flow.cookie }));
  assert.equal(login.user.role, 'member'); assert.equal(login.user.authMethod, 'google'); assert.match(login.cookie, /SameSite=Strict/); assert.notEqual(login.user.id, t.store.owner);
  assert.equal(t.submitted.get('code_verifier'), flow.tx.verifier); assert.equal(t.submitted.get('client_secret'), 'synthetic-client-secret'); assert.equal(t.submitted.get('grant_type'), 'authorization_code');
  const text = JSON.stringify((await t.store.read()).data); assert.equal(text.includes('synthetic-never-persisted'), false); assert.equal(text.includes('synthetic-client-secret'), false);
  const next = await t.start(); await t.sign(next, { iss: 'accounts.google.com', name: 'Changed name' }); const second = await t.google.callback(request(next.callback, { cookie: next.cookie })); assert.equal(second.user.id, login.user.id);
  await assert.rejects(t.google.callback(request(flow.callback, { cookie: flow.cookie })), e => e.status === 401); assert.equal(t.exchanges, 2);
  const cookie = second.cookie.split(';')[0]; await t.auth.logout(request('/api/session', { method: 'DELETE', cookie, csrf: second.csrfToken })); assert.equal(await t.auth.session(request('/api/session', { cookie })), null);
});
test('Google state, browser binding, expiry, provider denial and replay fail before token exchange', async () => {
  for (const kind of ['state', 'cookie', 'expired', 'denied']) {
    const t = setup(), flow = await t.start(); await t.sign(flow);
    let callback = flow.callback, cookie = flow.cookie;
    if (kind === 'state') callback = callback.replace(/state=[^&]+/, 'state=' + 'a'.repeat(43));
    if (kind === 'cookie') cookie = '__Host-qingbao-oauth=' + 'a'.repeat(43);
    if (kind === 'expired') t.advance(600001);
    if (kind === 'denied') callback += '&error=access_denied';
    await assert.rejects(t.google.callback(request(callback, { cookie })), e => e.status === 401); assert.equal(t.exchanges, 0);
    if (kind === 'denied') await assert.rejects(t.google.callback(request(flow.callback, { cookie: flow.cookie })), e => e.status === 401);
  }
});
test('Google validates issuer, audience, expiry, future-issued, nonce, azp, signature and required claims', async () => {
  for (const kind of ['issuer', 'audience', 'expired', 'future', 'nonce', 'azp', 'multi-audience', 'signature', 'missing-exp', 'missing-sub']) {
    const t = setup(), flow = await t.start(), patches = { issuer: { iss: 'https://evil.example' }, audience: { aud: 'wrong-client' }, expired: { exp: Math.floor(t.at / 1000) - 1 }, future: { iat: Math.floor(t.at / 1000) + 120 }, nonce: { nonce: 'wrong' }, azp: { azp: 'wrong-client' }, 'multi-audience': { aud: ['synthetic-client', 'second-client'] }, 'missing-exp': { exp: undefined }, 'missing-sub': { sub: undefined } };
    await t.sign(flow, patches[kind] || {}, kind === 'signature' ? wrongKeys.privateKey : keys.privateKey);
    await assert.rejects(t.google.callback(request(flow.callback, { cookie: flow.cookie })), e => e.status === 401, kind);
    assert.equal(Object.keys((await t.store.read()).data.accounts?.records || {}).length, 0);
    await assert.rejects(t.google.callback(request(flow.callback, { cookie: flow.cookie })), e => e.status === 401); assert.equal(t.exchanges, 1);
  }
});
test('Concurrent replay consumes one Google state and creates one server account', async () => {
  const t = setup(), flow = await t.start(); await t.sign(flow);
  const results = await Promise.allSettled([t.google.callback(request(flow.callback, { cookie: flow.cookie })), t.google.callback(request(flow.callback, { cookie: flow.cookie }))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); assert.equal(t.exchanges, 1); assert.equal(Object.keys((await t.store.read()).data.accounts.records).length, 1);
});
test('Google member and local username never merge by email or first-user position; only explicit owner session links original store', async () => {
  const t = setup(), member = await t.auth.register(request('/api/session'), 'same-owner', PASSWORD);
  await assert.rejects(t.google.start(request('/api/auth/google/start', { method: 'POST', cookie: member.cookie.split(';')[0], csrf: member.csrfToken }), { intent: 'link-owner' }), e => e.status === 403);
  const normal = await t.start(); await t.sign(normal); const googleMember = await t.google.callback(request(normal.callback, { cookie: normal.cookie })); assert.notEqual(member.user.id, googleMember.user.id); assert.equal(googleMember.user.role, 'member');
  const owner = await t.auth.login(request('/api/session'), t.environment.QINGBAO_ACCESS_CODE), ownerCookie = owner.cookie.split(';')[0];
  await assert.rejects(t.google.start(request('/api/auth/google/start', { method: 'POST', cookie: ownerCookie }), { intent: 'link-owner' }), e => e.status === 403);
  const link = await t.start({ intent: 'link-owner' }, request('/api/auth/google/start', { method: 'POST', cookie: ownerCookie, csrf: owner.csrfToken })); await t.sign(link);
  // Cross-site callback intentionally carries only Lax transient cookie, not Strict owner cookie.
  const bound = await t.google.callback(request(link.callback, { cookie: link.cookie, headers: { 'sec-fetch-site': 'cross-site' } })); assert.equal(bound.user.role, 'owner'); assert.equal(bound.user.id, t.store.owner); assert.equal(t.auth.storeFor(bound.value).pathname, t.store.pathname);
  const later = await t.start(); await t.sign(later); assert.equal((await t.google.callback(request(later.callback, { cookie: later.cookie }))).user.role, 'owner');
});
test('Owner logout revokes pending Google link; a setup owner password session can explicitly link Google', async () => {
  const t = setup(), owner = await t.auth.login(request('/api/session'), t.environment.QINGBAO_ACCESS_CODE), cookie = owner.cookie.split(';')[0];
  const link = await t.start({ intent: 'link-owner' }, request('/api/auth/google/start', { method: 'POST', cookie, csrf: owner.csrfToken })); await t.sign(link);
  await t.auth.setOwnerAccount(request('/api/auth/account', { method: 'POST', cookie, csrf: owner.csrfToken }), 'owner', PASSWORD);
  await t.auth.logout(request('/api/session', { method: 'DELETE', cookie, csrf: owner.csrfToken }));
  await assert.rejects(t.google.callback(request(link.callback, { cookie: link.cookie })), e => e.status === 401);
  const passwordOwner = await t.auth.passwordLogin(request('/api/session'), 'owner', PASSWORD);
  const allowed = await t.start({ intent: 'link-owner' }, request('/api/auth/google/start', { method: 'POST', cookie: passwordOwner.cookie.split(';')[0], csrf: passwordOwner.csrfToken })); await t.sign(allowed);
  assert.equal((await t.google.callback(request(allowed.callback, { cookie: allowed.cookie }))).user.id, t.store.owner);
});
test('Google callback-only cross-site exception is exact, successful redirect fixed, bad callback sanitized and recovery preserves cookie', async () => {
  const t = setup(), handle = createCloudHandler({ store: t.store, environment: t.environment, googleOptions: t.googleOptions });
  assert.equal((await handle(request('/api/auth/google/start', { headers: { 'sec-fetch-site': 'cross-site' } }))).status, 403);
  assert.equal((await handle(new Request('https://evil.example/api/auth/google/callback?state=' + 'a'.repeat(43), { headers: { 'sec-fetch-site': 'cross-site' } }))).status, 403);
  assert.equal((await handle(request('/api/x?path=auth/google/callback', { headers: { 'sec-fetch-site': 'cross-site' } }))).status, 403);
  const flow = await t.start(); await t.sign(flow); const response = await handle(request(flow.callback + '&returnTo=https://evil.example', { cookie: flow.cookie, headers: { 'sec-fetch-site': 'cross-site' } })); assert.equal(response.status, 303); assert.equal(response.headers.get('location'), '/'); assert.equal(response.headers.getSetCookie().length, 2); assert.match(response.headers.getSetCookie()[0], /__Host-qingbao-session=.*SameSite=Strict/);
  const malformed = await handle(request('/api/auth/google/callback?state=bad', { headers: { 'sec-fetch-site': 'cross-site' } })); assert.equal(malformed.status, 303); assert.equal(malformed.headers.get('location'), '/?authError=google'); assert.equal(malformed.headers.getSetCookie().some(c => c.startsWith('__Host-qingbao-session=')), false);
  const recovery = await t.start({ expectedIdentity: 'member:' + 'a'.repeat(32) }); await t.sign(recovery); const mismatch = await handle(request(recovery.callback, { cookie: recovery.cookie, headers: { 'sec-fetch-site': 'cross-site' } })); assert.equal(mismatch.status, 409); assert.equal(mismatch.headers.get('set-cookie'), null);
});
