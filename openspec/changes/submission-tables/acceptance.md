## 驗收：submission-tables

結論：通過

驗收對象：分支 `feat/submission-tables` 的 `9d3ae691`（PR #1125，issue #772）。驗收日期 2026-12-18。

判定依據是本 change 的 `specs/task-members/spec.md`（MODIFIED，12 條 Scenario）與 `specs/database-migration/spec.md`（ADDED，6 條 Scenario），以及從 #766 接手的規格 03-03-S179、S180、S181。請求與回應細節對照 `api-contract.md`。

證據有四種：

- 自動化測試：後端整合測試兩種資料庫都跑，以及 e2e。
- 真實 HTTP 探針：對驗收時啟動的後端，用 seed 帳號以 Email 加密碼登入，走真實認證與 CSRF。
- 直接讀資料庫：核對名額的受派者與紀錄的狀態、作者、時間。
- 瀏覽器實測：確認既有的確認視窗顯示真實數字。

### Scenario 結果

探針指 `probe772.py`。它對 `http://localhost:8872` 發出 104 個真實請求，搭配直接讀 SQLite。指令見「人工驗收步驟」，輸出逐行為 `PASS`／`FAIL`，本次 0 行 `FAIL`、0 行 `LEAK`。

**task-members（MODIFIED）**

