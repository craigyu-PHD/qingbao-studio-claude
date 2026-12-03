// Opt-in UI acceptance with real local provider credentials and an isolated draft store.
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalServer,localDataRoot} from '../server/index.mjs';
import {readWorkspace} from '../server/workspace.mjs';
import {generate} from '../server/providers.mjs';
import {publicSearch} from '../server/public-research.mjs';
if(!process.argv.includes('--real-api')) throw Error('需以 --real-api 明確啟動真實免費 API 驗收。');
const dir=mkdtempSync(join(tmpdir(),'qingbao-real-api-'));
const port=5195;
const modelResults=[];
const generateRecorded=async(provider,key,prompt,options)=>{const at=Date.now();const out=await generate(provider,key,prompt,options);modelResults.push({provider,model:out.model,elapsedMs:Date.now()-at,text:out.text,searched:out.searched});return out;};
const local=await createLocalServer({port,dbPath:join(dir,'qa.sqlite'),keyPath:join(localDataRoot,'providers.json'),environment:{},generateImpl:generateRecorded});
// Force the production public search seam even though generation is wrapped for safe logging.
local.jobs.mockSearch=false;local.jobs.publicSearchImpl=publicSearch;
const server=local.app.listen(port,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
console.log('真實 API 驗收：http://127.0.0.1:5195；使用隔離稿庫，金鑰不輸出。');
let closing=false;
async function stop(){
  if(closing)return;closing=true;
  const w=await readWorkspace(local.db,'standalone-owner');
  const report={checkedAt:new Date().toISOString(),realProvider:true,isolatedDrafts:true,modelResults,providers:local.providers.public().providers.map(p=>({id:p.id,configured:p.configured,eligible:p.eligible})),job:local.jobs.current(),documents:w.library.documents,activity:w.activity};
  writeFileSync(new URL('../qa/real-api-ui-check.json',import.meta.url),JSON.stringify(report,null,2));
  const stopped=new Promise(r=>server.close(r));server.closeAllConnections();await stopped;await local.close();rmSync(dir,{recursive:true,force:true});
}
process.once('SIGINT',()=>stop().then(()=>process.exit(0)));
process.once('SIGTERM',()=>stop().then(()=>process.exit(0)));
