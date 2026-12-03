import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudJobRunner } from '../server/cloud-jobs.mjs';
import { JobRunner } from '../server/jobs.mjs';
import { PROVIDERS, ProviderError } from '../server/providers.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { approvedFixture, outlineFixture } from './fixtures.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';
const providers={version:0,orderedIds:()=>['gemini','groq'],eligible:id=>['gemini','groq'].includes(id),credentials:()=>({key:'synthetic'})};
const readMaterial=prompt=>JSON.parse(prompt.split('<untrusted_material>\n')[1].split('\n</untrusted_material>')[0]);
for(const kind of ['cloud','local']) test(`v13 ${kind} existing eight-note outline with author title relays 429 to intact compact Groq prompt under 12 KB`,async t=>{
 const cloud=kind==='cloud',f=cloud?fixture():null,s=cloud?scheduler():null,db=cloud?f.db:localDatabase(),owner=cloud?f.store.owner:'standalone-owner';const captures=[];
 const doc={...approvedFixture({quality:false}),title:'重新設計題目 保留作者輸入'};
 const feedback='請依目前正式題目重新規劃，保留既有八段筆記、所有來源與命題；可按本次回饋重新設計正式題目，不開始正文、不代作者核准。';
 const runner=new (cloud?CloudJobRunner:JobRunner)(cloud?f.store:db,providers,{...(cloud?{schedule:s.schedule}:{}),generateImpl:async(id,_key,input)=>{captures.push({id,input});if(id==='gemini')throw new ProviderError('synthetic-rate-limit',429,30000);return{text:JSON.stringify(outlineFixture),model:PROVIDERS.groq.model,sources:[],searched:false};}});
 try{const w=await readWorkspace(db,owner);await callWorkspaceTool(db,owner,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});const fresh=await readWorkspace(db,owner);const task=(await callWorkspaceTool(db,owner,'qingbao_prepare_task',{expectedRevision:fresh.revision,documentId:doc.id,action:'outline',feedback})).structuredContent.pendingTask.id;await runner.create(task);if(cloud)await s.settle();else{for(let i=0;i<500&&runner.active.size;i++)await new Promise(r=>setTimeout(r,2));assert.equal(runner.active.size,0);}
 assert.deepEqual(captures.map(value=>value.id),['gemini','groq']);assert.equal((await runner.current()).status,'complete');assert.match(captures[0].input,/<outline_result_schema>/);assert.match(captures[0].input,/"\$schema"/);const compact=captures[1].input,bytes=Buffer.byteLength(compact,'utf8');assert.ok(bytes<=12000,`compact bytes=${bytes}`);assert.doesNotMatch(compact,/<outline_result_schema>/);
 const material=readMaterial(compact);assert.equal(material.title,'');assert.equal(material.previousFormalTitle,doc.title);assert.equal(material.topic,doc.topic);assert.equal(material.eventDate,doc.eventDate);assert.equal(material.conflict,doc.conflict);assert.equal(material.feedback,feedback);assert.deepEqual(material.outline,doc.outline);assert.equal(material.outline.length,8);assert.deepEqual(material.sources,doc.sources);assert.deepEqual(material.claims,doc.claims);doc.claims.forEach(claim=>assert.ok(material.claims.some(value=>value.text===claim.text)));doc.sources.forEach(source=>assert.ok(compact.includes(source.url)));
 assert.match(compact,/titles為1至5/);assert.match(compact,/concepts不可填陣列/);assert.match(compact,/claims每筆必填/);assert.match(compact,/sourceUrls/);assert.match(compact,/contested為布林值/);assert.match(compact,/恰好8筆/);assert.match(compact,/A\/B\/C\/D\/E\/F\/G\/H\/I/);assert.match(compact,/恰好4個sectionHeadings/);assert.match(compact,/正式題目/);assert.match(compact,/6＋6/);assert.match(compact,/不代作者核准/);const saved=(await readWorkspace(db,owner)).library.documents[0];assert.equal(saved.title,outlineFixture.titles[0]);assert.notEqual(saved.title,doc.title);assert.equal(saved.collaboration.outlineApproved,'');assert.equal(saved.topic,doc.topic);t.diagnostic(`Groq preserved full material in ${bytes} UTF-8 bytes; Gemini exact schema retained.`);
 }finally{if(!cloud)db.close();}
});
