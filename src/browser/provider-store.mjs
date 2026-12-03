// 瀏覽器版供應商設定：只支援 Claude 三個模型槽。
// 金鑰以 PIN 碼或「記住這台裝置」的不可匯出裝置金鑰加密後存 localStorage（只有密文）；解鎖後只在記憶體。
import { PROVIDERS, providerPublicSlot } from "../../server/providers.mjs";
import { sealKey, openKey, checkPin } from "./key-vault.mjs";
import { effortLevels } from "../../server/claude.mjs";
import { browserDeviceVault } from "./device-vault.mjs";

export const DEFAULT_EFFORT = { claude: "medium", claudesonnet: "medium", claudehaiku: "low" };
// 瀏覽器版預設：主力 Sonnet 5.5（較快、較省），備援 Opus 5.5。
export const DEFAULT_MODEL = { claude: "claude-sonnet-5-5", claudesonnet: "claude-opus-5-5", claudehaiku: "claude-haiku-5-5" };

const KEY = "qingbao-claude-providers-v1";
export const BROWSER_PROVIDER_IDS = Object.freeze(["claude", "claudesonnet", "claudehaiku"]);

function normalizeOrder(order) {
  if (order === undefined) return [...BROWSER_PROVIDER_IDS];
  if (!Array.isArray(order) || new Set(order).size !== order.length || order.some(id => !BROWSER_PROVIDER_IDS.includes(id))) throw Error("供應商順序格式錯誤。");
  return [...order, ...BROWSER_PROVIDER_IDS.filter(id => !order.includes(id))];
}

const GITHUB_TOKEN = /^(github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,})$/;
const GITHUB_REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
// 加密內容是 {claude, github} JSON；相容第一版只存 Claude 金鑰字串。
const parseSecrets = text => { try { const v = JSON.parse(text); if (v && typeof v === "object") return { claude: v.claude || "", github: v.github || "" }; } catch {} return { claude: text, github: "" }; };

