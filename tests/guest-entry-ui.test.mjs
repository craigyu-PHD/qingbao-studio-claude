import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('../src/lib/host-bridge.mjs', import.meta.url), 'utf8');
function bridge(fetch = async () => ({ ok: true, status: 200, json: async () => ({ providers: [] }) })) {
  const context = vm.createContext({ fetch, Event, window: { dispatchEvent() {} } });
  vm.runInContext(source.replace('import.meta.env?.VITE_QINGBAO_CLOUD === "1"', 'true').replaceAll('export ', ''), context);
  return code => vm.runInContext(code, context);
}
test('each cloud identity has a separate recovery namespace; guests cannot inherit legacy owner or local drafts', () => {
  const run = bridge();
  const guestA = run('recoveryStorageKey({ id: "guest-a", role: "guest" })');
  const guestB = run('recoveryStorageKey({ id: "guest-b", role: "guest" })');
  assert.notEqual(guestA, guestB);
  assert.equal(run('recoveryStorageKey(null)'), null);
  assert.equal(run('recoveryStorageKey(null, false)'), 'qingbao-standalone-unsaved-v1');
  assert.equal(run('readRecovery({getItem: key => key === "qingbao-cloud-unsaved-v1" ? "owner-draft" : null}, {id:"guest-a",role:"guest"})'), null);
  assert.equal(run('readRecovery({getItem: key => key === "qingbao-cloud-unsaved-v1" ? "owner-draft" : null}, {id:"owner",role:"owner"})'), 'owner-draft');
  assert.equal(run('readRecovery({getItem: key => key === "qingbao-standalone-unsaved-v1" ? "local-draft" : null}, null, false)'), 'local-draft');
});
test('late responses from a previous identity cannot enter the current workspace', async () => {
  let finish;
  const run = bridge(() => new Promise(resolve => { finish = resolve; }));
  run('setHostIdentity({id:"guest-a",role:"guest"})');
  const request = run('getProviders()');
  run('setHostIdentity({id:"guest-b",role:"guest"})');
  finish({ ok: true, status: 200, json: async () => ({ providers: [{ id: 'old-private-provider' }] }) });
  await assert.rejects(request, error => error.code === 'CLOUD_IDENTITY_CHANGED');
});
test('identity reset clears CSRF cache so a new identity gets its own token', async () => {
  let healthCalls = 0;
  const run = bridge(async path => ({ ok: true, status: 200, json: async () => path === '/api/health' ? { ok: true, csrfToken: `token-${++healthCalls}`, user: { id: healthCalls === 1 ? 'guest-a' : 'guest-b' } } : {} }));
  run('setHostIdentity({id:"guest-a",role:"guest"})');
  await run('initializeHost()');
  run('setHostIdentity({id:"guest-b",role:"guest"})');
  await run('initializeHost()');
  assert.equal(healthCalls, 2);
});

