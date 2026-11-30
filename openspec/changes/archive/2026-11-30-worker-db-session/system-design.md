# System Design

## 依據與已定案的前提

本 change 是共用基礎設施，沒有 `docs/specs/` 規格頁，也沒有 HTTP 端點；需求依據見 `system-analysis.md` §需求依據（issue #862、ADR-003 D7／D8、ADR-008 D2／D10／D11、backend-agent-rules B3／B4／B7／B10、#726 的 R1 至 R4）。

`system-analysis.md` 的 9 題待決問題，維護者已授權照建議採用（2026-11-30）。本文件照下表寫，不再列為待決：

| sa 待決 # | 定案                                                                                                                                                                                                                                                                                                   | 本文件落點                                                        |
| :-------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 1         | 已決（2026-11-30，維護者授權照建議採用）：同步 PostgreSQL 驅動用 `psycopg2-binary`，apply 時以 `uv add` 加進 `backend/pyproject.toml` 的 `dependencies`；與 `architecture.mdx` §驅動與設定存放、B3 的說法一致，兩處文字都不必改                                                                        | §元件清單 `DatabaseSettings.sync_database_url`、§資料庫雙層的差異 |
| 2         | 已決（同上）：新增 `DatabaseSettings.sync_database_url()`，由既有的 `DATABASE_URL`／`SQLITE_PATH` 推導，不新增環境變數                                                                                                                                                                                 | §元件清單                                                         |
| 3         | 已決（同上）：SQLite 同步連線設有界的 busy timeout（`SQLITE_BUSY_TIMEOUT_SECONDS = 5`），**不改 journal mode（不用 WAL）**；「Lite 層 worker 與 API 同時寫入會短暫等待」寫進常駐文件                                                                                                                   | §元件清單 `create_sync_engine`、§技術待決 T3                      |
| 4         | 已決（同上）：入口是 `contextmanager`；不自動 commit；例外時 rollback 後往上丟；結束一律關閉並把連線還回 pool；`expire_on_commit=False`；SQLite 連線開 `PRAGMA foreign_keys=ON`；一個 task 開一次、可在其中多次 commit。不提供自動 commit 的變體                                                       | §元件清單 `worker_session`、§關鍵情境                             |
| 5         | 已決（同上）：engine 在 worker 行程內**第一次使用時才建立**，以行程為單位持有，**不在匯入時建立、不是模組層全域變數**；行程結束時經 Celery signal `dispose()`                                                                                                                                          | §元件清單 `WorkerDatabase`、§狀態圖                               |
| 6         | 已決（同上）：`backend-modules.mdx` 刪除 §已知限制「worker 的同步資料庫連線」一列、在 §`core/` 各模組補同步 session 入口、決策紀錄加一列；sd 已在規劃階段改 `backend-modules.mdx`，apply 依實作校正                                                                                                    | §常駐文件異動                                                     |
| 7         | 已決（同上）：roadmap 是 `docs/product/roadmap.mdx`；同步 `## 排序依據` 與其決策紀錄，記 #862 插入於 #726 之前；由 apply 階段的 tasks 執行                                                                                                                                                             | §常駐文件異動                                                     |
| 8         | 已決（同上）：PostgreSQL 這一邊的測試**直接呼叫 task 函式**（`DATABASE_URL` 與 eager 不能並存，不用 eager）；CI 的 `backend-postgres` job 已有 `postgres:16` service 並以 `TEST_DATABASE_URL`（`postgresql+asyncpg://…`）跑整套 pytest（已核對 `.github/workflows/ci.yml` 第 431–485 行），本單不改 CI | §測試設計                                                         |
| 9         | 已決（同上）：證明「在 worker 內讀寫」的測試 task 只放 `backend/tests/`，**不登記**到 `app/worker.py` 的 `TASK_MODULES`／`DAILY_JOBS`                                                                                                                                                                  | §測試設計                                                         |

sa 的需求矛盾 2（B3「一個 task 一個 session」與 #726「每批自己 commit」）依定案 4 解開：一個 task 一個 session，session 內可多次 commit，兩者並存。

## 分層與類別

本單只動 `app/core/`，沒有 Router、Service、Repository 或 Model。對應到職責分層，`worker_session` 是 worker 端的「session 提供者」，地位等同 API 端的 `get_db` 依賴；交易仍由呼叫它的 task 交給的 service 擁有（B4），入口本身不 commit。

### 元件清單

位置都在 `backend/` 之下。

