import { scrypt as derive, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { WorkspaceError } from './workspace.mjs';
const scrypt = promisify(derive);
const PARAMS = Object.freeze({ N: 32768, r: 8, p: 3, keylen: 64 });
let active = 0;
export function usernameInput(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(value)) throw new WorkspaceError('帳號需為3至64個英文字母、數字、點、底線或連字號。', 400);
  return value.toLowerCase();
}
export function passwordInput(value) {
  if (typeof value !== 'string' || [...value].length < 12 || [...value].length > 128 || Buffer.byteLength(value) > 512) throw new WorkspaceError('密碼需為12至128個字元。', 400);
  return value;
}
async function compute(password, salt) {
  if (active >= 4) throw new WorkspaceError('登入服務忙碌，請稍後再試。', 429);
  active++;
  try { return await scrypt(password, salt, PARAMS.keylen, { N: PARAMS.N, r: PARAMS.r, p: PARAMS.p, maxmem: 128 * 1024 * 1024 }); }
  finally { active--; }
}
export async function hashPassword(password) {
  passwordInput(password);
  const salt = randomBytes(32), hash = await compute(password, salt);
  return { v: 1, algorithm: 'scrypt', ...PARAMS, salt: salt.toString('base64url'), hash: hash.toString('base64url') };
}
export async function verifyPassword(password, saved) {
  passwordInput(password);
  const valid = saved?.v === 1 && saved.algorithm === 'scrypt' && Object.entries(PARAMS).every(([key, value]) => saved[key] === value) && typeof saved.salt === 'string' && /^[\w-]{43}$/.test(saved.salt) && typeof saved.hash === 'string' && /^[\w-]{86}$/.test(saved.hash);
  // Missing users still pay the same bounded derivation cost to avoid a fast username oracle.
  const actual = await compute(password, valid ? Buffer.from(saved.salt, 'base64url') : Buffer.alloc(32));
  const expected = valid ? Buffer.from(saved.hash, 'base64url') : Buffer.alloc(PARAMS.keylen);
  return timingSafeEqual(actual, expected) && valid;
}
