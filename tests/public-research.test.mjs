import test from 'node:test';
// 測試資料固定在 2026-10-04；若用真實日期，過了 7 天的搜尋視窗後就會全部被當成過期新聞而失敗。
// 這裡把時鐘定錨在測試資料的日期，但仍照真實流速前進（逾時判斷照常運作）。
{
  const RealDate = Date, anchor = RealDate.parse('2026-10-04T12:00:00+08:00'), start = RealDate.now();
  const now = () => anchor + (RealDate.now() - start);
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } };
}
import assert from 'node:assert/strict';
import { publicSearch, validPublicSearch, publicResearchQuery, PublicSearchError } from '../server/public-research.mjs';
import { JobRunner, compactResearchExtra, compactTaskPrompt } from '../server/jobs.mjs';
import { ProviderError } from '../server/providers.mjs';
import { localDatabase } from '../scripts/local-db.mjs';
import { callWorkspaceTool, readWorkspace } from '../server/workspace.mjs';
import { approvedFixture, qualityFixture } from './fixtures.mjs';
import { qualityStatus } from '../src/lib/workflow-state.mjs';
const task = { action: 'research', prompt: '<untrusted_material>\n' + JSON.stringify({ column: '兩岸論壇', goal: '台海軍演與經濟政策', recentDays: 7, today: '2026-10-04' }) + '\n</untrusted_material>' };
const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
const rss = (count = 6) => `<rss><channel>${Array.from({ length: count }, (_, i) => `<item><title>合成事件${i+1}</title><link>https://www.cna.com.tw/news/acn/fixture${i+1}.aspx</link><pubDate>Sun, 04 Oct 2026 10:00:00 +0800</pubDate><description><![CDATA[僅為合成測試事件${i+1}的前言，並非真實新聞報導。]]></description></item>`).join('')}</channel></rss>`;
const metadataFetch = async url => {
  if (url.includes('gdelt')) return json({ articles: [{ title: '合成獨立報導', url: 'https://example.org/recent', domain: 'example.org', seendate: '20261004T010203Z' }] });
  if (url.includes('feedburner')) return new Response(rss(), { headers: { 'content-type': 'text/xml' } });
  if (url.includes('wikipedia.org/w/api.php')) return json({ query: { search: [{ title: 'Taiwan Strait', snippet: 'Synthetic background only', timestamp: '2026-10-04T01:00:00Z' }] } });
  throw Error('未知測試來源');
};
const store = eligibleIds => ({ get: id => eligibleIds.includes(id) ? 'synthetic-key' : '', eligible: id => eligibleIds.includes(id), credentials: id => ({ key: 'synthetic-key', ...(id === 'cloudflare' ? { accountId: 'a'.repeat(32) } : {}) }) });
const settle = async (runner, id) => { const deadline = Date.now()+2000; while (runner.read(id).status === 'running' && Date.now()<deadline) await new Promise(r=>setTimeout(r,5)); return runner.read(id); };
async function prepare(db, action = 'research', document) {
  const w = await readWorkspace(db, 'standalone-owner');
  if (document) await callWorkspaceTool(db, 'standalone-owner', 'qingbao_save_workspace', { expectedRevision: w.revision, library: { schemaVersion:1, activeId:document.id, documents:[document] } });
  const next = await readWorkspace(db, 'standalone-owner');
  return (await callWorkspaceTool(db, 'standalone-owner', 'qingbao_prepare_task', { expectedRevision:next.revision, documentId:next.library.activeId, action, feedback:'請找近期五個候選' })).structuredContent.pendingTask;
}

