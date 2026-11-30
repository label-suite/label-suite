## 驗收：daily-scheduler

結論：**通過**

- 驗收對象：`feat/daily-scheduler`，PR #860，issue #857，head `a16af05e`（審查的 Medium 修正在 `45dc6a90`、`a16af05e`）。
- 驗收日：2026-11-30。
- 本 change 是共用基礎建設，沒有實作任何規格頁的驗收標準列（clarification §移出本次的驗收標準：「無」）。規格 01-05 S39～S44 仍由 #726 實作與驗收，本 change 只提供它要用的每日觸發。下表的「對應來源」欄追溯到 delta Requirement 的來源與 clarification 決議，不追溯規格頁。
- 本 change 沒有 HTTP 端點，也沒有畫面（`api-contract.md`「本次無 HTTP API 變更」、`ui-design.md` 無畫面）。因此「各角色呼叫 API」、遮蔽欄位、404/403、Playwright、token 不在前端、依部署設定出現的控制項這幾項都**不適用（N/A）**。這裡用「重新匯出的 `openapi.json` 與 `origin/main` 位元組相同」來證明沒有新增任何角色能到達的端點。

### 證據來源代號

| 代號 | 內容                                                                                                                                                                                                                                                                                                                                       |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PY-S | `cd backend && uv run pytest`（SQLite）：`1994 passed, 5 skipped, 1 warning in 130.79s`。這 5 個 skipped 都是只在 PostgreSQL 上跑的測試：PY-P 多出的 5 個 passed 正好是它們                                                                                                                                                                |
| PY-P | `TEST_DATABASE_URL=postgresql+asyncpg://postgres:…@127.0.0.1:55432/acc uv run pytest`（臨時的 docker `postgres:16`，密碼由 `openssl rand` 產生）：`1999 passed, 1 warning in 162.68s`，0 skipped                                                                                                                                           |
| PY-U | 只跑排程相關的 11 個測試檔（`test_scheduler_jobs`、`test_scheduler_beat`、`test_daily_job_log`、`test_run_daily_jobs`、`test_worker_assembly`、`test_worker_logging`、`test_main`、`test_celery_app`、`test_entry_contracts`、`test_layer_boundaries`、`test_worker_settings`）：`270 passed`                                              |
| LINT | `uv run lint-imports`：`Contracts: 12 kept, 0 broken.`（含 `Scheduler entry does not import modules KEPT`）；`ruff check .` → `All checks passed!`；`ruff format --check .` → `219 files already formatted`；`mypy --strict app` → `Success: no issues found in 73 source files`；`pip-audit` → `No known vulnerabilities found`           |
| CLI  | 在主機的 `backend/` 直接執行 `uv run python -m app.scripts.run_daily_jobs`，執行前清掉 `CORS_ALLOWED_ORIGINS`、`AUTH_SECRET`、`DATABASE_URL`、`REDIS_URL`、`DAILY_JOBS_UTC_TIME`，`SQLITE_PATH` 指到 scratchpad。輸出見下方「觸發指令實測」                                                                                                |
| CI-S | 從 `.github/workflows/ci.yml` 抽出 `compose` job 的「Assert the structure of both orchestration files」原文，用 `COMPOSE_ENV_FILES=.env.example` 在本機照跑，結束碼 0；再對編排檔做 25 種突變，每一種都失敗（見「CI 結構斷言突變」）                                                                                                       |
| LIVE | 兩層實際起來：`docker compose --env-file .env.example up --build --wait --wait-timeout 300`（Lite），以及帶 `openssl rand` 產生的 `AUTH_SECRET`、`POSTGRES_PASSWORD` 起 `-f docker-compose.prod.yml`。Docker 29.9.3，Compose v5.7.1。逐步輸出見「兩層實測」                                                                                |
| SCR  | `node --test scripts/tests/*.test.mjs`：`# tests 815`、`# pass 815`、`# fail 0`（含 `ci-workflow.test.mjs` C7 的 scheduler 斷言與步驟順序）                                                                                                                                                                                                |
| CI   | PR #860 head `a16af05e`，`gh pr checks 860`：20 個 check 全 pass（`api-contract`、`backend-postgres`、`backend-sqlite`、`changes`、`commit-messages`、`compose`、`coverage`、`dependency-audit`、`docs-site`、`e2e`、`format`、`frontend`、`hooks` ×3、`scenario-coverage`、`scripts-tests`、`scripts-tests-windows`、`semgrep`、`specs`） |

### 觸發指令實測（CLI）

| 情境                                                                            | 結束碼 | 輸出（原文）                                                                                                                                                 |
| :------------------------------------------------------------------------------ | :----- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CELERY_TASK_ALWAYS_EAGER=true`，不帶參數                                       | 0      | `dailyJob=daily_heartbeat outcome=started`、`outcome=alive`、`outcome=succeeded durationMs=5`，最後一行 `dailyJobsTriggered=daily_heartbeat mode=in_process` |
| `--job no_such_job`                                                             | 2      | `run_daily_jobs: --job must name a registered daily job: daily_heartbeat`（沒有 `no_such_job`）                                                              |
| `--job Bad-Name`                                                                | 2      | 同上（沒有 `Bad-Name`）                                                                                                                                      |
| `DAILY_JOBS_UTC_TIME=CANARY-25:61`                                              | 2      | `run_daily_jobs: DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)`（沒有 CANARY、沒有 `Traceback`）                                                   |
| `--force=CANARY-arg`                                                            | 2      | `run_daily_jobs: unknown or malformed arguments; the only option is --job <name>`                                                                            |
| `--job daily_heartbeat --job daily_heartbeat`                                   | 2      | `run_daily_jobs: --job may be given once`                                                                                                                    |
| `CELERY_TASK_ALWAYS_EAGER=false REDIS_URL=redis://canary-host-unreachable:6390` | 1      | 一行 `level=ERROR … msg=dailyJobsFailed=daily_heartbeat reason=queue_unavailable`（沒有 `canary-host-unreachable`、沒有 `Traceback`）                        |
| Lite 容器內 `run --rm --no-deps -T backend … --job daily_heartbeat`             | 0      | `dailyJobsTriggered=daily_heartbeat mode=queued`                                                                                                             |
| Lite 容器內 `--job no_such_job`                                                 | 2      | 同主機                                                                                                                                                       |

以上的錯誤輸出都只有一行，沒有回顯任何設定值或使用者輸入。

### 兩層實測（LIVE）

**Lite 層**

