import { CLAUDE_MODELS, claudeGenerate, ClaudeCallError, stripCacheMark } from "./claude.mjs";

const slot = (name, model, endpoint, env, signupUrl, freeKind = "free", extra = {}) => Object.freeze({ name, model, endpoint, env, signupUrl, freeKind, freeLabel: "免費額度（依帳號資格）", source: signupUrl, defaultEnabled: freeKind === "free", research: false, requirements: { key: true, accountId: false }, limit: "額度與可用模型依供應商帳號實際狀態為準。", ...extra });
// The public relay has ten model slots sharing four cloud accounts. Legacy specs remain recognized so
// existing private credentials and flags can be retained without migration writes.
export const DEFAULT_PROVIDER_IDS = Object.freeze(["gemini", "groq", "cloudflare", "openrouter", "groq20b", "groqqwen", "cloudflare70b", "cloudflareqwen", "cloudflaregemma", "cloudflarecoder"]);
const BASE_PROVIDERS = Object.freeze({
  gemini: slot("Google Gemini", "gemini-3.5-flash-lite", "https://generativelanguage.googleapis.com/v1beta", "GEMINI_API_KEY", "https://aistudio.google.com/api-keys", "free", { maxTokens: 16384, source: "https://ai.google.dev/gemini-api/docs/pricing" }),
  groq: slot("Groq", "openai/gpt-oss-120b", "https://api.groq.com/openai/v1", "GROQ_API_KEY", "https://console.groq.com/keys", "free", { tokenField: "max_completion_tokens", jsonMode: true, reasoningEffort: "low", source: "https://console.groq.com/docs/rate-limits" }),
  mistral: slot("Mistral", "mistral-small-latest", "https://api.mistral.ai/v1", "MISTRAL_API_KEY", "https://console.mistral.ai/", "free", { automatic: false, defaultEnabled: false, jsonMode: true, freeLabel: "保留既有帳號，不列本次模型接力", source: "https://docs.mistral.ai/admin/billing-usage/usage-limits" }),
  cloudflare: slot("Cloudflare Workers AI", "@cf/meta/llama-3.1-8b-instruct-fp8", "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1", "CLOUDFLARE_API_KEY", "https://dash.cloudflare.com/", "free", { accountEnv: "CLOUDFLARE_ACCOUNT_ID", requirements: { key: true, accountId: true }, maxTokens: 4096, jsonMode: true, source: "https://developers.cloudflare.com/workers-ai/platform/pricing/" }),
  zai: slot("Z.ai", "glm-4.7-flash", "https://api.z.ai/api/paas/v4", "ZAI_API_KEY", "https://z.ai/manage-apikey/apikey-list", "free", { automatic: false, defaultEnabled: false, jsonMode: true, thinkingType: "disabled", freeLabel: "保留既有帳號，不列本次模型接力", source: "https://docs.z.ai/guides/overview/pricing" }),
  openrouter: slot("OpenRouter Nemotron 120B", "nvidia/nemotron-3-super-120b-a12b:free", "https://openrouter.ai/api/v1", "OPENROUTER_API_KEY", "https://openrouter.ai/settings/keys", "free", { jsonMode: true, reasoningEnabled: false, freeLabel: "固定免費 Nemotron 120B（依平台額度）", source: "https://openrouter.ai/nvidia/nemotron-3-super-120b-a12b:free", limit: "固定使用 Nemotron 120B 免費模型，限制 prompt／completion 零費用並要求參數支援；可用性與速率依平台即時狀態。" }),
  huggingface: slot("Hugging Face", "openai/gpt-oss-120b:novita", "https://router.huggingface.co/v1", "HUGGINGFACE_API_KEY", "https://huggingface.co/settings/tokens", "paid-credit", { automatic: false, defaultEnabled: false, freeLabel: "一般免費帳號無月推論額度", jsonMode: true, reasoningEffort: "low", source: "https://huggingface.co/docs/inference-providers/pricing", limit: "保留既有設定；官方一般免費帳號無月推論 credits，需購買 credits 或訂閱，不加入免費自動接力。" }),
  vercelgateway: slot("Vercel AI Gateway", "openai/gpt-5-nano", "https://ai-gateway.vercel.sh/v1", "AI_GATEWAY_API_KEY", "https://vercel.com/ai-gateway", "monthly-credit", { automatic: false, defaultEnabled: false, freeLabel: "保留既有設定，不列本次模型接力", source: "https://vercel.com/docs/ai-gateway/getting-started", jsonMode: true, tokenField: "max_completion_tokens", temperature: null, reasoningEffort: "low", limit: "每月 $5 免費額度，需既有付款資料驗證；購買 credits 後不再每月免費，保持 auto top-up 關閉；帳號與免費模型資格尚未驗證。僅使用既有 AI Gateway API key。" }),
  ollamacloud: slot("Ollama Cloud", "gemma4:31b", "https://ollama.com/v1", "OLLAMA_API_KEY", "https://ollama.com/settings/keys", "starter", { automatic: false, defaultEnabled: false, freeLabel: "保留既有設定，不列本次模型接力", source: "https://ollama.com/pricing", jsonMode: true, limit: "直接使用 HTTPS 雲端 API；不需安裝本機模型。免費方案僅含 starter 模型月額度；帳號與 gemma4:31b 免費資格尚未驗證，不新增付費 credits。" }),
  pollinations: slot("Pollinations", "openai/gpt-5.4-nano", "https://gen.pollinations.ai/v1", "POLLINATIONS_API_KEY", "https://enter.pollinations.ai/", "quest", { automatic: false, defaultEnabled: false, freeLabel: "保留既有設定，不列本次模型接力", source: "https://github.com/pollinations/pollinations/blob/main/enter.pollinations.ai/POLLEN_FAQ.md", jsonMode: true, tokenField: "max_completion_tokens", temperature: null, reasoningEffort: "low", limit: "須使用既有 Quest-only secret API key 與足額免費 Quest Pollen；帳號與免費資格尚未驗證。固定模型，不使用 Paid Pollen 或付費模型備援；免費額度依活動資格，並非固定每月配額。" }),
  cohere: slot("Cohere", "command-a-plus-05-2026", "https://api.cohere.ai/compatibility/v1", "COHERE_API_KEY", "https://dashboard.cohere.com/api-keys", "evaluation", { automatic: false, freeLabel: "舊評估供應商（不加入接力）", limit: "保留舊設定；評估金鑰限評估用途，不加入預設清單或自動接力。" }),
  nvidia: slot("NVIDIA", "meta/llama-3.3-70b-instruct", "https://integrate.api.nvidia.com/v1", "NVIDIA_API_KEY", "https://build.nvidia.com/", "prototype", { automatic: false, freeLabel: "舊原型供應商（不加入接力）", limit: "保留舊設定；原型試用額度，不加入預設清單或自動接力。" }),
  cerebras: slot("Cerebras", "gpt-oss-120b", "https://api.cerebras.ai/v1", "CEREBRAS_API_KEY", "https://cloud.cerebras.ai/", "card-trial", { tokenField: "max_completion_tokens", automatic: false, limit: "需信用卡試用；永不加入自動接力。" }),
});
const sharedSlot = (credentialId, model, extra = {}) => Object.freeze({ ...BASE_PROVIDERS[credentialId], credentialId, model, ...extra });
// Claude（GitHub Pages 版）模型槽：設為不可列舉，保留舊版免費接力清單與其測試不變；
// 以 Object.hasOwn／PROVIDERS[id] 仍可正常取用，瀏覽器版由 provider-store 指定接力順序。
const CLAUDE_BASE = slot("Claude 主力", CLAUDE_MODELS.claude, "https://api.anthropic.com/v1", "ANTHROPIC_API_KEY", "https://platform.claude.com/settings/keys", "paid", { defaultEnabled: true, maxTokens: 32000, freeLabel: "依 Anthropic 帳號用量計費", source: "https://platform.claude.com/docs/en/about-claude/pricing", limit: "使用你自己的 Anthropic API 額度；建議在 Console 設定每月支出上限。" });
export const CLAUDE_PROVIDERS = Object.freeze({
  claude: CLAUDE_BASE,
  claudesonnet: Object.freeze({ ...CLAUDE_BASE, credentialId: "claude", model: CLAUDE_MODELS.claudesonnet, name: "Claude 備援", defaultEnabled: true }),
  claudehaiku: Object.freeze({ ...CLAUDE_BASE, credentialId: "claude", model: CLAUDE_MODELS.claudehaiku, name: "Claude 低成本", defaultEnabled: false }),
});
const registry = {
  ...BASE_PROVIDERS,
  groq20b: sharedSlot("groq", "openai/gpt-oss-20b", { name: "Groq GPT-OSS 20B" }),
  groqqwen: sharedSlot("groq", "qwen/qwen3.8-27b", { name: "Groq Qwen 3.8 27B", reasoningEffort: "none", reasoningFormat: "hidden" }),
  cloudflare70b: sharedSlot("cloudflare", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", { name: "Cloudflare Llama 3.3 70B" }),
  cloudflareqwen: sharedSlot("cloudflare", "@cf/qwen/qwen3-30b-a3b-fp8", { name: "Cloudflare Qwen 3 30B" }),
  cloudflaregemma: sharedSlot("cloudflare", "@cf/google/gemma-4-26b-a4b-it", { name: "Cloudflare Gemma 4 26B", tokenField: "max_completion_tokens", chatTemplateKwargs: { enable_thinking: false } }),
  cloudflarecoder: sharedSlot("cloudflare", "@cf/qwen/qwen2.5-coder-32b-instruct", { name: "Cloudflare Qwen Coder 32B" }),
};
for (const [id, spec] of Object.entries(CLAUDE_PROVIDERS)) Object.defineProperty(registry, id, { value: spec, enumerable: false });
export const PROVIDERS = Object.freeze(registry);

// Model slots share one credential owner. The owner ID is also the quota group.
export function providerCredentialId(id) {
  return Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id].credentialId || id : undefined;
}
export function normalizeCredentialUpdates(input) {
  const result = {};
  for (const [id, value] of Object.entries(input)) {
    const owner = providerCredentialId(id);
    if (!owner || typeof value !== "string" || value.length > 500 || (value && !value.trim()) || /[\r\n]/.test(value)) throw Error("金鑰格式錯誤。");
    const trimmed = value.trim();
    if (Object.hasOwn(result, owner) && result[owner] !== trimmed) throw Error("同平台共用金鑰的修改值不一致，未儲存。");
    result[owner] = trimmed;
  }
  return result;
}

