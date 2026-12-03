import test from 'node:test';
import assert from 'node:assert/strict';
import * as collaboration from '../src/lib/collaboration.mjs';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { JobRunner } from '../server/jobs.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { briefSignature, topicSignature } from '../src/lib/workflow-state.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';
const pair = (left = '中文文件交換', right = '檢視格式邊界') => ({ left: Array.from(left), right: Array.from(right) });
const payload = (...titles) => ({ titles });
const parse = value => collaboration.parsePlanningTitleRepair(value, '兩岸論壇');
const reply = value => ({ text: JSON.stringify(value), model: 'synthetic', sources: [], searched: false });
const providers = { version: 0, eligible: id => id === 'gemini', credentials: () => ({ key: 'synthetic' }) };
const initial = { ...outlineFixture, titles: ['短'], sectionHeadings: outlineFixture.sectionHeadings.map(x => '中' + x.slice(1)) };
async function until(check) { for (let i = 0; i < 500; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 2)); } throw Error('synthetic runner did not settle'); }
async function setup(kind, generateImpl) {
  const cloud = kind === 'cloud', f = cloud ? fixture() : null, s = cloud ? scheduler() : null;
  const db = cloud ? f.db : localDatabase(), owner = cloud ? f.store.owner : 'standalone-owner';
  const d = { ...approvedFixture({ quality: false }), column: '兩岸論壇', body: '' };
  d.collaboration.briefApproved = briefSignature(d); d.collaboration.topicApproved = topicSignature(d);
  const w = await readWorkspace(db, owner);
  await callWorkspaceTool(db, owner, 'qingbao_save_workspace', { expectedRevision: w.revision, library: { ...w.library, activeId: d.id, documents: [d] } });
  const fresh = await readWorkspace(db, owner);
  const task = (await callWorkspaceTool(db, owner, 'qingbao_prepare_task', { expectedRevision: fresh.revision, documentId: d.id, action: 'outline' })).structuredContent.pendingTask.id;
  const runner = new (cloud ? CloudJobRunner : JobRunner)(cloud ? f.store : db, providers, { ...(cloud ? { schedule: s.schedule } : {}), generateImpl });
  return { db, owner, runner, task, settle: () => cloud ? s.settle() : until(() => !runner.active.size), close: () => { if (!cloud) db.close(); } };
}

