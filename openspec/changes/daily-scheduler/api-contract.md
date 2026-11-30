# API Contract

本次無 HTTP API 變更：沒有新增、修改或移除任何 `/api/v1` 端點，`backend/openapi.json` 與前端產生的 client 都不變，也沒有 BREAKING。

這次對外的介面不是 HTTP，而是給部署者與開發者的**命令列指令**、**環境變數**和 **log 行**（system-design 待決 #4、#5 的裁定），下文依序寫這三種。三種都不經 API、不經登入，PRD §權限矩陣 的角色都碰不到，所以 operationId、模組 tag、envelope 與 HTTP 錯誤碼都不適用。

## 端點總覽

| Method | Path | operationId | 模組（tag） | 角色 | 異動 |
| :----- | :--- | :---------- | :---------- | :--- | :--- |

本次無端點。非 HTTP 介面總覽：

| 種類              | 介面                                                                                            | 誰用                               | 異動 |
| :---------------- | :---------------------------------------------------------------------------------------------- | :--------------------------------- | :--- |
| 命令列（非 HTTP） | `python -m app.scripts.run_daily_jobs`                                                          | 部署者（能進容器的人）、開發者     | 新增 |
| 設定（非 HTTP）   | 環境變數 `DAILY_JOBS_UTC_TIME`                                                                  | 部署者（`.env`）、`scheduler` 容器 | 新增 |
| log 行（非 HTTP） | `scheduler=enabled／disabled`、`dailyJob=…`、`dailyJobsTriggered=…`、`daily_heartbeat` 的結果行 | 部署者（`docker compose logs`）    | 新增 |
| 容器（非 HTTP）   | `scheduler` 服務與它的健康檢查                                                                  | 部署者、CI `compose` job           | 新增 |

## 常駐文件異動

本次無常駐文件異動：`docs/diagrams/architecture/error-codes.mdx` 與 `endpoint-authorization.mdx` 都不動，因為沒有端點、沒有錯誤碼。命令列、設定與 log 的常駐說明（`backend-modules.mdx` §設定、§背景工作、`local-development.mdx`、`.env.example`）列在 `system-design.md` 的「常駐文件異動」節，於 apply 階段更新。

## 命令列（非 HTTP）：`run_daily_jobs`

- **指令**：`python -m app.scripts.run_daily_jobs [--job <name>]`
  - 容器裡：`docker compose run --rm backend python -m app.scripts.run_daily_jobs`（正式層加 `-f docker-compose.prod.yml`）
  - 本機：`cd backend && uv run --env-file ../.env python -m app.scripts.run_daily_jobs`（`WorkerSettings` 不讀 `.env` 檔，要經 `--env-file` 或自行匯出環境變數）
  - 容器裡建議加 `--no-deps`，不重起相依服務：`docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs`
- **位置**：`backend/app/scripts/run_daily_jobs.py`（不是 `app/modules/` 的端點，沒有模組 tag）
- **誰能下**：能在主機或容器裡執行指令的人（部署者、開發者）。不經 API、不驗登入，不對應任何系統角色或任務成員身分；PRD §權限矩陣 沒有對應的格，也沒有放寬它
- **做什麼**：立即觸發全部（沒帶 `--job`）或指定的一支已登記的每日工作（`app/worker.py` 的 `DAILY_JOBS`）。`CELERY_TASK_ALWAYS_EAGER=true` 時在指令自己的行程內同步執行；否則排進 `default` 佇列（帶該支 `DailyJob` 的 `soft_time_limit`、`time_limit`），由 worker 執行，指令不等工作做完；eager 時先 `import_default_modules()` 載入已登記的 task 模組
- **讀的設定**：`WorkerSettings`（與 worker 相同）；不需要 `CORS_ALLOWED_ORIGINS`、`AUTH_SECRET`

### 參數

| 參數    | 型別 | 必填 | 驗證                                                                                                                           | 範例                    |
| :------ | :--- | :--- | :----------------------------------------------------------------------------------------------------------------------------- | :---------------------- |
| `--job` | 字串 | 否   | 符合 `^[a-z][a-z0-9_]{0,63}$`（與 `DailyJob.name` 同一條規則），而且必須是已登記的名稱；最多帶一次；沒帶時觸發全部已登記的工作 | `--job daily_heartbeat` |

