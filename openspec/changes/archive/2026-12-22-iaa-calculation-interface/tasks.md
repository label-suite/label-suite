# Tasks

目標是落地試標 IAA 的計算介面、替身、排入與重試、背景計算與每日收尾（issue #767），只有後端。本單不對應任何規格頁 `## 驗收標準` 的列。依據的文件：

- 行為：`specs/iaa-calculation/`、`specs/runtime-config/`、`specs/database-migration/`、`specs/container-runtime/`、`specs/e2e-testing/`、`specs/ci-quality-gates/`
- 契約：[api-contract.md](./api-contract.md)（本次無 API 變更）；畫面：[ui-design.md](./ui-design.md)（本次無 UI 變更）
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)；裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」「P」「SD」指 clarification，「sd」指 system-design。

共同約定：

- **不改 `frontend/` 任何檔案**：#1130 正在同時改前端共用層。前端型別只重新產生來確認零差異。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為行為還沒做，再實作到通過；測試與實作同一個 task 交付。只搬移的 1.1、1.2 例外：先確認既有測試是綠的，搬完仍是綠的。
- 路徑相對於 repo 根目錄，後端指令在 `backend/` 執行。Python 用 `uv`、JavaScript 用 `pnpm`；不新增任何套件。
- **測試層**依 testing-agent-rules T1。integration 測試在 SQLite 與 PostgreSQL 都要通過；驗證指令寫「兩輪」時，指同一組檔案各跑一次：`uv run pytest <檔案>` 與 `TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16` 的測試庫）。
- 測試名稱或 docstring 寫 spec 的 Scenario 名稱；本單沒有規格 ID，不帶 ID。
- **契約零差異**（每個改到後端的群組，最後一個 task 跑）：
  1. `cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  2. repo 根目錄：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`
- **靜態檢查**（同上，每個群組跑）：`uv run ruff check . && uv run ruff format --check .`、`uv run mypy --strict app tests/support`、`uv run lint-imports`、`uv run pytest -m lint -p no:xdist tests/lint`、`uv run pytest tests/unit/test_size_limits.py`。
- **不在 worktree 建置文件站**：會污染整台機器共用的快取。文件 task 只跑 `pnpm check:specs`，建置由 CI 的 `docs-site` job 驗。
- 每個群組完成就提交；1.1 與 1.2 各自一個 commit。

## 1. `core/` 的兩個搬移，行為不變

- [x] 1.1 把 `backend/app/mail/service.py` 的 `_QUEUE_ERRORS` 移到 `backend/app/core/celery_app.py`，公開為 `QUEUE_ERRORS`（加進 `__all__` 與模組說明），`MailService` 改 import；清掉 `mail/service.py` 不再使用的 import。`backend/tests/unit/test_celery_app.py` 加一則：`QUEUE_ERRORS` 恰含 kombu 的 `OperationalError`、`RedisError`、`OSError`。單獨一個 commit。驗證：`uv run pytest tests/unit/test_celery_app.py tests/unit/test_mail_service.py tests/unit/test_mail_task.py` 通過，且既有的寄信測試沒有修改（D1） [@backend-developer]
- [x] 1.2 把 `backend/app/modules/account/repository/avatar_reclaims.py` 的 `dialect_insert` 移到 `backend/app/core/db.py`（加進 `__all__`，簽章與 `RuntimeError` 不變）；`avatar_reclaims.py` 的 `candidate_insert` 與 `backend/app/modules/account/repository/avatar_orphan_sweeps.py` 改從 `app.core.db` import，不留 re-export。`backend/tests/unit/test_db.py` 加：SQLite 與 PostgreSQL 各回自己的 `Insert`、其他 dialect 丟 `RuntimeError`。單獨一個 commit。驗證：`uv run pytest tests/unit/test_db.py` 通過；`uv run pytest tests/integration/account -k "avatar"` 兩輪通過且沒有修改既有測試（D1） [@backend-developer]
- [x] 1.3 跑「契約零差異」與「靜態檢查」，確認重新產生的 `openapi.json` 與前端型別和 api-contract 一致（零差異）（D1） [@backend-developer]

