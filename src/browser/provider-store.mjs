// 瀏覽器版供應商設定：只支援 Claude 三個模型槽。
// 金鑰以 PIN 碼加密後存 localStorage（只有密文）；解鎖後的金鑰只在記憶體。
import { PROVIDERS, providerPublicSlot } from "../../server/providers.mjs";
import { sealKey, openKey, checkPin } from "./key-vault.mjs";
import { effortLevels } from "../../server/claude.mjs";

export const DEFAULT_EFFORT = { claude: "high", claudesonnet: "medium", claudehaiku: "low" };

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
  // 舊版明文金鑰一律移除，改由 PIN 加密重新設定。
  if (typeof disk.claude === "string") { delete disk.claude; storage?.setItem(KEY, JSON.stringify(disk)); }
  let unlocked = ""; // 只在記憶體
  const write = next => { storage?.setItem(KEY, JSON.stringify(next)); disk = next; store.version = next.version || 0; };
  const confirmed = () => disk.freeTierConfirmed === true;
  const sealed = () => !!disk.sealedKey?.ct;
  const enabled = id => disk.enabled?.[id] ?? PROVIDERS[id]?.defaultEnabled ?? false;
  const configured = id => BROWSER_PROVIDER_IDS.includes(id) && sealed();
  const eligible = id => confirmed() && configured(id) && enabled(id) && !!unlocked;
  const key = () => confirmed() && sealed() ? unlocked : "";
  const modelOf = id => disk.models?.[id] || PROVIDERS[id]?.model;
  const effortOf = id => { const levels = effortLevels(modelOf(id)); const want = disk.effort?.[id] || DEFAULT_EFFORT[id]; return levels.includes(want) ? want : levels.includes("medium") ? "medium" : levels[0] || ""; };
  const store = {
    version: disk.version || 0,
    get: () => key(),
    credentials: id => ({ key: key(), model: modelOf(id), effort: effortOf(id) }),
    eligible,
    orderedIds: () => normalizeOrder(disk.order),
    public: () => ({ freeTierConfirmed: confirmed(), configVersion: disk.version || 0, order: normalizeOrder(disk.order), pinProtected: true, keySealed: sealed(), locked: sealed() && !unlocked,
      providers: normalizeOrder(disk.order).map(id => ({ ...providerPublicSlot(id, { confirmed: confirmed(), configured: configured(id), enabled: enabled(id), eligible: eligible(id), accountConfigured: undefined }), model: modelOf(id), effort: effortOf(id), efforts: effortLevels(modelOf(id)) })) }),
    async update(input, freeTierConfirmed, options = {}) {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("供應商設定格式錯誤。");
      if (Object.values(input).some(Boolean) && freeTierConfirmed !== true) throw Error("請先勾選確認：金鑰會加密存在此瀏覽器，並依你的 Anthropic 帳號用量計費。");
      const next = { ...disk, enabled: { ...disk.enabled }, freeTierConfirmed: freeTierConfirmed === true, version: (disk.version || 0) + 1 };
      let newKey;
      for (const [id, value] of Object.entries(input)) {
        if (!BROWSER_PROVIDER_IDS.includes(id) || typeof value !== "string" || value.length > 500 || /[\r\n]/.test(value)) throw Error("金鑰格式錯誤。");
        const trimmed = value.trim();
        if (trimmed && !/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(trimmed)) throw Error("這看起來不是 Anthropic API 金鑰（應以 sk-ant- 開頭）。");
        if (newKey !== undefined && newKey !== trimmed) throw Error("三個模型共用同一把金鑰，輸入值不一致。");
        newKey = trimmed;
      }
      if (newKey) {
        checkPin(options.pin);
        next.sealedKey = await sealKey(newKey, options.pin);
      } else if (newKey === "") delete next.sealedKey;
      for (const [id, value] of Object.entries(options.enabled || {})) {
        if (!BROWSER_PROVIDER_IDS.includes(id) || typeof value !== "boolean") throw Error("啟用設定格式錯誤。");
        next.enabled[id] = value;
      }
      if (options.order !== undefined) next.order = normalizeOrder(options.order);
      for (const [id, value] of Object.entries(options.models || {})) {
        if (!BROWSER_PROVIDER_IDS.includes(id) || typeof value !== "string" || !/^claude-[a-z0-9.-]{2,60}$/.test(value)) throw Error("模型代號格式錯誤。");
        next.models = { ...next.models, [id]: value };
      }
      for (const [id, value] of Object.entries(options.effort || {})) {
        if (!BROWSER_PROVIDER_IDS.includes(id) || !["low", "medium", "high", "xhigh", "max"].includes(value)) throw Error("強度設定格式錯誤。");
        next.effort = { ...next.effort, [id]: value };
      }
      write(next);
      if (newKey !== undefined) unlocked = newKey;
      return store.public();
    },
    async unlock(pin) {
      if (typeof pin !== "string" || !pin) throw Error("請輸入 PIN 碼。");
      unlocked = await openKey(disk.sealedKey, pin);
      return store.public();
    },
    lock() { unlocked = ""; return store.public(); },
  };
  return store;
}
