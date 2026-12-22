# Spec Delta

## ADDED Requirements

### Requirement: 資料集五張表在兩種資料庫上可升可降

接在 `e2c94b7d10a6` 之後的一個遷移 SHALL 建立 `dataset`、`dataset_version`、`dataset_import_batch`、`dataset_item`、`dataset_item_private` 與定版後不可變的保護，替 `task` 加上可空的 `dataset_version_id`（一個版本至多一個任務），並替發布週期與執行項目補上外鍵。兩種資料庫的欄位、約束名稱與索引 SHALL 相同。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §四、§五、§六；#772 Q3。

#### Scenario: 升到最新後有五張資料集表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 各升到最新
- **THEN** 五張表都在、沒有任何列；兩邊的欄位、可空、約束名稱與索引集合相同，等於資料表字典所列；既有的任務 `dataset_version_id` 是空的，其他欄位不變

#### Scenario: 沒有資料集時可以還原與再升級

- **WHEN** 有沒綁資料集的任務，降回 `e2c94b7d10a6`，再升到最新
- **THEN** 兩種資料庫都成功；降回後五張表、綁定欄、兩個外鍵與保護都不在，任務與成員都還在

#### Scenario: 有資料集時停止降級

- **WHEN** 有一個已定版的資料集，嘗試降級
- **THEN** 遷移失敗並說明原因與有幾個資料集，資料與版本紀錄都沒有改變

#### Scenario: 資料集的表擋下不合法的值

- **WHEN** 在兩種資料庫上各直接寫入：第二個草稿版本、版本號 0、已定版而沒有摘要、草稿而有定版時間、來源順序 0、501 字的審查依據、切分是 `holdout`、沒有摘要隨機值的版本、沒有摘要隨機值的批次、兩個任務綁同一個版本
- **THEN** 兩種資料庫都拒絕這十次寫入

### Requirement: 升級時清掉替身產生的回合

升級時，Lite 層 SHALL 先確認每一輪都是替身產生的，再清掉它們與底下的回合、清單、指派、標記紀錄、計算結果與歷程，把任務改回草稿。有任何一輪認不出來，或正式層有任何一輪時，MUST 停止升級並說明，什麼都不改。

來源：#1146 `system-design.md` §資料集項目來源；#1199 決定第 8 題；system-design §資料模型異動。

#### Scenario: Lite 層清掉替身的回合

- **WHEN** Lite 層有兩個用替身發布過的任務（一個在試標中並有標記紀錄，一個在正式標記中）與一個草稿，升到最新
- **THEN** 三個任務都是草稿，沒有任何發布週期、回合、指派或標記紀錄；任務的設定、成員、指引與稽核紀錄都還在

#### Scenario: 有認不出來的回合時停止升級

- **WHEN** Lite 層同時有一輪替身、一輪不是替身的版本，升到最新
- **THEN** 遷移失敗，訊息說明有幾輪認不出來與怎麼處理；兩輪、任務狀態與遷移版本都沒有改變

#### Scenario: 正式層有回合時停止升級

- **WHEN** PostgreSQL 有任何一輪發布週期，升到最新
- **THEN** 遷移失敗並說明，資料與遷移版本都沒有改變

## MODIFIED Requirements

### Requirement: 任務指向目前的發布週期的欄位可升可降

新增的遷移 SHALL 為 `task` 加上可空的 `current_run_cycle_id`，指向 `task_run_cycle`，兩種資料庫的外鍵名稱相同；升級時 SHALL 為已有發布週期的任務填上沒關閉的那一輪，已完成的任務填最後一輪，其餘留空。遷移 MUST NOT 改動 `task` 的其他欄位、約束與資料；降回前一版 MUST 只拿掉這一欄，有資料也不得失敗。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §五。

#### Scenario: 既有的任務升級後指向自己的發布週期

- **WHEN** 在前一版寫入四個任務：沒有週期的草稿、有一輪未關閉的試標中任務、舊的一輪已關閉的草稿、已完成而且有兩輪的任務，再升到新增這一欄的那一版
- **THEN** 四個任務的 `current_run_cycle_id` 依序是空、那一輪、空、最後一輪；其他欄位的值都不變

#### Scenario: 有資料時也能還原與再升級

- **WHEN** 承上，降回前一版，再升到新增這一欄的那一版
- **THEN** 兩種資料庫都成功；降回後只少了這一欄，任務、成員、設定與週期都還在；再升級後四個值和第一次相同

#### Scenario: 指不到不存在的發布週期