- `up --build --wait --wait-timeout 300` 結束碼 0，約 23 秒完成。`docker compose ps`：backend、frontend、redis、worker、scheduler 都是 `healthy`，migrate 為 `Exited (0)`。只有 frontend 有 `0.0.0.0:8080->80/tcp`。
- `curl http://localhost:8080/api/v1/health` 回 HTTP 200，body 是 `{"success":true,"code":"OK",…,"data":{"status":"ok","database":"ok"},…}`。
- `docker compose logs --no-log-prefix scheduler` 的內容：
  ```
  timestamp=2026-11-30T07:37:59.878Z level=INFO logger=celery.beat traceId=- msg=beat: Starting...
  timestamp=2026-11-30T07:37:59.890Z level=INFO logger=app.scheduler traceId=- msg=scheduler=enabled at=18:00Z jobs=daily_heartbeat
  ```
  啟用紀錄那一行符合 `^timestamp=\S+Z level=INFO logger=\S+ traceId=- .*scheduler=enabled at=\d{2}:\d{2}Z jobs=\S+.*$`（命中 1 行）。前面那段 `celery beat v5.7.0 … is starting` 橫幅是框架直接印到標準輸出的，依 `server-logging` delta 不算紀錄，不在格式要求內。橫幅裡的 broker 顯示為 `redis://:**@redis:6379/0`。
- `docker inspect` 讀到的 `HostConfig.PortBindings`：redis、worker、scheduler、backend 都是 `{}`。`docker compose port redis 6379` 與 `port scheduler 8000` 都印 `:0`，不是 `host:port` 的形式。`ps` 中 scheduler、worker 顯示的 `8000/tcp` 是映像 `EXPOSE` 宣告的埠，沒有發布出去。
- `RestartPolicy`：scheduler 是 `unless-stopped`，其他服務都是 `no`。
- scheduler 容器的應用環境變數只有 `REDIS_URL=redis://redis:6379`、`DAILY_JOBS_UTC_TIME=18:00`、`LOG_LEVEL=INFO` 這三個，其餘都是映像自帶的 `PATH`、`LANG`、`PYTHON*`。唯一的掛載是 `label-suite_label-suite-beat` → `/app/beat`。
- backend 的 log 中 `scheduler=disabled` 出現 0 次（容器內不帶 eager）。
- 手動觸發：`docker compose run --rm --no-deps -T backend python -m app.scripts.run_daily_jobs --job daily_heartbeat` 結束碼 0，輸出 `dailyJobsTriggered=daily_heartbeat mode=queued`。1 秒內 worker 寫出：
  ```
  … logger=celery.worker.strategy … msg=Task app.scheduler.tasks.daily_heartbeat[06383e26-…] received
  … logger=app.scheduler … msg=dailyJob=daily_heartbeat outcome=started
  … logger=app.scheduler … msg=dailyJob=daily_heartbeat outcome=alive
  … logger=app.scheduler … msg=dailyJob=daily_heartbeat outcome=succeeded durationMs=4
  … logger=celery.app.trace … msg=Task app.scheduler.tasks.daily_heartbeat[06383e26-…] succeeded in 0.00505…s
  ```
  結果庫 `redis-cli -n 1 keys '*'` 是空的，表示工作結果沒有被保存。
- 非檔案路徑：`/some/client/route` 回 `200 text/html`。
- `docker compose stop scheduler` 之後，健康檢查仍回 `code=OK`，`data` 的鍵只有 `["database","status"]`。過 5 秒 scheduler 仍是 `exited (0)`，證明手動停止時不會被重起（`unless-stopped`）。`start` 之後恢復。
- **重啟保留狀態**：先 `docker compose down`（不帶 `-v`），兩個具名 volume 都還在；再 `up --wait --wait-timeout 300`，scheduler 回到 `healthy`。`ls /app/beat` 仍有 `celerybeat-schedule`；volume 的 `CreatedAt` 前後都是 `2026-11-30T07:37:53Z`。把狀態檔複製一份來讀，`daily_heartbeat.last_run_at` 仍是第一次啟動時的 `07:37:59.884825+00:00`，不是重啟的時刻，表示狀態確實是從 volume 讀回來的。第一次啟動就把 `last_run_at` 記成啟動時刻，正對應「狀態不存在時視為剛送出過、不補送」。
- **真實時鐘觸發**（不屬於任何 Scenario，額外驗證）：用 `--env-file` 疊加 `DAILY_JOBS_UTC_TIME=07:41` 重建 scheduler，啟用紀錄為 `at=07:41Z`。到點後 beat 寫 `07:41:00.065Z … Scheduler: Sending due task daily_heartbeat`，worker 在 `07:41:00.088Z` 寫 `outcome=succeeded`，整段只送了一次。
- **真實停機補觸發**（額外驗證）：先把觸發時刻改成 `07:43`，在 `07:42:59` `down`（不帶 `-v`），等過了 `07:43` 才在 `07:43:12` `up`。scheduler 寫完啟用紀錄後，`07:43:12.431Z` 立即 `Sending due task daily_heartbeat`，worker 執行成功。之後再觀察 70 秒，`Sending due` 一共只有 1 次。

**正式層**（`AUTH_SECRET`、`POSTGRES_PASSWORD` 都用 `openssl rand` 產生）

- `up --build --wait --wait-timeout 300` 結束碼 0。db、backend、worker、redis、scheduler、frontend 都是 healthy，migrate 為 `Exited (0)`，只有 frontend 發布 8080。健康檢查的 `data` 為 `{"status":"ok","database":"ok"}`。
- 啟用紀錄：`timestamp=2026-11-30T07:45:07.435Z level=INFO logger=app.scheduler traceId=- msg=scheduler=enabled at=18:00Z jobs=daily_heartbeat`。
- `PortBindings`：redis、worker、scheduler、backend、db 都是 `{}`。scheduler 是 `restart=unless-stopped`，其他都是 `no`。
- scheduler 的應用環境變數只有 `LOG_LEVEL=INFO`、`REDIS_URL=redis://redis:6379`、`DAILY_JOBS_UTC_TIME=18:00`，沒有 `DATABASE_URL`、`AUTH_SECRET`、`RESEND_API_KEY`、`MAIL_FROM`。唯一的掛載是 `label-suite-prod_beat-state` → `/app/beat`。
- 手動觸發結束碼 0，輸出 `dailyJobsTriggered=daily_heartbeat mode=queued`，1 秒內 worker 依序寫出 `started`、`alive`、`succeeded durationMs=8`。
- `stop scheduler` 之後健康檢查仍是 `OK`，`data` 的鍵只有 `database`、`status`。
- 整個正式層的 `logs` 用產生的 `AUTH_SECRET`、`POSTGRES_PASSWORD`、`CANARY`、`Traceback` 去搜，命中 0 行。
- `down`（不帶 `-v`）之後 `beat-state`、`pg-data` 都還在；再 `up --wait`，`/app/beat/celerybeat-schedule` 仍在，`last_run_at` 仍是 `07:45:07.431129+00:00`，scheduler 為 healthy。
- `stop db` 之後 83 秒，backend 轉為 `unhealthy`（既有 Scenario「資料庫不可用時後端被判為不健康」，本 change 有重新列出這條 Requirement）。

### CI 結構斷言突變（CI-S）

在 scratchpad 複製兩份編排檔，每次只改一處，再照跑 CI 的結構斷言 step。原始檔照跑的結束碼為 0；下列 25 種突變全部以 1 結束，且錯誤點名是哪一層、哪一項：

