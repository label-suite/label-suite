# System Design

本 change 是共用基礎設施，沒有任何對外端點，所以「分層」不是 Router → Service → Repository，而是**觸發者 → 佇列 → worker → 已登記的每日工作**。下文照範本章節寫：類別圖畫這次新增或修改的類別，關鍵情境畫到「worker 執行完、留下紀錄」為止（本案沒有 HTTP 回應可畫）；部署、測試與待決另立章節放在範本四節之後。

排程元件依 [ADR-008 的 D7](../../../docs/development/adr/008-deployment-and-operations.mdx#d7-稽核保留至少一個曆年刪除請求就地匿名化同一列)（「每天跑一次（Celery beat）」）**視為已決**：本文只設計 Celery beat 的放法與接法，不再比較 cron、APScheduler 之類的替代品。

> 維護者已在 2026-11-30 裁定 system-analysis 待決 #1、#3、#4、#5、#15 與需求矛盾 C1，技術題 T1–T9（含預設觸發時刻 `18:00` UTC）照本文建議採用；裁定內容見 §裁定紀錄。下文各節都是定案後的設計。

## 分層與類別

### 元件清單

| 元件                                     | 位置                             | 新增／修改／沿用                  | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :--------------------------------------- | :------------------------------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `WorkerSettings`                         | `app/core/config.py`             | **修改**（沿用既有設定入口，B10） | 新增 `daily_jobs_utc_time`（環境變數 `DAILY_JOBS_UTC_TIME`，`HH:MM`，以 UTC 計，預設見待決 T2）；驗證失敗走既有的 `ConfigError`，只點名變數、不回顯值                                                                                                                                                                                                                                                                                                                                                         |
| `config_shapes.py`                       | `app/core/config_shapes.py`      | **修改**（沿用）                  | 加 `is_plain_utc_time(value) -> bool`，只回真假，與既有 `is_plain_redis_url` 同一種寫法                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `create_celery_app`                      | `app/core/celery_app.py`         | **修改**（沿用）                  | 明寫 `timezone="UTC"`、`enable_utc=True`、`beat_max_loop_interval=60`（讓存活心跳至少每分鐘更新一次）；**仍不 import 任何 task**，也不帶 `beat_schedule`（排程表由組裝點帶入，與 `include` 同一個做法）                                                                                                                                                                                                                                                                                                       |
| `Clock`、`utc_now`                       | `app/core/clock.py`              | **沿用**（B13）                   | 每日排程判斷「現在幾點」的唯一來源：傳進 `crontab(nowfun=...)`，測試換成假時鐘                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `configure_logging`、`KeyValueFormatter` | `app/core/log_config.py`         | **沿用**                          | beat 與 worker 都經 Celery 的 `setup_logging` signal 用同一套一行 `key=value` 格式                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `app/scheduler/`（新頂層套件）           | `app/scheduler/__init__.py`      | **新增**                          | 每日排程這項共用基礎建設的入口套件（[ADR-003 的 D15](../../../docs/development/adr/003-backend-architecture.mdx#d15-共用基礎建設的-celery-task-落在它的入口套件)「共用基礎建設的 task 落在它的入口套件」）；不得 import `app.modules`                                                                                                                                                                                                                                                                         |
| `DailyJob`                               | `app/scheduler/jobs.py`          | **新增**                          | 一支每日工作的登記資料（凍結的 dataclass）：`name`、`task`（Celery 註冊名稱字串）、`soft_time_limit`、`time_limit`；建構時驗證名稱格式與上限。登記的 task 必須 `ignore_result=True`（不寫 result backend；組裝點的測試逐支檢查）                                                                                                                                                                                                                                                                              |
| `build_beat_schedule`                    | `app/scheduler/jobs.py`          | **新增**                          | 把 `DailyJob` 清單與觸發時刻轉成 Celery 的 `beat_schedule`：每支一個 `crontab(hour, minute, nowfun=clock)`、`options={"queue": "default", "soft_time_limit": ..., "time_limit": ...}`；名稱重複就丟 `ValueError`                                                                                                                                                                                                                                                                                              |
| `LabelSuiteScheduler`                    | `app/scheduler/beat.py`          | **新增**                          | `celery.beat.PersistentScheduler` 的子類：在 `setup_schedule()`（不是 `__init__`）寫一行「每日排程已啟用」的 log（時刻與已登記的工作名稱）；每次 `tick` 更新存活心跳檔，供容器健康檢查讀                                                                                                                                                                                                                                                                                                                      |
| `install_daily_job_log`                  | `app/scheduler/observability.py` | **新增**                          | 接 Celery 的 `task_prerun`、`task_success`、`task_retry`、`task_failure` signal，只對已登記的每日工作各寫一行固定欄位的 log；工作本身不必自己寫，登記了就被記錄（待決 #5、#15 裁定 (a)）。同時在 `celery.app.trace` 與 `celery.beat` 兩個 logger 裝一個 logging filter：Celery 自己對已登記每日工作寫的失敗與重試紀錄（`celery.app.trace` 的 `raised unexpected: …`、`retry: …`，`celery.beat` 的 `Message Error: …` 與堆疊）改寫成只剩例外型別、去掉 `exc_info` 與訊息裡的例外文字，避免例外內容進 log（S9） |
| `daily_heartbeat`                        | `app/scheduler/tasks.py`         | **新增**                          | 示範用的每日工作（`ignore_result=True`、不重試）：不收參數、不開資料庫、不碰業務模組，只寫一行 `INFO`，證明「beat → Redis → worker」這條鏈每天通過一次；部署者也用它確認排程活著                                                                                                                                                                                                                                                                                                                              |
| `TASK_MODULES`、`DAILY_JOBS`             | `app/worker.py`                  | **修改**                          | 組裝點：`TASK_MODULES` 加 `app.scheduler.tasks`；新增 `DAILY_JOBS` 清單（目前只有 `daily_heartbeat`），以 `build_beat_schedule` 寫進 `celery_app.conf.beat_schedule`，`beat_scheduler` 指向 `LabelSuiteScheduler`，並呼叫 `install_daily_job_log`                                                                                                                                                                                                                                                             |
| `run_daily_jobs`                         | `app/scripts/run_daily_jobs.py`  | **新增**（待決 #4 裁定 (c)）      | 命令列工具：立即觸發全部或指定的每日工作；`app.worker` 在 `main()` 內的 try 裡才 import，設定不合法時以結束碼 2 結束、不印堆疊；送出時帶 `DailyJob` 的時間上限與 `queue=default`；容器裡排進佇列由 worker 執行，`CELERY_TASK_ALWAYS_EAGER=true` 時先 `import_default_modules()` 再在指令自己的行程內執行                                                                                                                                                                                                      |
| 啟動標示                                 | `app/main.py` 的 `create_app`    | **修改**（待決 #4 裁定 (c)）      | `celery_task_always_eager` 為 true 時寫一行 `WARNING`：這個執行方式沒有每日觸發者                                                                                                                                                                                                                                                                                                                                                                                                                             |

新增共用元件前搜過的地方（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：`backend-modules.mdx` 的 §`core/` 各模組與 §背景工作與寄信（沒有任何排程、心跳或 task signal 的元件）；`backend/app/` 全文搜 `beat`、`crontab`、`schedule`、`signals.task_`（只有 `celery_app.py` 接 `setup_logging`）；`backend/tests/support/`（`PublishSpy` 可直接沿用來攔截 beat 的發布，見 §測試）。結論：設定、Celery app、時鐘、log 格式都擴充既有檔案；排程登記與 beat 子類沒有可擴充的現成元件，才新開 `app/scheduler/`。

### 為什麼是新頂層套件 `app/scheduler/`（待決 #6 的技術部分）

| 選項                                                              | 代價                                                                                                                           | 結論                                                                                                   |
| :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| A 新頂層套件 `app/scheduler/`，登記清單留在組裝點 `app/worker.py` | 多一個頂層套件，要同步 import 契約（見下）；ADR-003 D15「什麼情況要重新討論」第 1 條被觸發，要在 D15 確認 `include` 做法仍適用 | **建議**：照 D15 已決的做法（共用基礎建設的 task 在它自己的套件、由組裝點登記），不必改 ADR 的決定本身 |
| B 全部放 `app/core/`（含 `daily_heartbeat` task）                 | core 從此有 Celery task，與 `celery_app.py`「core 不含 task」的慣例和 D15 的決定文字相反，要改 ADR                             | 不建議                                                                                                 |
| C 示範工作只放在測試裡，正式程式不登記任何每日工作                | 實作最少；但正式部署沒有「排程每天確實跑了」的證據，待決 #15 的可見性要另想辦法                                                | 不建議                                                                                                 |

選 A 時 import 契約要同步：`app.scheduler` **不是**包第三方套件的入口（它不擁有 B12 單一入口清單裡的任何套件），所以不登記進 `ENTRY_TOP_LEVEL_PACKAGES`，而是**加進三條入口契約的 `source_modules`**（`Mail only through its entry`、`OIDC only through its entry`、`Outbound HTTP only through its entry`），比照 `app.worker`；另加一條比照寄信的依賴方向契約 `Scheduler entry does not import modules`（`source_modules = ["app.scheduler"]`、`forbidden_modules = ["app.modules"]`），讓排程與示範工作在 import 圖上到不了業務資料與測試集答案（Hard Rule 6）。`tests/unit/import_tree.py` 的 `build_tree` 要寫出 `app/scheduler/__init__.py`，`test_layer_boundaries.py` 的契約數量與名稱集合要跟著加一條。

「功能只要登記一支工作，不必改排程核心」的落點（待決 #6，照本文採用）：消費者的 change 只改組裝點兩處——`TASK_MODULES` 加自己的 task 模組、`DAILY_JOBS` 加一列 `DailyJob(name=..., task=...)`；`app/scheduler/` 與 `app/core/` 都不動。業務的每日工作仍落在 `app/modules/<module>/tasks.py`（B9 適用路徑），組裝點只以字串引用 task 名稱，不 import 業務模組，所以**不需要任何 `ignore_imports`**。

### Class Diagram

```mermaid
classDiagram
  direction TB
  class WorkerSettings {
    <<settings 修改 app/core/config.py>>
    +redis_url str
    +celery_task_always_eager bool
    +log_level LogLevel
    +daily_jobs_utc_time time
    +broker_url() str
  }
  class Clock {
    <<沿用 app/core/clock.py>>
    +utc_now() datetime
  }
  class create_celery_app {
    <<factory 修改 app/core/celery_app.py>>
    +create_celery_app(settings WorkerSettings) LabelSuiteCelery
  }
  class LabelSuiteCelery {
    <<沿用 Celery app>>
    +worker_settings WorkerSettings
  }
  class DailyJob {
    <<新增 value object app/scheduler/jobs.py>>
    +name str
    +task str
    +soft_time_limit int
    +time_limit int
  }
  class build_beat_schedule {
    <<新增 app/scheduler/jobs.py>>
    +build_beat_schedule(jobs Sequence~DailyJob~, at time, clock Clock) dict~str, dict~
  }
  class LabelSuiteScheduler {
    <<新增 app/scheduler/beat.py>>
    +heartbeat_path Path
    +setup_schedule() None
    +tick() float
  }
  class PersistentScheduler {
    <<Celery celery.beat>>
  }
  class install_daily_job_log {
    <<新增 app/scheduler/observability.py>>
    +install_daily_job_log(job_names frozenset~str~) None
  }
  class daily_heartbeat {
    <<新增 celery task app/scheduler/tasks.py>>
    +daily_heartbeat() None
  }
  class worker_assembly {
    <<修改 assembly app/worker.py>>
    +TASK_MODULES list~str~
    +DAILY_JOBS tuple~DailyJob~
    +celery_app LabelSuiteCelery
  }
  class run_daily_jobs {
    <<新增 script app/scripts/run_daily_jobs.py>>
    +main(argv list~str~ | None) int
    +trigger(app LabelSuiteCelery, jobs Sequence~DailyJob~, only str | None) list~str~
  }
  class create_app {
    <<修改 app/main.py>>
    +create_app(settings Settings | None) FastAPI
  }

  create_celery_app ..> LabelSuiteCelery : 建構（timezone UTC）
  LabelSuiteCelery --> WorkerSettings
  worker_assembly ..> create_celery_app : 呼叫
  worker_assembly ..> build_beat_schedule : conf.beat_schedule
  worker_assembly ..> LabelSuiteScheduler : conf.beat_scheduler
  worker_assembly ..> install_daily_job_log : 啟動時接 signal
  worker_assembly ..> daily_heartbeat : include + DAILY_JOBS 登記
  build_beat_schedule ..> DailyJob : 讀
  build_beat_schedule ..> Clock : crontab nowfun
  LabelSuiteScheduler --|> PersistentScheduler
  run_daily_jobs ..> worker_assembly : DAILY_JOBS、celery_app
  create_app ..> WorkerSettings : eager 時標示未啟用
```

`DailyJob` 是值物件，沒有資料表；本案沒有 Model（待決 #5 裁定 (a)）。

### 交易邊界與 session 生命週期

- 排程層（beat、`build_beat_schedule`、`daily_heartbeat`、`install_daily_job_log`）**不開任何資料庫 session**；beat 容器連資料庫的設定都不給（見 §部署）。
- 消費者的每日工作若要讀寫資料庫，照 [B3](../../../docs/development/rules/backend-agent-rules.mdx#b3-session-的生命週期)：一個 task 一個同步 session、結束就關，交易由該 task 呼叫的 service 擁有（B4）。worker 的同步 session 目前不存在（`backend-modules.mdx` §已知限制「worker 的同步資料庫連線」），依該列由「第一個讀寫資料庫的 task 的 change」引入，也就是 #726；本案不提前建（見待決 T6）。

## 關鍵情境

情境名稱是本文的提案，`planner` 寫 spec delta 時 Scenario 名稱照這裡的標題（或回頭改這裡，兩邊保持一致）。參與者到「worker 執行完、留下紀錄」為止。

### Scenario: 到了每日觸發時刻，已登記的每日工作被送進佇列並執行

```mermaid
sequenceDiagram
  participant Clock as Clock（utc_now／測試的假時鐘）
  participant Beat as scheduler 容器：LabelSuiteScheduler
  participant Redis as Redis（broker /0）
  participant Worker as worker 容器
  participant Job as 已登記的每日工作（例 daily_heartbeat）
  participant Log as log（stderr）
  loop 每次 tick（最長 60 秒）
    Beat->>Beat: 更新存活心跳檔
    Beat->>Clock: crontab.is_due(last_run_at) 取現在時間
    alt 還沒到 DAILY_JOBS_UTC_TIME
      Beat-->>Beat: 算出下次 tick 的等待秒數
    else 到了（或已過、而上次執行在前一個觸發時刻之前）
      Beat->>Redis: apply_async(queue=default, 無參數)
      alt Redis 連不上
        Beat->>Log: ERROR 發布失敗（Celery beat 內建），last_run_at 不前進，下個 tick 重試
      end
      Beat->>Beat: last_run_at = now，同步排程狀態檔
    end
  end
  Worker->>Redis: 從 default 取工作
  Worker->>Log: dailyJob=<name> outcome=started（install_daily_job_log）
  Worker->>Job: 執行（soft 270 秒／hard 300 秒）
  alt 成功
    Job->>Log: 工作自己的結果行（daily_heartbeat：INFO 一行）
    Worker->>Log: dailyJob=<name> outcome=succeeded durationMs=…
  else 失敗
    Worker->>Log: dailyJob=<name> outcome=failed excType=…（見下一個情境）
  end
```

### Scenario: 一支每日工作失敗不影響其他每日工作

```mermaid
sequenceDiagram
  participant Beat as scheduler 容器
  participant Redis as Redis
  participant Worker as worker 容器
  participant JobA as 每日工作 A
  participant JobB as 每日工作 B
  participant Log as log
  Beat->>Redis: 發布 A（一則訊息）
  Beat->>Redis: 發布 B（另一則訊息）
  Worker->>JobA: 執行 A
  alt A 遇到暫時性錯誤且還有重試次數
    JobA-->>Worker: self.retry(countdown=60／180／540)
    Worker->>Log: dailyJob=A outcome=retry attempt=n
  else A 重試用盡、永久錯誤或超過 time_limit
    Worker->>Log: dailyJob=A outcome=failed attempts=n excType=…（ERROR）
  end
  Worker->>JobB: 執行 B（與 A 是不同訊息，不受 A 影響）
  JobB-->>Worker: 完成
  Worker->>Log: dailyJob=B outcome=succeeded
  Note over Beat,Log: 第二天同一時刻 A、B 照常再各觸發一次；每日工作必須冪等（B9），所以前一天失敗的部分由隔天補上
```

### Scenario: 停機跨過觸發時刻，重新啟動後補觸發一次

依待決 #3 裁定 (b)：補觸發只靠 beat 的持久化排程狀態檔。

```mermaid
sequenceDiagram
  participant Vol as 排程狀態 volume（/app/beat）
  participant Beat as scheduler 容器
  participant Clock as Clock
  participant Redis as Redis
  participant Log as log
  Beat->>Vol: 讀排程狀態檔（各工作的 last_run_at）
  alt 狀態檔不存在（第一次啟動或 volume 被刪）
    Beat->>Beat: last_run_at = now（Celery 預設），不補觸發
  end
  Beat->>Log: scheduler=enabled at=HH:MMZ jobs=<名稱清單>
  Beat->>Clock: is_due(last_run_at)
  alt 上次執行早於最近一個已過的觸發時刻（停機錯過）
    Beat->>Redis: 立即發布一次（錯過幾天都只補一次）
    Beat->>Vol: last_run_at = now
  else 沒有錯過
    Beat-->>Beat: 等下一個觸發時刻
  end
```

### Scenario: 沒有每日觸發者的執行方式在啟動時標示未啟用

依待決 #4 裁定 (c)。

```mermaid
sequenceDiagram
  participant Dev as 開發者（pnpm run dev／e2e）
  participant App as create_app（後端行程）
  participant Settings as WorkerSettings
  participant Log as log
  Dev->>App: 起後端
  App->>Settings: load_settings(Settings)
  alt celery_task_always_eager 為 true（沒有佇列、沒有 beat）
    App->>Log: WARNING scheduler=disabled reason=in_process_tasks hint=python -m app.scripts.run_daily_jobs
  else 非 eager（容器或走真佇列）
    App-->>App: 不寫；有沒有 beat 由 scheduler 容器自己的啟動行標示
  end
  App-->>Dev: 服務照常啟動（不因沒有排程而拒絕啟動）
```

### Scenario: 以指令立即觸發每日工作

依待決 #4 裁定 (c)；指令的介面見 `api-contract.md`。

```mermaid
sequenceDiagram
  participant Op as 部署者或開發者
  participant Script as run_daily_jobs
  participant Assembly as app.worker（DAILY_JOBS、celery_app）
  participant Redis as Redis
  participant Worker as worker
  participant Log as log
  Op->>Script: python -m app.scripts.run_daily_jobs [--job <name>]
  Script->>Assembly: main() 內 try 才 import（讀 WorkerSettings，失敗時 ConfigError 結束碼 2、不印堆疊）
  alt --job 指定的名稱不在 DAILY_JOBS
    Script->>Log: 錯誤：未登記的每日工作（只印名稱清單，不印設定）
    Script-->>Op: 結束碼 2
  end
  alt eager（本機開發）
    Script->>Script: apply_async → 在本行程同步執行
  else 容器或真佇列
    Script->>Redis: apply_async(queue=default)
    alt Redis 連不上
      Script-->>Op: 結束碼 1，訊息不含 REDIS_URL
    end
    Worker->>Redis: 取工作並執行（同第一張圖）
  end
  Script->>Log: dailyJobsTriggered=<名稱清單> mode=queued|in_process
  Script-->>Op: 結束碼 0
```

### Scenario: 每日觸發時刻的設定不合法時拒絕啟動

```mermaid
sequenceDiagram
  participant Proc as worker／scheduler／後端行程
  participant Settings as load_settings
  participant Log as stderr
  Proc->>Settings: 讀 DAILY_JOBS_UTC_TIME
  alt 空字串或沒設
    Settings-->>Proc: 預設值
  else 不是 HH:MM（00:00–23:59）
    Settings-->>Proc: ConfigError「DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)」
    Proc->>Log: 只有變數名與原因，不回顯值
    Proc-->>Proc: 結束碼非 0，容器起不來
  end
```

### Scenario: 以假時鐘驅動，每日工作在設定時刻被觸發一次

測試層的情境（issue 驗收第 3 條），畫出測試怎麼不等真實時間就驅動 beat。

```mermaid
sequenceDiagram
  participant Test as pytest
  participant Fake as 假時鐘（可推進）
  participant Sched as LabelSuiteScheduler（lazy、以 tmp_path 為狀態檔）
  participant Spy as PublishSpy（替換 kombu Producer.publish）
  Test->>Sched: build_beat_schedule(DAILY_JOBS, at=03:00, clock=Fake)
  Test->>Fake: 設成 02:59:00Z
  Test->>Sched: tick()
  Sched->>Spy: （沒有發布）
  Test->>Fake: 推進到 03:00:00Z
  Test->>Sched: tick()
  Sched->>Spy: publish daily_heartbeat → queue default
  Test->>Sched: 同一分鐘再 tick()
  Sched->>Spy: （沒有第二次發布）
  Test->>Fake: 推進 24 小時
  Test->>Sched: tick()
  Sched->>Spy: 再發布一次
  Test->>Test: 斷言 Spy 共記到 2 則、task 名稱與佇列正確、參數為空
```

### 狀態

每支每日工作在 beat 這一側只有「等待 → 已發布」的循環，沒有需要 `stateDiagram-v2` 的業務狀態機；工作執行的結果只有 log（待決 #5 裁定 (a)）。

## 常駐文件異動

**下列常駐文件依維護者指示在 apply 階段更新**（`planner` 排成 task：後端常駐文件歸 `backend-developer` 依實作寫，其餘歸 `[@technical-writer]`）；規劃階段不改。`design-reviewer` 與 `code-reviewer` 以本表核對。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                      | 異動     | 摘要                                                                                                                                                                                                                            |
| :---------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §目錄                   | 修改     | 加 `app/scheduler/`（每日排程的套件：登記、beat 子類、示範工作）與 `app/scripts/run_daily_jobs.py`；目錄判斷表加 `app/scheduler/` 一列（不是 B12 入口、列在三條入口契約的檢查來源內、不得 import `app.modules`）                |
| §`core/` 各模組         | 修改     | `config.py` 介面加 `daily_jobs_utc_time`；`config_shapes.py` 加 `is_plain_utc_time`；`celery_app.py` 寫明 UTC 與 `beat_max_loop_interval`                                                                                       |
| §設定                   | 修改     | 表加 `DAILY_JOBS_UTC_TIME`（worker 層、選填、格式、預設、只傳給 `scheduler` 容器）                                                                                                                                              |
| §背景工作與寄信         | 修改     | 改名或拆出「每日排程」小節：分層表、Class 圖（同本文）、主要 Sequence 圖（「到了每日觸發時刻……」一張），寫明 beat 只有一個、每日工作必須冪等、走 `default`、時間上限 300 秒；並承接 system-analysis 的業務流程（待決 #13 建議） |
| §新增業務模組的檢查清單 | 修改     | 加一項：要每天跑的工作，task 模組登記進 `TASK_MODULES`、再在 `DAILY_JOBS` 加一列；工作不收參數、必須冪等、在 300 秒內結束（大表分批、做不完留給隔天）                                                                           |
| §測試輔助               | 修改     | 加假時鐘驅動 beat 的 helper（見 §測試）                                                                                                                                                                                         |
| §已知限制               | 修改     | 加：每日工作失敗只有 log、沒有告警；Redis 掉訊息時當天的觸發會遺失、隔天補上；補觸發只補一次且依賴排程狀態 volume，volume 被刪後的第一次啟動不補                                                                                |
| §決策紀錄               | 新增一列 | 本 change 的依據與異動                                                                                                                                                                                                          |

其他要同步的常駐文件與規則（同樣尚未改）：

| 文件                                                                                  | 異動                                                                                                                                                    | 依哪一題                                                                |
| :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------- |
| `docs/development/architecture.mdx` §容器視圖                                         | 「六個容器」改「七個容器」、容器表加 `scheduler` 一列、GeneratedFrame 提示詞改寫並重新產生互動圖（需求矛盾 C3）                                         | 待決 #1 裁定 (a)                                                        |
| `docs/development/architecture.mdx` §後端分層 的「Celery task」列、§非同步任務 參數表 | 加「定時觸發的維護工作走 `default`、上限 300 秒、每天一次」                                                                                             | T1（待決 #7）                                                           |
| `docs/development/architecture.mdx` §部署與維運「本機與 CI」「停機」列                | `compose` job 新增的結構斷言與執行期檢查；`scheduler` 的停機不受 300 秒寬限約束                                                                         | 待決 #1、#10                                                            |
| `docs/development/workflow/local-development.mdx`                                     | `pnpm run dev` 沒有每日觸發者、啟動時的 `WARNING`、`run_daily_jobs` 用法；§想走真佇列時 加「要試 beat 時另開終端機 `uv run celery -A app.worker beat`」 | 待決 #4                                                                 |
| `.env.example`                                                                        | 加 `DAILY_JOBS_UTC_TIME` 與說明（以 UTC 計，附台灣時間換算）                                                                                            | T2（待決 #2）                                                           |
| `docs/development/rules/backend-agent-rules.mdx` B9                                   | 既定界線補「定時觸發的維護工作走 `default`、上限 300 秒」；補一條比照寄信 task 的例外：每日工作的觸發與結果只留固定欄位的 log、不寫進資料庫             | 待決 #5、#7（需求矛盾 C2）                                              |
| `docs/development/rules/backend-agent-rules.mdx` B10                                  | 「例外」欄的已確認降級加一例：行程內執行背景工作時啟動寫 `WARNING`，並提供 `run_daily_jobs`                                                             | 待決 #4                                                                 |
| `docs/development/adr/003-backend-architecture.mdx` D15                               | 「什麼情況要重新討論」第 1 條已觸發：在決策紀錄記一列「第二個有 task 的共用基礎建設 `app/scheduler/` 沿用 `include` 登記，做法仍適用」                  | T5（待決 #6）                                                           |
| ADR-008 新的一條決定（D11），architecture §決策紀錄 加一列                            | 每日排程用獨立的 `scheduler` 容器（第七個容器），補觸發靠持久化狀態檔                                                                                   | 待決 #1 裁定                                                            |
| `docs/diagrams/architecture/data-table-dictionary.mdx` §待決 第 1、4、5 列            | 逐列核對，只改因本 change 變成不成立的文字（第 4、5 列的「沒有全域排程」指那兩張表沒有全域清除排程，仍成立，預期不必改）；三列本身仍由 #726 決定        | 待決 #11（同意 sa 建議）                                                |
| `docs/product/roadmap.mdx` §排序依據 第 7 條、§決策紀錄                               | 第 7 條的例子加「每日排程」；決策紀錄加一列「#857 每日排程插在 #726 之前」                                                                              | 待決 #14（同意 sa 建議：放本 change 的 PR，`[@technical-writer]` task） |
| `error-codes.mdx`、`endpoint-authorization.mdx`                                       | 無：本案沒有端點、沒有錯誤碼                                                                                                                            | —                                                                       |

## 資料模型異動

本次無資料模型異動：排程狀態放在 beat 自己的狀態檔（待決 #3 裁定 (b)），每日工作的結果只留 log（待決 #5 裁定 (a)），不進資料庫。資料庫的執行紀錄表（`scheduled_job_run`）未採用。

## 部署與 Compose 接線

待決 #1 裁定 (a)。

兩份編排檔各加一個 `scheduler` 服務（第七個容器）：

| 項目              | 值                                                                                                                                               | 理由                                                                                                                                                                                         |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| image             | `<<: *backend-image`（與 `backend`、`worker` 同一個）                                                                                            | ADR-008 D2                                                                                                                                                                                   |
| command           | `["celery", "-A", "app.worker", "beat", "--schedule", "/app/beat/celerybeat-schedule"]`；scheduler 類別由 `conf.beat_scheduler` 指定，不寫在指令 | 映像的 `/app` 屬於 root，beat 預設把狀態檔寫在工作目錄會失敗，所以一定要指定路徑                                                                                                             |
| depends_on        | `redis: service_healthy`                                                                                                                         | beat 只發布到 Redis；不等 `migrate`、不連資料庫                                                                                                                                              |
| environment       | `LOG_LEVEL`、`REDIS_URL: redis://redis:6379`、`DAILY_JOBS_UTC_TIME: ${DAILY_JOBS_UTC_TIME:-}`                                                    | **不給** `DATABASE_URL`、`SQLITE_PATH`、`RESEND_API_KEY`、`MAIL_FROM`、`AUTH_SECRET`：beat 用不到，少拿一份祕密（Hard Rule 8 的最小權限）；`WorkerSettings` 每一欄都有預設，缺這些照樣能載入 |
| volumes           | Lite：`label-suite-beat:/app/beat`；正式：`beat-state:/app/beat`                                                                                 | 排程狀態檔跨重啟保存（待決 #3 裁定 (b)、T4）；不和 SQLite 的 `label-suite-data` 混用，因為正式層的後端沒有那個 volume，掛同名目錄會讓人誤以為那是資料庫                                      |
| Dockerfile        | `install -d -o app -g app /app/data /app/beat`                                                                                                   | 具名 volume 掛在不存在的目錄會屬於 root，`app` 使用者寫不進去（同 `/app/data` 的既有做法）                                                                                                   |
| healthcheck       | `python -c` 檢查 `/tmp/label-suite-beat.alive` 的修改時間在 180 秒內；`interval: 30s`、`timeout: 10s`、`start_period: 30s`、`retries: 3`         | beat 的遠端控制（`BeatPidbox`）預設關閉，開啟要多一條 pidbox 連線與設定，不如本機心跳檔簡單；心跳檔由 `LabelSuiteScheduler.tick` 每次更新，`beat_max_loop_interval=60` 保證至少每分鐘一次    |
| stop_grace_period | 不設（Compose 預設 10 秒）                                                                                                                       | beat 不執行工作，收到 SIGTERM 同步狀態檔就退；300 秒寬限只屬於 `worker`（ADR-008 D10）                                                                                                       |
| restart           | `unless-stopped`                                                                                                                                 | 觸發時刻 Redis 連不上會讓 beat 行程結束（見 §效能與風險），由 Docker 重起                                                                                                                    |
| 副本數            | 不設 `deploy.replicas`、不得 `--scale scheduler=…`                                                                                               | 一個部署只能有一個 beat，否則同一天觸發兩次（待決 #8）                                                                                                                                       |

`worker` 的指令**不加** `-B`／`--beat`：Celery 文件不建議在正式環境把 beat 嵌在 worker 裡，且 worker 一擴充就重複觸發。

CI `compose` job 要加的檢查（`compose` 不列必過，但 issue 驗收要求它通過）：

- 結構斷言（兩份編排檔）：有 `scheduler`；image 與 `backend` 相同；command 含 `beat`；`depends_on.redis.condition == "service_healthy"`；`environment` 有 `REDIS_URL == "redis://redis:6379"` 與 `DAILY_JOBS_UTC_TIME`，且**沒有** `DATABASE_URL`、`RESEND_API_KEY`、`MAIL_FROM`、`AUTH_SECRET`；只有 `scheduler` 帶 `DAILY_JOBS_UTC_TIME`；`healthcheck.interval == "30s"`；沒有任何服務的 command 含 `-B` 或 `--beat`（除 `scheduler` 外不得有 `beat`）；`scheduler` 沒有 `deploy.replicas`；`scheduler.restart == "unless-stopped"`；Lite 的 `scheduler` 掛 `label-suite-beat` 於 `/app/beat`，正式層掛 `beat-state`。
- 執行期（兩層 `up --wait` 之後）：`scheduler` 為 healthy（`--wait` 本身就會等它）；`docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job daily_heartbeat` 結束碼 0，接著在 60 秒內 `docker compose logs worker` 出現 `dailyJob=daily_heartbeat outcome=succeeded`（證明「排進佇列 → worker 執行」這條鏈；不等真的觸發時刻，T7）。
- `docker compose logs scheduler` 含 `scheduler=enabled`。

健康檢查的影響：API 的 `/api/v1/health` **不變**，不回報 beat 或每日工作的狀態（`container-runtime`「容器健康檢查」已規定 API 健康檢查不得回報 Redis 或 worker，beat 同理）；`frontend` 的 `depends_on` 不變。`container-runtime` 的「容器健康檢查」要加一段 scheduler 的存活檢查與它的 Scenario（交 `planner` 寫 delta）。

## 測試

| 層                   | 測什麼                                                                                                                                                                                                                                                                | 怎麼做                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 單元：設定           | `DAILY_JOBS_UTC_TIME` 的預設、空字串等同沒設、合法邊界 `00:00`／`23:59`、非法值（`24:00`、`3:00`、`03:00:00`、`03:00+08:00`、含換行）都 `ConfigError`，訊息只含變數名、不含值                                                                                         | 擴充 `test_config.py`，比照既有 `CANARY` 斷言                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 單元：排程表         | `build_beat_schedule` 每支一個 `crontab(hour, minute)`、`options.queue == "default"`、時間上限帶上、名稱重複丟 `ValueError`；Celery app `timezone == "UTC"`、`enable_utc`                                                                                             | 新 `test_scheduler_jobs.py`；擴充 `test_celery_app.py`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 單元：假時鐘驅動     | 「以假時鐘驅動，每日工作在設定時刻被觸發一次」：設定時刻前不發布、到點發布一次、同一分鐘不重複、隔天再一次；補觸發（狀態檔記著兩天前）只發布一次；`beat_cron_starting_deadline` 維持 `None`（待決 #3 裁定 (b)），並斷言它沒被設定                                     | `LabelSuiteScheduler(app, lazy=True, schedule_filename=tmp_path/...)`，`crontab(nowfun=fake_clock)`（Celery 5.7 的 `BaseSchedule` 有 `nowfun` 參數，`ScheduleEntry` 的預設 `last_run_at` 也取自它），以既有 `tests/support/mail.py` 的 `PublishSpy` 攔截發布。Celery 5.7.0 上要注意三點（design-reviewer 以探針驗證過）：(1) `PersistentScheduler` 每次 sync 都把 entry pickle 進 shelve，`crontab.__reduce__` 會連 `nowfun` 一起 pickle，所以假時鐘必須以參照 pickle——寫成 `tests/support/clock.py` 的模組層函式讀模組層狀態（例 `fake_utc_now()` 與 `set_fake_now()`），不可用帶狀態的實例；(2) `Scheduler.producer` 會呼叫 `_ensure_connected()` 真的連 broker，測試用的 app 設 `broker_url="memory://"`；(3) 每支每日工作 `ignore_result=True`，不碰 result backend |
| 單元：示範工作與觀測 | `daily_heartbeat.apply()` 寫出固定欄位的一行；`install_daily_job_log` 對已登記的工作寫 `started`／`succeeded`／`retry`／`failed`，對寄信等未登記的 task 不寫；log 不含 task 參數與結果                                                                                | `caplog` 加收整段輸出；故意失敗的測試用 task 只在測試裡定義；硬上限逾時以在 task 內丟 `TimeLimitExceeded` 模擬（`attempts` 取 `request.retries + 1`）；以 `CANARY` 例外訊息斷言 `celery.app.trace`、`celery.beat` 的輸出都不含例外文字                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 單元：組裝點         | 匯入 `app.worker` 後 `beat_schedule` 的鍵等於 `DAILY_JOBS` 的名稱、`DAILY_JOBS` 每支的 task 名稱都在 `app.tasks`（防打錯字）、`beat_scheduler` 指向 `LabelSuiteScheduler`                                                                                             | 擴充 `test_worker_assembly.py` 的子行程探針                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 單元：指令           | `run_daily_jobs` 在 eager 時同行程執行、`--job` 未登記或不合格式（`Bad-Name`）時結束碼 2 且不回顯輸入（自訂 `ArgumentParser.error`）、`DAILY_JOBS_UTC_TIME=CANARY-25:61` 時結束碼 2 且不含值與 `Traceback`、Redis 連不上時結束碼 1 且訊息不含位址、送出選項帶時間上限 | 子行程或直接呼叫 `main(argv)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 單元：import 契約    | `app.scheduler` 不得 import `app.modules`；新頂層套件已列進三條入口契約                                                                                                                                                                                               | 擴充 `test_entry_contracts.py`、`test_layer_boundaries.py`、`import_tree.py`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 單元：啟動標示       | eager 時 `create_app` 寫一行 `scheduler=disabled` 的 `WARNING`，非 eager 不寫                                                                                                                                                                                         | 擴充既有 app factory 測試                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Compose              | 見 §部署與 Compose 接線 的 CI 檢查                                                                                                                                                                                                                                    | `compose` job                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

雙資料庫：本案不碰資料庫，`backend-postgres` job 只是照常跑上述單元測試（不需要 Redis，與寄信測試相同）。

## 裁定紀錄與技術決定

### 維護者裁定（2026-11-30）

| #     | 題目（system-analysis 編號）                        | 裁定                                                                                                                                                                                                                                                              | 落在本文哪裡                                                    | 未採用的選項                                                                                                                                              |
| :---- | :-------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | 每日觸發者放在部署的哪裡；要不要新增 ADR            | (a) 獨立的 `scheduler` 服務，是第七個容器、與 `backend`、`worker` 同一個 image；**新增一條 ADR-008 的決定**記錄這個部署形狀（由 `[@technical-writer]` 在 apply 寫）                                                                                               | §部署與 Compose 接線；§常駐文件異動                             | (b) 嵌進 worker（`-B`）：worker 擴充會重複觸發、健康檢查分不出 beat 的死活；(c) 主機 cron：與 ADR-008 D7 的 Celery beat 不一致，Lite 層不再一條指令起服務 |
| 3     | 停機跨過觸發時刻後要不要補觸發                      | (b) 用 Celery beat 的持久化排程狀態檔記 `last_run_at`，啟動時錯過最近一次就立刻補觸發一次，錯過幾天也只補一次；`beat_cron_starting_deadline` 維持 `None`；每層一個專用 volume                                                                                     | 情境「停機跨過觸發時刻……」；§部署的 volumes 列；§測試           | (a) 不補；(c) 以資料庫執行紀錄判斷                                                                                                                        |
| 4、C1 | 沒有每日觸發者的執行方式怎麼表現；「Lite 層」指什麼 | (c) 在行程內執行背景工作時（`CELERY_TASK_ALWAYS_EAGER=true`），後端啟動寫一行 `WARNING`，另提供 `run_daily_jobs` 指令；C1 確認：Lite 那份 Compose 有 `scheduler`、照常每日觸發，沒有觸發者的只有 `pnpm run dev` 與 e2e。這是 B10 要求維護者確認的降級做法，已確認 | 情境「沒有每日觸發者……」「以指令立即觸發……」；`api-contract.md` | (a) 只有 log；(b) 只有指令                                                                                                                                |
| 5、15 | 每日觸發的結果要不要落地；失敗時部署者怎麼知道      | (a) 只留固定欄位的 log（`install_daily_job_log`）加每天一行 `daily_heartbeat`；在 B9 補一條比照寄信 task 的例外；健康檢查不反映每日工作的成敗                                                                                                                     | 元件清單；情境「一支每日工作失敗……」；§常駐文件異動 的 B9 列    | (b) 資料庫執行紀錄表；讓健康檢查反映最近一次成敗                                                                                                          |

### 技術決定（照本文建議採用）

| #              | 題目                                       | 建議做法                                                                                                                                                                                                                   | 理由                                                                                                                                                                                                                                            |
| :------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1（待決 #7）  | 每日工作走哪個佇列、上限多少               | 走 `default`；`DailyJob` 預設 `soft_time_limit=270`、`time_limit=300`，建構時拒絕超過 300 秒；重試照 B9 的三次與 60／180／540 秒，由各工作自己決定要不要用（`daily_heartbeat` 不重試）；不設 `expires`，晚到的觸發照樣執行 | 300 秒是 `worker` 停機寬限 330 秒能涵蓋的上限（ADR-008 D10），大表清除要分批、做不完留給隔天；不另開佇列就不必改 worker 指令與 CI 斷言。不設 `expires` 是因為 worker 停了幾天回來時，過期丟棄會讓保留期再多拖一天，而每日工作冪等，連跑幾次無害 |
| T2（待決 #2）  | 觸發時刻、時區、能否設定                   | 以 UTC 計，環境變數 `DAILY_JOBS_UTC_TIME`（名稱就寫明 UTC，避免部署者以為是當地時間），格式 `HH:MM`，預設 `18:00`（台灣時間 02:00 的離峰）；所有每日工作同一個時刻，不提供逐支設定                                         | B13 牆上時間一律 UTC；逐支設定是消費者還沒提出的需要。預設 `18:00` 已由維護者採用                                                                                                                                                               |
| T3（待決 #8）  | 同一天重複觸發                             | 排程層以「一個部署只有一個 beat」保證（編排不設副本、CI 斷言、worker 不帶 `-B`），不另做 Redis 鎖；每支每日工作仍必須冪等（B9），寫進檢查清單                                                                              | 鎖要多一段程式與它的失效處理，而冪等本來就是 B9 的要求；手動指令與正常觸發撞在一起時，冪等也擋得住                                                                                                                                              |
| T4（待決 #9）  | beat 的狀態存哪裡                          | 每層一個專用具名 volume 掛 `/app/beat`（Lite `label-suite-beat`、正式 `beat-state`）；狀態檔不進正式層備份（遺失只代表下一次啟動不補觸發）                                                                                 | 不和 SQLite 的資料 volume 混用，正式層也才有對稱的掛載點                                                                                                                                                                                        |
| T5（待決 #6）  | 登記位置與入口契約                         | 見 §為什麼是新頂層套件 `app/scheduler/`                                                                                                                                                                                    | —                                                                                                                                                                                                                                               |
| T6             | worker 的同步資料庫 session 要不要在本案建 | 不建，維持由 #726（第一個讀寫資料庫的每日工作）引入                                                                                                                                                                        | issue 範圍只含排程本身；先建一個沒有使用者的 session 工廠違反 R3 最小改動                                                                                                                                                                       |
| T7（待決 #10） | 測試驗到哪一層                             | 單元層以假時鐘驅動 beat 加 Compose 層的手動觸發與 log 斷言，不在 CI 等真實觸發                                                                                                                                             | 見 §測試；真實等待的時間成本不成比例                                                                                                                                                                                                            |
| T8（待決 #12） | 正式層備份是否改用本能力                   | 不在本案；`backend-modules.mdx` 的每日排程小節寫明「資料庫備份不經每日排程」                                                                                                                                               | 備份操作資料庫工具、不是平台的 task，與 sa 建議相同                                                                                                                                                                                             |
| T9（待決 #13） | 每日排程流程的長期落點                     | 由 `backend-modules.mdx` 的每日排程小節承接，不補進 `docs/specs/`                                                                                                                                                          | 與 sa 建議相同                                                                                                                                                                                                                                  |

### 效能與風險

- 觸發時刻 `worker` 只有 2 個並發；每日工作若一次有好幾支、各跑近 300 秒，排入背景的信會被擋在後面最多數分鐘。目前只有 `daily_heartbeat`（毫秒級），#726 加一支後仍低於並發數；超過 2 支長工作時再考慮錯開時刻或另開佇列（記進 `backend-modules.mdx` §已知限制）。
- 改 `DAILY_JOBS_UTC_TIME` 後重啟 beat：若新時刻今天已過、而上次執行在昨天，Celery 會立刻補觸發一次；每日工作冪等，所以無害，但部署文件要寫明。
- 觸發時刻 Redis 連不上：beat 的 `tick` 先把 entry 標成已執行再發布，發布丟出的 `OperationalError` 讓 beat 行程結束；`scheduler` 設 `restart: unless-stopped` 由 Docker 重起，重起後依狀態檔判斷——結束前狀態檔還沒記下這次時補觸發一次，已記下時當天的觸發遺失、隔天補上。寫進 `backend-modules.mdx` §已知限制與 ADR-008 D11。
- Redis 不掛 volume（既有決定）：發布後、worker 取走前 Redis 重啟，當天的觸發遺失；隔天的觸發補上，符合「最多多留一天」以外的已知限制，不重開 ADR-003 D8。
- `celerybeat-schedule` 是 Python `shelve` 檔，強制終止時可能壞掉；Celery 遇到讀不了的檔會重建（等同第一次啟動、不補觸發），不需要另外處理。

## 給 `planner` 的提示

- capability：建議新增 `daily-scheduler`（登記、觸發、補觸發、未啟用標示、手動指令、log 欄位），另以 delta 改 `container-runtime`（`scheduler` 服務、健康檢查、不帶祕密、只有一個 beat）與 `runtime-config`（`DAILY_JOBS_UTC_TIME` 的驗證與只傳給 `scheduler`）。`mail-delivery` 與 `health-check` 不變。
- requirement 的來源寫 ADR-008 D7、ADR-003 D8、D15，backend-agent-rules B9、B10、B12、B13；「最多多留一天」引規格 01-05 §登入狀態紀錄的保留與到期清理 第 6 條作為消費者需求的出處。
- Hard Rule 5：與任務類型無關。Hard Rule 6：`app/scheduler/` 以 import 契約隔離業務模組，示範工作不讀任何資料；標記員能到達的端點與畫面沒有變化。
