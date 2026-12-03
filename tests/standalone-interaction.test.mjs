import test from 'node:test';
import assert from 'node:assert/strict';
import {isTopicRequest,declinesResearch,defaultResearchRequest,taskPresentation,conversationSummary} from '../src/lib/interaction.mjs';
import {makeDoc} from '../src/lib/core.mjs';
import {buildCollaborationPrompt,researchContractPrompt,researchTaskResultSchema} from '../src/lib/collaboration.mjs';
import {emptyWorkflow} from '../src/lib/workflow-state.mjs';
test('standalone distinguishes a long find-topic instruction from a workflow question',()=>{
  assert.equal(isTopicRequest(defaultResearchRequest('兩岸論壇',30)),true);
  assert.equal(isTopicRequest(defaultResearchRequest('國際瞭望',365)),true);
  assert.equal(isTopicRequest('幫我找一個主題'),true);
  assert.equal(isTopicRequest('請簡短說明青報寫作室如何從候選主題到大綱、全文及品質檢核，三句即可。'),false);
  assert.equal(isTopicRequest('不要找主題，先改正文'),false);
  assert.equal(isTopicRequest('我選第3個主題，請寫全文'),false);
});
test('discussion specifies a single result object and progress names the actual relay provider',()=>{
  const prompt=buildCollaborationPrompt({...makeDoc(),collaboration:emptyWorkflow()},'discuss','說明工作流程');
  assert.match(prompt,/頂層帶有 kind/);
  assert.match(prompt,/正常格式：\n\{"kind":"message","text":/);
  const p=taskPresentation({task:{id:'t'},job:{taskId:'t',status:'running',provider:'mistral',providerName:'Mistral'}});
  assert.equal(p.label,'執行中・Mistral');
});
test('已選題與待核准大綱不再誤報等你選題',()=>{
  const p=taskPresentation({research:{topics:Array(5).fill({})},selected:true,hasPlan:true,hasBody:false});
  assert.equal(p.label,'等你核准大綱');assert.equal(p.moving,false);
  const approved=taskPresentation({selected:true,planned:true,hasBody:false});
  assert.match(approved.detail,/大綱底部/);
});

const discussionOnly='請以kind=message和繁體中文，用三句說明青報工作台為何保留來源、作者核准與稿件版本。只回答問題，不找候選題、不啟動研究、不新增時事資訊。';
test('不找候選題及不啟動研究維持對話；不只推薦仍是正向請求',()=>{
  for(const value of [discussionOnly,'不找候選題，先回答問題','不啟動研究，請說明如何找主題','無需搜尋題目，先說明流程']){
    assert.equal(declinesResearch(value),true);assert.equal(isTopicRequest(value),false);
  }
  assert.equal(declinesResearch('不只推薦主題，也請列來源'),false);
  assert.equal(isTopicRequest('不只推薦主題，也請列來源'),true);
  const prompt=buildCollaborationPrompt({...makeDoc(),collaboration:emptyWorkflow()},'discuss',discussionOnly);
  assert.match(prompt,/本次僅允許message或clarification/);
});
test('研究提示範例與Schema均要求五題、每題兩筆來源及正確欄位型別',()=>{
  const prompt=buildCollaborationPrompt({...makeDoc(),collaboration:{...emptyWorkflow(),request:'合成測試研究需求'}},'research','請找五個主題');
  const example=JSON.parse(prompt.split('正常格式：\n')[1].split('\n<untrusted_material>')[0]);
  assert.equal(example.topics.length,5);assert.ok(example.topics.every(t=>t.sourceUrls.length===2));
  assert.equal(researchTaskResultSchema().safeParse(example).success,true);
  const urls=['https://example.org/observed-source-a','https://example.org/observed-source-b'];
  const schema=JSON.parse(researchContractPrompt(5,urls).split('<research_result_schema>')[1].split('</research_result_schema>')[0]);
  const r=schema.anyOf[0];
  assert.equal(r.properties.topics.minItems,5);assert.equal(r.properties.topics.maxItems,5);
  const topic=r.properties.topics.items;
  assert.equal(topic.properties.sourceUrls.minItems,2);assert.equal(topic.properties.sourceUrls.uniqueItems,true);
  assert.deepEqual(topic.properties.sourceUrls.items.enum,urls);
  assert.equal(topic.properties.eventDate.type,'string');assert.equal(topic.properties.duplicate.properties.urls.type,'string');
  assert.deepEqual(r.properties.sources.items.properties.tier.enum,['1','2','3','4']);
  assert.equal(r.properties.recommendation.properties.index.type,'integer');
  for(const mutate of [r=>r.topics.pop(),r=>r.topics[0].eventDate=null,r=>r.topics[0].duplicate.urls=[],r=>r.sources[0].tier=1,r=>r.topics[0].sourceUrls.pop(),r=>r.topics[0].sourceUrls[0]='https://invented.example',r=>delete r.recommendation]){
    const invalid=structuredClone(example);mutate(invalid);assert.equal(researchTaskResultSchema(5,urls).safeParse(invalid).success,false);
  }
  assert.equal(researchTaskResultSchema().safeParse({kind:'clarification',summary:'來源不足',questions:['請補原文']}).success,true);
});

test('精修對話同時呈現AI與作者建議，送給模型的完整資料另保留',()=>{
  const raw='依建議精修<revision_material>'+JSON.stringify({suggestions:[{paragraph:3,area:'因果',reason:'證據不足',advice:'降低強度'}],userInstruction:'請加深比較'})+'</revision_material>';
  const shown=conversationSummary(raw);
  assert.match(shown,/第 3 段 · 因果：證據不足/);assert.match(shown,/降低強度/);assert.match(shown,/我的建議：\n請加深比較/);assert.doesNotMatch(shown,/revision_material|\{"suggestions"/);assert.match(raw,/revision_material/);
  assert.equal(conversationSummary('一般問題'),'一般問題');
});