| 突變（Lite 與 prod 各做一次）                                 | `::error::` 訊息                                                                                  |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------ |
| 刪掉 `scheduler`                                              | `a scheduler service on the backend image running beat is required`                               |
| scheduler 改用其他映像                                        | 同上                                                                                              |
| scheduler 加 `ports`                                          | `only frontend may publish ports`                                                                 |
| scheduler 加 `deploy.replicas: 2`                             | `scheduler must restart unless-stopped, with no replicas, a scale of 1 and no ports`              |
| 拿掉 `restart`                                                | 同上                                                                                              |
| scheduler 加 `DATABASE_URL`／`AUTH_SECRET`                    | `scheduler environment must be exactly LOG_LEVEL, REDIS_URL and DAILY_JOBS_UTC_TIME`              |
| worker 加 `DAILY_JOBS_UTC_TIME`                               | `only scheduler may get DAILY_JOBS_UTC_TIME`                                                      |
| worker 的 command 加 `-B`                                     | `no service but scheduler may run beat, -B or --beat, also inside a shell command`                |
| worker 改成 `sh -c "… beat & … worker"`                       | 由更早的 `worker must listen on default,scoring with concurrency 2` 擋下                          |
| backend 改成 `sh -c "celery … beat & uvicorn …"`（只做 Lite） | `no service but scheduler may run beat, -B or --beat, also inside a shell command`                |
| scheduler 改掛其他 volume                                     | `scheduler alone must mount label-suite-beat／beat-state at /app/beat, and no other named volume` |
| scheduler 加 `CELERY_TASK_ALWAYS_EAGER`                       | `no container may get CELERY_TASK_ALWAYS_EAGER`                                                   |

### Scenario 結果

#### daily-scheduler（ADDED，全新 capability）

| Scenario                                           | 對應來源                | 證據                                                                                                                                                                                                                                                                | 結果 |
| :------------------------------------------------- | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 到了每日觸發時刻，已登記的每日工作被送進佇列並執行 | #857 驗收 1、3；B9、B13 | `test_worker_assembly.py::test_at_the_trigger_time_each_daily_job_is_queued_and_run`（子行程匯入真的 `app.worker`、假時鐘、`PublishSpy`，再以 eager 執行攔到的送出）；LIVE 真實時鐘觸發                                                                             | 通過 |
| 以假時鐘驅動，每日工作在設定時刻被觸發一次         | #857 驗收 1；ADR-008 D7 | `test_scheduler_beat.py::test_a_daily_job_is_published_once_at_the_trigger_time_and_again_next_day`：四步送出數為 `[0, 1, 0, 1]`，共 2 則，`args=[]`、`kwargs={}`、`routing_key=default`；`memory://` broker，不連 Redis                                            | 通過 |
| 預設時刻是 18:00 UTC                               | T2                      | `test_the_default_trigger_time_is_18_00_utc`（`17:59`→0、`18:00`→1）；LIVE 兩層都是 `at=18:00Z`                                                                                                                                                                     | 通過 |
| 登記一列後就被排進每日觸發                         | #857 需求 3；D15、T5    | `test_worker_assembly.py::test_one_added_registration_is_triggered_with_the_others`                                                                                                                                                                                 | 通過 |
| 排程表與登記清單一致                               | T5                      | `test_the_beat_schedule_matches_the_registered_daily_jobs`（含 `ignore_result`）                                                                                                                                                                                    | 通過 |
| 名稱重複或不合格時拒絕                             | T5                      | `test_scheduler_jobs.py::test_duplicate_names_are_refused_naming_the_duplicate`、`test_a_badly_named_daily_job_is_refused_naming_it`                                                                                                                                | 通過 |
| 每日工作帶上時間上限送出                           | B9、T1                  | `test_a_daily_job_is_published_with_its_time_limits_and_no_expiry`：`timelimit == [300, 270]`、`expires is None`                                                                                                                                                    | 通過 |
| 時間上限超過 300 秒的登記被拒絕                    | B9、T1                  | `test_a_hard_limit_over_300_seconds_is_refused`                                                                                                                                                                                                                     | 通過 |
| 超過時間上限的每日工作記為失敗                     | B9、T1                  | `test_daily_job_log.py::test_a_daily_job_over_its_hard_limit_is_logged_failed_once`：`outcome=failed attempts=1 excType=billiard.exceptions.TimeLimitExceeded`，沒有 retry                                                                                          | 通過 |
| 一支每日工作失敗不影響其他每日工作                 | B9、Q4                  | `test_one_failing_daily_job_does_not_stop_the_others`：A failed 1 行、B succeeded 1 行，隔天 A、B 各再送出一次                                                                                                                                                      | 通過 |
| 停機跨過觸發時刻，重新啟動後補觸發一次             | Q2；01-05 S44 的前提    | `test_a_restart_after_missed_days_publishes_once_then_daily`：`[1, 0, 1]`；`test_the_catch_up_relies_on_no_cron_starting_deadline`；LIVE 真實停機補觸發一次                                                                                                         | 通過 |
| 沒錯過觸發時刻時重啟不補送                         | Q2                      | `test_a_restart_after_todays_publish_publishes_nothing`：`[0, 0]`                                                                                                                                                                                                   | 通過 |
| 保存的狀態不存在時不補送                           | Q2                      | `test_a_first_start_after_the_trigger_time_waits_for_the_next_day`：`[0, 0, 1]`；LIVE 第一次啟動的 `last_run_at` 等於啟動時刻                                                                                                                                       | 通過 |
| 沒有每日觸發者的執行方式在啟動時標示未啟用         | #857 需求 2；Q3；B10    | `test_main.py::test_in_process_tasks_log_one_scheduler_disabled_warning_and_start`；本機帶 eager 呼叫 `create_app()`：恰好 1 行 `level=WARNING logger=app.main … msg=scheduler=disabled reason=in_process_tasks hint=run_daily_jobs`                                | 通過 |
| 背景工作走佇列時不寫未啟用標示                     | Q3                      | `test_queued_tasks_log_no_scheduler_disabled_line`；本機 eager=false 時命中 0 行；LIVE 兩層 backend log 命中 0 行                                                                                                                                                   | 通過 |
| 以指令立即觸發每日工作                             | Q3                      | LIVE Lite 與正式層：結束碼 0，`mode=queued`，1 秒內 worker 寫出 `outcome=succeeded`                                                                                                                                                                                 | 通過 |
| 行程內執行時指令自己跑完每日工作                   | Q3                      | `test_in_process_the_command_runs_every_daily_job_itself`；CLI 結束碼 0                                                                                                                                                                                             | 通過 |
| 指令送出的工作帶時間上限                           | Q3、B9                  | `test_queued_the_command_publishes_with_the_time_limits`                                                                                                                                                                                                            | 通過 |
| 指定未登記的工作名稱                               | B10、S9                 | `test_an_unregistered_job_name_lists_the_registered_ones`；CLI 與容器內都是結束碼 2                                                                                                                                                                                 | 通過 |
| 工作名稱不合格式                                   | B10、S9                 | `test_a_badly_shaped_job_name_lists_the_registered_ones`；CLI 結束碼 2                                                                                                                                                                                              | 通過 |
| 設定不合法時指令拒絕執行                           | B10、S9                 | `test_a_bad_setting_stops_the_command_naming_only_the_variable`；CLI 結束碼 2，沒有 CANARY、沒有 Traceback                                                                                                                                                          | 通過 |
| 帶未知參數                                         | S9                      | `test_an_unknown_argument_is_refused_without_echoing_it`；CLI 結束碼 2                                                                                                                                                                                              | 通過 |
| 佇列服務連不上                                     | S9                      | `test_an_unreachable_queue_ends_with_1_without_the_address`；CLI 結束碼 1，輸出 `reason=queue_unavailable`，沒有主機名稱                                                                                                                                            | 通過 |
| 行程內執行時有工作失敗                             | api-contract 結束碼     | `test_in_process_a_failing_job_ends_with_1_naming_it`                                                                                                                                                                                                               | 通過 |
| 成功的每日工作留下開始與成功兩行                   | Q4；ADR-008 D4          | `test_a_successful_daily_job_logs_started_then_succeeded`；LIVE worker 的 log                                                                                                                                                                                       | 通過 |
| 重試與最終失敗的紀錄                               | Q4、S9                  | `test_a_retry_then_a_final_failure_log_only_the_exception_type`：`WARNING outcome=retry attempt=1`，`ERROR outcome=failed attempts=2 excType=builtins.ValueError`，沒有 CANARY、沒有 Traceback                                                                      | 通過 |
| 寄信工作不出現每日工作紀錄                         | Q4                      | `test_a_mail_task_writes_no_daily_job_line`                                                                                                                                                                                                                         | 通過 |
| 每日工作失敗時框架紀錄不含例外訊息                 | S9、Q4                  | `test_celery_trace_records_of_a_daily_job_keep_only_the_exception_type`（`CANARY-retry`、`CANARY-daily`、`Traceback` 都不在輸出與 caplog 中，`exc_info` 都是 None）；`test_celery_trace_records_of_other_tasks_are_left_alone` 證明 filter 只作用在已登記的每日工作 | 通過 |
| 排程送出失敗時框架紀錄不含例外訊息                 | S9、Q4                  | `test_a_failed_beat_publish_keeps_only_the_exception_type`（`CANARY-publish`，只剩 `excType=celery.beat.SchedulingError`）；`test_an_unreachable_broker_at_the_trigger_time_logs_no_address`                                                                        | 通過 |
| 示範工作寫出存活紀錄                               | #857 驗收 3；Q4         | `test_daily_heartbeat_writes_one_alive_line_and_opens_no_database`（攔下 `sqlite3.connect`、`create_engine`、`create_async_engine`）；`test_daily_heartbeat_takes_no_argument_keeps_no_result_and_never_retries`                                                    | 通過 |
| 兩層的排程容器寫出啟用紀錄                         | #857 需求 2             | LIVE 兩層都有 `scheduler=enabled at=18:00Z jobs=daily_heartbeat`                                                                                                                                                                                                    | 通過 |
| API 契約沒有排程相關的路徑                         | Hard Rule 6             | 重新匯出的 `backend/openapi.json` 與 `origin/main` 位元組相同（`git diff --quiet origin/main HEAD -- openapi.json`），12 個 path 中沒有任何一個含 `schedul` 或 `daily`                                                                                              | 通過 |