未知的參數或位置引數一律拒絕（結束碼 2），不忽略。`argparse` 的預設錯誤訊息會回顯使用者輸入，所以指令以自訂的 `ArgumentParser.error` 只寫錯誤種類與已登記的名稱清單，不回顯輸入。`app.worker` 在 `main()` 內的 try 裡才 import，設定不合法時印「變數名：原因」並以 2 結束，不印堆疊。

### 結果

指令不印到 stdout；結果寫成一行 log（stderr，一行 `key=value` 格式，經 `configure_logging`）：

| 欄位                 | 型別                   | 說明                                                 |
| :------------------- | :--------------------- | :--------------------------------------------------- |
| `dailyJobsTriggered` | 逗號分隔的名稱         | 這次觸發的每日工作名稱，依 `DAILY_JOBS` 的順序       |
| `mode`               | `queued`／`in_process` | `queued`：已排進佇列；`in_process`：已在本行程執行完 |

範例：`dailyJobsTriggered=daily_heartbeat mode=queued`

`in_process` 時每支工作另有 `dailyJob=…` 的結果行（見 §log 行）。

### 結束碼

| 結束碼 | 觸發條件                                                                  | 輸出                                                                                                                          |
| :----- | :------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------- |
| 0      | 全部已排進佇列（`queued`），或全部在本行程成功執行（`in_process`）        | `dailyJobsTriggered=… mode=…`                                                                                                 |
| 1      | 排不進佇列（Redis 連不上），或 `in_process` 時有任何一支工作以失敗結束    | 一行 `ERROR`，只寫 `reason`（固定字彙：`queue_unavailable`、`job_failed`）與工作名稱；不含 `REDIS_URL` 或任何設定值、不含堆疊 |
| 2      | 設定不合法（`ConfigError`）；`--job` 不合格式或不是已登記的名稱；未知參數 | 設定錯誤只有「變數名：原因」，不回顯值；名稱錯誤印出已登記的名稱清單（名稱本身不是祕密），不回顯使用者輸入的值                |

### 冪等與重複執行

指令可以重複下，也可以和 beat 的正常觸發撞在一起：每日工作必須冪等（B9），重跑同一天不會產生第二份結果。指令本身不記錄「今天已手動跑過」，也不影響 beat 的 `last_run_at`。

### 測試集答案隔離

無風險。指令只觸發已登記的每日工作，不收任何資料參數、不輸出任何業務資料；示範工作 `daily_heartbeat` 不讀資料庫。`app/scheduler/` 以 import 契約隔離 `app.modules`。標記員碰不到這個介面。

## 設定（非 HTTP）：`DAILY_JOBS_UTC_TIME`

| 項目       | 值                                                                                                                                      |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| 設定層     | `WorkerSettings`（`app/core/config.py`，欄位 `daily_jobs_utc_time`）；`Settings` 繼承它，所以後端也套用同一條驗證                       |
| 型別       | 字串 `HH:MM`，24 小時制，**以 UTC 計**                                                                                                  |
| 必填       | 否                                                                                                                                      |
| 預設       | `18:00`（台灣時間 02:00）；沒設或空字串都套用預設（Compose 以 `${DAILY_JOBS_UTC_TIME:-}` 傳入）                                         |
| 驗證       | 符合 `^([01][0-9]\|2[0-3]):[0-5][0-9]$`，即 `00:00`～`23:59`；不接受秒、時區後綴、單位數小時、前後空白或換行                            |
| 不合法時   | `ConfigError`：`DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)`，只有變數名與原因，不回顯值；行程結束碼非 0，容器起不來        |
| 誰會讀到它 | 只有 `scheduler` 容器的值有作用（決定 beat 每天觸發的時刻）；兩份編排檔**只把它傳給 `scheduler`**，其他服務沒帶時用預設、不影響任何行為 |
| 範圍       | 所有每日工作共用這一個時刻，沒有逐支設定                                                                                                |
| 改值之後   | 重啟 `scheduler` 才生效；新時刻今天已過、而上次觸發在昨天時，重啟後會立刻補觸發一次（每日工作冪等，無害）                               |
| 範例       | `.env`：`DAILY_JOBS_UTC_TIME=18:00`                                                                                                     |

