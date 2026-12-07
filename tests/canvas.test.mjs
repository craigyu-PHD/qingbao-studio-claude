import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { Packer } from 'docx';
import { makeDoc, docSchema, fingerprint, parseBackup, paragraphs } from '../src/lib/core.mjs';
import { createWordDocument, toMarkdown } from '../src/lib/export.mjs';
import { replaceSelection } from '../src/lib/selection.mjs';

const fixture = () => {
  const d = makeDoc();
  d.title = '中共政策目標 檢驗執行成本';
  d.sectionHeadings = ['第一節', '第二節', '第三節', '第四節'];
  d.body = Array.from({ length: 8 }, (_, i) => `第${i + 1}段內容。`).join('\n\n');
  return d;
};

test('小標題與正文分離；舊備份補預設值，字級變化不撤銷內容審閱', () => {
  const d = fixture();
  assert.equal(paragraphs(d.body).length, 8);
  assert.equal(d.body.includes('第一節'), false);
  assert.equal(docSchema.parse(d).sectionHeadings.length, 4);
  const before = fingerprint(d);
  d.bodyFontSize = 24;
  assert.equal(fingerprint(d), before);
  d.sectionHeadings[0] = '新第一節';
  assert.notEqual(fingerprint(d), before);
  const old = makeDoc();
  delete old.sectionHeadings;
  delete old.bodyFontSize;
  const restored = parseBackup(JSON.stringify({ schemaVersion: 1, activeId: old.id, documents: [old] })).documents[0];
  assert.deepEqual(restored.sectionHeadings, []);
  assert.equal(restored.bodyFontSize, 16);
});

test('Markdown依序輸出四小標與各兩段，正文仍是八個自然段', () => {
  const d = fixture(), md = toMarkdown(d);
  assert.equal((md.match(/^## /gm) || []).length, 4);
  assert.equal((md.match(/^第\d段內容。$/gm) || []).length, 8);
  for (let i = 0; i < 4; i++) assert.ok(md.indexOf(`## ${d.sectionHeadings[i]}`) < md.indexOf(`第${i * 2 + 1}段內容。`));
});

test('Markdown文末附參考來源超連結，排除的來源不列', () => {
  const d = { ...fixture(), sources: [{ url: 'https://example.org/a', title: '甲來源', publisher: '甲社', date: '2026-12-01', status: 'pending' }, { url: 'https://example.org/b', title: '乙來源', status: 'excluded' }] };
  const md = toMarkdown(d);
  assert.match(md, /\*\*參考來源\*\*\n\n1\. \[甲來源\]\(https:\/\/example\.org\/a\)　甲社　2026-12-01/);
  assert.doesNotMatch(md, /乙來源/);
  assert.equal((md.match(/^## /gm) || []).length, 4);
});

test('Word OOXML：標題置中，四小標加粗且正文保持八段', async () => {
  const d = fixture();
  const zip = await JSZip.loadAsync(await Packer.toBuffer(createWordDocument(d, 'review')));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /<w:jc w:val="center"\/>/);
  for (const h of d.sectionHeadings) {
    const block = xml.split('<w:p>').find(part => part.includes(`>${h}</w:t>`));
    assert.ok(block?.includes('<w:b/>'), `${h} 應為粗體`);
  }
  for (const p of paragraphs(d.body)) assert.ok(xml.includes(p));
});

test('UTF-16圈選修訂重複文字與emoji只改指定位置', () => {
  const body = '相同😀。\n\n相同😀。';
  const start = body.lastIndexOf('相同😀');
  const selection = { start, end: start + '相同😀'.length, text: '相同😀' };
  assert.equal(replaceSelection(body, selection, '第二處'), '相同😀。\n\n第二處。');
});

test('封存到Google文件時，參考來源連結與粗體轉成HTML，正文特殊字元仍跳脫', async () => {
  const { markdownToHtml } = await import('../src/browser/google-drive.mjs');
  const html = markdownToHtml('# 題目\n\n正文<b>與&\n\n---\n\n**參考來源**\n\n1. [甲](https://a.org/x?a=1&b=2)');
  assert.match(html, /<p>正文&lt;b&gt;與&amp;<\/p>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<strong>參考來源<\/strong>/);
  assert.match(html, /<a href="https:\/\/a\.org\/x\?a=1&amp;b=2">甲<\/a>/);
});
