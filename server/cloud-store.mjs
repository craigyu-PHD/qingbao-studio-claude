import { get, put, BlobError, BlobAccessError, BlobStoreNotFoundError, BlobStoreSuspendedError, BlobServiceNotAvailable, BlobServiceRateLimited, BlobRequestAbortedError, BlobPreconditionFailedError } from '@vercel/blob';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { WorkspaceError } from './workspace.mjs';

const empty = () => ({ schemaVersion: 1, workspace: null, activity: [], jobs: {}, currentJob: null, providers: null, sessions: {}, limits: {} });
const MAX_BYTES = 16 * 1024 * 1024;
export class CloudConflict extends WorkspaceError {
  constructor(message = '資料已由另一個請求更新，請重新載入後重試。') { super(message, 409); }
}
export class CloudLeaseLost extends CloudConflict {
  constructor() { super('任務已停止或由其他執行器接手，晚到結果未保存。'); }
}
const conflict = e => e instanceof BlobPreconditionFailedError || e?.name === 'BlobPreconditionFailedError' || e?.status === 412 || /already exists|already_exists/i.test(e?.message || '');

// SDK 2.8.1 get() reports non-404 HTTP failures as a plain BlobError; put()
// uses typed errors. Expose only a fixed category/stage, never raw SDK text.
function storageError(error, stage) {
  const known = [
    [BlobAccessError, 'ACCESS_DENIED', '私有稿庫存取遭儲存服務拒絕，請管理者核對儲存授權。'],
    [BlobStoreNotFoundError, 'STORE_NOT_FOUND', '儲存服務找不到設定的私有稿庫，請管理者核對儲存連結。'],
    [BlobStoreSuspendedError, 'STORE_SUSPENDED', '私有稿庫儲存服務已暫停，請管理者查核平台狀態與原因。'],
    [BlobServiceNotAvailable, 'SERVICE_UNAVAILABLE', '私有稿庫儲存服務暫時無法使用，請稍後重試。'],
    [BlobServiceRateLimited, 'RATE_LIMITED', '私有稿庫儲存服務暫時限制請求頻率，請稍後重試。'],
    [BlobRequestAbortedError, 'ABORTED', '私有稿庫儲存請求已中止，請稍後重試。'],
  ];
  let detail = known.find(([type]) => error instanceof type)?.slice(1);
  if (!detail && error instanceof BlobError) {
    const status = /^Vercel Blob: Failed to fetch blob: ([45]\d\d)(?:\s|$)/.exec(error.message)?.[1];
    if (status) detail = [`HTTP_${status}`, `私有稿庫讀取收到儲存服務 HTTP ${status}，請管理者核對平台狀態；原因尚待查核。`];
    else if (/^Vercel Blob: (?:No blob credentials found\.|No read-write token found\.|Invalid token: unable to extract store ID|oidcToken was passed, but no storeId was found\.)/.test(error.message)) detail = ['CONFIGURATION', '私有稿庫儲存授權設定不完整，請管理者核對部署設定。'];
    else detail = ['SDK_ERROR', '私有稿庫儲存介面無法完成請求，請管理者查核服務設定。'];
  }
  if (!detail && ['AbortError', 'TimeoutError'].includes(error?.name)) detail = ['ABORTED', '私有稿庫儲存請求已中止或逾時，請稍後重試。'];
  if (!detail && ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET'].includes(error?.cause?.code || error?.code)) detail = ['NETWORK', '無法連線至私有稿庫儲存服務，請稍後重試。'];
  return detail ? new WorkspaceError(`[BLOB_${stage}_${detail[0]}] ${detail[1]}`, 503) : error;
}

/** One private owner snapshot; CAS covers jobs, workspace revisions and activity together. */
export class CloudStore {
  constructor(owner = 'cloud-owner', { blob = { get, put }, prefix = 'qingbao/v11', maxBytes = MAX_BYTES } = {}) {
    this.owner = owner;
    this.blob = blob;
    this.prefix = prefix;
    this.maxBytes = maxBytes;
    this.isGuest = /^guest:[a-f\d]{32}$/.test(owner);
    this.isMember = /^member:[a-f\d]{32}$/.test(owner);
    this.isRestricted = this.isGuest || this.isMember;
    this.pathname = `${prefix}/${createHash('sha256').update(owner).digest('hex')}.json`;
  }
  /** Server-derived tenant only; inherit the private Blob adapter and namespace, never its data. */
  forkGuest(tenant) {
    if (!/^guest:[a-f\d]{32}$/.test(tenant)) throw new WorkspaceError('訪客識別格式錯誤。', 401);
    return new CloudStore(tenant, { blob: this.blob, prefix: this.prefix, maxBytes: 4 * 1024 * 1024 });
  }
  forkMember(tenant) {
    if (!/^member:[a-f\d]{32}$/.test(tenant)) throw new WorkspaceError('帳號識別格式錯誤。', 401);
    return new CloudStore(tenant, { blob: this.blob, prefix: this.prefix, maxBytes: 4 * 1024 * 1024 });
  }
  async read() {
    // Compressed responses have weak transport ETags that cannot satisfy Blob ifMatch.
    let response;
    try { response = await this.blob.get(this.pathname, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } }); }
    catch (error) { throw storageError(error, 'READ'); }
    if (!response) return { data: empty(), etag: null };
    if (response.statusCode !== 200 || !response.stream || !response.blob?.etag) throw new WorkspaceError('私有儲存回應不完整，未寫入任何資料。', 503);
    if (response.blob.size > this.maxBytes) throw new WorkspaceError('雲端工作資料超過容量，請先備份。', 413);
    let text;
    try { text = await new Response(response.stream).text(); }
    catch (error) { throw storageError(error, 'READ'); }
    if (Buffer.byteLength(text) > this.maxBytes) throw new WorkspaceError('雲端工作資料超過容量，請先備份。', 413);
    let data;
    try { data = JSON.parse(text); }
    catch { throw new WorkspaceError('[BLOB_READ_INVALID_JSON] 私有稿庫資料格式需要人工檢查，未覆寫。', 503); }
    if (data.schemaVersion !== 1 || !data.jobs || !Array.isArray(data.activity) || !data.sessions) throw new WorkspaceError('雲端工作資料格式需要人工檢查，未覆寫。', 503);
    return { data, etag: response.blob.etag };
  }
  async write(data, etag) {
    const body = JSON.stringify(data);
    if (Buffer.byteLength(body) > this.maxBytes) throw new WorkspaceError('雲端工作資料超過容量，請先備份。', 413);
    try {
      return await this.blob.put(this.pathname, body, { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60, ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }) });
    } catch (error) {
      if (conflict(error)) {
        // Bounded operational metadata only; never include the ETag, URL or snapshot.
        console.warn(JSON.stringify({ event: 'cloud-blob-cas-conflict', errorType: error?.name || 'unknown', weakETag: !!etag?.startsWith('W/'), existingSnapshot: !!etag }));
        throw new CloudConflict();
      }
      throw storageError(error, 'WRITE');
    }
  }
  async mutate(fn, { attempts = 5 } = {}) {
    for (let i = 0; i < attempts; i++) {
      const snapshot = await this.read();
      const value = await fn(snapshot.data);
      if (value?.unchanged) return value.result;
      try { await this.write(snapshot.data, snapshot.etag); return value; }
      catch (error) { if (!(error instanceof CloudConflict) || i === attempts - 1) throw error; }
    }
  }
  /** Request-local view for authenticated GETs only. No mutations or job execution allowed. */
  readOnlySnapshot() {
    const source = this, view = Object.create(this);
    let snapshot;
    view.read = () => snapshot ||= source.read();
    view.mutate = async () => { throw new Error('Read-only request snapshot cannot mutate'); };
    view.write = async () => { throw new Error('Read-only request snapshot cannot write'); };
    return view;
  }
  database(guard = null) {
    const store = this;
    const open = data => {
      const db = new DatabaseSync(':memory:');
      db.exec('CREATE TABLE qingbao_workspaces (owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE qingbao_activity (owner TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(owner,document_id));');
      if (data.workspace) { const w = data.workspace; db.prepare('INSERT INTO qingbao_workspaces VALUES (?,?,?,?)').run(store.owner, w.revision, w.data, w.updated_at); }
      const insert = db.prepare('INSERT INTO qingbao_activity VALUES (?,?,?,?)');
      for (const row of data.activity) insert.run(store.owner, row.document_id, row.version, row.data);
      return db;
    };
    return {
      prepare(sql) {
        if (!/^\s*(SELECT|INSERT|UPDATE)\b/i.test(sql) || !/qingbao_(workspaces|activity)/.test(sql)) throw new Error('Unsupported cloud workspace SQL');
        return { bind(...args) { return {
          async first() { const { data } = await store.read(); const db = open(data); try { return db.prepare(sql).get(...args) || null; } finally { db.close(); } },
          async run() {
            return store.mutate(data => {
              if (guard) guard(data);
              const db = open(data);
              try {
                const changes = Number(db.prepare(sql).run(...args).changes);
                if (!changes) return { unchanged: true, result: { meta: { changes: 0 } } };
                data.workspace = db.prepare('SELECT revision,data,updated_at FROM qingbao_workspaces WHERE owner=?').get(store.owner) || null;
                data.activity = db.prepare('SELECT document_id,version,data FROM qingbao_activity WHERE owner=?').all(store.owner);
                return { meta: { changes } };
              } finally { db.close(); }
            });
          },
        }; } };
      },
    };
  }
}
