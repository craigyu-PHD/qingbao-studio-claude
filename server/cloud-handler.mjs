import { CloudStore } from './cloud-store.mjs';
import { cloudAuth } from './cloud-auth.mjs';
import { cloudGoogle } from './cloud-google.mjs';
import { cloudProviderStore } from './cloud-providers.mjs';
import { CloudJobRunner } from './cloud-jobs.mjs';
import { testProviderConnection } from './provider-test.mjs';
import { readWorkspace, callWorkspaceTool, WorkspaceError } from './workspace.mjs';
import { exportSignature } from '../src/lib/export-contract.mjs';
import { createWordDocument, toMarkdown, safeFilename, DOCX_MIME } from '../src/lib/export.mjs';
import { Packer } from 'docx';
import { today } from '../src/lib/core.mjs';

const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "frame-ancestors 'none'" };
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8', ...extra } });
const bounded = (value, fallback, maximum) => /^\d+$/.test(String(value || '')) && Number(value) >= 1 && Number(value) <= maximum ? Number(value) : fallback;
const quotaError = message => Object.assign(new WorkspaceError(message, 429), { guestQuota: true });
/** Anonymous task/call reservations share the owner CAS but never contain prompts or drafts. */
export function guestQuota(store, tenant, env = process.env, { clock = Date.now } = {}) {
  const limit = bounded(env.QINGBAO_GUEST_DAILY_TASK_LIMIT, 6, 20);
  const sharedLimit = bounded(env.QINGBAO_GUEST_SHARED_DAILY_TASK_LIMIT, 20, 100);
  const sharedCallsLimit = bounded(env.QINGBAO_GUEST_SHARED_DAILY_CALL_LIMIT, 80, 400);
  function day() { const midnight = Math.floor((clock() + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000; return { id: new Date(midnight + 8 * 3600000).toISOString().slice(0, 10), resetAt: new Date(midnight + 86400000).toISOString() }; }
  function state(data) { const d = day(); return data.guestQuota?.day === d.id ? data.guestQuota : { day: d.id, tasks: {}, visitors: {}, used: 0, calls: 0 }; }
  function reserve(data, taskId, call = false) {
    const q = state(data), id = `${tenant}:${taskId}`;
    if (q.tasks[id] && !call) return false;
    if (!q.tasks[id]) {
      if ((q.visitors[tenant] || 0) >= limit) throw quotaError('今日訪客 AI 任務次數已用完；原稿已保留，請於台北時間午夜後再試。');
      if (q.used >= sharedLimit) throw quotaError('今日訪客共享 AI 任務次數已用完；原稿已保留，請於台北時間午夜後再試。');
      q.tasks[id] = true; q.visitors[tenant] = (q.visitors[tenant] || 0) + 1; q.used++;
    }
    if (call) {
      if (q.calls >= sharedCallsLimit) throw quotaError('今日訪客共享模型呼叫次數已用完；checkpoint 已保存，請於台北時間午夜後繼續。');
      q.calls++;
    }
    data.guestQuota = q;
    return true;
  }
  return {
    reserveTask: taskId => store.mutate(data => reserve(data, taskId) ? undefined : { unchanged: true, result: undefined }),
    reserveCall: job => store.mutate(data => { reserve(data, job.taskId, true); }),
    async public() { const q = state((await store.read()).data), used = q.visitors[tenant] || 0; return { limit, used, remaining: Math.max(0, limit - used), resetAt: day().resetAt, sharedLimit, sharedUsed: q.used, sharedRemaining: Math.max(0, sharedLimit - q.used), sharedCallsLimit, sharedCallsUsed: q.calls, sharedCallsRemaining: Math.max(0, sharedCallsLimit - q.calls) }; },
  };
}
async function readBody(request) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new WorkspaceError('需要 JSON 請求。', 415);
  if (Number(request.headers.get('content-length')) > 2000000) throw new WorkspaceError('請求過大。', 413);
  const reader = request.body?.getReader();
  const chunks = []; let bytes = 0;
  if (reader) while (true) {
    const { done, value } = await reader.read(); if (done) break;
    bytes += value.byteLength;
    if (bytes > 2000000) { await reader.cancel(); throw new WorkspaceError('請求過大。', 413); }
    chunks.push(Buffer.from(value));
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new WorkspaceError('無法解析請求。', 400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new WorkspaceError('請求必須是 JSON 物件。', 400);
  return data;
}

/** Separate server-only backend. No ChatGPT, filesystem, real-key QA or paid model route. */
export function createCloudHandler({ store = new CloudStore(), environment = process.env, schedule = promise => promise, runnerOptions = {}, providerTestOptions = {}, authOptions = {}, googleOptions = {} } = {}) {
  return async function handle(request) {
    try {
      const url = new URL(request.url), path = url.searchParams.has('path') ? '/api/' + url.searchParams.get('path').replace(/^\/+/, '') : url.pathname;
      const oauthRoute = path === '/api/auth/google/start' || path === '/api/auth/google/callback';
      const auth = cloudAuth(request.method === 'GET' && !oauthRoute ? store.readOnlySnapshot() : store, environment, authOptions);
      const sharedStore = request.method === 'GET' && !oauthRoute ? store.readOnlySnapshot() : store;
      const google = cloudGoogle(store, auth, environment, googleOptions);
      const authMethods = { password: true, google: { available: google.available() } };
      const quotaFor = session => session.owner !== store.owner ? guestQuota(sharedStore, session.owner, environment, authOptions) : null;
      const origin = request.headers.get('origin');
      const callback = request.method === 'GET' && !url.searchParams.has('path') && url.origin + url.pathname === google.callbackURL;
      if (!callback && (origin && origin !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site')) throw new WorkspaceError('不允許跨網站請求。', 403);
      if (path === '/api/auth/google/callback') {
        if (!callback) throw new WorkspaceError('Google 回呼網址不符。', 403);
        try {
          const login = await google.callback(request), response = new Response(null, { status: 303, headers: { ...headers, location: '/' } });
          response.headers.append('set-cookie', login.cookie); response.headers.append('set-cookie', google.clearCookie()); return response;
        } catch (error) {
          // Recovery mismatch must leave the previous browser credentials untouched.
          if (error instanceof WorkspaceError && error.status === 409) throw error;
          return new Response(null, { status: 303, headers: { ...headers, location: '/?authError=google', 'set-cookie': google.clearCookie() } });
        }
      }
      if (path === '/api/auth/google/start') {
        if (!['GET', 'POST'].includes(request.method)) return json({ error: '不支援的操作。' }, 405);
        const options = request.method === 'POST' ? await readBody(request) : { intent: 'login', ...(url.searchParams.has('expectedIdentity') ? { expectedIdentity: url.searchParams.get('expectedIdentity') } : {}) };
        if (request.method === 'POST' && options.intent !== 'link-owner') throw new WorkspaceError('不支援的登入操作。', 400);
        const started = await google.start(request, options);
        return request.method === 'POST' ? json({ ok: true, url: started.url }, 200, { 'set-cookie': started.cookie }) : new Response(null, { status: 303, headers: { ...headers, location: started.url, 'set-cookie': started.cookie } });
      }
      if (path === '/api/session') {
        if (request.method === 'GET') {
          const session = await auth.session(request);
          return json(session ? { ok: true, authenticated: true, authMethods, csrfToken: auth.csrf(session), user: auth.user(session), ...(quotaFor(session) ? { quota: await quotaFor(session).public() } : {}) } : { ok: true, authenticated: false, authMethods });
        }
        if (request.method === 'POST') {
          const body = await readBody(request);
          if (body.mode !== undefined && !['guest', 'register', 'password'].includes(body.mode)) throw new WorkspaceError('不支援的登入模式。', 400);
          if (body.expectedIdentity !== undefined && (typeof body.expectedIdentity !== 'string' || !body.expectedIdentity || body.expectedIdentity.length > 200)) throw new WorkspaceError('登入識別格式錯誤。', 400);
          const login = body.mode === 'guest' ? await auth.guest(request, body.expectedIdentity) : body.mode === 'register' ? await auth.register(request, body.username, body.password, body.expectedIdentity) : body.mode === 'password' ? await auth.passwordLogin(request, body.username, body.password, body.expectedIdentity) : await auth.login(request, body.code, body.expectedIdentity);
          return json({ ok: true, authenticated: true, authMethods, csrfToken: login.csrfToken, user: login.user, ...(quotaFor(login.value) ? { quota: await quotaFor(login.value).public() } : {}) }, 200, { 'set-cookie': login.cookie });
        }
        if (request.method === 'DELETE') return json({ ok: true, authenticated: false, authMethods }, 200, { 'set-cookie': await auth.logout(request) });
        return json({ error: '不支援的操作。' }, 405, { allow: 'GET, POST, DELETE' });
      }
      const session = await auth.require(request);
      const expectedIdentity = request.headers.get('x-qingbao-identity');
      if (expectedIdentity !== null && expectedIdentity !== session.owner) throw new WorkspaceError('登入身分已變更，請重新載入網站；目前稿件保留。', 401);
      const requestStore = auth.storeFor(session);
      if (path === '/api/auth/account') {
        if (request.method === 'GET') return json({ ok: true, account: await auth.ownerAccount(request) });
        if (request.method === 'POST') { const body = await readBody(request); return json({ ok: true, account: await auth.setOwnerAccount(request, body.username, body.password) }); }
        return json({ error: '不支援的操作。' }, 405);
      }
      if (path === '/api/health' && request.method === 'GET') return json({ ok: true, version: 'cloud-v11', csrfToken: auth.csrf(session), user: auth.user(session), ...(quotaFor(session) ? { quota: await quotaFor(session).public() } : {}), runtime: 'vercel', durable: 'private-blob' });
      const db = requestStore.database();
      if (path === '/api/tool' && request.method === 'POST') {
        const body = await readBody(request);
        return json(await callWorkspaceTool(db, requestStore.owner, body.name, body.arguments || {}));
      }
      const providerTestRoute = path.match(/^\/api\/providers\/([^/]+)\/test$/);
      if (providerTestRoute) {
        if (requestStore.isRestricted || session.owner !== store.owner || auth.user(session).role !== 'owner') throw new WorkspaceError('連線測試僅供擁有者使用。', 403);
        if (request.method !== 'POST') return json({ error: '不支援的操作。' }, 405, { allow: 'POST' });
        if (expectedIdentity !== session.owner) throw new WorkspaceError('請重新載入網站以確認登入身分。', 401);
        await readBody(request); // User-supplied keys, prompts and task data never enter the probe.
        const providers = await cloudProviderStore(requestStore, environment);
        const result = await testProviderConnection(providers, providerTestRoute[1], { ...providerTestOptions, signal: request.signal });
        return json({ test: result.test }, result.statusCode);
      }
      if (path === '/api/providers') {
        if (requestStore.isRestricted && request.method === 'PUT') throw new WorkspaceError('訪客使用網站共享免費額度，API 設定僅供擁有者修改。', 403);
        const providers = await cloudProviderStore(requestStore.isRestricted ? sharedStore : requestStore, environment);
        if (request.method === 'GET') return json({ ...providers.public(), ...(requestStore.isRestricted ? { readOnly: true, shared: true } : {}) });
        if (request.method === 'PUT') { const body = await readBody(request); return json(await providers.update(body.keys, body.freeTierConfirmed, { enabled: body.enabled, accounts: body.accounts, order: body.order })); }
        return json({ error: '不支援的操作。' }, 405, { allow: 'GET, PUT' });
      }
      if (path === '/api/jobs' || /^\/api\/jobs\/[^/]+\/(cancel|resume)$/.test(path)) {
        const providers = await cloudProviderStore(requestStore.isRestricted ? sharedStore : requestStore, environment);
        const quota = quotaFor(session);
        const runner = new CloudJobRunner(requestStore, providers, { ...runnerOptions, schedule, ...(quota ? { beforeGeneration: quota.reserveCall } : {}) });
        if (path === '/api/jobs' && request.method === 'GET') return json({ current: await runner.current() || null });
        if (request.method === 'POST') {
          if (path === '/api/jobs') {
            const body = await readBody(request);
            if (quota) { const w = await readWorkspace(db, requestStore.owner); if (!w.pending || w.pending.id !== body.taskId) throw new WorkspaceError('找不到目前待執行任務。', 409); await quota.reserveTask(body.taskId); }
            return json({ job: await runner.create(body.taskId) }, 202);
          }
          const match = path.match(/^\/api\/jobs\/([^/]+)\/(cancel|resume)$/);
          const id = decodeURIComponent(match[1]);
          if (quota && match[2] === 'resume') { const job = await runner.read(id), w = await readWorkspace(db, requestStore.owner); if (!job) throw new WorkspaceError('找不到任務。', 404); if (w.pending?.id !== job.taskId) throw new WorkspaceError('稿件任務已變更，不能繼續舊任務。', 409); await quota.reserveTask(job.taskId); }
          return json({ job: await runner[match[2]](id) }, match[2] === 'resume' ? 202 : 200);
        }
        return json({ error: '不支援的操作。' }, 405);
      }
      if (path === '/api/exports' && request.method === 'POST') {
        const body = await readBody(request), workspace = await readWorkspace(db, requestStore.owner);
        const document = workspace.library.documents.find(d => d.id === body.documentId);
        if (!document || body.fingerprint !== exportSignature(document)) throw new WorkspaceError('稿件尚未同步，請等待儲存完成後再匯出。', 409);
        if (!['word', 'md'].includes(body.format) || !['review', 'submission'].includes(body.mode || 'review')) throw new WorkspaceError('不支援的匯出格式。', 400);
        const mode = body.mode || 'review';
        let buffer;
        try { buffer = body.format === 'word' ? await Packer.toBuffer(createWordDocument(document, mode)) : Buffer.from(toMarkdown(document), 'utf8'); }
        catch (error) { throw new WorkspaceError(error.message, 422); }
        const fileName = body.format === 'word' ? `${safeFilename(document.title)}_${mode === 'submission' ? '投稿版' : '審閱版'}_${today()}.docx` : `${safeFilename(document.title)}_${today()}.md`;
        return new Response(buffer, { headers: { ...headers, 'content-type': body.format === 'word' ? DOCX_MIME : 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="qingbao.${body.format === 'word' ? 'docx' : 'md'}"; filename*=UTF-8''${encodeURIComponent(fileName)}` } });
      }
      return json({ error: '找不到此操作。' }, 404);
    } catch (error) {
      const known = error instanceof WorkspaceError, status = known ? error.status : 503;
      // Never log request bodies, provider keys, prompts, Blob URLs or credentials.
      return json({ error: known ? error.message : '雲端服務暫時無法處理，已保留資料。', status }, status);
    }
  };
}