| 元件                                                    | 位置                            | 新增／修改／沿用                                              | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------------------------------------ | :------------------------------ | :------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DatabaseSettings.sync_database_url()`                  | `app/core/config.py`            | 新增方法                                                      | 回傳同步 SQLAlchemy URL：有 `DATABASE_URL` 時把已正規化的 `postgresql+asyncpg://` 前綴換成 `postgresql+psycopg2://`，其餘原樣；沒有時回 `sqlite:///<絕對 SQLITE_PATH>`。與 `async_database_url()` 並列，同一份設定推導（B10）；不新增欄位、不新增環境變數。`WorkerSettings`、`Settings` 繼承而得                                                                                                                                                                                               |
| `create_sync_engine(settings, *, busy_timeout_seconds)` | `app/core/db.py`                | 新增函式                                                      | 依層建同步 `Engine`。Lite：先建 `SQLITE_PATH` 的上層目錄，`connect_args={"timeout": busy_timeout_seconds}`（sqlite3 的 busy handler；預設 `SQLITE_BUSY_TIMEOUT_SECONDS`，等鎖最多 5 秒，測試可傳較小的值），每條新連線執行 `PRAGMA foreign_keys=ON`。正式層：`connect_args={"connect_timeout": POSTGRES_CONNECT_TIMEOUT_SECONDS}`、`pool_pre_ping=True`。兩層都 `hide_parameters=True`。不改 journal mode                                                                                      |
| `SQLITE_BUSY_TIMEOUT_SECONDS`                           | `app/core/db.py`                | 新增常數                                                      | `5`；同步 SQLite 連線遇到另一個行程持有寫鎖時最多等待的秒數。5 秒等於 sqlite3 驅動預設值，刻意明確寫入而不依賴預設                                                                                                                                                                                                                                                                                                                                                                             |
| `POSTGRES_CONNECT_TIMEOUT_SECONDS`                      | `app/core/db.py`                | 修改（只改 docstring）                                        | 值不變（5）；說明改成 asyncpg 與 psycopg2 共用                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `_enable_sqlite_foreign_keys`                           | `app/core/db.py`                | 沿用                                                          | 同一個 listener 掛到 async engine 的 `sync_engine` 與新的同步 engine，兩邊外鍵行為一致（R3）                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Base`、`UtcDateTime`、`NAMING_CONVENTION`              | `app/core/db.py`                | 沿用                                                          | 與驅動無關；同步 session 讀寫同一批 model，`UtcDateTime` 在 psycopg2 與 sqlite3 下讀回的都是帶時區的 UTC（R3）                                                                                                                                                                                                                                                                                                                                                                                 |
| `WorkerDatabase`                                        | `app/core/worker_db.py`（新檔） | 新增類別                                                      | 一個 worker 行程的同步資料庫：建構時只記住 `DatabaseSettings`，**不建 engine、不開連線**；`session()` 第一次被呼叫時才以 `create_sync_engine` 建 engine 與 `sessionmaker(engine, expire_on_commit=False)`，並記下建立時的 pid；之後在不同 pid 被呼叫（fork 後的子行程）時，以 `engine.dispose(close=False)` 丟掉繼承來的 pool、在本行程重建。建立過程以 `threading.Lock` 保護。`dispose()` 釋放本行程的 engine 並回到未建立狀態（可重入）。`engine` 唯讀屬性給測試讀 pool（未建立時為 `None`） |
| `WorkerDatabase.session()`                              | 同上                            | 新增方法（`contextmanager`）                                  | 開一個同步 `sqlalchemy.orm.Session` 交給呼叫端；**不自動 commit**；`Exception` 發生時 `rollback()` 後原樣往上丟；不論成敗都 `close()`，連線回到 pool（未 commit 的變更隨 close 丟棄）。不吞例外、不改寫例外、不記 log                                                                                                                                                                                                                                                                          |
| `LabelSuiteCelery.worker_database`                      | `app/core/celery_app.py`        | 修改（新屬性）                                                | `__init__` 以 `WorkerDatabase(settings)` 建立；與既有的 `worker_settings` 同一個做法。因為是延遲建立，API 行程（只排入工作）與 `scheduler` 容器（只觸發、沒有資料庫設定）建 app 時都不會碰資料庫                                                                                                                                                                                                                                                                                               |
| `database_of(app)`                                      | `app/core/celery_app.py`        | 新增函式                                                      | 與 `settings_of` 對稱：`LabelSuiteCelery` 回它的 `WorkerDatabase`，其他 Celery app 回 `None`                                                                                                                                                                                                                                                                                                                                                                                                   |
| **`worker_session(app)`**                               | `app/core/celery_app.py`        | 新增函式（`contextmanager`），**#726 等功能單使用的公開入口** | `with worker_session(self.app) as db:`；取 `database_of(app)`，為 `None` 時丟 `RuntimeError`（程式組裝錯誤，不是執行期資料問題）；否則轉交 `WorkerDatabase.session()`                                                                                                                                                                                                                                                                                                                          |
| `_connect_database_disposal(app)`                       | `app/core/celery_app.py`        | 新增（模組內函式）                                            | 由 `create_celery_app` 呼叫：以固定 `dispatch_uid` 接 Celery 的 `worker_process_shutdown`（prefork 子行程）與 `worker_shutdown`（主行程或 solo pool）兩個 signal，收到時呼叫該 app 的 `worker_database.dispose()`。後一次呼叫取代前一次的 receiver，做法與既有的 `_connect_logging` 相同                                                                                                                                                                                                       |
| `create_celery_app(settings)`                           | `app/core/celery_app.py`        | 修改                                                          | 多呼叫 `_connect_database_disposal(app)`；其餘設定不變                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `celery_app`、`TASK_MODULES`、`DAILY_JOBS`              | `app/worker.py`                 | 沿用（不改）                                                  | 本單不登記任何 task；功能單照既有兩處登記，task 內呼叫 `worker_session(self.app)` 即可                                                                                                                                                                                                                                                                                                                                                                                                         |
| `settings_of`、`LabelSuiteCelery`                       | `app/core/celery_app.py`        | 沿用                                                          | `worker_session` 與 `settings_of` 並列，task 都從 `self.app` 取自己行程的設定與資料庫                                                                                                                                                                                                                                                                                                                                                                                                          |
| `psycopg2-binary`                                       | `backend/pyproject.toml`        | 新增相依                                                      | apply 時 `uv add psycopg2-binary`；程式碼**不 import** `psycopg2`，只經 SQLAlchemy URL 選用，所以不需要新的入口契約或 mypy stub                                                                                                                                                                                                                                                                                                                                                                |

**#726 用法**（R1 至 R4 對應；簽章以本單合併後的程式為準）：

```python
from app.core.celery_app import worker_session

