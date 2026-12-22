# UI Design

本次只改樣式：作答 chip、已標記清單的列、清單與三元組的「刪除」鈕，以及四種預覽的原文塊與整合預覽的白底框，目標是原型現有的樣子。行為、文案、資料與權限都不動。範圍依維護者 2026-12-22 的裁定；下文的 Q1 到 Q8 都指 `clarification.md` 的編號。

## 頁面與路由

| 路由                           | 頁面                                                            | 對應的規格      | 需要的角色                              |
| :----------------------------- | :-------------------------------------------------------------- | :-------------- | :-------------------------------------- |
| `/task-management/task-new`    | `TaskNewPage` 第二步「標記預覽」                                | 03-02 §規格     | 不變（依規格 03-02 的建立任務權限）     |
| `/task-management/task-detail` | `TaskDetailPage` 設定分頁的「標記設定」，按「編輯」後的標記預覽 | 03-03 §標記設定 | 不變（依規格 03-03 的編輯任務設定權限） |

原型來源：

| 視圖                                                 | 開法（以 `design/` 為網站根目錄，`--radius-md` 要量得到 `8px`）                                    | 看得到的元素                                               |
| :--------------------------------------------------- | :------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| `task-management/task-detail#param-section-labeling` | `task-detail.html?task_id=T010&task_role=project_leader&tab=settings&section=labeling`，按「編輯」 | 一般 chip、無法判定 chip、清單列、刪除鈕、（建立後）三元組 |
| 同上，`task_id=T001`                                 | 同上                                                                                               | 較大 chip 與圓點、無法判定 chip                            |
| 同上，`task_id=T006`                                 | 同上                                                                                               | 序列標註的 chip 與已標記清單                               |
| `task-management/task-new#state-step2`               | 第一步上傳資料集、選輸出類型後按「下一步」；直接開 `#state-step2` 停在第一步，看不到預覽           | 與任務詳情同一個引擎畫的同一組元素                         |

## 常駐文件異動

本次無常駐文件異動

## 元件樹

預覽資料夾是 `frontend/src/features/task-management/task-new/label-config/preview/`，下面簡寫為 `preview/`。

```text
LabelPreviewPanel（兩頁共用，不改；外層淺灰面板也不改）
├─ EntityRelationPreview    設計系統無：沿用 preview/entity-relation-preview.tsx，根元素加白底框
├─ SpanText                 設計系統無：沿用 preview/span-text.tsx，四種預覽共用，直接改樣式、不加 prop
├─ AnswerChip               chip.md 只提到 .chip、沒有規格（G-50）：沿用 preview/answer-chip.tsx，改樣式
│  ├─ 圓點（radio）          同檔
│  └─ 方框（bypass）         同檔；勾選時改畫 Lucide Check
├─ MarkedSpanList           設計系統無：沿用 preview/marked-span-list.tsx，改樣式
│  └─ 刪除鈕                button.md：沿用 frontend/src/components/ui/button.tsx，error-outline 加 2xs（新增）
└─ RelationBuilder          設計系統無：沿用 preview/relation-builder.tsx，只改刪除鈕與它容器的垂直置中
   └─ 刪除鈕                button.md：同上，error-outline 加 2xs
```

### 整合預覽的白底框（Q4）

- 畫在 `EntityRelationPreview` 的根元素（`data-preview="entity_relation"` 那個 `section`）。框裡由上而下是標題「整合預覽」、原文塊、實體類型、已標記清單、分隔線、關係部分、「無法判定」那一列，和原型 `.preview-unified` 包的內容相同。
- 只有實體辨識與關係識別同時選了才會畫這個元件，所以序列標註、單獨的實體辨識與單獨的關係識別不會有框。同時選了其他類型時，其他類型的預覽在框外面。
- 勾「無法判定」時變淡的是框裡的內容，框本身不變淡，與原型相同。

### 原文塊（Q6）

- 序列標註、實體辨識、關係識別與整合預覽共用 `SpanText`，直接把它的底色改成淺灰、上下內距改成 10px，四種一起變。
- 在沒有白底框的三種預覽裡，原文塊與外層面板同色，看不出邊界；原型也是這樣。
- 原文太大而省略時的那句提示（`OmittedSource`）是另一個元素，原型沒有，不改。

### `Button` 新增的變體與尺寸

加在共用元件，不在兩個使用處覆寫（`frontend-agent-rules.mdx` F5）。`error-soft` 不動，它與 `.mini-btn-danger` 量測一致。