## 2. 結果表與遷移

- [x] 2.1 新增 `backend/app/modules/task/models/trial_iaa_results.py` 的 `TaskTrialIaaResult`，由 `models/__init__.py` 匯出：六欄、PK 兼 FK CASCADE、CHECK 短名 `result_schema_version_positive`、JSON 欄 `JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")`、每表每欄有註解。先寫失敗的 `backend/tests/unit/task/test_trial_iaa_result_model.py`：約束名稱恰為 spec 列出的三個、不超過 63 字元、JSON 欄在兩種 dialect 都是 `none_as_null`。驗證：`uv run pytest tests/unit/task/test_trial_iaa_result_model.py`（D2；spec database-migration；sd §資料模型異動） [@dba]
- [x] 2.2 以 `uv run alembic revision -m "add trial IAA result table"` 建立接在 `cb38db9c3dd0` 之後的 revision：只 `CREATE TABLE`，downgrade 只 `DROP TABLE`，不改既有表、不寫資料。測試：
  - 新增 `backend/tests/integration/test_trial_iaa_result_migration.py`：revision 是唯一 head、`down_revision` 是 `cb38db9c3dd0`；spec 的五個 Scenario（空表與六欄、約束名稱、有結果時降回再升、擋下四種不合法的值、刪回合連帶刪結果）
  - `backend/tests/unit/test_check_constraints_match_migrations.py` 加這張表的 CHECK；`backend/tests/support/db_comments.py` 與 `backend/tests/unit/test_db_comments.py` 的已落地清單加這張表
  - `backend/tests/integration/conftest.py` 的 `clear_accounts` 先刪這張表；`backend/tests/integration/test_annotation_work_migration.py`、`test_task_creation_migration.py`、`test_audit_events_schema.py`、`backend/tests/integration/task/test_task_schema.py`、`backend/tests/integration/task/test_annotation_work_schema.py` 中釘住 head 或表集合的斷言依新 head 更新，不放寬成子集合比對；新表在斷言裡另外列出，不加進 `ANNOTATION_WORK_TABLES`（它指 `4ae0a68be1b3` 的九張表）
  - 驗證：以上檔案兩輪通過（D2） [@dba]
- [x] 2.3 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `docs/diagrams/architecture/database-schema.er.json`：`task_trial_iaa_result` 標 `` **已落地**：Alembic revision `<2.2 的 revision>` ``，開頭的已落地清單、張數與 ER 的 `meta.description` 同步，決策紀錄那一列的「規劃」改為現況，不一致處照實作改。驗證：`pnpm check:er`、`pnpm check:specs` 通過（D12） [@dba]
- [x] 2.4 跑 `uv run pytest -m 'not redis and not lint'` 兩輪（PostgreSQL 0 skipped）、「契約零差異」與「靜態檢查」，確認與 api-contract 一致（D2） [@dba]

## 3. 替身開關的設定

