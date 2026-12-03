import test from 'node:test';
import assert from 'node:assert/strict';
import { jobPresentation, refreshWorkspaceStatus, cancelPendingStatus, acceptJobSnapshot } from '../src/lib/job-presentation.mjs';
const now = Date.parse('2026-10-07T12:00:00Z');
const task = { id: 'task', action: 'outline', createdAt: new Date(now-120000).toISOString() };
const latest = { summary: '舊回報：正在產生大綱', at: new Date(now-90000).toISOString() };
test('任務結束後不再顯示舊的執行期限', () => {
 for(const status of ['complete','cancelled','paused','failed']) {
  const p=jobPresentation({task,latest,now,job:{taskId:task.id,status,executionDeadlineAt:now+240000,updatedAt:new Date(now).toISOString()}});
  assert.equal(p.deadlineAt,null);assert.equal(p.active,false);
 }
});
test('供應商接力顯示正在切換與原因，仍可停止且不出現重試入口', () => {
 const p=jobPresentation({task,latest,now,job:{taskId:task.id,status:'running',provider:'groq',providerName:'Groq',model:'fixture-groq',runtime:{state:'switching',reason:'Google Gemini 忙碌，正在切換至 Groq。'}}});
 assert.equal(p.label,'正在切換模型');assert.equal(p.phase,'switching');assert.match(p.detail,/Gemini 忙碌.*Groq/);
 assert.equal(p.active,true);assert.equal(p.recoverable,false);assert.equal(p.recoveryLabel,null);
});
test('同一任務重試以本次執行重新計時，停止後保留本次耗時', () => {
 const job={taskId:task.id,status:'running',executionStartedAt:now-2000,updatedAt:new Date(now).toISOString(),runtime:{state:'generating'}};
 assert.equal(jobPresentation({task,latest,job,now}).elapsedSeconds,2);
 const ended={...job,status:'failed',updatedAt:new Date(now+8000).toISOString()};
 assert.equal(jobPresentation({task,latest,job:ended,now:now+60000}).elapsedSeconds,10);
});
test('實際backend數字期限可解析，生成小標修復時明列第幾次', () => {
 const p=jobPresentation({task,latest,now,job:{taskId:task.id,status:'running',executionDeadlineAt:now+240000,runtime:{state:'generating',attempt:4},validationFailure:{stage:'outline-headings'},retry:{headingAttempts:2,headingMaxAttempts:3}}});
 assert.equal(p.deadlineAt,new Date(now+240000).toISOString());
 assert.match(p.detail,/240 秒/);assert.doesNotMatch(p.detail,/NaN/);
 assert.equal(p.phase,'repairing');assert.equal(p.attempt,2);assert.match(p.label,/修復小標/);
});
test('停止失敗後計時固定，後續輪詢不繼續累加秒數', () => {
 const job={taskId:task.id,status:'failed',updatedAt:new Date(now-30000).toISOString(),canResume:true};
 const a=jobPresentation({task,latest,job,now}),b=jobPresentation({task,latest,job,now:now+60000});
 assert.equal(a.elapsedSeconds,90);assert.equal(b.elapsedSeconds,90);assert.match(a.label,/已停止/);
});
test('狀態正確 seam：逾期 running 不冒充仍在模型執行，失敗要標重試', () => {
  const expired = jobPresentation({task, latest, now, job: {taskId:task.id,status:'running',executionDeadlineAt:new Date(now-1).toISOString()}});
  assert.equal(expired.moving,false); assert.match(expired.label,/逾時|逾期|確認/);
  const failed = jobPresentation({task, latest, now, job:{taskId:task.id,status:'failed',canResume:true,error:'四小標未通過'}});
  assert.match(failed.label,/未通過|失敗/);assert.equal(failed.recoveryLabel,'重試');
});
test('慢稿庫 seam：job 已停止立即顯示，不被未完成的稿庫請求卡住', async () => {
  let resolveWorkspace;const slow = new Promise(resolve => {resolveWorkspace=resolve;});const adopted=[];
  const refresh = refreshWorkspaceStatus({readWorkspace:()=>slow,readJobs:async()=>({current:{status:'cancelled'}}),onWorkspace:()=>{},onJob:job=>adopted.push(job.status)});
  await new Promise(resolve=>setImmediate(resolve));
  try {assert.deepEqual(adopted,['cancelled']);} finally {resolveWorkspace({});await refresh;}
});