| 新增                      | 樣式                                                                                                                                                                                                                         |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant="error-outline"` | 透明底、1.5px `error` 框（`border-[1.5px]`）、`error` 字；hover 底換 `error-bg`，框與字不變（Q5）                                                                                                                            |
| `size="2xs"`              | 高 27px（`h-6.75`）、內距 2px 6px（`py-0.5 px-1.5`）、圓角 `--radius-sm`、字級 `--text-label`、字重 700、行高 `--leading-body-zh`。高度與內距都要寫：只寫高度時內距是 0；只寫內距時，1.5px 框加 21.6px 行高會把鈕撐到 28.6px |

- **為何要新尺寸**：現有最小的 `xs` 是 30px 高、內距 0 10px，原型是 27.16px 高（像素比 2）、內距 2px 6px。
- **框寬**：沒有框寬 token，照 #1162 與 Q1 用原型的 1.5px。`border-[1.5px]` 是寫死的值，要在 `frontend/src/components/ui/tokens-usage.test.ts` 的 `PX_EXCEPTIONS` 登記 `button.tsx` 一筆，理由寫：原型的清單刪除鈕是 1.5px 外框（#1162），沒有框寬 token。其他變體維持 1px。
- **hover**：原型的 inline 樣式沒有 hover。鄰近的 `*-soft` 變體 hover 是把框加深到 `error`，這顆的框本來就是 `error`，照抄等於沒有反應，所以照 `outline` 變體的做法換淡底，已由 Q5 裁定（E5）。
- **focus**：沿用 `Button` 共用的 3px `ring` 焦點圈，不另寫。原型只有瀏覽器預設外框，缺口已登記在 `design-gaps.md` G-05。
- **disabled**：兩邊的這顆鈕都沒有停用狀態。沿用 `Button` 共用的停用樣式（`border` 框、`control-disabled` 底、`muted-foreground` 字），只在元件展示頁看得到。勾「無法判定」時是整塊變淡並 `inert`，標記同時清空，鈕不在畫面上；這個行為不改。
- **點擊範圍**：27px 高、39.5px 寬，比現在的 30px 與 46.5px 小，這是照原型的結果。`design/system/brand.md` 沒有目標尺寸的條文，改對照 WCAG 2.2 SC 2.5.8（AA）的 24×24px，達標。規格 04-02 的 44px 只管標記作業區的決策按鈕，不適用。
- **同步**：`buttonVariantValues`、`buttonSizeValues`、`frontend/src/pages/dev-gallery/variant-catalog.ts`、`button.test.tsx` 的兩則宣告測試。兩個值都加在陣列最後。

## 資料來源

沒有新增或改動的查詢，快取鍵與失效時機不變。

| 區塊                   | operationId                                                           | 快取鍵／失效時機 |
| :--------------------- | :-------------------------------------------------------------------- | :--------------- |
| 新增任務第二步的預覽   | `getTaskCreationOptions`；標籤與預標記來自瀏覽器內的草稿，不送後端    | 不變             |
| 任務詳情標記設定的預覽 | `getTaskSettingsDetail`、`getTaskSettingsOptions`；試標結果只在畫面上 | 不變             |

試標與「已選」是元件內的暫時狀態，不進網址、不進全域 store。

## 畫面狀態

| 狀態          | 呈現                                                                                                       |
| :------------ | :--------------------------------------------------------------------------------------------------------- |
| loading       | 不變：任務詳情由設定分頁的骨架處理，新增任務由第二步的讀取說明處理；這幾個元件只在資料齊了才畫             |
| error         | 不變：由頁面處理；預標記錯誤清單不在範圍                                                                   |
| empty         | 不變：沒有標記時不畫已標記清單與它的標題；沒有三元組時顯示「（尚無三元組，請從上方新增）」，刪除鈕都不出現 |
| 無權限（403） | 不變：由守門與頁面處理，元件不掛載                                                                         |
| 欄位被遮蔽    | 不適用：這裡沒有遮蔽欄位                                                                                   |
| 答案隔離      | 兩頁都是任務建立者與專案負責人的設定畫面，標記員到不了；本次不新增任何內容                                 |

## 版面與控制項對照

量測方式：

- 屬性組以 `scripts/compare-prototype-impl.mjs`（#1163）與 `style-map.json` 量，任務詳情頁的 9 個視圖、27 個元素，淺色與深色各一次。實作前對 `main` 的前端跑出的未登記差異是 95 筆（不含資料色與例外）。
- 腳本量不到的行高、間隔、盒高、hover 與 focus，另以 Playwright 的 `getComputedStyle` 與 `getBoundingClientRect` 量，兩邊條件相同。新增任務頁也是這樣量，前端值與任務詳情相同。
- 盒高的目標值是把目標樣式套到現行前端的元素上，在像素比 2 量到的，包含較大 chip 的 45.2px。
- 框寬要在裝置像素比 2 量。像素比 1 時 1.5px 算出來是 1px，差異看不到；Playwright 的 `deviceScaleFactor` 改不了這件事，要用 `--force-device-scale-factor=2`。

### 差異總表

「目標」與原型數值不同的地方都有例外編號。沒寫主題的值兩個主題相同；類型自己的顏色是任務資料，不是差異。

| 元素                    | 屬性       | 原型                                                | 前端現在                              | 目標（承載的 token 或既有刻度）                                      | 例外 |
| :---------------------- | :--------- | :-------------------------------------------------- | :------------------------------------ | :------------------------------------------------------------------- | :--- |
| 整合預覽白底框          | 底色       | `--color-white`                                     | 透明（露出面板的 `--color-slate-50`） | `--color-white`（前端 `card`）                                       | 無   |
|                         | 框線、圓角 | 1px 實線 `--color-border`、8px                      | 無框、0                               | 1px 實線 `--color-border`、`--radius-md`                             | 無   |
|                         | 內距       | 16px                                                | 0                                     | 16px，`--space-md`                                                   | 無   |
|                         | 框內寬度   | 桌面 414px、390 是 248px                            | 桌面 442px、390 是 274px              | 桌面 408px、390 是 240px；少的 6 與 8px 來自外層面板與欄寬，不在範圍 | 無   |
| 原文塊（四種預覽）      | 底色       | `--color-slate-50`                                  | `--color-white`                       | `--color-slate-50`（前端 `surface-subtle`）                          | 無   |
|                         | 內距       | 10px 12px                                           | 8px 12px                              | 10px 12px（`py-2.5 px-3`）                                           | 無   |
|                         | 相同       | 14px、行高 28px、`--radius-md`、`--color-ink`、無框 | 同左                                  | 不變                                                                 | 無   |
| 作答 chip               | 圓角       | 6px                                                 | 全圓                                  | 8px，`--radius-md`                                                   | E1   |
|                         | 字重       | 700                                                 | 600                                   | 700                                                                  | 無   |
|                         | 內距       | 4px 10px                                            | 4px 12px                              | 4px 10px（`py-1 px-2.5`）                                            | 無   |
|                         | 間隔       | 4px                                                 | 6px                                   | 4px，`--space-xs`                                                    | 無   |
|                         | 行高／盒高 | 21.6px／33.59px                                     | 18px／30px                            | 21.6px／33.59px，`--leading-body-zh`                                 | 無   |
|                         | 相同       | Inter、12px、2px 實線、透明底                       | 同左                                  | `--font-sans`、`--text-label`                                        | 無   |
| 作答 chip（已選）       | 底、字     | 類型色底；字 `--color-on-cta`                       | 同左                                  | 不變；圓角、字重、內距同上一列                                       | E1   |
| 三種 chip               | focus      | 瀏覽器預設外框                                      | 2px `ring` 外框、外距 2px             | 不變                                                                 | E9   |
| 較大 chip（含已選）     | 圓角       | 8px                                                 | 全圓                                  | 8px，`--radius-md`                                                   | 無   |
|                         | 字級       | 13.6px                                              | 14px                                  | 14px，`--text-caption`（不改）                                       | E3   |
|                         | 內距       | 8px 16px                                            | 6px 16px                              | 8px 16px，`--space-sm` `--space-md`                                  | 無   |
|                         | 行高／盒高 | 24.48px／44.47px                                    | 21px／37px                            | 25.2px／45.2px，`--leading-body-zh`                                  | E3   |
|                         | 相同       | 600、2px 實線、間隔 6px                             | 同左                                  | 不變                                                                 | 無   |
| 較大 chip 的圓點        | 外框尺寸   | 14px                                                | 12px                                  | 14px（`size-3.5`）                                                   | 無   |
|                         | 相同       | 正圓、2px、`currentColor`；已選實心點 6px           | 同左                                  | 不變                                                                 | 無   |
| 無法判定 chip（含已勾） | 圓角       | 8px                                                 | 全圓                                  | 8px，`--radius-md`                                                   | 無   |
|                         | 字級       | 12.8px                                              | 12px                                  | 13px，`--text-meta`                                                  | E3   |
|                         | 內距       | 6px 14px                                            | 4px 12px                              | 6px 14px（`py-1.5 px-3.5`）                                          | 無   |
|                         | 行高／盒高 | 23.04px／39.03px                                    | 18px／30px                            | 23.4px／39.4px，`--leading-body-zh`                                  | E3   |
|                         | 相同       | 600、2px 虛線、間隔 6px、`--color-ink-muted`        | 同左                                  | 不變；已勾是 `--color-ink-muted` 底、`--color-on-cta` 字             | 無   |
| 無法判定方框            | 尺寸       | 14px                                                | 12px                                  | 14px（`size-3.5`）                                                   | 無   |
|                         | 圓角       | 3px                                                 | 2px                                   | 4px，`--radius-sm`                                                   | E4   |
|                         | 已勾的記號 | 10px 勾，線寬 2                                     | 6px 實心方塊                          | Lucide `Check` 10px（`size-2.5`），`currentColor`                    | 無   |
| 清單列                  | 圓角       | 6px                                                 | 8px                                   | 8px，`--radius-md`（不改）                                           | E2   |
|                         | 字級       | 13.6px                                              | 12px                                  | 14px，`--text-caption`                                               | E3   |
|                         | 框線       | 無                                                  | 1px `--color-border`                  | 無                                                                   | 無   |
|                         | 內距       | 4px 10px                                            | 4px 8px                               | 4px 10px（`py-1 px-2.5`）                                            | 無   |
|                         | 底色       | `--color-slate-50`                                  | `--color-white`                       | `--color-slate-50`（前端 `surface-subtle`）                          | 無   |
|                         | 盒高       | 35.16px                                             | 40px                                  | 35px                                                                 | 無   |
|                         | 相同       | 400、`--color-ink`、欄距 8px、列距 4px              | 同左                                  | `--space-sm`、`--space-xs`                                           | 無   |
| 清單類型徽章            | 圓角       | 4px                                                 | 全圓                                  | 4px，`--radius-sm`                                                   | 無   |
|                         | 字級       | 11.2px                                              | 12px                                  | 12px，`--text-label`（不改）                                         | E3   |
|                         | 字重       | 700                                                 | 600                                   | 700                                                                  | 無   |
|                         | 內距       | 1px 6px                                             | 2px 8px                               | 1px 6px（`py-px px-1.5`）                                            | 無   |
|                         | 行高／盒高 | 20.16px／22.16px                                    | 18px／22px                            | 21.6px／23.59px，`--leading-body-zh`                                 | E3   |
| 清單文字                | 字級、行高 | 13.6px／24.48px                                     | 12px／18px                            | 14px／25.2px，隨清單列                                               | E3   |
|                         | 太長時     | 折行                                                | 單行加刪節號                          | 單行加刪節號（不改）                                                 | E7   |
| 清單位置                | 字型       | `monospace`                                         | Inter                                 | `--font-mono`（`font-mono`）                                         | 無   |
|                         | 字色       | `--color-text-soft`                                 | `--color-ink-muted`                   | `--color-ink-muted`（不改）；淺色同值，深色不同                      | E6   |
|                         | 相同       | 12px、400                                           | 同左                                  | `--text-label`；行高改 21.6px，`--leading-body-zh`                   | 無   |
| 清單與三元組的刪除鈕    | 圓角       | 4px                                                 | 8px                                   | 4px，`--radius-sm`                                                   | 無   |
|                         | 字級       | 11.2px                                              | 12px                                  | 12px，`--text-label`（不改）                                         | E3   |
|                         | 字重       | 700                                                 | 600                                   | 700                                                                  | 無   |
|                         | 框線       | 1.5px 實線 `--color-error`                          | 1px 實線 `--color-error-border`       | 1.5px 實線 `--color-error`                                           | 無   |
|                         | 內距       | 2px 6px                                             | 0 10px                                | 2px 6px（`py-0.5 px-1.5`）                                           | 無   |
|                         | 底色       | 透明                                                | `--color-error-bg`                    | 透明                                                                 | 無   |
|                         | 字色       | `--color-error`                                     | 同左                                  | 不變                                                                 | 無   |
|                         | 盒高、盒寬 | 27.16px、37.89px                                    | 30px、46.5px                          | 27px、39.5px                                                         | E3   |
|                         | hover      | 不變色                                              | 框換 `--color-error`                  | 底換 `--color-error-bg`                                              | E5   |
|                         | focus      | 瀏覽器預設外框                                      | 3px `ring` 半透明圈                   | 不變                                                                 | E9   |

`--font-mono` 的第一個字型沒有載入網路字型，畫出來是系統的等寬字，和原型的 `monospace` 是同一類；比對腳本判為相同，不另列例外。

深色主題換值的 token：`--color-slate-50`、`--color-ink`、`--color-on-cta`、`--color-ink-muted`、`--color-error`、`--color-error-bg` 都由 `html[data-theme="dark"]` 換，不需要在元件裡分主題。目標配色的對比：刪除鈕靜態 5.91 以上、hover 5.91 以上，位置文字 5.17 以上，都過 AA。

### 可驗證的預期

原型視圖簡寫：L10、L1、L6 是 `task-management/task-detail#param-section-labeling` 的 `task_id` T010、T001、T006；S2 是 `task-management/task-new#state-step2`。

