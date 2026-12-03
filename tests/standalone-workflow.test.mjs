import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDoc} from '../src/lib/core.mjs';
import {emptyWorkflow,briefSignature,topicSignature,planSignature,workflowStatus,actionProblem} from '../src/lib/workflow-state.mjs';
import {taskPresentation,defaultResearchRequest} from '../src/lib/interaction.mjs';
import {validateCompositionPlan,resultPatch} from '../src/lib/collaboration.mjs';

test('本機只在真實 job running 時顯示執行，暫停保留原因',()=>{
 const task={id:'task',createdAt:new Date().toISOString()};
 assert.equal(taskPresentation({task,job:{taskId:'task',status:'running',provider:'groq'},latest:{summary:'撰寫第2組'}}).moving,true);
 const paused=taskPresentation({task,job:{taskId:'task',status:'paused',error:'額度不足'}});
 assert.equal(paused.moving,false);assert.equal(paused.detail,'額度不足');
 assert.equal(taskPresentation({task,job:{taskId:'other',status:'running'}}).moving,false);
});
test('小標修改撤銷大綱核准，重新確認後才准許撰稿；字級不影響核准',()=>{
 const d={...makeDoc(),topic:'測試事件',conflict:'可驗證問題',thesis:'有限判斷',sources:[{id:'source',title:'原件',url:'https://example.org/source',status:'pending'}],claims:[{id:'claim',text:'測試命題',kind:'推論',sourceIds:['source'],contested:false}],outline:Array.from({length:8},(_,i)=>({id:String(i),topology:'ABCDEFGH'[i],note:'本段新增資訊'})),sectionHeadings:['背景','機制','證據','結論'],collaboration:{...emptyWorkflow(),request:defaultResearchRequest()}};
 d.collaboration.briefApproved=briefSignature(d);d.collaboration.topicApproved=topicSignature(d);d.collaboration.outlineApproved=planSignature(d);
 assert.equal(actionProblem(d,'draft'),'');assert.equal(workflowStatus(d).planned,true);
 assert.equal(planSignature({...d,bodyFontSize:24}),planSignature(d));
 assert.notEqual(actionProblem({...d,sectionHeadings:['修改','機制','證據','結論']},'draft'),'');
});
test('四個小標由結構化大綱回填，不能用未列來源湊命題',()=>{
 const d=makeDoc();d.collaboration=emptyWorkflow();d.sources=[{id:'one',url:'https://example.org/a',status:'pending'}];
 const plan={thesis:'有限判斷',concepts:'概念',sectionHeadings:['中共調整政策 檢查操作條件','官方部署工具 中方核對結果','政策成本攀升 中共資源受限','中方治理承壓 回饋機制待查'],titles:['中共政策目標 檢驗執行成本'],claims:[{text:'命題',kind:'推論',sourceUrls:['https://example.org/a'],contested:false}],outline:Array.from({length:8},()=>({topology:'A',note:'有具體規劃'})),concerns:[]};
 assert.deepEqual(resultPatch(d,{kind:'outline',...plan},'outline').sectionHeadings,plan.sectionHeadings);
 assert.equal(validateCompositionPlan(d,plan).outline.length,8);
 assert.throws(()=>validateCompositionPlan(d,{...plan,claims:[{...plan.claims[0],sourceUrls:['https://example.org/b']}]}));
});
