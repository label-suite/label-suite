# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，裁定看 [clarification.md](./clarification.md)。

## 順序與誰能先開始

| 段                | 群組        | 什麼時候開始                                                |
| :---------------- | :---------- | :---------------------------------------------------------- |
| 一 資料表與儲存   | 2、3        | **現在**，1.1 之後；2 和 3 可以平行                         |
| 二 讀檔與寫入     | 4、5.1、5.2 | **現在**；4 和 2、3 可以平行，5.1、5.2 等 2、3、4           |
| 二 定版與草稿     | 5.3 到 5.6  | 等 #1146 的 6.1 提交並併入（它先在稽核登錄加一筆）          |
| 三 建立任務時綁定 | 6           | 等 #1146 的 4.2 提交並併入，5 之後；6.10 併入後重新產生契約 |
| 四 換上真實來源   | 7 到 10     | **等 #1146 合併**（或它的後端與 E2E 都做完，併入它的分支）  |

和 #1146 都會改的檔案。左欄的群組動手前，先併入右欄的提交；只有三份常駐文件（2.3、5.6、6.10、8.5 那一列）例外，不必等，併入時再合起來：

| 本單                | 檔案                                                                                                                                                                                            | #1146                    |
| :------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------- |
| 2.4                 | `TK/task_create_rules.py`（它只加一個匯出）                                                                                                                                                     | 群組 3，已提交，1.1 併入 |
| 3.1、3.3            | `TK/models/tasks.py`、`data-table-dictionary.mdx`、`database-schema.er.json`                                                                                                                    | 群組 2，已提交           |
| 5.3                 | `backend/app/core/audit_registry.py`、`tests/unit/test_audit_registry.py`                                                                                                                       | 6.1                      |
| 6.1                 | `backend/app/core/config.py`、`backend/app/main.py`；清環境變數的名單：`tests/unit/test_config.py`、`test_worker_assembly.py`、`test_run_daily_jobs.py`、`tests/integration/uvicorn_process.py` | 4.1、4.2                 |
| 6.2 到 6.8          | `TK/service/problems.py`，以及 `TK/` 的 `service/`、`schemas/`、`router/`、`repository/` 各自的 `__init__.py`（兩邊都加匯出）                                                                   | 群組 3（已提交）、5、6   |
| 6.10、8.5           | `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/`、`task-detail-fixtures.test-helper.ts`、`settings/settings-fixtures.test-helper.ts`        | 3.4（已提交）、5.4、6.8  |
| 2.3、5.6、6.10、8.5 | `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`                                                                                                                          | 6.8                      |
| 7.2、8.1            | `docker-compose.yml`、`.env.example`、`.github/workflows/ci.yml`、`scripts/tests/ci-workflow.test.mjs`                                                                                          | 4.3                      |
| 7.4                 | `docs/development/workflow/local-development.mdx`                                                                                                                                               | 4.4                      |
| 8.1 到 8.4          | `TK/service/dataset_sources.py`、`publication.py`、`detail.py`、`settings.py` 與它們的 schema；發布、概覽與遷移的測試；`tests/support/dataset_source.py`                                        | 4.2、群組 5、6           |
| 9                   | `e2e/playwright.config.ts`、`e2e/static/e2e-static-checks.test.mjs`、`e2e/shared/` 的 `task_db.py`、`tasks.ts`、`trial-rounds.ts`、`e2e/task-management/task-detail.spec.ts`                    | 群組 9、10               |

契約與 client 一律重新產生，不手動合併；`backend-modules.mdx` 以拿掉替身之後的說法為準。

共同約定：

- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task
- **編號**：寫在測試標題的開頭（`[05-03-S<n>]`），一個編號只標在一則主責測試；下文列出編號的 task 就是它的主責
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 測試資料一律編造、帶記號（D6）；不放進任何真實或像真的內容
- 前端只改產生的 client 與測試檔，不改畫面
- 路徑省略：`DS/` 是 `backend/app/modules/dataset/`，`TK/` 是 `backend/app/modules/task/`，`tests/` 是 `backend/tests/`
- 每個群組完成、「後端檢查」通過就提交

## 1. 併入 #1146 的分支

- [x] 1.1 併入 `feat/trial-rounds`，拿到遷移 `e2c94b7d10a6`；解掉字典、ER 的衝突。驗證：`cd backend && uv run alembic heads` 只有 `e2c94b7d10a6`；`pnpm check:er && pnpm check:specs`；`uv run pytest tests/integration/test_task_current_cycle_migration.py` 兩輪通過 [@backend-developer]

## 2. 第一段：共用的儲存與連線（可平行）