| 區塊                                           | 視窗寬度            | 原型視圖                 | 畫面狀態                                 | 可驗證的預期                                                                                                                                                                                                                                                                                                  | 原型數值                                                                                                                                                                                                       | 例外       |
| :--------------------------------------------- | :------------------ | :----------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 整合預覽白底框、整合預覽原文塊                 | 桌面 1470           | L10、S2                  | 至少一筆標記                             | 1. 淺灰面板裡有一個白底細框，標題「整合預覽」到最後一列「無法判定」都在框裡；2. 原文塊與清單列是淺灰底，在白底上看得出邊界；3. 同時選了其他類型時，其他類型的預覽在框外；4. 勾「實體辨識：無法判定」後內容變淡，框不變淡                                                                                      | `.preview-unified`：`--color-white` 底、1px 實線 `--color-border`、`--radius-md`、16px；`.absa-preview-text`：`--color-slate-50` 底、無框、`--radius-md`、10px 12px、`--text-caption`、400、`--color-ink`      | 無         |
| 整合預覽白底框、整合預覽原文塊                 | 手機 390            | L10、S2                  | 至少一筆標記                             | 1. 框的內距仍是 16px，不縮小也不拿掉；2. 頁面沒有橫向捲動；3. 原文折行、chip 換行；4. 清單列仍是一行                                                                                                                                                                                                          | 與桌面相同                                                                                                                                                                                                     | 無         |
| 序列標註原文塊、實體辨識原文塊、關係識別原文塊 | 桌面 1470、手機 390 | L6；`task_id` T007、T008 | 只選序列標註、只選實體辨識、只選關係識別 | 1. 原文塊是淺灰底、上下內距 10px，和整合預覽的原文塊相同；2. 預覽直接在淺灰面板上，沒有白底框；3. 圈選與已標記的底色照常看得到                                                                                                                                                                                | `.absa-preview-text`：`--color-slate-50` 底、無框、`--radius-md`、10px 12px、`--text-caption`、400、`--color-ink`；三種量到的值相同                                                                            | 無         |
| 作答 chip                                      | 桌面 1470           | L10、S2                  | 沒選、選一個類型                         | 1. 是圓角矩形，兩端不是半圓；2. 沒選時透明底、類型色的框與字，選了之後填滿類型色、字是 `--color-on-cta`；3. `aria-pressed` 跟著切換，尺寸不跳動；4. 鍵盤聚焦時是 2px 外框、外距 2px。第 2 條的「選了之後填滿」與第 3 條只適用整合預覽與實體辨識；序列標註的類型 chip 按了不會停在已選，這是現有行為，本次不改 | `.chip`：6px、`--font-sans`、`--text-label`、700、2px 實線類型色、4px 10px、透明；選中底為類型色、字 `--color-on-cta`                                                                                          | E1、E9     |
| 較大 chip                                      | 桌面 1470           | L1、S2                   | 選一個標籤                               | 1. 圓角與輸入框相同；2. 左邊圓點 14px，選中時中間是 6px 實心點；3. 再按一次取消選取                                                                                                                                                                                                                           | `.chip--lg`：`--radius-md`、`--font-sans`、13.6px、600、2px 實線類型色、8px 16px、透明；`.chip-mark--radio`：正圓、2px、`currentColor`                                                                         | E3、E9     |
| 無法判定 chip                                  | 桌面 1470           | L10、L1                  | 沒勾、已勾                               | 1. 虛線框、圓角與較大 chip 相同；2. 沒勾時方框是空的，已勾時方框裡是勾，不是方塊；3. 已勾時整顆填 `--color-ink-muted`                                                                                                                                                                                         | `.chip--bypass`：`--radius-md`、`--font-sans`、12.8px、600、2px 虛線 `--color-ink-muted`、6px 14px、透明，已勾底 `--color-ink-muted`、字 `--color-on-cta`；`.chip-mark--box`：3px、2px 實線 `currentColor`     | E3、E4、E9 |
| 已標記清單的列                                 | 桌面 1470           | L10、L6                  | 至少一筆標記                             | 1. 由左到右是徽章、文字、位置、刪除鈕，位置與刪除鈕靠右；2. 列沒有框線；3. 徽章是小圓角矩形；4. 位置是等寬字，同位數的各列數字對齊                                                                                                                                                                            | 列：6px、13.6px、400、無框、4px 10px、`--color-slate-50`、`--color-ink`；徽章：`--radius-sm`、11.2px、700、1px 6px、類型色底、`--color-on-cta` 字；位置：`monospace`、`--text-label`、400、`--color-text-soft` | E2、E3、E6 |
| 清單的刪除鈕                                   | 桌面 1470           | L10、L6                  | 靜態、hover、聚焦                        | 1. inline 樣式 → `error-outline` 加 `2xs`，底色透明，不是淡紅底；2. 紅框紅字，框寬 1.5px；3. hover 時底變淡紅，框不變；4. 按下只刪那一筆                                                                                                                                                                      | `--radius-sm`、`--font-sans`、11.2px、700、1.5px 實線 `--color-error`、2px 6px、透明、`--color-error`                                                                                                          | E3、E5、E9 |
| 三元組的刪除鈕                                 | 桌面 1470           | L10                      | 建立一筆三元組                           | 1. 變體、尺寸與清單的刪除鈕相同；2. 在列的最右邊，與「類型」鈕同列且垂直置中                                                                                                                                                                                                                                  | 同上一列                                                                                                                                                                                                       | E3、E5、E9 |
| chip 列                                        | 手機 390            | L10                      | 已載入                                   | 1. 類型 chip 放不下就換行，一顆 chip 不會從中間斷開；2. 頁面沒有橫向捲動                                                                                                                                                                                                                                      | 無                                                                                                                                                                                                             | 無         |
| 已標記清單                                     | 手機 390            | L10                      | 六筆標記、文字很長                       | 1. 文字維持單行，放不下時結尾是「…」；2. 徽章、位置與刪除鈕完整可見、同一列；3. 清單最高 160px，超過時在清單內上下捲，不撐高頁面                                                                                                                                                                              | 無                                                                                                                                                                                                             | E7、E8     |

