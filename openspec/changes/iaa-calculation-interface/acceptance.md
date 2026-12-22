## 驗收：iaa-calculation-interface

結論：**通過**（第二輪，2026-12-22，分支 `b13766d5`）。**合併的前提是 PR #1156 最終 head 的完整 CI 全綠**，結果記在 PR #1156 的 Test Plan，不寫回本檔，因為寫回來會再換一次 head。

80 個 Scenario 全部通過。計算、重試、收尾、拒絕啟動、答案隔離都以真的行程驗過，SQLite 與 PostgreSQL 的結果一致。

第一輪在 `c1bb5139` 判為不通過，唯一的原因是缺陷 1：`docker-compose.yml` 的替身預設值被改成 `true` 時 CI 不會失敗。`e16f0b93` 修正後重驗通過，缺陷結清。`c1bb5139..b13766d5` 只動到 `ci.yml`、`ci-workflow.test.mjs`、`local-development.mdx` 與本檔，沒有改產品程式，所以真行程實測與後端測試沿用第一輪的結果。

### 驗收對象與環境

- issue #767，PR #1156，分支 `feat/iaa-calculation-interface`。產品程式都在 `8c3eaa12` 以前；`3bb60e37` 只改三個測試檔，`c1bb5139` 只改 `tasks.md`
- 本單沒有端點也沒有畫面，所以用真的行程驗：拋棄式 Redis（`redis:7-alpine`）、PostgreSQL（`postgres:16`）、真的 Celery worker，以及一支腳本。腳本用 `tests/support/iaa.py` 寫入已結束的試標回合，呼叫 `IaaScheduleService.request`，commit，再呼叫 `dispatch`，和 #1147 之後要做的順序相同
- SQLite 的 worker 在 macOS 上以 `--pool solo` 執行（原因見觀察 1）；PostgreSQL 的 worker 用 `backend/Dockerfile` 建出的映像，以預設的 prefork、`--concurrency 2` 執行，和編排檔相同
- 要有數值、暫時性失敗或非預期錯誤時，worker 換上測試用的算法（正式算法要等 #784）；其餘都是出貨的程式
- 工具：uv 0.12.18、Python 3.12.13、pytest 9.2.0、Docker Compose 5.7.1、semgrep 1.186.0
- delta spec 共六份，全部驗收

### Scenario 結果

「對應的規格書驗收標準」一欄全部是「無」：本單不對應任何規格頁的列，見下一節。測試檔省略 `backend/tests/` 前綴；標「實測 X」的是真行程的結果，編號見「真行程實測」。列出的自動化測試都讀過斷言，確認斷言證明了該 Scenario。

**iaa-calculation（41）**

