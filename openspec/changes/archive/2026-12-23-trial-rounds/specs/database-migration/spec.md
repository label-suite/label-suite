# Spec Delta

## ADDED Requirements

### Requirement: 任務指向目前的發布週期的欄位可升可降

新增的遷移 SHALL 為 `task` 加上可空的 `current_run_cycle_id`，指向 `task_run_cycle`，兩種資料庫的外鍵名稱相同；升級時 SHALL 為已有發布週期的任務填上沒關閉的那一輪，已完成的任務填最後一輪，其餘留空。遷移 MUST NOT 改動 `task` 的其他欄位、約束與資料；降回前一版 MUST 只拿掉這一欄，有資料也不得失敗。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §五。

#### Scenario: 既有的任務升級後指向自己的發布週期

- **WHEN** 在前一版寫入四個任務：沒有週期的草稿、有一輪未關閉的試標中任務、舊的一輪已關閉的草稿、已完成而且有兩輪的任務，再升到最新
- **THEN** 四個任務的 `current_run_cycle_id` 依序是空、那一輪、空、最後一輪；其他欄位的值都不變

#### Scenario: 有資料時也能還原與再升級

- **WHEN** 承上，降回前一版，再升到最新
- **THEN** 兩種資料庫都成功；降回後只少了這一欄，任務、成員、設定與週期都還在；再升級後四個值和第一次相同

#### Scenario: 指不到不存在的發布週期

- **WHEN** 在兩種資料庫上把某個任務的 `current_run_cycle_id` 寫成不存在的識別碼並提交
- **THEN** 兩者都在提交時拒絕；同一個交易裡先寫任務、後寫週期則成功

## MODIFIED Requirements

### Requirement: 標記作業資料的九張表在兩種資料庫上可升可降

接在任務成員遷移之後的遷移 SHALL 建立標記作業資料的九張表（發布與執行五張、指派名額、評分工作、標記紀錄、歷程事件），兩種資料庫上的欄位、約束名稱與索引相同，每個約束與索引都有明確名稱；三個 JSON 欄的 `None` MUST 存成 SQL `NULL`。一個名額至多一份沒有作廢的紀錄、一個任務至多一個未關閉的週期與字典列出的值域限制 MUST 由資料庫擋下。遷移 MUST NOT 修改既有表或寫入資料；降回前一版 MUST 只刪這九張表，有資料也不得失敗。

來源：ADR-003 D7、D10、D14；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §六、§七；規格 03-03 §資料欄位、§移除與停用的後果；規格 04-02 §提交紀錄怎麼定址 第 1–8 條；clarification Q1–Q4、Q9。

#### Scenario: 升到最新後有九張標記作業表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `task_run_cycle`、`task_trial_round`、`task_sample_snapshot`、`task_run`、`task_run_item`、`task_annotation_assignment`、`submission`、`annotation_record`、`annotation_history_event`，九張表都沒有任何列
- **AND** `task_run_cycle.dataset_version_id` 與 `task_run_item.dataset_item_id` 都是不可空、沒有外鍵
- **AND** 只從前一版升到建立九張表的那一版時，既有表的欄位與約束和升級前相同

