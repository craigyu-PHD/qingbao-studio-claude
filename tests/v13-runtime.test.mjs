import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { topicSignature, briefSignature } from '../src/lib/workflow-state.mjs';
import { fixture, prepare, scheduler } from './cloud-fixture.mjs';
const bad=['海外基地啟用','政策推進速度','供給與成本','戰略判斷條件'];
const reply=x=>({text:JSON.stringify(x),model:'synthetic',sources:[],searched:false});
const providers={eligible:id=>id==='gemini',credentials:()=>({key:'synthetic'}),version:0};
async function setup(column){const f=fixture(),s=scheduler(); const w=await readWorkspace(f.db,f.store.owner),d={...approvedFixture({quality:false}),body:''}; if(column){d.column=column;d.collaboration.briefApproved=briefSignature(d);d.collaboration.topicApproved=topicSignature(d);} await callWorkspaceTool(f.db,f.store.owner,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:d.id,documents:[d]}});return {f,s,task:await prepare(f,'outline')};}
async function until(check){for(let i=0;i<200;i++){if(await check())return;await new Promise(r=>setTimeout(r,1));}throw Error('fixture progress not reached');}
test('v13 repair shows in-flight deadline, times out abort-ignoring provider and reaches resumable terminal state',async()=>{
 const {f,s,task}=await setup();let calls=0;
 const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,budgetMs:150,callTimeoutMs:20,generateImpl:async()=>{calls++;return calls===1?reply({...outlineFixture,sectionHeadings:bad}):new Promise(()=>{});}});
 const job=await runner.create(task);await until(()=>calls===2);const active=await runner.current();
 const diagnostic={stage:active.stage,runtime:active.runtime};
 await s.settle();
 assert.equal(diagnostic.runtime?.state,'generating',JSON.stringify(diagnostic));assert.ok(diagnostic.runtime.deadlineAt);assert.notEqual((await runner.current()).status,'running');assert.equal((await runner.current()).canResume,true);
});
test('v13 exhausted heading repair preserves candidate and directly retries only headings',async()=>{
 const {f,s,task}=await setup();let calls=0;const inputs=[];
 const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:async(_id,_key,input)=>{inputs.push(input);calls++;return reply(calls===1?{...outlineFixture,sectionHeadings:bad}:{sectionHeadings:bad});}});
 const job=await runner.create(task);await s.settle();assert.equal((await runner.current()).status,'failed');assert.equal((await runner.current()).canResume,true);
 runner.generateImpl=async(_id,_key,input)=>{inputs.push(input);return reply({sectionHeadings:outlineFixture.sectionHeadings});};await runner.resume(job.id);await s.settle();
 assert.equal((await runner.current()).status,'complete');assert.match(inputs.at(-1),/只修四個小標/);const d=(await readWorkspace(f.db,f.store.owner)).library.documents[0];assert.deepEqual(d.outline.map(({id,...p})=>p),outlineFixture.outline);assert.equal(d.collaboration.outlineApproved,'');
});