@shared_task(bind=True, ignore_result=True, max_retries=0)
def purge_login_sessions(self: Task) -> None:
    with worker_session(self.app) as db:  # sqlalchemy.orm.Session
        AccountRetentionService(db).purge_login_sessions()  # 每批自己 db.commit()
```

| #726 需求                                                      | 本單提供                                                                    |
| :------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| R1 context manager、同步 `Session`、兩種資料庫、不新增環境變數 | `worker_session(app)`；URL 由 `sync_database_url()` 推導                    |
| R2 不自動 commit；例外時 rollback、關閉並釋放後往上丟          | `WorkerDatabase.session()`                                                  |
| R3 SQLite 外鍵、共用 `Base` 與 `UtcDateTime`                   | `create_sync_engine` 掛同一個 `_enable_sqlite_foreign_keys`；model 不分驅動 |
| R4 `expire_on_commit=False`                                    | `WorkerDatabase` 建 `sessionmaker` 時設定                                   |

**新增共用元件前搜過的地方（R1 先搜尋再新增）**：

- 設定推導：`app/core/config.py` 只有 `async_database_url()`；照它的位置與寫法加 `sync_database_url()`，不另寫字串取代
- engine：`app/core/db.py` 的 `create_engine` 只建 async engine；同步版放在同一檔、共用 `_enable_sqlite_foreign_keys` 與逾時常數，不另起一份 PRAGMA 寫法
- session 入口：`app/core/db.py` 的 `get_db` 綁 FastAPI `Request` 與 `app.state`，worker 沒有這兩者；`app/mail/tasks.py`、`app/scheduler/tasks.py` 都不開資料庫；`backend/` 沒有任何同步 `Session` 或 `sessionmaker` 的用法。所以新開 `worker_db.py`
- 行程內持有的位置：`LabelSuiteCelery` 已用 `worker_settings` 屬性讓 task 以 `settings_of(self.app)` 取設定；資料庫比照放在同一個 app 物件上，不另設模組層全域
- 行程結束的掛點：`celery_app.py` 的 `_connect_logging` 已示範「以 `dispatch_uid` 接 process-wide signal、後一次取代前一次」，dispose 的 receiver 照同一個寫法
- 測試輔助：`tests/conftest.py` 的 `database_settings`／`migrated_engine` 已依 `TEST_DATABASE_URL` 選層並跑 `alembic upgrade head`，worker 端的測試沿用，不另建一套遷移流程

### 跨模組取用

本單的程式全部在 `app/core/`，不讀寫任何業務模組的表，也不呼叫任何業務模組：

- 沒有跨模組呼叫，**不新增 `ignore_imports`**（ADR-003 D12）
- `app.core` 不 import `app.modules`（既有的 "Core does not depend on modules" 契約照舊通過）；`worker_db.py` 不 import `celery`，`celery_app.py` import `worker_db.py`，方向單一、無循環
- 入口契約：`app.worker`、`app.scheduler` 都不因本單多 import 任何東西；`scheduler` 只觸發，"Scheduler entry does not import modules" 照舊通過。`psycopg2` 不被任何程式 import，不需要新的入口契約
- 稽核寫入（ADR-003 D13）與權限 dependency（ADR-004 D6）本單都不涉及
- 功能單（#726 的 `app/modules/account/tasks.py`）從 `app.core.celery_app` import `worker_session`：模組依賴 `core` 是允許的方向，不需 `ignore_imports`

### 類別圖

```mermaid
classDiagram
  direction TB
  class DatabaseSettings {
    +database_url: str | None
    +sqlite_path: Path
    +is_lite() bool
    +async_database_url() str
    +sync_database_url() str
  }
  class WorkerSettings
  DatabaseSettings <|-- WorkerSettings

  class db_py {
    <<module app.core.db>>
    +SQLITE_BUSY_TIMEOUT_SECONDS: int = 5
    +POSTGRES_CONNECT_TIMEOUT_SECONDS: int = 5
    +create_engine(settings: DatabaseSettings) AsyncEngine
    +create_sync_engine(settings: DatabaseSettings, busy_timeout_seconds: float) Engine
    -_enable_sqlite_foreign_keys(dbapi_connection: Any, record: Any) None
  }

  class WorkerDatabase {
    <<app.core.worker_db>>
    -_settings: DatabaseSettings
    -_engine: Engine | None
    -_sessionmaker: sessionmaker~Session~ | None
    -_owner_pid: int | None
    -_lock: threading.Lock
    +WorkerDatabase(settings: DatabaseSettings)
    +engine: Engine | None
    +session() Iterator~Session~
    +dispose() None
    -_sessionmaker_for_this_process() sessionmaker~Session~
  }

  class LabelSuiteCelery {
    <<app.core.celery_app>>
    +worker_settings: WorkerSettings
    +worker_database: WorkerDatabase
    +LabelSuiteCelery(settings: WorkerSettings)
  }

  class celery_app_py {
    <<module app.core.celery_app>>
    +create_celery_app(settings: WorkerSettings) LabelSuiteCelery
    +settings_of(app: Celery) WorkerSettings | None
    +database_of(app: Celery) WorkerDatabase | None
    +worker_session(app: Celery) Iterator~Session~
    -_connect_logging(settings: WorkerSettings) None
    -_connect_database_disposal(app: LabelSuiteCelery) None
  }

  class FeatureTask {
    <<功能單的 task，例：#726 purge_login_sessions>>
    +run(self: Task) None
  }

  FeatureTask ..> celery_app_py : worker_session(self.app)
  celery_app_py ..> LabelSuiteCelery : database_of
  LabelSuiteCelery *-- WorkerDatabase
  LabelSuiteCelery o-- WorkerSettings
  WorkerDatabase ..> db_py : create_sync_engine
  WorkerDatabase ..> DatabaseSettings : sync_database_url（經 create_sync_engine）
