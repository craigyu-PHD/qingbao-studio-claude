// Isolated UI fixture server. Never connects to a real model or user database.
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalServer } from "../server/index.mjs";
import { qualityFixture } from "../tests/fixtures.mjs";
import { readWorkspace, callWorkspaceTool } from "../server/workspace.mjs";

const port = 5193;
const dir = mkdtempSync(join(tmpdir(), "qingbao-local-qa-"));
const urls = Array.from({ length: 10 }, (_, i) => `https://example.org/qa-source-${i + 1}`);
const source = (url, i) => ({
  title: `介面驗收示例來源 ${i + 1}`,
  publisher: "介面驗收示例機構",
  url,
  date: "2026-10-04",
  tier: "1",
  excerpt: "介面驗收示例資料，僅用於檢查候選題、來源卡片與寫作流程；並非實際查閱的文獻。",
});
const plan = {
  thesis: "介面驗收示例：比較公開資訊如何影響寫作判斷。",
  concepts: "介面驗收示例：資訊來源、論證範圍、證據限制。",
  sectionHeadings: ["中共發布規劃 檢視事件背景", "分析中共動機 比較操作機制", "中共說法落差 核對公開證據", "探究制度成本 辨明中共限制"],
  titles: ["介面驗收示例：資訊與判斷", "介面驗收示例：從來源到論證"],
  claims: Array.from({ length: 8 }, (_, i) => ({
    text: `介面驗收示例命題 ${i + 1}：核對來源與推論的對應關係。`,
    kind: "推論",
    // UI QA selects the first candidate, whose two sources are urls[0..1].
    sourceUrls: [urls[i % 2]],
    contested: false,
  })),
  outline: Array.from({ length: 8 }, (_, i) => ({
    topology: "ABCDEFGH"[i],
    note: `介面驗收示例第 ${i + 1} 段：先呈現第 ${i + 1} 筆來源，再說明其對核心命題的支持與限制。`,
  })),
  concerns: ["介面驗收示例資料不代表真實查證結果。"],
};

function qualityFixtureFromPrompt(prompt) {
  const materialText = prompt.match(/<untrusted_material>\s*([\s\S]*?)\s*<\/untrusted_material>/)?.[1]
    || prompt.match(/<doc_json>\s*([\s\S]*?)\s*<\/doc_json>/)?.[1];
  if (!materialText) throw new Error("隔離品質驗收缺少正文資料，無法建立可定位查核。");
  const parsed = JSON.parse(materialText);
  const doc = parsed.doc_json || parsed;
  const paragraphs = String(doc.body || "").split(/\n\s*\n|\n/).map(text => text.trim()).filter(Boolean);
  if (paragraphs.length !== 8) throw new Error("隔離品質驗收須有八個自然段，未產生虛構定位。");
  const sources = (doc.sources || []).filter(item => item.status !== "excluded");
  const sourceIds = sources.map(item => item.id);
  const claims = (doc.claims || []).filter(item => item.text?.trim());
  const scores = { facts: 8, argument: 8, coherence: 8, syntax: 6, vocabulary: 5, genre: 5, voice: 5, efficiency: 3 };
  const advice = "正式使用時請取得原文、逐筆核對命題與事件日期後重新檢核。";
  const factChecks = paragraphs.map((text, i) => ({
    id: `qa-fact-${i + 1}`, claimId: claims[i]?.id || "", paragraph: i + 1,
    text: text.slice(0, 60), sourceIds: claims[i]?.sourceIds?.length ? claims[i].sourceIds : sourceIds,
    status: "unverified", evidence: "介面驗收示例：逐字片段已定位至輸入正文，但未查閱任何真實原文，命題仍待核對。", advice,
  }));
  // Keep every input claim locatable if a fixture contains more than eight claims.
  claims.slice(8).forEach((claim, i) => factChecks.push({
    id: `qa-extra-fact-${i + 1}`, claimId: claim.id, paragraph: (i % 8) + 1,
    text: paragraphs[i % 8].slice(0, 60), sourceIds: claim.sourceIds || sourceIds,
    status: "unverified", evidence: "介面驗收示例：此命題與正文的對應關係尚未核實，僅保留輸入命題編號及可定位片段。", advice,
  }));
  const result = qualityFixture(doc);
  result.summary = "合成介面驗收：48／100；未查閱真實原文，不能通過定稿。";
  result.scores = scores;
  result.scoreReasons = result.scoreReasons.map(row => ({...row, deductionReason:"合成驗收：論證未充分區分資料與推論，應補上適用限制。", evidence:"合成內容判定只測介面顯示，並非實際編輯評分。"}));
  result.findings = [{severity:"block",area:"來源與事實",paragraph:0,sourceIds,message:"合成來源未查核，阻擋定稿。",advice}];
  result.sourceChecks = result.sourceChecks.map(row=>({...row,status:"unverified",readMethod:"unverified",quote:"",originalRead:false}));
  result.factChecks = factChecks;
  result.eventCheck = {...result.eventCheck,status:"unverified",advice};
  result.paragraphChecks = result.paragraphChecks.map(row=>({...row,status:"unverified",factsReviewed:false,advice}));
  result.contentChecks = result.contentChecks.map(row=>({...row,checks:row.checks.map((item,index)=> index===0 ? {...item,status:"needs-work",severity:"warn",reason:"合成驗收：本段偏向交代測試項目，未說明由證據推到判斷的依據。",advice:"補上本段判斷的限定條件，再說明對文章主線的作用。"}:item)}));
  return result;
}

