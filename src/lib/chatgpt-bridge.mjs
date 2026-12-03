import { authorInstructions, buildCollaborationPrompt, parseCollaborationResult, resultPatch, validatePatch } from './collaboration.mjs';
import { articleSignature, actionProblem } from './workflow-state.mjs';
import { safeUrl, uid } from './core.mjs';

export function createChatTask(doc, action, feedback = '') {
  const problem = actionProblem(doc, action);
  if (problem) throw new Error(problem);
  const task = { id: uid(), documentId: doc.id, signature: articleSignature(doc), action };
  const materials = buildCollaborationPrompt(doc, action, feedback);
  task.prompt = `${authorInstructions(doc.mode)}\n\n${materials}\n\n【ChatGPT Sites 協作回傳】\n本次任務識別碼：${task.id}。只處理本次階段，不能替使用者核准大綱或最終稿。完成後請把原本要求的結果放進 result，回傳單一JSON：\n{"taskId":"${task.id}","result":{上述正常結果},"searchEvidence":{"queries":["實際使用的搜尋詞"],"urls":["實際讀取的原文網址"],"note":"搜尋與閱讀範圍；未搜尋就明確註明"}}\n若沒有搜尋，queries與urls填空陣列，不捏造。若目前網站提供 qingbao_stage_result 工具，可用它提交同一份JSON供使用者預覽，不能直接核准或套用。`;
  return task;
}

export function previewChatResult(raw, task, doc) {
  if (!task) throw new Error('請先由工作台建立本階段任務。');
  if (doc.id !== task.documentId || articleSignature(doc) !== task.signature) throw new Error('稿件已改變，請重新建立任務，避免舊結果覆蓋新內容。');
  if (typeof raw !== 'string' || raw.length > 250000) throw new Error('結果過大或格式不正確。');
  let envelope;
  try { envelope = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
  catch { throw new Error('請貼上完整 JSON 回傳結果。原稿沒有變更。'); }
  if (envelope.taskId !== task.id) throw new Error('任務識別碼不同，請貼上這次任務的結果。');
  const result = parseCollaborationResult(JSON.stringify(envelope.result), task.action);
  const evidence = envelope.searchEvidence || {};
  const queries = Array.isArray(evidence.queries) ? evidence.queries.filter(x => typeof x === 'string').slice(0, 20).map(x => x.slice(0, 1000)) : [];
  const urls = Array.isArray(evidence.urls) ? [...new Set(evidence.urls.map(safeUrl).filter(Boolean))].slice(0, 100) : [];
  return { result, searchEvidence: { queries, urls, note: typeof evidence.note === 'string' ? evidence.note.slice(0, 8000) : '' } };
}

export function prepareChatPatch(preview, task, doc, searchConfirmed = false) {
  if (doc.id !== task.documentId || articleSignature(doc) !== task.signature) throw new Error('稿件已改變，請重新建立任務。');
  const problem = actionProblem(doc, task.action);
  if (problem) throw new Error(problem);
  const searched = searchConfirmed && preview.searchEvidence.queries.length > 0 && preview.searchEvidence.urls.length > 0;
  const meta = { provider: 'ChatGPT 對話回填', model: '對話所選模型', searched,
    citations: preview.searchEvidence.urls.map(url => ({ url, title: url })) };
  const patch = resultPatch(doc, preview.result, task.action, meta);
  return patch ? validatePatch(doc, patch) : null;
}

export function registerChatTools(context, handlers) {
  if (typeof context?.registerTool !== 'function') return () => {};
  const names = ['qingbao_get_task', 'qingbao_stage_result'];
  context.registerTool({ name: names[0], description: '讀取使用者已在青報寫作室建立的當前階段任務與材料。沒有待辦時不自動建立任務。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true },
    execute: async () => handlers.getTask() });
  context.registerTool({ name: names[1], description: '提交青報任務結果供使用者預覽。僅填入預覽區，不修改稿件、不核准大綱、不確認最終稿。',
    inputSchema: { type: 'object', properties: { resultJson: { type: 'string', description: '含taskId、result、searchEvidence的完整JSON字串。' } }, required: ['resultJson'], additionalProperties: false },
    execute: async ({ resultJson }) => handlers.stageResult(resultJson) });
  return () => { if (typeof context.unregisterTool === 'function') for (const name of names) context.unregisterTool(name); };
}
