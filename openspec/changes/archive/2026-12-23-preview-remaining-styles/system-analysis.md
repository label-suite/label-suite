# System Analysis

## 需求依據

| 來源                                               | 章節／編號                                                                                            | 摘要（一句）                                                                                         |
| :------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| Issue #1177                                        | 問題描述（八列表）、工作項目、Ready gate 紀錄                                                         | 標記預覽剩下八處與三處移除鈕照原型；Ready gate 為「完全一致」，不需原型同步單                        |
| Issue #1164                                        | 維護者 2026-12-22 裁定第 2、5 題                                                                      | 第 2 題照原型，長文字一行加刪節號（W7）、清單最高 160px（W8）保留前端；第 5 題移除鈕照原型，滑過變紅 |
| 規格 03-02、03-03                                  | §規格、驗收標準                                                                                       | 全文沒有這些樣式的條文（沿用 #1162 的結論：規格不定外觀）                                            |
| 主規格 `task-label-config`                         | §預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現（第 1249 行起）                                | #1162 立的外觀需求，涵蓋 chip、清單、原文塊、刪除鈕；本次的八項不在它的範圍內                        |
| 已歸檔 `2026-12-22-label-preview-prototype-styles` | `ui-design.md` §已核可例外 E1 到 E9                                                                   | 預覽外觀的前一輪；E7（單行刪節號）、E8（清單 160px）、E9（焦點外框）仍成立                           |
| 已歸檔 `2026-12-22-pair-segment-positions`         | `ui-design.md` §已核可例外 E1 到 E15                                                                  | 項目對預覽（前晚合併）：E5、E6（兩塊小標）、E8、E10 到 E14 與本次同檔                                |
| 原型                                               | `design/prototype/pages/task-management/task-config.css`、`task-config.engine.js`、`task-detail.html` | 目標樣式的來源                                                                                       |
| 設計系統                                           | `design/system/components/button.md` 對照表第 50、51、53、54、55、57 列                               | 這幾列已寫「裁定改照原型，見 #1177」，待本次同步                                                     |

## 範圍

- 這次包含：issue 的八列（小標題、區塊間距、兩個「無法判定」排法、E1／Rel／E2 欄位、步驟鈕與「類型」鈕、關係徽章、「原始文本」標題、移除鈕 hover）；三處移除鈕（新增任務第二步、第四步、任務詳情標記說明）共用一種新樣式；`button.md` 同步；沿用 `e2e/shared/label-preview-styles.ts` 補斷言；`compare-prototype-impl.mjs` 對照後沒有未登記差異。
- 這次不包含：行為、文案、資料、權限、端點；規格、原型、`design/system/tokens/` 的修改；長文字一行加刪節號與清單 160px（維護者裁定保留）；卡片與對話框標題的字體（#1176、#1185）；issue 沒點名的其他移除鈕（見下表，只列不改）。

## 業務流程

不適用：本單只改樣式，不動流程；依規格 03-02 §業務流程、規格 03-03 §業務流程。

## 受影響元件與頁面

預覽的路徑：新增任務第二步 `step-two-card.tsx` 與任務詳情標記設定 `label-settings-editor.tsx` 都經 `LabelPreviewPanel`（`preview/label-preview-panel.tsx`），兩頁同一份元件。除特別註明，下列檔案都在 `frontend/src/features/task-management/task-new/label-config/preview/`；原型欄的 `css` 指 `design/prototype/pages/task-management/task-config.css`，`js` 指同資料夾的 `task-config.engine.js`。

### 八列對照