三元組那一列，刪除鈕（27px）會比旁邊的「類型」鈕（30px，歸 #1164）矮。兩顆鈕的容器現在是預設的 stretch，固定高度的鈕會貼齊上緣，所以容器要加上置中對齊。三元組列只准動這一處與刪除鈕本身。

### 390px 的寬度

白底框讓整合預覽的內容再窄 34px（左右內距各 16px、框各 1px）。原型在 390px 一樣留 16px 內距，內容寬 248px，所以照做、不縮內距。前端量到的結果：框 274px、內容 240px、頁面沒有橫向捲動；徽章、位置與刪除鈕都完整，清單文字剩 58px（約四個字），再長就以「…」結尾。原型的文字在這裡會折行，見 E7。

### 不能變的

- 整顆 chip 與整顆刪除鈕都是點擊範圍，不縮成文字，也不留點不到的邊。
- chip 的 `aria-pressed`、`aria-controls`、`data-testid` 與無障礙名稱；刪除鈕的名稱「刪除」；圓點、方框與勾都維持 `aria-hidden`。
- chip 的 2px `ring` 外框（外距 2px）與按鈕的 3px `ring` 焦點圈。
- 只選序列標註、只選實體辨識或只選關係識別時，沒有白底框。
- 390px 的 chip 換行、長文字加刪節號、清單 160px 內捲。
- 減少動態時不播轉場。