#### container-runtime

| Scenario                              | 對應來源       | 證據                                                                                                                                                                                                         | 結果 |
| :------------------------------------ | :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| Lite 編排以預設值起服務並通過健康檢查 | ADR-008 D1、Q1 | LIVE：5 個服務都 healthy，migrate 0，健康檢查 200 `ok/ok`。改用 `--env-file .env.example`，沒有複製 `.env`，兩者的效果相同                                                                                   | 通過 |
| 範例檔寫出容器編排工具的最低版本      | ADR-008 D1     | `.env.example:12` 與 `architecture.mdx:405` 都寫 v2.20.0                                                                                                                                                     | 通過 |
| 只有前端服務發布主機埠                | ADR-008 D2     | 兩層 `config --format json` 中有 `ports` 的只有 `["frontend"]`，兩份都各有一個 redis、worker、scheduler；CI-S                                                                                                | 通過 |
| 後端不能從主機直接連線                | ADR-008 D2     | LIVE 兩層 backend 的 `PortBindings` 都是 `{}`，經 8080 回 200。主機的 8000 埠被一個無關的本機行程佔用，所以這次沒用 `curl localhost:8000` 測，改以 `PortBindings` 為證                                       | 通過 |
| Redis 沒有對應的主機埠                | Q3             | LIVE：redis、worker、scheduler 的 `PortBindings` 都是 `{}`；`docker compose port redis 6379` 印 `:0`，不是 `host:port`                                                                                       | 通過 |
| 非檔案路徑回前端頁面                  | ADR-008 D2     | LIVE `200 text/html`                                                                                                                                                                                         | 通過 |
| 資料庫不可用時後端被判為不健康        | health-check   | LIVE 正式層 `stop db` 之後 83 秒轉為 `unhealthy`                                                                                                                                                             | 通過 |
| 後端健康檢查的輪詢設定                | ADR-008 D4     | CI-S                                                                                                                                                                                                         | 通過 |
| Redis 與 worker 的健康檢查設定        | 既有           | CI-S；兩層 `ps` 都是 healthy                                                                                                                                                                                 | 通過 |
| scheduler 的健康檢查設定              | Q4             | 兩層 `config`：`interval: 30s`，`test` 為 `python -c` 檢查 `/tmp/label-suite-beat.alive` 的 mtime 在 180 秒內；CI-S 的突變                                                                                   | 通過 |
| worker 停止不影響網站的健康檢查       | ADR-008 D4     | 既有行為；本 change 沒有動 worker 的健康檢查與 `/health`（PY-S `integration/test_health.py`、CI `compose`）                                                                                                  | 通過 |
| scheduler 停止不影響網站的健康檢查    | Q4             | LIVE 兩層 `stop scheduler` 後仍是 `OK`，`data` 的鍵只有 `database`、`status`                                                                                                                                 | 通過 |
| 編排檔不把 eager 傳進容器             | ADR-003 D8     | `.env.example` 含 `CELERY_TASK_ALWAYS_EAGER=true`，兩層展開後帶這個變數的服務清單為 `[]`；CI-S 的突變                                                                                                        | 通過 |
| scheduler 與後端用同一個映像          | D11            | 兩層 `config`：`image` 相同，`command` 為 `celery -A app.worker beat --schedule /app/beat/celerybeat-schedule`，`depends_on` 只有 `redis: service_healthy`，`restart: unless-stopped`；LIVE 的 RestartPolicy | 通過 |
| 只有 scheduler 執行每日排程           | T3             | 兩層 `config`：`deploy` 與 `scale` 都是 null，其他服務的 command 都不含 beat；CI-S 的突變（`-B`、`sh -c`）                                                                                                   | 通過 |
| 兩層的 scheduler 掛專用 volume        | Q2、T4         | `config`：Lite 是 `label-suite-beat:/app/beat`，prod 是 `beat-state:/app/beat`，其他服務沒有掛這兩個；scheduler 沒有掛 `label-suite-data`                                                                    | 通過 |
| 重啟後排程狀態保留                    | Q2、T4         | LIVE 兩層 `down`（不帶 `-v`）再 `up --wait`：狀態檔還在，`last_run_at` 沒變，scheduler 為 healthy                                                                                                            | 通過 |
| 範例檔說明每日觸發時刻                | T2             | `.env.example:141-149`：寫了 UTC、`HH:MM`、`18:00` 即台灣 02:00、只有 scheduler 讀它、重啟才生效且可能當天補觸發；值為 `18:00`；以它起的 Lite 層 scheduler 為 healthy                                        | 通過 |