- [x] 2.1 新增 `backend/app/core/stored_secret.py`，`auth_secret.py` 改成呼叫它，行為與訊息不變。先寫失敗的 `tests/unit/test_stored_secret.py`：有值就用、太短拒絕、Lite 層產生並以 `0600` 存下、第二次重用、兩個行程同時產生只有一把、訊息沒有值。驗證：該檔與未改動的 `tests/unit/test_auth_secret.py`、`tests/integration/test_auth_secret_startup.py` 通過（sd §給使用者的介面說明） [@backend-developer]
- [x] 2.2 `backend/app/core/upload_listing.py` 加 `list_stale_batches`、`upload_storage.py` 加 `delete_batch`。先寫失敗的 `tests/unit/test_upload_stale_batches.py`：spec upload-storage 的四個 Scenario，加上目錄項預算用完時從走過的位置接續。驗證：該檔、`test_upload_listing.py`、`test_upload_storage.py` 通過 [@backend-developer]
- [x] 2.3 `backend/app/core/db.py` 與 `worker_db.py` 的等鎖時間改成同一個常數（30 秒，2.6 再改成 60 秒）。先改 `tests/integration/test_worker_db.py`、`tests/unit/test_db.py`：spec worker-database 的三個 Scenario；測試以參數給短的值，不真的等 30 秒。校正 `backend-modules.mdx` §每日工作與登入那幾處寫的 5 秒。驗證：以上檔案兩輪通過 [@backend-developer]

- [x] 2.4 修既有的錯（clarification P9）：`TK/task_create_rules.py` 的 `check_columns` 把對話串的四個子欄位當成第一層欄位，畫面送的對話串任務建立不起來，設定分頁用同一個函式也存不了。改成只查 `column`。先讓測試重現：`tests/unit/task/test_task_create_rules.py`（改掉寫著舊規則的 `test_thread_fields_must_be_columns` 與第 372 行附近那一則）、`test_task_settings_rules.py`（第 123 行附近），`tests/integration/task/test_task_create.py` 與 `test_task_basic_info_update.py` 加 spec task-creation「對話串指到沒有的欄位」與 task-settings「儲存基本資料時對話串只查欄位本身」兩個 Scenario，用畫面真的會送的內容（用途裡只有 `turns`）。驗證：以上兩輪通過 [@backend-developer]
- [x] 2.5 新增 `e2e/task-management/task-new-dialogue.spec.ts`：spec「對話串任務建立得起來」，從畫面上傳 `datasetUpload("dialogue")`、走完步驟、建立成功，再以設定的讀取確認對應；接著在基本資料只改名稱並儲存成功。先在 2.4 之前的程式上跑一次，確認是因為 `not_a_column` 失敗。驗證：該檔連跑 3 次通過；`pnpm --filter e2e test:static`（等 2.4） [@frontend-developer]
  - 證據：2.4 之前（`b7ed45c6^`，暫時的獨立 worktree，已移除）跑一次失敗，建立請求回 `400 TASK_CREATE_INVALID`，`errors` 為 `payload.threadFields.text/speaker/turnId` 的 `not_a_column`；現在的程式連跑 3 次通過；`pnpm --filter e2e test:static` 62 通過、e2e `tsc` 無錯誤。
- [x] 2.6 Lite 層資料庫檔改用 WAL（clarification Q18）：`backend/app/core/db.py` 與 `worker_db.py` 的連線開啟時寫入 `journal_mode=wal` 與 `journal_size_limit`，等鎖時間常數由 30 秒改成 60 秒；既有資料庫升級後自動變成 WAL（遷移或第一條連線開一次，寫進檔案）。先改 `tests/integration/test_worker_db.py`、`tests/unit/test_db.py` 並新增 `tests/integration/test_sqlite_wal.py`：spec worker-database 的 Scenario「SQLite 連線使用 WAL、啟用外鍵並設有界的等鎖時間」「舊模式的既有資料庫升級後自動變成 WAL」「大的寫入交易進行中，另一條連線的讀取立即回應」（先在 `delete` 模式確認失敗）「匯入後 WAL 檔縮回」；測試以參數給短的等鎖值。校正 `backend-modules.mdx` 寫 30 秒與日誌模式的地方，以及部署文件的備份步驟（先停服務、打包整個 volume）。驗證：以上檔案兩輪通過 [@backend-developer]
  - 證據：提交 `7e3f0931e`、`f3da6a558`、`7389413ca`、`87c2c4039`；`test_sqlite_wal.py`、`test_bulk_write.py`；SQLite 全套 7,461 通過，PostgreSQL 1,152 通過。

## 3. 第一段：資料表

- [x] 3.1 新增 `DS/__init__.py` 與 `DS/models/`（`datasets.py`、`versions.py`、`import_batches.py`、`items.py`、`private_items.py`，最後一個不從套件轉出），欄位與約束照字典，含版本的 `digest_salt` 與批次的 `source_digest_salt`。`TK/models/tasks.py` 加 `dataset_version_id`。先寫失敗的 `tests/integration/dataset/test_dataset_schema.py`：spec database-migration「升到最新後有五張資料集表且沒有資料」「資料集的表擋下不合法的值」、`[05-03-S02]`、`[05-03-S03]`、`[05-03-S64]`、「版本號要遞增」。驗證：和 3.2 一起兩輪通過；`tests/unit/test_db_comments.py`、`test_check_constraints_match_migrations.py` 通過 [@dba]
- [x] 3.2 新增一個 revision，接在 `e2c94b7d10a6` 之後：五張表、兩種資料庫各一套觸發器、`task` 的綁定欄與唯一索引；有資料集時停止降級。**不含**兩個外鍵與替身的清理，那是 8.2（D1）。先寫失敗的 `tests/integration/test_dataset_migration.py`：「沒有資料集時可以還原與再升級」「有資料集時停止降級」；`tests/integration/dataset/test_sealed_immutable.py`：`[05-03-S37]`（sd §資料庫的觸發器 那張表的每一格，兩種資料庫；PostgreSQL 另以兩條連線驗證寫入和定版同時發生時被擋）、`[05-03-S39]`、同一個項目的第二筆受保護紀錄被拒絕。`tests/integration/conftest.py` 的清理照使用者表的做法停用再復原觸發器（D5）。驗證：以上與 `tests/integration/test_migrations.py` 兩輪通過 [@dba]
- [x] 3.3 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：五張表與綁定欄標已落地與 revision，兩個外鍵留到 8.2；總數仍是 418 欄。驗證：`pnpm check:er && pnpm check:specs` [@dba]