test('公共搜尋三通道獨立並行，查詢英文；RSS發布/索引觀測/百科修改日期分開', async () => {
  const seen = [];
  const result = await publicSearch(task, { fetchImpl: async url => { seen.push(url); return metadataFetch(url); } });
  assert.equal(seen.length, 3); assert.equal(validPublicSearch(result), true); assert.match(result.query, /^[\x20-\x7e]+$/);
  assert.ok(result.query.includes('military')); assert.equal(result.newsCount, 7);
  assert.equal(result.sources.find(s=>s.channel==='cna-rss').date, '2026-10-04');
  assert.equal(result.sources.find(s=>s.channel==='gdelt').date, '');
  const wiki=result.sources.find(s=>s.channel==='wikipedia'); assert.equal(wiki.kind,'background'); assert.equal(wiki.date,''); assert.ok(wiki.modifiedAt);
  assert.ok(result.limitations.some(x=>x.includes('尚未逐篇閱讀原文')));
});
test('GDELT429只有一次請求並保存有限冷卻，RSS/Wikipedia仍可取得來源', async () => {
  const cooldowns={}; let requests=0;
  const fetchImpl=async url=> { if(url.includes('gdelt')) { requests++; return new Response('',{status:429,headers:{'retry-after':'5'}}); } return metadataFetch(url); };
  const first=await publicSearch(task,{fetchImpl,cooldowns}); const second=await publicSearch(task,{fetchImpl,cooldowns});
  assert.equal(requests,1); assert.ok(cooldowns.gdelt>Date.now()); assert.equal(first.searched,true); assert.equal(second.searched,true);
  assert.ok(first.failures.some(f=>f.id==='gdelt'));
});
test('HTTP200空清單/MediaWikierror/無效RSS不宣稱搜尋完成', async () => {
  await assert.rejects(()=>publicSearch(task,{fetchImpl:async url=>url.includes('gdelt')?json({articles:[]}):url.includes('wikipedia')?json({error:{code:'missingtitle'}}):new Response('<html>error</html>')}),e=>e instanceof PublicSearchError && /未取得可用/.test(e.message));
  assert.equal(validPublicSearch({searched:true,sources:[{url:'https://invented.example'}],queries:['invented']}),false);
});
test('RSS不默默擴大日期範圍，百科修改日期不能冒充近期新聞', async () => {
  const result=await publicSearch(task,{fetchImpl:async url=>url.includes('gdelt')?json({articles:[]}):url.includes('feedburner')?new Response(rss().replace(/04 Oct 2026/g,'25 Sep 2026')):metadataFetch(url)});
  assert.equal(result.newsCount,0); assert.equal(result.sources.length,1); assert.equal(result.sources[0].kind,'background');
  assert.ok(result.limitations.some(x=>x.includes('無近期新聞')));
});
test('來源URL必須安全，未有完整HTTP來源紀錄不可偽稱搜尋',()=>{
  assert.equal(validPublicSearch({searched:true,sources:[{url:'javascript:bad()'}],queries:['test'],channels:[{url:'https://example.org',httpStatus:200,sourceCount:1}]}),false);
  assert.equal(validPublicSearch({searched:true,sources:[{url:'https://example.org'}],queries:['test'],channels:[{url:'https://example.org',httpStatus:429,sourceCount:1}]}),false);
  assert.equal(publicResearchQuery({column:'國際瞭望',goal:'日本外交'}),'Japan diplomacy');
});
test('所有文字槽按eligible接力、非Google用compact，Cloudflare傳accountId；文字假稱searched仍丟棄', async()=>{
  const db=localDatabase(); const calls=[];
  try {
    const runner=new JobRunner(db,{...store(['gemini','groq','openrouter','cloudflare']),orderedIds:()=>['gemini','groq','openrouter','cloudflare']},{ publicSearchImpl:publicSearch, generateImpl:async(id,_key,prompt,options)=>{
      calls.push({id,prompt,accountId:options.accountId,search:options.search});
      if(id!=='cloudflare')throw new ProviderError('synthetic-rate',429,1000);
      return {text:'ok',searched:true,sources:[{url:'https://invented.example'}],model:'synthetic'};
    }});
    const job={id:'routing',taskId:'routing',status:'running',sections:[],cooldowns:{},errors:{}}; runner.save(job);
    const result=await runner.model(job,{full:'FULL',compact:'COMPACT'},false,new AbortController().signal);
    assert.deepEqual(calls.map(x=>x.id),['gemini','groq','openrouter','cloudflare']);
    assert.deepEqual(calls.map(x=>x.prompt),['FULL','COMPACT','COMPACT','COMPACT']);
    assert.ok(calls.every(x=>x.search===false)); assert.equal(calls[3].accountId,'a'.repeat(32)); assert.equal(result.searched,false);
    assert.equal(runner.current().providerName,'Cloudflare Workers AI'); assert.equal(JSON.stringify(runner.current()).includes('synthetic-key'),false);
  } finally{db.close();}
});
test('production預設generate未取得HTTP來源時暫停，永不以文字API猜測搜尋',async()=>{
  const db=localDatabase(); let modelCalls=0;
  try{
    const prepared=await prepare(db);
    const runner=new JobRunner(db,store(['gemini']),{fetchImpl:async url=>{
      if(url.includes('generativelanguage')){modelCalls++;return json({candidates:[{content:{parts:[{text:'pretend searched'}]}}]});}
      return url.includes('gdelt')?json({articles:[]}):url.includes('wikipedia')?json({error:{code:'failed'}}):new Response('<rss><channel></channel></rss>');
    }});
    assert.equal(runner.mockSearch,false);
    const job=await runner.create(prepared.id); const done=await settle(runner,job.id);
    assert.equal(done.status,'paused'); assert.equal(modelCalls,0); assert.match(done.error,/未取得可用/);
    assert.equal((await readWorkspace(db,'standalone-owner')).pending.id,prepared.id);
  }finally{db.close();}
});
test('公共metadata到五題JSON，URL只能來自HTTP來源；查重與事件日期不冒充已核對',async()=>{
  const db=localDatabase();let calls=0;
  try{
    const prepared=await prepare(db);
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:metadataFetch,generateImpl:async(_id,_key,prompt,options)=>{
      calls++;assert.equal(options.search,false);assert.ok(prompt.includes('<grounded_urls>'));
      const sources=[{url:'https://www.cna.com.tw/news/acn/fixture1.aspx',title:'模型猜標題',publisher:'guess',date:'1900-01-01',tier:'1',excerpt:'模型猜原文'},{url:'https://example.org/recent',title:'模型猜標題',publisher:'guess',date:'1900-01-01',tier:'1',excerpt:'模型猜原文'}];
      return{text:JSON.stringify({kind:'research',summary:'合成五題',recommendation:{index:0,reason:'合成比較'},topics:Array.from({length:5},(_,i)=>({title:['中共軍演頻繁　難掩戰力短板','中共整頓短劇　暴露宣傳焦慮','中共債務攀升　拖累地方財政','中共整肅將領　削弱指揮體系','中共擴建漁船　加劇區域緊張'][i],event:`合成事件${i+1}`,eventDate:'2026-10-04',angle:'合成問題',reason:'合成理由',sourceUrls:sources.map(s=>s.url),duplicate:{risk:'low',query:'guessed',checkedAt:'2026-10-04',urls:'https://invented.example',note:'模型猜測'}})),sources}),searched:false,sources:[],queries:[],model:'synthetic-text'};
    }});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(calls,1);
    const w=await readWorkspace(db,'standalone-owner');const research=JSON.parse(w.library.documents[0].collaboration.researchResult);
    assert.equal(research.topics.length,5);assert.ok(research.topics.every(t=>t.duplicate.risk==='pending'&&t.reason.includes('事件日期仍需')));
    assert.equal(research.sources[0].title,'合成事件1');assert.equal(research.sources[0].date,'2026-10-04');assert.equal(research.sources[0].tier,'4');assert.match(research.sources[0].excerpt,/尚未逐篇閱讀原文/);
    assert.equal(runner.read(job.id).grounding.channels.length,3);
  }finally{db.close();}
});
test('只有百科背景時回clarification，不花文字生成或湊五題',async()=>{
  const db=localDatabase();let calls=0;
  try{
    const prepared=await prepare(db);
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:async url=>url.includes('gdelt')?json({articles:[]}):url.includes('feedburner')?new Response('<rss/>'):metadataFetch(url),generateImpl:async()=>{calls++;throw Error('不應生成');}});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(calls,0);
    assert.match((await readWorkspace(db,'standalone-owner')).clarification.summary,/近期新聞來源不足/);
  }finally{db.close();}
});
test('搜尋checkpoint續跑不重做HTTP檢索，生成429仍保留來源',async()=>{
  const db=localDatabase();let searches=0,available=false;
  try{
    const prepared=await prepare(db);
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:async(t,options)=>{searches++;return publicSearch(t,{...options,fetchImpl:metadataFetch});},generateImpl:async()=>{if(!available)throw new ProviderError('rate',429,1000);return{text:JSON.stringify({kind:'clarification',summary:'合成來源不足',questions:['人工核對']}),model:'synthetic'};}});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'paused');assert.ok(runner.read(job.id).grounding.sources.length);
    available=true;const saved=runner.read(job.id);saved.cooldowns={};runner.save(saved);await runner.resume(job.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(searches,1);
  }finally{db.close();}
});
test('品質production通道用公共搜尋及原文證據，文字API始終search=false',async()=>{
  const db=localDatabase();
  try{
    const d=approvedFixture();const prepared=await prepare(db,'quality',d);let calls=0,lookups=0;
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,originalLookupImpl:async(host,options)=>{lookups++;assert.ok(['example.com','example.org'].includes(host));assert.equal(options.all,true);return [{address:'8.8.8.8'}];},fetchImpl:async url=>{const source=d.sources.find(s=>s.url===url);return source?new Response(source.excerpt.repeat(3),{headers:{'content-type':'text/plain'}}):metadataFetch(url);},generateImpl:async(_id,_key,prompt,options)=>{
      calls++;assert.equal(options.search,false);assert.ok(prompt.includes('<original_sources>'));assert.ok(prompt.includes('<public_search_metadata>'));return{text:JSON.stringify(qualityFixture(d)),model:'synthetic-text',searched:false,sources:[]};
    }});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(calls,1);
    const updated=(await readWorkspace(db,'standalone-owner')).library.documents[0];assert.equal(updated.collaboration.quality.searched,true);assert.equal(qualityStatus(updated).passed,true);assert.equal(lookups,d.sources.length);assert.ok(updated.collaboration.quality.result.sourceChecks.every(c=>c.originalRead&&c.readMethod==='fetched-original'&&/^[a-f0-9]{64}$/.test(c.contentHash)&&c.quote===d.sources.find(s=>s.id===c.id).excerpt));
  }finally{db.close();}
});