### selector 對照

- 對照檔：`style-map.json`
- 到達各狀態的步驟都在檔裡。前端用 `pnpm run sample-tasks` 建的範例任務；元素、資料色與例外編號只寫在檔裡。
- 檔裡沒有新增任務頁。兩邊都要先填名稱、上傳資料集才進得了第二步，腳本的步驟只有 `click` 與 `dblclick`，表達不了。這一頁由 E2E 的 `getComputedStyle` 斷言涵蓋（見下一段），selector 與任務詳情相同。
- 腳本不量 hover、focus、行高、間隔與盒高，依差異總表另外斷言。
- 每筆例外在檔裡寫明核可的前端數值（例如一般 chip 圓角 `8px`）；量到的既不是原型值也不是核可值時，腳本會當成未登記的差異。所以結束碼 0 代表腳本量得到的屬性都等於差異總表的「目標」或原型值。

E2E 斷言（新增任務與任務詳情各一則）：一般 chip 的圓角、字重、內距；無法判定 chip 的圓角；徽章的圓角與字重；位置的字型；刪除鈕的底色、框色、圓角與高度（27px）；原文塊是淺灰底、內距 10px 12px；整合預覽有白底框，只選序列標註或只選實體辨識時沒有。刪除鈕的 1.5px 框寬只有像素比 2 的瀏覽器量得到，由比對腳本驗，E2E 不斷言。三元組的刪除鈕斷言它的變體與尺寸和清單的相同。