## 4. 第二段：讀檔、分類與摘要（可平行，不碰資料庫）

- [x] 4.1 新增共用的案例檔 `tests/contracts/dataset_reading_cases.json`，內容照 sd §證明兩邊相同，包含前端既有的 16 個樣本；零筆的案例標 `browser: "refused"`，前端確認自己擋下、平台收成空批次。後端的 `DS/record_reader.py`、`DS/reading_rules.py` 與 `tests/unit/dataset/test_reading_cases.py` 讀它；前端的 `frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts` 改成由它產生樣本（匯出的名稱、型別與 `caseNames` 的字面清單不變，因為 `e2e/static/task-new-datasets.test.mjs` 會比對），並新增 `reading-cases.test.ts` 逐一跑案例（D10）。先讓兩邊的新測試失敗，再實作。涵蓋 spec dataset-ingestion「平台和瀏覽器讀出同樣的結果」三個 Scenario、`[05-03-S66]`、「一行一筆的某一行壞掉」。驗證：`uv run pytest tests/unit/dataset/test_reading_cases.py`、`pnpm --filter frontend exec vitest run src/features/task-management/task-new/dataset`、`pnpm --filter e2e test:static`、`pnpm --filter frontend typecheck` 都通過；用到舊樣本的前端測試沒有改 [@backend-developer]
- [x] 4.2 讀檔的上限與記憶體：先寫失敗的 `tests/unit/dataset/test_record_reader_limits.py`：單筆 1 MB 與加 1 位元組、1,000 與 1,001 欄、欄名 1,000 與 1,001 字、100 與 101 層、共用的筆數上限只數物件、到了就停止讀；50 MB 的檔案比 5 MB 的記憶體高點至多多 10 MB（D9）；丟出的例外與它的來源都不帶原文。驗證：該檔通過 [@backend-developer]
- [x] 4.3 新增 `DS/classification.py`。先寫失敗的 `tests/unit/dataset/test_classification.py`：「分類不完整或互相矛盾」「有用途的欄位標成受保護」「審查不完整或矛盾」的每一種、`[05-03-S11]`、`[05-03-S12]`、`[05-03-S21]`、`[05-03-S26]`、`[05-03-S49]`；問題只有序號與代碼，`repr` 沒有欄名與值。模組不 import 任務的任何東西。驗證：該檔通過 [@backend-developer]
- [x] 4.4 新增 `DS/digests.py` 與 `DS/row_spool.py`。先寫失敗的 `tests/unit/dataset/test_digests.py`：`[05-03-S16]`、`[05-03-S63]`、不同的密鑰與不同的隨機值（版本、批次各一個）各得到不同的結果、同一組輸入得到同一個結果、不同用途的輸入不能互換；`test_row_spool.py`：寫入後原樣讀回（含 `U+0000`、單獨的代理字元、`1.10`、`1E5`）、檔案沒有名字、途中丟例外也關閉。驗證：以上通過（sd §記憶體與暫存、§摘要的密鑰） [@backend-developer]

## 5. 第二段：匯入、定版與草稿