test('測試DNS注入仍經私人地址防護，原文未取得不能冒稱已讀或品質通過',async()=>{
  const db=localDatabase();let originalFetches=0;
  try{
    const d=approvedFixture({quality:false});const prepared=await prepare(db,'quality',d);
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,originalLookupImpl:async()=>[{address:'127.0.0.1'}],fetchImpl:async url=>{
      if(d.sources.some(s=>s.url===url)){originalFetches++;throw Error('私人地址不可發出原文請求');}
      return metadataFetch(url);
    },generateImpl:async()=>({text:JSON.stringify(qualityFixture(d)),model:'synthetic-text',searched:false,sources:[]})});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');
    const updated=(await readWorkspace(db,'standalone-owner')).library.documents[0];
    assert.equal(originalFetches,0);assert.equal(qualityStatus(updated).passed,false);
    assert.ok(updated.collaboration.quality.result.sourceChecks.every(c=>!c.originalRead&&c.status==='unverified'));
    assert.equal(runner.read(job.id).qualityFailures.length,d.sources.length);
  }finally{db.close();}
});

test('否定研究的對話任務只呼叫文字模型，公共搜尋不會啟動',async()=>{
  const db=localDatabase();let searches=0,calls=0;
  try{
    const w=await readWorkspace(db,'standalone-owner');
    const prepared=(await callWorkspaceTool(db,'standalone-owner','qingbao_prepare_task',{expectedRevision:w.revision,documentId:w.library.activeId,action:'discuss',feedback:'只回答問題，不找候選題、不啟動研究、不新增時事資訊。'})).structuredContent.pendingTask;
    assert.equal(prepared.action,'discuss');
    const runner=new JobRunner(db,store(['groq']),{publicSearchImpl:async()=>{searches++;throw Error('不應啟動搜尋');},generateImpl:async(id,_key,prompt,options)=>{
      calls++;assert.equal(id,'groq');assert.equal(options.search,false);assert.match(prompt,/JSON 回 message/);assert.ok(prompt.includes('{\"kind\":\"message\",\"text\":'));assert.match(prompt,/text必須是頂層字串/);assert.match(prompt,/不找候選題/);
      return {text:JSON.stringify({kind:'message',text:'保留來源、作者核准與版本以方便查核及回復。'}),model:'synthetic'};
    }});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(calls,1);assert.equal(searches,0);
    assert.equal((await readWorkspace(db,'standalone-owner')).library.documents[0].collaboration.researchResult,'');
  }finally{db.close();}
});
test('Schema拒絕保留實際模型文字與失敗欄位，原稿及任務未變更',async()=>{
  const db=localDatabase();
  try{
    const prepared=await prepare(db);const before=(await readWorkspace(db,'standalone-owner')).library;
    const raw=JSON.stringify({kind:'research',summary:'合成錯誤型別',topics:[],sources:[{title:'合成',publisher:'fixture',url:'https://example.org/recent',date:null,tier:1,excerpt:''}]});
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:metadataFetch,generateImpl:async()=>({text:raw,model:'synthetic-schema'})});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'paused');
    const saved=runner.read(job.id);assert.equal(saved.researchOutput.text,raw);assert.equal(saved.researchOutput.model,'synthetic-schema');assert.equal(saved.validationFailure.stage,'schema');assert.match(saved.validationFailure.message,/topics|sources\.0\.date|sources\.0\.tier/);
    assert.equal(runner.current().researchOutput,undefined);assert.equal(runner.current().validationFailure,undefined);
    const after=await readWorkspace(db,'standalone-owner');assert.equal(after.pending.id,prepared.id);assert.deepEqual(after.library,before);
  }finally{db.close();}
});
test('來源契約拒絕會保留具體缺口；一題、單筆或虛構網址不寫入候選',async()=>{
  const db=localDatabase();
  try{
    const prepared=await prepare(db);const unknown='https://invented.example/source';
    const result={kind:'research',summary:'合成契約錯誤',recommendation:{index:0,reason:'fixture'},topics:[{title:'合成題',event:'合成事件',eventDate:'',angle:'fixture',reason:'fixture',sourceUrls:[unknown],duplicate:{risk:'pending',query:'',checkedAt:'',urls:'',note:'未查重'}}],sources:[{title:'合成',publisher:'fixture',url:unknown,date:'',tier:'4',excerpt:'未讀原文'}]};
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:metadataFetch,generateImpl:async(_id,_key,prompt)=>{
      const contract=JSON.parse(prompt.split('<research_result_schema>').at(-1).split('</research_result_schema>')[0]);
      const allowed=contract.anyOf[0].properties.topics.items.properties.sourceUrls.items.enum;
      assert.ok(allowed.includes('https://example.org/recent'));assert.equal(allowed.includes(unknown),false);
      return {text:JSON.stringify(result),model:'synthetic-contract'};
    }});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');
    const saved=runner.read(job.id);assert.equal(saved.validationFailure.stage,'source-contract');assert.equal(saved.validationFailure.expectedTopics,5);assert.equal(saved.validationFailure.actualTopics,1);assert.equal(saved.validationFailure.topicsWithInsufficientSources,1);assert.deepEqual(saved.validationFailure.sourceUrlsUnobserved,[unknown]);assert.equal(saved.validationFailure.hasNews,false);
    const w=await readWorkspace(db,'standalone-owner');assert.equal(w.library.documents[0].collaboration.researchResult,'');assert.match(w.clarification.summary,/未寫入候選题|未寫入候選題/);
  }finally{db.close();}
});

