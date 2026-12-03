import test from 'node:test';
import assert from 'node:assert/strict';
import { JobRunner } from '../server/jobs.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { callWorkspaceTool, readWorkspace } from '../server/workspace.mjs';
import { approvedFixture } from './fixtures.mjs';
const OWNER = 'standalone-owner';
const pair = n => [`第${n}甲${'資料原文支持分析'.repeat(50)}`.slice(0,275), `第${n}乙${'論證需要證據界線'.repeat(50)}`.slice(0,275)];
const output = value => ({text: JSON.stringify(value), model: 'synthetic', searched: false, sources: []});
async function setup(generateImpl) {
 const db = localDatabase(), providers = {eligible: id=>id==='gemini',credentials:()=>({key:'synthetic'})};
 const runner = new JobRunner(db,providers,{generateImpl});
 const w = await readWorkspace(db,OWNER), doc={...approvedFixture({quality:false}),body:''};
 await callWorkspaceTool(db,OWNER,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});
 const saved = await readWorkspace(db,OWNER);
 const task=(await callWorkspaceTool(db,OWNER,'qingbao_prepare_task',{expectedRevision:saved.revision,documentId:doc.id,action:'draft'})).structuredContent.pendingTask;
 return {db,providers,runner,doc,task};
}
async function settle(f,id) { for(let i=0;i<400 && f.runner.read(id).status==='running';i++) await new Promise(r=>setTimeout(r,5)); assert.notEqual(f.runner.read(id).status,'running'); return f.runner.read(id); }

test('合法JSON的雙自然段字串、單元素包裝、markdown及文字軟換行可正規化',async()=>{
 const calls=[];
 const f=await setup(async(_id,_key,prompt)=>{
  const n=Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);calls.push(n);const ps=pair(n);
  return output({title:'合成撰稿驗收標題',paragraphs:n===1?ps.join('\n\n'):n===2?[ps.join('\n\n')]:n===3?[`**${ps[0]}**`, `> ${ps[1]}`]:[ps[0].slice(0,60)+'\n'+ps[0].slice(60),ps[1]]});
 });
 try {const j=await f.runner.create(f.task.id),done=await settle(f,j.id);assert.equal(done.status,'complete');assert.deepEqual(calls,[1,2,3,4]);const d=(await readWorkspace(f.db,OWNER)).library.documents[0];assert.equal(d.body.split('\n\n').length,8);assert.equal(d.body.includes('**'),false);assert.equal(d.body.replace(/\s/g,'').length,2200);}finally{f.db.close();}
});

test('無自然段界線不任意切半；只修復一次，failed可取消後重新規劃',async()=>{
 let calls=0;const f=await setup(async()=>{calls++;return output({title:'測試',paragraphs:['沒有自然段界線'.repeat(100)]});});
 try {const j=await f.runner.create(f.task.id),done=await settle(f,j.id);assert.equal(calls,2);assert.equal(done.status,'failed');assert.equal(done.validationFailure.section,1);assert.equal(done.validationFailure.stage,'draft-format');assert.deepEqual(done.sections,[]);assert.equal(f.runner.current().canCancel,true);assert.equal(f.runner.current().canResume,true);await f.runner.cancel(j.id);const w=await readWorkspace(f.db,OWNER);assert.equal(w.pending,null);const task=(await callWorkspaceTool(f.db,OWNER,'qingbao_prepare_task',{expectedRevision:w.revision,documentId:f.doc.id,action:'outline'})).structuredContent.pendingTask;assert.notEqual(task.id,f.task.id);await assert.rejects(callWorkspaceTool(f.db,OWNER,'qingbao_submit_result',{taskId:f.task.id,resultJson:JSON.stringify({kind:'article',title:'晚到',body:pair(1).join('\n\n')}),searched:false,citations:[]}),/取消|過期/);}finally{f.db.close();}
});

