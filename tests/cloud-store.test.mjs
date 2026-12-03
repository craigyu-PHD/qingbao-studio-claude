import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudStore, CloudConflict } from '../server/cloud-store.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { appendActivity } from '../server/activity.mjs';
import { fixture, prepare } from './cloud-fixture.mjs';

test('Cloud private Blob ETag prevents stale overwrite and owner snapshots remain separate', async () => {
  const f = fixture(), first = await f.store.read();
  await f.store.mutate(data => { data.limits.test = { count: 1 }; });
  await assert.rejects(f.store.write(first.data, first.etag), CloudConflict);
  const two = await f.store.read();
  await f.store.mutate(data => { data.limits.test.count++; });
  await assert.rejects(f.store.write(two.data, two.etag), CloudConflict);
  assert.equal((await f.store.read()).data.limits.test.count, 2);
  const other = new CloudStore('other-owner', { blob: f.blob });
  assert.equal((await other.read()).data.workspace, null);
});
test('Cloud prepared SQL preserves workspace revision CAS with concurrent writers and restart', async () => {
  const f = fixture(), w = await readWorkspace(f.db, f.store.owner);
  const docs = structuredClone(w.library); docs.documents[0].title = '甲稿';
  const writes = await Promise.allSettled([1,2].map(() => callWorkspaceTool(f.db, f.store.owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library: docs })));
  assert.equal(writes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(writes.find(x => x.status === 'rejected').reason.status, 409);
  const restarted = new CloudStore(f.store.owner, { blob: f.blob });
  assert.equal((await readWorkspace(restarted.database(), f.store.owner)).library.documents[0].title, '甲稿');
});
test('Cloud activity seq and pending-task SQL guard reject late progress', async () => {
  const f = fixture(), id = await prepare(f), w = await readWorkspace(f.db, f.store.owner);
  const event = { id: id + ':1', taskId: id, kind: 'progress', seq: 1, stage: 'message', summary: '公開進度', at: '2026-10-07' };
  await appendActivity(f.db, f.store.owner, w.library.activeId, event, id);
  assert.equal((await readWorkspace(f.db, f.store.owner)).activity.events.at(-1).seq, 1);
  await callWorkspaceTool(f.db, f.store.owner, 'qingbao_cancel_task', { expectedRevision: w.revision });
  await assert.rejects(appendActivity(f.db, f.store.owner, w.library.activeId, { ...event, id: id + ':2', seq: 2 }, id), /取消|完成/);
});

test('Cloud request-local GET view forbids writes and execution checkpoint mutations', async () => {
  const f=fixture(),view=f.store.readOnlySnapshot();
  await Promise.all([view.read(),view.read()]); assert.equal(f.blob.reads,1);
  await assert.rejects(view.mutate(()=>{}),/Read-only/);
  await assert.rejects(view.write({},null),/Read-only/);
  await assert.rejects(view.database().prepare('INSERT INTO qingbao_workspaces (owner,revision,data,updated_at) VALUES (?,1,?,?)').bind(f.store.owner,'{}','now').run(),/Read-only/);
});

test('Cloud CAS diagnostics expose only bounded error shape without snapshot or ETag', async () => {
  const f = fixture(), messages = [], original = console.warn;
  const stale = await f.store.read();
  await f.store.mutate(data => { data.limits.privateMarker = 'synthetic-private-marker'; });
  console.warn = message => messages.push(message);
  try {
    await assert.rejects(f.store.write(stale.data, 'W/"synthetic-secret-etag"'), CloudConflict);
  } finally { console.warn = original; }
  assert.deepEqual(JSON.parse(messages[0]), { event: 'cloud-blob-cas-conflict', errorType: 'Error', weakETag: true, existingSnapshot: true });
  assert.equal(messages.length, 1);
  assert.equal(messages.join('').includes('synthetic-secret-etag'), false);
  assert.equal(messages.join('').includes('synthetic-private-marker'), false);
});

test('Cloud private reads require identity encoding to preserve strong CAS ETag', async () => {
  let options;
  const store = new CloudStore('encoding-test', { blob: { async get(_path, received) { options = received; return null; } } });
  await store.read();
  assert.equal(options.access, 'private');
  assert.equal(options.useCache, false);
  assert.deepEqual(options.headers, { 'accept-encoding': 'identity' });
});
