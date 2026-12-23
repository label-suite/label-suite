# Tasks

依據：行為看 `specs/`，做法看 [system-design.md](system-design.md)（下稱 sd）與 [design.md](design.md)（下稱 D），欄位看 [api-contract.md](api-contract.md)，畫面與文字看 [ui-design.md](ui-design.md)（下稱 ui）。

縮寫：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`TN/` 是 `frontend/src/features/task-management/task-new/`，`LC/` 是 `TN/label-config/`，`LS/` 是 `frontend/src/features/task-management/task-detail/settings/label-settings/`。

## 順序與誰能同時做

一個資料夾，一個後端、一個前端的實作者同時做。各自只提交自己的檔案，用 `git add <路徑>`，不用 `git add -A`、不用 `git stash`。同一時間只有一個人提交。

#1200 的程式與 #1320 的規格都已在本分支，所以 #1200 一合併進 `main`，兩個人就能同時開始。照這張表一輪一輪做；同一列的兩格可以同時做。

| 輪  | 後端                                     | 前端                                     | 這一輪結束時               |
| :-- | :--------------------------------------- | :--------------------------------------- | :------------------------- |
| 1   | 1.1、1.2                                 | 2.1（新檔案，不必等 1.1）                | 各自提交；1.1 的合併先提交 |
| 2   | 3.1                                      | 5.1（等 3.1 的案例寫好）                 | **3.1 與 5.1 一起提交**    |
| 3   | 3.2、4.1、4.2、4.3                       | 2.2、2.3；做完第 2 組就能給 #778         | 各自提交                   |
| 4   | 4.4                                      | 6.1（等 4.4 的 client）                  | **4.4 與 6.1 一起提交**    |
| 5   | 4.5                                      | 7.1（等 4.5 的 client 與案例）           | **4.5 與 7.1 一起提交**    |
| 6   | 10.1 的後端兩輪先跑一次，修發現的問題    | 5.2 到 5.5、6.2 到 6.4、7.2、7.3，照順序 | 各組提交                   |
| 7   | 沒有；停在通過檢查的狀態，E2E 會跑到後端 | 8、9                                     | 各組提交                   |
| 8   | 10.1                                     | 10.2                                     | 全部檢查通過               |

- 一起提交的三處，是因為只交一半時另一端是紅的。先寫完的人不提交，等另一個人做完再一起交；等的時候後端可以先寫下一項，但不混進同一個提交。
- 每一輪做比較久的那一邊沒做完時，另一邊不能先進下一個「一起提交」。
- `backend/openapi.json`、文件站副本與 `frontend/src/api/generated/` 只由後端重新產生；語言檔只由前端改；`backend-modules.mdx` 只由後端改，`frontend-routes.mdx` 只由前端改。

### 別張單同時在改的檔案

| 檔案                                                                        | 誰也會改                                                                                                                                   | 本單的工作             | 怎麼辦                                 |
| :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :--------------------- | :------------------------------------- |
| `LC/preview/segment-block.tsx`、`evidence-block.tsx`、`preview-content.tsx` | #777（PR 1378）與 #1279：搬到 `frontend/src/components/sample-content/` 的 `segment-block.tsx`、`evidence-block.tsx`、`sample-content.tsx` | 不改                   | 合併後找不到舊檔案是正常的，到新位置看 |
| `LC/preview/label-preview-panel.tsx`、`span-sources.tsx`                    | 同上，改 import 與背景的畫法                                                                                                               | 7.2 只改 `typePrefill` | 兩邊都留                               |
| `backend/openapi.json`、文件站副本、`frontend/src/api/generated/`           | #777                                                                                                                                       | 4.4、4.5、10.1         | 重新產生，不手動合併                   |
| `backend-modules.mdx`、`frontend-routes.mdx` 的決策紀錄                     | #777 等                                                                                                                                    | 4.4、4.5、5.5          | 兩邊的列都留                           |

## 共同約定

- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task。
- **編號**：寫在測試標題開頭的引號後面。每個編號只標在下面 §編號對照 的那一則；其他測試寫 Scenario 名稱，不寫編號。
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對。只由後端的 task 做，不手動合併。
- 程式的註解與識別字是英文；畫面的字放語言檔，不寫第幾步。測試資料都是編造的。