| Scenario                                         | 對應的規格書驗收標準                               | 證據                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 結果 |
| :----------------------------------------------- | :------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 停用標記員保留已提交、退回未提交                 | 03-03-S179（資料面；畫面兩句 → #770）              | 整合測試 `test_annotator_work_release.py::test_disabling_an_annotator_keeps_the_submitted_and_releases_the_rest`，標 `[03-03-S179]`，兩種資料庫都過。<br>探針：停用 A 回 `200`、`status: disabled`。名額 1 仍歸 A，紀錄仍是 `submitted`，`submitted_at` 不變。名額 2、3 的受派者是 `NULL`。名額 2 的草稿是 `abandoned`，作者仍是 A，內容不變，`abandoned_at` 落在請求前後時間之間（23:29:17.957，區間 .949–.976）。成員管理裡 A 那一列是 `disabled`。之後的試算 `openAnnotations: 0`。<br>e2e `task-members.spec.ts` 的 `[03-03-S179][03-03-S181]` 驗畫面：那一列變成停用。 | 通過 |
| 移除標記員的作業後果與停用相同                   | 03-03 §移除與停用的後果                            | 整合測試 `test_removing_an_annotator_has_the_same_work_outcome_as_disabling`。<br>探針：移除 B 回 `204`、本文為空。B 已提交的名額 7 仍歸 B。名額 4 退回未指派，草稿轉 `abandoned`、作者仍是 B。之後讀 B 的試算回 `404`，再移除一次也回 `404`。                                                                                                                                                                                                                                                                                                                              | 通過 |
| 接手的人看不到前任的草稿                         | 03-03-S180                                         | 整合測試 `test_annotation_current_record.py::test_a_successor_never_sees_the_predecessors_draft`，標 `[03-03-S180]`。<br>探針：A 停用後，把名額 2 直接改派給 B。`current_record` 以 B 讀得 `None`，以 A 讀也得 `None`。B 寫入第一份草稿成功，是作者為 B 的新紀錄。A 那份 `abandoned` 紀錄的作者與內容都不變。再以 B 讀，只回 B 那份，內容沒有 A 的作答字串。                                                                                                                                                                                                                | 通過 |
| 標記員讀目前作答只回他本人受派的那一份           | Hard Rule 6；clarification Q8                      | 整合測試 `test_an_annotator_reads_only_the_answer_of_a_slot_assigned_to_them`、`test_an_abandoned_record_is_returned_to_nobody`、`test_a_record_of_another_slot_or_run_is_not_returned`。<br>探針：A 讀 B 的名額 4 得 `None`，B 讀名額 4 得到自己的草稿。                                                                                                                                                                                                                                                                                                                   | 通過 |
| 重新啟用不會自動取回作業                         | 03-03-S181                                         | 整合測試 `test_enabling_again_takes_no_work_back`，標 `[03-03-S181]`，斷言沒有呼叫任何後續處理。<br>探針：重新啟用 A 回 `200`、`status: active`。名額 2、3 仍未指派，名額 2 的草稿仍是 `abandoned`，名額 1 仍歸 A 且是已提交。試算 `openAnnotations: 0`。<br>e2e 驗畫面：啟用立即生效。                                                                                                                                                                                                                                                                                     | 通過 |
| 已關閉週期的作業不受停用影響                     | 03-03 §移除與停用的後果                            | 整合測試 `test_the_work_of_a_closed_cycle_is_not_touched_by_disabling`、`test_task_member_impact.py::test_the_slots_of_a_closed_cycle_are_not_counted`。<br>探針：已關閉週期的名額 5 計數前不算入（A 為 2，不是 3）。停用後名額 5 仍歸 A，草稿仍是 `saved`。                                                                                                                                                                                                                                                                                                                | 通過 |
| 停用審核員那一列不動他的標記作業                 | 03-03 §移除與停用的後果 第 7 條                    | 整合測試 `test_disabling_the_reviewer_row_leaves_the_same_persons_annotation_work`。<br>探針：以 `createTaskMembership` 把 annob 加成審核員（`201`），再停用他的審核員那一列，回 `200 disabled`。他標記員那一列的名額 4 仍歸 B，草稿仍是 `saved`，`openAnnotations` 仍是 `1`。                                                                                                                                                                                                                                                                                              | 通過 |
| 停用與同一個名額的提交同時發生時已提交的名額保留 | design D6                                          | `test_annotator_work_release_race.py::test_a_submission_committed_while_disabling_waits_keeps_its_slot`。只在 PostgreSQL 回合執行；PostgreSQL 全套 0 skipped，所以這次有實際執行並通過。                                                                                                                                                                                                                                                                                                                                                                                    | 通過 |
| 後續處理失敗時停用不生效                         | design D4                                          | `test_a_failing_later_handler_undoes_the_released_work`：回 `500 INTERNAL_ERROR`，那一列仍是啟用，`revision` 不變，名額、草稿與 `abandoned_at` 都回到原值。兩種資料庫都過。                                                                                                                                                                                                                                                                                                                                                                                                 | 通過 |
| 被拒的停用與移除不動任何作業                     | 03-03 §成員管理 授權                               | 整合測試 `test_refused_disabling_and_removing_change_no_work`。<br>探針逐一驗了下列請求，之後名額 2、3 仍歸 A，草稿仍是 `saved`、`abandoned_at` 為空：<br>• 未登入停用：`401 AUTH_REQUIRED`<br>• 已登出的 cookie 停用：`401`<br>• 審核員停用：`403 PERMISSION_DENIED`<br>• 標記員停用別人：`403`<br>• 非成員停用：`404`<br>• 專案負責人停用別的任務的成員資格 ID：`404`<br>• 審核員移除：`403`<br>• 未登入移除：`401`<br>• 多帶欄位：`422 VALIDATION_FAILED`<br>• 缺 CSRF：`403 CSRF_FAILED`                                                                                | 通過 |
| 確認視窗的未送出作業數讀真實資料                 | 03-03-S174 的數字來源；ac §getTaskMembershipImpact | 整合測試 `test_the_open_annotations_of_the_dialog_read_the_recorded_work`、`test_every_number_comes_from_the_one_workload_source`。<br>探針讀試算的結果：A `2`／`0`，B `1`／`0`，審核員 R `0`／`0`，專案負責人 `0`／`0`（`openAnnotations`／`pendingReviews`）。欄位集合恰好是 `openAnnotations`、`pendingReviews`、`annotatorShortfall`、`reviewerShortfall`。<br>瀏覽器：確認視窗內文出現「3 筆還沒送出的作業會改為未指派，草稿一併作廢。」，與 API 的 `openAnnotations: 3` 相同；停用與移除兩種視窗都有。                                                                | 通過 |
| 審核負荷的已指派是推導值                         | 03-03-S174（真實數字移交 #780）                    | `test_task_member_overview.py::test_the_review_load_stays_zero_beside_recorded_annotation_work`。<br>探針：有標記作業時，兩位審核員那一列的 `reviewLoad` 都是 `{assigned: 0, pending: 0, completed: 0}`；`reviewAssignments.unassignedReviews`、`disputesPending`、`exceptionsPending` 都是 0。                                                                                                                                                                                                                                                                             | 通過 |

**database-migration（ADDED）**