- **WHEN** 在兩種資料庫上把某個任務的 `current_run_cycle_id` 寫成不存在的識別碼並提交
- **THEN** 兩者都在提交時拒絕；同一個交易裡先寫任務、後寫週期則成功

### Requirement: 標記作業資料的九張表在兩種資料庫上可升可降

接在任務成員遷移之後的遷移 SHALL 建立標記作業資料的九張表（發布與執行五張、指派名額、評分工作、標記紀錄、歷程事件），兩種資料庫上的欄位、約束名稱與索引相同，每個約束與索引都有明確名稱；三個 JSON 欄的 `None` MUST 存成 SQL `NULL`。一個名額至多一份沒有作廢的紀錄、一個任務至多一個未關閉的週期與字典列出的值域限制 MUST 由資料庫擋下。遷移 MUST NOT 修改既有表或寫入資料；降回前一版 MUST 只刪這九張表，有資料也不得失敗。

來源：ADR-003 D7、D10、D14；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §四、§六、§七；規格 03-03 §資料欄位、§移除與停用的後果；規格 04-02 §提交紀錄怎麼定址 第 1–8 條；clarification Q1–Q4、Q9。

#### Scenario: 升到最新後有九張標記作業表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `task_run_cycle`、`task_trial_round`、`task_sample_snapshot`、`task_run`、`task_run_item`、`task_annotation_assignment`、`submission`、`annotation_record`、`annotation_history_event`，九張表都沒有任何列
- **AND** `task_run_cycle.dataset_version_id` 與 `task_run_item.dataset_item_id` 都是不可空，外鍵依序指向 `dataset_version` 與 `dataset_item`，被引用時不能刪除
- **AND** 只從前一版升到建立九張表的那一版時，既有表的欄位與約束和升級前相同

#### Scenario: 九張表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上九張表的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，每個名稱彼此不重複、長度不超過 63 個字元，且恰好是下列名稱
- **AND** `task_run_cycle`：`pk_task_run_cycle`、`uq_task_run_cycle_task_id_id`、`uq_task_run_cycle_task_id_cycle_no`、`ix_task_run_cycle_task_id_open`、`fk_task_run_cycle_task_id_task`、`fk_task_run_cycle_config_version`、`fk_task_run_cycle_dataset_version_id_dataset_version`、`ck_task_run_cycle_cycle_no_positive`、`ck_task_run_cycle_closed_pair`、`ck_task_run_cycle_close_reason_allowed`
- **AND** `task_trial_round`：`pk_task_trial_round`、`uq_task_trial_round_task_id_id`、`uq_task_trial_round_cycle_id_round_no`、`fk_task_trial_round_task_run_cycle`、`fk_task_trial_round_guideline_version`、`fk_task_trial_round_created_by_user_id_users`、`ck_task_trial_round_round_no_positive`、`ck_task_trial_round_sampling_value_positive`、`ck_task_trial_round_prior_findings_required`、`ck_task_trial_round_guideline_change_required`、`ck_task_trial_round_iaa_status_allowed`
- **AND** `task_sample_snapshot`：`pk_task_sample_snapshot`、`fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle`、`fk_task_sample_snapshot_locked_by_user_id_users`、`ck_task_sample_snapshot_requested_sampling_value_positive`、`ck_task_sample_snapshot_min_annotators_minimum`
- **AND** `task_run`：`pk_task_run`、`uq_task_run_task_id_id`、`uq_task_run_id_cycle_id`、`uq_task_run_sample_snapshot_id`、`uq_task_run_trial_round_id_publication_key`、`ix_task_run_task_id_official_publication_key`、`ix_task_run_task_id_official`、`fk_task_run_task_run_cycle`、`fk_task_run_task_trial_round`、`fk_task_run_guideline_version`、`fk_task_run_sample_snapshot_id_task_sample_snapshot`、`fk_task_run_created_by_user_id_users`、`ck_task_run_run_type_allowed`、`ck_task_run_official_without_round`、`ck_task_run_item_count_positive`
- **AND** `task_run_item`：`pk_task_run_item`、`uq_task_run_item_cycle_id_dataset_item_id`、`uq_task_run_item_run_id_list_position`、`fk_task_run_item_task_run_id_task_run`、`fk_task_run_item_task_run_cycle`、`fk_task_run_item_dataset_item_id_dataset_item`、`ck_task_run_item_list_position_positive`
- **AND** `task_annotation_assignment`：`pk_task_annotation_assignment`、`uq_task_annotation_assignment_task_id_run_id_id`、`uq_task_annotation_assignment_run_id_item_id_slot_no`、`ix_task_annotation_assignment_task_id_assignee`、`fk_task_annotation_assignment_task_run`、`fk_task_annotation_assignment_task_run_item`、`fk_task_annotation_assignment_assignee`、`ck_task_annotation_assignment_slot_no_positive`
- **AND** `submission`：`pk_submission`、`uq_submission_task_id_id`、`uq_submission_task_run_id_idempotency_key`、`fk_submission_task_run`、`fk_submission_submitted_by_membership`、`ck_submission_status_allowed`、`ck_submission_failed_has_code`、`ck_submission_finished_has_time`
- **AND** `annotation_record`：`pk_annotation_record`、`ix_annotation_record_run_assignment_not_abandoned`、`ix_annotation_record_task_id_author_status`、`fk_annotation_record_assignment`、`fk_annotation_record_author_membership`、`ck_annotation_record_version_positive`、`ck_annotation_record_status_allowed`、`ck_annotation_record_submitted_has_time`、`ck_annotation_record_abandoned_has_time`
- **AND** `annotation_history_event`：`pk_annotation_history_event`、`uq_annotation_history_event_run_assignment_event_no`、`ix_annotation_history_event_occurred_at`、`fk_annotation_history_event_assignment`、`fk_annotation_history_event_actor_membership`、`fk_annotation_history_event_account_session`、`ck_annotation_history_event_event_no_positive`、`ck_annotation_history_event_action_allowed`、`ck_annotation_history_event_snapshot_for_answer_changes`、`ck_annotation_history_event_one_source_at_most`、`ck_annotation_history_event_lead_time_pair`、`ck_annotation_history_event_lead_time_nonnegative`