export function browserProviderStore(storage = globalThis.localStorage, { vault = browserDeviceVault } = {}) {
  let disk = {};
  try { disk = JSON.parse(storage?.getItem(KEY) || "{}") || {}; } catch { disk = {}; }
  // 舊版明文金鑰一律移除，改由 PIN 加密重新設定。
  if (typeof disk.claude === "string") { delete disk.claude; storage?.setItem(KEY, JSON.stringify(disk)); }
  // 一次性遷移：使用者指定預設改用 Sonnet；把舊的主力 Opus 改成 Sonnet 5.5（強度中）。
  if (disk.defaultsV !== 2) {
    if (!disk.models?.claude || disk.models.claude === "claude-opus-5-5") { disk.models = { ...disk.models, claude: "claude-sonnet-5-5", claudesonnet: disk.models?.claudesonnet && disk.models.claudesonnet !== "claude-sonnet-5-5" ? disk.models.claudesonnet : "claude-opus-5-5" }; disk.effort = { ...disk.effort, claude: "medium" }; }
    disk.defaultsV = 2; try { storage?.setItem(KEY, JSON.stringify(disk)); } catch {}
  }
  let secrets = null, pinMemory = ""; // 只在記憶體
  const write = next => { storage?.setItem(KEY, JSON.stringify(next)); disk = next; store.version = next.version || 0; };
  const confirmed = () => disk.freeTierConfirmed === true;
  const sealed = () => !!(disk.sealedKey?.ct || disk.deviceSealed?.ct);
  const unlocked = () => secrets?.claude || "";
  const enabled = id => disk.enabled?.[id] ?? PROVIDERS[id]?.defaultEnabled ?? false;
  const configured = id => BROWSER_PROVIDER_IDS.includes(id) && sealed();
  const eligible = id => confirmed() && configured(id) && enabled(id) && !!unlocked();
  const key = () => confirmed() && sealed() ? unlocked() : "";
  const modelOf = id => disk.models?.[id] || DEFAULT_MODEL[id] || PROVIDERS[id]?.model;
  const effortOf = id => { const levels = effortLevels(modelOf(id)); const want = disk.effort?.[id] || DEFAULT_EFFORT[id]; return levels.includes(want) ? want : levels.includes("medium") ? "medium" : levels[0] || ""; };
  let autoTried;
  async function seal(next, values, pin, remember) {
    if (!pin && !remember) throw Error("請設定 PIN 碼，或勾選「記住這台裝置」。");
    const text = JSON.stringify(values);
    if (pin) { next.sealedKey = await sealKey(text, pin); }
    else if (next.sealedKey) delete next.sealedKey; // 無法用舊 PIN 重新加密，避免留下過期內容
    if (remember) next.deviceSealed = await vault.seal(text);
    else { delete next.deviceSealed; await vault.forget(); }
  }
  const store = {
    version: disk.version || 0,
    get: () => key(),
    credentials: id => ({ key: key(), model: modelOf(id), effort: effortOf(id) }),
    github: () => ({ token: secrets?.github || "", repo: disk.githubRepo || "" }),
    eligible,
    orderedIds: () => normalizeOrder(disk.order),
    public: () => ({ freeTierConfirmed: confirmed(), configVersion: disk.version || 0, order: normalizeOrder(disk.order), pinProtected: !!disk.sealedKey?.ct, keySealed: sealed(), locked: sealed() && !unlocked(),
      remembered: !!disk.deviceSealed?.ct, needsPin: sealed() && !disk.sealedKey?.ct, github: { repo: disk.githubRepo || "", configured: !!disk.githubSet && sealed(), ready: !!(secrets?.github && disk.githubRepo) },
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
      const gh = options.github;
      if (gh !== undefined) {
        if (typeof gh.repo === "string" && gh.repo.trim() && !GITHUB_REPO.test(gh.repo.trim())) throw Error("GitHub 儲存庫格式應為「帳號/名稱」。");
        if (typeof gh.token === "string" && gh.token.trim() && !GITHUB_TOKEN.test(gh.token.trim())) throw Error("這看起來不是 GitHub 權杖（應以 github_pat_ 開頭）。");
        if (gh.token !== undefined && sealed() && !unlocked() && newKey === undefined) throw Error("請先解鎖金鑰，再設定 GitHub 存檔。");
        if (typeof gh.repo === "string") next.githubRepo = gh.repo.trim();
      }
      const remember = typeof options.remember === "boolean" ? options.remember : !!disk.deviceSealed?.ct;
      const touchSecrets = newKey !== undefined || gh?.token !== undefined || typeof options.remember === "boolean" || !!options.pin;
      let values = secrets;
      if (touchSecrets) {
        values = { claude: newKey !== undefined ? newKey : unlocked(), github: gh?.token !== undefined ? gh.token.trim() : secrets?.github || "" };
        if (!values.claude) { delete next.sealedKey; delete next.deviceSealed; delete next.githubSet; await vault.forget(); values = null; }
        else {
          const pin = options.pin || pinMemory;
          if (options.pin) checkPin(options.pin);
          await seal(next, values, pin, remember);
          next.githubSet = !!values.github;
          if (pin) pinMemory = pin;
        }
      }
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
      if (touchSecrets) secrets = values;
      return store.public();
    },
    async unlock(pin, { remember = false } = {}) {
      if (typeof pin !== "string" || !pin) throw Error("請輸入 PIN 碼。");
      const values = parseSecrets(await openKey(disk.sealedKey, pin));
      secrets = values; pinMemory = pin;
      if (remember) { const next = { ...disk, deviceSealed: await vault.seal(JSON.stringify(values)) }; write(next); }
      return store.public();
    },
    /** 進站一律要 PIN：已有 PIN 時移除舊版「記住裝置」密文；只有裝置密文（舊版）時先解開，再要求補設 PIN。 */
    autoUnlock() {
      if (!autoTried) autoTried = (async () => {
        if (!disk.deviceSealed?.ct) return;
        if (disk.sealedKey?.ct) { const next = { ...disk }; delete next.deviceSealed; write(next); await vault.forget(); return; }
        if (unlocked()) return;
        try { secrets = parseSecrets(await vault.open(disk.deviceSealed)); }
        catch { const next = { ...disk }; delete next.deviceSealed; write(next); }
      })();
      return autoTried;
    },
    async forgetDevice() {
      const next = { ...disk }; delete next.deviceSealed; await vault.forget();
      if (!next.sealedKey?.ct) { delete next.githubSet; secrets = null; }
      write(next);
      return store.public();
    },
    lock() { secrets = null; pinMemory = ""; return store.public(); },
  };
  return store;
}
