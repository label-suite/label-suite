# Proposal

## Why

維度的間距現在只要求大於 0。範圍 1 到 6 配間距 7 可以存，滑桿卻只能選 1；間距 0 的錯誤又只列在設定面板最下方，離出錯的欄位很遠。規格 03-02 的 Q33、Q34（維護者裁定 2026-12-22，#1158）已把兩件事定案，本單把它做進程式。

## What Changes

- 單維度與多維度新增一條規則：間距不能大於最大值減最小值。剛好等於、除不盡都可以。新增任務的第二步、任務詳情的設定分頁、後端建立任務與儲存任務設定三處用同一套規則，前後端各一份、答同一份案例清單。
- 後端 `_dimension` 多一個規則代碼 `step_exceeds_range`，排在 `step_not_positive` 之後、`too_few_items` 之前，前端同名同序。
- 比較前把最小值、最大值、間距依最長的小數位數換成整數（0.1 到 0.4 配 0.3 可以前進）；既有的「最小值小於最大值」一起改用同一個比較。
- 設定欄位的錯誤改成兩處顯示：每個出錯欄位下方寫自己的原因（欄位框標示錯誤），面板最下方的彙總維持只講第一個原因。新增任務與任務詳情共用同一個面板，兩邊一起生效。
- 預覽滑桿的停點改成「最小值起每次加一個間距，最後一格是最大值」，拖曳與鍵盤共用，讓規格 S228、S229 的「最後一格停在最大值」成立。
- 新增中英文訊息 `blocker.stepTooLarge`；維度欄位與錯誤訊息補斷行，確認 390 px 寬、名稱很長又沒有空白時頁面不橫向捲動。
- 已存的草稿任務間距過大時，打開就顯示錯誤，改好才能儲存；已發布任務設定凍結，不重新檢查。
- 不遷移既有資料；沒有 migration、新端點、新欄位或新錯誤碼。**BREAKING**（行為）：過去能存的「間距大於範圍」設定，現在會被 400 擋下（`TASK_CREATE_INVALID`、`TASK_SETTINGS_INVALID`）。

引用的需求來源：規格 03-02 §每一種輸出類型的設定欄位、§什麼時候才能離開標記設定檔、§卡控機制、§邊界情況、S226–S229、Q33、Q34；規格 03-03 §設定分頁的區塊導覽與編輯 第 21 條、§邊界情況「任務已離開草稿」；issue #1159 與兩則 Ready gate 留言、規劃時的八項決定（2026-12-23）。待決問題：`system-analysis.md` 的 1 至 8，八項已有決定，由 clarification 逐項確認。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `task-label-config`：「第二步的設定檢查」加入間距上限；「阻擋訊息即時出現且只列第一個」改成欄位下方與最下方兩處顯示；「檢查結果有固定的代碼與位置」加入新規則代碼與順序；既有 Scenario 中「`aria-describedby` 連到最下方訊息」的敘述隨之調整；「維度預覽的滑桿與數字欄位」加入停點規則（S228、S229）。

## Impact

- 後端：`backend/app/modules/task/output_settings_rules.py`、`backend/tests/unit/task/output_settings_cases.json` 與其讀取測試、`test_task_create_validation.py`、`test_task_label_config_update.py`。
- 前端：`task-new/label-config/` 的檢查器、第二步提示句、設定內容區錯誤文字、維度與各欄位元件、`field-a11y.ts`；`task-detail/settings/label-settings/label-settings-editor.tsx`；共用 `components/field-error.tsx`（加斷行）、`preview/regression-slider.tsx`（停點）；兩語系 `taskNew.json`；兩處宿主改傳全部問題；各一個新增任務與任務詳情的 E2E（S226–S229）。
- 文件：`openapi.json` 與 `error-codes.mdx` 查證後不需要改（現況不逐一列出規則代碼）；`frontend-routes.mdx` 已在規劃時校正。`docs/specs/`、PRD、`design/prototype/`、`design/system/tokens/` 不動；新增任務是凍結頁，差異記在 ui-design 的已核可例外，任務詳情原型由另開的同步單處理。
- 與 #1199、#1147 重疊的檔案（兩份 openapi、`error-codes.mdx`）因不改而不衝突。
