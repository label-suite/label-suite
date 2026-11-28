## 驗收：email-celery-worker

結論：**通過**

- 驗收對象：`feat/email-celery`，PR #837，issue #756。程式在 4c1280fc，文件修正在 50f1200a（clarification Q10、`container-runtime`「Redis 沒有對應的主機埠」改寫）。
- 驗收日：2026-11-28。
- 本 change 是共用基礎建設，`docs/specs/` 沒有對應的驗收標準列（clarification §檢查結論「規格完整性」）。下表「對應來源」欄追溯到 delta Requirement 與 clarification 決議，不追溯規格頁。
- 第一輪驗收發現：設計以為 `argsrepr`／`kwargsrepr` 也會遮住 `celery inspect` 的輸出，實測不會（見下方「已接受的風險」）。維護者選擇接受現況、改正文件（clarification Q10），50f1200a 已改。第二輪只重驗 50f1200a 改到的地方，其餘沿用第一輪結果。

### 證據來源代號

| 代號  | 內容                                                                                                                                                                                                                                                |
| :---- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PY-S  | `cd backend && uv run pytest`（SQLite）：1368 passed、5 skipped（全部是 `needs TEST_DATABASE_URL (PostgreSQL)`：`test_db_comments_postgres.py:31`、`test_health.py:170`、`test_health.py:318` ×3）                                                  |
| PY-P  | `TEST_DATABASE_URL=postgresql+asyncpg://…@127.0.0.1:55432/acc uv run pytest`（docker `postgres:16`）：1373 passed、0 skipped                                                                                                                        |
| LINT  | `uv run lint-imports`：11 kept、0 broken；`ruff check`、`ruff format --check`、`mypy --strict app`、`pip-audit` 都以 0 結束（`No known vulnerabilities found`）                                                                                     |
| CI-C  | 本機逐步執行 `.github/workflows/ci.yml` `compose` job 的 step（從 YAML 抽出 `run` 原文照跑，`cp .env.example .env`，正式層用 `openssl rand` 產生的 `AUTH_SECRET`、`POSTGRES_PASSWORD`），兩層都起來、健康、`inspect ping` 回 `pong`，之後 `down -v` |
| LIVE  | Lite 層 Compose 起好後的手動實測（真 Redis、真 worker），見「人工驗收步驟」第 5 步                                                                                                                                                                  |
| SCR   | `pnpm test:scripts`：687 tests、687 pass、0 fail                                                                                                                                                                                                    |
| E2E-S | `pnpm --filter e2e test:static`：15/15                                                                                                                                                                                                              |
| E2E   | `pnpm --filter e2e test`：128 passed（自起後端，帶 eager）；正式層上 `E2E_TARGET=compose` 的瀏覽器檢查 1 passed                                                                                                                                     |
| CI    | PR #837 CI，head 4c1280fc 與 50f1200a 各一輪：19 個 job 全 pass（含 `compose`、`docs-site`、`backend-sqlite`、`backend-postgres`、`dependency-audit`、`e2e`、`scripts-tests`）                                                                      |

### Scenario 結果

#### mail-delivery