test('停止 call site seam：先回傳cancelled給UI，再等慢稿庫；不受模型啟動POST阻擋', async () => {
  let release;const workspace=new Promise(resolve=>{release=resolve;});const calls=[];
  const stopping=cancelPendingStatus({pending:task,readJobs:async()=>({current:{id:'job',taskId:task.id,status:'running'}}),stopJob:async id=>{calls.push(`stop:${id}`);return{job:{status:'cancelled'}};},onJob:job=>calls.push(job.status),readWorkspace:()=>{calls.push('read:workspace');return workspace;}});
  await new Promise(resolve=>setImmediate(resolve));
  try {assert.deepEqual(calls,['stop:job','cancelled','read:workspace']);} finally {release({});await stopping;}
});
test('quota與自然暫停、bounded repair、停止與無關任務，不被busy或舊回報混淆', () => {
  const present = (job, extras={}) => jobPresentation({task, latest, now, job:{taskId:task.id,...job}, ...extras});
  const repairing=present({status:'running',providerName:'測試模型商',model:'fixture-model',runtime:{state:'repairing',attempt:2,deadlineAt:new Date(now+45000).toISOString()},retry:{headingAttempts:2,headingMaxAttempts:3,checkpointPreserved:true}});
  assert.equal(repairing.label,'正在修復小標');assert.match(repairing.detail,/fixture-model|第 2 次修復|剩 45 秒/);assert.equal(repairing.recoveryLabel,null);assert.equal(repairing.recoverable,false);
  const quota=present({status:'paused',canResume:true,nextAttemptAt:new Date(now+5000).toISOString(),runtime:{state:'quota'}});
  assert.equal(quota.moving,false);assert.match(quota.label,/額度不足/);assert.equal(quota.recoverable,false);assert.equal(quota.retryWait,5);
  const paused=present({status:'paused',canResume:true,runtime:{state:'timeout'}});
  assert.equal(paused.recoveryLabel,'重試');assert.equal(paused.recoverable,true);assert.match(paused.label,/逾時/);
  const cancelled=present({status:'cancelled'});assert.equal(cancelled.label,'已停止');assert.equal(cancelled.canStop,false);assert.equal(cancelled.recoveryLabel,null);
  const wrong=present({taskId:'other',status:'running'});assert.equal(wrong.moving,false);assert.doesNotMatch(wrong.label,/執行中|修復/);
});
test('稿庫錯誤也不吞掉已回來的job狀態，job錯誤也不吞掉已回來的稿庫', async () => {
  const seen=[];
  await assert.rejects(refreshWorkspaceStatus({readWorkspace:async()=>{throw Error('workspace failure');},readJobs:async()=>({current:{status:'paused'}}),onJob:job=>seen.push(job.status),onWorkspace:()=>{}}), /workspace failure/);
  assert.deepEqual(seen,['paused']);
  await assert.rejects(refreshWorkspaceStatus({readWorkspace:async()=>({revision:7}),readJobs:async()=>{throw Error('job failure');},onWorkspace:w=>seen.push(w.revision),onJob:()=>{}}), /job failure/);
  assert.deepEqual(seen,['paused',7]);
});

test('停止已確認後，晚到poll不能回退busy；暫停後新resume仍可採用',()=>{
  const stopped={id:'job',status:'cancelled',updatedAt:'2026-10-07T12:00:02Z'};
  assert.equal(acceptJobSnapshot(stopped,{id:'job',status:'running',updatedAt:'2026-10-07T12:00:01Z'}),stopped);
  const paused={id:'job',status:'paused',updatedAt:'2026-10-07T12:00:02Z'},resumed={id:'job',status:'running',updatedAt:'2026-10-07T12:00:03Z'};
  assert.equal(acceptJobSnapshot(paused,resumed),resumed);assert.equal(acceptJobSnapshot(resumed,paused),resumed);
});