test('counted title helper exactly joins six/seven Unicode characters without changing source tokens', () => {
  const value = payload(pair(), pair('中共政策新方向', '配套措施待調整'), pair('中𠀀文件交換'));
  const before = structuredClone(value), parsed = parse(value);
  assert.deepEqual(parsed.titles, ['中文文件交換 檢視格式邊界', '中共政策新方向 配套措施待調整', '中𠀀文件交換 檢視格式邊界']);
  assert.deepEqual(value, before); assert.ok(parsed.diagnostics.every(x => x.issues.length === 0));
});
const invalid = [
 ['five characters', payload(pair('中文件交換')), 'planning-title-repair-meter'],
 ['eight characters cannot be truncated', payload(pair('中文文件交換界線')), 'planning-title-repair-meter'],
 ['six and seven cannot be padded', payload(pair('中文文件交換', '配套措施待調整')), 'planning-title-repair-meter'],
 ['multi-character token cannot be split', payload({ left: ['中文','文','件','交','換','中'], right: pair().right }), 'planning-title-repair-token'],
 ['whitespace token cannot be filtered', payload({ left: ['中',' ','文','件','交','換'], right: pair().right }), 'planning-title-repair-token'],
 ['punctuation token cannot be filtered', payload({ left: ['中','：','文','件','交','換'], right: pair().right }), 'planning-title-repair-token'],
 ['newline inside token', payload({ left: ['中\n','文','文','件','交','換'], right: pair().right }), 'planning-title-repair-token'],
 ['extra left/right field', payload({ ...pair(), count: 6 }), 'planning-title-repair-shape'],
 ['missing right field', payload({ left: pair().left }), 'planning-title-repair-shape'],
 ['extra result field cannot overwrite outline', { ...payload(pair()), outline: [] }, 'planning-title-repair-shape'],
 ['empty title set cannot be filled', payload(), 'planning-title-repair-shape'],
 ['six titles cannot be filtered', payload(...Array.from({ length: 6 }, () => pair())), 'planning-title-repair-shape'],
 ['no 中 after join', payload(pair('建立文件流程')), 'planning-title-rule'],
 ['banned 台灣 after join', payload(pair('中共台灣政策')), 'planning-title-rule'],
 ['banned 臺灣 after join', payload(pair('中共臺灣政策')), 'planning-title-rule'],
 ['banned 我國 after join', payload(pair('中共我國政策')), 'planning-title-rule'],
 ['banned 國軍 after join', payload(pair('中共國軍政策')), 'planning-title-rule'],
];
for (const [name, value, code] of invalid) test(`counted title helper rejects ${name} and retains code/count diagnostics`, () => {
 const before = structuredClone(value); assert.throws(() => parse(value), error => {
   assert.ok(error.titleDiagnostics.some(x => x.issues.some(issue => issue.code === code)), JSON.stringify(error.titleDiagnostics));
   assert.doesNotMatch(JSON.stringify(error.titleDiagnostics), /synthetic|untrusted|prompt|credentials/); return true;
 }); assert.deepEqual(value, before);
});
test('counted title helper preserves string repair compatibility and international titles without imposing meter', () => {
 assert.deepEqual(parse(payload('中文文件交換 檢視格式邊界')).titles, ['中文文件交換 檢視格式邊界']);
 assert.deepEqual(collaboration.parsePlanningTitleRepair(payload('國際公開資料分析'), '國際瞭望').titles, ['國際公開資料分析']);
 assert.throws(() => collaboration.parsePlanningTitleRepair(payload(pair()), '國際瞭望'));
 assert.throws(() => parse(payload('中文文件交換：檢視格式邊界')));
 assert.throws(() => parse(payload('中文文件交換？檢視格式邊界')));
});

test('joined counted titles still pass the unchanged full plan source/eight-note/headings validator', () => {
 const d = { ...approvedFixture({quality:false}), column:'兩岸論壇' }, titles = parse(payload(pair())).titles;
 const plan = { ...initial, titles };
 assert.deepEqual(collaboration.validatePlanningResult(d,plan).titles,titles);
 assert.throws(() => collaboration.validatePlanningResult(d,{...plan,outline:plan.outline.slice(0,7)}));
 assert.throws(() => collaboration.validatePlanningResult(d,{...plan,sectionHeadings:['不合格']}));
 assert.throws(() => collaboration.validatePlanningResult(d,{...plan,claims:plan.claims.map(x=>({...x,sourceUrls:['https://unobserved.invalid/source']}))}));
 assert.throws(() => parse({titles:Array(1)}));
});