test('每大段字數不足只补写一次；有效checkpoint保留且未達字數不稱完成',async()=>{
 const calls=[];const f=await setup(async(_id,_key,prompt)=>{const n=Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);calls.push(n);return output({title:'合成標題',paragraphs:n===2?['短甲。','短乙。']:pair(n)});});
 try {const j=await f.runner.create(f.task.id),done=await settle(f,j.id);assert.deepEqual(calls,[1,2,2]);assert.equal(done.status,'failed');assert.equal(done.sections.length,1);assert.equal(done.validationFailure.stage,'draft-length');assert.equal(done.validationFailure.section,2);assert.equal((await readWorkspace(f.db,OWNER)).library.documents[0].body,'');}finally{f.db.close();}
});

test('第一次字數不足經補寫成功，保留前文且全文2100至2300字才回填',async()=>{
 const calls=[];const f=await setup(async(_id,_key,prompt)=>{const n=Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);calls.push(n);return output({title:'合成標題',paragraphs:n===2 && calls.filter(x=>x===2).length===1?['短甲。','短乙。']:pair(n)});});
 try {const j=await f.runner.create(f.task.id),done=await settle(f,j.id);assert.equal(done.status,'complete');assert.deepEqual(calls,[1,2,2,3,4]);assert.equal(done.sections.flat().join('').length,2200);assert.equal(done.repairAttempts['2'],1);}finally{f.db.close();}
});

test('補寫期間取消，晚到補寫不得進checkpoint或預覽',async()=>{
 let release,started;const wait=new Promise(r=>started=r);let calls=0;const f=await setup(async()=>{calls++;if(calls===2){started();await new Promise(r=>release=r);}return output({title:'合成標題',paragraphs:calls===1?['短甲。','短乙。']:pair(1)});});
 try{const j=await f.runner.create(f.task.id);await wait;await f.runner.cancel(j.id);release();while(f.runner.active.has(j.id))await new Promise(r=>setTimeout(r,5));assert.deepEqual(f.runner.read(j.id).sections,[]);const w=await readWorkspace(f.db,OWNER);assert.equal(w.pending,null);assert.equal(w.library.documents[0].body,'');assert.equal(JSON.stringify(w.activity).includes(pair(1)[0]),false);}finally{f.db.close();}
});


test('failed手動重試只重写目前大段，保留已通過checkpoint',async()=>{
 let recovered=false;const calls=[];const f=await setup(async(_id,_key,prompt)=>{const n=Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);calls.push(n);return output({title:'合成標題',paragraphs:n===2&&!recovered?['短甲。','短乙。']:pair(n)});});
 try{const j=await f.runner.create(f.task.id),failed=await settle(f,j.id);assert.equal(failed.status,'failed');const kept=structuredClone(failed.sections);assert.equal(f.runner.current().checkpoint.failedGroup,2);recovered=true;await f.runner.resume(j.id);const done=await settle(f,j.id);assert.equal(done.status,'complete');assert.deepEqual(done.sections.slice(0,1),kept);assert.deepEqual(calls,[1,2,2,2,3,4]);}finally{f.db.close();}
});

test('直接提交不足字數或完全重複的草稿不能繞過本機gate',async()=>{
 const f=await setup(async()=>{throw Error('不應生成');});
 try{const submit=body=>callWorkspaceTool(f.db,OWNER,'qingbao_submit_result',{taskId:f.task.id,resultJson:JSON.stringify({kind:'article',title:'合成標題',body}),searched:false,citations:[]});await assert.rejects(submit('只有一段。'),/8個自然段/);await assert.rejects(submit(Array.from({length:8},(_,i)=>`第${i}短段。`).join('\n\n')),/2100–2300/);await assert.rejects(submit(Array(8).fill(pair(1)[0]).join('\n\n')),/完全重複/);assert.equal((await readWorkspace(f.db,OWNER)).pending.id,f.task.id);assert.equal((await readWorkspace(f.db,OWNER)).library.documents[0].body,'');}finally{f.db.close();}
});