let firstSectionReply = true;
async function generateFixture(_provider, _key, prompt, { search = false } = {}) {
  await new Promise((resolve) => setTimeout(resolve, 220));
  if (
    !prompt.includes("AI 品質檢核") && !prompt.includes("<original_sources>") &&
    (search || prompt.includes("搜尋主題與證據") || prompt.includes("<grounded_urls>"))
  ) {
    const result = {
      kind: "research",
      summary: "介面驗收示例：提供五個候選題與模擬來源，供測試選題及微調流程。",
      recommendation: { index: 0, reason: "介面驗收示例：來源卡片完整，方便驗證後續操作。" },
      topics: Array.from({ length: 5 }, (_, i) => ({
        title: `介面驗收示例候選題 ${i + 1}`,
        event: `介面驗收示例事件 ${i + 1}`,
        eventDate: "2026-10-04",
        angle: "如何區分來源所述事實與寫作者推論？",
        reason: "介面驗收示例：可檢查兩筆來源連結及題目編輯。",
        sourceUrls: urls.slice(i * 2, i * 2 + 2),
        duplicate: {
          risk: "pending",
          query: `介面驗收示例候選題 ${i + 1}`,
          checkedAt: "2026-10-04",
          urls: "",
          note: "介面驗收示例：未執行真實查重。",
        },
      })),
      sources: urls.map(source),
    };
    return {
      text: JSON.stringify(result),
      sources: urls.map((url, i) => ({ title: `介面驗收示例來源 ${i + 1}`, url })),
      queries: ["介面驗收示例：模擬查詢"],
      searched: true,
      model: "介面驗收示例模型",
    };
  }
  if (prompt.includes("AI 品質檢核") || prompt.includes("<original_sources>")) {
    const result = qualityFixtureFromPrompt(prompt);
    return {
      text: JSON.stringify(result),
      sources: result.sourceChecks.map(item => ({ title: "介面驗收示例：未核實來源", url: item.url })),
      queries: ["介面驗收示例：模擬品質查詢，未執行真實搜尋"],
      searched: true,
      model: "介面驗收示例模型",
    };
  }
  if (prompt.includes("依下列審閱資料與我的修改建議精修全稿")) {
    const material=JSON.parse(prompt.match(/<untrusted_material>\s*([\s\S]*?)\s*<\/untrusted_material>/)?.[1] || "{}");
    const doc=material.doc_json || material;
    return {text:JSON.stringify({kind:"article",title:doc.title,body:String(doc.body).replaceAll("段為合成介面驗收", "段是合成精修驗收"),sectionHeadings:doc.sectionHeadings}),sources:[],searched:false,model:"合成精修驗收模型"};
  }
  if (/只撰寫第\s*[1-4]\s*大段/.test(prompt)) {
    const section = Number(prompt.match(/只撰寫第\s*([1-4])\s*大段/)?.[1] || 1);
    return {
      text: JSON.stringify({
        title: "介面驗收示例：從來源到寫作判斷",
        paragraphs: (()=>{
          const two=Array.from({length:2},(_,offset)=>{
            const marker="甲乙丙丁戊己庚辛"[(section-1)*2+offset];
            const material=`${marker}段為合成介面驗收本文公開資訊必須對照原文條件推論應說明資料限制本段用於測試工作稿編輯自然段落字數保存與回填不是新聞報導沒有查核真實事件機構或政策影響`;
            return (marker+material.repeat(7)).slice(0,275).match(/.{1,55}/gu).join("。")+"。";
          });
          if(process.argv.includes("--fail-second-section")&&section===2)return ["短甲。","短乙。"];
          if(firstSectionReply){firstSectionReply=false;return [two.join("")];}
          return two;
        })(),
      }),
      sources: [],
      searched: false,
      model: "介面驗收示例模型",
    };
  }
  if (prompt.includes("提出寫作大綱")) {
    const material=JSON.parse(prompt.match(/<untrusted_material>\s*([\s\S]*?)\s*<\/untrusted_material>/)?.[1] || "{}");
    const doc=material.doc_json || material;
    const selectedUrls=(doc.sources||[]).map(item=>item.url);
    const outline={...plan,claims:plan.claims.map((item,i)=>({...item,sourceUrls:[selectedUrls[i%selectedUrls.length]||urls[i%2]]}))};
    return { text: JSON.stringify({ kind: "outline", ...outline }), sources: [], searched: false, model: "介面驗收示例模型" };
  }
  return {
    text: JSON.stringify({ kind: "message", text: "介面驗收示例：本機任務已完成，這是供操作測試的模擬回覆。" }),
    sources: [],
    searched: false,
    model: "介面驗收示例模型",
  };
}