| Scenario                               | 對應的規格書驗收標準  | 證據                                                                                                                                                | 結果 |
| :------------------------------------- | :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 升到最新後有九張標記作業表且沒有資料   | 無規格 ID（基礎建設） | `test_annotation_work_schema.py::test_head_has_the_nine_empty_tables_and_leaves_the_others_unchanged`，兩種資料庫都過                               | 通過 |
| 九張表的約束名稱在兩種資料庫相同       | 無規格 ID             | `test_the_nine_tables_carry_the_same_constraint_names_on_both_tiers`；單元測試 `test_annotation_work_models.py`                                     | 通過 |
| 九張表在兩種資料庫都能升級也能還原     | 無規格 ID             | `test_annotation_work_migration.py::test_stepping_down_with_rows_drops_only_the_nine_tables_and_up_restores_them`。<br>另外手動做了升降來回，見 DoD | 通過 |
| 一個指派名額至多一份沒有作廢的標記紀錄 | 無規格 ID             | `test_a_slot_holds_at_most_one_record_that_is_not_abandoned`                                                                                        | 通過 |
| 一個任務至多一個未關閉的發布週期       | 無規格 ID             | `test_a_task_has_at_most_one_open_cycle`                                                                                                            | 通過 |
| 九張表擋下不合法的值                   | 無規格 ID             | `test_annotation_work_checks.py::test_the_nine_tables_reject_invalid_values`、`test_a_none_json_value_is_stored_as_sql_null`                        | 通過 |

**spec 沒描述、實作出現的額外行為**：已停用的標記員再停用一次，回 `200 OK`。這是 #766 既有的冪等行為，本 change 沒有改。交接處理器第二次執行時找不到未提交的名額，所以不會再寫入。

### 規格頁驗收標準覆蓋

本張本身不對應任何規格頁的 `## 驗收標準` 新列（issue 本文與 tasks.md 開頭都寫明這是共用基礎建設）。下表只列從其他規格頁接手的 Scenario。

| 原規格頁                                                             | 驗收標準（ID 與 Scenario 名稱）             | 去處            | 本次驗到哪裡、證據與移交來源                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :------------------------------------------------------------------- | :------------------------------------------ | :-------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 03-03 任務詳情（`docs/specs/03-task-management/03-task-detail.mdx`） | 03-03-S179 停用標記員保留已提交、退回未提交 | 部分驗證 → #770 | **移交來源**：#766 的 `partial`（`openspec/changes/archive/2026-12-17-task-members-settings/acceptance.md`）。#766 已驗停用與呼叫交接點。<br>**本次已驗的資料面**：已提交的名額保留受派者與紀錄，未提交的退回未指派，草稿作廢且保留作者，A 不在成員管理的啟用中標記員裡。<br>**證據**：整合測試 `[03-03-S179]`（兩種資料庫）、真實 HTTP 探針、e2e `[03-03-S179]`。<br>**仍待驗，移交 #770**：Then 的兩句畫面，「已提交的保留並繼續計入統計」與「他不再出現在可指派對象裡」。統計與改派畫面屬於 #770，目前還沒有（clarification Q10 驗收後修訂，`257b1842`）。<br>**ledger**：依修訂改為 `owner: "integration"` 加 `status: "partial"`、`issue: 770`，由 backend-developer 另行提交。 |
| 03-03 任務詳情                                                       | 03-03-S180 接手的人看不到前任的草稿         | 已驗證          | **移交來源**：#766 的 `moved`，整條由本單驗。<br>**證據**：整合測試 `[03-03-S180]`（兩種資料庫），以及探針直接呼叫 `current_record`。<br>**ledger**：`moved` 項目已刪除。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 03-03 任務詳情                                                       | 03-03-S181 重新啟用不會自動取回作業         | 已驗證          | **移交來源**：#766 的 `partial`。#766 已驗重新啟用回 `200`。<br>**本次驗的資料面**：退回的名額不取回，作廢的草稿仍作廢，沒有呼叫任何後續處理。<br>**證據**：整合測試 `[03-03-S181]`（兩種資料庫）、探針、e2e `[03-03-S181]`。<br>**ledger**：已改成 `owner: "integration"`。                                                                                                                                                                                                                                                                                                                                                                                                         |