export function providerPublicSlot(id, { configured, enabled, eligible, confirmed, accountConfigured }) {
  const spec = PROVIDERS[id], credentialId = providerCredentialId(id), owner = PROVIDERS[credentialId];
  return { id, ...spec, credentialId, providerName: owner.name, sharedQuotaLabel: credentialId === "claude" ? "三個 Claude 模型共用同一把 Anthropic 金鑰與額度" : `${owner.name} 同帳號模型共用供應商額度`, freeTierAcknowledged: confirmed, configured, enabled, eligible,
    accountConfigured: spec.requirements.accountId ? accountConfigured : undefined,
    status: !confirmed ? "confirmation-required" : !configured ? "configuration-required" : spec.automatic === false ? "manual-only" : !enabled ? "disabled" : "configured",
    connectionStatus: "not-tested" };
}

// A partial order prioritizes listed slots; omitted slots follow registry order.
// Known legacy slots are filtered after validation. An explicit [] resets defaults.
export function normalizeProviderOrder(order) {
  const ids = DEFAULT_PROVIDER_IDS;
  if (order === undefined) return [...ids];
  if (!Array.isArray(order)) throw Error("供應商順序必須為識別碼陣列。");
  if (new Set(order).size !== order.length) throw Error("供應商順序不得重複。");
  for (const id of order) if (typeof id !== "string" || !Object.hasOwn(PROVIDERS, id)) throw Error("供應商順序含未知識別碼。");
  return [...order.filter(id => ids.includes(id)), ...ids.filter(id => !order.includes(id))];
}