```

`db_py`、`celery_app_py` 是模組層函式的示意框，不是類別。圖中沒有 Model：本單不新增或修改任何 model。

### 狀態圖：一個 worker 行程內的 `WorkerDatabase`

```mermaid
stateDiagram-v2
  [*] --> 未建立: LabelSuiteCelery(settings)（匯入 app.worker、API 建 app、beat 建 app）
  未建立 --> 已建立_本行程: 第一次 session()；create_sync_engine，記下 pid
  已建立_本行程 --> 已建立_本行程: 之後的 session()（重用 engine，每次新 Session）
  已建立_本行程 --> 繼承自他行程: fork（pid 不同）
  繼承自他行程 --> 已建立_本行程: 下一次 session()；dispose(close=False) 後重建
  已建立_本行程 --> 未建立: dispose()（worker_process_shutdown／worker_shutdown 或測試）
  未建立 --> 未建立: dispose()（無事可做）
```

prefork 的主行程本身不執行 task，所以實務上 engine 只在子行程建立；pid 檢查是保底，讓「主行程先用過、再 fork」的情況也不會共用連線（ADR-008 D10 的 warm shutdown 做完手上的 task 後才觸發 `worker_process_shutdown`）。

## 關鍵情境

本單沒有 `docs/specs/` 規格頁與驗收標準列；以下 Scenario 名稱取自 issue #862 §驗收條件與 #726 的 R1 至 R4，planner 寫 `worker-database` capability 的 spec delta 時沿用同樣的 Scenario 名稱。參與者到 task 拿回結果或例外為止；沒有 Router 與畫面。

### Scenario: worker 內的工作讀寫資料庫並在結束時釋放連線

```mermaid
sequenceDiagram
  participant Task as 功能單 task（worker 行程內）
  participant Entry as worker_session(app)
  participant WDB as WorkerDatabase
  participant Engine as 同步 Engine（db.create_sync_engine）
  participant S as Session
  participant DB as SQLite／PostgreSQL

  Task->>Entry: with worker_session(self.app) as db
  Entry->>Entry: database_of(app)
  alt app 不是 LabelSuiteCelery
    Entry-->>Task: RuntimeError（組裝錯誤）
  end
  Entry->>WDB: session()
  opt 本行程第一次使用
    WDB->>Engine: create_sync_engine(settings)
    Note over Engine: URL = settings.sync_database_url()<br/>Lite：sqlite:///…，timeout=5，PRAGMA foreign_keys=ON<br/>正式：postgresql+psycopg2://…，connect_timeout=5，pool_pre_ping
    WDB->>WDB: sessionmaker(engine, expire_on_commit=False)，記下 pid
  end
  WDB->>S: sessionmaker()
  WDB-->>Task: yield db
  Task->>S: select／insert／update（經 service、repository）
  S->>DB: SQL
  Task->>S: db.commit()（呼叫端決定）
  S->>DB: COMMIT
  Task-->>WDB: 離開 with
  WDB->>S: close()
  S-->>Engine: 連線還回 pool（checkedout() == 0）
  WDB-->>Task: 正常結束
