# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面與文字看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

縮寫：`TK/` 是 `backend/app/modules/task/`，`DS/` 是 `backend/app/modules/dataset/`，`BT/` 是 `backend/tests/`，`TN/` 是 `frontend/src/features/task-management/task-new/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`，`DC/` 是 `frontend/src/features/task-management/dataset-classification/`。

## 順序與誰能同時做

只有一個 worktree。同一時間至多一個後端、一個前端的實作者；兩人只提交自己的檔案，用 `git add <路徑>`，不用 `git add -A`、不用 `git stash`。

| 群組                 | 角色 | 要等                                                     | 可以同時的                     |
| :------------------- | :--- | :------------------------------------------------------- | :----------------------------- |
| 1 併入與核對         | 後端 | #1146、#1199 合併並封存                                  | 無                             |
| 2 契約先行           | 兩者 | 1；依序做；2.7 之前要有 8.1                              | 5、6、7、8.1、9.2              |
| 3 編輯時的讀取       | 後端 | 2.1 到 2.4                                               | 5、6、7、8.1、9.2              |
| 4 換檔               | 後端 | 3；4.2 之前要有 2.6、2.7                                 | 5、6、7、8、9                  |
| 5 欄位分類的元件     | 前端 | 1                                                        | 2、3、4                        |
| 6 新增任務的五步     | 前端 | 5                                                        | 2、3、4（量測 4.8 時不跑 E2E） |
| 7 建立任務送出資料集 | 前端 | 6                                                        | 2、3、4                        |
| 8 任務詳情換檔       | 前端 | 8.1 只等 1；其餘等 2.5、3、5、7，8.5 之前要有 4.4        | 4；8.1 另可和 2、3 同時        |
| 9 標記預覽與發布     | 前端 | 9.2 等 1 與 #1147 合併；9.1 等 3 與 8；9.3 等 9.1 與 9.2 | 4；9.2 另可和 2、3 同時        |
| 10 關掉舊入口        | 兩者 | 4（含 4.8 的量測）、7、9（因此也等 #1147）；依序做       | 無                             |
| 11 E2E               | 前端 | 10                                                       | 12                             |
| 12 洩漏、部署與量測  | 後端 | 10                                                       | 11；量測那一段時間不要跑 E2E   |
| 13 畫面對照          | 前端 | 11                                                       | 12                             |
| 14 整體檢查          | 兩者 | 全部                                                     | 無                             |

### 前端不必等新端點的工作

第 1 組做完，前端就能和後端的第 2 組同時開始。這些工作只用 #1199 已有的契約（建立任務收資料集、`totalItemCount`、發布被擋時的位置）：

1. 8.1（檢視狀態的總筆數）：先做。2.7 要把 E2E 的 `—` 換成真實筆數，沒有它就過不了
2. 5.1 到 5.5，再 6.1 到 6.3，再 7.1 到 7.3，照順序
3. 9.2（發布被擋的說明）：和 #1147 改同一批檔案；#1147 排在 #1199 之後合併，等它進 `main` 並併入本分支再做。#1147 不擋開工，只擋 9.2 與它後面的 9.3、第 10 到 14 組

穿插第 2 組的規則：

- 2.4 產生的 client 會讓前端的型別檢查失敗，直到 2.5 做完。所以 2.4 一交出，前端下一個工作就是 2.5，接著等 2.6 做 2.7（8.1 要已經做完）；4.2 在等 2.7
- 6.1 與 6.2 一起提交，中間不插別的工作
- E2E 會跑到 worktree 裡的後端程式：跑之前和後端說好停在通過檢查的狀態