**ledger 核對**：`scenario-ledger.json` 沒有任何項目的 `issue` 是 772。S180 的 `moved` 已刪除，S181 已結清為 `owner: "integration"`；S179 依 clarification Q10 驗收後修訂改為 `owner: "integration"` 加 `partial → #770`（ledger 由 backend-developer 另行提交，本報告不含那個檔）。三個 ID 各只有一筆。#770 於 2026-12-18 以 `gh issue view` 確認是 OPEN，且是涵蓋統計與改派畫面的既有 issue（`[Feature] 03-03（五）: 標記進度、爭議收尾、標記結果與匯出`）。`node scripts/check-scenario-coverage.mjs --page 03-03` 的 unmatched 範圍不含這三個 ID；`pnpm check:scenarios` 的輸出在驗收當下也沒有這三個 ID 的任何發現（當時 S179 仍是 owner 項目）。

**clarification 交給後續 issue 的待決**：除了 S179 的畫面兩句（上表的「部分驗證 → #770」），其餘幾項不是驗收列，只是記錄去處。四張 issue 於 2026-12-18 以 `gh issue view` 確認都是 OPEN。

| 接手 issue | 內容                                                                                                                                                                                 | 來源              |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------- |
| #768       | #737（資料集組）要不要排到 #768 之前，在 #768 移到 Ready 前處理                                                                                                                      | Q3                |
| #780       | 審核單位指派給哪位審核員，要存下還是推導（Q5）。審核員那一側的失效交接（待審退回未指派池）、審核負荷與三個池子的真實數字（Q6）。ledger 既有的 S174、S184、S186 `partial → #780` 不變 | Q5、Q6            |
| #770       | 03-03-S179 的兩句畫面：已提交的作業「繼續計入統計」，以及停用者「不再出現在可指派對象裡」。本單已驗資料面；`ops` 在 #770 本文補「從 #772 移交的驗收」                                | Q10（驗收後修訂） |
| #770       | 已作廢的前任草稿由誰、在哪裡做有限的追溯讀取                                                                                                                                         | Q8                |
| #781       | 同上，操作紀錄那一側                                                                                                                                                                 | Q8                |

### Decision Table

S 指探針，I 指整合測試，E 指 e2e，U 指瀏覽器實測。全部已自動化或以腳本重現。

**試算 `getTaskMembershipImpact`**

| 系統角色   | 任務成員身分    | 資料狀態／輸入                                                     | 預期                                  | 驗證 | 結果 |
| :--------- | :-------------- | :----------------------------------------------------------------- | :------------------------------------ | :--- | :--- |
| 一般使用者 | 專案負責人      | 標記員 A：未關閉週期 1 已提交、1 草稿、1 無紀錄；已關閉週期 1 草稿 | `200`，`openAnnotations: 2`           | S、I | 通過 |
| 一般使用者 | 專案負責人      | 審核員、專案負責人那一列                                           | `200`，`0`／`0`                       | S、I | 通過 |
| 一般使用者 | 專案負責人      | A 已停用或重新啟用之後                                             | `openAnnotations: 0`                  | S、I | 通過 |
| 一般使用者 | 專案負責人      | membershipId 屬於別的任務、不存在、不是 UUID、已移除               | `404 NOT_FOUND`                       | S    | 通過 |
| 一般使用者 | 審核員          | 任一列                                                             | `403 PERMISSION_DENIED`，`data: null` | S    | 通過 |
| 一般使用者 | 標記員          | 自己那一列或別人那一列                                             | `403`                                 | S    | 通過 |
| 一般使用者 | 非成員          | —                                                                  | `404`                                 | S    | 通過 |
| —          | 未登入          | —                                                                  | `401 AUTH_REQUIRED`                   | S    | 通過 |
| —          | 已登出的 cookie | —                                                                  | `401`                                 | S    | 通過 |

**停用與啟用 `updateTaskMembershipStatus`**

