import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as baseRegistry from '../server/providers.mjs';
import { providerStore } from '../server/provider-store.mjs';
const registry = { ...baseRegistry, providerStore };
import { cloudProviderStore, encryptProviderConfig, decryptProviderConfig } from '../server/cloud-providers.mjs';
import { fixture } from './cloud-fixture.mjs';

const defaults = ['gemini', 'groq', 'cloudflare', 'openrouter', 'groq20b', 'groqqwen', 'cloudflare70b', 'cloudflareqwen', 'cloudflaregemma', 'cloudflarecoder'];
const legacy = ['cohere', 'nvidia', 'cerebras', 'mistral', 'zai', 'huggingface', 'vercelgateway', 'ollamacloud', 'pollinations'];
const oldOrder = ['cohere', 'groq', 'cerebras', 'gemini', 'nvidia'];
const migrated = ['groq', 'gemini', ...defaults.filter(id => !['groq', 'gemini'].includes(id))];
const legacyKeys = Object.fromEntries(legacy.map(id => [id, `synthetic-retained-${id}`]));
function local() {
  const dir = mkdtempSync(join(tmpdir(), 'qingbao-default-ten-v13-'));
  return { path: join(dir, 'providers.json'), clean: () => rmSync(dir, { recursive: true, force: true }) };
}