| Scenario                                   | 證據                                                                                                                                                                                                                              | 結果 |
| :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 一種有數值、一種無法計算的回合是算完       | `test_iaa_computation.py::test_a_value_and_an_uncomputable_output_are_both_computed`：逐欄位比對兩筆結果與順序                                                                                                                    | 通過 |
| 不合格的結果被拒絕                         | `unit/task/test_iaa_calculation.py::test_an_outcome_that_is_not_one_definite_result_is_refused`：五種加負無限大                                                                                                                   | 通過 |
| 平台名單以外的輸出類型也能算完             | `test_iaa_computation.py::test_an_output_type_outside_the_catalog_is_computed`；實測 A、D                                                                                                                                         | 通過 |
| 計算使用週期凍結的設定                     | `test_iaa_computation.py::test_the_config_frozen_by_the_cycle_is_used`                                                                                                                                                            | 通過 |
| 替身的結果沒有數值而且帶替身識別           | `test_iaa_computation.py::test_the_stand_in_gives_no_value_and_names_itself`（目錄全部輸出類型）；實測 A                                                                                                                          | 通過 |
| 替身打開時不使用真正的算法                 | `test_iaa_computation.py::test_the_stand_in_is_never_mixed_with_a_real_calculator`：算法一次都沒被呼叫                                                                                                                            | 通過 |
| 沒有可用的算法時記為算失敗                 | `test_iaa_task_retries.py::test_without_a_calculator_or_the_stand_in_the_round_fails_at_once`：沒有排入重試；實測 B、I                                                                                                            | 通過 |
| 試標完成時排入計算，結果與算完同時生效     | `test_iaa_schedule.py::test_ending_a_dry_run_requests_the_computation_in_its_own_transaction`、`test_iaa_computation.py::test_another_connection_never_sees_half_of_the_completion`；實測 A                                       | 通過 |
| 交易沒有成立時不留下工作                   | `test_iaa_schedule.py::test_a_rolled_back_request_leaves_nothing`                                                                                                                                                                 | 通過 |
| 還沒結束或不屬於這個任務的回合不能排入     | `test_iaa_schedule.py::test_a_round_that_is_not_over_or_not_of_the_task_is_refused`                                                                                                                                               | 通過 |
| 同一回合重複觸發只排入一次                 | `test_iaa_schedule.py::test_requesting_twice_creates_one_job_and_sends_one_message`；實測 A（第二次回 `already_requested`）                                                                                                       | 通過 |
| 兩個交易同時排入同一回合                   | `test_iaa_schedule_race.py::test_two_requests_at_once_create_one_job`：PostgreSQL 上確認後到的一方真的在等鎖                                                                                                                      | 通過 |
| 暫時性失敗自動重試，用盡後記為算失敗       | `test_iaa_task_retries.py::test_transient_failures_retry_three_times_and_then_fail`：四次嘗試，等待 60、180、540 秒                                                                                                               | 通過 |
| 重試成功後是算完                           | `test_iaa_task_retries.py::test_a_retry_that_succeeds_ends_computed`；實測 D                                                                                                                                                      | 通過 |
| 資料庫暫時不能寫入與軟上限到達時會重試     | `unit/task/test_iaa_task.py::test_a_lost_connection_a_write_conflict_and_the_soft_limit_retry_after_60_seconds`：斷言等待是 60 秒，而且沒有記下任何失敗；重試期間回合仍是待算，由上面「用盡後」的測試與實測 D 證明                | 通過 |
| 永久性失敗不重試也不留部分結果             | `test_iaa_task_retries.py::test_a_permanent_failure_is_not_retried`                                                                                                                                                               | 通過 |
| 沒有預期的錯誤只記代碼                     | `test_iaa_task_retries.py::test_an_unexpected_error_records_only_a_code_and_logs_only_its_type`；實測 J                                                                                                                           | 通過 |
| 執行時查不到試標回合                       | `test_iaa_task_retries.py::test_a_job_without_a_round_fails_alone`                                                                                                                                                                | 通過 |
| 送不進佇列時立即記為算失敗                 | `test_iaa_schedule.py::test_an_unreachable_queue_fails_the_round_at_once`、`test_iaa_retry.py::test_a_round_the_queue_refused_can_be_retried`；實測 C                                                                             | 通過 |
| 計算已經開始時不蓋掉狀態                   | `test_iaa_schedule.py::test_a_job_already_taken_keeps_its_status`                                                                                                                                                                 | 通過 |
| 自動重試送不進佇列時立即記為算失敗         | `test_iaa_task_retries.py::test_a_retry_the_queue_refuses_fails_the_round_at_once`（含晚到的訊息）；實測 E                                                                                                                        | 通過 |
| 自動重試送不進佇列且資料庫也不能用         | `test_iaa_task_retries.py::test_a_refused_retry_with_the_database_down_too_leaves_the_job_running`                                                                                                                                | 通過 |
| 佇列與資料庫同時不能用時留給每日收尾       | `test_iaa_schedule.py::test_a_down_queue_and_a_down_database_are_one_error_line_and_no_exception`、`test_iaa_overdue.py::test_a_job_left_waiting_by_a_down_queue_and_database_is_cleaned_up`                                      | 通過 |
| 逾一小時沒有結束的計算由每日工作記為算失敗 | `test_iaa_overdue.py::test_only_unfinished_jobs_a_full_hour_old_fail_and_only_once`；實測 F                                                                                                                                       | 通過 |
| 一份寫入失敗不影響其他份                   | `test_iaa_overdue.py::test_a_job_that_cannot_be_written_does_not_stop_the_others`                                                                                                                                                 | 通過 |
| 超過一次的上限時留給下一次                 | `test_iaa_overdue.py::test_one_run_ends_at_most_500_jobs_the_oldest_first`（斷言 `complete`）、`unit/task/test_iaa_task.py::test_the_daily_clean_up_keeps_no_result_never_retries_and_logs_two_counts`（`complete` 寫進執行紀錄） | 通過 |
| 收尾登記為每日工作                         | `unit/test_worker_assembly.py`（清單與佇列）、`unit/test_run_daily_jobs.py::test_the_overdue_iaa_clean_up_can_be_triggered_alone`；實測 F、G、I                                                                                   | 通過 |
| 計算失敗後重新排入，同時按兩次只排入一次   | `test_iaa_schedule_race.py::test_two_retries_at_once_requeue_the_round_once`                                                                                                                                                      | 通過 |
| 重新排入後算完                             | `test_iaa_retry.py::test_a_retried_round_is_computed_by_a_new_job_of_the_member_who_retried`；實測 B、C                                                                                                                           | 通過 |
| 不是算失敗的回合不能重新排入               | `test_iaa_retry.py::test_a_round_that_did_not_fail_cannot_be_retried`、`test_iaa_retry.py::test_a_task_without_an_ended_round_cannot_be_retried`；實測 A                                                                          | 通過 |
| 只看最新一個已結束的回合                   | `test_iaa_retry.py::test_only_the_latest_ended_round_counts_across_cycles`                                                                                                                                                        | 通過 |
| 退回草稿後仍可重新排入                     | `test_iaa_retry.py::test_a_task_back_in_draft_can_still_retry`                                                                                                                                                                    | 通過 |
| 過期的嘗試不覆蓋目前狀態                   | `test_iaa_computation.py::test_an_attempt_that_ended_meanwhile_overwrites_nothing`、`test_iaa_overdue.py::test_an_attempt_finishing_after_the_clean_up_changes_nothing`                                                           | 通過 |
| 同一則訊息送達兩次                         | `test_iaa_computation.py::test_a_message_delivered_twice_computes_once`、`test_iaa_task_retries.py::test_a_message_delivered_again_after_the_end_is_stale`                                                                        | 通過 |
| 五種情形各自可辨                           | `test_iaa_schedule.py::test_the_five_situations_can_be_told_apart`                                                                                                                                                                | 通過 |
| 以標記員身分到不了計算狀態與結果           | `test_iaa_isolation.py::test_an_annotator_reads_the_same_fields_with_and_without_computed_rounds`；實測 J                                                                                                                         | 通過 |
| 介面描述沒有新增路徑也沒有 iaa 欄位        | `test_iaa_isolation.py::test_the_exported_document_gains_no_path_and_names_no_iaa`；`git diff --exit-code origin/main...HEAD -- backend/openapi.json` exit 0                                                                      | 通過 |
| 佇列訊息只有工作的識別                     | `test_iaa_schedule.py::test_the_message_holds_only_the_job_id_and_goes_to_scoring`；實測 I（從 Redis 讀出原始訊息）                                                                                                               | 通過 |
| 執行紀錄不含作答與數值                     | `test_iaa_task_retries.py::test_no_line_holds_the_answers_the_config_a_value_or_a_member`；實測 J                                                                                                                                 | 通過 |
| 經真的佇列算完                             | `test_iaa_queue_redis.py::test_a_real_worker_takes_the_job_from_scoring_and_computes_the_round`；實測 A                                                                                                                           | 通過 |
| 行程內執行時送出後就有結果                 | `test_iaa_eager.py::test_in_process_the_round_is_computed_when_the_dispatch_returns`；實測 G                                                                                                                                      | 通過 |

**runtime-config（10）**