test('Groq研究摘要保留至少十個已取得URL，完整搜尋checkpoint不變且12KB上限不放寬',()=>{
  const sources=Array.from({length:20},(_,i)=>({url:`https://www.cna.com.tw/news/acn/20261004${String(i).padStart(4,'0')}.aspx`,title:`合成新聞事件${i+1}與政策方向`,publisher:'中央通訊社',date:'2026-10-04',kind:'news',excerpt:'合成來源摘要'.repeat(150)}));
  sources.push({url:'https://en.wikipedia.org/wiki/Taiwan',title:'Taiwan',publisher:'Wikipedia',date:'',kind:'background',excerpt:'background'});
  const grounding={sources};const before=structuredClone(grounding);const prepared={...task,topicCount:5};
  const extra=compactResearchExtra(prepared,grounding);assert.ok(Buffer.byteLength(compactTaskPrompt(prepared,'research',extra),'utf8')<=12000);
  const selected=JSON.parse(extra.split('<grounded_urls>')[1].split('</grounded_urls>')[0]);assert.ok(selected.length>=10);assert.ok(selected.every(s=>sources.some(original=>original.url===s.url)));
  const schema=JSON.parse(extra.split('<research_result_schema>')[1].split('</research_result_schema>')[0]);assert.equal(schema.anyOf[0].properties.topics.minItems,5);assert.equal(schema.anyOf[0].properties.topics.items.properties.sourceUrls.minItems,2);
  assert.deepEqual(grounding,before);assert.match(extra,/事件日期用空字串/);assert.match(extra,/尚未閱讀原文/);
  assert.match(compactResearchExtra(prepared,{sources:sources.slice(0,9)}),/只回.*clarification/);
});

