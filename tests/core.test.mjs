import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { Packer } from 'docx';
import { makeDoc, makeDemo, makeSource, makeClaim, countWords, titleParts, validDate, today, safeUrl, sourceProblems, stepProblems, audit, submission, fingerprint, parseBackup, outlineTemplate, RUBRIC, ATTESTATIONS, docSchema } from '../src/lib/core.mjs';
import { parseAIResult, buildFullPrompt } from '../src/lib/prompt.mjs';
import { createWordDocument } from '../src/lib/export.mjs';

// Synthetic fixtures test software gates, not real factual or editorial quality.
export function completeFixture() {
  const d = makeDoc();
  d.topic = '軟體測試用的合成事件，並非真實新聞。';
  d.conflict = '測試資料完整度與規則門檻。'; d.thesis = '軟體的可計算門檻必須確實執行，不能冒充人工查證。';
  d.title = '中共政策目標 檢驗執行成本';
  const seed = '公开資料需要核對原文條件與適用範圍政策目標須由證據支持分析保留判斷邊界';
  d.body = Array.from({ length: 8 }, (_, i) => {
    const content = `${'甲乙丙丁戊己庚辛'[i]}${seed.repeat(10)}`.slice(0, 275);
    return content.match(/.{1,55}/gu).join('。') + '。';
  }).join('\n\n');
  d.outline = outlineTemplate().map((p, i) => ({ ...p, note: `合成测试第${i + 1}段的功能對照，不作真實投稿。` }));
  d.sources = [0, 1].map(i => ({ ...makeSource(), title: `合成測試來源${i + 1}`, publisher: `不同原始機構${i + 1}`, url: `https://example.com/fixture-${i + 1}`, date: '2025-01-01', excerpt: '測試用原文摘錄，並非真實文件的摘錄。', status: 'verified', verificationNote: '僅測試表單與軟體規則，不主張實際查證新聞。' }));
  d.claims = [{ ...makeClaim(), text: '合成命題，測試來源對照功能。', sourceIds: d.sources.map(s => s.id), contested: true }];
  d.duplicate = { risk: 'low', query: '合成資料查重測試', checkedAt: '2025-01-02', urls: 'https://example.com/search-fixture', note: '這是測試資料，不是實際網路查重紀錄。', alternatives: '' };
  d.review = { reviewer: '軟體自動測試（非真實編輯審查）', note: '這是測試機制的合成資料，不能當作新聞真實性或文體合格證明。', scores: Object.fromEntries(RUBRIC.map(([k, , max]) => [k, max])), attest: Object.fromEntries(ATTESTATIONS.map(([k]) => [k, true])), fingerprint: '' };
  d.review.fingerprint = fingerprint(d);
  return d;
}