| Scenario                                    | 對應來源             | 證據                                                                                                                                                                                                  | 結果 |
| :------------------------------------------ | :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 主旨含換行時拒絕                            | Hard Rule 9、S9      | PY-S/P `test_mail_service.py::test_a_header_injection_is_refused_before_the_queue_or_the_provider`、`test_mail_message.py::test_a_subject_with_a_line_break_is_rejected_without_its_value`            | 通過 |
| 寄件人設定含換行時拒絕啟動                  | B10、S9              | `test_worker_settings.py::test_sender_with_a_line_break_fails_without_echoing_the_value`、`test_config.py`                                                                                            | 通過 |
| 種類不合格式時拒絕                          | Hard Rule 9          | `test_mail_message.py::test_a_kind_outside_the_pattern_is_rejected`（`Signup`、`1invite`、空字串、33 個 `a`，另加兩例）                                                                               | 通過 |
| 收件者過長或內文為空時拒絕                  | Hard Rule 9          | `test_a_recipient_longer_than_254_after_normalising_is_rejected_without_its_value`、`test_an_empty_text_body_is_rejected`                                                                             | 通過 |
| 合格的信被接受                              | system-design §信件  | `test_a_valid_message_is_accepted_with_the_recipient_normalised`                                                                                                                                      | 通過 |
| 沒有設定寄信服務時不嘗試寄信                | #756 驗收 3、Q5、Q6  | `test_mail_service.py::test_without_mail_settings_neither_way_sends_or_queues`（連線次數 0）；LIVE：`enqueue`／`send_now` 都回 `not_configured`、`mail_id` 為 None，`llen default` = 0，log 無 CANARY | 通過 |
| 排入背景工作的信寄出成功                    | #756 驗收 2          | `test_enqueue_publishes_one_masked_task_to_the_default_queue`、`test_mail_task.py::test_a_queued_mail_is_sent_once_and_logged`                                                                        | 通過 |
| 工作內容可以 JSON 序列化                    | B9                   | `test_mail_message.py::test_the_task_payload_survives_a_json_round_trip`                                                                                                                              | 通過 |
| 非 JSON 編碼的工作被拒絕                    | B9                   | `test_celery_app.py::test_serialization_is_json_only`、`test_a_pickle_payload_is_refused_under_the_configured_accept_list`                                                                            | 通過 |
| 暫時性失敗後重試寄出                        | B9                   | `test_a_temporary_failure_is_retried_after_60_seconds_with_the_same_key`；LIVE：不可路由的寄信服務 → `outcome=retry attempt=1 reason=timeout`，接著 `Retry in 60s`                                    | 通過 |
| 連線錯誤、逾時與 429 都會重試               | B9                   | `test_connection_errors_timeouts_and_429_are_retried`                                                                                                                                                 | 通過 |
| 重試間隔依序為 60、180、540 秒              | B9                   | `test_retries_wait_60_180_and_540_seconds_then_give_up`、`test_the_retry_schedule_is_bounded`                                                                                                         | 通過 |
| 同鍵請求仍在處理的 409 視為暫時性失敗並重試 | 技術預設「重試政策」 | `test_mail_transport.py::test_a_concurrent_request_with_the_same_key_is_transient`、`test_mail_task.py`                                                                                               | 通過 |
| 重試帶同一個冪等鍵                          | B9 冪等              | `test_a_temporary_failure_is_retried_after_60_seconds_with_the_same_key`                                                                                                                              | 通過 |
| 不同的信帶不同的冪等鍵                      | B9 冪等              | `test_two_identical_mails_get_two_mail_ids`                                                                                                                                                           | 通過 |
| 重試用盡記為最終失敗                        | B9、S9               | `test_retries_wait_60_180_and_540_seconds_then_give_up`；`test_mail_log_canary.py`                                                                                                                    | 通過 |
| 永久性失敗不重試                            | B9                   | `test_a_permanent_failure_is_not_retried`（401／403／422）                                                                                                                                            | 通過 |
| 無效的冪等請求 409 記為最終失敗             | 技術預設「重試政策」 | `test_an_invalid_idempotent_request_409_is_not_retried`                                                                                                                                               | 通過 |
| 背景工作端沒有設定寄信服務時記為最終失敗    | Q3                   | `test_a_worker_without_mail_settings_fails_the_mail_without_a_request`；LIVE：API 端帶寄信設定排入、worker 沒設定 → `outcome=failed attempts=1 reason=not_configured_in_worker`                       | 通過 |
| 最終失敗不寫資料庫也不存工作結果            | Q3、B9 例外          | `test_the_task_stores_no_result_and_returns_nothing`；靜態：`app/mail/`、`app/worker.py` 沒有 import 任何資料庫模組；LIVE：結果庫 `redis-cli -n 1 keys '*'` 為空                                      | 通過 |
| 當場寄出並回報結果                          | Q1                   | `test_send_now_sends_once_and_reports_sent`                                                                                                                                                           | 通過 |
| 當場寄遇暫時性失敗也不重試                  | Q1、Q2               | `test_send_now_reports_failed_after_one_attempt`                                                                                                                                                      | 通過 |
| 當場寄執行時其他請求照常回應                | Q1                   | `test_send_now_runs_off_the_event_loop`、`integration/test_mail_assembly.py::test_a_slow_send_now_does_not_hold_up_other_requests`                                                                    | 通過 |
| 佇列無法連線時排入失敗                      | Q4、B4、S9           | `test_an_unreachable_queue_fails_fast_with_an_empty_error`（`redis://:CANARY-pw@127.0.0.1:1`）、`test_a_publish_error_becomes_queue_unavailable`                                                      | 通過 |
| 五條路徑的紀錄都不含信件內容                | #756 驗收 2、S9      | `test_mail_log_canary.py::test_no_path_writes_mail_content_to_any_output`；LIVE：兩次 `docker compose logs` 全文 grep CANARY 都是 0                                                                   | 通過 |
| 原因只用固定字彙                            | S9                   | `test_mail_log_canary.py`（`REASON` 正規式）                                                                                                                                                          | 通過 |
| 專用管道的連結不出現在一般紀錄              | Q5、ADR-008 D3       | `test_unsent_link.py::test_the_link_reaches_only_the_dedicated_output`、`test_the_logger_does_not_propagate`、`test_configure_logging_keeps_the_dedicated_handler`                                    | 通過 |
| 寄信能力不自行使用專用管道                  | Q5                   | `test_without_mail_settings_neither_way_sends_or_queues`；LIVE：log 裡沒有 `unsent_link`                                                                                                              | 通過 |
| 寄信參數只有信件識別碼與內容欄位            | Hard Rule 6、B9      | `test_mail_log_canary.py::test_task_arguments_hold_only_the_mail_id_and_the_five_fields`；LIVE：Redis 中的訊息 `kwargs` 只有 `mail_id` 與 `payload` 五鍵                                              | 通過 |
| 寄信入口到不了測試集答案                    | Hard Rule 6、S6      | `test_layer_boundaries.py` 常駐違規樣本；LINT「Mail entry does not import modules KEPT」                                                                                                              | 通過 |
| 寄信能力不新增標記員能到達的端點            | Hard Rule 6          | 重新匯出的 `backend/openapi.json` 與 origin/main 位元組相同；前後端契約漂移 0                                                                                                                         | 通過 |

#### runtime-config

