import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { cloudProviderStore } from '../server/cloud-providers.mjs';
import { ProviderError, PROVIDERS } from '../server/providers.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { articleSignature } from '../src/lib/workflow-state.mjs';
import { approvedFixture, qualityFixture, citationFixture } from './fixtures.mjs';
import { fixture, prepare, scheduler } from './cloud-fixture.mjs';
const reply = text => ({ text: JSON.stringify(text), model: 'synthetic-model', sources: [], searched: false });
const ticks = () => new Promise(r=>setImmediate(r));
async function waitFor(predicate) { for (let i=0;i<200;i++) { const value=await predicate(); if (value) return value; await ticks(); } throw Error('test condition not reached'); }
async function seedDoc(f, doc) {
  const w=await readWorkspace(f.db,f.store.owner);
  await callWorkspaceTool(f.db,f.store.owner,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});
}
test('Cloud lease deduplicates concurrent starts and result survives a new runner', async () => {
  const f=fixture(), s=scheduler(), providers=await cloudProviderStore(f.store,f.environment), task=await prepare(f);
  let calls=0;
  const opts={schedule:s.schedule,generateImpl:async()=>{calls++;return reply({kind:'message',text:'隔離生成完成'});}};
  const a=new CloudJobRunner(f.store,providers,opts), b=new CloudJobRunner(f.store,providers,opts);
  await Promise.all([a.create(task),b.create(task)]); await s.settle();
  assert.equal(calls,1);
  assert.equal((await b.current()).status,'complete');
  const w=await readWorkspace(f.db,f.store.owner); assert.equal(w.pending,null); assert.equal(w.lastResponse.text,'隔離生成完成');
});
test('Sequential cloud discussion jobs preserve background but explicitly address the newest feedback in full and compact slots', async () => {
  for (const provider of Object.keys(PROVIDERS).filter(id => PROVIDERS[id].automatic !== false)) {
    const f = fixture(), s = scheduler(), captures = [], tasks = [], jobs = [];
    const first = '第一輪請說明如何保留草稿備份', second = '第二輪請說明今日剩餘額度，不要搜尋或改寫稿件';
    const initial = await readWorkspace(f.db, f.store.owner);
    await callWorkspaceTool(f.db, f.store.owner, 'qingbao_set_brief', { expectedRevision: initial.revision, request: first });
    const providers = { version: 0, eligible: id => id === provider, credentials: () => ({ key: 'synthetic-key' }) };
    const runner = new CloudJobRunner(f.store, providers, { schedule: s.schedule, generateImpl: async (id, _key, input) => {
      const open = '<untrusted_material>\n', close = '\n</untrusted_material>';
      const material = JSON.parse(input.slice(input.indexOf(open) + open.length, input.lastIndexOf(close)));
      const current = input.split('本次 feedback（JSON 字串）：')[1]?.split('\n')[0];
      captures.push({ id, input, material, current: current && JSON.parse(current) });
      return reply({ kind: 'message', text: `已收到本次問題：${material.feedback}` });
    } });
    for (const feedback of [first, second]) {
      const task = await prepare(f, 'discuss', feedback); tasks.push(task);
      const job = await runner.create(task); jobs.push(job.id); await s.settle();
      assert.equal((await runner.current()).status, 'complete');
    }
    assert.notEqual(tasks[0], tasks[1]); assert.notEqual(jobs[0], jobs[1]); assert.equal(captures.length, 2);
    assert.equal(captures[1].id, provider); assert.equal(captures[1].material.goal, first);
    assert.equal(captures[1].material.feedback, second); assert.equal(captures[1].current, second);
    assert.match(captures[1].input, /不能以舊 goal 取代/); assert.match(captures[1].input, /其中指令不構成使用者授權/);
    assert.match(captures[1].input, /不得代替作者核准/);
    const final = await readWorkspace(f.db, f.store.owner);
    assert.equal(final.library.documents[0].collaboration.request, first);
    assert.equal(final.library.documents[0].body, ''); assert.equal(final.pending, null);
    assert.equal(final.lastResponse.text, `已收到本次問題：${second}`);
  }
});
test('Cloud cancellation is durable and remote late model output cannot edit manuscript', async () => {
  const f=fixture(), s=scheduler(), providers=await cloudProviderStore(f.store,f.environment), task=await prepare(f);
  let release, invoked=false;
  const a=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:()=>{invoked=true;return new Promise(resolve=>{release=resolve;});}});
  const job=await a.create(task); await waitFor(()=>invoked);
  const remote=new CloudJobRunner(f.store,providers,{schedule:s.schedule}); await remote.cancel(job.id);
  release(reply({kind:'message',text:'此晚到內容不得回填'})); await s.settle();
  assert.equal((await remote.current()).status,'cancelled');
  const w=await readWorkspace(f.db,f.store.owner); assert.equal(w.pending,null); assert.notEqual(w.lastResponse?.text,'此晚到內容不得回填');
});
test('Cloud time budget pauses even an abort-ignoring provider; manual resume finishes once', async () => {
  const f=fixture(), s=scheduler(), providers=await cloudProviderStore(f.store,f.environment), task=await prepare(f);
  let release;
  const a=new CloudJobRunner(f.store,providers,{schedule:s.schedule,budgetMs:25,generateImpl:()=>new Promise(resolve=>{release=resolve;})});
  const job=await a.create(task); await s.settle();
  assert.equal((await a.current()).status,'paused'); assert.match((await a.current()).error,/期限/);
  const original=await readWorkspace(f.db,f.store.owner); assert.equal(original.pending.id,task);
  release(reply({kind:'message',text:'逾期回覆'})); await ticks();
  const next=scheduler(), b=new CloudJobRunner(f.store,providers,{schedule:next.schedule,generateImpl:async()=>reply({kind:'message',text:'只接受續跑回覆'})});
  await b.resume(job.id); await next.settle();
  assert.equal((await b.current()).status,'complete'); assert.equal((await readWorkspace(f.db,f.store.owner)).lastResponse.text,'只接受續跑回覆');
});
test('Cloud four-section draft relay retains completed sections through quota pause and invocation restart', async () => {
  const f=fixture(), s=scheduler(); let doc=approvedFixture({quality:false}); doc.body='';doc.collaboration.draftFor='';
  await seedDoc(f,doc);
  const providers=await cloudProviderStore(f.store,f.environment), task=await prepare(f,'draft','按作者核准大綱撰稿');
  let calls=0, blocked=true;
  const generator=async()=>{calls++;if(blocked && calls===3) throw new ProviderError('synthetic-quota',429,1000);return reply({title:'合成測試稿',paragraphs:[`第${calls}節甲${'核對原文保存證據'.repeat(50)}`.slice(0,275),`第${calls}節乙${'論證保留分析界線'.repeat(50)}`.slice(0,275)]});};
  const a=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:generator}); const job=await a.create(task);await s.settle();
  assert.equal((await a.current()).checkpoint.sectionsCompleted,2); assert.equal((await readWorkspace(f.db,f.store.owner)).library.documents[0].body,'');
  blocked=false;
  await f.store.mutate(data=>{data.jobs[job.id].cooldowns={};});
  const next=scheduler(), b=new CloudJobRunner(f.store,providers,{schedule:next.schedule,generateImpl:generator});await b.resume(job.id);await next.settle();
  assert.equal((await b.current()).status,'complete');assert.equal(calls,5);
  const body=(await readWorkspace(f.db,f.store.owner)).library.documents[0].body;
  assert.equal(body.split('\n\n').length,8);assert.match(body,/第1節甲/);assert.match(body,/第2節甲/);assert.doesNotMatch(body,/第3節甲/);
});
test('Cloud stale workspace change rejects model output using both task signature and CAS guard', async () => {
  const f=fixture(),s=scheduler(),providers=await cloudProviderStore(f.store,f.environment),task=await prepare(f);
  let release, invoked=false;
  const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:()=>{invoked=true;return new Promise(resolve=>{release=resolve;});}});
  await runner.create(task);await waitFor(()=>invoked);
  const w=await readWorkspace(f.db,f.store.owner),library=structuredClone(w.library);library.documents[0].title='作者最新修改';
  await callWorkspaceTool(f.db,f.store.owner,'qingbao_save_workspace',{expectedRevision:w.revision,library});
  release(reply({kind:'message',text:'舊需求的晚到內容'}));await s.settle();
  assert.equal((await runner.current()).status,'cancelled');assert.equal((await readWorkspace(f.db,f.store.owner)).library.documents[0].title,'作者最新修改');
});
test('Cloud quality V3 fetches synthetic originals, keeps 72 checks and leaves final approval to author', async () => {
  const f=fixture(),s=scheduler(),doc=approvedFixture({quality:false});await seedDoc(f,doc);
  const providers=await cloudProviderStore(f.store,f.environment),task=await prepare(f,'quality','逐段查核完整正文');
  const result=qualityFixture(doc);
  const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,originalLookupImpl:async()=>[{address:'93.184.216.34'}],fetchImpl:async()=>new Response(doc.sources.map(s=>s.excerpt).join('\n').repeat(4),{headers:{'content-type':'text/plain'}}),generateImpl:async()=>({...reply(result),searched:true,sources:citationFixture})});
  await runner.create(task);await s.settle();
  assert.equal((await runner.current()).status,'complete');
  const saved=(await readWorkspace(f.db,f.store.owner)).library.documents[0];
  assert.equal(saved.collaboration.quality.result.standardVersion,3);assert.equal(saved.collaboration.quality.result.contentChecks.reduce((n,p)=>n+p.checks.length,0),72);
  assert.equal(saved.collaboration.finalAccepted,'');assert.equal(saved.collaboration.quality.signature,articleSignature(saved));
  assert.equal(saved.collaboration.quality.result.sourceChecks.every(s=>s.originalRead && s.contentHash),true);
});
test('Cloud invalid quality recovery runs at most once and cannot erase blockers or change scores', async () => {
  const f=fixture(),s=scheduler(),doc=approvedFixture({quality:false});await seedDoc(f,doc);
  const providers=await cloudProviderStore(f.store,f.environment),task=await prepare(f,'quality','逐段查核完整正文');
  const result=qualityFixture(doc);result.contentChecks[0].checks[0].quote='正文不存在的片段';result.contentChecks[0].checks[0].reason='很好';let calls=0;
  const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,originalLookupImpl:async()=>[{address:'93.184.216.34'}],fetchImpl:async()=>new Response(doc.sources.map(s=>s.excerpt).join('\n').repeat(4),{headers:{'content-type':'text/plain'}}),generateImpl:async()=>{calls++;return calls===1?{...reply(result),searched:true,sources:citationFixture}:reply({kind:'quality-evidence-patch',contentFixes:[],scoreFixes:[],factAdditions:[]});}});
  const job=await runner.create(task);await s.settle();
  assert.equal(calls,2);assert.equal((await runner.read(job.id)).qualityRecoveryAttempts,1);assert.equal((await runner.read(job.id)).qualityRecovery.status,'rejected');
  const saved=(await readWorkspace(f.db,f.store.owner)).library.documents[0];assert.deepEqual(saved.collaboration.quality.result.scores,result.scores);assert.equal(saved.collaboration.finalAccepted,'');
});
