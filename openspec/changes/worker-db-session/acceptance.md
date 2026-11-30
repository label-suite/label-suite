## 驗收：worker-db-session

結論：通過

本 change 是後端基礎建設（`worker_session(app)` 與 `WorkerDatabase`），沒有 HTTP 端點、沒有畫面、沒有資料模型異動，所以不需要 API 呼叫驗收、Playwright／E2E、`openapi.json` 變更；Hard Rule 6 的標記員端點不在本張範圍（沒有新端點）。證據來源是 `backend/tests/` 的單元與整合測試，由驗收者自行在 SQLite 與 PostgreSQL 兩層各跑一輪。

### Scenario 結果

測試路徑皆在 `backend/tests/` 下。兩輪（SQLite、PostgreSQL）全數通過；標「Lite 限定」者在測試內自建 SQLite 設定，兩輪都會執行，驗的都是 SQLite 連線。

| Scenario                                         | 對應的規格書驗收標準     | 證據（測試）                                                                                                                                                                                                                                                                                                                         | 結果 |
| :----------------------------------------------- | :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| worker 內的工作讀寫資料庫並在結束時釋放連線      | 無（本 change 無規格頁） | `integration/test_worker_session.py::test_a_task_writes_commits_and_reads_back_then_returns_the_connection`；`integration/test_worker_db.py::test_a_committed_row_reads_back_and_the_connection_is_returned`                                                                                                                         | 通過 |
| 同步 session 讀回的時間與非同步寫入一致          | 無                       | `integration/test_worker_session.py::test_a_time_written_async_reads_back_as_the_same_utc_value_in_worker_session`；`integration/test_sync_engine.py::test_a_time_written_async_reads_back_as_the_same_utc_value_through_the_sync_engine`                                                                                            | 通過 |
| 傳入不是平台建立的 Celery app 時以組裝錯誤拒絕   | 無                       | `unit/test_celery_app.py::test_another_celery_app_has_no_database_and_worker_session_refuses_it`                                                                                                                                                                                                                                     | 通過 |
| 工作出錯時放棄未確認的變更並釋放連線後往上丟     | 無                       | `integration/test_worker_db.py::test_an_error_discards_uncommitted_rows_returns_the_connection_and_is_reraised`；`integration/test_worker_session.py::test_a_failing_task_keeps_committed_rows_drops_the_rest_and_reraises_unlogged`；`unit/test_worker_db.py::test_an_error_inside_the_session_is_reraised_unchanged_without_a_log` | 通過 |
| 例外之前已確認的變更保留                         | 無                       | `integration/test_worker_db.py::test_rows_committed_before_an_error_are_kept`；`integration/test_worker_session.py::test_a_failing_task_keeps_committed_rows_drops_the_rest_and_reraises_unlogged`                                                                                                                                   | 通過 |
| 同一個工作分批確認後仍讀得到上一批的結果         | 無                       | `integration/test_worker_db.py::test_a_batch_stays_readable_after_commit_without_a_query`；`integration/test_worker_session.py::test_a_task_committing_in_batches_reads_earlier_batches_without_a_query`；`unit/test_worker_db.py::test_sessions_keep_objects_readable_after_commit`                                                 | 通過 |
| 沒有 commit 就離開 with，變更不保留              | 無                       | `integration/test_worker_db.py::test_leaving_without_commit_keeps_nothing`；`integration/test_worker_session.py::test_a_task_that_fails_before_any_commit_leaves_no_row`                                                                                                                                                             | 通過 |
| 不帶資料庫設定的行程建立 Celery app 時不連資料庫 | 無                       | `unit/test_celery_app.py::test_building_the_app_opens_no_database_and_creates_no_directory`；`unit/test_worker_assembly.py::test_importing_the_worker_opens_no_database`；`unit/test_worker_db.py::test_building_it_opens_nothing_and_creates_no_directory`                                                                          | 通過 |
| 第一次使用才建立引擎，之後重用                   | 無                       | `unit/test_celery_app.py::test_the_first_worker_session_builds_the_engine_and_later_ones_reuse_it`；`unit/test_worker_db.py::test_the_first_session_builds_the_engine_and_later_sessions_reuse_it`                                                                                                                                   | 通過 |
| 行程分叉後在子行程重建連線池                     | 無                       | `unit/test_worker_db.py::test_a_new_process_id_rebuilds_the_engine_without_closing_the_inherited_one`；`::test_dispose_in_another_process_leaves_the_inherited_connections_open`                                                                                                                                                     | 通過 |
| worker 行程結束時釋放資料庫連線                  | 無                       | `unit/test_celery_app.py::test_a_worker_shutdown_signal_releases_the_database`（子行程與主行程兩個事件）；`unit/test_worker_db.py::test_dispose_releases_the_engine_and_returns_to_not_built`、`::test_after_dispose_the_next_session_builds_a_new_engine`                                                                           | 通過 |
| 從未使用過資料庫的行程結束，以及重複釋放         | 無                       | `unit/test_celery_app.py::test_a_shutdown_signal_with_nothing_built_does_nothing_even_twice`；`unit/test_worker_db.py::test_dispose_on_a_never_used_database_and_twice_in_a_row_does_nothing`                                                                                                                                        | 通過 |
| 同步連線沿用既有的資料庫設定                     | 無                       | `unit/test_config.py::test_sync_database_url_swaps_only_the_driver_for_every_postgresql_scheme`（含非同步位址不變斷言）；`::test_sync_database_url_on_the_lite_tier_is_the_absolute_sqlite_path`；`::test_the_sync_database_url_adds_no_setting`                                                                                     | 通過 |
| PostgreSQL 同步連線帶連線逾時與借出前檢查        | 無                       | `integration/test_sync_engine.py::test_postgresql_sync_engine_bounds_connecting_and_pings_before_use`；`::test_lite_sync_engine_hides_bound_parameters`                                                                                                                                                                              | 通過 |
| SQLite 同步連線啟用外鍵並設有界的等鎖時間        | 無                       | `integration/test_sync_engine.py::test_sqlite_sync_connection_enables_foreign_keys_and_a_five_second_busy_timeout`、`::test_sqlite_sync_connection_rejects_a_foreign_key_violation`、`::test_sqlite_busy_timeout_follows_the_constant`（Lite 限定）                                                                                  | 通過 |
| Lite 層 worker 與 API 同時寫入同一個 SQLite 檔   | 無                       | `integration/test_sync_engine.py::test_a_lite_write_waits_for_the_other_writer_and_then_succeeds`、`::test_a_lite_write_fails_as_database_is_locked_after_the_busy_timeout`；`integration/test_worker_db.py::test_a_lite_write_locked_past_the_timeout_is_rolled_back_and_released`（Lite 限定）                                     | 通過 |

