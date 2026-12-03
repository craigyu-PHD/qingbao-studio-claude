import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { hashPassword, verifyPassword, usernameInput, passwordInput } from './cloud-password.mjs';
import { WorkspaceError } from './workspace.mjs';
const COOKIE = '__Host-qingbao-session';
const TTL = 12 * 60 * 60 * 1000;
const GUEST_RENEWAL = 30 * 24 * 60 * 60 * 1000;
const digest = text => createHash('sha256').update(String(text || '')).digest();
const equal = (a, b) => timingSafeEqual(digest(a), digest(b));
export function cloudAuth(store, env = process.env, { clock = Date.now } = {}) {
  const key = () => { if (!env.QINGBAO_SESSION_SECRET || env.QINGBAO_SESSION_SECRET.length < 32) throw new WorkspaceError('雲端登入尚未完成設定。', 503); return env.QINGBAO_SESSION_SECRET; };
  const hmac = value => createHmac('sha256', key()).update(value).digest('base64url');
  const accountKey = value => digest(value).toString('hex');
  const csrf = session => hmac(`csrf:${session.nonce}`);
  const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  const stores = new Map([[store.owner, store]]);
  function storeFor(value) {
    if (!['guest', 'member'].includes(value.role)) {
      if (value.owner !== store.owner || value.role && value.role !== 'owner') throw new WorkspaceError('登入識別不符。', 401);
      return store;
    }
    if (!stores.has(value.owner)) {
      const fork = value.role === 'member' ? store.forkMember(value.owner) : store.forkGuest(value.owner);
      stores.set(value.owner, requestReadOnly ? fork.readOnlySnapshot() : fork);
    }
    return stores.get(value.owner);
  }
  // Read-only owner views may fork only another request-local read-only tenant view.
  const requestReadOnly = Object.hasOwn(store, 'read');
  function decode(request) {
    const raw = request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!raw || raw.length > 2048) return null;
    const [payload, signature, extra] = raw.split('.');
    if (extra || !payload || !signature || !equal(hmac(payload), signature)) return null;
    try {
      const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!value || typeof value.nonce !== 'string' || !/^[\w-]{32}$/.test(value.nonce) || !Number.isFinite(value.expires)) return null;
      if (value.role === 'guest' ? !/^guest:[a-f\d]{32}$/.test(value.owner) : value.role === 'member' ? !/^member:[a-f\d]{32}$/.test(value.owner) || typeof value.accountId !== 'string' : value.owner !== store.owner || value.role && value.role !== 'owner') return null;
      return value;
    } catch { return null; }
  }
  async function session(request) {
    const value = decode(request);
    if (!value || value.expires <= clock()) return null;
    const { data } = await storeFor(value).read();
    const saved = data.sessions[value.nonce];
    return saved && (value.role === 'guest' ? saved.expires >= value.expires : saved.expires === value.expires) ? value : null;
  }
  const user = value => ({ id: value.owner, role: value.role === 'guest' ? 'guest' : value.role === 'member' ? 'member' : 'owner', authMethod: value.authMethod || (value.role === 'guest' ? 'guest' : 'legacy'), displayName: value.displayName || (value.role === 'guest' ? '訪客' : '擁有者'), ...(value.accountId ? { accountId: value.accountId } : {}), ...(value.username ? { username: value.username } : {}) });
  const issue = (value, guest = false) => {
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return { value, user: user(value), csrfToken: csrf(value), cookie: cookie(`${payload}.${hmac(payload)}`, (guest ? GUEST_RENEWAL : TTL) / 1000) };
  };
  const clientBucket = request => hmac((request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim());
  function limited(data, bucket, maximum, duration, message) {
    const at = clock();
    for (const [id, value] of Object.entries(data.limits)) if (value.until <= at) delete data.limits[id];
    const limit = data.limits[bucket] || { count: 0, until: at + duration };
    if (limit.count >= maximum) throw new WorkspaceError(message, 429);
    limit.count++; data.limits[bucket] = limit;
  }
  function registry(data) { return data.accounts ||= { records: {}, usernames: {}, google: {} }; }
  function recovery(request, expectedIdentity, owner) {
    if (expectedIdentity === undefined) return;
    const previous = decode(request);
    if (expectedIdentity !== owner || previous && previous.owner !== expectedIdentity) throw new WorkspaceError('登入身分不符，未切換帳號；請恢復原帳號或下載未儲存副本。', 409);
  }
  async function accountSession(account, method) {
    const value = { owner: account.owner, role: account.owner === store.owner ? 'owner' : 'member', accountId: account.id, ...(account.username ? { username: account.username } : {}), displayName: account.displayName || account.username || 'Google 帳號', authMethod: method, nonce: randomBytes(24).toString('base64url'), expires: clock() + TTL };
    await storeFor(value).mutate(data => {
      if (value.owner === store.owner) {
        const current = data.accounts?.records[account.id];
        if (!current || current.owner !== store.owner || method === 'password' && current.password?.hash !== account.password?.hash) throw new WorkspaceError('帳號設定已變更，請重新登入。', 409);
      }
      for (const [id, saved] of Object.entries(data.sessions)) if (saved.expires <= clock()) delete data.sessions[id];
      data.sessions[value.nonce] = { expires: value.expires, authMethod: method, accountId: account.id };
      const ids = Object.keys(data.sessions); for (const id of ids.slice(0, Math.max(0, ids.length - 20))) delete data.sessions[id];
    });
    return issue(value);
  }
  async function requireCodeOwner(request) {
    const value = await api.require(request);
    const saved = (await store.read()).data.sessions[value.nonce];
    if (value.owner !== store.owner || value.role === 'guest' || value.authMethod !== 'code' || saved?.authMethod !== 'code') throw new WorkspaceError('請先使用原管理員存取碼登入，再設定私人稿庫帳號。', 403);
    return value;
  }
  async function requireOwnerLink(request) {
    const value = await api.require(request), data = (await store.read()).data, saved = data.sessions[value.nonce];
    if (value.owner !== store.owner || !saved || !((saved.authMethod === 'code' && value.authMethod === 'code') || (saved.authMethod === 'password' && value.authMethod === 'password' && saved.accountId === value.accountId && data.accounts?.records[value.accountId]?.owner === store.owner))) throw new WorkspaceError('請先登入私人稿庫，再連結 Google 管理員帳號。', 403);
    return value;
  }
  const api = {
    session, csrf, user, storeFor, limited, clientBucket, hmac, accountKey,
    accountSession, requireCodeOwner, requireOwnerLink, registry,
    async require(request) {
      const value = await session(request);
      if (!value) throw new WorkspaceError('請先以訪客身分進入或輸入存取碼登入青報寫作室。', 401);
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !equal(request.headers.get('x-csrf-token'), csrf(value))) throw new WorkspaceError('CSRF 驗證失敗，請重新載入網站。', 403);
      return value;
    },
    async login(request, code, expectedIdentity) {
      if (expectedIdentity !== undefined && expectedIdentity !== store.owner) throw new WorkspaceError('登入身分不符，未切換入口；目前修改已保留，請恢復原入口或下載未儲存副本。', 409);
      const existing = expectedIdentity === undefined ? null : decode(request);
      if (existing && existing.owner !== expectedIdentity) throw new WorkspaceError('登入身分不符，未切換入口；目前修改已保留，請恢復原入口或下載未儲存副本。', 409);
      key();
      if (!env.QINGBAO_ACCESS_CODE || env.QINGBAO_ACCESS_CODE.length < 16) throw new WorkspaceError('雲端登入尚未完成設定。', 503);
      if (typeof code !== 'string' || code.length > 500) throw new WorkspaceError('存取碼格式錯誤。', 400);
      const accepted = await store.mutate(data => {
        limited(data, `login:${clientBucket(request)}`, 8, 15 * 60 * 1000, '登入嘗試過於頻繁，請15分鐘後再試。');
        return equal(code, env.QINGBAO_ACCESS_CODE);
      });
      if (!accepted) throw new WorkspaceError('存取碼不正確。', 401);
      const value = { owner: store.owner, authMethod: 'code', nonce: randomBytes(24).toString('base64url'), expires: clock() + TTL };
      await store.mutate(data => {
        for (const [id, existing] of Object.entries(data.sessions)) if (existing.expires <= clock()) delete data.sessions[id];
        data.sessions[value.nonce] = { expires: value.expires, authMethod: 'code' };
        const entries = Object.keys(data.sessions); for (const id of entries.slice(0, Math.max(0, entries.length - 20))) delete data.sessions[id];
      });
      return issue(value);
    },
    async guest(request, expectedIdentity) {
      key();
      const existing = decode(request);
      const unavailable = () => new WorkspaceError('原訪客入口已無法恢復，未建立新稿庫；目前修改已保留，請先下載未儲存副本。', 409);
      if (expectedIdentity !== undefined && (existing?.role !== 'guest' || existing.owner !== expectedIdentity)) throw unavailable();
      if (existing?.role === 'guest') {
        const tenant = storeFor(existing);
        const renewed = await tenant.mutate(data => {
          const saved = data.sessions[existing.nonce];
          if (!saved || saved.expires < existing.expires || !Number.isFinite(saved.renewUntil) || saved.renewUntil <= clock()) return { unchanged: true, result: null };
          // Keep the nonce stable so parallel same-browser renewal remains idempotent.
          if (saved.expires > clock()) return { unchanged: true, result: { ...existing, expires: saved.expires } };
          const value = { ...existing, expires: clock() + TTL };
          data.sessions[value.nonce] = { expires: value.expires, renewUntil: clock() + GUEST_RENEWAL };
          return value;
        });
        if (renewed) return issue(renewed, true);
      }
      if (expectedIdentity !== undefined) throw unavailable();
      const value = { owner: `guest:${randomBytes(16).toString('hex')}`, role: 'guest', nonce: randomBytes(24).toString('base64url'), expires: clock() + TTL };
      // A bounded control index prevents anonymous Blob proliferation. It contains no drafts or keys.
      await store.mutate(data => {
        limited(data, `guest:${clientBucket(request)}`, 8, 15 * 60 * 1000, '訪客建立過於頻繁，請15分鐘後再試。');
        limited(data, 'guest:global', 20, 60 * 60 * 1000, '目前訪客人數較多，請稍後再試。');
        data.guests ||= {};
        if (Object.keys(data.guests).length >= 100) throw new WorkspaceError('訪客空間已達容量上限，請聯絡網站管理者。', 429);
        data.guests[value.owner] = { createdAt: clock() };
      });
      await storeFor(value).mutate(data => { data.sessions[value.nonce] = { expires: value.expires, renewUntil: clock() + GUEST_RENEWAL }; });
      return issue(value, true);
    },
    async register(request, username, password, expectedIdentity) {
      key(); username = usernameInput(username); passwordInput(password);
      if (expectedIdentity !== undefined) throw new WorkspaceError('帳號恢復不能建立新帳號，請登入原帳號。', 409);
      await store.mutate(data => {
        limited(data, `register:${clientBucket(request)}`, 5, 15 * 60 * 1000, '帳號建立過於頻繁，請15分鐘後再試。');
        limited(data, 'register:global', 20, 60 * 60 * 1000, '目前帳號建立較多，請稍後再試。');
      });
      const passwordHash = await hashPassword(password), id = randomBytes(16).toString('hex');
      const account = await store.mutate(data => {
        const r = registry(data), name = accountKey(`username:${username}`);
        if (r.usernames[name]) throw new WorkspaceError('此帳號名稱無法使用，請選擇其他名稱。', 409);
        if (Object.keys(r.records).length >= 500) throw new WorkspaceError('帳號空間已達容量上限，請聯絡網站管理者。', 429);
        const record = { id, owner: `member:${id}`, username, displayName: username, password: passwordHash, createdAt: clock() };
        r.records[id] = record; r.usernames[name] = id; return record;
      });
      return accountSession(account, 'password');
    },
    async passwordLogin(request, username, password, expectedIdentity) {
      key(); username = usernameInput(username); passwordInput(password);
      const account = await store.mutate(data => {
        limited(data, `password-ip:${clientBucket(request)}`, 8, 15 * 60 * 1000, '登入嘗試過於頻繁，請15分鐘後再試。');
        const r = registry(data), name = accountKey(`username:${username}`);
        limited(data, `password-name:${name}`, 8, 15 * 60 * 1000, '登入嘗試過於頻繁，請15分鐘後再試。');
        return r.records[r.usernames[name]];
      });
      if (!await verifyPassword(password, account?.password)) throw new WorkspaceError('帳號或密碼不正確。', 401);
      recovery(request, expectedIdentity, account.owner);
      return accountSession(account, 'password');
    },
    async setOwnerAccount(request, username, password) {
      await requireCodeOwner(request); username = usernameInput(username); passwordInput(password);
      const passwordHash = await hashPassword(password);
      return store.mutate(data => {
        const r = registry(data), name = accountKey(`username:${username}`), existing = r.records[r.usernames[name]];
        if (existing && existing.owner !== store.owner) throw new WorkspaceError('此帳號名稱無法使用，請選擇其他名稱。', 409);
        const previous = Object.values(r.records).find(a => a.owner === store.owner && a.username);
        if (previous && previous.username !== username) delete r.usernames[accountKey(`username:${previous.username}`)];
        const record = previous || existing || { id: randomBytes(16).toString('hex'), owner: store.owner, createdAt: clock() };
        record.username = username; record.displayName = username; record.password = passwordHash;
        for (const [nonce, saved] of Object.entries(data.sessions)) if (saved.accountId === record.id) delete data.sessions[nonce];
        r.records[record.id] = record; r.usernames[name] = record.id;
        return { username, displayName: username };
      });
    },
    async ownerAccount(request) {
      const value = await api.require(request);
      if (value.owner !== store.owner) throw new WorkspaceError('私人稿庫帳號設定僅限擁有者。', 403);
      const r = registry((await store.read()).data), record = Object.values(r.records).find(a => a.owner === store.owner && a.username);
      return record ? { username: record.username, displayName: record.displayName } : null;
    },
    recovery,
    async logout(request) {
      const value = await this.require(request);
      await storeFor(value).mutate(data => { delete data.sessions[value.nonce]; });
      return cookie('', 0);
    },
  };
  return api;
}
