## 驗收：label-preview-prototype-styles

結論：通過

驗收對象：`20b118fe`（PR #1173，issue #1162），2026-12-22。改前的基準是 `origin/main` `be583013`。沒有缺陷，也沒有待維護者確認的差異：驗收時列為待確認的三筆，同日改列已核可例外 E7、E8、E9，量測值不變。

### 缺陷

無。

### 怎麼驗的

- **E2E**：讀過 15 則新案例的斷言後，在本機跑兩支 spec，56 passed、離開碼 0（指令在 §DoD）。
- **比對腳本**：`scripts/compare-prototype-impl.mjs`，離開碼 0。同一份對照檔對改前的前端是離開碼 1、95 筆差異，所以它真的量得出這次改的東西。
- **另外量的**（下文「實測」）：一次性的 Playwright 腳本，像素比 2，走真實登入，沒有提交。改前與改後兩份前端接同一個後端。單一標籤、序列標註、實體辨識、關係識別 × 兩頁 × 1470／390 × 淺／深，共 344 項檢查，0 項不符；整合預覽在同樣 8 種組合各量一次。
- 環境：macOS、Node 22.23.3（`package.json` 要求 26 以上，CI 才是要求的版本）。

### Scenario 結果

這些 Scenario 都沒有對應的規格頁驗收標準，所以不列那一欄。

**task-label-config**

| Scenario                         | 證據                                                                                                                                                                                 | 結果 |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 一般作答 chip 是小圓角矩形       | E2E 兩頁；實測 8px、700、4px 10px、2px 實線、透明底、33.59px。整合預覽按下後填滿類型色，寬高不變（E2E 比對 `boundingBox`）                                                           | 通過 |
| 較大 chip 與「無法判定」chip     | E2E 兩頁；實測較大 chip 45.2px、圓點 14px、選中的點 6px；「無法判定」39.4px、虛線、勾是 10px 的 Lucide `Check`，已勾的底與字是兩個 token 的值                                        | 通過 |
| 已標記清單的列、徽章與位置       | E2E 兩頁；實測列高 35px、無框、徽章 23.59px，位置是等寬字，兩列的位置欄左緣與寬度相同                                                                                                | 通過 |
| 清單的「刪除」鈕是透明底紅框     | E2E 兩頁；比對腳本與實測都在像素比 2 量到 1.5px；27px 高；hover 底色 `rgb(254 242 242)`／`rgb(42 20 20)`，移開後回到透明                                                             | 通過 |
| 三元組的「刪除」鈕與清單的相同   | E2E 兩頁；實測兩顆的 17 個屬性與寬高相同，與「類型」鈕的垂直中心差 0px，離列右緣 9px（8px 內距加 1px 框）                                                                            | 通過 |
| 四種預覽的原文塊都是淺灰底       | E2E 兩頁四種預覽；實測淺色與深色、兩種寬度都是 `--color-slate-50`、10px 12px、8px、無框                                                                                              | 通過 |
| 整合預覽有白底內框，其他預覽沒有 | E2E 兩頁；勾「實體辨識：無法判定」後框的 `opacity` 是 1、內容是 0.5；其他四種預覽沒有框                                                                                              | 通過 |
| 新增任務與任務詳情的樣式相同     | E2E 序列標註 5 個元素逐屬性相等；實測整合預覽 13 個元素在四種寬度與主題下，只差隨欄寬與原文長度變的寬高。一筆 hover 讀數落在漸變途中，等漸變結束重量後相同                           | 通過 |
| 深色主題沿用同一組樣式           | E2E 序列標註（任務詳情）；其餘由實測涵蓋。對比（淺／深）：刪除鈕靜態 6.18／5.91、hover 5.91／6.28、位置 5.17／6.44                                                                   | 通過 |
| 窄螢幕不破版                     | E2E（任務詳情）；實測新增任務頁上傳 145 字的資料、標六筆、第一筆 140 字：列高 35px、文字單行刪節、四個部分同列且在列內、清單可視 160px、內容 230px、最後一列捲得到、頁面沒有橫向捲動 | 通過 |
| 樣式修正不改行為                 | E2E 三則；改前改後逐步比對見 §沒有動到別的地方。減少動態時 chip 與「刪除」鈕的 `transition-property` 是 `none`                                                                       | 通過 |
| 已核可的例外                     | 比對腳本離開碼 0；25 筆 `EXCEPTION` 逐筆對過 ui-design 的目標欄；腳本量不到的長文字、清單高度與焦點外框（E7、E8、E9）是實測，都與條文相同，見 §畫面對照                              | 通過 |

