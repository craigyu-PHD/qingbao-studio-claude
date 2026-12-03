import { taskPresentation } from './interaction.mjs';

const ACTIONS = { research: '研究候選主題', outline: '規劃正式題目與大綱', draft: '撰寫全文', compose: '撰寫全文', revise: '精修正文', quality: '檢核文章品質', discuss: '處理主題對話' };
const timestamp = value => typeof value === 'number' ? value : Date.parse(value);
const seconds = (value, now) => Math.max(0, Math.ceil((timestamp(value) - now) / 1000));

// The server owns execution state. Old progress is evidence, never proof that a model is still running.
export function jobPresentation(input) {
  const { task, latest, now = Date.now(), job, delivery } = input;
  const current = job && ((!task && ['cancelled', 'complete'].includes(job.status)) || job.taskId === task?.id) ? job : null;
  if (!current) return { ...taskPresentation({ ...input, job: null }), recoverable: false, recoveryLabel: null, active: !!task, canStop: !!task, elapsedSeconds: Math.max(0, Math.floor((now - timestamp(task?.createdAt || now)) / 1000)) };
  const runtime = current.runtime || {};
  const rawDeadline = runtime.deadlineAt || current.executionDeadlineAt;
  const deadlineMs = timestamp(rawDeadline);
  const deadline = Number.isFinite(deadlineMs) ? new Date(deadlineMs).toISOString() : null;
  const expired = current.status === 'running' && deadline && deadlineMs <= now;
  const repairing = runtime.state === 'generating' && current.validationFailure?.stage;
  const phase = expired ? 'timeout' : repairing === 'outline-headings' ? 'repairing' : repairing === 'outline-title' ? 'title-repairing' : runtime.state === 'generating' ? 'waiting' : runtime.state || current.status;
  const active = ['running', 'queued'].includes(current.status) && !expired;
  const model = current.model || runtime.model;
  const modelLabel = [current.providerName || current.provider, model].filter(Boolean).join(' · ') || '尚未指定模型';
  const action = ACTIONS[current.action || task?.action] || '處理任務';
  const remaining = deadline && !expired ? seconds(deadline, now) : null;
  const retryWait = current.nextAttemptAt ? seconds(current.nextAttemptAt, now) : 0;
  const age = latest?.at ? Math.max(0, Math.floor((now - Date.parse(latest.at)) / 1000)) : null;
  const repairingPlan = ['repairing','title-repairing'].includes(phase);
  const attempt = phase === 'repairing' ? current.retry?.headingAttempts || runtime.attempt || 0 : phase === 'title-repairing' ? current.retry?.titleAttempts || 1 : runtime.attempt || 0;
  const maxAttempts = phase === 'title-repairing' ? current.retry?.titleMaxAttempts : current.retry?.headingMaxAttempts;
  const attemptDetail = attempt ? `第 ${attempt} 次${repairingPlan ? '修復' : '嘗試'}${maxAttempts && repairingPlan ? `／最多 ${maxAttempts} 次` : ''}` : '';
  const recoverable = ['paused', 'failed'].includes(current.status) && current.canResume !== false && retryWait === 0 && !active;
  const recoveryLabel = ['failed','paused'].includes(current.status) ? '重試' : null;
  const recoveryAction = current.status === 'failed' ? 'retry' : current.status === 'paused' ? 'resume' : null;
  const startedAt = timestamp(current.executionStartedAt ?? task?.createdAt ?? now);
  const endedAt = expired ? deadlineMs : timestamp(current.updatedAt || runtime.lastActivityAt);
  const elapsedEnd = active ? now : Number.isFinite(endedAt) ? endedAt : startedAt;
  const elapsedSeconds = Math.max(0, Math.floor((elapsedEnd - startedAt) / 1000));
  const fields = { active, modelLabel, phase, attempt, elapsedSeconds, deadlineAt: active || expired ? deadline || null : null, recoverable, recoveryLabel, recoveryAction, retryWait, canStop: current.canCancel !== false && !['complete','cancelled'].includes(current.status) };
  const ending = [modelLabel, attemptDetail, remaining != null ? `本次執行剩 ${remaining} 秒` : '', age != null && active && age >= 30 ? `進度 ${age} 秒前回報，仍在等模型結果` : ''].filter(Boolean).join(' · ');
  if (current.status === 'cancelled') return { ...fields, label:'已停止', detail:'本次任務已停止；原稿與已保存進度保留。', moving:false };
  if (current.status === 'complete') return { ...fields, label:'任務已完成', detail:'結果已回填，等待作者審閱與核准。', moving:false };
  if (expired) return { ...fields, label:'執行逾時 · 確認狀態中', detail:'本次執行期限已到，正在確認伺服器保存狀態；確認暫停前不會重送任務。', moving:false, recoveryLabel:null, recoverable:false };
  if (current.status === 'failed') return { ...fields, label:'已停止 · 驗證未通過', detail:[current.error || runtime.reason || '本次處理未通過驗證。', modelLabel, current.retry?.checkpointPreserved ? '重試沿用已保存的大綱與段落。' : '原稿保留。'].join(' '), moving:false };
  if (current.status === 'paused') {
    const label = phase === 'quota' ? '額度不足 · 已保存暫停' : phase === 'timeout' ? '執行逾時 · 已保存暫停' : '已保存 · 暫停';
    return { ...fields, label, detail:[current.error || runtime.reason || '本次任務已暫停。', retryWait ? `等待 ${retryWait} 秒後可續跑。` : recoverable ? '可從已保存位置繼續。' : '目前無法重試，請先檢查模型設定與額度。', modelLabel].join(' '), moving:false };
  }
  const label = current.status === 'queued' ? '排隊等待' : phase === 'switching' ? '正在切換模型' : phase === 'repairing' ? '正在修復小標' : phase === 'title-repairing' ? '正在修復正式題目' : phase === 'retrying' ? '正在重試模型' : phase === 'waiting' ? '等待模型回應' : action;
  const detail = [runtime.reason || (phase === 'repairing' ? '正式題目、方向與八段規劃已保留；只修復四個小標。' : latest?.summary || (delivery?.status === 'sending' ? '任務已建立，正在取得執行狀態。' : '正在依目前稿件與作者要求處理。')), ending].filter(Boolean).join(' ');
  return { ...fields, label, detail, moving:active };
}

// Job status and manuscript refresh finish independently, so a slow manuscript cannot hide a stop or pause.
export async function refreshWorkspaceStatus({ readWorkspace, readJobs, onWorkspace, onJob }) {
  const results = await Promise.allSettled([
    Promise.resolve().then(readWorkspace).then(onWorkspace),
    Promise.resolve().then(readJobs).then(jobs => onJob(jobs.current)),
  ]);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
}

// Stop is acknowledged before fetching the manuscript, even while a model POST is still returning.
export async function cancelPendingStatus({ pending, readJobs, stopJob, readWorkspace, onJob }) {
  const current = (await readJobs()).current;
  if (current?.taskId === pending.id && !['complete', 'cancelled'].includes(current.status)) {
    const response = await stopJob(current.id);
    onJob(response.job);
  } else if (current?.taskId === pending.id) onJob(current);
  return readWorkspace();
}

// A late refresh must not repaint a confirmed stop as running.
export function acceptJobSnapshot(current, next) {
  if (!current || !next || current.id !== next.id) return next;
  if (['cancelled', 'complete'].includes(current.status) && next.status !== current.status) return current;
  if (Date.parse(next.updatedAt) < Date.parse(current.updatedAt)) return current;
  return next;
}
