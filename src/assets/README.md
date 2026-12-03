# 青報 V3 視覺資產

- qingbao-mark.png：2026-10-03 依本專案需求由 imagegen 生成的透明玻璃摺頁 Q 商標，藍紫主體與珊瑚橘尾頁。未使用外部品牌圖像。品牌資產子代理 /root/brand_asset，gpt-6-sol / medium，一次生成；無逐代理用量計量。
- studio-sans.woff：Google Fonts 官方 Noto Sans TC 可變字型的介面字集子集（OFL，見同目錄授權），100–900 字重；中文介面以此內嵌字體顯示，字集外的文章文字回退至使用者系統無襯線字型。來源 https://github.com/google/fonts/tree/main/ofl/notosanstc ，下載日期 2026-10-03。
- public/favicon.svg：簡化 Q 標記，由網站程式內嵌，無外部資源依賴。

所有正式圖片、字型及圖示均隨 UI 打包；不依賴外部字型 CDN。圖表依現有稿件資料繪製，不添加示例分數至正式資料。

## 設計依據
動畫作為狀態切換與互動回饋，提供停止鍵並遵循系統減少動態效果設定。參考 NN/g：
https://www.nngroup.com/articles/animation-purpose-ux/
https://www.nngroup.com/articles/animation-duration/
這些原則用於設計取捨，不等同本網站已完成正式使用者研究。