| #   | 項目                                             | 現在由誰畫                                                                                                                                                                    | 原型在哪畫                                                                                                                                                               | 受影響的預覽                                                                                 |
| :-- | :----------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| 1   | 小標題：標籤類型、已標記清單、實體類型、關係類型 | `span-parts.tsx:47`（`TypeChips`，標籤類型與實體類型）、`marked-span-list.tsx:69`（已標記清單）、`relation-builder.tsx:266`、`:278`（關係類型、已建立的三元組）               | css `.annotation-preview-task-title`（`:419`）；js `:3422`、`:3462`、`:2073`、`:2617`；`task-detail.html:1446` 另有一份 15px 版（見待決 1）                              | 序列標註、實體辨識（單獨）、關係識別（單獨）、整合預覽；單篇與項目對都有；新增任務與任務詳情 |
| 2   | 區塊間距                                         | 各預覽根容器 `gap-(--space-sm)`：`sequence-tagging-preview.tsx:130`、`entity-recognition-preview.tsx:40`、`entity-relation-preview.tsx:68`、`:150`；`relation-builder.tsx` 同 | css `.annotation-preview`（`:416`）`gap:10px`，加 js 各標題 `margin-bottom:6px`、chip 列 `margin-bottom:12px`                                                            | 同第 1 列；單一標籤、階層、滑桿、自由文字的容器未量，見待決 3                                |
| 3   | 兩個「無法判定」排法                             | `bypass-tick.tsx` 的 `BypassRow`（`flex flex-wrap gap-(--space-sm)`），整合預覽 `entity-relation-preview.tsx:161` 放兩顆                                                      | js `:2717` 的 `preview-bypass-row`：`flex-wrap`、`gap:8px`（原始碼寫法與前端相同，與 issue 的「上下排」不一致，見待決 2）                                                | 只有整合預覽有兩顆（實體辨識與關係識別同時選且各自開「允許無法判定」）；其他預覽只有一顆     |
| 4   | E1／Rel／E2 欄位                                 | `relation-builder.tsx` `RelationSteps` 內三個 `<span>`（`rounded-(--radius-sm) border bg-card px-2 py-0.5`）                                                                  | js `:2086` 的 `chip()`（inline，`border-radius:999px`、1.5px 框、粗灰字）                                                                                                | 關係識別（單獨）、整合預覽；單篇與項目對                                                     |
| 5   | 步驟鈕與「類型」鈕                               | `relation-builder.tsx` `RelationSteps`（`Button` 預設變體、`xs`；退回為 `outline`）與 `TypeMenu`（`outline`、`xs`）                                                           | js `stepBtn`（`:2104` 起，inline：4px 12px、6px 圓角、0.8rem、600、1.5px 框，停用時透明底、`opacity:.6`）；類型鈕 inline（`:2250` 起）                                   | 同第 4 列；「類型」鈕只在設定了語意類型時出現                                                |
| 6   | 三元組中間的關係徽章                             | `triple-end.tsx`（`relation` 時 `rounded-full bg-accent px-2 py-0.5 font-semibold`）                                                                                          | css `.absa-relation-badge`（`:488`）、`.re-preview-relation-badge`（`:446`）：700、`1px 7px`、1px 框（主色 30%）                                                         | 同第 4 列（有三元組時）                                                                      |
| 7   | 序列標註的「原始文本」標題                       | `sequence-tagging-preview.tsx:131`（`h5`，`text-(length:--text-label) font-semibold text-muted-foreground`）                                                                  | 文字來自 `task-config.data.js`，樣式同第 1 列的小標題                                                                                                                    | 只有序列標註單篇；項目對改用 `segment-block.tsx` 的各塊小標（已核可例外 E5、E6，見下節）     |
| 8   | 移除類的小圖示鈕 hover                           | 見下節                                                                                                                                                                        | css `.entity-remove-btn:hover`（`:174`）、`.upload-file-remove:hover`（`:27`）、`.taxonomy-action-btn.danger:hover`（`:206`）：`--color-error-bg` 底、`--color-error` 字 | 新增任務第二步（類型、階層標籤）、第四步（附件）、任務詳情標記設定與標記說明（同一批元件）   |

### 移除類小圖示鈕盤點

目前共用按鈕的變體在 `frontend/src/components/ui/button.tsx`（共用層）；`ghost` 的 hover 是 `bg-accent text-accent-foreground`（藍），`neutral-outline` 的 hover 是 `border-ring text-primary`（藍）。

