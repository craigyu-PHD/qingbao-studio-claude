import test from 'node:test';
import assert from 'node:assert/strict';
import { testProviderConnection } from '../server/provider-test.mjs';
import { providerTestStatus } from '../src/lib/provider-order.mjs';

const store = credentials => ({
  public: () => ({ configVersion: 3, freeTierConfirmed: true, providers: [{ id: 'claude', configured: true }] }),
  credentials: () => credentials,
});

test('測試連線使用並回報使用者選定的模型與強度，介面不會退回「尚未測試」', async () => {
  let seen;
  const { test: result } = await testProviderConnection(store({ key: 'k', model: 'claude-sonnet-5-5', effort: 'medium' }), 'claude', { generateImpl: async (id, key, prompt, options) => { seen = options; return { text: '{"ok":true}' }; } });
  assert.equal(seen.model, 'claude-sonnet-5-5');
  assert.equal(seen.effort, 'medium');
  assert.equal(result.status, 'available');
  assert.equal(result.model, 'claude-sonnet-5-5');
  assert.equal(providerTestStatus({ id: 'claude', model: 'claude-sonnet-5-5' }, result, { configVersion: 3 }).status, 'available');
});

test('沒有自訂模型時沿用預設模型，不多傳覆寫參數', async () => {
  let seen;
  const { test: result } = await testProviderConnection(store({ key: 'k' }), 'claude', { generateImpl: async (id, key, prompt, options) => { seen = options; return { text: '{"ok":true}' }; } });
  assert.equal('model' in seen, false);
  assert.equal(result.status, 'available');
});
