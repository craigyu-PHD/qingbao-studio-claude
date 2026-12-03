import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { WorkspaceError } from './workspace.mjs';
const CALLBACK = 'https://qingbao-writing-studio.vercel.app/api/auth/google/callback';
const TOKEN = 'https://oauth2.googleapis.com/token';
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const ISSUER = 'https://accounts.google.com';
const COOKIE = '__Host-qingbao-oauth';
const hash = value => createHash('sha256').update(value).digest();
const equal = (a, b) => timingSafeEqual(hash(String(a || '')), hash(String(b || '')));
const remoteKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 10000, cooldownDuration: 30000, cacheMaxAge: 3600000 });
const cookie = (value, age = 600) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
export function cloudGoogle(store, auth, env = process.env, { clock = Date.now, fetchImpl = fetch, keySet = remoteKeys } = {}) {
  // The deployment's canonical redirect is server-owned; Host/forwarded headers never select it.
  const available = () => typeof env.QINGBAO_GOOGLE_CLIENT_ID === 'string' && !!env.QINGBAO_GOOGLE_CLIENT_ID && env.QINGBAO_GOOGLE_CLIENT_ID.length < 500 && typeof env.QINGBAO_GOOGLE_CLIENT_SECRET === 'string' && !!env.QINGBAO_GOOGLE_CLIENT_SECRET && env.QINGBAO_GOOGLE_CLIENT_SECRET.length < 1000 && env.QINGBAO_GOOGLE_REDIRECT_URI === CALLBACK;
  const unavailable = () => { if (!available()) throw new WorkspaceError('Google 登入尚未設定；請使用網站帳號或訪客入口。', 503); };
  const invalid = () => new WorkspaceError('Google 登入驗證失敗或已過期，請重新開始。', 401);
  return {
    available, clearCookie: () => cookie('', 0), callbackURL: CALLBACK,
    async start(request, { intent = 'login', expectedIdentity } = {}) {
      unavailable();
      if (!['login', 'link-owner'].includes(intent)) throw new WorkspaceError('不支援的登入操作。', 400);
      if (expectedIdentity !== undefined && (typeof expectedIdentity !== 'string' || expectedIdentity.length > 200 || !expectedIdentity)) throw new WorkspaceError('登入識別格式錯誤。', 400);
      const owner = intent === 'link-owner' ? await auth.requireOwnerLink(request) : null;
      const state = randomBytes(32).toString('base64url'), nonce = randomBytes(32).toString('base64url'), verifier = randomBytes(32).toString('base64url'), binding = randomBytes(32).toString('base64url');
      await store.mutate(data => {
        auth.limited(data, `google:${auth.clientBucket(request)}`, 8, 15 * 60 * 1000, 'Google 登入嘗試過於頻繁，請15分鐘後再試。');
        const transactions = data.oauthTransactions ||= {};
        for (const [id, tx] of Object.entries(transactions)) if (tx.expires <= clock()) delete transactions[id];
        if (Object.keys(transactions).length >= 100) throw new WorkspaceError('登入服務忙碌，請稍後再試。', 429);
        transactions[auth.hmac(`state:${state}`)] = { nonce, verifier, binding: auth.hmac(`browser:${binding}`), intent, expires: clock() + 600000, ...(owner ? { ownerNonce: owner.nonce, ownerMethod: owner.authMethod, ...(owner.accountId ? { ownerAccountId: owner.accountId } : {}) } : {}), ...(expectedIdentity ? { expectedIdentity } : {}) };
      });
      const url = new URL(AUTHORIZE);
      url.search = new URLSearchParams({ client_id: env.QINGBAO_GOOGLE_CLIENT_ID, redirect_uri: CALLBACK, response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: hash(verifier).toString('base64url'), code_challenge_method: 'S256', prompt: 'select_account' }).toString();
      return { url: url.href, cookie: cookie(binding) };
    },
    async callback(request) {
      unavailable();
      const url = new URL(request.url);
      if (url.origin + url.pathname !== CALLBACK || url.searchParams.has('path')) throw invalid();
      const state = url.searchParams.get('state'), code = url.searchParams.get('code');
      const binding = request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
      if (!state || !/^[\w-]{43}$/.test(state) || !binding || !/^[\w-]{43}$/.test(binding)) throw invalid();
      // Consume exactly once in the owner CAS before external exchange, including provider denial.
      const transaction = await store.mutate(data => {
        const transactions = data.oauthTransactions || {}, id = auth.hmac(`state:${state}`), tx = transactions[id];
        if (!tx || tx.expires <= clock() || !equal(tx.binding, auth.hmac(`browser:${binding}`))) throw invalid();
        delete transactions[id]; return tx;
      });
      if (url.searchParams.has('error') || !code || code.length > 4096) throw invalid();
      const response = await fetchImpl(TOKEN, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.QINGBAO_GOOGLE_CLIENT_ID, client_secret: env.QINGBAO_GOOGLE_CLIENT_SECRET, redirect_uri: CALLBACK, code, code_verifier: transaction.verifier, grant_type: 'authorization_code' }).toString() });
      if (!response.ok) throw invalid();
      const raw = await boundedTokenResponse(response);
      let tokens; try { tokens = JSON.parse(raw); } catch { throw invalid(); }
      if (typeof tokens.id_token !== 'string' || tokens.id_token.length > 16000) throw invalid();
      let claims;
      try {
        ({ payload: claims } = await jwtVerify(tokens.id_token, keySet, { algorithms: ['RS256'], issuer: [ISSUER, 'accounts.google.com'], audience: env.QINGBAO_GOOGLE_CLIENT_ID, requiredClaims: ['iss', 'aud', 'exp', 'iat', 'sub', 'nonce'], currentDate: new Date(clock()), maxTokenAge: '10m' }));
      } catch { throw invalid(); }
      if (!equal(claims.nonce, transaction.nonce) || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255 || /[\x00-\x1f]/.test(claims.sub) || claims.azp !== undefined && claims.azp !== env.QINGBAO_GOOGLE_CLIENT_ID || Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== env.QINGBAO_GOOGLE_CLIENT_ID) throw invalid();
      const displayName = typeof claims.name === 'string' && claims.name.trim() ? claims.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) : 'Google 帳號';
      const email = typeof claims.email === 'string' && claims.email.length < 320 ? claims.email : undefined;
      const account = await store.mutate(data => {
        const r = auth.registry(data), subject = auth.accountKey(`google:${ISSUER}:${claims.sub}`);
        if (transaction.intent === 'link-owner') {
          const original = data.sessions[transaction.ownerNonce];
          if (!original || original.expires <= clock() || original.authMethod !== transaction.ownerMethod || !(original.authMethod === 'code' || original.authMethod === 'password' && original.accountId === transaction.ownerAccountId && r.records[original.accountId]?.owner === store.owner)) throw invalid();
        }
        let record = r.records[r.google[subject]];
        if (!record) {
          if (Object.keys(r.records).length >= 500) throw new WorkspaceError('帳號空間已達容量上限，請聯絡網站管理者。', 429);
          const id = randomBytes(16).toString('hex');
          record = { id, owner: `member:${id}`, createdAt: clock(), google: { issuer: ISSUER, sub: claims.sub } };
        }
        if (transaction.expectedIdentity && transaction.expectedIdentity !== (transaction.intent === 'link-owner' ? store.owner : record.owner)) throw new WorkspaceError('登入帳號不符，未切換入口；請登入原帳號。', 409);
        if (transaction.intent === 'link-owner') {
          if (r.ownerGoogle && r.ownerGoogle !== subject) {
            const previous = r.records[r.google[r.ownerGoogle]];
            if (previous) { previous.owner = `member:${previous.id}`; for (const [nonce, saved] of Object.entries(data.sessions)) if (saved.accountId === previous.id) delete data.sessions[nonce]; }
          }
          record.owner = store.owner; r.ownerGoogle = subject;
        }
        record.displayName = displayName;
        record.google = { issuer: ISSUER, sub: claims.sub, ...(email ? { email, emailVerified: claims.email_verified === true } : {}) };
        r.records[record.id] = record; r.google[subject] = record.id;
        return record;
      });
      return auth.accountSession(account, 'google');
    },
  };
}
async function boundedTokenResponse(response) {
  const reader = response.body?.getReader(); let size = 0; const chunks = [];
  if (!reader) throw new WorkspaceError('Google 登入驗證失敗，請重新開始。', 401);
  while (true) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 32768) { await reader.cancel(); throw new WorkspaceError('Google 登入驗證失敗，請重新開始。', 401); } chunks.push(Buffer.from(value)); }
  return Buffer.concat(chunks).toString('utf8');
}