| 系統角色   | 任務成員身分    | 資料狀態／輸入                     | 預期                                        | 驗證                 | 結果 |
| :--------- | :-------------- | :--------------------------------- | :------------------------------------------ | :------------------- | :--- |
| 一般使用者 | 專案負責人      | 標記員那一列，`disabled`           | `200`；已提交的保留，未提交的退回，草稿作廢 | S、I、E              | 通過 |
| 一般使用者 | 專案負責人      | 同一人的審核員那一列，`disabled`   | `200`；標記作業不動                         | S、I                 | 通過 |
| 一般使用者 | 專案負責人      | 已停用的標記員，`active`           | `200`；不取回作業                           | S、I、E              | 通過 |
| 一般使用者 | 專案負責人      | 已停用的標記員，再送 `disabled`    | `200`（冪等）                               | S                    | 通過 |
| 一般使用者 | 專案負責人      | 已關閉週期的名額                   | 不動                                        | S、I                 | 通過 |
| 一般使用者 | 專案負責人      | 名額正在別的交易提交（PostgreSQL） | 等鎖；已提交的保留                          | I（只在 PostgreSQL） | 通過 |
| 一般使用者 | 專案負責人      | 後一個處理器丟例外                 | `500`；整筆還原                             | I                    | 通過 |
| 一般使用者 | 專案負責人      | body 多一個欄位                    | `422 VALIDATION_FAILED`                     | S                    | 通過 |
| 一般使用者 | 專案負責人      | 沒帶 `X-CSRF-Token`                | `403 CSRF_FAILED`                           | S                    | 通過 |
| 一般使用者 | 專案負責人      | 別的任務的成員資格 ID              | `404`                                       | S、I                 | 通過 |
| 一般使用者 | 審核員          | 停用標記員                         | `403`；作業不動                             | S、I                 | 通過 |
| 一般使用者 | 標記員          | 停用別的標記員                     | `403`                                       | S                    | 通過 |
| 一般使用者 | 非成員          | —                                  | `404`                                       | S                    | 通過 |
| —          | 未登入          | —                                  | `401`                                       | S、I                 | 通過 |
| —          | 已登出的 cookie | —                                  | `401`                                       | S                    | 通過 |

**移除 `deleteTaskMembership`**

| 系統角色   | 任務成員身分 | 資料狀態／輸入 | 預期                  | 驗證 | 結果 |
| :--------- | :----------- | :------------- | :-------------------- | :--- | :--- |
| 一般使用者 | 專案負責人   | 標記員那一列   | `204`；後果與停用相同 | S、I | 通過 |
| 一般使用者 | 專案負責人   | 已移除的那一列 | `404`                 | S    | 通過 |
| 一般使用者 | 審核員       | —              | `403`；作業不動       | S、I | 通過 |
| —          | 未登入       | —              | `401`                 | S    | 通過 |

**讀目前作答 `current_record`（服務層函式，沒有端點）**

| 系統角色 | 任務成員身分         | 資料狀態／輸入   | 預期            | 驗證 | 結果 |
| :------- | :------------------- | :--------------- | :-------------- | :--- | :--- |
| —        | 標記員（目前受派者） | 自己的草稿       | 回自己那份      | S、I | 通過 |
| —        | 標記員（非受派者）   | 別人的名額       | `None`          | S、I | 通過 |
| —        | 接手者與前任         | 前任的草稿已作廢 | 兩人都得 `None` | S、I | 通過 |

**任務設定（Hard Rule 5）**

| 系統角色   | 任務成員身分 | 資料狀態／輸入                                                       | 預期               | 驗證 | 結果 |
| :--------- | :----------- | :------------------------------------------------------------------- | :----------------- | :--- | :--- |
| 一般使用者 | 專案負責人   | 第二個任務，`input_type: pair`，`outputs: [free_text, single_label]` | 計數與交接行為相同 | S    | 通過 |

**確認視窗**

| 系統角色   | 任務成員身分 | 資料狀態／輸入      | 預期                                        | 驗證 | 結果 |
| :--------- | :----------- | :------------------ | :------------------------------------------ | :--- | :--- |
| 一般使用者 | 專案負責人   | 標記員有 3 筆未送出 | 停用與移除視窗都顯示「3 筆還沒送出的作業…」 | U    | 通過 |

### 畫面對照

本次無 UI 變更。`ui-design.md` 寫明不新增頁面、元件、文案或狀態；分支相對 `main` 的 `frontend/`、`design/` 差異為 0 個檔案。

既有確認視窗只換了數字來源。改用真實數字後內文正確，證據見 Scenario「確認視窗的未送出作業數讀真實資料」那一列。瀏覽器實測的截圖為 `ui772-disable.png`、`ui772-remove.png`，放在工作階段 scratchpad，不提交。

### 待維護者確認

