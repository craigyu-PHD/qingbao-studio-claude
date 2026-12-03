import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { DEFAULT_PROVIDER_IDS } from '../server/providers.mjs';
import { providerStore } from '../server/provider-store.mjs';
import { cloudProviderStore, decryptProviderConfig } from '../server/cloud-providers.mjs';
import { createLocalServer } from '../server/index.mjs';
import { createCloudHandler } from '../server/cloud-handler.mjs';
import { fixture } from './cloud-fixture.mjs';

const ids = [...DEFAULT_PROVIDER_IDS];
const first = ['groq','gemini'];
const ordered = [...first, ...ids.filter(id=>!first.includes(id))];
const invalidOrders = [null, 'groq', {}, [null], [1], ['unknown'], ['__proto__'], ['groq','groq'], [...ids, 'gemini']];
function localFixture() {
 const dir=mkdtempSync(join(tmpdir(),'qingbao-order-v13-')), path=join(dir,'private','providers.json');
 return {dir,path,store:providerStore(path,{}),clean:()=>rmSync(dir,{recursive:true,force:true})};
}
function client(handle) {
 let cookie='',csrf='';
 const call=(path,method='GET',body)=>handle(new Request('https://qingbao.example'+path,{method,headers:{cookie,'content-type':'application/json','x-csrf-token':csrf},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 return {call,async login(body){const res=await call('/api/session','POST',body);assert.equal(res.status,200);cookie=res.headers.get('set-cookie').split(';')[0];csrf=(await res.json()).csrfToken;}};
}

test('local order defaults to registry, partial order appends omitted slots, persists and preserves omitted updates',()=>{
 const f=localFixture();try {
  assert.deepEqual(f.store.public().order,ids);
  f.store.update({gemini:'synthetic-order-gemini',groq:'synthetic-order-groq',cerebras:'synthetic-order-cerebras'},true,{order:first,enabled:{groq:false,cerebras:true}});
  assert.deepEqual(f.store.orderedIds(),ordered);assert.deepEqual(f.store.public().providers.map(p=>p.id),ordered);
  assert.equal(f.store.eligible('groq'),false);assert.equal(f.store.eligible('cerebras'),false);assert.equal(f.store.eligible('mistral'),false);assert.equal(f.store.eligible('gemini'),true);
  const reload=providerStore(f.path,{});assert.deepEqual(reload.public().order,ordered);
  reload.update({},true,{enabled:{groq:true}});assert.deepEqual(reload.orderedIds(),ordered);assert.equal(reload.eligible('groq'),true);
  assert.equal(JSON.stringify(reload.public()).includes('synthetic-order'),false);
  const exposed=reload.orderedIds();exposed.reverse();assert.deepEqual(reload.orderedIds(),ordered);
  reload.update({},true,{order:[]});assert.deepEqual(reload.orderedIds(),ids);
 } finally {f.clean();}
});

test('local invalid order rejects atomically before keys/enabled/order or file version can change',()=>{
 const f=localFixture();try {
  f.store.update({gemini:'synthetic-preserved'},true,{order:first,enabled:{groq:false}});
  const bytes=readFileSync(f.path),before=f.store.public(),version=f.store.version;
  for(const order of invalidOrders){assert.throws(()=>f.store.update({gemini:'synthetic-forbidden'},true,{enabled:{groq:true},order}));assert.deepEqual(readFileSync(f.path),bytes);assert.deepEqual(f.store.public(),before);assert.equal(f.store.version,version);assert.equal(f.store.get('gemini'),'synthetic-preserved');}
 } finally {f.clean();}
});

test('legacy disk configuration without order retains credentials/enabled and gets registry default',()=>{
 const f=localFixture();try {
  mkdirSync(join(f.dir,'private'),{recursive:true});writeFileSync(f.path,JSON.stringify({freeTierConfirmed:true,gemini:'synthetic-legacy',enabled:{gemini:false}}),{mode:0o600});
  const legacy=providerStore(f.path,{});assert.deepEqual(legacy.orderedIds(),ids);assert.equal(legacy.get('gemini'),'synthetic-legacy');assert.equal(legacy.eligible('gemini'),false);
 } finally {f.clean();}
});

test('cloud order is encrypted with keys and CAS, survives restart and stale-store updates that omit order',async()=>{
 const f=fixture(),a=await cloudProviderStore(f.store,f.environment),b=await cloudProviderStore(f.store,f.environment);
 assert.deepEqual(a.public().order,ids);
 await a.update({groq:'synthetic-cloud-order'},true,{order:first,enabled:{groq:false,cerebras:true}});
 await b.update({},true,{enabled:{mistral:false}});
 const restored=await cloudProviderStore(f.store,f.environment),snapshot=await f.store.read();
 assert.deepEqual(restored.orderedIds(),ordered);assert.deepEqual(restored.public().providers.map(p=>p.id),ordered);
 const saved=decryptProviderConfig(snapshot.data.providers,f.store.owner,f.environment);assert.deepEqual(saved.order,ordered);assert.equal(saved.keys.groq,'synthetic-cloud-order');assert.equal(saved.enabled.groq,false);assert.equal(saved.enabled.mistral,false);assert.equal(saved.version,2);
 assert.equal(JSON.stringify(snapshot.data).includes('synthetic-cloud-order'),false);assert.equal(Object.hasOwn(snapshot.data.providers,'order'),false);assert.equal(JSON.stringify(restored.public()).includes('synthetic-'),false);
 assert.equal(restored.eligible('cerebras'),false);assert.equal(restored.eligible('groq'),false);
 await restored.update({},true,{order:[]});assert.deepEqual(restored.orderedIds(),ids);
});

test('cloud invalid order rejects before mutate; restricted stores cannot change order, keys or enabled',async()=>{
 const f=fixture(),store=await cloudProviderStore(f.store,f.environment);await store.update({groq:'synthetic-stable'},true,{order:first});
 const before=(await f.store.read()).data.providers;
 for(const order of invalidOrders){await assert.rejects(store.update({groq:'synthetic-forbidden'},true,{enabled:{gemini:false},order}),e=>e.status===400);assert.deepEqual((await f.store.read()).data.providers,before);assert.equal(store.version,1);}
 for(const tenant of [f.store.forkGuest('guest:'+'a'.repeat(32)),f.store.forkMember('member:'+'b'.repeat(32))]){const restricted=await cloudProviderStore(tenant,f.environment);await assert.rejects(restricted.update({},true,{order:ordered}),e=>e.status===403);assert.deepEqual((await f.store.read()).data.providers,before);assert.equal((await tenant.read()).data.providers,null);}
});

test('cloud HTTP owner can save full order; guest and member read shared order and cannot PUT it',async()=>{
 const f=fixture(),handle=createCloudHandler({store:f.store,environment:f.environment}),owner=client(handle),guest=client(handle),member=client(handle);
 await owner.login({code:f.environment.QINGBAO_ACCESS_CODE});
 const response=await owner.call('/api/providers','PUT',{keys:{groq:'synthetic-http-order'},freeTierConfirmed:true,order:ordered,enabled:{groq:true}});assert.equal(response.status,200);assert.deepEqual((await response.json()).order,ordered);
 await guest.login({mode:'guest'});await member.login({mode:'register',username:'order-member',password:'synthetic-order-password-123'});
 const before=(await f.store.read()).data.providers;
 for(const c of [guest,member]){const response=await c.call('/api/providers');assert.equal(response.status,200);const payload=await response.json();assert.deepEqual(payload.order,ordered);assert.deepEqual(payload.providers.map(p=>p.id),ordered);assert.equal(payload.readOnly,true);assert.equal(payload.shared,true);assert.equal(JSON.stringify(payload).includes('synthetic-'),false);assert.equal((await c.call('/api/providers','PUT',{keys:{},freeTierConfirmed:true,order:[...ordered].reverse()})).status,403);}
 assert.deepEqual((await f.store.read()).data.providers,before);
 const bad=await owner.call('/api/providers','PUT',{keys:{groq:'synthetic-forbidden'},freeTierConfirmed:true,order:['unknown']});assert.equal(bad.status,400);assert.deepEqual((await f.store.read()).data.providers,before);
});

test('local HTTP forwards order, rejects invalid order atomically and preserves prior order when omitted',async()=>{
 const f=localFixture(),probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 const app=await createLocalServer({port,dbPath:join(f.dir,'data.sqlite'),keyPath:f.path,environment:{}}),server=app.app.listen(port,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try {
  const base=`http://127.0.0.1:${port}`,health=await (await fetch(base+'/api/health')).json();
  const put=body=>fetch(base+'/api/providers',{method:'PUT',headers:{'content-type':'application/json','x-csrf-token':health.csrfToken},body:JSON.stringify(body)});
  const saved=await put({keys:{groq:'synthetic-local-http-order'},freeTierConfirmed:true,order:ordered});assert.equal(saved.status,200);assert.deepEqual((await saved.json()).order,ordered);
  const bytes=readFileSync(f.path);assert.equal((await put({keys:{groq:'synthetic-forbidden'},freeTierConfirmed:true,order:['groq','groq']})).status,400);assert.deepEqual(readFileSync(f.path),bytes);
  const omitted=await put({keys:{},freeTierConfirmed:true,enabled:{gemini:false}});assert.equal(omitted.status,200);assert.deepEqual((await omitted.json()).order,ordered);
  const payload=await (await fetch(base+'/api/providers')).json();assert.deepEqual(payload.providers.map(p=>p.id),ordered);assert.equal(JSON.stringify(payload).includes('synthetic-'),false);
 } finally {await new Promise(r=>server.close(r));await app.close();f.clean();}
});
