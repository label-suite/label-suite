# System Analysis

## 需求依據

| 來源                                                             | 章節／編號                                                                                                              | 摘要（一句）                                                                                                                                   |
| :--------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue #1162                                                      | 問題描述、Ready gate 紀錄                                                                                               | 維護者 2026-12-22 驗收，列出 chip 圓角、已標記清單徽章圓角、位置字型、清單刪除鈕底色四項與原型不一致；刪除鈕照原型（裁定 `#760` ui-design M5） |
| 規格 03-02（`docs/specs/03-task-management/02-task-new.mdx`）    | §規格（各預覽）、驗收標準                                                                                               | 全文沒有圓角、字型、按鈕底色的條文（以 `圓角`、`等寬`、`monospace`、`radius`、`字型` 搜尋：無相關命中）                                        |
| 規格 03-03（`docs/specs/03-task-management/03-task-detail.mdx`） | §標記設定                                                                                                               | 標記設定共用 03-02 的預覽；同樣沒有這四項樣式的條文（第 745 行的圓角條文講標記員多選按鈕，與本單無關）                                         |
| 原型                                                             | `design/prototype/pages/task-management/task-config.css:569`、`:571`、`:572`；`task-config.engine.js:2212`、`:2295`     | `.chip` 6px、`.chip--lg` 8px、`.chip--bypass` 8px；清單與三元組的「刪除」鈕是同一組 inline 樣式                                                |
| 設計系統                                                         | `design/system/tokens/tokens.css:129`–`:133`；`design/system/components/button.md` 對照表「清單與三元組的『刪除』鈕」列 | 圓角 token 只有 4／8／12／16px／full；該對照列同時涵蓋清單與三元組，目前標「近似」                                                             |
| 已歸檔決議                                                       | `openspec/changes/archive/2026-12-12-task-new-output-settings/ui-design.md` M5、變體表                                  | 五顆按鈕選最接近的既有變體；「刪除」選 `error-soft` 加 `xs`；維護者已於 #1162 裁定照原型                                                       |

## 範圍

- 這次包含（依 `clarification.md` Q1、Q2、Q4）：
  - 整組樣式一次照原型改齊，元件限於：作答 chip（含較大的與「無法判定」）、已標記清單的列、清單與三元組的「刪除」鈕。內距、字重、字級、清單列底色與框線都在內，不只 #1162 列的四項。
  - 作答 chip 圓角用 `--radius-md`（8px）；原型一般 chip 是 6px，差 2px 登記為已核可例外 E1（Q2）。
  - 位置 `(start, end)` 改等寬字；已標記清單的類型徽章圓角 4px。
  - 整合預覽補原型的白底框，原文那一塊的底色換成原型的淺灰；序列標註與單獨的實體辨識不加（Q4）。
  - `button.md` 對照表該列同步。
  - 新增任務與任務詳情各一則計算樣式斷言。
- 這次不包含：
  - 行為、文案、資料、權限、端點變更。
  - M5 另外四顆按鈕（移除鈕、新增鈕、關係識別步驟鈕、「類型」鈕），歸 #1164。
  - 三元組列的類型徽章等上述元件以外的部分。
  - 實體顏色（任務資料自帶，不是差異）。
  - 規格、原型、token 的修改（原型就是目標，規格不定這些樣式）。
  - 預覽資料夾的兩段位置改版（#1098）。

## 業務流程

不適用：本單只改樣式，不動流程；依規格 03-02 §業務流程、規格 03-03 §業務流程。

## 受影響元件與使用處

兩頁都經同一個 `LabelPreviewPanel`（`label-config/preview/label-preview-panel.tsx`）畫預覽：

- 新增任務第二步：`task-new/label-config/step-two-card.tsx:89`
- 任務詳情標記設定：`task-detail/settings/label-settings/label-settings-editor.tsx:118`

預覽由 `output-preview-registry.ts` 依輸出型態挑元件；同時選了實體辨識與關係識別時，面板改畫整合預覽 `EntityRelationPreview`（`label-preview-panel.tsx:162`，不經 registry）。各預覽出現的受影響元件（讀自程式碼）：

| 預覽                                                            | 作答 chip（`AnswerChip`）                           | 已標記清單（`MarkedSpanList`） | 三元組刪除鈕（`relation-builder.tsx:146`） |
| :-------------------------------------------------------------- | :-------------------------------------------------- | :----------------------------- | :----------------------------------------- |
| 序列標註 `span_tagging`                                         | 類型 chip                                           | 有                             | 無                                         |
| 實體辨識 `entity_spans`（單獨）                                 | 類型 chip                                           | 有                             | 無                                         |
| 關係識別 `relation_triples`（單獨）                             | 無                                                  | 無                             | 有                                         |
| 整合預覽（實體辨識＋關係識別同時選）                            | 類型 chip                                           | 有                             | 有                                         |
| 單一標籤 `single_choice`                                        | 有（`large`、`radio`）                              | 無                             | 無                                         |
| 階層標籤、滑桿、自由文字                                        | 無（階層用 `taxonomy-selector`，不經 `AnswerChip`） | 無                             | 無                                         |
| 「無法判定」chip（`allow_bypass` 開啟時；自由文字走自己的區塊） | `bypass` 形態                                       | 無                             | 無                                         |

## 跨模組依賴

