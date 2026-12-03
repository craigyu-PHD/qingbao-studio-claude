import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDoc, makeSource, parseBackup, fingerprint, uid } from '../src/lib/core.mjs';
import { makeAssistantNote, assistantRecords } from '../src/lib/notebook.mjs';

const wrap = d => JSON.stringify({ schemaVersion: 1, activeId: d.id, documents: [d] });
const review = { kind: 'review', summary: '合成測試紀錄，未做實際新聞查核。', findings: [{ claim: '介面測試主張', status: '未能查核', evidence: '測試內容沒有外部來源。', url: '', suggestion: '僅驗證軟體保留結果，不判定內容真偽。' }] };

test('舊版V1備份自動補上研究紀錄，不遺失正文', () => {
  const d = makeDoc(); d.body = '保留的原稿'; delete d.assistantNotes;
  const restored = parseBackup(wrap(d)).documents[0];
  assert.deepEqual(restored.assistantNotes, []); assert.equal(restored.body, d.body);
});
test('研究紀錄保留完整可解析結果及稿件指紋', () => {
  const d = makeDoc(), note = makeAssistantNote(review, d, 'verify');
  assert.deepEqual(JSON.parse(note.result), review); assert.equal(note.fingerprint, fingerprint(d));
  assert.equal(note.origin, 'manual'); assert.equal(d.assistantNotes.length, 0);
});
test('超長AI結果明確拒絕，不截斷成破損JSON', () => {
  const result = { kind: 'review', summary: '文'.repeat(31000), findings: [{ claim: '文'.repeat(31000), status: '測試' }] };
  assert.throws(() => makeAssistantNote(result, makeDoc(), 'verify'), /60,000/);
});
test('搜尋紀錄明確區分外部手動、未確認與完成', () => {
  const d = makeDoc();
  assert.equal(makeAssistantNote(review, d, 'verify', { searched: false }).origin, 'api-unconfirmed');
  assert.equal(makeAssistantNote(review, d, 'verify', { searched: true }).origin, 'api-search');
  assert.equal(makeAssistantNote(review, d, 'verify').origin, 'manual');
});
test('來源連結拒絕腳本與超長URL，不改造假連結', () => {
  const note = makeAssistantNote(review, makeDoc(), 'verify', { searched: true, citations: [
    { title: '安全測試', url: 'https://example.com/test' },
    { title: '惡意測試', url: 'javascript:alert(1)' },
    { title: '超長測試', url: 'https://example.com/' + 'a'.repeat(2100) },
  ] });
  assert.deepEqual(note.citations, [{ title: '安全測試', url: 'https://example.com/test' }]);
});
test('舊版單一查核結果可回看，原始欄位不改寫', () => {
  const d = makeDoc(); d.research = JSON.stringify(review); const before = d.research;
  const notes = assistantRecords(d); assert.equal(notes.length, 1); assert.equal(notes[0].data.kind, 'review');
  assert.equal(d.research, before); assert.equal(d.assistantNotes.length, 0);
});
test('同一選題結果不在研究筆記重複顯示', () => {
  const d = makeDoc(), result = { kind: 'research', summary: '合成測試', topics: [], sources: [] };
  const note = makeAssistantNote(result, d, 'research'); d.research = note.result; d.assistantNotes = [note];
  assert.equal(assistantRecords(d).length, 1);
});
test('破損的舊版研究欄位保留並明示無法解析', () => {
  const d = makeDoc(); d.research = '{"kind":"review","summary":"截斷';
  const notes = assistantRecords(d); assert.equal(notes.length, 1); assert.equal(notes[0].data, null);
  assert.equal(notes[0].result, d.research);
});
test('備份拒絕重複來源識別碼，避免錯誤的證據連結', () => {
  const d = makeDoc(), source = makeSource(); d.sources = [source, { ...source }];
  assert.throws(() => parseBackup(wrap(d)), /重複識別碼/);
});
test('備份拒絕空白内部ID，找不到目前稿件則恢復第一篇', () => {
  const d = makeDoc(); d.outline = [{ id: '', topology: 'A', note: '' }];
  assert.throws(() => parseBackup(wrap(d)), /空白或重複/);
  d.outline = []; const data = JSON.parse(wrap(d)); data.activeId = 'missing';
  assert.equal(parseBackup(JSON.stringify(data)).activeId, d.id);
});
test('研究紀錄JSON備份可還原，記錄數量有上限', () => {
  const d = makeDoc(); d.assistantNotes = [makeAssistantNote(review, d, 'verify')];
  assert.deepEqual(parseBackup(wrap(d)).documents[0].assistantNotes, d.assistantNotes);
  d.assistantNotes = Array.from({ length: 13 }, () => ({ ...d.assistantNotes[0], id: uid() }));
  assert.throws(() => parseBackup(wrap(d)), /格式或版本/);
});
test('僅新增研究筆記不假裝修改或重新認證正文', () => {
  const d = makeDoc(), before = fingerprint(d); d.assistantNotes = [makeAssistantNote(review, d, 'verify')];
  assert.equal(fingerprint(d), before); d.body = '改動正文'; assert.notEqual(fingerprint(d), before);
});
