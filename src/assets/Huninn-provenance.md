# jf open 粉圓字型來源

- 字型：justfont **jf open 粉圓 2.1**（jf open-huninn，Regular）。字型內部 family name 為 `jf open 粉圓 2.1`／`jf-openhuninn-2.1`。
- 官方專案：https://github.com/justfont/open-huninn-font
- 原始檔：https://github.com/justfont/open-huninn-font/releases/download/v2.1/jf-openhuninn-2.1.ttf
- 授權：SIL Open Font License 1.1；完整授權及著作權聲明見同目錄 [`Huninn-OFL.txt`](./Huninn-OFL.txt)，取自官方 v2.1 標籤的 [`LICENSE`](https://github.com/justfont/open-huninn-font/blob/v2.1/LICENSE)。授權聲明列有保留字型名稱，改作與重新命名時須遵守原文條款。
- 取得及轉檔日期：2026-10-03。原始 TTF 為 4,911,464 bytes，SHA-256：`9d5bf4932d31fe94c18cd8cfddc98bc1b14ce10f4e354c682179db290a99c825`。
- 網站資產：[`jf-openhuninn-2.1.woff`](./jf-openhuninn-2.1.woff)，2,941,144 bytes（約 2.94 MB），SHA-256：`17a1d1ec36baa919306ec5841e7bad79bd0410662377df311082b329b13dd4f9`。2026-10-06 以既有 fontTools 4.55.3 及 `recalcTimestamp=False` 將官方完整 TTF 重新轉為 WOFF；逐 table 比對後，全部原始字型資料（含 head 時間戳）保持一致，只改 WOFF 壓縮封裝。符合 [OFL FAQ 2.2.1](https://openfontlicense.org/ofl-faq/) 保留原名的轉檔條件；環境沒有 WOFF2 所需的 Brotli，未另安裝套件。
- 字元覆蓋：完整字型，**未依網站現有文字裁切**。fontTools 讀得 Unicode cmap 11,988 個碼位、12,260 個 glyph。轉檔前後 cmap 完全相同；已核對「青報寫作室」、繁體中文與臺灣常用標點、注音、臺語／客語字元及英數樣本皆可用。未涵蓋的罕用字仍需由瀏覽器後備字型顯示。

本檔僅記錄字型資產來源與檢查結果；頁面字型設定另行處理。


## ChatGPT 網頁載入來源（V4.2）

正式主機的 font-src 禁止 data URL。使用已允許的 jsDelivr URL：https://cdn.jsdelivr.net/gh/justfont/open-huninn-font@v2.1/font/jf-openhuninn-2.1.ttf 。2026-10-03 已下載查核 HTTP 200、4,911,464 bytes、SHA-256 與上列官方 TTF 完全一致。固定 v2.1，保留 OFL；不擴大 CSP，不傳稿件或使用者資料。內嵌 WOFF 保留作支援 data 字型環境的備援。