| 檔案（`frontend/src/features/task-management/…`）                                            | 按鈕                                                                   | 現在的變體                                   | issue 點名 | 本次                                                          |
| :------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :------------------------------------------- | :--------- | :------------------------------------------------------------ |
| `task-new/label-config/settings/label-list-field.tsx:64`                                     | 移除類型（標籤、實體、關係類型列）                                     | `ghost` + `size="sm"`、`size-8 p-0`          | 是         | 改                                                            |
| `task-new/label-config/settings/taxonomy-tree-row.tsx:353`（`RowButton`，刪除那顆在 `:175`） | 刪除階層標籤                                                           | `neutral-outline` + `xs`（五顆共用同一函式） | 是         | 只有「刪除」改；其餘四顆不變                                  |
| `task-new/guidelines/guideline-file-row.tsx:84`                                              | 移除附件（第四步；任務詳情的標記說明經 `guideline-role-section` 共用） | `ghost` + `sm`                               | 是         | 改                                                            |
| `task-new/dataset/dataset-file-row.tsx:184`                                                  | 移除資料集檔案（第一步）                                               | `ghost` + `sm`                               | 否         | 只列不改；原型 `js:5549` 同為 `.upload-file-remove`，見待決 4 |
| `task-new/label-config/settings/dimension-cards.tsx:70`                                      | 移除維度卡                                                             | `ghost` + `sm`、`size-8`                     | 否         | 只列不改；原型 `js:818` 為 `.entity-remove-btn`，見待決 4     |
| `task-new/label-config/settings/tag-list-field.tsx:62`                                       | 移除標籤藥丸（原生 `<button>`）                                        | 無（不經共用按鈕）                           | 否         | 只列不改                                                      |
| `task-new/label-config/preview/taxonomy-selected-tag.tsx:26`                                 | 已選標籤藥丸的移除                                                     | `ghost` + `xs`、`size-5`                     | 否         | 只列不改（`button.md` 第 60 列已核可）                        |
| `task-new/label-config/preview/taxonomy-selector.tsx:156`                                    | 關閉階層選擇器                                                         | `neutral-outline` + `xs`                     | 否         | 不是移除，列出避免誤改                                        |
| `task-new/label-config/preview/relation-builder.tsx:149`                                     | 三元組「刪除」（文字鈕）                                               | `error-outline` + `2xs`                      | 否         | #1162 已改，不動                                              |

issue 說「共用按鈕加一種樣式」：落點是 `button.tsx` 的 `buttonVariantValues`，會連動 `pages/dev-gallery`（展示頁完整性測試）、主規格 `component-gallery` §原語宣告的 variant 集合固定、`button.test.tsx`；這是共用層異動，見「跨模組依賴」。

## 維持現狀與已登記例外

| 項目                                              | 處置                                                                                                                                                                     |
| :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 長文字單行加刪節號、清單最高 160px                | 維護者 #1164 第 2 題裁定保留（#1162 E7、E8；#1098 E8）；不改                                                                                                             |
| #1162 E1 到 E4、E6、E9；#1098 E1 到 E4、E7 到 E15 | 本次不碰這些區塊，仍成立                                                                                                                                                 |
| #1098 E5、E6（兩塊小標：12px、字距 0、不轉大寫）  | 項目對的小標是原型 `.annotation-preview-pair-label`（11px、600、大寫），不是第 1、7 列的 `.annotation-preview-task-title`；本次不改，仍成立。是否也要照第 7 列，見待決 5 |
| #1162 E5（刪除鈕 hover 換 `--color-error-bg`）    | 「三元組刪除鈕」不受影響；但 E5 寫「原型沒有 hover」，是與第 8 列不同的鈕（第 8 列是移除鈕），不因本次作廢                                                               |
| 本次可能作廢或要改寫的登記                        | `button.md` 第 50、51、57 列的「hover 不同」近似說明（改用新樣式後變一致）；第 53、54 列步驟鈕與「類型」鈕的近似說明（改後重寫）。ui-design 階段重新量測後確定           |
| 新增例外                                          | 小標題字級 15px 若取最接近的 token 為 `--text-body` 16px 或 `--text-caption` 14px（沒有 15px token），須登記；見待決 1                                                   |

## 主規格、既有測試與共用量測檔