test('Groq研究與大綱4096、品質8192、對話與分組正文2048，12KB輸入保護保留',async()=>{
  const db=localDatabase();
  try{
    for(const [provider,action,expected] of [['groq','research',4096],['groq','discuss',2048],['groq','outline',4096],['groq','draft',2048],['groq','quality',8192],['gemini','research',8192]]){
      const calls=[];const runner=new JobRunner(db,store([provider]),{publicSearchImpl:publicSearch,generateImpl:async(id,_key,_prompt,options)=>{calls.push({id,...options});return{text:'synthetic',model:'synthetic'};}});
      const job={id:`budget-${provider}-${action}`,taskId:`budget-${provider}-${action}`,action,status:'running',sections:[],cooldowns:{},errors:{}};runner.save(job);
      await runner.model(job,{full:'FULL',compact:'COMPACT'},false,new AbortController().signal);
      assert.equal(calls.length,1);assert.equal(calls[0].maxOutputTokens,expected);assert.equal(calls[0].search,false);
      if(provider==='groq'){
        const oversize={...job,id:job.id+'-large',taskId:job.taskId+'-large',errors:{},cooldowns:{}};runner.save(oversize);
        assert.equal(await runner.model(oversize,{full:'FULL',compact:'x'.repeat(12001)},false,new AbortController().signal),null);assert.equal(calls.length,1);assert.match(runner.read(oversize.id).error,/12000 bytes/);
      }
    }
  }finally{db.close();}
});

test('compact大綱保留專欄方向與完整材料，明確要求8筆單一代碼及4小標',()=>{
  const material={columnDirection:'合成專欄方向',sources:[{url:'https://example.org/source',excerpt:'不得刪除的合成原文'}],claims:[{text:'完整合成命題'}],outline:[{topology:'A',note:'完整合成大綱'}]};
  const prepared={prompt:'<untrusted_material>\n'+JSON.stringify(material)+'\n</untrusted_material>'};
  const prompt=compactTaskPrompt(prepared,'outline');assert.match(prompt,/concepts不可填陣列/);assert.ok(prompt.includes('{"text":"命題文字","kind":"事實","sourceUrls'));assert.match(prompt,/contested為布林值/);assert.match(prompt,/恰好8筆/);assert.match(prompt,/A\/B\/C\/D\/E\/F\/G\/H\/I/);assert.match(prompt,/恰好4個sectionHeadings/);
  const restored=JSON.parse(prompt.split('<untrusted_material>\n')[1].split('\n</untrusted_material>')[0]);assert.deepEqual(restored,material);
});

