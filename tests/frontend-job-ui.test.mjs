import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import { jobPresentation } from '../src/lib/job-presentation.mjs';
import { approvedFixture } from './fixtures.mjs';
let vite, JobRecovery, JobStatusDetails, InlinePlan;
before(async () => {
  vite = await createServer({ server:{middlewareMode:true,hmr:false}, appType:'custom' });
  ({JobRecovery, JobStatusDetails} = await vite.ssrLoadModule('/src/Studio.jsx'));
  InlinePlan = (await vite.ssrLoadModule('/src/components/InlinePlan.jsx')).default;
});
after(async()=>{await vite?.close();});
const nodes = element => !element || typeof element !== 'object' ? [] : [element,...[element.props?.children].flat(Infinity).flatMap(nodes)];
const task={id:'t',action:'outline',createdAt:'2026-10-07T12:00:00Z'};
const present=job=>jobPresentation({task,now:Date.parse(task.createdAt),job:{taskId:'t',...job}});
test('實際React重試按鈕 dispatch retry；busy或running沒有不可按的繼續按鈕',()=>{
  const actions=[];const props={onRetry:()=>actions.push('retry'),onResume:()=>actions.push('resume')};
  const failed=JobRecovery({...props,presentation:present({status:'failed',canResume:true,runtime:{state:'failed'},retry:{checkpointPreserved:true}})});
  const retry=nodes(failed).find(n=>n.type==='button');assert.equal(retry.props.children,'重試');retry.props.onClick();assert.deepEqual(actions,['retry']);
  const paused=JobRecovery({...props,presentation:present({status:'paused',canResume:true})});nodes(paused).find(n=>n.type==='button').props.onClick();assert.deepEqual(actions,['retry','resume']);
  assert.equal(JobRecovery({...props,presentation:present({status:'running'}),busy:false}),null);
  assert.equal(JobRecovery({...props,presentation:present({status:'paused'}),busy:true}),null);
  const quota=JobRecovery({...props,presentation:present({status:'paused',canResume:true,nextAttemptAt:'2026-10-07T12:00:30Z',runtime:{state:'quota'}})});
  assert.equal(nodes(quota).some(n=>n.type==='button'),false);assert.match(renderToStaticMarkup(quota),/等待 30 秒/);
});
test('任務狀態入口呈現模型與期限，資訊面板不重複建立控制',()=>{
  const presentation=present({status:'running',providerName:'測試商',model:'fixture-model',runtime:{state:'repairing',attempt:2,deadlineAt:'2026-10-07T12:00:45Z'}});
  const tree=JobStatusDetails({task,presentation,quotaDetail:'今日剩 4 次'}),html=renderToStaticMarkup(tree);
  assert.match(html,/正式題目與大綱/);assert.match(html,/fixture-model/);assert.match(html,/第 2 次/);assert.match(html,/本次執行期限/);assert.match(html,/今日剩 4 次/);assert.doesNotMatch(html,/繼續任務/);assert.equal(nodes(tree).some(n=>n.type==='button'),false);
});
test('事件先出，正式題目方向四组同框；每組2段，未完成仍保留舊大綱',()=>{
  const doc=approvedFixture(),original=structuredClone(doc);doc.title='';
  const tree=InlinePlan({doc,selected:true,disabled:true}),html=renderToStaticMarkup(tree),all=nodes(tree);
  assert.match(html,/正式題目待 AI 重新設計/);assert.ok(html.indexOf('選定事件與分析問題')<html.indexOf('正式題目、文章方向與四組大綱'));
  assert.doesNotMatch(html,/其他標題|採用標題候選/);
  const design=all.find(n=>n.props?.className==='plan-design'),groups=nodes(design).filter(n=>n.props?.className==='ip-group plan-section');
  assert.equal(groups.length,4);assert.ok(groups.every(group=>nodes(group).filter(n=>n.type==='textarea').length===2));
  assert.ok(nodes(design).some(n=>n.type==='input' && n.props.value===''));
  assert.ok(nodes(design).some(n=>n.type==='textarea'&&n.props.value===doc.thesis));assert.deepEqual(doc.outline,original.outline);assert.deepEqual(doc.sectionHeadings,original.sectionHeadings);
});
test('最大既有8段編輯規劃的實際React render維持低延遲',()=>{
  const doc=approvedFixture();doc.outline=doc.outline.map(p=>({...p,note:'合成測試規劃'.repeat(625)}));
  const start=performance.now();for(let i=0;i<25;i++)renderToStaticMarkup(InlinePlan({doc,disabled:true,selected:true}));
  const average=(performance.now()-start)/25;assert.ok(average<100,`最大8段平均render ${average.toFixed(2)} ms`);
});

test('待修復候選只作唯讀預覽，重試期間不覆寫作者已保存大綱或核准',()=>{
  const doc=approvedFixture(),original=structuredClone(doc);
  const preview={status:'unvalidated',title:'待修復正式標題',thesis:'待修復方向',concepts:'合成設計概念',outline:doc.outline.map(p=>({...p,note:'待修復規劃'})),sectionHeadings:['待修復小標','','','']};
  const changes=[],tree=InlinePlan({doc,preview,previewLabel:'待修復規劃 · 尚未核准',onChange:x=>changes.push(x),selected:true});
  assert.match(renderToStaticMarkup(tree),/待修復規劃 · 尚未核准/);assert.ok(nodes(tree).filter(n=>n.type==='textarea'||n.type==='input').every(n=>n.props.disabled));
  nodes(tree).find(n=>n.type==='input'&&n.props.value==='待修復正式標題').props.onChange({target:{value:'不可覆寫'}});
  assert.deepEqual(changes,[]);assert.deepEqual(doc,original);
});

test('空規劃只留外部產生大綱入口，完整大綱可重新規劃，失敗唯讀候選無新增入口',()=>{
  const complete=approvedFixture();
  const empty={...complete,outline:[],sectionHeadings:[]};
  const rewriteButtons=tree=>nodes(tree).filter(n=>n.type==='button'&&[n.props.children].flat(Infinity).includes('重新規劃'));
  const emptyTree=InlinePlan({doc:empty,selected:true,disabled:false,canRewrite:true});
  assert.equal(rewriteButtons(emptyTree).length,0);
  const completeTree=InlinePlan({doc:complete,selected:true,disabled:false,canRewrite:true});
  assert.equal(rewriteButtons(completeTree).length,1);
  const incomplete={...complete,outline:complete.outline.map((p,i)=>i===7?{...p,note:'   '}:p)};
  assert.equal(rewriteButtons(InlinePlan({doc:incomplete,selected:true,canRewrite:true})).length,0);
  const failed=InlinePlan({doc:empty,preview:{...complete,status:'unvalidated'},previewLabel:'待修復規劃 · 尚未核准',disabled:true,canRewrite:false,selected:true});
  assert.equal(rewriteButtons(failed).length,0);assert.equal(nodes(failed).filter(n=>n.type==='textarea'&&/段規劃/.test(n.props['aria-label']||'')).length,8);
  assert.match(renderToStaticMarkup(failed),/待修復規劃 · 尚未核准/);
});