const finishReason = value => ["stop", "length", "tool_calls", "function_call", "content_filter"].includes(value) ? value : null;
export class ProviderError extends Error {
  constructor(message, status = 0, retryAfter = 0, diagnostics = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
    if (diagnostics) this.diagnostics = { finish_reason: finishReason(diagnostics.finish_reason), content_empty: diagnostics.content_empty === true };
  }
}

function retryAfterMs(value) {
  if (!value) return 60000;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(1000, seconds * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(1000, at - Date.now()) : 60000;
}
async function checkedJson(response) {
  if (!response.ok) throw new ProviderError(`供應商回應 HTTP ${response.status}。`, response.status, retryAfterMs(response.headers.get("retry-after")));
  try { return await response.json(); } catch { throw new ProviderError("供應商回應格式錯誤。", 502); }
}
export async function generate(provider, key, prompt, { search = false, signal, fetchImpl = fetch, maxOutputTokens = 8192, accountId, responseSchema, model: modelOverride, effort } = {}) {
  const spec = Object.hasOwn(PROVIDERS, provider) ? PROVIDERS[provider] : undefined;
  if (!spec) throw new ProviderError("未知供應商。", 400);
  if (search) throw new ProviderError("此供應商槽僅支援文字生成，尚未啟用原生搜尋 grounding。", 400);
  if (!key) throw new ProviderError(`${spec.name} 尚未設定金鑰。`, 401);
  if (spec.requirements.accountId && !/^[a-f\d]{32}$/i.test(accountId || "")) throw new ProviderError("Cloudflare 尚未設定有效帳號識別碼。", 400);
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens <= 0) throw new ProviderError("輸出 token 上限格式錯誤。", 400);
  const tokenLimit = Math.min(maxOutputTokens, spec.maxTokens || 8192);
  if (providerCredentialId(provider) !== "claude") prompt = stripCacheMark(prompt);
  if (providerCredentialId(provider) === "claude") {
    try {
      const output = await claudeGenerate(modelOverride || spec.model, key, prompt, { signal, maxOutputTokens: spec.maxTokens, effort });
      return { text: output.text, sources: [], queries: [], searched: false, model: output.model };
    } catch (error) {
      if (error instanceof ClaudeCallError) throw new ProviderError(error.message, error.status, error.retryAfter);
      throw new ProviderError("Claude 連線失敗。", 502);
    }
  }
  try {
    if (providerCredentialId(provider) === "gemini") {
      const response = await fetchImpl(`${spec.endpoint}/models/${spec.model}:generateContent`, {
        method: "POST", signal,
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: tokenLimit, responseMimeType: "application/json", ...(responseSchema ? { responseJsonSchema: responseSchema } : {}) } }),
      });
      const data = await checkedJson(response);
      return { text: (data.candidates?.[0]?.content?.parts || []).filter(x => x.thought !== true).map(x => x.text || "").join(""), sources: [], queries: [], searched: false, model: spec.model };
    }
    const endpoint = spec.endpoint.replace("{account_id}", accountId || "");
    const response = await fetchImpl(`${endpoint}/chat/completions`, {
      method: "POST", signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: spec.model, messages: [{ role: "user", content: prompt }], ...(spec.temperature === null ? {} : { temperature: spec.temperature ?? 0.2 }), [spec.tokenField || "max_tokens"]: tokenLimit, ...(spec.jsonMode ? { response_format: { type: "json_object" }, stream: false } : {}), ...(spec.reasoningEffort ? { reasoning_effort: spec.reasoningEffort } : {}), ...(spec.reasoningFormat ? { reasoning_format: spec.reasoningFormat } : {}), ...(typeof spec.reasoningEnabled === "boolean" ? { reasoning: { enabled: spec.reasoningEnabled } } : {}), ...(providerCredentialId(provider) === "groq" && spec.reasoningEffort && !spec.reasoningFormat ? { include_reasoning: false } : {}), ...(spec.thinkingType ? { thinking: { type: spec.thinkingType } } : {}), ...(spec.chatTemplateKwargs ? { chat_template_kwargs: spec.chatTemplateKwargs } : {}), ...(providerCredentialId(provider) === "openrouter" ? { provider: { require_parameters: true, max_price: { prompt: 0, completion: 0 } } } : {}) }),
    });
    const data = await checkedJson(response);
    const choice = data.choices?.[0];
    const rawContent = choice?.message?.content;
    // Workers AI JSON mode can return the JSON object directly. Preserve it
    // exactly as text for the same downstream JSON/schema validators; arrays
    // and content-part objects from other providers remain unsupported.
    const jsonObject = providerCredentialId(provider) === "cloudflare" && spec.jsonMode && rawContent && typeof rawContent === "object" && !Array.isArray(rawContent) && [Object.prototype, null].includes(Object.getPrototypeOf(rawContent));
    const content = typeof rawContent === "string" ? rawContent : jsonObject ? JSON.stringify(rawContent) : "";
    // Keep only public status flags; never retain reasoning or the raw response in diagnostics.
    const diagnostics = { finish_reason: finishReason(choice?.finish_reason), content_empty: !content.trim() };
    if (diagnostics.content_empty) throw new ProviderError(`供應商未回傳可用文字；finish_reason=${diagnostics.finish_reason || "unknown"}，content_empty=true。`, 502, 0, diagnostics);
    return { text: content, sources: [], queries: [], searched: false, model: spec.model, diagnostics };
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal?.aborted) throw new ProviderError("供應商請求已中止。", 499);
    throw new ProviderError("供應商連線失敗。", 502);
  }
}