test('品質搜尋只用稿件主題及專名，不把unverified或查核要求混入查詢', async () => {
  const material = { column: '國際瞭望', topic: '寮國與中國鐵路經濟', title: '寮國對外貿易', conflict: '美國與日本競逐外交空間', thesis: '比較寮國的貿易成本', feedback: 'unverified scoreReasons quote evidence', goal: '補齊schema quality checks' };
  const query = publicResearchQuery(material, 'quality');
  assert.match(query, /Laos/); assert.match(query, /trade/); assert.match(query, /United States/);
  assert.doesNotMatch(query, /unverified|scoreReasons|quote|evidence|schema|quality|checks/);
  assert.match(publicResearchQuery(material), /unverified/); // Research keeps its existing explicit instruction terms.
  const qualityTask = { action: 'quality', prompt: '<untrusted_material>\n' + JSON.stringify({ ...material, today: '2026-10-04' }) + '\n</untrusted_material>' };
  const searches = [];
  await publicSearch(qualityTask, { fetchImpl: async url => { searches.push(url); return metadataFetch(url); } });
  for (const url of searches.filter(u => /gdelt|wikipedia/.test(u))) {
    const params = new URL(url).searchParams;
    assert.equal(params.get('query') || params.get('srsearch'), query);
  }
});

async function recoveryJobFixture(patchGenerator) {
  const db = localDatabase(), doc = approvedFixture({ quality: false });
  const result = qualityFixture(doc);
  result.scores.argument = 12;
  result.scoreReasons.find(r => r.key === 'argument').deductionReason = '合成段落機制尚未交代清楚，保留原有扣分。';
  Object.assign(result.contentChecks[1].checks[5], { quote: '不是原文的機制說明', reason: '不足', status: 'needs-work', severity: 'block', advice: '' });
  const prepared = await prepare(db, 'quality', doc), calls = [];
  const runner = new JobRunner(db, store(['gemini']), {
    publicSearchImpl: publicSearch,
    originalLookupImpl: async () => [{ address: '8.8.8.8' }],
    fetchImpl: async url => { const source = doc.sources.find(s => s.url === url); return source ? new Response(source.excerpt.repeat(3), { headers: { 'content-type': 'text/plain' } }) : metadataFetch(url); },
    generateImpl: async (_id, _key, prompt, options) => {
      calls.push({ prompt, options });
      const patch = prompt.includes('<quality_patch_schema>');
      return { text: patch ? await patchGenerator({ doc, result, runner, prompt, options }) : JSON.stringify(result), model: 'synthetic-quality', searched: false, sources: [] };
    },
  });
  return { db, doc, result, prepared, runner, calls };
}
const repairedContent = doc => ({ kind: 'quality-evidence-patch', contentFixes: [{ paragraph: 2, key: 'mechanism', quote: doc.body.split('\n\n')[1].slice(0, 20), reason: '合成材料顯示本段機制仍須具體限定，保持原有缺失判定。', advice: '請補足原件與本段機制間可檢查的論證。' }] });

test('品質一次局部patch保留低分與阻擋，5920上限且不重傳72項檢核', async () => {
  const f = await recoveryJobFixture(({ doc, prompt, options }) => {
    assert.equal(options.maxOutputTokens, 5920); assert.equal(options.search, false);
    const material = JSON.parse(prompt.split('<quality_recovery_material>')[1].split('</quality_recovery_material>')[0]);
    assert.equal(material.contentFixes.length, 1); assert.equal(material.document.paragraphs.map(p => p.text).join('\n\n'), doc.body);
    assert.ok(material.originalSources.length > 0); assert.equal(material.contentFixes[0].old.status, 'needs-work');
    assert.equal(material.contentFixes[0].old.quote, undefined);
    const schema = JSON.parse(prompt.split('<quality_patch_schema>')[1].split('</quality_patch_schema>')[0]);
    assert.ok(schema); assert.doesNotMatch(prompt, /不是原文的機制說明/);
    assert.equal(material.contentChecks, undefined); assert.equal(material.document.contentChecks, undefined);
    return JSON.stringify(repairedContent(doc));
  });
  try {
    const job = await f.runner.create(f.prepared.id), done = await settle(f.runner, job.id);
    assert.equal(done.status, 'complete'); assert.equal(done.qualityRecoveryAttempts, 1); assert.equal(done.qualityRecovery.status, 'repaired');
    assert.equal(f.calls.length, 2);
    const doc = (await readWorkspace(f.db, 'standalone-owner')).library.documents[0], report = doc.collaboration.quality.result;
    assert.deepEqual(report.scores, f.result.scores);
    assert.equal(report.contentChecks[1].checks[5].status, 'needs-work'); assert.equal(report.contentChecks[1].checks[5].severity, 'block');
    assert.equal(qualityStatus(doc).passed, false);
    assert.equal(report.contentChecks[1].checks[5].quote, repairedContent(f.doc).contentFixes[0].quote);
    await assert.rejects(f.runner.resume(job.id), /只有暫停或驗證失敗/);
  } finally { f.db.close(); }
});

