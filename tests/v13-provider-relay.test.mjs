import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { JobRunner } from '../server/jobs.mjs';
import { PROVIDERS, ProviderError } from '../server/providers.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { guestQuota } from '../server/cloud-handler.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { fixture, prepare, scheduler } from './cloud-fixture.mjs';
const reply = id => ({text:JSON.stringify({kind:'message',text:'合成免費接力完成'}),model:PROVIDERS[id].model,sources:[],searched:false});
const wait = async runner => {for(let i=0;i<1000&&runner.active.size;i++)await new Promise(r=>setTimeout(r,2));assert.equal(runner.active.size,0);};
async function setup(kind, options={}) {
 const calls=[], switches=[];const providerStore={version:0,eligible:id=>(options.enabled||['gemini','groq']).includes(id),credentials:()=>({key:'synthetic-private-key-never-public'}),...(options.order?{orderedIds:()=>options.order}:{})};
 let runner,db,owner,task,s,quota;
 const generateImpl=async(id,...rest)=>{calls.push(id);return options.generate?options.generate(id,...rest):reply(id);};
 if(kind==='cloud'){const f=fixture();s=scheduler();db=f.db;owner=f.store.owner;if(options.action==='outline'){const w=await readWorkspace(db,owner),doc={...approvedFixture({quality:false}),body:''};await callWorkspaceTool(db,owner,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});}task=await prepare(f,options.action||'discuss');quota=guestQuota(f.store,'guest:'+'d'.repeat(32),f.environment);await quota.reserveTask(task);runner=new CloudJobRunner(f.store,providerStore,{schedule:s.schedule,callTimeoutMs:options.callTimeoutMs??15,budgetMs:1800,beforeGeneration:quota.reserveCall,generateImpl});}
 else{db=localDatabase();owner='standalone-owner';if(options.action==='outline'){const w=await readWorkspace(db,owner),doc={...approvedFixture({quality:false}),body:''};await callWorkspaceTool(db,owner,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});}const w=await readWorkspace(db,owner);task=(await callWorkspaceTool(db,owner,'qingbao_prepare_task',{expectedRevision:w.revision,documentId:w.library.activeId,action:options.action||'discuss',feedback:'僅合成接力軟體測試'})).structuredContent.pendingTask.id;runner=new JobRunner(db,providerStore,{callTimeoutMs:options.callTimeoutMs??15,budgetMs:1800,generateImpl});}
 const progress=runner.progress.bind(runner);runner.progress=async(...args)=>{if(args[0].runtime?.state==='switching')switches.push(structuredClone((await runner.current()).runtime));return progress(...args);};
 return{runner,db,owner,task,calls,switches,quota,async settle(){if(s)await s.settle();else await wait(runner);},close(){if(kind==='local')db.close();}};
}
for(const kind of ['cloud','local']) {
 for(const [name,error] of [['quota429',()=>new ProviderError('hidden-private-token',429,30000)],['busy503',()=>new ProviderError('hidden-private-token',503)],['timeout',()=>null],['transport',()=>new TypeError('hidden-private-token')]]) {
  test(`v13 ${kind} ${name} immediately relays Gemini to Groq and records public switch`,async()=>{
   const f=await setup(kind,{generate:async id=>{if(id==='gemini'){const failure=error();if(failure)throw failure;return new Promise(()=>{});}return reply(id);}});
   try{const started=await f.runner.create(f.task);await f.settle();assert.deepEqual(f.calls,['gemini','groq']);const done=await f.runner.current();assert.equal(done.status,'complete');assert.equal(done.taskId,f.task);assert.equal(done.id,started.id);assert.equal(done.provider,'groq');assert.equal(done.model,PROVIDERS.groq.model);assert.equal(f.switches.length,1);assert.equal(f.switches[0].currentProvider,'gemini');assert.equal(f.switches[0].nextProvider,'groq');assert.match(f.switches[0].reason,/接力/);const w=await readWorkspace(f.db,f.owner);assert.match(JSON.stringify(w.activity.events),/Google Gemini.*Groq/);assert.doesNotMatch(JSON.stringify([done,w.activity.events]),/hidden-private-token|synthetic-private-key/);assert.deepEqual((await f.runner.read(started.id)).sections,[]);if(f.quota){const q=await f.quota.public();assert.equal(q.used,1);assert.equal(q.sharedCallsUsed,2);}}finally{f.close();}
  });
 }
 test(`v13 ${kind} chooses enabled Groq first according to persisted provider order`,async()=>{
  const f=await setup(kind,{order:['groq','gemini']});try{await f.runner.create(f.task);await f.settle();assert.deepEqual(f.calls,['groq']);assert.equal((await f.runner.current()).model,PROVIDERS.groq.model);}finally{f.close();}
 });
 test(`v13 ${kind} ordered disabled, unconfigured, manual-only and cooldown slots are skipped`,async()=>{
  const f=await setup(kind,{order:['cerebras','mistral','gemini','groq'],enabled:['cerebras','gemini','groq']});try{const started=await f.runner.create(f.task);await f.settle();assert.deepEqual(f.calls,['gemini']);const raw=await f.runner.read(started.id);assert.equal(f.runner.choose({...raw,cooldowns:{gemini:Date.now()+30000}},false,new Set()),'groq');assert.equal(f.runner.choose({...raw,cooldowns:{gemini:Date.now()+30000,groq:Date.now()+30000}},false,new Set()),undefined);}finally{f.close();}
 });
 test(`v13 ${kind} all quota slots exhausted pause with readable next retry time`,async()=>{
  const f=await setup(kind,{generate:async()=>{throw new ProviderError('hidden-private-token',429,30000);}});try{await f.runner.create(f.task);await f.settle();assert.deepEqual(f.calls,['gemini','groq']);const done=await f.runner.current();assert.equal(done.status,'paused');assert.equal(done.runtime.state,'quota');assert.ok(Date.parse(done.nextAttemptAt)>Date.now());assert.equal(done.canResume,true);assert.doesNotMatch(done.error,/hidden-private-token/);}finally{f.close();}
 });
 test(`v13 ${kind} sole transient provider has one finite retry and then pauses`,async()=>{
  const f=await setup(kind,{enabled:['gemini'],generate:async()=>{throw new ProviderError('hidden-private-token',503);}});try{await f.runner.create(f.task);await f.settle();assert.deepEqual(f.calls,['gemini','gemini']);assert.equal((await f.runner.current()).status,'paused');assert.ok((await f.runner.current()).nextAttemptAt);assert.equal(f.switches.length,0);}finally{f.close();}
 });
}

