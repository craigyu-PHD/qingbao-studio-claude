import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

const privateAddress = address => {
  const ip = address.toLowerCase().replace(/^::ffff:/, '');
  if (ip.includes(':')) return ip === '::' || ip === '::1' || /^(fc|fd|fe[89ab]|ff)/.test(ip) || !/^[23]/.test(ip);
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a >= 224;
};
async function publicUrl(value, lookupImpl) {
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.port && !['80', '443'].includes(u.port)) throw Error('原文網址不是公開HTTP(S)來源。');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw Error('無法讀取本機或私人網路來源。');
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookupImpl(host, { all: true });
  if (!addresses.length || addresses.some(x => !isIP(x.address) || privateAddress(x.address))) throw Error('無法讀取本機或私人網路來源。');
  return { url: u.href, addresses: addresses.map(({ address }) => ({ address, family: isIP(address) })) };
}
function bounded(operation, signal, onLateValue) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason || Error('原文讀取已中止。'));
    signal.addEventListener('abort', stop, { once: true });
    Promise.resolve().then(() => { signal.throwIfAborted(); return operation(); }).then(value => {
      if (signal.aborted) { onLateValue?.(value); stop(); }
      else resolve(value);
    }, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
function pinnedRequest(url, addresses, signal, requestImpl) {
  const target = new URL(url);
  const send = requestImpl || (target.protocol === 'https:' ? httpsRequest : httpRequest);
  return new Promise((resolve, reject) => {
    const request = send(target, {
      method: 'GET', signal, agent: false,
      // Keep the original URL for Host and TLS certificate/SNI validation. Only
      // the socket address is pinned; Node must not perform a second DNS lookup.
      ...(target.protocol === 'https:' && !isIP(target.hostname.replace(/^\[|\]$/g, '')) ? { servername: target.hostname } : {}),
      lookup(_hostname, options, callback) {
        if (options.all) callback(null, addresses);
        else { const value = addresses.find(item => !options.family || item.family === options.family) || addresses[0]; callback(null, value.address, value.family); }
      },
      headers: { accept: 'text/html,text/plain', 'accept-encoding': 'identity', 'user-agent': 'QingbaoStudio/0.1 original-source-check' },
    }, response => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      const bodyless = [204, 205, 304].includes(response.statusCode);
      if (bodyless) response.resume();
      resolve(new Response(bodyless ? null : Readable.toWeb(response), { status: response.statusCode, headers }));
    });
    request.once('error', reject);
    request.end();
  });
}
// Cancellation is best effort and must not itself turn a bounded read into a hang.
const cancelBody = body => { try { Promise.resolve(body?.cancel()).catch(() => {}); } catch {} };
function originalText(html, type) {
  if (type.includes('text/plain')) return html.replace(/\s+/gu, ' ').trim();
  const content = html.replace(/<(script|style|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const article = content.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] || content.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || content;
  return article.replace(/<[^>]*>/g, ' ').replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_m, hex, dec) => { const code = parseInt(hex || dec, hex ? 16 : 10); return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '; }).replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;/g, x => ({ '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[x])).replace(/\s+/gu, ' ').trim();
}
export async function fetchQualityOriginal(source, { fetchImpl = fetch, lookupImpl = lookup, signal, requestImpl } = {}) {
  let target = source.url;
  const timeout = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(10000)]);
  for (let hop = 0; hop < 4; hop++) {
    const { url, addresses } = await bounded(() => publicUrl(target, lookupImpl), timeout);
    const response = await bounded(() => fetchImpl === fetch
      ? pinnedRequest(url, addresses, timeout, requestImpl)
      : fetchImpl(url, { redirect: 'manual', signal: timeout, headers: { accept: 'text/html,text/plain', 'accept-encoding': 'identity', 'user-agent': 'QingbaoStudio/0.1 original-source-check' } }), timeout, late => cancelBody(late.body));
    if ([301, 302, 303, 307, 308].includes(response.status)) { cancelBody(response.body); const location = response.headers.get('location'); if (!location) throw Error('原文重新導向缺少網址，尚未讀取。'); target = new URL(location, url).href; continue; }
    if (!response.ok) { cancelBody(response.body); throw Error(`原文回應HTTP ${response.status}，尚未讀取。`); }
    const type = response.headers.get('content-type') || '';
    if (!/text\/(html|plain)|application\/xhtml\+xml/i.test(type)) { cancelBody(response.body); throw Error('原文格式需人工核對；目前僅讀取HTML或純文字。'); }
    if (fetchImpl === fetch && !['', 'identity'].includes((response.headers.get('content-encoding') || '').toLowerCase())) { cancelBody(response.body); throw Error('原文未依要求提供未壓縮文字，需人工核對。'); }
    if (Number(response.headers.get('content-length')) > 1048576) { cancelBody(response.body); throw Error('原文超過讀取上限，需人工核對。'); }
    const reader = response.body?.getReader();
    if (!reader) throw Error('原文沒有可讀取內容。');
    const parts = []; let bytes = 0;
    try {
      while (true) { const { done, value } = await bounded(() => reader.read(), timeout); if (done) break; bytes += value.byteLength; if (bytes > 1048576) throw Error('原文超過讀取上限，需人工核對。'); parts.push(Buffer.from(value)); }
    } catch (error) { cancelBody(reader); throw error; }
    finally { reader.releaseLock(); }
    const rawText = originalText(Buffer.concat(parts).toString('utf8'), type);
    if (rawText.length < 80) throw Error('原文文字不足或頁面需JavaScript/登入，尚未取得可核對內容。');
    // Only this supplied portion may be claimed as read. A successful fetch is not proof of factual support.
    const text = rawText.slice(0, 16000);
    return { id: source.id, url: source.url, resolvedUrl: url, text, truncated: rawText.length > text.length, retrievedAt: new Date().toISOString(), contentHash: createHash('sha256').update(text).digest('hex') };
  }
  throw Error('原文重新導向超過上限，尚未讀取。');
}