#### runtime-config

| Scenario                                   | 對應來源       | 證據                                                                                                                                                                                                                                                                                                                                 | 結果 |
| :----------------------------------------- | :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 編排檔把 LOG_LEVEL 傳進後端容器            | #567、Q4       | 疊加 `LOG_LEVEL=WARNING`：兩層的 backend、worker、scheduler 都是 `WARNING`；拿掉 `LOG_LEVEL` 後三者都是 `INFO`                                                                                                                                                                                                                       | 通過 |
| worker 不需要 API 專用的設定               | 既有           | `test_worker_settings_load_without_*`、`test_the_worker_loads_without_api_only_settings`                                                                                                                                                                                                                                             | 通過 |
| worker 的設定不合格時拒絕啟動              | 既有           | `test_the_worker_refuses_a_bad_log_level_without_echoing_it`                                                                                                                                                                                                                                                                         | 通過 |
| scheduler 只靠佇列與觸發時刻的設定就能載入 | Q1、T2         | `test_the_scheduler_loads_with_only_the_queue_and_daily_time_settings`；LIVE 的 scheduler 只帶三個變數就 healthy                                                                                                                                                                                                                     | 通過 |
| 每日觸發時刻的設定不合法時拒絕啟動         | T2、S9         | `test_a_bad_daily_jobs_time_fails_without_echoing_the_value`（`24:00`、`3:00`、`03:00:00`、`03:00+08:00`、`03:00\n`、` 03:00`、`03:60`、`CANARY-25:61`，`Settings` 與 `WorkerSettings` 各跑一次）；`test_worker_assembly.py::test_the_worker_refuses_a_bad_daily_jobs_time_without_echoing_it`；CLI（未設 CORS）結束碼 2，訊息為原句 | 通過 |
| 每日觸發時刻的預設與邊界                   | T2             | `test_the_daily_jobs_time_defaults_to_18_00_and_accepts_both_bounds`（未設、空字串、`00:00`、`23:59`）                                                                                                                                                                                                                               | 通過 |
| 後端也套用同一條驗證                       | T2             | `test_main.py::test_create_app_refuses_a_bad_daily_jobs_time_without_echoing_it`；本機帶合法 CORS 加 `CANARY-25:61` 呼叫 `create_app()`：結束碼 1，`ConfigError: DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)`，輸出中 CANARY 命中 0                                                                                      | 通過 |
| scheduler 不帶資料庫設定與祕密             | Hard Rule 6、8 | 兩層 `config`：環境變數的鍵集合恰為三個，`REDIS_URL=redis://redis:6379`；LIVE `docker inspect` 的結果相同                                                                                                                                                                                                                            | 通過 |
| 每日觸發時刻只傳給 scheduler               | T2             | 疊加 `DAILY_JOBS_UTC_TIME=03:30`：兩層都只有 `[{"scheduler":"03:30"}]`；未設時 scheduler 拿到 `""`                                                                                                                                                                                                                                   | 通過 |

#### backend-code-boundaries

| Scenario                                            | 證據                                                                                                                                                                                                                                         | 結果 |
| :-------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 新的頂層套件未歸類時測試失敗                        | `test_entry_contracts.py::test_guard_names_a_stray_top_level_package`                                                                                                                                                                        | 通過 |
| 已登記的入口套件被放進檢查來源時測試失敗            | `test_guard_names_a_registered_entry_listed_in_a_contract`                                                                                                                                                                                   | 通過 |
| 入口契約漏列既有頂層套件時測試失敗                  | `test_guard_names_the_contract_and_the_package_it_leaves_out`                                                                                                                                                                                | 通過 |
| 檢查來源寫成整個 app 時通過守門測試                 | `test_guard_accepts_a_contract_whose_source_is_the_whole_app`                                                                                                                                                                                | 通過 |
| 既有的 app 通過守門測試                             | `test_every_top_level_package_of_the_real_app_is_classified`、`test_every_entry_contract_checks_the_scheduler_package`、`test_the_scheduler_package_is_not_a_registered_entry`、`test_every_entry_contract_checks_the_worker_assembly_point` | 通過 |
| worker 組裝點直接 import 對外 HTTP 客戶端時檢查失敗 | `test_layer_boundaries.py::test_worker_assembly_importing_httpx_fails`                                                                                                                                                                       | 通過 |
| 每日排程套件直接 import 對外 HTTP 客戶端時檢查失敗  | `test_entry_contracts.py::test_the_scheduler_package_importing_httpx_fails`                                                                                                                                                                  | 通過 |
| 乾淨的樣本樹通過全部契約                            | `test_clean_tree_with_main_importing_several_routers_passes`；LINT 12 kept                                                                                                                                                                   | 通過 |
| 刪一條契約同時加一條時測試失敗                      | `test_name_diff_sees_one_removed_and_one_added_when_the_count_is_unchanged`、`test_real_contract_names_equal_the_expected_set`、`test_the_real_backend_has_twelve_contracts`                                                                 | 通過 |
| 每條新契約都有會失敗的樣本                          | `test_violating_import_fails_and_names_the_contract`（參數化）＋各條契約的違規樣本                                                                                                                                                           | 通過 |
| 每日排程套件匯入業務模組時檢查失敗                  | `test_scheduler_package_importing_a_module_fails`                                                                                                                                                                                            | 通過 |
| 每日排程套件經中介套件間接匯入業務模組時也被擋      | `test_scheduler_package_reaching_a_module_through_a_relay_package_fails`                                                                                                                                                                     | 通過 |

#### ci-quality-gates