- 只在前端 `task-management` feature；不碰資料、API、權限。
- 刪除鈕透明底要不要改共用變體，決定是否動 `frontend/src/components/ui/button.tsx`（共用層，影響派工並行規則），見待決問題 2。
- #1098（`[Enhancement] 03-02: 項目對的位置改為兩段各自標`，未結）：項目清單包含 `marked-span-list.tsx`、`span-parts.tsx`、`relation-builder.tsx` 與各預覽元件，與本單檔案重疊。本單先做，兩單不可並行；#1098 在本單合併後再開工，避免把圓角、字型、刪除鈕樣式改回去。兩單沒有資料或行為耦合。
- #1164（M5 另四顆按鈕）：改 `relation-builder.tsx` 的「類型」鈕與步驟鈕，與本單同檔不同行；若兩單都動 `button.tsx` 或 `button.md` 的同一張表，需排序（待決問題 2）。
- 設計系統：`button.md` 對照列同步；`tokens.css` 不動。

## 需求矛盾

- 需求文件之間：無。
- Issue 與程式碼的出入：
  - Issue 開頭說「實體辨識的整合預覽」；實際上 chip 與清單出現在序列標註、實體辨識與整合預覽三種，不只整合預覽。
  - Issue 工作項目提到 `.chip--bypass`，問題表卻沒列「無法判定」chip；程式碼 `bypass` 形態同樣是 `rounded-full`，原型是 8px。
  - Issue 只寫清單的刪除鈕，沒提三元組的；原型兩處同一組樣式、前端兩處同一變體與文案鍵、`button.md` 同一列。
  - 前端 `AnswerChip` 的內距與字重（`px-3 py-1`、`font-semibold`）與原型 `.chip`（`4px 10px`、700）也有差，issue 沒列。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                    | 影響                                                                                                              | 狀態                                                               |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- |
| 1   | 三元組列的「刪除」鈕是否在 2026-12-22 的裁定範圍內？（來源：Issue #1162 只寫「清單『刪除』鈕」；M5 與 `button.md` 該列同時涵蓋清單與三元組；`task-config.engine.js:2212`、`:2295` 同一組樣式；`relation-builder.tsx:146`。建議一併改，否則同一對照列兩處不一致）        | 決定 `relation-builder.tsx` 是否改、`button.md` 該列能否整列重寫；牽動 sd、tasks 與測試範圍（關係識別與整合預覽） | 已定案：三元組刪除鈕在範圍內，見 `clarification.md` Q1             |
| 2   | 「透明底、1.5px `--color-error` 框」用什麼方式落地：改 `error-soft` 變體（所有使用處都變，且 `button.md` 的 `.mini-btn-danger` 列目前對照 `error-soft` 並標「一致」）、新增變體，還是只在預覽處覆寫？（來源：`button.md` 第 48 與 55 列；M5 與 F5「前端不得自造按鈕」） | 改共用變體會破壞 `.mini-btn-danger` 的一致並動到共用層；覆寫與 F5 衝突；影響 sd、ui-ux、並行派工規則              | 已定案：見 `clarification.md` P3 與 `ui-design.md`                 |
| 3   | 「無法判定」chip（`.chip--bypass`，8px、虛線）是否一併改成 8px？（來源：Issue 工作項目有列、問題表沒列；`task-config.css:572`；建議一併改）                                                                                                                             | 影響 `answer-chip.tsx` 的 `bypass` 形態與斷言數量                                                                 | 已定案：一併改，見 `clarification.md` Q1                           |
| 4   | 原型 `.chip` 的內距、字重與前端不同，是否算本單範圍？（來源：`task-config.css:569`；`answer-chip.tsx`；建議不算，照 issue 四項）                                                                                                                                        | 若算，chip 尺寸變動，牽動版面與其他測試                                                                           | 已定案：整組樣式一併改，見 `clarification.md` Q1                   |
| 5   | 原型 `.chip` 是 6px，token 只有 4px 與 8px，「最接近」兩者距離相同，用哪一個？（來源：`tokens.css:129`–`:130`；Issue 表格第一列）                                                                                                                                       | 一般 chip 與大型 chip 可能變成同為 8px；影響斷言數值與 `button.md`／ui-design 的對照寫法                          | 已定案：用 `--radius-md`（8px），例外 E1，見 `clarification.md` Q2 |
| 6   | 三元組列的類型徽章（`relation-builder.tsx`，`rounded-full`）原型是否另有圓角？issue 沒提，目前不列入範圍。（來源：`relation-builder.tsx`；原型三元組列）                                                                                                                | 若原型不是 `rounded-full`，需另列一項                                                                             | 已定案：不在 Q1 的元件內，不做，見 `clarification.md`              |

## 參考檔案

- `openspec/changes/archive/2026-12-12-task-new-output-settings/ui-design.md`（M5、變體表）
- `design/system/components/button.md`、`design/system/tokens/tokens.css`
- `design/prototype/pages/task-management/task-config.css`、`task-config.engine.js`
- `docs/specs/03-task-management/02-task-new.mdx`、`03-task-detail.mdx`
- `frontend/src/features/task-management/task-new/label-config/preview/`（`answer-chip.tsx`、`marked-span-list.tsx`、`span-parts.tsx`、`bypass-tick.tsx`、`single-label-preview.tsx`、`relation-builder.tsx`、`label-preview-panel.tsx`、`output-preview-registry.ts`）
- `frontend/src/features/task-management/task-new/label-config/step-two-card.tsx`、`frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-editor.tsx`
- Issue #1162、#1098、#1164