**component-gallery**（兩條 MODIFIED；只有 Button 的部分是新的，其餘條文確認沒有被弄壞）

測試都在 `frontend/src/components/ui/` 與 `frontend/src/pages/dev-gallery/`，本機與預覽資料夾一起跑：55 檔、700 個測試通過。

| Scenario                                | 證據                                                                                                                        | 結果 |
| :-------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :--- |
| Button 不宣告 link variant              | `button.test.tsx` 以 `toEqual` 比對十二個 variant、五個尺寸與順序                                                           | 通過 |
| error-outline 與 2xs 的呈現             | 兩個值同時用在「刪除」鈕上實測（見上表）；展示頁上 `error-outline` 淺／深的靜態與 hover、`2xs` 的 27px、4px、2px 6px 都相符 | 通過 |
| error-soft 的三個色值                   | `button.test.tsx`；四頁的 `error-soft` 改前改後計算後樣式相同                                                               | 通過 |
| Badge 與 Alert 的 variant 集合          | `badge.test.tsx`、`alert.test.tsx`                                                                                          | 通過 |
| Skeleton 的動畫集合與預設               | `skeleton.test.tsx`                                                                                                         | 通過 |
| 減少動態效果時光帶不播放                | `skeleton.test.tsx`（驗樣式表的規則；本次沒動）                                                                             | 通過 |
| Toast 的 variant 集合與存續時間         | `toast.test.tsx`                                                                                                            | 通過 |
| official 徽章只用對照層的語意名稱       | `badge.test.tsx`                                                                                                            | 通過 |
| Chip 的選擇方式集合                     | `chip.test.tsx`                                                                                                             | 通過 |
| 每個宣告的 variant 都在頁面上           | `completeness.test.tsx`；瀏覽器裡 Button 標頭是「variant × 12 · size × 5 · 狀態 × 2」，`error-outline` 與 `2xs` 各一次      | 通過 |
| 新原語各有一個區塊                      | `completeness.test.tsx`（二十七個、順序、對話框）、`overlay-sections.test.tsx`（浮層、提示）                                | 通過 |
| Metric 區塊展示標籤在上數值在下         | `completeness.test.tsx`                                                                                                     | 通過 |
| 元件展示頁的完整性測試擋下漏寫的variant | `completeness.test.tsx`「fails and names the value…」                                                                       | 通過 |
| 新增原語卻沒放進展示頁時測試失敗        | `completeness.test.tsx`「fails and names the file…」                                                                        | 通過 |
| 原語的測試檔不算原語                    | `completeness.test.tsx`                                                                                                     | 通過 |
| 展示頁不顯示測試示意                    | 二十七個區塊的名稱逐一比對，沒有這一個                                                                                      | 通過 |
| Content Tabs 區塊展示連結型與按鈕型     | `completeness.test.tsx`                                                                                                     | 通過 |
| Empty 區塊有表格儲存格樣本              | `dev-gallery-page.test.tsx`                                                                                                 | 通過 |
| Chip 與 Progress 區塊                   | `dev-gallery-page.test.tsx`                                                                                                 | 通過 |
| Breadcrumb 區塊                         | `breadcrumb.test.tsx`；瀏覽器裡這一區塊改前改後相同                                                                         | 通過 |
| Content Tabs 區塊展示方向鍵巡覽         | `completeness.test.tsx`                                                                                                     | 通過 |

spec 沒有描述但實作出現的額外行為：沒有發現。

### 規格頁驗收標準覆蓋

不適用：`docs/specs/` 的 03-02、03-03 沒有這些樣式的條文，本單不交付任何規格頁的驗收標準列；`clarification.md`「移出本次的驗收標準」是「無」，`scenario-ledger.json` 沒有指向 #1162 的項目，也沒有從別張單接手的 Scenario。