`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 只由後端的 task 重新產生；前端發現不夠用就回報，不手改。語言檔只由前端改。

### 別張單也會改的檔案

兩邊各改各的，後合併的那一張負責合起來；契約與 client 一律重新產生，不手動合併。

| 檔案                                                                                                                                                     | 誰也會改     | 本單的 task    |
| :------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- | :------------- |
| `TK/service/problems.py`、`TK/task_create_rules.py`、各層的 `__init__.py`                                                                                | #1147        | 2.1、4.1、10.1 |
| `TD/overview/` 的 `next-step-card.tsx`、`publication-errors.ts`、`use-publish-flow.ts`、`use-publish-task.ts` 與測試、`overview-fixtures.test-helper.ts` | #1147        | 9.2            |
| `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`                                                                                               | #1147        | 8、9           |
| `frontend/src/lib/i18n/locales/{zh-TW,en}/taskNew.json`                                                                                                  | #1159        | 5、6、7        |
| `TN/label-config/` 的維度欄位、`config-error-text.ts`、`use-step-two-reason-message.ts`（檔名帶步數，本單不改名）                                        | #1159        | 6.2 只改呼叫處 |
| `TK/output_settings_rules.py` 的測試案例檔                                                                                                               | #1159        | 不改           |
| `backend/openapi.json`、文件站副本、`frontend/src/api/generated/`                                                                                        | #1147、#1159 | 2.4、4.6、10.2 |
| `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`                                                            | #1147、#1159 | 3.4、4.6、9.3  |
| `e2e/shared/task_db.py`、`e2e/shared/trial-rounds.ts`、`e2e/task-management/trial-rounds-refused.spec.ts`                                                | #1147        | 2.7、11.6      |

## 共同約定

- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task
- **編號**：寫在測試標題的開頭（`[03-02-S<n>]`），一個編號只標在一則主責測試；主責見 §編號對照
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- **測試資料**：都是編造的，帶 `CANARY-` 記號；不從真實資料複製
- 每個群組結束時分支要是綠的：該組列的測試與檢查都過才提交，中間的 task 可以不單獨提交；程式的註解與識別字是英文

### 給第 6、7 組的說明

第 5 組做完時留下的，接手前先讀：

- **接線**：`ClassificationState` 放在草稿的 store；檔案用 `classificationFile()` 由摘要產生；`checkClassification()` 只算一次，同一份結果給 `DatasetClassification` 與「下一步」的判斷；頁首的字用 `useClassificationText("wizard").banner(check)`
- **背景工作**：`uncheckedSplits()` 列出的每一欄各排一個 `splitCheck`，再依序呼叫 `startSplitCheck`、`finishSplitCheck`；「看內容」是帶 `column` 的 `preview`
- **store 要呼叫的**：移除檔案 `dropFile`、換資料列來源 `clearForNewSource`、清單標題退回自動 `noteRevertedTitle`（先用 `isProtected` 判斷）
- **行數**：`task-new-draft-store.ts` 已接近 300 行的上限，要加東西就先拆檔
- **`UploadWaitNote`**：狀態元素一直存在，放進有間距的 flex 容器時，沒有字也會多出一格間距
- **待確認**：第一步會留下「目前資料列來源下沒有紀錄」的檔案，契約對這種檔案列的是 `record_source_missing`；6.2 或 7.1 要先決定怎麼擋
- **2.7**：`createConfiguredTask` 改成自己帶資料集之後，後面的 `addDataset` 要一起拿掉，工具會拒絕第二個資料集；`[03-03-S93]` 目前同時標在 8.1 的測試與 `task-settings.spec.ts`，由 2.7 拿掉後者

## 1. 併入與核對

- [x] 1.1 確認 #1146、#1199 都已合併並封存，把 `origin/main` 併入本分支。驗證：`git merge-base --is-ancestor origin/main HEAD`；`ls openspec/changes/archive` 有 `trial-rounds` 與 `dataset-import`；`cd backend && uv run alembic heads` 只有一個；「後端檢查」「前端檢查」通過 [@backend-developer]
  - 證據：`origin/main` 是祖先；封存有 `2026-12-23-trial-rounds`、`2026-12-23-dataset-import`；`alembic heads` 只有 `a7c3e5190b42`；「後端檢查」通過，「前端檢查」見 8.1 的提交
- [x] 1.2 核對規格 delta。跑 `pnpm exec openspec validate dataset-classify --strict`，輸出不得有 `Archive would refuse`；再逐一確認 `specs/*/spec.md` 每個 MODIFIED、REMOVED 與 RENAMED 的 FROM 標題，都在 `openspec/specs/` 對應的檔案裡，而且 #1199 最後交付的原文沒有比本單改寫時多出內容。不同就停下來回報，由 `planner` 修好再寫程式。驗證：貼出指令輸出與「找不到的標題：0」 [@backend-developer]
  - 證據：`Change is valid`，沒有 `Archive would refuse`；逐一比對後找不到的標題：0（五個改名的由 `RENAMED` 對上）；#1199 也改過的 Requirement 只有本單改寫的行不同
- [x] 1.3 確認 #1199 交付的名稱沒有再變。`sd` 已在 2026-12-23 對著 `5dc0da219` 逐項核對（sd §#1199 交付了什麼），這裡只看那之後的差異。有改名或改簽章就回報，由 `sd`、`planner` 改規劃文件。驗證：貼出 `git diff --stat 5dc0da219 origin/main -- backend/app/modules/task backend/app/modules/dataset backend/tests/support backend/tests/factories e2e/shared scripts/measure-dataset-import.mjs` 與判斷 [@backend-developer]
  - 證據：只有 `scripts/measure-dataset-import.mjs` 不同（多 `--concurrent-mb`），沒有改名或改簽章

## 2. 契約先行

- [x] 2.1 新增 `TK/schemas/dataset.py`、`TK/router/dataset.py`、`TK/service/dataset_reading.py` 與 `TK/service/dataset_update.py` 的介面：四個端點的請求與回應模型、授權（換檔與試算三格；兩個讀取依序是 `task.detail.edit`、`dataset.ingestion.view`）、草稿的判斷與 `X-Expected-Revision`；服務還沒寫的部分回 `500`（D12）。`app/main.py` 的 CORS 加這個標頭。先寫失敗的 `BT/integration/task/test_task_dataset_authz.py`：spec task-dataset-replacement「只有專案負責人能替草稿換檔」與 dataset-editing-preview「只有專案負責人在草稿讀得到已匯入的內容」裡的 `401`、`403`、`404`、`409`、`422` 每一格，含「只關掉編輯任務設定那一格」四個端點都是 `403` 而且沒有檔名、大小與紀錄，以及拒絕時一段內容都沒讀。接著「重新產生契約」，在 `BT/support/leak_calls.py` 的 `CALLS` 登記四個端點，寫入的兩個排在 `createTaskPublication` 之前；掃描讀 `openapi.json`，有沒登記的就失敗。`LEADER_DOES` 要求呼叫成功，所以不在這裡加，由寫完那個端點的 3.2、3.3、4.3、4.4 各自加。還沒寫完的端點不讀也不回任何內容，這時掃描不需要例外。驗證：新的測試檔與 `BT/integration/test_dataset_leak_scan.py` 兩輪通過 [@backend-developer]
  - 證據：`test_task_dataset_authz.py`（15 則）先紅後綠；它與 `test_dataset_leak_scan.py`、CORS、契約檔兩輪都是 222 則通過、0 skipped；契約只多四個端點，沒有改到既有的
- [x] 2.2 `TK/schemas/detail.py`、`TK/service/detail.py`：`viewer` 多 `canViewDataset`、`canReplaceDataset`。先改 `BT/integration/task/test_task_detail.py`：spec task-detail「資料集的兩個布林」與既有情境的新形狀。驗證：該檔與 `test_task_detail_isolation.py` 兩輪通過 [@backend-developer]
  - 證據：`test_task_detail.py`、`test_task_detail_isolation.py`、`test_task_detail_service.py` 兩輪各 21 則通過
- [x] 2.3 清單標題與欄位的順序（D16，sd §沒有動到檔案的儲存、§欄位的順序）。 [@backend-developer]
  - `TK/service/settings_update.py`、`TK/schemas/settings.py`：`listTitle` 變成必填並一起存；清單標題三條路改用同一個函式（建立任務也是）
  - 寫 `field_order[]`：`build_config_payload` 多必填的 `field_order`；建立任務（`TK/service/task_create.py`、`task_create_payload.py`、`task_create_rows.py`）取 `DS/prepared_import.py` 新的 `PreparedImport.public_columns`；儲存基本資料先沿用存著的順序，4.2 才改成取自資料集；儲存標記設定原樣帶過去，原本沒有就不加。不帶資料集的建立在 10.1 關掉之前，照送來的鍵的順序
  - 讀：`StoredSettings.field_roles` 依它排，沒有這個鍵的舊設定照物件的順序；`TK/service/settings.py`、`TK/schemas/settings.py` 的回應多 `fieldOrder`
  - 先改 `BT/integration/task/test_task_basic_info_update.py`、`test_task_basic_info_impact.py`、`test_task_settings_read.py`、`test_task_label_config_update.py`、`BT/unit/task/test_task_settings_rules.py`、`test_task_create_rules.py`，新增失敗的 `BT/integration/task/test_task_field_order.py`：spec task-settings「清單標題和用途一起存」「沒有更新的舊畫面送出」「欄位的順序照來源檔」「沒有存過順序的舊設定」的讀取那一半、task-creation「沒有用途的欄位當清單標題」。欄位名稱用 `"2"`、`"1"`，以及依長度重排會對調的兩個名稱
  - `BT/support/task_settings.py` 與 `BT/support/leak_calls.py` 的基本資料兩個請求補 `listTitle`
  - 驗證：以上與 `test_dataset_leak_scan.py` 兩輪通過
  - 證據：新增的 `test_task_field_order.py` 先紅後綠；列出的檔案與 `test_dataset_leak_scan.py` 兩輪通過、0 skipped（PostgreSQL 那一輪連同第 3 組的檔案共 240 則）；三條路共用 `check_list_title`
- [x] 2.4 「重新產生契約」。驗證：`cd backend && uv run pytest tests/integration/test_exported_document.py tests/unit/test_openapi.py tests/unit/test_openapi_tags.py`；四個 operationId 與 `getTaskSettingsDetail` 的 `fieldOrder` 和 `api-contract.md` 相同；「後端檢查」通過 [@backend-developer]
  - 證據：`pnpm api:sync` 只多 `listTitle`、`fieldOrder` 與兩個布林；四個 operationId、路徑與每個欄位和 `api-contract.md` 相同；三個檔共 108 則與「後端檢查」通過
- [x] 2.5 前端接上新的必填欄位：`TD/settings/basic-info/basic-info-form.ts` 先把讀到的 `listTitle` 原樣送回；`TD/settings/settings-fixtures.test-helper.ts`、`TD/task-detail-fixtures.test-helper.ts` 補兩個布林與 `fieldOrder`；`TD/settings/basic-info/field-role-list.tsx` 照 `fieldOrder` 列出，不照 `fieldRoles` 的鍵；`e2e/shared/task-settings.ts` 的儲存與試算補 `listTitle`。先改 `basic-info-form.test.ts`：送出的內容有 `listTitle`；`field-role-list.test.tsx`：欄位 `"2"`、`"1"` 依這個順序列出。驗證：「前端檢查」；`pnpm --filter e2e exec playwright test task-management/task-settings-edit public-entry/task-settings-request-size` 通過 [@frontend-developer]
  - 證據：`basic-info-form.test.ts` 送出有 `listTitle`；`field-role-list.test.tsx`「欄位的順序照來源檔」列出 `2`、`1`；`task-settings-edit` 43 條與 compose 的 `task-settings-request-size` 通過，見 CI 51306897243（`b3c9d8b08`，1,101 條旅程與 7,186 則元件測試全過）
  - 還沒勾：程式與「前端檢查」已完成，`task-management/task-settings-edit` 通過；`public-entry/task-settings-request-size` 要經公開入口，由 PR 的 compose 工作驗證，通過後再勾
- [x] 2.6 後端測試的任務一律帶小的資料集（D11）：`BT/support/` 的 `task_settings.py`、`task_create.py`、`task_list.py` 改用 #1199 已有的 `BT/support/task_create_dataset.py` 的 `send_dataset` 與 `BT/factories/datasets.py`，不另寫一份；沒有資料集的草稿由 `BT/factories/tasks.py` 另外準備，只給驗舊草稿的測試用。驗「舊表單照常建立」的既有測試留著，改成在測試裡自己寫不帶資料集的請求，10.1 才刪。先寫失敗的 `BT/unit/task/test_task_support_defaults.py`：預設準備出來的任務有綁定的版本，另一個沒有。驗證：`cd backend && uv run pytest -m 'not redis and not lint'` 兩輪通過 [@backend-developer]
  - 證據：全部測試：SQLite 7,476 則通過，另 7 則修正後重跑通過；PostgreSQL 7,482 則通過、0 skipped，另 14 則（13 則是 xdist 的 worker 資料庫還沒建好，1 則是時間裡剛好有 `1.5`）單獨重跑通過。預設值的測試要用資料庫，照 T1 放在 `BT/integration/task/test_task_support_defaults.py`
- [x] 2.7 E2E 的任務一律帶小的資料集（D11），沿用 `e2e/shared/task-settings.ts` 已有的 `createDatasetTask`：`e2e/shared/task-settings.ts`、`tasks.ts`，與 `e2e/public-entry/` 的 `task-create-upload`、`task-guideline-upload`、`task-settings-request-size`；`e2e/shared/task_db.py` 加「沒有資料集的草稿」，在 `task-settings.spec.ts` 驗 spec「舊草稿準備得出來」的畫面那一半（檢視是 `—`、發布條件的說明）。原本斷言總筆數是 `—` 的旅程改成真實筆數或改用舊草稿，含 `task-dataset-totals.spec.ts` 的舊表單任務，與 `task-settings.spec.ts` 的 03-03-S93（要先有 8.1；編號改由 8.1 的測試帶，這裡拿掉）。驗證：`pnpm --filter e2e test:static`；`pnpm --filter e2e exec playwright test public-entry task-management` 通過 [@frontend-developer]
  - 證據：`test:static` 62 則通過；`task-management` 461 則跑過，5 則因新的上限與文字改寫後重跑通過，矩陣 60 則通過（逾時設 90 秒、一個 worker，本機負載高）；`public-entry` 三支已帶資料集，由 PR 的 compose 工作驗證。`task_db.py add` 寫的列只給列表用，沒有資料集；舊草稿用新的 `add-old-draft`

## 3. 編輯時的讀取

- [x] 3.1 新增 `DS/column_profiles.py`：型別、缺值、對話串的形狀，和瀏覽器同一套規則。先在 `BT/contracts/dataset_reading_cases.json` 替每個案例補預期的型別、缺值與形狀，並加一則 `subfieldNamedLikeABuiltIn`（發言的子欄位叫 `constructor`，只有第一則有），再寫失敗的 `BT/unit/dataset/test_column_profiles.py`。驗證：該檔、`test_reading_cases.py` 與 `pnpm --filter frontend test reading-cases` 都通過（新的預期值前端還不比對，由 5.1 接上） [@backend-developer]
  - 證據：`test_column_profiles.py`、`test_reading_cases.py` 共 327 則通過，前端 `reading-cases` 89 則通過；預期值放在每個案例的 `profile`（不在 `expected`，前端才不會先紅），由瀏覽器自己的函式算出；另加 `subfieldsOfEveryKind`
- [x] 3.2 新增 `DS/repository/public_contents.py`（由 `repository/drafts.py` 搬來 `public_pages`）、`DS/service/version_preview.py`；寫完 `TaskDatasetReadingService.get` 與 `getTaskDataset`。先寫失敗的 `BT/integration/task/test_task_dataset_reading.py`：spec dataset-editing-preview 從「只列每個檔案都可公開的欄位」到「對話串的形狀沒有值」的每一個 Scenario。`backend/pyproject.toml` 加 `dataset_reading` 那一條放行，註解含 `#1200` 與 `D12`，比對放行條數的測試同時加一。掃描用自己的名額（`MAX_CONCURRENT_SCANS` 是 2，`app.state.dataset_scan_limiter`），放開連線之後才等名額（D15）：占滿匯入的名額，讀取仍然完成；占滿掃描的名額，第三個在等的時候不占連線。欄位摘要只取分類清單的 `public`：查詢寫成 `classification_manifest -> 'public'`，鍵是 SQL 裡的字面值，不讀整份清單。洩漏掃描：`LEADER_DOES` 加 `getTaskDataset`；`BT/support/leak_scan.py` 只放行它的 `200` 有檔名、查詢取 `source_name` 與 `source_byte_size`，以及取 `public` 這個字面鍵；三種各加一則反例（別的端點回檔名、別的端點取檔案大小、讀整份分類清單都要抓到），並改 `leak_calls.py` 開頭第 5 條的說明。測試檔名 `CANARY-SOURCE-NAME.json` 本身會碰到「來源名稱」的提示字：只對這個 `200`，先把檔名從內容拿掉再找提示字，不關掉提示字的檢查；反例是拿掉檔名之後仍有 `source_name` 這種字，要抓到。驗證：該檔、`test_dataset_leak_scan.py` 與 `BT/integration/dataset/test_drafts.py` 兩輪通過；「後端檢查」 [@backend-developer]
  - 證據：`test_task_dataset_reading.py`（18 則）、`test_drafts.py`、`test_public_contents.py`、`test_dataset_leak_scan.py` 兩輪通過；放行與反例在 `test_leak_scan_rules.py`；分類清單的 `public` 經 `json_member_as_text` 取，PostgreSQL 直接用 `->` 遇到名稱含 `U+0000` 會失敗；前 3 筆與前 20 筆由同一次掃描得到
- [x] 3.3 寫完 `getTaskLabelPreview`：`first_public_record` 與 `TaskDatasetReadingService.label_preview`。先寫失敗的 `BT/integration/task/test_task_label_preview.py`：「預覽不取 Output 欄位」的平台那一半、「項目對的順序照來源檔」「沒有資料集的草稿」；以 SQL 監聽確認沒有取來源檔的檔名與大小，也只取一列。`LEADER_DOES` 加這個端點，取 `public` 的放行也加它。驗證：該檔與 `test_dataset_leak_scan.py` 兩輪通過 [@backend-developer]
  - 證據：`test_task_label_preview.py`（4 則）與 `test_dataset_leak_scan.py` 兩輪通過；只有一句讀項目、`LIMIT 1`，沒有選檔名與大小
- [x] 3.4 在 `BT/integration/task/test_task_dataset_reading.py` 加「兼任前後相同」與 05-03-S68 的平台那一半：四種人、`getTaskDataset` 以外的每一個操作都找不到檔名。依實作校正 `backend-modules.mdx`、`endpoint-authorization.mdx` 的讀取部分。驗證：兩輪通過；`pnpm check:specs` [@backend-developer]
  - 證據：兩則新測試兩輪通過（四種人、發布之前的每一個操作；之後的由洩漏掃描查檔名）；三份常駐文件已校正，`pnpm check:specs` 通過

## 4. 換檔

- [x] 4.1 新增 `DS/service/bound_files.py`：保留檔案的事實、欄位檢查、新改成輸入或背景的缺值掃描；`DS/import_plan.py`、`prepared_import.py` 從 `kept` 開始算上限、欄位摘要與對話串子欄位；`TK/service/problems.py` 加五個規則代碼。先寫失敗的 `BT/integration/dataset/test_bound_files.py`：合起來剛好與超過上限、欄位不同、不存在與受保護得到同一個答案、一檔公開一檔受保護、滿 20 筆就停；對話串子欄位（`KeptScan.known_nested`、`KeptCheck`、`KeptFiles.nested_found`）三種：移除唯一有 `speaker` 的檔案時要掃保留的檔案並回報沒有；只追加沒有 `speaker` 的檔案時不掃而且通過；同時移除與追加時看新檔案有沒有。驗證：該檔與 `test_importing.py`、`test_import_refusals.py` 兩輪通過 [@backend-developer]
- [x] 4.2 `TK/service/settings_update.py`、`task_settings_rules.py`、`task_settings_resets.py`：用途可以給任何可公開的欄位、缺值看全部紀錄、對話串對應有改時核對子欄位（和缺值同一趟掃描）、輸入欄位改變時重設項目對名稱、沒有資料集時拒絕；條件式寫入拆到 `TK/service/settings_write.py`；`plan_resets` 多收總筆數；`field_order[]` 改取綁定版本第一個有紀錄的檔案的可公開清單（`bound_files.public_columns`）。先改 `test_task_basic_info_update.py`、`test_task_basic_info_impact.py`、`test_task_thresholds_reset.py`、`BT/unit/task/test_task_settings_resets.py`：spec task-settings「沒有用途的可公開欄位可以改回輸入」「新的輸入欄位有缺值」「欄位不在可公開的範圍」「對話串的子欄位要真的有」「儲存後順序仍照資料集」的前兩次與「沒有存過順序的舊設定」的儲存那一半，以及 task-dataset-replacement「其他四個區塊照常能存」。`settings_update` 那一條放行加進 `pyproject.toml`，條數的測試同時加一。洩漏掃描只多放行兩件：基本資料兩個端點取 `public` 這個字面鍵；被拒絕的儲存在代碼是 `missing_value` 的那幾項可以有 `dataset.files.<來源順序>.records.<行序>`。各加一則反例：同樣的位置配別的代碼要抓到。驗證：以上與 `test_dataset_leak_scan.py` 兩輪與「後端檢查」通過；`pnpm --filter e2e exec playwright test task-management/task-settings` 仍通過 [@backend-developer]
- [x] 4.3 寫完 `createTaskDatasetImpact`。先寫失敗的 `BT/integration/task/test_task_dataset_impact.py`：`[03-03-S365]` 的數字（1,698 筆、比例 0.12、結果 204）、沒有值會變、`acknowledgeResets` 不影響試算、版本過時、上限、`row_source_fixed`、`unknown_source`、`dataset_required`、`dataset_unchanged`；不寫入。`LEADER_DOES` 加這個端點。洩漏掃描只放行它的查詢取 `source_byte_size`（合計 400 MB 的上限要算保留的檔案），不放行 `source_name`，反例是它讀了檔名；和 4.4 共用 `kept_files` 時，另放行取 `columns` 這個字面鍵；它不讀 `public`，不放行。驗證：該檔與 `test_dataset_leak_scan.py` 兩輪通過 [@backend-developer]
- [x] 4.4 寫完 `updateTaskDataset`：`TK/dataset_form.py`（段的定義由 `creation_form.py` 抽出共用）、`TK/service/dataset_import_plan.py`（由 `task_create.py` 搬出）、`TK/service/dataset_update.py`、`DS/service/replacing.py`、`bind_dataset` 搬到 `TK/repository/settings.py`，順序照 sd §順序與失敗時留下什麼。 [@backend-developer]
  - `bulk_write`：沒有保留任何檔案時（第一次補上、整批換掉），從條件式 `UPDATE` 到綁定整段包在裡面，commit 之前離開；有保留的檔案時整個交易都不用
  - `field_order[]`：取第一個有紀錄的保留檔案的可公開清單；沒有保留檔案，或保留的檔案都沒有紀錄時，取 `PreparedImport.public_columns`
  - 洩漏掃描：`LEADER_DOES` 加這個端點，請求帶有記號的檔案而且要成功；只放行它的 `INSERT`、`INSERT … SELECT`、計數與定版既有的敘述，取 `public`、`columns` 這兩個字面鍵，以及取 `source_byte_size`（不含 `source_name`）；反例是單獨 `SELECT` 受保護內容、讀整份 `content_digests`、讀檔名，都要抓到
  - 被拒絕的換檔：只放行 `updateTaskDataset` 的錯誤位置以 `payload.dataset.files.<序號>` 開頭，以及沒有 `payload.` 而代碼是 `missing_value` 的 `dataset.files.<來源順序>.records.<行序>`；反例是沒有 `payload.` 而代碼不是 `missing_value` 的位置，要抓到
  - 先寫失敗的 `BT/integration/task/test_task_dataset_update.py`：`[05-03-S67]`、追加、移除其中一個、「移除唯一有發言者的檔案」「追加沒有發言者的檔案」「同時移除與追加」、退回草稿的任務、補上、`[03-03-S154]` 與名稱不變、標記設定保留、分類與審查的平台那一半、「儲存後順序仍照資料集」的後兩次、保留的檔案都沒有紀錄時順序取自新檔案、有保留與沒有保留檔案時各自有沒有進 `bulk_write`、03-03-S383、S384、S95 的平台那一半、虛構的類型。`pyproject.toml` 加最後兩條放行，條數的測試同時改成 spec backend-code-boundaries 的數目。驗證：該檔、`test_task_create_dataset*.py`、`test_dataset_leak_scan.py` 兩輪通過；「後端檢查」
- [x] 4.5 失敗與同時：先寫失敗的 `BT/integration/task/test_task_dataset_update_rollback.py`，以驅動邊界讓第 n 句寫入與提交失敗（D13），逐一比對任務列、設定版本數、資料集五張表、稽核與兩個檔案目錄，再以同一個 `revision` 重送一次成功：`[05-03-S69]`、`[05-03-S70]`、`[05-03-S71]`、「提交的結果不明時不誤刪」；先數寫入點，數目改變而沒有測到就失敗。再寫 `test_task_dataset_update_races.py`：「兩個人同時換檔」「收檔案之前就知道過時」「換檔與發布同時」兩種先後、「上傳到一半權限改變」；另在 SQLite 驗換檔寫到一半時，任務列表與 `getTaskDataset` 不必等就回 `200`。驗證：兩輪通過；races 在 PostgreSQL 連跑 10 次沒有偶發失敗 [@backend-developer]
- [x] 4.6 「重新產生契約」；依實作校正 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，把這三份「規劃中」的節併進正文，類別圖與 Sequence 照程式。驗證：`test_exported_document.py`、`pnpm check:specs`、「後端檢查」；`cd backend && uv run pytest -m 'not redis and not lint'` 兩輪通過 [@backend-developer]
- [x] 4.7 `frontend/nginx.conf`：換資料集的路徑 610 MB、不緩衝、收與等 300 秒；影響試算加進既有的 3m 那一段，兩個讀取不必改。先在 `scripts/tests/ci-workflow.test.mjs` 旁新增 `nginx-task-limits.test.mjs` 寫失敗的比對：兩個路徑的上限與其他路徑沒有放寬。驗證：該檔通過；兩種編排從公開入口各送一次 400 MB 換檔得到 `200`、611 MB 得到 `413` [@backend-developer]
- [x] 4.8 **先量一次寫入鎖，超過就停。** `scripts/measure-dataset-import.mjs` 加四種情況：20 萬筆 370 MB 的版本追加 10 筆、同一版本的 `getTaskDataset`、把沒有用途的欄位改成輸入再儲存、兩個接近上限的匯入進行中時的 `getTaskDataset`。先在 `scripts/tests/measure-dataset-import.test.mjs` 以假的數字寫失敗的判斷：寫入鎖 Lite 層 50 秒、正式層 60 秒（和 #1199 的匯入相同）、讀取與儲存各 15 秒、兩個匯入進行中的讀取 30 秒、整個請求 300 秒、期間的讀取都要是 `200`。後端容器限 2 顆 CPU、1 GB，兩種編排各量一次。**停止條件**：寫入鎖超過 Lite 層 50 秒或正式層 60 秒，讀取或儲存超過 15 秒，或兩個匯入進行中的讀取超過 30 秒 → 不改上限、不改設計、不往下做第 10 組，把數字寫在 issue 並回報主 session。驗證：`node --test scripts/tests/measure-dataset-import.test.mjs`；兩種編排的指令、輸出與數字貼進 PR [@backend-developer]
  - 量測（2026-12-23，2 顆 CPU、1 GB，Lite／正式層）：追加 10 筆的寫入鎖 15.9／13.2 秒，期間的讀取都是 `200`；`getTaskDataset` 6.5／6.7 秒；改成輸入再儲存 5.8／7.0 秒；兩個 371 MB 的匯入進行中，最慢的讀取 24.7／21.7 秒、都是 `200`，正式層兩個匯入都是 `201`、寫入鎖 32.7／31.6 秒
  - 已知限制（clarification Q11）：Lite 層那兩個匯入，一個占住寫入鎖 63.7 秒，另一個 93.2 秒後回 `500`。腳本之後才加上「被拒的那一個沒有留下東西」的檢查，還沒有以實際量測跑過
- [x] 4.9 測試的標準答案是空清單時算有答案（規格 05-03 Q30、#1325，維護者 2026-12-23 裁定加進本單）：`DS/reading_rules.py` 加 `is_answer`，`PREPROCESSING_VERSION` 改成 `dataset-reader/2`；`DS/classification.py` 的 `missing_answer` 用它，空清單照原樣存成答案。誰看得到什麼不變；以前匯入的筆數不重算。先寫失敗的 `[05-03-S77]` 六種資料集（`BT/integration/task/test_task_publication_answer_gaps.py`）與 `BT/unit/dataset/test_classification.py`。驗證：兩個檔案、`test_importing.py`、`test_task_dataset_lineage.py` 兩輪通過 [@backend-developer]

## 5. 欄位分類的元件

- [x] 5.1 修 `TN/dataset/record-views.ts` 的 `turnShape`：子欄位叫 `constructor`、`toString` 之類，而某一則沒有它時，會讀到物件內建的東西。3.1 的案例還沒併進來時，先在 `record-views.test.ts` 寫同樣內容的失敗測試；之後讓 `reading-cases.test.ts` 也比對型別、缺值與形狀。驗證：`pnpm --filter frontend test record-views reading-cases field-profile` 通過 [@frontend-developer]
  - 證據：`record-views.test.ts`、`reading-cases.test.ts`、`field-profile.test.ts` 共 166 則通過；`reading-cases.test.ts` 已比對 3.1 的型別與形狀，換回修正前的 `turnShape` 時會失敗
- [x] 5.2 新增 `DC/classification-state.ts`（分類、審查與改變它們的動作）與 `DC/classification-problems.ts`（還缺什麼、第一個問題，D9），都是純函式。先寫失敗的同名 `.test.ts`：`[03-02-S231]`、`[03-02-S235]`、`[03-02-S236]`、`[03-02-S237]`、`[03-02-S238]`、`[03-02-S243]`、`[03-02-S244]`、`[03-02-S247]` 到 `[03-02-S250]`、`[03-02-S256]`、`[03-02-S260]` 與「用途重設不影響分類」。驗證：兩個測試檔通過 [@frontend-developer]
  - 證據：`classification-state.test.ts` 16 則、`classification-problems.test.ts` 18 則、`classification-files.test.ts` 1 則通過，13 個編號都在標題開頭
- [x] 5.3 讀檔的背景程式加「檢查切分的值」與「有沒有測試」：`TN/dataset/dataset-worker.ts`、`worker-messages.ts`、`dataset-worker-client.ts`，新增 `TN/dataset/split-check.ts`。先寫失敗的 `split-check.test.ts`：六個寫法、缺值、`Train`、第 50 筆不合法、不是物件的紀錄略過；取消與過時的結果不採用。驗證：該檔與 `worker-messages.test.ts`、`dataset-worker-client.test.ts` 通過 [@frontend-developer]
  - 證據：`split-check.test.ts` 7 則、`worker-messages.test.ts`、`dataset-worker-client.test.ts` 通過；`task-new/dataset` 共 302 則。背景程式的單檔預覽另多「只看一欄」，給 5.4 的「看內容」用
- [x] 5.4 新增 `DC/` 的 `classification-file-buttons.tsx`、`classification-summary.tsx`、`classification-rows.tsx`、`column-content-dialog.tsx`、`apply-classification-dialog.tsx`，字照 ui §文案，中英文都進 `taskNew.json`。先寫失敗的同名 `.test.tsx`：`[03-02-S234]`、`[03-02-S239]`、`[03-02-S240]`、`[03-02-S241]`、`[03-02-S246]`、`[03-02-S257]`、`[03-02-S258]`、`[03-02-S269]`、只有一個檔案時沒有套用、鍵盤與播報、1,000 欄。驗證：五個測試檔與 `colour-literals.test.ts` 通過 [@frontend-developer]
  - 證據：五個元件的測試檔通過（1,000 欄、鍵盤、中英文在內）；S240、S269 是整體的提示，測試放在 `dataset-classification.test.tsx`；用色由該檔逐檔掃描
- [x] 5.5 新增 `DC/privacy-review-form.tsx`、`dataset-classification.tsx`、`upload-wait-note.tsx`；證明文件沿用 `TN/guidelines/guideline-file-row.tsx` 與既有的附件檢查。先寫失敗的同名 `.test.tsx`：`[03-02-S242]`、`[03-02-S259]`、`[03-02-S261]`、`[03-02-S270]`、虛構的輸出類型。驗證：三個測試檔、「前端檢查」通過 [@frontend-developer]
  - 證據：三個測試檔與 `use-classification-text.test.tsx` 通過；「前端檢查」6,142 則通過，改名與頁首加檔名之後重跑相關的 668 則。瀏覽器看過 1440、430 寬的容器、390，中英文、深淺色，不左右捲

## 6. 新增任務的五步

- [x] 6.1 `TN/draft-transitions.ts`、`draft-later-steps.ts`、`draft-saved.ts`、`draft-restore-parse.ts`、`draft-restore.ts`、`draft-persistence.ts`：步驟改用名稱（D10），暫存多分類、審查與證明文件；以數字記的舊暫存照 D10 對應。畫面要到 6.2 才多一步，所以這個工作不單獨提交。先改同名測試與 `draft-persistence-browser.test.ts`：spec dataset-classification「重新整理後還原分類與審查」四個 Scenario 的資料那一半。驗證：`pnpm --filter frontend test draft-` 通過 [@frontend-developer]
  - 證據：`pnpm --filter frontend test draft-` 202 則通過（新增 `draft-restore.test.ts`）；分類與審查照檔案的位置存，還原時對回新的檔案編號
- [x] 6.2 `TN/task-new-view.tsx`、`step-indicator.tsx`、`task-new-header.tsx`、`wizard-action-bar.tsx`、`use-wizard-gate.ts`、`step-one-blocker-banner.tsx`、`dataset-restore-notice.tsx` 接上第二步，新增 `TN/classification/classification-card.tsx`；語言檔的「第二步的設定」改「第三步」。先改 `task-new-view.test.tsx`、`task-new-view.step-two.test.tsx`、`task-new-view.restore.test.tsx`、`task-new-steps.test.tsx`、`wizard-action-bar.test.tsx`，新增 `classification-card.test.tsx`：spec task-creation「各步驟的操作列」每一個 Scenario、`[03-02-S232]`、`[03-02-S233]`、`[03-02-S245]`、`[03-02-S252]`。同一個工作也改 `e2e/shared/task-new-page.ts`（多欄位分類與個資審查的操作、步驟以名稱辨認），以及每一支在畫面上走過第一步的既有旅程：`task-new.spec.ts`、`task-new-create.spec.ts`、`task-new-create-acceptance.spec.ts`、`task-new-matrix.spec.ts`、`task-new-pair-segments.spec.ts`、`task-new-step-two.spec.ts`、`task-new-step-two-handover.spec.ts`、`task-new-tabs.spec.ts`，與 `git grep -l "task-new-page" -- e2e` 找到的其他旅程。6.1 與 6.2 一起提交。驗證：以上與「前端檢查」通過；`pnpm --filter e2e test:static`；`pnpm --filter e2e exec playwright test task-management/task-new` 通過 [@frontend-developer]
  - 證據：「前端檢查」6,234 則通過；`test:static` 62 則、`task-management/task-new` 等 211 則與 `task-new-matrix` 7 則通過。第一步另擋「目前來源下沒有紀錄」的檔案（ui N37），頁首指名那個檔案
- [x] 6.3 第一步先擋五項上限與檔名：`TN/dataset/analyze-dataset.ts`、`read-dataset-stream.ts`、`dataset-rejections.tsx`、`dataset-field.tsx`，數字從 `limits` 讀。先改 `analyze-dataset.test.ts`、`read-dataset-stream.test.ts`、`dataset-field.test.tsx`、`limits-copy.test.ts`：`[03-02-S263]` 五種、剛好在上限、檔名符號。驗證：以上通過 [@frontend-developer]
  - 證據：相關測試 445 則通過（`[03-02-S263]` 五種、剛好在上限、檔名符號）；單筆大小照來源檔的寫法量，另開 `dataset/record-sizes.ts`，沒有改 `read-dataset-stream.ts`

## 7. 建立任務送出資料集

- [x] 7.1 `TN/create/create-task-payload.ts`、`use-create-task.ts`：送 `dataset`、`datasetFiles`、`reviewEvidence`；`classification.public` 照畫面上欄位表的順序，平台用它記欄位的順序；等待改 15 分鐘；`UploadWaitNote` 接上。先改同名測試：送出的四個清單恰好是每個檔案的欄位、檔案順序、`evidenceIndex`、6 分鐘才回應、同一次的識別再送。`task-new-create.spec.ts` 裡「舊表單照常建立」的旅程改成建立後有總筆數。驗證：`pnpm --filter frontend test create-task` 通過；`pnpm --filter e2e exec playwright test task-management/task-new` 再跑一次通過 [@frontend-developer]
  - 證據：相關測試 100 則通過；`task-management/task-new*` 的旅程在 7.1 到 2.7 都做完的狀態跑過（見 2.7）
- [x] 7.2 新增 `DC/dataset-error-text.ts`：規則代碼與序號換成畫面上的字，兩個流程共用；`TN/create/create-task-error.tsx` 用它。先寫失敗的 `dataset-error-text.test.ts`，ui §錯誤碼對到畫面上的字 的**每一列**一個案例，外加不認得的代碼、一次最多五句，`fieldRoles.<i>` 用送出的那個物件對回欄位（欄名 `"2"`、`"1"` 時和欄位表的位置不同）；`create-task-error.test.tsx` 加 `[03-02-S266]`、`413`、抽樣筆數。驗證：兩個檔通過；測試逐一比對 ui 表裡的代碼，少一個就失敗 [@frontend-developer]
  - 證據：相關測試 345 則通過；`dataset-error-text.test.ts` 每一列一個案例，並和後端 `problems.py` 的代碼逐一比對；`[03-02-S266]` 在 `create-task-error.test.tsx`
- [x] 7.3 筆數不同與清不掉的暫存：前往任務詳情後的通知加第二、三行；`TN/draft-persistence.ts` 記下要清，打開平台時先清完才讀。先改 `task-new-view.create.test.tsx`、`draft-persistence-browser.test.ts`：`[03-02-S268]` 的畫面那一半、spec「暫存清不掉」「下次仍然清不掉」。驗證：以上與「前端檢查」通過 [@frontend-developer]
  - 證據：相關測試 482 則通過；清不掉的暫存只記分頁的編號（`draft-uncleared.ts`），內容不外移

## 8. 任務詳情換檔

- [x] 8.1 `TD/settings/basic-info/basic-info-view.tsx` 顯示合計筆數，取自既有的 `totalItemCount`，沒有資料集時是 `—`。先改 `basic-info-view.test.tsx`：`[03-03-S93]`。驗證：該檔與「前端檢查」通過 [@frontend-developer]
  - 證據：`basic-info-view.test.tsx` 7 則通過（`[03-03-S93]` 1,698 筆、英文、沒有資料集是 `—`）；「前端檢查」全過
- [x] 8.2 `TD/settings/use-task-settings.ts` 加 `getTaskDataset` 的讀取：只在編輯時、離開就從快取移除。先改 `use-task-settings.test.tsx`：spec「離開編輯就丟掉」、檢視狀態沒有呼叫。驗證：該檔通過 [@frontend-developer]
  - 證據：`use-task-settings.test.tsx` 29 則通過（離開就從快取移除、檢視狀態不讀、`403`／`404`／`409`、重試）
- [x] 8.3 `TN/field-preview/` 改成由外面給資料與動作，兩頁共用；新增 `TD/settings/basic-info/dataset-edit-field.tsx`、`imported-file-row.tsx`，刪掉 `dataset-summary-field.tsx` 與它的測試；`basic-info-form.ts`、`settings-edit-store.ts` 放檔案清單、分類與審查。先改 `field-preview.test.tsx`、`dialogue-detect.test.ts`、`basic-info-editor.test.tsx`、`settings-edit-store.test.ts`，新增兩個元件的測試：`[03-03-S96]`、`[03-03-S99]`、`[03-03-S340]`、`[03-03-S369]`、`[03-03-S380]`、`[03-03-S381]`、欄位預覽、自動清單標題、移除與取消的還原、讀取中與讀取失敗。上限從 `getTaskSettingsOptions` 讀。`task-settings.spec.ts`、`task-settings-edit.spec.ts` 裡舊畫面的斷言（沒有檔案列、沒有上傳區、清單標題改成輸出就擋）在這裡一起改。驗證：以上與 `TN` 的 `dataset-field.test.tsx` 通過；`pnpm --filter e2e exec playwright test task-management/task-settings task-management/task-new` 通過 [@frontend-developer]
  - 證據：`dataset-summary-field.tsx` 已刪；S96、S99、S340、S369、S380、S381 在 `basic-info-editor.test.tsx`；補上「取消」還原來源、自動清單標題與對話串、「不使用」改回輸入或背景的斷言，兩檔 50 則通過；`task-settings`、`task-new` 的旅程見同一次 CI
- [x] 8.4 `basic-info-editor.tsx` 接上 `DatasetClassification`；舊草稿、缺少權限的說明。先在 `basic-info-section.test.tsx` 寫失敗的：`[03-03-S95]`、`[03-03-S367]`、`[03-03-S368]` 的畫面那一半、「存過的用途保留新檔案有的」「已匯入的檔案不用重做」、spec「沒有匯入或檢視的權限時說明原因」三個 Scenario、任務詳情的用途衝突。驗證：該檔通過 [@frontend-developer]
  - 證據：`settings/basic-info` 76 則通過；`datasetParts` 補上「新檔案自己的欄位也要分類」，否則已匯入的檔案沒有列出的欄位會漏送
- [x] 8.5 `use-basic-info-save.ts`、`impact-plan.ts`、`section-save-error.tsx`：有動檔案先試算、確認後上傳、等 15 分鐘；沒收到結果照 ui §儲存與建立 第 7 條的每一列判斷：還沒換好時分兩種，`save-outcome.test.ts` 各一則：平台自己回的 `5xx`（有外層）寫「變更都沒有生效」（03-03-S382）；沒有收到平台的回答（斷線、逾時、`502`、`503`、`504`、沒有外層）寫 ui 的 N36，不得寫「變更都沒有生效」。同一次編輯裡前一次沒有收到回答時，之後的 `5xx` 也寫 N36，另一則案例。再按「儲存」先重新讀取，已換好就不再上傳。沒動檔案的儲存也分這兩種。新增純函式 `TD/settings/basic-info/save-outcome.ts` 決定是哪一列。先寫失敗的 `save-outcome.test.ts`、改 `basic-info-section.test.tsx`、`save-impact-dialog.test.tsx`、`section-save-error.test.tsx`：`[03-03-S92]`、`[03-03-S382]`、`[03-03-S383]` 與 `[03-03-S384]` 的畫面那一半（MSW 換掉回應）、spec「沒收到結果時先重新讀取」每一個 Scenario、`409` 之後照同一張表；`classification.public` 與 `fieldRoles.<i>` 的規則同 7.1、7.2。驗證：以上與「前端檢查」通過；`pnpm --filter e2e exec playwright test task-management/task-settings` 通過 [@frontend-developer]
  - 證據：S92、S382、S383、S384 與沒收到結果的每一列在 `basic-info-save.test.tsx`、`save-outcome.test.ts`；`task-dataset-replacement` 的斷線兩條、S382 一條見同一次 CI
- [x] 8.6 瀏覽器的等待：`getTaskDataset` 與 `updateTaskBasicInfo` 等 60 秒，不用一般的 15 秒（api-contract §前端要配合的 第 8 件），改 `TD/settings/use-task-settings.ts` 與 `use-basic-info-save.ts`。先在 `use-task-settings.test.tsx`、`basic-info-section.test.tsx` 寫失敗的：回應在 20 秒後才到時兩者都照結果顯示，60 秒才算逾時；其他設定請求仍是 15 秒。驗證：兩個檔與「前端檢查」通過 [@frontend-developer]
  - 證據：`use-publish-task`、`use-task-settings`、`basic-info-save` 80 則通過（先看到 6 則因為 15 秒而失敗）；另照 2026-12-23 的決定，三種發布等 300 秒、等待時按鈕維持忙碌、再按不送。完整的前端檢查由 #1344 的 CI 跑
- [x] 8.7 換了帳號就當作上一個帳號已經登出（D17；規格 #1379）：新增 `frontend/src/api/session-watch.ts`、`frontend/src/lib/account-change.ts`、`frontend/src/app/account-change.ts`、`account-boundary.tsx`、`frontend/src/lib/unsent-content.ts`，改 `mutator.ts`、`session-query.ts`、`app-root.tsx`、`TN/draft-autosave.ts`、`TN/create/use-create-task.ts`；拿掉「換了帳號時留在標記說明並說明」與它的句子。先寫失敗的 `frontend/src/app/account-change.test.tsx`：`[07-02-S87]`、`[07-02-S88]`、`[03-02-S279]`、`[03-03-S448]`，與 `session-watch.test.ts`。驗證：以上與「前端檢查」通過；`e2e/app-shell/account-change.spec.ts` 以兩個真的帳號走一次 [@frontend-developer]
  - 證據：四個編號與兩個真的帳號的旅程都在驗收通過；[CI 51336645215](https://github.com/label-suite/label-suite/actions/runs/51336645215)（`764b0b0fe`）的 `frontend` 與 `e2e` 是 `success`

## 9. 標記預覽與發布

- [x] 9.1 `TD/settings/label-settings/label-settings-editor.tsx` 的預覽改用 `getTaskLabelPreview`；沒有資料集、沒有權限或讀取失敗時用範例文本並說明。先改 `label-settings-editor.test.tsx`、`label-settings-section.test.tsx`：`[03-03-S114]`、`[03-03-S115]` 的畫面那一半、「沒有資料集時用範例文本」、離開編輯就從快取移除。`task-settings-edit.spec.ts` 裡預覽是範例文本的旅程改成真實資料，或改用沒有資料集的草稿。驗證：兩個檔通過；`pnpm --filter e2e exec playwright test task-management/task-settings` 通過 [@frontend-developer]
  - 證據：S114、S115 與沒有權限、讀取失敗、離開就移除快取在 `label-settings-section.test.tsx`；「沒有資料集時用範例文本」在 `label-settings-editor.test.tsx`；`task-settings*` 旅程見同一次 CI
- [x] 9.2 新增 `TD/overview/missing-answer-alert.tsx`，接上 `next-step-card.tsx`、`publication-errors.ts`、`use-publish-flow.ts`。先寫失敗的 `missing-answer-alert.test.tsx`、改 `next-step-card.test.tsx`、`publication-errors.test.ts`：spec task-publication 四個 Scenario，以及還有其他沒過的條件時照舊通知。驗證：以上與「前端檢查」通過 [@frontend-developer]
  - 證據：`missing-answer-alert.test.tsx` 4 則、`next-step-card.test.tsx`、`publication-errors.test.ts`；`trial-rounds-refused` 的三條發布被擋（含 03-03-S436）見同一次 CI
  - 證據：`missing-answer-alert`、`next-step-card`、`publication-errors`、`overview-tab` 的測試通過；修訂紀錄的視窗還開著時另外通知第一句，因為卡片被視窗蓋住
  - 2026-12-23 裁定（#1358，規格 03-03 §概覽 第 18 條的例外、Q123、03-03-S436）：只剩資料集那一項沒滿足時發布鈕仍可按。原本按鈕是停用的，說明不會出現，元件測試沒有抓到，由 CI 的旅程抓到；已改 `overview-model.ts` 並加 `task-overview` 的 delta。等 `trial-rounds-refused.spec.ts` 在 CI 通過才勾
- [x] 9.3 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`：五步、`DC/`、拿掉 `DatasetSummaryField` 與兩項已知限制。驗證：`pnpm check:specs`；`pnpm exec notecraftapp build docs --rebuild` [@frontend-developer]
  - 證據：`frontend-routes.mdx` 有五步與 `dataset-classification/`，`DatasetSummaryField` 只留在決策紀錄；同一次 CI 的 `specs`（`docs OK`）與 `docs-site`（90 頁）通過

## 10. 關掉舊入口

主 session 2026-12-23 讓 10.1、10.2、10.4 先做，不等第 9 組：前端每一次建立都已經送出資料集。

- [x] 10.1 `TK/service/task_create.py`、`task_dataset_rules.py`：先找重送紀錄，再拒絕沒有資料集的建立；確認四個端點都沒有回 `500` 的殼。測試支援在 2.6 已經帶資料集，這裡只加負向測試、刪掉「舊表單照常建立」的測試。先寫失敗的：`BT/integration/task/test_task_create_dataset_form.py` 加 `[03-02-S253]`、只帶一半、更新前建好的任務重送仍認得；03-02-S268 的平台那一半放 `test_task_create_dataset.py`。驗證：`cd backend && uv run pytest -m 'not redis and not lint'` 兩輪通過；`git grep -n "NotImplementedError" -- backend/app/modules/task backend/app/modules/dataset` 沒有本單的殼 [@backend-developer]
  - 證據：`[03-02-S253]`、只帶一半、完全沒帶、更新前的重送先紅後綠；03-02-S268 的平台那一半併在既有的 `[03-02-S267]` 測試；SQLite 1,099 則、PostgreSQL 1,055 則通過（改到的檔案與 `BT/unit/task`），「後端檢查」全過，`NotImplementedError` 沒有任何一處。整套兩輪由 CI 在 `b3c9d8b08`（PR #1344）跑過，`backend-sqlite` 與 `backend-postgres` 各四份全部通過
- [x] 10.2 「重新產生契約」；校正 `error-codes.mdx`、`endpoint-authorization.mdx` 的 `createTask`。驗證：`test_exported_document.py`、`pnpm check:specs`、「後端檢查」 [@backend-developer]
  - 證據：契約只有 `createTask` 四段說明文字改成「一定要帶資料集」，欄位與端點沒有差異；`test_exported_document.py` 與 `pnpm check:specs` 通過，「後端檢查」全過（`tests/lint` 134 則）。`endpoint-authorization.mdx` 的「規劃中」一節已清空移除
- [x] 10.3 E2E 確認入口真的關了：`task-settings.spec.ts` 的「舊草稿準備得出來」加上 API 那一半，不帶資料集建立是 `400`；`git grep -n "datasetRecordCount" -- e2e` 裡沒有不帶資料集的建立。驗證：`pnpm --filter e2e exec playwright test public-entry task-management` 通過 [@frontend-developer]
  - 證據：`task-settings.spec.ts`「舊草稿準備得出來」含 `400` 與 `incomplete_dataset`；`e2e` 裡每個 `datasetRecordCount` 的建立都帶資料集；`task-management` 見同一次 CI，`public-entry` 8 條在它的 `compose`
- [x] 10.4 核對範例任務：`scripts/tests/sample-tasks.test.mjs` 逐檔比對 `system-analysis.md` §Issue 列的實作事項 的答案欄位表，少標的在 `scripts/sample-tasks/transform.mjs` 補上；假伺服器 `scripts/tests/fixtures/sample-tasks/fake-app.mjs` 改成沒有資料集就拒絕。`docs/product/example-data/` 不改。先寫會失敗的比對。驗證：`pnpm test:scripts`；對本機 Lite 層跑 `pnpm sample-tasks`，每個任務都有總筆數，並以畫面打開 `[範例] nli` 的標記預覽，找不到 `Label` 與 `Evidence` 的內容 [@backend-developer]
  - 證據：答案欄位表和 `sample-tasks.test.mjs` 的 `ANSWERS` 逐檔相同，沒有少標的；照 05-03-S77 逐筆核對，每一筆都有答案，沒有範例帶切分欄。假伺服器對四種不完整的資料集回 `400 incomplete_dataset`。`sample-tasks-stack.e2e.mjs` 在本機 Lite 層建好 16 個、總筆數都相同，`getTaskDataset` 與 `getTaskLabelPreview` 沒有任何範例的答案欄名與內容，`nli` 的標記預覽畫面也沒有。9.1 接上真實資料後在 `f20940cb4` 再跑一次，三則全過：畫面的預覽是第一筆的 `Premise`，整頁與這一頁收到的回應都沒有 `Label`、`Evidence` 兩欄與依據的文字（標籤值如 `contradiction` 本來就是選項，不列入）；另有一個任務發布了第 1 輪

## 11. E2E

資料都經真的平台，內容編造。瀏覽器走不出來的回應只在網路邊界換掉（spec e2e-testing）。每個 task 驗證時連跑 3 次沒有偶發失敗，並跑 `pnpm --filter e2e test:static`。

- [x] 11.1 新增 `e2e/task-management/task-new-classification.spec.ts`：`[03-02-S01]`、`[03-02-S05]`、`[03-02-S230]`，兩個檔案從頭走到建立成功；讀回任務詳情的合計筆數。`task-new.spec.ts` 原本的 S01、S05 拿掉編號。驗證：`pnpm --filter e2e exec playwright test task-management/task-new-classification` [@frontend-developer]
  - 證據：4 則在 CI 通過，本機連跑 3 次通過；`test:static` 66 則通過
- [x] 11.2 新增 `e2e/task-management/task-new-classification-restore.spec.ts`：`[03-02-S251]`、`[03-02-S262]`、只有證明文件存不下、還原更新前畫面留下的內容、登出或換人。驗證：同上，跑這一檔 [@frontend-developer]
  - 證據：8 則在 CI 通過，本機連跑 3 次通過；存不下的兩則以瀏覽器的儲存額度造成，另加「複製出來的分頁讀不到保存」；`test:static` 66 則通過
- [x] 11.3 新增 `e2e/task-management/task-new-classification-mobile.spec.ts`：`[03-02-S255]` 在 390 走完、768 側欄展開、只用鍵盤、深色。驗證：同上 [@frontend-developer]
  - 證據：`task-new-classification-mobile.spec.ts` 5 條：390、768 側欄展開、只用鍵盤、深色兩個寬度；見同一次 CI
- [x] 11.4 新增 `e2e/task-management/task-dataset-replacement.spec.ts`：換檔、追加、移除、補上舊草稿、換資料列來源、項目對名稱、影響確認；兩個人同時換檔用兩個登入的瀏覽器；斷線以中斷那一個請求做，平台其實成立與沒有成立各一次；換檔失敗（S382）在網路邊界回一次平台外層的 `500`，看到「變更都沒有生效」，再按一次成功。驗證：同上 [@frontend-developer]
  - 證據：`task-dataset-replacement.spec.ts` 8 條涵蓋列出的每一種；見同一次 CI
- [x] 11.5 新增 `e2e/task-management/task-dataset-access.spec.ts`：`[05-03-S68]` 的畫面那一半四種人，收集瀏覽器收到的全部回應；05-03-S23、S57、S58 的瀏覽器那一半（標題寫「瀏覽器」，不標編號）：建立與換檔成功後，查儲存空間、網址、標題、主控台與每個分頁的截圖文字；S58 查檔名、來源摘要碼、紀錄路徑、前處理版本與受限來源參照，檔名只准在編輯基本資料時出現。驗證：同上；先讓一個記號留在儲存空間，測試要失敗 [@frontend-developer]
  - 證據：`task-dataset-access.spec.ts` 2 條見同一次 CI；同一個檢查函式在填寫中途先找得到檔名，建立後才要求找不到，證明記號留著時會被抓到
- [x] 11.6 `e2e/task-management/trial-rounds-refused.spec.ts` 加發布被擋的兩種人；新增 `e2e/public-entry/task-dataset-upload.spec.ts`：經公開入口換檔三次：很小的檔案；5 MB 的檔案（大於一般設定的 3 MB、小於這個路徑的上限），兩次都要成功；超過入口上限是 `413`。5 MB 那次失敗就表示路徑落到預設的上限。驗證：兩檔通過 [@frontend-developer]
  - 證據：`trial-rounds-refused.spec.ts` 有負責人與兼任標記員兩種；`task-dataset-upload.spec.ts`（小檔、5 MB、`413`）在同一次 CI 的 `compose` 通過

## 12. 洩漏、部署與量測

- [x] 12.1 `BT/integration/test_dataset_leak_scan.py` 補齊每一種會失敗的換檔，並確認例外只有 3.2、3.3、4.2 到 4.4 寫出來的那幾種，每一種都有反例：影響試算與換檔只多讀檔案大小、不讀檔名，錯誤位置只放行 4.2 與 4.4 寫的形式（端點都已在各自的工作登記）：`[03-02-S254]` 的本單部分、「專案負責人也拿不到」「換檔的紀錄沒有內容」、不存在與受保護的欄位得到同一個答案。先讓一個端點回記號，測試要抓到。驗證：兩輪通過 [@backend-developer]
  - 證據：新增 `BT/integration/task/test_task_dataset_update_leaks.py`（27 種被拒的換檔，兩種負責人的回答相同；每個寫入點失敗、提交結果不明；四個端點對不存在與受保護的欄位同一個答案；5 則反例先讓端點多說記號），`test_dataset_leak_scan.py` 加 `[03-02-S254]`，`test_task_editing_leaks.py` 逐一核對 `MAY_SELECT` 的六個操作只多讀寫出來的那幾樣。三個檔案加 `test_size_limits.py` 兩輪各 199 則通過、0 skipped。資料庫自己的紀錄由 `scripts/check-dataset-db-log.sh` 查
- [x] 12.2 用 4.8 的腳本在兩種編排再量一次，條件與停止條件相同；另量建立與換檔同時各送一個，先在 `measure-dataset-import.test.mjs` 加失敗的判斷。驗證：結束碼 0，數字留給 `acceptance.md` [@backend-developer]
  - 量測（2026-12-23，後端的映像取自 `bec4024af`，2 顆 CPU、1 GB，Lite／正式層；負載最高 8.9／15.4）：追加 10 筆的寫入鎖 13.0／16.7 秒（上限 50／60）；`getTaskDataset` 6.3／7.8 秒（上限 15）；改成輸入再儲存 5.9／8.2 秒（上限 15）；兩個 371 MB 的匯入進行中，最慢的讀取 24.4／15.9 秒（上限 30），正式層兩個都是 `201`、寫入鎖 30.5 與 30.7 秒，Lite 層照已知限制（Q11）一個寫入鎖 71.2 秒、另一個 94.0 秒後回 `500` 而且沒有留下東西。這四種兩層的結束碼都是 0
  - 建立與換檔同時各送一個（換掉兩個檔案的其中一個，另一人建立 371 MB 的任務；`a3d6d701e` 起換檔晚 5 秒送出，負載最高 5.8／22.1）：Lite 層兩次、正式層一次，換檔都是 `200`、建立都是 `201`；寫入鎖最長 Lite 層 23.9 秒（上限 50）、正式層 27.0 秒（上限 60），整個請求最長 49.5／39.3 秒（上限 300），期間的讀取都是 `200`。這三次的結束碼是 1，只因為腳本原本另外要求兩邊同時在讀檔，三次都沒有重疊
  - 主 session 2026-12-23 裁定把那一項檢查縮小成「兩個請求同時在後端處理」（`8465820c`）：這一種情況量的是兩個請求同時進行，同一刻讀檔不是要求，而且兩個匯入那一種已經證明；其他上限都沒有改。之後兩層各再跑一次，結束碼都是 0（負載最高 7.5／9.0）：換檔 `200`、建立 `201`，寫入鎖最長 21.5／28.3 秒，整個請求最長 45.1／52.1 秒，期間的讀取都是 `200`
- [x] 12.3 `docs/development/workflow/local-development.mdx` 與 `CHANGELOG.md`：三個 BREAKING 端點、前後端一起部署的順序、入口要放寬的路徑、每換一次檔多一份資料、舊草稿怎麼補、已存在的範例任務要先移除才會重建。驗證：`pnpm check:specs`、`pnpm format:check`；照文件在正式層的編排由 #1199 的映像升級並回滾一次，貼出輸出 [@technical-writer]
  - 證據：`pnpm check:specs` 與 `prettier --check` 通過。正式層的編排由 #1199 的映像（`270ba3be8`）升級再換回映像：revision 前後都是 `a7c3e5190b42`；升級後不帶資料集的建立是 `400 incomplete_dataset`，升級前那一次重送是 `200` 與原本的任務；舊草稿補上 20 筆、另一個任務追加成 40 筆；換回舊映像後兩個任務都讀得到、筆數相同，也能再建立。發布的條件只差成員，沒有實際按發布。`main` 之後另有 migration，所以文件要求兩個映像的 `alembic heads` 相同才能只換映像

## 13. 畫面對照

- [x] 13.1 校正 `style-map.json` 的 `data-testid`，對照基本資料的編輯。驗證：`node scripts/compare-prototype-impl.mjs openspec/changes/dataset-classify/style-map.json` 結束碼不是 2，輸出的差異都登記在 ui 的兩張例外表；沒有登記的先修 [@frontend-developer]
  - 證據：`compare-prototype-impl.mjs` 結束碼 0：9 個元素、0 處未登記差異、17 個已登記例外；先前量到欄位預覽表沒有外框，已修（`0ea5e0dbb`）
- [x] 13.2 以瀏覽器逐列核對 ui §版面與控制項對照：第二步對[核可圖](https://claude.ai/artifact/MuKDcBvXmhYNnUxbt4xmVc)，任務詳情與發布對[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)，寬度 1440、768、390，再加深色。新增 `e2e/task-management/task-dataset-look.spec.ts` 量得到的預期（位置、token、不左右捲）。驗證：該檔通過；每一列寫出相符、已核可例外或待維護者確認 [@frontend-developer]
  - 進度：每一列的結果在 `ui-design.md` §逐列核對結果；核對時修了分類表、審查表單、千分位與兩種說明的樣子（`279c39915`）、檔名（`31d6560df`）；改過的 `task-dataset-look.spec.ts` 在 [CI 51336645215](https://github.com/label-suite/label-suite/actions/runs/51336645215)（`764b0b0fe`）通過

## 14. 整體檢查

- [x] 14.1 併入最新的 `origin/main`，依 §別張單也會改的檔案 合起來，再依序執行並回報摘要：`uv run alembic heads` 只有一個而且本單沒有新的 revision；後端兩輪全部；「後端檢查」；「重新產生契約」零差異；`pnpm check:specs`、`pnpm check:er`、`pnpm test:scripts`、`pnpm format:check`；`pnpm check:scenarios --page 03-02,03-03,05-03` 沒有重複的編號，66 條都有測試；`pnpm exec openspec validate dataset-classify --strict` [@backend-developer]
  - 證據：[CI 51336645215](https://github.com/label-suite/label-suite/actions/runs/51336645215)（`764b0b0fe`）的後端兩輪、`api-contract`、`specs`、`scripts-tests`、`format` 都是 `success`；歸檔前在本機併入最新的 `origin/main`，只有一個 head、本單沒有新的 revision，`check:er`、`check:scenarios` 與 `openspec validate --strict` 通過
- [x] 14.2 「前端檢查」、`pnpm --filter e2e test:static`、`pnpm --filter e2e exec playwright test task-management public-entry app-shell`；`git grep -nE "第二步|第三步|第四步" -- frontend/src/lib/i18n` 只剩「第三步的設定沒有通過檢查」；`git grep -n "console\.log" -- frontend/src/features/task-management` 沒有輸出；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/` [@frontend-developer]
  - [CI 51336645215](https://github.com/label-suite/label-suite/actions/runs/51336645215)（`764b0b0fe`）的 `frontend` 與 E2E 各段是 `success`，三個 `git` 檢查也相符；之後的兩處畫面修正已重驗，最後一版的 CI 由主 session 在合併前確認，連結在 PR 1344

## 編號對照

主責測試在哪個 task；「加」是另一層的補充，不標編號。

| 規格頁 | 編號                                               | 主責          | 加                |
| :----- | :------------------------------------------------- | :------------ | :---------------- |
| 03-02  | S01、S05、S230；S231                               | 11.1          | 6.2；5.2          |
| 03-02  | S235 到 S238、S243、S244、S247 到 S250、S256、S260 | 5.2           | 11.1              |
| 03-02  | S234、S239、S240、S241、S246、S257、S258、S269     | 5.4           | 5.3、11.1         |
| 03-02  | S242、S259、S261、S270                             | 5.5           | —                 |
| 03-02  | S232、S233、S245、S252                             | 6.2           | —                 |
| 03-02  | S251、S262；S255                                   | 11.2；11.3    | 6.1               |
| 03-02  | S253；S254（部分）                                 | 10.1；12.1    | 11.5              |
| 03-02  | S263；S266；S268                                   | 6.3；7.2；7.3 | S268 的平台：10.1 |
| 03-03  | S92、S382、S383、S384                              | 8.5           | 平台：4.4、4.5    |
| 03-03  | S93                                                | 8.1           | —                 |
| 03-03  | S368                                               | 11.4          | 4.4、8.4          |
| 03-03  | S95、S367                                          | 8.4           | 4.4、11.4         |
| 03-03  | S96、S99、S340、S369、S380、S381                   | 8.3           | 11.4              |
| 03-03  | S114、S115                                         | 9.1           | 3.3               |
| 03-03  | S154；S365                                         | 4.4；4.3      | 11.4              |
| 05-03  | S67；S69、S70、S71                                 | 4.4；4.5      | 11.4              |
| 05-03  | S68；S23、S57、S58（瀏覽器那一半）                 | 11.5          | 3.4               |
| 05-03  | S77                                                | 4.9           | —                 |

05-03-S23、S57、S58 的編號已標在 #1199 的測試；本單的測試標題寫「瀏覽器」並在 `scenario-ledger.json` 結清，不重複標編號。上表同一列兩半的，編號也只標在主責。

## Workflow follow-up

- `acceptance-verifier` 寫 `acceptance.md`，03-02-S254 記「部分驗證」，交給 #1338、#1279、#778、#1228、#1258；#778 的移交另含「換檔後預標記和標記設定對不上時怎麼顯示」（clarification Q4）。
- `ops` 歸檔時回寫 `docs/specs/03-task-management/index.mdx` 與 `docs/specs/05-dataset/index.mdx` 的實作進度、結清 `scenario-ledger.json`，並替「待維護者確認」的 W2 到 W4、W6、W9 到 W12、W14、W16、W17 開確認單。
- `acceptance.md` 的未決事項要列：平台以自己數的總筆數拒絕抽樣筆數（`samplingValue` 的 `out_of_range`）時，回應沒有那個筆數，畫面仍寫這一頁算的總筆數；要改得先改契約（主 session 2026-12-23：本單照現況）。
