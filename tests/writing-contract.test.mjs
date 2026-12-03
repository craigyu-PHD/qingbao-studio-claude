import test from 'node:test';
import assert from 'node:assert/strict';
import {countDraftCharacters,inspectDraftLength,inspectSectionHeadings,normalizeDraftSection} from '../src/lib/writing-contract.mjs';
const headings=['中共調整政策 檢查操作條件','官方部署工具 中方核對結果','政策成本攀升 中共資源受限','中方治理承壓 回饋機制待查'];
test('小標6+6、7+7、8+8均可用，兩岸禁詞與机械同句型會阻擋',()=>{
 assert.equal(inspectSectionHeadings(headings,'兩岸論壇').passed,true);
 const seven=['中共再配置資源','核對制度與條件'];
 const eight=['中共重新配置資源','核對實際執行條件'];
 assert.equal(inspectSectionHeadings([seven.join(' '),eight.join(' '),...headings.slice(2)],'兩岸論壇').passed,true);
 assert.equal(inspectSectionHeadings(['中共調整政策 臺灣觀察結果',...headings.slice(1)],'兩岸論壇').passed,false);
 assert.equal(inspectSectionHeadings(Array(4).fill('中共調整政策 難掩操作條件'),'兩岸論壇').passed,false);
 assert.equal(inspectSectionHeadings(['背景','操作','矛盾','結論'],'國際瞭望').passed,false);
});
test('字數只計字母數字中文字，正文范围边界會驗證',()=>{
 assert.equal(countDraftCharacters('正文，ABC 123。'),8);
 assert.equal(inspectDraftLength({minWords:2100,maxWords:2300},'文'.repeat(2100)).passed,true);
 assert.equal(inspectDraftLength({minWords:2100,maxWords:2300},'文'.repeat(2099)).passed,false);
 assert.equal(inspectDraftLength({minWords:2100,maxWords:2300},'文'.repeat(2301)).passed,false);
});
test('保持恰兩自然段，不把三段或没有边界的文本任意拆分',()=>{
 assert.deepEqual(normalizeDraftSection({paragraphs:'第一段。\n第二段。'}).paragraphs,['第一段。','第二段。']);
 assert.deepEqual(normalizeDraftSection({paragraphs:'**第一段。**\n\n**第二段。**'}).paragraphs,['第一段。','第二段。']);
 assert.deepEqual(normalizeDraftSection({paragraphs:[[['first soft\nwrap','第二段。']]]}).paragraphs,['first soft wrap','第二段。']);
 assert.throws(()=>normalizeDraftSection({paragraphs:['第一段。\n額外一段。','第二段。']}),/收到 3 段/);
 assert.throws(()=>normalizeDraftSection({paragraphs:'唯一的一段，不任意切半。'}),/收到 1 段/);
});