| Scenario                                   | 證據                                                                                                                                                                                                                 | 結果 |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 正式層打開 IAA 替身時拒絕啟動              | `unit/test_iaa_stand_in_setting.py::test_the_production_tier_refuses_to_start_with_the_stand_in_on`、`::test_the_refused_command_queues_and_runs_no_daily_job`；實測 H                                               | 通過 |
| 正式層沒有打開替身時正常載入               | `unit/test_iaa_stand_in_setting.py::test_the_production_tier_loads_with_the_stand_in_off`；實測 I（不設）                                                                                                            | 通過 |
| Lite 層可以打開替身，預設是關的            | `unit/test_iaa_stand_in_setting.py::test_the_lite_tier_may_turn_the_stand_in_on_and_defaults_to_off`；實測 A、B                                                                                                      | 通過 |
| IAA_STAND_IN_ENABLED 不是布林值時拒絕啟動  | `unit/test_iaa_stand_in_setting.py::test_a_value_that_is_not_a_boolean_is_refused_without_echoing_it`、`::test_no_entry_starts_with_a_value_that_is_not_a_boolean`；實測 H                                           | 通過 |
| Lite 層預設不開替身                        | 實測 K：照抄範例檔、值為空、整行不存在三種情況                                                                                                                                                                       | 通過 |
| Lite 層以 .env 打開替身                    | 實測 K                                                                                                                                                                                                               | 通過 |
| 正式層編排不傳替身設定                     | 實測 K                                                                                                                                                                                                               | 通過 |
| worker 不需要 API 專用的設定               | `unit/test_worker_settings.py::test_worker_settings_load_without_api_only_settings_on_the_lite_tier`、`::test_worker_settings_load_without_auth_secret_on_the_production_tier`；實測 A、I 的 worker 都沒有這兩項設定 | 通過 |
| worker 的設定不合格時拒絕啟動              | `unit/test_worker_settings.py::test_worker_settings_reject_a_bad_log_level_without_echoing_it`                                                                                                                       | 通過 |
| scheduler 只靠佇列與觸發時刻的設定就能載入 | `unit/test_scheduler_beat.py`；CI `compose` 兩層的「scheduler is enabled」步驟，容器只帶這三個設定                                                                                                                   | 通過 |

**database-migration（5）**，測試都在 `integration/test_trial_iaa_result_migration.py`，SQLite 與 PostgreSQL 各跑一次

| Scenario                                  | 證據                                                                                         | 結果 |
| :---------------------------------------- | :------------------------------------------------------------------------------------------- | :--- |
| 升到最新後有試標 IAA 結果表且沒有資料     | `test_head_adds_the_empty_table_with_six_required_columns`                                   | 通過 |
| 試標 IAA 結果表的約束名稱在兩種資料庫相同 | `test_the_table_carries_the_same_constraint_names_on_both_tiers`：兩層各和同一組固定名稱比對 | 通過 |
| 有結果時也能還原與再升級                  | `test_stepping_down_with_a_result_drops_only_the_table_and_up_restores_it_empty`；實測 L     | 通過 |
| 結果表擋下不合法的值                      | `test_the_table_rejects_invalid_values`                                                      | 通過 |
| 刪除試標回合時一併刪除結果                | `test_deleting_a_round_deletes_its_result_only`                                              | 通過 |

**container-runtime（9）**

| Scenario                                  | 證據                                                                                                                                                                                                                                             | 結果 |
| :---------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 範例檔不含可用的 secret                   | 讀 `.env.example`：四個 secret 都是空值，`DATABASE_URL` 是註解掉的占位字                                                                                                                                                                         | 通過 |
| 允許來源同時涵蓋本機開發與前端容器        | 值為 `http://localhost:5173,http://localhost:8080`                                                                                                                                                                                               | 通過 |
| .env 不進版控也不進映像                   | 建立 `.env` 後 `git status --porcelain` 沒有輸出，`git check-ignore` 指到 `.gitignore:5`；後端映像的建置範圍是 `backend/`，Dockerfile 只複製具名路徑；前端的 `.dockerignore` 是白名單，不含 `.env`。這幾個檔本單都沒改；前端映像沒有另外建置檢查 | 通過 |
| 範例檔列出 FORWARDED_ALLOW_IPS 並說明用法 | 讀該段註解；該項是註解狀態，沒有未註解的全開值                                                                                                                                                                                                   | 通過 |
| 範例檔說明 AUTH_SECRET 兩層的差別         | 讀該段註解                                                                                                                                                                                                                                       | 通過 |
| 範例檔說明寄信與佇列設定                  | 讀該段註解與值                                                                                                                                                                                                                                   | 通過 |
| 範例檔說明信中連結的對外網址              | 讀該段註解與值                                                                                                                                                                                                                                   | 通過 |
| 範例檔說明寄信服務位址只供非正式層        | 讀該段註解；CI `compose` 以範例檔複製出的 `.env` 起 Lite 層成功                                                                                                                                                                                  | 通過 |
| 範例檔說明 IAA 替身的開關                 | `.env.example:156`–`:165`：未註解、值為 `false`，六項說明都在                                                                                                                                                                                    | 通過 |

**e2e-testing（3）**，測試都在 `e2e/static/e2e-static-checks.test.mjs` 的「the IAA stand-in setting in the resolved config」

| Scenario                          | 證據                                                                    | 結果 |
| :-------------------------------- | :---------------------------------------------------------------------- | :--- |
| e2e 自起的後端打開替身            | `starts the backend with the stand-in on`                               | 通過 |
| 執行時的環境不影響 e2e 的替身設定 | `does not let the surrounding environment override it`                  | 通過 |
| 對準容器入口時不帶替身設定        | `starts no server, so passes no stand-in value, when targeting compose` | 通過 |

**ci-quality-gates（12）**

「變異」指把 CI `compose` job 的步驟原樣取出，在本機對改壞的編排檔執行，看它有沒有失敗。「CI compose」指 run 50956784784 的 `compose` job，結果 success。