for (const kind of ['cloud', 'local']) {
 test(`v13 ${kind} counted title repair joins exact tokens and preserves full plan and author gates`, async () => {
  const inputs = [], titles = [pair(), pair('中共政策新方向', '配套措施待調整')];
  const f = await setup(kind, async (_id, _key, input) => { inputs.push(input); return reply(inputs.length === 1 ? initial : payload(...titles)); });
  try { await f.runner.create(f.task); await f.settle(); const done = await f.runner.current();
   assert.equal(done.status, 'complete'); assert.equal(inputs.length, 2); assert.match(inputs[1], /只修 titles/); assert.match(inputs[1], /逐字/); assert.match(inputs[1], /"index":1/); assert.match(inputs[1], /"left":1,"right":0/); assert.match(inputs[1], /"left":\[/); assert.match(inputs[1], /不能截斷|不得截斷/); const example = JSON.parse(inputs[1].match(/格式學習例[^：]*：(.*)\u3002每個題目物件/u)[1]); assert.deepEqual(parse(example).diagnostics.map(x=>x.structure),[{left:6,right:6},{left:7,right:7}]);
   const d = (await readWorkspace(f.db, f.owner)).library.documents[0]; assert.equal(d.title, '中文文件交換 檢視格式邊界'); assert.deepEqual(d.sectionHeadings, initial.sectionHeadings); assert.deepEqual(d.outline.map(({id,...value}) => value), initial.outline); assert.deepEqual(d.claims.map(({id,sourceIds,...value}) => ({ ...value, sourceUrls: sourceIds.map(sourceId => d.sources.find(source => source.id === sourceId).url) })), initial.claims); assert.equal(d.body, ''); assert.equal(d.collaboration.outlineApproved, ''); assert.equal(d.collaboration.finalAccepted, '');
  } finally { f.close(); }
 });
 test(`v13 ${kind} failed counted repair saves latest diagnosis and retains checkpoint for direct retry`, async () => {
  let calls = 0; const f = await setup(kind, async () => reply(++calls === 1 ? initial : payload(pair('中文交換'))));
  try { const job = await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current();
   assert.equal(calls, 2); assert.equal(failed.status, 'failed'); assert.equal(failed.retry.titleAttempts, 1); assert.equal(failed.retry.titleMaxAttempts, 1); assert.equal(failed.canResume, true); assert.equal(failed.validationFailure.repairAttempts, 1); assert.equal(failed.validationFailure.phase, 'repair');
   assert.deepEqual(failed.validationFailure.titles[0].structure, {left:4,right:6}); assert.ok(failed.validationFailure.issues.some(x => x.code === 'planning-title-repair-meter')); assert.deepEqual(failed.planningPreview.outline, initial.outline); assert.deepEqual(failed.planningPreview.sectionHeadings, initial.sectionHeadings); assert.equal((await readWorkspace(f.db, f.owner)).pending.id, f.task);
   f.runner.generateImpl = async () => { calls++; return reply(payload(pair())); }; await f.runner.resume(job.id); await f.settle(); assert.equal(calls, 3); assert.equal((await f.runner.current()).status, 'complete');
  } finally { f.close(); }
 });
 test(`v13 ${kind} invalid fifth title is rejected without silently dropping alternatives`, async () => {
  let calls = 0; const f = await setup(kind, async () => reply(++calls === 1 ? initial : payload(pair(),pair(),pair(),pair(),pair('中共台灣政策'))));
  try { await f.runner.create(f.task); await f.settle(); const failed = await f.runner.current(); assert.equal(calls,2); assert.equal(failed.status,'failed'); assert.ok(failed.validationFailure.titles.some(x => x.index === 5 && x.issues.some(issue => issue.code === 'planning-title-rule'))); assert.deepEqual(failed.planningPreview.outline, initial.outline); }
  finally { f.close(); }
 });
 test(`v13 ${kind} malformed repair JSON records a safe latest diagnostic without model text`, async () => {
  let calls=0; const f=await setup(kind,async()=>++calls===1?reply(initial):{text:'SENSITIVE_SYNTHETIC_PAYLOAD',model:'synthetic',sources:[],searched:false});
  try { await f.runner.create(f.task); await f.settle(); const failed=await f.runner.current(); assert.equal(calls,2); assert.equal(failed.status,'failed'); assert.equal(failed.validationFailure.phase,'repair'); assert.equal(failed.validationFailure.issues[0].code,'planning-title-repair-json'); assert.doesNotMatch(JSON.stringify(failed.validationFailure),/SENSITIVE_SYNTHETIC_PAYLOAD/); assert.deepEqual(failed.planningPreview.outline,initial.outline); }
  finally { f.close(); }
 });
 test(`v13 ${kind} cancelled title repair ignores late counted response and never fills the document`, async () => {
  let calls=0, release; const f=await setup(kind,async()=>++calls===1?reply(initial):new Promise(r=>{release=r;}));
  try { const before=(await readWorkspace(f.db,f.owner)).library.documents[0]; const job=await f.runner.create(f.task); await until(()=>calls===2); await f.runner.cancel(job.id); release(reply(payload(pair()))); await f.settle(); assert.equal((await f.runner.current()).status,'cancelled'); assert.equal(calls,2); const w=await readWorkspace(f.db,f.owner); assert.equal(w.pending,null); assert.deepEqual(w.library.documents[0],before); }
  finally { f.close(); }
 });
}
