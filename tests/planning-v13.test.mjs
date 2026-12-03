import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDoc, docSchema } from '../src/lib/core.mjs';
import { contentHash, emptyWorkflow, briefSignature, topicSignature, planSignature, articleSignature, actionProblem } from '../src/lib/workflow-state.mjs';
import { applyResearchTopic, topicDocument, resultPatch, validatePlanningResult, inspectPlanningTitle, buildCollaborationPrompt, outlineContractPrompt } from '../src/lib/collaboration.mjs';
import { articleFixture } from './fixtures.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { callWorkspaceTool, readWorkspace } from '../server/workspace.mjs';

const url = 'https://example.org/planning-original';
const research = {kind:'research',summary:'合成流程測試',topics:[{title:'研究線索名稱，尚非正式題目',event:'合成政策事件原始描述',eventDate:'2026-10-01',angle:'以實際操作條件檢驗政策效果',reason:'合成驗收',sourceUrls:[url],duplicate:{risk:'pending',query:'合成',checkedAt:'',urls:'',note:'未實際查重',alternatives:''}}],sources:[{title:'合成原件',publisher:'合成機構',url,date:'2026-10-01',tier:'1',excerpt:'合成證據，非真實新聞'}]};
const headings = ['中共調整政策 檢查操作條件','官方部署工具 中方核對結果','政策成本攀升 中共資源受限','中方治理承壓 回饋機制待查'];
const plan = {kind:'outline',thesis:'以合成原件檢驗政策條件與可證明效果',concepts:'執行條件、因果限定',titles:['中共政策目標 檢驗執行成本'],sectionHeadings:headings,claims:[{text:'合成命題有原件對照',kind:'推論',sourceUrls:[url],contested:false}],outline:Array.from({length:8},(_,i)=>({topology:'ABCDEFGH'[i],note:`第${i+1}自然段方向、原件依據及與下一段承接`})),concerns:[]};
function selected() {
 let d={...makeDoc(),title:'先前文章題目',collaboration:{...emptyWorkflow(),request:'只找一題具有原件的研究事件'}};
 d={...d,...resultPatch(d,research,'research',{searched:true,citations:[{url,title:'合成'}]})};
 return topicDocument(d,research,0);
}
function planned() {const d=selected();return {...d,...resultPatch(d,plan,'outline')};}

test('選研究主題只固定事件及來源，候選名稱與舊正式題目不沿用',()=>{
 const d=selected();assert.equal(d.title,'');assert.equal(d.topic,research.topics[0].event);assert.equal(d.eventDate,'2026-10-01');assert.equal(d.conflict,research.topics[0].angle);assert.deepEqual(d.sources.map(s=>s.url),[url]);assert.deepEqual(d.sectionHeadings,[]);assert.deepEqual(d.outline,[]);assert.equal(actionProblem(d,'outline'),'');
 assert.equal(applyResearchTopic(d,research,0).title,'');
});

test('正式題目與方向、概念、四小標、八段同組回填，保留原事件及命題來源',()=>{
 const before=selected(),d={...before,...resultPatch(before,plan,'outline')};
 assert.equal(d.title,plan.titles[0]);assert.equal(d.collaboration.planningVersion,2);assert.equal(d.thesis,plan.thesis);assert.equal(d.concepts,plan.concepts);assert.deepEqual(d.sectionHeadings,headings);assert.equal(d.outline.length,8);assert.equal(d.topic,before.topic);assert.equal(d.eventDate,before.eventDate);assert.deepEqual(d.sources,before.sources);assert.deepEqual(d.claims[0].sourceIds,[before.sources[0].id]);assert.equal(d.collaboration.outlineApproved,'');
 assert.equal(docSchema.parse(d).collaboration.planningVersion,2);
});

test('規劃重新設計題目，原兩岸題目規則不可放寬成8+8或候選名稱',()=>{
 const d=selected();for(const title of [research.topics[0].title,'中共重新配置資源 核對實際執行條件','中共政策目標 臺灣觀察結果','政策調整工具 核對操作條件','中共政策目標：檢驗執行成本']) assert.throws(()=>validatePlanningResult(d,{...plan,titles:[title]}),/正式題目/);
 assert.equal(inspectPlanningTitle('中共再配置資源 核對制度與條件','兩岸論壇').passed,true);
 assert.equal(inspectPlanningTitle('事件條件與戰略限制','國際瞭望').passed,true);
 assert.throws(()=>validatePlanningResult(d,{...plan,sectionHeadings:['背景',...headings.slice(1)]}),/小標/);
 assert.throws(()=>validatePlanningResult(d,{...plan,claims:[{...plan.claims[0],sourceUrls:['https://example.org/unobserved']}]}),/來源/);
});