| Scenario                                      | 對應來源                  | 證據                                                                                                                                                                                                            | 結果 |
| :-------------------------------------------- | :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 只設允許來源即可啟動                          | ADR-003 D7、B10           | `test_config.py`、`integration/test_health.py`                                                                                                                                                                  | 通過 |
| API_DOCS_ENABLED 不是布林值時啟動失敗         | B10、S9                   | `test_config.py`                                                                                                                                                                                                | 通過 |
| CELERY_TASK_ALWAYS_EAGER 不是布林值時啟動失敗 | B10、S9                   | `test_worker_settings.py::test_eager_rejects_non_boolean_without_echoing_value`                                                                                                                                 | 通過 |
| 佇列與寄信設定的預設值                        | Q6                        | `test_queue_and_mail_settings_default_to_local_redis_no_eager_and_no_mail`                                                                                                                                      | 通過 |
| LOG_LEVEL 未設時輸出等級為 INFO               | #567                      | `test_config.py`、`test_log_config.py`                                                                                                                                                                          | 通過 |
| LOG_LEVEL 不分大小寫                          | #567                      | `test_config.py`、`test_worker_settings.py::test_worker_settings_read_log_level_case_insensitively`                                                                                                             | 通過 |
| LOG_LEVEL 不合法時啟動失敗                    | #567、S9                  | `test_config.py`、`test_worker_settings.py::test_worker_settings_reject_a_bad_log_level_without_echoing_it`                                                                                                     | 通過 |
| 有設寄信服務時開放自行註冊                    | 01-02 Q10、Q6             | `integration/test_auth_options.py`                                                                                                                                                                              | 通過 |
| 空字串視為沒有設定                            | Q6                        | `integration/test_auth_options.py`、`test_both_empty_mail_settings_mean_no_mail`                                                                                                                                | 通過 |
| 只設金鑰時拒絕啟動                            | Q6、S9                    | `test_api_key_without_sender_fails_naming_mail_from`、`test_worker_assembly.py::test_the_worker_refuses_a_mail_key_without_a_sender`                                                                            | 通過 |
| 只設寄件人時拒絕啟動                          | Q6、S9                    | `test_sender_without_api_key_fails_naming_resend_api_key`                                                                                                                                                       | 通過 |
| 編排檔把 LOG_LEVEL 傳進後端容器               | #567、Q5                  | CI-C step「Assert the structure」；`docker compose config --format json`：兩層 worker env 都有 `LOG_LEVEL`                                                                                                      | 通過 |
| 正式層開啟 eager 時拒絕啟動                   | ADR-003 D8                | `test_eager_with_database_url_fails_without_echoing_the_url`                                                                                                                                                    | 通過 |
| Lite 層開啟 eager 時背景工作不經佇列          | 技術預設                  | `test_eager_enqueue_sends_in_process_without_touching_the_queue`、`integration/test_mail_assembly.py::test_lite_eager_sends_in_process_without_any_queue_connection`                                            | 通過 |
| 佇列位址不合格時拒絕啟動                      | B10、S9                   | `test_bad_redis_url_fails_without_echoing_the_value`                                                                                                                                                            | 通過 |
| 佇列位址為空字串時套用預設值                  | Q6                        | `test_empty_redis_url_falls_back_to_the_default`                                                                                                                                                                | 通過 |
| rediss 位址可帶查詢字串                       | Q6                        | `test_rediss_url_keeps_its_query_string`                                                                                                                                                                        | 通過 |
| 佇列與工作結果使用不同的資料庫編號            | architecture §非同步任務  | `test_broker_and_result_backend_use_databases_zero_and_one`；LIVE：worker log `Connected to redis://:**@redis:6379/0`                                                                                           | 通過 |
| worker 不需要 API 專用的設定                  | 技術預設「Settings 分層」 | `test_worker_settings_load_without_*`、`test_the_worker_loads_without_api_only_settings`；CI-C：正式層 worker 的 env 只有 `DATABASE_URL`、`LOG_LEVEL`、`MAIL_FROM`、`REDIS_URL`、`RESEND_API_KEY`，照樣 `ready` | 通過 |
| worker 的設定不合格時拒絕啟動                 | B10                       | `test_the_worker_refuses_a_bad_log_level_without_echoing_it`                                                                                                                                                    | 通過 |
| 兩個服務都帶佇列與寄信設定                    | Q6                        | CI-C step「Assert the structure」（jq 斷言 `REDIS_URL`、`RESEND_API_KEY`、`MAIL_FROM`，Lite worker 的 `SQLITE_PATH` 與 backend 相同）                                                                           | 通過 |
| .env 的寄信設定傳進兩個服務                   | Q6                        | `scripts/tests/ci-workflow.test.mjs` 與 compose 結構斷言（SCR、CI）                                                                                                                                             | 通過 |

#### container-runtime

