# System Analysis

## 需求依據

本 change 是共用基礎設施，**`docs/specs/` 沒有對應的規格頁**（沒有 NN-NN 編號、沒有 Scenario 與驗收標準列），也不改變任何使用者可見的行為。依 `openspec/config.yaml` context 的「技術 change 沒有規格可追溯時改追溯到 ADR 與規則文件」，需求依據是 issue、ADR、規則文件與常駐架構文件；`docs/specs/00-prd.mdx` 與 `docs/specs/glossary.mdx` 對本單沒有可引用的條目。

| 來源                                                                                        | 章節／編號                                                                                   | 摘要（一句）                                                                                                                                                      |
| :------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue #862                                                                                  | §使用情境、§需求目標、§驗收條件、§依賴                                                       | worker 內的工作要能開同步 session（SQLite 與 PostgreSQL）、沿用既有設定推導、功能單只拿 session 就能用；同步驅動與 session 做法留給 clarification 定案；擋住 #726 |
| Issue #862                                                                                  | 檢查點留言「大小」                                                                           | 無對應規格頁，驗收 4 項，遠低於 Size gate 門檻                                                                                                                    |
| `AGENTS.md`                                                                                 | §Project Board and Dispatch 的 Size gate「Shared infrastructure first」、Dependencies        | 共用基礎設施先獨立成單；改變 Epic 或規格頁排序的 blocked-by 要同步 roadmap 的 `## 排序依據` 與決策紀錄                                                            |
| ADR-003                                                                                     | D7 資料庫分兩層（§變困難）                                                                   | 共用程式路徑不得用 PostgreSQL 專屬功能；牽涉兩邊差異的行為兩邊都要測；整合測試要用真的 PostgreSQL；Lite 的具名 volume 也要由 `worker` 掛載                        |
| ADR-003                                                                                     | D8 非同步任務用 Celery 加 Redis                                                              | 評分、寄信、每日工作都走 Celery；測試集答案只在 worker 內讀取（本單不涉及答案，見 §跨模組依賴）                                                                   |
| ADR-008                                                                                     | D2 後端與 worker 共用一個 image                                                              | worker 用到的套件宣告在後端同一份 `pyproject.toml`                                                                                                                |
| ADR-008                                                                                     | D10 worker 收到 SIGTERM 先做完手上的任務                                                     | 單一任務最長 300 秒，結束時連線要能正常釋放                                                                                                                       |
| ADR-008                                                                                     | D11 每日排程用獨立的 scheduler 容器                                                          | scheduler 只觸發、不拿資料庫設定；每日工作由 worker 執行，所以資料庫連線只落在 worker                                                                             |
| `docs/development/rules/backend-agent-rules.mdx`                                            | B3 session 的生命週期                                                                        | worker 一個 task 一個同步 session，用完就關；禁止在 Celery task 用 async engine；例外一律 rollback 並釋放連線                                                     |
| `docs/development/rules/backend-agent-rules.mdx`                                            | B4 交易的擁有層、B7 雙資料庫的測試要求、B10 設定與 secret                                    | 交易由 service 擁有；兩種資料庫都要測；URL 由同一份設定推導                                                                                                       |
| `docs/development/architecture.mdx`                                                         | §驅動與設定存放                                                                              | 同一層的 API 與 worker 用不同驅動：Lite 去掉 `+aiosqlite`；正式層推導 `postgresql+psycopg2://`；`worker` 掛載 `label-suite-data`                                  |
| `docs/diagrams/architecture/backend-modules.mdx`                                            | §已知限制，列「worker 的同步資料庫連線」                                                     | 現況寫「worker 目前沒有任何資料庫 session……第一個要讀寫資料庫的 task 才引入同步驅動與 session」，追蹤欄寫「第一個讀寫資料庫的 task 的 change」，本單合併後要更新  |
| `backend/app/core/db.py`                                                                    | `create_engine`、`create_sessionmaker`、`_enable_sqlite_foreign_keys`、`Base`、`UtcDateTime` | 現況只有 async engine；SQLite 連線開外鍵、正式層設連線逾時與 ping、兩層都 `hide_parameters`；`Base` 與 `UtcDateTime` 與驅動無關                                   |
| `backend/app/core/config.py`                                                                | `DatabaseSettings.async_database_url`、`WorkerSettings`                                      | `DATABASE_URL` 已正規化為 `postgresql+asyncpg://`；沒有同步 URL 的推導；worker 讀 `WorkerSettings`（繼承 `DatabaseSettings`），已具備資料庫設定                   |
| `backend/app/worker.py`                                                                     | 模組說明                                                                                     | worker 組裝點只讀 `WorkerSettings`；task 模組以字串登記在 `TASK_MODULES`，`app.core` 不匯入 task；功能單只改兩處登記                                              |
| `login-state-security` 的 `system-design.md`（遠端分支 `origin/feat/login-state-security`） | §依賴：worker 的同步資料庫連線                                                               | 第一個消費者 #726 要求的四項介面，見下表                                                                                                                          |