- [x] 5.1 `backend/pyproject.toml` 加兩條匯入契約與 `task_create` 的那一條放行（另外兩條放行隨 6.8、8.1 用到時加）。先改 `tests/unit/test_contract_exemptions.py`、`test_module_independence_exemption.py`、`test_layer_boundaries.py` 並加違規樣本：spec backend-code-boundaries「受保護的資料集內容只有一個讀取處」兩個 Scenario、「任務只能經資料集的公開介面使用它」、「契約名稱集合」。驗證：以上與 `uv run lint-imports` 通過 [@backend-developer]
- [x] 5.2 新增 `DS/repository/imports.py`、`private_items.py` 與 `DS/service/importing.py`。先寫失敗的 `tests/integration/dataset/test_importing.py`：`[05-03-S01]`、`[05-03-S04]`、`[05-03-S14]`、`[05-03-S15]`、`[05-03-S17]`、`[05-03-S19]`、`[05-03-S50]`、`[05-03-S59]`、「來源以外的答案沒有被存下來」「檔案本身讀不了」「問題很多時只列前幾筆」「輸入或背景有缺值」「合計少於兩筆」「新的輸出類型不改匯入」；寫入的敘述數隨批數、不隨筆數（D9）。同時新增 `tests/factories/datasets.py`，經真的匯入準備資料（D6）。驗證：兩輪通過（sd §一個交易 第 5、6、8 步） [@backend-developer]
- [x] 5.3 新增 `DS/repository/versions.py`、`DS/service/sealing.py`；`backend/app/core/audit_registry.py` 登錄 `dataset_version.sealed`。先寫失敗的 `tests/integration/dataset/test_sealing.py`：`[05-03-S08]`、`[05-03-S09]`、`[05-03-S10]`、「快照不完整不得定版」、`[05-03-S32]`、`[05-03-S33]`、`[05-03-S34]`（以 SQL 監聽與打不開的來源檔）、`[05-03-S35]`、`[05-03-S36]`（兩條連線真的同時送，連跑 10 次）、`[05-03-S47]`、「相同內容的兩個版本摘要不同」「特殊字元與數字原樣保留」；並改 `tests/unit/test_audit_registry.py`。驗證：兩輪通過（sd §定版） [@backend-developer]
- [x] 5.4 新增 `DS/service/drafts.py`。先寫失敗的 `tests/integration/dataset/test_drafts.py`：`[05-03-S05]`、`[05-03-S06]`、`[05-03-S07]`、`[05-03-S18]`、`[05-03-S28]` 到 `[05-03-S31]`、`[05-03-S38]`、`[05-03-S40]`、`[05-03-S42]`、`[05-03-S43]`、`[05-03-S45]`、`[05-03-S46]`、「丟棄途中失敗」；每個動作都先鎖住版本：「改分類和定版同時發生」「加檔案和定版同時發生」「丟棄和定版同時發生」在 PostgreSQL 以兩條連線真的同時送，連跑 10 次，SQLite 驗依序；「同一個版本裡也試不出答案」（保留的批次連摘要與隨機值一起複製，不重讀檔案）；複製與改分類期間沒有查詢取回受保護的欄位（D4）。`[05-03-S44]` 要有外鍵才驗得到，在 8.2。驗證：兩輪通過 [@backend-developer]
- [x] 5.5 新增 `DS/service/scoring_access.py`。先寫失敗的 `tests/integration/dataset/test_scoring_access.py`：`[05-03-S24]`、`[05-03-S25]`、「正式程式沒有任何計分授權」；請求的 session、代理與子類別都被拒；回傳的型別印不出內容、也不能序列化。驗證：兩輪通過（sd §兩個只在背景工作能用的讀取） [@backend-developer]
- [x] 5.6 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` §dataset 與 §`core/` 各模組。驗證：`pnpm check:specs`；`cd backend && uv run pytest tests/unit/dataset tests/integration/dataset` 兩輪與「後端檢查」通過 [@backend-developer]

## 6. 第三段：建立任務時匯入並綁定

- [x] 6.1 `backend/app/core/config.py` 的 `Settings` 加 `dataset_digest_key`，`app/main.py` 啟動時用 2.1 取值；超過行數上限時濃縮既有說明。先寫失敗的 `tests/unit/test_dataset_digest_key.py` 與 `tests/integration/test_dataset_digest_key_startup.py`：spec runtime-config「`DATASET_DIGEST_KEY` 的來源依資料庫層而定」四個 Scenario；改 `test_worker_settings.py`：worker 不需要它。清環境變數的測試名單加上它。正式層改成必填之後，自己組設定或環境的測試都要給一個每次產生的值，否則 PostgreSQL 那一輪起不來：`tests/conftest.py` 的 `make_test_settings`、`tests/integration/test_access_log.py`、`tests/integration/health/test_health.py`、`tests/unit/test_main.py`，以及以 `grep -rlE "AUTH_SECRET\|auth_secret=" backend/tests` 找到、會在正式層啟動的其他測試。驗證：以上與 `cd backend && uv run pytest -m 'not redis and not lint'` 兩輪全部通過 [@backend-developer]
- [x] 6.2 `TK/creation_form.py`、`TK/schemas/task_create.py`、`TK/creation_options.py` 與它的 schema 照 api-contract 加段、欄位與六個上限。先寫失敗的 `tests/integration/task/test_task_create_dataset_form.py`：「來源檔的檔名或段數不合法」「只帶一半」「沒有權限時不收檔案」；改 `test_task_create_request_size.py`（總量 1,002 MB，以調低的常數測）、`test_task_creation_options.py`（中、英文各一）。表單的 `repr` 沒有檔名與內容。驗證：兩輪通過 [@backend-developer]
- [x] 6.3 寫入與綁定：`TK/service/task_create.py` 與新的 `TK/service/task_create_rows.py` 照 sd §一個交易 的第 6 到 10 步，把匯入、定版與綁定接進同一個交易。先寫失敗的 `tests/integration/task/test_task_create_dataset.py`：`[05-03-S51]`、`[05-03-S53]`、「帶資料集建立時回應只有總筆數」成功的那一半、「舊表單照常建立」。既有的 `test_task_create.py` 除了多一個回應欄位不改斷言。驗證：兩輪通過 [@backend-developer]
- [x] 6.4 檢查與錯誤：`TK/task_create_rules.py`、`TK/service/task_create_payload.py` 與 `problems.py` 照 sd §一個交易 的第 4、5 步，把匯入的問題對到 api-contract 的位置與代碼；用途、清單標題與對話串照 sd §用途、清單標題與對話串對到檔案 核對。先寫失敗的 `tests/integration/task/test_task_create_dataset_errors.py`：`[05-03-S65]`、`[03-02-S265]`、`[03-02-S267]`、spec「有用途的欄位標成受保護」「有用途的欄位不在檔案裡」「零筆的檔案不檢查有用途的欄位」、「帶資料集建立時回應只有總筆數」被拒絕的那一半；每一次都確認沒有留下資料。`test_task_create_validation.py` 不改也通過。驗證：兩輪通過 [@backend-developer]
- [x] 6.5 上限的邊界：`tests/integration/task/test_task_create_dataset_limits.py`，`[03-02-S264]` 的六種。用很短的紀錄做出 200,000 筆（另夾一筆不是物件的）與 200,001 筆，合計大小以調低的常數測。驗證：兩輪通過，每一則不超過 60 秒 [@backend-developer]
- [x] 6.6 重送：先寫失敗的 `tests/integration/task/test_task_create_dataset_replay.py`：「帶資料集的重送」「升級前後的重送認得出來」（以升級前算出的固定摘要比對）、兩個相同的請求同時送達只有一個資料集。驗證：兩輪通過，連跑 10 次沒有偶發失敗；`test_task_create_replay.py` 不改也通過（sd §重送） [@backend-developer]
- [x] 6.7 故障注入：`tests/integration/task/test_task_create_dataset_rollback.py`，`[05-03-S52]`、「不知道有沒有成立時用同一個識別再送」。先數一次成功建立有幾個寫入點，再讓每一個與 commit 各失敗一次；每一次都看任務五張表、資料集五張表、稽核、三個命名空間與暫存目錄都是空的。驗證：兩輪通過 [@backend-developer]
- [x] 6.8 新增 `DS/service/lineage.py`、`TK/service/dataset_lineage.py`、`TK/router/dataset_lineage.py`、`TK/schemas/dataset_lineage.py`，`pyproject.toml` 加對應的放行。先寫失敗的 `tests/integration/task/test_task_dataset_lineage.py`：`[05-03-S58]`、spec dataset-lineage 其餘六個 Scenario、dataset-protected-content「經由平台也試不出答案」。驗證：兩輪通過 [@backend-developer]
- [x] 6.9 新增 `DS/service/orphan_files.py`、`DS/tasks.py`，在 `backend/app/worker.py` 登記每日工作。先寫失敗的 `tests/integration/dataset/test_orphan_files.py`：spec「沒有人用的檔案每天清掉」三個 Scenario、一次的上限到了隔天接著做；改 `tests/unit/test_scheduler_jobs.py`。驗證：兩輪通過（sd §沒人用的檔案） [@backend-developer]
- [x] 6.10 「重新產生契約」；新的必填欄位讓型別檢查失敗的前端測試資料，只在測試輔助檔補上。依實作校正 `error-codes.mdx`、`endpoint-authorization.mdx`、`backend-modules.mdx`。驗證：`tests/integration/test_exported_document.py`、`pnpm check:specs`、「後端檢查」、「前端檢查」通過；`git diff --name-only` 在 `frontend/src/` 只有 `api/generated/` 與測試檔 [@backend-developer]

## 7. 第四段：部署設定（等 #1146 合併）

- [x] 7.1 併入 #1146 封存後的 `origin/feat/trial-rounds`（`2a7a0022`，含當時的 `origin/main`），契約與 client 重新產生。驗證：`uv run alembic heads` 只有一個；#1146 的測試與本單到群組 6 的測試兩輪通過 [@backend-developer]
- [x] 7.2 `docker-compose.yml`、`docker-compose.prod.yml`、`.env.example`、`frontend/nginx.conf`：密鑰只給 `backend`、正式層必填、`db` 的兩個紀錄設定、建立任務的路徑 1010m。`.github/workflows/ci.yml` 的編排驗證補比對，並給正式層一個當次產生的密鑰。先在 `scripts/tests/ci-workflow.test.mjs` 寫失敗的判斷：spec ci-quality-gates 兩個 Scenario、container-runtime「範例檔說明摘要密鑰」「其他路徑的上限沒有放寬」、runtime-config「只有後端拿到摘要密鑰」。驗證：`node --test scripts/tests/ci-workflow.test.mjs`；以 `docker compose -f docker-compose.prod.yml config` 對缺值、空值與有值各跑一次並回報輸出。**證據**：測試先 8 則紅燈，改完 `ci-workflow.test.mjs` 191 則通過；正式層 `config --quiet` 沒設與空值都結束碼 1 並指名 `DATASET_DIGEST_KEY`，有值結束碼 0；兩份編排展開後只有 `backend` 有它；把 CI 起服務前的步驟套在改壞的編排上，加預設值、傳給 `worker`、拿掉任一個紀錄設定都失敗並指出那一項 [@backend-developer]
- [x] 7.3 新增 `scripts/check-dataset-db-log.sh`：在起好的正式層的 `backend` 容器裡，以程式用的驅動與**綁定參數**寫入兩列會失敗、帶記號的受保護紀錄；不用 `psql -c`，因為值寫在 SQL 裡時 `STATEMENT` 那一行一定會印出來。再確認 `docker compose logs db` 有錯誤而沒有記號，並查兩個設定的值；CI 的編排驗證呼叫它。先在 `scripts/tests/check-dataset-db-log.test.mjs` 以假的輸出寫失敗的測試（有記號、沒有錯誤列、設定不符各失敗一次）。涵蓋 dataset-protected-content「寫入失敗時資料庫紀錄沒有內容」與 container-runtime「資料庫以精簡的紀錄設定啟動」。驗證：該檔通過；本機起正式層跑一次結束碼 0，拿掉設定再跑一次結束碼 1。**證據**：測試先紅燈（該檔 12 則、CI 接線與路徑表各 1 則），改完全部通過，macOS 內建的 bash 3.2 也通過；本機另開專案名、網段與埠起正式層，結束碼 0，資料庫沒有留下任何列；拿掉兩個設定重起 `db` 後結束碼 1，兩個記號與兩個設定各報一行 [@backend-developer]
- [x] 7.4 `docs/development/workflow/local-development.mdx`：環境變數表加 `DATASET_DIGEST_KEY`、拿掉替身那一列；新增「備份與升級」一節，寫 design §Migration Plan 的五步、只有還原備份一種的回滾、密鑰遺失的後果、兩個 volume 各放什麼。`CHANGELOG.md` 寫升級前必做的事、替身的回合會清掉、#1200 之前從畫面建立的任務不能發布。驗證：`pnpm check:specs`；照文件的指令實際做一次正式層：以升級前的映像起服務並備份、升級、建立一個帶資料集的任務、還原備份、用舊映像啟動並通過健康檢查；另備份與還原一次升級後的正式層，同一個識別的重送仍回原本的任務。把指令與輸出貼進 PR [@technical-writer]
- [x] 7.5 修頁面讀檔的錯：名稱是 `constructor`、`toString` 之類的欄位，某一筆沒有它時 `record[column]` 讀到物件內建的東西，被算成有值。先在共用的案例檔 `tests/contracts/dataset_reading_cases.json` 加一則 `columnNamedLikeABuiltIn`（`[{"constructor":1},{"a":1}]`，兩欄各缺 1 筆；平台端已經算對），看到前端失敗，再讓 `frontend/src/features/task-management/task-new/dataset/field-profile.ts` 只認紀錄自己的鍵。這是本單唯一改到的前端程式，10.3 的檔案檢查放行它。驗證：`reading-cases.test.ts` 與後端 `test_reading_cases.py` 通過 [@frontend-developer]
  - 證據：加 `columnNamedLikeABuiltIn` 後前端 `reading-cases.test.ts` 失敗（`constructor` 缺 0，應為 1）、後端 `test_reading_cases.py` 242 通過；`field-profile.ts` 改用 `Object.hasOwn` 後 `dataset/` 全部通過，lint、typecheck、build 通過。同資料夾的 `record-views.ts`、`prefill-scan.ts` 讀欄位已用 `Object.hasOwn`；`record-views.ts` 對話串子欄位的 `turn[key]`（`turnShape` 旗標）有同型問題但不影響筆數，依 10.3 只放行 `field-profile.ts`，未改。

## 8. 第四段：換上真實來源

- [x] 8.1 `TK/service/dataset_sources.py` 換成讀任務綁定的版本（`DS/service/source.py`），刪掉兩個舊的來源、替身的設定、啟動時的警告與 `test_dataset_stand_in_setting.py`；`docker-compose.yml`、`.env.example`、CI 的比對與清環境變數的名單一起拿掉；`pyproject.toml` 加最後一條放行。#1146 用替身的發布與概覽測試改用 5.2 的工廠。先寫失敗的 `tests/integration/task/test_bound_dataset_source.py`：`[05-03-S41]`、「沒有來源時不能發布」「回合指向真實的版本與項目」（外鍵那一半在 8.2）。驗證：#1146 的 `tests/integration/task/test_task_publication*.py`、`test_task_overview*.py` 兩輪通過；`git grep -n "DATASET_SOURCE_STAND_IN\|StandInDatasetSource\|is_stand_in_version" -- ':!openspec' ':!CHANGELOG.md'` 只剩 CI 用來確認它不存在的那一處 [@backend-developer]
- [x] 8.2 在 3.2 的同一個 revision 加上兩個外鍵與替身回合的清理；`TK/models/run_cycles.py`、`run_items.py` 跟著改（D1、D2）。先寫失敗的測試：`tests/integration/test_dataset_migration.py` 加 spec「升級時清掉替身產生的回合」三個 Scenario；`test_annotation_work_schema.py` 加兩個外鍵；直接插入回合的 `tests/support/annotation_work.py`、`tests/integration/annotation_work_rows.py` 先用工廠建一個版本；`test_annotation_work_migration.py`、`test_trial_iaa_result_migration.py`、`test_task_current_cycle_migration.py` 的終點釘在 spec database-migration 寫的那一版；`test_drafts.py` 補 `[05-03-S44]`。校正字典與 ER。驗證：以上兩輪通過、`pnpm check:er`；提交訊息寫明本機升級過的資料庫要重建 [@dba]
- [x] 8.3 新增 `DS/service/answer_gaps.py`，`TK/service/publication.py` 只在缺答案時加位置與總數。先寫失敗的 `tests/integration/task/test_task_publication_answer_gaps.py`：`[05-03-S20]`、`[05-03-S60]`、`[05-03-S61]`、`[05-03-S62]`、「審核員與標記員拿不到位置」「資料集還沒準備好」；成功的發布與概覽都沒有查詢取到缺答案的筆數與行序。驗證：兩輪通過 [@backend-developer]
- [x] 8.4 `TK/service/detail.py`、`settings.py` 與它們的 schema 加 `totalItemCount`。先改 `test_task_detail.py`、`test_task_settings_sections_read.py`：spec task-detail「沒有資料集時總筆數是空值」、task-settings 新增的兩個 Scenario、五個儲存端點的回應。`tests/integration/task/test_task_publication_isolation.py` 的 `[03-03-S274]`、`[03-03-S275]` 改用真的受保護紀錄。驗證：兩輪通過 [@backend-developer]
- [x] 8.5 「重新產生契約」並補前端測試資料；依實作校正 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。驗證：同 6.10；`cd backend && uv run pytest -m 'not redis and not lint'` 兩輪通過 [@backend-developer]

## 9. 第四段：E2E 與範例工具

- [x] 9.1 `e2e/shared/task_db.py` 加 `add-dataset`（經真的匯入），拿掉 `add` 的 `--record-count`；`set-pool` 改成把剩下的項目補進最新一輪的清單（D7）；`e2e/shared/tasks.ts` 與 `trial-rounds.ts` 跟著改，`e2e/playwright.config.ts` 拿掉替身。先在 `e2e/static/e2e-static-checks.test.mjs` 寫失敗的「設定檔沒有替身」。驗證：`pnpm --filter e2e test:static`；`pnpm --filter e2e exec playwright test task-management/trial-rounds` 全部通過 [@frontend-developer]
  - 證據：先寫失敗的「設定檔沒有替身」（2 條不通過），拿掉設定後 `pnpm --filter e2e test:static` 62 通過；`add-dataset` 用應用程式自己的匯入與定版，`set-pool --use-up` 把剩下的項目補進最新一輪的清單並把該輪的抽樣數加上去（池的已用數是各輪抽樣數的和）；`trial-rounds` 25 條全過（一條登入偶發逾時，單獨連跑 2 次通過）。8.2 的外鍵與清理未併入前跑的，最後一輪等那個提交。
- [x] 9.2 新增 `e2e/task-management/task-dataset-totals.spec.ts`：`[03-03-S18]`、`[03-03-S56]`、`[03-03-S68]`，資料以 API 送帶資料集的建立請求；`task-new-create.spec.ts` 加 spec「舊表單照常建立」的畫面那一半；`task-detail.spec.ts` 裡原本標這三個編號的測試拿掉編號或刪掉重複的斷言。驗證：以上連跑 3 次沒有偶發失敗；`pnpm check:scenarios --page 03-03` 沒有重複的編號 [@frontend-developer]
  - 證據：`task-dataset-totals.spec.ts` 連跑 3 次通過（9 次全過）；`task-new-create.spec.ts` 的「舊表單照常建立」通過；`task-detail.spec.ts` 三條改名、去掉三個編號；`pnpm check:scenarios --page 03-03` 沒有重複編號。`task-new-create-acceptance.spec.ts` 的回應鍵跟著契約多了 `datasetRecordCount`（舊表單為 `null`）。
- [x] 9.3 `scripts/sample-tasks/seed.mjs`、`transform.mjs` 改成送帶資料集、分類與審查的建立請求；`docs/product/example-data/` 的答案欄標成標準答案，檔案內容不改。先改 `scripts/tests/sample-tasks.test.mjs`：每個範例檔的分類完整、`gold_…` 與答案欄都是標準答案。驗證：該檔通過；對本機 Lite 層跑 `pnpm sample-tasks`，每個任務的概覽都有總筆數，並發布其中一個 [@backend-developer]

## 10. 第四段：洩漏掃描、量測與整體檢查

- [x] 10.1 新增 `tests/integration/test_dataset_leak_scan.py`（D8）。先寫會失敗的反例：暫時讓一個端點回一個記號，測試要抓到並指名。以帶記號的資料集走過建立成功、被拒絕、寫入失敗、發布成功、發布被擋與每日清理，再以專案負責人、兼任標記員的專案負責人、審核員、標記員、沒有任務角色的人與系統管理員，對 `backend/openapi.json` 的每一個操作各呼叫一次。查：每個回應的本文與標頭、應用程式的紀錄、稽核表、背景工作的訊息、暫存目錄；同時以 SQL 監聽確認沒有查詢取到受保護的欄位（sd §一般查詢為什麼碰不到 的例外除外）。PostgreSQL 的紀錄由 7.3 的腳本查。涵蓋 `[05-03-S13]`、`[05-03-S22]`、`[05-03-S23]`、`[05-03-S27]`、`[05-03-S48]`、`[05-03-S54]`、`[05-03-S55]`、`[05-03-S57]`、「新增的端點自動受檢」「清理的紀錄不含檔案資訊」。驗證：兩輪通過；拿掉任一個操作的呼叫方式時失敗並指名它 [@backend-developer]
- [x] 10.2 新增 `scripts/measure-dataset-import.mjs`：產生編造的檔案，從公開入口送出，回報每一段的時間與後端記憶體的高點，超過 D9 的上限就以非 0 結束。先在 `scripts/tests/measure-dataset-import.test.mjs` 以假的數字寫失敗的判斷。後端容器限 2 顆 CPU、1 GB，兩種編排各量：20 萬筆 370 MB、1,000 欄 400 MB、20 萬筆 50 MB、整份 400 MB 都不是物件的一個；20 萬筆另在停用觸發器的測試資料庫各寫一次，算出觸發器多花的時間；第一種期間每秒讀一次任務列表與健康檢查，都要是 `200`；Lite 層寫入時間上限 50 秒；再同時送三個建立請求。驗證：`node scripts/measure-dataset-import.mjs --compose docker-compose.yml` 與 `--compose docker-compose.prod.yml` 結束碼 0，把數字貼進 `acceptance.md`（涵蓋 spec dataset-ingestion「接近上限的匯入在請求裡做完」與 container-runtime「接近上限的建立請求通過入口」）。**證據**：判斷的測試先紅燈，30 則通過；數字在 `acceptance.md`「大檔案量測」，每一項都在上限內。各情形分開跑；三個同時送因磁碟不足只量每個 60 MB，記憶體 238 MB 與 227 MB 以裁定的 400 MB 判斷，沒有重跑 [@backend-developer]
- [x] 10.3 併入最新的 `origin/main` 後依序執行並回報摘要：`uv run alembic heads` 只有一個；兩種資料庫各從空的升到最新，查出 `task_run_cycle` 與 `task_run_item` 都有指向資料集的外鍵（用第一版 revision 升級過的資料庫會少，不能拿來驗）；後端兩輪全部、「後端檢查」、「重新產生契約」零差異、「前端檢查」、`pnpm --filter e2e exec playwright test task-management public-entry`、`pnpm --filter e2e test:static`、`pnpm check:specs`、`pnpm check:er`、`pnpm test:scripts`、`pnpm check:scenarios --page 05-03,03-02,03-03`、`pnpm exec openspec validate dataset-import --strict`；`docs/specs/05-dataset/03-ingestion-lineage.mdx` 有 05-03-S60 到 S66、`02-task-new.mdx` 有 03-02-S264、S265、S267，而且名稱與 `specs/` 相同；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/`，`frontend/src/` 只有 `api/generated/` 與測試檔。本機跑不動的，寫明由 PR 的哪個 CI job 證明。證據：已併入 `origin/main`，`uv run alembic heads` 只有 `a7c3e5190b42`；兩張回合表的外鍵與升降見 `acceptance.md`「DoD」；CI（`87c2c4039`）的 `backend-sqlite`、`backend-postgres`、`backend-redis`、`api-contract`、`compose`、`e2e (1)` 到 `(4)`、三個系統的 `hooks` 通過；`pnpm check:specs`、`pnpm check:er`、`openspec validate --strict` 本機通過。那一輪失敗的 `frontend`、`specs`、`scenario-coverage`、`scripts-tests` 的原因與修法也在「DoD」，由最後一輪 CI 證明，連結放在 PR #1275 [@backend-developer]

