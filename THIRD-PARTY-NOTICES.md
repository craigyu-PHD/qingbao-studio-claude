# 第三方資產與授權

## 字型

| 資產 | 來源 | 授權與紀錄 |
| --- | --- | --- |
| jf-openhuninn-2.1.woff | justfont jf open 粉圓 2.1 | [完整 SIL OFL 1.1 與著作權聲明](src/assets/Huninn-OFL.txt)、[來源與轉檔驗證](src/assets/Huninn-provenance.md) |
| studio-sans.woff | Google Fonts Noto Sans TC 介面字集子集 | [完整 SIL OFL 1.1 與著作權聲明](src/assets/NotoSansTC-LICENSE.txt)、[資產來源](src/assets/README.md) |

粉圓 WOFF 保留官方 TTF 的全部原始 font table；Noto 子集的內部主要名稱未使用授權聲明中的保留字名 Source。使用與再散布字型時，應保留各自授權及著作權聲明。

## 程式套件

依賴版本由 [package-lock.json](package-lock.json) 鎖定，套件經 npm ci 取得，各依賴沿用原套件所附授權。node_modules 不放入此儲存庫；本機安裝後可查閱各套件的 package.json 與 LICENSE 檔。

## 專案資產

商標與介面圖示的來源紀錄見 [資產說明](src/assets/README.md) 及 [品牌設計](docs/BRAND.md)。本次建立私人儲存庫保存專案，未為整個專案另行授予開源授權；第三方資產的授權仍各自適用。