test('default ten HTTPS model slots share four platforms; nine legacy specs remain private and never eligible', () => {
  assert.deepEqual(registry.DEFAULT_PROVIDER_IDS, defaults);
  assert.equal(Object.isFrozen(registry.DEFAULT_PROVIDER_IDS), true);
  assert.equal(Object.keys(registry.PROVIDERS).length, 19);
  assert.equal(new Set(defaults.map(registry.providerCredentialId)).size,4);
  const f = local();
  try {
    const store = registry.providerStore(f.path, {});
    store.update(legacyKeys, true, { enabled: Object.fromEntries(legacy.map(id => [id, true])) });
    assert.deepEqual(store.public().providers.map(p => p.id), defaults);
    for (const id of legacy) {
      assert.equal(registry.PROVIDERS[id].automatic, false);
      assert.equal(store.get(id), legacyKeys[id]);
      assert.equal(store.eligible(id), false);
    }
    for (const spec of store.public().providers) {
      assert.match(spec.endpoint, /^https:\/\//);
      assert.equal(spec.research, false);
      assert.ok(spec.freeLabel);
      assert.match(spec.source, /^https:\/\//);
    }
    assert.equal(JSON.stringify(store.public()).includes('synthetic-retained'), false);
  } finally { f.clean(); }
});

test('former qualification candidates remain recognized without joining the free model relay after opt-in', () => {
  const f = local();
  try {
    const env = { FREE_TIER_CONFIRMED: '1', AI_GATEWAY_API_KEY: 'synthetic-gateway', OLLAMA_API_KEY: 'synthetic-ollama', POLLINATIONS_API_KEY: 'synthetic-quest', VERCEL_OIDC_TOKEN: 'synthetic-oidc' };
    const store = registry.providerStore(f.path, env);
    for (const id of ['vercelgateway','ollamacloud','pollinations']) {
      const spec = registry.PROVIDERS[id];
      assert.equal(spec.defaultEnabled, false);
      assert.equal(store.public().providers.some(p => p.id === id), false);
      assert.equal(store.get(id), env[spec.env]);
      assert.equal(store.eligible(id), false);
      assert.match(spec.limit, /資格.*未驗證/);
    }
    assert.equal(registry.PROVIDERS.vercelgateway.env, 'AI_GATEWAY_API_KEY');
    assert.match(registry.PROVIDERS.vercelgateway.limit, /付款資料/);
    assert.match(registry.PROVIDERS.pollinations.limit, /Quest-only/);
    const oidcOnly = registry.providerStore(f.path, { FREE_TIER_CONFIRMED: '1', VERCEL_OIDC_TOKEN: 'synthetic-oidc', VERCELGATEWAY_ENABLED: '1' });
    assert.equal(oidcOnly.get('vercelgateway'), '');
    assert.equal(oidcOnly.eligible('vercelgateway'), false);
    store.update({}, true, { enabled: Object.fromEntries(['vercelgateway','ollamacloud','pollinations'].map(id => [id, true])) });
    for (const id of ['vercelgateway','ollamacloud','pollinations']) assert.equal(store.eligible(id), false);
  } finally { f.clean(); }
});

test('legacy order filters known excluded ids, appends new defaults, and still rejects unknown or duplicate ids', () => {
  assert.deepEqual(registry.normalizeProviderOrder(oldOrder), migrated);
  assert.deepEqual(registry.normalizeProviderOrder([]), defaults);
  assert.deepEqual(registry.normalizeProviderOrder(legacy), defaults);
  for (const order of [null, {}, 'groq', ['not-known'], ['cohere', 'cohere'], ['__proto__']]) assert.throws(() => registry.normalizeProviderOrder(order));
});

test('local legacy read preserves file bytes; omitted updates preserve raw order, flags and keys', () => {
  const f = local();
  try {
    const config = { freeTierConfirmed: true, ...legacyKeys, enabled: { ...Object.fromEntries(legacy.map(id=>[id,true])), groq: false }, accounts: {}, order: oldOrder };
    const bytes = JSON.stringify(config, null, 2);
    writeFileSync(f.path, bytes, { mode: 0o600 });
    const store = registry.providerStore(f.path, {});
    assert.deepEqual(store.orderedIds(), migrated);
    assert.equal(readFileSync(f.path, 'utf8'), bytes);
    store.update({ gemini: 'synthetic-new-key' }, true, { enabled: { mistral: false } });
    const saved = JSON.parse(readFileSync(f.path));
    assert.deepEqual(saved.order, oldOrder);
    for (const id of legacy) { assert.equal(saved[id], config[id]); assert.equal(saved.enabled[id], id==='mistral'?false:true); }
    const before = readFileSync(f.path);
    assert.throws(() => store.update({ gemini: 'synthetic-forbidden' }, true, { order: ['cohere', 'cohere'] }));
    assert.deepEqual(readFileSync(f.path), before);
    store.update({}, true, { order: ['cohere', 'pollinations'] });
    assert.deepEqual(store.orderedIds(), defaults);
    assert.equal(store.get('cohere'), legacyKeys.cohere);
  } finally { f.clean(); }
});

test('cloud legacy read preserves encrypted bytes and stale CAS updates preserve hidden data and raw order', async () => {
  const f = fixture();
  const config = { keys: legacyKeys, accounts: {}, enabled: Object.fromEntries(legacy.map(id => [id, true])), order: oldOrder, freeTierConfirmed: true, version: 3 };
  await f.store.mutate(data => { data.providers = encryptProviderConfig(config, f.store.owner, f.environment); });
  const before = (await f.store.read()).data.providers;
  const a = await cloudProviderStore(f.store, f.environment), b = await cloudProviderStore(f.store, f.environment);
  assert.deepEqual(a.public().order, migrated);
  assert.deepEqual((await f.store.read()).data.providers, before);
  await a.update({ gemini: 'synthetic-cas-key' }, true, { enabled: { mistral: false } });
  await b.update({}, true, { enabled: { groq: false } });
  const saved = decryptProviderConfig((await f.store.read()).data.providers, f.store.owner, f.environment);
  assert.deepEqual(saved.order, oldOrder);
  for (const id of legacy) { assert.equal(saved.keys[id], config.keys[id]); assert.equal(saved.enabled[id], id==='mistral'?false:true); assert.equal(b.eligible(id), false); }
  assert.equal(saved.keys.gemini, 'synthetic-cas-key');
  assert.equal(saved.enabled.mistral, false);
  assert.equal(saved.version, 5);
  assert.deepEqual(b.public().providers.map(p => p.id), migrated);
  assert.equal(JSON.stringify(b.public()).includes('synthetic-'), false);
  const encrypted = (await f.store.read()).data.providers;
  await assert.rejects(b.update({ gemini: 'synthetic-forbidden' }, true, { order: ['nvidia', 'nvidia'] }), e => e.status === 400);
  assert.deepEqual((await f.store.read()).data.providers, encrypted);
  await b.update({}, true, { order: ['nvidia', 'ollamacloud'] });
  assert.deepEqual(b.orderedIds(), defaults);
  assert.equal(b.get('nvidia'), legacyKeys.nvidia);
});

test('new cloud HTTP adapters send exact IDs and GPT-5 compatible fields, without fallback or reasoning disclosure', async () => {
  const expected = { vercelgateway: ['https://ai-gateway.vercel.sh/v1/chat/completions', 'openai/gpt-5-nano'], ollamacloud: ['https://ollama.com/v1/chat/completions', 'gemma4:31b'], pollinations: ['https://gen.pollinations.ai/v1/chat/completions', 'openai/gpt-5.4-nano'] };
  for (const [id, [url, model]] of Object.entries(expected)) {
    let captured, calls = 0;
    const result = await registry.generate(id, 'synthetic-mock-key', 'Return JSON', { maxOutputTokens: 512, fetchImpl: async (target, options) => {
      calls++; captured = { target, headers: options.headers, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"kind":"message"}', reasoning: 'synthetic-hidden-reasoning' } }] }) };
    } });
    assert.equal(calls, 1);
    assert.equal(captured.target, url);
    assert.equal(captured.headers.authorization, 'Bearer synthetic-mock-key');
    assert.equal(captured.body.model, model);
    assert.equal(captured.body.models, undefined);
    assert.equal(captured.body.provider, undefined);
    assert.equal(captured.body.tools, undefined);
    if (id !== 'ollamacloud') {
      assert.equal(captured.body.max_completion_tokens, 512);
      assert.equal(captured.body.max_tokens, undefined);
      assert.ok(captured.body.temperature === undefined || captured.body.temperature === 1);
      assert.equal(captured.body.reasoning_effort, 'low');
    }
    assert.deepEqual(captured.body.response_format, { type: 'json_object' });
    assert.equal(result.text, '{"kind":"message"}');
    assert.equal(JSON.stringify(result).includes('synthetic-hidden'), false);
  }
});

test('OpenRouter fixed free Nemotron requests JSON with required parameters and zero-price provider filters', async () => {
  let body;
  await registry.generate('openrouter', 'synthetic-free-key', 'Return JSON', { fetchImpl: async (_url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ choices: [{ message: { content: '{}' } }] }) };
  } });
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.equal(body.model, 'nvidia/nemotron-3-super-120b-a12b:free');
  assert.equal(body.models, undefined);
  assert.equal(body.provider.require_parameters, true);
  assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0 });
  assert.deepEqual(body.reasoning, { enabled: false });
});
