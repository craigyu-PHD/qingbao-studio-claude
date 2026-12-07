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

test("來源由本機依實際搜尋結果回填；未觀察到的網址不列入", () => {
  const observed = [{ url: "https://a.test/1", title: "甲", publisher: "a.test", date: "2026-12-01" }, { url: "https://b.test/2", title: "乙", publisher: "b.test", date: "" }];
  const raw = JSON.stringify({ kind: "research", summary: "", topics: [{ title: "t", sourceUrls: ["https://a.test/1", "https://b.test/2", "https://x.invalid/"] }], sources: [] });
  const filled = JSON.parse(fillResearchSources(raw, observed));
  assert.deepEqual(filled.sources.map(s => s.url), ["https://a.test/1", "https://b.test/2"]);
  assert.equal(filled.sources[0].title, "甲");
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