```

### Scenario: 工作出錯時放棄未確認的變更並釋放連線後往上丟

```mermaid
sequenceDiagram
  participant Task as 功能單 task
  participant WDB as WorkerDatabase.session()
  participant S as Session
  participant DB as SQLite／PostgreSQL

  Task->>WDB: with worker_session(self.app) as db
  WDB-->>Task: yield db
  Task->>S: insert（未 commit）
  S->>DB: INSERT（交易中）
  Task--xWDB: 丟出例外（含 SoftTimeLimitExceeded、OperationalError）
  WDB->>S: rollback()
  S->>DB: ROLLBACK
  WDB->>S: close()
  S-->>WDB: 連線還回 pool，不留在交易中
  WDB-->>Task: 原樣往上丟（不吞、不改寫、不記 log）
  Note over Task: 例外交給 Celery 與 install_daily_job_log 記 outcome=failed；<br/>資料庫裡沒有這次未 commit 的列
```

### Scenario: 同一個工作分批確認後仍讀得到上一批的結果

```mermaid
sequenceDiagram
  participant Svc as 功能單 service（例：AccountRetentionService）
  participant S as Session（expire_on_commit=False）
  participant DB as SQLite／PostgreSQL

  loop 每一批，直到清完或時間預算用完
    Svc->>S: 選出一批、刪除或更新
    S->>DB: SQL
    Svc->>S: commit()
    S->>DB: COMMIT
    Svc->>Svc: 讀上一批物件的屬性、累計計數（不觸發重新載入）
  end
  Svc-->>Svc: 回傳結果
  Note over S: 一個 task 一個 Session，Session 內多次 commit（B3 與 R2 並存）
```

### Scenario: 不帶資料庫設定的行程建立 Celery app 時不連資料庫

```mermaid
sequenceDiagram
  participant Proc as scheduler（beat）或 API 行程
  participant W as app.worker／create_app
  participant C as create_celery_app
  participant WDB as WorkerDatabase

  Proc->>W: 匯入或建立
  W->>C: create_celery_app(settings)
  C->>WDB: WorkerDatabase(settings)
  Note over WDB: 只記住設定：不建 engine、不建 SQLITE_PATH 目錄、不開連線
  C->>C: _connect_database_disposal(app)
  C-->>W: app
  Note over Proc: 這個行程不執行讀寫資料庫的 task，WorkerDatabase 一直停在「未建立」
```

### Scenario: worker 行程結束時釋放資料庫連線

```mermaid
sequenceDiagram
  participant Celery as Celery worker（SIGTERM 後 warm shutdown）
  participant Sig as worker_process_shutdown／worker_shutdown
  participant WDB as WorkerDatabase
  participant Engine as 同步 Engine

  Celery->>Celery: 做完手上的 task（ADR-008 D10，最長 300 秒）
  Celery->>Sig: 發出 signal
  Sig->>WDB: dispose()
  alt 本行程建立過 engine
    WDB->>Engine: dispose()
    Engine-->>WDB: pool 內連線全部關閉
  else 從未建立
    WDB-->>Sig: 無事可做
  end
  WDB->>WDB: 回到「未建立」