| Scenario                                     | 證據                                                                                                                                                                                                                                                                          | 結果 |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 缺必要設定卻沒有被拒絕時 CI 失敗             | 變異：`CORS_ALLOWED_ORIGINS` 改成帶預設值 → exit 1，`an empty CORS_ALLOWED_ORIGINS was accepted`                                                                                                                                                                              | 通過 |
| 服務逾時未健康時 CI 失敗                     | 步驟是 `docker compose up --wait --wait-timeout 300`；`scripts/tests/ci-workflow.test.mjs`「every up waits with a timeout, and nothing in compose is allowed to fail silently」。本單沒改這一步，沒有另做失敗實測                                                             | 通過 |
| 編排工具版本過舊時 CI 失敗                   | 變異：假的 2.19.0 → exit 1，輸出含兩個版本                                                                                                                                                                                                                                    | 通過 |
| 動到公開入口時 CI 驗證兩層的安全標頭         | CI compose 的四個標頭步驟與瀏覽器步驟都 success；`ci-workflow.test.mjs`「each tier compares the headers once and again…」                                                                                                                                                     | 通過 |
| 編排檔少了 worker 或 worker 發布埠時 CI 失敗 | 變異「Assert the structure of both orchestration files」：兩層各刪掉 worker、加 worker 埠、加 redis 埠，六次都 exit 1 並指出是哪一層                                                                                                                                          | 通過 |
| 容器帶 eager 時 CI 失敗                      | 變異「Assert the structure of both orchestration files」：兩層的 `backend`、`worker`、`scheduler`，六次都 exit 1                                                                                                                                                              | 通過 |
| IAA 替身的設定傳錯時 CI 失敗                 | 變異「Assert the structure of both orchestration files」（`b13766d5`）：11 種改壞的寫法都 exit 1 並指出是哪一層，沒改的編排檔 exit 0，逐項見缺陷 1 的重驗；`ci-workflow.test.mjs`「the static assertions pass IAA_STAND_IN_ENABLED to the Lite backend and worker only, off」 | 通過 |
| worker 停機寬限不足時 CI 失敗                | 變異「Assert the structure of both orchestration files」：兩層各改成 `5s` → exit 1                                                                                                                                                                                            | 通過 |
| worker 沒有回應 ping 時 CI 失敗              | CI compose 兩層的 ping 步驟 success；`ci-workflow.test.mjs`「each tier pings its worker once…」。本單沒改，沒有另做失敗實測                                                                                                                                                   | 通過 |
| scheduler 的結構不符時 CI 失敗               | 變異「Assert the structure of both orchestration files」：兩層各加 `DATABASE_URL`、各拿掉 `restart` → 都 exit 1；其餘條件由 `ci-workflow.test.mjs`「the static assertions require one scheduler with the designed structure」固定                                             | 通過 |
| scheduler 沒有啟用紀錄時 CI 失敗             | CI compose 兩層的步驟 success；`ci-workflow.test.mjs`「each tier checks the scheduler and triggers the heartbeat once…」。本單沒改，沒有另做失敗實測                                                                                                                          | 通過 |
| 示範用每日工作沒有被執行時 CI 失敗           | 同上                                                                                                                                                                                                                                                                          | 通過 |

### 真行程實測

| 編號 | 做了什麼                                                                                                                                   | 觀察到的結果                                                                                                                                                                                                                                          |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | SQLite、真 Redis、worker 打開替身；輸出類型 `single_label`、`free_text`、`probe_output`（不在目錄裡）                                      | commit 後、送出前是待算／`iaa:1` 等待中；算完後回合 `done`，結果的算法識別是 `stand-in/1`，三筆都是 `uncomputable`、`value: null`、`stand_in`。再排入一次回 `already_requested`；對算完的回合重試回 `None`。任務狀態始終是 `waiting_iaa_confirmation` |
| B    | 同上，替身關                                                                                                                               | `failed`、`calculator_unavailable`、沒有結果。`retry` 建立 `iaa:2`，`iaa:1` 保留失敗代碼；`iaa:2` 同樣失敗。換成打開替身的 worker 再重試，`iaa:3` 算完                                                                                                |
| C    | `dispatch` 前停掉 Redis                                                                                                                    | 回 `queue_unavailable`，沒有丟出例外，**0.53 秒**；工作與回合立即 `failed`、`queue_unavailable`。Redis 回來後重試算完。另外把 Redis 暫停（連得上但不回應）：**4.03 秒**回來，結果相同                                                                 |
| D    | 真 worker，算法第一次回暫時性失敗                                                                                                          | 紀錄 `outcome=retry attempt=1`，期間工作 `running`、回合 `pending`；60 秒後 `outcome=done attempt=2`                                                                                                                                                  |
| E    | 計算中停掉 Redis，接著算法回暫時性失敗                                                                                                     | 重試送不出去，工作與回合 `failed`、`queue_unavailable`；紀錄一行 `outcome=queue_unavailable`，沒有 `outcome=retry`                                                                                                                                    |
| F    | 計算中對 worker 送 SIGKILL，留下「正在算」的工作；換新 worker，各執行一次 `run_daily_jobs --job fail_overdue_iaa_jobs`                     | 剛建立：`failed=0`；建立 59 分 45 秒：`failed=0`，仍是 `running`；過了一小時：`failed=1`，工作與回合 `failed`、`overdue`；再執行一次：`failed=0`。建立時間是直接改資料庫往前推的，收尾用的是真的時鐘                                                  |
| G    | `CELERY_TASK_ALWAYS_EAGER=true`，`REDIS_URL` 指向關閉的埠，沒有 worker                                                                     | 替身開：`dispatch` 回 `queued` 時回合已是 `done`，0.02 秒。替身關：已是 `failed`、`calculator_unavailable`，可以重試。每日收尾在行程內執行，exit 0                                                                                                    |
| H    | `DATABASE_URL`（密碼 `CANARY-pw`）加 `IAA_STAND_IN_ENABLED=true`，分別啟動 API、worker、`beat`、`run_daily_jobs`；在主機與後端映像各做一次 | 八次都拒絕啟動：API exit 1，其餘 exit 2。訊息是 `IAA_STAND_IN_ENABLED: must not be true when DATABASE_URL is set…`，沒有 `CANARY-pw`，`default` 佇列長度 0。值為 `CANARY-maybe` 時，主機上有沒有 `DATABASE_URL` 都一樣拒絕，也不印出值                |
| I    | PostgreSQL 16，後端映像的 prefork worker                                                                                                   | `failed`、`calculator_unavailable`，重試建立 `iaa:2`，與 SQLite 相同；逾時的等待中工作由收尾記為 `overdue`。從 Redis 讀出的原始訊息，`body` 解碼後是 `[["<工作識別>"], {}, {…null}]`，標頭只有 task 名稱、工作識別與 Celery 自己的欄位                |
| J    | 見下方 Hard Rule 6                                                                                                                         | 沒有外露                                                                                                                                                                                                                                              |
| K    | `docker compose --env-file … config --format json`                                                                                         | 見下表                                                                                                                                                                                                                                                |
| L    | 有結果時 `alembic downgrade cb38db9c3dd0` 再 `upgrade head`（SQLite，兩個算完的回合）；PostgreSQL 空表來回一次                             | 每一步 exit 0；降回後表不在、兩個回合仍是 `done`；升回後表存在                                                                                                                                                                                        |