| 類別                        | 項目                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主規格                      | `openspec/specs/task-label-config/spec.md` §預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現（第 1249 行）：本次是它的延伸（MODIFIED 或新增需求由 planner 定）；§刪除階層標籤的節點（第 705 行）：行為不變；`component-gallery`：新增變體要改它的集合；`task-creation`、`task-settings`：只描述附件移除的行為，不改                                                                                                                       |
| 斷言現有 class 或變體的測試 | `marked-span-list.test.tsx:61`、`:146`（小標與項目名稱 class）；`relation-preview.test.tsx:172`、`:181`、`:189`（刪除、類型鈕的 `data-variant`）、`:502` 到 `:504`（三元組列 class）；`segment-block.test.tsx:35`；`answer-chip.test.tsx`（未動 chip，不受影響）；`taxonomy-tree-row.test.tsx`；`ui/button.test.tsx:60`；`pages/dev-gallery/completeness.test.tsx`                                                                             |
| 共用量測檔                  | `e2e/shared/label-preview-styles.ts`（目前有 `CHIP`、`LARGE_CHIP`、`BYPASS_CHIP`、`ROW`、`BADGE`、`POSITION`、`DELETE`、`SOURCE`、`FRAME` 與 `checkSequencePreview`、`checkSingleLabelPreview`、`checkUnifiedPreview`）；呼叫它的 E2E：`task-new-step-two.spec.ts`、`task-new-pair-segments.spec.ts`、`task-settings-edit.spec.ts`。本次在同一檔補小標、欄位、步驟鈕、徽章、移除鈕的目標值；hover 不量（腳本不量 hover），E2E 以滑鼠移過去再量 |
| 對照腳本                    | `scripts/compare-prototype-impl.mjs` 與本 change 的 `style-map.json`                                                                                                                                                                                                                                                                                                                                                                           |

## 跨模組依賴

- 只在前端 `task-management` feature；不碰資料、API、權限。標記員到不了這些畫面（設定畫面）。
- 共用層：`frontend/src/components/ui/button.tsx`（新變體）、`pages/dev-gallery`（展示）；改共用層會影響派工的並行規則。
- 與 #1098：已合併（pair-segment-positions），本次建立在它的檔案上；不再有排序衝突。
- 與 #1146（`feat/trial-rounds`）：開發在 `task-detail/overview`，不同資料夾，無重疊。
- 與 #1176、#1185（`prototype-headings-dialog`，分支 `fix/prototype-headings-dialog`）：見下節。

## 與進行中變更的衝突

比對 `prototype-headings-dialog` 的 `system-analysis.md`、`ui-design.md` 與 `proposal.md`（它只有規劃檔，程式未開始）：

| 檔案或區域                                                                                                                                    | 本變更                                               | #1176／#1185                                                                               | 判斷                                              |
| :-------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- | :----------------------------------------------------------------------------------------- | :------------------------------------------------ |
| `frontend/src/components/ui/button.tsx`、`button.md`                                                                                          | 加移除鈕變體                                         | 不動（它寫「按鈕的變體與順序不變」）                                                       | 無共同                                            |
| `preview/label-preview-panel.tsx`（`h3`「標記預覽」）、`entity-relation-preview.tsx:152`（`h4`「整合預覽」）、`output-preview.tsx:26`（`h4`） | 這些標題不在 issue 八列內，不改                      | `system-analysis.md` 第 46 列與 `proposal.md` 寫「標記預覽、設定標題不在本變更，歸 #1177」 | 兩邊都不做，會落空，見待決 6                      |
| `styles/index.css`、`styles/theme.css`（#1176 新增 `heading-card`、`--heading-font`）                                                         | 小標題若要用襯線或同一組樣式才會碰                   | 新增                                                                                       | 若待決 1 選擇共用 `heading-card` 才會共同；現在無 |
| `e2e/shared/label-preview-styles.ts`、`style-map.json`                                                                                        | 補斷言                                               | 對話框與標題的 E2E 在各頁自己的 spec                                                       | 目前無共同；若 #1176 也補預覽標題斷言則會共同     |
| `label-config/settings/taxonomy-delete-dialog.tsx`                                                                                            | 不改（只改刪除鈕的樣式，在 `taxonomy-tree-row.tsx`） | 改對話框外觀                                                                               | 不同檔，無共同                                    |

沒有確定共同改到的檔案；潛在共同點只有待決 6 與 `styles/*.css`。

## 需求矛盾

- 需求文件之間：無（規格不定這些樣式）。
- Issue 與原型、程式的出入：
  - Issue 說小標是「15px」，原型 `task-config.css:419` 是 14px，只有 `task-detail.html:1446` 自己覆寫成 15px；新增任務與任務詳情的原型不同。
  - Issue 說兩個「無法判定」原型是上下排，但 `task-config.engine.js:2717` 寫的是 `flex-wrap`、`gap:8px`，與前端同寫法。
  - Issue 的移除類三處不含資料集檔案移除鈕與維度卡移除鈕，原型卻對它們用同一類 hover（`.upload-file-remove`、`.entity-remove-btn`）。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                         | 影響                                                                                                                                                  | 狀態 |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 小標題字級：新增任務的原型是 14px、任務詳情的原型是 15px，前端兩頁共用同一個元件，要取哪一個？沒有 15px 的 token（`--text-caption` 14px、`--text-body` 16px），取最接近一階是 14 或 16？（來源：Issue #1177 第 1、7 列；`task-config.css:419`；`task-detail.html:1446`；`tokens.css:105`–`:109`）                            | 第 1、7 列的目標值與斷言；是否登記一條新例外；`style-map.json` 兩頁要不要分開量                                                                       | 待決 |