```

### Scenario: 同步連線沿用既有的資料庫設定

```mermaid
sequenceDiagram
  participant Caller as create_sync_engine
  participant Cfg as DatabaseSettings

  Caller->>Cfg: sync_database_url()
  alt DATABASE_URL 有設（已正規化為 postgresql+asyncpg://…）
    Cfg-->>Caller: postgresql+psycopg2://…（主機、帳密、資料庫、查詢字串原樣）
  else 未設（Lite）
    Cfg-->>Caller: sqlite:///<絕對 SQLITE_PATH>
  end
  Note over Cfg: 不讀任何新的環境變數；async_database_url() 的結果不變
```

### Scenario: Lite 層 worker 與 API 同時寫入同一個 SQLite 檔

```mermaid
sequenceDiagram
  participant API as backend（aiosqlite）
  participant Worker as worker（sqlite3，同步）
  participant File as label-suite-data 上的 SQLite 檔

  API->>File: 寫入交易中（持有寫鎖）
  Worker->>File: 寫入
  File-->>Worker: SQLITE_BUSY
  Worker->>Worker: busy handler 等待，最多 SQLITE_BUSY_TIMEOUT_SECONDS（5 秒）
  alt 5 秒內 API commit
    Worker->>File: 寫入成功
  else 超過 5 秒
    File-->>Worker: OperationalError（database is locked）
    Note over Worker: 走「工作出錯時放棄未確認的變更」那張圖：rollback、釋放、往上丟；每日工作冪等，隔天補做
  end
```

## 測試設計

只寫測試放哪、證明什麼；逐項任務由 planner 在 `tasks.md` 展開。兩種資料庫都跑（B7）：CI 的 `backend-sqlite` 不設 `TEST_DATABASE_URL`，`backend-postgres` 設 `TEST_DATABASE_URL`，同一批測試各跑一次；沿用 `tests/conftest.py` 的 `make_test_database_settings(tmp_path)` 與 `db_engine`、`migrated_engine`（先 `alembic upgrade head`）。PostgreSQL 一邊寫入用既有的表（例如 `users`），測試前後跑既有的 `clear_accounts`（`tests/integration/conftest.py`）；建 app 的 fixture 於 teardown 呼叫 `database_of(app).dispose()`，因為 `_connect_database_disposal` 的 `dispatch_uid` 固定，signal 只會釋放最後一個 app。

| 測試                       | 位置                                                                                                                                                                       | 證明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 證明用 task                | `backend/tests/support/` 下的新檔，**不登記**到 `app/worker.py`                                                                                                            | 一支 `bind=True` 的 task 以 `worker_session(self.app)` 寫一列並 commit、再讀回；一支寫一列後丟例外；一支分批 commit。測試比照 `tests/unit/test_mail_task.py`、`test_worker_assembly.py`：app 由 `create_celery_app(WorkerSettings(...))` 建立（`set_as_current=False`），先 include 證明用 task 的模組，再以 `app.tasks[NAME].apply(..., throw=True)` 執行（`task_eager_propagates=False`；不用 `CELERY_TASK_ALWAYS_EAGER`，因其與 `DATABASE_URL` 不能並存），資料庫設定取自 `make_test_database_settings(tmp_path)`。例外 rollback 的測試只斷言 `app.` 開頭的 logger 沒有為該例外寫 log，因為 Celery 追蹤器會記錄任務失敗 |
| 讀寫與釋放                 | `backend/tests/integration/`（或 `unit/`，planner 定）                                                                                                                     | 兩種資料庫都讀寫成功；離開 `with` 後 `database.engine.pool.checkedout() == 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 例外 rollback              | 同上                                                                                                                                                                       | 例外原樣往上丟；未 commit 的列不存在；`checkedout() == 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 分批 commit                | 同上                                                                                                                                                                       | commit 之後仍讀得到前一個物件的屬性（`expire_on_commit=False`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| SQLite 外鍵與 busy timeout | 同上（測試自建 Lite 設定（`DatabaseSettings(database_url=None, sqlite_path=tmp_path/...)`），兩輪都跑；不用 `skipif`，因為 CI 的 `backend-postgres` job 不允許有 skipped） | `PRAGMA foreign_keys` 為 1；`PRAGMA busy_timeout` 為 5000；另以 `create_sync_engine(..., busy_timeout_seconds=1)` 建連線，為 1000（integration 測試不替換 `app` 的物件，T4）（5 秒等於 sqlite3 預設，只斷言 5000 不隨實作改變）                                                                                                                                                                                                                                                                                                                                                                                            |
| `UtcDateTime` 跨驅動       | 同上                                                                                                                                                                       | 同步 session 讀回的時間帶時區且為 UTC，與 async 寫入的同一列比較相等                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 延遲建立                   | `backend/tests/unit/`                                                                                                                                                      | `create_celery_app` 之後 `database_of(app).engine is None`，`SQLITE_PATH` 的目錄未被建立                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| fork 後重建                | `backend/tests/unit/`                                                                                                                                                      | 以替換 pid 來源模擬不同行程：下一次 `session()` 重建 engine，舊 engine 以 `close=False` 丟棄                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| dispose 與 signal          | `backend/tests/unit/`                                                                                                                                                      | 送出 `worker_process_shutdown` 後 engine 回到 `None`；重複 dispose 不出錯                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 設定推導                   | `backend/tests/unit/` 的設定測試                                                                                                                                           | `sync_database_url()` 對 `postgres://`、`postgresql://`、`postgresql+asyncpg://` 三種輸入都回 `postgresql+psycopg2://`，查詢字串原樣；Lite 回絕對路徑的 `sqlite:///`                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 非 Label Suite 的 app      | `backend/tests/unit/`                                                                                                                                                      | `worker_session(Celery())` 丟 `RuntimeError`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