| Scenario                                     | 證據                                                                                                                                                                                      | 結果 |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 缺必要設定卻沒有被拒絕時 CI 失敗             | 既有 step 7–9 沒有改；CI `compose` pass；SCR                                                                                                                                              | 通過 |
| 服務逾時未健康時 CI 失敗                     | `up --wait --wait-timeout 300` 仍在 step 16、29；SCR                                                                                                                                      | 通過 |
| 編排工具版本過舊時 CI 失敗                   | step 1 沒有改；SCR                                                                                                                                                                        | 通過 |
| 動到公開入口時 CI 驗證兩層的安全標頭         | CI `compose` pass（兩層的標頭、停掉後端後的標頭、瀏覽器檢查）                                                                                                                             | 通過 |
| 編排檔少了 worker 或 worker 發布埠時 CI 失敗 | CI-S 原檔通過；SCR C7                                                                                                                                                                     | 通過 |
| 容器帶 eager 時 CI 失敗                      | CI-S 突變 `eager`（Lite、prod）                                                                                                                                                           | 通過 |
| worker 停機寬限不足時 CI 失敗                | 既有斷言沒有改；SCR                                                                                                                                                                       | 通過 |
| worker 沒有回應 ping 時 CI 失敗              | 既有 step 18、31 沒有 `continue-on-error`（`ci.yml` 中沒有任何 `continue-on-error`）                                                                                                      | 通過 |
| scheduler 的結構不符時 CI 失敗               | CI-S 的 25 種突變全部以 1 結束，並點名是哪一層、哪一項                                                                                                                                    | 通過 |
| scheduler 沒有啟用紀錄時 CI 失敗             | step 19、32 為 `docker compose logs --no-color scheduler \| grep -F 'scheduler=enabled'`：grep 沒命中就以 1 結束，而且沒有 `continue-on-error`；SCR `ci-workflow.test.mjs:664` 驗步驟順序 | 通過 |
| 示範用每日工作沒有被執行時 CI 失敗           | step 20、33：`run` 失敗時 bash `-e` 直接結束；輪詢 60 秒沒看到就 `::error::<tier>: …` 後 `exit 1`；SCR；LIVE 兩層的正向路徑                                                               | 通過 |

#### server-logging

| Scenario                             | 證據                                                                                                                                                                                            | 結果 |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| scheduler 的啟用紀錄為一行 key=value | LIVE Lite：符合正規式的有 1 行；正式層的格式相同                                                                                                                                                | 通過 |
| scheduler 以 LOG_LEVEL 決定輸出等級  | `test_worker_logging.py::test_the_scheduler_follows_log_level`：沒有任何 `level=INFO` 的行，`WARNING` 那一行符合 `^timestamp=\S+Z level=WARNING logger=celery.beat traceId=- msg=beat warning$` | 通過 |
| scheduler 的例外紀錄只寫例外型別     | `test_scheduler_exception_records_carry_only_the_type`；`test_daily_job_log.py::test_beat_records_with_an_exception_keep_only_its_type`（`CANARY-raised`、`CANARY-x`、`CANARY-attached`）       | 通過 |

#### spec 以外觀察到的行為

- 第一次啟動時，beat 把 `last_run_at` 記成啟動時刻（實測 `07:37:59.884825+00:00`），符合「狀態不存在時不補送」。
- 改了觸發時刻之後重啟，如果新的時刻今天已經過了、上次送出又早於它，就會當天立即補送一次（實測 `07:43` 那一輪）。`.env.example` 的註解已經寫明這一點。
- scheduler 與 worker 在 `docker compose ps` 中顯示 `8000/tcp`，這是映像 `EXPOSE` 帶來的，沒有發布到主機，`PortBindings` 都是 `{}`。

### 規格頁驗收標準覆蓋

本 change 不實作任何規格頁的驗收條目。`clarification.md` §移出本次的驗收標準為「無」。規格 01-05 的 S39～S44（登入狀態紀錄的保留與到期清理）仍完整屬於 #726，由 #726 實作與驗收；本 change 只提供它依賴的每日觸發與補觸發機制，issue 上的關係是 #726 blocked-by #857。所以本表沒有任何列，也不需要移交清單。

| 規格頁 | 驗收標準（Scenario 名稱） | 去處 | 本次驗到哪裡／說明       |
| :----- | :------------------------ | :--- | :----------------------- |
| （無） | —                         | —    | 本 change 沒有規格頁範圍 |

### Decision Table

本 change 沒有端點、系統角色或任務成員身分。下表的維度改成「執行方式 × 觸發來源 × 時刻與狀態 × 輸入」。

| 執行方式        | 觸發來源                | 時刻／保存的狀態                     | 輸入                                               | 預期                                                                    | 驗證方式               | 結果 |
| :-------------- | :---------------------- | :----------------------------------- | :------------------------------------------------- | :---------------------------------------------------------------------- | :--------------------- | :--- |
| 佇列（兩層）    | beat                    | 觸發時刻之前                         | —                                                  | 不送出                                                                  | 自動化（假時鐘）       | 通過 |
| 佇列            | beat                    | 剛到觸發時刻、同一分鐘再檢查、隔天   | —                                                  | 送 1 次、0 次、1 次                                                     | 自動化 + LIVE 真實時鐘 | 通過 |
| 佇列            | beat                    | 未設時刻                             | 未設或空字串                                       | 18:00 UTC                                                               | 自動化 + LIVE          | 通過 |
| 佇列            | beat 重啟               | 錯過 1 天以上                        | —                                                  | 立即補 1 次，之後每天 1 次                                              | 自動化 + LIVE          | 通過 |
| 佇列            | beat 重啟               | 今天已送                             | —                                                  | 不送                                                                    | 自動化                 | 通過 |
| 佇列            | beat 首次啟動           | 沒有狀態檔、觸發時刻已過             | —                                                  | 不送，等到隔天                                                          | 自動化 + LIVE          | 通過 |
| 佇列            | beat                    | 送出時丟例外                         | `CANARY-publish`                                   | 只留例外型別，當天跳過                                                  | 自動化                 | 通過 |
| 佇列            | beat                    | 觸發時刻 broker 連不上               | `redis://127.0.0.1:1`                              | 丟 `OperationalError`（容器裡 beat 結束後由 Docker 重起），log 沒有位址 | 自動化                 | 通過 |
| 佇列            | worker 執行             | 工作成功、重試後失敗、永久失敗、逾時 | `CANARY-*` 例外                                    | 固定欄位的 log，只留例外型別，其他工作不受影響                          | 自動化                 | 通過 |
| 佇列            | 指令                    | Redis 可用                           | `--job daily_heartbeat`                            | 結束碼 0，`mode=queued`，worker 執行成功                                | LIVE 兩層              | 通過 |
| 佇列            | 指令                    | Redis 連不上                         | `redis://canary-host-unreachable:6390`             | 結束碼 1，`reason=queue_unavailable`，不帶主機名稱                      | 自動化 + CLI           | 通過 |
| 行程內（eager） | 指令                    | —                                    | 不帶參數                                           | 結束碼 0，`mode=in_process`                                             | 自動化 + CLI           | 通過 |
| 行程內          | 指令                    | 一支工作失敗                         | —                                                  | 結束碼 1，`reason=job_failed` 並列出名稱                                | 自動化                 | 通過 |
| 任一            | 指令                    | —                                    | `--job` 未登記、不合格式、重複；未知參數；位置參數 | 結束碼 2，不回顯輸入                                                    | 自動化 + CLI           | 通過 |
| 任一            | 指令、worker、API、beat | —                                    | `DAILY_JOBS_UTC_TIME` 不合法（8 種）               | 拒絕啟動，訊息為固定原句，不回顯值                                      | 自動化 + CLI           | 通過 |
| 行程內          | API 啟動                | —                                    | eager=true／false                                  | 恰好 1 行 WARNING／0 行                                                 | 自動化 + 本機          | 通過 |
| 編排            | 部署                    | 結構突變 25 種                       | —                                                  | CI 結構斷言失敗並點名                                                   | CI-S                   | 通過 |