| Scenario                                     | 對應來源             | 證據                                                                                                                                                                | 結果 |
| :------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| Lite 編排以預設值起服務並通過健康檢查        | ADR-008 D1、P1       | CI-C：frontend、backend、redis、worker 都 healthy，migrate 結束碼 0；經 8080 的健康檢查回 `data.status`、`data.database` 都是 `ok`                                  | 通過 |
| 範例檔寫出容器編排工具的最低版本             | ADR-008 D1           | `.env.example:12` 與 `architecture.mdx:402` 都寫 v2.20.0                                                                                                            | 通過 |
| 只有前端服務發布主機埠                       | ADR-008 D2           | CI-C 結構斷言；兩層的 `docker inspect` 只有 frontend 有 `PortBindings`                                                                                              | 通過 |
| 後端不能從主機直接連線                       | ADR-008 D2           | LIVE：`curl localhost:8000` → connection refused；經 8080 回 200                                                                                                    | 通過 |
| Redis 沒有對應的主機埠（50f1200a 改寫）      | Q3                   | 第二輪：Lite 與正式層的 redis、worker、backend、db 的 `HostConfig.PortBindings` 都是 `{}`；`docker compose port redis 6379` 印 `invalid IP:0`，不是 `host:port`     | 通過 |
| 非檔案路徑回前端頁面                         | ADR-008 D2           | LIVE：`/some/client/route` → 200 `text/html`，內容是 `index.html`                                                                                                   | 通過 |
| 正式層編排以 PostgreSQL 起服務並通過健康檢查 | ADR-008 D1           | CI-C：db、backend、frontend、redis、worker 都 healthy，`data.database` 為 `ok`                                                                                      | 通過 |
| 資料庫不可用時後端被判為不健康               | health-check         | 第二輪實測：正式層 `docker compose stop db` 後，backend 轉成 unhealthy                                                                                              | 通過 |
| 後端健康檢查的輪詢設定                       | ADR-008 D4           | CI-C 結構斷言                                                                                                                                                       | 通過 |
| Redis 與 worker 的健康檢查設定               | 技術預設「健康檢查」 | CI-C 結構斷言；`docker compose ps` 顯示 redis、worker healthy                                                                                                       | 通過 |
| worker 停止不影響網站的健康檢查              | ADR-008 D4           | LIVE：`docker compose stop worker` 後健康檢查仍回 200，`data` 的鍵只有 `database`、`status`                                                                         | 通過 |
| 範例檔不含可用的 secret                      | Hard Rule 8          | `.env.example`：`POSTGRES_PASSWORD`、`AUTH_SECRET`、`GOOGLE_CLIENT_SECRET`、`RESEND_API_KEY` 都是空值                                                               | 通過 |
| 允許來源同時涵蓋本機開發與前端容器           | 既有                 | `.env.example`；CI `compose`                                                                                                                                        | 通過 |
| .env 不進版控也不進映像                      | Hard Rule 8          | `git check-ignore .env` 命中 `.gitignore:5`；三份 `.dockerignore` 都排除 `.env`                                                                                     | 通過 |
| 範例檔列出 FORWARDED_ALLOW_IPS 並說明用法    | #566                 | `.env.example`；CI-C step「trusted proxy」                                                                                                                          | 通過 |
| 範例檔說明 AUTH_SECRET 兩層的差別            | PL1                  | `.env.example`                                                                                                                                                      | 通過 |
| 範例檔說明寄信與佇列設定                     | Q6                   | `.env.example:110-128`、`:168-175`（兩者一起設、預設 `redis://localhost:6379`、編排設 `redis://redis:6379`、eager 只給 `pnpm run dev`、不可與 `DATABASE_URL` 同開） | 通過 |
| worker 與後端用同一個映像                    | ADR-008 D2           | CI-C 結構斷言                                                                                                                                                       | 通過 |
| worker 的停機寬限大於 300 秒                 | ADR-008 D10          | CI-C 結構斷言（`330s`）                                                                                                                                             | 通過 |
| worker 與後端的啟動順序                      | ADR-008 D2           | CI-C 結構斷言；`up --wait` 的啟動順序                                                                                                                               | 通過 |
| Lite 層的 worker 與後端掛同一個 volume       | ADR-003 D7           | CI-C jq 斷言 `label-suite-data` → `/app/data`                                                                                                                       | 通過 |
| 正式層的 worker 不掛 Lite 的 volume          | ADR-003 D7           | CI-C 結構斷言                                                                                                                                                       | 通過 |
| 編排檔不把 eager 傳進容器                    | ADR-003 D8           | CI-C jq 斷言（`.env` 帶 `CELERY_TASK_ALWAYS_EAGER=true`，沒有任何服務收到）                                                                                         | 通過 |
| worker 回應 ping                             | #756 驗收 1          | CI-C：兩層 `docker compose exec -T worker celery -A app.worker inspect ping` 都回 `pong`，`1 node online`                                                           | 通過 |

#### ci-quality-gates

| Scenario                                     | 對應來源               | 證據                                                                                                          | 結果 |
| :------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------ | :--- |
| 動到編排檔時執行容器驗證                     | ADR-008 D1             | SCR `ci-changed-paths.test.mjs`；CI `compose` 在本 PR 有執行且 pass                                           | 通過 |
| 動到後端程式時執行容器驗證                   | 既有                   | SCR                                                                                                           | 通過 |
| 只改設定範例檔時執行容器驗證                 | Q6                     | SCR `ci-changed-paths.test.mjs`「.env.example alone: true」                                                   | 通過 |
| 只改文件時跳過容器驗證                       | 既有                   | SCR                                                                                                           | 通過 |
| 取不到 base commit 時執行容器驗證            | 既有                   | SCR                                                                                                           | 通過 |
| 只改標頭驗證時執行容器驗證                   | 既有                   | SCR                                                                                                           | 通過 |
| 只改其他 e2e 旅程時跳過容器驗證              | 既有                   | SCR                                                                                                           | 通過 |
| 缺必要設定卻沒有被拒絕時 CI 失敗             | 既有                   | CI-C step 07–09 照跑，拒絕訊息分別點名 `CORS_ALLOWED_ORIGINS`、`POSTGRES_PASSWORD`、`AUTH_SECRET`             | 通過 |
| 服務逾時未健康時 CI 失敗                     | 既有                   | `up --wait --wait-timeout 300` 寫在 CI step 中；SCR `ci-workflow.test.mjs`                                    | 通過 |
| 編排工具版本過舊時 CI 失敗                   | 既有                   | CI-C step 01（本機 v5.1.0 ≥ 2.20.0）；SCR                                                                     | 通過 |
| 動到公開入口時 CI 驗證兩層的安全標頭         | 既有                   | CI-C：兩層的安全標頭與停掉 backend 後的標頭檢查都過，正式層瀏覽器檢查 1 passed                                | 通過 |
| 編排檔少了 worker 或 worker 發布埠時 CI 失敗 | P1                     | CI-C step「Assert the structure」照跑；SCR C7                                                                 | 通過 |
| 容器帶 eager 時 CI 失敗                      | 技術預設               | 同上                                                                                                          | 通過 |
| worker 停機寬限不足時 CI 失敗                | 技術預設               | 同上                                                                                                          | 通過 |
| worker 沒有回應 ping 時 CI 失敗              | 技術預設「CI compose」 | CI step「Check that the Lite／production worker answers a ping」沒有 `continue-on-error`；SCR C7 的步驟順序表 | 通過 |
| 後端 job 沒有佇列服務                        | T6、B7                 | `ci.yml` `backend-sqlite`／`backend-postgres` 只有 `postgres:16` service，沒有 redis 或 worker                | 通過 |
| 寄信測試在沒有佇列服務時通過                 | T6                     | PY-S／PY-P：本機沒有 Redis 在跑（6379 沒有程式在聽），寄信測試全過，沒有因此被跳過的                          | 通過 |