### Decision Table

授權沒有改（`backend/` 沒有 diff），所以只取看得到這兩頁的身分：系統管理員，同時是任務的專案負責人。

| 動作                           | 資料狀態             | 預期                               | 驗證                  | 結果 |
| :----------------------------- | :------------------- | :--------------------------------- | :-------------------- | :--- |
| 開預覽                         | 沒有標記、沒有三元組 | 不畫清單與標題；顯示尚無三元組     | E2E、前後比對         | 通過 |
| 圈選後按類型                   | 沒有標記             | 多一列                             | E2E、前後比對         | 通過 |
| 圈選與既有標記重疊（序列標註） | 已有一筆             | 拒絕，顯示重疊的那一筆，不多一列   | 前後比對              | 通過 |
| 刪第一筆                       | 兩筆以上             | 只少那一筆                         | E2E、前後比對         | 通過 |
| 建立、選類型的選單、刪除三元組 | 一個實體             | 多一列；選單內容不變；刪掉後回到空 | E2E（建立）、前後比對 | 通過 |
| 勾、取消兩種「無法判定」       | 整合預覽有標記       | 各自清空並停用自己的範圍           | E2E（實體）、前後比對 | 通過 |
| 長文字、六筆                   | 390px                | 單行刪節、清單內捲                 | E2E、實測             | 通過 |
| 同時選單一標籤                 | 整合預覽             | 單一標籤的預覽在框外               | 實測                  | 通過 |

### 沒有動到別的地方

改前改後的前端接同一個後端與資料，比對 `main` 裡每個元素的全部計算後樣式與文字，1470／390 × 淺／深：

| 頁面                       | `error-soft` 顆數 | 差異                                                                                    |
| :------------------------- | :---------------- | :-------------------------------------------------------------------------------------- |
| 任務列表                   | 16                | 0                                                                                       |
| 任務詳情的成員管理         | 1                 | 0                                                                                       |
| 使用者管理                 | 1                 | 0                                                                                       |
| 元件展示頁（扣掉兩個新項） | 1                 | 只有 Button 的計數文字；390px 時多兩顆鈕使區塊高 60px，其上層與一個定位元素的座標跟著變 |

`error-soft` 的 hover 在四頁也相同。

預覽的行為：整合預覽與實體辨識依序做標記、刪除、建立與刪除三元組、勾與取消「無法判定」，每一步比對標籤、屬性（`aria-*`、`data-testid`、`type`、`inert`）與文字，扣掉 `class`、`style`、`data-variant`、`data-size`。唯一的差異是已勾的方框裡由方塊換成勾，整個方框仍是 `aria-hidden`。序列標註的重疊提示逐字相同。過程沒有送出任何寫入請求。

### 畫面對照