### Hard Rule 必驗項

| 規則                      | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 結果 |
| :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動            | 每日排程不碰任務類型，沒有 `input_type`／`outputs[]` 的路徑，所以換組合重跑不適用（clarification §任務設定驅動）。登記一支每日工作只需要在組裝點加一列 `DailyJob`，不必改排程核心（`test_one_added_registration_is_triggered_with_the_others`）                                                                                                                                                                                                                 | 通過 |
| 6 測試集答案不外露        | 沒有新增端點：重新匯出的 `openapi.json` 與 `origin/main` 位元組相同，前端產生的型別沒有差異，`endpoint-authorization.mdx` 沒有改動，標記員能到達的 payload 也沒有任何變化。`app.scheduler` 依 import 契約到不了 `app.modules`，有直接與間接兩個常駐違規樣本（LINT 12 kept）。scheduler 容器拿不到 `DATABASE_URL` 與任何祕密（LIVE `docker inspect`）。`daily_heartbeat` 不開資料庫（測試攔截了連線函式）。每日工作不收參數，結果不保存（Redis 結果庫 0 個 key） | 通過 |
| S9 log 不含 PII 或 secret | 用 CANARY 測過的路徑：框架的 trace、beat 送出失敗、broker 連不上、beat 自己的例外、指令的四種錯誤。正式層整段 log 用產生的 `AUTH_SECRET`、`POSTGRES_PASSWORD`、`CANARY`、`Traceback` 去搜都是 0 行。橫幅裡的 Redis URL 顯示為 `redis://:**@redis:6379/0`                                                                                                                                                                                                        | 通過 |

### DoD

| 項目                                         | 指令／證據                                                                                                                                                                                             | 結果 |
| :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 每個 Scenario 都驗過                         | 上面各表共 85 條，全部通過                                                                                                                                                                             | 通過 |
| 規格頁覆蓋表每條都有去處                     | 沒有規格頁範圍（見上）                                                                                                                                                                                 | 通過 |
| Decision Table                               | 上表每一列都有驗證方式                                                                                                                                                                                 | 通過 |
| 後端測試，SQLite                             | PY-S：`1994 passed, 5 skipped`                                                                                                                                                                         | 通過 |
| 後端測試，PostgreSQL                         | PY-P：`1999 passed`，0 skipped                                                                                                                                                                         | 通過 |
| Alembic，SQLite                              | 本 change 沒有 migration。仍以臨時 `SQLITE_PATH` 跑 `alembic upgrade head` → `downgrade base` → `upgrade head`，三步都成功（`Running downgrade 0dfb129ee036 -> , baseline`）                           | 通過 |
| Alembic，PostgreSQL                          | 用臨時 docker `postgres:16`（埠 55433，隨機密碼）跑同樣三步，都成功；`alembic current` → `93afc46933b9 (head)`；正式層 Compose 的 migrate 也以 0 結束                                                  | 通過 |
| `lint-imports`                               | `Contracts: 12 kept, 0 broken.`                                                                                                                                                                        | 通過 |
| `ruff check`／`ruff format --check`          | `All checks passed!`／`219 files already formatted`                                                                                                                                                    | 通過 |
| `mypy --strict app`                          | `Success: no issues found in 73 source files`                                                                                                                                                          | 通過 |
| `pip-audit`                                  | `No known vulnerabilities found`                                                                                                                                                                       | 通過 |
| 契約漂移，後端                               | `uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json` 加 porcelain 檢查：沒有差異；`openapi.json` 與 `origin/main` 相同 | 通過 |
| 契約漂移，前端                               | `pnpm --filter frontend api:generate`（orval v8.49.0）後 `git diff --exit-code -- frontend/src/api/generated` 加 porcelain：沒有差異                                                                   | 通過 |
| 兩層 Compose 起得來                          | LIVE：Lite 與正式層的 `up --build --wait --wait-timeout 300` 都以 0 結束，scheduler 都是 healthy                                                                                                       | 通過 |
| `node --test scripts/tests/*.test.mjs`       | `# tests 815`、`# pass 815`、`# fail 0`                                                                                                                                                                | 通過 |
| `pnpm check:specs`                           | `check-specs: docs OK`（本機沒帶 `--base`，append-only 規則由 CI `specs` 檢查）                                                                                                                        | 通過 |
| `node scripts/check-citations.mjs --strict`  | `171 documents, 2635 citations: 2061 verified, 0 unverified (WARN) … 0 errors`                                                                                                                         | 通過 |
| `pnpm check:er`                              | `check-er-data: dictionary, diagram, landed revisions, spec entries and both kinds of line citation agree`                                                                                             | 通過 |
| `openspec validate daily-scheduler --strict` | `Change 'daily-scheduler' is valid`                                                                                                                                                                    | 通過 |
| 文件站建置                                   | 依 tasks 的規定，不在 worktree 跑本機 NoteCraft；以 CI `docs-site` 為證（`a16af05e` pass）                                                                                                             | 通過 |
| e2e                                          | 本 change 沒有畫面，不新增 Playwright；既有套件以 CI `e2e` 為證（`a16af05e` pass）                                                                                                                     | 通過 |
| CI 全部 job                                  | `a16af05e`：20/20 pass                                                                                                                                                                                 | 通過 |
| 受影響文件同步                               | `architecture.mdx` 中「七個容器」出現 5 次，`六個容器` 在三個檔案中都搜不到；`docs/specs/`、`design/prototype/` 沒有 diff；資料表字典沒有改（依 task 3.6 的核對結論）                                  | 通過 |
| 環境清理                                     | 兩層都 `down -v`，臨時 postgres 以 `docker rm -f -v` 移除，三個 redis 匿名 volume 以 `docker volume rm` 移除；沒有建立 `.env`；`git status` 乾淨                                                       | 通過 |

### 剩餘風險（不擋合併，已在設計中接受）