test('guest provider panel renders status only while owner retains provider controls', async () => {
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { transformWithEsbuild, createServer } = await import('vite');
  const vite = await createServer({server:{middlewareMode:true,hmr:false},appType:'custom'});
  let ProviderRelayPanel;
  try { ProviderRelayPanel = (await vite.ssrLoadModule('/src/components/ProviderRelayPanel.jsx')).default; } finally { await vite.close(); }
  const studio = await readFile(new URL('../src/Studio.jsx', import.meta.url), 'utf8');
  const panel = studio.slice(studio.indexOf('{modal === "providers"'), studio.indexOf('{modal === "settings"')).trim();
  const jsx = `function Panel({guest}) { const modal="providers", cloud=true, browserMode=false, anonymous=guest, quotaLabel="今日剩 2 次", quotaDetail="每人每日3次", apiKeys={}, providerAccounts={}, providerEnabled={}, providerOrder=["mock"],providerRemoved={},providerSaving=false,providerTestingId="",providerTestResults={},providerSnapshot={current:{freeTierConfirmed:true}},providerOperation={current:false},providerError="",freeConfirmed=true; const providers=[{id:"mock",name:"Mock",model:"model",limit:"free",freeKind:"free",eligible:true,enabled:true,configured:true,automatic:true,requirements:{accountId:true}}]; return <section>${panel}</section>; }`;
  const result = await transformWithEsbuild(jsx, 'guest-panel.jsx', { loader: 'jsx', jsx: 'transform' });
  const wrapper = tag => ({children}) => React.createElement(tag, null, children);
  const context = vm.createContext({ React, Dialog: wrapper('section'), Field: wrapper('label'), Notice: wrapper('aside'), Button: wrapper('button'), ProviderRelayPanel, persistProviderDraft(){}, probeProvider(){}, ArrowUpRight: () => null });
  vm.runInContext(result.code, context);
  const guest = renderToStaticMarkup(vm.runInContext('React.createElement(Panel, {guest:true})', context));
  assert.match(guest, /訪客共用免費模型，無需設定金鑰/);
  assert.match(guest, /今日剩 2 次/);
  assert.doesNotMatch(guest, /<input|儲存接力設定|移除(?:共用)?金鑰|參與接力|申請入口/);
  const owner = renderToStaticMarkup(vm.runInContext('React.createElement(Panel, {guest:false})', context));
  assert.match(owner, /type="password"/);
  assert.match(owner, /儲存接力設定/);
  assert.match(owner, /移除共用金鑰/);
  assert.match(owner, /type="checkbox"/);
});

