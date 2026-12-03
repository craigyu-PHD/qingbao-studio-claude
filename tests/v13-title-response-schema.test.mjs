import test from 'node:test';
import assert from 'node:assert/strict';
import * as collaboration from '../src/lib/collaboration.mjs';
import { generate, PROVIDERS, ProviderError } from '../server/providers.mjs';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { JobRunner } from '../server/jobs.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { briefSignature, topicSignature } from '../src/lib/workflow-state.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';

const titles = ['中共調整政策 檢查操作條件', '官方部署工具 中方核對結果', '政策成本攀升 中共資源受限', '中方治理承壓 回饋機制待查', '檢視中共政策 核對公開證據'];
const pairs = values => values.map(value => { const [left, right] = value.split(' '); return { left: Array.from(left), right: Array.from(right) }; });
const initial = { ...outlineFixture, titles: ['短'], sectionHeadings: titles.slice(0, 4) };
const reply = value => ({ text: JSON.stringify(value), sources: [], searched: false, model: 'synthetic' });
const response = value => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }));
const makeSchema = (material = {}, plan = initial) => collaboration.planningTitleRepairResponseSchema(material, plan);
function inspectSchema(schema) {
  assert.equal(schema.type, 'object'); assert.equal(schema.additionalProperties, false); assert.deepEqual(schema.required, ['titles']);
  const list = schema.properties.titles;
  assert.equal(list.minItems, 5); assert.equal(list.maxItems, 5); assert.equal(list.items.type, 'object');
  assert.equal(list.items.additionalProperties, false); assert.deepEqual(list.items.required, ['left', 'right']);
  for (const side of ['left', 'right']) {
    assert.equal(list.items.properties[side].minItems, 6); assert.equal(list.items.properties[side].maxItems, 6);
    assert.deepEqual(list.items.properties[side].items, { $ref: '#/$defs/character' });
  }
  const chars = schema.$defs.character.enum;
  assert.ok(chars.length > 0 && chars.length <= 1024); assert.equal(new Set(chars).size, chars.length);
  assert.ok(chars.every(char => Array.from(char).length === 1 && /^[\p{L}\p{N}]$/u.test(char)));
  assert.doesNotMatch(JSON.stringify(schema), /minLength|maxLength|pattern/);
}
async function until(check) {
  for (let i = 0; i < 600; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 2)); }
  throw Error('synthetic title schema runner did not settle');
}
async function setup(kind, options = {}) {
  const cloud = kind === 'cloud', f = cloud ? fixture() : null, s = cloud ? scheduler() : null;
  const db = cloud ? f.db : localDatabase(), owner = cloud ? f.store.owner : 'standalone-owner';
  const d = { ...approvedFixture({ quality: false }), column: options.column || '兩岸論壇', body: '' };
  d.collaboration.briefApproved = briefSignature(d); d.collaboration.topicApproved = topicSignature(d);
  const w = await readWorkspace(db, owner);
  await callWorkspaceTool(db, owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library: { ...w.library, activeId: d.id, documents: [d] } });
  const fresh = await readWorkspace(db, owner);
  const task = (await callWorkspaceTool(db, owner, 'qingbao_prepare_task', { expectedRevision: fresh.revision, documentId: d.id, action: 'outline' })).structuredContent.pendingTask.id;
  const runner = new (cloud ? CloudJobRunner : JobRunner)(cloud ? f.store : db, {
    version: 0, orderedIds: () => ['gemini', 'groq'], eligible: id => options.relay ? ['gemini', 'groq'].includes(id) : id === 'gemini', credentials: () => ({ key: 'PRIVATE_SYNTHETIC_TITLE_SCHEMA_KEY' }),
  }, { ...(cloud ? { schedule: s.schedule } : {}), ...options });
  return { db, owner, runner, task, settle: () => cloud ? s.settle() : until(() => !runner.active.size), close: () => { if (!cloud) db.close(); } };
}