| 區塊                                 | 來源           | 視窗寬度  | 畫面狀態                             | 預期（ui-design）                                            | 實際                                                                                                                              | 證據                                                                                                                                                                | 結果                  |
| :----------------------------------- | :------------- | :-------- | :----------------------------------- | :----------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------- |
| 整合預覽白底框、原文塊               | L10            | 1470      | 一筆標記                             | 白底細框包住標題到「無法判定」；框內寬 408px；其他類型在框外 | 相同；框 442px、內寬 408px                                                                                                        | 腳本、實測、E2E                                                                                                                                                     | 相符                  |
| 同上                                 | L10            | 390       | 一筆標記                             | 內距仍 16px；無橫向捲動；原文折行；清單列一行                | 相同；框 274px、內寬 240px、列高 35px                                                                                             | 腳本、實測                                                                                                                                                          | 相符                  |
| 序列標註、實體辨識、關係識別的原文塊 | L6、T007、T008 | 1470、390 | 已載入                               | 淺灰底、10px 12px、沒有白底框                                | 相同                                                                                                                              | 腳本（1470）、實測                                                                                                                                                  | 相符                  |
| 作答 chip                            | L10、L6        | 1470      | 沒選、已選                           | 圓角矩形；選了填滿；尺寸不變；行高 21.6px、間隔 4px、33.59px | 相同                                                                                                                              | 腳本、實測、E2E                                                                                                                                                     | 已核可例外 E1         |
| 較大 chip                            | L1             | 1470      | 沒選、已選、再按一次                 | 圓點 14px、實心點 6px、可取消；行高 25.2px、45.2px           | 相同                                                                                                                              | 腳本、實測                                                                                                                                                          | 已核可例外 E3         |
| 無法判定 chip                        | L10、L1        | 1470      | 沒勾、已勾                           | 虛線、方框 14px、已勾是勾；行高 23.4px、39.4px               | 相同                                                                                                                              | 腳本、實測、E2E                                                                                                                                                     | 已核可例外 E3、E4     |
| 已標記清單的列                       | L10            | 1470、390 | 一筆標記                             | 徽章、文字、位置、刪除鈕；後兩者靠右；35px                   | 相同；徽章 23.59px                                                                                                                | 腳本、實測、E2E                                                                                                                                                     | 已核可例外 E2、E3、E6 |
| 清單與三元組的刪除鈕                 | L10、L6        | 1470、390 | 靜態、hover                          | 透明底、1.5px 紅框；27px × 39.5px；hover 淡紅底              | 相同；39.51px                                                                                                                     | 腳本、實測、E2E                                                                                                                                                     | 已核可例外 E3、E5     |
| 三元組列                             | L10            | 1470、390 | 一筆三元組                           | 刪除鈕在最右，與「類型」鈕垂直置中                           | 中心差 0px；390px 時兩顆一起換到第二行                                                                                            | 實測、E2E                                                                                                                                                           | 相符                  |
| chip 列                              | L10、L6        | 390       | 已載入                               | 換行、單顆不斷開、無橫向捲動                                 | 相同                                                                                                                              | 實測、E2E                                                                                                                                                           | 相符                  |
| 停用的樣子（展示頁）                 | 原型沒有       | 1470      | `disabled`、`aria-disabled` 加 hover | 沿用共用停用樣式                                             | 淺／深都與展示頁的停用樣本同色；`aria-disabled` 時 hover 不變色。`error-outline` 沒有現成的停用樣本，是在瀏覽器裡把屬性加上去量的 | 實測                                                                                                                                                                | 相符                  |
| 清單的長文字                         | L10            | 390       | 六筆、140 字                         | 單行刪節                                                     | 相同                                                                                                                              | 390px、140 字：一列高，原型 693px、實作 35px                                                                                                                        | 實測、E2E             | 已核可例外 E7 |
| 整合預覽的清單高度                   | L10            | 1470      | 有標記                               | 最高 160px                                                   | 相同                                                                                                                              | 原型 200px、實作 160px；序列標註實測 160px，整合預覽用同一個元件                                                                                                    | 實測                  | 已核可例外 E8 |
| chip 與刪除鈕的焦點                  | L10            | 1470、390 | 鍵盤聚焦                             | chip 2px 外框、刪除鈕 3px 圈                                 | 相同                                                                                                                              | 原型 1px `auto` `rgb(0 95 204)`，淺／深相同；實作 chip 2px 實線、外距 2px，淺 `rgb(99 102 241)`、深 `rgb(129 140 248)`，刪除鈕是同一個 `ring` 色、50% 透明的 3px 圈 | 實測                  | 已核可例外 E9 |

新增任務頁沒有與原型逐屬性比對：腳本填不了名稱與檔案。這一頁由 E2E 的目標值，以及「兩頁量到的值相同」間接對到原型。

變體：清單與三元組的刪除鈕，原型是 inline 樣式，實作是 `error-outline` 加 `2xs`，與 `design/system/components/button.md` 的對照一致。

**`EXCEPTION` 對目標欄**：25 筆裡，chip、清單列、徽章、清單文字、位置與刪除鈕的前端值都等於差異總表的目標；方框圓角 4px 也是。圓點與方框的字級（14px、13px）在總表沒有列，由 E3 的文字涵蓋，裡面沒有文字，看不出差別（見觀察 1）。九筆例外的依據都有效：E1 到 E8 是 `clarification.md` 的維護者裁定（Q2、Q3、Q5、Q7、Q8），E9 是 `design/system/design-gaps.md` G-05。E5、E7、E8、E9 腳本量不到，數值見上表與 Scenario 結果。

