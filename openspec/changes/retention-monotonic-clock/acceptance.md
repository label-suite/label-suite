## 驗收：retention-monotonic-clock

結論：通過

驗收對象：issue #944、PR #957、分支 `fix/retention-monotonic-clock`（驗收時 HEAD 為 `c59b32da`）。本次是只動後端的每日排程工作：沒有 API、沒有畫面、標記員碰不到任何受影響的資料，所以 API payload、Playwright、畫面對照都不適用（理由見各節）。

### Scenario 結果

`account-retention` 的 MODIFIED delta 共三個 Requirement、18 個 Scenario（新增 5 個，其餘 13 個為既有 Scenario，其中部分改寫成單調計時表述）。每個 Scenario 都對到整合或單元測試，SQLite 與 PostgreSQL 各跑一次，皆通過。測試路徑都在 `backend/tests/`。

| Scenario                                       | 對應的規格書驗收標準                        | 證據                                                                                                                                                                                                                                                                                             | 結果 |
| :--------------------------------------------- | :------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 重跑清除結果相同                               | 01-05 §登入狀態紀錄的保留與到期清理 第 6 條 | `integration/account/test_account_retention.py::test_running_again_the_same_day_changes_nothing`                                                                                                                                                                                                 | 通過 |
| 一次沒做完時已確認的批次保留                   | 同上                                        | `test_account_retention.py::test_a_run_out_of_time_keeps_its_committed_batches`（改用 `SteppingTimer`）                                                                                                                                                                                          | 通過 |
| 某一批失敗時之前的批次保留                     | 同上                                        | `test_account_retention.py::test_a_failing_batch_keeps_the_batches_before_it`                                                                                                                                                                                                                    | 通過 |
| 牆上時間往前跳不縮短預算（新增）               | 同上（T2）                                  | `test_account_retention.py::test_a_wall_clock_jump_forward_does_not_shorten_the_budget`                                                                                                                                                                                                          | 通過 |
| 牆上時間往回跳不延長預算（新增）               | 同上（T2）                                  | `test_account_retention.py::test_a_wall_clock_jump_back_does_not_extend_the_budget`                                                                                                                                                                                                              | 通過 |
| 截止日期仍以牆上時鐘決定（新增）               | 同上（T2）                                  | `test_account_retention.py::test_the_cutoff_still_follows_the_wall_clock`                                                                                                                                                                                                                        | 通過 |
| 存檔成功不在請求內刪除舊檔                     | 01-05（頭像回收，#916）                     | `integration/account/test_avatar_reclaim.py`、`test_profile_avatar.py` 既有測試，本次未改動行為                                                                                                                                                                                                  | 通過 |
| 時間預算用完保留未處理候選                     | 同上                                        | `test_avatar_reclaim.py::test_time_budget_keeps_remaining_candidates_and_next_run_continues`；`unit/account/test_avatar_reclaim_service.py::test_a_shared_deadline_earlier_than_the_time_budget_stops_the_run`、`test_without_a_deadline_the_time_budget_still_applies`                          | 通過 |
| 同一天重跑不重複傷害已完成結果                 | 同上                                        | `test_avatar_reclaim.py::test_candidate_at_twenty_four_hours_is_deleted_and_rerun_is_safe`、`test_fault_and_retry_keep_the_other_accounts_files`                                                                                                                                                 | 通過 |
| 牆上時間跳動不改變頭像回收的預算（新增）       | 同上（T2）                                  | `test_avatar_reclaim.py::test_a_wall_clock_jump_does_not_change_the_reclaim_budget[ahead]`、`[back]`；含「往前跳時尚未滿 24 小時的候選仍保留」的斷言                                                                                                                                             | 通過 |
| 先處理到期候選再以剩餘預算掃描                 | 01-05（孤兒掃描，#930）                     | `integration/account/test_avatar_orphan_sweep_resume.py::test_due_candidates_go_first_and_an_exhausted_budget_leaves_the_scan_untouched`；`unit/account/test_avatar_orphan_sweep_service.py::test_an_expired_deadline_stops_before_any_listing_or_cursor_write`                                  | 通過 |
| 時間預算用完時下次從最後已提交位置接續         | 同上                                        | `test_avatar_orphan_sweep_resume.py::test_a_spent_time_budget_resumes_after_the_last_committed_object`                                                                                                                                                                                           | 通過 |
| 單次處理數達上限時保留位置                     | 同上                                        | `test_avatar_orphan_sweep_resume.py::test_the_object_cap_keeps_the_position_for_the_next_run`                                                                                                                                                                                                    | 通過 |
| 大量未定稿目錄項不讓掃描原地重讀               | 同上                                        | `test_avatar_orphan_sweep_resume.py::test_many_unpublished_entries_never_make_the_scan_reread_in_place`                                                                                                                                                                                          | 通過 |
| 中途失敗後至多重做一個物件                     | 同上                                        | `test_avatar_orphan_sweep_resume.py::test_an_interrupted_object_leaves_no_half_result_and_is_redone_once`                                                                                                                                                                                        | 通過 |
| 一輪走完後本次停止，游標之前的新物件留到下一輪 | 同上                                        | `test_avatar_orphan_sweep_resume.py::test_a_finished_cycle_stops_and_earlier_new_objects_wait_for_the_next`                                                                                                                                                                                      | 通過 |
| 牆上時間跳動不改變孤兒掃描的預算（新增）       | 同上（T2）                                  | `test_avatar_orphan_sweep_resume.py::test_a_wall_clock_jump_does_not_change_the_sweep_budget[ahead]`、`[back]`；`test_avatar_orphan_sweep_retention.py::test_an_existing_candidate_keeps_its_later_deadline` 與 `test_avatar_orphan_sweep_concurrency.py` 核對首次確認時間與游標時間仍取牆上時鐘 | 通過 |