test('空白新稿符合資料型別，但無法通過正式投稿', () => { const d = makeDoc(); assert.equal(docSchema.safeParse(d).success, true); assert.equal(submission(d).ready, false); assert.ok(stepProblems(d, 0).length); });
test('計字口徑排除標點、空白，標題支援6＋6', () => { assert.equal(countWords('中共，A1！\n'), 4); assert.deepEqual(titleParts('中共政策目標 檢驗執行成本').map(p => p.count), [6, 6]); });
test('拒絕不安全網址與夾帶帳密網址', () => { for (const url of ['javascript:alert(1)', 'data:text/html,test', 'file:///etc/passwd', 'https://user:secret@example.com', 'not-a-url']) assert.equal(safeUrl(url), ''); assert.equal(safeUrl('https://example.com'), 'https://example.com/'); });
test('日期驗證拒絕不存在的日期', () => { assert.equal(validDate('2025-02-30'), false); assert.equal(validDate('2024-02-29'), true); assert.match(today(), /^\d{4}-\d{2}-\d{2}$/); });
test('來源不能只改狀態而略過摘錄與核對紀錄', () => { assert.ok(sourceProblems({ ...makeSource(), status: 'verified' }).length >= 5); const d = completeFixture(); d.sources[0].excerpt = ''; assert.ok(audit(d).blocking.some(x => x.code.startsWith('source-'))); });
test('高爭議命題要求兩個不同原始機構', () => { const d = completeFixture(); d.sources[1].publisher = d.sources[0].publisher; assert.ok(audit(d).blocking.some(x => x.code.startsWith('contested-'))); });
test('高爭議命題不能只靠第四級來源', () => { const d = completeFixture(); d.sources[1].tier = '4'; assert.ok(audit(d).blocking.some(x => x.code.startsWith('contested-'))); });
test('已移除與排除的來源不能繼續支持命題', () => { const d = completeFixture(); d.sources[0].status = 'excluded'; assert.ok(audit(d).blocking.some(x => x.code.startsWith('orphan-'))); });
test('三段相同拓撲構成阻斷', () => { const d = completeFixture(); d.outline.slice(0, 3).forEach(p => p.topology = 'A'); assert.ok(audit(d).blocking.some(x => x.code.startsWith('topology-'))); });
test('同段多次此一與二元轉向會阻斷', () => { const d = completeFixture(); d.body = '此一政策不是甲，而是乙；此一結果不是丙，而是丁。'; const ids = audit(d).blocking.map(x => x.code); assert.ok(ids.includes('this-1')); assert.ok(ids.includes('contrast-1')); });
test('跨段連續三句連接詞起手會阻斷', () => { const d = completeFixture(); d.body = '然而資料有限。\n\n因此須保留限定。\n\n此外證據不足。'; assert.ok(audit(d).blocking.some(x => x.code.startsWith('connectors-'))); });
test('高重複風險不能直接通過', () => { const d = completeFixture(); d.duplicate.risk = 'high'; assert.ok(audit(d).blocking.some(x => x.code === 'duplicate-high')); });
test('完整合成資料通過可計算門檻，評量不足91則不通過', () => { const d = completeFixture(); assert.equal(countWords(d.body), 2200); assert.equal(submission(d).blocking.length, 0, JSON.stringify(submission(d).blocking)); assert.equal(submission(d).ready, true); d.review.scores.facts = 10; assert.equal(submission(d).total, 90); assert.equal(submission(d).ready, false); });
test('人工評分超過單項配分或缺少核對聲明均失敗', () => { const d = completeFixture(); d.review.scores.syntax = 13; assert.equal(submission(d).ready, false); d.review.scores.syntax = 12; d.review.attest.facts = false; assert.equal(submission(d).ready, false); });
test('修改正文、來源或標題會使舊評量失效，切換步驟不會', () => { const d = completeFixture(); d.stage = 5; assert.equal(submission(d).ready, true); d.body += '修正'; assert.equal(submission(d).reviewed, false); const b = completeFixture(); b.sources[0].excerpt += '新內容'; assert.equal(submission(b).reviewed, false); });
test('教學示例永遠不冒充正式投稿', () => { assert.equal(submission(makeDemo()).ready, false); assert.ok(audit(makeDemo()).blocking.some(x => x.code === 'demo')); });
test('備份型別、版本及重複ID受到驗證', () => { assert.throws(() => parseBackup('not json')); assert.throws(() => parseBackup('{"schemaVersion":2}')); const d = makeDoc(); const b = { schemaVersion: 1, activeId: d.id, documents: [d] }; assert.equal(parseBackup(JSON.stringify(b)).documents.length, 1); b.documents.push(d); assert.throws(() => parseBackup(JSON.stringify(b))); });
test('惡意AI來源網址被清空，原稿不由解析器修改', () => { const r = parseAIResult('{"kind":"research","summary":"待查核","sources":[{"title":"測試","url":"javascript:alert(1)"}]}'); assert.equal(r.sources[0].url, ''); assert.throws(() => parseAIResult('{"kind":"article","body":"沒有標題"}')); });
test('提示詞包含32節規則並隔離不可信稿件資料', () => { const rules = readFileSync('src/data/writing-rules.md', 'utf8'); const prompt = buildFullPrompt(rules, makeDoc(), 'draft'); assert.ok(prompt.includes('三十二、終極原則')); assert.ok(prompt.includes('<untrusted_document>')); assert.ok(prompt.includes('不能') || prompt.includes('不得')); });
test('純投稿Word必須通過閘門，審閱版可處理未定稿', async () => { const d = makeDemo(); assert.throws(() => createWordDocument(d, 'submission')); const blob = await Packer.toBuffer(createWordDocument(d, 'review')); const zip = await JSZip.loadAsync(blob); const xml = await zip.file('word/document.xml').async('string'); assert.match(xml, /尚未完成正式投稿審查/); assert.match(xml, /事實查核與參考資料/); assert.match(xml, /人工編輯評量/); assert.ok(zip.file('word/footer1.xml')); mkdirSync('qa', { recursive: true }); writeFileSync('qa/教學示例_審閱版.docx', blob); });
test('正式Word是真正OOXML且只有標題與正文', async () => { const d = completeFixture(); const blob = await Packer.toBuffer(createWordDocument(d, 'submission')); assert.equal(blob.subarray(0, 2).toString(), 'PK'); const zip = await JSZip.loadAsync(blob); const xml = await zip.file('word/document.xml').async('string'); assert.ok(xml.includes(d.title)); assert.ok(!xml.includes('事實查核與參考資料')); assert.ok(!xml.includes('人工編輯評量')); assert.ok(!xml.includes('審閱草稿')); assert.equal(zip.file('word/header1.xml'), null); assert.ok((await zip.file('word/styles.xml').async('string')).includes('Noto Serif CJK TC')); assert.equal((xml.match(/<w:p>/g) || []).length, 9); writeFileSync('qa/合成測試_投稿格式.docx', blob); });
