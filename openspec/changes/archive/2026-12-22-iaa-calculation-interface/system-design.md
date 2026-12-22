# System Design

本文件是 change `iaa-calculation-interface`（issue #767）的後端設計，脈絡基準是同目錄的 `system-analysis.md`。它的 12 個待決問題與本設計的 SD-1 至 SD-5 已在 [`clarification.md`](clarification.md) 收成 Q1–Q3 與「不需維護者決定的結論」，本設計照裁定寫；定案的重點見[§已定案的重點](#已定案的重點)。

本 change **沒有新增或修改任何端點**，`openapi.json` 與前端產生的 client 不變。它做五件事：

1. 定義計算介面：輸入是「一個試標回合的一種輸出類型」，輸出是一個確定結果，或丟出暫時性、永久性失敗
2. 提供替身，由新設定 `IAA_STAND_IN_ENABLED` 明確開啟（`clarification.md` Q1、Q2）
3. 提供排入、重試與派送三個 service 方法，給 #1147 呼叫（`clarification.md` 待決 3、4 的結論）
4. 背景計算與狀態推進，結果落在 `task_trial_iaa_result`（`clarification.md` 待決 5 的結論）
5. 每日工作把逾一小時沒結束的計算記為算失敗（`clarification.md` Q3）

## 分層與類別

### 元件清單

除了標明的檔案，都在 `backend/app/modules/task/`（`run` 組的表歸 `task`，見 `backend-modules.mdx` §預定模組與資料表歸屬）。沒有跨模組呼叫，**不加任何 `ignore_imports`**。