test('v13 all three invalid heading repairs terminate and expose exact retry bound',async()=>{
 const {f,s,task}=await setup();let calls=0;const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:async()=>reply(++calls===1?{...outlineFixture,sectionHeadings:bad}:{sectionHeadings:bad})});
 const job=await runner.create(task);await s.settle();const done=await runner.current();assert.equal(calls,4);assert.equal(done.status,'failed');assert.equal(done.retry.headingAttempts,3);assert.equal(done.retry.headingMaxAttempts,3);assert.equal(done.runtime.state,'failed');assert.equal(done.runtime.deadlineAt,null);assert.equal(done.canResume,true);assert.ok((await runner.read(job.id)).outlineCandidate);assert.equal(done.planningPreview.status,'unvalidated');assert.deepEqual(done.planningPreview.outline,outlineFixture.outline);assert.equal((await readWorkspace(f.db,f.store.owner)).pending.id,task);
});
test('v13 remote cancel while repairing stops dispatch and refuses late headings',async()=>{
 const {f,s,task}=await setup();let calls=0,release;const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:async()=>{calls++;return calls===1?reply({...outlineFixture,sectionHeadings:bad}):new Promise(r=>{release=r;});}});
 const before=(await readWorkspace(f.db,f.store.owner)).library.documents[0];const job=await runner.create(task);await until(()=>calls===2);const remote=new CloudJobRunner(f.store,providers,{schedule:s.schedule});await remote.cancel(job.id);release(reply({sectionHeadings:outlineFixture.sectionHeadings}));await s.settle();assert.equal((await remote.current()).status,'cancelled');assert.equal(calls,2);const w=await readWorkspace(f.db,f.store.owner);assert.equal(w.pending,null);assert.deepEqual(w.library.documents[0],before);
});
test('v13 transient provider timeout races ignored abort, immediately relays and ignores late initial response',async()=>{
 const f=fixture(),s=scheduler(),task=await prepare(f);let calls=0;const late=[];
 const runner=new CloudJobRunner(f.store,{...providers,eligible:id=>['gemini','groq'].includes(id)},{schedule:s.schedule,callTimeoutMs:12,budgetMs:1500,generateImpl:async(id)=>{calls++;return id==='gemini'?new Promise(r=>late.push(r)):reply({kind:'message',text:'接力成功'});}});
 await runner.create(task);await s.settle();assert.equal(calls,2);assert.equal((await runner.current()).status,'complete');late.forEach(r=>r(reply({kind:'message',text:'晚到不得覆寫'})));await new Promise(r=>setImmediate(r));assert.equal((await readWorkspace(f.db,f.store.owner)).lastResponse.text,'接力成功');
});
test('v13 exhausted provider quota records waiting reason and cooldown without additional charged calls',async()=>{
 const f=fixture(),s=scheduler(),task=await prepare(f);const {ProviderError}=await import('../server/providers.mjs');let calls=0;
 const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:async()=>{calls++;throw new ProviderError('synthetic-quota',429,30000);}});await runner.create(task);await s.settle();const done=await runner.current();assert.equal(calls,1);assert.equal(done.status,'paused');assert.equal(done.runtime.state,'quota');assert.ok(done.nextAttemptAt);assert.equal(done.canResume,true);assert.equal(done.runtime.deadlineAt,null);
});
test('v13 title repair changes only titles and leaves small headings and argument plan intact',async()=>{
 const {f,s,task}=await setup('兩岸論壇');const headings=outlineFixture.sectionHeadings.map(x=>'中'+x.slice(1));const inputs=[];const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:async(_id,_key,input)=>{inputs.push(input);return reply(inputs.length===1?{...outlineFixture,sectionHeadings:headings,titles:['短']}:{titles:[outlineFixture.titles[0]]});}});await runner.create(task);await s.settle();assert.equal((await runner.current()).status,'complete');assert.equal(inputs.length,2);assert.match(inputs[1],/只修 titles/);const d=(await readWorkspace(f.db,f.store.owner)).library.documents[0];assert.equal(d.title,outlineFixture.titles[0]);assert.deepEqual(d.sectionHeadings,headings);assert.deepEqual(d.outline.map(({id,...p})=>p),outlineFixture.outline);assert.equal(d.collaboration.outlineApproved,'');
});

test('v13 local runner deadline settles ignored-abort generation instead of leaving running indefinitely',async()=>{
 const {JobRunner}=await import('../server/jobs.mjs'),{localDatabase}=await import('../scripts/local-db.mjs');const db=localDatabase();let calls=0;const runner=new JobRunner(db,providers,{budgetMs:80,callTimeoutMs:15,generateImpl:()=>{calls++;return new Promise(()=>{});}});
 try{const w=await readWorkspace(db,'standalone-owner');const task=(await callWorkspaceTool(db,'standalone-owner','qingbao_prepare_task',{expectedRevision:w.revision,documentId:w.library.activeId,action:'discuss',feedback:'合成測試'})).structuredContent.pendingTask.id;const job=await runner.create(task);await until(()=>!runner.active.has(job.id));assert.equal(calls,1);assert.equal(runner.current().status,'paused');assert.equal(runner.current().runtime.state,'timeout');assert.equal(runner.current().canResume,true);}finally{db.close();}
});
test('v13 title repair failure is bounded and author can retry the saved plan',async()=>{
 const {f,s,task}=await setup('兩岸論壇');const headings=outlineFixture.sectionHeadings.map(x=>'中'+x.slice(1));let calls=0;
 const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,generateImpl:async()=>reply(++calls===1?{...outlineFixture,sectionHeadings:headings,titles:['錯誤題目']}:{titles:['仍不正確']})});const job=await runner.create(task);await s.settle();assert.equal(calls,2);const failed=await runner.current();assert.equal(failed.status,'failed');assert.equal(failed.retry.titleAttempts,1);assert.equal(failed.canResume,true);assert.ok(failed.planningPreview);
 runner.generateImpl=async()=>reply({titles:[outlineFixture.titles[0]]});await runner.resume(job.id);await s.settle();assert.equal((await runner.current()).status,'complete');assert.equal((await readWorkspace(f.db,f.store.owner)).library.documents[0].title,outlineFixture.titles[0]);
});