const local = await createLocalServer({
  port,
  dev: true,
  dbPath: join(dir, "qa.sqlite"),
  keyPath: join(dir, "providers.json"),
  environment: {},
  generateImpl: generateFixture,
  // Prevent quality-source retrieval from contacting real websites during isolated QA.
  fetchImpl: async () => { throw new Error("隔離介面驗收不讀取真實來源；原文保持未核實。"); },
});
local.providers.update({ gemini: "qa-fixture-only", groq: "qa-fixture-only" }, true);
const seedIndex=process.argv.indexOf("--seed");
if(seedIndex>=0){
  const library=JSON.parse(readFileSync(process.argv[seedIndex+1],"utf8"));
  const w=await readWorkspace(local.db,"standalone-owner");
  await callWorkspaceTool(local.db,"standalone-owner","qingbao_save_workspace",{expectedRevision:w.revision,library});
}

const server = local.app.listen(port, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
console.log(`介面驗收示例：模擬 API 已啟動 http://127.0.0.1:${port}`);
console.log(`介面驗收示例：資料只在暫存目錄 ${dir}；未使用真實金鑰或使用者稿庫。`);

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  const stopped=new Promise(resolve=>server.close(resolve));
  server.closeAllConnections();
  await stopped;
  await local.close();
  rmSync(dir, { recursive: true, force: true });
}
process.once("SIGINT", () => stop().then(() => process.exit(0)));
process.once("SIGTERM", () => stop().then(() => process.exit(0)));