| 層                   | 元件                                                                           | 新增／修改 | 職責                                                                                                                                                                                                                                                                                                      |
| :------------------- | :----------------------------------------------------------------------------- | :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router               | —                                                                              | 無         | 本 change 沒有端點；第一個呼叫者是 #1147 的 service                                                                                                                                                                                                                                                       |
| 計算介面             | `iaa_calculation.py`                                                           | 新增       | Protocol `IaaCalculator`；值物件 `IaaRound`、`IaaRequest`、`IaaOutcome`、`IaaTicket`（放這裡，repository 與 service 才都能用，不違反 import-linter 的分層）；錯誤 `TransientIaaError`、`PermanentIaaError`；失敗代碼、task 名稱與 `iaa:<n>` 重試鍵                                                        |
| 計算介面             | `iaa_calculators.py`                                                           | 新增       | `IAA_CALCULATORS`（名稱 → 實作，本 change 是空的）與 `IaaCalculatorSelector(catalog, calculators, *, stand_in_enabled)`：依設定替每種輸出類型選實作；`selector_for(settings: WorkerSettings) -> IaaCalculatorSelector` 是 task 唯一呼叫的建構點，task 層的測試只換這一處，service 層的測試直接建 selector |
| 計算介面             | `iaa_stand_in.py`                                                              | 新增       | `StandInIaaCalculator`（Q2）                                                                                                                                                                                                                                                                              |
| 輸出類型名單         | `output_types.py` 的 `OutputTypeCatalog`                                       | 修改       | 讀 `output_types.json` 每一項的選填欄 `iaa_calculator`，加 `iaa_calculator(key) -> str \| None`。資料檔本 change 不改，八種都沒有這一欄                                                                                                                                                                   |
| Service（API 端）    | `service/iaa_schedule.py` 的 `IaaScheduleService`                              | 新增       | `request`、`retry` 只在呼叫端的交易裡寫，不 commit；`dispatch` 在呼叫端 commit 之後派送                                                                                                                                                                                                                   |
| Service（worker 端） | `service/iaa_computation.py` 的 `IaaComputationService`                        | 新增       | 開始、計算、完成、失敗；每一步自己一個交易                                                                                                                                                                                                                                                                |
| Service（worker 端） | `service/iaa_overdue.py` 的 `IaaOverdueService`                                | 新增       | 每日工作的規則（Q3）                                                                                                                                                                                                                                                                                      |
| Celery task          | `tasks.py`                                                                     | 新增       | `compute_round_iaa(submission_id)` 走 `scoring`；`fail_overdue_iaa_jobs()` 是每日工作，走 `default`                                                                                                                                                                                                       |
| Repository           | `repository/iaa_jobs.py`                                                       | 新增       | `AsyncIaaJobRepository`（request session）與 `IaaJobRepository`（worker session）；兩者共用同一組 SQL 建構函式，另放 repository 自己的值物件 `IaaRunRow`、`IaaJobValues`、`IaaJobContext`、`IaaResultValues`（`IaaJobContext` 只含純值，不含 ORM 物件）；做法同 `account` 的 `avatar_reclaims.py`         |
| Model                | `models/trial_iaa_results.py` 的 `TaskTrialIaaResult`                          | 新增       | 見[§資料模型異動](#資料模型異動)                                                                                                                                                                                                                                                                          |
| Model                | `Submission`、`TaskTrialRound`、`TaskRun`、`TaskRunCycle`、`TaskConfigVersion` | 沿用       | 只加寫入者，欄位不變                                                                                                                                                                                                                                                                                      |
| 組裝                 | `app/worker.py`                                                                | 修改       | `TASK_MODULES` 加 `app.modules.task.tasks`；`DAILY_JOBS` 加 `fail_overdue_iaa_jobs`                                                                                                                                                                                                                       |
| 組裝                 | `app/main.py`                                                                  | 修改       | import `app.modules.task.tasks`，讓 API 行程的 Celery app 認得這支 task。派送要拿到 task 物件：`send_task` 只送名稱，不理會 eager                                                                                                                                                                         |
| 共用                 | `app/core/config.py`                                                           | 修改       | `WorkerSettings.iaa_stand_in_enabled`（Q1）                                                                                                                                                                                                                                                               |
| 共用                 | `app/core/celery_app.py`                                                       | 修改       | 公開 `QUEUE_ERRORS`，由 `app/mail/service.py` 的私有 `_QUEUE_ERRORS` 移來                                                                                                                                                                                                                                 |
| 共用                 | `app/core/db.py`                                                               | 修改       | 公開 `dialect_insert`，由 `account` 的 `repository/avatar_reclaims.py` 移來                                                                                                                                                                                                                               |

**沿用的 `core/` 元件**：`worker_session`、`settings_of`、`QUEUE_SCORING`、`is_write_conflict`、`Clock`／`utc_now`、`Base`、`UtcDateTime`。

**新增共用元件前搜過什麼**：`on_conflict`、`dialect_insert` 全後端只有 `account` 在用；佇列連不上的例外集合只有 `app/mail/service.py` 有一份。兩者都要被第二個模組用到，而模組之間不得互相 import repository，所以移到 `core/`，不複製。

### 計算介面

```python
class IaaCalculator(Protocol):
    algorithm_version: str
    def calculate(self, db: Session, request: IaaRequest) -> IaaOutcome: ...
```

| 項目       | 約定                                                                                                                                                                                                     |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 輸入       | `IaaRequest`：`round`（任務、回合、執行、設定版本的識別）、`output_key`、`output_config`（凍結的設定片段，介面不解讀）                                                                                   |
| 讀作答     | 由實作以 `db` 自己讀，本 change 不提供讀作答的函式（#784）。實作只讀、不 commit。**不得讀標準答案**                                                                                                      |
| 確定結果   | `IaaOutcome(value, uncomputable_reason, input_digest)`：`value` 與 `uncomputable_reason` 恰好一個有值；`value` 必須是有限數，NaN 與無限大在建構時丟 `ValueError`；原因是 `^[a-z][a-z0-9_]{0,63}$` 的代碼 |
| 失敗       | 暫時性丟 `TransientIaaError(reason)`，永久性丟 `PermanentIaaError(reason)`；`reason` 同上格式。兩者沒有文字（`args` 是空的），做法同 `app/mail/errors.py`，Celery 的紀錄印不出內容                       |
| 不在介面裡 | 指標名稱、門檻、達標與否、小樣本旗標（#1115、#784）                                                                                                                                                      |

**選實作（Hard Rule 5）**：`IaaCalculatorSelector.for_output(output_key)` 依序判斷，程式裡沒有任何輸出類型的名字。

1. `IAA_STAND_IN_ENABLED` 為 `true`：一律回替身。不和真的算法混用，同一份結果才不會一半真一半假
2. 名單的 `iaa_calculator` 有值：回 `IAA_CALCULATORS` 裡同名的實作。名稱對不到實作時，import 階段就丟錯，服務起不來
3. 其他情況（沒有這一欄，或輸出類型不在名單裡）：丟 `PermanentIaaError("calculator_unavailable")`（Q1）

`iaa_calculator` 只回答「由哪個實作算」，不是指標或門檻登錄；那一份只由 #1115 建。

**替身**（Q2）：對任何輸出類型都回 `uncomputable_reason="stand_in"`、沒有數值，`algorithm_version` 固定 `stand-in/1`；`input_digest` 是回合、執行、設定版本識別與輸出類型的 SHA-256，不讀作答。需要數值的測試（#1147 的達標情境）自己實作 `IaaCalculator`，建一個 `IaaCalculatorSelector` 傳進 `IaaComputationService`（task 層則換掉 `selector_for`），不改替身。

**哪些輸出類型要算**（`clarification.md` 待決 8 的結論）：這次回合的 `task_run_cycle.config_version_id` 所指設定的 `outputs[]` 全部，依原順序。「永久沒有自動指標」的類型由 #784 依 #1115 的登錄在 `IaaComputationService` 的 `_outputs` 一處排除；排除後是空清單時直接算完，`per_output` 是空陣列。

### 類別圖

```mermaid
classDiagram
  direction LR
  class IaaScheduleService {
    <<新增 service/iaa_schedule.py>>
    -_db AsyncSession
    -_celery Celery
    -_clock Clock
    +request(task_id UUID, round_id UUID, membership_id UUID) IaaTicket
    +retry(task_id UUID, membership_id UUID) IaaTicket | None
    +dispatch(ticket IaaTicket) IaaDispatchStatus
  }
  class IaaTicket {
    <<新增 value object iaa_calculation.py>>
    +submission_id UUID
    +created bool
  }
  class IaaDispatchStatus {
    <<新增 StrEnum>>
    QUEUED
    ALREADY_REQUESTED
    QUEUE_UNAVAILABLE
  }
  class compute_round_iaa {
    <<新增 celery task tasks.py>>
    +compute_round_iaa(self Task, submission_id str) None
  }
  class fail_overdue_iaa_jobs {
    <<新增 celery task tasks.py>>
    +fail_overdue_iaa_jobs(self Task) None
  }
  class IaaComputationService {
    <<新增 service/iaa_computation.py>>
    -_db Session
    -_selector IaaCalculatorSelector
    -_clock Clock
    +run(submission_id UUID, celery_task_id str | None) IaaRunOutcome
    +fail(submission_id UUID, code str) bool
  }
  class IaaOverdueService {
    <<新增 service/iaa_overdue.py>>
    -_db Session
    -_clock Clock
    +run() IaaOverdueOutcome
  }
  class IaaCalculatorSelector {
    <<新增 iaa_calculators.py>>
    +IaaCalculatorSelector(catalog OutputTypeCatalog, calculators Mapping, stand_in_enabled bool)
    +selector_for(settings WorkerSettings) IaaCalculatorSelector$
    +for_output(output_key str) IaaCalculator
  }
  class IaaCalculator {
    <<新增 Protocol iaa_calculation.py>>
    +algorithm_version str
    +calculate(db Session, request IaaRequest) IaaOutcome
  }
  class StandInIaaCalculator {
    <<新增 iaa_stand_in.py>>
  }
  class IaaRequest {
    <<新增 value object>>
    +round IaaRound
    +output_key str
    +output_config Mapping
  }
  class IaaOutcome {
    <<新增 value object>>
    +value float | None
    +uncomputable_reason str | None
    +input_digest str
  }
  class OutputTypeCatalog {
    <<修改 output_types.py>>
    +iaa_calculator(key str) str | None
  }
  class AsyncIaaJobRepository {
    <<新增 repository/iaa_jobs.py>>
    +dry_run_of(task_id UUID, round_id UUID) IaaRunRow | None
    +latest_ended_round(task_id UUID) IaaRunRow | None
    +requeue_failed_round(round_id UUID) bool
    +next_attempt(run_id UUID) int
    +add_job(values IaaJobValues) IaaTicket
    +fail_job(submission_id UUID, from_statuses Collection~str~, code str, at datetime) bool
  }
  class IaaJobRepository {
    <<新增 repository/iaa_jobs.py>>
    +start(submission_id UUID, celery_task_id str | None, at datetime) bool
    +context(submission_id UUID) IaaJobContext | None
    +complete(context IaaJobContext, result IaaResultValues, at datetime) bool
    +fail_job(submission_id UUID, from_statuses Collection~str~, code str, at datetime) bool
    +overdue(before datetime, limit int) list~UUID~
  }
  class WorkerSettings {
    <<core/config.py 修改>>
    +iaa_stand_in_enabled bool
  }
  class Submission {
    <<model 沿用>>
    +id UUID
    +task_id UUID
    +task_run_id UUID
    +submitted_by_membership_id UUID
    +idempotency_key str
    +request_digest str
    +status str
    +celery_task_id str | None
    +failure_code str | None
    +created_at datetime
    +started_at datetime | None
    +finished_at datetime | None
  }
  class TaskTrialRound {
    <<model 沿用>>
    +id UUID
    +iaa_computation_status str
    +completed_at datetime | None
  }
  class TaskTrialIaaResult {
    <<新增 model>>
    +trial_round_id UUID
    +result_schema_version int
    +algorithm_version str
    +input_digest str
    +result_payload dict
    +computed_at datetime
  }
  IaaScheduleService --> AsyncIaaJobRepository
  IaaScheduleService ..> IaaTicket
  IaaScheduleService ..> IaaDispatchStatus
  IaaScheduleService ..> compute_round_iaa : apply_async(queue=scoring)
  compute_round_iaa --> IaaComputationService
  compute_round_iaa ..> WorkerSettings : settings_of(self.app)
  fail_overdue_iaa_jobs --> IaaOverdueService
  IaaComputationService --> IaaJobRepository
  IaaComputationService --> IaaCalculatorSelector
  IaaOverdueService --> IaaJobRepository
  IaaCalculatorSelector --> OutputTypeCatalog
  IaaCalculatorSelector ..> IaaCalculator
  StandInIaaCalculator ..|> IaaCalculator
  IaaCalculator ..> IaaRequest
  IaaCalculator ..> IaaOutcome
  AsyncIaaJobRepository ..> Submission
  AsyncIaaJobRepository ..> TaskTrialRound
  IaaJobRepository ..> Submission
  IaaJobRepository ..> TaskTrialRound
  IaaJobRepository ..> TaskTrialIaaResult
```

### 狀態

計算工作（`submission.status`）與回合（`task_trial_round.iaa_computation_status`）一起推進。前者的終態不會再變，所以它就是「這次嘗試還算不算數」的憑據。

```mermaid
stateDiagram-v2
  [*] --> 待算_未排入 : 回合發布
  待算_未排入 --> 待算_已排入 : request 建立 iaa#58;1（工作 pending）
  待算_已排入 --> 待算_計算中 : worker 開始（工作 running）
  待算_計算中 --> 待算_計算中 : 暫時性失敗，自動重試
  待算_計算中 --> 算完 : 結果、工作 done、回合 done 同一個交易
  待算_已排入 --> 算失敗 : 送不進佇列，或滿一小時
  待算_計算中 --> 算失敗 : 永久性失敗、重試用盡，或滿一小時
  算失敗 --> 待算_已排入 : retry 建立 iaa#58;n（新的工作）
  算完 --> [*]
```

讀的人這樣分辨（05-02 要分得出「已排入」與「正在算」）：

| 回合狀態  | 最新一份工作 | 意思                                      |
| :-------- | :----------- | :---------------------------------------- |
| `pending` | 沒有         | 回合還沒結束，**不能說成計算中**          |
| `pending` | `pending`    | 已排入                                    |
| `pending` | `running`    | 正在算，含等待自動重試                    |
| `done`    | `done`       | 算完；`task_trial_iaa_result` 必有一列    |
| `failed`  | `failed`     | 算失敗；沒有結果列，原因在 `failure_code` |

失敗代碼的固定字彙：

| `failure_code`           | 何時                                             | 自動重試 |
| :----------------------- | :----------------------------------------------- | :------- |
| `queue_unavailable`      | 送不進佇列：首次派送，或自動重試排不回佇列（Q3） | 否       |
| `calculator_unavailable` | 沒有可用的算法，也沒開替身（Q1）                 | 否       |
| `round_unavailable`      | 執行時查不到對得上的回合、執行或設定版本         | 否       |
| `retries_exhausted`      | 暫時性失敗用盡三次重試                           | 已用盡   |
| `overdue`                | 建立滿一小時沒有結束（Q3）                       | 否       |
| `internal_error`         | 沒預期到的例外；只在 log 記例外型別              | 否       |
| 實作給的 `reason`        | `PermanentIaaError`                              | 否       |

### 交易與並發

| 步驟           | 交易                                                                                      | 防重複                                                                                                                                                                                                              |
| :------------- | :---------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `request`      | 呼叫端的交易；不 commit                                                                   | 固定鍵 `iaa:1`，`ON CONFLICT DO NOTHING`；衝突時回既有工作、`created=False`。`request_digest` 是任務、回合、執行、設定版本識別與第幾次的 SHA-256                                                                    |
| `retry`        | 呼叫端的交易；不 commit                                                                   | `UPDATE 回合 SET pending WHERE status='failed'`，只有一個人改得到；沒改到的回 `None`                                                                                                                                |
| `dispatch`     | commit 之後呼叫；送不進佇列時自己開一個短交易並 commit                                    | 只把還是 `pending` 的工作改成 `failed`：訊息其實送達、worker 已開始時不蓋掉它                                                                                                                                       |
| worker 開始    | 短交易                                                                                    | `WHERE status IN ('pending','running')`；改不到就是過期的嘗試，記一行 log 後結束                                                                                                                                    |
| 計算           | 讀完輸入就算，不寫；讀完 `IaaJobContext` 後先 rollback 一次、算完進寫入前再 rollback 一次 | 結束讀取交易，計算期間不佔連線的交易。PostgreSQL 的 READ COMMITTED 讀取交易照樣佔著連線與快照；SQLite 的 pysqlite 預設不為 SELECT 開交易，所以不是 SQLite 的問題。測試斷言計算與完成開始時 session 都沒有開著的交易 |
| worker 完成    | 一個交易三個寫入                                                                          | 工作 `WHERE status='running'` → 回合 `WHERE status='pending'` → 結果 upsert；任何一個改不到就 rollback                                                                                                              |
| 失敗、每日工作 | 每份工作一個短交易                                                                        | 工作先改、改到了才改回合                                                                                                                                                                                            |

- **`request` 的前提**：回合屬於這個任務、有試標執行，而且呼叫端已在同一個交易寫好 `completed_at`。不符合是程式錯誤，丟 `ValueError`，不是使用者可修正的拒絕
- **一份回合最多一份沒結束的工作**：回合轉 `failed` 與工作轉 `failed` 同一個交易，而 `retry` 只從 `failed` 出發
- **鎖的順序**：接在既有順序之後，`submission` → `task_trial_round` → `task_trial_iaa_result`。`retry` 先改回合、再**新增**工作，不等任何既有的工作列，不會和它互相等待。worker 完成與失敗的第一個敘述都是寫入，SQLite 不會有「先讀後寫」升級鎖而立刻失敗的情況
- **退回草稿之後才結束的計算**照樣寫回自己的回合；本設計不讀也不寫 `task.status`

### 重試與逾時

照 B9 的既定數字，與寄信相同：最多重試三次、退避 60／180／540 秒；單次軟上限 270 秒、硬上限 300 秒。

- 暫時性：`TransientIaaError`、軟上限的 `SoftTimeLimitExceeded`、`is_write_conflict` 為真、SQLAlchemy 的 `OperationalError` 與 `InterfaceError`。重試期間工作維持 `running`、回合維持 `pending`
- 其他例外一律永久性，記 `internal_error`
- **重試排不回佇列**：`self.retry` 發佈失敗時 Celery 丟 `Reject(exc, requeue=False)`，原訊息被丟棄。`compute_round_iaa` 在 `self.retry` 外接住 `celery.exceptions.Reject`，以新的 session 呼叫 `fail(submission_id, "queue_unavailable")`，`from_statuses` 含 `running`，才不會讓回合停在「計算中」到隔天。這一步也寫不進去時，只留一行 `ERROR`，由每日工作收尾；之後才送達的舊訊息會看到 `failed`，記為 stale 結束
- 重試用盡而且資料庫還是連不上時，`fail` 自己也寫不進去：只留一行 `ERROR`，由每日工作收尾
- 硬上限、行程被殺或 Redis 掉訊息時沒有程式能寫狀態，同樣由每日工作收尾
- `ignore_result=True`：結果只在資料庫，不進 result backend

### 兩種資料庫層與兩種佇列模式

|            | 真佇列（兩層 Compose）                                                         | 行程內執行（`CELERY_TASK_ALWAYS_EAGER=true`，只有 Lite 層）                           |
| :--------- | :----------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ |
| `dispatch` | 直接 `apply_async(queue="scoring", task_id=<submission_id>)`，送完就回         | 以 `asyncio.to_thread` 執行，回來時已算完或算失敗；重試立刻重跑，看不到退避           |
| 資料庫     | worker 用同步 session；SQLite 與 API 搶寫入鎖時最多等 5 秒，等不到算暫時性失敗 | 同一個 SQLite 檔、另一條連線。呼叫端必須已 commit，否則 task 查不到工作列並等自己的鎖 |
| 每日工作   | `scheduler` 觸發                                                               | 沒有觸發者，以 `run_daily_jobs --job fail_overdue_iaa_jobs` 手動執行                  |

### 設定

| 環境變數                     | 層     | 預設    | 規則                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :--------------------------- | :----- | :------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `IAA_STAND_IN_ENABLED`（Q1） | worker | `false` | 布林。有設 `DATABASE_URL`（正式層）而為 `true` 時 `ConfigError`，API、worker 與 beat 都拒絕啟動，比照 `RESEND_API_BASE_URL`。Lite 層的 `docker-compose.yml` 以 `${IAA_STAND_IN_ENABLED:-false}` 傳給 `backend` 與 `worker`，不傳給 `scheduler`（它只有三個環境鍵）；正式層的 `docker-compose.prod.yml` 不傳它，主機環境裡的值在那裡被忽略。`.env.example` 寫 `false`（Lite Compose 從它複製出的 `.env` 執行，預設關閉），要用時自己改成 `true`；本機開發的行程與 `e2e/playwright.config.ts` 設為 `true` |

所以在 #784 完成之前：Lite 層的 Compose 把 `IAA_STAND_IN_ENABLED` 設為 `true` 才能走過「等待 IAA 確認」，結果都是「無法計算」（`stand_in`）；沒設的 Lite 層與正式層，試標回合落在算失敗、代碼 `calculator_unavailable`，不自動重試。正式層（`docker-compose.prod.yml`）不傳入這個變數，主機環境裡的值在容器裡看不到，會被忽略；只有行程自己的環境同時有這個變數為 `true` 與 `DATABASE_URL` 時，才會拒絕啟動。

### log

沿用一行 `key=value`。logger `app.modules.task.iaa` 只寫 `iaaJob`（工作識別）、`outcome`（`queued`、`queue_unavailable`〔含自動重試排不回佇列〕、`stale`、`done`、`retry`、`failed`）、`attempt`、`reason`、`excType`；每日工作寫 `iaaOverdue failed=<n> complete=<布林>`。不寫任務、成員、作答、設定內容、數值與例外文字。

## 關鍵情境

本單沒有對應的規格頁驗收標準，下列名稱由 `specs` 沿用。沒有端點，所以圖止於 service 或 task 結束；「呼叫端」在本 change 是測試，之後是 #1147 的 service（待決 3 的結論：本單驗入口之後的全部）。

### Scenario: 試標完成時排入計算，結果與算完同時生效

```mermaid
sequenceDiagram
  participant C as 呼叫端 service（#1147）
  participant S as IaaScheduleService
  participant R as AsyncIaaJobRepository
  participant DB
  participant Q as 佇列 scoring
  participant T as compute_round_iaa
  participant W as IaaComputationService
  participant K as IaaCalculator
  C->>DB: 任務轉等待 IAA 確認、寫 completed_at（呼叫端的交易）
  C->>S: request(task_id, round_id, membership_id)
  S->>R: dry_run_of、add_job(iaa:1)
  R->>DB: INSERT submission ON CONFLICT DO NOTHING
  S-->>C: IaaTicket(created=True)
  C->>DB: COMMIT
  C->>S: dispatch(ticket)
  S->>Q: apply_async(submission_id)
  S-->>C: QUEUED
  Q->>T: submission_id
  T->>W: run(submission_id, celery_task_id)
  W->>DB: 工作轉 running，COMMIT
  W->>DB: 重新讀回合、執行、凍結的設定
  loop 每一種輸出類型
    W->>K: calculate(db, request)
    K-->>W: 數值，或無法計算加原因
  end
  W->>DB: 工作 done、回合 done、結果 upsert
  W->>DB: COMMIT（三者同時生效）
  W-->>T: done
```

### Scenario: 同一回合重複觸發只排入一次

```mermaid
sequenceDiagram
  participant C as 呼叫端 service
  participant S as IaaScheduleService
  participant DB
  C->>S: request(同一回合)
  S->>DB: INSERT submission(iaa:1) ON CONFLICT DO NOTHING
  DB-->>S: 0 列
  S->>DB: 讀既有的工作
  S-->>C: IaaTicket(created=False)
  C->>DB: COMMIT
  C->>S: dispatch(ticket)
  S-->>C: ALREADY_REQUESTED（不碰佇列）
```

### Scenario: 送不進佇列時立即記為算失敗

（Q3）

```mermaid
sequenceDiagram
  participant C as 呼叫端 service
  participant S as IaaScheduleService
  participant Q as 佇列 scoring
  participant DB
  C->>DB: COMMIT（任務已轉等待 IAA 確認）
  C->>S: dispatch(ticket)
  S->>Q: apply_async
  Q-->>S: QUEUE_ERRORS（數秒內）
  S->>DB: 工作 pending → failed(queue_unavailable)、回合 → failed
  alt 寫入成功
    S->>DB: COMMIT
  else 資料庫也寫不進去（SQLAlchemyError、OSError、TimeoutError）
    S->>S: rollback，記一行 ERROR；由每日工作收尾
  end
  S-->>C: QUEUE_UNAVAILABLE（不丟例外，任務狀態不倒退）
```

### Scenario: 暫時性失敗自動重試，用盡後記為算失敗

```mermaid
sequenceDiagram
  participant Q as 佇列 scoring
  participant T as compute_round_iaa
  participant W as IaaComputationService
  participant DB
  Q->>T: submission_id
  T->>W: run
  W-->>T: 暫時性失敗（rollback，沒有寫任何結果）
  alt 重試次數小於 3
    T->>Q: self.retry(countdown=60、180、540)
    alt 發佈成功
      Note over DB: 工作仍是 running、回合仍是 pending
    else 發佈失敗（Celery 丟 Reject，原訊息已丟棄）
      T->>W: fail(submission_id, queue_unavailable)，新的 session，from_statuses 含 running
      W->>DB: 工作 failed、回合 failed，COMMIT
      Note over T: 這一步也寫不進去：記一行 ERROR，由每日工作收尾
    end
  else 已用盡
    T->>W: fail(submission_id, retries_exhausted)
    W->>DB: 工作 failed、回合 failed，COMMIT
  end
```

### Scenario: 沒有可用的算法時記為算失敗

（Q1）

```mermaid
sequenceDiagram
  participant T as compute_round_iaa
  participant W as IaaComputationService
  participant X as IaaCalculatorSelector
  participant DB
  T->>W: run
  W->>X: for_output(output_key)
  X-->>W: PermanentIaaError(calculator_unavailable)
  W-->>T: 永久性失敗
  T->>W: fail(submission_id, calculator_unavailable)
  W->>DB: 工作 failed、回合 failed，COMMIT（不重試、不寫結果）
```

### Scenario: 計算失敗後重新排入，同時按兩次只排入一次

（`clarification.md` 待決 4、9 的結論）

```mermaid
sequenceDiagram
  participant A as 呼叫端 A
  participant B as 呼叫端 B
  participant S as IaaScheduleService
  participant DB
  A->>S: retry(task_id, membership_id)
  B->>S: retry(task_id, membership_id)
  S->>DB: A：最新一個已結束的回合 failed → pending（1 列）
  S->>DB: A：INSERT submission(iaa:2)
  S-->>A: IaaTicket(created=True)
  A->>DB: COMMIT
  S->>DB: B：failed → pending（0 列）
  S-->>B: None，沒有可重試的回合
  A->>S: dispatch(ticket)
```

### Scenario: 過期的嘗試不覆蓋目前狀態

```mermaid
sequenceDiagram
  participant T1 as 舊的嘗試（iaa:1）
  participant W as IaaComputationService
  participant DB
  Note over DB: iaa:1 已因逾時記為 failed；iaa:2 已排入，回合 pending
  T1->>W: 算完，寫入結果
  W->>DB: UPDATE submission(iaa:1) done WHERE status='running'
  DB-->>W: 0 列
  W->>DB: ROLLBACK（回合與結果都不動）
  W-->>T1: stale
```

### Scenario: 逾一小時沒有結束的計算由每日工作記為算失敗

（Q3）

```mermaid
sequenceDiagram
  participant Beat as scheduler
  participant T as fail_overdue_iaa_jobs
  participant O as IaaOverdueService
  participant DB
  Beat->>T: 每日觸發（queue=default）
  T->>O: run()
  O->>DB: 讀 pending、running 且 created_at 滿一小時的試標工作（依 created_at、id，最多 500 份）
  loop 每一份
    O->>DB: 工作 → failed(overdue)、回合 pending → failed，COMMIT
  end
  O-->>T: 份數、是否做完
```

每份各自 commit；一份寫入失敗就 rollback、留給下一次，並繼續處理其餘，這一次的 `complete` 為 false。重跑只會看到還沒結束的工作，所以冪等。超過 500 份時隔天接著做。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`docs/development/architecture.mdx`、`docs/development/rules/backend-agent-rules.mdx`

| 節                                          | 異動     | 摘要                                                                                                                                                                                                                      |
| :------------------------------------------ | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backend-modules.mdx` §task › 試標 IAA 計算 | 新增     | 分層表、Class Diagram、主要情境、失敗代碼、狀態的讀法                                                                                                                                                                     |
| 同上 §設定                                  | 新增一列 | `IAA_STAND_IN_ENABLED`                                                                                                                                                                                                    |
| 同上 §每日排程                              | 修改     | 業務的每日工作加 `task` 的 `fail_overdue_iaa_jobs`                                                                                                                                                                        |
| 同上 §已知限制                              | 新增一列 | 沒有真正的算法；鎖的順序加三張表                                                                                                                                                                                          |
| 同上 §決策紀錄                              | 新增一列 | 規劃狀態，實作後校正                                                                                                                                                                                                      |
| `architecture.mdx` §非同步任務              | 補一段   | 試標 IAA 與通用流程的差異：系統觸發、不讀標準答案（需求矛盾 5）                                                                                                                                                           |
| `backend-agent-rules.mdx` B4、B9            | 各補一句 | B4：試標 IAA 送不進佇列即記為算失敗，滿一小時未結束由每日工作收尾（SD-1、Q3）；B9：重試後按的人失去角色不取消計算，task 重查工作狀態、回合、執行與設定版本（SD-2）。由 `[@technical-writer]` 在實作的 PR 寫入，本階段不改 |

沒有端點與錯誤碼異動，所以不改 `error-codes.mdx` 與 `endpoint-authorization.mdx`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                               | 異動                                              | 欄位／索引                                                                                              | 波及的表（依字典 FK 與被參照）          | Alembic migration 可逆                                                                                        | SQLite 與 PostgreSQL 的差異                                                                                |
| :------------------------------- | :------------------------------------------------ | :------------------------------------------------------------------------------------------------------ | :-------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------- |
| `task_trial_iaa_result`          | 新表落地，六欄同字典；`result_payload` 改 `jsonb` | PK 兼 FK `trial_round_id` → `task_trial_round.id` CASCADE；CHECK `result_schema_version >= 1`；不加索引 | 只指向 `task_trial_round`，沒有表參照它 | 結構可逆：`downgrade` 只 `DROP TABLE`。**結果內容不還原**，已是 `done` 的回合會沒有結果列，再升版也不會自己補 | `JSON(none_as_null=True)` 加 `JSONB` variant，SQLite 是 JSON 文字；upsert 走各自的 `ON CONFLICT`；其餘相同 |
| `submission`、`task_trial_round` | 只加寫入者                                        | 沒有                                                                                                    | —                                       | 沒有 migration                                                                                                | `UPDATE … WHERE status` 兩邊同義；PostgreSQL 鎖列，SQLite 鎖整個檔案                                       |

- 一個 revision，接在目前的 head `cb38db9c3dd0` 之後，不改既有的表、不寫資料。升版當下沒有任何試標回合，不需要回填
- 不替每日工作加索引：一個回合一份工作，`submission` 的列數等於回合數加重試次數
- **字典更正**（system-analysis 需求矛盾 2、3；`clarification.md` 待決 10 的結論）：§IAA 的兩套東西 的分界改為「逐回合的 IAA 結果」與「05-02 的其餘統計」；IAA 結果是**離開**「等待 IAA 確認」的前提，不是轉入的前提；逐型 IAA 讀保存的結果
- 字典 §待決 第 4 列（觸發成員）已移除：觸發成員記完成最後一個收尾動作的人，人工重試記按下的專案負責人，欄位維持必填（`clarification.md` 待決 9），結論寫在字典 `submission` 的「寫入者」列
- `pnpm check:er` 已通過；表、欄與單欄 FK 的數目不變（48、407、47）。revision 編號與已落地張數由 `dba` 在實作時補

## 給使用者的介面說明

三處 `core/` 異動。前端沒有任何檔案要改，但它們屬於 `AGENTS.md` Dispatch 所列的共用層，並行派工時要知道。

|                | `WorkerSettings.iaa_stand_in_enabled`                    | `celery_app.QUEUE_ERRORS`                                                                      | `db.dialect_insert(session, model)`                                          |
| :------------- | :------------------------------------------------------- | :--------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| 例外歸類       | 設定不合法丟 `ConfigError`：部署者可修正，只在啟動時發生 | 只是例外型別的 tuple，本身不丟。接到代表佇列故障，屬伺服器故障                                 | 不支援的資料庫丟 `RuntimeError`：組裝錯誤，屬伺服器故障                      |
| 同步或 async   | 讀屬性                                                   | 用在 `except`；`apply_async` 會阻塞數秒，非 eager 時直接呼叫、eager 時放進 `asyncio.to_thread` | 同步、不做 I/O，只回敘述物件；同步與非同步 session 都收                      |
| 誰重試或清理   | 部署者改設定後重啟                                       | 呼叫端；`MailService` 轉成自己的錯誤，`IaaScheduleService` 記為算失敗                          | 呼叫端擁有交易                                                               |
| 生命週期與邊界 | 行程啟動時讀一次；API 與 worker 各讀各的                 | 模組常數                                                                                       | 敘述用在同一個 session 的 dialect，不跨資料庫                                |
| 下一個呼叫者   | `compute_round_iaa` 以 `settings_of(self.app)` 讀        | #1147 不直接用，經 `dispatch`                                                                  | `repository/iaa_jobs.py`；`account` 的兩個既有呼叫點改 import 路徑，行為不變 |

模組內給 #1147 的用法：

```python
ticket = await iaa.request(task_id, round_id, membership_id)  # in the transition's transaction
await db.commit()
await iaa.dispatch(ticket)  # never raises: queue errors (QUEUE_ERRORS) and database errors (SQLAlchemyError, OSError, TimeoutError) are logged and returned as a status
```

`retry` 回 `None` 代表沒有可重試的回合，由 #1147 轉成它自己的錯誤碼。`dispatch` 漏呼叫時，工作會停在 `pending`，由每日工作在一小時後收尾。

## 權限檢查點

| 位置                         | 檢查                                                                                                                                                           | 誰    |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---- |
| 端點                         | 無。本 change 沒有使用者能到達的入口                                                                                                                           | —     |
| `IaaScheduleService.request` | 不做授權：由系統在試標完成時觸發，`membership_id` 只供追溯（`clarification.md` 待決 9）；同任務由複合 FK 保證                                                  | 系統  |
| `IaaScheduleService.retry`   | 不做授權，只驗「最新一個已結束的回合是算失敗」。「只有專案負責人」由 #1147 的端點掛 `require_permission` 擋；系統管理員沒有任務角色時同樣不行（03-03 第 8 條） | #1147 |
| `compute_round_iaa`          | 重新查證工作狀態、任務、回合、執行與凍結的設定版本。不重查觸發者的角色，見技術待決 SD-2                                                                        | 系統  |

**測試集答案隔離（Hard Rule 6）**：

- 標記員能到達的端點一個都沒有增加，既有端點也不讀 `submission`、`task_trial_iaa_result` 或回合的計算狀態
- 介面沒有標準答案的參數；本 change 的查詢不碰 `dataset_item_private`，也不讀 `annotation_record`
- 結果、失敗代碼、摘要、佇列訊息與 log 都不含作答內容；佇列訊息只有工作識別
- 測試斷言匯出的 OpenAPI 沒有新增路徑，而且沒有任何 `iaa` 欄位

**權限上限**：沒有新的鍵或格，沒有超出 PRD §權限矩陣。

## 已定案的重點

下列各點已由 [`clarification.md`](clarification.md) 裁定（Q 為維護者逐題裁定，其餘為「不需維護者決定的結論」），本設計照它寫：

- 替身只在明確開啟時使用，預設關閉；只限本機開發、E2E 與 Lite 層，有設 `DATABASE_URL` 時開啟會拒絕啟動（Q1）
- 替身對每種輸出類型回「無法計算」，原因 `stand_in`，識別 `stand-in/1`，不給數值（Q2）
- 送不進佇列即記為算失敗；建立滿一小時還沒結束的，由每日工作記為算失敗（Q3）
- 本單驗入口之後的全部，完整串接移交 #1147（試標完成條件與「IAA 還在算或算失敗」屬任務狀態，不屬 #1146 的試標回合與資料隔離）；兩顆重試按鈕是同一個動作，本單只做規則（待決 3、4）
- `task_trial_iaa_result` 在本單落地；算完的回合不提供重算，替身的結果由 #784 重新排入（待決 5、7）
- 觸發成員記完成最後一個收尾動作的人，人工重試記按下的專案負責人，欄位維持必填（待決 9）
- 逐型 IAA 報告讀保存的結果，其餘統計即時計算（待決 10）；序列標註的排除名單由 #1115 登錄、#784 接上（待決 8）；03-03 補流程與被移除的標記員不影響後端（待決 11、12）

## 技術待決問題（SD）

| #    | 問題                                                                                                       | 建議                                                                                                                                                                                       |
| :--- | :--------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SD-1 | B4 寫「派送失敗由狀態欄留在待派送，由排程補送或人工重送」，Q3 的裁定是立即記為算失敗、由人工重試，字面不同 | 已定案（Q3）：待派送與計算中在畫面上分不開，使用者會沒有按鈕可按。由 `[@technical-writer]` 在同一個 PR 的 B4 補一句 IAA 的寫法                                                             |
| SD-2 | B9 要求 task 重新查權限。重試之後、執行之前，按下的人可能失去專案負責人角色                                | 不取消計算：它是系統對回合做的事，結果不回給觸發者，取消只會讓回合卡住。B9 要補一句說明，與 SD-1 同一處處理                                                                                |
| SD-3 | Lite 層的 Compose 要不要能開替身                                                                           | 已定案（Q1）：要。`docker-compose.yml` 傳給 `backend` 與 `worker`、預設 `false`；`docker-compose.prod.yml` 不傳。用 Compose 試用的人在 `.env` 打開後能走完流程，正式環境不會把替身當成算法 |
| SD-4 | 真正的算法上線後，`scoring` 排隊可能超過一小時，還沒開始的工作會被每日工作判失敗                           | 接受：重試不會產生第二份結果。每日只檢查一次，實際碰到的機會低；#784 量過耗時後再調整                                                                                                      |
| SD-5 | 單一算法實作讀大量作答時的一致性與耗時                                                                     | 回合已結束、作答不再變動，不需要快照交易。查詢數與 270 秒的關係由 #784 量測                                                                                                                |