指令（像素比 2 由腳本自己設定）與完整輸出，離開碼 0：

```bash
COMPARE_EMAIL=<帳號> COMPARE_PASSWORD=<密碼> node scripts/compare-prototype-impl.mjs \
  openspec/changes/archive/2026-12-22-label-preview-prototype-styles/style-map.json --frontend http://localhost:5781
```

```text
compare-prototype-impl: openspec/changes/label-preview-prototype-styles/style-map.json, design/prototype -> http://localhost:5781
DATA 任務詳情 整合預覽 › 作答 chip [light] border-color: rgb(99 102 241) -> rgb(74 144 217)
DATA 任務詳情 整合預覽 › 作答 chip [light] color: rgb(99 102 241) -> rgb(74 144 217)
DATA 任務詳情 整合預覽 › 作答 chip [dark] border-color: rgb(129 140 248) -> rgb(74 144 217)
DATA 任務詳情 整合預覽 › 作答 chip [dark] color: rgb(129 140 248) -> rgb(74 144 217)
DATA 任務詳情 整合預覽 › 清單類型徽章 [light] background-color: rgb(99 102 241) -> rgb(231 76 60)
DATA 任務詳情 整合預覽 › 清單類型徽章 [dark] background-color: rgb(129 140 248) -> rgb(231 76 60)
DATA 任務詳情 整合預覽（類型已選） › 作答 chip（已選） [light] border-color: rgb(99 102 241) -> rgb(74 144 217)
DATA 任務詳情 整合預覽（類型已選） › 作答 chip（已選） [light] background-color: rgb(99 102 241) -> rgb(74 144 217)
DATA 任務詳情 整合預覽（類型已選） › 作答 chip（已選） [dark] border-color: rgb(129 140 248) -> rgb(74 144 217)
DATA 任務詳情 整合預覽（類型已選） › 作答 chip（已選） [dark] background-color: rgb(129 140 248) -> rgb(74 144 217)
DATA 任務詳情 單一標籤 › 較大 chip [light] border-color: rgb(99 102 241) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip [light] color: rgb(99 102 241) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip [dark] border-color: rgb(129 140 248) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip [dark] color: rgb(129 140 248) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip 圓點 [light] border-color: rgb(99 102 241) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip 圓點 [light] color: rgb(99 102 241) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip 圓點 [dark] border-color: rgb(129 140 248) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip 圓點 [dark] color: rgb(129 140 248) -> rgb(46 204 113)
DATA 任務詳情 單一標籤 › 較大 chip（已選） [light] border-color: rgb(16 185 129) -> rgb(243 156 18)
DATA 任務詳情 單一標籤 › 較大 chip（已選） [light] background-color: rgb(16 185 129) -> rgb(243 156 18)
DATA 任務詳情 單一標籤 › 較大 chip（已選） [dark] border-color: rgb(52 211 153) -> rgb(243 156 18)
DATA 任務詳情 單一標籤 › 較大 chip（已選） [dark] background-color: rgb(52 211 153) -> rgb(243 156 18)
DATA 任務詳情 序列標註 › 作答 chip（序列標註） [light] border-color: rgb(236 72 153) -> rgb(231 76 60)
DATA 任務詳情 序列標註 › 作答 chip（序列標註） [light] color: rgb(236 72 153) -> rgb(231 76 60)
DATA 任務詳情 序列標註 › 作答 chip（序列標註） [dark] border-color: rgb(244 114 182) -> rgb(231 76 60)
DATA 任務詳情 序列標註 › 作答 chip（序列標註） [dark] color: rgb(244 114 182) -> rgb(231 76 60)
EXCEPTION E1 任務詳情 整合預覽 › 作答 chip [light, dark] border-radius: 6px -> 8px
EXCEPTION E3 任務詳情 整合預覽 › 無法判定 chip [light, dark] font-size: 12.8px -> 13px
EXCEPTION E4 任務詳情 整合預覽 › 無法判定方框 [light, dark] border-radius: 3px -> 4px
EXCEPTION E3 任務詳情 整合預覽 › 無法判定方框 [light, dark] font-size: 10px -> 13px
EXCEPTION E2 任務詳情 整合預覽 › 清單列 [light, dark] border-radius: 6px -> 8px
EXCEPTION E3 任務詳情 整合預覽 › 清單列 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E3 任務詳情 整合預覽 › 清單類型徽章 [light, dark] font-size: 11.2px -> 12px
EXCEPTION E3 任務詳情 整合預覽 › 清單文字 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E6 任務詳情 整合預覽 › 清單位置 [light] color: no difference
EXCEPTION E6 任務詳情 整合預覽 › 清單位置 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E3 任務詳情 整合預覽 › 清單刪除鈕 [light, dark] font-size: 11.2px -> 12px
EXCEPTION E2 任務詳情 整合預覽（手機） › 清單列 [light, dark] border-radius: 6px -> 8px
EXCEPTION E3 任務詳情 整合預覽（手機） › 清單列 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E3 任務詳情 整合預覽（手機） › 清單刪除鈕 [light, dark] font-size: 11.2px -> 12px
EXCEPTION E1 任務詳情 整合預覽（類型已選） › 作答 chip（已選） [light, dark] border-radius: 6px -> 8px
EXCEPTION E3 任務詳情 單一標籤 › 較大 chip [light, dark] font-size: 13.6px -> 14px
EXCEPTION E3 任務詳情 單一標籤 › 較大 chip 圓點 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E3 任務詳情 單一標籤 › 較大 chip（已選） [light, dark] font-size: 13.6px -> 14px
EXCEPTION E3 任務詳情 單一標籤 › 較大 chip 圓點（已選） [light, dark] font-size: 13.6px -> 14px
EXCEPTION E3 任務詳情 單一標籤（無法判定已勾） › 無法判定 chip（已勾） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E4 任務詳情 單一標籤（無法判定已勾） › 無法判定方框（已勾） [light, dark] border-radius: 3px -> 4px
EXCEPTION E3 任務詳情 單一標籤（無法判定已勾） › 無法判定方框（已勾） [light, dark] font-size: 10px -> 13px
EXCEPTION E1 任務詳情 序列標註 › 作答 chip（序列標註） [light, dark] border-radius: 6px -> 8px
EXCEPTION E3 任務詳情 序列標註 › 清單刪除鈕（序列標註） [light, dark] font-size: 11.2px -> 12px
EXCEPTION E3 任務詳情 整合預覽（三元組） › 三元組刪除鈕 [light, dark] font-size: 11.2px -> 12px
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 27 element(s), 0 difference(s), 26 data colour(s), 25 exception(s), 0 error(s)
```