- [x] 3.1 `backend/app/core/config.py` 的 `WorkerSettings` 加 `iaa_stand_in_enabled: bool = False`，`_worker_combinations` 加「有 `DATABASE_URL` 又為 `true`」的拒絕；同時濃縮 `WorkerSettings` 既有欄位說明，讓檔案不超過 400 行、`EXEMPTIONS` 維持空的。先寫失敗的 `backend/tests/unit/test_iaa_stand_in_setting.py`，涵蓋 spec runtime-config「IAA 替身只在非正式層可開啟」的四個 Scenario：`Settings` 與 `WorkerSettings` 的預設、可開、不是布林、正式層拒絕且不印出 `CANARY-pw`、`CANARY-maybe`；`scheduler` 與 worker 以子行程 import `app.worker` 驗，觸發指令以子行程驗結束碼非 0 且沒有觸發任何工作。`backend/tests/unit/test_worker_assembly.py`、`backend/tests/unit/test_run_daily_jobs.py` 與 `backend/tests/integration/uvicorn_process.py` 的 `_SCRUBBED` 都加這個變數。驗證：`uv run pytest tests/unit/test_iaa_stand_in_setting.py tests/unit/test_config.py tests/unit/test_worker_settings.py tests/unit/test_worker_assembly.py tests/unit/test_run_daily_jobs.py tests/unit/test_size_limits.py`（D3；Q1） [@backend-developer]
- [x] 3.2 `docker-compose.yml` 的 `backend` 與 `worker` 加 `IAA_STAND_IN_ENABLED: ${IAA_STAND_IN_ENABLED:-false}`，`scheduler` 與 `docker-compose.prod.yml` 不改；`.env.example` 加 `IAA_STAND_IN_ENABLED=false` 與 spec container-runtime「範例檔說明 IAA 替身的開關」要求的英文註解。`.github/workflows/ci.yml` 的 `compose` job 加 `jq` 斷言：Lite 層恰好 `backend`、`worker` 帶這個鍵且值為 `"false"`，正式層沒有服務帶它；先在 `scripts/tests/ci-workflow.test.mjs` 寫失敗的測試要求這兩條斷言存在（spec ci-quality-gates「IAA 替身的設定傳錯時 CI 失敗」）。驗證：`node --test scripts/tests/ci-workflow.test.mjs`；對 spec runtime-config「只有 Lite 層編排傳入 IAA 替身的設定」的三個 Scenario 各執行 `docker compose … config --format json` 並以 `jq` 比對，回報指令與輸出（D4；P1） [@backend-developer]
- [x] 3.3 `e2e/playwright.config.ts` 自起的後端 `env` 加 `IAA_STAND_IN_ENABLED: "true"` 與一行英文說明，檔頭的說明補一句。先在 `e2e/static/e2e-static-checks.test.mjs` 寫失敗的測試，涵蓋 spec e2e-testing 的三個 Scenario（打開、環境設 `false` 不影響、對準 compose 時沒有這個字串）。驗證：`node --test e2e/static/e2e-static-checks.test.mjs`（D4；Q1） [@backend-developer]
- [x] 3.4 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` §設定 的 `IAA_STAND_IN_ENABLED` 列（拿掉「規劃」、只傳給 `backend` 與 `worker`）；跑「契約零差異」與「靜態檢查」，確認與 api-contract 一致；`pnpm check:specs` 通過（D4、D12） [@backend-developer]
- [x] 3.5 `docs/development/workflow/local-development.mdx` §想走真佇列時：把 `IAA_STAND_IN_ENABLED` 加進「後端與 worker 要設成同一組值」的清單，並寫明設了 `DATABASE_URL` 時不可打開；§環境變數 的表加 `IAA_STAND_IN_ENABLED` 一列：用途、預設 `false`（`.env.example` 也是 `false`）、設了 `DATABASE_URL` 而為 `true` 時拒絕啟動、誰讀（後端、worker、Lite 編排檔；正式層編排檔不傳）。驗證：`pnpm check:specs` 通過（D12） [@technical-writer]

## 4. 計算介面、替身與選擇器

- [x] 4.1 新增 `backend/app/modules/task/iaa_calculation.py`：`IaaCalculator`、`IaaRound`、`IaaRequest`、`IaaOutcome`、`IaaTicket`、`TransientIaaError`、`PermanentIaaError`、失敗代碼、task 名稱與 `iaa:<n>` 鍵。`IaaTicket` 放這裡，是因為 repository 會回傳它，而 repository 不得 import service（import-linter「Module layers」）。先寫失敗的 `backend/tests/unit/task/test_iaa_calculation.py`：spec「不合格的結果被拒絕」的五種、原因代碼格式與 64 字元上限、兩種錯誤的 `args` 是空的且 `str()` 不含內容。驗證：`uv run pytest tests/unit/task/test_iaa_calculation.py`（D5；sd §計算介面） [@backend-developer]
- [x] 4.2 新增 `backend/app/modules/task/iaa_stand_in.py` 的 `StandInIaaCalculator`。先寫失敗的 `backend/tests/unit/task/test_iaa_stand_in.py`：對目錄全部類型與 `probe_output` 都回「無法計算」、原因 `stand_in`、數值為空、識別 `stand-in/1`；摘要是 64 位十六進位、同輸入相同、換回合不同；不查詢資料庫（傳入一呼叫就失敗的 session）。驗證：`uv run pytest tests/unit/task/test_iaa_stand_in.py`（Q2） [@backend-developer]
- [x] 4.3 `backend/app/modules/task/output_types.py` 的 `OutputTypeCatalog` 加 `iaa_calculator(key)` 與選填欄的檢查（不改 `output_types.json`）；新增 `backend/app/modules/task/iaa_calculators.py` 的 `IAA_CALCULATORS`（空）與 `IaaCalculatorSelector`，名稱對不到實作時在 import 階段失敗。先寫失敗的 `backend/tests/unit/task/test_iaa_calculators.py`（替身優先、依目錄指名、沒有就 `calculator_unavailable`、名稱對不到就失敗、三個檔案的原始碼沒有任何目錄裡的輸出類型名稱）與 `backend/tests/unit/task/test_output_types.py` 的新欄位案例。驗證：`uv run pytest tests/unit/task/test_iaa_calculators.py tests/unit/task/test_output_types.py`（D5；Hard Rule 5） [@backend-developer]
- [x] 4.4 跑「契約零差異」與「靜態檢查」，確認與 api-contract 一致（D5） [@backend-developer]

## 5. 背景計算與狀態推進

- [x] 5.1 新增 `backend/tests/support/iaa.py`（準備已結束與未結束的回合、試標執行與工作，讀回回合、工作與結果；可指定回數值、暫時性、永久性與非預期例外的測試算法；通過 `mypy --strict`），以及 `backend/app/modules/task/repository/iaa_jobs.py` 的同步 `IaaJobRepository`（`start`、`context`、`complete`、`fail_job`；不 commit）與同檔的值物件 `IaaJobContext`（只放純值，不放 ORM 物件）、`IaaResultValues`，由 `repository/__init__.py` 匯出。先寫失敗的 `backend/tests/integration/task/test_iaa_job_repository.py`：每個條件式 `UPDATE` 在符合與不符合的狀態各一次、`complete` 任一個改不到就回 `False`、結果以主鍵 upsert。驗證：該檔兩輪通過（D6；sd §交易與並發） [@backend-developer]
- [x] 5.2 新增 `backend/app/modules/task/service/iaa_computation.py` 的 `IaaComputationService`（`run`、`fail`）；讀完 `IaaJobContext`、進入計算迴圈之前 rollback 一次，迴圈結束、寫入之前再 rollback 一次；`fail` 可由等待中與正在算改起。先寫失敗的 `backend/tests/integration/task/test_iaa_computation.py`，涵蓋 spec：一種有數值一種無法計算、平台名單以外的輸出類型、使用週期凍結的設定、替身的結果與替身優先、沒有可用的算法、永久性失敗不留部分結果、執行時查不到試標回合、過期的嘗試不覆蓋、同一則訊息送達兩次、另一條連線看不到只有其中一項的中間狀態；加一則：用一個自己會查詢資料庫的測試算法，斷言第一次進入算法時、以及 `complete` 開始時 session 都沒有進行中的交易（`in_transaction()` 為 `False`）；分別拿掉兩次 rollback 各跑一次，確認測試轉紅再恢復。驗證：該檔兩輪通過（D5、D6） [@backend-developer]
- [x] 5.3 新增 `backend/app/modules/task/tasks.py` 的 `compute_round_iaa`（`bind`、`ignore_result`、軟 270／硬 300 秒、60／180／540 秒、`self.retry` 在 session 結束之後；接住它丟的 `celery.exceptions.Reject`，另開 session 呼叫 `fail(submission_id, "queue_unavailable")` 後正常結束，寫入也失敗時記一行 `ERROR`；`outcome=retry` 只在重試真的送出時記），登記進 `backend/app/worker.py` 的 `TASK_MODULES`，`backend/app/main.py` import 這個模組。先寫失敗的測試：`backend/tests/unit/task/test_iaa_task.py`（名稱、`ignore_result`、時間上限；連線中斷、寫入衝突、軟上限三種都排 60 秒後重試）；`backend/tests/integration/task/test_iaa_task_retries.py`（四次嘗試與 60／180／540 秒、期間狀態、`retries_exhausted`、第二次成功、非預期例外記 `internal_error`、執行紀錄沒有 `CANARY-`、數值與成員識別；自動重試的訊息送不進佇列時記 `queue_unavailable`、沒有 `outcome=retry`、晚到的訊息是過期的嘗試；資料庫也寫不進去時只有一行 `ERROR`、工作仍是「正在算」。這兩則以非行程內執行的設定跑，讓重試的送出丟佇列錯誤，由 Celery 自己轉成 `Reject`，不直接假造 `Reject`）；`backend/tests/unit/test_worker_assembly.py` 的 include 清單；`backend/tests/unit/test_main.py` 加「API 的 Celery app 認得這支 task」。驗證：unit 檔通過，integration 檔兩輪通過（D7、D8） [@backend-developer]
- [x] 5.4 跑「契約零差異」與「靜態檢查」，確認與 api-contract 一致（D8） [@backend-developer]

## 6. 排入、派送與重新排入

- [x] 6.1 `backend/app/modules/task/repository/iaa_jobs.py` 加 `AsyncIaaJobRepository` 與同檔的值物件 `IaaRunRow`、`IaaJobValues`，新增 `backend/app/modules/task/service/iaa_schedule.py` 的 `IaaScheduleService.request` 與 `dispatch`、`IaaDispatchStatus`（`IaaTicket` 由 `iaa_calculation.py` import），由 `service/__init__.py` 匯出。先寫失敗的 `backend/tests/integration/task/test_iaa_schedule.py`：試標完成時排入（確認前沒有訊息、觸發成員、任務狀態不變）、rollback 不留工作、未結束或別的任務的回合被拒、重複觸發一份工作一則訊息、訊息送 `scoring`、參數恰好是工作識別、`task_id` 等於它、佇列連不上記 `queue_unavailable`、計算已開始不蓋掉、資料庫也連不上時只有一行 `ERROR`。`dispatch` 寫失敗狀態時接住的資料庫錯誤恰為 `SQLAlchemyError`、`OSError`、`TimeoutError`；PostgreSQL 連不上的案例以 `backend/tests/integration/conftest.py` 的 `CLOSED_LOCAL_PORT` 建真的連線失敗，不用假例外。驗證：該檔兩輪通過（D7；Q3） [@backend-developer]
- [x] 6.2 `IaaScheduleService` 加 `retry`（以完成時間取任務最新一個已結束的回合，跨發布週期；不看任務狀態）。先寫失敗的 `backend/tests/integration/task/test_iaa_retry.py`：重新排入後算完、三種不成立、只看最新一個已結束的回合、草稿任務仍可重試、`iaa:2` 與按下的成員、原工作保留失敗代碼、`queue_unavailable` 之後可重試。驗證：該檔兩輪通過（D7；clarification 待決 4、9） [@backend-developer]
- [x] 6.3 新增 `backend/tests/integration/task/test_iaa_schedule_race.py`：兩條連線同時排入、同時重試，恰好一邊成立。PostgreSQL 以兩個並行交易驗，並確認後到的一方真的在等鎖；SQLite 回合以依序確認驗同一組結果，不略過。暫時拿掉條件式 `UPDATE` 的狀態條件跑一次，確認測試轉紅再恢復。驗證：該檔兩輪通過、0 skipped（D6、D11） [@backend-developer]
- [x] 6.4 新增兩種佇列模式的測試：`backend/tests/integration/task/test_iaa_eager.py`（`CELERY_TASK_ALWAYS_EAGER=true`、替身打開、SQLite 檔案；送出回來時已算完、沒有連線佇列；暫時性失敗在行程內重試用盡後是算失敗，不會鎖死）與 `backend/tests/integration/task/test_iaa_queue_redis.py`（標 `redis`；真 Redis、同行程的真 worker 監聽 `scoring`、SQLite 檔案，送出後在期限內算完，結束時清掉自己的訊息；`TEST_REDIS_URL` 可能帶資料庫編號，CI 是 `redis://localhost:6380/2`，而 `REDIS_URL` 不接受編號，所以測試先去掉路徑再交給 `WorkerSettings`）。驗證：`uv run pytest tests/integration/task/test_iaa_eager.py`；`TEST_REDIS_URL=redis://... uv run pytest -m redis tests/integration/task/test_iaa_queue_redis.py`，0 skipped（D8、D11） [@backend-developer]
- [x] 6.5 跑「契約零差異」與「靜態檢查」，確認與 api-contract 一致（D7） [@backend-developer]

