import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { createLocalServer } from '../server/index.mjs';
import { PROVIDERS, ProviderError } from '../server/providers.mjs';
import { fixture } from './cloud-fixture.mjs';
const privateMarker='PRIVATE_SYNTHETIC_KEY_OR_ERROR';
async function cloud(options={}, environment) {
 const f=fixture(); if(environment)f.environment=environment(f.environment);
 const handle=createCloudHandler({store:f.store,environment:f.environment,providerTestOptions:options});
 let cookie='',csrf='',identity='';
 const request=(path,method='POST',body={},headers={},signal)=>handle(new Request('https://qingbao.example'+path,{method,headers:{cookie,'content-type':'application/json','x-csrf-token':csrf,...(identity?{'x-qingbao-identity':identity}:{}),...headers},...(method==='GET'?{}:{body:JSON.stringify(body)}),...(signal?{signal}:{})}));
 async function enter(body={code:f.environment.QINGBAO_ACCESS_CODE}) {const res=await request('/api/session','POST',body);assert.equal(res.status,200);cookie=res.headers.get('set-cookie').split(';')[0];const data=await res.json();csrf=data.csrfToken;identity=data.user.id;return data.user;}
 return {...f,request,enter};
}
async function probe(id, options={}) {
 const { testProviderConnection }=await import('../server/provider-test.mjs');
 const calls=[];const providers={public:()=>({freeTierConfirmed:true,providers:Object.entries(PROVIDERS).map(([slot,spec])=>({id:slot,configured:true,enabled:false,...spec}))}),credentials:()=>({key:privateMarker,accountId:'a'.repeat(32)})};
 const result=await testProviderConnection(providers,id,{generateImpl:async(...args)=>{calls.push(args);return{text:'{"ok":true}'};},...options});return{...result,captures:calls};
}

