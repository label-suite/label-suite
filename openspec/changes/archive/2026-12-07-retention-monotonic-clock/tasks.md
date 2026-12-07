# Tasks

目標是交付 `account-retention` spec delta 的每個 Scenario（來源 issue #944）。行為以 [specs/account-retention/spec.md](./specs/account-retention/spec.md) 為準，做法以 [design.md](./design.md) 與 [system-design.md](./system-design.md) 為準；本次無 API（[api-contract.md](./api-contract.md)）與 UI（[ui-design.md](./ui-design.md)）。

每個 task 先寫失敗的測試再實作到通過（TDD），測試與實作同一個 task 交付。路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。會讀寫資料庫的整合測試在 SQLite（未設 `TEST_DATABASE_URL`）與 PostgreSQL（`TEST_DATABASE_URL=postgresql+asyncpg://...` 指向本機 `docker run postgres:16`，必須 0 skipped）各跑一次（backend-agent-rules B7）。時間一律以建構子注入假時鐘，不 patch `app` 物件（testing-agent-rules T4、T5）。文件站以 CI `docs-site` 為準，不在本機跑 `notecraftapp build`。

## 1. 帳號保留期清除改用單調計時

- [x] 1.1 `AccountRetentionService` 建構子新增 `timer: MonotonicClock = time.monotonic`；各 `purge_*` 以 `clock()` 算截止日期、以 `timer()` 記預算起點，`_in_batches(started: float, …)` 以 `timer() - started >= time_budget.total_seconds()` 判斷停止。程式：`backend/app/modules/account/service/retention.py`；測試：`backend/tests/integration/account/test_account_retention.py`（既有 SteppingClock 預算測試改用 `backend/tests/support/retention.py` 的 `SteppingTimer`；新增「牆上時間往前跳不縮短預算」「牆上時間往回跳不延長預算」「截止日期仍以牆上時鐘決定」）[@backend-developer]

## 2. 頭像回收、孤兒掃描與共享 deadline 改用單調計時（三個檔案互相依賴，合為一個 task：只改 service 而 `tasks.py` 仍傳 `datetime` 時，mypy 與執行期都會失敗）

- [x] 2.1 `AvatarReclaimService`、`AvatarOrphanSweepService` 建構子新增 `timer`；`reclaim(*, deadline: float | None)` 的停止點為 `timer()` 讀數（未傳時 `timer() + time_budget.total_seconds()`），`_expired(stop: float)` 比較 `timer()`，`due_batch` 的 `started` 仍取 `clock()`；`sweep(deadline: float)` 所有 deadline 比較改 `timer()`，`start_cycle`、`advance_cursor`、`complete_cycle` 與候選的時間仍取 `clock()`；`reclaim_avatar_objects` 新增 `timer` 參數（預設 `time.monotonic`），以 `timer() + AvatarReclaimPolicy.time_budget.total_seconds()` 算一次 deadline，並把同一個 `clock`、`timer` 交給兩個 service；`tasks.py` 其他呼叫端以預設建構子，核對不需改。程式：`backend/app/modules/account/service/avatar_reclaim.py`、`backend/app/modules/account/service/avatar_orphan_sweep.py`、`backend/app/modules/account/tasks.py`；測試：`backend/tests/support/avatar_sweeps.py`（`SweepHarness.sweep`、`daily` 新增 `timer` 參數並轉交）、`backend/tests/integration/account/test_avatar_reclaim.py`（預算用完改用 `SteppingTimer`；新增「牆上時間跳動不改變頭像回收的預算」）、`backend/tests/unit/account/test_avatar_reclaim_service.py`、`backend/tests/integration/account/test_avatar_orphan_sweep_retention.py`、`backend/tests/integration/account/test_avatar_orphan_sweep_resume.py`（新增「牆上時間跳動不改變孤兒掃描的預算」）、`backend/tests/integration/account/test_avatar_orphan_sweep_concurrency.py`、`backend/tests/unit/account/test_avatar_orphan_sweep_service.py`；共享預算測試涵蓋回收用完預算時掃描不讀游標、不列舉 [@backend-developer]

## 3. 常駐文件核對與驗證

- [x] 3.1 核對 `docs/diagrams/architecture/backend-modules.mdx` §account 的 `retention.py`、`avatar_reclaim.py`、`avatar_orphan_sweep.py`、Tasks 列、Class Diagram、三張 Sequence Diagram 與 2026-12-07 決策紀錄與實作一致（規劃階段已改好，不符才校正；不跑本機 `notecraftapp build`）；`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 無異動 [@backend-developer]
- [x] 3.2 跑 `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app`，以及 SQLite 與 PostgreSQL 的 `uv run pytest -m 'not redis'`（PostgreSQL 0 skipped），確認無遺漏的 `datetime` deadline 呼叫端；本次無 API 變更，`openapi.json` 與前端型別不變，執行匯出指令確認無漂移（`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json`）[@backend-developer]