## 1. 併入與核對

- [x] 1.1 確認 #1200 已合併進 `main` 並封存，把 `origin/main` 併入本分支。驗證：`git merge-base --is-ancestor origin/main HEAD`；`ls openspec/changes/archive` 有 `dataset-classify`；`openspec/changes/` 只剩本單；「後端檢查」「前端檢查」通過 [@backend-developer]
- [x] 1.2 封存之後再核對一次規格。`pnpm exec openspec validate dimension-step-limit --strict` 不得再有 `Archive would refuse`。併入 1.1 前後各看 `git diff b3c9d8b08 HEAD -- docs/specs/03-task-management`：15 條與相關條文沒有變。再看 `git diff b3c9d8b08 HEAD -- openspec/specs`：本單 MODIFIED 的十個 Requirement 和 #1200 的 delta 相同。有不同就停下回報，由 `planner` 改 [@backend-developer]
  - 開工時再核對（2026-12-23，`f8de883b1`）：15 條去掉變更標記後逐字相同，十個 MODIFIED 的原文和 #1200 的 delta 或原本的主規格相同，嚴格檢查通過而且沒有 `Archive would refuse`
  - 規劃時已核對（2026-12-23，對著 `b3c9d8b08`）：十個 MODIFIED 的原文都和改寫時相同；15 條裡只有 S278 多了三種，delta 已照著改
- [x] 1.3 核對 #1200 之後的檔名與函式名（2026-12-23，對著 `b3c9d8b08`，由 `planner` 完成）。清單裡的檔案都在，結果：
  - 「有沒有改變」的比較只有一處：`TK/service/settings_write.py` 的 `new_values`。`settings_update.py` 與 `dataset_update.py` 都呼叫它，所以換資料集也跟著對
  - `build_config_payload` 有四個呼叫端：建立、基本資料、標記設定、換資料集；都經過 4.2 改的那一處
  - 任務詳情與新增任務共用 `FieldPreview` 與 `FieldRoleNote`，兩頁都有覆蓋率。任務詳情把 `getTaskDataset` 換成欄位統計的地方是 `frontend/src/features/task-management/task-detail/settings/basic-info/imported-dataset.ts` 的 `columnSummary`；和新檔案合起來在 `TN/draft-dataset.ts` 的 `mergeImported`
  - `FieldProfile` 多了 `partial`：算不出每一筆時為真，`FieldRoleNote` 什麼都不顯示
  - `setTaskNewOptions` 仍在 `TN/task-new-draft-store.ts`；`update` 改由 `TN/dataset-editing.ts` 的 `DatasetEditing` 執行，`syncEditor`（`TN/draft-settings.ts`）是它的 `sync`。草稿沒有變也會跑 `sync`，所以 D13 的做法成立
  - `BT` 的行數沒有變：`test_output_settings.py` 387、`test_task_create_service.py` 395、`test_task_creation_options.py` 382；新案例照原計畫放新檔案

## 2. 位置以字元計（自成一組，做完可以先給 #778 用）

- [x] 2.1 新增 `LC/text-positions.ts` 的 `textLength`、`positionToIndex`、`indexToPosition`（sd C）。先寫失敗的 `LC/text-positions.test.ts`：sd「特殊的字」每一列的長度與來回換算、位置小於 0、超過結尾、索引落在一個字元中間、空字串。期望值以 `python3 -c` 算出，指令寫進 commit 說明。檔案沒有任何 import。驗證：`pnpm --filter frontend test text-positions` [@frontend-developer]
- [x] 2.2 資料進來：`TN/dataset/record-views.ts` 的 `firstRecordCell`，文字格的 `length` 改用 `textLength`，在截斷之前算；`TN/dataset/first-record-check.ts` 的 `isPreviewText` 改比字元數。`raw` 格不改。先改 `record-views.test.ts`、`worker-messages.test.ts`：spec「有表情符號的短文字照樣讀得出來」、600 個表情符號的文字被截斷但長度仍是整段。驗證：`pnpm --filter frontend test record-views worker-messages reading-cases` [@frontend-developer]
- [x] 2.3 畫出來與圈下來：`LC/preview/span-text.tsx`（`SpanText` 先換成索引再切字，`offsetIn` 回字元）、`LC/preview/preview-source.ts` 的 `textAt`、`LC/snap-selection.ts` 的 `snapSelection`（進來換索引、出去換回字元，簽章不變）。`TN/dataset/prefill-shapes.ts` 等處寫「JavaScript string index」的註解一起改。先改 `span-text.test.tsx`、`preview-source.test.ts`、`snap-selection.test.ts`、`LC/prefill/check-prefill-positions.test.ts`、`LC/preview/prefill-previews.test.tsx`：spec「各種組合的字」「範圍切在表情符號的兩個部分之間」「終點等於字元數時通過，多一就拒絕」「在預覽圈選得到的位置也以字元計」「吸附到詞界後位置仍以字元計」「項目對的兩段各自以字元計」。驗證：以上五檔與 `sequence-tagging-preview`、`entity-recognition-preview`、`relation-preview`、`entity-relation-preview` 通過；`git grep -n "string index" -- frontend/src` 只剩 `text-positions.ts`；「前端檢查」 [@frontend-developer]