spec 沒描述但實作出現的額外行為：`test_lite_sync_engine_creates_the_parent_directory`（同步引擎建立時才建 SQLite 上層目錄，與「建 app 不建目錄」一致），無衝突。

### 規格頁驗收標準覆蓋

無。本 change 沒有對應的 `docs/specs/` 規格頁（來源是 Issue #862 與 ADR-003 D7、ADR-008 D2、backend-agent-rules B3）。

### Decision Table

本 change 無角色、成員身分或輸入欄位；矩陣以「資料庫層 × 資料狀態 × 結果」呈現。

| 資料庫層           | 離開 with 的情況                                      | 資料狀態       | 預期                                       | 驗證方式           |
| :----------------- | :---------------------------------------------------- | :------------- | :----------------------------------------- | :----------------- |
| SQLite／PostgreSQL | 正常、已 commit                                       | 一列寫入       | 讀回該列，借出連線 0                       | 自動化（整合測試） |
| SQLite／PostgreSQL | 正常、未 commit                                       | 一列寫入       | 該列不存在，借出連線 0                     | 自動化             |
| SQLite／PostgreSQL | 例外、全未 commit                                     | 一列寫入       | 原例外原樣丟出、無該列、無 `app.` log      | 自動化             |
| SQLite／PostgreSQL | 例外、先 commit 一列再寫一列                          | 兩列           | 第一列在、第二列不在                       | 自動化             |
| SQLite／PostgreSQL | 分批 commit                                           | 兩批           | commit 後讀屬性不送查詢，兩批都在          | 自動化             |
| SQLite             | 另一連線持寫鎖，5 秒內釋放                            | 寫入           | 等待後成功                                 | 自動化             |
| SQLite             | 另一連線持寫鎖，超過 5 秒                             | 寫入           | `database is locked`，變更放棄、借出連線 0 | 自動化             |
| 兩層               | 傳入 `Celery()`                                       | 無             | `RuntimeError`，無連線                     | 自動化             |
| 兩層               | 從未使用／重複 dispose／行程分叉                      | 引擎未建／已建 | 不出錯／回到未建／重建且不關父行程連線     | 自動化             |
| 兩層               | `DATABASE_URL` 三種 PostgreSQL 寫法、含查詢字串、未設 | 設定           | 同步位址依 spec，非同步位址不變            | 自動化（單元）     |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                     | 結果                         |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- |
| 5 任務設定驅動     | 本 change 不含任何任務邏輯，入口 `worker_session` 與具體 task 型別無關；證明用 task 放在 `tests/support/`，未登記到 `TASK_MODULES`／`DAILY_JOBS`，`app/worker.py` 未改；`import app.worker` 不建引擎（`test_importing_the_worker_opens_no_database`）。不適用 `input_type`／`outputs[]` 組合 | 通過（不適用，無硬編碼任務） |
| 6 測試集答案不外露 | 本 change 沒有新增端點、回應或畫面，標記員無從到達；`api-contract.md` 為「本次無 API 變更」，匯出後 `openapi.json` 無差異                                                                                                                                                                    | 通過（不適用，無新增可達面） |