對改前的前端（`be583013`）跑同一條指令：離開碼 1，`TOTAL: 27 element(s), 95 difference(s), 26 data colour(s), 13 exception(s), 0 error(s)`。

### 待維護者確認

無。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                             | 結果 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 同一組元件用五種設定跑過：單一標籤、序列標註、實體辨識、關係識別、實體辨識加關係識別，另加「整合預覽加單一標籤」。改動裡沒有依任務類型寫的判斷                                       | 通過 |
| 6 測試集答案不外露 | 沒有以標記員身分重打端點：`backend/` 沒有 diff，畫面的文字與屬性改前改後相同，沒有新增內容，兩頁標記員都到不了。既有的 E2E「預覽不取 Output 欄位」「不是輸出的欄位不會成為預填」通過 | 通過 |

### DoD

| 項目                                    | 結果與證據                                                                                                                                                                                                                                         |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩支 E2E（本機）                        | 通過，56 passed：`E2E_BASE_URL=http://localhost:5783 E2E_API_URL=http://localhost:8783 pnpm --filter e2e exec playwright test --workers=3 --project=chromium task-management/task-new-step-two.spec.ts task-management/task-settings-edit.spec.ts` |
| 前端 lint、typecheck、全套測試、build   | 通過，以 PR #1173 的 CI `frontend` job 為準（head `20b118fe`）。本機只跑了 typecheck 與上述 55 個測試檔                                                                                                                                            |
| 整套 E2E                                | 通過，CI 的 `e2e (1)` 到 `(4)` 與 `e2e (matrix)`                                                                                                                                                                                                   |
| 後端測試、Alembic（SQLite、PostgreSQL） | 不適用：`git diff origin/main HEAD -- backend` 沒有輸出，CI 的後端 job 也因此略過                                                                                                                                                                  |
| `openapi.json` 與產生的 client          | 沒有差異：PR 的檔案清單沒有這兩者                                                                                                                                                                                                                  |
| 文件                                    | 通過：`pnpm check:specs`、`node scripts/check-citations.mjs --strict`（0 errors）；CI 的 `docs-site`、`specs` 通過                                                                                                                                 |
| `tasks.md` 第 7 組                      | 7.1 依上面的 CI 與 diff、7.2 依比對腳本、7.3 依 PR 本文（已寫 #1098 要沿用本單的樣式）打勾                                                                                                                                                         |

