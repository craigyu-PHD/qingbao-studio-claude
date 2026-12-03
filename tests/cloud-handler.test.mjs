import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { readWorkspace, callWorkspaceTool } from '../server/workspace.mjs';
import { exportSignature } from '../src/lib/export-contract.mjs';
import { fixture, scheduler } from './cloud-fixture.mjs';
import { approvedFixture } from './fixtures.mjs';
function harness(f, options={}) {
  const s=scheduler(),handle=createCloudHandler({store:f.store,environment:f.environment,schedule:s.schedule,...options});
  let cookie='',csrf='';
  async function request(path, method='GET', body, extra={}) {
    const response=await handle(new Request('https://qingbao.example'+path,{method,headers:{...(cookie?{cookie}:{}),...(method==='GET'?{}:{'content-type':'application/json','x-csrf-token':csrf}),...extra},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}));
    return response;
  }
  return {request,s,async login(){const response=await request('/api/session','POST',{code:f.environment.QINGBAO_ACCESS_CODE});assert.equal(response.status,200);cookie=response.headers.get('set-cookie').split(';')[0];csrf=(await response.json()).csrfToken;},get csrf(){return csrf;}};
}
test('Cloud APIs require signed app session and same-origin stable CSRF; logout revokes access',async()=>{
  const f=fixture(),h=harness(f);
  for (const path of ['/api/health','/api/tool','/api/providers','/api/jobs','/api/exports']) assert.equal((await h.request(path)).status,401);
  assert.equal((await (await h.request('/api/session')).json()).authenticated,false);
  await h.login();
  const health=await (await h.request('/api/health')).json();assert.equal(health.csrfToken,h.csrf);assert.equal(health.runtime,'vercel');
  assert.equal((await h.request('/api/providers','PUT',{keys:{},freeTierConfirmed:true},{origin:'https://attacker.example'})).status,403);
  assert.equal((await h.request('/api/tool','POST',{name:'qingbao_get_workspace'},{'x-csrf-token':'wrong'})).status,403);
  assert.equal((await h.request('/api/tool','POST','[1,2]')).status,400);
  assert.equal((await h.request('/api/tool','POST','{"broken":')).status,400);
  assert.equal((await h.request('/api/tool','POST','x'.repeat(2000001))).status,413);
  assert.equal((await h.request('/api/tool','POST',{name:'qingbao_get_workspace'})).status,200);
  assert.equal((await h.request('/api/session','DELETE')).status,200);
  assert.equal((await h.request('/api/health')).status,401);
});
test('Cloud API persists provider ciphertext and dispatches only original server-side free relay',async()=>{
  const f=fixture(),h=harness(f,{runnerOptions:{generateImpl:async(id,key)=>{assert.equal(id,'gemini');assert.equal(key,'synthetic-provider-key');return{text:'{"kind":"message","text":"合成雲端任務"}',sources:[],model:'synthetic',searched:false};}}});await h.login();
  const w=(await (await h.request('/api/tool','POST',{name:'qingbao_get_workspace'})).json())._meta.workspace;
  const task=(await (await h.request('/api/tool','POST',{name:'qingbao_prepare_task',arguments:{expectedRevision:w.revision,documentId:w.library.activeId,action:'discuss',feedback:'請說明目前稿件狀態'}})).json()).structuredContent.pendingTask;
  const start=await h.request('/api/jobs','POST',{taskId:task.id});assert.equal(start.status,202);await h.s.settle();
  const current=await (await h.request('/api/jobs')).json();assert.equal(current.current.status,'complete');
  const providers=await (await h.request('/api/providers')).text();assert.equal(providers.includes('synthetic-provider-key'),false);
  const saved=await h.request('/api/providers','PUT',{keys:{groq:'synthetic-cloud-key'},freeTierConfirmed:true,enabled:{groq:false}});assert.equal(saved.status,200);assert.equal((await saved.text()).includes('synthetic-cloud-key'),false);
  assert.equal((await f.store.read()).data.providers.ciphertext.length>0,true);
});
test('Cloud binary Word/MD export verifies current fingerprint and preserves submission gate',async()=>{
  const f=fixture(),h=harness(f);await h.login();
  const w=await readWorkspace(f.db,f.store.owner),doc=approvedFixture({quality:false});
  await callWorkspaceTool(f.db,f.store.owner,'qingbao_save_workspace',{expectedRevision:w.revision,library:{...w.library,activeId:doc.id,documents:[doc]}});
  const current=(await readWorkspace(f.db,f.store.owner)).library.documents[0],body={documentId:doc.id,fingerprint:exportSignature(current),format:'word',mode:'review'};
  const word=await h.request('/api/exports','POST',body);assert.equal(word.status,200);assert.match(word.headers.get('content-disposition'),/filename\*=UTF-8/);const bytes=Buffer.from(await word.arrayBuffer());assert.equal(bytes.subarray(0,2).toString(),'PK');
  const md=await h.request('/api/exports','POST',{...body,format:'md'});assert.equal(md.status,200);assert.match(await md.text(),/中文文件交換/);
  assert.equal((await h.request('/api/exports','POST',{...body,fingerprint:'stale'})).status,409);
  const submission=await h.request('/api/exports','POST',{...body,mode:'submission'});assert.equal(submission.status,422);
});
test('Cloud rewritten single-function route still applies authentication and tool dispatch',async()=>{
  const f=fixture(),h=harness(f);await h.login();
  assert.equal((await h.request('/api/index?path=health')).status,200);
  assert.equal((await h.request('/api/index?path=tool','POST',{name:'qingbao_get_workspace'})).status,200);
});

test('Cloud GETs reuse exactly one private snapshot per request and next request reads freshly',async()=>{
  const f=fixture(),h=harness(f);await h.login();
  for (const path of ['/api/health','/api/providers','/api/jobs','/api/session']) {
    const before=f.blob.reads;
    assert.equal((await h.request(path)).status,200);
    assert.equal(f.blob.reads-before,1,`${path} must read one request-local snapshot`);
  }
  const before=f.blob.reads;
  await h.request('/api/jobs');await h.request('/api/jobs');
  assert.equal(f.blob.reads-before,2,'cache must never survive across requests');
  await h.request('/api/session','DELETE');
  assert.equal((await h.request('/api/jobs')).status,401,'logout must be observed immediately');
});