## 3. 間距的規則，後端

- [x] 3.1 在 `BT/unit/task/output_settings_cases.json` 加間距的案例：0.1 到 0.3 配 0.2 通過、配 0.21 回 `step_exceeds_range`；0.2 到 0.7 配 0.5 通過；1 到 6 配 5 通過、配 7 回、配 2 通過；0.1 到 0.4 配 0.31；最小值不小於最大值時只有 `min_not_below_max`；同欄位多問題的順序；一個超過 20 位小數。跑 `cd backend && uv run pytest tests/unit/task/test_output_settings_cases.py` 確認紅燈，再改 `TK/output_settings_rules.py`：私有的 `_scaled`；`ProblemCode` 在 `step_not_positive` 之後加 `step_exceeds_range`；`_dimension` 改用整數比較（sd §規則定義）。驗證：`test_output_settings_cases.py`、`test_output_settings.py` 通過；和 5.1 一起提交 [@backend-developer]
- [x] 3.2 整合測試：`BT/integration/task/test_task_create_validation.py`（`createTask`）與 `test_task_label_config_update.py`（`updateTaskLabelConfig`）各加間距過大一例，斷言 400、錯誤碼、`field`、`code`、沒有寫入；後者再加已發布的任務回 `409 TASK_NOT_DRAFT` 且沒有 `step_exceeds_range`。401、403、404 由 `test_task_create_authz.py` 與 `test_task_settings_write_authz.py` 證明，只核對它們仍涵蓋這兩個端點。驗證：四個檔兩輪通過 [@backend-developer]

## 4. 固定開啟，後端