### 人工驗收步驟（留作紀錄）

1. **啟動**（在 repo 根目錄，不設 `DATABASE_URL`，用 SQLite）
   - 後端：`cd backend && export SQLITE_PATH=/tmp/acc1162.db CORS_ALLOWED_ORIGINS=http://localhost:5781 && uv run alembic upgrade head`，建帳號 `uv run python -m app.scripts.create_seeder --email acc@example.com --name Acc`（密碼會問兩次），再 `uv run uvicorn app.main:create_app --factory --host localhost --port 8781`
   - 前端：`cd frontend && VITE_API_BASE_URL=http://localhost:8781 pnpm exec vite --host localhost --port 5781`，網址 `http://localhost:5781`
   - 範例任務：`SAMPLE_TASKS_BASE_URL=http://localhost:5781 SAMPLE_TASKS_EMAIL=acc@example.com SAMPLE_TASKS_PASSWORD=<密碼> pnpm run sample-tasks`
   - 原型：`PROTOTYPE_PORT=4781 pnpm prototype`，開 `http://127.0.0.1:4781/pages/task-management/task-detail.html?task_id=T010&task_role=project_leader&tab=settings&section=labeling`，按「編輯」
2. **用什麼身分登入**：上面建的系統管理員 `acc@example.com`，密碼是自己設的；範例任務由它建立，所以它也是專案負責人。
3. **要點開哪幾個畫面**：任務列表 →「[範例] medical-ner-re」→ 設定 → 標記設定 → 編輯；同樣開「[範例] single-label」與「[範例] sequence-tagging」；再開「新增任務」走到第二步；最後開 `/dev/gallery`。
4. **每一步預期看到什麼**
   - medical-ner-re：預覽是淺灰面板裡的一個白底細框，原文塊是淺灰底。類型 chip 是小圓角矩形，不是膠囊。圈兩個字按類型後，清單列是淺灰底、沒有框線，位置是等寬字，「刪除」是透明底紅框；滑鼠移上去底變淡紅。
   - 對同一段文字依序按 E1/Arg1、Relation、E2/Arg2、新增：三元組的「刪除」和清單的一樣，與「類型」鈕上下置中。
   - 勾「實體辨識：無法判定」：方框裡是勾，框內內容變淡，白底框不變淡。
   - single-label、sequence-tagging：沒有白底框。
   - 切深色、把視窗縮到 390px：同樣的形狀，沒有橫向捲動。
   - `/dev/gallery`：Button 標頭是「variant × 12 · size × 5 · 狀態 × 2」。
5. **刻意要試的失敗路徑**：在 sequence-tagging 標一段，再圈與它重疊的範圍按另一個類型：顯示「新圈選範圍與既有標記重疊…」，清單不增加。標兩筆後刪第一筆：第二筆留著。
6. **收尾**：停掉三個服務，刪掉 `/tmp/acc1162.db` 與 `scripts/sample-tasks/out/`。

### 觀察

1. 「無法判定」方框的字級，原型自己是 10px，實作繼承 13px。E3 的說明寫「圓點與方框繼承 chip 的字級」，對原型的方框不準確，差異總表也沒有這一列。畫面上勾的大小兩邊都是 10px，看不出差別，不需要改。
2. 整合預覽與單獨的實體辨識，設定不允許重疊時，預覽仍收下重疊的標記；改前改後相同，規格也沒有寫預覽要拒絕，不在本次範圍。只有序列標註會拒絕，與規格相符。

### 待處理

無。
