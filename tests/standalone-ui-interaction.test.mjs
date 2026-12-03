import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import { approvedFixture } from './fixtures.mjs';

let vite, InlinePlan;
before(async () => {
  vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  InlinePlan = (await vite.ssrLoadModule('/src/components/InlinePlan.jsx')).default;
});
after(async () => { await vite?.close(); });
function nodes(element) {
  if (!element || typeof element !== 'object') return [];
  return [element, ...[element.props?.children].flat(Infinity).flatMap(nodes)];
}
function plan(doc, options = {}) {
  const changes = [];
  const tree = InlinePlan({ doc, selected: true, onChange: change => changes.push(change), ...options });
  return { tree, changes, controls: nodes(tree) };
}

test('作者工作台直接編輯四個小標及八段，保留內部寫法與命題來源', () => {
  const doc = approvedFixture(), original = structuredClone(doc);
  const { tree, controls, changes } = plan(doc);
  const html = renderToStaticMarkup(tree);
  assert.equal(controls.filter(n => n.type === 'textarea' && /段規劃/.test(n.props['aria-label'] || '')).length, 8);
  assert.equal(controls.filter(n => n.type === 'input' && /組小標題/.test(n.props['aria-label'] || '')).length, 4);
  assert.doesNotMatch(html, /論證方式|新增命題|移除命題|來源連結|ip-methods|ip-claims/);
  controls.find(n => n.props?.['aria-label'] === '第 3 段規劃').props.onChange({ target: { value: '作者修正的第三段內容及依據' } });
  assert.equal(changes[0].outline[2].note, '作者修正的第三段內容及依據');
  assert.equal(changes[0].outline[2].topology, original.outline[2].topology);
  assert.deepEqual(changes[0].outline.filter((_p, i) => i !== 2), original.outline.filter((_p, i) => i !== 2));
  assert.equal(Object.hasOwn(changes[0], 'claims'), false);
  assert.equal(Object.hasOwn(changes[0], 'sources'), false);
  controls.find(n => n.props?.['aria-label'] === '第 2 組小標題').props.onChange({ target: { value: '作者小標題' } });
  assert.equal(changes[1].sectionHeadings[1], '作者小標題');
  assert.deepEqual(doc, original);
});

test('預覽與執行時禁止寫入，暫停狀態可要求重新規劃', () => {
  const doc = approvedFixture(), requests = [];
  const { controls, changes } = plan(doc, { disabled: true, canRewrite: true, onRewrite: text => requests.push(text) });
  const paragraph = controls.find(n => n.props?.['aria-label'] === '第 1 段規劃');
  assert.equal(paragraph.props.disabled, true);
  paragraph.props.onChange({ target: { value: '不得寫入' } });
  assert.deepEqual(changes, []);
  const actualRewrite = controls.find(n => n.type === 'button' && [n.props.children].flat(Infinity).includes('重新規劃'));
  assert.equal(actualRewrite.props.disabled, false);
  actualRewrite.props.onClick();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /由系統比對命題及原文來源/);
  const preview = plan(doc, { preview: { thesis: '待審方向' } });
  const direction = preview.controls.find(n => n.type === 'textarea' && n.props.value === '待審方向');
  assert.equal(direction.props.disabled, true);
  direction.props.onChange({ target: { value: '不得覆寫作者方向' } });
  assert.deepEqual(preview.changes, []);
});


test('選題後只展開選定主題，更換主題保留五個候選與原始索引', async () => {
  const { CandidateTopics } = await vite.ssrLoadModule('/src/Studio.jsx');
  const research = { topics: Array.from({ length: 5 }, (_, i) => ({ title: `合成候選${i + 1}`, angle: `合成方向${i + 1}` })), recommendation: { index: 2, reason: '合成推薦' } };
  const choices = [];
  const tree = CandidateTopics({ research, selectedIndex: 2, onChoose: index => choices.push(index) });
  const all = nodes(tree), details = all.find(n => n.type === 'details');
  assert.equal(details.props.open, undefined);
  assert.ok(nodes(details).some(n => n.type === 'summary' && [n.props.children].flat(Infinity).includes('更換主題 ')));
  const buttons = nodes(details).filter(n => n.type === 'button');
  assert.equal(buttons.length, 5);
  buttons[4].props.onClick();
  assert.deepEqual(choices, [4]);
  const selected = all.find(n => n.props?.className === 'selected-topic');
  assert.match(renderToStaticMarkup(selected), /合成候選3/);
  const unselected = CandidateTopics({ research, onChoose: index => choices.push(index) });
  assert.equal(nodes(unselected).some(n => n.type === 'details'), false);
  assert.equal(nodes(unselected).filter(n => n.type === 'button').length, 5);
  const disabled = CandidateTopics({ research, selectedIndex: 2, disabled: true, onChoose() {} });
  assert.ok(nodes(disabled).filter(n => n.type === 'button').every(n => n.props.disabled));
});

test('斷線仍可編輯大綱時，重新規劃按鈕尊重canRewrite且不送出無效請求', () => {
  const requests=[];
  const {controls}=plan(approvedFixture(),{disabled:false,canRewrite:false,onRewrite:request=>requests.push(request)});
  const rewrite=controls.find(node=>node.type==='button'&&[node.props.children].flat(Infinity).includes('重新規劃'));
  assert.equal(rewrite.props.disabled,true);
  rewrite.props.onClick();assert.deepEqual(requests,[]);
});
