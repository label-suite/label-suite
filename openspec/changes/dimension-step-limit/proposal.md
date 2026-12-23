# Proposal

## Why

維度的間距現在只要求大於 0。範圍 1 到 6 配間距 7 可以存，滑桿卻只能選 1；間距 0 的錯誤又只列在設定面板最下方，離出錯的欄位很遠。規格 03-02 的 Q33、Q34（維護者裁定 2026-12-22，#1158）已把兩件事定案，本單把它做進程式。

2026-12-23 的裁定（#1294）又把同一批畫面的三件事交給本單：

- 序列標註、實體辨識與關係識別的文字裡可能沒有東西可標，關掉「允許無法判定」後標記員就沒辦法送出。
- 輸出欄位只有一部分的筆有值時，現在仍會預填有值的那幾筆。
- 預標記的位置現在用瀏覽器字串的索引算。文字裡有表情符號時，標起來的字會錯位，和 Python 產生的資料對不上。

## What Changes

### 維度的間距與錯誤的位置

- 單維度與多維度新增一條規則：間距不能大於最大值減最小值。剛好等於、除不盡都可以。新增任務的「標記設定檔」、任務詳情的設定分頁、後端建立任務與儲存任務設定三處用同一套規則，前後端各一份、答同一份案例清單。
- 後端 `_dimension` 多一個規則代碼 `step_exceeds_range`，排在 `step_not_positive` 之後、`too_few_items` 之前，前端同名同序。
- 比較前把最小值、最大值、間距依最長的小數位數換成整數（0.1 到 0.4 配 0.3 可以前進）；既有的「最小值小於最大值」一起改用同一個比較。
- 設定欄位的錯誤改成兩處顯示：每個出錯欄位下方寫自己的原因（欄位框標示錯誤），面板最下方的彙總維持只講第一個原因。新增任務與任務詳情共用同一個面板，兩邊一起生效。
- 預覽滑桿的停點改成「最小值起每次加一個間距，最後一格是最大值」，拖曳與鍵盤共用，讓規格 S228、S229 的「最後一格停在最大值」成立。
- 新增中英文訊息 `blocker.stepTooLarge`；維度欄位與錯誤訊息補斷行，確認 390 px 寬、名稱很長又沒有空白時頁面不橫向捲動。
- 已存的草稿任務間距過大時，打開就顯示錯誤，改好才能儲存；已發布任務設定凍結，不重新檢查。
- **BREAKING**（行為）：過去能存的「間距大於範圍」設定，現在會被 400 擋下（`TASK_CREATE_INVALID`、`TASK_SETTINGS_INVALID`）。

### 「允許無法判定」固定開啟（三種輸出類型）

- 序列標註、實體辨識與關係識別的開關看得到、是開啟的、不能操作，下方有一句說明。新增任務與任務詳情相同。其他五種照樣可以關。
- 哪幾種固定，寫在 `output_settings.json`，程式不認類型名稱。選項的回應多一個欄位 `BooleanField.alwaysOn`，兩頁都讀它。
- 套用的設定內容把它關掉時，其他設定照樣套用，那一種維持開啟，並顯示一句不擋流程的提示。
- 平台收到 `false` 存成 `true`，不報錯；以前存的 `false` 讀成 `true`，草稿、已發布的任務與瀏覽器暫存都一樣。

### 輸出欄位少一筆就整欄不預填

- 整份資料集每一筆都有值才預填。輸出欄位的空清單 `[]` 算有值，那一筆沒有東西可以帶入，其他筆照常；輸入與背景的缺值規則不變（維護者 2026-12-23 裁定，#1320）。設定（標籤選項、階層標籤、維度、語意類型）照樣從有值的那幾筆帶入。
- 覆蓋率下面多一句：有幾筆沒有值，所以不會預填。新增任務的第一步與任務詳情編輯基本資料都有（兩頁共用欄位預覽）。
- 有缺值的欄位不再列資料錯誤，也不擋下一步。
- 任務詳情的數字由平台算，所以 `getTaskDataset` 的每一欄多一個 `emptyListCount`，缺值紀錄多 `isEmptyList`，和瀏覽器數的相同。

### 預標記的位置以字元計

- 和 Python 相同：表情符號由幾個部分組成就算幾個。檢查、畫出的範圍、清單與圈選得到的位置都用同一種單位。
- 換算只放在一個檔案，之後由 #778 搬到共用的位置。

### 共同

- 沒有新端點、新錯誤碼、新表或 migration；不遷移既有資料。

引用的需求來源：規格 03-02 §每一種輸出類型的設定欄位、§什麼時候才能離開標記設定檔、§卡控機制、§邊界情況、S226–S229、Q33、Q34；規格 03-03 §設定分頁的區塊導覽與編輯 第 21 條、§邊界情況「任務已離開草稿」；issue #1159 與兩則 Ready gate 留言、規劃時的八項決定（2026-12-23）。待決問題：`system-analysis.md` 的 1 至 8，八項已有決定，由 clarification 逐項確認。