test('title repair schema constrains five character-object titles to exactly6+6 without unsupported keywords', () => {
  const schema = makeSchema({ topic: '中𠀀事件', body: '爩', keys: { gemini: '龘' }, sources: [{ title: '公開來源', excerpt: '獨立證據' }] });
  inspectSchema(schema); assert.ok(schema.$defs.character.enum.includes('𠀀')); assert.ok(schema.$defs.character.enum.includes('獨'));
  assert.ok(!schema.$defs.character.enum.includes('爩')); assert.ok(!schema.$defs.character.enum.includes('龘'));
  assert.deepEqual(schema.$defs, collaboration.planningHeadingRepairResponseSchema({ topic: '中𠀀事件', sources: [{ title: '公開來源', excerpt: '獨立證據' }] }, initial).$defs);
});
test('title repair vocabulary remains bounded and selected material takes precedence over fallback', () => {
  const topic = Array.from({ length: 1500 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join(''), schema = makeSchema({ topic }, {});
  inspectSchema(schema); assert.deepEqual(schema.$defs.character.enum, Array.from(topic).slice(0, 1024));
});
test('native Gemini adapter sends counted title responseJsonSchema with no plain-string title schema', async () => {
  let body; const schema = makeSchema();
  await generate('gemini', 'PRIVATE_SYNTHETIC_TITLE_SCHEMA_KEY', 'synthetic-title-repair', { responseSchema: schema, fetchImpl: async (_url, options) => { body = JSON.parse(options.body); return response({ titles: pairs(titles) }); } });
  assert.deepEqual(body.generationConfig.responseJsonSchema, schema); assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.generationConfig.responseSchema, undefined); assert.doesNotMatch(JSON.stringify(body), /PRIVATE_SYNTHETIC_TITLE_SCHEMA_KEY/);
});
for (const kind of ['cloud', 'local']) {
  test(`v13 ${kind} native adapter applies title schema only to repair and preserves the complete plan and author gates`, async () => {
    const bodies = [], f = await setup(kind, { generateImpl: generate, fetchImpl: async (_url, options) => { const body = JSON.parse(options.body); bodies.push(body); return response(bodies.length === 1 ? initial : { titles: pairs(titles) }); } });
    try {
      await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
      assert.equal(done.status, 'complete'); assert.equal(bodies.length, 2); assert.equal(bodies[0].generationConfig.responseJsonSchema, undefined);
      assert.match(bodies[0].contents[0].parts[0].text, /<outline_result_schema>/); inspectSchema(bodies[1].generationConfig.responseJsonSchema);
      assert.match(bodies[1].contents[0].parts[0].text, /本次.*6＋6/); assert.match(bodies[1].contents[0].parts[0].text, /五個|5個/);
      assert.equal(bodies[1].generationConfig.maxOutputTokens, 2048); assert.equal(done.retry.titleAttempts, 1);
      const d = (await readWorkspace(f.db, f.owner)).library.documents[0];
      assert.equal(d.title, titles[0]); assert.deepEqual(d.titles, titles); assert.deepEqual(d.sectionHeadings, initial.sectionHeadings);
      assert.deepEqual(d.outline.map(({ id, ...note }) => note), initial.outline); assert.equal(d.body, '');
      assert.equal(d.collaboration.outlineApproved, ''); assert.equal(d.collaboration.finalAccepted, '');
      assert.doesNotMatch(JSON.stringify(done), /PRIVATE_SYNTHETIC_TITLE_SCHEMA_KEY|responseJsonSchema|\$defs/);
    } finally { f.close(); }
  });
  test(`v13 ${kind} schema cannot bypass invalid fourth/fifth8+8 titles and repair remains finite with checkpoint`, async () => {
    const options = [], bad = pairs([...titles.slice(0, 3), '中共政策調整方向 檢查公開資料條件', '中共文藝政治動員 核對公开證據來源']);
    const f = await setup(kind, { generateImpl: async (_id, _key, _input, opts) => { options.push(opts); return reply(options.length === 1 ? initial : { titles: bad }); } });
    try {
      await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current();
      assert.equal(options.length, 2); inspectSchema(options[1].responseSchema); assert.equal(failed.status, 'failed');
      assert.equal(failed.retry.titleAttempts, 1); assert.equal(failed.retry.titleMaxAttempts, 1); assert.equal(failed.canResume, true);
      assert.deepEqual(failed.validationFailure.titles.slice(3).map(item => item.structure), [{ left: 8, right: 8 }, { left: 8, right: 8 }]);
      assert.ok(failed.validationFailure.titles.slice(3).every(item => item.issues.some(issue => issue.code === 'planning-title-repair-meter')));
      assert.equal(failed.validationFailure.phase, 'repair'); assert.deepEqual(failed.planningPreview.outline, initial.outline);
      assert.deepEqual(failed.planningPreview.sectionHeadings, initial.sectionHeadings); assert.equal((await readWorkspace(f.db, f.owner)).pending.id, f.task);
      assert.equal((await readWorkspace(f.db, f.owner)).library.documents[0].body, '');
    } finally { f.close(); }
  });
  test(`v13 ${kind} title schema relay stays on the same task and never forwards Gemini schema to Groq`, async () => {
    const calls = [], f = await setup(kind, { relay: true, generateImpl: async (id, _key, _input, options) => { calls.push({ id, options }); if (calls.length === 1) return reply(initial); if (id === 'gemini') throw new ProviderError('PRIVATE_SYNTHETIC_TITLE_ERROR', 429, 30000); return reply({ titles: pairs(titles) }); } });
    try {
      await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
      assert.deepEqual(calls.map(call => call.id), ['gemini', 'gemini', 'groq']); inspectSchema(calls[1].options.responseSchema);
      assert.equal(calls[2].options.responseSchema, undefined); assert.equal(done.status, 'complete'); assert.equal(done.taskId, f.task);
      assert.equal(done.model, PROVIDERS.groq.model); assert.doesNotMatch(JSON.stringify(done), /PRIVATE_SYNTHETIC_TITLE/);
    } finally { f.close(); }
  });
  test(`v13 ${kind} cancelled title schema repair rejects a late response without modifying author document`, async () => {
    let calls = 0, release, options; const f = await setup(kind, { generateImpl: async (_id, _key, _input, opts) => { if (++calls === 1) return reply(initial); options = opts; return new Promise(resolve => { release = resolve; }); } });
    try {
      const before = (await readWorkspace(f.db, f.owner)).library.documents[0], job = await f.runner.create(f.task);
      await until(() => calls === 2); await f.runner.cancel(job.id); release(reply({ titles: pairs(titles) })); await f.settle();
      inspectSchema(options.responseSchema); assert.equal((await f.runner.current()).status, 'cancelled');
      assert.deepEqual((await readWorkspace(f.db, f.owner)).library.documents[0], before);
    } finally { f.close(); }
  });
  test(`v13 ${kind} international title repair preserves complete strings without imposing counted schema`, async () => {
    const options = [], f = await setup(kind, { column: '國際瞭望', generateImpl: async (_id, _key, _input, opts) => { options.push(opts); return reply(options.length === 1 ? { ...initial, titles: [' '] } : { titles: ['國際公開資料分析'] }); } });
    try {
      await f.runner.create(f.task); await f.settle(); assert.equal((await f.runner.current()).status, 'complete');
      assert.equal(options.length, 2); assert.equal(options[1].responseSchema, undefined);
      assert.equal((await readWorkspace(f.db, f.owner)).library.documents[0].title, '國際公開資料分析');
    } finally { f.close(); }
  });
}
