import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { makeDoc, fingerprint } from '../src/lib/core.mjs';
import { exportSignature } from '../src/lib/export-contract.mjs';
import { createLocalServer } from '../server/index.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { approvedFixture } from './fixtures.mjs';
import { createServer as createNetServer } from 'node:net';
import { exportToFolder } from '../server/export.mjs';

const article = () => {
  const d = makeDoc();
  d.title = '中共政策目標 檢驗執行成本';
  d.sectionHeadings = ['背景', '機制', '證據', '結論'];
  d.body = Array.from({ length: 8 }, (_, i) => `第${i + 1}段正文。`).join('\n\n');
  return d;
};

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'qingbao-export-'));
  const destination = join(root, 'output');
  await mkdir(destination);
  return { root, destination, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('本機存出真正 Word OOXML 與含四個小標的 Markdown', async () => {
  const f = await fixture();
  try {
    const d = article();
    const word = await exportToFolder({ document: d, format: 'word', mode: 'review', directory: f.destination }, { allowedRoot: f.root });
    assert.equal(word.saved, true);
    assert.ok(word.path.startsWith(await realpath(f.destination)));
    const bytes = await readFile(word.path);
    assert.equal(bytes.subarray(0, 2).toString(), 'PK');
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('word/document.xml').async('string');
    for (const heading of d.sectionHeadings) assert.ok(xml.includes(heading));
    assert.ok(xml.includes('事實查核與參考資料'));
    const md = await exportToFolder({ document: d, format: 'md', directory: '~/output' }, { allowedRoot: f.root });
    const content = await readFile(md.path, 'utf8');
    assert.equal((await stat(md.path)).mode & 0o777, 0o600);
    assert.equal((content.match(/^## /gm) || []).length, 4);
    assert.equal((content.match(/^第\d段正文。$/gm) || []).length, 8);
    await assert.rejects(exportToFolder({ document: d, format: 'word', mode: 'submission', directory: f.destination }, { allowedRoot: f.root }), /尚未完成|投稿閘門/);
  } finally { await f.cleanup(); }
});

test('拒絕相對路徑、家目錄外路徑與符號連結逃逸', async () => {
  const f = await fixture();
  const outside = await mkdtemp(join(tmpdir(), 'qingbao-outside-'));
  try {
    const d = article();
    await assert.rejects(exportToFolder({ document: d, format: 'md', directory: 'output' }, { allowedRoot: f.root }), /絕對路徑/);
    await assert.rejects(exportToFolder({ document: d, format: 'md', directory: outside }, { allowedRoot: f.root }), /家目錄/);
    const link = join(f.root, 'escape');
    await symlink(outside, link);
    await assert.rejects(exportToFolder({ document: d, format: 'md', directory: link }, { allowedRoot: f.root }), /家目錄/);
    await assert.rejects(exportToFolder({ document: d, format: 'md', directory: join(f.root, 'missing') }, { allowedRoot: f.root }), /不存在/);
    const file = join(f.root, 'regular-file');
    await writeFile(file, 'x');
    await assert.rejects(exportToFolder({ document: d, format: 'md', directory: file }, { allowedRoot: f.root }), /不是資料夾/);
  } finally { await f.cleanup(); await rm(outside, { recursive: true, force: true }); }
});

test('同名檔只加序號，不覆寫原檔', async () => {
  const f = await fixture();
  try {
    const d = article();
    const first = await exportToFolder({ document: d, format: 'md', directory: f.destination }, { allowedRoot: f.root });
    const original = await readFile(first.path);
    const second = await exportToFolder({ document: d, format: 'md', directory: f.destination }, { allowedRoot: f.root });
    assert.notEqual(first.path, second.path);
    assert.match(second.fileName, /\(2\)\.md$/);
    assert.deepEqual(await readFile(first.path), original);
    assert.equal((await readdir(f.destination)).length, 2);
  } finally { await f.cleanup(); }
});

async function apiFixture() {
  // The real API requires an existing, user-owned directory below the home.
  const root = await mkdtemp(join(homedir(), '.qingbao-export-api-'));
  const destination = join(root, 'output');
  await mkdir(destination);
  const reservation = createNetServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const local = await createLocalServer({ port, dbPath: join(root, 'test.sqlite'), keyPath: join(root, 'providers.json'), environment: {} });
  const server = local.app.listen(port, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${port}`;
  const { csrfToken } = await (await fetch(`${base}/api/health`)).json();
  const save = async document => {
    const w = await readWorkspace(local.db, 'standalone-owner');
    const result = await callWorkspaceTool(local.db, 'standalone-owner', 'qingbao_save_workspace', {
      expectedRevision: w.revision,
      library: { schemaVersion: 1, activeId: document.id, documents: [document] },
    });
    return result.structuredContent.currentDocument;
  };
  const request = async (document, format = 'word', mode = 'review') => {
    const res = await fetch(`${base}/api/exports`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
      body: JSON.stringify({ documentId: document.id, fingerprint: exportSignature(document), format, mode, directory: destination }),
    });
    return { status: res.status, data: await res.json() };
  };
  return { destination, save, request, async cleanup() {
    await new Promise(resolve => server.close(resolve)); await local.close();
    await rm(root, { recursive: true, force: true });
  } };
}

test('跨視窗字級變更拒絕過時匯出，重新讀取後 Word 採目前字級且 MD 正常', async () => {
  const f = await apiFixture();
  try {
    const original = await f.save(article());
    const current = await f.save({ ...original, bodyFontSize: 24 });
    assert.equal(fingerprint(original), fingerprint(current), '字級不撤銷內容核准');
    const stale = await f.request(original);
    assert.equal(stale.status, 409);
    assert.match(stale.data.error, /尚未同步/);
    assert.deepEqual(await readdir(f.destination), [], '拒絕前不得寫出任何檔案');
    const word = await f.request(current);
    assert.equal(word.status, 200);
    const zip = await JSZip.loadAsync(await readFile(word.data.path));
    const styles = await zip.file('word/styles.xml').async('string');
    assert.match(styles, /<w:sz w:val="36"\/>/, '24 螢幕像素對應18pt／36半點');
    const md = await f.request(current, 'md');
    assert.equal(md.status, 200);
    assert.match(await readFile(md.data.path, 'utf8'), /^# 中共政策目標/);
  } finally { await f.cleanup(); }
});

test('跨視窗核准、品質及人工審閱狀態變更均拒絕過時匯出', async () => {
  const f = await apiFixture();
  try {
    let original = await f.save(approvedFixture({ final: true }));
    for (const change of [
      d => ({ ...d, collaboration: { ...d.collaboration, finalAccepted: '' } }),
      d => ({ ...d, collaboration: { ...d.collaboration, quality: null } }),
      d => ({ ...d, review: { ...d.review, reviewer: '另一視窗的審閱者', note: '另一視窗新增的人工審閱紀錄' } }),
    ]) {
      const current = await f.save(change(original));
      assert.equal(fingerprint(original), fingerprint(current), '審閱紀錄不改文章內容簽章');
      const stale = await f.request(original);
      assert.equal(stale.status, 409);
      assert.deepEqual(await readdir(f.destination), []);
      original = current;
    }
    const currentReview = await f.request(original);
    assert.equal(currentReview.status, 200);
    const zip = await JSZip.loadAsync(await readFile(currentReview.data.path));
    const xml = await zip.file('word/document.xml').async('string');
    assert.ok(xml.includes('AI 檢核或最終確認尚未完成'));
    const submission = await f.request(original, 'word', 'submission');
    assert.equal(submission.status, 422, '同步簽章不能繞過投稿核准閘門');
  } finally { await f.cleanup(); }
});
