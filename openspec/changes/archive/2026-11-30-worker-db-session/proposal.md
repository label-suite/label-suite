# Proposal

## Why

Celery worker 目前沒有任何資料庫 session：唯一的 task（寄信）不碰資料庫，所以 `backend/app/core/db.py` 只有 async engine。第一個要讀寫資料庫的工作是 #726 的四支每日清除工作，之後 #757 的稽核紀錄保留也會用到。依 `AGENTS.md` Size gate 的「Shared infrastructure first」，這個共用基礎設施先獨立成單、排在 #726 之前，功能單只要拿 session 就能用，不必改 worker 核心。

## What Changes

- 新增 worker 端同步資料庫連線與 session 入口 `worker_session(app)`：`contextmanager`，進入時給同步 `sqlalchemy.orm.Session`；不自動 commit，task 可在同一個 session 內分批多次 commit；例外時 rollback、關閉並把連線還回 pool 後往上丟；`expire_on_commit=False`。
- 新增 `DatabaseSettings.sync_database_url()`：由既有的 `DATABASE_URL`／`SQLITE_PATH` 推導（Lite 為 `sqlite:///`，正式層為 `postgresql+psycopg2://`），**不新增環境變數**。
- 新增 `create_sync_engine`：SQLite 連線開 `PRAGMA foreign_keys=ON` 並設有界的 busy timeout 5 秒（不改 journal mode，不用 WAL）；PostgreSQL 沿用連線逾時與 `pool_pre_ping`；兩層沿用 `hide_parameters`，與 async 版共用 `Base` 與 `UtcDateTime`。
- 新增 `WorkerDatabase`：engine 在 worker 行程第一次使用時才建立、以行程為單位持有、不在匯入時建立、不是模組層全域；fork 後重建；行程結束時經 Celery signal `dispose()`。
- 新增相依 `psycopg2-binary`（apply 時以 `uv add` 加進 `backend/pyproject.toml`）；程式碼不 import `psycopg2`，只經 SQLAlchemy URL 選用。
- 測試：SQLite 與 PostgreSQL 兩種資料庫都證明工作在 worker 內能讀寫、結束時連線回 pool、例外時 rollback；證明用的 task 只放 `backend/tests/`，不登記到 `TASK_MODULES`／`DAILY_JOBS`。
- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`（§`core/` 各模組、§資料庫雙層、§背景工作與寄信、§新增業務模組的檢查清單、§測試輔助、刪除 §已知限制「worker 的同步資料庫連線」、§決策紀錄加一列）；`docs/product/roadmap.mdx` 的 `## 排序依據` 與其決策紀錄記 #862 插在 #726 之前。
- 不包含：任何清除、保留、稽核業務邏輯；新的 task 或 `DAILY_JOBS` 登記；API 端 async 連線的行為變更；新環境變數、端點、畫面、資料表或 migration。
- 無 **BREAKING** 變更。

## Capabilities

### New Capabilities

- `worker-database`：worker 內的工作取得同步資料庫 session 的行為，涵蓋兩種資料庫（SQLite、PostgreSQL）的同步連線、設定沿用既有推導、交易由呼叫端控制、例外 rollback 與連線釋放、行程層級 engine 的建立與結束釋放、SQLite 外鍵與 busy timeout。

### Modified Capabilities

無。`runtime-config`（資料庫連線字串只接受 PostgreSQL）、`daily-scheduler`、`mail-delivery`、`database-migration` 的既有 requirement 都不變；同步 URL 只是從既有設定推導，scheduler 容器仍不拿資料庫設定。

## Impact

- 後端程式：`backend/app/core/config.py`、`backend/app/core/db.py`、`backend/app/core/celery_app.py`、新增 `backend/app/core/worker_db.py`；`backend/app/worker.py` 不改；`backend/pyproject.toml` 與 lockfile 加 `psycopg2-binary`。
- 測試：`backend/tests/` 新增兩種資料庫的測試與 `tests/support/` 的證明用 task；CI 的 `backend-postgres` job 已有 PostgreSQL service，不改 CI。
- API／前端：無。`backend/openapi.json` 不應有差異；`api-contract.md` 為「本次無 API 變更」；`ui-design.md` 無畫面。
- 資料模型：無，不需 migration，`data-table-dictionary.mdx` 與 ER 不動。
- 文件：上列兩份常駐／roadmap 文件；`docs/development/architecture.mdx` 與 `backend-agent-rules.mdx` B3 的正文不改。
- 被依賴：#726（01-05 登入狀態與安全）blocked-by 本單；#757 之後也會使用。
- 權限與測試集答案隔離（Hard Rule 6）：無影響，本單只提供連線，不讀寫標準答案、不開放標記員可達的介面。

## 引用的需求來源

`docs/specs/` 沒有對應規格頁（無 NN-NN 編號），依 `openspec/config.yaml` 的技術 change 規則，追溯到 issue、ADR 與規則文件：

- Issue #862 §使用情境、§需求目標、§驗收條件、§依賴
- `AGENTS.md` §Project Board and Dispatch（Size gate「Shared infrastructure first」、Dependencies）
- ADR-003 D7、D8；ADR-008 D2、D10、D11
- `docs/development/rules/backend-agent-rules.mdx` B3、B4、B7、B10
- `docs/development/architecture.mdx` §驅動與設定存放
- `docs/diagrams/architecture/backend-modules.mdx` §已知限制、§決策紀錄
- #726 `login-state-security` system-design §依賴 R1 至 R4

system-analysis 的 9 題待決問題維護者已於 2026-11-30 授權照建議採用，system-design 已列為定案；system-design 另列的技術待決 T1（asyncpg 專用查詢參數 psycopg2 不認得）已於 clarification Q1 決定。
