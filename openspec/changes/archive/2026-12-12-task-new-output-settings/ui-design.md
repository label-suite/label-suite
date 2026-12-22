# UI Design

> **狀態更正（2026-12-22）**：本文寫「待維護者確認」的項目已經裁定，結果與依據見下方「已核可例外」與「照原型修正」兩節。

規格 03-02 新增任務第二步「標記設定檔」的前端結構：把 #759 留下的第二步骨架換成真的第二步，包括標記設定與標記預覽的版面、每一種輸出類型的設定面板、預覽的共通規則、八種預覽互動，以及「下一步」什麼時候能點。路由、頁首、進度指示、操作列、工作頁籤的保留與離開確認都沿用 #759（`openspec/changes/archive/2026-12-12-task-new-basics/ui-design.md`），這一份只寫第二步新增或改變的部分。

畫面長相以 `design/prototype/pages/task-management/task-new.html` 的第二步（`:341`–`:385`）為準，加上 `task-config.css`、`task-config.engine.js`、`task-config.data.js`。元件與狀態以 `design/system/` 為準。這一份不重新設計畫面，只寫前端照著做的結構與狀態。

依據與限制：

- **G1、G2 以規格為準**，原型不動。G1 是離開第二步的檢查，G2 是預覽的先後。依據是 [#760 Ready gate 通過留言](https://github.com/label-suite/label-suite/issues/760#issuecomment-7644103997)，裡面記錄了維護者 2026-12-12 的確認。兩項都列在「已核可例外」。
- **規格沒有逐字定義的文案沿用原型**，依據同一則留言。原型也沒有的字句標「本份提案」，由主 session 依 clarification Q11 採用，列在「待維護者確認」M1。
- **G3 已由 clarification Q14 決定**：S47 的下游那一半移交 #779，§清單標題 第 6 條移交 #775。本單只做第二步預覽的對話串呈現，不掛 S47。
- `system-analysis.md` 的 11 題待決與本份原列的 U1–U7，已由 `clarification.md`（ad7731fc）Q1–Q18、P1–P6 定案，見文末「clarification 決議」。本份沒有未決問題。
- 資料來源以 `api-contract.md` 為準：`getTaskCreationOptions` 的每一種輸出類型多了 `settings`。預覽的資料讀第一步 Worker 的「第一筆預覽」檢視（P1）。
- 不改 `design/prototype/` 與 `design/system/tokens/`。

## Prototype 對照

| 畫面                 | prototype 來源                                                                                                                                                                                                                                                                                                                                                                                                                             | 規格編號                                                                                                                    | 說明                                                                                                                              |
| :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| 第二步卡片與兩欄版面 | 視圖 `task-management/task-new#state-step2`：`task-new.html:341`–`:352`、`:363`–`:367`，`syncStep2Layout`（`task-config.engine.js:3723`），`.s2-primary-workspace.is-settings-first-preview`（`task-config.css:32`–`:38`），`@media (max-width: 1100px)`（`task-new.html:198`）                                                                                                                                                            | 03-02 §標記設定與標記預覽的版面 第 1–4、6 條與補充條；S143、S214                                                            | 已選輸出類型時，「標記設定」與「標記預覽」兩欄並排，視窗 ≤1100 時改上下排列                                                       |
| 設定檔工具卡         | `task-new.html:354`–`:385`（`.s2-layout.is-integrated-config-tools`）                                                                                                                                                                                                                                                                                                                                                                      | 03-02 §標記設定與標記預覽的版面 第 5 條；§設定檔工具（屬 #761）                                                             | 本單不畫，屬 #761（M6）                                                                                                           |
| 每一種輸出類型的面板 | `buildOutputAccordion`（`task-config.engine.js:624`）、`renderOutputTypeFields`（`:1196`）、`buildRegressionDimensionSettings`（`:730`），欄位定義在 `OUTPUT_TYPE_REGISTRY`（`task-config.data.js:158`–`:390`）與 `BYPASS_FIELD`（`:392`）                                                                                                                                                                                                 | 03-02 §每一種輸出類型的設定欄位 第 1–9 條、設定欄位表與補充條；S70–S72、S92、S93、S118、S119、S151、S152                    | 版面基準。多標籤本單只做一層清單，樹狀編輯屬 #761（M3）                                                                           |
| 預覽的共通部分       | `updateAnnotationPreview`（`task-config.engine.js:4667`–`:4860`）                                                                                                                                                                                                                                                                                                                                                                          | 03-02 §標記預覽的共通規則 第 1–10 條與補充條；S79–S86、S173                                                                 | 先後順序依規格（E2）；有資料集但輸入值是空的時候照規格不顯示範例文字（E4）                                                        |
| 八種預覽互動         | `renderSpanTaggingPreview`（`:3301`）、`renderSpanOnlyPreview`（`:3483`）、`renderRelationTripleOnlyPreview`／`renderAbsaUnifiedPreview`（`:3677`、`:2488`）、`buildRelationStateMachine`（`:2067`）、`renderSingleLabelPreview`（`:2883`）、`renderMultiLabelPreview`（`:2913`）、`renderSingleDimPreview`（`:3193`）、`renderMultiDimPreview`（`:1886`）、`createRegressionSliderControl`（`:1746`）、`renderFreeTextPreview`（`:3600`） | 03-02 §八種輸出類型的預覽互動 互動表、第 1–11 條與補充條；S87–S91、S101、S102、S115–S117、S120、S122、S154、S155、S163–S165 | 版面基準。整合預覽屬 #761（M7）；預填只做自由文字（M9）；底部的「無法判定」勾選屬 #761（M8）                                      |
| 第二步的阻擋訊息     | `validateStep2`（`task-new.html:1038`–`:1117`）、`#errSchema`（`:367`）、`revalidateCurrentStep`（`:1139`）                                                                                                                                                                                                                                                                                                                                | 03-02 §什麼時候才能離開第二步、§卡控機制 第二步各列；S76、S77、S144–S149                                                    | 原型裡「下一步」停用後訊息叫不出來，和第一步的 `bannerError` 情況相同。出現時機依 clarification Q1。G1 的三項檢查依規格補上（E1） |
| 階層標籤刪除確認     | 視圖 `task-management/task-new#modal-taxonomy-delete`                                                                                                                                                                                                                                                                                                                                                                                      | 03-02 §階層標籤的編輯與選取（屬 #761）                                                                                      | 本單不做                                                                                                                          |

## 頁面與路由

| 路由                                | 頁面                                                                  | 對應的規格                                                                                 | 需要的角色                                                                           |
| :---------------------------------- | :-------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| `/task-management/task-new`（不變） | `TaskNewPage`（不變）。第二步在同一頁，`TaskNewView` 依目前步驟換卡片 | 03-02 §設定標記方式 全部六個本單小節；§業務流程「設定標記方式」；07-02 §切換頁籤與狀態還原 | 不變：平台成員或系統管理員，而且「建立新任務」那一格開著（後端判斷）。任務角色不適用 |

網址上的狀態不變，仍然**沒有查詢條件**。第二步的設定和第一步的內容一樣只放在本頁的記憶體 store，不進網址，也不進頁籤層（#759 決議 4、5、10）。

### 進入、離開與返回（第二步）

照 `docs/specs/03-task-management/index.mdx` §Logic Flow 與 03-02 §業務流程「設定標記方式」：

| 情境                                         | 依據                                                    | 畫面行為                                                                                                                                             |
| :------------------------------------------- | :------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第一步過關，點「下一步」                     | §業務流程「填完基本資料」主流程第 3 步                  | 同一頁換成第二步卡片，捲到頁頂（減少動態時不做平滑捲動），焦點移到卡片標題「標記設定檔」。設定沿用 store 裡的內容；第一次進來的輸出類型用它的預設值  |
| 第二步點「上一步」                           | §業務流程「設定標記方式」A2                             | 回到第一步，第一步的內容與第二步的設定都留著。焦點移到第一步卡片標題                                                                                 |
| 回第一步改了輸出類型，再進第二步             | system-analysis §這次包含「第二步只移除被取消的那幾種」 | 留下的輸出類型保留原本的設定；新加的用預設值；被取消的設定丟掉。面板順序與序號依第一步目前的勾選順序                                                 |
| 第二步三個條件都成立，點「下一步」           | §業務流程「設定標記方式」主流程第 2 步                  | 依 clarification Q7（M10）：進第三步骨架。頁首照常，進度指示停在「啟動設定」，卡片只有標題「啟動設定」，操作列有「取消」「上一步」，「下一步」不能點 |
| 第二步點「取消」、關閉頁籤、點側欄、切回頁籤 | #759 已交付                                             | 行為不變。「改過東西」的判斷把第二步算進去，見「狀態管理 › 未儲存回報」                                                                              |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`
- **已先改好**（`6ad25920`），內容與下表一致。實作後由寫那段程式的實作角色依實作校正（`tasks.md` 規則）。

| 節                                       | 異動     | 摘要                                                                                                                                                                |
| :--------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §路由 表格 › `/task-management/task-new` | 修改     | 「第二步骨架」改成真的第二步：兩欄版面（視窗 ≤1100 時上下排列）、每一種輸出類型一個面板、預覽、「下一步」的三個條件；切回頁籤時還原第二步的設定，不還原預覽上的試標 |
| §頁面與功能元件 › `TaskNewPage`          | 修改     | 加上 `task-new/label-config/` 的設定面板、預覽、檢查規則與先後規則；store 多存每一種輸出類型的設定；新增共用元件 `Accordion`、`ColorDot`、`Tooltip`、`Textarea`     |
| §已知限制 › 新增任務的第二到第四步       | 修改     | 改成「第三、四步」；第二步還缺的部分依 Q2–Q6 的結果寫上（設定檔工具、階層標籤、整合預覽、無法判定的預覽、從資料集帶入）                                             |
| §決策紀錄                                | 新增一列 | 依日期由新到舊排列                                                                                                                                                  |

「前端骨架」節不動：沒有新的 HTTP 邊界或 mock 做法。

## 元件樹

位置依 F1：業務元件放 `features/task-management/task-new/`。第二步自成一個子目錄 `label-config/`，底下再分 `settings/` 與 `preview/`。任務詳情（03-03）之後也會用到這一套，但現在還沒有使用方，依 F5 先留在 `task-new/` 底下，等 03-03 實作時再搬到 feature 層級。

共用元件依 F5 與 `design/system/screen-inventory.md` 判定：用到它的產品畫面分屬一個以上 feature 的，才放 `frontend/src/components/`。

```text
TaskNewView                               features/task-management/task-new/task-new-view.tsx（修改：第二步改畫 StepTwoCard）
├─ StepIndicator、TaskNewHeader、WizardActionBar、LeaveConfirmDialog   沿用（#759 已建）
└─ StepTwoCard                            card.md：沿用 frontend/src/components/ui/card.tsx（經既有的 StepCard）；
   │                                      新建，放 task-new/label-config/step-two-card.tsx（取代並刪除 task-new/step-two-skeleton.tsx）
   ├─ LabelConfigWorkspace                設計系統無（版面容器）：新建，放 label-config/label-config-workspace.tsx
   │  ├─ LabelSettingsPanel               設計系統無：新建，放 label-config/settings/label-settings-panel.tsx
   │  │  ├─ 小標「標記設定」              設計系統無（文字）
   │  │  ├─ OutputTypeAccordion           accordion.md：新建共用原語 frontend/src/components/ui/accordion.tsx
   │  │  │  │                             （shadcn Accordion，type="multiple"）；面板組合檔新建，放 settings/output-type-panel.tsx
   │  │  │  ├─ 序號徽章                   accordion.md 的 `.output-accordion-number`（選用部分），在 output-type-panel.tsx 內
   │  │  │  ├─ 依賴說明（「依賴：…」）    設計系統無：在 output-type-panel.tsx 內，Lucide CornerDownRight
   │  │  │  └─ ConfigField               設計系統無（依欄位種類分派）：新建，放 settings/config-field.tsx
   │  │  │     ├─ LabelListField          設計系統無：新建，放 settings/label-list-field.tsx
   │  │  │     │  ├─ 顏色方塊             color-dot.md：新建共用原語 frontend/src/components/ui/color-dot.tsx
   │  │  │     │  ├─ 名稱輸入框           input.md：沿用 frontend/src/components/ui/input.tsx
   │  │  │     │  ├─ 移除鈕               button.md：沿用 frontend/src/components/ui/button.tsx（變體見 M5）
   │  │  │     │  └─ 新增鈕（虛線）       button.md：沿用 frontend/src/components/ui/button.tsx（原型 `.add-row-btn` 沒有對照，變體見 M5）
   │  │  │     ├─ SnapUnitField           list-toolbar.md 的 NativeSelect：沿用 frontend/src/components/ui/list-toolbar.tsx；
   │  │  │     │                          新建，放 settings/snap-unit-field.tsx
   │  │  │     ├─ TagListField            設計系統無（標籤列輸入）：新建，放 settings/tag-list-field.tsx
   │  │  │     ├─ DimensionCards          設計系統無（維度卡）：新建，放 settings/dimension-cards.tsx；
   │  │  │     │                          內含 Input 沿用、移除鈕與新增鈕同 LabelListField
   │  │  │     ├─ InstructionField        input.md：沿用 input.tsx；說明泡泡 tooltip.md：新建共用原語
   │  │  │     │                          frontend/src/components/ui/tooltip.tsx（shadcn Tooltip）；新建，放 settings/instruction-field.tsx
   │  │  │     ├─ NumberField             input.md：沿用 input.tsx（type="number"）；新建，放 settings/number-field.tsx
   │  │  │     ├─ ToggleCard              toggle-switch.md：沿用 frontend/src/components/ui/switch.tsx；外框設計系統無
   │  │  │     │                          （原型 `.schema-toggle-card`）；新建，放 settings/toggle-card.tsx
   │  │  │     └─ 多標籤的標籤選項        LabelListField 沿用（一層清單，M3；樹狀編輯屬 #761）
   │  │  ├─ 欄位標籤                      設計系統無對應規格：沿用 frontend/src/components/ui/label.tsx
   │  │  └─ StepTwoBlocker                input.md 的 `.field-error`：沿用 frontend/src/components/field-error.tsx；
   │  │                                   新建，放 settings/step-two-blocker.tsx
   │  └─ LabelPreviewPanel                設計系統無：新建，放 label-config/preview/label-preview-panel.tsx
   │     ├─ 小標「標記預覽」              設計系統無（文字）
   │     ├─ EvidenceBlock                 設計系統無：新建，放 preview/evidence-block.tsx
   │     ├─ GenericInputBlock             設計系統無：新建，放 preview/generic-input-block.tsx
   │     │  └─ DialogueThread             設計系統無：新建，放 preview/dialogue-thread.tsx（一則一列、根發言不縮排；Q14）
   │     ├─ 分隔線                        divider.md：沿用 frontend/src/components/ui/separator.tsx
   │     ├─ 型別標題                      設計系統無（文字）
   │     └─ OutputPreview（依 `settings.preview` 查表） 新建，放 preview/output-preview.tsx 與 preview/output-preview-registry.ts
   │        ├─ SequenceTaggingPreview     新建，放 preview/sequence-tagging-preview.tsx
   │        ├─ EntityRecognitionPreview   新建，放 preview/entity-recognition-preview.tsx
   │        ├─ RelationPreview            新建，放 preview/relation-preview.tsx（步驟鈕變體見 M5）
   │        ├─ SingleLabelPreview         新建，放 preview/single-label-preview.tsx
   │        ├─ MultiLabelPreview          新建，放 preview/multi-label-preview.tsx（一層勾選，M3）
   │        ├─ DimensionPreview           新建，放 preview/dimension-preview.tsx（單維度與多維度共用）
   │        │  ├─ RegressionSlider        設計系統無：新建，放 preview/regression-slider.tsx
   │        │  └─ 沒有維度時的提示        empty-state.md 的 `empty-state-compact`：沿用 frontend/src/components/ui/empty.tsx 的 EmptyCompact
   │        ├─ FreeTextPreview            新建，放 preview/free-text-preview.tsx
   │        │  └─ 作答框                  input.md 的 `.input-textarea`：新建共用原語 frontend/src/components/ui/textarea.tsx（shadcn Textarea）
   │        └─ 共用的作答零件
   │           ├─ AnswerChip              設計系統無（原型 `.chip`，design-gaps.md G-50 已登記沒有併入 Chip）：
   │           │                          新建，放 preview/answer-chip.tsx
   │           ├─ SpanText                設計系統無（可圈選的原文）：新建，放 preview/span-text.tsx
   │           ├─ MarkedSpanList          設計系統無（已標記清單列）：新建，放 preview/marked-span-list.tsx；刪除鈕見 M5
   │           └─ SpanRejection           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error 變體，見 M4）；
   │                                      新建，放 preview/span-rejection.tsx
   └─ ConfigToolsCard                     本單不畫（M6；#761 的 §設定檔工具）
```

非畫面的程式（都在 `features/task-management/task-new/label-config/`，新建）：

| 檔案                       | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `output-config.ts`         | 每一種輸出類型的設定型別、預設值、取消勾選時的保留與丟棄。欄位依 `settings.fields` 產生（Q9）                                                                                                                                                                                                                                                                                                                                                       |
| `validate-label-config.ts` | 第二步唯一一套檢查：必填、清單空白項目、範圍（最小值小於最大值、間距大於 0）、多維度至少一個維度、兩段說明去空白後不得為空且不得超過 100 字、序列標註帶「允許重疊」、舊的「顯示參考答案」要移除。回傳完整的問題清單（`outputType`、`path`、`code`，排序固定，形狀同 api-contract §共用的檢查規則），畫面只顯示第一筆（P2）。#761 的設定內容區也呼叫這一份。後端的 `validate_output_settings` 照同一份宣告與代碼實作，兩邊以共用的案例清單鎖住（P5） |
| `preview-order.ts`         | 預覽的先後（E2）：依 `settings.previewOrder` 由小到大，各型的值不重複（Q8）；不看任務名稱                                                                                                                                                                                                                                                                                                                                                           |
| `snap-selection.ts`        | 選取吸附：選「詞」時用 `Intl.Segmenter` 把頭尾對齊到詞界；環境沒有時退回不吸附，**不改設定值**（S93）                                                                                                                                                                                                                                                                                                                                               |
| `span-rules.ts`            | 序列標註的相交判斷：半開區間，相鄰可以新增，相交或完全落在裡面就拒絕（S91、S163、S164）                                                                                                                                                                                                                                                                                                                                                             |
| `preview-text.ts`          | 預覽文字只取用途是輸入的欄位，取不到不回退（S154）；對話串的組字（Q14）                                                                                                                                                                                                                                                                                                                                                                             |

`task-new-draft-store.ts`（修改）多存每一種輸出類型的設定，以輸出類型 key 為鍵。第一步的 Worker（`dataset/`，修改）多產生一份「第一筆預覽」檢視，放進同一個 store（P1，見「資料來源」）。預覽上試標的內容不進 store，見「狀態管理」。

### 共用層異動

| 位置                                                                                                                             | 異動                                                                                                                                                                                                                                                                                                                                                                                                                 | 依據                                                                                                       |
| :------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `frontend/src/components/ui/accordion.tsx`                                                                                       | 新建：shadcn Accordion，`type="multiple"`（多個面板可同時展開）。觸發鈕是原生 `<button>`，帶 `aria-expanded` 與 `aria-controls`；有 `:focus-visible` 外框                                                                                                                                                                                                                                                            | `accordion.md`；畫面分屬 task-management 與 dataset 兩個 feature（`screen-inventory.md`）；焦點樣式補 G-05 |
| `frontend/src/components/ui/color-dot.tsx`                                                                                       | 新建：只收尺寸，顏色由呼叫端用 inline style 傳入；原語本身不讀 `data-palette.css`                                                                                                                                                                                                                                                                                                                                    | `color-dot.md`；task-management 與 dataset 兩個 feature；F6                                                |
| `frontend/src/components/ui/tooltip.tsx`                                                                                         | 新建：shadcn Tooltip。泡泡在觸發鈕上方，hover 或聚焦時顯示，Esc 收起，`role="tooltip"`，觸發鈕帶 `aria-describedby`                                                                                                                                                                                                                                                                                                  | `tooltip.md`；task-management 與 annotation 兩個 feature；Esc 補原型缺的那一項                             |
| `frontend/src/components/ui/textarea.tsx`                                                                                        | 新建：shadcn Textarea，外觀同 Input（`--color-border-control` 框、`--color-primary` 焦點）                                                                                                                                                                                                                                                                                                                           | `input.md` 的 `.input-textarea`；Input 已是共用原語，同一份規格的多行形態一起放                            |
| `frontend/src/pages/dev-gallery/variant-catalog.ts`                                                                              | 實作後把四個新原語加進元件展示頁                                                                                                                                                                                                                                                                                                                                                                                     | F5；元件展示頁的完整性測試                                                                                 |
| `design/system/MASTER.md`「規格與實作對照」                                                                                      | 加上四個新原語（Accordion、Color Dot、Tooltip、Input 的 `.input-textarea`）的實作檔與展示頁錨點                                                                                                                                                                                                                                                                                                                      | F5；`check-component-reuse.mjs` 會核對；clarification Q15 更正                                             |
| `design/system/components/accordion.md`、`color-dot.md`、`tooltip.md` 的「程式實作」，`input.md` 的「程式實作」補 `textarea.tsx` | 從「尚未實作」改成實作檔路徑                                                                                                                                                                                                                                                                                                                                                                                         | 同上                                                                                                       |
| `design/system/design-gaps.md`                                                                                                   | 新增一條：原型 `renderSpanTaggingPreview` 與 `buildSequenceSpanAlertRow` 用的 `--color-danger`、`--color-danger-bg` 在 `tokens.css` 不存在，原型畫不出顏色；前端改用 `--color-error*`（待維護者確認 M4）                                                                                                                                                                                                             | clarification Q15                                                                                          |
| `design/system/components/button.md`「與前端 `Button` 變體的對照」                                                               | 補五列：`.entity-remove-btn` → `ghost`（icon 尺寸）、`.add-row-btn` → `neutral-outline` 加 `xs` 與虛線框、關係識別步驟鈕 → `default` 加 `xs`、三元組「類型」鈕 → `outline` 加 `xs`、清單「刪除」鈕 → `error-soft` 加 `xs`。「一致程度」照實寫，五列都是「近似」，寫出底色、框線、字色與原型的差異（例：步驟鈕原型 `--color-primary` 底，前端 `--color-primary-strong`；「刪除」原型透明底，前端 `--color-error-bg`） | clarification Q15；選用的變體本身仍待維護者確認（M5）                                                      |

這幾項動到 `frontend/src/components/` 與 `design/system/` 的文件（`design/prototype/` 與 `design/system/tokens/` 不動）。依 `AGENTS.md` Dispatch，本單不和其他產品程式單並行。

## 資料來源

| 區塊                                                                                       | operationId                                                                                                                                                                                                                     | 查詢參數                     | 快取鍵／失效時機                                                           |
| :----------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------- | :------------------------------------------------------------------------- |
| 整頁（進頁與切回時的權限）                                                                 | `getTaskCreationOptions`（沿用）                                                                                                                                                                                                | 無；語言走 `Accept-Language` | 沿用 #759：鍵帶介面語言，每次掛載都重讀。沒有 mutation                     |
| 面板標題的輸出類型名稱                                                                     | 同上的輸出類型名單（沿用）                                                                                                                                                                                                      | —                            | 同上；store 只存 key                                                       |
| 每一種輸出類型的設定欄位、必填、預設值、檢查規則、「自帶輸入」「顯示背景」的宣告、預覽先後 | `getTaskCreationOptions` 的 `categories[].outputTypes[].settings`（`preview`、`rendersInput`、`rendersEvidence`、`showsPreviewTitle`、`previewOrder`、`fields`、`rejectedKeys`、`retiredKeys`）                                 | —                            | 和建立選項同一個快取鍵與重讀時機（設定是固定內容，換語言時用前一份當佔位） |
| 預覽的資料（第一筆的輸入、背景、輸出值；對話串；欄位用途）                                 | 無。建立任務之前資料集一個位元組都不送後端。讀的是第一步 Worker 另外產生的「第一筆預覽」檢視：每欄最多 500 字，帶原始長度與是否截斷的旗標；對話串逐則帶發言編號、發言者、文字與回覆對象；放在摘要的必要部分，不受預算裁切（P1） | —                            | 不進 TanStack Query；放 `task-new-draft-store`，換資料列來源時跟著重產     |
| 第二步的設定                                                                               | 無。建立任務時才送（#762）                                                                                                                                                                                                      | —                            | 放 `task-new-draft-store`                                                  |

「允許無法判定 (Bypass)」由後端附加在每一種 `fields` 的最後（規格 第 7 條），前端不各寫一次。

## 狀態管理

| 狀態             | 放哪裡                                  | 內容                                                                                                                         |
| :--------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| 伺服器狀態       | TanStack Query                          | 建立選項（含每一種輸出類型的 `settings`）                                                                                    |
| URL 狀態         | 無                                      | 理由同 #759                                                                                                                  |
| 跨掛載的頁面內容 | `task-new-draft-store.ts`（沿用並擴充） | 加存每一種已選輸出類型的設定值，包括 Bypass 開關。面板的展開與收合**不存**：每次進第二步都依第 2 條重算                      |
| 純 UI 狀態       | 元件本地 state                          | 面板的展開與收合；預覽上的試標：圈出的範圍、待分類的反白、作用中的類型、三元組草稿與清單、單一標籤的選取、滑桿值、作答框內容 |

**預覽上的試標不保留**。這是 system-analysis 交給 ui-design 決定的設計選擇：

- 切走頁籤再切回、回第一步再回來時，預覽重新初始化：沒有試標，滑桿回中點，作答框回預填值。
- 理由一：規格只要求還原「第二步的設定」（07-02 §切換頁籤與狀態還原、03-02 §業務流程「設定標記方式」結果），試標只是畫面狀態。
- 理由二：試標不寫進設定、不進頁籤層（system-analysis §給後續角色的注意事項 第 10 面向），放在元件本地最不容易外流。
- 掛載期間改任何一個設定欄位，預覽**只刷新受影響的那一型**（規格 §標記預覽的共通規則 第 4、5 條），其他型的試標不動。

**未儲存回報**：沿用 #759 的「和空白的第一步不一樣」。任何輸出類型的設定和預設值不同，也算改過；目前不在第一步本來就算。

不需要全域 store：設定只屬於這一頁，而且同時只有一份。

## 第二步各區塊

### 版面

- **卡片**：標題「標記設定檔」（`h2`，進第二步時聚焦）。卡片裡只有兩欄工作區；規格第 5 條的設定檔工具卡本單不畫（M6，屬 #761）。
- **兩欄工作區**：
  - 視窗寬於 1100 時：「標記設定」在左、「標記預覽」在右，各佔一半，上緣對齊，兩個小標字級與字重相同（規格 第 2、3 條）。
  - 視窗 ≤1100 時：設定在上、預覽在下（規格 第 4 條；`task-new.html:198`）。
  - 1100 是 task-new 自己的斷點（brand.md）。
- **所有輸出類型共用這一套版面**（規格 第 6 條與補充條）：版面不依輸出類型分支；面板依 `settings.fields` 產生，預覽依 `settings.preview` 查表（Q9）。

### 設定面板

- **每一種已選輸出類型一個面板**，依第一步的勾選順序排列（規格 第 1 條；S70）。
- **面板標題**：
  - 由左而右是圓形序號徽章（1、2、3…）、輸出類型名稱、右側的展開箭頭（Lucide `ChevronDown`，收合時轉 −90°）。
  - 關係識別和實體辨識一起選時，關係識別的標題下多一行「依賴：實體辨識」，前面有 Lucide `CornerDownRight`（原型 `:651`–`:658`）。
- **展開與收合**（規格 第 2 條；S71）：
  - 選了兩種以下，全部展開。
  - 選三種以上，只有第一個展開，其餘收合。
  - 多個面板可以同時展開，點標題或在標題上按 Enter／Space 切換（第 3 條）。
- **面板內的欄位**依宣告的順序排列（第 4 條；S72），「允許無法判定 (Bypass)」固定在最後（第 7 條）。開關類欄位前面空一段。各型的欄位：

| 輸出類型 | 欄位（星號＝必填）                                                                                                                                     |
| :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 序列標註 | 標籤類型*（清單，「新增標籤類型」）、選取吸附*（下拉，下方有提示）、允許無法判定 (Bypass)。**沒有「允許重疊標記」**（S151）                            |
| 實體辨識 | 實體類型*（清單，「新增實體類型」）、選取吸附*、允許重疊標記（開關）、允許無法判定 (Bypass)                                                            |
| 關係識別 | 語意類型標籤（標籤列，按 Enter 或逗號新增，輸入法組字中不新增，重複的不加；下方有提示）、允許無法判定 (Bypass)                                         |
| 單一標籤 | 標籤選項*（清單，「新增標籤」）、允許無法判定 (Bypass)                                                                                                 |
| 多標籤   | 標籤選項*（一層清單，「新增根標籤」；樹狀編輯屬 #761，M3）、最多可選數量（0 = 不限）（數字，整數，最小 0）、允許無法判定 (Bypass)                      |
| 單維度   | 一張維度卡：維度名稱*，下面一列三欄是最小值*、最大值*、間距*；**沒有新增與移除**（S118）。允許無法判定 (Bypass)                                        |
| 多維度   | 多張維度卡，每張右上角有移除鈕（X）；清單最後是「新增維度」；**清單上方沒有「維度設定」標題**（S119）。允許無法判定 (Bypass)                           |
| 自由文字 | 輸入區說明*（單行，標籤旁有「?」說明）、作答區說明*（同上）、最大字數（數字，最小 1）、允許無法判定 (Bypass)。**沒有「顯示參考答案給標記者」**（S152） |

- **清單欄位**：
  - 每列由左而右是顏色方塊、名稱輸入框（提示文字「實體名稱」）、移除鈕。
  - 新增的列名稱是空的，顏色依色盤順序輪替。
  - 顏色方塊只是顯示，不能改顏色（原型 `.entity-color-dot` 是 `div`）。
- **選取吸附**：
  - 下拉選項是「字元（Character）」「詞（Word）」，預設字元。
  - 切換只影響之後圈選的落點，不清掉、不移動預覽上的既有標記，也不擋前進（S92）。
- **開關欄位**：
  - 整張卡片是一個 `label`：左邊是名稱與狀態字（「已啟用」或「已停用」），右邊是開關。
  - 開啟時卡片換成 `--color-primary-soft-bg` 底。
- **讀進帶舊設定的設定**（第 8、9 條）：
  - 自由文字帶著「顯示參考答案」或它的舊名時，移除那個設定，並依目前語言補上兩段說明的預設值。
  - 這發生在 #761 的上傳與設定內容區。本單在 `validate-label-config.ts` 與 `output-config.ts` 提供這條規則。

### 預覽的共通規則

由上而下：

1. **背景參考**：
   - 只在選了自由文字而且第一步指定了背景欄位時出現。
   - 位置在預覽最上方：標題「背景參考 (Evidence)」，下面是那一欄第一筆的實際內容（規格 第 9 條；S85）。
   - 指定了多個背景欄位時，每一塊上方各有欄位名小標（補充條）。
   - 沒有背景欄位時，整塊不畫，連空框都不畫（第 10 條；S86）。
   - 其他輸出類型不顯示背景（S84）。
2. **通用輸入文字**：
   - 已選的輸出類型裡，沒有任何一種自帶輸入（序列標註、實體辨識、關係識別、自由文字）時才出現（第 6、7 條；S82、S83）。
   - 單一項目：標題「原始文本」，下面一塊文字。
   - 項目對：標題「原始文本」只出現一次，下面兩塊文字各有小標。小標用兩個輸入欄位的原始名稱，見 Q6。
   - 輸入是已確認的對話串時，改成一則一列（發言編號、發言者、文字），回覆對象是空值的就是根發言、不縮排（Q14，不掛 S47）。
     - 則數依 design D4：最多 `PREVIEW_TURNS_MAX`（50）則，`FIRST_RECORD_BUDGET` 不夠時會更少。檢視回傳幾則就列幾則；有沒回傳的則時，最後一列是灰字「…還有 {n} 則發言未顯示」，`{n}` 是檢視的 `count` 減去實際回傳的則數，不會無聲截斷（M11）。
     - 每則文字超過 500 字時截斷並加「…」。
   - 輸入是物件陣列但**沒有確認成對話串**（偵測不到、還沒確認、或已取消提議）時，照原始內容呈現：讀 design D4 的 `raw.json`，顯示那一欄第一筆值的 JSON 原文，超過 500 字截斷並加「…」；絕不從物件裡挑一個字串出來顯示（規格 §對話串欄位 第 4 條與補充條；原型 `JSON.stringify`）。
   - 輸入是物件、數字或布林時，同樣顯示 `raw.json` 的 JSON 原文。
   - 輸入是單純字串時照原樣呈現，不受對話串規則影響。
   - 後面接一條分隔線。
3. **各輸出類型的預覽**：
   - 依固定先後排列，彼此用分隔線隔開。
   - 先後（E2，Q8）：依 `previewOrder` 由小到大，各型的值不重複，固定是序列標註、實體辨識、關係識別、單一標籤、多標籤、單維度、多維度、自由文字；只排已選的那幾種。
   - 序列標註與自由文字不顯示卡片標題；其餘的預覽上方有輸出類型名稱當標題（補充條）。
   - 關係識別單獨使用時，不再有一層重複的「關係識別預覽」內層標題。
   - 實體辨識與關係識別同時選時，畫成兩塊獨立的預覽，依上面的先後排列（M7）。

**文字來源**（第 2、3 條；S79、S80、S154）：

- 還沒有資料集：顯示範例文字。使用流程走不到這種情況，以元件測試驗（clarification Q10）。
- 有資料集：只取第一筆用途是輸入的欄位，取不到就是空的，不回退到背景或輸出，也不換成範例文字（E4）。
- 文字超過 500 字（項目對每塊 300 字）時截斷並加「…」（照原型）。
- 那一欄的第一筆值太大、`firstRecord` 放不下時（design D4 的 `{ kind: "omitted" }`），預覽在原本放文字的位置顯示一行灰字「這一欄內容太大，無法預覽」，不畫成空白，也不換成範例文字。這和 `empty`（資料本身是空的，照 E4 顯示空的）分開處理。適用通用輸入區塊、背景區塊、自由文字的輸入內容卡與序列標註、實體辨識的原文；自由文字作答框的預填來源被省略時，作答框是空的並在框上方顯示同一句（M13）。
  - 序列標註、實體辨識的原文被省略時，**不畫可圈選的原文**，只顯示這句提示；類型 chip 照畫但沒有範圍可標，也不顯示已標記清單。
  - `firstRecord` 整份是 `null`（檢視本身放不下）時，視同每一欄都被省略：上面列的每個位置都顯示同一句提示，作答框不預填。

**改設定立刻更新預覽**（第 5 條），只重畫那一型的預覽（第 4 條；S81）。

### 八種預覽互動

| 輸出類型 | 結構（由上而下）                                                                                                                                                                                                                                                          | 互動與規則                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 序列標註 | 「原始文本」標題；可圈選的原文（沒切分）；被拒絕時的錯誤列；「標籤類型」標題與一排類型 chip；有標記時才有「已標記清單」標題與清單（最高 160px，超過時捲動）                                                                                                               | 拖曳圈出一段，再點類型 chip 完成。圈到和既有標記相交或完全落在裡面時當場拒絕：那段用錯誤色畫出，完全落在裡面時改把被擋住的那段既有標記畫上虛線外框，下方一列錯誤說明列出擋住的標記（S91、S164）。頭接著上一段的尾可以新增（S163）。拒絕狀態下點類型 chip 不清掉暫存的選取，也不新增（S165），下一次圈選才取代它。選取吸附設成「詞」時，放開滑鼠才對齊詞界；環境做不到就退回不吸附，設定值仍顯示「詞」（S93）。清單每列：類型徽章（該類型的顏色）、文字、位置 `(start, end)`、「刪除」 |
| 實體辨識 | 可圈選的原文（已標的實體用該類型顏色加底線）；「實體類型」標題與一排類型 chip；有實體時才有「已標記實體」清單                                                                                                                                                             | 先點類型再圈，立刻新增（S87）。先圈再點類型：那段持續反白，沒有任何催促提示，點了類型才新增（S88）。再圈一段會取代還沒分類的那段（S89）。新增後那個類型保持作用中（chip 實心），之後圈的直接用它（S90）。再點一次作用中的 chip 取消作用                                                                                                                                                                                                                                               |
| 關係識別 | 原文（傳入的實體以唯讀高亮標出）；分隔線；「關係類型」標題與一行操作說明；狀態列（E1、Rel、E2 三個槽位，右側是「目前選取：…」）；步驟鈕「E1/Arg1」「Relation」「E2/Arg2」「退回」「新增」；錯誤說明；「已建立的三元組」與清單，沒有時顯示「（尚無三元組，請從上方新增）」 | 依序填 E1、Rel、E2，三個都有才能按「新增」。「退回」取消上一步（互動表）。三元組列存文字加位置（第 4 條）。語意類型標籤是空的時候，三元組列沒有類型徽章也沒有「類型」鈕（S101）；新增一個之後立刻出現「類型」鈕，選單只列目前的語意類型（S102）。實體由 props 傳入（Q17）：本單的產品畫面沒有實體來源（資料集帶入屬 #761，和實體辨識也是兩塊獨立預覽），所以畫成空的建構器；S101、S102 以元件測試傳入固定實體與一列三元組來驗。「選到不是既有實體的文字」的提示屬 S95（#761）（M12）  |
| 單一標籤 | 一排大尺寸的 chip，每顆前面有圓形記號                                                                                                                                                                                                                                     | 只能選一個，點已選的那顆會取消（互動表）                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 多標籤   | 文字；一層的勾選清單，每個標籤一個勾選項（方形勾選框加名稱）                                                                                                                                                                                                              | 可勾多個，再點取消。「最多可選數量」大於 0 時，勾到上限後其餘勾選項停用（原型 `.taxonomy-preview-option[aria-disabled]` 的樣式）；0 代表不限。可搜尋的階層選擇器屬 #761（M3）                                                                                                                                                                                                                                                                                                         |
| 單維度   | 維度名稱（前面有該維度的色點）；滑桿列：左邊最小值、中間滑桿（當前值標籤在滑塊正上方）、右邊數字欄位                                                                                                                                                                      | 滑桿與數字欄位雙向同步（S115）。滑桿用方向鍵時依間距移動，Home／End 到兩端。數字欄位接受範圍內的小數，不被間距吸附（S116）；超出範圍才在 change 或 Enter 時校正到邊界（S117）。起始值是中點                                                                                                                                                                                                                                                                                           |
| 多維度   | 每個維度一組（標題、滑桿列），各用不同的資料色；一個維度都沒有時顯示「請先新增維度」提示（S146）                                                                                                                                                                          | 同單維度。顏色只是輔助：名稱、當前值與範圍都有文字（互動表）                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 自由文字 | 輸入區說明（當標題）；輸入內容卡；作答區說明（當標題）；作答框（提示「在此輸入回答…」）；右下字數「{n} / {最大字數}」                                                                                                                                                     | 兩段說明用建立者設定的字，不用資料欄位名稱（第 7 條；S122），清成空白就顯示空的，不補預設值（第 11 條；S155）。有輸出欄位時作答框以第一筆的值預填，沒有時是空的而且上方沒有「回答」字樣（第 8 條；S120）。只有和實體辨識一起選時不畫輸入內容卡（以互動種類 `entity_spans` 判斷），輸入區說明照樣顯示；和序列標註或關係識別一起選時仍畫輸入內容卡（第 10 條；Q18；E6）。作答框的 `maxlength` 是設定的最大字數                                                                          |

「無法判定」的預覽勾選（第 12 條、§無法判定）屬 #761，本單不畫（M8）。

### 什麼時候才能離開第二步

- **「下一步」**在三個條件都成立時才可點，用原生 `disabled`（S77）：
  - 每一種已選輸出類型都通過 `validate-label-config.ts`。
  - 設定內容沒有錯。
  - 設定內容區沒有未儲存的改動。
- 後兩個條件要等 #761 的設定內容區才會發生。依 clarification Q2，本單把它們視為成立。
- 關係識別的語意類型標籤是空的，不擋（補充條；S101）。
- **阻擋訊息**（依 clarification Q1，比照 03-02 Q22）：
  - 條件沒過時，設定面板最下方即時出現一行錯誤說明，檢查回傳完整清單（排序固定），畫面只顯示第一筆（P2）。
  - 說明以 `aria-describedby` 連到那個欄位，並在那個欄位設 `aria-invalid`。
  - 如果那個項目所在的面板是收合的，訊息照樣出現，面板不自動展開。訊息前面加面板名稱（M1）。
  - 字句見「文案 › 阻擋訊息」。
- **說明超過 100 字**：輸入框不設 `maxlength`，打的內容全部留著，由阻擋訊息指出是哪一欄（S148；E3）。
- 剛進第二步、用預設值的時候，不會出現任何紅字。

## 畫面狀態

| 狀態                     | 呈現                                                                                                                                                                                                                                                                                                        |
| :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading                  | 第二步本身不取資料。建立選項（含設定宣告）在進頁時就已讀好，沿用 #759 的整頁骨架。切回頁籤時不畫骨架，直接畫保留的設定                                                                                                                                                                                      |
| error                    | 建立選項讀取失敗：沿用 #759 的載入失敗面板與「重試」。切回時讀取失敗照舊畫保留的內容。設定宣告在同一個回應裡，沒有另外的失敗狀態                                                                                                                                                                            |
| empty                    | 頁面層沒有「沒有資料」的狀態：一定有已選的輸出類型（第一步條件）。區塊層的空：多維度沒有維度時預覽顯示「請先新增維度」，不是空白（S146）；沒有背景欄位時不畫背景區塊（S86）；有資料集但輸入值是空的時，輸入卡是空的（S154）；沒有已標記項目時不畫清單標題；沒有三元組時顯示「（尚無三元組，請從上方新增）」 |
| 無權限（`isAccessLoss`） | 沿用 #759：切回時失權，內容區只畫頁籤內的無權限畫面，第二步的設定先留著，頁籤關掉才清。新開頁籤失權落在任務列表                                                                                                                                                                                             |
| 欄位被遮蔽               | 第二步沒有被遮蔽的欄位：建立者看自己上傳的資料與自己定的設定。所以沒有「已遮蔽」的呈現                                                                                                                                                                                                                      |
| 表單驗證錯誤             | 見「什麼時候才能離開第二步」                                                                                                                                                                                                                                                                                |
| 送出中                   | 第二步沒有送出，「下一步」只是換步，不需要防重複點                                                                                                                                                                                                                                                          |

### 測試集答案不外露（Hard Rule 6）

能到達這一頁的只有建立者。第二步的設定之後會原樣到標記員面前，所以畫面上守住四道規則：

- 自由文字面板沒有「顯示參考答案給標記者」，設定也不存它（S152）。
- 預覽的輸入文字只取用途是輸入的欄位，取不到時不回退到背景或輸出（S154）。
- 背景只在自由文字的預覽顯示（S84、S85）。
- 預填只來自建立者在第一步指定為輸出的欄位；本單只有自由文字作答框的預填（S120，Q6）。

試標內容只是元件本地的畫面狀態，不寫進 store、設定或頁籤層。

## 文案

namespace：`taskNew`（沿用）。第二步的字放在 `taskNew` 的 `labelConfig.*` 底下。

輸出類型名稱沿用 `getTaskCreationOptions` 回傳的名稱，語言檔不寫輸出類型名稱。設定欄位的標籤、提示、「新增」字樣與預設說明由 `settings.fields` 的 `label`、`hint`、`addLabel`、`default` 提供（請求語言），下表是宣告該給的字。

出處欄的意思：

- 規格：規格逐字。
- 原型：原型既有字句，依裁定照用。
- 本份提案：原型也沒有，主 session 依 clarification Q11 採用，列在「待維護者確認」M1。

### 版面、面板與欄位

| 用途                   | 中文                                                                                                                                         | 英文                                                                                                                       | 出處                                                   |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| 卡片標題               | 標記設定檔                                                                                                                                   | Label configuration                                                                                                        | 規格；英文原型（#759 已有）                            |
| 兩欄小標               | 標記設定／標記預覽                                                                                                                           | Label settings／Annotation preview                                                                                         | 原型                                                   |
| 依賴說明               | 依賴：{輸出類型名稱}                                                                                                                         | Depends on: {name}                                                                                                         | 原型                                                   |
| 序列標註、實體辨識清單 | 標籤類型／實體類型                                                                                                                           | Label types／Entity types                                                                                                  | 規格；英文原型                                         |
| 單一標籤、多標籤清單   | 標籤選項                                                                                                                                     | Label options                                                                                                              | 規格；英文原型                                         |
| 清單新增鈕             | 新增標籤類型／新增實體類型／新增標籤                                                                                                         | Add label type／Add entity type／Add label                                                                                 | 規格；英文原型                                         |
| 清單名稱提示           | 實體名稱                                                                                                                                     | Entity name                                                                                                                | 原型                                                   |
| 清單移除鈕名稱         | 移除                                                                                                                                         | Remove                                                                                                                     | 中文原型；英文本份提案（M1；原型兩種語言都寫「移除」） |
| 選取吸附               | 選取吸附；字元（Character）／詞（Word）                                                                                                      | Selection snapping；Character／Word                                                                                        | 規格；英文原型                                         |
| 選取吸附提示           | 只影響拖曳圈選的落點，不影響儲存的字元 offset；切換不會使既有標記失效。                                                                      | Affects only where a drag selection lands, never the stored character offsets; switching never invalidates existing spans. | 原型                                                   |
| 允許重疊               | 允許重疊標記                                                                                                                                 | Allow overlapping spans                                                                                                    | 規格；英文原型                                         |
| 語意類型               | 語意類型標籤；提示「輸入語意類型（如 causes、bodyLocation）後按 Enter」                                                                      | Semantic relation types；Type semantic relation type (e.g. causes, bodyLocation) and press Enter                           | 規格；英文原型                                         |
| 標籤列移除鈕名稱       | 移除                                                                                                                                         | Remove                                                                                                                     | 同清單移除鈕                                           |
| 最多可選數量           | 最多可選數量（0 = 不限）                                                                                                                     | Max selections (0 = unlimited)                                                                                             | 原型（裁定）                                           |
| 維度欄位               | 維度名稱／最小值／最大值／間距                                                                                                               | Dimension name／Min value／Max value／Step                                                                                 | 規格；英文原型                                         |
| 維度卡                 | 新增維度；移除維度（移除鈕名稱）；未命名維度（卡片的可存取名稱）                                                                             | Add dimension；Remove dimension；Unnamed dimension                                                                         | 原型                                                   |
| 自由文字欄位           | 輸入區說明／作答區說明／最大字數                                                                                                             | Input section instruction／Response section instruction／Max length                                                        | 規格；英文原型                                         |
| 說明預設值             | 請閱讀以下內容／請輸入回答                                                                                                                   | Read the following content／Enter your response                                                                            | 規格；英文原型                                         |
| 說明的「?」提示        | 顯示在輸入內容上方，告訴標記員要閱讀或處理什麼。例：請閱讀以下文章；顯示在自由文字欄位上方，告訴標記員要輸入什麼。例：請用一句話摘要文章重點 | 原型英文兩句                                                                                                               | 原型                                                   |
| 「?」鈕名稱            | 說明：{欄位名}                                                                                                                               | Help: {field}                                                                                                              | 原型                                                   |
| Bypass 開關            | 允許無法判定 (Bypass)                                                                                                                        | Allow "Unable to determine (Bypass)"                                                                                       | 規格；英文原型                                         |
| 開關狀態               | 已啟用／已停用                                                                                                                               | Enabled／Disabled                                                                                                          | 原型                                                   |

### 預覽

| 用途                         | 中文                                                                                                                    | 英文                                                                                                                          | 出處                                           |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- |
| 背景區塊標題                 | 背景參考 (Evidence)                                                                                                     | Background reference (Evidence)                                                                                               | 規格；英文原型                                 |
| 通用輸入、序列標註的原文標題 | 原始文本                                                                                                                | Text                                                                                                                          | 規格；英文原型                                 |
| 通用範例文字                 | 這是一段範例文本，請依目前設定完成標記。                                                                                | This is a sample text. Apply annotations with the current settings.                                                           | 原型                                           |
| 序列標註範例文字             | 台積電董事長魏哲家今天出席台北產業論壇                                                                                  | The chairman of TSMC attended the forum in Taipei today.                                                                      | 原型                                           |
| 自由文字範例文字             | 這是一段範例文字，用於預覽自由文字作答介面。                                                                            | This is sample text for the free-text response preview.                                                                       | 原型                                           |
| 項目對無資料時的小標         | 句子 A／句子 B                                                                                                          | Sentence A／Sentence B                                                                                                        | 原型                                           |
| 序列標註                     | 標籤類型；已標記清單                                                                                                    | Label types；Marked spans                                                                                                     | 原型                                           |
| 重疊拒絕                     | 新圈選範圍與既有標記重疊：{類型「文字」、…}，請重新選取。                                                               | The new selection overlaps existing mark(s): {list}. Please reselect.                                                         | 原型（裁定）                                   |
| 實體辨識                     | 實體類型；已標記實體                                                                                                    | Entity Type；Entity List                                                                                                      | 原型                                           |
| 清單刪除鈕                   | 刪除                                                                                                                    | Del                                                                                                                           | 原型                                           |
| 關係識別標題與說明           | 關係類型；在上方文字中反白選取後，依序按下按鈕：實體 → E1/Arg1、關係觸發詞 → Relation、實體 → E2/Arg2，最後按「新增」。 | Relation Type；Select text above, then click in order: entity → E1/Arg1, trigger word → Relation, entity → E2/Arg2, then Add. | 原型                                           |
| 關係識別狀態                 | E1：…／Rel：…／E2：…；目前選取：…；（無）                                                                               | 同左；Selection: …；(none)                                                                                                    | 原型                                           |
| 關係識別步驟鈕               | E1/Arg1、Relation、E2/Arg2、退回、新增                                                                                  | E1/Arg1、Relation、E2/Arg2、Undo、Add                                                                                         | 規格（退回、新增）；其餘原型                   |
| 關係識別錯誤                 | 請先在文字中選取；該選取不是資料中的既有實體，請選取已高亮的實體                                                        | Select text first；Selection is not an existing entity — select a highlighted entity                                          | 原型；「該選取不是…」那句本單不做（S95，#761） |
| 三元組                       | 已建立的三元組；（尚無三元組，請從上方新增）；類型（選單鈕）；類型：{語意類型}                                          | Relation Identification（原型英文如此）；(No triples yet — add above)；type；type: {type}                                     | 原型                                           |
| 對話串超過上限               | …還有 {n} 則發言未顯示                                                                                                  | …{n} more turns not shown                                                                                                     | 本份提案（M11）                                |
| 預覽的欄位被省略             | 這一欄內容太大，無法預覽                                                                                                | This column is too large to preview                                                                                           | 本份提案（M13）                                |
| 多維度沒有維度               | 請先新增維度                                                                                                            | Add dimensions first                                                                                                          | 原型                                           |
| 維度沒有名稱時的預覽標題     | (unnamed)（兩種語言相同）                                                                                               | (unnamed)                                                                                                                     | 原型（M2）                                     |
| 數字欄位名稱                 | {維度名稱} 數值輸入                                                                                                     | {name} value input                                                                                                            | 原型                                           |
| 作答框提示                   | 在此輸入回答…                                                                                                           | Type your answer here…                                                                                                        | 原型（裁定）                                   |
| 字數                         | {n} / {最大字數}                                                                                                        | {n} / {max}                                                                                                                   | 原型                                           |

### 阻擋訊息

| 情況                                                  | 中文                               | 英文                                                       | 出處                                      |
| :---------------------------------------------------- | :--------------------------------- | :--------------------------------------------------------- | :---------------------------------------- |
| 必填是空的、清單是空的或有空白項目（S77、S147、S149） | 請完成所有必填欄位                 | Please complete all required fields                        | 原型（裁定）                              |
| 說明超過 100 字（S148）                               | 「{欄位名}」不可超過 {max} 字      | "{field}" cannot exceed {max} characters                   | 原型（裁定）                              |
| 最小值不小於最大值（S144）                            | 「{維度名稱}」的最小值要小於最大值 | The minimum of "{name}" must be less than its maximum.     | 本份提案（M1）                            |
| 間距不大於 0（S145）                                  | 「{維度名稱}」的間距要大於 0       | The step of "{name}" must be greater than 0.               | 本份提案（M1）                            |
| 多維度一個維度都沒有（S146）                          | 多維度至少要有一個維度             | Multi-dimensional regression needs at least one dimension. | 本份提案（M1）                            |
| 面板名稱前綴                                          | {序號}. {輸出類型名稱}：{訊息}     | {n}. {name}: {message}                                     | 本份提案（M1）                            |
| 設定內容區有未儲存的改動（S76）                       | 請先儲存 Code 內容                 | Please save code changes before continuing                 | 原型（裁定）；本單不出現，留給 #761（M6） |

## 元件與 design token

只用 `design/system/tokens/tokens.css` 的語意名稱。元件經 `src/styles/theme.css` 的對照層取用，不寫色碼與自訂間距。資料色（標籤、實體類型、維度）來自 `design/system/tokens/data-palette.css` 的 `--data-entity-N`、`--data-regression-N`，只在 feature 元件裡以引用變數的任意值使用，原語不讀（F6）。

使用者自選、不在色盤裡的標籤顏色是任務資料，照原值畫（`color-dot.md`）。本單沒有讓使用者選色的控制項。

原型寫 `--color-text-soft` 的地方，前端一律讀 `--color-ink-muted`：`tokens.css` 註明前端不得使用前者，`token-aliases.test.ts` 也擋。淺色主題兩者同值，深色差一階；前端一律這樣讀，#759 相同（clarification P4）。

| 用途                                       | 語意 token                                                                                                                                                                                                                               |
| :----------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 卡片                                       | 沿用 Card：`--color-white`、`--color-border`、`--radius-lg`                                                                                                                                                                              |
| 兩欄之間、欄內區塊間距                     | `--space-md`                                                                                                                                                                                                                             |
| 兩欄小標                                   | `--text-caption` 字級、600 字重、`--color-ink`                                                                                                                                                                                           |
| 面板外框                                   | `--color-border`、`--radius-md`                                                                                                                                                                                                          |
| 面板標題列                                 | `--color-slate-50` 底；hover `--color-primary-soft-bg`；焦點 2px `--color-primary` 外框；標題 `--color-ink`、600 字重；箭頭與依賴說明 `--color-ink-muted`                                                                                |
| 序號徽章                                   | `--color-primary` 底、`--color-on-cta` 字、`--radius-full`                                                                                                                                                                               |
| 欄位標籤、必填星號、提示                   | 標籤 `--text-label`、`--color-ink`；星號 `--color-error`；提示 `--text-meta`、`--color-ink-muted`                                                                                                                                        |
| 輸入框、下拉、數字欄位、作答框             | `--color-border-control` 框、`--color-white` 底、`--radius-md`；焦點 `--color-primary` 加 focus ring                                                                                                                                     |
| 清單的顏色方塊                             | 該列的資料色（`--data-entity-N`），`--radius-sm`                                                                                                                                                                                         |
| 移除鈕、新增鈕                             | 見「版面與控制項對照」的變體表（M5）                                                                                                                                                                                                     |
| 標籤列（語意類型）的標籤                   | `--color-primary-soft-bg` 底、`--color-primary` 框、`--color-primary-strong` 字、`--radius-full`                                                                                                                                         |
| 開關卡片                                   | 關：`--color-white` 底、`--color-border` 框；開：`--color-primary-soft-bg` 底；焦點 `--color-primary`。開關本身沿用 Switch：關 `--color-border-control` 軌道與 `--color-toggle-thumb`，開 `--color-primary` 軌道與 `--color-on-cta` 圓鈕 |
| 維度卡                                     | `--color-slate-50` 底、`--color-border` 框、`--radius-md`                                                                                                                                                                                |
| 預覽外框                                   | `--color-slate-50` 底、`--color-border` 框、`--radius-md`；最小高度照原型 220px                                                                                                                                                          |
| 預覽的文字塊（背景、通用輸入、輸入內容卡） | `--color-white` 底、`--color-border` 框、`--color-ink` 字、`--radius-md`                                                                                                                                                                 |
| 可圈選的原文                               | `--color-slate-50` 底、`--radius-md`；待分類的反白 `--color-primary` 30% 混透明（原型 `.rel-sel-highlight`）                                                                                                                             |
| 已標記的範圍                               | 該類型的資料色：底色 20% 混透明、2px 底線與文字用原色                                                                                                                                                                                    |
| 被拒絕的圈選與錯誤列                       | `--color-error`、`--color-error-bg`、`--color-error-border`（原型寫的 `--color-danger*` 不存在，見 M4）                                                                                                                                  |
| 分隔線                                     | `--color-border`（沿用 Separator）                                                                                                                                                                                                       |
| 預覽的型別標題                             | `--text-caption` 字級、700 字重、`--color-ink`                                                                                                                                                                                           |
| 作答 chip（類型、單一標籤）                | 預設：透明底、2px 資料色框與字；作用中：資料色底、`--color-on-cta` 字                                                                                                                                                                    |
| 關係識別的狀態槽位                         | 目前要填的那格 `--color-primary` 框，其餘 `--color-border` 框                                                                                                                                                                            |
| 三元組列與關係徽章                         | 列 `--color-white` 底、`--color-border` 框；關係徽章 `--color-primary-soft-bg` 底、`--color-primary-strong` 字；語意類型徽章 `--color-success-bg` 底、`--color-success` 字                                                               |
| 滑桿                                       | 該維度的 `--data-regression-N`（色點、滑塊、當前值標籤框與字）；兩端數字 `--color-ink-muted`；數字欄位 `--color-border-control` 框                                                                                                       |
| 多維度沒有維度的提示                       | 沿用 EmptyCompact                                                                                                                                                                                                                        |
| 多標籤的勾選項                             | 框 `--color-border-control`；勾選時 `--color-primary` 底、`--color-on-cta` 勾；到上限而停用的選項降低不透明度                                                                                                                            |
| 阻擋訊息                                   | 沿用 FieldError：`--color-error`、`--text-label`                                                                                                                                                                                         |
| 說明泡泡                                   | `--color-ink` 底、`--color-white` 字；觸發鈕 `--color-ink-muted`，焦點 `--color-primary`                                                                                                                                                 |
| 過場                                       | `--dur-fast`；`prefers-reduced-motion` 時不做過場、箭頭不轉動畫                                                                                                                                                                          |

圖示一律 Lucide：

- 面板箭頭 `ChevronDown`
- 依賴說明 `CornerDownRight`
- 新增 `Plus`
- 移除 `X`
- 三元組箭頭 `ArrowRight`
- 類型選單的勾 `Check`
- 上一步 `ChevronLeft`、下一步 `ChevronRight`（沿用）

「?」說明鈕照原型是圓形按鈕內的文字「?」，不是圖示。

## 響應式與 a11y

**斷點**：

- 共用斷點依 brand.md：手機 `max-width: 767px`、桌面 `min-width: 768px`。
- task-new 自己的斷點：1100（兩欄改上下）。
- 480 屬階層標籤，在 #761。

| 項目             | 桌面 >1100                     | 桌面 768–1100      | 手機 ≤767                           |
| :--------------- | :----------------------------- | :----------------- | :---------------------------------- |
| 兩欄工作區       | 設定左、預覽右，各半           | 設定在上、預覽在下 | 同左                                |
| 維度卡的三欄數字 | 同一列三欄                     | 同左               | 改成直向一欄（`task-new.html:168`） |
| 面板標題         | 序號、名稱、箭頭同一行         | 同左               | 同左，名稱過長時換行，箭頭仍在最右  |
| 清單列           | 顏色方塊、輸入框、移除鈕同一行 | 同左               | 同左，輸入框縮短                    |
| 滑桿列           | 最小值、滑桿、數字欄位同一行   | 同左               | 同左，數字欄位寬度固定              |
| 操作列           | 沿用 #759                      | 同左               | 允許換行，「取消」仍在左            |

**a11y**：

- 卡片標題 `h2`，進第二步時聚焦（`tabIndex=-1`）。
- 面板：
  - 觸發鈕是原生 `<button>`，帶 `aria-expanded` 與 `aria-controls`；內容區 `role="region"`，以面板標題命名。
  - Tab 依序經過各面板標題與展開中的欄位；收合中的欄位不在 Tab 順序裡。
- 欄位：
  - 每個欄位都有 `<Label htmlFor>`；清單每一列的輸入框以「{清單名稱} {序號}」命名。
  - 移除鈕與「?」鈕都有可存取名稱；必填欄位 `aria-required="true"`。
- 開關：Switch 是 `role="switch"`；開關卡片的狀態字以 `aria-describedby` 連到開關。
- 阻擋訊息放在 `aria-live="polite"` 區域，並以 `aria-describedby` 連到出錯的欄位。
- 預覽：
  - 圈選需要滑鼠拖曳，原型沒有鍵盤等價操作；類型 chip、步驟鈕、刪除鈕、滑桿、數字欄位、作答框都可用鍵盤操作。
  - 圈選沒有鍵盤方式不算新發現：屬 04-02 作答區的同一個議題，這裡不另立。
  - 作答 chip 用 `aria-pressed` 表示作用中，不只靠顏色（單一標籤另有圓形記號）。
  - 滑桿是原生 `input[type=range]`，以維度名稱命名；當前值標籤是 `output`，`aria-live="polite"`。
  - 被拒絕的圈選有文字說明（`role="alert"`），不只靠紅色。
- 對比：狀態色都用 tokens.css 的語意色；資料色只當輔助，名稱、數值與範圍都有文字（互動表「多維度」列）。

## 版面與控制項對照

斷點寫實際寬度：

- 桌面 1470：寬於 1100，兩欄並排。
- 桌面 1024：在 768 到 1100 之間，上下排列。
- 手機 390。

原型視圖是 `design/system/handoff/manifest.json` 的 ID。第二步只有一個視圖 `task-management/task-new#state-step2`，下表寫成 `#state-step2`，後面括號寫重現方式（第一步選了哪些輸出類型）。

| 區塊                       | 視窗寬度  | 原型視圖                                                              | 畫面狀態             | 可驗證的預期                                                                                                                                                                                                                                                                                                                                                                           | 例外    |
| :------------------------- | :-------- | :-------------------------------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------ |
| 第二步卡片與兩欄           | 桌面 1470 | `#state-step2`（選單一標籤）                                          | 已載入               | 1. 進度指示第二格是目前步驟，下面一張卡片標題「標記設定檔」；2. 卡片內「標記設定」在左、「標記預覽」在右，兩個小標字級相同、上緣對齊；3. 兩欄等寬；4. 剛進第二步沒有任何紅字                                                                                                                                                                                                           | 無      |
| 第二步卡片與兩欄           | 桌面 1024 | 同上                                                                  | 已載入               | 1. 「標記設定」整塊在上、「標記預覽」在下，兩者都佔滿卡片內容寬；2. 面板仍可展開收合                                                                                                                                                                                                                                                                                                   | 無      |
| 第二步卡片與兩欄           | 手機 390  | 同上                                                                  | 已載入               | 1. 設定在上、預覽在下；2. 頁面本身沒有橫向捲軸                                                                                                                                                                                                                                                                                                                                         | 無      |
| 面板（兩種）               | 桌面 1470 | `#state-step2`（選序列標註與單一標籤）                                | 已載入               | 1. 兩個面板都展開，標題依序是「1 序列標註」「2 單一標籤」，序號在圓形徽章裡、箭頭在最右；2. 點第一個面板標題會收合、箭頭轉向，第二個不受影響；3. Tab 到面板標題按 Enter 也能切換                                                                                                                                                                                                       | 無      |
| 面板（三種以上）           | 桌面 1470 | `#state-step2`（選單一標籤、單維度、自由文字）                        | 已載入               | 1. 只有第一個面板展開，第二、三個收合；2. 收合的面板只看得到標題列                                                                                                                                                                                                                                                                                                                     | 無      |
| 面板（實體辨識＋關係識別） | 桌面 1470 | `#state-step2`（選實體辨識與關係識別）                                | 已載入               | 1. 關係識別的面板標題下有一行「依賴：實體辨識」；2. 關係識別面板只有「語意類型標籤」與 Bypass 開關                                                                                                                                                                                                                                                                                     | 無      |
| 面板                       | 手機 390  | `#state-step2`（選序列標註與單一標籤）                                | 已載入               | 1. 面板佔滿寬度，箭頭仍在標題列最右；2. 清單列的移除鈕仍在同一行最右                                                                                                                                                                                                                                                                                                                   | 無      |
| 序列標註面板               | 桌面 1470 | `#state-step2`（選序列標註）                                          | 已載入               | 1. 只有三欄：標籤類型（PER、ORG、LOC 三列）、選取吸附（預設「字元（Character）」，下方灰字提示）、允許無法判定 (Bypass)；2. 沒有「允許重疊標記」；3. 清單下方是虛線框的「新增標籤類型」                                                                                                                                                                                                | 無      |
| 實體辨識面板               | 桌面 1470 | `#state-step2`（選實體辨識）                                          | 已載入               | 1. 依序是實體類型、選取吸附、允許重疊標記（開關卡片、已停用，P3）、允許無法判定 (Bypass)（已啟用）；2. Bypass 開啟的卡片底色比「允許重疊標記」關閉的深一階；3. 新增鈕文字是「新增實體類型」                                                                                                                                                                                            | 無      |
| 單一標籤面板               | 桌面 1470 | `#state-step2`（選單一標籤）                                          | 已載入               | 1. 標籤選項三列（positive、neutral、negative），新增鈕是「新增標籤」；2. 把一列名稱清空，「下一步」立刻停用，面板最下方出現「請完成所有必填欄位」                                                                                                                                                                                                                                      | 無      |
| 維度面板                   | 桌面 1470 | `#state-step2`（選單維度）                                            | 已載入               | 1. 只有一張維度卡，沒有移除鈕也沒有「新增維度」；2. 卡片內維度名稱在上，下一列最小值、最大值、間距三欄並排；3. 最小值改成 5、最大值 1，「下一步」停用並出現說明                                                                                                                                                                                                                        | E1；M1  |
| 維度面板                   | 桌面 1470 | `#state-step2`（選多維度）                                            | 已載入               | 1. 兩張維度卡（valence、arousal），右上角各有 X；2. 卡片清單上方沒有「維度設定」標題；3. 兩張都刪掉後，「下一步」停用，預覽顯示「請先新增維度」而不是空白                                                                                                                                                                                                                              | E1；M1  |
| 維度面板                   | 手機 390  | 同上                                                                  | 已載入               | 1. 最小值、最大值、間距改成直向排列，各佔一行；2. X 仍在卡片右上角                                                                                                                                                                                                                                                                                                                     | 無      |
| 自由文字面板               | 桌面 1470 | `#state-step2`（選自由文字）                                          | 已載入               | 1. 依序是輸入區說明（預設「請閱讀以下內容」）、作答區說明（預設「請輸入回答」）、最大字數（512）、Bypass；兩個說明標籤右邊各有「?」；2. 沒有「顯示參考答案給標記者」；3. 在作答區說明貼上 101 字，字全部留在框裡，「下一步」停用，面板最下方出現「「作答區說明」不可超過 100 字」                                                                                                      | E3      |
| 關係識別面板               | 桌面 1470 | `#state-step2`（選關係識別）                                          | 已載入               | 1. 語意類型標籤是一個空的標籤列，下方灰字提示；2. 打 `causes` 按 Enter 後出現一顆藍色標籤，輸入框清空、焦點留在輸入框；3. 標籤列空著時「下一步」仍可點                                                                                                                                                                                                                                 | 無      |
| 設定檔工具卡               | 桌面 1470 | `#state-step2`                                                        | 已載入               | 1. 卡片裡兩欄之下沒有設定檔工具卡：範本按鈕、上傳設定檔、Code 編輯區與「儲存」都不出現；2. 兩欄下緣之後直接是卡片底                                                                                                                                                                                                                                                                    | M6      |
| 多標籤面板與預覽           | 桌面 1470 | `#state-step2`（選多標籤）                                            | 已載入               | 1. 「標籤選項」是一層清單（沒有展開鈕、沒有子節點），清單下方是「新增根標籤」；2. 「最多可選數量（0 = 不限）」預設 0；3. 把上限改成 1，預覽勾一個之後其餘勾選項停用、取消後恢復；4. 清空一個標籤名稱，「下一步」停用並出現「請完成所有必填欄位」                                                                                                                                       | M3      |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選單一標籤，第一步指定了背景欄位）                    | 已載入               | 1. 預覽最上面是「原始文本」與第一筆輸入欄位的實際內容；2. 沒有「背景參考」區塊；3. 下面一條分隔線，再來是「單一標籤」標題與三顆 chip                                                                                                                                                                                                                                                   | 無      |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選自由文字與單一標籤，指定了兩個背景欄位與輸出欄位）  | 已載入               | 1. 預覽最上面是「背景參考 (Evidence)」，下面兩塊各有欄位名小標；2. 沒有「原始文本」通用區塊；3. 單一標籤的預覽在前、自由文字在最後，中間有分隔線；4. 自由文字的作答框已填入第一筆輸出欄位的值                                                                                                                                                                                          | E2；M9  |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選序列標註、單一標籤、自由文字）                      | 已載入               | 1. 先序列標註，再單一標籤，最後自由文字；2. 序列標註與自由文字沒有卡片標題，單一標籤有                                                                                                                                                                                                                                                                                                 | E2      |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選實體辨識、關係識別、自由文字）                      | 已載入               | 1. 實體辨識與關係識別兩塊在前，自由文字在最後；2. 自由文字沒有輸入內容卡，但有輸入區說明標題                                                                                                                                                                                                                                                                                           | E2；M7  |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選序列標註與自由文字）                                | 已載入               | 1. 序列標註在前、自由文字在最後；2. 自由文字仍有輸入內容卡，內容是第一筆的輸入值；3. 自由文字的輸入區說明標題在輸入內容卡之上                                                                                                                                                                                                                                                          | E2；E6  |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選單一標籤，輸入是 60 則的已確認對話串）              | 已載入               | 1. 「原始文本」下是一則一列的對話串，列出檢視回傳的則數（預算足夠時是 50 則）；2. 最後一列灰字「…還有 {60 減列出的則數} 則發言未顯示」（50 則時是 10）                                                                                                                                                                                                                                 | M11     |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選單一標籤，輸入是物件陣列但取消了對話串提議）        | 已載入               | 1. 「原始文本」下是那一欄的 JSON 原文，不是其中某個子欄位的字；2. 超過 500 字時結尾是「…」                                                                                                                                                                                                                                                                                             | 無      |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選單一標籤，第一筆的輸入值大到被 `firstRecord` 省略） | 已載入               | 1. 「原始文本」下是一行灰字「這一欄內容太大，無法預覽」，不是空白框，也不是範例文字；2. 第一筆輸入值是空字串時則是空的文字框、沒有這句話                                                                                                                                                                                                                                               | M13     |
| 預覽共通                   | 桌面 1470 | `#state-step2`（選自由文字，第一筆的輸入值是空字串）                  | 已載入               | 1. 輸入內容卡是空的，沒有範例文字、也沒有出現背景或輸出欄位的內容                                                                                                                                                                                                                                                                                                                      | E4      |
| 預覽共通                   | 手機 390  | `#state-step2`（選單一標籤）                                          | 已載入               | 1. 預覽在設定之下，佔滿寬度；2. chip 自動換行                                                                                                                                                                                                                                                                                                                                          | 無      |
| 序列標註預覽               | 桌面 1470 | `#state-step2`（選序列標註）                                          | 試標                 | 1. 「原始文本」標題下是原文，原文下面「標籤類型」與三顆 chip；2. 圈一段再點 PER，那段變成 PER 的顏色並加底線，下方出現「已標記清單」；3. 再圈一段和它相交的範圍：那段變紅、下方一列紅框說明「新圈選範圍與既有標記重疊：…」；此時點 ORG，紅色選取仍在、清單沒有多一列；4. 圈一段頭接著既有標記尾的範圍再點類型：正常新增                                                                | M4      |
| 序列標註預覽               | 桌面 1470 | 同上（選取吸附改成「詞」）                                            | 試標                 | 1. 改成「詞」後，既有標記的位置與顏色都不變，也沒有出現錯誤；2. 在不支援詞界的瀏覽器替身下圈選，落點照拖到的位置，面板上仍顯示「詞」                                                                                                                                                                                                                                                   | 無      |
| 實體辨識預覽               | 桌面 1470 | `#state-step2`（選實體辨識）                                          | 試標                 | 1. 先圈一段：那段反白，沒有任何提示文字；2. 再圈另一段：只有新的那段反白；3. 點 aspect：那段變成 aspect 的顏色，aspect chip 變實心，下方出現「已標記實體」；4. 再圈一段：直接用 aspect 新增                                                                                                                                                                                            | 無      |
| 關係識別預覽               | 桌面 1470 | `#state-step2`（選關係識別）                                          | 已載入               | 1. 原文沒有任何高亮；2. 狀態列 E1、Rel、E2 三格都是「—」，E1 是目前要填的（藍框）；3. 只有「E1/Arg1」可按，其餘步驟鈕停用；4. 三元組清單顯示「（尚無三元組，請從上方新增）」；5. S101、S102（「類型」鈕的有無）不在這個畫面驗，以元件測試傳入固定實體與三元組驗（Q17）                                                                                                                 | M5；M12 |
| 單一標籤預覽               | 桌面 1470 | `#state-step2`（選單一標籤）                                          | 試標                 | 1. 點 positive，它變實心；2. 點 neutral，positive 恢復空心、neutral 實心；3. 再點 neutral，三顆都空心；4. 點的同時「原始文本」不閃動                                                                                                                                                                                                                                                   | 無      |
| 維度預覽                   | 桌面 1470 | `#state-step2`（選單維度）                                            | 試標                 | 1. 維度名稱「score」前面有色點；下一行左邊是「1」，中間滑桿的滑塊上方標著「3」，右邊數字欄位是 3；2. 拖動滑桿，上方標籤與數字欄位同步變；3. 在數字欄位打 3.4，滑塊移到 3.4、值沒被改成 3；4. 打 20 後按 Enter，變成 5                                                                                                                                                                  | 無      |
| 維度預覽                   | 手機 390  | 同上                                                                  | 試標                 | 1. 最小值、滑桿、數字欄位仍在同一行；2. 滑桿可拖                                                                                                                                                                                                                                                                                                                                       | 無      |
| 自由文字預覽               | 桌面 1470 | `#state-step2`（選自由文字，沒有輸出欄位）                            | 試標                 | 1. 由上而下：「請閱讀以下內容」、輸入內容卡、「請輸入回答」、空的作答框（提示「在此輸入回答…」）、右下「0 / 512」；2. 作答框上方沒有「回答」兩字；3. 把輸入區說明改成「請讀文章」，預覽標題立刻變成「請讀文章」；4. 清成空白後，預覽那個位置是空的，不是「請閱讀以下內容」                                                                                                             | 無      |
| 操作列                     | 桌面 1470 | `#state-step2`                                                        | 已載入               | 1. 左邊「取消」（原型 `.btn.btn-ghost` → `ghost` 變體，透明底，字色同 #759）；2. 右邊依序「上一步」（原型 `.btn.btn-secondary` → `outline` 變體，底色 `--color-white`／`bg-card`）與「下一步」（原型 `.btn.btn-primary` → `cta` 變體，底色 `--color-cta`）；3. 用預設值進來時「下一步」可點；4. 條件沒過時「下一步」停用，滑鼠與 Tab 加 Enter 都沒反應，停用時是前端 Button 的停用外觀 | E5；M10 |
| 操作列                     | 手機 390  | 同上                                                                  | 已載入               | 1. 「取消」仍在左；2. 空間不夠時右側兩顆換到下一行，不超出操作列                                                                                                                                                                                                                                                                                                                       | 無      |
| 返回第一步                 | 桌面 1470 | `#state-step1`、`#state-step2`                                        | 第二步→第一步→第二步 | 1. 在第二步把 PER 改名、新增一個維度，再點「上一步」：回第一步，名稱、檔案、用途、三組選擇都在；2. 再點「下一步」：剛才改的設定都在，預覽上先前的試標已清空；3. 回第一步取消勾選一種輸出類型再回來：那種的面板不見，其他面板的設定不變                                                                                                                                                 | 無      |
| 切回頁籤                   | 桌面 1470 | 無（07-02 行為）                                                      | 切回                 | 1. 在第二步改了設定、試標了幾段後點側欄「儀表板」，沒有確認視窗；2. 點回新增任務頁籤：停在第二步，設定還在，試標清空，面板展開狀態依第 2 條重算                                                                                                                                                                                                                                        | 無      |

控制項變體與底色，依 `design/system/components/button.md` 的原型 class 對照：

| 控制項               | 原型 class                                                                                          | 前端變體                                                       | 底色                                               | 與原型                                                               |
| :------------------- | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------- | :------------------------------------------------------------------- |
| 「取消」             | `.btn.btn-ghost`                                                                                    | `ghost`（沿用 #759 的 `WizardActionBar`，另加 `text-primary`） | 透明                                               | 近似（button.md）                                                    |
| 「上一步」           | `.btn.btn-secondary`                                                                                | `outline`                                                      | `bg-card`（`--color-white`）                       | 近似（button.md：原型透明底）                                        |
| 「下一步」           | `.btn.btn-primary`                                                                                  | `cta`                                                          | `--color-cta`                                      | 靜態一致；hover 見 button.md E-1（維護者 2026-12-22 核可，不在本單） |
| 「下一步」停用       | `.btn.btn-primary[disabled]`（`opacity .4`）                                                        | `cta` 加 `disabled`                                            | `--color-control-disabled`                         | E5                                                                   |
| 清單與維度卡的移除鈕 | `.entity-remove-btn`（透明、`--color-ink-muted`，hover `--color-error` 字與 `--color-error-bg` 底） | `ghost` 加 icon 尺寸                                           | 透明                                               | M5                                                                   |
| 新增鈕               | `.add-row-btn`（透明、1px 虛線 `--color-border`）                                                   | `neutral-outline` 加 `xs`，框改虛線                            | `bg-card`（`--color-white`）                       | M5                                                                   |
| 關係識別步驟鈕       | inline（啟用 `--color-primary` 底、`--color-on-cta` 字）                                            | `default` 加 `xs`                                              | `--color-primary-strong`（原型 `--color-primary`） | M5                                                                   |
| 三元組「類型」鈕     | inline（透明、`--color-primary` 框、`--color-primary-strong` 字）                                   | `outline` 加 `xs`                                              | `bg-card`（`--color-white`）                       | M5                                                                   |
| 清單「刪除」鈕       | inline（透明、`--color-error` 框與字）                                                              | `error-soft` 加 `xs`                                           | `--color-error-bg`（原型透明）                     | M5                                                                   |
| 作答 chip            | `.chip`、`.chip--lg`（G-50）                                                                        | 不是 Button，AnswerChip                                        | 預設透明；作用中為資料色                           | 一致                                                                 |
| 開關                 | `.toggle-switch`（`task-config.css:243`–`:248`）                                                    | Switch                                                         | 開 `--color-primary`（`bg-switch-on`）             | 一致（toggle-switch.md）                                             |

### 已核可例外

| 編號 | 區塊                       | 與原型的差異                                                                                                                                             | 依據                                                                                                                                                                                                               |
| :--- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 第二步的離開條件、維度面板 | 最小值不小於最大值、間距不大於 0、多維度一個維度都沒有，都擋下「下一步」並說明；原型 `validateStep2` 不檢查這三項                                        | 規格 03-02 §每一種輸出類型的設定欄位 設定欄位表、§卡控機制 第二步「最小值」「多維度」兩列、S144–S146；[#760 Ready gate 通過留言](https://github.com/label-suite/label-suite/issues/760#issuecomment-7644103997) G1 |
| E2   | 預覽的先後                 | 任何組合都固定：自帶輸入而不顯示背景的類型在前，其他類型在中，自由文字在最後。原型在實體辨識與關係識別一起選時，其餘類型改依勾選順序排，沒有套用這個規則 | 規格 03-02 §標記預覽的共通規則 補充條「有固定的先後」、S173；同一則留言 G2                                                                                                                                         |
| E3   | 自由文字的兩段說明         | 輸入框不設 `maxlength`，超過 100 字時保留內容並擋下、顯示可定位的錯誤；原型設了 `maxLength = 100`，打不出第 101 字，也就看不到錯誤                       | 規格 03-02 §卡控機制「自由文字的輸入區說明或作答區說明……超過 100 字」列（「建立者打的內容留著」）、S148                                                                                                            |
| E4   | 預覽的輸入文字             | 已上傳資料集而第一筆的輸入值是空的時，通用輸入區塊與自由文字的輸入內容卡顯示空的，不換成範例文字；原型在取不到文字時退回範例文字                         | 規格 03-02 §標記預覽的共通規則 第 2 條（「還沒上傳」才用範例文字）、§八種輸出類型的預覽互動 第 9 條、S154                                                                                                          |
| E5   | 「下一步」停用時的外觀     | 前端 Button 的停用外觀（`--color-control-disabled` 底、`--color-border` 框、`--color-ink-muted` 字），不是原型的 `opacity .4`                            | `openspec/changes/archive/2026-11-20-frontend-skeleton/clarification.md` Q17（維護者 2026-11-20）：對不到 token 的停用底色取最接近的既有 token                                                                     |
| E6   | 自由文字的輸入內容卡       | 只有和實體辨識一起選時不畫；和序列標註或關係識別一起選時仍畫。原型只要有任何其他自帶輸入的類型就不畫                                                     | 規格 03-02 §八種輸出類型的預覽互動 第 10 條（「和實體辨識一起選時」）；clarification Q18 照規格字面                                                                                                                |

原型與規格之間其他的差異，都由主 session 依維護者的概括授權在 clarification 裁定，後來由維護者核可或改判，如下。

下表原由主 session 依維護者的概括授權，在 `clarification.md`（ad7731fc）代為裁定。[維護者 2026-12-13 的留言](https://github.com/label-suite/label-suite/issues/760#issuecomment-7668410361)整批核可 M1–M14；M14 同時符合`docs/development/rules/frontend-agent-rules.mdx` F6 的取值通則。M3、M6–M10、M12 的差異已隨 #761、#762 消失。M5 於 2026-12-22 改判，見下一節。

| 編號 | 區塊                     | 與原型的差異                                                                                                                                                                           | 偏離原型的理由                                                                                                                                     | 裁定者與日期                                 |
| :--- | :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| M1   | 阻擋訊息、移除鈕名稱     | 原型沒有的字句：最小值不小於最大值、間距不大於 0、多維度沒有維度三句阻擋訊息，訊息前加面板名稱，英文移除鈕 `Remove`                                                                    | 規格要求擋下時「顯示要怎麼改」、錯誤「指得出位置」，原型只有一句籠統的必填訊息；原型的移除鈕兩種語言都寫「移除」，英文介面需要英文名稱             | 主 session，clarification Q11，2026-12-12    |
| M2   | 多維度預覽               | 不是差異：維度沒有名稱時照原型顯示 `(unnamed)`（中文介面也是英文），記錄在這裡供維護者確認                                                                                             | 依裁定沿用原型文案；中文介面出現英文字，需要維護者知道                                                                                             | 主 session，clarification Q11，2026-12-12    |
| M3   | 多標籤面板與預覽         | 標籤選項是一層清單、預覽是一層勾選；原型是階層樹與可搜尋的階層選擇器                                                                                                                   | 階層樹屬 #761 的 §階層標籤的編輯與選取；S147 要有清單才驗得到；一層清單就是樹的根層，#761 擴充時不必重寫                                           | 主 session，clarification Q3，2026-12-12     |
| M4   | 序列標註的拒絕回饋       | 用 `--color-error`、`--color-error-bg`、`--color-error-border`；原型寫 `--color-danger*`                                                                                               | 原型用的名稱在 `tokens.css` 不存在，原型實際畫不出顏色；缺口由本單登記到 `design-gaps.md`（§共用層異動）                                           | 主 session，clarification Q15，2026-12-12    |
| M6   | 第二步卡片               | 不畫設定檔工具卡（範本、上傳、Code 與「儲存」）                                                                                                                                        | 工具卡屬 #761 的 §設定檔工具；本單只做檢查規則，離開條件第 2、3 條視為成立                                                                         | 主 session，clarification Q2，2026-12-12     |
| M7   | 預覽：實體辨識＋關係識別 | 畫成兩塊獨立預覽，依固定先後排列；原型是一塊「整合預覽」                                                                                                                               | 整合預覽屬 #761；規格允許兩者同時選，本單不能擋                                                                                                    | 主 session，clarification Q4，2026-12-12     |
| M8   | 每一型預覽的底部         | 不畫「無法判定」勾選；原型每一型底部都有                                                                                                                                               | §無法判定 的預覽行為屬 #761；面板的 Bypass 開關照畫                                                                                                | 主 session，clarification Q5，2026-12-12     |
| M9   | 預覽的預填               | 只有自由文字作答框以第一筆輸出值預填；原型的單一標籤、序列標註、維度等也會依輸出欄位預先選好                                                                                           | §從資料集帶入預設值 屬 #761；S120 在本單                                                                                                           | 主 session，clarification Q6，2026-12-12     |
| M10  | 第二步「下一步」之後     | 進第三步骨架（卡片只有標題、「下一步」不能點）；原型是完整的第三步                                                                                                                     | 第三步屬 #762；比照 #759 決議 7 對第二步的做法                                                                                                     | 主 session，clarification Q7，2026-12-12     |
| M11  | 對話串預覽               | 最多列 50 則（預算不夠時更少），有沒列出的則時最後一列顯示「…還有 {n} 則發言未顯示」；原型 `renderDialogueThread` 列 20 則後無聲截斷                                                   | 上限依 design D4；規格補充條不允許讓建立者以為內容就這麼多，無聲截斷會誤導；文案原型沒有，採本份提案                                               | 主 session（planning review），2026-12-12    |
| M12  | 關係識別預覽             | 產品畫面畫空的建構器，沒有高亮實體；原型以資料集帶入的實體高亮                                                                                                                         | 實體來源屬 #761 的預填；本單不另造規格沒有的示範實體                                                                                               | 主 session，clarification Q17，2026-12-12    |
| M13  | 預覽                     | 第一筆的某一欄太大而被省略時，顯示「這一欄內容太大，無法預覽」；原型沒有這個狀態                                                                                                       | design D4 的預算只能放剩下的空間，放不下的欄位不帶內容；畫成空白會和「資料是空的」混淆，也可能讓建立者以為輸入欄位沒有值。文案原型沒有，採本份提案 | 主 session（planning re-review），2026-12-12 |
| M14  | 面板序號徽章             | 徽章數字字級是 12px（`--text-label`）；原型 `.output-type-index-badge` 是 11px。其餘相同：20px 圓形、`--color-primary` 底、`--color-on-cta` 字（尺寸量測見 `acceptance.md`，9e124a66） | `tokens.css` 沒有 11px 的字級，依 frontend-skeleton clarification Q17 取最近的既有刻度，不寫死值                                                   | 主 session，2026-12-12                       |

### 照原型修正（不是例外）

M5 的五顆按鈕，2026-12-22 改判如下：「刪除」鈕照原型，由 [#1162](https://github.com/label-suite/label-suite/issues/1162) 修正；步驟鈕、「類型」鈕（[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 2 題）與移除鈕（第 5 題）照原型，由 [#1177](https://github.com/label-suite/label-suite/issues/1177) 修正；新增鈕接受現狀（第 4 題）。

| 編號 | 區塊               | 與原型的差異                                                                                                                                                                             | 偏離原型的理由                                                                                                                                    | 裁定者與日期                              |
| :--- | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------- |
| M5   | 五顆沒有對照的按鈕 | 移除鈕 `ghost`（icon）、新增鈕 `neutral-outline` `xs` 加虛線框、關係識別步驟鈕 `default` `xs`、「類型」`outline` `xs`、「刪除」`error-soft` `xs`；底色與原型的 inline 樣式不同，見變體表 | `button.md` 沒有這幾個原型樣式的對照，前端不得自造按鈕（F5），只能選最接近的既有變體；對照列由本單補進 `button.md`（§共用層異動），一致程度照實寫 | 主 session，clarification Q15，2026-12-12 |

## clarification 決議

本份原列的待決（system-analysis 的 11 題與本份的 U1–U7）與規劃審閱新增的兩題已由 `clarification.md`（ad7731fc）定案，本份沒有未決問題。下表只寫落在本份的哪裡。

| 原題                                  | clarification | 決議                                                             | 落在本份                                   |
| :------------------------------------ | :------------ | :--------------------------------------------------------------- | :----------------------------------------- |
| 「下一步」不能點還是點了才擋          | Q1            | 不能點，訊息即時出現在設定面板最下方，只顯示第一筆               | 「什麼時候才能離開第二步」                 |
| 設定內容區、儲存與上傳                | Q2            | 選（c）：本單只做規則，工具卡屬 #761                             | M6、離開條件                               |
| 多標籤                                | Q3            | 一層清單加「最多可選數量」，預覽一層勾選                         | M3、面板欄位表、預覽互動表、版面對照       |
| 實體辨識＋關係識別                    | Q4            | 兩塊獨立預覽                                                     | M7                                         |
| Bypass                                | Q5            | 面板的開關要出現、預設開啟；預覽勾選屬 #761                      | 面板欄位表、M8                             |
| 預填與項目對小標                      | Q6            | 只預填自由文字；小標用輸入欄位原始名稱                           | M9、預覽共通                               |
| 「下一步」之後                        | Q7            | 第三步骨架                                                       | M10、「進入、離開與返回」                  |
| 預覽先後                              | Q8            | `previewOrder` 各型不重複，不用勾選順序                          | E2、「預覽的共通規則」、`preview-order.ts` |
| 任務設定驅動                          | Q9            | 預覽登錄表以 `preview` 為鍵                                      | 元件樹 `OutputPreview`、版面               |
| S79 走不到（U1）                      | Q10           | 照規則做，以元件測試驗                                           | 「預覽的共通規則」文字來源                 |
| 原型沒有的文案、`(unnamed)`（U2、U6） | Q11           | 採本份提案                                                       | M1、M2、文案表                             |
| G3（S47、§清單標題 第 6 條）          | Q14           | 移交 #779、#775；本單只做第二步預覽的對話串呈現                  | `DialogueThread`、預覽共通                 |
| 拒絕回饋 token、五顆按鈕（U3、U5）    | Q15           | 採本份建議                                                       | M4、M5、變體表                             |
| 預覽資料被摘要截掉                    | P1            | Worker 多產生「第一筆預覽」檢視                                  | 「資料來源」                               |
| 檢查的回傳                            | P2            | 規則回完整清單，畫面只顯示第一筆                                 | `validate-label-config.ts`、阻擋訊息       |
| 實體辨識「允許重疊」的預設值          | P3            | 預設「否」                                                       | 版面對照「實體辨識面板」                   |
| 多標籤的預設值                        | P6            | 改成一層的預設清單                                               | 版面對照「多標籤面板與預覽」               |
| `--color-text-soft`（U4）             | P4            | 前端讀 `--color-ink-muted`                                       | 「元件與 design token」說明                |
| 後端也要一份檢查（U7）                | P5            | 有，`validate_output_settings`                                   | `validate-label-config.ts`                 |
| 面板順序                              | Q16           | 依第一步的勾選順序                                               | 「設定面板」                               |
| 關係識別的實體來源                    | Q17           | 實體由 props 傳入，產品畫面是空的建構器；S101、S102 以元件測試驗 | 預覽互動表「關係識別」、版面對照、M12      |
| 自由文字的輸入內容卡                  | Q18           | 只有和實體辨識一起選時不畫                                       | 預覽互動表「自由文字」、E6、版面對照       |
