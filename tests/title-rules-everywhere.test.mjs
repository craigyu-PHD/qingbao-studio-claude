import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDoc } from '../src/lib/core.mjs';
import { emptyWorkflow } from '../src/lib/workflow-state.mjs';
import { tidyTopicTitle, inspectPlanningTitle, parseCollaborationResult, tidyResultTitles, buildCollaborationPrompt, titleContractPrompt } from '../src/lib/collaboration.mjs';
import { inspectSectionHeadings, normalizeDraftSection } from '../src/lib/writing-contract.mjs';
import { lintEditorial } from '../src/lib/editorial-standard.mjs';

test('兩岸論壇引號只允許「中」：其他「」本機去掉，國際瞭望保留一般引號', () => {
  assert.equal(tidyTopicTitle('「中共」整頓短劇　暴露宣傳焦慮', '兩岸論壇'), '中共整頓短劇　暴露宣傳焦慮');
  assert.equal(tidyTopicTitle('「中」國夢碎難掩　經濟虛空危機', '兩岸論壇'), '「中」國夢碎難掩　經濟虛空危機');
  assert.equal(tidyTopicTitle('「美國優先」重返：盟友承壓', '國際瞭望'), '「美國優先」重返　盟友承壓');
  assert.equal(inspectPlanningTitle('「中共」整頓短劇 暴露宣傳焦慮', '兩岸論壇').passed, false);
  assert.equal(inspectPlanningTitle('「中」國夢碎難掩 經濟虛空危機', '兩岸論壇').passed, true);
  assert.equal(inspectPlanningTitle('「美國優先」重返 盟友承壓', '國際瞭望').passed, true);
});

test('大綱、選題撰寫與全文修訂的題目和小標，解析時一律先清掉冒號', () => {
  const outline = { kind: 'outline', thesis: 't', concepts: 'c', titles: ['中共整頓短劇：暴露宣傳焦慮'], sectionHeadings: ['中共收緊網路：壓縮民營空間', 'b', 'c', 'd'], claims: [{ text: 'x', kind: '事實', sourceUrls: [], contested: false }], outline: [{ topology: 'A', note: 'n' }] };
  const parsed = parseCollaborationResult(JSON.stringify(outline), 'outline');
  assert.equal(parsed.titles[0], '中共整頓短劇　暴露宣傳焦慮');
  assert.equal(parsed.sectionHeadings[0], '中共收緊網路　壓縮民營空間');
  const article = parseCollaborationResult(JSON.stringify({ kind: 'article', title: '中共軍改——難掩虛空？', body: '正文：保留冒號給正文檢查' }), 'revise');
  assert.equal(article.title, '中共軍改　難掩虛空');
  assert.equal(article.body, '正文：保留冒號給正文檢查');
  const manuscript = tidyResultTitles({ kind: 'manuscript', title: '甲：乙', body: 'b', plan: { titles: ['甲：乙'], sectionHeadings: ['丙：丁'] } }, '兩岸論壇');
  assert.equal(manuscript.title, '甲　乙'); assert.equal(manuscript.plan.titles[0], '甲　乙'); assert.equal(manuscript.plan.sectionHeadings[0], '丙　丁');
});

test('分段撰稿回傳的題目也先修整；小標檢查同樣擋驚嘆號與破折號', () => {
  assert.equal(normalizeDraftSection({ title: '中共軍改：難掩虛空', paragraphs: ['第一段。', '第二段。'] }).title, '中共軍改　難掩虛空');
  const heads = ['中共收緊網路管制 壓縮民營經濟空間', '中共強推統戰工作 難掩基層動員疲態', '中共官方數據失真 暴露統計治理缺陷', '中共集權缺乏糾錯 決策失靈成為必然'];
  assert.equal(inspectSectionHeadings(heads, '兩岸論壇').passed, true);
  assert.equal(inspectSectionHeadings(['中共收緊網路管制！ 壓縮民營經濟空間', ...heads.slice(1)], '兩岸論壇').passed, false);
  assert.equal(inspectSectionHeadings(['「中共」收緊網路管制 壓縮民營經濟空間', ...heads.slice(1)], '兩岸論壇').passed, false);
});

test('兩岸論壇正文：我方視角硬擋、臺灣與民主對照提醒；勾傳統心防型或國際瞭望不擋', () => {
  const body = '北京宣稱演習屬於例行；我國與國軍密切監控，臺灣海峽情勢緊張，對照民主自由更顯其專制。';
  const strait = lintEditorial(body, { column: '兩岸論壇' });
  const hard = strait.find(i => i.label === '我方視角');
  assert.equal(hard.hard, true); assert.match(hard.sample, /我國/); assert.match(hard.sample, /國軍/);
  assert.equal(strait.find(i => i.label.startsWith('提及臺灣')).hard, false);
  assert.equal(strait.find(i => i.label === '民主自由對照').hard, false);
  assert.equal(lintEditorial('中國軍隊與中國軍演持續擴大。', { column: '兩岸論壇' }).length, 0);
  assert.equal(lintEditorial(body, { column: '兩岸論壇', taiwanMode: true }).some(i => i.label === '我方視角'), false);
  assert.equal(lintEditorial(body, { column: '國際瞭望' }).some(i => i.label === '我方視角'), false);
  assert.equal(lintEditorial(body).some(i => i.label === '我方視角'), false);
});

test('問小青對話也帶題目格式；傳統心防型勾選才送進材料', () => {
  const d = { ...makeDoc(), column: '兩岸論壇', collaboration: { ...emptyWorkflow(), request: '幫我想題目' } };
  const prompt = buildCollaborationPrompt(d, 'discuss', '幫我想三個題目');
  assert.match(prompt, /一律遵守下列格式/); assert.match(prompt, /不得有冒號/);
  assert.doesNotMatch(prompt, /傳統心防型」：論事規格/);
  const mode = buildCollaborationPrompt({ ...d, taiwanMode: true }, 'discuss', '幫我想三個題目');
  assert.match(mode, /作者本篇明確勾選「傳統心防型」/);
  const intl = buildCollaborationPrompt({ ...d, column: '國際瞭望', taiwanMode: true }, 'discuss', '幫我想三個題目');
  assert.doesNotMatch(intl, /作者本篇明確勾選「傳統心防型」/);
});

test('題目規則提示依專欄精簡：兩岸論壇不帶國際瞭望規則，反之亦然', () => {
  assert.match(titleContractPrompt('兩岸論壇'), /引號只用於「中」字/);
  assert.doesNotMatch(titleContractPrompt('兩岸論壇'), /國際瞭望/);
  assert.doesNotMatch(titleContractPrompt('國際瞭望'), /6＋6/);
  assert.match(titleContractPrompt('國際瞭望'), /不用冒號/);
});
