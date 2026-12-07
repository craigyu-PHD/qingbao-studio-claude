import test from "node:test";
import assert from "node:assert/strict";
import { tidyTopicTitle, inspectPlanningTitle, researchContractPrompt } from "../src/lib/collaboration.mjs";
import { fillResearchSources } from "../server/jobs.mjs";

test("候選題目去除冒號、問號與破折號，不改其他字", () => {
  assert.equal(tidyTopicTitle("中共整頓短劇：管控文藝 難掩維穩焦慮？"), "中共整頓短劇　管控文藝 難掩維穩焦慮");
  assert.equal(tidyTopicTitle("中共窮兵黷武——難掩內部虛空"), "中共窮兵黷武　難掩內部虛空");
});

test("兩國專欄的正式題目都不得含冒號", () => {
  assert.equal(inspectPlanningTitle("美日同盟：新調整", "國際瞭望").passed, false);
  assert.equal(inspectPlanningTitle("美日同盟的新調整", "國際瞭望").passed, true);
  assert.equal(inspectPlanningTitle("中共窮兵黷武　難掩內部虛空", "兩岸論壇").passed, true);
  assert.equal(inspectPlanningTitle("中共窮兵黷武：難掩內部虛空", "兩岸論壇").passed, false);
});

test("選題提示帶入專欄標題格式，且不要求模型重抄來源", () => {
  const prompt = researchContractPrompt(5, [], "兩岸論壇");
  assert.match(prompt, /6＋6或7＋7/);
  assert.match(prompt, /須含「中」或「中共」/);
  assert.match(prompt, /不要重抄標題或摘要/);
});

test("來源由本機依實際搜尋結果回填；模型自創網址原樣留給契約檢查拒絕", () => {
  const observed = [{ url: "https://a.test/1", title: "甲", publisher: "a.test", date: "2026-12-01" }, { url: "https://b.test/2", title: "乙", publisher: "b.test", date: "" }];
  const raw = JSON.stringify({ kind: "research", summary: "", topics: [{ title: "t", sourceUrls: ["https://a.test/1", "https://b.test/2", "https://x.invalid/"] }], sources: [] });
  const filled = JSON.parse(fillResearchSources(raw, observed));
  assert.deepEqual(filled.sources.map(s => s.url), ["https://a.test/1", "https://b.test/2", "https://x.invalid/"]);
  assert.equal(filled.sources[0].title, "甲");
  assert.equal(filled.sources[2].title, "");
  assert.equal(fillResearchSources("not json", observed), "not json");
});

test("論事規格採進階批判版：只剖析中共、結語停在診斷不呼籲", async () => {
  const { EDITORIAL_SPEC, REVIEW_GATES } = await import("../src/lib/editorial-standard.mjs");
  assert.match(EDITORIAL_SPEC, /完全不提臺灣、我國或國軍/);
  assert.match(EDITORIAL_SPEC, /不呼籲團結/);
  assert.doesNotMatch(EDITORIAL_SPEC, /國防意志|支持國防|強化危機意識/);
  assert.match(REVIEW_GATES, /停在診斷/);
});

test("不論哪條路徑存入的候選題目，存檔與顯示都不帶冒號", async () => {
  const { resultPatch, researchData } = await import("../src/lib/collaboration.mjs");
  const { researchFixture, freshFixture } = await import("./fixtures.mjs");
  const withColon = { ...researchFixture, topics: researchFixture.topics.map(t => ({ ...t, title: "中共整頓微短劇：暴露宣傳焦慮" })) };
  const d = freshFixture();
  const patch = resultPatch(d, withColon, "discuss", { searched: true });
  assert.doesNotMatch(patch.collaboration.researchResult, /整頓微短劇[：:]/);
  // 舊存檔仍有冒號時，顯示前也會清掉
  const old = { ...d, collaboration: { ...d.collaboration, researchResult: JSON.stringify(withColon) } };
  const shown = researchData(old);
  assert.equal(shown.topics[0].title, "中共整頓微短劇　暴露宣傳焦慮");
  assert.equal(tidyTopicTitle("中共軍改︰難掩虛空"), "中共軍改　難掩虛空");
});

test("摘要與推薦理由引用的舊題目跟著換成無冒號版本", async () => {
  const { tidyResearchTopics } = await import("../src/lib/collaboration.mjs");
  const r = tidyResearchTopics({ kind: "research", summary: "推薦第1題「中共整頓微短劇：暴露宣傳焦慮」", recommendation: { index: 0, reason: "「中共整頓微短劇：暴露宣傳焦慮」時效最佳" }, topics: [{ title: "中共整頓微短劇：暴露宣傳焦慮" }] });
  assert.equal(r.summary, "推薦第1題「中共整頓微短劇　暴露宣傳焦慮」");
  assert.doesNotMatch(r.recommendation.reason, /：/);
});

test("查重回覆只採用實際搜尋到的青年日報網址，模型自稱重複卻無網址降為待查", async () => {
  const { parseDuplicateCheck } = await import("../src/browser/claude-research.mjs");
  const blocks = [
    { type: "web_search_tool_result", content: [{ url: "https://www.ydn.com.tw/news/a" }, { url: "https://example.com/x" }] },
    { type: "text", text: '結果：[{"index":0,"risk":"high","urls":["https://www.ydn.com.tw/news/a","https://www.ydn.com.tw/news/invented"]},{"index":1,"risk":"medium","urls":["https://example.com/x"]},{"index":2,"risk":"low","urls":[]},{"index":9,"risk":"low"}]' },
  ];
  const r = parseDuplicateCheck(blocks, 5);
  assert.deepEqual(r.map(x => [x.index, x.risk, x.urls.length]), [[0, "high", 1], [1, "pending", 0], [2, "low", 0]]);
  assert.throws(() => parseDuplicateCheck([{ type: "text", text: "沒有 JSON" }], 5), /有效格式/);
});

test("「中」引號依作者規範保留；句中問號改成兩句分隔、句尾問號去掉", () => {
  assert.equal(tidyTopicTitle("「中」國夢碎難掩　經濟虛空危機"), "「中」國夢碎難掩　經濟虛空危機");
  assert.equal(inspectPlanningTitle("「中」國軍演頻繁　難掩戰力短板", "兩岸論壇").issues.some(i => i.code === "planning-title-rule"), false);
  assert.equal(tidyTopicTitle("中共整肅將領？削弱指揮體系"), "中共整肅將領　削弱指揮體系");
  assert.equal(tidyTopicTitle("中共還能撐多久？"), "中共還能撐多久");
  assert.equal(tidyTopicTitle("中共“窮兵黷武”　難掩虛空"), "中共窮兵黷武　難掩虛空");
});

test("「中國軍演」不會被誤判成提到國軍；真的寫國軍仍擋下", () => {
  assert.equal(inspectPlanningTitle("中國軍演頻繁　難掩戰力短板", "兩岸論壇").passed, true);
  assert.equal(inspectPlanningTitle("國軍嚴陣以待　中共再度施壓", "兩岸論壇").passed, false);
});
