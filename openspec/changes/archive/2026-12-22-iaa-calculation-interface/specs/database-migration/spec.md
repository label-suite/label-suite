# Spec Delta

## ADDED Requirements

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

- **WHEN** 升到最新，寫入一個算完的試標回合與它的結果，降回 `cb38db9c3dd0`，再升到最新
- **THEN** 降回在兩種資料庫上都成功，只有 `task_trial_iaa_result` 不在，試標回合仍在而且仍是算完
- **AND** 再升到最新後 `task_trial_iaa_result` 存在且沒有任何列

#### Scenario: 結果表擋下不合法的值

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入：同一個回合的第二份結果、結果格式版本為 0、逐輸出結果明確寫入 `None`、指向不存在的試標回合
- **THEN** 兩種資料庫都拒絕這四次寫入

#### Scenario: 刪除試標回合時一併刪除結果

- **WHEN** 直接刪除一個有結果、沒有執行的試標回合
- **THEN** 回合與它的結果都不在，其他回合的結果仍在