### DoD

| 項目                                              | 指令與結果                                                                                                                                                                                                                                                                                                                                                  | 結果                    |
| :------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------- |
| 所有 Scenario                                     | 見上表，15 個皆有測試並通過                                                                                                                                                                                                                                                                                                                                 | 通過                    |
| 後端 pytest（SQLite）                             | `cd backend && uv run pytest -q`：`2044 passed, 5 skipped, 1 warning in 161.98s`（5 個 skip 為只在 PostgreSQL 輪執行的測試，預期）                                                                                                                                                                                                                          | 通過                    |
| 後端 pytest（PostgreSQL）                         | 本機 `docker run postgres:16`，`TEST_DATABASE_URL=postgresql+asyncpg://…`：`2049 passed, 1 warning in 182.36s`，0 skipped。第一次用資料庫名稱 `t` 時 `tests/integration/test_health.py` 失敗 1 筆，原因是該測試斷言連線字串片段不得出現在回應裡，而單字母 `t` 必然出現在 JSON 文字中，屬驗收者自選名稱造成的假失敗，與本 change 無關；改用 `qzxdb` 重跑全綠 | 通過                    |
| 前端                                              | 無前端異動；不適用                                                                                                                                                                                                                                                                                                                                          | 不適用                  |
| 根目錄 `e2e/`                                     | 無畫面異動；不適用                                                                                                                                                                                                                                                                                                                                          | 不適用                  |
| Alembic upgrade → downgrade → upgrade：SQLite     | `SQLITE_PATH=<暫存檔> uv run alembic upgrade head && … downgrade base && … upgrade head` 結束碼 0                                                                                                                                                                                                                                                           | 通過                    |
| Alembic upgrade → downgrade → upgrade：PostgreSQL | 同上，`DATABASE_URL=postgresql+asyncpg://…`，結束碼 0（本 change 無 migration，驗證既有鏈在新相依下仍可用）                                                                                                                                                                                                                                                 | 通過                    |
| lint 與型別                                       | `uv run lint-imports`：12 kept, 0 broken；`uv run ruff check .`：All checks passed；`ruff format --check .`：225 files already formatted；`uv run mypy --strict app`：no issues found in 74 source files                                                                                                                                                    | 通過                    |
| 契約漂移                                          | `uv run python -m app.scripts.export_openapi` 後，`git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json` 為 0 行，與 `api-contract.md`（無 API 變更）一致                                                                                                                                                                  | 通過                    |
| 文件檢查                                          | `pnpm check:specs`：docs OK；`node scripts/check-citations.mjs --strict`：0 errors；文件站建置以本 PR 的 CI `docs-site` 為證據（不在 worktree 本機建置，依 tasks.md）                                                                                                                                                                                       | 通過（docs-site 待 CI） |
| 後端 build 與啟動                                 | `uv run` 兩輪測試皆經由 app 組裝；本 change 不改啟動路徑，`import app.worker` 測試通過                                                                                                                                                                                                                                                                      | 通過                    |
| 文件同步                                          | `tasks.md` 1.x、2.1 皆已勾；`backend-modules.mdx` 與 roadmap 由其他 agent 同步中，本驗收未動；本 change 沒有主規格 Purpose 變更                                                                                                                                                                                                                             | 通過                    |