## 7. 每日收尾

- [x] 7.1 `IaaJobRepository` 加 `overdue`，新增 `backend/app/modules/task/service/iaa_overdue.py` 的 `IaaOverdueService`（時鐘可注入、一份一個交易、一次 500 份）。先寫失敗的 `backend/tests/integration/task/test_iaa_overdue.py`：四份工作執行兩次、恰好滿一小時的邊界、一份寫入失敗不影響其他份、501 份分兩次、收尾之後才算完的嘗試不覆蓋、佇列與資料庫都連不上而留下的工作被收掉。驗證：該檔兩輪通過（D9；Q3） [@backend-developer]
- [x] 7.2 `backend/app/modules/task/tasks.py` 加 `fail_overdue_iaa_jobs`（`ignore_result`、不重試、一行 `iaaOverdue failed=<n> complete=<布林>`），登記為 `backend/app/worker.py` 的 `DAILY_JOBS` 最後一列。先改 `backend/tests/unit/test_worker_assembly.py` 與 `backend/tests/unit/test_run_daily_jobs.py` 的 `DAILY_NAMES`、`DAILY_TASKS` 成失敗的預期，並在 `backend/tests/unit/task/test_iaa_task.py` 加 log 行的欄位。驗證：這三個檔案通過；`uv run pytest tests/unit/test_scheduler_jobs.py tests/unit/test_scheduler_beat.py` 不修改仍通過（D9；spec「收尾登記為每日工作」） [@backend-developer]
- [x] 7.3 跑「契約零差異」與「靜態檢查」，確認與 api-contract 一致（D9） [@backend-developer]

