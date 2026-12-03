// Draft-only operations. Server runtime receives this order only after an explicit save.
export function normalizeProviderOrder(order, providers) {
  const ids = providers.map(provider => provider.id), known = new Set(ids);
  return [...new Set([...(Array.isArray(order) ? order : []), ...ids])].filter(id => known.has(id));
}
export function reorderProvider(order, id, direction) {
  const next = [...order], index = next.indexOf(id), target = index + direction;
  if (index < 0 || ![-1,1].includes(direction) || target < 0 || target >= next.length) return next;
  [next[index],next[target]] = [next[target],next[index]];
  return next;
}
export function providerDraftStatus(provider, enabled = {}, removed = {}) {
  if (provider.automatic === false) return '僅手動 · 不參與接力';
  const active = enabled[provider.id] ?? provider.enabled;
  const configured = provider.configured && !removed[provider.credentialId || provider.id];
  if (!active) return configured ? '已停用 · 已配置' : '已停用 · 尚未配置';
  return configured ? '已啟用 · 已配置' : '已啟用 · 尚未配置';
}
export function providerTestStatus(provider, result, { changed = false, configVersion } = {}) {
  const test = result?.test || result;
  if (changed || !test || test.id && test.id !== provider.id || test.model && test.model !== provider.model || configVersion !== undefined && test.configVersion !== null && test.configVersion !== undefined && test.configVersion !== configVersion) return { status: 'not-tested' };
  if (test.status === 'available' && (test.calls !== 1 || !test.checkedAt || !Number.isFinite(Date.parse(test.checkedAt)))) return { status: 'not-tested' };
  return test;
}
export function providerSaveDraft({keys={},accounts={},enabled={},order=[],removed={}}) {
  const nonblank = values => Object.fromEntries(Object.entries(values).filter(([,value]) => typeof value === 'string' && value.trim()).map(([id,value]) => [id,value.trim()]));
  const updatedKeys = nonblank(keys);
  for (const [id,remove] of Object.entries(removed)) if (remove && !updatedKeys[id]) updatedKeys[id] = '';
  return {keys:updatedKeys,options:{accounts:nonblank(accounts),enabled:{...enabled},order:[...order]}};
}