實測 K：各服務拿到的 `IAA_STAND_IN_ENABLED`

| 編排檔                                                              | 範例檔原樣（`false`） | 值為空  | 整行不存在 | `true` | 由 shell 環境設 `true` |
| :------------------------------------------------------------------ | :-------------------- | :------ | :--------- | :----- | :--------------------- |
| `docker-compose.yml` 的 `backend`、`worker`                         | `false`               | `false` | `false`    | `true` | `true`                 |
| `docker-compose.yml` 的 `scheduler`、`migrate`、`redis`、`frontend` | 沒有                  | 沒有    | 沒有       | 沒有   | 沒有                   |
| `docker-compose.prod.yml` 的全部服務                                | 沒有                  | 沒有    | 沒有       | 沒有   | 沒有                   |

### 規格頁驗收標準覆蓋

不適用。本單是共用基礎建設，**沒有交付任何規格頁 `## 驗收標準` 的任何一列**，也沒有從其他 issue 接手 Scenario（`scenario-ledger.json` 沒有指向 #767 的項目）。所以沒有「部分驗證」的列，不改 `scenario-ledger.json`，也不影響任何規格頁的實作進度。

歸檔時由 `ops` 在接手的 issue 寫下移交清單。五張都還開著：

| 接手                     | 收到什麼                                                                                                                                                                  |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #1147（03-03（四之二）） | 試標完成時在同一個交易呼叫 `request`，commit 後呼叫 `dispatch`；重試的端點、授權與錯誤碼；從試標完成到算完的一次完整串接驗收                                              |
| #1146（03-03（四之一）） | 試標回合表讀計算狀態，分得出計算中與失敗（03-03-S331）                                                                                                                    |
| #740（07-04）            | 任務自動轉成「等待 IAA 確認」時發提醒給專案負責人（03-03-S197 的提醒那一半）；本單只排入計算，不發任何通知                                                                |
| #784（05-02（三））      | 實作算法並在 `output_types.json` 指名；重新排入算法識別為 `stand-in/1` 的回合；排除永久沒有自動指標的類型；量測耗時、查詢數與一小時的界線；決定被移除的標記員算不算進 IAA |
| #111                     | 把 IAA 計算納入 `critical-coverage.json`；目前各檔的分支覆蓋見 DoD                                                                                                        |

另外，#1146 與 #1147 之中**先在端點加上 IAA 欄位的那一張**，要同步改 `iaa-calculation`「標記員取不到計算狀態與結果」的介面描述 Scenario，並驗標記員與非成員被拒。兩張的移交清單都要寫這一條。

`tasks.md` §Workflow follow-up 沒有列 #740（它寫在 `proposal.md`），`ops` 以上表為準。

### Decision Table

本單沒有依角色放行的動作：`request`、`retry`、`dispatch` 不檢查權限，端點與授權屬 #1147。所以角色只出現在讀取那幾列。

| #   | 動作         | 資料狀態                     | 輸入或環境                                                 | 預期                                               | 驗證                        |
| :-- | :----------- | :--------------------------- | :--------------------------------------------------------- | :------------------------------------------------- | :-------------------------- |
| 1   | 排入         | 已結束、沒有工作             | 有效                                                       | 新工作 `iaa:1`                                     | 自動＋實測 A                |
| 2   | 排入         | 已有工作                     | 重複、或兩條連線同時                                       | 同一份工作，不再送出                               | 自動＋實測 A                |
| 3   | 排入         | 還沒結束／別的任務           | 無效                                                       | `ValueError`，沒有工作                             | 自動                        |
| 4   | 送出         | 等待中                       | 佇列正常／停掉／不回應                                     | `queued`／`queue_unavailable`／`queue_unavailable` | 自動＋實測 A、C             |
| 5   | 送出         | 已在算                       | 佇列錯誤                                                   | 狀態不變                                           | 自動                        |
| 6   | 送出         | 等待中                       | 佇列與資料庫都壞                                           | 一行 `ERROR`，留給收尾                             | 自動                        |
| 7   | 計算         | 等待中                       | 替身開                                                     | 算完，無數值                                       | 自動＋實測 A、G             |
| 8   | 計算         | 等待中                       | 替身關、沒有算法                                           | `calculator_unavailable`                           | 自動＋實測 B、G、I          |
| 9   | 計算         | 等待中                       | 數值為 `0`／NaN／`null` 加原因                             | 是數值／拒絕／無法計算                             | 自動                        |
| 10  | 計算         | 等待中                       | 設定沒有任何輸出類型                                       | 算完，空結果                                       | 自動                        |
| 11  | 計算         | 正在算                       | 暫時性失敗：還有次數／用盡／送不出去                       | 重試／`retries_exhausted`／`queue_unavailable`     | 自動＋實測 D、E             |
| 12  | 計算         | 已結束                       | 同一訊息再送達                                             | 不變                                               | 自動                        |
| 13  | 重試         | 算失敗                       | 一次／兩條連線同時                                         | 新工作／只成立一次                                 | 自動＋實測 B、C             |
| 14  | 重試         | 待算／算完／沒有已結束的回合 | —                                                          | `None`，不變                                       | 自動＋實測 A                |
| 15  | 重試         | 算失敗，任務是草稿           | —                                                          | 成立，任務仍是草稿                                 | 自動                        |
| 16  | 收尾         | 未結束                       | 59 分 59 秒／滿一小時                                      | 不變／`overdue`                                    | 自動＋實測 F（59 分 45 秒） |
| 17  | 收尾         | 未結束                       | 501 份                                                     | 500 份，下次再 1 份                                | 自動                        |
| 18  | 啟動         | —                            | `DATABASE_URL` × 替身 `true`／`false`／不設／非布林        | 拒絕／可／可／拒絕                                 | 自動＋實測 H、I             |
| 19  | 讀取全部端點 | 五種計算結果                 | 標記員、審核員、標記員兼審核員、專案負責人、非成員、未登入 | 與沒有計算時相同                                   | 實測 J                      |