for(const kind of ['cloud','local']) test(`v13 ${kind} heading repair relay preserves plan and cannot display cached Gemini model with active Groq`,async()=>{
 let calls=0,release;const invalid=['海外基地啟用','政策推進速度','供給與成本','戰略判斷條件'];
 const f=await setup(kind,{action:'outline',callTimeoutMs:1000,generate:async id=>{calls++;if(calls===1)return {...reply(id),text:JSON.stringify({...outlineFixture,sectionHeadings:invalid})};if(id==='gemini')throw new ProviderError('private-busy-diagnostic',503);return new Promise(resolve=>{release=resolve;});}});
 try{const job=await f.runner.create(f.task);for(let i=0;i<200&&!release;i++)await new Promise(r=>setTimeout(r,2));assert.ok(release);const current=await f.runner.current();assert.equal(current.status,'running');assert.equal(current.provider,'groq');assert.equal(current.model,PROVIDERS.groq.model);assert.equal(current.runtime.currentProvider,'groq');const checkpoint=(await f.runner.read(job.id)).outlineCandidate;assert.deepEqual(checkpoint.result.outline,outlineFixture.outline);assert.deepEqual(checkpoint.result.claims,outlineFixture.claims);release({...reply('groq'),text:JSON.stringify({sectionHeadings:outlineFixture.sectionHeadings})});await f.settle();assert.deepEqual(f.calls,['gemini','gemini','groq']);assert.equal((await f.runner.current()).status,'complete');const saved=(await readWorkspace(f.db,f.owner)).library.documents[0];assert.deepEqual(saved.outline.map(({id,...value})=>value),outlineFixture.outline);assert.equal(saved.collaboration.outlineApproved,'');if(f.quota){assert.equal((await f.quota.public()).used,1);assert.equal((await f.quota.public()).sharedCallsUsed,3);}}finally{f.close();}
});