說明：delta 內 Scenario 與測試函式是我依名稱與內容人工對照，沒有自動比對；上表每列相關測試都已執行並通過。spec 沒描述但實作出現的額外行為：`reclaim_avatar_objects` 以同一個 `timer` 與同一個 `clock` 交給兩個 service，只算一次 deadline，此行為已被「先處理到期候選再以剩餘預算掃描」覆蓋。

### 規格頁驗收標準覆蓋

本次改的是時鐘來源，不改任何 `docs/specs/` 需求。受影響規格頁：01-05 §登入狀態紀錄的保留與到期清理（第 6 條「單次執行有時間上限、沒做完由下一次接著做」；§已確認決議 Q22）。規格頁沒有指定時鐘，故沒有規格頁條文新增或移除。

| 原規格頁                                    | 驗收標準（ID 與 Scenario 名稱）                                            | 去處   | 本次驗到哪裡、證據與移交來源             |
| :------------------------------------------ | :------------------------------------------------------------------------- | :----- | :--------------------------------------- |
| 01-05 §登入狀態紀錄的保留與到期清理 第 6 條 | 清除可重跑且分批進行（重跑相同、一次沒做完保留批次、某批失敗保留之前批次） | 已驗證 | 上表前三列，SQLite 與 PostgreSQL 皆通過  |
| 01-05 §已確認決議 Q22                       | 單次執行時間上限（含牆上時間跳動情境、截止日期仍用牆上時鐘）               | 已驗證 | 上表新增的三個帳號清除 Scenario          |
| 01-05（頭像回收，來源 #916）                | 頭像實體檔只由每日維護工作回收（4 個 Scenario）                            | 已驗證 | 本次只改預算時鐘，行為 Scenario 重跑通過 |
| 01-05（孤兒掃描，來源 #930）                | 每日頭像工作以剩餘預算續跑孤兒掃描（8 個 Scenario）                        | 已驗證 | 同上                                     |

與其他 issue 之間沒有移交：沒有「部分驗證 → #N」，`clarification.md` 的「移出本次的驗收標準」為「無」，我沒有新增或更動 `scenario-ledger.json` 的項目。

