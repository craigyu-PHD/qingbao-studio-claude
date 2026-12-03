import { promises as fs, constants } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { Packer } from 'docx';
import { createWordDocument, safeFilename, toMarkdown } from '../src/lib/export.mjs';
import { today } from '../src/lib/core.mjs';

const MAX_BYTES = 25 * 1024 * 1024;

function resolveDirectory(directory, home) {
  if (typeof directory !== 'string' || !directory.trim()) throw new Error('請輸入儲存資料夾。');
  if (directory === '~') return home;
  if (directory.startsWith('~/')) return join(home, directory.slice(2));
  if (directory.startsWith('~') || !isAbsolute(directory)) throw new Error('儲存資料夾必須是家目錄下的絕對路徑，或以 ~/ 開頭。');
  return directory;
}

function inside(root, candidate) {
  const part = relative(root, candidate);
  return part === '' || (part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part));
}

/** Save an article to an existing, user-owned directory under the local home. */
export async function exportToFolder({ document, format, mode = 'review', directory }, { allowedRoot = homedir() } = {}) {
  if (!['word', 'md'].includes(format)) throw new Error('只支援 Word 或 Markdown 匯出。');
  if (!['review', 'submission'].includes(mode)) throw new Error('不支援的 Word 匯出版本。');
  const root = await fs.realpath(allowedRoot);
  const requested = resolveDirectory(directory, allowedRoot);
  const target = await fs.realpath(requested).catch(error => {
    if (error.code === 'ENOENT') throw new Error('儲存資料夾不存在；請先選擇既有資料夾。');
    throw error;
  });
  if (!inside(root, target)) throw new Error('儲存資料夾必須位於使用者家目錄內。');
  const stats = await fs.stat(target);
  if (!stats.isDirectory()) throw new Error('儲存位置不是資料夾。');
  if (typeof process.getuid === 'function' && stats.uid !== process.getuid()) throw new Error('儲存資料夾不屬於目前使用者。');
  if (!(stats.mode & 0o200)) throw new Error('儲存資料夾不可寫入。');
  await fs.access(target, constants.W_OK);

  // Validate submission before opening a destination file.
  const base = safeFilename(document?.title);
  const label = format === 'word' ? `${base}_${mode === 'submission' ? '投稿版' : '審閱版'}_${today()}` : `${base}_${today()}`;
  const extension = format === 'word' ? '.docx' : '.md';
  const buffer = format === 'word'
    ? await Packer.toBuffer(createWordDocument(document, mode))
    : Buffer.from(toMarkdown(document), 'utf8');
  try {
    if (!buffer.length || buffer.length > MAX_BYTES) throw new Error('匯出檔案大小不合理，已停止儲存。');
    for (let attempt = 1; attempt <= 100; attempt++) {
      const fileName = `${label}${attempt === 1 ? '' : `(${attempt})`}${extension}`;
      const path = join(target, fileName);
      let handle;
      try {
        handle = await fs.open(path, 'wx', 0o600);
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      try {
        await handle.writeFile(buffer);
        await handle.close();
        return { saved: true, path, fileName };
      } catch (error) {
        await handle.close().catch(() => {});
        await fs.unlink(path).catch(() => {});
        throw error;
      }
    }
    throw new Error('同名檔案已達100份，請換一個資料夾或稿件標題。');
  } finally {
    buffer.fill(0);
  }
}
