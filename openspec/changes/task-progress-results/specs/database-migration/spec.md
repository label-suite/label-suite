# Spec Delta

## ADDED Requirements

### Requirement: 名額記下退回來源的兩欄可升可降

升級 SHALL 在 `task_annotation_assignment` 加上可空的 `released_from_membership_id` 與 `release_reason`，既有的列兩欄都是空值，其他內容不變。資料庫 SHALL 拒絕只有一欄有值、`disabled` 與 `removed` 以外的原因，以及不存在的成員資格。降級 SHALL 只拿掉這兩欄。兩種資料庫的欄位、約束名稱與結果相同。

來源：規格 03-03 §未指派的標記作業 第 2 條；#1258 決定 4；ADR-004；主規格「約束名稱在兩種資料庫一致」。

#### Scenario: 有資料時升級再降級

- **WHEN** 資料庫已有名額、標記紀錄與排除紀錄，升級、寫入一筆來源與原因、降回前一版、再升級，SQLite 與 PostgreSQL 各一次
- **THEN** 每一步其他表與欄的內容都不變；降級後只少兩欄；再升級後兩欄都是空值，結構和第一次升級相同

#### Scenario: 兩欄擋下不合法的值

- **WHEN** 分別只寫來源、只寫原因、寫原因 `left`、寫不存在的成員資格
- **THEN** 四次都被資料庫拒絕，兩種資料庫相同

### Requirement: 統計名額不必讀作答內容

升級 SHALL 在 `annotation_record` 建立只涵蓋沒有作廢的紀錄、依執行與名額排列、帶狀態與提交時間的索引 `ix_annotation_record_run_assignment_status_submitted`；降級 SHALL 只拿掉它，沒有資料遺失。

來源：clarification Q2；`system-design.md` §資料量；ADR-004。

#### Scenario: 索引在兩種資料庫上建立與拿掉

- **WHEN** 升級到最新，再降回前一版
- **THEN** 升級後兩種資料庫都有同名、同欄位順序、同條件的索引；降級後都沒有，作答紀錄一列不少