test('provider probe uses one fixed JSON call, canonical model and <=64 output tokens without job material',async()=>{
 const result=await probe('groq');assert.equal(result.statusCode,200);assert.equal(result.test.status,'available');assert.equal(result.test.calls,1);assert.equal(result.test.model,PROVIDERS.groq.model);assert.equal(result.captures.length,1);const [id,key,prompt,options]=result.captures[0];assert.equal(id,'groq');assert.equal(key,privateMarker);assert.match(prompt,/\{"ok":true\}/);assert.equal(options.maxOutputTokens,64);assert.equal(options.search,false);assert.ok(options.signal);assert.doesNotMatch(JSON.stringify(result.test),/PRIVATE_SYNTHETIC|prompt|source|credential/);
});
for(const [name,error,status] of [['credit-quota',new ProviderError(privateMarker,402),'quota'],['quota',new ProviderError(privateMarker,429),'quota'],['busy',new ProviderError(privateMarker,503),'busy'],['auth',new ProviderError(privateMarker,401),'auth'],['transport',new TypeError(privateMarker),'transport']])test(`provider probe safely reports ${name} with one call and no retry/relay`,async()=>{
 const result=await probe('gemini',{generateImpl:async()=>{throw error;}});assert.equal(result.statusCode,200);assert.equal(result.test.status,status);assert.equal(result.test.calls,1);assert.doesNotMatch(JSON.stringify(result.test),new RegExp(privateMarker));
});
test('provider probe rejects malformed completion schema without reflecting returned text',async()=>{const result=await probe('gemini',{generateImpl:async()=>({text:privateMarker})});assert.equal(result.test.status,'schema');assert.equal(result.test.calls,1);assert.doesNotMatch(JSON.stringify(result.test),new RegExp(privateMarker));});
test('fixed free OpenRouter model probe allows a bounded output budget and reports only safe completion flags',async()=>{
 const result=await probe('openrouter',{generateImpl:async(_id,_key,_prompt,options)=>{assert.equal(options.maxOutputTokens,512);return {text:'',diagnostics:{finish_reason:'length',content_empty:true,raw:privateMarker}};}});
 assert.equal(result.test.status,'schema');assert.deepEqual(result.test.diagnostics,{finishReason:'length',contentEmpty:true,outputChars:0});assert.doesNotMatch(JSON.stringify(result.test),new RegExp(privateMarker));
});
test('Cloudflare Qwen 30B probe sends 512 tokens once; empty length completion remains a schema failure',async()=>{
 for(const content of ['{"ok":true}','']){
  let calls=0;
  const result=await probe('cloudflareqwen',{generateImpl:undefined,fetchImpl:async(_url,options)=>{
   calls++;const body=JSON.parse(options.body);
   assert.equal(body.model,'@cf/qwen/qwen3-30b-a3b-fp8');assert.equal(body.max_tokens,512);
   assert.deepEqual(body.response_format,{type:'json_object'});assert.equal(body.messages.length,1);
   return new Response(JSON.stringify({choices:[{message:{content},finish_reason:content?'stop':'length'}]}),{status:200});
  }});
  assert.equal(calls,1);assert.equal(result.test.calls,1);assert.equal(result.test.httpStatus,content?200:502);
  assert.equal(result.test.status,content?'available':'schema');
  assert.deepEqual(result.test.diagnostics,content?{finishReason:'stop',contentEmpty:false,outputChars:11}:{finishReason:'length',contentEmpty:true});
  if(!content)assert.match(result.test.description,/未回傳.*有效JSON/);
  assert.doesNotMatch(JSON.stringify(result.test),new RegExp(privateMarker));
 }
});
test('real adapter transport diagnostics reveal an allowlisted code without exposing key or URL',async()=>{
 const result=await probe('groq',{generateImpl:undefined,fetchImpl:async()=>{const e=new TypeError(privateMarker);e.cause={code:'ENOTFOUND',message:privateMarker};throw e;}});
 assert.equal(result.test.status,'transport');assert.deepEqual(result.test.diagnostics,{transportCode:'ENOTFOUND'});assert.doesNotMatch(JSON.stringify(result.test),new RegExp(privateMarker));
});
test('provider probe times out ignored-abort generation finitely and aborts its signal',async()=>{let signal;const start=Date.now();const result=await probe('gemini',{timeoutMs:8,generateImpl:async(_id,_key,_input,options)=>{signal=options.signal;return new Promise(()=>{});}});assert.equal(result.test.status,'timeout');assert.equal(result.test.calls,1);assert.equal(signal.aborted,true);assert.ok(Date.now()-start<1000);});
test('provider probe cancellation aborts only the test and ignores late output',async()=>{const controller=new AbortController();let release,signal;const pending=probe('gemini',{signal:controller.signal,generateImpl:async(_id,_key,_input,options)=>{signal=options.signal;return new Promise(r=>{release=r;});}});for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,1));assert.ok(release);controller.abort();const result=await pending;assert.equal(result.test.status,'cancelled');assert.equal(result.test.calls,1);assert.equal(signal.aborted,true);release({text:'{"ok":true}'});});