test('只取消workspace待辦也会拒绝晚到作業回覆入checkpoint',async()=>{
 let release,started;const wait=new Promise(r=>started=r);const f=await setup(async()=>{started();await new Promise(r=>release=r);return output({title:'合成標題',paragraphs:pair(1)});});
 try{const j=await f.runner.create(f.task.id);await wait;const before=await readWorkspace(f.db,OWNER);await callWorkspaceTool(f.db,OWNER,'qingbao_cancel_task',{expectedRevision:before.revision});release();while(f.runner.active.has(j.id))await new Promise(r=>setTimeout(r,5));assert.equal(f.runner.read(j.id).status,'cancelled');assert.deepEqual(f.runner.read(j.id).sections,[]);assert.equal((await readWorkspace(f.db,OWNER)).library.documents[0].body,'');}finally{f.db.close();}
});

test('首組578字可保存，最後一組使用剩餘全文預算，完成仍严格2100至2300',async()=>{
 const calls=[];const makePair=(n,size)=>[`第${n}甲${'核對原文支持論證'.repeat(80)}`.slice(0,size),`第${n}乙${'資料保留分析界線'.repeat(80)}`.slice(0,size)];
 const f=await setup(async(_id,_key,prompt)=>{const n=Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);calls.push(n);if(n===4)assert.match(prompt,/硬接受區間 422–622 字/);return output({title:'合成標題',paragraphs:makePair(n,n===1?289:n===4?261:275)});});
 try{const j=await f.runner.create(f.task.id),done=await settle(f,j.id);assert.equal(done.status,'complete');assert.deepEqual(calls,[1,2,3,4]);assert.equal(done.sections[0].join('').length,578);assert.equal(done.sections.flat().join('').length,2200);}finally{f.db.close();}
});

test('最後一組超過剩餘全文上限只修一次且failed，不回填超2300字正文',async()=>{
 const makePair=(n,size)=>[`第${n}甲${'核對原文支持論證'.repeat(80)}`.slice(0,size),`第${n}乙${'資料保留分析界線'.repeat(80)}`.slice(0,size)];const calls=[];
 const f=await setup(async(_id,_key,prompt)=>{const n=Number(prompt.match(/只撰寫第 (\d) 大段/)[1]);calls.push(n);return output({title:'合成標題',paragraphs:makePair(n,n===4?350:275)});});
 try{const j=await f.runner.create(f.task.id),done=await settle(f,j.id);assert.equal(done.status,'failed');assert.deepEqual(calls,[1,2,3,4,4]);assert.equal(done.validationFailure.maxWords,650);assert.equal(done.sections.length,3);assert.equal((await readWorkspace(f.db,OWNER)).library.documents[0].body,'');}finally{f.db.close();}
});

test('legacy前綴已无法在剩餘组補足，保留原checkpoint并定位第三組重寫，不生成湊字',async()=>{
 let calls=0;const f=await setup(async()=>{calls++;throw Error('不應生成');});
 try{const job={id:'legacy-budget',taskId:f.task.id,action:'draft',status:'paused',sections:[['甲'.repeat(225),'乙'.repeat(225)],['丙'.repeat(225),'丁'.repeat(225)],['戊'.repeat(225),'己'.repeat(225)]],title:'合成標題',cooldowns:{},errors:{},seq:0};f.runner.save(job);await f.runner.resume(job.id);const failed=await settle(f,job.id);assert.equal(calls,0);assert.equal(failed.status,'failed');assert.equal(failed.validationFailure.stage,'draft-budget');assert.equal(failed.validationFailure.resumeSection,3);assert.deepEqual(failed.sections,job.sections);}finally{f.db.close();}
});

test('撰稿prompt明寫動態中間字數及正負20字目標，避免貼全文下限',async()=>{
 const {draftSectionPrompt}=await import('../server/jobs.mjs');const doc=approvedFixture({quality:false});
 const prefix=[['甲'.repeat(289),'乙'.repeat(289)]];
 const prompt=draftSectionPrompt(doc,prefix,1);
 assert.match(prompt,/建議中間字數 541 字/);assert.match(prompt,/521–561 字為寫作目標/);assert.match(prompt,/已寫 578 字/);
});