#### backend-code-boundaries

| Scenario                                            | 證據                                                                                      | 結果 |
| :-------------------------------------------------- | :---------------------------------------------------------------------------------------- | :--- |
| 入口 import 自己的套件時通過                        | `test_entry_contracts.py`                                                                 | 通過 |
| 業務模組只經入口間接使用套件時通過                  | `test_entry_contracts.py`                                                                 | 通過 |
| 既有程式通過入口檢查                                | LINT 11 kept                                                                              | 通過 |
| OIDC 套件只出現在 OIDC 入口                         | grep：只有 `app/oidc/google.py` import `authlib`                                          | 通過 |
| 直接匯入對外 HTTP 客戶端的只有寄信入口              | grep：只有 `app/mail/transport.py` import `httpx`；沒有 `resend`、`smtplib`、`aiosmtplib` | 通過 |
| 新的頂層套件未歸類時測試失敗                        | `test_guard_names_a_stray_top_level_package`                                              | 通過 |
| 已登記的入口套件被放進檢查來源時測試失敗            | `test_entry_contracts.py`                                                                 | 通過 |
| 入口契約漏列既有頂層套件時測試失敗                  | `test_entry_contracts.py`                                                                 | 通過 |
| 檢查來源寫成整個 app 時通過守門測試                 | `test_entry_contracts.py`                                                                 | 通過 |
| 既有的 app 通過守門測試                             | `test_entry_contracts.py`                                                                 | 通過 |
| worker 組裝點直接 import 對外 HTTP 客戶端時檢查失敗 | `test_layer_boundaries.py::test_worker_assembly_importing_httpx_fails`                    | 通過 |
| 乾淨的樣本樹通過全部契約                            | `test_layer_boundaries.py`                                                                | 通過 |
| 刪一條契約同時加一條時測試失敗                      | `test_layer_boundaries.py`                                                                | 通過 |
| 每條新契約都有會失敗的樣本                          | `test_layer_boundaries.py`                                                                | 通過 |
| router 直接匯入寄信入口時檢查失敗                   | `test_layer_boundaries.py`                                                                | 通過 |
| router 經 service 間接到達寄信入口時通過            | `test_layer_boundaries.py`                                                                | 通過 |
| 寄信入口匯入業務模組時檢查失敗                      | `test_layer_boundaries.py`                                                                | 通過 |
| 寄信入口經中介套件間接匯入業務模組時也被擋          | `test_layer_boundaries.py`                                                                | 通過 |

#### server-logging

| Scenario                                        | 證據                                                                                                                                                         | 結果 |
| :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| LOG_LEVEL 設為 WARNING 時不輸出 INFO 紀錄       | `test_log_config.py`、`integration/test_access_log.py`                                                                                                       | 通過 |
| 資料庫引擎的紀錄維持 WARNING                    | `test_log_config.py`、`integration/test_health.py`                                                                                                           | 通過 |
| LOG_LEVEL 為 DEBUG 時也不輸出 HTTP 客戶端的標頭 | `test_worker_logging.py::test_http_client_headers_and_body_stay_out_of_a_debug_log`                                                                          | 通過 |
| worker 的紀錄為一行 key=value                   | `test_worker_logging.py::test_worker_records_use_the_key_value_format`；LIVE：worker 的每一行 log 都是 `timestamp=… level=… logger=celery.… traceId=- msg=…` | 通過 |
| worker 的例外紀錄只寫例外型別                   | `test_worker_logging.py::test_worker_exception_records_carry_only_the_type`                                                                                  | 通過 |

#### workspace-commands 與 e2e-testing

| Scenario                              | 證據                                                   | 結果 |
| :------------------------------------ | :----------------------------------------------------- | :--- |
| 起本機開發環境                        | SCR `dev.test.mjs`                                     | 通過 |
| 一方結束時另一方一併結束              | SCR `dev.test.mjs`                                     | 通過 |
| 中斷時兩者都結束                      | SCR `dev.test.mjs`                                     | 通過 |
| 以範例檔設定時背景工作不需要 Redis    | SCR `dev.test.mjs:179`                                 | 通過 |
| e2e 自起的後端帶 eager                | E2E-S `e2e-static-checks.test.mjs:170`；E2E 128 passed | 通過 |
| 根目錄 .env 不影響 e2e 的背景工作設定 | E2E-S `:175`                                           | 通過 |
| 對準容器入口時不起後端也不帶 eager    | E2E-S `:179`                                           | 通過 |