## 8. 答案隔離與文件

- [x] 8.1 新增 `backend/tests/integration/task/test_iaa_isolation.py`：spec「以標記員身分到不了計算狀態與結果」（同一個帳號先後讀任務列表、任務詳情與儀表板，比對有沒有兩個回合時欄位集合相同，回應沒有名稱含 `iaa` 的欄位、`0.8231`、`stand_in`、`stand-in/1` 或失敗代碼）與「介面描述沒有新增路徑也沒有 iaa 欄位」（只比對路徑、`operationId`、參數、schema 與屬性的名稱）；負向檢查各以一份含 `iaaStatus` 的樣本證明會失敗。驗證：該檔兩輪通過（D10；Hard Rule 6） [@backend-developer]
- [x] 8.2 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`：§試標 IAA 計算、§標記作業資料、§背景工作與寄信（`QUEUE_ERRORS`）、§資料庫雙層（`dialect_insert`）、§每日排程、§已知限制 中「規劃」的寫法改成現況，類別、路徑、失敗代碼、鎖的順序與實作一致；§決策紀錄 那一列改為實作紀錄。`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 不改。驗證：`pnpm check:specs` 通過（D12） [@backend-developer]
- [x] 8.3 `docs/development/rules/backend-agent-rules.mdx`：B4 補一句「試標 IAA 送不進佇列時立即記為算失敗，由人工重試；滿一小時沒結束的由每日工作記為算失敗」；B9 補一句「試標 IAA 的 task 重查工作狀態、回合、執行與設定版本，不重查觸發者的角色，因為計算是系統對回合做的事，結果不回給觸發者」；決策紀錄加一列，連到 #767。其他規則不改。驗證：`pnpm check:specs` 通過（SD-1、SD-2、P2） [@technical-writer]
- [x] 8.4 跑「契約零差異」與「靜態檢查」，確認與 api-contract 一致（D10） [@backend-developer]