#726 對本單提出的四項需求（引自上列 system-design，函式名稱與簽章以本單合併後的程式為準）：

| #   | 需求                                                                                                                                                 | 本單對應                                |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- |
| R1  | 由 task 呼叫的 context manager，進入時給同步 `sqlalchemy.orm.Session`；SQLite 與 PostgreSQL 都能用；設定沿用 worker 既有的資料庫設定、不新增環境變數 | 需求目標 2、3                           |
| R2  | 交易由呼叫端控制：入口不自動 commit；例外時入口 rollback、關閉並釋放連線後往上丟                                                                     | 驗收條件 2（結束時釋放連線）、B3 例外欄 |
| R3  | SQLite 連線開 `PRAGMA foreign_keys=ON`；與 async 版共用 `Base` 與 `UtcDateTime`，時間比較在兩種驅動下行為相同                                        | 驗收條件 2（兩種資料庫）、B7            |
| R4  | `expire_on_commit=False` 或等效行為，讓一批 commit 之後還能讀上一批的計數                                                                            | 需求目標 3                              |

## 範圍

- 這次包含：
  - worker 端的同步資料庫連線與 session 入口（Lite 的 SQLite 與正式層的 PostgreSQL），設定沿用 `DatabaseSettings` 的推導，不新增環境變數
  - 同步驅動相依套件的宣告（用 `uv add`，宣告在 `backend/pyproject.toml`）
  - 兩種資料庫的測試：工作在 worker 內能讀寫、結束時釋放連線、例外時 rollback
  - 常駐文件更新：`backend-modules.mdx` §已知限制該列與相關段落；視需要更新 `architecture.mdx` §驅動與設定存放、`backend-agent-rules.mdx` B3 的「待建置」檢查方式
  - roadmap 的 `## 排序依據` 與決策紀錄同步（本單插入於 #726 之前，依 `AGENTS.md` Dependencies，同一張 PR 或下一張 PR 完成）
- 這次不包含：
  - 任何清除、保留、稽核或其他業務邏輯（由 #726、#757 等用到它的功能單實作）
  - 任何新的 Celery task 或每日工作的登記（本單不動 `DAILY_JOBS`；測試用的 task 只放測試目錄）
  - API 端（async）連線的行為變更
  - 新的環境變數、新的端點、畫面（無 ui-design 內容，無 API 契約變更）
  - 交易邊界與 repository／service 的設計（B4，屬各功能單）
  - Compose 的 worker 設定：現況 `docker-compose.yml` 與 `docker-compose.prod.yml` 的 `worker` 已有資料庫設定，Lite 的 `worker` 已掛 volume，本單只確認不需改

## 業務流程

不適用：本單沒有使用者可見的業務流程，`docs/specs/` 沒有對應規格，也就沒有規格書的「業務流程」章節可引用。下圖只是 worker 內一個工作使用資料庫連線的生命週期（需求依據是 B3 與 #726 的 R2），不是業務流程；細節留給 `system-design.md`。純基礎設施，不建議補進規格書。