1. **scheduler 的 healthy 只代表 beat 還活著，不代表每日工作成功。** 健康檢查只看存活檔在 180 秒內有沒有更新（clarification Q4）。工作失敗只會留在 worker 的 `dailyJob=… outcome=failed` log 裡，沒有告警。部署者要用 `docker compose logs worker | grep dailyJob=` 確認。
2. **「只有一個 beat」靠設定與 CI 守住，沒有執行期的鎖。** 一份編排檔恰好一個 scheduler、沒有副本、其他服務不帶 `beat`／`-B`，這些由 CI 結構斷言檢查（CI-S 的突變證明有效）。如果有人在 CI 之外，例如另一台主機或手動 `docker compose up --scale scheduler=2`，多起了一個 beat，同一支工作會被送兩次；目前只靠每日工作必須冪等（B9）來吸收（T3：不另做 Redis 鎖）。
3. **兩種 Redis 失敗的結果不同。** beat 在啟動後第一次送出時才建立連線，這時連不上會讓 beat 結束，由 `restart: unless-stopped` 重起；重起後依狀態檔決定要不要補送（單元測試 `test_an_unreachable_broker_at_the_trigger_time_logs_no_address` 證明會丟出 `OperationalError`；這次沒有實際讓容器在觸發時刻斷線）。相對地，連線建立之後才發生的送出失敗只會記一行 `SchedulingError`，**當天那支工作就跳過**，要等隔天才會再送，沒有補送。兩份編排檔的註解與 `backend-modules.mdx` §已知限制都寫了這一點。
4. **`celery.worker.request` 的失敗紀錄沒有過濾。** log filter 只裝在 `celery.app.trace` 與 `celery.beat`。在真實的 worker pool 裡，硬上限逾時這類由 worker 行程自己寫的紀錄（例如 `Hard time limit (300s) exceeded for …`、`Task handler raised error: TimeLimitExceeded(…)`）不經過 filter。這些紀錄裡只有工作名稱、id 與例外型別，每日工作又不收參數，所以不含使用者內容；但未來若有每日工作丟出訊息裡帶資料的例外，又經這條路徑寫出來，就會原樣出現在 log。

### 人工驗收步驟（留作紀錄）

1. **啟動**（在 repo 根目錄；Docker Compose 至少 v2.20.0）
   - Lite 層：不要設 `DATABASE_URL`。可以 `cp .env.example .env` 後 `docker compose up --build --wait --wait-timeout 300`，也可以不建 `.env`，直接 `docker compose --env-file .env.example up --build --wait --wait-timeout 300`（之後每個 `docker compose` 指令都要帶同一個 `--env-file`，或先 `export COMPOSE_ENV_FILES=.env.example`）。
   - 網址：前端與 API 都經 `http://localhost:8080`（`FRONTEND_PORT`）。backend（容器內 8000）、Redis（6379）、worker、scheduler 都**沒有**主機埠。
   - 正式層：`export AUTH_SECRET=$(openssl rand -hex 32) POSTGRES_PASSWORD=$(openssl rand -hex 16)`，然後 `docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 300`。網址同樣是 `http://localhost:8080`。之後每個指令都要帶 `-f docker-compose.prod.yml`，並沿用同一組變數。
   - 本機開發（`pnpm run dev`）：範例檔的 `CELERY_TASK_ALWAYS_EAGER=true` 讓背景工作在後端行程內執行，**沒有每日觸發者**。後端在 `http://localhost:8000`，前端在 `http://localhost:5173`。
2. **用什麼身分登入**：不需要。本 change 沒有畫面，也沒有端點，任何角色都不能經 API 觸發或查看排程。觸發只能由排程本身，或能在主機、容器內下指令的部署者發動。
3. **要跑哪些指令**
   - `docker compose ps`
   - `curl http://localhost:8080/api/v1/health`
   - `docker compose logs --no-log-prefix scheduler | grep scheduler=enabled`
   - `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job daily_heartbeat`，接著 `docker compose logs worker | grep dailyJob=`
   - `docker compose exec scheduler ls -la /app/beat`
   - `docker inspect label-suite-scheduler-1 --format '{{json .HostConfig.PortBindings}} {{.HostConfig.RestartPolicy.Name}}'`
4. **每一步預期看到什麼**
   - `ps`：frontend、backend、redis、worker、**scheduler** 都是 `healthy`，migrate 是 `Exited (0)`，只有 frontend 有 `0.0.0.0:8080->80/tcp`。scheduler 顯示的 `8000/tcp` 只是映像宣告的埠，沒有發布。
   - 健康檢查回 200，`data` 只有 `{"status":"ok","database":"ok"}` 兩個鍵，**不會**出現 scheduler、worker 或 Redis 的狀態。
   - 啟用紀錄恰好一行：`timestamp=… level=INFO logger=app.scheduler traceId=- msg=scheduler=enabled at=18:00Z jobs=daily_heartbeat`。`18:00Z` 就是台灣時間 02:00。
   - 手動觸發的輸出是 `dailyJobsTriggered=daily_heartbeat mode=queued`，結束碼 0。幾秒內 worker 依序出現 `dailyJob=daily_heartbeat outcome=started`、`outcome=alive`、`outcome=succeeded durationMs=<整數>`。
   - `/app/beat` 中有 `celerybeat-schedule`。
   - `PortBindings` 是 `{}`，restart policy 是 `unless-stopped`。
   - **注意：scheduler 是 `healthy` 只代表 beat 還活著，不代表每日工作成功。** 要確認工作成功，只能看 worker log 的 `dailyJob=… outcome=succeeded`／`failed`。
   - 想看真正到點觸發：在 `.env` 把 `DAILY_JOBS_UTC_TIME` 設成目前 UTC 時間加 2 分鐘（`HH:MM`），執行 `docker compose up -d --wait scheduler` 重建 scheduler。啟用紀錄會變成 `at=<HH:MM>Z`；到點時 scheduler 寫 `Scheduler: Sending due task daily_heartbeat`，worker 寫 `outcome=succeeded`。驗完把值改回 `18:00` 並再重建一次。
5. **刻意要試的失敗路徑**
   - `docker compose stop scheduler`：網站的健康檢查仍回 200，鍵仍只有兩個；等 30 秒，scheduler 仍是 `exited`（手動停止不會重起）。再用 `docker compose start scheduler` 恢復。
   - `docker compose down`（**不要**帶 `-v`）再 `up --wait --wait-timeout 300`：`/app/beat/celerybeat-schedule` 還在，scheduler 回到 healthy。
   - `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job no_such_job`：結束碼 2，輸出只有 `run_daily_jobs: --job must name a registered daily job: daily_heartbeat`，不會出現你輸入的名稱。
   - `docker compose run --rm --no-deps -e DAILY_JOBS_UTC_TIME=25:61 backend python -m app.scripts.run_daily_jobs`：結束碼 2，輸出 `DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)`，不會印出 `25:61`。
   - 本機（`backend/`）：`CELERY_TASK_ALWAYS_EAGER=true uv run --env-file ../.env python -m app.scripts.run_daily_jobs` 會在指令自己的行程裡跑完，最後一行是 `mode=in_process`。用 `pnpm run dev` 啟動後端時，啟動 log 會有一行 `level=WARNING … scheduler=disabled reason=in_process_tasks hint=run_daily_jobs`，這代表本機沒有每日觸發，不是錯誤。
6. **收尾**
   - Lite：`docker compose down -v`（用了 `--env-file` 就要帶同一個）。
   - 正式層：帶同一組 `AUTH_SECRET`、`POSTGRES_PASSWORD`，執行 `docker compose -f docker-compose.prod.yml down -v`。
   - 刪掉自己建的 `.env`。
   - `redis:7-alpine` 每建一次容器就會留下一個匿名 volume（中途做過 `down` 不帶 `-v` 就會有孤兒）。用 `docker volume ls -qf dangling=true` 配合 `docker volume inspect … --format '{{.CreatedAt}}'` 找出自己這次建的，再 `docker volume rm`。

### 缺陷

無。

### 待處理

無。