### 人工驗收步驟（留作紀錄）

本 change 沒有畫面與端點，也沒有登記任何正式 task，所以沒有可從瀏覽器操作的項目。人工抽查的方式是跑證明用 task 與測試。

1. **啟動（SQLite，預設）**：`cd backend && uv sync && uv run alembic upgrade head`（不設 `DATABASE_URL`；資料庫檔在 `SQLITE_PATH`）。後端與前端不需啟動，也沒有網址或 port。
2. **啟動（PostgreSQL）**：`docker run -d --rm --name pg-check -e POSTGRES_USER=qzxuser -e POSTGRES_PASSWORD=qzxsecret -e POSTGRES_DB=qzxdb -p 54862:5432 postgres:16`，等 `docker exec pg-check pg_isready` 回報 accepting connections。資料庫名稱請避免單字母，否則 `test_health.py` 會假失敗。
3. **身分**：不需要登入；沒有任何角色或測試帳號。
4. **跑證明用 task**：
   - SQLite：`cd backend && uv run pytest tests/integration/test_worker_session.py tests/integration/test_worker_db.py tests/integration/test_sync_engine.py tests/unit/test_worker_db.py tests/unit/test_celery_app.py tests/unit/test_config.py -q`
   - PostgreSQL：同一條指令前面加 `TEST_DATABASE_URL=postgresql+asyncpg://qzxuser:qzxsecret@localhost:54862/qzxdb`。
5. **預期**：全部 passed；PostgreSQL 輪 0 skipped；SQLite 輪的 skipped 只會是標示為 PostgreSQL 限定的測試。證明用 task 位於 `backend/tests/support/worker_db.py`，不在 `TASK_MODULES`，所以真正啟動 `celery -A app.worker worker` 時看不到它們，這是設計。
6. **刻意要試的失敗路徑**：
   - 暫時拿掉 `app/core/db.py` 的 `create_sync_engine` 裡 `connect_args={"timeout": busy_timeout_seconds}`，`test_sqlite_busy_timeout_follows_the_given_seconds` 應該失敗（busy_timeout 不再是 1000）；改回後復原，不要提交。
   - `worker_session(Celery())`：應丟 `RuntimeError`（`test_another_celery_app_has_no_database_and_worker_session_refuses_it`）。
7. **收尾**：`docker stop pg-check`；刪掉暫存的 SQLite 檔；`git status` 應該乾淨。

### 缺陷

無。

### 待處理

無。
