import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import { normalizeProviderOrder, reorderProvider, providerDraftStatus, providerSaveDraft } from '../src/lib/provider-order.mjs';
const providers=[{id:'a',name:'甲模型',configured:true,enabled:true,eligible:true,automatic:true,model:'fixture-a',freeKind:'free'}, {id:'b',name:'乙模型',configured:false,enabled:false,eligible:false,automatic:true,model:'fixture-b',freeKind:'free'}, {id:'cerebras',name:'Cerebras',configured:true,enabled:false,eligible:false,automatic:false,model:'fixture-c',freeKind:'card-trial'}];
const nodes=element=>!element||typeof element!=='object'?[]:[element,...[element.props?.children].flat(Infinity).flatMap(nodes)];
let vite,Panel,SettingsEntry;
before(async()=>{vite=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom'});const module=await vite.ssrLoadModule('/src/components/ProviderRelayPanel.jsx');Panel=module.default;SettingsEntry=module.ProviderSettingsEntry;});
after(async()=>{await vite?.close();});
test('調序helper保留全部供應商、首尾不越界、草稿不污染來源',()=>{
 const original=['a','b','cerebras'],copy=[...original];
 assert.deepEqual(normalizeProviderOrder(['cerebras','a','cerebras','unknown'],providers),['cerebras','a','b']);
 assert.deepEqual(reorderProvider(original,'b',-1),['b','a','cerebras']);assert.deepEqual(reorderProvider(original,'a',-1),original);assert.deepEqual(reorderProvider(original,'cerebras',1),original);assert.deepEqual(reorderProvider(original,'unknown',1),original);assert.deepEqual(original,copy);
});
test('空白credentials不清除舊設定，保存完整排序且保留明確移除意圖',()=>{
 const order=['b','a','cerebras'];const payload=providerSaveDraft({keys:{a:' ',b:' fixture-key '},accounts:{cloudflare:' '},enabled:{a:false,b:true},order,removed:{cerebras:true}});
 assert.deepEqual(payload.keys,{b:'fixture-key',cerebras:''});assert.deepEqual(payload.options.accounts,{});assert.deepEqual(payload.options.order,order);assert.deepEqual(payload.options.enabled,{a:false,b:true});
});
test('實際SSR草稿狀態使用draft enabled，未配置不稱可用，manual不稱接力',()=>{
 assert.match(providerDraftStatus(providers[0],{a:false}),/停用/);assert.match(providerDraftStatus(providers[1],{b:true}),/未配置|待設定/);assert.match(providerDraftStatus(providers[2],{cerebras:true}),/手動|不.*接力/);
 const html=renderToStaticMarkup(Panel({providers,order:['b','a','cerebras'],enabled:{a:false,b:true}}));assert.ok(html.indexOf('乙模型')<html.indexOf('甲模型'));assert.match(html,/已停用/);assert.match(html,/尚未配置/);
});
test('實際排序按鈕上下移、首尾禁移；readonly不顯示管理控制，空配置仍可讀',()=>{
 const moved=[],changed=[];const tree=Panel({providers,order:['a','b','cerebras'],enabled:{a:true,b:false},onMove:(...args)=>moved.push(args),onEnabled:(...args)=>changed.push(args)}),all=nodes(tree);
 const up=all.find(n=>n.props?.['aria-label']==='甲模型 上移');assert.ok(up);assert.equal(up.props.disabled,true);
 const down=all.find(n=>n.props?.['aria-label']==='乙模型 下移');assert.equal(down.props.disabled,false);down.props.onClick();assert.deepEqual(moved,[['b',1]]);
 assert.equal(all.find(n=>n.props?.['aria-label']==='Cerebras 下移').props.disabled,true);
 const toggle=all.find(n=>n.type==='input'&&n.props?.['aria-label']==='甲模型 參與接力');toggle.props.onChange({target:{checked:false}});assert.deepEqual(changed,[['a',false]]);
 const readonly=Panel({providers,order:['b','a','cerebras'],readonly:true});assert.equal(nodes(readonly).some(n=>n.type==='input'||n.type==='button'),false);assert.match(renderToStaticMarkup(readonly),/甲模型/);
 assert.match(renderToStaticMarkup(Panel({providers:[],readonly:true})),/尚未取得|載入/);
});

test('工具與設定使用同一管理入口；一般帳號只查看模型',()=>{
 const opened=[];const owner=SettingsEntry({onOpen:()=>opened.push('providers')});assert.match(renderToStaticMarkup(owner),/API 接力管理|管理接力/);
 const control=nodes(owner).find(n=>typeof n.type==='function'&&n.props?.onClick);control.props.onClick();assert.deepEqual(opened,['providers']);
 const readonly=SettingsEntry({readonly:true,onOpen:()=>{}});assert.match(renderToStaticMarkup(readonly),/查看模型/);assert.doesNotMatch(renderToStaticMarkup(readonly),/啟用或停用|管理接力/);
});
test('真正host bridge單次PUT攜帶完整10IDs草稿順序；未輸入key/account均不傳清除值',async()=>{
 const ids=['gemini','groq','mistral','cloudflare','zai','openrouter','huggingface','vercelgateway','ollamacloud','pollinations'];
 const order=reorderProvider(ids,'zai',-1), draft=providerSaveDraft({keys:{gemini:''},accounts:{cloudflare:''},enabled:{groq:false},order});
 const requests=[];const source=await readFile(new URL('../src/lib/host-bridge.mjs',import.meta.url),'utf8');
 const context=vm.createContext({Event,window:{dispatchEvent(){}},fetch:async(path,options)=>{requests.push({path,options});return{ok:true,status:200,json:async()=>path==='/api/health'?{ok:true,csrfToken:'fixture-csrf'}:{providers:[],order}};},draft});
 vm.runInContext(source.replace('import.meta.env?.VITE_QINGBAO_CLOUD === "1"','false').replaceAll('export ',''),context);
 await vm.runInContext('saveProviders(draft.keys,true,draft.options)',context);
 const puts=requests.filter(r=>r.options.method==='PUT');assert.equal(puts.length,1);const body=JSON.parse(puts[0].options.body);assert.deepEqual(body.order,order);assert.equal(body.order.length,10);assert.deepEqual(body.keys,{});assert.deepEqual(body.accounts,{});assert.deepEqual(body.enabled,{groq:false});assert.deepEqual(ids,['gemini','groq','mistral','cloudflare','zai','openrouter','huggingface','vercelgateway','ollamacloud','pollinations']);
});

test('接力卡依草稿顯示可用、停用、未配置與manual色區；金鑰預設收合且三控制同組',()=>{
 const tree=Panel({providers,enabled:{a:true,b:true}}),all=nodes(tree),cards=all.filter(n=>n.type==='article');
 assert.deepEqual(cards.map(n=>n.props['data-provider-state']),['configured','unconfigured','manual']);
 const stopped=Panel({providers,enabled:{a:false,b:false}});assert.equal(nodes(stopped).find(n=>n.props?.['data-provider-id']==='a').props['data-provider-state'],'disabled');
 const details=all.filter(n=>n.type==='details');assert.equal(details.length,3);assert.ok(details.every(n=>n.props.open===undefined));
 const controls=nodes(cards[0]).find(n=>n.props?.className==='provider-row-controls');assert.ok(controls);assert.equal(nodes(controls).filter(n=>n.type==='button'||n.type==='input').length,3);
});

test('連線測試只用saved設定，草稿或readonly不測，安全結果保留模型與耗時',()=>{
 const calls=[];const all=nodes(Panel({providers,onTest:id=>calls.push(id),testResults:{a:{id:'a',status:'available',description:'合成連線成功',model:'fixture-a',latencyMs:42,calls:1,checkedAt:'2026-10-07T15:50:00Z'}}}));
 const button=all.find(n=>n.props?.['aria-label']==='甲模型 測試連線');assert.ok(button);assert.equal(button.props.disabled,false);button.props.onClick();assert.deepEqual(calls,['a']);
 assert.equal(all.find(n=>n.props?.['aria-label']==='乙模型 測試連線').props.disabled,true);assert.equal(all.find(n=>n.props?.['aria-label']==='Cerebras 測試連線').props.disabled,true);
 const html=renderToStaticMarkup(Panel({providers,onTest:()=>{},testResults:{a:{id:'a',status:'available',description:'合成連線成功',model:'fixture-a',latencyMs:42,calls:1,checkedAt:'2026-10-07T15:50:00Z'}}}));assert.match(html,/合成連線成功/);assert.match(html,/42 ms/);assert.match(html,/fixture-a/);
 for(const draft of [{order:['b','a','cerebras']},{enabled:{a:false}},{keys:{a:'fixture-new-key'}},{accounts:{a:'fixture-account'}},{removed:{a:true}},{hasUnsavedChanges:true},{testingId:'a'}]) assert.equal(nodes(Panel({providers,onTest:()=>{},...draft})).find(n=>n.props?.['aria-label']==='甲模型 測試連線').props.disabled,true);
 assert.equal(nodes(Panel({providers,onTest:()=>{},readonly:true})).some(n=>n.props?.className==='provider-test-button'),false);
});

test('不同cloud免費資格使用freeLabel，未配置新槽不冒稱連線可用或ready',()=>{
 const slots=[providers[0],...['每月免費額度','免費starter額度','Quest獎勵額度'].map((freeLabel,index)=>({id:`new-cloud-${index}`,name:`新雲端模型 ${index+1}`,model:'fixture-cloud',freeKind:['monthly-credit','starter','quest'][index],freeLabel,automatic:true,configured:false,enabled:false,eligible:false}))];
 const tree=Panel({providers:slots}),html=renderToStaticMarkup(tree);
 for(const label of ['每月免費額度','免費starter額度','Quest獎勵額度']) assert.ok(html.includes(label));
 assert.match(html,/1 個模型已配置並啟用/);assert.doesNotMatch(html,/連線可用|合成連線成功/);
 const cards=nodes(tree).filter(n=>n.type==='article');assert.equal(cards[0].props['data-provider-state'],'configured');assert.ok(cards.slice(1).every(n=>n.props['data-provider-state']!=='configured'));
 const tested=renderToStaticMarkup(Panel({providers:slots,onTest:()=>{},testResults:{a:{status:'quota',model:'fixture-a',description:'合成測試額度不足',latencyMs:8}}}));
 assert.match(tested,/免費額度/);assert.match(tested,/額度不足/);assert.match(tested,/1 個模型已配置並啟用/);
});

test('同平台模型只有一組共用金鑰控制，排序及啟用仍各別；key草稿不保留成功標籤',()=>{
 const slots=[{...providers[0],credentialId:'groq',providerName:'Groq',sharedQuotaLabel:'Groq 同帳號模型共用供應商額度'}, {...providers[0],id:'second',name:'第二模型',model:'fixture-second',credentialId:'groq',providerName:'Groq',sharedQuotaLabel:'Groq 同帳號模型共用供應商額度'}];
 const calls=[];const tree=Panel({providers:slots,order:['second','a'],onKey:(...args)=>calls.push(args),onTest:()=>{}}),all=nodes(tree);
 assert.equal(all.filter(n=>n.type==='details').length,1);
 const keys=all.filter(n=>n.type==='input'&&n.props.type==='password');assert.equal(keys.length,1);keys[0].props.onChange({target:{value:'synthetic-new-key'}});assert.deepEqual(calls,[['groq','synthetic-new-key']]);
 const html=renderToStaticMarkup(tree);assert.match(html,/共用供應商額度/);assert.match(html,/2 個模型已配置並啟用/);assert.match(html,/尚未測試/);assert.doesNotMatch(html,/單次測試通過/);
 const result={id:'a',model:'fixture-a',status:'available',calls:1,checkedAt:'2026-10-07T16:00:00.000Z',configVersion:3};
 const tested=renderToStaticMarkup(Panel({providers:slots,testResults:{a:result},configVersion:3}));assert.match(tested,/單次測試通過/);
 for(const options of [{keys:{groq:'synthetic-new-key'}},{configVersion:4}]){
  const changed=renderToStaticMarkup(Panel({providers:slots,testResults:{a:result},configVersion:3,...options}));assert.doesNotMatch(changed,/單次測試通過/);assert.match(changed,/尚未測試/);
 }
});