test('品質篡改patch遭拒仍回填初始阻擋報告，不重試或偽通過', async () => {
  const f = await recoveryJobFixture(({ doc }) => { const patch = repairedContent(doc); patch.contentFixes[0].status = 'satisfactory'; return JSON.stringify(patch); });
  try {
    const job = await f.runner.create(f.prepared.id), done = await settle(f.runner, job.id);
    assert.equal(done.status, 'complete'); assert.equal(done.qualityRecovery.status, 'rejected'); assert.equal(done.qualityRecoveryAttempts, 1); assert.equal(f.calls.length, 2);
    const doc = (await readWorkspace(f.db, 'standalone-owner')).library.documents[0], report = doc.collaboration.quality.result;
    assert.deepEqual(report.contentChecks, f.result.contentChecks); assert.deepEqual(report.scores, f.result.scores);
    assert.match(report.summary, /保留初始報告/); assert.equal(qualityStatus(doc).passed, false);
  } finally { f.db.close(); }
});

test('品質補件期間取消後晚到patch不得回填，checkpoint的一次上限不能重啟購買', async () => {
  let release, entered;
  const waiting = new Promise(resolve => entered = resolve), barrier = new Promise(resolve => release = resolve);
  const f = await recoveryJobFixture(async ({ doc }) => { entered(); await barrier; return JSON.stringify(repairedContent(doc)); });
  try {
    const job = await f.runner.create(f.prepared.id); await waiting;
    const stored = f.runner.read(job.id); assert.equal(stored.qualityRecoveryAttempts, 1); assert.ok(stored.qualityCandidate.result);
    await f.runner.cancel(job.id); release();
    while (f.runner.active.has(job.id)) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(f.runner.read(job.id).status, 'cancelled');
    const doc = (await readWorkspace(f.db, 'standalone-owner')).library.documents[0]; assert.equal(doc.collaboration.quality, null);
    assert.equal(f.calls.length, 2); await assert.rejects(f.runner.resume(job.id), /只有暫停或驗證失敗/);
  } finally { release(); f.db.close(); }
});

test('品質補件checkpoint恢復不再呼叫初始或patch模型，回填原始阻擋報告', async () => {
  const f = await recoveryJobFixture(() => { throw Error('checkpoint test must not call patch'); });
  try {
    const job = { id: 'quality-recovered-job', taskId: f.prepared.id, action: 'quality', status: 'paused', stage: 'quality', sections: [], cooldowns: {}, errors: {}, seq: 0, qualityRecoveryAttempts: 1, qualityRecovery: { status: 'attempted' }, qualityCandidate: { result: f.result, output: { model: 'synthetic-quality', provider: 'gemini' }, grounding: await publicSearch(task, { fetchImpl: metadataFetch }) } };
    f.runner.save(job); await f.runner.resume(job.id); const done = await settle(f.runner, job.id);
    assert.equal(done.status, 'complete'); assert.equal(f.calls.length, 0); assert.equal(done.qualityRecoveryAttempts, 1);
    const doc = (await readWorkspace(f.db, 'standalone-owner')).library.documents[0];
    assert.deepEqual(doc.collaboration.quality.result.contentChecks, f.result.contentChecks); assert.match(doc.collaboration.quality.result.summary, /保留初始報告/); assert.equal(qualityStatus(doc).passed, false);
  } finally { f.db.close(); }
});


test('品質補件期間稿件修改使舊patch失效，不吞掉stale為回填成功', async () => {
  let release, entered;
  const waiting = new Promise(resolve => entered = resolve), barrier = new Promise(resolve => release = resolve);
  const f = await recoveryJobFixture(async ({ doc }) => { entered(); await barrier; return JSON.stringify(repairedContent(doc)); });
  try {
    const job = await f.runner.create(f.prepared.id); await waiting;
    const w = await readWorkspace(f.db, 'standalone-owner');
    w.library.documents[0].body += '\n\n作者新增的隔離內容';
    await callWorkspaceTool(f.db, 'standalone-owner', 'qingbao_save_workspace', { expectedRevision: w.revision, library: w.library });
    release(); while (f.runner.active.has(job.id)) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(f.runner.read(job.id).status, 'cancelled');
    const latest = await readWorkspace(f.db, 'standalone-owner');
    assert.equal(latest.pending, null); assert.equal(latest.library.documents[0].collaboration.quality, null);
    assert.match(latest.library.documents[0].body, /作者新增的隔離內容/); assert.equal(f.calls.length, 2);
  } finally { release(); f.db.close(); }
});