函式大小（B11：複雜度 10、敘述 30、分支 10）：`WorkerDatabase` 的每個方法都遠低於上限；`create_sync_engine` 照 `create_engine` 的兩分支寫法。

## 常駐文件異動

`docs/diagrams/architecture/backend-modules.mdx` 已在規劃階段依下表改好（依 `openspec/config.yaml` 的 system-design 規則與 clarification P1）；`backend-developer` 在 apply 階段對照實作校正它，並在決策紀錄註明已依實作校正。`docs/product/roadmap.mdx` 仍由 apply 階段的 tasks 執行。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                      | 異動               | 摘要                                                                                                                                                                                                                                                                                            |
| :---------------------- | :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §`core/` 各模組         | 修改三列、新增一列 | `config.py` 的 `DatabaseSettings` 加 `sync_database_url()`；`db.py` 加 `create_sync_engine`、`SQLITE_BUSY_TIMEOUT_SECONDS`；`celery_app.py` 加 `worker_database`、`database_of`、`worker_session`；新增 `worker_db.py` 一列（`WorkerDatabase`：延遲建立、以行程為單位、fork 後重建、`dispose`） |
| §資料庫雙層             | 修改               | session 表加「worker：一個 task 一個同步 `Session`，經 `worker_session(self.app)`；不 commit、例外 rollback、結束釋放」；「兩層 engine 的差異」加同步 URL（`sqlite:///`、`postgresql+psycopg2://`）、SQLite busy timeout 5 秒與不用 WAL、Lite 層 worker 與 API 同時寫入會短暫等待               |
| §背景工作與寄信         | 修改一句           | 說明讀寫資料庫的 task 以 `worker_session(self.app)` 取 session；寄信 task 仍不開資料庫                                                                                                                                                                                                          |
| §新增業務模組的檢查清單 | 修改               | 加一條：讀寫資料庫的 task 用 `worker_session(self.app)`，不自建 engine 或 session                                                                                                                                                                                                               |
| §測試輔助               | 新增一列           | 證明用 task 的 `tests/support/` 檔                                                                                                                                                                                                                                                              |
| §已知限制               | 刪除一列           | 「worker 的同步資料庫連線」                                                                                                                                                                                                                                                                     |
| §決策紀錄               | 新增一列           | worker 的同步資料庫連線落地（驅動 `psycopg2-binary`、URL 推導、延遲建立與行程結束釋放、busy timeout 不用 WAL）；被取代的是已知限制的那一列                                                                                                                                                      |

- 其他文件（非 `docs/diagrams/architecture/` 的常駐文件，同樣在 apply 由 tasks 執行）：`docs/product/roadmap.mdx` 的 `## 排序依據` 與其決策紀錄記 #862 插在 #726 之前（`AGENTS.md` §Dependencies）
- 不改：`docs/development/architecture.mdx` §驅動與設定存放（已寫 `postgresql+psycopg2://` 與去掉 `+aiosqlite`，與定案一致）；`backend-agent-rules.mdx` B3 的正文（已寫 worker 用同步 session 與 `psycopg2`）。B3 的「檢查方式：待建置」講的是 API 請求的 pool，本單只建 worker 端的斷言，是否改寫留給 planner 判斷，不是必要項