### 畫面對照

本次無 UI 變更。`git diff --name-only origin/main...HEAD -- frontend docs/specs design` 沒有輸出。

### 待維護者確認

無。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                    | 結果 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 5 任務設定驅動     | 設定含目錄以外的 `probe_output`：真 worker 以替身算完（實測 A），也以會回數值的算法算完（實測 D，`0.8231`）。`unit/task/test_iaa_calculators.py::test_no_module_of_the_calculation_names_an_output_type` 斷言計算的模組不含任何輸出類型名稱 | 通過 |
| 6 測試集答案不外露 | 實測 J，見下                                                                                                                                                                                                                                | 通過 |

**實測 J**：對執行中的 API（uvicorn、SQLite）以真實的 `POST /api/v1/sessions` 登入標記員、審核員、標記員兼審核員、專案負責人、非成員，另加未登入。在五個任務上各準備一個回合，結果分別是算完（`0.8231`）、`unsupported_shape`、`internal_error`（例外文字 `CANARY-answer-text`）、替身算完、`queue_unavailable`；前四個由真 worker 算出，每個回合都有一筆作答 `CANARY-answer`。

- 計算之前與之後，各把介面描述的 64 個操作打一遍（只略過登出與換發工作階段；寫入操作送 `{}`），每輪 864 個請求。兩輪逐一比對，狀態碼、欄位集合、回應內容（去掉 `timestamp`、`traceId`）**差異都是 0**，沒有 5xx
- 沒有任何回應含 `0.8231`、`stand_in`、`stand-in/1`、`scripted/1`、上述三個失敗代碼、`CANARY-answer`，或回合、執行、工作的識別；沒有名稱含 `iaa` 的欄位
- 任務詳情：標記員 403、審核員與標記員兼審核員 200、非成員 404、未登入 401，與 `endpoint-authorization.mdx` 的現況一致，本單沒有改變任何授權
- worker 以 `LOG_LEVEL=DEBUG` 執行，紀錄裡沒有 `CANARY`、`0.8231`、成員識別或任務識別；API 的紀錄裡沒有 `CANARY`
- 佇列訊息只有工作識別（實測 I）
- 標準答案目前還沒有任何儲存的地方，計算介面的請求也沒有接收它的欄位；端點加上 IAA 欄位時要重驗，已列入移交

### DoD