無。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 結果 |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 第二個任務的設定改成 `input_type: pair`、`outputs: [free_text, single_label]`，第一個任務是 `single`、`[single_label]`。同一條路徑在兩個任務都走得通：試算 `openAnnotations: 1`；停用 `200`；已提交的保留，草稿作廢並退回。另一個任務的停用也不影響第一個任務的名額。程式裡沒有依任務類型分的欄位或分支：作答存在 `answer_payload` JSON，交接只看角色與週期                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 通過 |
| 6 測試集答案不外露 | 寫入六個獨特的作答字串（`ANS-A-SUBMITTED-q1` 等）後，探針對 104 個回應的本文與標頭逐一搜尋，0 次命中。<br>以標記員 annoa（啟用中）打了 17 個端點：`listTasks`、`getTask`、`getTaskRoleSummary`、`getTaskListAccess`、`getTaskSettingsDetail`、`getTaskSettingsOptions`、`getTaskMemberOverview`、`getTaskMemberSearch`、`getTaskReviewRoster`、`getTaskMembershipImpact`、`getCurrentProfile`、`getCurrentSession`、`getDashboardEntryAccess`、`getTaskCreationOptions`、`getTaskOutputTypeCatalog`、`updateTaskMembershipStatus`、`deleteTaskMembership`。結果是 200 或 403，錯誤回應的 `data: null`。<br>以已移除的標記員 annob 打同一組，任務範圍的端點全部 `404`。審核員與專案負責人也打了同一組。<br>本 change 沒有新增任何讀作答的端點。`current_record` 只回目前受派者本人、沒有作廢的紀錄，接手者與前任都讀不到作廢的草稿（S180） | 通過 |

### DoD

| 項目                 | 指令                                                                                                                                                                        | 結果                                                                                                                                    |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| 後端測試，SQLite     | `cd backend && uv run pytest -m 'not redis and not lint' -n 4`                                                                                                              | 通過：5710 passed、20 skipped（只在 PostgreSQL 執行的測試）、EXIT 0                                                                     |
| 後端測試，PostgreSQL | 用一次性容器 `postgres:16`，放在 `127.0.0.1:55472`。`TEST_DATABASE_URL=postgresql+asyncpg://acc:acc@127.0.0.1:55472/acc uv run pytest -m 'not redis and not lint' -n 4 -rs` | 通過：5726 passed、0 skipped（含並發測試）、EXIT 0                                                                                      |
| lint 標記測試        | `uv run pytest -m lint -p no:xdist tests/lint`                                                                                                                              | 通過：134 passed                                                                                                                        |
| 遷移來回，SQLite     | 空檔案依序執行 `alembic upgrade head`、`downgrade 5fc62f3609c4`、`upgrade head`、`downgrade base`、`upgrade head`                                                           | 通過：最後停在 `4ae0a68be1b3 (head)`                                                                                                    |
| 遷移來回，PostgreSQL | 同容器另建資料庫 `acc_mig`，以 `DATABASE_URL` 執行同一組步驟                                                                                                                | 通過：降到 `5fc62f3609c4` 後九張表數為 0，再升到最新為 9，最後停在 `4ae0a68be1b3 (head)`                                                |
| 有資料時的升降       | `test_annotation_work_migration.py`（兩種資料庫）                                                                                                                           | 通過                                                                                                                                    |
| ruff                 | `uv run ruff check .` 與 `uv run ruff format --check .`                                                                                                                     | 通過：All checks passed、713 files already formatted                                                                                    |
| mypy                 | `uv run mypy --strict app tests/support`                                                                                                                                    | 通過：275 個原始檔沒有問題                                                                                                              |
| import-linter        | `uv run lint-imports`                                                                                                                                                       | 通過：14 kept、0 broken                                                                                                                 |
| 後端契約漂移         | `uv run python -m app.scripts.export_openapi`，再對 `openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 跑 `git diff --exit-code` 與 `git status --porcelain`   | 通過：零差異。分支相對 `main` 也沒有改這兩個檔                                                                                          |
| 前端型別漂移         | `pnpm --filter frontend api:generate`，再對 `frontend/src/api/generated` 跑同樣的檢查                                                                                       | 通過：零差異                                                                                                                            |
| 與 api-contract 一致 | 三個端點的路徑、operationId 與回應欄位都和契約相同，探針已核對欄位集合                                                                                                      | 通過                                                                                                                                    |
| 前端測試             | `pnpm --filter frontend test` 與 `typecheck`                                                                                                                                | 通過：378 個檔、5245 個測試；typecheck 沒有錯誤                                                                                         |
| e2e                  | `E2E_BASE_URL=http://localhost:5873 E2E_API_URL=http://localhost:8873 pnpm --filter e2e exec playwright test task-management/task-members.spec.ts --project chromium`       | 通過：31 passed（含 setup），1.4 分鐘                                                                                                   |
| 規格檢查             | `pnpm check:specs`                                                                                                                                                          | 通過：docs OK                                                                                                                           |
| ER 與字典            | `pnpm check:er`                                                                                                                                                             | 通過：字典、圖、已落地的 revision 與規格條目一致                                                                                        |
| Scenario 覆蓋        | `node scripts/check-scenario-coverage.mjs --page 03-03`                                                                                                                     | 通過：只報告、不擋。S179–S181 沒有任何發現；unmatched 的範圍是 S29–S47、S74–S76、S189–S239、S243–S323、S327–S330，都不在本單範圍        |
| 後端與前端能啟動     | 後端 `uvicorn` 在 8872 啟動，health 回 `ok`；前端 Vite dev 在 5872 啟動；e2e 另外自行啟動了一組                                                                             | 通過                                                                                                                                    |
| 文件站建置           | `pnpm exec notecraftapp build docs --rebuild`                                                                                                                               | 驗收未重跑：依指示不在 worktree 建置，以免污染共用快取。tasks 1.4、2.5 由實作者回報通過；`check:specs` 與 `check:er` 已在本次重跑並通過 |
| 受影響文件           | 字典、ER、`backend-modules.mdx` 都已由實作者同步                                                                                                                            | 通過：`check:er` 一致                                                                                                                   |