test('v13 executionStartedAt refreshes on cloud resume while task quota and saved plan remain the same',async()=>{
 const {f,s,task}=await setup();const {guestQuota}=await import('../server/cloud-handler.mjs');const quota=guestQuota(f.store,'guest:'+ 'c'.repeat(32),f.environment);await quota.reserveTask(task);let calls=0,release;
 const runner=new CloudJobRunner(f.store,providers,{schedule:s.schedule,beforeGeneration:quota.reserveCall,generateImpl:async()=>{calls++;return reply(calls===1?{...outlineFixture,sectionHeadings:bad}:{sectionHeadings:bad});}});
 const job=await runner.create(task);await s.settle();const first=await runner.current();const saved=(await runner.read(job.id)).outlineCandidate;
 assert.equal(typeof first.executionStartedAt,'number');assert.equal(first.executionDeadlineAt-first.executionStartedAt,240000);assert.equal((await quota.public()).used,1);assert.equal((await quota.public()).sharedCallsUsed,4);
 runner.generateImpl=()=>{calls++;return new Promise(r=>{release=r;});};await runner.resume(job.id);await until(()=>calls===5);const resumed=await runner.current();
 assert.ok(resumed.executionStartedAt>first.executionStartedAt);assert.equal(resumed.executionDeadlineAt-resumed.executionStartedAt,240000);assert.equal(resumed.id,job.id);assert.equal(resumed.taskId,task);assert.deepEqual((await runner.read(job.id)).outlineCandidate,saved);assert.equal((await quota.public()).used,1);assert.equal((await quota.public()).sharedCallsUsed,5);
 const etags=()=>[...f.blob.blobs.values()].map(value=>value.etag);const beforeRead=etags();const again=await runner.current();assert.equal(again.executionStartedAt,resumed.executionStartedAt);assert.equal(again.executionDeadlineAt,resumed.executionDeadlineAt);assert.deepEqual(etags(),beforeRead);
 release(reply({sectionHeadings:outlineFixture.sectionHeadings}));await s.settle();assert.equal((await runner.current()).status,'complete');assert.equal((await quota.public()).used,1);assert.equal((await quota.public()).sharedCallsUsed,5);
});
test('v13 executionStartedAt refreshes on local resume and repeated current reads do not restart execution',async()=>{
 const {JobRunner}=await import('../server/jobs.mjs'),{localDatabase}=await import('../scripts/local-db.mjs');const db=localDatabase();let calls=0,release;
 const runner=new JobRunner(db,providers,{generateImpl:async()=>reply(++calls===1?{...outlineFixture,sectionHeadings:bad}:{sectionHeadings:bad})});
 try{const w=await readWorkspace(db,'standalone-owner'),d={...approvedFixture({quality:false}),body:''};await callWorkspaceTool(db,'standalone-owner','qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:d.id,documents:[d]}});const fresh=await readWorkspace(db,'standalone-owner');const task=(await callWorkspaceTool(db,'standalone-owner','qingbao_prepare_task',{expectedRevision:fresh.revision,documentId:d.id,action:'outline'})).structuredContent.pendingTask.id;const job=await runner.create(task);await until(()=>!runner.active.has(job.id));const first=runner.current(),candidate=runner.read(job.id).outlineCandidate;assert.equal(typeof first.executionStartedAt,'number');assert.equal(first.executionDeadlineAt-first.executionStartedAt,240000);
 runner.generateImpl=()=>{calls++;return new Promise(r=>{release=r;});};await runner.resume(job.id);await until(()=>calls===5);const resumed=runner.current();assert.ok(resumed.executionStartedAt>first.executionStartedAt);assert.equal(resumed.executionDeadlineAt-resumed.executionStartedAt,240000);assert.equal(resumed.taskId,task);assert.deepEqual(runner.read(job.id).outlineCandidate,candidate);assert.deepEqual(runner.current(),resumed);release(reply({sectionHeadings:outlineFixture.sectionHeadings}));await until(()=>!runner.active.has(job.id));assert.equal(runner.current().status,'complete');}finally{db.close();}
});