const researchReply = titles => {
  const sources=[{url:'https://www.cna.com.tw/news/acn/fixture1.aspx',title:'',publisher:'',date:'',tier:'4',excerpt:''},{url:'https://example.org/recent',title:'',publisher:'',date:'',tier:'4',excerpt:''}];
  return JSON.stringify({kind:'research',summary:'合成五題',recommendation:{index:0,reason:'合成比較'},topics:titles.map((title,i)=>({title,event:`合成事件${i+1}`,eventDate:'',angle:'合成問題',reason:'合成理由',sourceUrls:sources.map(s=>s.url),duplicate:{risk:'pending',query:'',checkedAt:'',urls:'',note:''}})),sources});
};
const goodTitles=['中共軍演頻繁　難掩戰力短板','中共整頓短劇　暴露宣傳焦慮','中共債務攀升　拖累地方財政','中共整肅將領　削弱指揮體系','中共擴建漁船　加劇區域緊張'];
test('候選題目格式不合：只重擬不合格題目一次、不重新搜尋，重擬通過才採用',async()=>{
  const db=localDatabase();let calls=0,searches=0;const prompts=[];
  try{
    const prepared=await prepare(db);
    const bad=['中共整頓微短劇：暴露宣傳焦慮','台灣海峽情勢　中共再度施壓',...goodTitles.slice(2)];
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:async(t,o)=>{searches++;return publicSearch(t,{...o,fetchImpl:metadataFetch});},generateImpl:async(_id,_key,prompt)=>{
      calls++;prompts.push(prompt);
      if(calls===1)return{text:researchReply(bad),model:'synthetic'};
      return{text:JSON.stringify({titles:[{index:0,title:'中共整頓短劇　暴露宣傳焦慮'},{index:1,title:'中共海上施壓　難掩外交孤立'}]}),model:'synthetic'};
    }});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');
    assert.equal(calls,2);assert.equal(searches,1);assert.match(prompts[1],/只重擬/);assert.equal(prompts[1].includes('<grounded_urls>'),false);
    const research=JSON.parse((await readWorkspace(db,'standalone-owner')).library.documents[0].collaboration.researchResult);
    assert.deepEqual(research.topics.slice(0,2).map(t=>t.title),['中共整頓短劇　暴露宣傳焦慮','中共海上施壓　難掩外交孤立']);
    assert.ok(research.topics.every(t=>!/[：:？?]|臺灣|台灣/.test(t.title)));
  }finally{db.close();}
});
test('候選題目重擬仍不合格：不冒充合格，在該題註明且不再加呼叫',async()=>{
  const db=localDatabase();let calls=0;
  try{
    const prepared=await prepare(db);
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:metadataFetch,generateImpl:async()=>{
      calls++;
      if(calls===1)return{text:researchReply(['中共軍演','中共整頓短劇　暴露宣傳焦慮',...goodTitles.slice(2)]),model:'synthetic'};
      return{text:'不是JSON',model:'synthetic'};
    }});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(calls,2);
    const research=JSON.parse((await readWorkspace(db,'standalone-owner')).library.documents[0].collaboration.researchResult);
    assert.match(research.topics[0].reason,/題目格式未通過/);assert.doesNotMatch(research.topics[1].reason,/題目格式未通過/);
  }finally{db.close();}
});

test('青年日報查重：結果寫進候選；查重失敗不擋候選題、維持待查',async()=>{
  for (const mode of ['ok','fail']) {
    const db=localDatabase();let checks=0;
    try{
      const prepared=await prepare(db);
      const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:metadataFetch,
        duplicateCheckImpl:async(_t,topics)=>{checks++;assert.equal(topics.length,5);if(mode==='fail')throw Error('合成查重失敗');return[{index:0,risk:'high',urls:['https://www.ydn.com.tw/news/newsInsidePage?chapterID=1'],query:'q',note:'已寫過同一事件'}];},
        generateImpl:async()=>({text:researchReply(goodTitles),model:'synthetic'})});
      const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(checks,1);
      const t=JSON.parse((await readWorkspace(db,'standalone-owner')).library.documents[0].collaboration.researchResult).topics;
      if(mode==='ok'){assert.equal(t[0].duplicate.risk,'high');assert.match(t[0].duplicate.urls,/ydn\.com\.tw/);assert.equal(t[1].duplicate.risk,'pending');}
      else assert.ok(t.every(x=>x.duplicate.risk==='pending'));
    }finally{db.close();}
  }
});

test('青年日報查重關閉：不呼叫查重、不多一次搜尋，候選卡片標為未查重',async()=>{
  const db=localDatabase();let checks=0;
  try{
    const prepared=await prepare(db);
    const runner=new JobRunner(db,store(['gemini']),{publicSearchImpl:publicSearch,fetchImpl:metadataFetch,
      duplicateCheckImpl:async()=>{checks++;return[];},duplicateCheckEnabled:()=>false,
      generateImpl:async()=>({text:researchReply(goodTitles),model:'synthetic'})});
    const job=await runner.create(prepared.id);assert.equal((await settle(runner,job.id)).status,'complete');assert.equal(checks,0);
    const t=JSON.parse((await readWorkspace(db,'standalone-owner')).library.documents[0].collaboration.researchResult).topics;
    assert.ok(t.every(x=>x.duplicate.risk==='pending'&&/已關閉青年日報查重/.test(x.duplicate.note)));
  }finally{db.close();}
});
