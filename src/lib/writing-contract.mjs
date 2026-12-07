// Deterministic checks cannot establish factual accuracy or semantic parallelism.
// Keep this leaf module independent of core/workflow/quality to avoid import cycles.
export const countDraftCharacters = text => (String(text || '').match(/[\p{L}\p{N}]/gu) || []).length;
export function sectionLengthRange(doc, completed = []) {
  const prefixWords = completed.flat().reduce((n,text)=>n+countDraftCharacters(text),0), remainingSections = 4 - completed.length;
  const remainingMinWords = doc.minWords - prefixWords, remainingMaxWords = doc.maxWords - prefixWords;
  if (remainingSections <= 0) return {minWords:0,maxWords:0,hardMinWords:0,hardMaxWords:0,prefixWords,remainingSections,feasible:remainingMinWords<=0 && remainingMaxWords>=0};
  const minWords = Math.ceil(remainingMinWords / remainingSections), maxWords = Math.floor(remainingMaxWords / remainingSections);
  // Earlier groups allow 450–650 characters while reserving a feasible path for the rest.
  // The last group obeys the exact remaining whole-article budget.
  const hardMinWords = remainingSections === 1 ? remainingMinWords : Math.max(450,remainingMinWords - (remainingSections-1)*650);
  const hardMaxWords = remainingSections === 1 ? remainingMaxWords : Math.min(650,remainingMaxWords - (remainingSections-1)*450);
  const feasible = prefixWords + remainingSections*450 <= doc.maxWords && prefixWords + remainingSections*650 >= doc.minWords && hardMinWords <= hardMaxWords;
  return {minWords,maxWords,hardMinWords,hardMaxWords,prefixWords,remainingSections,feasible};
}
export function inspectDraftLength(doc, body) {
  const words = countDraftCharacters(body), minWords = doc.minWords, maxWords = doc.maxWords;
  const passed = words >= minWords && words <= maxWords;
  return { passed, words, minWords, maxWords, issues: passed ? [] : [{ code: 'draft-length', message: `正文 ${words} 字，需 ${minWords}–${maxWords} 字；不計空白與標點。` }] };
}
// 題目與小標的標點硬規則：一律不用冒號、問號、驚嘆號、破折號與西式引號（作者 writing-rules.md）。
// 〈兩岸論壇〉另規定引號只允許「中」這一種寫法；〈國際瞭望〉可保留一般「」引號。
// 放在這個葉模組，讓選題、大綱、分段撰稿、潤飾與小標檢查共用同一套判斷。
export const TITLE_PUNCTUATION = /[：:︰﹕∶？?！!"“”—–]|--/u;
const STRAIT_QUOTES = /[「」『』]/u;
export const hasTitlePunctuation = (value, column = '') => {
  const text = String(value || '');
  return TITLE_PUNCTUATION.test(text) || (column === '兩岸論壇' && STRAIT_QUOTES.test(text.split('「中」').join('中')));
};
/** 本機修整題目或小標：冒號、破折號與句中問號驚嘆號換成全形空格，句尾問號驚嘆號與西式引號去掉；〈兩岸論壇〉另去掉「中」以外的「」『』；不改字。 */
export function tidyTopicTitle(title = '', column = '') {
  let text = String(title).replace(/\s*(?:[：:︰﹕∶]|——|--|—|–)\s*/gu, '　').replace(/\s*[？?！!]+\s*(?=\S)/gu, '　').replace(/[？?！!"“”]/gu, '');
  if (column === '兩岸論壇') text = text.split('「中」').map(part => part.replace(/[「」『』]/gu, '')).join('「中」');
  return text.replace(/\s+/gu, m => (m.includes('　') ? '　' : ' ')).trim();
}
export const HEADING_CONTRACT_PROMPT = '四個小標題各採6＋6、7＋7或8＋8對仗，以一個空格隔開前後兩句；依事件與問題、動機與操作、矛盾與證據、制度或戰略診斷配置，四句型須有差異，不機械補字、不重述正文首句或提前取代結論。兩岸論壇每個小標須含「中」或「中共」，不提臺灣、台灣、我國、國軍。對仗須有內容與語義依據，真實與精確優先，資料不足回clarification。';
export function inspectSectionHeadings(headings, column) {
  const issues = [], structures = [];
  if (!Array.isArray(headings) || headings.length !== 4) issues.push({code:'heading-count',message:'全文需四個小標題。'});
  (Array.isArray(headings) ? headings : []).forEach((heading, i) => {
    const parts = String(heading).trim().split(/[\s，,、]+/u).filter(Boolean), left = countDraftCharacters(parts[0]), right = countDraftCharacters(parts[1]);
    const pattern = parts.length === 2 && left === right && [6,7,8].includes(left) ? `${left}+${right}` : null;
    structures.push({left,right,pattern});
    if (!pattern || hasTitlePunctuation(heading, column)) issues.push({code:'heading-structure',section:i+1,message:`第 ${i+1} 小標需6＋6、7＋7或8＋8兩句對仗。`});
    if (column === '兩岸論壇' && (!/中/u.test(heading) || /臺灣|台灣|我國|(?<!中」?)國軍/u.test(heading))) issues.push({code:'heading-column',section:i+1,message:`第 ${i+1} 小標須含「中」或「中共」，且不提臺灣、我國、國軍。`});
  });
  // Only explicit identical templates are blocked locally. Semantic diversity needs content review.
  const families = (Array.isArray(headings) ? headings : []).map(h => String(h).match(/難掩|暴露|凸顯|折射|揭示|顯示|反映/u)?.[0]);
  if (families.length === 4 && families[0] && families.every(x=>x===families[0])) issues.push({code:'heading-template',message:'四個小標全部使用同一顯性句型，需依各大段內容重寫。'});
  return {passed:issues.length===0,issues,structures};
}
function cleanParagraph(text) {
  return text.replace(/\r\n?/gu,'\n').split('\n').map(line=>line.replace(/^\s*>\s?/u,'').trim()).join('\n').trim();
}
export function normalizeDraftSection(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('回覆需為撰稿JSON物件。');
  let value = parsed.paragraphs;
  while (Array.isArray(value) && value.length === 1 && Array.isArray(value[0])) value = value[0];
  const input = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(input) || !input.length || input.some(x=>typeof x !== 'string' || x.length>15000)) throw Error('paragraphs需為兩個自然段的文字。');
  // Array entries, blank lines and sentence-ending line breaks are explicit boundaries. Only other soft wraps within an entry are joined.
  const ps = input.flatMap(text=>cleanParagraph(text).split(/\n\s*\n|(?<=[。！？!?][」』"”’]?)\n/gu)).map(text=>text.replace(/\*\*([^*]+)\*\*/gu,'$1').replace(/__([^_]+)__/gu,'$1').replace(/([A-Za-z0-9])\n([A-Za-z0-9])/gu,'$1 $2').split('\n').map(s=>s.trim()).join('')).filter(Boolean);
  if (ps.length!==2 || ps.some(x=>!x.trim())) throw Error(`本大段需恰有兩個自然段，收到 ${ps.length} 段；不任意拆分內容。`);
  return {title: typeof parsed.title === 'string' ? tidyTopicTitle(parsed.title) : '', paragraphs:ps};
}
