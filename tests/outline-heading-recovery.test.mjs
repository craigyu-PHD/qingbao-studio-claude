import test from 'node:test';
import assert from 'node:assert/strict';
import {JobRunner,outputTokenBudget} from '../server/jobs.mjs';
import {generate} from '../server/providers.mjs';
import {localDatabase} from '../scripts/local-db.mjs';
import {callWorkspaceTool,readWorkspace} from '../server/workspace.mjs';
import {approvedFixture,outlineFixture,articleFixture} from './fixtures.mjs';
import {resultPatch,parseCollaborationResult} from '../src/lib/collaboration.mjs';
import {planSignature} from '../src/lib/workflow-state.mjs';
const badHeadings=['海外基地啟用','政策推進速度','供給與成本','戰略判斷條件'];
const reply=r=>({text:JSON.stringify(r),model:'synthetic',sources:[],searched:false});
async function setup(generateImpl){const db=localDatabase();const runner=new JobRunner(db,{eligible:id=>id==='gemini',credentials:()=>({key:'synthetic'})},{generateImpl});const w=await readWorkspace(db,'standalone-owner');const doc={...approvedFixture({quality:false}),body:''};await callWorkspaceTool(db,'standalone-owner','qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});const fresh=await readWorkspace(db,'standalone-owner');const task=(await callWorkspaceTool(db,'standalone-owner','qingbao_prepare_task',{expectedRevision:fresh.revision,documentId:doc.id,action:'outline'})).structuredContent.pendingTask;return {db,runner,task};}
async function wait(f,id){for(let i=0;i<400&&f.runner.active.has(id);i++)await new Promise(r=>setTimeout(r,5));assert.equal(f.runner.active.has(id),false);return f.runner.read(id);}
test('四小標實際格式失敗只定向修復一次，大綱命題及八段規劃逐字保留',async()=>{
 const calls=[];const f=await setup(async(_id,_key,prompt)=>{calls.push(prompt);return reply(calls.length===1?{...outlineFixture,sectionHeadings:badHeadings}:{sectionHeadings:outlineFixture.sectionHeadings});});
 try{const j=await f.runner.create(f.task.id),done=await wait(f,j.id);assert.equal(done.status,'complete');assert.equal(calls.length,2);assert.match(calls[1],/實際字數/);assert.match(calls[1],/只修四個小標/);const d=(await readWorkspace(f.db,'standalone-owner')).library.documents[0];assert.deepEqual(d.sectionHeadings,outlineFixture.sectionHeadings);assert.deepEqual(d.outline.map(({id,...p})=>p),outlineFixture.outline);assert.deepEqual(d.claims.map(c=>c.text),outlineFixture.claims.map(c=>c.text));assert.equal(done.headingRepairAttempts,1);}finally{f.db.close();}
});
test('定向小標最多修復三次仍失敗明列四標字數，failed可保留大綱直接重試',async()=>{
 let calls=0;const f=await setup(async()=>{calls++;return reply(calls===1?{...outlineFixture,sectionHeadings:badHeadings}:{sectionHeadings:badHeadings});});
 try{const j=await f.runner.create(f.task.id),done=await wait(f,j.id);assert.equal(done.status,'failed');assert.equal(calls,4);assert.equal(done.headingRepairAttempts,3);assert.equal(done.validationFailure.stage,'outline-headings');assert.equal(done.validationFailure.headings.length,4);assert.equal(done.validationFailure.structures[0].left,6);assert.equal(done.validationFailure.structures[0].right,0);assert.match(done.error,/實際字數/);assert.equal(f.runner.current().canResume,true);assert.deepEqual(done.outlineCandidate.result.outline,outlineFixture.outline);assert.deepEqual(done.outlineCandidate.result.claims,outlineFixture.claims);f.runner.generateImpl=async()=>{calls++;return reply({sectionHeadings:outlineFixture.sectionHeadings});};await f.runner.resume(j.id);const retried=await wait(f,j.id);assert.equal(retried.status,'complete');assert.equal(calls,5);const saved=(await readWorkspace(f.db,'standalone-owner')).library.documents[0];assert.deepEqual(saved.outline.map(({id,...p})=>p),outlineFixture.outline);assert.deepEqual(saved.claims.map(c=>c.text),outlineFixture.claims.map(c=>c.text));assert.equal(saved.collaboration.outlineApproved,'');}finally{f.db.close();}
});
test('全文精修可回四小標，变更撤销核准且draftFor對應新plan；短稿及重複不可回填',()=>{
 const d=approvedFixture({quality:false});const headings=['國際政策調整 檢查執行條件',...outlineFixture.sectionHeadings.slice(1)];
 const r=parseCollaborationResult(JSON.stringify({...articleFixture,sectionHeadings:headings}),'revise');assert.deepEqual(r.sectionHeadings,headings);const patch=resultPatch(d,r,'revise');assert.deepEqual(patch.sectionHeadings,headings);assert.equal(patch.collaboration.outlineApproved,'');assert.equal(patch.collaboration.draftFor,planSignature({...d,...patch}));
 assert.throws(()=>resultPatch(d,{...articleFixture,body:'短稿'},'revise'),/8個自然段/);
 assert.throws(()=>resultPatch(d,{...articleFixture,body:Array(8).fill('相同段落'.repeat(70)).join('\n\n')},'revise'),/重複/);
});
test('只有Gemini品質任務取得16384輸出預算，其他槽與一般撰稿維持原限制',async()=>{
 assert.equal(outputTokenBudget('gemini','quality'),16384);assert.equal(outputTokenBudget('gemini','draft'),8192);assert.equal(outputTokenBudget('groq','quality'),8192);assert.equal(outputTokenBudget('zai','quality'),8192);
 let geminiBody,otherBody;
 await generate('gemini','synthetic','prompt',{maxOutputTokens:16384,fetchImpl:async(_url,r)=>{geminiBody=JSON.parse(r.body);return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'{}'}]}}]}));}});
 await generate('zai','synthetic','prompt',{maxOutputTokens:16384,fetchImpl:async(_url,r)=>{otherBody=JSON.parse(r.body);return new Response(JSON.stringify({choices:[{message:{content:'{}'},finish_reason:'stop'}]}));}});
 assert.equal(geminiBody.generationConfig.maxOutputTokens,16384);assert.equal(otherBody.max_tokens,8192);
});