test('新規劃題目、方向、小標及八段修訂使核准與定稿失效，字級不影響',()=>{
 const d=planned();d.collaboration.outlineApproved=planSignature(d);d.collaboration.finalAccepted=articleSignature(d);assert.equal(actionProblem(d,'draft'),'');
 for(const change of [{title:'中方調整工具 核對操作條件'},{thesis:'修改核心方向'},{concepts:'修改設計概念'},{sectionHeadings:[headings[1],headings[0],...headings.slice(2)]},{outline:d.outline.map((p,i)=>i? p:{...p,note:'修改第1段方向'})}]) {const edited={...d,...change};assert.notEqual(planSignature(edited),d.collaboration.outlineApproved);assert.notEqual(articleSignature(edited),d.collaboration.finalAccepted);assert.match(actionProblem(edited,'draft'),/核准/);}
 assert.equal(planSignature({...d,bodyFontSize:24}),planSignature(d));
});

test('舊稿不追加版本欄位，沿用原核准簽章；新規劃核准含正式題目',()=>{
 const legacy=planned();delete legacy.collaboration.planningVersion;
 const old=contentHash([topicSignature(legacy),legacy.thesis,legacy.concepts,legacy.claims,legacy.outline,legacy.sectionHeadings,legacy.minWords,legacy.maxWords,legacy.mode]);
 assert.equal(planSignature(legacy),old);assert.equal(planSignature({...legacy,title:'舊稿題目修正'}),old);
 const current=planned();assert.notEqual(planSignature({...current,title:'新規劃題目修正'}),planSignature(current));
});

test('API規劃失敗保留研究事件與任務，合法新題目連動四標八段回填',async()=>{
 const db=localDatabase();try {
  let w=await readWorkspace(db,'planning-v13');const d=selected();
  w=(await callWorkspaceTool(db,'planning-v13','qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:d.id,documents:[d]}}))._meta.workspace;
  w=(await callWorkspaceTool(db,'planning-v13','qingbao_prepare_task',{expectedRevision:w.revision,documentId:d.id,action:'outline'}))._meta.workspace;
  const args={taskId:w.pending.id,resultJson:JSON.stringify({...plan,titles:[research.topics[0].title]}),searched:false,citations:[],model:'synthetic'};
  await assert.rejects(callWorkspaceTool(db,'planning-v13','qingbao_submit_result',args),/正式題目/);
  const failed=await readWorkspace(db,'planning-v13');assert.equal(failed.pending.id,w.pending.id);assert.equal(failed.library.documents[0].title,'');assert.equal(failed.library.documents[0].topic,d.topic);
  const done=(await callWorkspaceTool(db,'planning-v13','qingbao_submit_result',{...args,resultJson:JSON.stringify(plan)}))._meta.workspace;
  assert.equal(done.pending,null);assert.equal(done.library.documents[0].title,plan.titles[0]);assert.deepEqual(done.library.documents[0].sectionHeadings,headings);assert.equal(done.library.documents[0].outline.length,8);
 } finally {db.close();}
});

test('API提示明確要求重新命題與同組設計，研究事件仍在素材且未假設核准',()=>{
 const d=selected(),prompt=buildCollaborationPrompt(d,'outline');assert.match(prompt,/候選主題名稱僅供事件辨識/);assert.match(prompt,/titles\[0\]/);assert.match(prompt,/6＋6或7＋7/);assert.match(prompt,/1–2、3–4、5–6、7–8/);assert.match(prompt,/不代作者核准/);assert.match(prompt,new RegExp(d.topic));assert.match(outlineContractPrompt([url],{column:'國際瞭望'}),/本次專欄：國際瞭望/);
});


test('新版撰稿保留作者核准正式題目，精修提新题則撤銷核准',()=>{
 const d=planned();d.collaboration.outlineApproved=planSignature(d);
 const result={...articleFixture,title:d.title};
 assert.equal(resultPatch(d,result,'draft').title,d.title);
 assert.match(buildCollaborationPrompt(d,'draft'),/title須逐字保留本篇作者已核准的正式題目/);
 const changed={...result,title:'中方調整工具 核對操作條件'};
 assert.throws(()=>resultPatch(d,changed,'draft'),/保留作者核准的正式題目/);
 const patch=resultPatch(d,changed,'revise');assert.equal(patch.title,changed.title);assert.equal(patch.collaboration.outlineApproved,'');assert.equal(patch.collaboration.finalAccepted,'');
});