#### Scenario: 九張表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上九張表的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，每個名稱彼此不重複、長度不超過 63 個字元，且恰好是下列名稱
- **AND** `task_run_cycle`：`pk_task_run_cycle`、`uq_task_run_cycle_task_id_id`、`uq_task_run_cycle_task_id_cycle_no`、`ix_task_run_cycle_task_id_open`、`fk_task_run_cycle_task_id_task`、`fk_task_run_cycle_config_version`、`ck_task_run_cycle_cycle_no_positive`、`ck_task_run_cycle_closed_pair`、`ck_task_run_cycle_close_reason_allowed`
- **AND** `task_trial_round`：`pk_task_trial_round`、`uq_task_trial_round_task_id_id`、`uq_task_trial_round_cycle_id_round_no`、`fk_task_trial_round_task_run_cycle`、`fk_task_trial_round_guideline_version`、`fk_task_trial_round_created_by_user_id_users`、`ck_task_trial_round_round_no_positive`、`ck_task_trial_round_sampling_value_positive`、`ck_task_trial_round_prior_findings_required`、`ck_task_trial_round_guideline_change_required`、`ck_task_trial_round_iaa_status_allowed`
- **AND** `task_sample_snapshot`：`pk_task_sample_snapshot`、`fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle`、`fk_task_sample_snapshot_locked_by_user_id_users`、`ck_task_sample_snapshot_requested_sampling_value_positive`、`ck_task_sample_snapshot_min_annotators_minimum`
- **AND** `task_run`：`pk_task_run`、`uq_task_run_task_id_id`、`uq_task_run_id_cycle_id`、`uq_task_run_sample_snapshot_id`、`uq_task_run_trial_round_id_publication_key`、`ix_task_run_task_id_official_publication_key`、`ix_task_run_task_id_official`、`fk_task_run_task_run_cycle`、`fk_task_run_task_trial_round`、`fk_task_run_guideline_version`、`fk_task_run_sample_snapshot_id_task_sample_snapshot`、`fk_task_run_created_by_user_id_users`、`ck_task_run_run_type_allowed`、`ck_task_run_official_without_round`、`ck_task_run_item_count_positive`
- **AND** `task_run_item`：`pk_task_run_item`、`uq_task_run_item_cycle_id_dataset_item_id`、`uq_task_run_item_run_id_list_position`、`fk_task_run_item_task_run_id_task_run`、`fk_task_run_item_task_run_cycle`、`ck_task_run_item_list_position_positive`
- **AND** `task_annotation_assignment`：`pk_task_annotation_assignment`、`uq_task_annotation_assignment_task_id_run_id_id`、`uq_task_annotation_assignment_run_id_item_id_slot_no`、`ix_task_annotation_assignment_task_id_assignee`、`fk_task_annotation_assignment_task_run`、`fk_task_annotation_assignment_task_run_item`、`fk_task_annotation_assignment_assignee`、`ck_task_annotation_assignment_slot_no_positive`
- **AND** `submission`：`pk_submission`、`uq_submission_task_id_id`、`uq_submission_task_run_id_idempotency_key`、`fk_submission_task_run`、`fk_submission_submitted_by_membership`、`ck_submission_status_allowed`、`ck_submission_failed_has_code`、`ck_submission_finished_has_time`
- **AND** `annotation_record`：`pk_annotation_record`、`ix_annotation_record_run_assignment_not_abandoned`、`ix_annotation_record_task_id_author_status`、`fk_annotation_record_assignment`、`fk_annotation_record_author_membership`、`ck_annotation_record_version_positive`、`ck_annotation_record_status_allowed`、`ck_annotation_record_submitted_has_time`、`ck_annotation_record_abandoned_has_time`
- **AND** `annotation_history_event`：`pk_annotation_history_event`、`uq_annotation_history_event_run_assignment_event_no`、`ix_annotation_history_event_occurred_at`、`fk_annotation_history_event_assignment`、`fk_annotation_history_event_actor_membership`、`fk_annotation_history_event_account_session`、`ck_annotation_history_event_event_no_positive`、`ck_annotation_history_event_action_allowed`、`ck_annotation_history_event_snapshot_for_answer_changes`、`ck_annotation_history_event_one_source_at_most`、`ck_annotation_history_event_lead_time_pair`、`ck_annotation_history_event_lead_time_nonnegative`

#### Scenario: 九張表在兩種資料庫都能升級也能還原

- **WHEN** 升到最新，寫入一個帳號、一個任務與它的設定、一列標記員成員資格，以及一個發布週期、一個試標回合、一份抽樣快照、一次執行、一個執行項目、一個指派名額、一份標記紀錄、一筆歷程事件與一次評分工作後，降回任務成員那一版，再升到最新
- **THEN** 降回在兩種資料庫上都成功，九張表與 `task` 的 `current_run_cycle_id` 都不在，任務、設定、成員資格與帳號仍在，其他已落地的表仍在
- **AND** 再升到最新後九張表存在且沒有任何列

#### Scenario: 一個指派名額至多一份沒有作廢的標記紀錄

- **WHEN** 升到最新後，在兩種資料庫上為同一個指派名額依序寫入：一份草稿、第二份草稿、（把第一份改成已作廢後）一份新草稿、再把那份新草稿改成已作廢後另一份已提交的紀錄
- **THEN** 第二份草稿因唯一限制失敗；其餘寫入成功，那個名額最後有兩份已作廢與一份已提交的紀錄

#### Scenario: 一個任務至多一個未關閉的發布週期

- **WHEN** 升到最新後，在兩種資料庫上為同一個任務依序寫入：一個未關閉的週期、第二個未關閉的週期、（把第一個關閉後）第二個未關閉的週期
- **THEN** 第一次寫第二個週期因唯一限制失敗；關閉第一個之後寫入成功

#### Scenario: 九張表擋下不合法的值

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入：有關閉時間卻沒有關閉原因的週期、關閉原因是 `cancelled` 的週期、標記階段是 `pilot` 的執行、帶試標回合的正式標記執行、項目數為 0 的執行、名額序號為 0 的指派名額、狀態是 `deleted` 的標記紀錄、已提交卻沒有提交時間的標記紀錄、已作廢卻沒有作廢時間的標記紀錄、版本為 0 的標記紀錄、狀態是 `failed` 卻沒有失敗代碼的評分工作、動作是 `abandoned` 的歷程事件、同時有兩個來源欄的歷程事件、動作是 `submitted` 而結果快照明確寫入 `None` 的歷程事件、作答內容明確寫入 `None` 的標記紀錄、目標一致度覆寫明確寫入 `None` 的抽樣快照
- **THEN** 兩種資料庫都拒絕這十六次寫入；`None` 存成 SQL 的 `NULL`，不是 JSON 的 `null` 字面值
