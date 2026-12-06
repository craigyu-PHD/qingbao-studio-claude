import { PROVIDERS, ProviderError, generate, providerCredentialId } from './providers.mjs';
import { WorkspaceError } from './workspace.mjs';

const PROMPT = 'Reply with exactly this JSON object and no other text: {"ok":true}';
const MAX_TIMEOUT_MS = 20000;
const descriptions = {
  available: '單次連線測試通過；這不代表寫作驗收或實際帳單已核實。',
  quota: '供應商目前達額度或速率限制，請稍後再試。',
  busy: '供應商目前忙碌或暫時無法服務，請稍後再試。',
  auth: '供應商未接受目前金鑰或模型權限，請核對設定。',
  timeout: '單次連線測試逾時，已停止等待。',
  cancelled: '連線測試已中止。',
  transport: '無法完成供應商連線，請稍後再試。',
  schema: '供應商未回傳本次指定的有效JSON測試結果。',
};
/** Owner routes call this read-only probe: one slot, fixed input, no retry or configuration writes. */
export async function testProviderConnection(providers, id, { generateImpl = generate, fetchImpl = fetch, timeoutMs = MAX_TIMEOUT_MS, signal, clock = Date.now } = {}) {
  if (!Object.hasOwn(PROVIDERS, id)) throw new WorkspaceError('未知供應商。', 404);
  const spec = PROVIDERS[id], started = clock();
  let calls = 0, httpStatus = null, configVersion = null, model = spec.model, effort;
  const diagnostics = {};
  const completionFlags = value => {
    if (['stop','length','tool_calls','function_call','content_filter'].includes(value?.finish_reason)) diagnostics.finishReason = value.finish_reason;
    if (typeof value?.content_empty === 'boolean') diagnostics.contentEmpty = value.content_empty;
  };
  const result = (status, statusCode = 200, description = descriptions[status]) => ({ statusCode, test: { id, model, status, description, checkedAt: new Date(clock()).toISOString(), configVersion, httpStatus, latencyMs: Math.max(0, Math.round(clock() - started)), calls, ...(Object.keys(diagnostics).length ? {diagnostics} : {}) } });
  if (spec.automatic === false) return result('manual', 403, '此服務不符合目前免費正式用途清單，不允許自動連線測試。');
  let settings;
  try { settings = providers.public(); } catch { return result('config', 400, '供應商設定無法讀取，未發出連線測試。'); }
  configVersion = Number.isSafeInteger(settings.configVersion) ? settings.configVersion : null;
  if (settings.freeTierConfirmed !== true) return result('config', 400, '請先確認金鑰所屬專案的免費方案；系統無法驗證實際帳單，未發出測試。');
  if (!settings.providers?.find(slot => slot.id === id)?.configured) return result('config', 400, '此供應商尚未完成金鑰或帳號設定，未發出連線測試。');
  if (signal?.aborted) return result('cancelled');
  let credentials;
  try { credentials = providers.credentials(id); } catch { return result('config', 400, '此供應商金鑰無法讀取，未發出連線測試。'); }
  // 瀏覽器版可換模型與強度：測試與回報都用實際設定，不用預設代號。
  if (typeof credentials?.model === 'string' && credentials.model) model = credentials.model;
  if (typeof credentials?.effort === 'string' && credentials.effort) effort = credentials.effort;
  if (typeof credentials?.key !== 'string' || !credentials.key || spec.requirements.accountId && !/^[a-f\d]{32}$/i.test(credentials.accountId || '')) return result('config', 400, '此供應商尚未完成金鑰或帳號設定，未發出連線測試。');
  const controller = new AbortController();
  let timedOut = false, transportFailed = false;
  const cancelled = () => controller.abort();
  const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(Error('probe-aborted')), { once: true }));
  signal?.addEventListener('abort', cancelled, { once: true });
  if (signal?.aborted) cancelled();
  const boundedTimeout = Number.isInteger(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, MAX_TIMEOUT_MS) : MAX_TIMEOUT_MS;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, boundedTimeout);
  const probeFetch = async (...args) => { try { const response = await fetchImpl(...args); if (Number.isInteger(response.status)) httpStatus = response.status; return response; } catch (error) {
    transportFailed = true;
    const code = error?.cause?.code || error?.code;
    if (['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','ERR_INVALID_CHAR'].includes(code)) diagnostics.transportCode = code;
    throw error;
  } };
  try {
    const output = await Promise.race([Promise.resolve().then(() => {
      if (controller.signal.aborted) throw Error('probe-aborted');
      calls = 1;
      return generateImpl(id, credentials.key, PROMPT, { search: false, signal: controller.signal, fetchImpl: probeFetch, accountId: credentials.accountId, ...(model !== spec.model ? { model } : {}), ...(effort ? { effort } : {}), maxOutputTokens: providerCredentialId(id) === 'openrouter' || id === 'cloudflareqwen' ? 512 : 64 });
    }), aborted]);
    httpStatus ??= 200;
    completionFlags(output.diagnostics);
    diagnostics.outputChars = typeof output.text === 'string' ? output.text.length : 0;
    let value;
    try { value = JSON.parse(output.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); } catch { return result('schema'); }
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1 || value.ok !== true) return result('schema');
    const scope = spec.freeKind === 'evaluation' ? '單次連線測試通過；金鑰僅限評估用途，實際帳單仍須自行核對。' : spec.freeKind === 'prototype' ? '單次連線測試通過；金鑰僅限原型試用，實際帳單仍須自行核對。' : descriptions.available;
    return result('available', 200, scope);
  } catch (error) {
    completionFlags(error?.diagnostics);
    if (controller.signal.aborted) return result(timedOut ? 'timeout' : 'cancelled');
    if (transportFailed) return result('transport');
    if (error instanceof ProviderError) {
      if (Number.isInteger(error.status) && error.status >= 100 && error.status <= 599) httpStatus = error.status;
      if ([402,429].includes(error.status)) return result('quota');
      if ([401,403].includes(error.status)) return result('auth');
      if (error.diagnostics?.content_empty === true) return result('schema');
      if (error.status >= 500) return result('busy');
      if (error.status === 400 || error.status === 404) return result('config');
    }
    return result('transport');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancelled);
  }
}
