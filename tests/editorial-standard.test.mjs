import test from "node:test";
import assert from "node:assert/strict";
import { lintEditorial, EDITORIAL_SPEC } from "../src/lib/editorial-standard.mjs";
import { authorInstructions } from "../src/lib/collaboration.mjs";
import { CACHE_MARK, stripCacheMark } from "../server/claude.mjs";

test("本機 AI 痕跡掃描：罐頭語、冒號、翻譯腔為硬性問題，乾淨段落不誤判", () => {
  const issues = lintEditorial("值得注意的是，北京宣稱：演習屬於例行。各方正在進行評估的動作。");
  const labels = issues.map(i => i.label);
  assert.ok(labels.includes("罐頭導引詞"));
  assert.ok(labels.includes("冒號"));
  assert.ok(labels.includes("翻譯腔"));
  assert.deepEqual(lintEditorial("北京宣稱演習屬於例行；然而解放軍同日調動兩棲艦，顯示準備程度高於官方說法。"), []);
});

test("論事規格與審查門檻帶入作者指令；快取分界在非 Claude 供應商會移除", () => {
  const text = authorInstructions("strict");
  assert.ok(text.includes(EDITORIAL_SPEC));
  assert.match(text, /七道必過門檻/);
  assert.equal(stripCacheMark(`甲${CACHE_MARK}乙`), "甲\n\n乙");
});
