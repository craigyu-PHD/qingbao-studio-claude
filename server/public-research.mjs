// Public metadata acquisition only. RSS/search snippets are not article originals or deep reading.
export const PUBLIC_RESEARCH_CHANNELS = ['gdelt', 'cna-rss', 'wikipedia'];
const safeUrl = value => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) && !u.username && !u.password && u.href.length <= 2000 ? u.href : ''; } catch { return ''; } };
const text = value => String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ').replace(/&#(?:x([\da-f]+)|(\d+));/gi, (_m, hex, dec) => { const n = parseInt(hex || dec, hex ? 16 : 10); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '; }).replace(/&amp;|&lt;|&gt;|&quot;|&apos;|&nbsp;/g, x => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' }[x])).replace(/\s+/gu, ' ').trim();
const isoDate = value => { const n = Date.parse(value); return Number.isFinite(n) ? new Date(n).toISOString() : ''; };
export function taskMaterial(task) {
  const startTag = '<untrusted_material>\n', endTag = '\n</untrusted_material>';
  const start = task.prompt.indexOf(startTag), end = task.prompt.lastIndexOf(endTag);
  if (start < 0 || end <= start) throw Error('研究任務缺少完整材料，未啟動搜尋。');
  return JSON.parse(task.prompt.slice(start + startTag.length, end));
}
export function publicResearchQuery(material, action = "research") {
  const input = action === 'quality'
    ? [material.topic, material.title, material.conflict, material.thesis].filter(Boolean).join(' ')
    : `${material.feedback || ''} ${material.goal || ''} ${material.topic || ''}`;
  const suppliedEnglish = (input.match(/[A-Za-z][A-Za-z0-9'-]{2,}/g) || []).filter(x => !['http', 'https', 'www', 'com'].includes(x.toLowerCase())).slice(0, 10);
  const terms = [];
  for (const [pattern, term] of [[/兩岸|中國|中共|台海|臺海/, 'China Taiwan'], [/美國/, 'United States'], [/日本/, 'Japan'], [/寮國|老撾|老挝/, 'Laos'], [/柬埔寨/, 'Cambodia'], [/越南/, 'Vietnam'], [/泰國|泰国/, 'Thailand'], [/緬甸|缅甸/, 'Myanmar'], [/菲律賓|菲律宾/, 'Philippines'], [/印尼|印度尼西亞/, 'Indonesia'], [/印度(?!尼西亞)/, 'India'], [/韓國|南韓|韩国/, 'South Korea'], [/北韓|朝鮮/, 'North Korea'], [/歐洲|歐盟/, 'European Union'], [/俄羅斯|俄烏/, 'Russia'], [/烏克蘭|俄烏/, 'Ukraine'], [/人工智慧|\bAI\b/i, 'artificial intelligence'], [/軍|國防|演習/, 'military'], [/經濟|貿易|關稅/, 'trade'], [/科技|半導體/, 'technology'], [/外交/, 'diplomacy']]) if (pattern.test(input)) terms.push(term);
  const fallback = material.column === '兩岸論壇' ? 'Taiwan China policy' : 'international relations geopolitics';
  return [...new Set([...suppliedEnglish, ...terms])].join(' ').trim() || fallback;
}
export class PublicSearchError extends Error {
  constructor(message, { retryAfter = 0, failures = [] } = {}) { super(message); this.retryAfter = retryAfter; this.failures = failures; }
}
async function boundedText(url, { fetchImpl, signal }) {
  const boundedSignal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(12000)]);
  const bound = promise => new Promise((resolve, reject) => {
    const stop = () => reject(boundedSignal.reason || Error('公開來源讀取逾時。'));
    if (boundedSignal.aborted) { stop(); return; }
    boundedSignal.addEventListener('abort', stop, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => boundedSignal.removeEventListener('abort', stop));
  });
  const response = await bound(fetchImpl(url, { signal: boundedSignal, headers: { accept: 'application/json,application/rss+xml,text/xml', 'user-agent': 'QingbaoStudio/0.1 public-metadata-research' } }));
  if (!response.ok) {
    await response.body?.cancel();
    const seconds = Number(response.headers.get('retry-after'));
    const retryAfter = response.status === 429 ? Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, 300000) : 60000 : 0;
    throw new PublicSearchError(`公開來源回應HTTP ${response.status}。`, { retryAfter });
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error('公開來源沒有可讀取內容。');
  const chunks = []; let bytes = 0;
  while (true) { const part = await bound(reader.read()); if (part.done) break; bytes += part.value.byteLength; if (bytes > 1048576) { await reader.cancel(); throw Error('公開來源超過1 MiB上限。'); } chunks.push(Buffer.from(part.value)); }
  return { text: Buffer.concat(chunks).toString('utf8'), status: response.status, url };
}
const inWindow = (date, today, days) => {
  const stamp = Date.parse(date), end = Date.parse(`${today}T23:59:59+08:00`);
  return Number.isFinite(stamp) && Number.isFinite(end) && stamp <= end && stamp >= end - days * 86400000;
};
export async function publicSearch(task, { fetchImpl = fetch, signal, cooldowns = {}, clock = Date.now } = {}) {
  const material = taskMaterial(task), query = publicResearchQuery(material, task.action);
  const today = /^\d{4}-\d{2}-\d{2}$/.test(material.today || '') ? material.today : new Date(clock()).toISOString().slice(0, 10);
  const days = Math.min(365, Math.max(1, Number(material.recentDays) || 30));
  const gdelt = new URL('https://api.gdeltproject.org/api/v2/doc/doc');
  gdelt.search = new URLSearchParams({ query, mode: 'artlist', format: 'json', maxrecords: '40', sort: 'datedesc', timespan: `${Math.min(days, 90)}d` });
  const wiki = new URL('https://en.wikipedia.org/w/api.php');
  wiki.search = new URLSearchParams({ action: 'query', list: 'search', srsearch: query, srlimit: '10', srprop: 'timestamp|snippet', format: 'json' });
  const rss = material.column === '兩岸論壇' ? 'https://feeds.feedburner.com/rsscna/mainland' : 'https://feeds.feedburner.com/rsscna/intworld';
  const definitions = [
    { id: 'gdelt', url: gdelt.href, parse: raw => {
      const json = JSON.parse(raw); if (!Array.isArray(json.articles)) throw Error('GDELT沒有有效article清單。');
      return json.articles.map(a => {
        const seen = /^\d{8}T\d{6}Z$/.test(a.seendate || '') ? `${a.seendate.slice(0,4)}-${a.seendate.slice(4,6)}-${a.seendate.slice(6,8)}T${a.seendate.slice(9,11)}:${a.seendate.slice(11,13)}:${a.seendate.slice(13,15)}Z` : isoDate(a.seendate);
        return { title: text(a.title).slice(0, 500), url: safeUrl(a.url), publisher: text(a.domain).slice(0, 300), excerpt: 'GDELT標題與索引metadata；尚未閱讀原文。', observedAt: seen, publishedAt: '', date: '', kind: 'news', channel: 'gdelt' };
      }).filter(a => a.title && a.url && inWindow(a.observedAt, today, days));
    } },
    { id: 'cna-rss', url: rss, parse: raw => {
      if (!/<rss\b/i.test(raw)) throw Error('中央通訊社沒有有效RSS內容。');
      const field = (item, name) => text(item.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'))?.[1]);
      return [...raw.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(m => {
        const publishedAt = isoDate(field(m[1], 'pubDate'));
        return { title: field(m[1], 'title').slice(0, 500), url: safeUrl(field(m[1], 'link')), publisher: '中央通訊社', excerpt: field(m[1], 'description').slice(0, 2000), publishedAt, date: publishedAt ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date(publishedAt)) : '', kind: 'news', channel: 'cna-rss' };
      }).filter(a => a.title && a.url && inWindow(a.publishedAt, today, days));
    } },
    { id: 'wikipedia', url: wiki.href, parse: raw => {
      const json = JSON.parse(raw); if (!Array.isArray(json.query?.search)) throw Error('Wikipedia沒有有效搜尋清單。');
      return json.query.search.map(a => ({ title: text(a.title).slice(0, 500), url: safeUrl(`https://en.wikipedia.org/wiki/${encodeURIComponent(a.title.replace(/ /g, '_'))}`), publisher: 'Wikipedia（背景）', excerpt: text(a.snippet), modifiedAt: isoDate(a.timestamp), publishedAt: '', date: '', kind: 'background', channel: 'wikipedia' })).filter(a => a.title && a.url);
    } },
  ];
  const outcomes = await Promise.allSettled(definitions.map(async d => {
    if ((cooldowns[d.id] || 0) > clock()) throw new PublicSearchError('公開搜尋通道仍在有限冷卻中。', { retryAfter: cooldowns[d.id] - clock() });
    const response = await boundedText(d.url, { fetchImpl, signal });
    return { id: d.id, url: response.url, httpStatus: response.status, sources: d.parse(response.text) };
  }));
  if (signal?.aborted) throw signal.reason || Error('搜尋已中止。');
  const channels = [], failures = [], collected = [];
  outcomes.forEach((result, i) => {
    if (result.status === 'fulfilled') { channels.push({ id: result.value.id, url: result.value.url, httpStatus: result.value.httpStatus, sourceCount: result.value.sources.length }); collected.push(...result.value.sources); }
    else { const error = result.reason; if (error.retryAfter) cooldowns[definitions[i].id] = clock() + error.retryAfter; failures.push({ id: definitions[i].id, message: error.message, retryAfter: error.retryAfter || 0 }); }
  });
  const sources = collected.filter((s, i, all) => all.findIndex(x => x.url === s.url) === i).slice(0, 50);
  if (!sources.length) throw new PublicSearchError('公開HTTP搜尋與RSS未取得可用來源；不能宣稱已完成搜尋。', { retryAfter: Math.min(...failures.map(f => f.retryAfter).filter(Boolean), 60000), failures });
  const newsCount = sources.filter(s => s.kind === 'news').length;
  const limitations = ['取得的是搜尋metadata／RSS標題前言；尚未逐篇閱讀原文或核對事件日期。', 'Wikipedia修改時間只代表條目修改，不是新聞發布或事件日期。', '中央通訊社RSS只含最新20則左右，不支援query或完整日期覆蓋；依實際pubDate篩選，不能宣稱完整新聞檢索。', '中央通訊社RSS僅供個人、非營利非商業使用；保留中央通訊社歸屬，RSS不授權全文。', ...(newsCount ? [] : ['只有百科背景資料，無近期新聞來源；不能據此產生近期選題。'])];
  return { searched: true, query, queries: [query], sources, newsCount, channels, failures, text: JSON.stringify({ sources, limitations }), limitations, retrievedAt: new Date(clock()).toISOString() };
}
export function validPublicSearch(result) {
  return result?.searched === true && Array.isArray(result.sources) && result.sources.length > 0 && result.sources.every(s => !!safeUrl(s.url) && typeof s.title === 'string' && !!s.title.trim() && s.title.length <= 500) && Array.isArray(result.queries) && result.queries.some(q => /^[\x20-\x7e]+$/.test(q) && q.trim()) && Array.isArray(result.channels) && result.channels.some(c => c.httpStatus === 200 && c.sourceCount > 0 && !!safeUrl(c.url));
}
