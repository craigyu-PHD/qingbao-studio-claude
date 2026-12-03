import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as core from '../src/lib/core.mjs';
import * as interaction from '../src/lib/interaction.mjs';
import * as workflow from '../src/lib/workflow-state.mjs';
import * as jobs from '../src/lib/job-presentation.mjs';

// Exercise the real hook's state transitions with a controlled hook scheduler and transport.
// No live account, browser storage, manuscript, timers, or model endpoint is used.
const source = (await readFile(new URL('../src/lib/useWorkspace.jsx', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?;\n/gm, '').replace('export function useWorkspace', 'function useWorkspace');
const settle = () => new Promise(resolve => setImmediate(resolve));
function workspaceHarness({ cloud = false } = {}) {
  const document = { ...core.makeDoc(), title: '隔離測試稿', collaboration: workflow.emptyWorkflow() };
  let workspace = { revision: 1, library: { schemaVersion: 1, activeId: document.id, documents: [document] }, pending: null, activity: { version: 1, events: [] }, lastResponse: null };
  let currentJob = null, nextFailure = null, saveFailure = null, refreshReads = 0, stateIndex = 0, refIndex = 0, effectIndex = 0, timerId = 0;
  const states = [], refs = [], effects = [], timers = new Map(), listeners = new Map(), storage = new Map();
  const surface = { visibilityState: 'visible', addEventListener(name, callback) { listeners.set(name, callback); }, removeEventListener(name) { listeners.delete(name); } };
  const transport = async name => {
    if (name === 'qingbao_refresh_workspace') { refreshReads++; if (nextFailure) throw nextFailure; }
    if (name === 'qingbao_save_workspace') {
      if (saveFailure) throw saveFailure;
      throw Error('An unexpected write must fail this read-focused fixture');
    }
    return { _meta: { workspace: structuredClone(workspace) } };
  };
  const context = vm.createContext({
    ...core, ...interaction, ...workflow, ...jobs, cloud,
    getHostIdentity: () => cloud ? { id: 'synthetic-member', role: 'member' } : null,
    recoveryStorageKey: () => 'synthetic-recovery', recoveryStorageKeys: () => ['synthetic-recovery'], readRecovery: () => null,
    callTool: transport, initializeHost: async () => {}, onToolResult: () => () => {},
    workspaceOf: result => result?._meta?.workspace || null, getJobs: async () => ({current: structuredClone(currentJob)}),
    updateContext() {}, getProviders() {}, saveProviders() {}, cancelJob() {}, resumeJob() {}, sendTaskMessage() {},
    window: surface, document: surface, localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id; }, clearTimeout(id) { timers.delete(id); },
    useState(initial) { const i = stateIndex++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; },
    useRef(initial) { return refs[refIndex++] ||= { current: initial }; },
    useEffect(callback, dependencies) {
      const i = effectIndex++, previous = effects[i];
      if (!previous || dependencies.some((item, j) => !Object.is(item, previous.dependencies[j]))) {
        effects[i] = { dependencies, callback, cleanup: previous?.cleanup, pending: true };
      }
    },
  });
  vm.runInContext(source, context);
  function render() {
    stateIndex = refIndex = effectIndex = 0;
    const state = vm.runInContext('useWorkspace()', context);
    for (const effect of effects) if (effect.pending) { effect.pending = false; effect.cleanup?.(); effect.cleanup = effect.callback(); }
    return state;
  }
  return {
    render, timers, listeners, storage,
    get workspace() { return workspace; }, set workspace(value) { workspace = value; },
    set job(value) { currentJob = value; }, set failure(value) { nextFailure = value; }, set saveFailure(value) { saveFailure = value; },
    get refreshReads() { return refreshReads; },
    unmount() { for (const effect of effects) effect.cleanup?.(); },
  };
}
async function ready(options) { const h = workspaceHarness(options); h.render(); await settle(); h.render(); return h; }

test('短暫斷線後成功刷新恢復操作，過期網路提示清除且稿件不變', async t => {
  const h = await ready({ cloud: true }); t.after(() => h.unmount());
  const before = structuredClone(h.render().library);
  h.failure = Object.assign(Error('合成網路中斷'), { code: 'CLOUD_UNCONFIRMED' });
  await assert.rejects(h.render().refresh(), /合成網路中斷/);
  assert.equal(h.render().connected, false); assert.equal(h.render().storageError, '合成網路中斷');
  h.failure = null;
  await h.render().refresh();
  assert.equal(h.render().connected, true); assert.equal(h.render().storageError, '');
  assert.deepEqual(h.render().library, before);
});

test('成功刷新不能清除未儲存衝突、解除blocked或覆寫緊急副本', async t => {
  const h = await ready(); t.after(() => h.unmount());
  h.render().updateDoc({ body: '合成未儲存輸入' });
  h.saveFailure = Error('合成儲存衝突');
  await assert.rejects(h.render().flush(), /合成儲存衝突/);
  const recovery = h.storage.get('synthetic-recovery');
  h.failure = Object.assign(Error('後續網路中斷'), { code: 'LOCAL_UNCONFIRMED' });
  await assert.rejects(h.render().refresh(), /後續網路中斷/);
  h.failure = null; await h.render().refresh();
  assert.equal(h.render().saveState, 'blocked'); assert.equal(h.render().storageError, '合成儲存衝突');
  assert.equal(h.render().doc.body, '合成未儲存輸入'); assert.equal(h.storage.get('synthetic-recovery'), recovery);
});

test('同revision/activity不重建狀態；新活動、metadata與切換稿件仍回填', async t => {
  const h = await ready(); t.after(() => h.unmount());
  h.workspace = { ...h.workspace, lastResponse: { documentId: h.workspace.library.activeId, taskId: 'synthetic-task', text: '合成回覆', meta: { status: 'pending' } } };
  await h.render().refresh(); const before = h.render();
  await h.render().refresh(); const unchanged = h.render();
  assert.equal(unchanged.activity, before.activity); assert.equal(unchanged.lastResponse, before.lastResponse); assert.equal(unchanged.library, before.library);
  h.workspace.lastResponse.meta.status = 'review';
  h.workspace.activity = { version: 2, events: [{ id: 'synthetic-event', summary: '合成進度' }] };
  await h.render().refresh();
  assert.notEqual(h.render().activity, before.activity); assert.equal(h.render().lastResponse.meta.status, 'review');
  const second = { ...core.makeDoc(), title: '第二篇隔離稿', collaboration: workflow.emptyWorkflow() };
  h.workspace = { ...h.workspace, revision: 2, library: { ...h.workspace.library, activeId: second.id, documents: [second, ...h.workspace.library.documents] }, activity: {version: 1, events: []} };
  await h.render().refresh(); assert.equal(h.render().doc.id, second.id); assert.equal(h.render().activity.documentId, second.id);
});

test('本機空閒15秒、執行1秒、暫停回15秒，focus立即同步；雲端保留60/5秒', async t => {
  for (const cloud of [false, true]) {
    const h = await ready({cloud}); t.after(() => h.unmount());
    const delay = () => [...h.timers.values()].find(timer => timer.delay !== 600)?.delay;
    assert.equal(delay(), cloud ? 60000 : 15000);
    const count = h.refreshReads;
    h.listeners.get('focus')(); await settle(); assert.equal(h.refreshReads, count + 1);
    h.workspace = { ...h.workspace, revision: 2, pending: {id:'synthetic-task', documentId:h.workspace.library.activeId, action:'outline'} };
    h.job = {id:'synthetic-job', taskId:'synthetic-task', status:'running'};
    await h.render().refresh(); h.render(); assert.equal(delay(), cloud ? 5000 : 1000);
    h.job = {id:'synthetic-job', taskId:'synthetic-task', status:'paused'};
    await h.render().refresh(); h.render(); assert.equal(delay(), cloud ? 60000 : 15000);
  }
});