### 測試集答案隔離

無風險：只是一個時刻設定。

## log 行（非 HTTP）

部署者唯一的觀察管道（ADR-008 D4，監控本期不做；待決 #5、#15 裁定 (a)）。每一行都是既有的一行 `key=value` 格式，**不含 task 參數、task 結果、設定值與堆疊內容**（例外型別只寫 `excType`）。Celery 自己對已登記每日工作寫的失敗與重試紀錄（`celery.app.trace`、`celery.beat`）經過濾後也只剩例外型別，不含例外訊息與堆疊。

| 來源                                      | 等級      | 何時                                                         | 欄位                                                                                    |
| :---------------------------------------- | :-------- | :----------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `scheduler` 容器（`LabelSuiteScheduler`） | `INFO`    | beat 啟動                                                    | `scheduler=enabled at=<HH:MM>Z jobs=<逗號分隔的名稱>`                                   |
| 後端（`create_app`）                      | `WARNING` | `CELERY_TASK_ALWAYS_EAGER=true` 時啟動                       | `scheduler=disabled reason=in_process_tasks hint=run_daily_jobs`                        |
| worker（`install_daily_job_log`）         | `INFO`    | 已登記的每日工作開始、成功                                   | `dailyJob=<name> outcome=started`；`dailyJob=<name> outcome=succeeded durationMs=<int>` |
| worker（`install_daily_job_log`）         | `WARNING` | 已登記的每日工作排定重試                                     | `dailyJob=<name> outcome=retry attempt=<int>`                                           |
| worker（`install_daily_job_log`）         | `ERROR`   | 已登記的每日工作最終失敗（重試用盡、永久錯誤、超過時間上限） | `dailyJob=<name> outcome=failed attempts=<int> excType=<例外類別名>`                    |
| worker（`daily_heartbeat`）               | `INFO`    | 每天觸發一次                                                 | `dailyJob=daily_heartbeat outcome=alive`                                                |
| 指令（`run_daily_jobs`）                  | 見上      | 見 §命令列                                                   | `dailyJobsTriggered=…`、`mode=…`、`reason=…`                                            |

寄信等沒有登記成每日工作的 task 不會出現 `dailyJob=` 行。部署者查法：`docker compose logs worker | grep dailyJob=`。

## 容器（非 HTTP）：`scheduler` 服務

| 項目         | 值                                                                                                                    |
| :----------- | :-------------------------------------------------------------------------------------------------------------------- |
| 服務名       | `scheduler`（兩份編排檔都有，一個部署只有一個）                                                                       |
| 對外埠       | 無                                                                                                                    |
| 健康檢查     | 存活心跳檔 `/tmp/label-suite-beat.alive` 在 180 秒內更新過；`interval: 30s`。只代表 beat 活著，**不代表每日工作成功** |
| API 健康檢查 | `GET /api/v1/health` 的回應不變，不回報 `scheduler` 或每日工作的狀態                                                  |
| 環境變數     | 只有 `LOG_LEVEL`、`REDIS_URL`、`DAILY_JOBS_UTC_TIME`；不帶資料庫設定、寄信設定與 `AUTH_SECRET`                        |
| 重啟策略     | `restart: unless-stopped`：觸發時刻 Redis 連不上使 beat 結束時由 Docker 重起                                          |

## 角色與遮蔽

| 介面                  | 系統角色／任務成員身分                 | 遮蔽的欄位                       | 測試集答案隔離 |
| :-------------------- | :------------------------------------- | :------------------------------- | :------------- |
| `run_daily_jobs`      | 不適用（主機或容器內的操作，不經 API） | 無                               | 無風險         |
| `DAILY_JOBS_UTC_TIME` | 不適用                                 | 無                               | 無風險         |
| log 行                | 不適用                                 | 參數、結果、設定值、堆疊一律不寫 | 無風險         |
| `scheduler` 容器      | 不適用                                 | 無                               | 無風險         |