- [x] 4.1 宣告：先把 `default_settings` 從 `TK/output_settings.py` 搬到 `TK/output_settings_parts.py`，原處照樣轉出（D11）。`TK/output_settings.json` 每一種加 `alwaysOnKeys`；`output_settings_rules.py` 的 `OutputSettingsEntry` 加 `always_on_keys`；讀取與三項檢查放 `output_settings_parts.py`；`OutputSettingsCatalog.keep_always_on` 放 `output_settings.py`（sd A）。先寫新檔 `BT/unit/task/test_output_settings_always_on.py` 的失敗測試（`test_output_settings.py` 已 387 行，不加）：spec task-creation「固定的宣告不合規則時服務起不來」每一種、`keep_always_on` 不改輸入、不動其他類型、不認得的類型原樣留著。`output_settings_cases.json` 加固定類型的 `false` 沒有問題、`null` 與 `"no"` 是 `wrong_type`（前後端現在就是綠的，用來守住）。驗證：`uv run pytest tests/unit/task`；「後端檢查」 [@backend-developer]
- [x] 4.2 寫入：`TK/service/task_create_payload.py` 的 `build_config_payload` 經 `keep_always_on`。先寫失敗的測試：`BT/unit/task/test_task_create_payload.py`；新檔 `BT/integration/task/test_task_create_always_on.py`「直接送關閉也存成開啟」；`test_task_create_validation.py`「型別不對照樣拒絕」；`test_task_create_replay.py`「重送以送來的內容比對」；`test_task_label_config_update.py`「儲存時送關閉也存成開啟」「儲存時型別不對照樣拒絕」「已離開草稿的任務不能藉儲存改動」。驗證：以上兩輪通過 [@backend-developer]
- [x] 4.3 讀取：`TK/service/settings.py` 的 `stored_settings_of` 經 `keep_always_on`；儲存時「有沒有改變」（`TK/service/settings_write.py` 的 `new_values`）改成和 `stored_settings_of(row).payload` 比（D15）。先寫失敗的測試，舊資料直接寫進資料庫：`BT/integration/task/test_task_settings_read.py`「已發布的任務也讀成開啟」（草稿也讀一次，讀完資料列沒有變）；`test_task_basic_info_update.py`「只差在這個值時不多設定版本」。`settings_update.py` 已 396 行，不在那裡加程式。權限由 `test_task_settings_read_authz.py`、`test_task_settings_write_authz.py` 證明，只核對。再跑一次 `BT/integration/test_dataset_leak_scan.py`，確認讀取沒有多出內容。驗證：以上兩輪通過 [@backend-developer]
- [x] 4.4 選項：`TK/schemas/creation_options.py` 的 `BooleanField` 加必填的 `alwaysOn`；`TK/service/creation.py` 組欄位時填。先寫失敗的新檔 `BT/integration/task/test_task_creation_options_always_on.py`：三種 `true`、五種 `false`、兩種語言相同、任務設定選項相同；`BT/unit/task/test_creation_options.py`「改設定就能多固定一種」。依實作把 `docs/diagrams/architecture/backend-modules.mdx` 裡本單的「規劃中」（`always_on_keys`、`keep_always_on` 那幾處）改成現況，正文不寫 issue 編號。最後「重新產生契約」：`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 的差異只有 `BooleanField.alwaysOn`；`error-codes.mdx`、`endpoint-authorization.mdx` 查過不必改，寫進 PR。驗證：`uv run pytest tests/integration/test_exported_document.py`；以上兩輪與「後端檢查」通過；`pnpm check:specs`；和 6.1 一起提交 [@backend-developer]
- [x] 4.5 空清單的筆數（sd B「先數清楚空清單」）：`backend/app/modules/dataset/column_profiles.py` 的 `ColumnProfiler` 與 `ColumnProfile` 多 `empty_list_count`，`MissingRecord` 多 `is_empty_list`；判斷用 `reading_rules.py` 現有的 `is_answer`，`missing_count`、型別與 `is_missing` 不改；`TK/schemas/dataset.py` 的 `TaskDatasetColumnData` 加必填的 `empty_list_count`，`TaskDatasetMissingRecordData` 加必填的 `is_empty_list`，`TK/service/dataset_reading.py` 填。先寫失敗的測試：`BT/contracts/dataset_reading_cases.json` 的 `profile` 可寫 `emptyLists`（沒寫的欄位是 0，`about` 說明一句），加一個案例含 `[]`、`[ ]`、`[[]]`、`{}`、`null`、空字串與每一筆都是 `[]` 的欄位；`BT/unit/dataset/test_reading_cases.py` 比對它；`BT/unit/dataset/test_column_profiles.py`「只有空清單才算」；`BT/integration/task/test_task_dataset_reading.py`「空清單另外算一次」（這個檔案規劃時 360 行，超過 400 就放新檔 `test_task_dataset_empty_lists.py`）。`backend-modules.mdx` 講 `column_profiles.py` 的兩處補上空清單的筆數。「重新產生契約」，差異只多 `emptyListCount` 與 `isEmptyList`。驗證：`BT/unit/dataset`、上面的整合測試、`test_exported_document.py` 與 `test_dataset_leak_scan.py` 兩輪；「後端檢查」；`pnpm check:specs`；和 7.1 一起提交 [@backend-developer]

## 5. 間距的規則與兩處顯示，前端

- [x] 5.1 `LC/validate-label-config.ts`：先跑 `pnpm --filter frontend test validate-label-config`，確認 3.1 的案例是紅的。`settingsProblemCodes` 在 `step_not_positive` 之後加 `step_exceeds_range`；整數比較用 `BigInt`，超過 20 位退回浮點；差的格式化（退回時取 15 位有效數字）。`validate-label-config.test.ts` 加格式化的案例：0.2、0.3、超過 20 位不帶長串尾數。驗證：該檔通過；和 3.1 一起提交 [@frontend-developer]
- [x] 5.2 文字：`frontend/src/lib/i18n/locales/{zh-TW,en}/taskNew.json` 加 `labelConfig.blocker.stepTooLarge`；`LC/use-step-two-reason-message.ts` 與 `LC/config-tools/config-error-text.ts` 認得新代碼。先改 `config-tools/config-error-text.test.ts`、`config-tools/config-tools-card.test.tsx`：貼上的設定內容顯示同一句、沒有套用。驗證：兩檔通過 [@frontend-developer]
- [x] 5.3 預覽滑桿的停點：`LC/preview/regression-slider.tsx`（ui §預覽滑桿的停點）。先寫失敗的 `LC/preview/regression-slider.test.tsx`：1 到 6 間距 2 是 1、3、5、6；間距 5 是 1、6；1 到 7 間距 2 是 1、3、5、7；2.5 的左右箭頭；Home、End；小數間距沒有雜訊。`dimension-preview.test.tsx` 隨之核對。驗證：兩檔通過 [@frontend-developer]
- [x] 5.4 欄位下方的訊息：
  - `LC/step-two-conditions.ts` 另給全部設定問題；`step-two-card.tsx` 與 `LS/label-settings-editor.tsx` 把全部傳進面板，最下方仍只傳第一個
  - `LC/settings/field-a11y.ts` 接全部問題，有提示的欄位 `aria-describedby` 同時指向提示與自己的訊息；`label-settings-panel.tsx`、`output-type-panel.tsx`、`toggle-card.tsx` 往下傳（折疊面板的標題維持指向最下方那一行）
  - `dimension-cards.tsx`、`label-list-field.tsx`、`tag-list-field.tsx`、`number-field.tsx`、`instruction-field.tsx`、`snap-unit-field.tsx` 各加訊息；`taxonomy-tree-field.tsx` 只核對
  - `frontend/src/components/field-error.tsx` 加 `overflow-wrap:anywhere`；訊息帶 `data-testid="settings-field-error"`

  先改 `step-two-conditions.test.ts`、`settings/editors.test.tsx`、`settings/label-settings-panel.test.tsx`、`step-two-card.test.tsx`、`LS/label-settings-editor.test.tsx`、`LS/label-settings-view.test.tsx`：兩處顯示、兩個 id、改好後消失、預設沒有紅字、唯讀不顯示、已存草稿一打開就顯示、已發布凍結不顯示（後兩項用替代的回應）。驗證：以上通過 [@frontend-developer]

- [x] 5.5 長名稱：維度卡的容器與格子加 `min-w-0`、名稱輸入框寬 100%，訊息裡的名稱換行不截斷。把 `docs/diagrams/architecture/frontend-routes.mdx` 新增任務一列與決策紀錄裡本單的「規劃中」改成現況，正文不寫 issue 編號。390 px 的寬度在 8.1 量。驗證：「前端檢查」；`pnpm check:specs` [@frontend-developer]

## 6. 固定開啟，前端

- [x] 6.1 開關卡：`LC/settings/toggle-card.tsx` 讀 `field.alwaysOn`，固定時照 ui §A 顯示，點擊與按鍵都不改值（D16）；語言檔加 `labelConfig.bypassFixed`。`TN/task-new-fixtures.test-helper.ts` 與其他建出 `BooleanField` 的測試資料補 `alwaysOn`，三種 `true`、五種 `false`；用固定類型測「關掉開關」的既有測試改用單一標籤。先寫失敗的 `LC/step-two-card.test.tsx`：S273（三種、兩種語言、預覽的勾選還在）；`settings/config-field.test.tsx`：其他五種關得掉、只看宣告、可以 Tab、說明連到那一句。驗證：兩檔與「前端檢查」通過；和 4.4 一起提交 [@frontend-developer]
- [x] 6.2 整理：`LC/output-config.ts` 加 `keepAlwaysOn`，由 `normalizeLoadedSettings` 最後呼叫；`LC/config-document.ts` 加 `keptOnTypes`（D14）。`TN/draft-settings.ts` 的 `syncEditor` 先整理（D12）；`TN/task-new-draft-store.ts` 的 `setTaskNewOptions` 第一次拿到選項時走一次 `update`（D13）。先改 `output-config.test.ts`、`config-document.test.ts`、`task-new-draft-store.test.ts`：spec「還原存著關閉的舊草稿」兩種先後、設定內容有未儲存改動時也整理、沒有變就回同一個物件、`"no"` 與 `null` 不動、`keptOn` 的順序。驗證：三檔通過；`pnpm --filter frontend lint` 沒有行數錯誤 [@frontend-developer]
- [x] 6.3 新增任務的套用：`LC/config-editor.ts` 的 `saveEditor`、`TN/task-new-step-two-store.ts` 的 `saveConfigText` 與 `config-tools/config-tools-card.tsx` 的 `onSave` 改成回 `keptOn` 的清單，沒存成是 `null`；新增 `config-tools/bypass-fixed-notice.ts`；語言檔加 `labelConfig.bypassNotApplied`、`labelConfig.bypassTypeSeparator`；提示放在同一則通知的說明行，變體 `warning`（ui §A）。先寫失敗的 `TN/task-new-view.step-two.test.tsx`：S274（兩種語言、「下一步」可以點）；`config-tools-card.test.tsx`：好幾種的順序與分隔、沒寫不提示、`null` 與 `"no"` 是錯誤、有其他錯誤時不提示、沒有固定類型被關掉時通知與原本相同。驗證：兩檔通過 [@frontend-developer]
- [x] 6.4 任務詳情：`LS/label-settings-form.ts` 的 `checkConfigText` 多回 `keptOn`；`LS/config-apply-card.tsx` 用同一個 `bypass-fixed-notice.ts`。先寫失敗的 `LS/label-settings-editor.test.tsx`：S391、S392（兩種語言，文字區改寫成開啟、「儲存」可以按）；`LS/label-settings-form.test.ts`、`LS/config-apply-card.test.tsx`：沒通過時不回、其他類型照樣可以關掉。驗證：三檔與「前端檢查」通過 [@frontend-developer]

## 7. 缺值整欄不預填，前端

- [x] 7.1 數空清單（sd B「先數清楚空清單」、D20）：`TN/dataset/field-profile.ts` 的 `ColumnSummary` 與 `FieldProfile` 多 `emptyLists`，`summarizeRecords` 在同一趟數、`mergeSummaries` 相加，新增 `outputCounts`；`isMissingValue` 不改。`TN/dataset/worker-messages.ts` 認得它而且不大於 `missing`。`imported-dataset.ts` 的 `columnSummary` 填 `emptyLists`：檔案都留著時用 `emptyListCount`，移除過檔案時數留下的缺值紀錄裡 `isEmptyList` 的筆數。測試資料補欄位：`frontend/src/features/task-management/task-detail/settings/settings-fixtures.test-helper.ts`、`basic-info-form.test.ts`、`basic-info-editor.test.tsx`、`imported-dataset.test.ts`。`worker-messages.ts` 已 285 行（上限 300）。先改 `field-profile.test.ts`（一個檔案、兩個檔案、其中一個檔案沒有這一欄、每一筆都是空清單）、`worker-messages.test.ts`、`reading-cases.test.ts`（比對 `emptyLists`）、`imported-dataset.test.ts`（spec「移除一個檔案後重新算」）。驗證：四檔與「前端檢查」通過；和 4.5 一起提交 [@frontend-developer]
- [x] 7.2 規則：`LC/prefill/plan-prefill.ts` 的 `planPrefill` 多收 `completeColumns`；`TN/draft-prefill.ts` 的 `finish` 以 `outputCounts` 的 `missing` 是 0 從 `draft.dataset.profile` 選出來傳進去；`LC/prefilled-step-two.test-helper.tsx` 補這個參數。先改 `plan-prefill.test.ts`、`draft-prefill.test.ts`：sd B 表的三列、兩個檔案只有一個缺欄位、空清單與 `0` 算有值、`null` 與 `{}` 不算、空清單不影響形狀與設定、每一筆都是空清單時維持預設、選太多不擋、有缺值的欄位仍占著它的輸出類型。`LC/preview/label-preview-panel.tsx` 的 `typePrefill` 對沒有第一筆值的類型 `column` 給 `null`；先改 `LC/preview/free-text-preview.test.tsx`：輸出欄位有缺值、第一筆又大到放不下時，作答框是空的，沒有「無法預覽」；每一筆都有值時那句照舊。`LC/preview/prefill-previews.test.tsx`：S278 的八種（跑完整的讀取、合併、規劃，標編號）；八種輸出類型有缺值時都沒有預填，關係識別顯示原本的提示、語意類型照樣帶入。驗證：四檔通過 [@frontend-developer]
- [x] 7.3 覆蓋率與缺值的說明（兩頁）：`TN/field-preview/field-role-note.tsx` 在輸出的分支改用 `outputCounts`，並加一行（ui §B）；語言檔加 `fieldPreview.feedback.notPrefilled`。先改 `TN/field-preview/field-preview.test.tsx`：S29（編號留在既有的那一則，加上兩種語言與「下一步」可以點）；S276（三種、兩種語言）；S277（兩個方向，「下一步」跟著變）；全部有值時沒有、輸入與背景沒有；`frontend/src/features/task-management/task-detail/settings/basic-info/basic-info-editor.test.tsx`：已匯入的輸出欄位有空清單時覆蓋率把它算進去，改成背景就是缺值；有缺值時，任務詳情在覆蓋率下面也有這一句（兩種語言），全部有值時沒有，`partial` 時兩者都沒有。PR 本文寫明這是解讀：03-03 沒有禁止，也沒有另外寫。驗證：兩檔與「前端檢查」通過 [@frontend-developer]

## 8. E2E

- [x] 8.1 `e2e/task-management/task-new-step-two.spec.ts` 加一條旅程，標題開頭 `"[03-02-S226][03-02-S227][03-02-S228][03-02-S229] …"`：單維度 1 到 6 配 7 擋下、兩處顯示；改 0 兩處顯示；改 5 通過，拖曳與鍵盤只停在 1、6；改 2 通過，停在 1、3、5、6，End 到 6；390 px、45 個沒有空白的字母，`scrollWidth` 不大於 390。驗證：`pnpm --filter e2e exec playwright test task-management/task-new-step-two.spec.ts`（要寫整個檔名，否則會多選到 `task-new-step-two-handover.spec.ts`） [@frontend-developer]
- [x] 8.2 新增 `e2e/task-management/task-new-prefill-rules.spec.ts`，用 `e2e/shared/task-new-page.ts` 的 `reachLabelConfig`，兩則：S272（真的檔案，每一筆都有值，標起來的是「天氣」，再用滑鼠圈一次）；S275（100 筆、第 5 筆沒有值：預覽沒有預選，標籤選項照樣有那 99 筆出現過的每一個值；接著換成補齊的檔案就預選「正向」）。驗證：`pnpm --filter e2e exec playwright test task-management/task-new-prefill-rules.spec.ts` [@frontend-developer]
- [x] 8.3 同一個檔案加一則不標編號的旅程：上傳把實體辨識關掉的設定檔、儲存、看到提示、走完並建立任務，再從任務詳情讀到開啟。驗證：同上 [@frontend-developer]
- [x] 8.4 `e2e/shared/task_db.py` 加指令 `turn-off-bypass --task <id> --output-type <key>`：把目前設定版本裡那一種的 `allow_bypass` 改成 `false`，沿用檔案原有的資料庫限制；`e2e/shared/tasks.ts` 加對應的函式。`e2e/task-management/task-settings-edit.spec.ts` 加兩則：S393（序列標註的草稿，中文與英文，開關開啟、預覽有勾選、沒有錯誤）；不標編號的間距旅程（編輯中改成 7、0 都是兩處顯示、「儲存」不能點，改好可以儲存；已發布的任務唯讀、沒有訊息）。驗證：`pnpm --filter e2e test:static`；`pnpm --filter e2e exec playwright test task-management/task-settings-edit.spec.ts` [@frontend-developer]

## 9. 畫面比對

- [x] 9.1 校正 `openspec/changes/dimension-step-limit/style-map.json` 的網址、步驟與選擇器，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/dimension-step-limit/style-map.json`。結束碼 2 是沒有量成，不算通過。腳本做不到的狀態（間距過大、固定開啟、缺值一句、通知）以 `getComputedStyle` 量同一組屬性。輸出交給驗收寫進 `acceptance.md`。驗證：沒有兩張例外表以外的差異 [@frontend-developer]
- [x] 9.2 以瀏覽器逐列核對 ui 的兩張「版面與控制項對照」與 §C 的十項：1470 與 390，淺色與深色；固定的開關再用鍵盤走一次。驗證：每一列寫出相符或例外的編號 [@frontend-developer]

