// 瀏覽器版供應商設定：只支援 Claude 三個模型槽，金鑰只存在本機瀏覽器 localStorage。
import { PROVIDERS, providerPublicSlot, providerCredentialId } from "../../server/providers.mjs";

const KEY = "qingbao-claude-providers-v1";
export const BROWSER_PROVIDER_IDS = Object.freeze(["claude", "claudesonnet", "claudehaiku"]);

function normalizeOrder(order) {
  if (order === undefined) return [...BROWSER_PROVIDER_IDS];
  if (!Array.isArray(order) || new Set(order).size !== order.length || order.some(id => !BROWSER_PROVIDER_IDS.includes(id))) throw Error("供應商順序格式錯誤。");
  return [...order, ...BROWSER_PROVIDER_IDS.filter(id => !order.includes(id))];
}

export function browserProviderStore(storage = globalThis.localStorage) {
  let disk = {};
  try { disk = JSON.parse(storage?.getItem(KEY) || "{}") || {}; } catch { disk = {}; }
  const confirmed = () => disk.freeTierConfirmed === true;
  const rawKey = id => disk[providerCredentialId(id)] || "";
  const enabled = id => disk.enabled?.[id] ?? PROVIDERS[id]?.defaultEnabled ?? false;
  const configured = id => BROWSER_PROVIDER_IDS.includes(id) && !!rawKey(id);
  const eligible = id => confirmed() && configured(id) && enabled(id);
  const store = {
    version: disk.version || 0,
    get: id => confirmed() ? rawKey(id) : "",
    credentials: id => ({ key: confirmed() ? rawKey(id) : "" }),
    eligible,
    orderedIds: () => normalizeOrder(disk.order),
    public: () => ({ freeTierConfirmed: confirmed(), configVersion: disk.version || 0, order: normalizeOrder(disk.order), providers: normalizeOrder(disk.order).map(id => providerPublicSlot(id, { confirmed: confirmed(), configured: configured(id), enabled: enabled(id), eligible: eligible(id), accountConfigured: undefined })) }),
    update(input, freeTierConfirmed, options = {}) {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("供應商設定格式錯誤。");
      if (Object.values(input).some(Boolean) && freeTierConfirmed !== true) throw Error("請先勾選確認：金鑰會存在此瀏覽器，並依你的 Anthropic 帳號用量計費。");
      const next = { ...disk, enabled: { ...disk.enabled }, freeTierConfirmed: freeTierConfirmed === true, version: (disk.version || 0) + 1 };
      for (const [id, value] of Object.entries(input)) {
        if (!BROWSER_PROVIDER_IDS.includes(id) || typeof value !== "string" || value.length > 500 || /[\r\n]/.test(value)) throw Error("金鑰格式錯誤。");
        const trimmed = value.trim();
        if (trimmed && !/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(trimmed)) throw Error("這看起來不是 Anthropic API 金鑰（應以 sk-ant- 開頭）。");
        if (trimmed) next.claude = trimmed; else delete next.claude;
      }
      for (const [id, value] of Object.entries(options.enabled || {})) {
        if (!BROWSER_PROVIDER_IDS.includes(id) || typeof value !== "boolean") throw Error("啟用設定格式錯誤。");
        next.enabled[id] = value;
      }
      if (options.order !== undefined) next.order = normalizeOrder(options.order);
      storage?.setItem(KEY, JSON.stringify(next));
      disk = next; store.version = next.version;
      return store.public();
    },
  };
  return store;
}
