# Design

## Context

動機見 `proposal.md` §Why。現況與限制：

- Celery worker 目前沒有資料庫 session：唯一的 task（寄信）不開資料庫，`backend/app/core/db.py` 只有 async engine；`backend-modules.mdx` §已知限制 記著「worker 的同步資料庫連線」尚未落地
- B3 規定 worker 用同步 `Session`（`psycopg2`）、一個 task 一個 session；#726 的每日清除要求「每批自己 commit」。兩者依 system-design 定案 4 並存：一個 task 一個 session，session 內可多次 commit（system-design §依據與已定案的前提）
- Compose 的 worker 已有資料庫設定與 Lite volume；`scheduler` 容器沒有資料庫設定，建 app 時不得碰資料庫（system-design §關鍵情境「不帶資料庫設定的行程建立 Celery app 時不連資料庫」）
- 本 change 沒有 HTTP 端點、資料模型或畫面（`api-contract.md`、system-design §資料模型異動、`ui-design.md`）；沒有 `docs/specs/` 規格頁，需求依據見 `proposal.md` §引用的需求來源

## Goals / Non-Goals

**Goals:**

- 功能單（第一個是 #726）只要 `with worker_session(self.app) as db` 就拿到同步 session，不必改 worker 核心、不自建 engine
- Lite 與正式層都能用，同一批 model 與 `UtcDateTime` 行為一致
- 例外時不留下半筆資料、不洩漏連線；行程結束時連線關閉
- 不新增環境變數、端點、資料表或 CI job

**Non-Goals:**

- 不做任何清除、保留、稽核業務邏輯，不登記新 task 或 `DAILY_JOBS`
- 不改 API 端 async 連線的行為
- 不啟用 SQLite WAL、不轉譯 `DATABASE_URL` 的查詢參數
- 不提供自動 commit 的 session 變體

## Decisions

每項決策的完整設計在括號所指的段落，這裡只寫選擇與取捨。

### D1 公開入口是 `worker_session(app)`，放在 `app/core/celery_app.py`

選擇：`contextmanager`，與既有的 `settings_of(app)` 並列，task 以 `self.app` 取自己行程的資料庫；app 不是 `LabelSuiteCelery` 時丟 `RuntimeError`。名稱與簽章由 #726 依此撰寫，固定不改（system-design §元件清單、§#726 用法；clarification §交給後續產出）。

替代方案：沿用 API 的 `get_db`（綁 FastAPI `Request` 與 `app.state`，worker 沒有）；模組層全域 session 工廠（匯入時就建立、測試難以隔離，違反定案 5）。

### D2 同步驅動 `psycopg2-binary`，URL 由 `DatabaseSettings.sync_database_url()` 推導

選擇：`uv add psycopg2-binary`；`sync_database_url()` 與 `async_database_url()` 並列、不新增欄位與環境變數；程式碼不 import `psycopg2`，只經 SQLAlchemy URL 選用，所以不需要新的入口契約或 mypy stub（system-design §元件清單、§同步連線沿用既有的資料庫設定；`architecture.mdx` §驅動與設定存放、B10）。

替代方案：`psycopg`（v3）——與 `architecture.mdx` 與 B3 已寫的 `psycopg2` 不一致，要改兩份規則文字；新增 `SYNC_DATABASE_URL` 環境變數——兩個位址可能不一致，且 scheduler／Compose 都要多傳。

### D3 `create_sync_engine` 與 async 版同檔、共用 PRAGMA 與逾時常數

選擇：放 `app/core/db.py`。Lite 先建 `SQLITE_PATH` 的上層目錄、`connect_args={"timeout": 5}`、每條新連線 `PRAGMA foreign_keys=ON`（沿用 `_enable_sqlite_foreign_keys`）；正式層 `connect_timeout=5`、`pool_pre_ping=True`；兩層 `hide_parameters=True`。不改 journal mode（system-design §元件清單 `create_sync_engine`、§資料模型異動的並發段）。

取捨：SQLite 整檔寫鎖，Lite 層 API 與 worker 同時寫入時 worker 最多等 5 秒；每日工作冪等，逾時失敗後隔天補做（system-design T3）。替代方案 WAL 會讓備份與 volume 內多出檔案，沒有實際的 `database is locked` 頻率可依，不採用。

### D4 `WorkerDatabase` 延遲建立、以行程持有、fork 後重建

選擇：新檔 `app/core/worker_db.py`。建構時只記住設定；第一次 `session()` 才建 engine 與 `sessionmaker(expire_on_commit=False)`，記下 pid；pid 不同（fork 後的子行程）時 `engine.dispose(close=False)` 丟棄繼承的 pool 再重建；建立過程用 `threading.Lock`；`dispose()` 可重入。`worker_db.py` 不 import `celery`，方向單一（system-design §元件清單、§狀態圖、§跨模組取用）。

延遲建立是因為 `app.worker` 匯入、API 建 app、`scheduler` 建 app 都會建 `LabelSuiteCelery`，其中後兩者沒有資料庫設定也不執行資料庫 task。

替代方案：匯入時建立（API 與 scheduler 會多開連線或因缺設定失敗）；靠 Celery 的 `worker_process_init` 建立（本單的測試不起 worker，且與「第一次使用才建立」重複）。