### Decision Table

本次無 API，不存在系統角色或任務成員身分維度；變因是「牆上時鐘」「單調計時」「資料狀態」。

| 牆上時鐘          | 單調計時                     | 動作                    | 資料狀態                      | 預期                                                         | 驗證方式           |
| :---------------- | :--------------------------- | :---------------------- | :---------------------------- | :----------------------------------------------------------- | :----------------- |
| 正常              | 達預算                       | 帳號清除                | 5 筆可清、批次 2              | 恰好處理 2 批，4 筆清除，標示未完成；下次接完                | 自動化（雙資料庫） |
| 往前跳 1 天       | 每批前進 2 分鐘，預算 4 分鐘 | 帳號清除                | 6 筆、批次 2                  | 仍處理 2 批後停止（不提早停）                                | 自動化（雙資料庫） |
| 往回跳 1 天       | 同上                         | 帳號清除                | 同上                          | 仍處理 2 批後停止（不延長）                                  | 自動化（雙資料庫） |
| 今天或 2 天前     | 任意                         | 帳號清除                | 結束於 13 個月又 1 天前       | 今天被清除，2 天前保留                                       | 自動化（雙資料庫） |
| 往前／往回跳 1 天 | 每批前進 2 分鐘              | 頭像回收                | 6 個候選、批次 2、預算 4 分鐘 | 兩種都處理 4 個、保留 2 個；往前跳時未滿 24 小時的候選不被刪 | 自動化（雙資料庫） |
| 往前／往回跳 1 天 | 每物件前進 2 分鐘            | 孤兒掃描                | 5 個物件、預算 4 分鐘         | 兩種都只處理前 2 個，游標停在第 2 個，未完成                 | 自動化（雙資料庫） |
| 任意              | 回收已用完共享 deadline      | 每日頭像工作            | 1 個到期候選、1 個孤兒        | 候選處理，掃描不讀游標也不列舉，`scanProcessed` 0            | 自動化（雙資料庫） |
| 任意              | 傳入 `datetime` 當 deadline  | 呼叫 `reclaim`／`sweep` | 無                            | `mypy --strict` 攔下                                         | 自動化（mypy）     |

### 畫面對照

本次無 UI 變更（`ui-design.md` 寫明無畫面、路由或文案變動，diff 無 `frontend/` 與 `design/` 檔案），不適用。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                | 結果                     |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------- |
| 5 任務設定驅動     | 不適用：帳號保留期清除與頭像工作不涉任務類型，也沒有 `input_type`／`outputs[]` 路徑；diff 只動 `account` 模組的時鐘注入，未引入任何依任務類型分支的程式 | 不適用（無任務邏輯）     |
| 6 測試集答案不外露 | 不適用：沒有 API 與回應、沒有標記員可達的端點或畫面；受影響資料是登入狀態紀錄與頭像物件，不含標準答案或測試集辨識資訊。diff 檢視未新增任何對外輸出      | 不適用（無標記員可達面） |

### DoD

指令在 `backend/` 於該 worktree 執行。

