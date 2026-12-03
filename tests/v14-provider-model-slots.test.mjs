import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { PROVIDERS, DEFAULT_PROVIDER_IDS, providerCredentialId, normalizeCredentialUpdates, generate } from '../server/providers.mjs';
import { providerStore } from '../server/provider-store.mjs';
import { cloudProviderStore, encryptProviderConfig, decryptProviderConfig } from '../server/cloud-providers.mjs';
import { testProviderConnection } from '../server/provider-test.mjs';
import { providerTestStatus, providerDraftStatus } from '../src/lib/provider-order.mjs';
import { fixture } from './cloud-fixture.mjs';

const oldOrder = ['groq','huggingface','cloudflare','gemini','mistral','openrouter','zai','vercelgateway','ollamacloud','pollinations'];
const originalFlags = Object.fromEntries(oldOrder.map((id, i) => [id, i < 7]));
const aliases = () => Object.keys(PROVIDERS).filter(id => providerCredentialId(id) !== id);
const account = 'a'.repeat(32);

test('credential aliases share the existing owner key/account without creating copied keys or rewriting legacy flags/order', async () => {
  const dir = mkdtempSync(join(tmpdir(),'qingbao-model-slots-')), path = join(dir,'providers.json');
  const keys = { gemini:'synthetic-gemini',groq:'synthetic-groq',cloudflare:'synthetic-cf',openrouter:'synthetic-or',huggingface:'synthetic-retained-hf',mistral:'synthetic-retained-mistral',zai:'synthetic-retained-zai',pollinations:'synthetic-retained-pollen' };
  const legacy = { ...keys, freeTierConfirmed:true, enabled:originalFlags, accounts:{cloudflare:account}, order:oldOrder };
  writeFileSync(path,JSON.stringify(legacy));
  const before = readFileSync(path);
  try {
    const local = providerStore(path,{});
    assert.ok(aliases().length >= 4);
    for (const id of aliases()) {
      assert.equal(local.get(id), keys[providerCredentialId(id)]);
      assert.equal(local.credentials(id).accountId, providerCredentialId(id) === 'cloudflare' ? account : undefined);
    }
    assert.deepEqual(readFileSync(path),before);
    local.update({groq20b:'synthetic-groq-new'},true,{enabled:{groq20b:false}});
    const saved = JSON.parse(readFileSync(path));
    assert.equal(saved.groq,'synthetic-groq-new'); assert.equal(saved.groq20b,undefined);
    assert.deepEqual(saved.order,oldOrder); assert.equal(saved.enabled.cloudflare,true);
    for (const id of oldOrder) assert.equal(saved.enabled[id],originalFlags[id]);
    assert.equal(saved.huggingface,keys.huggingface); assert.equal(local.get('groqqwen'),'synthetic-groq-new');
    assert.equal(local.public().providers.find(p=>p.id==='groq20b')?.enabled,false);
    const stable=readFileSync(path);
    assert.throws(()=>local.update({groq:'different',groq20b:'conflict'},true),/不一致/);
    assert.deepEqual(readFileSync(path),stable);
    const f=fixture(), config={keys,freeTierConfirmed:true,enabled:{...originalFlags},accounts:{cloudflare:account},order:oldOrder,version:7};
    await f.store.mutate(data=>{data.providers=encryptProviderConfig(config,f.store.owner,f.environment);});
    const encrypted=(await f.store.read()).data.providers, cloud=await cloudProviderStore(f.store,f.environment);
    for (const id of aliases()) assert.equal(cloud.get(id),keys[providerCredentialId(id)]);
    assert.deepEqual((await f.store.read()).data.providers,encrypted);
    await cloud.update({cloudflare70b:'synthetic-cf-new'},true,{enabled:{cloudflare70b:false}});
    const restored=await cloudProviderStore(f.store,f.environment), decrypted=decryptProviderConfig((await f.store.read()).data.providers,f.store.owner,f.environment);
    assert.equal(restored.get('cloudflareqwen'),'synthetic-cf-new');assert.equal(decrypted.keys.cloudflare70b,undefined);
    assert.deepEqual(decrypted.order,oldOrder); for(const id of oldOrder) assert.equal(decrypted.enabled[id],originalFlags[id]);
    assert.equal(decrypted.keys.huggingface,keys.huggingface);assert.equal(decrypted.version,8);
    const stableCloud=(await f.store.read()).data.providers;
    await assert.rejects(restored.update({cloudflare:'different',cloudflareqwen:'conflict'},true),/不一致/);
    assert.deepEqual((await f.store.read()).data.providers,stableCloud);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('shared model adapters preserve their exact model, Cloudflare account, and Groq qwen/oss incompatible parameter split',async()=>{
  for(const id of aliases()) {
    let request;
    await generate(id,'synthetic-key','Return JSON',{accountId:account,maxOutputTokens:128,fetchImpl:async(url, options)=>{request={url,body:JSON.parse(options.body)};return new Response(JSON.stringify({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}]}));}});
    const spec=PROVIDERS[id];assert.equal(request.body.model,spec.model);
    assert.equal(request.url,spec.endpoint.replace('{account_id}',account)+'/chat/completions');
    if(id==='groqqwen'){assert.equal(request.body.reasoning_effort,'none');assert.equal(request.body.reasoning_format,'hidden');assert.equal(request.body.include_reasoning,undefined);}
    if(id==='groq20b'){assert.equal(request.body.reasoning_effort,'low');assert.equal(request.body.include_reasoning,false);assert.equal(request.body.reasoning_format,undefined);}
    if(id==='cloudflaregemma'){assert.equal(request.body.max_completion_tokens,128);assert.equal(request.body.max_tokens,undefined);assert.deepEqual(request.body.chat_template_kwargs,{enable_thinking:false});}
  }
  assert.throws(()=>normalizeCredentialUpdates(JSON.parse('{"__proto__":"synthetic"}')),/格式/);
});

test('retained raw OpenRouter router overrides cannot replace the fixed free model or require private configuration rewrites',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'qingbao-fixed-openrouter-')),path=join(dir,'providers.json');
  const oldModels={openrouter:'openrouter/free'},keys={openrouter:'synthetic-or'};
  const legacy={...keys,models:oldModels,freeTierConfirmed:true,enabled:{openrouter:true},order:['openrouter'],version:8};
  writeFileSync(path,JSON.stringify(legacy));const before=readFileSync(path);
  try {
    const local=providerStore(path,{}),f=fixture();
    await f.store.mutate(data=>{data.providers=encryptProviderConfig({keys,models:oldModels,freeTierConfirmed:true,enabled:{openrouter:true},accounts:{},order:['openrouter'],version:8},f.store.owner,f.environment);});
    const encrypted=(await f.store.read()).data.providers,cloud=await cloudProviderStore(f.store,f.environment);
    for(const store of [local,cloud]){
      const slot=store.public().providers.find(p=>p.id==='openrouter');
      assert.equal(slot.model,'nvidia/nemotron-3-super-120b-a12b:free');
      assert.equal(slot.connectionStatus,'not-tested');
      let body,calls=0;
      await generate('openrouter',store.get('openrouter'),'Return JSON',{fetchImpl:async(_url,options)=>{calls++;body=JSON.parse(options.body);return new Response(JSON.stringify({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}]}));}});
      assert.equal(calls,1);assert.equal(body.model,slot.model);assert.equal(body.models,undefined);
      assert.deepEqual(body.provider,{require_parameters:true,max_price:{prompt:0,completion:0}});
      assert.deepEqual(body.reasoning,{enabled:false});
    }
    assert.deepEqual(readFileSync(path),before);assert.deepEqual((await f.store.read()).data.providers,encrypted);
    assert.deepEqual(decryptProviderConfig(encrypted,f.store.owner,f.environment).models,oldModels);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('observed Workers AI coder JSON object content is serialized unchanged while arrays and other provider objects still reject',async()=>{
  const value={ok:true,heading:'模型回覆測試'};
  const response=content=>new Response(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
  const result=await generate('cloudflarecoder','synthetic-key','Return JSON',{accountId:account,fetchImpl:async()=>response(value)});
  assert.equal(result.text,JSON.stringify(value));assert.deepEqual(JSON.parse(result.text),value);assert.equal(result.model,'@cf/qwen/qwen2.5-coder-32b-instruct');assert.equal(result.diagnostics.content_empty,false);
  await assert.rejects(generate('cloudflarecoder','synthetic-key','Return JSON',{accountId:account,fetchImpl:async()=>response([value])}),error=>error.status===502&&error.diagnostics.content_empty===true);
  await assert.rejects(generate('groq20b','synthetic-key','Return JSON',{fetchImpl:async()=>response(value)}),error=>error.status===502&&error.diagnostics.content_empty===true);
  const f=fixture(), s=await cloudProviderStore(f.store,{...f.environment,CLOUDFLARE_API_KEY:'synthetic-cf',CLOUDFLARE_ACCOUNT_ID:account});
  const probe=await testProviderConnection(s,'cloudflarecoder',{fetchImpl:async()=>response({ok:true})});assert.equal(probe.test.status,'available');assert.equal(probe.test.calls,1);
});

test('owner acknowledgement exposes stored configuration but never supplies connection success or credentials without acknowledgement',async()=>{
  const f=fixture(), s=await cloudProviderStore(f.store,{...f.environment,FREE_TIER_CONFIRMED:'0'}), data=s.public();
  const slot=data.providers.find(p=>p.id==='gemini');assert.equal(slot.configured,true);assert.equal(slot.eligible,false);assert.equal(slot.status,'confirmation-required');assert.equal(slot.connectionStatus,'not-tested');assert.equal(s.get('gemini'),'');
  let calls=0;const probe=await testProviderConnection(s,'gemini',{generateImpl:async()=>{calls++;return{text:'{"ok":true}'};}});assert.equal(calls,0);assert.equal(probe.test.calls,0);assert.equal(probe.test.httpStatus,null);assert.equal(probe.test.status,'config');
  const active=await cloudProviderStore(f.store,f.environment);
  for(const p of active.public().providers){assert.equal(p.connectionStatus,'not-tested');assert.equal(p.status==='ready',false);}
  assert.equal(PROVIDERS.huggingface.automatic,false);assert.equal(active.eligible('huggingface'),false);assert.match(PROVIDERS.huggingface.freeLabel,/無月推論額度/);
});

test('only a dated one-call probe for the unchanged slot/config can display available; drafts and revision changes invalidate it',()=>{
  const p={id:'groq20b',model:PROVIDERS.groq20b.model,credentialId:'groq',configured:true,enabled:true};
  const result={id:p.id,model:p.model,status:'available',calls:1,checkedAt:'2026-10-07T16:00:00.000Z',configVersion:4};
  assert.equal(providerTestStatus(p,result,{configVersion:4}).status,'available');
  for(const [r,options] of [[{...result,calls:0},{}],[{...result,checkedAt:undefined},{}],[{...result,model:'changed'},{}],[{...result,id:'groq'},{}],[result,{configVersion:5}],[result,{changed:true}]])assert.equal(providerTestStatus(p,r,options).status,'not-tested');
  assert.match(providerDraftStatus(p,{}, {groq:true}),/尚未配置/);
});

test('probe retains safe HTTP status and check time, and host bridge preserves non200 typed test results',async()=>{
  const f=fixture(), providers=await cloudProviderStore(f.store,f.environment);
  for(const status of [402,429]){
    const result=await testProviderConnection(providers,'gemini',{clock:()=>1791388800000,fetchImpl:async()=>new Response(JSON.stringify({error:'synthetic-private-response'}),{status})});
    assert.equal(result.test.status,'quota');assert.equal(result.test.httpStatus,status);assert.equal(result.test.calls,1);assert.equal(result.test.checkedAt,'2026-10-07T16:00:00.000Z');assert.equal(result.test.configVersion,0);assert.doesNotMatch(JSON.stringify(result),/private-response/);
  }
  const source=readFileSync(new URL('../src/lib/host-bridge.mjs',import.meta.url),'utf8');
  const payload={test:{id:'gemini',status:'config',calls:0,httpStatus:null,description:'免費方案聲明尚未確認'}};
  const context=vm.createContext({Event,window:{dispatchEvent(){}},fetch:async path=>({ok:path==='/api/health',status:path==='/api/health'?200:400,json:async()=>path==='/api/health'?{ok:true,csrfToken:'fixture'}:payload})});
  vm.runInContext(source.replace('import.meta.env?.VITE_QINGBAO_CLOUD === "1"','false').replaceAll('export ',''),context);
  const result=await vm.runInContext('testProviderConnection("gemini")',context);
  assert.deepEqual(result,payload);
  await assert.rejects(vm.runInContext('saveProviders({},true,{})',context),/本機操作未完成/);
});