## Workflow follow-up

- `acceptance-verifier` 覆蓋 74 條：05-03 的 S01 到 S66、03-02 的 S264、S265、S267、03-03 的 S18、S56、S68、S274、S275。05-03-S22、S23、S57、S58 標「部分驗證」，05-03-S56 標移交，其餘 69 條完整驗。S58 在本單驗摘要碼、紀錄路徑與前處理版本，來源名稱那一段是 05-03-S68，由 #1200 驗。
- `ops` 移交：05-03-S56 → #1260；05-03-S22 的指派與項目 → #1279、提交 → #779；05-03-S23、S57 的瀏覽器暫存與截圖、S58 的來源名稱（05-03-S68）→ #1200。03-03-S56 在本單結清，不要和 05-03-S56 弄混。
- `ops` 歸檔前確認 `trial-rounds` 已經歸檔，否則 `dataset-item-source`、`task-publication`、`task-detail` 與 `database-migration` 的 delta 套不上。歸檔後把主規格 `dataset-item-source` 的 Purpose 裡「也包含真實匯入接上之前的替身」那一句拿掉，因為 delta 改不到 Purpose。
- `ops` 更新 `docs/specs/05-dataset/index.mdx` 與 `docs/specs/03-task-management/index.mdx` 的實作進度。
- #1200 另外要知道：資料庫只擋同一個版本綁兩個任務，不擋同一個資料集的不同版本；換檔的端點要自己確認。
- 本單改到 `scripts/tests/` 與 `.github/`，合併前要等 `hooks (macos-latest)`。
- [x] `[@backend-developer]` 修補紀錄外面的物件同名欄位（03-02-S265 案例 4）：回 `400`、`field` 為 `datasetFiles.<n>`、`code` 為 `duplicate_field`；測試放共用案例與一個整合測試。