```mermaid
flowchart LR
  A[每日排程或佇列交給 worker 一個工作] --> B[工作要求一個資料庫連線]
  B --> C[工作讀寫並自行決定何時確認交易]
  C --> D{工作是否出錯}
  D -- 否 --> E[關閉連線並釋放]
  D -- 是 --> F[放棄未確認的變更]
  F --> E
  E --> G{出錯?}
  G -- 否 --> H[工作結束]
  G -- 是 --> I[錯誤往上交給工作的呼叫端]
```

## 跨模組依賴

| 方向                        | 對象                                                                                                                                  | 關係                                                                                                                                                                                  |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 需先存在                    | `app/core/config.py` 的 `DatabaseSettings`／`WorkerSettings`                                                                          | 同步 URL 由同一份設定推導；`WorkerSettings` 已含資料庫設定，不新增環境變數（需求目標 2）                                                                                              |
| 需先存在                    | `app/core/db.py` 的 `Base`、`UtcDateTime`、外鍵 PRAGMA 的做法                                                                         | 同步版與 async 版共用 model 與時間型別；外鍵 PRAGMA 需在同步連線也開（R3）                                                                                                            |
| 需先存在                    | `app/worker.py` 組裝點與 `app/core/celery_app.py`                                                                                     | 本單不改 worker 核心登記方式；功能單只拿 session 就能用（需求目標 3）                                                                                                                 |
| 需先存在                    | `openspec/changes/archive/2026-11-30-daily-scheduler/`（archived，`openspec/specs/daily-scheduler`）                                  | 每日工作的執行環境：每日工作 idempotent、無參數、300 秒內結束；scheduler 容器不拿資料庫設定，所以連線只落在 worker                                                                    |
| 需先存在                    | `backend/migrations`（Alembic）與 `openspec/specs/database-migration`                                                                 | 同步連線讀寫的資料表由遷移建立；測試要有遷移後的 schema，兩種 dialect 都要                                                                                                            |
| 被依賴                      | #726（01-05 登入狀態與安全）：四支每日清除工作                                                                                        | blocked-by 本單；#726 的 `AccountRetentionService` 每批自己 commit（R2、R4）                                                                                                          |
| 被依賴                      | #757（稽核紀錄 model 與寫入函式）／稽核紀錄保留                                                                                       | 之後同樣會用 worker session；建議在 clarification 確認介面對它也夠用                                                                                                                  |
| 共用資料                    | 同一個資料庫與同一批資料表（`users`、登入狀態相關表等）                                                                               | worker 寫的資料 API 要讀得到：Lite 層共用 `label-suite-data` volume 的同一個 SQLite 檔（ADR-003 D7、architecture §驅動與設定存放）；兩個行程同時開同一個檔，並發寫入行為見待決問題 #3 |
| 共用規則                    | 入口契約（`app.worker` 與 `app/core` 的 `source_modules` 檢查）、`backend-code-boundaries`、`code-size-limits`                        | 新增的程式要落在 `app/core/` 內（`app.core` 不得匯入業務模組），且遵守檔案大小上限；細節由 sd 對照 `openspec/specs/backend-code-boundaries`                                           |
| 既有 capability             | `database-migration`、`runtime-config`、`daily-scheduler`、`mail-delivery`、`container-runtime`                                       | 預期只新增一個 capability（建議名稱 `worker-database`）；`runtime-config` 的「資料庫連線字串只接受 PostgreSQL」維持不變，同步 URL 只是從它推導                                        |
| 進行中的其他 change         | `openspec/changes/` 目前只有 `archive` 與本 change；遠端分支 `feat/login-state-security` 的 change `login-state-security`（尚未合併） | 無重疊；它只消費本單的介面，並在 `tasks.md` 把「介面缺項」記成阻擋，故本單的四項必須齊備                                                                                              |
| 測試答案外露（Hard Rule 6） | 本單不讀寫任何標準答案、不開放任何 annotator 可達的介面                                                                               | 無影響；只是提供通用連線。若日後讀測試集答案的 task 使用它，答案隔離仍由 `GroundTruthBarrier` 與授權規則負責，不在本單                                                                |
| 設定驅動（Hard Rule 5）     | 本單不含任務類型邏輯                                                                                                                  | 無影響                                                                                                                                                                                |