#### spec 以外觀察到的行為

- `celery inspect active`、`scheduled`、`reserved` 會顯示原始參數。已接受為風險，見下節。
- `scoring` 佇列的綁定跟 `default` 共用 routing key `default`，見「待注意事項」第 2 點。

### 已接受的風險（clarification Q10）

| 項目               | 實測（Celery 5.7.0，Lite 層真 Redis 與真 worker）                                                                                                                                                                                                                                                                                                                                                                                 | 決議                                                                                                                                                                                                                                                     |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 有遮蔽的地方       | Redis 中訊息 headers 為 `argsrepr='()'`、`kwargsrepr='{redacted}'`，第一次排入是這樣，重試重新排入也是這樣（重試部分另有 `test_mail_task.py::test_a_real_retry_republishes_with_the_masked_argument_reprs`）；worker 的 `received`、`retry`、`Retry in 60s` 與 `celery.app.trace` 都不印參數；Compose log 全文 grep CANARY 為 0。任務事件要 worker 帶 `-E` 才會送出，本專案沒帶，所以不會產生；事件讀的就是上面那兩個 header 欄位 | —                                                                                                                                                                                                                                                        |
| 印出原始參數的地方 | `inspect active` 與 `inspect scheduled` 印出完整 `kwargs`（收件者、主旨、含一次性連結的內文）。`inspect reserved` 依 `celery/worker/control.py` 呼叫 `request.info()`，沒有傳 `safe`，所以也一樣。實測 `inspect active safe=True` 仍印原始參數；CLI 沒有 `--safe` 選項                                                                                                                                                            | 接受。下 inspect 的人必須能進容器或連上 Redis，Redis 不對外發布埠，這些人本來就讀得到佇列裡的明文，所以與 Q3 是同一個風險。50f1200a 已把 design D6、system-design、`KWARGS_REPR` docstring、`architecture.mdx`、`backend-modules.mdx` 改成符合實測的寫法 |

第二輪逐條比對 50f1200a 的文字：「header、事件與 log 遮蔽；`inspect active`、`scheduled`、`reserved` 印原始參數」與實測一致。其中括號「（未帶 `--safe`）」不精確，見「待注意事項」第 5 點。

### Decision Table

本 change 沒有端點、角色或任務成員身分。下表的維度改成設定 × 寄法 × 寄信服務的回應。

| 寄信設定（API／worker）                            | 寄法                  | 佇列   | 寄信服務回應                             | 預期                                                              | 驗證方式              | 結果 |
| :------------------------------------------------- | :-------------------- | :----- | :--------------------------------------- | :---------------------------------------------------------------- | :-------------------- | :--- |
| 都沒設                                             | `enqueue`／`send_now` | 不碰   | —                                        | `not_configured`，沒有 id，不連佇列                               | 自動化 + LIVE         | 通過 |
| 只設其中一個                                       | 啟動                  | —      | —                                        | API 與 worker 都拒絕啟動，訊息點名缺的變數，不印值                | 自動化                | 通過 |
| `MAIL_FROM` 含 CR／LF                              | 啟動                  | —      | —                                        | 拒絕啟動，訊息不印值                                              | 自動化                | 通過 |
| 有設／有設                                         | `enqueue`             | 可用   | 200                                      | `queued`；worker 寫 `sent attempt=1`                              | 自動化                | 通過 |
| 有設／有設                                         | `enqueue`             | 可用   | 連線錯誤、逾時、429、5xx、409 concurrent | 依 60／180／540 秒重試，最多試 4 次                               | 自動化 + LIVE（逾時） | 通過 |
| 有設／有設                                         | `enqueue`             | 可用   | 401／403／422、409 invalid               | 最終失敗，不重試                                                  | 自動化                | 通過 |
| 有設／沒設                                         | `enqueue`             | 可用   | —                                        | `failed reason=not_configured_in_worker`                          | 自動化 + LIVE         | 通過 |
| 有設                                               | `enqueue`             | 連不上 | —                                        | 10 秒內丟出無文字的 `MailQueueUnavailableError`，log 不帶佇列位址 | 自動化                | 通過 |
| 有設                                               | `send_now`            | 不碰   | 200／503                                 | `sent`／`failed`，只試一次                                        | 自動化                | 通過 |
| 有設、eager、Lite 層                               | `enqueue`             | 不碰   | 200                                      | 在行程內寄出，不連佇列                                            | 自動化                | 通過 |
| eager + `DATABASE_URL`                             | 啟動                  | —      | —                                        | 拒絕啟動，不印 URL                                                | 自動化                | 通過 |
| 輸入欄位：主旨、種類、收件者、內文的邊界值與無效值 | 兩種寄法              | —      | —                                        | 當場拒絕，錯誤不帶欄位值                                          | 自動化                | 通過 |

### Hard Rule 必驗項

