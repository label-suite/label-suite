## ADDED Requirements

### Requirement: 標記作業資料的九張表在兩種資料庫上可升可降

接在任務成員遷移之後的遷移 SHALL 建立標記作業資料的九張表（發布與執行五張、指派名額、評分工作、標記紀錄、歷程事件），兩種資料庫上的欄位、約束名稱與索引相同。一個名額至多一份沒有作廢的紀錄、一個任務至多一個未關閉的週期與字典列出的值域限制 MUST 由資料庫擋下。遷移 MUST NOT 修改既有表或寫入資料；降回前一版 MUST 只刪這九張表，有資料也不得失敗。

來源：ADR-003 D7、D10、D14；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §六、§七；規格 03-03 §資料欄位、§移除與停用的後果；規格 04-02 §提交紀錄怎麼定址 第 1–8 條；clarification Q1–Q4、Q9。

#### Scenario: 升到最新後有九張標記作業表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `task_run_cycle`、`task_trial_round`、`task_sample_snapshot`、`task_run`、`task_run_item`、`task_annotation_assignment`、`submission`、`annotation_record`、`annotation_history_event`，九張表都沒有任何列，既有表的欄位與約束和升級前相同
- **AND** `task_run_cycle.dataset_version_id` 與 `task_run_item.dataset_item_id` 都是不可空、沒有外鍵；`task` 沒有 `current_run_cycle_id` 欄

#### Scenario: 九張表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上九張表的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，主鍵為 `pk_<表名>`（九張各一個），索引含 `ix_task_run_cycle_task_id_open`、`ix_task_annotation_assignment_task_id_assignee`、`ix_annotation_record_run_assignment_not_abandoned`、`ix_annotation_record_task_id_author_status`

#### Scenario: 九張表在兩種資料庫都能升級也能還原

- **WHEN** 升到最新，寫入一個帳號、一個任務與它的設定、一列標記員成員資格，以及一個發布週期、一個試標回合、一份抽樣快照、一次執行、一個執行項目、一個指派名額、一份標記紀錄、一筆歷程事件與一次評分工作後，降回任務成員那一版，再升到最新
- **THEN** 降回在兩種資料庫上都成功，九張表都不在，任務、設定、成員資格與帳號仍在，其他已落地的表仍在
- **AND** 再升到最新後九張表存在且沒有任何列

#### Scenario: 一個指派名額至多一份沒有作廢的標記紀錄

- **WHEN** 升到最新後，在兩種資料庫上為同一個指派名額依序寫入：一份草稿、第二份草稿、（把第一份改成已作廢後）一份新草稿、再把那份新草稿改成已作廢後另一份已提交的紀錄
- **THEN** 第二份草稿因唯一限制失敗；其餘寫入成功，那個名額最後有兩份已作廢與一份已提交的紀錄

#### Scenario: 一個任務至多一個未關閉的發布週期

- **WHEN** 升到最新後，在兩種資料庫上為同一個任務依序寫入：一個未關閉的週期、第二個未關閉的週期、（把第一個關閉後）第二個未關閉的週期
- **THEN** 第一次寫第二個週期因唯一限制失敗；關閉第一個之後寫入成功

#### Scenario: 九張表擋下不合法的值

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入：有關閉時間卻沒有關閉原因的週期、關閉原因是 `cancelled` 的週期、標記階段是 `pilot` 的執行、帶試標回合的正式標記執行、項目數為 0 的執行、名額序號為 0 的指派名額、狀態是 `deleted` 的標記紀錄、已提交卻沒有提交時間的標記紀錄、已作廢卻沒有作廢時間的標記紀錄、版本為 0 的標記紀錄、狀態是 `failed` 卻沒有失敗代碼的評分工作、動作是 `abandoned` 的歷程事件、同時有兩個來源欄的歷程事件、動作是 `submitted` 卻沒有結果快照的歷程事件
- **THEN** 兩種資料庫都拒絕這十四次寫入