本機執行的除了另外註明，都在 `c1bb5139` 上，工具版本見「驗收對象與環境」。CI 指 [run 50956784784](https://github.com/label-suite/label-suite/actions/runs/50956784784)，在 `8c3eaa12` 上，含全部產品程式。

| 項目                             | 證據                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 結果                             |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------- |
| 每個 Scenario 都通過             | 80／80                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 通過                             |
| 畫面對照                         | 沒有 UI 變更                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 不適用                           |
| 規格頁覆蓋                       | 沒有交付任何一列                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 不適用                           |
| Decision Table                   | 19／19 有對應驗證                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 通過                             |
| 本單相關測試，SQLite             | `uv run --locked pytest -q -n 4 -m "not redis and not lint" <IAA 測試與本單改到的 unit 檔，26 檔>` → exit 0，431 passed，0 skipped。範圍只有本單相關的檔案，不是全套                                                                                                                                                                                                                                                                                               | 通過                             |
| 本單相關測試，PostgreSQL 16      | 同一組檔案，加 `TEST_DATABASE_URL` → exit 0，431 passed，0 skipped                                                                                                                                                                                                                                                                                                                                                                                                 | 通過                             |
| 本單相關測試，Redis              | `TEST_REDIS_URL=… uv run --locked pytest -q -m redis tests/integration/task/test_iaa_queue_redis.py` → exit 0，1 passed                                                                                                                                                                                                                                                                                                                                            | 通過                             |
| 設定與排程的既有測試             | `uv run --locked pytest -q tests/unit/test_{worker_settings,config,scheduler_jobs,scheduler_beat}.py` → 222 passed                                                                                                                                                                                                                                                                                                                                                 | 通過                             |
| IAA 各檔的分支覆蓋               | `b13766d5`，SQLite，`uv run --locked pytest -q -n 4 -m "not redis and not lint" --cov --cov-report=json:<暫存檔> <IAA 測試檔、結果表、輸出類型與替身設定的測試>` → exit 0，202 passed。各檔都是 100%（已涵蓋／全部分支）：`iaa_calculation.py` 8／8、`iaa_calculators.py` 6／6、`iaa_stand_in.py` 沒有分支、`repository/iaa_jobs.py` 14／14、`service/iaa_computation.py` 18／18、`service/iaa_overdue.py` 2／2、`service/iaa_schedule.py` 10／10、`tasks.py` 6／6 | 通過                             |
| 後端全套，PostgreSQL             | CI [`backend-postgres`](https://github.com/label-suite/label-suite/actions/runs/50956784784/job/157309636183) success                                                                                                                                                                                                                                                                                                                                              | 通過                             |
| 後端全套，Redis                  | CI [`backend-redis`](https://github.com/label-suite/label-suite/actions/runs/50956784784/job/157309635675) success，含「Fail on skipped tests」                                                                                                                                                                                                                                                                                                                    | 通過                             |
| 後端全套，SQLite                 | CI [`backend-sqlite`](https://github.com/label-suite/label-suite/actions/runs/50956784784/job/157309635755) success                                                                                                                                                                                                                                                                                                                                                | 通過                             |
| E2E 全套                         | CI [`e2e`](https://github.com/label-suite/label-suite/actions/runs/50956784784/job/157309635715)：寫這份報告時**仍在執行**；最終 head 會重跑                                                                                                                                                                                                                                                                                                                       | **未定**，以最終 head 的 CI 為準 |
| 前端測試、建置                   | CI `frontend` success；本單沒有改 `frontend/`                                                                                                                                                                                                                                                                                                                                                                                                                      | 通過                             |
| Alembic 升、降、再升             | SQLite 與 PostgreSQL 16 分開做，每一步 exit 0（實測 L）                                                                                                                                                                                                                                                                                                                                                                                                            | 通過                             |
| 啟動                             | 主機的 API、worker；後端映像建置成功，worker 可啟動；CI [`compose`](https://github.com/label-suite/label-suite/actions/runs/50956784784/job/157309635770) 起兩層都 success                                                                                                                                                                                                                                                                                         | 通過                             |
| lint 與型別                      | `ruff check .`、`ruff format --check .`（745 檔）、`mypy --strict app tests/support`（285 檔）、`lint-imports`（14 kept）、`pytest -m lint -p no:xdist tests/lint`（134 passed）、`pytest tests/unit/test_size_limits.py`（28 passed），全部 exit 0                                                                                                                                                                                                                | 通過                             |
| semgrep                          | CI [`semgrep`](https://github.com/label-suite/label-suite/actions/runs/50956784784/job/157309495246) 在 `8c3eaa12` **failure**，失敗的是「Scan the tests for self-mocks (T4, T6)」。`3bb60e37` 修正後，在 `c1bb5139` 以同一版映像重跑這條規則：exit 0，5 條規則、281 檔、0 findings。樣本測試 8／8；專案規則掃 `backend/`、`e2e/`：exit 0、0 findings（`frontend/` 沒有改，這次沒掃）                                                                              | 本機通過，以最終 head 的 CI 為準 |
| 契約零差異                       | 重新匯出 `openapi.json`、`pnpm --filter frontend api:generate` 之後 `git diff --exit-code` 都是 0，和 `api-contract.md`「無 API 變更」一致；CI `api-contract` success                                                                                                                                                                                                                                                                                              | 通過                             |
| `docs/`、`scripts/`、`openspec/` | `pnpm check:er` 通過；在 `b13766d5` 重跑 `pnpm check:specs` 通過、`pnpm test:scripts` 1057 pass、0 fail、0 skipped、`node --test scripts/tests/ci-workflow.test.mjs` 158 pass、0 fail；`node --test e2e/static/e2e-static-checks.test.mjs` 48 pass；`openspec validate iaa-calculation-interface --strict` 有效。文件站沒有在本機建置（會污染共用快取），以 CI `docs-site` success 為準                                                                            | 通過                             |
| `tasks.md` 9.1                   | 未勾。分支比 `origin/main`（`01aed961`）少 19 個 commit；`git merge-tree` 顯示可以乾淨合併，`main` 那邊只動 `design/` 與 `docs/`，沒有新的 migration。9.1 由主 session 併入 `main` 後完成，結果同樣記在 PR 的 Test Plan                                                                                                                                                                                                                                            | **合併前要完成**                 |

### 人工驗收步驟（留作紀錄）

本單沒有網址可開，也沒有畫面，所以用腳本加資料庫狀態確認。以下步驟在 `c1bb5139` 上做過一次（暫存檔路徑與容器名稱不同；第 5 步標記員那一項由實測 J 涵蓋）。

1. **啟動**（在 `backend/` 執行；不設 `DATABASE_URL`，走 SQLite）：
   - `docker run --rm -d --name iaa-redis -p 127.0.0.1:16767:6379 redis:7`
   - `export SQLITE_PATH=/tmp/iaa-manual.db REDIS_URL=redis://127.0.0.1:16767 PYTHONPATH=.`
   - `uv run alembic upgrade head`，最後一行是 `cb38db9c3dd0 -> 45b142204bb3, add trial IAA result table`
   - 把下面的腳本存成 `/tmp/iaa_round.py`
   - 後端與前端不必啟動。要重做第 5 步的角色檢查時才需要：`CORS_ALLOWED_ORIGINS=http://localhost:5173 uv run uvicorn app.main:create_app --factory --port 18767`，網址 `http://localhost:18767`
2. **用什麼身分登入**：不需要登入。腳本自己建立任務與專案負責人成員。
3. **要執行什麼**：另開一個終端機，帶同一組環境變數起 worker：`IAA_STAND_IN_ENABLED=true uv run celery -A app.worker worker -Q default,scoring --pool=solo`；再執行 `uv run python /tmp/iaa_round.py`。
4. **每一步預期看到什麼**：
   - 替身開：`request queued`，接著 `after request: done [('iaa:1', 'done', None)]`；結果的識別是 `stand-in/1`，兩筆都是 `'value': None`、`'stand_in'`，**沒有任何數字**；最後 `nothing to retry`
   - 停掉 worker，改以 `IAA_STAND_IN_ENABLED=false` 重起，再執行一次：`failed [('iaa:1', 'failed', 'calculator_unavailable')]`、`result: None`；重試後多一份 `iaa:2`，同樣失敗
   - worker 的紀錄只有工作識別、結果與代碼，沒有任務、成員或作答
5. **刻意要試的失敗路徑**：
   - `docker stop iaa-redis` 後再執行腳本：一秒內印出 `request queue_unavailable`，回合立即 `failed`、`queue_unavailable`，腳本沒有中斷
   - `DATABASE_URL=postgresql://u:secret-pw@db/x IAA_STAND_IN_ENABLED=true uv run celery -A app.worker worker`：拒絕啟動，訊息點名 `IAA_STAND_IN_ENABLED`，沒有印出 `secret-pw`。`celery … beat`、`python -m app.scripts.run_daily_jobs`、API（另帶 `CORS_ALLOWED_ORIGINS` 與 32 字元的 `AUTH_SECRET`）也一樣
   - 逾時收尾：worker 沒起、Redis 有起時執行腳本，留下等待中的工作；以 `sqlite3 /tmp/iaa-manual.db "update submission set created_at = datetime('now','-2 hours') where status = 'pending'"` 改早建立時間；清掉佇列（`docker exec iaa-redis redis-cli del scoring`），起 worker，執行 `uv run python -m app.scripts.run_daily_jobs --job fail_overdue_iaa_jobs`，worker 印出 `iaaOverdue failed=1 complete=true`
   - 以標記員登入後讀 `/api/v1/tasks`、`/api/v1/dashboard-entry-access`：回應裡沒有任何名稱含 `iaa` 的欄位
6. **收尾**：按 `Ctrl+C` 停掉 worker，`docker stop iaa-redis`，刪掉 `/tmp/iaa-manual.db` 與 `/tmp/iaa_round.py`。

```python
import asyncio, sys, time
from sqlalchemy.ext.asyncio import async_sessionmaker
from app.core.celery_app import settings_of
from app.core.db import create_engine
from app.modules.task.service import IaaScheduleService
from app.worker import celery_app
from tests.support.iaa import add_iaa_task, add_round, round_state

async def show(db, case, label):
    state = await round_state(db, case)
    print(label, state.status, [(j.key, j.status, j.failure_code) for j in state.jobs])
    print("  result:", state.result and (state.result.algorithm_version, state.result.outputs))

async def main():
    celery_app.loader.import_default_modules()
    engine = create_engine(settings_of(celery_app))
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        email = f"lead-{time.time_ns()}@example.com"
        task_id, member_id = await add_iaa_task(db, outputs=("single_label", "probe_output"), email=email)
        case = await add_round(db, task_id, member_id)
        service = IaaScheduleService(db, celery_app)
        ticket = await service.request(task_id, case.trial_round_id, member_id)
        for label in ("request", "retry"):
            await db.commit()
            started = time.monotonic()
            print(label, await service.dispatch(ticket), f"{time.monotonic() - started:.1f}s")
            await asyncio.sleep(3)
            await show(db, case, f"after {label}:")
            ticket = await service.retry(task_id, member_id)
            if ticket is None:
                print("nothing to retry")
                break
        else:
            await db.rollback()
    await engine.dispose()

asyncio.run(main())
```

### 缺陷

1. **Lite 層編排檔的替身預設值被改成 `true` 時，CI 不會失敗**（已結清）
   - 對應 Scenario：`ci-quality-gates`「IAA 替身的設定傳錯時 CI 失敗」，WHEN 的「讓它的預設值不是 `false`」
   - 預期：容器編排驗證在起任何服務之前失敗，輸出指出 Lite 層不符
   - 實際（第一輪，`c1bb5139`）：「Assert the structure of both orchestration files」exit 0，沒有任何錯誤。CI 先執行 `cp .env.example .env`，範例檔明寫 `IAA_STAND_IN_ENABLED=false`，展開時用的是這個值，編排檔的 `:-` 預設值從來沒有被用到。`scripts/tests/ci-workflow.test.mjs` 也只檢查斷言存在，改了編排檔它的結果不變
   - 影響：當時的 `docker-compose.yml` 是對的（`:-false`），現在不會出錯。日後有人改錯時 CI 不會發現；`.env` 沒有這一行的 Lite 部署會悄悄打開替身
   - 重現步驟：把 `docker-compose.yml:86`、`:142` 改成 `${IAA_STAND_IN_ENABLED:-true}`，`cp .env.example .env`，執行 `docker compose config --format json > lite.json`，再執行該步驟對 `lite.json` 的 `jq` 斷言 → exit 0
   - 修正：`e16f0b93` 在同一步驟以空值再展開一次 Lite 層（`lite-empty.json`），套用同一個斷言，並在 `ci-workflow.test.mjs` 固定這兩行
   - 負責角色：`backend-developer`（`tasks.md` 3.2）
   - 重驗（`b13766d5`）：把該步驟原樣取出，對改壞的檔案各執行一次。沒改的編排檔 exit 0；其餘 11 種都 exit 1
     - Lite 預設值改成 `:-true`，`backend` 與 `worker` 兩個都改、只改其中一個（共三種）：`lite: when the value is empty (the docker-compose.yml default)…`
     - Lite 的 `backend` 或 `worker` 不帶、`frontend` 帶它：`lite: exactly backend and worker must get IAA_STAND_IN_ENABLED, false by default`
     - Lite 的 `scheduler` 帶它：`lite: scheduler environment must be exactly…`
     - 正式層的 `backend`、`worker`、`scheduler` 帶它：三次都以 `prod:` 開頭指出正式層
     - `.env.example` 改成 `true`：`lite: exactly backend and worker…`
     - 測試本身守得住：在暫存副本拿掉新的展開那一行，或拿掉它的斷言，`ci-workflow.test.mjs` 都變成 157 pass、1 fail；還原後 158 pass

### 觀察

1. **macOS 上照文件起 worker 會失敗**
   - 文件部分**已修正**（`1fb32744`、`b13766d5`）：`local-development.mdx` §想走真佇列時 現在寫明 macOS 與 Windows 都要加 `--pool=solo`，並說明原因
   - 程式部分仍在，屬本單範圍外的既有問題：prefork 以 spawn 建立子行程時，Celery 以關鍵字參數重建 app，而 `LabelSuiteCelery.__init__()` 只收設定物件，所以出現 `unexpected keyword argument 'main'`，worker 隨即結束。本單沒有改這個建構式；Linux 容器裡的 prefork 正常（實測 I）
2. **worker 連到不同資料庫時沒有錯誤訊息**：兩個 worker 共用同一個 Redis、卻指向不同資料庫時，找不到工作的那一個會當成過期的嘗試結束，工作留在等待中，直到每日收尾。這符合規格，只在設定錯誤時發生；驗收時因為多起一個 worker 而遇到
3. **`scenario-ledger.json` 的 03-03-S331 仍指向 #768**：#768 已拆成 #1146、#1147 並關閉，這一列屬 #1146。同樣指向 #768 的共 18 筆。這是拆單留下的既有狀態，不是本單造成，本單也沒有改這個檔

### 待處理

無。