| 規則                      | 怎麼驗的                                                                                                                                                                                                                                                                           | 結果 |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動            | 寄信入口只寄組好的信，`kind` 只用來寫 log，與任務類型無關；`app.mail` 依 import 契約不得 import `app.modules`（LINT）。本 change 沒有動任務類型的程式路徑，`input_type`／`outputs[]` 的組合不適用                                                                                  | 通過 |
| 6 測試集答案不外露        | 本 change 沒有新增端點（`openapi.json` 與 main 位元組相同），標記員能到達的 payload 沒有改變；寄信入口在 import 圖上到不了業務模組（「Mail entry does not import modules」，有常駐違規樣本）；寄信參數只有 id 與五個內容欄位；log、錯誤與工作參數都用 CANARY 掃過（自動化 + LIVE） | 通過 |
| S9 log 不含 PII 或 secret | 五條路徑的 canary 測試；Compose 兩層 log 中找不到 CANARY、產生的 `POSTGRES_PASSWORD` 或 `AUTH_SECRET`；Redis URL 在 log 裡顯示為 `redis://:**@redis:6379/0`。inspect 的部分見 Q10                                                                                                  | 通過 |

### DoD

| 項目                                                      | 指令／證據                                                                                             | 結果 |
| :-------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- | :--- |
| 每個 Scenario 都驗過                                      | 上表                                                                                                   | 通過 |
| 後端測試，SQLite                                          | PY-S：1368 passed、5 skipped                                                                           | 通過 |
| 後端測試，PostgreSQL                                      | PY-P：1373 passed、0 skipped                                                                           | 通過 |
| Alembic，SQLite                                           | `upgrade head` → `downgrade base` → `upgrade head`                                                     | 通過 |
| Alembic，PostgreSQL                                       | 同上，用 docker `postgres:16`                                                                          | 通過 |
| 後端靜態檢查                                              | LINT                                                                                                   | 通過 |
| `pip-audit`                                               | `No known vulnerabilities found`                                                                       | 通過 |
| 契約漂移，後端                                            | `export_openapi` 後 `git diff --exit-code` 與 porcelain 都乾淨                                         | 通過 |
| 契約漂移，前端                                            | `pnpm --filter frontend api:generate` 後同樣乾淨                                                       | 通過 |
| 兩層 Compose 起得來                                       | CI-C：Lite 與正式層都 `up --build --wait --wait-timeout 300`，`inspect ping` 回 `pong`，之後 `down -v` | 通過 |
| `pnpm test:scripts`                                       | SCR 687/687                                                                                            | 通過 |
| `pnpm --filter e2e test:static`、`pnpm --filter e2e test` | 15/15、128 passed                                                                                      | 通過 |
| `pnpm check:specs`                                        | `check-specs: docs OK`（50f1200a 之後重跑）                                                            | 通過 |
| `openspec validate email-celery-worker --strict`          | `Change 'email-celery-worker' is valid`（50f1200a 之後重跑）                                           | 通過 |
| 文件站建置                                                | 沒有在 worktree 跑本機 NoteCraft；以 CI `docs-site` 為證（4c1280fc 與 50f1200a 都 pass）               | 通過 |
| CI 全部 job                                               | 4c1280fc 與 50f1200a：各 19/19 pass                                                                    | 通過 |

### 人工驗收步驟（留作紀錄）

1. **啟動**（在 repo 根目錄；Docker Compose 至少 v2.20.0）
   - Lite 層：`cp .env.example .env`，不要設 `DATABASE_URL`，然後 `docker compose up --build --wait --wait-timeout 300`。只有前端對外，網址是 `http://localhost:8080`（`FRONTEND_PORT`）；後端、Redis、worker 都沒有主機埠。
   - 正式層：`AUTH_SECRET=$(openssl rand -hex 32) POSTGRES_PASSWORD=$(openssl rand -hex 16) docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 300`。網址同樣是 `http://localhost:8080`。正式層的每個指令都要帶同一組 `AUTH_SECRET`、`POSTGRES_PASSWORD` 和 `-f docker-compose.prod.yml`。
   - 本機開發：`pnpm run dev`。範例檔的 `CELERY_TASK_ALWAYS_EAGER=true` 讓背景工作在後端行程內執行，不需要 Redis 或 worker。後端在 `http://localhost:8000`，前端在 `http://localhost:5173`。
2. **用什麼身分登入**：本 change 沒有畫面，也沒有新端點，不需要登入。要確認既有登入沒壞，可以跑 `scripts/check-login-survives-restart.sh http://localhost:8080`，它會自己建 Seeder 管理員。
3. **要點開哪幾個畫面／要跑哪些指令**
   - `curl http://localhost:8080/api/v1/health`
   - `docker compose ps`
   - `docker compose exec -T worker celery -A app.worker inspect ping`
4. **每一步預期看到什麼**
   - 健康檢查回 200，`data` 只有 `{"status":"ok","database":"ok"}` 兩個鍵。
   - `ps` 中 frontend、backend、redis、worker 都是 healthy，migrate 是 exited（結束碼 0）。
   - ping 的輸出含 `pong` 和 `1 node online`。
   - `docker inspect label-suite-redis-1 --format '{{json .HostConfig.PortBindings}}'` 印 `{}`，worker 也一樣。`docker compose port redis 6379` 會印 `invalid IP:0`，這代表沒有對應，不是錯誤。
   - worker 的 log 每一行都是 `timestamp=… level=… logger=… traceId=- msg=…`，Redis 位址顯示為 `redis://:**@redis:6379/0`。