#### Scenario: 九張表在兩種資料庫都能升級也能還原

- **WHEN** 升到建立資料集五張表的前一版，寫入一個帳號、一個任務與它的設定、一列標記員成員資格，以及一個發布週期、一個試標回合、一份抽樣快照、一次執行、一個執行項目、一個指派名額、一份標記紀錄、一筆歷程事件與一次評分工作後，降回任務成員那一版，再升到最新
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

### Requirement: 試標 IAA 結果表在兩種資料庫上可升可降

接在 `cb38db9c3dd0` 之後的遷移 SHALL 建立 `task_trial_iaa_result`，兩種資料庫上的欄位、約束名稱與索引相同，每個約束都有明確名稱。一個試標回合至多一份結果、結果格式版本至少為 1、逐輸出結果不得為空 MUST 由資料庫擋下；逐輸出結果的 `None` MUST 存成 SQL `NULL` 而被拒絕。遷移 MUST NOT 修改既有表或寫入資料；降回前一版 MUST 只刪這張表，有資料也不得失敗。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7、B9；testing-agent-rules T4；資料表字典 §六「一次試標回合的完整計算結果」；iaa-calculation-interface clarification 待決 5 的結論。

#### Scenario: 升到最新後有試標 IAA 結果表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `task_trial_iaa_result`、沒有任何列，恰好六欄：`trial_round_id`、`result_schema_version`、`algorithm_version`、`input_digest`、`result_payload`、`computed_at`，六欄都不可空
- **AND** 既有表的欄位與約束和升級前相同

#### Scenario: 試標 IAA 結果表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上 `task_trial_iaa_result` 的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，恰好是 `pk_task_trial_iaa_result`、`fk_task_trial_iaa_result_trial_round_id_task_trial_round`、`ck_task_trial_iaa_result_result_schema_version_positive`

#### Scenario: 有結果時也能還原與再升級

- **WHEN** 升到建立這張表的那一版，寫入一個算完的試標回合與它的結果，降回 `cb38db9c3dd0`，再升到建立這張表的那一版
- **THEN** 降回在兩種資料庫上都成功，只有 `task_trial_iaa_result` 不在，試標回合仍在而且仍是算完
- **AND** 再升級後 `task_trial_iaa_result` 存在且沒有任何列

#### Scenario: 結果表擋下不合法的值

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入：同一個回合的第二份結果、結果格式版本為 0、逐輸出結果明確寫入 `None`、指向不存在的試標回合
- **THEN** 兩種資料庫都拒絕這四次寫入

#### Scenario: 刪除試標回合時一併刪除結果

- **WHEN** 直接刪除一個有結果、沒有執行的試標回合
- **THEN** 回合與它的結果都不在，其他回合的結果仍在
