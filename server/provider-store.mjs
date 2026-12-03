import { readFileSync, writeFileSync, mkdirSync, renameSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { PROVIDERS, DEFAULT_PROVIDER_IDS, providerCredentialId, normalizeCredentialUpdates, providerPublicSlot, normalizeProviderOrder } from "./providers.mjs";

export function providerStore(path, environment = process.env) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  try { chmodSync(path, 0o600); } catch (e) { if (e.code !== "ENOENT") throw e; }
  let disk = {};
  try { disk = JSON.parse(readFileSync(path, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const confirmed = () => disk.freeTierConfirmed ?? (environment.FREE_TIER_CONFIRMED === "1");
  const rawKey = id => { const owner = providerCredentialId(id); return owner ? disk[owner] || environment[PROVIDERS[owner].env] || "" : ""; };
  const key = id => confirmed() ? rawKey(id) : "";
  const account = id => { const owner = providerCredentialId(id); return disk.accounts?.[owner] || environment[PROVIDERS[owner]?.accountEnv] || ""; };
  const enabled = id => { const owner = providerCredentialId(id); return disk.enabled?.[id] ?? disk.enabled?.[owner] ?? (environment[`${id.toUpperCase()}_ENABLED`] === "1" ? true : environment[`${id.toUpperCase()}_ENABLED`] === "0" ? false : environment[`${owner?.toUpperCase()}_ENABLED`] === "1" ? true : environment[`${owner?.toUpperCase()}_ENABLED`] === "0" ? false : PROVIDERS[id]?.defaultEnabled ?? false); };
  const configured = id => !!rawKey(id) && (!PROVIDERS[id]?.requirements.accountId || /^[a-f\d]{32}$/i.test(account(id)));
  const eligible = (id, { search = false } = {}) => confirmed() === true && DEFAULT_PROVIDER_IDS.includes(id) && !search && configured(id) && enabled(id) && PROVIDERS[id].automatic !== false;
  return {
    version: disk.version || 0,
    get: id => key(id),
    credentials: id => ({ key: key(id), accountId: PROVIDERS[id]?.requirements.accountId ? account(id) : undefined }),
    eligible,
    orderedIds: () => normalizeProviderOrder(disk.order),
    public: () => ({ freeTierConfirmed: confirmed(), configVersion: disk.version || 0, order: normalizeProviderOrder(disk.order), providers: normalizeProviderOrder(disk.order).map(id => providerPublicSlot(id, { confirmed: confirmed(), configured: configured(id), enabled: enabled(id), eligible: eligible(id), accountConfigured: /^[a-f\d]{32}$/i.test(account(id)) })) }),
    update(input, freeTierConfirmed, options = {}) {
      if (!input || typeof input !== "object" || Array.isArray(input) || !options || typeof options !== "object" || Array.isArray(options)) throw Error("供應商設定格式錯誤。");
      if (Object.values(input).some(Boolean) && freeTierConfirmed !== true) throw Error("請先確認金鑰所屬專案使用免費方案；本機程式無法查詢帳單狀態。");
      const next = { ...disk, enabled: { ...disk.enabled }, accounts: { ...disk.accounts }, freeTierConfirmed: freeTierConfirmed === true, version: (disk.version || 0) + 1 };
      for (const [id, value] of Object.entries(normalizeCredentialUpdates(input))) {
        if (value) next[id] = value; else delete next[id];
      }
      for (const field of ["enabled", "accounts"]) {
        const values = options[field] ?? {};
        if (!values || typeof values !== "object" || Array.isArray(values)) throw Error("供應商選項格式錯誤。");
        for (const [id, value] of Object.entries(values)) {
          if (!Object.hasOwn(PROVIDERS, id)) throw Error("未知供應商。");
          if (field === "enabled") {
            if (typeof value !== "boolean") throw Error("啟用設定必須為布林值。");
            next.enabled[id] = value;
          } else {
            if (!PROVIDERS[id].requirements.accountId || typeof value !== "string" || (value && !/^[a-f\d]{32}$/i.test(value))) throw Error("帳號識別碼格式錯誤。");
            const owner = providerCredentialId(id);
            if (value) next.accounts[owner] = value; else delete next.accounts[owner];
          }
        }
      }
      if (options.order !== undefined) next.order = normalizeProviderOrder(options.order);
      const temp = path + ".tmp";
      writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flag: "w" });
      chmodSync(temp, 0o600);
      renameSync(temp, path);
      disk = next;
      this.version = next.version;
      return this.public();
    },
  };
}