## 資料模型異動

本次無資料模型異動。沒有新表、欄位、索引或 Alembic migration；`data-table-dictionary.mdx` 與 `database-schema.er.json` 不動，不需要跑 `pnpm check:er`。

SQLite 與 PostgreSQL 的差異只在連線層，已寫在 §元件清單：URL 前綴與驅動（`sqlite` 內建 `sqlite3`／`psycopg2`）、SQLite 的外鍵 PRAGMA 與 busy timeout、PostgreSQL 的連線逾時與 `pool_pre_ping`。時間欄位沿用 `UtcDateTime`，兩種驅動讀回都是帶時區的 UTC。並發：PostgreSQL 是列鎖，API 與 worker 可同時寫；SQLite 是整檔寫鎖，見「Lite 層 worker 與 API 同時寫入」那張圖。

## 權限檢查點

本單沒有端點、沒有使用者身分，也不做授權判斷；`worker_session` 只提供連線，不檢查呼叫者。授權四步（S3）、`require_permission`（ADR-004 D6）都不涉及，權限沒有超出 `docs/specs/00-prd.mdx` §權限矩陣的問題。

測試集答案隔離（Hard Rule 6）：本單不讀寫任何標準答案或測試集辨識資訊，也不開任何標記員能到達的介面。日後讀答案的 task（評分）若用 `worker_session`，答案只在 worker 內讀取、不進任何回應，仍由 `GroundTruthBarrier` 與各功能單的授權規則負責，不在本單。

## 技術待決問題

| #   | 問題                                                                                                                                                                                | 影響                                                                                                                    | 建議                                                                                                                                        | 狀態                                     |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------- |
| T1  | `sync_database_url()` 只換前綴、查詢字串原樣。asyncpg 專用的查詢參數（例 `?ssl=require`）psycopg2 不認得（它用 `sslmode=`），同一個 `DATABASE_URL` 可能讓 API 連得上、worker 連不上 | 目前 `docker-compose.prod.yml` 與 `.env.example` 的 `DATABASE_URL` 都沒有查詢字串，現況不受影響                         | 本單不轉譯參數；在常駐文件 §資料庫雙層寫明「`DATABASE_URL` 的查詢參數兩個驅動都要認得」。日後需要 TLS 參數時由那個 change 決定轉譯規則      | 已決（clarification Q1）                 |
| T2  | API 行程在 Lite 層 eager 模式下若執行讀寫資料庫的 task，會在請求的執行緒同步開 SQLite 連線、阻塞 event loop                                                                         | 目前只有 `send_mail` 由 API 排入，它不開資料庫；每日工作由 beat 或 `run_daily_jobs`（獨立行程）觸發，不經 API           | 本單不處理；第一個「由 API 排入且讀寫資料庫」的 task（例：評分）的 change 再評估                                                            | 記錄，非本單範圍                         |
| T3  | Lite 層 API 與 worker 同時寫同一個 SQLite 檔，等鎖超過 5 秒時 task 失敗                                                                                                             | 每日工作冪等，隔天補做；#726 每批 500 列、每批一個短交易，鎖持有時間短                                                  | 照定案 3：有界 busy timeout、不用 WAL；寫進常駐文件。若日後 Lite 出現頻繁 `database is locked` 再評估 WAL（牽動備份與 volume 內多出的檔案） | 已決（2026-11-30，維護者授權照建議採用） |
| T4  | 交易邊界與 session 生命週期：API 的 async session 與 worker 的 sync session 是否可能共用                                                                                            | 兩者各有 engine 與 sessionmaker，型別不同（`AsyncSession`／`Session`），不會混用；同一個行程（eager）裡兩者各自持有連線 | 照 B3：分離，本設計已分離                                                                                                                   | 依 B3 設計，無需決定                     |
| T5  | #757（稽核紀錄寫入）之後若要在 worker 內寫稽核，`app/core/` 的寫入函式需要能收同步 `Session`                                                                                        | 本單不提供稽核寫入；`worker_session` 給的是一般 `Session`，#757 的寫入函式若只收 `AsyncSession` 就不能直接用            | 由 #757 的設計決定是否提供同步版本；本單介面不變                                                                                            | 記錄，交 #757                            |
| T6  | 效能：prefork 並發 2，每個子行程一個 pool；PostgreSQL 連線數上限為 `2 ×（pool_size 5 + max_overflow 10）`                                                                           | 遠低於 PostgreSQL 預設 100                                                                                              | 沿用 SQLAlchemy 預設 pool 參數，不另設                                                                                                      | sd 採用預設，無需決定                    |