5. **走一次真佇列**（Lite 層）
   - 沒有設定寄信服務（範例檔預設）：
     - 用 `docker compose exec -T backend python -`，把 `create_app().state.mail_service` 的 `enqueue(...)` 和 `send_now(...)` 各呼叫一次，信件用 `MailMessage(to=…, subject=…, text=…, html=None, kind="account_invite")`。
     - 預期：兩者都回 `not_configured`，`mail_id` 為 None。log 只有 `kind=account_invite mode=queued|now outcome=not_configured`，沒有收件者或連結，也沒有 `app.mail.unsent_link`。`docker compose exec -T redis redis-cli llen default` 為 0。
   - 走 worker 端的「沒有設定」：
     - 先 `docker compose stop worker`。
     - 用 `docker compose exec -T -e RESEND_API_KEY=re_dummy -e MAIL_FROM=noreply@example.test backend python -` 排入一封信，預期回 `queued` 和一個 UUID，`llen default` 為 1。
     - 再 `docker compose start worker`。預期 worker 寫一行 `outcome=failed attempts=1 reason=not_configured_in_worker`，`redis-cli -n 1 keys '*'` 為空。
   - 走暫時性失敗：
     - 另寫一份 override，給 worker 設 `RESEND_API_KEY`、`MAIL_FROM`，並在 `extra_hosts` 把 `api.resend.com` 指到 `10.255.255.1`。
     - 用 `docker compose -f docker-compose.yml -f <override> up -d --wait worker` 重建 worker，再照上一步排入一封信。
     - 預期：約 10 秒後出現 `outcome=retry attempt=1 reason=timeout` 和 `Retry in 60s`；`inspect scheduled` 列出一筆 60 秒後的工作。
     - 注意：`inspect` 會印出信件的原始參數，這是 Q10 已接受的風險，所以不要對真實收件者做這個實驗。
     - 用 `docker compose stop worker` 驗健康檢查：網站的健康檢查仍回 200。
6. **刻意要試的失敗路徑**
   - 在 `.env` 只設 `RESEND_API_KEY`，不設 `MAIL_FROM`：backend 和 worker 都拒絕啟動，錯誤點名 `MAIL_FROM`，不印金鑰。
   - 在 `.env` 設 `REDIS_URL=redis://host:6379/3`（本機開發）：拒絕啟動，錯誤點名 `REDIS_URL`，不印位址。
   - 設 `DATABASE_URL` 同時保留 `CELERY_TASK_ALWAYS_EAGER=true`：拒絕啟動。
7. **`MAIL_FROM` 升級注意（BREAKING）**：已經設了 `RESEND_API_KEY` 的部署，升級前必須在 `.env` 補上 `MAIL_FROM`（例如 `Label Suite <noreply@your-domain>`，必須是一行），否則 backend 和 worker 都拒絕啟動。兩層都會多起 `redis` 和 `worker` 兩個容器。
8. **收尾**
   - Lite：`docker compose down -v`。
   - 正式層：帶同一組變數執行 `docker compose -f docker-compose.prod.yml down -v`。
   - 用過 override 的話，用同一組 `-f` 再 `down -v`。
   - 刪掉 `.env`。
   - 用 `docker volume ls` 檢查有沒有 `redis:7-alpine` 留下的匿名 volume（見「待注意事項」第 4 點），有就 `docker volume rm`。

### 缺陷

無阻擋缺陷。第一輪的 inspect 項目已由 Q10 決議為接受的風險，文件已在 50f1200a 改正。

### 待注意事項（不擋合併）

1. **埠檢查的寫法**：Compose v5.1.0 對「宣告了但沒發布」的埠，`docker compose port` 會印 `invalid IP:0`（backend 8000 也一樣，本 change 之前就這樣）。50f1200a 已把 Scenario 改成用 `docker inspect` 的 `PortBindings` 檢查，第二輪在兩層都通過。
2. **`scoring` 佇列的綁定**：`Queue("scoring")` 沒有指定 exchange 和 routing key，Celery 把它綁到 exchange `default` 的 routing key `default` 上；Redis 的 `_kombu.binding.default` 裡有 `default→default` 和 `default→scoring` 兩筆。目前寄信發佈用 exchange `''` 加 routing key `default`，實測只進 `default`（`llen scoring` = 0）。第一個發佈到 `scoring` 的評分 change 要自己驗證路由，必要時給這兩個佇列各自明確的 routing key。
3. **`openspec validate --all --strict` 的既有失敗**：ci-quality-gates、component-gallery、design-token-mapping、frontend-i18n、runtime-config 五份主規格因為「Requirement text is very long (>500 characters)」的警告被判失敗。本分支沒有改動 `openspec/specs/`，這是本分支之前就有的狀態；本 change 的 delta 本身以 `--strict` 驗證通過。歸檔同步 runtime-config、ci-quality-gates 之後，這兩份仍會有同樣的警告。
4. **`redis:7-alpine` 的匿名 volume**：映像宣告了 `VOLUME /data`，每個 redis 容器都會建一個匿名 volume。CI 的「重啟後登入仍有效」那一步用 `docker compose down` 不帶 `-v`，再 `up` 會重建 redis，舊的匿名 volume 就成了孤兒。CI runner 用完即丟，不受影響；本機照著重跑後要手動清。
5. **「未帶 `--safe`」的措辭**：50f1200a 有四處寫「`inspect active`（未帶 `--safe`）」。Celery 5.7.0 的 CLI 沒有 `--safe` 選項（`Usage: celery inspect [OPTIONS] COMMAND`），而 `inspect active safe=True` 實測仍印原始參數。所以這個括號會讓人以為有一個遮蔽的跑法，實際上沒有。風險本身已由 Q10 接受；建議下次動這幾份文件時拿掉這個括號。
