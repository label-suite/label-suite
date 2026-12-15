# UI Design

規格 03-02 新增任務第二步「標記設定檔」其餘六個小節的前端結構：實體辨識與關係識別的整合預覽、階層標籤的編輯與選取、無法判定（Bypass）的預覽勾選、從資料集帶入預設值、項目對名稱，以及兩欄之下的設定檔工具卡。路由、頁首、進度指示、操作列、工作頁籤的保留與離開確認沿用 #759（`openspec/changes/archive/2026-12-12-task-new-basics/ui-design.md`）；第二步的兩欄版面、八型面板、預覽共通規則、八種預覽互動與阻擋訊息沿用 #760（`openspec/changes/archive/2026-12-12-task-new-output-settings/ui-design.md`，下稱「#760 ui-design」）。這一份只寫新增或改變的部分。

畫面長相以 `design/prototype/pages/task-management/task-new.html` 第二步（`:341`–`:388`）與 `:543`–`:553` 的刪除確認，加上 `task-config.css`、`task-config.engine.js`、`task-config.data.js` 為準；元件與狀態以 `design/system/` 為準。`task-new.html` 是 `AGENTS.md` 名單上的凍結頁，本單不改它，也不開原型同步單。

依據與限制：

- **Ready gate 落差 1–8 以規格為準**，依據是 [#761 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/761#issuecomment-7686847213)（維護者 2026-12-14）。八條都登記在「已核可例外」E1–E8。
- **規格沒有逐字訂的文案與畫面規則**已由 `clarification.md`（abe98462）定案：Q1–Q4 由維護者決定，Q5–Q25 由主 session 依維護者授權決定。本份依 Q1、Q2、Q3、Q5–Q10、Q12、Q14、Q15、Q20–Q25 回修（clarification P3），沒有未決問題，對照見文末「clarification 決議」。
- 與原型的差異：依據是規格條文、Ready gate 留言或維護者決定（Q1–Q4）的，列「已核可例外」；由主 session 代為決定（Q5 以後）的，列「待維護者確認」。
- #760 ui-design 的「待維護者確認」M3、M6、M7、M8、M9、M12 是「本單先不做、屬 #761」的差異，本單做完後**這幾項差異消失**，畫面回到原型。它們的狀態不回頭改（已封存）。
- 資料來源以 `api-contract.md` 為準：範本在 `settings.template`（單一物件或 `null`）、帶入的形狀宣告在 `settings.prefill`、帶入的資料由進第二步時另排的 Worker `prefill` 工作重讀使用者的檔案。帶入因此是非同步的，本份加上「帶入讀取中」與帶入取消、失敗的呈現（見「第二步各區塊 › 帶入讀取中」）。
- 不改 `design/prototype/`、`design/system/tokens/`、`docs/specs/`。

## Prototype 對照

| 畫面         | prototype 來源                                                                                                                                                                                                                                                                                                                                                                   | 規格編號                                                                                                                                                                          | 說明                                                                                                         |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| 設定檔工具卡 | 視圖 `task-management/task-new#state-step2`：`task-new.html:354`–`:385`（`.s2-layout.is-integrated-config-tools`，`syncStep2Layout`，`task-config.engine.js:3723`）；樣式 `task-config.css:42`–`:80`、`:252`–`:253`、`:452`、`:458`；範本 `renderTemplateBtns`（`:5024`）；格式 `setCodeFormat`（`:5097`）；上傳 `loadConfigFile`（`:5105`）；儲存 `saveCodeToVisual`（`:5218`） | 03-02 §標記設定與標記預覽的版面 第 5 條；§設定檔工具 第 1–7 條與補充條；§什麼時候才能離開第二步 第 2、3 條；Q8；S73–S76、S78、S141、S142、S150、S152、S153、S161、S169–S171、S183 | 版面基準。範本只出現在「實體辨識＋關係識別」組合（E1）；設定內容錯誤沒有位置（E6）；入口先正規化再驗證（E3） |
| 項目對名稱卡 | `buildItemPairLabelSection`（`task-config.engine.js:684`）；`task-config.css:476`–`:478`                                                                                                                                                                                                                                                                                         | 03-02 §項目對名稱 第 1–8 條與補充條；S136–S140、S161、S168                                                                                                                        | 版面基準                                                                                                     |
| 階層標籤樹   | `buildTaxonomyTreeEditor`（`task-config.engine.js:888`–`:1188`）；`task-config.css:178`–`:211`；`task-new.html:182`–`:191`（≤767、≤480）                                                                                                                                                                                                                                         | 03-02 §階層標籤的編輯與選取 第 1–12 條；S103、S109、S111、S112、S160、S167、S171                                                                                                  | 版面基準。驗證錯誤沒有播報（E7）；刪除第一個根節點的焦點（E8）                                               |
| 刪除分支確認 | 視圖 `task-management/task-new#modal-taxonomy-delete`：`task-new.html:543`–`:553`、`showTaxonomyDeleteModal`（`task-config.engine.js:6204`）                                                                                                                                                                                                                                     | 03-02 §階層標籤 第 7、8 條；S110、S111                                                                                                                                            | 版面基準；點遮罩會關，與 UXC-10 相反（M2）                                                                   |
| 階層選擇器   | `renderMultiLabelPreview`（`task-config.engine.js:2913`–`:3192`）；`task-config.css:212`–`:234`；`task-new.html:192`–`:196`（≤480）                                                                                                                                                                                                                                              | 03-02 §階層標籤 第 13–22 條；§八種輸出類型的預覽互動「多標籤」列；S104–S108、S113、S114、S166                                                                                     | 版面基準。取代 #760 的一層勾選                                                                               |
| 整合預覽     | `renderAbsaUnifiedPreview`（`task-config.engine.js:2488`–`:2721`）；`task-config.css:482`–`:489`                                                                                                                                                                                                                                                                                 | 03-02 §整合預覽 第 1–8 條與補充條；S96、S97、S100、S172                                                                                                                           | 版面基準。取代 #760 的兩塊獨立預覽                                                                           |
| 只選關係識別 | `renderRelationTripleOnlyPreview`（`:3677`，走同一份 `renderAbsaUnifiedPreview`，`allowEntityEditing` 為否）；非實體提示（`:2129`）                                                                                                                                                                                                                                              | 03-02 §八種輸出類型的預覽互動 第 3 條與補充條；§整合預覽 第 5、6 條；Q7；S94、S95、S98、S99、S101、S102、S174、S182                                                               | 版面基準。原型沒有 Q7 的提示（E2），本份畫 wireframe                                                         |
| 無法判定勾選 | `makeBypassChip`（`:2829`）、`appendBypassControl`（`:2855`）、`disableBypassedArea`（`:2865`）、`bypassChipLabel`（`:2724`）；`task-config.css:572`（`.chip--bypass`）；字樣 `shared/sidebar.js:215` `BYPASS_WORDING`                                                                                                                                                           | 03-02 §無法判定 第 1–9 條；§八種輸出類型的預覽互動 第 12 條；S123–S130、S156                                                                                                      | 版面基準。取代 #760 M8                                                                                       |
| 從資料集帶入 | `initPreviewState`（`:1947`）、`readTaxonomyDataPaths`（`:345`）、`buildTaxonomyFromPaths`（`:450`）、序列標註預標記錯誤（`:3413`–`:3416`）、多標籤資料錯誤（`:2934`–`:2946`）、超過最多可選數量（`:2983`–`:2992`）                                                                                                                                                              | 03-02 §從資料集帶入預設值 第 1–10 條與警示框；§卡控機制 對應列；S121、S131–S135、S157–S159、S162                                                                                  | 行為基準。錯誤沒有列號（固定寫「資料列 1」）與只讀第一個輸出欄位，見 E4、E5                                  |

## 頁面與路由

| 路由                                | 頁面                                                                  | 對應的規格                                                                                                               | 需要的角色                                                                           |
| :---------------------------------- | :-------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| `/task-management/task-new`（不變） | `TaskNewPage`（不變）。第二步在同一頁，`TaskNewView` 依目前步驟換卡片 | 03-02 §設定標記方式 本單六個小節、§什麼時候才能離開第二步 第 2、3 條；§業務流程「設定標記方式」主流程第 1、2 步與 A1、A2 | 不變：平台成員或系統管理員，而且「建立新任務」那一格開著（後端判斷）。任務角色不適用 |

網址狀態不變，**沒有查詢條件**：設定內容區的草稿、選擇器的開關與搜尋字、無法判定的勾選都只在本頁記憶體（理由同 #759 決議 4、5、10 與 #760 ui-design「狀態管理」）。

### 進入、離開與返回

依 `docs/specs/03-task-management/index.mdx` §Logic Flow 與 03-02 §業務流程「設定標記方式」，節點與連線不變，沿用 #760 ui-design「進入、離開與返回（第二步）」。本單只補三點：

| 情境                                         | 依據                                                                            | 畫面行為                                                                                                                                                                                                                                   |
| :------------------------------------------- | :------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 進第二步                                     | §從資料集帶入 第 8 條；api-contract §帶入的資料不經 API                         | 有輸出欄位而且同一份資料還沒帶過時，進第二步就開始在瀏覽器重讀檔案帶入，畫面先進「帶入讀取中」，讀完才把結果放進設定與預覽（見「帶入讀取中」）。換了資料集、資料列來源或欄位用途之後再進來，重新帶入並覆蓋上次帶入的值（clarification Q4） |
| 設定內容區有未儲存的改動，點「上一步」       | §業務流程「設定標記方式」A2；§設定檔工具 補充條「不會自動儲存、也不會自動覆寫」 | 照常回第一步，草稿與「未儲存」狀態一起留著；回來時設定內容區仍是那份草稿，「儲存」仍可點                                                                                                                                                   |
| 設定內容區有未儲存的改動，點「取消」或關頁籤 | #759 已交付；system-analysis §業務流程「中途離開或重新整理」                    | 算「改過東西」，跳既有的「離開此頁面？」確認                                                                                                                                                                                               |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`
- **已先改好**（本次工作樹，與 ui-design 一同提交）。實作後由寫那段程式的實作角色依實作校正。

| 節                                       | 異動     | 摘要                                                                                                                                                                                                     |
| :--------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由 表格 › `/task-management/task-new` | 修改     | 第二步加上項目對名稱卡、階層標籤樹與階層選擇器、整合預覽與只選關係識別時的唯讀實體與提示、每一型底部的無法判定、從資料集帶入、設定檔工具卡；「下一步」三個條件都由真的設定內容區判斷；規格欄補上六個小節 |
| §頁面與功能元件 › `TaskNewPage`          | 修改     | 加上 `config-tools/`、項目對名稱卡、階層樹、整合預覽、階層選擇器、無法判定與預標記錯誤清單，以及它們用到的既有原語（`popover`、`separator`、`alert`、`toast`、`dialog`、`progress`）；不新增原語         |
| §已知限制 › 新增任務                     | 修改     | 第二步的缺項移除，列名改成「新增任務的第三、四步」                                                                                                                                                       |
| §決策紀錄                                | 新增一列 | 2026-12-15，排在最上                                                                                                                                                                                     |

「前端骨架」節不動：沒有新的 HTTP 邊界、mock 做法或原語。

## 元件樹

位置依 F1：業務元件放 `features/task-management/task-new/label-config/`，沿用 #760 的 `settings/` 與 `preview/`，另開 `config-tools/` 放工具卡。階層選擇器與無法判定勾選之後標記工作區（04-02，#778、#779）也會用，但現在沒有第二個使用方，依 F5 先留在 `task-new/` 底下，等第二個使用方實作時再搬到 `frontend/src/components/`。本單**不新增共用原語**：用到的原語都已存在。

```text
StepTwoCard                                   沿用 label-config/step-two-card.tsx（修改：卡片底部加 ConfigToolsCard）
├─ PrefillStatus                              progress-bar.md：沿用 frontend/src/components/ui/progress.tsx；alert-banner.md：沿用
│                                             frontend/src/components/ui/alert.tsx；新建，放 label-config/prefill-status.tsx
│                                             （帶入讀取中、取消、失敗；原型沒有，M7）
├─ LabelConfigWorkspace                       沿用 label-config/label-config-workspace.tsx
│  ├─ LabelSettingsPanel                      沿用 settings/label-settings-panel.tsx（修改：面板清單上方掛 ItemPairNamesCard）
│  │  ├─ ItemPairNamesCard                    accordion.md 的面板外框（不可收合，不用 Accordion 原語）：
│  │  │  │                                    新建，放 settings/item-pair-names-card.tsx
│  │  │  ├─ 標題列「項目對名稱」              設計系統無（文字；外觀同面板標題列，沒有箭頭、不能點）
│  │  │  └─ 兩個名稱輸入框                    input.md：沿用 frontend/src/components/ui/input.tsx；
│  │  │                                       欄位標籤沿用 frontend/src/components/ui/label.tsx
│  │  ├─ OutputTypeAccordion                  沿用 settings/output-type-panel.tsx
│  │  │  └─ ConfigField                       沿用 settings/config-field.tsx（修改：多標籤「標籤選項」改派 TaxonomyTreeField）
│  │  │     └─ TaxonomyTreeField              設計系統無（樹狀編輯器）：新建，放 settings/taxonomy-tree-field.tsx
│  │  │        ├─ TaxonomyTreeRow             設計系統無：新建，放 settings/taxonomy-tree-row.tsx
│  │  │        │  ├─ 展開收合鈕               button.md：沿用 frontend/src/components/ui/button.tsx（原型 `.taxonomy-disclosure` → `neutral-outline` 加 `xs`，M1）
│  │  │        │  ├─ 葉節點顏色               color-dot.md 沒有選色形態：新建，放 settings/taxonomy-color-input.tsx（原生 `input[type=color]`，照原型）
│  │  │        │  ├─ 分支圖示                 Lucide `Folder`（照原型）
│  │  │        │  ├─ 顯示名稱、識別碼         input.md：沿用 frontend/src/components/ui/input.tsx
│  │  │        │  ├─ 收合時的子節點數         badge.md：沿用 frontend/src/components/ui/badge.tsx（中性樣式；原型 `.taxonomy-child-count`）
│  │  │        │  └─ 五顆結構操作鈕           button.md：沿用 frontend/src/components/ui/button.tsx（原型 `.taxonomy-action-btn` → `neutral-outline` 加 `xs`，M1）
│  │  │        ├─ 驗證錯誤                    input.md 的 `.field-error`：沿用 frontend/src/components/field-error.tsx
│  │  │        ├─ 播報區（視覺隱藏）           設計系統無：在 taxonomy-tree-field.tsx 內，`aria-live="polite"`
│  │  │        ├─ 「新增根標籤」              button.md：沿用 button.tsx（原型 `.add-row-btn`，對照 `neutral-outline` 加 `xs`、虛線框）
│  │  │        └─ TaxonomyDeleteDialog        modal.md：沿用 frontend/src/components/ui/dialog.tsx；
│  │  │                                       新建，放 settings/taxonomy-delete-dialog.tsx（`role="alertdialog"`）
│  │  └─ StepTwoBlocker                       沿用 settings/step-two-blocker.tsx（修改：加入設定內容區的兩個條件）
│  └─ LabelPreviewPanel                       沿用 preview/label-preview-panel.tsx
│     ├─ GenericInputBlock                    沿用 preview/generic-input-block.tsx（修改：項目對小標讀名稱卡）
│     └─ OutputPreview                        沿用 preview/output-preview.tsx（修改：外包 BypassArea）
│        ├─ BypassArea                        設計系統無（停用區塊的外框）：新建，放 preview/bypass-area.tsx
│        │  └─ BypassToggle                   chip.md 的 G-50 `.chip`：沿用 preview/answer-chip.tsx，
│        │                                    加 bypass 形態（虛線框、方形勾選記號，原型 `.chip--bypass`）；
│        │                                    列外框新建，放 preview/bypass-toggle.tsx
│        ├─ EntityRelationPreview             設計系統無：新建，放 preview/entity-relation-preview.tsx（整合預覽；
│        │  │                                 實體部分沿用 entity-recognition-preview.tsx 的零件，關係部分沿用 relation-preview.tsx）
│        │  ├─ 標題「整合預覽」               設計系統無（文字）
│        │  ├─ SpanText、AnswerChip、MarkedSpanList  沿用 preview/ 既有零件
│        │  ├─ 分隔線                         divider.md：沿用 frontend/src/components/ui/separator.tsx
│        │  └─ 兩個 BypassToggle（帶名稱前綴）同上
│        ├─ RelationPreview                   沿用 preview/relation-preview.tsx（修改：實體由帶入提供、唯讀高亮、非實體提示）
│        │  └─ RelationEntityNotice           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（`info` 變體，clarification Q5）；
│        │                                    新建，放 preview/relation-entity-notice.tsx（Q7，原型沒有，見 wireframe）
│        ├─ MultiLabelPreview                 沿用 preview/multi-label-preview.tsx（修改：一層勾選換成 TaxonomySelector）
│        │  └─ TaxonomySelector               設計系統無對應規格（MASTER.md:97 已記 popover 沒有規格檔）：
│        │     │                              沿用 frontend/src/components/ui/popover.tsx；新建，放 preview/taxonomy-selector.tsx
│        │     ├─ 已選標籤                    設計系統無（原型 `.taxonomy-selected-path`）：新建，放 preview/taxonomy-selected-tag.tsx；
│        │     │                              移除鈕 button.md：沿用 button.tsx（`ghost` 只放圖示，M1）
│        │     ├─ 觸發鈕                      設計系統無（外觀同輸入框，原型 `.taxonomy-selector-trigger`）：在 taxonomy-selector.tsx 內
│        │     ├─ 標題與關閉鈕                關閉鈕 button.md：沿用 button.tsx（原型 `.taxonomy-selector-close` → `neutral-outline` 加 `xs`，M1）
│        │     ├─ 搜尋框                      input.md：沿用 frontend/src/components/ui/input.tsx（`type="search"`）
│        │     ├─ 攤平的選項                  沿用 multi-label-preview.tsx 既有的勾選項（原型 `.taxonomy-preview-option`）
│        │     ├─ 搜尋不到                    empty-state.md 的 `empty-state-compact`：沿用 frontend/src/components/ui/empty.tsx 的 EmptyCompact
│        │     ├─ 上限提示（不擋）            設計系統無（欄位提示樣式，原型 `.field-hint`）：在 taxonomy-selector.tsx 內
│        │     ├─ 資料錯誤、超過最多可選數量  input.md 的 `.field-error`：沿用 frontend/src/components/field-error.tsx
│        │     └─ 播報區（視覺隱藏）           在 taxonomy-selector.tsx 內
│        ├─ SequenceTaggingPreview、EntityRecognitionPreview  沿用（修改：依帶入初始化；被拒絕的預標記列在 PrefillErrorList）
│        │  └─ PrefillErrorList               alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error 變體，同 #760 的 SpanRejection）；
│        │                                    新建，放 preview/prefill-error-list.tsx
│        └─ SingleLabelPreview、DimensionPreview、FreeTextPreview  沿用（修改：依帶入初始化、接受無法判定的清空與停用）
└─ ConfigToolsCard                            設計系統無（單一外框，原型 `.s2-layout.is-integrated-config-tools`）：
   │                                          新建，放 label-config/config-tools/config-tools-card.tsx
   ├─ 範本與上傳列                            新建，放 config-tools/template-row.tsx
   │  ├─ 列標題「從範本開始或者上傳設定檔」    設計系統無（文字）
   │  ├─ 範本按鈕（每一種已選輸出類型一顆）   button.md：沿用 button.tsx（原型 `.template-btn` → `neutral-outline` 加 `xs`、全圓角，M1）
   │  └─ 「上傳設定檔（YAML / JSON）」        button.md：同上；隱藏的原生 `input[type=file]`
   ├─ 分隔線                                  divider.md：沿用 frontend/src/components/ui/separator.tsx
   └─ ConfigEditor                            新建，放 config-tools/config-editor.tsx
      ├─ 標頭「Code」與格式切換                button.md：沿用 button.tsx（原型 `.btn.btn-ghost` → `ghost` 加 `xs`）；
      │                                       新建，放 config-tools/config-format-toggle.tsx
      ├─ 設定內容                              input.md 的 `.input-textarea`：沿用 frontend/src/components/ui/textarea.tsx
      │                                       （等寬字、`--color-code-*` 底與字，原型 `.code-editor`）
      ├─ 錯誤列                                alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error 變體；Lucide `CircleAlert`）
      └─ 「儲存」                              button.md：沿用 button.tsx（原型 `.btn.btn-secondary` → `outline`）
```

上傳與儲存結果的通知（原型 `showToast`）用 toast.md：沿用 `frontend/src/components/ui/toast.tsx`，經 `features/app-shell` 匯出的通知 store 發出（其他頁面已這樣用）。

非畫面的程式（純規則與狀態）的檔名與分工以 `system-design.md` 為準，本份只列畫面需要它們提供什麼：

| 需要                                                                  | 畫面怎麼用                                                                                             |
| :-------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| 設定與設定內容的雙向轉換（YAML、JSON）                                | 設定欄位改了 → 設定內容即時重產（S73）；按「儲存」→ 解析、檢查、整份套用或整份不套用（S74、S75、S112） |
| 設定內容的解析錯誤與檢查錯誤，帶位置                                  | 錯誤列的文字（clarification Q8：語法錯誤寫行與字，結構錯誤寫輸出類型與欄位路徑，一次只顯示第一筆）     |
| 階層樹的檢查（併入 #760 的 `validate-label-config.ts`，三個入口共用） | 樹下方的驗證錯誤、播報、StepTwoBlocker 的第一筆                                                        |
| 從資料集帶入的結果與資料錯誤清單（列、欄、原因）                      | 各預覽的初始值、多標籤的資料錯誤、PrefillErrorList                                                     |
| 設定內容區的「有錯」「有未儲存的改動」                                | `step-two-conditions.ts` 的替身 `NO_SETTINGS_EDITOR` 換成真的值；「下一步」與 StepTwoBlocker           |

### 共用層異動

本單**不動** `frontend/src/components/`、`frontend/src/lib/`、`frontend/src/app/`：用到的原語（`button`、`input`、`label`、`badge`、`textarea`、`alert`、`separator`、`dialog`、`popover`、`empty`、`toast`、`progress`、`field-error`）都已存在，用法在原語既有的變體與尺寸之內。`AnswerChip` 的 bypass 形態加在 feature 內的 `preview/answer-chip.tsx`。

`design/system/` 的文件異動（屬實作階段的 `tasks.md`，clarification「交給後續產出」）：

| 位置                                                               | 異動                                                                                                                                                              | 依據              |
| :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------- |
| `design/system/components/button.md`「與前端 `Button` 變體的對照」 | 依 clarification Q20 補上 `.template-btn`、`.taxonomy-action-btn`、`.taxonomy-disclosure`、`.taxonomy-selector-close`、已選標籤移除鈕的對照列，「一致程度」照實寫 | clarification Q20 |
| `design/system/design-gaps.md`                                     | 依 clarification Q21 登記一條：`task-new.html:1707` 刪除分支確認點遮罩會關，與 UXC-10 相反                                                                        | clarification Q21 |

`design/system/tokens/` 不動。

## 資料來源

| 區塊                                                               | operationId                                                                                                                                                                                                                                                                                                        | 查詢參數                     | 快取鍵／失效時機                                                                                                                    |
| :----------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| 整頁權限、輸出類型名稱                                             | `getTaskCreationOptions`（沿用）                                                                                                                                                                                                                                                                                   | 無；語言走 `Accept-Language` | 沿用 #759：鍵帶介面語言，每次掛載都重讀。沒有 mutation                                                                              |
| 每一種輸出類型的設定宣告（欄位、預設值、檢查規則）                 | 同上的 `categories[].outputTypes[].settings`（沿用）                                                                                                                                                                                                                                                               | —                            | 同上                                                                                                                                |
| 範本按鈕的範本內容（Q8）                                           | 同上的 `settings.template`（api-contract 新增）：一份完整的設定片段，每一種 0 或 1 份；`null` 時以 `fields[].default` 組出的預設設定當範本；不保留跨類型的組合範本（clarification Q6）。按鈕文字由本份「文案」組                                                                                                   | —                            | 同上                                                                                                                                |
| 帶入用的形狀宣告（接受的資料形狀、要種出的設定欄位）               | 同上的 `settings.prefill`（`shapes`、`seeds`；api-contract 新增）；整合模式的實體來源是 `settings.entitySource`（`key`、`outputType`）；單獨使用時的唯讀實體只取關係識別那一欄三元組的兩端（clarification Q2）。形狀**辨識**在 Worker，形狀**對應**依宣告，一欄只在恰好對到一種已選類型時帶入（clarification Q11） | —                            | 同上                                                                                                                                |
| 帶入的資料（所有紀錄的輸出欄位彙總、第一筆的完整預標記、資料錯誤） | 無 HTTP。進第二步時為每個檔案排一個 Worker `prefill` 工作，從使用者的 `File` 重讀，只讀用途是輸出的欄位（輸入欄位只回長度）；回 `PrefillFileSummary`，頁面依檔案順序合併、依 `settings.prefill` 對到輸出類型並種出設定（api-contract §帶入的資料不經 API）                                                         | —                            | 不進 TanStack Query；結果與「已帶過」的依據（`prefill.basis`）放 `task-new-draft-store`。讀取中的進度與工作狀態沿用第一步讀檔的佇列 |
| 預覽用的第一筆（輸入文字等）                                       | 無。沿用 #760 第一步 Worker 的「第一筆預覽」檢視                                                                                                                                                                                                                                                                   | —                            | 沿用 #760                                                                                                                           |
| 第二步的設定（含階層樹、無法判定開關、項目對名稱、實體來源記錄）   | 無。建立任務時才送（#762）                                                                                                                                                                                                                                                                                         | —                            | 放 `task-new-draft-store`                                                                                                           |
| 設定內容區的草稿與格式                                             | 無                                                                                                                                                                                                                                                                                                                 | —                            | 放 `task-new-draft-store`（要跟著「上一步」與切頁籤保留，見「狀態管理」）                                                           |
| 上傳的設定檔                                                       | 無。只在瀏覽器讀成文字                                                                                                                                                                                                                                                                                             | —                            | 讀完即放進設定內容區草稿                                                                                                            |

## 狀態管理

| 狀態             | 放哪裡                                  | 內容                                                                                                                                                                                                             |
| :--------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 伺服器狀態       | TanStack Query                          | 建立選項（沿用）                                                                                                                                                                                                 |
| URL 狀態         | 無                                      | 理由同 #759                                                                                                                                                                                                      |
| 跨掛載的頁面內容 | `task-new-draft-store.ts`（沿用並擴充） | 加存：多標籤的樹與最多可選數量、項目對名稱、關係識別的實體來源記錄（整合模式才有）、帶入的狀態（讀取中、完成、取消、失敗）與「已帶過」的依據、設定內容區的草稿文字、目前格式、是否有未儲存的改動、最後一次的錯誤 |
| 純 UI 狀態       | 元件本地 state                          | 樹節點的展開收合；選擇器的開關、搜尋字；預覽上的試標（沿用 #760：不保留）；**無法判定的勾選狀態**                                                                                                                |

**無法判定的勾選屬試標**，和 #760 的試標一樣放元件本地、不進 store：

- 它只影響預覽（§無法判定 第 2–5 條），任務設定裡存的是面板上的「允許無法判定」開關，不是勾選狀態。
- 切走頁籤或回第一步再回來時，預覽重新初始化，勾選一併清掉。這同時滿足第 6 條「重新上傳或移除資料集 → 勾選一併重設」（S130）。

**設定內容區的草稿放 store**，不放本地：

- 規格 §什麼時候才能離開第二步 第 3 條與補充條要求「不自動丟掉他的改動」。切頁籤或按「上一步」再回來，草稿要還在。
- 「改過東西」的判斷把「有未儲存的改動」算進去（system-analysis §業務流程「中途離開或重新整理」）。

**改設定欄位時設定內容怎麼跟**（S73）：沒有未儲存的改動時，設定內容即時重產；有未儲存的改動時不覆寫草稿（§設定檔工具 補充條「不會自動覆寫」）。範本與上傳都只載入設定內容區草稿；有未儲存的改動時不另確認，直接取代草稿並維持「有未儲存的改動」（clarification Q3）。

不需要全域 store：理由同 #760。

## 第二步各區塊

### 設定檔工具卡

位在第二步卡片裡、兩欄工作區之下，一個外框（規格 §設定檔工具 第 1 條；原型 `.s2-layout.is-integrated-config-tools`）。由上而下：

1. **範本與上傳列**：
   - 左邊是列標題「從範本開始或者上傳設定檔」，右邊是一排按鈕，空間不夠時換行（原型 `justify-content: space-between`、`flex-wrap`）。
   - 按鈕依序是每一種已選輸出類型的範本按鈕（依第一步的勾選順序，與面板序號一致），最後是「上傳設定檔（YAML / JSON）」。
   - 範本按鈕每種一顆，文字「套用預設範本：{輸出類型名稱}」（clarification Q6）。點了之後**只載入設定內容區**：切到目前格式、內容換成那一份範本、標成「有未儲存的改動」、「儲存」可點，**不套用**到設定欄位；有未儲存的改動時不另確認，直接取代草稿（clarification Q3，與原型直接套用不同，E9）。
   - 上傳只收 `.yaml`、`.yml`、`.json`，上限 1 MB，超過不讀並發 error 通知（clarification Q15）；讀成文字後放進設定內容區、切到對應格式、標成「有未儲存的改動」、「儲存」可點，**不套用**（S78）。成功時發 success 通知「設定檔已載入，請按「儲存」套用」；副檔名不對或讀取失敗發 error 通知（照原型）。
2. **分隔線**。
3. **設定內容**：
   - 標頭左邊小標「Code」，右邊兩顆格式鈕「YAML」「JSON」，目前格式的那顆粗體並帶 `aria-pressed="true"`。
   - 下面是可編輯的設定內容，固定高度 240px、可往下拉高、等寬字（原型 `.code-editor` 在工具卡裡的高度）。
   - 有錯時，內容下方出現一條錯誤列（紅框紅底、左邊 Lucide `CircleAlert`），內容保留（S75）。錯誤要指得出位置（E6）：語法錯誤「第 {行} 行第 {字} 字：{原因}」，結構與階層樹錯誤「{輸出類型名稱} › {欄位路徑}：{原因}」，樹節點以識別碼指出；一次只顯示第一筆（clarification Q8）。設定內容改了 `input_type` 或輸出類型集合時以 `selection_mismatch` 擋下並指出位置，內容區不能改第一步的選擇（clarification Q14）。
   - 最下方「儲存」靠右（原型 `.code-actions`）。沒有未儲存的改動時停用。
   - 按「儲存」：
     - 解析與檢查都過 → 整份套用到設定欄位（S74），未儲存旗標清掉、錯誤列消失，發 success 通知「Code 設定已同步」，預覽依新設定重新初始化。
     - 任何一項不過 → 不套用任何部分、保留最後一份有效設定（S112、S160、S161），錯誤列顯示，內容留著。
     - 讀進帶舊參考答案鍵的設定 → 依 #760 的規則移除並補說明預設值，然後照常套用（S153）；帶序列標註「允許重疊標記」→ 判為錯誤（S150）。
   - **有未儲存的改動時不能切換格式**（S170）。兩顆格式鈕改 `aria-disabled="true"`（保留焦點）加前端 Button 的停用外觀，並以 `aria-describedby` 連到「請先儲存 Code 內容」（clarification Q22；原型只是不理會點擊、外觀不變，M3）。
4. **與「下一步」的關係**（§什麼時候才能離開第二步 第 2、3 條）：設定內容有錯或有未儲存的改動時，「下一步」停用。StepTwoBlocker 依 #760 clarification Q1 顯示第一筆，有未儲存的改動時是「請先儲存 Code 內容」（S76，#760 已裁定的原型文案）。

### 項目對名稱卡

- 只在輸入類型是項目對時出現，放在面板清單**上方**（第 1、8 條；S136、S139）。
- 外框和輸出類型面板一樣，標題列「項目對名稱」，**沒有箭頭、不能收合**，標題列不是按鈕（原型 `.item-pair-labels-header`，hover 不變色）。
- 內容是兩個單行欄位，由上而下「項目一名稱」「項目二名稱」，各佔整寬（第 2 條）。
- 預設值是第一步兩個輸入欄位的原始名稱；沒有可用的輸入欄位時是「句子 A」「句子 B」（第 3、4 條；S168）。
- 打字時預覽的對應小標即時跟著變（第 5 條；S137）。清成空白時，**輸入框照樣是空的**，預覽那一側的小標退回預設值，另一側不變（第 6 條；S138）。
- 換資料集、重新上傳或改了欄位用途後，兩欄重新初始化（第 7 條；S140）。

### 階層標籤樹

取代 #760 的一層清單（#760 M3）。在多標籤面板的「標籤選項」欄位裡。

- **外框**：白底、`--color-border` 框、`--radius-lg` 的一塊，`role="tree"`，以「標籤分類樹」命名。根層節點之間有淡分隔線；子層向右縮一格、左側一條垂直線（原型 `.taxonomy-children`）。
- **節點列**（桌面由左而右）：
  1. 展開收合鈕（只有分支才有；Lucide `ChevronDown`，收合時轉 −90°），葉節點這格留白。
  2. 葉節點是顏色方塊（可點開選色，原生選色器）；分支是 Lucide `Folder` 圖示，**不能設顏色**（第 4 條）。
  3. 顯示名稱輸入框；分支收合時右側多一顆子節點數徽章。
  4. 識別碼輸入框（等寬字、平時沒有框，hover 時才有）。
  5. 五顆操作鈕：「新增子標籤至」（`Plus`）、「在後方新增同層標籤」（`CornerDownRight`）、「上移」（`ArrowUp`）、「下移」（`ArrowDown`）、「刪除」（`Trash2`）。滑鼠停在列上或焦點在列內時才顯示；觸控裝置一直顯示（原型 `.taxonomy-node-actions`）。
- 樹下方是「新增根標籤」（虛線框，沿用 #760 清單新增鈕的樣式）。
- **規則**：
  - 新增的節點名稱「新標籤」、識別碼自動產生、葉節點顏色依色盤輪替；新增後焦點移到新節點（照原型）。
  - 給葉節點加第一個子節點 → 它變成分支、顏色移除、預覽上已選的保留（第 4 條；S109）。
  - 第一個節點的「上移」、最後一個的「下移」停用；到第 8 層時「新增子標籤至」停用（原型）。
  - 刪除沒有子節點的節點直接刪（第 8 條；S111）；含子節點的先跳確認視窗（第 7 條；S110）。
  - 刪掉的分支裡有預覽已選的節點 → 選取一併移除（第 9 條；S167）。焦點移到前一個看得到的節點或它的上一層：有上一層時移到上一層，沒有上一層時移到同層的前一個（照原型，Ready gate 落差 8 認定符合規格）。兩者都沒有（刪的是第一個根節點）時，有後一個節點就移到它（同原型），樹空了就移到「新增根標籤」（clarification Q9；原型焦點落空，E8、M5）。
  - 三個上限（8 層、500 個節點、各 100 字）與空值、識別碼重複、子節點無效、沒有根節點、分支設了顏色，都用同一套檢查（第 11、12 條；S112、S160）。不合規時樹下方顯示錯誤（照原型的 `.field-error`），並保留最後一份有效設定。手動編輯碰到上限時，新增動作不執行並播報（E7）。
  - 名稱與識別碼輸入框**不設 `maxlength`**：超過 100 字時保留內容並顯示錯誤，比照 #760 的 E3（說明欄位）。原型設了 `maxLength = 100`；規格 §卡控機制 該列要「一起擋下」，第 12 條要求三個入口同一套規則，設定內容與帶入都不可能被 `maxlength` 擋，手動編輯也要能看到同一個錯誤。這是與原型的差異，列在「待維護者確認」M4（clarification Q23）。
- **鍵盤**（第 6 條）：焦點在節點上時，上／下移動，右展開或進入第一個子節點，左收合或回上一層，Home／End 跳到第一個與最後一個看得到的節點。整棵樹只有一個 Tab 停點（roving tabindex），節點內的輸入框與按鈕照常 Tab。
- **播報**（第 10 條；E7）：新增、刪除、驗證結果、碰到上限都寫進樹的 `aria-live="polite"` 區。文案見「文案」（clarification Q10）。

### 刪除分支確認

- `role="alertdialog"` 的確認視窗：標題「刪除標籤分支？」，說明「將一併刪除此分支與其 {n} 個子節點，此操作無法復原。」，按鈕「取消」與「刪除」（第 7 條；S110）。
- 開啟時焦點在「刪除」（原型 `:6218`、UXC-10）；Esc 取消；關閉後焦點回到觸發的刪除鈕，刪除成功則依上一節的焦點規則移動。
- 點遮罩**不關**，照 UXC-10（clarification Q21；原型 `task-new.html:1707` 會關，M2）。

### 階層選擇器（多標籤預覽）

取代 #760 的一層勾選。由上而下：

1. 已選標籤：一排藥丸，**只顯示節點名稱**（第 19 條；S108），右側 Lucide `X` 移除鈕，移除鈕的可存取名稱是「移除 {完整路徑}」。
2. 觸發鈕：整寬、外觀同輸入框，左邊「選擇標籤」或「已選 {n} 個 — 選擇標籤」，右邊 `ChevronDown`；`aria-haspopup="dialog"`、`aria-expanded`。
3. 有資料錯誤或預標記超過最多可選數量時，觸發鈕下方一行錯誤字（照原型 `.field-error-msg`）；「最多可選數量」大於可選節點總數時，一行灰色不擋的提示（第 22 條；S166）。
4. 選擇器面板（Popover，非 modal）：
   - 開在觸發鈕正下方、與觸發鈕同寬、最高 `min(70vh, 480px)`，內容可捲；面板是這一區最上層、不透明，蓋住後方含無法判定勾選在內的一切（04-02 §多選階層標籤 第 4 條，供 #778 沿用）。
   - 頂端固定區（第 20 條）：標題「選擇階層標籤」與右側關閉鈕（`X`），下面是搜尋框。
   - 清單攤平所有層級，以縮排表達階層，每層縮 16px、最多縮 80px（第 14 條；S104）。每個節點一個方形勾選框加名稱，選上層不連動下層（第 15 條；S105）。可存取名稱是完整路徑（第 16 條；S107）。
   - 搜尋比對節點名稱與它的上層名稱（第 13 條）；沒有結果時顯示「找不到符合的標籤。」（EmptyCompact）。
   - 選了一個之後面板保持開啟，焦點留在剛操作的勾選框，捲動位置不變，播報「已新增 {名稱}，共已選 {n} 個」（第 17 條；S106）。
   - 到達最多可選數量時，其餘未選的變成不可選（`aria-disabled`、降低不透明度），已選的仍可取消（第 21 條；S113）。0 代表不限（S114）。
   - 關閉方式：Esc、關閉鈕、再點觸發鈕、點面板外（第 18 條）。用 Esc 或關閉鈕關掉時焦點回觸發鈕。
5. **≤480**：面板改成貼在視窗底部的整寬面板，上緣圓角 `--radius-xl`、頂端一條把手、最高 78vh，選項列加高到 44px（`task-new.html:192`–`:196`）。不加遮罩（照原型）。

### 整合預覽

同時選實體辨識與關係識別時，兩塊預覽合併成一塊（第 1 條；S96），佔實體辨識在固定先後裡的位置（兩者本來就相鄰，#760 E2 的先後不受影響）。取代 #760 M7。由上而下（原型 `renderAbsaUnifiedPreview`）：

1. 標題「整合預覽」（S172）。
2. 可圈選的原文，實體以該類型顏色加底線；目前的反白同時可給實體或關係用（第 2 條）。
3. 「實體類型」標題與一排類型 chip（互動同 #760 的實體辨識預覽）。
4. 有實體時：「已標記實體」與清單。
5. 分隔線。
6. 關係區：「關係類型」標題與操作說明、狀態列、步驟鈕、錯誤說明、「已建立的三元組」與清單（同 #760 的關係識別預覽）。
7. 底部虛線上緣的一列，兩個無法判定勾選：「實體辨識：無法判定 (Bypass)」「關係識別：無法判定 (Bypass)」（§無法判定 第 7 條；S127）。

面板那一側：關係識別的面板標題下有「依賴：實體辨識」（第 3 條，#760 已做）。整合模式從完全沒有預標記的狀態也能開始標（第 8 條）。取消實體辨識後回到單獨模式，已建的三元組留著（第 7 條；S100）——依 clarification Q24，「三元組留著」指取消實體辨識時不連帶清掉關係識別的設定與帶入的三元組；預覽上的試標照 #760 跨步驟不保留，S100 以設定內容驗。

### 只選關係識別

- 原文上的既有實體是**唯讀高亮**，沒有實體類型 chip、實體清單或任何建立刪除的控制項（S94）；預覽沒有內層的「關係識別預覽」標題（S174）。取代 #760 M12。
- 選到不是既有實體的文字時，錯誤說明「該選取不是資料中的既有實體，請選取已高亮的實體」（S95；#760 已列的原型文案）。
- **資料集沒有既有實體時**（Q7；S182），預覽上多一塊提示（原型沒有，E2）。依 clarification Q5：放在關係識別預覽原文上方，Alert `info`，純文字指路，不加回第一步的按鈕。「既有實體」是關係識別那一欄三元組的兩端，不讀用途不是輸出的欄位（clarification Q2）。判斷只看預覽用的那一筆（第一筆），與 clarification Q12 的檢查範圍一致：第一筆的關係識別那一欄沒有任何三元組時出現提示：

```text
 標記預覽
 ┌──────────────────────────────────────────────────────┐
 │ ┌──────────────────────────────────────────────────┐ │
 │ │ (i) 關係識別需要資料集裡已有實體才能建立關係。     │ │  ← RelationEntityNotice
 │ │     若要自己標出實體，請回到第一步同時選擇          │ │    Alert info
 │ │     「實體辨識」。                                │ │    （clarification Q5）
 │ └──────────────────────────────────────────────────┘ │
 │ 原文（沒有任何高亮）                                  │
 │ ──────────────────────────────────────────────────── │
 │ 關係類型   在上方文字中反白選取後，依序按下按鈕…      │
 │ [E1: —] [Rel: —] [E2: —]           目前選取：（無）   │
 │ (E1/Arg1) (Relation) (E2/Arg2) (退回) (新增)          │
 │ 已建立的三元組                                        │
 │ （尚無三元組，請從上方新增）                          │
 │ - - - - - - - - - - - - - - - - - - - - - - - - - - - │
 │ [□ 無法判定 (Bypass)]                                │
 └──────────────────────────────────────────────────────┘
```

不擋「下一步」（Q7「不擋下建立任務」）。

### 無法判定勾選

取代 #760 M8。

- 每一種輸出類型的預覽區塊**底部**一列，上緣是 1px 虛線，列內一個勾選鈕「無法判定 (Bypass)」：虛線框、`--color-ink-muted` 字、左邊方形記號，`aria-pressed` 表示狀態（原型 `.chip--bypass`）。面板的「允許無法判定」開著才出現，預設開（第 1、2 條；S123）。
- 勾了 → 那一塊其他控制項清空並停用：降低不透明度、不能點、不在 Tab 順序裡（`inert`），勾選鈕本身仍可點；輸入文字與其他輸出類型不受影響（第 4 條；S124）。
- 自由文字只停用作答區，輸入區說明與輸入內容照樣讀得到（§八種輸出類型的預覽互動 第 12 條；S156）。
- 取消勾選 → 那一塊像第一次載入一樣重新初始化，帶入的預標記重新套用（第 5 條；S125）。
- 在面板把開關關掉 → 勾選鈕消失、勾選狀態清除、預覽重新初始化（第 3 條；S126）。
- 整合預覽：勾實體辨識的 → 整區（含關係建構器）清空停用（第 8 條；S128）；勾關係識別的 → 只停用關係區，實體不動（第 9 條；S129）。
- 停用的區塊以 `aria-disabled="true"` 標示，並由勾選鈕的 `aria-controls` 指向它。

### 從資料集帶入

- 帶入只取用途是**輸出**的欄位（警示框；Hard Rule 6）；只選關係識別時的實體來源是關係識別那一欄三元組的兩端（clarification Q2）。換資料後重新帶入，覆蓋上次帶入的值（clarification Q4）。一欄只在恰好對到一種已選輸出類型時帶入，對不上或對到多個就不帶入、不顯示錯誤（clarification Q11）。
- 帶入後的設定直接出現在面板上（單一標籤的選項、多標籤的樹、多維度的維度與範圍、關係識別的語意類型標籤），預覽依實際值落位（第 1–7 條；S131–S134）。畫面沒有「已帶入」的標記（原型沒有）。
- 語意類型認不出時標籤列維持空的，三元組列沒有類型徽章與選單（第 7 條；S101、S102 的畫面那一半）。
- **資料錯誤**（第 4 條；S158、S159）：擋下那一種輸出類型的帶入，在它的預覽裡、觸發鈕下方顯示錯誤，指出哪一列的哪一欄（E4）：「第 {列} 列「{欄名}」：{原因}」，列號從 1 起算、跨檔連續（clarification Q7）。原型只在多標籤顯示這類錯誤，本份照原型位置。
- **預標記超過最多可選數量**（S157，clarification Q1）：不裁掉；「下一步」不能點，原因即時顯示在設定面板最下方的 StepTwoBlocker，資料錯誤併入同一份問題清單、排在設定問題之後（只顯示第一筆，同 #760 Q1）。多標籤預覽觸發鈕下方照原型另有一行同樣的錯誤；原型 `validateStep2` 也擋這一條，差別只在列號（E4）。
- **預標記位置超出原文**（S162）：那一筆被拒，其餘照常載入，不擋前進。被拒的列在那一型預覽原文下方的錯誤清單，每筆一行（原型文字「預標記 offset ({起}, {迄}) 超出文本範圍，已略過該筆。」）。只檢查預覽用的那一筆（clarification Q12），所以不寫列號。
- **合法但落在顯示範圍之外的預標記**（system-design 技術決定第 7 列交本份定）：預覽原文超過顯示上限（單一項目 500 字、項目對每塊 300 字）會截斷並加「…」（#760），起訖位置合法、但落在截斷處之後的預標記照樣保留在設定與預覽狀態裡，不算拒絕；它**只列在已標記清單**（序列標註的「已標記清單」、實體辨識的「已標記實體」、關係識別的三元組清單），原文上不畫高亮，也不另加說明。
- **項目對的位置**：輸入類型是項目對時，預標記的位置只對到第一個輸入欄位那一段（維護者 2026-12-15，規格缺口 #1079）；超出那一段長度的照 S162 拒絕。

### 帶入讀取中、取消與失敗

原型的帶入是同步的，沒有這三種狀態；api-contract 定了帶入要在進第二步時另排 Worker 工作重讀檔案（多個大檔時要花和第一步讀檔差不多的時間），所以前端一定會經過這三種狀態。以下整段依 clarification Q25 採本份草案；原型沒有，列在「待維護者確認」M7。

- **讀取中**：
  - 第二步卡片標題之下、兩欄工作區之上，一條 PrefillStatus：一行說明「正在從資料集帶入預設值…」加整寬進度條（沿用第一步檔案列的 Progress，依佇列回報的進度）；以 `role="status"` 播報開始與完成。
  - 讀取中「下一步」不能點（帶入結果可能擋下前進）；StepTwoBlocker 這時只顯示「正在從資料集帶入預設值，請稍候」，不列設定問題。
  - 讀取中設定面板、預覽與設定檔工具卡維持預設值但**唯讀**（`inert` 加降低不透明度），避免讀完時帶入的結果蓋掉剛手改的內容，或手改的內容讓帶入整份不套用。「取消」「上一步」照常可用。
  - 沒有輸出欄位、或已經帶過（`prefill.basis` 相同）時，不出現這個狀態。
- **取消**：讀取中點「上一步」、換資料集、或離開這一頁時，工作被取消（沿用第一步佇列的取消）。畫面不顯示任何訊息；下次進第二步時因為還沒帶過，重新開始讀取。
- **換資料後重帶**（clarification Q4）：換了資料集、資料列來源或欄位用途，下次進第二步再走一次讀取中，讀完覆蓋上次帶入的值。
- **失敗**（檔案讀不出來、Worker 回的訊息驗不過）：
  - PrefillStatus 換成一條 error Alert「無法從資料集帶入預設值，已改用預設設定。」，留在同一位置直到離開第二步；設定與預覽解除唯讀、用預設值，「下一步」依其餘條件判斷（帶入失敗不擋前進，clarification Q25）。
  - 不加「重試」（clarification Q25；原型沒有這個控制項）。
- **彙總超出預算**：api-contract 判為**資料錯誤**，不是讀取失敗，照上一節「資料錯誤」的位置與寫法呈現。
- **完成**：PrefillStatus 消失（不留「已帶入」標記，原型沒有），設定與預覽換成帶入結果，焦點不移動。

## 畫面狀態

| 狀態                     | 呈現                                                                                                                                                                                                                                                                                                                                               |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading                  | 第二步不取 HTTP 資料：建立選項在進頁時已讀好（沿用 #759 的整頁骨架）。**帶入讀取中**：卡片標題下的 PrefillStatus（說明加進度條），設定、預覽與工具卡唯讀，「下一步」不能點（clarification Q25，見「帶入讀取中、取消與失敗」）。讀上傳的設定檔是本機讀檔，沒有載入畫面                                                                              |
| error                    | 建立選項讀取失敗：沿用 #759 的載入失敗面板與「重試」。設定檔副檔名不對或讀取失敗：error 通知（不自動消失，UXC-07）。設定內容解析或檢查失敗：工具卡內的錯誤列。帶入的資料錯誤：該型預覽內的錯誤字與 PrefillErrorList。帶入讀取失敗：卡片標題下的 error Alert，改用預設設定、不擋前進（clarification Q25）。帶入被取消：不顯示訊息，下次進第二步重讀 |
| empty                    | 頁面層沒有空狀態（一定有已選的輸出類型）。區塊層：搜尋不到標籤 → 「找不到符合的標籤。」；沒有已選標籤 → 觸發鈕寫「選擇標籤」、上方沒有藥丸；樹沒有任何節點 → 只有「新增根標籤」與錯誤「請至少新增一個標籤。」；只選關係識別而沒有既有實體 → Q7 提示；設定內容永遠有內容（由設定產生），沒有空狀態                                                  |
| 無權限（`isAccessLoss`） | 沿用 #759：切回時失權，內容區只畫頁籤內的無權限畫面，保留的內容（含設定內容區草稿）先留著，頁籤關掉才清                                                                                                                                                                                                                                            |
| 欄位被遮蔽               | 沒有：建立者看自己上傳的資料與自己定的設定，沒有被遮蔽的欄位，也沒有唯讀角色                                                                                                                                                                                                                                                                       |
| 表單驗證錯誤             | 面板欄位與階層樹：沿用 #760 的阻擋訊息（設定面板最下方、只顯示第一筆、`aria-describedby` 加 `aria-invalid`），樹另有自己的錯誤字。設定內容：工具卡內的錯誤列。項目對名稱清空不是錯誤（退回預設）                                                                                                                                                   |
| 送出中                   | 第二步沒有送出。「儲存」是本機同步動作，不需要防重複點；按一次後未儲存旗標清掉、「儲存」立刻停用                                                                                                                                                                                                                                                   |

### 測試集答案不外露（Hard Rule 6）

能到達這一頁的只有建立者。本單新增的畫面守住：

- 帶入只讀用途是輸出的欄位；用途是「不使用」、背景或輸入的欄位不會變成預填、標籤選項、語意類型或實體來源（警示框；system-analysis 給 planner 的負向 Scenario）。只選關係識別時的實體也只取關係識別那一欄三元組的兩端（clarification Q2）。
- 設定內容與範本只含設定，不含任何資料列的值以外的東西；帶入產生的標籤名稱來自建立者自己指定的輸出欄位。
- 試標與無法判定勾選只是元件本地的畫面狀態，不寫進設定。

## 版面與控制項對照

斷點寫實際寬度（brand.md：共用 767／768，task-new 自己的 1100 與 480）：

- 桌面 1470：寬於 1100，兩欄並排。
- 桌面 1024：768 到 1100 之間，兩欄上下排。
- 手機 390：≤480，階層樹與選擇器換成窄版。

原型視圖寫 `design/system/handoff/manifest.json` 的 ID。第二步是 `task-management/task-new#state-step2`，下表簡寫 `#state-step2`，括號寫重現方式；刪除確認是 `#modal-taxonomy-delete`。

| 區塊         | 視窗寬度  | 原型視圖                                                                             | 畫面狀態 | 可驗證的預期                                                                                                                                                                                                                                                                                                                                                      | 例外   |
| :----------- | :-------- | :----------------------------------------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 設定檔工具卡 | 桌面 1470 | `#state-step2`（選單一標籤與序列標註）                                               | 已載入   | 1. 兩欄工作區之下、卡片內有一個外框，框內沒有再包第二層框；2. 第一列左邊「從範本開始或者上傳設定檔」，右邊同一行依序「單一標籤」與「序列標註」各一顆範本按鈕、最後是「上傳設定檔（YAML / JSON）」；3. 第一列之下一條分隔線，再下來是「Code」與靠右的「YAML」「JSON」；4. 設定內容之下「儲存」靠右、停用                                                           | E1；M1 |
| 設定檔工具卡 | 桌面 1024 | 同上                                                                                 | 已載入   | 1. 工具卡在預覽之下、佔滿卡片內容寬；2. 範本按鈕放不下時換到下一行，不超出外框                                                                                                                                                                                                                                                                                    | 無     |
| 設定檔工具卡 | 手機 390  | 同上                                                                                 | 已載入   | 1. 列標題在上、按鈕換行排在下；2. 設定內容佔滿寬度，頁面沒有橫向捲軸                                                                                                                                                                                                                                                                                              | 無     |
| 設定內容     | 桌面 1470 | `#state-step2`（選單一標籤）                                                         | 編輯     | 1. 在面板改一個標籤名稱，設定內容立刻出現新名稱；2. 在設定內容改一個標籤名稱：「儲存」變可點、「下一步」停用、設定面板最下方出現「請先儲存 Code 內容」，面板的值還沒變；3. 此時「YAML」「JSON」是停用外觀，點「JSON」格式與內容都不變，聚焦時讀得到「請先儲存 Code 內容」；4. 按「儲存」：面板的值更新、「儲存」停用、「下一步」恢復、右下出現「Code 設定已同步」 | M3     |
| 設定內容     | 桌面 1470 | `#state-step2`（選序列標註）                                                         | 錯誤     | 1. 在設定內容加上序列標註的 `allow_overlapping: true` 按「儲存」：下方出現紅色錯誤列，內容原樣留著，面板沒有多出「允許重疊標記」；2. 錯誤列寫得出是哪一個輸出類型與哪一個欄位，例「序列標註 › allow_overlapping：…」；3. 打一個語法錯誤按「儲存」，錯誤列是「第 {行} 行第 {字} 字：…」                                                                            | E6     |
| 上傳設定檔   | 桌面 1470 | `#state-step2`（選單一標籤）                                                         | 上傳     | 1. 上傳 `.json`：格式切到「JSON」、內容換成檔案內容、「儲存」可點、面板的值沒變、右下出現「設定檔已載入，請按「儲存」套用」；2. 上傳 `.txt`：出現錯誤通知，設定內容不變                                                                                                                                                                                           | 無     |
| 範本按鈕     | 桌面 1470 | `#state-step2`（只選多標籤）                                                         | 已載入   | 1. 範本列有一顆多標籤的範本按鈕（原型此時沒有任何範本按鈕）；2. 點了之後設定內容換成那一份範本、「儲存」可點，面板的值還沒變；按「儲存」才套用                                                                                                                                                                                                                    | E1；E9 |
| 項目對名稱卡 | 桌面 1470 | `#state-step2`（輸入類型選項目對，兩個輸入欄位 `premise`、`hypothesis`，選單一標籤） | 已載入   | 1. 第一個面板之上有一張「項目對名稱」卡，外框同面板，標題列沒有箭頭、點了不收合；2. 兩欄由上而下「項目一名稱」=`premise`、「項目二名稱」=`hypothesis`；3. 把項目一改成「前提」，預覽第一塊小標立刻變「前提」；4. 清空它，預覽小標變回 `premise`，第二塊不變                                                                                                       | 無     |
| 項目對名稱卡 | 手機 390  | 同上                                                                                 | 已載入   | 1. 兩個輸入框各佔一行、整寬                                                                                                                                                                                                                                                                                                                                       | 無     |
| 項目對名稱卡 | 桌面 1470 | `#state-step2`（輸入類型單一項目）                                                   | 已載入   | 1. 沒有「項目對名稱」卡，第一個元素就是面板                                                                                                                                                                                                                                                                                                                       | 無     |
| 階層標籤樹   | 桌面 1470 | `#state-step2`（選多標籤）                                                           | 已載入   | 1. 「標籤選項」是一個有外框的樹，每個節點同一行依序是展開鈕（或空格）、顏色方塊或資料夾圖示、名稱、識別碼；2. 滑鼠移到一列，右側出現五顆操作鈕；3. 第一個根節點的「上移」停用；4. 樹下方是虛線框的「新增根標籤」                                                                                                                                                  | M1     |
| 階層標籤樹   | 桌面 1470 | 同上                                                                                 | 編輯     | 1. 對一個有顏色的葉節點按「新增子標籤至」：它的顏色方塊換成資料夾圖示、前面出現展開鈕，新節點出現在下一層並取得焦點；2. 收合那個分支：名稱旁出現子節點數；3. 焦點在節點上按右、左、Home、End，焦點照第 6 條移動；4. 把一個名稱清空，樹下方出現紅字、「下一步」停用                                                                                                | E7；M4 |
| 階層標籤樹   | 手機 390  | 同上                                                                                 | 已載入   | 1. 每個節點分兩行以上：展開鈕、顏色、名稱在第一行，識別碼與操作鈕在下面；2. 操作鈕一直看得到、每顆 36px                                                                                                                                                                                                                                                           | 無     |
| 刪除分支確認 | 桌面 1470 | `#modal-taxonomy-delete`                                                             | 開啟     | 1. 刪除有 2 個子節點的分支：出現「刪除標籤分支？」與「將一併刪除此分支與其 2 個子節點，此操作無法復原。」；2. 右下「取消」在左、「刪除」在右，焦點在「刪除」；3. Esc 關閉、分支還在；點遮罩不關；4. 刪除葉節點時不出現視窗                                                                                                                                        | M2     |
| 刪除後的焦點 | 桌面 1470 | `#state-step2`（選多標籤，樹只有兩個根節點、都沒有子節點）                           | 編輯     | 1. 刪第二個根節點：焦點移到第一個；2. 刪第一個根節點：焦點移到後一個節點；3. 刪掉最後一個節點：焦點在「新增根標籤」                                                                                                                                                                                                                                               | E8；M5 |
| 階層選擇器   | 桌面 1470 | `#state-step2`（選多標籤，樹有三層、兩個分支下各有一個 `other`）                     | 試標     | 1. 觸發鈕整寬，寫「選擇標籤」；2. 點開：面板在觸發鈕正下方、同寬，頂端是「選擇階層標籤」與關閉鈕、下面搜尋框；3. 清單攤平、逐層縮排，分支與葉節點都有勾選框；4. 勾一個分支：它的子節點沒有被勾，面板還開著、焦點在剛勾的那格；5. 兩個 `other` 各自可勾，已選藥丸各顯示「other」                                                                                   | 無     |
| 階層選擇器   | 桌面 1470 | 同上（最多可選數量 2）                                                               | 試標     | 1. 勾兩個之後，其餘選項變淡、點不動；2. 取消其中一個，其餘恢復；3. 把上限改成 99，觸發鈕下出現灰色「最多可選數量（99）大於可選節點數…」                                                                                                                                                                                                                           | 無     |
| 階層選擇器   | 桌面 1470 | 同上                                                                                 | 開啟     | 1. 選擇器蓋住下方的無法判定勾選，看不到它透出；2. 點面板外關閉；3. 按 Esc 關閉，焦點回觸發鈕                                                                                                                                                                                                                                                                      | 無     |
| 階層選擇器   | 手機 390  | 同上                                                                                 | 開啟     | 1. 面板貼在視窗底部、整寬、上緣圓角，頂端有一條把手；2. 選項每列至少 44px 高；3. 搜尋框與標題捲動時固定在頂端                                                                                                                                                                                                                                                     | 無     |
| 整合預覽     | 桌面 1470 | `#state-step2`（選實體辨識與關係識別）                                               | 已載入   | 1. 預覽只有一塊實體與關係的區塊，頂端標題「整合預覽」；2. 由上而下：原文、「實體類型」與 chip、（有實體時）「已標記實體」、分隔線、「關係類型」與建構器、「已建立的三元組」；3. 底部虛線之下有兩顆勾選「實體辨識：無法判定 (Bypass)」「關係識別：無法判定 (Bypass)」                                                                                              | 無     |
| 整合預覽     | 桌面 1470 | 同上                                                                                 | 試標     | 1. 圈一段點實體類型 → 成為實體；圈同一段點「E1/Arg1」→ 成為關係草稿的 E1；2. 勾「實體辨識：無法判定」→ 實體與關係兩區都變淡、清空；3. 改勾「關係識別：無法判定」→ 只有關係區變淡，實體還在                                                                                                                                                                        | 無     |
| 整合預覽     | 手機 390  | 同上                                                                                 | 已載入   | 1. 預覽在設定之下；2. 兩顆無法判定勾選放不下時換行                                                                                                                                                                                                                                                                                                                | 無     |
| 只選關係識別 | 桌面 1470 | `#state-step2`（只選關係識別，資料集有實體）                                         | 已載入   | 1. 原文上的實體有高亮，沒有「實體類型」chip 與「已標記實體」；2. 沒有「整合預覽」或「關係識別預覽」標題；3. 圈一段非實體再點「E1/Arg1」：出現「該選取不是資料中的既有實體，請選取已高亮的實體」                                                                                                                                                                   | 無     |
| 只選關係識別 | 桌面 1470 | 無（原型沒有，看本份 wireframe）                                                     | 已載入   | 1. 資料集沒有實體時，原文上方有一塊提示，說明需要資料集已有實體並指路到同時選實體辨識（原文上方的藍色 info 提示，文字見「文案」）；2. 「下一步」照樣可點                                                                                                                                                                                                          | E2     |
| 無法判定     | 桌面 1470 | `#state-step2`（選單一標籤與自由文字，自由文字有輸出欄位）                           | 試標     | 1. 兩塊預覽底部各有虛線上緣的一列與「無法判定 (Bypass)」；2. 選了 positive 後勾單一標籤的：chip 清空、變淡、點不動，自由文字不變；3. 勾自由文字的：只有作答框清空停用，說明與輸入內容照樣清楚；4. 取消勾選：作答框回到輸出欄位的值                                                                                                                                | 無     |
| 無法判定     | 桌面 1470 | 同上                                                                                 | 試標     | 1. 在單一標籤面板把「允許無法判定 (Bypass)」關掉：預覽底部那一列消失、chip 恢復可點                                                                                                                                                                                                                                                                               | 無     |
| 帶入讀取中   | 桌面 1470 | 無（原型沒有，看本份「帶入讀取中、取消與失敗」）                                     | 讀取中   | 1. 卡片標題下、兩欄之上有一行「正在從資料集帶入預設值…」與整寬進度條；2. 設定面板、預覽與工具卡變淡、點不動、Tab 進不去；3. 「下一步」停用，設定面板最下方是「正在從資料集帶入預設值，請稍候」；4. 「上一步」可點，回來後重新開始讀取                                                                                                                             | M7     |
| 帶入讀取中   | 手機 390  | 同上                                                                                 | 讀取中   | 1. 說明與進度條在設定之上、整寬；2. 頁面沒有橫向捲軸                                                                                                                                                                                                                                                                                                              | M7     |
| 帶入失敗     | 桌面 1470 | 無（原型沒有）                                                                       | 錯誤     | 1. 卡片標題下一條紅框的「無法從資料集帶入預設值，已改用預設設定。」；2. 面板是預設值、可編輯；3. 「下一步」依其餘條件可點                                                                                                                                                                                                                                         | M7     |
| 從資料集帶入 | 桌面 1470 | `#state-step2`（選單一標籤，輸出欄位值是 `pos`、`neg`）                              | 已載入   | 1. 面板「標籤選項」是 `pos`、`neg`（依出現順序），不是預設的 positive 三列；2. 預覽已選第一筆對應的那一顆                                                                                                                                                                                                                                                         | 無     |
| 從資料集帶入 | 桌面 1470 | `#state-step2`（選多標籤，第 3 列輸出欄位混用一層與巢狀）                            | 錯誤     | 1. 多標籤預覽觸發鈕下方一行紅字，「第 3 列「{欄名}」：…」；2. 標籤選項維持預設，沒有建出半棵樹                                                                                                                                                                                                                                                                    | E4     |
| 從資料集帶入 | 桌面 1470 | `#state-step2`（選多標籤，最多可選數量 2，第 4 列預選 3 個）                         | 錯誤     | 1. 「下一步」停用；2. 設定面板最下方「第 4 列「{欄名}」預選 3 個標籤，超過最多可選數量（2），請調整資料或上限。」；3. 同時有設定問題時先顯示設定問題                                                                                                                                                                                                              | E4     |
| 從資料集帶入 | 桌面 1470 | `#state-step2`（選序列標註，第一筆有一個超出原文的預標記）                           | 已載入   | 1. 原文下方一條錯誤清單，一筆一行；2. 其他預標記照常畫出；3. 「下一步」可點                                                                                                                                                                                                                                                                                       | 無     |

控制項變體與底色，依 `design/system/components/button.md` 的原型 class 對照：

| 控制項                     | 原型 class                                                                                                        | 前端變體                               | 底色                                                         | 與原型                                                                   |
| :------------------------- | :---------------------------------------------------------------------------------------------------------------- | :------------------------------------- | :----------------------------------------------------------- | :----------------------------------------------------------------------- |
| 格式鈕「YAML」「JSON」     | `.btn.btn-ghost`（inline 縮小內距與字級）                                                                         | `ghost` 加 `xs`                        | 透明                                                         | 近似（button.md：前端字色 `--color-ink`，原型 `--color-primary-strong`） |
| 「儲存」                   | `.btn.btn-secondary`                                                                                              | `outline`                              | `bg-card`（`--color-white`）                                 | 近似（button.md：原型透明底）                                            |
| 「儲存」停用               | `.btn.btn-secondary[disabled]`                                                                                    | `outline` 加 `disabled`                | `--color-slate-50`（前端對照層的 `control-disabled`）        | 同 #760 E5 的依據（frontend-skeleton clarification Q17）                 |
| 「新增根標籤」             | `.add-row-btn`                                                                                                    | `neutral-outline` 加 `xs`，框改虛線    | `bg-card`（`--color-white`）                                 | 近似（button.md，#760 M5 待維護者確認中）                                |
| 刪除確認「取消」           | `.btn.btn-secondary`                                                                                              | `outline`                              | `bg-card`（`--color-white`）                                 | 近似（button.md）                                                        |
| 刪除確認「刪除」           | `.btn.btn-danger`                                                                                                 | `destructive`                          | `--color-error`                                              | 近似（button.md：hover 不同）                                            |
| 範本按鈕、「上傳設定檔」   | `.template-btn`（白底、`--color-border` 框、`--radius-full`；hover `--color-primary-soft-bg` 底）                 | `neutral-outline` 加 `xs`、全圓角      | `bg-card`（`--color-white`）                                 | M1（clarification Q20）                                                  |
| 樹的五顆操作鈕、展開收合鈕 | `.taxonomy-action-btn`、`.taxonomy-disclosure`（28px、白底、`--color-border` 框；刪除 hover 換 `--color-error*`） | `neutral-outline` 加 `xs`、只放圖示    | `bg-card`（`--color-white`）                                 | M1（clarification Q20）                                                  |
| 選擇器關閉鈕               | `.taxonomy-selector-close`（32px、白底、`--color-border` 框）                                                     | `neutral-outline` 加 `xs`、只放圖示    | `bg-card`（`--color-white`）                                 | M1（clarification Q20）                                                  |
| 已選標籤的移除鈕           | `.taxonomy-selected-path button`（透明、無框、字色同藥丸）                                                        | `ghost`、只放圖示                      | 透明                                                         | M1（clarification Q20）                                                  |
| 無法判定勾選               | `.chip.chip--bypass`（G-50）                                                                                      | 不是 Button：AnswerChip 的 bypass 形態 | 預設透明；勾選時 `--color-ink-muted` 底、`--color-on-cta` 字 | 一致                                                                     |
| 選擇器觸發鈕               | `.taxonomy-selector-trigger`                                                                                      | 不是 Button：外觀同輸入框              | `--color-white`                                              | 一致                                                                     |

### 已核可例外

| 編號 | 區塊                   | 與原型的差異                                                                                                                                                                                   | 依據                                                                                                                                                                   |
| :--- | :--------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 範本按鈕               | 每一種已選輸出類型各有一顆範本按鈕，依勾選順序排列；原型只在剛好選「實體辨識＋關係識別」時有一顆組合範本，其餘情況沒有任何範本按鈕（`task-config.engine.js:5037`–`:5060`）                     | 規格 03-02 §設定檔工具 第 2 條、§已確認決議 Q8、S183；[#761 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/761#issuecomment-7686847213) 落差 1 |
| E2   | 只選關係識別的預覽     | 關係識別那一欄沒有任何三元組時，預覽上多一塊提示並指路到同時選實體辨識；原型沒有任何提示                                                                                                       | 規格 03-02 §已確認決議 Q7、§邊界情況「只選關係識別，資料集沒有既有實體」列、S182；同一則留言 落差 2；「既有實體」的定義依 `clarification.md` Q2（維護者 2026-12-15）   |
| E3   | 設定內容的儲存         | 先以原始內容檢查階層樹再正規化：分支帶顏色、無效的 `children` 都擋下並顯示錯誤；原型先 `normalizeTaxonomyNodes` 再驗證，分支顏色被丟掉、無效子節點被當成葉節點而通過（`:5212`、`:406`–`:426`） | 規格 03-02 §階層標籤 第 12 條、§卡控機制「階層標籤超過深度……分支被設了顏色」列、S112、S160；同一則留言 落差 3                                                          |
| E4   | 從資料集帶入的資料錯誤 | 錯誤指出實際出錯的列號（從 1 起算、跨檔連續）與欄名，路徑裡數字的段算資料錯誤；原型固定寫「資料列 1」、讀的只是第一筆，數字段被當字串放行（`:519`）                                            | 規格 03-02 §從資料集帶入 第 4 條、§卡控機制 多標籤輸出欄位那一列、S157–S159；同一則留言 落差 4                                                                         |
| E5   | 從資料集帶入的對應     | 多維度與語意類型依資料形狀對到相符的輸出欄位；原型固定讀第一個輸出欄位（`:3796`、`:3826`）。畫面差異：帶入的結果不同，版面不變                                                                 | 規格 03-02 §從資料集帶入 第 10 條；同一則留言 落差 5                                                                                                                   |
| E6   | 設定內容的錯誤列       | 結構錯誤與階層樹錯誤指出是哪一個輸出類型的哪一個欄位或節點，語法錯誤指出行與字；原型只寫籠統的一句（例「每個 output 都必須指定支援的 type。」）                                                | 規格 03-02 §設定檔工具 第 6 條、S75；同一則留言 落差 6                                                                                                                 |
| E7   | 階層標籤樹             | 驗證結果與碰到 500 節點上限都寫進 live region 播報；原型樹的錯誤只是畫面上的字，「新增同層」與「新增根標籤」碰到上限時無聲不動作（`:1068`、`:1152`）                                           | 規格 03-02 §階層標籤 第 10 條；同一則留言 落差 7                                                                                                                       |
| E8   | 刪除節點後的焦點       | **部分沿用原型**：焦點依規格第 9 條移到前一個看得到的節點或它的上一層（同原型）；刪的是第一個根節點時，有後一個節點就移到它（同原型）。與原型不同的只有樹被刪空的情形，見 M5                   | 規格 03-02 §階層標籤 第 9 條、S167；同一則留言 落差 8（以規格為準）；規格沒有答案的第一個根節點情形由 `clarification.md` Q9 補上                                       |
| E9   | 範本按鈕的套用方式     | 點範本只載入設定內容區草稿、按「儲存」才套用；有未儲存的改動時直接取代草稿、維持「有未儲存的改動」。原型點範本直接套用到設定欄位並丟掉草稿（`renderTemplateBtns`）                             | 規格 03-02 §設定檔工具 第 3 條與補充條「不會自動覆寫」；`clarification.md` Q3（維護者 2026-12-15）                                                                     |

### 待維護者確認

主 session 依維護者 2026-11-25 的概括授權，在 `clarification.md`（abe98462）代為決定。不擋合併，在 PR 本文與 issue 留言列出，維護者事後確認。

| 編號 | 區塊                   | 與原型的差異                                                                                                                                                                                                                                                                                                                               | 偏離原型的理由                                                                                                                    | 裁定者與日期                              |
| :--- | :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------- |
| M1   | 五種沒有對照的按鈕     | `.template-btn` → `neutral-outline` 加 `xs`、全圓角；`.taxonomy-action-btn`、`.taxonomy-disclosure`、`.taxonomy-selector-close` → `neutral-outline` 加 `xs`、只放圖示（刪除鈕 hover 是 `--color-primary`，原型是 `--color-error`）；已選標籤的移除鈕 → `ghost`、只放圖示。底色 `bg-card`，原型的 `.template-btn` 也是白底但框與 hover 不同 | `button.md` 沒有這幾個原型樣式的對照，前端不得自造按鈕（F5），只能選最接近的既有變體；對照列在實作時補進 `button.md`              | 主 session，clarification Q20，2026-12-15 |
| M2   | 刪除分支確認           | 點遮罩不關；原型點遮罩會關（`task-new.html:1707`）                                                                                                                                                                                                                                                                                         | UXC-10 要破壞性確認點遮罩不關，任務列表的刪除確認已因 G-45 照做；原型這一處違反同一份約定，差異登記到 `design-gaps.md`            | 主 session，clarification Q21，2026-12-15 |
| M3   | 設定內容的格式鈕       | 有未儲存的改動時兩顆格式鈕是停用外觀（`aria-disabled`）並連到「請先儲存 Code 內容」；原型只是不理會點擊、外觀不變                                                                                                                                                                                                                          | 外觀不變時使用者不知道為什麼切不了，讀螢幕也讀不到原因                                                                            | 主 session，clarification Q22，2026-12-15 |
| M4   | 階層樹的名稱與識別碼   | 輸入框不設 `maxlength`，超過 100 字保留內容並顯示錯誤；原型設 `maxLength = 100`，打不出第 101 字                                                                                                                                                                                                                                           | 規格要三個入口用同一套規則擋下，設定內容與帶入不受 `maxlength` 限制，手動編輯也要看到同一個錯誤；比照 #760 E3                     | 主 session，clarification Q23，2026-12-15 |
| M5   | 刪除節點後的焦點       | 樹被刪空時焦點移到「新增根標籤」；原型焦點落空                                                                                                                                                                                                                                                                                             | 規格的兩個目標（前一個節點、上一層）都不存在時，這是唯一不讓焦點落空的去處                                                        | 主 session，clarification Q9，2026-12-15  |
| M6   | 範本按鈕               | 不保留原型的「實體辨識＋關係識別」組合範本，兩者各一顆，各自的範本                                                                                                                                                                                                                                                                         | 一種一顆可以由宣告產生，不需要跨輸出類型的特例（Hard Rule 5）                                                                     | 主 session，clarification Q6，2026-12-15  |
| M7   | 帶入讀取中、取消與失敗 | 新增三種狀態：讀取中的說明與進度條、設定預覽工具卡唯讀、「下一步」不能點；取消不顯示訊息；失敗顯示 error Alert 並改用預設設定、不加「重試」。原型的帶入是同步的，沒有這些狀態                                                                                                                                                              | api-contract 定了帶入在進第二步時另排 Worker 工作重讀檔案，前端一定會經過這三種狀態；讀取中唯讀是為了不讓帶入結果蓋掉剛手改的內容 | 主 session，clarification Q25，2026-12-15 |

Q5（Q7 提示的位置與 `info` 變體）、Q7、Q8、Q10、Q12、Q15 定的是原型沒有的文案、上限與互動細節，畫面本身已由 E2、E4、E6、E7 涵蓋，不另列。

## clarification 決議

本份原列的 U1–U6 與引用 system-analysis 的 SA-1–SA-13 都已由 `clarification.md`（abe98462）定案，本份沒有未決問題。下表只寫落在本份的哪裡。

| 原題                         | clarification | 決議                                                                                                                           | 落在本份                                         |
| :--------------------------- | :------------ | :----------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| SA-1（S157 的阻擋）          | Q1            | 「下一步」不能點，原因即時顯示在設定面板最下方；設定問題先於資料問題，同一份清單                                               | 「從資料集帶入」、版面對照 S157 列               |
| SA-2（Q7 提示）              | Q5            | 預覽原文上方，Alert `info`，純文字指路                                                                                         | 「只選關係識別」、wireframe、文案                |
| SA-3（既有實體的來源）       | Q2            | 關係識別那一欄三元組的兩端                                                                                                     | 「只選關係識別」、「從資料集帶入」、Hard Rule 6  |
| SA-4（範本）                 | Q6            | 一種一顆，沒有範本的類型用預設設定，不保留組合範本                                                                             | 「設定檔工具卡」、資料來源、E1、M6               |
| SA-5（範本與上傳的套用）     | Q3            | 都只載入草稿，按「儲存」才套用；有未儲存改動時直接取代                                                                         | 「設定檔工具卡」、狀態管理、E9                   |
| SA-6（資料錯誤文字）         | Q7            | 「第 {列} 列「{欄名}」：{原因}」，列號跨檔連續                                                                                 | 「從資料集帶入」、文案                           |
| SA-7（設定內容錯誤）         | Q8            | 行與字；輸出類型 › 欄位路徑；只顯示第一筆                                                                                      | 「設定檔工具卡」、文案                           |
| SA-8（刪第一個根節點的焦點） | Q9            | 後一個節點；樹空了到「新增根標籤」                                                                                             | 「階層標籤樹」、E8、M5                           |
| SA-9（播報）                 | Q10           | 原型句子加「已刪除「{名稱}」與底下 {n} 個子標籤。」；另兩句與 S106、S166 的既有句子重複，每個事件只用一句（S106、S166 的句子） | 文案                                             |
| SA-10（換資料後重帶）        | Q4            | 重帶並覆蓋上次帶入的值                                                                                                         | 「進入、離開與返回」、「帶入讀取中、取消與失敗」 |
| SA-11（形狀對到多種類型）    | Q11           | 只在恰好對到一種時帶入，不顯示錯誤                                                                                             | 「從資料集帶入」、資料來源                       |
| SA-12（S162 範圍）           | Q12           | 只檢查預覽那一筆，文字沿用原型                                                                                                 | 「從資料集帶入」、文案                           |
| SA-13（語言切換）            | Q13           | 逐欄判斷                                                                                                                       | 無畫面控制項                                     |
| 技術 3（內容區改第一步）     | Q14           | 不能，`selection_mismatch` 擋下並指出位置                                                                                      | 「設定檔工具卡」、文案                           |
| 技術 5（上傳上限）           | Q15           | `.yaml`、`.yml`、`.json`，1 MB                                                                                                 | 「設定檔工具卡」、文案                           |
| U1（按鈕變體）               | Q20           | 採本份草案                                                                                                                     | 變體表、元件樹、M1                               |
| U2（刪除確認點遮罩）         | Q21           | 點遮罩不關，登記 design-gap                                                                                                    | 「刪除分支確認」、M2                             |
| U3（格式鈕）                 | Q22           | `aria-disabled` 加停用外觀並連到原因                                                                                           | 「設定檔工具卡」、M3                             |
| U4（樹的 maxlength）         | Q23           | 不設                                                                                                                           | 「階層標籤樹」、M4                               |
| U5（S100 的驗法）            | Q24           | 以設定內容驗，不以試標驗                                                                                                       | 「整合預覽」                                     |
| U6（帶入的三種狀態）         | Q25           | 採本份草案，失敗的英文依 Q25                                                                                                   | 「帶入讀取中、取消與失敗」、M7、文案             |

## 文案

namespace：`taskNew`（沿用），放在 `labelConfig.*` 底下。出處欄：「原型」是原型既有字句；「規格」是規格逐字；「Qn」是 `clarification.md` 定的字；「本份（P3）」是 clarification 沒有逐字給、本份依同一題的決議與既有英文語氣補上的字，比照 #760 的做法由主 session 一併確認。

| 用途                           | 中文                                                                                                                                                                                                  | 英文                                                                                                                                                                                                                                           | 出處                                                                                        |
| :----------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| 工具卡列標題                   | 從範本開始或者上傳設定檔                                                                                                                                                                              | Start from a template or upload a config file                                                                                                                                                                                                  | 中文原型；英文本份（P3）                                                                    |
| 範本按鈕                       | 套用預設範本：{輸出類型名稱}                                                                                                                                                                          | Apply default template: {name}                                                                                                                                                                                                                 | Q6                                                                                          |
| 上傳鈕                         | 上傳設定檔（YAML / JSON）                                                                                                                                                                             | Upload config (YAML / JSON)                                                                                                                                                                                                                    | 中文原型、規格；英文本份（P3）                                                              |
| 設定內容標頭                   | Code                                                                                                                                                                                                  | Code                                                                                                                                                                                                                                           | 原型（兩種語言相同）                                                                        |
| 設定內容的可存取名稱           | YAML / JSON 設定                                                                                                                                                                                      | YAML / JSON config                                                                                                                                                                                                                             | 中文原型；英文本份（P3）                                                                    |
| 儲存                           | 儲存                                                                                                                                                                                                  | Save                                                                                                                                                                                                                                           | 規格；英文本份（P3）                                                                        |
| 上傳成功                       | 設定檔已載入，請按「儲存」套用                                                                                                                                                                        | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 範本載入                       | 範本已載入，請按「儲存」套用                                                                                                                                                                          | Template loaded. Click "Save" to apply.                                                                                                                                                                                                        | 本份（P3），比照上傳成功的句型（Q3 定範本也要按「儲存」）                                   |
| 儲存成功                       | Code 設定已同步                                                                                                                                                                                       | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 上傳格式不對                   | 設定檔格式錯誤，請上傳 YAML / YML / JSON                                                                                                                                                              | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 上傳超過上限                   | 設定檔超過 1 MB 上限                                                                                                                                                                                  | Config file exceeds the 1 MB limit                                                                                                                                                                                                             | 本份（P3），比照原型「檔案超過 200 MB 上限」（Q15）                                         |
| 上傳讀取失敗                   | 讀取設定檔失敗，請重試                                                                                                                                                                                | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 設定內容語法錯誤               | 第 {行} 行第 {字} 字：{原因}                                                                                                                                                                          | Line {line}, column {col}: {reason}                                                                                                                                                                                                            | Q8                                                                                          |
| 設定內容結構錯誤               | {輸出類型名稱} › {欄位路徑}：{原因}                                                                                                                                                                   | {output type} › {path}: {reason}                                                                                                                                                                                                               | Q8                                                                                          |
| 內容區改了第一步的選擇         | 輸入類型與輸出類型要和第一步一致                                                                                                                                                                      | Input and output types must match Step 1.                                                                                                                                                                                                      | 本份（P3），取原型「input_type 必須與第一步設定一致。」的意思並涵蓋輸出類型（Q14）          |
| 未儲存的阻擋                   | 請先儲存 Code 內容                                                                                                                                                                                    | Please save code changes before continuing                                                                                                                                                                                                     | 原型（#760 已裁定）                                                                         |
| 項目對名稱卡                   | 項目對名稱；項目一名稱；項目二名稱                                                                                                                                                                    | Item pair labels；Item 1 label；Item 2 label                                                                                                                                                                                                   | 規格；英文原型                                                                              |
| 項目對預設                     | 句子 A；句子 B                                                                                                                                                                                        | Sentence A；Sentence B                                                                                                                                                                                                                         | 規格；英文原型                                                                              |
| 樹的可存取名稱                 | 標籤分類樹                                                                                                                                                                                            | Label taxonomy                                                                                                                                                                                                                                 | 原型                                                                                        |
| 新增根標籤                     | 新增根標籤                                                                                                                                                                                            | Add root label                                                                                                                                                                                                                                 | 原型                                                                                        |
| 新節點名稱                     | 新標籤                                                                                                                                                                                                | New label                                                                                                                                                                                                                                      | 原型                                                                                        |
| 名稱與識別碼提示               | 顯示名稱；node_id                                                                                                                                                                                     | Display name；node_id                                                                                                                                                                                                                          | 原型                                                                                        |
| 操作鈕名稱                     | 新增子標籤至 {名稱}；在後方新增同層標籤 {名稱}；上移 {名稱}；下移 {名稱}；刪除 {名稱}                                                                                                                 | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 展開收合鈕名稱                 | 收合 {名稱}；展開 {名稱}，含 {n} 個子標籤                                                                                                                                                             | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 顏色名稱                       | 顏色：{名稱}                                                                                                                                                                                          | Color for {name}                                                                                                                                                                                                                               | 原型                                                                                        |
| 樹的驗證錯誤                   | 請至少新增一個標籤。／標籤樹不可超過 500 個節點。／每個節點都需要 ID 與顯示名稱。／節點 ID 與名稱不得超過 100 字。／節點 ID 必須在整棵樹中唯一。／標籤樹深度不可超過 8 層。／只有葉節點可以設定顏色。 | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 樹的驗證錯誤（原型沒有的一句） | 子節點必須是節點清單。                                                                                                                                                                                | Children must be a list of nodes.                                                                                                                                                                                                              | 本份（P3）；「沒有根節點」即樹是空的，沿用「請至少新增一個標籤。」                          |
| 樹的播報                       | 已新增根標籤。／已新增子標籤。／已新增同層標籤。／已刪除標籤。／已達標籤樹限制。                                                                                                                      | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 刪除分支的播報                 | 已刪除「{名稱}」與底下 {n} 個子標籤。                                                                                                                                                                 | Deleted "{name}" and its {n} child labels.                                                                                                                                                                                                     | Q10；只用在刪除含子節點的分支，刪除葉節點仍是「已刪除標籤。」；英文本份（P3）               |
| 刪除確認                       | 刪除標籤分支？；將一併刪除此分支與其 {n} 個子節點，此操作無法復原。；取消；刪除                                                                                                                       | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 選擇器                         | 選擇標籤；已選 {n} 個 — 選擇標籤；選擇階層標籤；關閉標籤選擇器；搜尋標籤名稱（含上層分類）；可選標籤；找不到符合的標籤。；移除 {完整路徑}                                                             | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 選擇器播報                     | 已新增 {名稱}，共已選 {n} 個；已移除 {名稱}，共已選 {n} 個（S106 的句子；Q10 的「已選「{名稱}」，共選 {n} 個。」不另用）                                                                              | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 上限提示（不擋）               | 最多可選數量（{n}）大於可選節點數（{m}），視為不限。（S166 的句子，顯示在觸發鈕下方並由播報區讀出；Q10 的「…視同不限。」不另用）                                                                      | 原型英文                                                                                                                                                                                                                                       | 原型                                                                                        |
| 資料錯誤（通用）               | 第 {列} 列「{欄名}」：{原因}                                                                                                                                                                          | Row {row}, column "{column}": {reason}                                                                                                                                                                                                         | Q7                                                                                          |
| 超過最多可選數量               | 第 {列} 列「{欄名}」預選 {n} 個標籤，超過最多可選數量（{max}），請調整資料或上限。                                                                                                                    | Row {row}, column "{column}" preselects {n} labels, exceeding max selections ({max}). Adjust the data or the limit.                                                                                                                            | Q7 的列欄寫法套用原型句子                                                                   |
| 資料錯誤的原因                 | 混用扁平與階層標籤格式／路徑裡有不是字串的段／同一個識別碼出現在不同上層之下／路徑沒有從根開始／對不上任何一條完整路徑／不重複的值超過 500 個                                                         | mixes flat and hierarchical label formats／has a path segment that is not a string／has the same ID under different parents／has a path that does not start at a root／has a path that matches no full path／has more than 500 distinct values | 第一句原型；其餘規格 §從資料集帶入 第 4 條、Q18；英文本份（P3），接在 Q7 的「{reason}」位置 |
| 預標記位置超出                 | 預標記 offset ({起}, {迄}) 超出文本範圍，已略過該筆。                                                                                                                                                 | 原型英文                                                                                                                                                                                                                                       | 原型（Q12）                                                                                 |
| 整合預覽標題                   | 整合預覽                                                                                                                                                                                              | Unified preview                                                                                                                                                                                                                                | 規格；英文原型                                                                              |
| 實體區                         | 實體類型；已標記實體                                                                                                                                                                                  | Entity Type；Entity List                                                                                                                                                                                                                       | 原型（#760 已有）                                                                           |
| 非實體提示                     | 該選取不是資料中的既有實體，請選取已高亮的實體                                                                                                                                                        | Selection is not an existing entity — select a highlighted entity                                                                                                                                                                              | 原型（#760 已列）                                                                           |
| Q7 提示                        | 關係識別需要資料集裡已有實體才能建立關係。若要自己標出實體，請回到第一步同時選擇「實體辨識」。                                                                                                        | Relation Identification needs entities already in the dataset. To mark entities yourself, go back to Step 1 and also select Entity Recognition.                                                                                                | Q5                                                                                          |
| 帶入讀取中                     | 正在從資料集帶入預設值…                                                                                                                                                                               | Filling in defaults from the dataset…                                                                                                                                                                                                          | Q25（採本份草案）                                                                           |
| 帶入讀取中的阻擋               | 正在從資料集帶入預設值，請稍候                                                                                                                                                                        | Filling in defaults from the dataset. Please wait.                                                                                                                                                                                             | Q25（採本份草案）                                                                           |
| 帶入失敗                       | 無法從資料集帶入預設值，已改用預設設定。                                                                                                                                                              | Couldn't fill defaults from the dataset; using the default settings.                                                                                                                                                                           | Q25                                                                                         |
| 無法判定                       | 無法判定 (Bypass)；{輸出類型名稱}：無法判定 (Bypass)                                                                                                                                                  | Unable to determine (Bypass)；{name}: Unable to determine (Bypass)                                                                                                                                                                             | 規格；原型 `BYPASS_WORDING`                                                                 |

## 元件與 design token

只用 `design/system/tokens/tokens.css` 的語意名稱，經 `src/styles/theme.css` 的對照層取用；不寫色碼與自訂間距。原型寫 `--color-text-soft` 的地方，前端讀 `--color-ink-muted`（#760 clarification P4）。原型寫死的 `color-mix(in srgb, var(--color-primary) 12%, transparent)` 焦點環，前端用既有的 focus ring。資料色（葉節點顏色的預設色盤）來自 `design/system/tokens/data-palette.css` 的 `--data-entity-N`，只在 feature 元件裡使用；使用者自選的葉節點顏色是任務資料，照原值畫（`color-dot.md`）。

| 用途                   | 語意 token                                                                                                                                                             |
| :--------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工具卡外框             | `--color-white` 底、`--color-border` 框、`--radius-md`、內距 `--space-md`                                                                                              |
| 範本與上傳列           | 列下緣 `--color-border` 分隔線；列與設定內容之間 `--space-md`                                                                                                          |
| 列標題、「Code」       | `--text-label` 字級、600 字重、`--color-ink-muted`                                                                                                                     |
| 設定內容               | `--color-code-bg` 底、`--color-code-fg` 字、`--font-mono`、`--color-border-control` 框、`--radius-md`；焦點 `--color-primary`                                          |
| 錯誤列                 | 沿用 Alert error：`--color-error-bg` 底、`--color-error-border` 框、`--color-error` 字、`--radius-md`                                                                  |
| 項目對名稱卡           | 沿用面板外框：`--color-border`、`--radius-md`；標題列 `--color-slate-50` 底、`--color-ink` 600 字重（hover 不變）                                                      |
| 樹外框                 | `--color-white` 底、`--color-border` 框、`--radius-lg`                                                                                                                 |
| 樹的節點列             | hover `--color-slate-50`；焦點 2px `--color-primary` 外框；子層引導線 `--color-border`                                                                                 |
| 樹的輸入框             | `--color-border-control` 框、`--radius-sm`、`--text-label`；識別碼 `--font-mono`、`--color-ink-muted`、平時透明框                                                      |
| 分支圖示、子節點數徽章 | 圖示 `--color-ink-muted`；徽章 `--color-slate-50` 底、`--color-border` 框、`--radius-full`                                                                             |
| 葉節點顏色方塊         | 該節點的顏色（任務資料）、`--radius-sm`                                                                                                                                |
| 選擇器觸發鈕           | `--color-white` 底、`--color-border-control` 框、`--radius-md`；hover 與焦點 `--color-primary` 框                                                                      |
| 已選標籤藥丸           | `--color-primary-soft-bg` 底、框是 `--color-primary` 45% 混 `--color-border`（照原型 `color-mix`）、`--color-primary-strong` 字、`--radius-full`                       |
| 選擇器面板             | `--color-white` 底、`--color-border` 框、`--radius-lg`、`--shadow-xl`、`--z-dropdown`；頂端固定區下緣 `--color-border`；≤480 上緣 `--radius-xl`、把手 `--color-border` |
| 選擇器選項             | hover `--color-slate-50`；勾選框 `--color-border-control`，勾選時 `--color-primary` 底、`--color-on-cta` 勾；停用降低不透明度                                          |
| 上限提示               | `--text-label`、`--color-ink-muted`（原型 `.field-hint`，`task-new.html:61`；04-02 §多選階層標籤 第 7 條：沿用既有欄位提示）                                           |
| 無法判定列             | 上緣 1px 虛線 `--color-border`；勾選鈕 `--color-ink-muted` 虛線框與字，勾選時 `--color-ink-muted` 底、`--color-on-cta` 字                                              |
| 停用的預覽區塊         | 降低不透明度，不另立顏色                                                                                                                                               |
| 整合預覽標題           | `--text-caption`、700 字重、`--color-ink`                                                                                                                              |
| Q7 提示                | 沿用 Alert `info`（clarification Q5）：`--color-info-bg`、`--color-info-border`、`--color-info`                                                                        |
| 預標記錯誤清單         | 沿用 Alert error                                                                                                                                                       |
| 刪除確認               | 沿用 Dialog：`--color-white`、`--color-border`、`--radius-lg`、`--z-modal`                                                                                             |
| 過場                   | `--dur-fast`；`prefers-reduced-motion` 時展開鈕不轉動畫、操作鈕不淡入                                                                                                  |

圖示一律 Lucide：

- 樹：`ChevronDown`（展開收合）、`Folder`（分支）、`Plus`（新增子標籤、新增根標籤）、`CornerDownRight`（新增同層）、`ArrowUp`、`ArrowDown`、`Trash2`
- 選擇器：`ChevronDown`（觸發鈕）、`X`（關閉、移除已選）、`Check`（勾選框）
- 無法判定：`Check`（方形記號）
- 工具卡錯誤列：`CircleAlert`
- Q7 提示：`Info`

## 響應式與 a11y

**斷點**：共用 767／768（brand.md）；task-new 自己的 1100（兩欄改上下，沿用 #760）與 480（樹與選擇器的窄版）。

| 項目         | 桌面 >1100                                                  | 桌面 768–1100    | 手機 481–767                                                       | ≤480                                                                                   |
| :----------- | :---------------------------------------------------------- | :--------------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 工具卡       | 兩欄之下、整寬；範本列標題與按鈕同一行                      | 同左，按鈕可換行 | 同左                                                               | 同左                                                                                   |
| 項目對名稱卡 | 面板清單之上                                                | 同左             | 同左                                                               | 同左                                                                                   |
| 樹的節點列   | 展開、顏色、名稱、識別碼、操作鈕同一行；操作鈕 hover 才出現 | 同左             | 識別碼與操作鈕移到第二行，操作鈕靠右（`task-new.html:182`–`:183`） | 名稱、識別碼、操作鈕各一行，操作鈕靠左可換行、每顆 36px，子層縮排減半（`:186`–`:191`） |
| 選擇器面板   | 觸發鈕正下方、同寬                                          | 同左             | 同左                                                               | 貼視窗底的整寬面板                                                                     |
| 無法判定列   | 一行                                                        | 同左             | 可換行                                                             | 可換行                                                                                 |

**a11y**：

- 工具卡：格式鈕用 `aria-pressed`；設定內容以「YAML / JSON 設定」命名，錯誤列以 `aria-describedby` 連到設定內容並設 `aria-invalid`，錯誤列本身 `role="alert"`。「儲存」停用用原生 `disabled`。上傳鈕觸發隱藏的檔案輸入，檔案輸入本身不在 Tab 順序裡。
- 項目對名稱卡：標題是文字不是按鈕；兩個輸入框各有 `<Label htmlFor>`。
- 樹：`role="tree"`／`treeitem`／`group`，分支帶 `aria-expanded`，`aria-level` 標層級；roving tabindex；每顆操作鈕有含節點名稱的可存取名稱（第 5 條）；播報區 `aria-live="polite"`；驗證錯誤 `role="alert"`。
- 刪除確認：`role="alertdialog"`、`aria-labelledby` 指標題、`aria-describedby` 指說明；焦點困在視窗內；關閉後焦點回觸發鈕。
- 選擇器：觸發鈕 `aria-haspopup="dialog"`、`aria-expanded`；面板 `role="dialog"` 以「選擇階層標籤」命名；選項是 `role="checkbox"`，`aria-checked`、到上限時 `aria-disabled`；選項的可存取名稱是完整路徑；播報區 `aria-live="polite"`。
- 無法判定：勾選鈕 `aria-pressed`，`aria-controls` 指向它停用的區塊；停用區塊 `aria-disabled="true"` 加 `inert`。
- 對比：狀態色都用語意 token；葉節點顏色只是輔助，名稱一定有文字。