test('cloud GET requests including health carry the current workspace identity', async () => {
  const calls = [];
  const run = bridge(async (path, options) => {
    calls.push({ path, identity: options.headers['x-qingbao-identity'] });
    return { ok: true, status: 200, json: async () => path === '/api/health' ? { ok: true, csrfToken: 'mock-token', user: { id: 'guest-a' } } : { providers: [] } };
  });
  run('setHostIdentity({id:"guest-a",role:"guest"})');
  await run('initializeHost()');
  await run('getProviders()');
  assert.deepEqual(calls, [{ path: '/api/health', identity: 'guest-a' }, { path: '/api/providers', identity: 'guest-a' }]);
});
test('switching identity while response JSON is decoding rejects late data', async () => {
  let finishJSON, decoding;
  const decodeStarted = new Promise(resolve => { decoding = resolve; });
  const run = bridge(async () => ({ ok: true, status: 200, json: () => {
    decoding();
    return new Promise(resolve => { finishJSON = resolve; });
  } }));
  run('setHostIdentity({id:"guest-a",role:"guest"})');
  const request = run('getProviders()');
  await decodeStarted;
  run('setHostIdentity({id:"guest-b",role:"guest"})');
  finishJSON({ providers: [{ id: 'old-private-provider' }] });
  await assert.rejects(request, error => error.code === 'CLOUD_IDENTITY_CHANGED');
});
async function loginUI(identity, { switching = false, fetch = async () => ({ ok: false, json: async () => ({ error: '原入口無法恢復' }) }), recovery = null, downloads = [], methods = false, fields = {} } = {}) {
  const React = (await import('react')).default;
  const { transformWithEsbuild } = await import('vite');
  let source = (await readFile(new URL('../src/CloudLogin.jsx', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '').replace('export default function', 'function').replaceAll('export function', 'function');
  source = source.replace('const { downloadBlob } = await import("./lib/export.mjs");', 'const downloadBlob = download;');
  if (methods) source = source.slice(0, source.indexOf('  return <>')) + '  return {login, downloadRecovery, saveAccount, refreshSession, acceptSession, startGoogle, returnToWorkspace};\n}';
  const states = [identity, null, false, false, false, 'synthetic-owner-code', false, false, '', switching, 'password', '', '', '', { password:true, google:{available:false} }, [], false, '', null];
  Object.assign(states, fields);
  let index = 0, current = identity;
  const context = vm.createContext({ React, useState: () => { const i = index++; return [states[i], value => { states[i] = value; }]; }, useRef: value => ({current:value}), useEffect() {}, getHostIdentity: () => current, setHostIdentity: value => { current = value; }, resetHostSession() {}, readRecovery: (_storage, target) => target?.id === identity?.id ? recovery : null, localStorage: {}, download: (blob, name) => downloads.push({ blob, name }), Blob, Event, URLSearchParams, SESSION_EXPIRED_EVENT: 'expired', fetch, window: { dispatchEvent() {} }, intelligenceMark: '/mark.svg' });
  vm.runInContext((await transformWithEsbuild(source, 'cloud-login.jsx', { loader: 'jsx', jsx: 'transform' })).code, context);
  return { value: vm.runInContext('CloudLogin({children: () => null})', context), states, identity: () => current };
}
test('Recovery screen offers only its original role; initial and explicit switching retain both entries', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const guest = renderToStaticMarkup((await loginUI({ id: 'guest-a', role: 'guest' })).value);
  assert.match(guest, /恢復訪客入口|下載未儲存副本/); assert.doesNotMatch(guest, /administrator-access-code/);
  const owner = renderToStaticMarkup((await loginUI({ id: 'owner', role: 'owner' })).value);
  assert.match(owner, /administrator-access-code/); assert.doesNotMatch(owner, /以訪客身分開始|恢復訪客入口/);
  for (const entry of [await loginUI(null), await loginUI({ id: 'guest-a', role: 'guest' }, { switching: true })]) {
    const html = renderToStaticMarkup(entry.value); assert.match(html, /以訪客身分開始/); assert.match(html, /administrator-access-code/);
  }
});
test('Failed guest recovery preserves UI identity and its downloadable unsaved draft, and never posts an alternate role', async () => {
  const requests = [], downloads = [], draft = '{"schemaVersion":1,"documents":[{"body":"尚未儲存的原稿"}]}';
  const ui = await loginUI({ id: 'guest-a', role: 'guest' }, { methods: true, recovery: draft, downloads, fetch: async (_path, options) => { requests.push(JSON.parse(options.body)); return { ok: false, json: async () => ({ error: '原訪客入口已無法恢復，未建立新稿庫' }) }; } });
  await ui.value.login('owner'); assert.equal(requests.length, 0);
  await ui.value.login('guest'); assert.deepEqual(requests, [{ mode: 'guest', expectedIdentity: 'guest-a' }]);
  assert.equal(ui.identity().id, 'guest-a'); assert.equal(ui.states[2], false); assert.match(ui.states[8], /未建立新稿庫/);
  await ui.value.downloadRecovery(); assert.equal(await downloads[0].blob.text(), draft); assert.match(downloads[0].name, /未儲存副本/);
});
async function quotaLifecycle() {
  const studio = await readFile(new URL('../src/Studio.jsx', import.meta.url), 'utf8');
  const hook = studio.slice(studio.indexOf('function useGuestQuotaRefresh('), studio.indexOf('export default function Studio('));
  let reference, dependencies, cleanup;
  const context = vm.createContext({ useRef: value => reference ||= { current: value }, useEffect(effect, next) {
    if (!dependencies || next.some((value, i) => !Object.is(value, dependencies[i]))) {
      cleanup?.(); dependencies = next; cleanup = effect();
    }
  } });
  vm.runInContext(hook, context);
  return {
    render(options) { context.options = options; vm.runInContext('useGuestQuotaRefresh(options)', context); },
    unmount() { cleanup?.(); },
    settle: () => new Promise(resolve => setImmediate(resolve)),
  };
}
test('Guest quota follows ready and job transitions without requests for progress polls or callback rerenders', async () => {
  const ui = await quotaLifecycle(); let reads = 0, balance = 6, displayed = 6, error = '';
  const options = () => ({ guest: true, ready: true, identityId: 'guest-a', refreshSession: async () => { reads++; displayed = balance; }, onError: message => { error = message; } });
  ui.render({ ...options(), ready: false }); await ui.settle(); assert.equal(reads, 0);
  ui.render(options()); await ui.settle(); assert.equal(reads, 1);
  balance = 5;
  ui.render({ ...options(), job: { id: 'one', status: 'running', stage: 'queued' } }); await ui.settle();
  assert.equal(reads, 2); assert.equal(displayed, 5);
  for (let seq = 1; seq <= 20; seq++) {
    ui.render({ ...options(), job: { id: 'one', status: 'running', stage: 'writing', seq } }); await ui.settle();
  }
  assert.equal(reads, 2);
  ui.render({ ...options(), job: { id: 'one', status: 'complete' } }); await ui.settle(); assert.equal(reads, 3);
  balance = 4;
  ui.render({ ...options(), job: { id: 'two', status: 'paused' } }); await ui.settle();
  assert.equal(reads, 4); assert.equal(displayed, 4);
  ui.render({ ...options(), job: { id: 'two', status: 'running' } }); await ui.settle(); assert.equal(reads, 5);
  ui.render({ ...options(), job: { id: 'two', status: 'failed' } }); await ui.settle(); assert.equal(reads, 6);
  ui.render({ ...options(), job: { id: 'two', status: 'failed', seq: 99 } }); await ui.settle(); assert.equal(reads, 6);
  assert.equal(error, ''); ui.unmount();
});
test('Quota lifecycle reports recoverable errors, skips owners and preserves notices across success or stale failures', async () => {
  const ui = await quotaLifecycle(); let reads = 0, error = '原有提示', reject;
  const base = { guest: false, ready: true, identityId: 'owner', refreshSession: async () => { reads++; throw Error('無法連接網路服務，稿件已保留'); }, onError: message => { error = message; } };
  ui.render(base); await ui.settle(); assert.equal(reads, 0); assert.equal(error, '原有提示');
  ui.render({ ...base, guest: true, identityId: 'guest-a' }); await ui.settle();
  assert.equal(reads, 1); assert.match(error, /稿件已保留/);
  ui.render({ ...base, guest: true, identityId: 'guest-a', job: { id: 'one', status: 'complete' }, refreshSession: async () => { reads++; } }); await ui.settle();
  assert.equal(reads, 2); assert.match(error, /稿件已保留/);
  ui.render({ ...base, guest: true, identityId: 'guest-a', job: { id: 'one', status: 'running' }, refreshSession: () => new Promise((_resolve, fail) => { reject = fail; }) }); await ui.settle();
  ui.unmount(); reject(Error('晚到錯誤')); await ui.settle(); assert.doesNotMatch(error, /晚到/);
});


test('member recovery cannot create alternate guest or register, and submits expected identity with password', async () => {
  const requests = [];
  const ui = await loginUI({id:'member-one',role:'member'}, {methods:true, fields:{11:'writer',12:'synthetic-test-only'}, fetch:async (_path, options) => {requests.push(JSON.parse(options.body));return {ok:false,json:async()=>({error:'密碼不符'})};}});
  await ui.value.login('guest'); await ui.value.login('register'); assert.equal(requests.length,0);
  await ui.value.login('password'); assert.deepEqual(requests,[{mode:'password',username:'writer',password:'synthetic-test-only',expectedIdentity:'member-one'}]); assert.equal(ui.identity().id,'member-one');
});
test('account picker is browser-local successful names and never persists credentials or unknown directory fields', async () => {
  const React = (await import('react')).default;
  const {transformWithEsbuild} = await import('vite');
  const raw = (await readFile(new URL('../src/CloudLogin.jsx', import.meta.url),'utf8')).split('export default function')[0].replace(/^import .*;\n/gm,'').replaceAll('export function','function');
  let bytes='[]'; const context = vm.createContext({React,localStorage:{getItem:()=>bytes,setItem:(_key,value)=>{bytes=value;}}}); vm.runInContext((await transformWithEsbuild(raw,'remember.jsx',{loader:'jsx'})).code,context);
  vm.runInContext('rememberAccount({role:"member",username:"writer",displayName:"作者",password:"must-not-store",secret:"private"})',context);
  assert.deepEqual(JSON.parse(bytes),[{username:'writer',displayName:'作者'}]);
  vm.runInContext('rememberAccount({role:"guest",username:"anonymous"})',context); assert.equal(JSON.parse(bytes).length,1);
  bytes='[{"username":"writer","displayName":"作者","password":"bad"}]'; assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('readRememberedAccounts()',context))),[{username:'writer',displayName:'作者'}]);
});
test('Google entry follows server capability; member recovery offers no alternate code or signup path', async () => {
  const {renderToStaticMarkup} = await import('react-dom/server');
  const unavailable=renderToStaticMarkup((await loginUI(null)).value); assert.doesNotMatch(unavailable,/href="\/api\/auth\/google/);
  const available=renderToStaticMarkup((await loginUI(null,{fields:{14:{password:true,google:{available:true}}}})).value); assert.match(available,/href="\/api\/auth\/google\/start"/);
  const member=renderToStaticMarkup((await loginUI({id:'member-one',role:'member'})).value); assert.match(member,/cloud-password/); assert.doesNotMatch(member,/administrator-access-code|建立帳號|cloud-login-guest/);
});

test('Google session recovery uses the original identity and remembered Google names never fill password credentials', async () => {
  const {renderToStaticMarkup} = await import('react-dom/server');
  const html=renderToStaticMarkup((await loginUI({id:'member:google-one',role:'member',authMethod:'google'}, {fields:{14:{password:true,google:{available:true}},15:[{method:'google',id:'member:google-one',displayName:'Google作者'}]}})).value);
  assert.match(html,/href="\/api\/auth\/google\/start\?expectedIdentity=member%3Agoogle-one"/); assert.match(html,/Google 帳號/); assert.doesNotMatch(html,/value="Google作者"/);
});
test('owner account confirmation refuses mismatched passwords before network mutation', async () => {
  let requests=0;
  const ui=await loginUI({id:'owner',role:'owner',authMethod:'code'},{methods:true,fields:{11:'writer',12:'synthetic-test-password',13:'different-password'},fetch:async()=>{requests++; throw Error('must not request');}});
  await ui.value.saveAccount({preventDefault(){}}); assert.equal(requests,0); assert.match(ui.states[17],/兩次密碼/);
});
test('session refresh from an old account does not expire the newly accepted account', async () => {
  let resolve, events=0;
  const ui=await loginUI({id:'member-old',role:'member'},{methods:true,fetch:()=>new Promise(done=>{resolve=done;})});
  const pending=ui.value.refreshSession();
  ui.value.acceptSession({authenticated:true,user:{id:'member-new',role:'member'}},true);
  resolve({ok:true,json:async()=>({authenticated:false})});
  assert.equal(await pending,null); assert.equal(ui.identity().id,'member-new'); assert.equal(ui.states[2],true);
});
test('owner settings expose credential setup only after code authentication, and password owners can link Google', async () => {
  const {renderToStaticMarkup}=await import('react-dom/server');
  const fields={2:true,14:{password:true,google:{available:true}},16:true,18:{username:'owner_writer',displayName:'owner_writer'}};
  const code=renderToStaticMarkup((await loginUI({id:'owner',role:'owner',authMethod:'code'},{fields})).value); assert.match(code,/account-password-confirm/);assert.match(code,/儲存帳號設定/);
  const password=renderToStaticMarkup((await loginUI({id:'owner',role:'owner',authMethod:'password'},{fields})).value); assert.doesNotMatch(password,/account-password/);assert.match(password,/owner_writer/);assert.match(password,/綁定 Google 帳號/);
  const google=renderToStaticMarkup((await loginUI({id:'owner',role:'owner',authMethod:'google'},{fields})).value); assert.doesNotMatch(google,/account-password|綁定 Google 帳號/);assert.match(google,/原管理員存取碼重新登入/);
});

test('legacy owner session preserves account status but requires fresh code before account setup or Google linking', async () => {
  const {renderToStaticMarkup}=await import('react-dom/server');
  const html=renderToStaticMarkup((await loginUI({id:'owner',role:'owner',authMethod:'legacy'},{fields:{2:true,14:{password:true,google:{available:true}},16:true,18:{username:'owner_writer',displayName:'owner_writer'}}})).value);
  assert.match(html,/owner_writer/); assert.match(html,/原管理員存取碼重新登入/); assert.doesNotMatch(html,/account-password|儲存帳號設定|>綁定 Google 帳號</);
});

test('App forwards the real cloud session callbacks to Studio and keeps local Studio independent', async () => {
  const React=(await import('react')).default;
  const {renderToStaticMarkup}=await import('react-dom/server');
  const {transformWithEsbuild}=await import('vite');
  const raw=(await readFile(new URL('../src/App.jsx',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default function','function');
  let received, accountOpens=0, exits=0, refreshes=0;
  const session={identity:{id:'owner',role:'owner'},quota:null,refreshSession:()=>{refreshes++;},onSessionExit:()=>{exits++;},onAccountSettings:()=>{accountOpens++;}};
  const context=vm.createContext({React,cloud:true,CloudLogin:({children})=>children(session),Studio:props=>{received=props;return React.createElement('span',null,'studio');}});
  vm.runInContext((await transformWithEsbuild(raw,'app-boundary.jsx',{loader:'jsx',jsx:'transform'})).code,context);
  renderToStaticMarkup(vm.runInContext('React.createElement(App)',context));
  assert.equal(received.identity,session.identity); received.refreshSession(); received.onSessionExit('logout'); received.onAccountSettings();
  assert.deepEqual([refreshes,exits,accountOpens],[1,1,1]);
  context.cloud=false;renderToStaticMarkup(vm.runInContext('React.createElement(App)',context));assert.equal(received.onAccountSettings,undefined);assert.equal(received.identity,undefined);
});

test('Google remembered account survives member to owner linking with a stable account id and preserves different accounts sharing a name', async () => {
  const {transformWithEsbuild}=await import('vite');
  const raw=(await readFile(new URL('../src/CloudLogin.jsx',import.meta.url),'utf8')).split('export default function')[0].replace(/^import .*;\n/gm,'').replaceAll('export function','function');
  const accountId='a'.repeat(32),otherId='b'.repeat(32);
  let bytes=JSON.stringify([{method:'google',id:`member:${accountId}`,displayName:'相同名字',password:'must-not-store'}, {method:'google',id:'cloud-owner',displayName:'相同名字'}, {method:'google',id:accountId,displayName:'相同名字'}, {method:'google',id:otherId,displayName:'相同名字'}]);
  const context=vm.createContext({localStorage:{getItem:()=>bytes,setItem:(_key,value)=>{bytes=value;}},user:{id:'cloud-owner',accountId,role:'owner',authMethod:'google',displayName:'相同名字',token:'must-not-store'}});
  vm.runInContext((await transformWithEsbuild(raw,'google-remember.jsx',{loader:'jsx'})).code,context);
  vm.runInContext('rememberAccount(user)',context);
  assert.deepEqual(JSON.parse(bytes),[{method:'google',id:accountId,displayName:'相同名字'},{method:'google',id:otherId,displayName:'相同名字'}]);
  context.user={id:`member:${accountId}`,accountId,role:'member',authMethod:'google',displayName:'相同名字'};vm.runInContext('rememberAccount(user)',context);assert.equal(JSON.parse(bytes).length,2);assert.equal(JSON.parse(bytes)[0].id,accountId);
  bytes=JSON.stringify([{method:'google',id:`member:${accountId}`,displayName:'相同名字'}, {method:'google',id:accountId,displayName:'相同名字'}, {method:'google',id:otherId,displayName:'相同名字'}]);
  const read=JSON.parse(JSON.stringify(vm.runInContext('readRememberedAccounts()',context)));assert.deepEqual(read,[{method:'google',id:accountId,displayName:'相同名字'},{method:'google',id:otherId,displayName:'相同名字'}]);
});

test('登入送出中移除Google導向並停用返回與顯示密碼，入口狀態可被讀取', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const ui = await loginUI({id:'member-existing',role:'member'}, {switching:true, fields:{4:true,14:{password:true,google:{available:true}}}});
  const html = renderToStaticMarkup(ui.value);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /class="cloud-login-google" aria-disabled="true" tabindex="-1"/);
  assert.doesNotMatch(html, /href="\/api\/auth\/google/);
  assert.match(html, /disabled="">返回目前稿件/);
  assert.match(html, /aria-label="顯示管理員存取碼" aria-pressed="false" disabled=""/);
  assert.match(html, /aria-pressed="true" class="active"/);
});

test('同一render的快速重送或返回不啟動第二次登入，也不提早解除切換畫面', async () => {
  let finish, requests = 0;
  const ui = await loginUI({id:'member-existing',role:'member'}, {switching:true, methods:true, fields:{11:'synthetic-writer',12:'synthetic-password'}, fetch:async () => { requests++; return new Promise(resolve => {finish=resolve;}); }});
  const pending = ui.value.login('password');
  await ui.value.login('password');
  ui.value.startGoogle(); ui.value.returnToWorkspace();
  assert.equal(requests, 1); assert.equal(ui.states[2], false); assert.equal(ui.states[9], true);
  finish({ok:false,json:async()=>({error:'合成登入失敗'})}); await pending;
  assert.equal(ui.states[4], false); assert.match(ui.states[8], /合成登入失敗/);
  ui.value.returnToWorkspace(); assert.equal(ui.states[2], true); assert.equal(ui.states[9], false);
});

test('登入modal移入焦點、Tab循環、Escape回呼及關閉還原焦點；忽略隱藏/停用控制', async () => {
  const raw = (await readFile(new URL('../src/CloudLogin.jsx', import.meta.url), 'utf8')).split('export default function')[0].replace(/^import .*;\n/gm,'').replaceAll('export function','function');
  const context = vm.createContext({}); vm.runInContext(raw, context);
  const document = {activeElement:null}, listeners = new Map();
  const element = (name, options = {}) => ({name,tabIndex:0,isConnected:true,disabled:false,getClientRects:()=>[{}],closest:()=>null,focus(){document.activeElement=this;},...options});
  const previous=element('previous'), first=element('first'), last=element('last'), hidden=element('hidden',{getClientRects:()=>[]}), disabled=element('disabled',{disabled:true});
  document.activeElement=previous;
  const dialog=element('dialog',{ownerDocument:document,querySelectorAll:()=>[first,disabled,hidden,last],addEventListener:(type,callback)=>listeners.set(type,callback),removeEventListener:type=>listeners.delete(type)});
  let dismissals=0;
  const cleanup=context.bindLoginDialogFocus(dialog,()=>{dismissals++;});
  assert.equal(document.activeElement,dialog);
  const key=(key,shiftKey=false)=>{const event={key,shiftKey,prevented:false,preventDefault(){this.prevented=true;},stopPropagation(){}};listeners.get('keydown')(event);return event;};
  assert.equal(key('Tab').prevented,true);assert.equal(document.activeElement,first);
  key('Tab',true);assert.equal(document.activeElement,last);
  key('Tab');assert.equal(document.activeElement,first);
  key('Escape');assert.equal(dismissals,1);
  cleanup();assert.equal(document.activeElement,previous);assert.equal(listeners.size,0);
});