### 人工驗收步驟（留作紀錄）

1. **啟動**。以下都在 worktree 根目錄執行。不設 `DATABASE_URL`，走 SQLite；`<DB>` 是任一個暫存檔路徑。
   - 建庫：`cd backend && SQLITE_PATH=<DB> uv run alembic upgrade head`
   - 建帳號：五個帳號用同一個自訂密碼，指令如下。

     ```sh
     for w in leader reviewer annoa annob outsider; do
       printf '%s\n' '<密碼>' | SQLITE_PATH=<DB> PYTHONPATH=. uv run python ../e2e/shared/account_db.py add --email $w@example.com --name $w
     done
     ```

   - 建任務：
     - `SQLITE_PATH=<DB> PYTHONPATH=. uv run python ../e2e/shared/task_db.py add --creator leader@example.com --name "Acc772 task" --member leader@example.com:project_leader --member reviewer@example.com:reviewer --member annoa@example.com:annotator --member annob@example.com:annotator`
     - 第二個任務用同一個指令，改成 `--creator outsider@example.com --name "Other task" --member outsider@example.com:project_leader --member annoa@example.com:annotator`
     - `task_db.py` 寫入的設定沒有 `categories`，設定分頁與確認視窗會因此失敗，見「觀察」第 1 條。要開確認視窗之前，先補上：`sqlite3 <DB> "update task_config_version set config_payload='{\"categories\": [\"classification\"], \"input_type\": \"single\", \"outputs\": [\"single_label\"]}' where task_id='<第一個任務 id 去掉連字號>';"`
   - 後端：`SQLITE_PATH=<DB> CORS_ALLOWED_ORIGINS=http://localhost:5872 CELERY_TASK_ALWAYS_EAGER=true REDIS_URL=redis://127.0.0.1:1 PUBLIC_BASE_URL=http://localhost:5872 uv run uvicorn app.main:create_app --factory --port 8872`。網址是 `http://localhost:8872`，`/api/v1/health` 應回 `ok`。
   - 前端：`VITE_API_BASE_URL=http://localhost:8872 pnpm --filter frontend dev --port 5872 --strictPort`。網址是 `http://localhost:5872`。
   - 寫入作業資料：發布（#768）與提交（#779）都還沒有入口，所以用 `backend/tests/support/annotation_work.py` 的 `add_run`、`add_slot`、`add_record` 直接寫。驗收時用的兩支腳本可以照抄：
     - `probe772.py`：建立已關閉與未關閉兩個週期，給 A 三個名額（1 已提交、2 草稿、3 空），給 B 一個草稿與一個已提交。執行方式是 `SQLITE_PATH=<DB> PYTHONPATH=. uv run python probe772.py http://localhost:8872 <任務 id> <第二個任務 id>`，它會逐行印出 `PASS`／`FAIL`。
     - `seed772.py`：再給 annoa 三個未提交的名額。
2. **用什麼身分登入**：
   - `leader@example.com`：專案負責人
   - `reviewer@example.com`：審核員
   - `annoa@example.com`、`annob@example.com`：標記員
   - `outsider@example.com`：不是第一個任務的成員，是第二個任務的專案負責人

   密碼是第 1 步自己設的那一個。