## 9. 最後的完整檢查

- [x] 9.1 併入最新的 `origin/main` 後（#1130 先合併時尤其必要），確認 `uv run alembic heads` 只有一個 head，再依序執行並回報每一項的輸出摘要：
  1. SQLite：`cd backend && uv run pytest -m 'not redis and not lint'`，回報 skipped 數
  2. PostgreSQL：`cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -m 'not redis and not lint'`，0 skipped
  3. Redis：`cd backend && TEST_REDIS_URL=redis://... uv run pytest -m redis`，0 skipped
  4. 「靜態檢查」全部
  5. 「契約零差異」兩道：`backend/openapi.json`、文件站副本與 `frontend/src/api/generated` 都沒有差異
  6. `git diff --name-only origin/main...HEAD -- frontend` 沒有任何輸出
  7. IAA 各檔的分支覆蓋達 90%：`cd backend && uv run pytest -m 'not redis and not lint' --cov --cov-report=json:coverage.json`（這個檔已被忽略，不提交），回報 `app/modules/task/iaa_*.py`、`service/iaa_*.py`、`repository/iaa_jobs.py`、`tasks.py` 的 `covered_branches / num_branches`；低於 90% 就補測試
  8. `pnpm test:scripts`、`node --test e2e/static/e2e-static-checks.test.mjs`、`pnpm --filter e2e test`
  9. `pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate iaa-calculation-interface --strict`

  主 session 2026-12-22 併入 `1cd32656` 後執行：第 4、5、6、9 項在本機通過，第 7 項沿用驗收時的量測（64／64 分支）。第 1、2、3、8 項的完整測試由 PR #1156 最終 head 的 CI 執行，結果記在該 PR 的 Test Plan，全綠才合併。

  （D11；clarification §交給後續產出） [@backend-developer]

## Workflow follow-up

- `ops` 歸檔時在接手的 issue 寫下移交清單：
  - #1147（03-03（四之二））：試標完成呼叫 `request` 並在 commit 後 `dispatch`；重試的端點、授權與錯誤碼；一次完整串接的驗收
  - #1146（03-03（四之一））：試標回合表讀計算狀態，分得出計算中與失敗（03-03-S331）
  - #1146 與 #1147 之中先在端點加上 IAA 欄位的那一張：同步改 spec「標記員取不到計算狀態與結果」的介面描述 Scenario，並驗標記員與非成員被拒
  - #784：實作算法並在 `output_types.json` 指名；重新排入算法識別為 `stand-in/1` 的回合；排除永久沒有自動指標的類型；量測耗時、查詢數與一小時的界線；被移除的標記員算不算進 IAA
  - #111：把 IAA 計算納入 `critical-coverage.json`
- 主 session 回報規格 03-03 §業務流程 缺「推進試標」一段（clarification 待決 11）