## 10. 整體檢查

- [ ] 10.1 把最新的 `origin/main` 併入，重新產生契約，確認差異仍只有 `alwaysOn`、`emptyListCount` 與 `isEmptyList`。後端全部：`cd backend && uv run pytest -m 'not redis and not lint'` 兩輪（PostgreSQL 0 skipped）；「後端檢查」；`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json` [@backend-developer]
  - 由主 session 在合併前以 PR 1388 的 CI 確認
- [ ] 10.2 前端與文件全部：「前端檢查」；`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated`；`pnpm --filter e2e exec playwright test task-management`；`pnpm check:specs`；`pnpm check:er`；`pnpm exec openspec validate dimension-step-limit --strict`；`pnpm exec prettier --check openspec/changes/dimension-step-limit docs/diagrams/architecture`；`pnpm exec notecraftapp build docs --rebuild`。`pnpm check:scenarios --page 03-02,03-03` 的結束碼永遠是 0，要讀輸出：15 個編號都不在 `UNMATCHED`。`scenario-ledger.json` 由歸檔時的 `ops` 結清，這之前出現 `EXEMPT_WITH_TESTS` 是預期的 [@frontend-developer]
  - 由主 session 在合併前以 PR 1388 的 CI 確認

## 編號對照

每一條只有一則主要的證明，編號只標在那裡。