### D5 `session()` 不自動 commit、例外 rollback 後原樣往上丟、結束一律 close

選擇：`Exception` 時 `rollback()` 後原樣丟出，不吞、不改寫、不記 log；`finally` 一律 `close()`，連線還回 pool；`expire_on_commit=False` 讓分批 commit 後仍讀得到上一批的屬性（system-design §關鍵情境前三個 Scenario、定案 4；B3、B4）。交易擁有者仍是 task 交給的 service，不在入口內。

替代方案：自動 commit 變體——會讓 #726 無法自己決定每批邊界，也違反 B4，不提供。

### D6 行程結束的釋放掛在 Celery signal，沿用 `_connect_logging` 的接法

選擇：`create_celery_app` 呼叫 `_connect_database_disposal(app)`，以固定 `dispatch_uid` 接 `worker_process_shutdown`（prefork 子行程）與 `worker_shutdown`（主行程或 solo pool），後一次取代前一次；receiver 呼叫該 app 的 `worker_database.dispose()`（system-design §元件清單、§狀態圖；ADR-008 D10）。

### D7 PostgreSQL 這一邊的測試直接呼叫 task 函式，不用 eager

選擇：證明用 task 只放 `backend/tests/support/`，不登記到 `app/worker.py`；測試以 `create_celery_app(WorkerSettings(...))` 建 app 並直接呼叫 task 函式，因為 `config.py` 不允許 `CELERY_TASK_ALWAYS_EAGER` 與 `DATABASE_URL` 並存。沿用 `tests/conftest.py` 的 `database_settings` 與 `migrated_engine`（system-design §測試設計；clarification 留痕第 8、9 列）。不新增 CI job：驗證以既有的 `backend-sqlite`、`backend-postgres` 兩個 job 為準，後者已有 `postgres:16` service。

### D8 常駐文件分工

選擇：`backend-modules.mdx` 與 `docs/product/roadmap.mdx` 由 `[@technical-writer]` 在 tasks 的文件群組一次校正，程式落地後照實作寫（system-design §常駐文件異動；clarification §交給後續產出）。這是本 change 刻意的例外：文件異動集中、不隨某一段程式，且 `backend-modules.mdx` 已有明確的逐節清單。`openspec/config.yaml` 的「由寫那段程式的實作角色校正」不適用於此，已由 clarification 指定。`architecture.mdx` 與 `backend-agent-rules.mdx` B3 正文不改，B3「檢查方式：待建置」不在本單改寫（B3 的待建置講的是 API 請求的 pool，本單只建 worker 端的斷言）。

## Risks / Trade-offs

- **Q1／T1 查詢參數兩個驅動不通用**：`sync_database_url()` 只換前綴、查詢字串原樣。asyncpg 專用參數（例如 `?ssl=require`）psycopg2 不認得（它用 `sslmode=`），同一個 `DATABASE_URL` 可能讓 API 連得上、worker 連不上。目前 `docker-compose.prod.yml` 與 `.env.example` 的 `DATABASE_URL` 都沒有查詢字串，現況不受影響。本單不轉譯，在 `backend-modules.mdx` §資料庫雙層 寫明「`DATABASE_URL` 的查詢參數兩個驅動都要認得」；日後需要 TLS 等參數的 change 決定轉譯規則（clarification Q1）。
- **Lite 層同時寫入**：等鎖逾時 5 秒後 task 失敗；每日工作冪等、隔天補做。若日後頻繁出現 `database is locked` 再評估 WAL（system-design T3）。
- **eager 下的阻塞（T2）**：Lite 層 eager 時 API 行程若執行讀寫資料庫的 task，會在請求的執行緒同步開 SQLite 連線。目前只有 `send_mail` 由 API 排入且不開資料庫；第一個「由 API 排入且讀寫資料庫」的 task 的 change 再評估，本單不處理。
- **稽核寫入（T5）**：#757 的寫入函式若只收 `AsyncSession` 就不能直接用 `worker_session`；本單介面不變，由 #757 決定是否提供同步版本。
- **連線數（T6）**：prefork 並發 2，每子行程一個 pool，上限 `2 ×（pool_size 5 + max_overflow 10）`，遠低於 PostgreSQL 預設 100；沿用預設，不另設。
- **fork 保底的可測性**：實際 fork 不易在單元測試重現，以替換 pid 來源模擬；prefork 主行程不執行 task，實務上 engine 只在子行程建立。

## Migration Plan

- 無資料表、欄位或 Alembic migration；`data-table-dictionary.mdx` 與 `database-schema.er.json` 不動，不需 `pnpm check:er`。
- 新增相依 `psycopg2-binary`：以 `uv add` 進 `backend/pyproject.toml` 與 lockfile；回滾時還原這兩個檔案與 `app/core/` 的新增即可，沒有資料需要還原。
- 部署：不新增環境變數，Compose 的 worker 已有資料庫設定與 Lite volume，編排檔不改；此版本沒有任何 task 呼叫 `worker_session`，部署後行為與現在相同，直到 #726 使用它。
- 回滾：還原本 change 的程式與文件；`backend/openapi.json` 與前端型別本來就沒有差異，不需重新匯出。
