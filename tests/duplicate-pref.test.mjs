import test from 'node:test';
import assert from 'node:assert/strict';

test('查重開關：預設開啟、關閉後記住、重新開啟會移除設定', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  try {
    const { duplicateCheckEnabled, setDuplicateCheck, DUPLICATE_CHECK_KEY } = await import('../src/browser/duplicate-pref.mjs');
    assert.equal(duplicateCheckEnabled(), true);
    setDuplicateCheck(false);
    assert.equal(store.get(DUPLICATE_CHECK_KEY), 'off'); assert.equal(duplicateCheckEnabled(), false);
    setDuplicateCheck(true);
    assert.equal(store.has(DUPLICATE_CHECK_KEY), false); assert.equal(duplicateCheckEnabled(), true);
  } finally { delete globalThis.localStorage; }
});
