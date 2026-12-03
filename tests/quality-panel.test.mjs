import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { qualityStatus } from '../src/lib/workflow-state.mjs';
import { approvedFixture } from './fixtures.mjs';
let Panel, temporary;
before(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'qingbao-quality-panel-'));
  const require = createRequire(import.meta.url), outfile = join(temporary, 'panel.mjs');
  await build({ entryPoints: [fileURLToPath(new URL('../src/components/QualityReviewPanel.jsx', import.meta.url))], outfile, bundle: true, platform: 'node', format: 'esm', plugins: [{ name: 'shared-react', setup(builder) { builder.onResolve({ filter: /^react$/ }, () => ({ path: require.resolve('react'), external: true })); } }] });
  Panel = (await import(pathToFileURL(outfile).href)).default;
});
after(async () => { if (temporary) await rm(temporary, { recursive: true, force: true }); });
const html = (doc, result = doc.collaboration.quality?.result, quality = qualityStatus(doc)) => renderToStaticMarkup(React.createElement(Panel, { doc, result, quality, onReview() {}, onRevise() {} }));
test('品質面板顯示每分具體理由、逐段任務、來源原文與全稿精修', () => {
  const d = approvedFixture();
  const page = html(d);
  for (const value of ['每項分數與理由', '得分依據', '第 8 段', '段落任務', '已符合的簡短理由', '事實、事件與來源原文查核', '來源閱讀證據', '我的修改建議', '依建議精修', '改寫全稿']) assert.ok(page.includes(value), value);
});
test('逐段缺失會呈現引句、判斷理由與修正建議', () => {
  const d = approvedFixture();
  Object.assign(d.collaboration.quality.result.contentChecks[1].checks[0], { status: 'needs-work', severity: 'block', reason: '第二段只有資料重排，沒有比較或限定，分析深度不足。', advice: '補入官方目標與實際結果的比較。' });
  const page = html(d);
  assert.ok(page.includes('第二段只有資料重排'));
  assert.ok(page.includes('補入官方目標與實際結果的比較'));
  assert.ok(page.includes('仍有待核對或改善項目'));
});
test('第2版即使簽章與舊分數滿分仍顯示過時，未檢核明示待執行', () => {
  const d = approvedFixture(); d.collaboration.quality.result.standardVersion = 2;
  const stale = html(d);
  assert.ok(stale.includes('舊檢核已過時，請重新檢核'));
  assert.ok(stale.includes('目前品質分數：尚未確認'));
  assert.ok(!stale.includes('本次檢核符合投稿門檻'));
  const missing = html(approvedFixture({ quality: false }), null);
  assert.ok(missing.includes('尚未執行 AI 品質檢核'));
  assert.ok(missing.includes('我的修改建議'));
});
