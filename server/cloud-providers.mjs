import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PROVIDERS, DEFAULT_PROVIDER_IDS, normalizeProviderOrder, providerCredentialId, normalizeCredentialUpdates, providerPublicSlot } from './providers.mjs';
import { WorkspaceError } from './workspace.mjs';

function encryptionKey(env) {
  const key = Buffer.from(env.QINGBAO_PROVIDER_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) throw new WorkspaceError('雲端金鑰加密尚未完成設定。', 503);
  return key;
}
const aad = owner => Buffer.from(`qingbao-provider-v1:${owner}`);
export function encryptProviderConfig(value, owner, env) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(env), iv);
  cipher.setAAD(aad(owner));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}
export function decryptProviderConfig(value, owner, env) {
  if (!value) return { keys: {}, accounts: {}, enabled: {}, version: 0 };
  if (value.v !== 1) throw new WorkspaceError('雲端金鑰格式不支援，未覆寫。', 503);
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(env), Buffer.from(value.iv, 'base64'));
    decipher.setAAD(aad(owner)); decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8'));
  } catch { throw new WorkspaceError('雲端金鑰無法解密，請核對設定；未覆寫。', 503); }
}
export async function cloudProviderStore(store, env = process.env) {
  let disk = decryptProviderConfig((await store.read()).data.providers, store.owner, env);
  const seed = store.isRestricted ? {} : env;
  const confirmed = () => disk.freeTierConfirmed ?? (seed.FREE_TIER_CONFIRMED === '1');
  const rawKey = id => { const owner = providerCredentialId(id); return owner ? Object.hasOwn(disk.keys, owner) ? disk.keys[owner] : seed[PROVIDERS[owner].env] || '' : ''; };
  const key = id => confirmed() ? rawKey(id) : '';
  const account = id => { const owner = providerCredentialId(id); return disk.accounts[owner] ?? seed[PROVIDERS[owner]?.accountEnv] ?? ''; };
  const enabled = id => { const owner = providerCredentialId(id); return disk.enabled[id] ?? disk.enabled[owner] ?? (seed[`${id.toUpperCase()}_ENABLED`] === '1' ? true : seed[`${id.toUpperCase()}_ENABLED`] === '0' ? false : seed[`${owner?.toUpperCase()}_ENABLED`] === '1' ? true : seed[`${owner?.toUpperCase()}_ENABLED`] === '0' ? false : PROVIDERS[id]?.defaultEnabled ?? false); };
  const configured = id => !!rawKey(id) && (!PROVIDERS[id]?.requirements.accountId || /^[a-f\d]{32}$/i.test(account(id)));
  const eligible = (id, { search = false } = {}) => confirmed() === true && DEFAULT_PROVIDER_IDS.includes(id) && !search && configured(id) && enabled(id) && PROVIDERS[id].automatic !== false;
  const api = {
    get version() { return disk.version || 0; },
    get: id => key(id),
    credentials: id => ({ key: key(id), accountId: PROVIDERS[id]?.requirements.accountId ? account(id) : undefined }),
    eligible,
    orderedIds: () => normalizeProviderOrder(disk.order),
    public: () => ({ freeTierConfirmed: confirmed(), configVersion: disk.version || 0, order: normalizeProviderOrder(disk.order), providers: normalizeProviderOrder(disk.order).map(id => providerPublicSlot(id, { confirmed: confirmed(), configured: configured(id), enabled: enabled(id), eligible: eligible(id), accountConfigured: /^[a-f\d]{32}$/i.test(account(id)) })) }),
    async update(input, freeTierConfirmed, options = {}) {
      if (store.isRestricted) throw new WorkspaceError('訪客使用網站共享免費額度，API 設定僅供擁有者修改。', 403);
      if (!input || typeof input !== 'object' || Array.isArray(input) || !options || typeof options !== 'object' || Array.isArray(options)) throw new WorkspaceError('供應商設定格式錯誤。', 400);
      if (Object.values(input).some(Boolean) && freeTierConfirmed !== true) throw new WorkspaceError('請先確認金鑰所屬專案使用免費方案；系統無法查詢帳單狀態。', 400);
      let credentialUpdates;
      try { credentialUpdates = normalizeCredentialUpdates(input); } catch (error) { throw new WorkspaceError(error.message, 400); }
      for (const field of ['enabled', 'accounts']) {
        const values = options[field] ?? {};
        if (!values || typeof values !== 'object' || Array.isArray(values)) throw new WorkspaceError('供應商選項格式錯誤。', 400);
        for (const [id, value] of Object.entries(values)) {
          if (!Object.hasOwn(PROVIDERS, id)) throw new WorkspaceError('未知供應商。', 400);
          if (field === 'enabled' ? typeof value !== 'boolean' : !PROVIDERS[id].requirements.accountId || typeof value !== 'string' || value && !/^[a-f\d]{32}$/i.test(value)) throw new WorkspaceError('供應商選項格式錯誤。', 400);
        }
      }
      let order;
      if (options.order !== undefined) {
        try { order = normalizeProviderOrder(options.order); }
        catch (error) { throw new WorkspaceError(error.message, 400); }
      }
      disk = await store.mutate(data => {
        const next = decryptProviderConfig(data.providers, store.owner, env);
        next.freeTierConfirmed = freeTierConfirmed === true;
        for (const [id, value] of Object.entries(credentialUpdates)) next.keys[id] = value;
        Object.assign(next.enabled, options.enabled || {});
        for (const [id, value] of Object.entries(options.accounts || {})) next.accounts[providerCredentialId(id)] = value;
        if (order !== undefined) next.order = order;
        next.version = (next.version || 0) + 1;
        data.providers = encryptProviderConfig(next, store.owner, env);
        return next;
      });
      return api.public();
    },
  };
  return api;
}