3. **要點開哪幾個畫面**：以 `leader` 登入，從任務列表點「Acc772 task」，再點分頁列的「成員管理」。網址是 `/task-management/task-detail?task_id=<任務 id>&tab=member-management`。
4. **每一步預期看到什麼**：
   - annoa 那一列按「停用」，會跳出置中的確認視窗，標題「停用annoa（標記員）？」。內文依序是：
     - 「已送出的標記會保留並計入統計。」
     - 「3 筆還沒送出的作業會改為未指派，草稿一併作廢。」數字要和 `GET /api/v1/tasks/<id>/task-membership-impacts/<成員資格 id>` 回的 `openAnnotations` 一樣。
     - 「重新啟用後不會自動取回。」

     人數不足時，下面多一行黃色警示。

   - 按「移除」看到的視窗同樣有「3 筆還沒送出的作業…」，最後一句換成「其他任務角色不受影響。」
   - 某位標記員沒有未送出作業時，那一句整句不出現，不會出現「0 筆」。
   - 確認停用後，那一列的狀態變成「停用」，按鈕變成綠色「啟用」。這時讀資料庫：`select assignee_membership_id from task_annotation_assignment`，他未提交的名額是 `NULL`，已提交的仍是他；`select status, author_membership_id, abandoned_at from annotation_record`，草稿變成 `abandoned`，作者不變，有作廢時間。
   - 再按「啟用」，那一列立刻變回「啟用」，不跳視窗。資料庫裡退回的名額仍是 `NULL`，作廢的草稿仍是 `abandoned`，試算的 `openAnnotations` 是 `0`。
5. **刻意要試的失敗路徑**：
   - 以 `reviewer` 登入，在開發者工具執行 `fetch('http://localhost:8872/api/v1/tasks/<id>/task-membership-impacts/<annoa 的成員資格 id>',{credentials:'include'})`，應回 `403 PERMISSION_DENIED`、`data: null`。
   - 以 `outsider` 做同一件事，應回 `404 NOT_FOUND`。
   - 以 `annoa` 登入，開成員管理的網址，會被帶回去。任何回應裡都不應出現別人的作答字串，可以在開發者工具的 Network 分頁搜尋。
   - 登出後拿舊的 cookie 呼叫停用，應回 `401 AUTH_REQUIRED`。
6. **收尾**：
   - 用 `Ctrl+C` 關掉後端與前端，刪掉 `<DB>`。
   - 若起了 PostgreSQL 容器，用 `docker rm -f <容器名>` 刪掉。
   - 本次驗收的 8872、5872、5873、8873、4319、55472 都已關閉，容器 `acc772-pg` 已刪除，worktree 沒有留下任何未追蹤檔案。

### 缺陷

無。

### 觀察

1. **範圍外的既有問題：`e2e/shared/task_db.py` 寫入的任務設定缺 `categories`。**
   - 現象：設定內容只有 `{"input_type", "outputs"}`。用它建立的任務去讀 `GET /tasks/{id}/task-settings-detail`，會在 `task_settings_rules.py:130` 丟出 `KeyError: 'categories'`，回 `500`。成員管理的停用或移除視窗也會因此顯示「沒辦法確認這個操作的影響，請稍後再試。」
   - 範圍：這是本次以前就有的測試輔助行為，本 change 沒有動到 `task_db.py` 與 `settings.py`；真實的 `createTask` 會寫入 `categories`。不是本 change 的缺陷。
   - 影響：本 change 的 e2e 31 條都通過，所以不擋。
   - 建議：之後若有人以 `task_db.py add` 加上確認視窗寫新的 journey，要先補這個欄位。
2. **03-03-S179 的畫面兩句已移交 #770。** 驗收時指出 Then 的「已提交的保留並繼續計入統計」與「他不再出現在可指派對象裡」只驗得到資料面；clarification Q10 已據此修訂（`257b1842`），覆蓋表記為「部分驗證 → #770」。
3. **`memberships.py` 用到已棄用的 `Result.tuples()`。**
   - 位置：`backend/app/modules/task/repository/memberships.py` 第 136、248 行，兩種資料庫的測試都會印出 `SADeprecationWarning`。
   - 範圍：這是既有程式，不在本 change 的路徑上。本 change 自己的 `open_annotation_counts` 已在 `fdca53f0` 改掉這個用法。

### 待處理

無。
