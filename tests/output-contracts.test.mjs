import test from 'node:test';
import assert from 'node:assert/strict';
import {z} from 'zod';
import {outlineTaskResultSchema,outlineContractPrompt,qualityTaskResultSchema,qualityContractPrompt,collaborationResultSchema,validateCompositionPlan} from '../src/lib/collaboration.mjs';
import {qualitySchema} from '../src/lib/quality-review.mjs';
import {approvedFixture,outlineFixture,qualityFixture} from './fixtures.mjs';
import {JobRunner} from '../server/jobs.mjs';
import {localDatabase} from '../scripts/local-db.mjs';
const urls=['https://www.cna.com.tw/news/acn/202610040020.aspx','https://www.cna.com.tw/news/acn/202610030193.aspx'];
const outlineResult=()=>({...structuredClone(outlineFixture),claims:outlineFixture.claims.map(c=>({...c,sourceUrls:urls}))});
const document=()=>{const d=approvedFixture({quality:false});d.sources=d.sources.map((s,i)=>({...s,url:urls[i]}));return d;};
test('大綱契約由實際validator生成，合法結果通過舊validator及命題來源驗證，數量與型別錯誤拒絕',()=>{
 const schema=outlineTaskResultSchema(urls),valid=outlineResult(),d=document();
 assert.equal(schema.safeParse(valid).success,true);assert.equal(collaborationResultSchema.safeParse(valid).success,true);
 const {kind,...plan}=valid;assert.doesNotThrow(()=>validateCompositionPlan(d,plan));
 const json=JSON.parse(outlineContractPrompt(urls).split('<outline_result_schema>')[1].split('</outline_result_schema>')[0]);assert.deepEqual(json,z.toJSONSchema(schema));
 for(const mutate of [r=>r.outline.pop(),r=>r.sectionHeadings.pop(),r=>r.concepts=[],r=>delete r.claims[0].text,r=>r.claims[0].kind='自訂',r=>r.claims[0].sourceUrls=['https://invented.example'],r=>r.claims[0].contested='false']){
  const bad=structuredClone(valid);mutate(bad);assert.equal(schema.safeParse(bad).success,false);
 }
 assert.equal(schema.safeParse({kind:'clarification',summary:'資料不足，須補原文與可核對命題。',questions:['請補原文']}).success,true);
});
test('品質聚焦契約直接沿用qualitySchema，保留八段與逐項內容，未知來源與欄位缺漏拒絕',()=>{
 const d=document(),valid=qualityFixture(d),schema=qualityTaskResultSchema(d.sources);
 assert.equal(schema.safeParse(valid).success,true);assert.equal(qualitySchema.safeParse(valid).success,true);
 const json=JSON.parse(qualityContractPrompt(d.sources).split('<quality_result_schema>')[1].split('</quality_result_schema>')[0]);assert.deepEqual(json,z.toJSONSchema(schema));
 assert.equal('originalRead' in json.anyOf[0].properties.sourceChecks.items.properties,false);
 for(const mutate of [r=>r.scoreReasons.pop(),r=>r.paragraphChecks.pop(),r=>r.factChecks.pop(),r=>r.eventCheck=null,r=>r.sourceChecks[0].url='https://invented.example',r=>r.factChecks[0].sourceIds=['invented-id'],r=>delete r.standardVersion,r=>r.standardVersion=2,r=>r.contentChecks.pop(),r=>r.contentChecks[0].paragraph=2,r=>r.contentChecks[0].checks[0].key=r.contentChecks[0].checks[1].key,r=>r.scoreReasons[0].awardedReason='',r=>r.scoreReasons[0].quotes=[]]){
  const bad=structuredClone(valid);mutate(bad);assert.equal(schema.safeParse(bad).success,false);
 }
 const unverified=structuredClone(valid);unverified.sourceChecks.forEach(s=>s.status='unverified');unverified.factChecks.forEach(s=>s.status='unverified');unverified.eventCheck.status='unverified';unverified.paragraphChecks.forEach(p=>{p.status='unverified';p.factsReviewed=false;});Object.keys(unverified.scores).forEach(k=>unverified.scores[k]=0);assert.equal(schema.safeParse(unverified).success,true);
});
test('輸出Schema錯誤保存JSON路徑與收到的型別，合法clarification保存可讀缺口',()=>{
 const db=localDatabase();try{
  const runner=new JobRunner(db,{eligible:()=>false},{publicSearchImpl:async()=>{throw Error('不得搜尋');},generateImpl:async()=>{throw Error('不得生成');}});
  const job={id:'diagnostic',taskId:'diagnostic',status:'running',sections:[],cooldowns:{},errors:{}};runner.save(job);
  const bad=outlineResult();bad.concepts=[];delete bad.claims[0].text;bad.claims[0].kind=123;
  assert.throws(()=>runner.parseOutput(job,JSON.stringify(bad),'outline',outlineTaskResultSchema(urls)),/concepts:array/);
  const issues=runner.read(job.id).validationFailure.issues;assert.ok(issues.some(i=>i.path==='concepts'&&i.receivedType==='array'));assert.ok(issues.some(i=>i.path==='claims.0.text'&&i.receivedType==='missing'));assert.ok(issues.some(i=>i.path==='claims.0.kind'&&i.receivedType==='number'));
  assert.equal(runner.current().validationFailure,undefined);
  const clarification={kind:'clarification',summary:'兩篇摘要不足核對事件，請提供原文。',questions:['請補原文']};assert.deepEqual(runner.parseOutput(job,JSON.stringify(clarification),'outline',outlineTaskResultSchema(urls)),clarification);assert.deepEqual(runner.read(job.id).clarification, {summary:clarification.summary,questions:clarification.questions});
 }finally{db.close();}
});
test('Groq因12KB略過後仍可由相容Gemini文字槽接手，完整prompt不截斷',async()=>{
 const db=localDatabase();try{
  const job={id:'fallback',taskId:'fallback',action:'outline',status:'running',sections:[],cooldowns:{},errors:{}};const calls=[];
  const providers={eligible:id=>id==='groq'||(id==='gemini'&&!!job.errors.groq),credentials:()=>({key:'synthetic'})};
  const runner=new JobRunner(db,providers,{publicSearchImpl:async()=>{},generateImpl:async(id,_key,prompt,options)=>{calls.push({id,prompt,options});return{text:'synthetic',model:'synthetic'};}});runner.save(job);
  const result=await runner.model(job,{compact:'x'.repeat(12001),full:'完整作者規範及材料'.repeat(1000)},false,new AbortController().signal);
  assert.equal(result.provider,'gemini');assert.equal(calls.length,1);assert.equal(calls[0].id,'gemini');assert.equal(calls[0].prompt,'完整作者規範及材料'.repeat(1000));assert.equal(calls[0].options.search,false);assert.equal(calls[0].options.maxOutputTokens,8192);assert.match(job.errors.groq,/12000 bytes/);
 }finally{db.close();}
});