接手的八條的來源：規格 03-02 §無法判定（Bypass） 第 1、3、10 到 12 條、§欄位預覽與欄位的用途 第 7、9、14、15 條、§從資料集帶入預設值 第 1、4、12、13 條、§卡控機制、§邊界情況、Q50、Q51、Q52；規格 03-03 §標記設定 第 31 條、Q101；issue #1294。待決問題 9 至 11 由 clarification 的 Q10 至 Q12 決定。

再接手的三條的來源：規格 03-02 §欄位預覽與欄位的用途 第 9、15、16 條、§從資料集帶入預設值 第 14 條、§邊界情況、Q54；issue #1320。

## 涵蓋的驗收標準（15 條）

| 件               | 驗收標準                                          |
| :--------------- | :------------------------------------------------ |
| 間距與錯誤的位置 | 03-02-S226、S227、S228、S229                      |
| 無法判定固定開啟 | 03-02-S273、S274；03-03-S391、S392、S393          |
| 缺值整欄不預填   | 03-02-S29（預填那一部分）、S275、S276、S277、S278 |
| 位置以字元計     | 03-02-S272                                        |

標記工作區那一側（04-02）的預填與位置在 #778，不在本單。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `task-label-config`：「標記設定檔的設定檢查」（#1200 改名前是「第二步的設定檢查」）加入間距上限；「阻擋訊息即時出現且只列第一個」改成欄位下方與最下方兩處顯示；「檢查結果有固定的代碼與位置」加入新規則代碼與順序；既有 Scenario 中「`aria-describedby` 連到最下方訊息」的敘述隨之調整；「維度預覽的滑桿與數字欄位」加入停點規則（S228、S229）。另新增固定開啟、套用時維持開啟、舊草稿、每一筆都有值才預填、空清單只讓那一筆沒有預填、位置以字元計六個 Requirement；面板的欄位、設定內容、帶入預設值、帶入的資料錯誤與單獨使用關係識別五個 Requirement 隨之調整。
- `task-creation`：「欄位用途與缺值回饋」加入缺值那一句（S29）與輸出欄位的空清單（S276、S277）；新增兩個 Requirement：建立選項帶 `alwaysOn`、建立時存成開啟。
- `dataset-editing-preview`（#1200 新增的 capability）：新增一個 Requirement：每一欄另外說出空清單的筆數。
- `task-settings`：新增兩個 Requirement：設定分頁固定開啟（S391、S392）、存著的關閉讀成開啟（S393）。

## Impact

- 後端：`backend/app/modules/task/output_settings_rules.py`、`backend/tests/unit/task/output_settings_cases.json` 與其讀取測試、`test_task_create_validation.py`、`test_task_label_config_update.py`。
- 前端：`task-new/label-config/` 的檢查器、第二步提示句、設定內容區錯誤文字、維度與各欄位元件、`field-a11y.ts`；`task-detail/settings/label-settings/label-settings-editor.tsx`；共用 `components/field-error.tsx`（加斷行）、`preview/regression-slider.tsx`（停點）；兩語系 `taskNew.json`；兩處宿主改傳全部問題；各一個新增任務與任務詳情的 E2E（S226–S229）。
- 接手的八條，後端：`output_settings.json`、`output_settings.py`、`output_settings_parts.py`、`output_settings_rules.py`、`schemas/creation_options.py`、`service/creation.py`、`service/task_create_payload.py`、`service/settings.py`、`service/settings_write.py`（#1200 新增）。
- 接手的八條，前端：開關卡、兩張設定檔工具卡、設定的整理與草稿的同步、帶入的規劃、欄位用途的說明、位置的換算與用到它的預覽檔案。檔名見 `tasks.md`。
- 契約：`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/` 重新產生，差異只有 `BooleanField` 多 `alwaysOn`、`getTaskDataset` 的每一欄多 `emptyListCount`、每一筆缺值紀錄多 `isEmptyList`。
- 空清單：瀏覽器的 `dataset/field-profile.ts`、`dataset/worker-messages.ts`；平台的 `backend/app/modules/dataset/column_profiles.py`、`task/schemas/dataset.py`、`task/service/dataset_reading.py`（後三個由 #1200 新增）；共用案例 `backend/tests/contracts/dataset_reading_cases.json`。
- 文件：`error-codes.mdx` 與 `endpoint-authorization.mdx` 查證後不需要改；`backend-modules.mdx` 規劃時已寫成「規劃中」，實作後校正；`frontend-routes.mdx` 已在規劃時校正。`docs/specs/`、PRD、`design/prototype/`、`design/system/tokens/` 不動；新增任務是凍結頁，差異記在 ui-design 的已核可例外，任務詳情原型由另開的同步單處理。

## 前後的單

- 要等 #1200（資料集分類）合併並封存：它改同一個新增任務的流程，把標記設定變成第三步，也改了本單要改的 Requirement。
- #1294（規格回寫）已合併，八條的文字以它為準。
- #1320（空清單的裁定）已合併，那三條的文字以它為準。
- 擋住 #778（標記工作區）：它要用本單的位置換算、`alwaysOn` 與 `keep_always_on`。