| 驗收標準   | 主要的證明                                                | 種類 | task | 其他補充的測試（不標編號）             |
| :--------- | :-------------------------------------------------------- | :--- | :--- | :------------------------------------- |
| 03-02-S226 | `e2e/task-management/task-new-step-two.spec.ts`           | E2E  | 8.1  | 3.1、3.2、5.1、5.2、5.4、8.4           |
| 03-02-S227 | 同上，同一則                                              | E2E  | 8.1  | 5.4、8.4                               |
| 03-02-S228 | 同上，同一則                                              | E2E  | 8.1  | 3.1、5.3                               |
| 03-02-S229 | 同上，同一則                                              | E2E  | 8.1  | 3.1、5.3                               |
| 03-02-S272 | `e2e/task-management/task-new-prefill-rules.spec.ts`      | E2E  | 8.2  | 2.1、2.2、2.3                          |
| 03-02-S273 | `LC/step-two-card.test.tsx`                               | 元件 | 6.1  | 4.4、`settings/config-field.test.tsx`  |
| 03-02-S274 | `TN/task-new-view.step-two.test.tsx`                      | 元件 | 6.3  | 4.2、`config-tools-card.test.tsx`、8.3 |
| 03-02-S275 | `e2e/task-management/task-new-prefill-rules.spec.ts`      | E2E  | 8.2  | 7.2                                    |
| 03-02-S276 | `TN/field-preview/field-preview.test.tsx`                 | 元件 | 7.3  | 4.5、7.1                               |
| 03-02-S277 | 同上，另一則                                              | 元件 | 7.3  | 7.1                                    |
| 03-02-S278 | `LC/preview/prefill-previews.test.tsx`                    | 元件 | 7.2  | `plan-prefill.test.ts`                 |
| 03-02-S29  | `TN/field-preview/field-preview.test.tsx`（既有的那一則） | 元件 | 7.3  | 無                                     |
| 03-03-S391 | `LS/label-settings-editor.test.tsx`                       | 元件 | 6.4  | 4.4、6.1                               |
| 03-03-S392 | `LS/label-settings-editor.test.tsx`                       | 元件 | 6.4  | 4.2、`LS/config-apply-card.test.tsx`   |
| 03-03-S393 | `e2e/task-management/task-settings-edit.spec.ts`          | E2E  | 8.4  | 4.3                                    |