| 項目                                  | 指令與結果                                                                                                                                                                                                                                                 | 結果                      |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| ruff check                            | `uv run ruff check .` → `All checks passed!`                                                                                                                                                                                                               | 通過                      |
| ruff format                           | `uv run ruff format --check .` → `415 files already formatted`                                                                                                                                                                                             | 通過                      |
| mypy                                  | `uv run mypy --strict app` → `Success: no issues found in 129 source files`                                                                                                                                                                                | 通過                      |
| 帳號與頭像保留測試，SQLite            | 9 個檔案（`test_account_retention.py`、`_tasks`、`_temporary`、`test_avatar_reclaim.py`、`test_avatar_orphan_sweep_{concurrency,resume,retention}.py`、`unit/account/test_avatar_reclaim_service.py`、`test_avatar_orphan_sweep_service.py`）→ `98 passed` | 通過                      |
| 同上，PostgreSQL                      | `docker run --rm -d --name ls944-acc -e POSTGRES_PASSWORD=pw -e POSTGRES_USER=ls -e POSTGRES_DB=ls -p 55434:5432 postgres:16`；`TEST_DATABASE_URL=postgresql+asyncpg://ls:pw@127.0.0.1:55434/ls` → `98 passed`，0 skipped                                  | 通過                      |
| 後端全套，SQLite                      | `uv run pytest -m 'not redis' -q -rs` → `3560 passed, 18 skipped, 12 deselected`；18 個 skipped 全是「needs TEST_DATABASE_URL (PostgreSQL)」                                                                                                               | 通過                      |
| 後端全套，PostgreSQL                  | 同上加 `TEST_DATABASE_URL` → `3574 passed, 12 deselected`，0 skipped                                                                                                                                                                                       | 通過                      |
| Alembic upgrade → downgrade → upgrade | 本次不動資料表與 migration（diff 無 `alembic/` 檔案）；全套測試已含 migration 測試並在兩層通過，我未另跑手動 upgrade／downgrade                                                                                                                            | 通過（無 migration 變更） |
| openapi 無漂移                        | `uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json` → 無差異（輸出 `OPENAPI_NO_DRIFT`）                                                                                   | 通過                      |
| 前端與 e2e                            | 本次不涉及，未跑                                                                                                                                                                                                                                           | 不適用                    |
| 文件                                  | `backend-modules.mdx` 2026-12-07 決策紀錄與實作一致；本機不跑文件站建置，由 CI `docs-site` 把關（tasks 明載）                                                                                                                                              | 通過（CI 另驗）           |
| 收尾                                  | `docker stop ls944-acc`（`--rm` 已自動移除），`docker ps` 只剩既有的 `label-suite-prod-scheduler-1`，未碰 5432、6379                                                                                                                                       | 通過                      |

### 人工驗收步驟（留作紀錄）

本次無畫面，這一節是事後抽查用的後端重現步驟。

1. **啟動**：不需要啟動後端或前端服務（沒有網址與 port）。需要 PostgreSQL 時：`docker run --rm -d --name ls944-acc -e POSTGRES_PASSWORD=pw -e POSTGRES_USER=ls -e POSTGRES_DB=ls -p 55434:5432 postgres:16`，等約 8 秒。不要使用 5432 與 6379。
2. **用什麼身分登入**：不適用，沒有任何登入或角色。
3. **要執行的檢查**：`cd backend`，依序跑 `uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app`；SQLite 跑 `uv run pytest -m 'not redis' tests/integration/account/test_account_retention.py tests/integration/account/test_avatar_reclaim.py tests/integration/account/test_avatar_orphan_sweep_resume.py`；PostgreSQL 在同一指令前加 `TEST_DATABASE_URL=postgresql+asyncpg://ls:pw@127.0.0.1:55434/ls`。
4. **每一步預期看到什麼**：lint、format、mypy 皆無錯；測試全綠、PostgreSQL 為 0 skipped。看到名稱含 `wall_clock_jump` 的測試（帳號清除 2 個、頭像回收 2 個、孤兒掃描 2 個，後兩者各帶 `[ahead]`／`[back]`）與 `test_the_cutoff_still_follows_the_wall_clock` 通過。
5. **刻意要試的失敗路徑**：在 `backend/app/modules/account/service/retention.py` 暫時把預算判斷改回牆上時鐘（`clock()` 取代 `timer()`），預期 `test_a_wall_clock_jump_*` 失敗；改回後恢復。這是抽查方法，本次驗收未實際改動程式。另可查 `git grep -n "deadline" backend/app/modules/account/` 確認 `deadline` 型別皆為 `float`。
6. **收尾**：`docker stop ls944-acc`（`--rm` 會自動移除）。沒有資料需清理。

### 缺陷

無。

### 觀察

- 全套測試跑了約 10 分鐘（SQLite 570 秒、PostgreSQL 652 秒），與本次無關。

### 待處理

無。