### 已核可例外

「區塊」欄寫的是 `style-map.json` 的元素名稱，一字不差；E8 是清單容器，不在對照檔。E2 到 E8 的裁定都在 `clarification.md`；E2 到 E5 也留在 [#1162](https://github.com/label-suite/label-suite/issues/1162)，E6 留在 [#1115 的留言](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7938831220)第 5 點，E7、E8 留在 [#1164 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 2 題。

| 編號 | 區塊                                                                                                                                                                                                                             | 與原型的差異                                                                                                                                                                                                                     | 依據                                                                                                                                     |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 作答 chip、作答 chip（已選）、作答 chip（序列標註）                                                                                                                                                                              | 圓角 8px（`--radius-md`），原型 6px                                                                                                                                                                                              | clarification Q2；[維護者 2026-12-22 的裁定留言](https://github.com/label-suite/label-suite/issues/1162#issuecomment-7936229902) 第 2 條 |
| E2   | 清單列                                                                                                                                                                                                                           | 圓角 8px（`--radius-md`），原型 6px                                                                                                                                                                                              | clarification Q3                                                                                                                         |
| E3   | 較大 chip、較大 chip 圓點、較大 chip（已選）、較大 chip 圓點（已選）、無法判定 chip、無法判定 chip（已勾）、無法判定方框、無法判定方框（已勾）、清單列、清單類型徽章、清單文字、清單刪除鈕、清單刪除鈕（序列標註）、三元組刪除鈕 | 字級取最接近的一階：較大 chip 14px（原型 13.6px）、無法判定 chip 13px（12.8px）、清單列與清單文字 14px（13.6px）、徽章與刪除鈕 12px（11.2px）。圓點與方框繼承 chip 的字級，裡面沒有文字，看不出差別。盒高跟著差，都在 1.5px 以內 | clarification Q3                                                                                                                         |
| E4   | 無法判定方框、無法判定方框（已勾）                                                                                                                                                                                               | 圓角 4px（`--radius-sm`），原型 3px                                                                                                                                                                                              | clarification Q3                                                                                                                         |
| E5   | 清單刪除鈕、清單刪除鈕（序列標註）、三元組刪除鈕                                                                                                                                                                                 | hover 時底換 `--color-error-bg`，框與字不變；原型沒有 hover。腳本不量 hover，所以對照檔沒有登記這一筆                                                                                                                            | clarification Q5                                                                                                                         |
| E6   | 清單位置                                                                                                                                                                                                                         | 深色主題的字色：前端 `#9CA3AF`（`--color-ink-muted`），原型 `#A1A1AA`（`--color-text-soft`，已棄用）；淺色同值                                                                                                                   | clarification Q7                                                                                                                         |
| E7   | 清單文字                                                                                                                                                                                                                         | 太長時單行加刪節號，原型會折行（390px 下 140 個字的一列高 693px）。一筆長標記折行會占滿整個捲動區，看不到其他標記。本次之前就有的行為，本次不改                                                                                  | clarification Q8                                                                                                                         |
| E8   | 整合預覽的已標記清單                                                                                                                                                                                                             | 清單最高 160px，原型在整合預覽是 200px；序列標註與單獨的實體辨識，原型也是 160px。三種預覽共用同一個清單元件，高度一致。本次之前就有的行為，本次不改                                                                             | clarification Q8                                                                                                                         |
| E9   | 作答 chip、作答 chip（已選）、作答 chip（序列標註）、較大 chip、較大 chip（已選）、無法判定 chip、無法判定 chip（已勾）、清單刪除鈕、清單刪除鈕（序列標註）、三元組刪除鈕                                                        | 鍵盤聚焦：chip 是 2px `ring` 外框、外距 2px，刪除鈕是 3px `ring` 半透明圈；原型只有瀏覽器預設外框。本次之前就有的行為，本次不改；腳本不量 focus，對照檔沒有登記                                                                  | `design/system/design-gaps.md` G-05（原型的焦點樣式缺席，受影響元件含 Button 與 Chip）                                                   |

### 待維護者確認

無。

## 元件與 design token

| 用途                      | 前端語意名稱                                                | token                                                          |
| :------------------------ | :---------------------------------------------------------- | :------------------------------------------------------------- |
| chip 圓角（三種大小）、列 | `rounded-(--radius-md)`                                     | `--radius-md`                                                  |
| 徽章、方框、刪除鈕圓角    | `rounded-(--radius-sm)`、`rounded-sm`                       | `--radius-sm`                                                  |
| chip、列、刪除鈕的行高    | `leading-(--leading-body-zh)`                               | `--leading-body-zh`（原型 `body` 的行高，這些元素都是繼承它）  |
| 白底框                    | `card`、`border`、`rounded-(--radius-md)`、`p-(--space-md)` | `--color-white`、`--color-border`、`--radius-md`、`--space-md` |
| 列與原文塊的底色          | `surface-subtle`                                            | `--color-slate-50`                                             |
| 位置的字型、字色          | `font-mono`、`muted-foreground`                             | `--font-mono`、`--color-ink-muted`                             |
| 刪除鈕的框與字、hover 底  | `error`、`error-bg`                                         | `--color-error`、`--color-error-bg`                            |
| 類型色                    | `--chip-color`、`--badge-color`（元件傳入）                 | 任務資料，不對 token                                           |

4、8、16px 的間距有 token（`--space-xs`、`--space-sm`、`--space-md`）；1、2、6、10、14px 沒有，用 Tailwind 的數字刻度，值與原型相同，不是例外，也不寫任意值。圖示只有 Lucide `Check`。

## 後續要改的文件

本次規劃不改，由 `technical-writer` 在實作時照下表改。

| 檔案                                 | 改什麼                                                                                                                                                                                                                                                      |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `design/system/components/button.md` | 「清單與三元組的『刪除』鈕」列：前端改為 `variant="error-outline"` 加 `size="2xs"`，拿掉「待維護者確認」的變體註記；一致程度維持「近似」，差異改寫為字級 12px 對 11.2px、hover（原型沒有）。`button.tsx` 加了兩個值，表裡其他列的 `button.tsx` 行號一併校正 |
| `design/system/design-gaps.md` G-50  | 補一段前端現況：`.chip` 對應 `AnswerChip`（`preview/answer-chip.tsx`），一般 chip 圓角因沒有 6px token 取 `--radius-md`。與 `.task-type-chip` 要不要合併仍待決，不動                                                                                        |
| `design/system/components/chip.md`   | §token 講 `.chip` 的那一句補上前端實作的位置；「程式實作」維持 `components/ui/chip.tsx`，它只對應 `.task-type-chip`                                                                                                                                         |
| `badge.md`、`MASTER.md`、畫面規格    | 不改：清單徽章不是 [Badge](../../../../design/system/components/badge.md) 的變體，也沒有新增元件                                                                                                                                                            |
| 已歸檔的 #760 ui-design              | 不改；M5 的「刪除」鈕已由維護者裁定，寫在 PR 說明                                                                                                                                                                                                           |

程式註解也要跟著改：`answer-chip.tsx` 的「transparent pill」「dashed muted pill」，`button.tsx` 說明 `xs` 是最小尺寸的那段。

## 待決問題

無。
