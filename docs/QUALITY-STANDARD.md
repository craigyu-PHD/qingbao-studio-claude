# 青報文章品質檢核第3版

第3版保留八項100分與原文、原子命題、事件、逐段事實查核，加入內容分析及可定位分數理由。分數評文章編輯品質；通過仍須作者確認。

## 配分與判定證據

事實與來源20、論證18、事件方向與日期15、句法12、用詞10、文體與格式10、作者風格10、資訊效率5。每項恰有一筆 `scoreReasons`：`key`、`paragraphs`、`sourceIds`、`evidence`、`awardedReason`、`deductionReason`、`quotes:[{paragraph,text}]`。得分理由需說明具體優點；未滿分須有扣分理由。引句須逐字定位到所列段落，標題或小標用段落0。格式及本文文字判斷可空來源編號。

## 逐段內容檢核

每段一筆 `contentChecks:{paragraph,function,sourceIds,checks}`，恰好九個面向：分析深度、因果與限定、段落功能、主線與銜接、證據到判斷、具體機制、重複與推進、評論而非摘要、作者指紋。每項 `checks:{key,status,severity,quote,reason,advice}` 都須引用該段原句，給具體理由；不足或未確認時給可執行建議。好的部分簡短說明，面板預設收合。

`satisfactory` 表示該項符合；`needs-work` 的重大問題採 `block`，輕微問題可 `warn`；`unverified` 一律阻擋。只有立場沒有證據、因果過推、新聞摘要、三段完全同構、無提示概念或主體／時間／層級漂移、結論只重述、虛造作者立場應阻擋。背景段不強求因果與機制，應說明功能邊界。必要術語不能為去重而更名，真實與精確優先。

應結合作者v4.0深層指紋：材料先於強判斷、二次加工、區分串聯壓縮、具體動詞、核心概念一致與受控非對稱。模型提出語義判斷；本機只驗位置、覆蓋、證據結構與明確規則，不能宣稱語義已由程式證明。

## 本機規則與相容性

`writing-contract.mjs` 的獨立 helper 計算正文文字及數字，不計空白、標點；目標沿本篇 `minWords/maxWords`。1482字對2100–2300字會直接阻擋，即使模型給100分。四個小標每標6＋6、7＋7或8＋8，兩岸論壇小標含中／中共、不含臺灣／台灣／我國／國軍；不允許四標使用完全相同的顯性模板。對仗語義與內容準確性另由模型及作者審查。

舊第2版與缺版本紀錄可讀取，新增欄位以空值保留相容，但須重新第3版檢核；不能以舊分數通過投稿。正文簽章過時也須重檢。原文引句、來源定位與實際取得時間／hash核對保持原有應用程式流程，不接受模型自稱已讀取。

## 面板與精修介面

`QualityReviewPanel` props：`doc/result/quality/report/disabled/onReview/onRevise(feedback)`。`onReview` 觸發檢核；`onRevise` 接收 `buildQualityRefinementPrompt` 合併的全文精修指令，包括逐段不佳項、扣分理由、AI findings、未支持的事實及事件、來源與大綱問題、本機 blockers、作者文字、字數與小標規則。無AI報告時可依作者文字精修，需明示尚未檢核。過時報告只供修稿參考。

面板保留 `FactCheckReport` 在原文查核摺疊區；顯示每項分數理由、逐段不足與建議，下方「我的修改建議」「依建議精修」明確作用於全稿。主class：`quality-review-panel/header/status/local/warning/run/facts/findings/extra`、`score-reasons/reason/reason-deduction`、`content-review/paragraph/function/issue/advice/good`、`quality-refinement/run`。

驗證使用合成資料，不是真實檢索、新聞查核或作者評分。新增測試涵蓋舊版相容、內容覆蓋與原句定位、理由及建議缺失、逐段重大／輕微問題、配分證據、本機字數小標、精修資料合併與無報告情境。