## 需求矛盾

1. **ADR 與現況的驅動說法不一致**（來源：`docs/development/architecture.mdx` §驅動與設定存放 vs `backend/app/core/config.py`）：文件寫 Lite「去掉 `+aiosqlite` 得到同步 URL」、正式層「推導出 `postgresql+psycopg2://`」，但 `DatabaseSettings` 目前只有 `async_database_url()`，`backend/pyproject.toml` 也沒有任何同步 PostgreSQL 驅動。這不是需求衝突，是「文件已預告、程式尚未落地」；psycopg2 或 psycopg 3 的選擇文件沒有定案，見待決問題 #1。
2. **「worker 一個 task 一個 session」與「交易由呼叫端控制、每批自己 commit」是否並存**（來源：`backend-agent-rules.mdx` B3 vs #726 system-design R2）：B3 說「一個 task 一個同步 session，用完就關」；#726 的每日工作每批自己 commit，但仍在同一個 session 內。兩者不矛盾（一個 session 內可多次 commit），僅需在規格中寫清楚；記入待決問題 #4 確認。
3. 除上述外，ADR-003 D7、ADR-008 D2／D10／D11、B3 與 #862 之間沒有互相衝突的條文。

## 待決問題

每題的「建議」是 sa 的看法，供 clarification 決定；本表沒有替需求做決定。

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 影響                                                                                                                                                                      | 狀態 |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 1   | 同步 PostgreSQL 驅動用 `psycopg2`（`psycopg2-binary`）還是 `psycopg`（v3）？（來源：`architecture.mdx` §驅動與設定存放寫 `postgresql+psycopg2://`，但 issue #862 §驗收條件 1 把驅動留給 clarification 定案；`backend/pyproject.toml` 目前兩者皆無）。建議：照文件用 `psycopg2-binary`，因為 image 共用且文件已寫明，換 v3 要同步改 `architecture.mdx` 與 B3 的說法                                                                                                 | 決定要 `uv add` 的套件、同步 URL 前綴與 image 是否要多裝系統函式庫；牽動 system-design、tasks、`architecture.mdx`／B3 的文字、CI 的相依套件掃描                           | 待決 |
| 2   | 同步 URL 的推導放在哪裡？建議新增 `DatabaseSettings.sync_database_url()`（與 `async_database_url()` 並列，由同一個 `DATABASE_URL`／`SQLITE_PATH` 推導），不新增環境變數。（來源：#862 §需求目標 2；`config.py` B10 單一設定類別）                                                                                                                                                                                                                                  | 決定 `config.py` 是否改動、`runtime-config` 規格是否需 delta；若選擇在 `db.py` 內以字串取代推導則 `config.py` 不動，但違反「URL 由同一份設定推導」的寫法                  | 待決 |
| 3   | Lite 層下 API（aiosqlite）與 worker（同步 sqlite3）同時寫同一個 SQLite 檔時，是否需要額外設定（例如 `busy_timeout`、WAL 模式、`check_same_thread`）？（來源：ADR-003 D7「Lite 層不建議給多人使用」、`architecture.mdx` 寫 worker 寫的資料 API 才讀得到；兩份文件都沒有寫鎖競爭的處理）。建議：同步連線設一個有界的 `busy_timeout`，不改 journal mode，並把「Lite 層 worker 與 API 同時寫入會短暫等待」寫進常駐文件；WAL 是否採用請維護者決定                       | 影響 session 入口的連線參數、並發測試是否要有、`backend-modules.mdx` 的文字；若選 WAL，會牽動 Alembic、備份與 volume 內多出的檔案                                         | 待決 |
| 4   | 入口形式與預設行為：一個 `contextmanager`、不自動 commit、例外 rollback 後往上丟，一個 task 開一次、可在其中多次 commit（R2），是否就是定案介面？另外是否要提供「測試用注入」的做法，讓工作可在不用真連線時換成測試資料庫？（來源：#726 system-design §依賴 R1 至 R4；B3 例外欄）。建議：照 R1 至 R4，不提供自動 commit 的變體；engine 與 sessionmaker 在 worker 行程中建立一次、跨 task 重用 engine 但不共用 session（B3 禁止的是共用 session，不是共用 engine）  | 決定 system-design 的元件清單與簽章、#726 能否直接消費；若缺 R1 至 R4 任一項，#726 的 `tasks.md` 會記成阻擋                                                               | 待決 |
| 5   | engine 的建立與釋放時機：worker 是 prefork 行程模型，engine 若在匯入 `app.worker` 時建立，會被子行程繼承（連線不可跨 fork 共用）；是延遲到第一次使用、還是在行程初始化的 Celery 訊號中建立並在行程結束時 `dispose()`？（來源：B3 禁止「把 session 存進模組層的全域變數」、`db.py` 模組說明「nothing here is a module-level global」、ADR-008 D10 warm shutdown）。建議：延遲建立、以行程為單位持有一個 engine，不放在模組層全域；細節留給 sd                       | 影響「結束時釋放連線」測試怎麼斷言（`pool` 的 checked-out 連線回 0、行程結束時 `dispose`）、`celery_app.py` 或 `worker.py` 是否要註冊訊號處理、與 B3 的「待建置」檢查方式 | 待決 |
| 6   | 常駐文件要改哪幾處、怎麼寫？`backend-modules.mdx` §已知限制「worker 的同步資料庫連線」這列在落地後要刪除還是改寫成已落地的說明（依常駐文件寫法：正文只寫現況、不出現 issue 編號，依據寫進「決策紀錄」）；`architecture.mdx` §驅動與設定存放與 B3 的檢查方式是否一併改。（來源：#862 §驗收條件 3；`backend-modules.mdx` §決策紀錄）。建議：刪除該列、在 §`core/` 各模組補一段同步 session 入口，並在決策紀錄新增一列；`architecture.mdx` 只在驅動選擇與文件不同時改 | 決定 technical-writer 任務的範圍；`docs/` 屬維護者的需求文件，但 `docs/diagrams/architecture/` 為常駐文件，本單的授權包含它，不含 `docs/specs/`                           | 待決 |
| 7   | roadmap 同步：本單插入於 #726 之前，要同步哪一份 roadmap 與哪幾列（`## 排序依據` 與決策紀錄）？本 sa 未找到 roadmap 檔的位置（來源：`AGENTS.md` §Dependencies；#862 §驗收條件 4）。建議：由 planner 在 `tasks.md` 列為一項，找不到檔案時記成阻擋並回報，不在本單自行建立                                                                                                                                                                                           | 影響 tasks 的文件任務與 PR 範圍；若順序沒有因本單而變（只是插入一張前置卡），可能不需同步                                                                                 | 待決 |
| 8   | 雙資料庫測試要用哪種「worker 內」環境：以 `CELERY_TASK_ALWAYS_EAGER` 在測試行程內執行，還是啟動真的 worker？另外 PostgreSQL 的整合測試依 ADR-003 D7 要用真的 PostgreSQL，CI 目前是否已提供。（來源：ADR-003 D7、B7、`config.py` 的 `celery_task_always_eager` 只允許 Lite；#862 §驗收條件 2）。建議：以直接呼叫 task 函式（或 eager）搭配兩種資料庫跑；PostgreSQL 沿用現有整合測試的做法                                                                           | 影響測試分層、CI 時間，以及是否「在 worker 內」的證明足夠；`config.py` 規定 eager 與 `DATABASE_URL` 不並存，所以 PostgreSQL 這一邊不能用 eager，需要直接呼叫              | 待決 |
| 9   | 測試中是否需要一個只存在於測試目錄的 task 來證明「在 worker 內讀寫」，還是直接以 session 入口測試即可？若要登記，如何避免登記到正式的 `TASK_MODULES`／`DAILY_JOBS`？（來源：`worker.py` 模組說明、#862 §驗收條件 2）。建議：測試 task 只放 `backend/tests/`，不登記到 `app/worker.py`                                                                                                                                                                              | 影響測試是否能算證明「worker 內」、入口契約檢查是否掃到測試碼                                                                                                             | 待決 |