test('cloud owner provider probe requires session, CSRF and captured identity; guest/member are forbidden',async()=>{
 let calls=0;const f=await cloud({generateImpl:async()=>{calls++;return{text:'{"ok":true}'};}});
 assert.equal((await f.request('/api/providers/gemini/test')).status,401);await f.enter();
 assert.equal((await f.request('/api/providers/gemini/test','POST',{}, {'x-csrf-token':'wrong'})).status,403);
 assert.equal((await f.request('/api/providers/gemini/test','POST',{}, {'x-qingbao-identity':''})).status,401);
 assert.equal((await f.request('/api/providers/gemini/test','POST',{}, {'x-qingbao-identity':'wrong'})).status,401);
 assert.equal((await f.request('/api/providers/gemini/test','POST',{}, {origin:'https://attacker.example'})).status,403);
 await f.enter({mode:'guest'});assert.equal((await f.request('/api/providers/gemini/test')).status,403);
 const user=await f.enter({mode:'register',username:'synthetic_probe_member',password:'SyntheticProbe123!'});assert.equal(user.role,'member');assert.equal((await f.request('/api/providers/gemini/test')).status,403);assert.equal(calls,0);
});
test('cloud configured disabled provider can be explicitly tested without rewriting keys/order/workspace/jobs',async()=>{
 const captures=[];const f=await cloud({generateImpl:async(...args)=>{captures.push(args);return{text:'{"ok":true}',model:'incorrect-adapter-model'};}});await f.enter();
 assert.equal((await f.request('/api/providers','PUT',{keys:{groq:privateMarker},freeTierConfirmed:true,enabled:{groq:false},order:['groq']})).status,200);
 const before=structuredClone((await f.store.read()).data),etags=[...f.blob.blobs.values()].map(x=>x.etag);
 const res=await f.request('/api/providers/groq/test','POST',{prompt:'PRIVATE_DRAFT_MUST_NOT_BE_SENT',keys:{groq:'INPUT_KEY_MUST_NOT_BE_USED'}});assert.equal(res.status,200);const data=await res.json();assert.equal(data.test.id,'groq');assert.equal(data.test.status,'available');assert.equal(data.test.calls,1);assert.equal(data.test.model,PROVIDERS.groq.model);assert.ok(data.test.latencyMs>=0);assert.deepEqual((await f.store.read()).data,before);assert.deepEqual([...f.blob.blobs.values()].map(x=>x.etag),etags);assert.equal(captures.length,1);assert.equal(captures[0][1],privateMarker);assert.doesNotMatch(captures[0][2],/PRIVATE_DRAFT|INPUT_KEY/);assert.doesNotMatch(JSON.stringify(data),/PRIVATE_DRAFT|INPUT_KEY|PRIVATE_SYNTHETIC/);
});
test('cloud probe rejects unknown/unconfigured/unconfirmed/manual slots without invoking adapter',async()=>{
 let calls=0;const options={generateImpl:async()=>{calls++;return{text:'{"ok":true}'};}};
 const f=await cloud(options);await f.enter();assert.equal((await f.request('/api/providers/unknown/test')).status,404);assert.equal((await f.request('/api/providers/groq20b/test')).status,400);assert.equal((await f.request('/api/providers/cerebras/test')).status,403);
 const u=await cloud(options,env=>({...env,FREE_TIER_CONFIRMED:'0'}));await u.enter();assert.equal((await u.request('/api/providers/gemini/test')).status,400);assert.equal(calls,0);
});
for(const id of ['cohere','nvidia'])test(`cloud ${id} legacy evaluation/prototype slot is blocked without enabling or dispatching`,async()=>{
 const f=await cloud({generateImpl:async()=>({text:'{"ok":true}'})});await f.enter();assert.equal((await f.request('/api/providers','PUT',{keys:{[id]:privateMarker},freeTierConfirmed:true,enabled:{[id]:false}})).status,200);const before=(await f.store.read()).data.providers;const res=await f.request(`/api/providers/${id}/test`);assert.equal(res.status,403);const data=await res.json();assert.equal(data.test.status,'manual');assert.equal(data.test.calls,0);assert.match(data.test.description,/免費正式用途/);assert.deepEqual((await f.store.read()).data.providers,before);
});
test('cloud probe uses existing generate adapter JSON mode and accountId in exactly one network call',async()=>{
 const requests=[];const f=await cloud({fetchImpl:async(url,options)=>{requests.push({url,options});return new Response(JSON.stringify({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}]}),{status:200});}});await f.enter();assert.equal((await f.request('/api/providers','PUT',{keys:{cloudflare:privateMarker},freeTierConfirmed:true,enabled:{cloudflare:false},accounts:{cloudflare:'b'.repeat(32)}})).status,200);const res=await f.request('/api/providers/cloudflare/test');assert.equal(res.status,200);assert.equal((await res.json()).test.status,'available');assert.equal(requests.length,1);assert.match(requests[0].url,/accounts\/b{32}\/ai\/v1\/chat\/completions$/);const body=JSON.parse(requests[0].options.body);assert.equal(body.max_tokens,64);assert.deepEqual(body.response_format,{type:'json_object'});assert.equal(body.messages.length,1);
});
async function freePort(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));return port;}
test('local loopback bridge tests cloud adapters using existing CSRF and leaves private config/jobs untouched',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'qingbao-provider-probe-')),port=await freePort(),captures=[];
 const local=await createLocalServer({port,dbPath:join(dir,'data.sqlite'),keyPath:join(dir,'providers.json'),environment:{},generateImpl:async(...args)=>{captures.push(args);return{text:'{"ok":true}'};}});const server=local.app.listen(port,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${port}`,health=await(await fetch(base+'/api/health')).json();
 const request=async(path,method='POST',body={},headers={})=>fetch(base+path,{method,headers:{'content-type':'application/json','x-csrf-token':health.csrfToken,...headers},body:JSON.stringify(body)});
 try {assert.equal((await request('/api/providers/groq/test','POST',{}, {'x-csrf-token':'wrong'})).status,403);assert.equal((await request('/api/providers/groq/test','POST',{}, {'x-qingbao-identity':'guest:wrong'})).status,401);assert.equal((await request('/api/providers','PUT',{keys:{groq:privateMarker},freeTierConfirmed:true,enabled:{groq:false}})).status,200);const before=readFileSync(join(dir,'providers.json'),'utf8'),jobs=local.jobs.current();const res=await request('/api/providers/groq/test');assert.equal(res.status,200);const data=await res.json();assert.equal(data.test.status,'available');assert.equal(data.test.model,PROVIDERS.groq.model);assert.equal(captures.length,1);assert.equal(captures[0][0],'groq');assert.equal(captures[0][3].maxOutputTokens,64);assert.equal(readFileSync(join(dir,'providers.json'),'utf8'),before);assert.deepEqual(local.jobs.current(),jobs);assert.equal((await request('/api/providers/cerebras/test')).status,403);assert.equal(captures.length,1);}
 finally{await new Promise(r=>server.close(r));await local.close();rmSync(dir,{recursive:true,force:true});}
});

test('all ten model slots probe individually; retained legacy slots never dispatch',async()=>{
 for(const id of Object.keys(PROVIDERS)){const result=await probe(id);assert.equal(result.test.model,PROVIDERS[id].model);assert.equal(result.test.calls,PROVIDERS[id].automatic===false?0:1);assert.equal(result.captures.length,PROVIDERS[id].automatic===false?0:1);assert.equal(result.test.status,PROVIDERS[id].automatic===false?'manual':'available');assert.equal(result.statusCode,PROVIDERS[id].automatic===false?403:200);if(result.captures.length)assert.equal(result.captures[0][3].maxOutputTokens,['openrouter','cloudflareqwen'].includes(id)?512:64);}
});
test('confirmation/configuration/manual rejection never reads credentials and already-cancelled probe has no call',async()=>{
 const {testProviderConnection}=await import('../server/provider-test.mjs');let reads=0,calls=0;
 for(const [id,confirmed,configured] of [['gemini',false,true],['groq',true,false],['cerebras',true,true]]){
  const providers={public:()=>({freeTierConfirmed:confirmed,providers:[{id,configured,enabled:false}]}),credentials:()=>{reads++;throw Error(privateMarker);}};
  const result=await testProviderConnection(providers,id,{generateImpl:async()=>{calls++;return{text:'{"ok":true}'};}});assert.equal(result.test.calls,0);assert.equal(result.statusCode,PROVIDERS[id].automatic===false?403:400);assert.doesNotMatch(JSON.stringify(result),new RegExp(privateMarker));
 }
 const controller=new AbortController();controller.abort();const result=await probe('gemini',{signal:controller.signal});assert.equal(result.test.status,'cancelled');assert.equal(result.test.calls,0);assert.equal(result.captures.length,0);assert.equal(reads,0);assert.equal(calls,0);
});
test('network failure through the unchanged real generate adapter reports transport without raw exception',async()=>{
 const result=await probe('groq',{generateImpl:undefined,fetchImpl:async()=>{throw Error(privateMarker);}});assert.equal(result.test.status,'transport');assert.equal(result.test.calls,1);assert.doesNotMatch(JSON.stringify(result.test),new RegExp(privateMarker));
});
test('cloud API quota/busy/auth results stay on the selected provider and never reflect upstream errors',async()=>{
 let code=429;const ids=[];const f=await cloud({generateImpl:async id=>{ids.push(id);throw new ProviderError(privateMarker,code);}});await f.enter();const before=structuredClone((await f.store.read()).data);
 for(const [http,status] of [[429,'quota'],[503,'busy'],[403,'auth']]){code=http;const res=await f.request('/api/providers/gemini/test');assert.equal(res.status,200);const data=await res.json();assert.equal(data.test.status,status);assert.equal(data.test.calls,1);assert.doesNotMatch(JSON.stringify(data),new RegExp(privateMarker));}
 assert.deepEqual(ids,['gemini','gemini','gemini']);assert.deepEqual((await f.store.read()).data,before);
});
