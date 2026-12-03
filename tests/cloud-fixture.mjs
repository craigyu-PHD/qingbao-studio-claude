import { CloudStore } from '../server/cloud-store.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
export function memoryBlob() {
  const blobs = new Map(); let version = 0;
  return {
    blobs, reads: 0,
    async get(path, options) {
      this.reads++;
      if (options.access !== 'private' || options.useCache !== false || options.headers?.['accept-encoding'] !== 'identity') throw Error('Unsafe Blob read');
      const value = blobs.get(path); if (!value) return null;
      return { statusCode: 200, stream: new Response(value.body).body, blob: { etag: value.etag, size: Buffer.byteLength(value.body) } };
    },
    async put(path, body, options) {
      if (options.access !== 'private' || options.addRandomSuffix !== false) throw Error('Unsafe Blob write');
      const previous = blobs.get(path);
      if (options.ifMatch ? previous?.etag !== options.ifMatch : previous) { const error = Error('Precondition failed'); error.status = 412; throw error; }
      const value = { body, etag: `"version-${++version}"` }; blobs.set(path, value); return { etag: value.etag };
    },
  };
}
export const syntheticEnv = () => ({ QINGBAO_ACCESS_CODE: 'synthetic-access-code-for-isolated-test', QINGBAO_SESSION_SECRET: 'synthetic-session-secret-0123456789abcdef', QINGBAO_PROVIDER_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'), FREE_TIER_CONFIRMED: '1', GEMINI_API_KEY: 'synthetic-provider-key' });
export function fixture() { const blob = memoryBlob(), store = new CloudStore('isolated-cloud-owner', { blob }); return { blob, store, db: store.database(), environment: syntheticEnv() }; }
export async function prepare(f, action = 'discuss', feedback = '請說明目前稿件狀態') {
  const w = await readWorkspace(f.db, f.store.owner);
  return (await callWorkspaceTool(f.db, f.store.owner, 'qingbao_prepare_task', { expectedRevision: w.revision, documentId: w.library.activeId, action, feedback })).structuredContent.pendingTask.id;
}
export function scheduler() {
  const promises = [];
  return { promises, schedule(promise) { promises.push(promise); }, async settle() { await Promise.all(promises); } };
}