| 2   | 兩個「無法判定」「上下排」的條件：原型的寫法是 `flex-wrap`，前端也是，差異應是兩顆合計寬度與容器寬度造成。要照原型的容器寬量測後才知道，還是指定「永遠上下排」？（來源：Issue #1177 第 3 列；`task-config.engine.js:2717`；`bypass-tick.tsx` `BypassRow`）                                                                   | 決定 `BypassRow` 改成直排還是只調間距；桌面 1470 與手機 390 的斷言                                                                                    | 待決 |
| 3   | 第 2 列「區塊間距」的目標值：原型是容器 `gap:10px` 加各處 `margin-bottom`（標題 6px、chip 列 12px），不是單一數值；是否整組照抄，單一標籤、階層、滑桿、自由文字（`output-preview.tsx`、`single-label-preview.tsx`）的容器也要改？（來源：Issue #1177 第 2 列；`task-config.css:416`；`task-config.engine.js:3422`、`:3430`） | 受影響的預覽數量與 E2E 斷言；有沒有新的最接近一階例外（10px、6px 沒有 token，`--space-sm` 8px、`--space-xs`）                                         | 待決 |
| 4   | 資料集檔案移除鈕（第一步）與維度卡移除鈕：issue 沒點名、原型是同一類 hover 變紅，是否一併套新樣式，還是只列不改？（來源：Issue #1177 工作項目第二條「三處」；`dataset-file-row.tsx`；`dimension-cards.tsx`；`button.md` 第 50 列「清單與維度卡的移除鈕」）                                                                   | 套用範圍與 `dataset-file-row`、`dimension-cards` 的測試；`button.md` 第 50 列要整列改還是拆                                                           | 待決 |
| 5   | 項目對預覽各塊的小標（`segment-block.tsx`，已核可例外 E5、E6）是否也隨第 7 列改成深色 700？原型對它另有樣式（`.annotation-preview-pair-label`，11px、600、大寫），#1098 才裁定過取 12px、不轉大寫。（來源：#1098 `ui-design.md` E5、E6；`task-config.css:426`）                                                              | 若要改，E5、E6 作廢並重新核可；`segment-block.test.tsx:35`；pair 預覽斷言                                                                             | 待決 |
| 6   | 「標記預覽」`h3`、「整合預覽」`h4`、各輸出類型名稱 `h4` 的字體：#1176 的文件說歸 #1177，但 issue 八列沒有它們。（來源：`prototype-headings-dialog` 的 `system-analysis.md` §範圍、`proposal.md`；Issue #1177 問題描述）                                                                                                      | 沒有人做會落空；若歸 #1177，範圍加入 `label-preview-panel.tsx`、`entity-relation-preview.tsx`、`output-preview.tsx`，並要等 #1176 先定 `heading-card` | 待決 |

## 參考檔案

- `openspec/changes/archive/2026-12-22-label-preview-prototype-styles/`（`system-analysis.md`、`ui-design.md`）
- `openspec/changes/archive/2026-12-22-pair-segment-positions/ui-design.md` §已核可例外
- `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-1176-headings-dialog/openspec/changes/prototype-headings-dialog/`（`system-analysis.md`、`ui-design.md`、`proposal.md`）
- `openspec/specs/task-label-config/spec.md`、`openspec/specs/component-gallery/spec.md`
- `design/system/components/button.md`、`design/system/tokens/tokens.css`
- `design/prototype/pages/task-management/task-config.css`、`task-config.engine.js`、`task-detail.html`
- `frontend/src/features/task-management/task-new/label-config/preview/`、`settings/`、`task-new/guidelines/`、`task-new/dataset/`、`task-detail/settings/`
- `frontend/src/components/ui/button.tsx`、`e2e/shared/label-preview-styles.ts`、`scripts/compare-prototype-impl.mjs`
- Issue #1177、#1164、#1162、#1098、#1176、#1185
