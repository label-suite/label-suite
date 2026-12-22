# Spec Delta

## ADDED Requirements

### Requirement: 排除紀錄表在兩種資料庫上可升可降

升級 SHALL 建立空的 `task_annotation_exclusion`，恰有 `id`、`assignment_id`、`excluded_by_user_id`、`excluded_at`、`reason` 五欄，每欄不得為空；既有的表與資料 MUST NOT 改變。降級 SHALL 只刪除這張表。兩種資料庫的欄位、約束名稱與結果 SHALL 相同。

來源：規格 03-03 §未指派的標記作業 第 5 到 14 條、§資料欄位；ADR-004；主規格「約束名稱在兩種資料庫一致」。

#### Scenario: 升到最新後有排除紀錄表且沒有資料

- **WHEN** 資料庫已有回合、指派與作答，升級到最新
- **THEN** 有 `task_annotation_exclusion`、0 列，其他表的列都和之前相同

#### Scenario: 排除紀錄表可以還原再升級

- **WHEN** 降回前一個版本再升級，SQLite 與 PostgreSQL 各一次
- **THEN** 降級後只少這張表，再升級後和第一次升級的結構相同

### Requirement: 一筆作業至多一筆排除紀錄

資料庫 SHALL 拒絕同一筆指派的第二筆排除紀錄、空字串的原因，以及指向不存在的指派或帳號的紀錄。有排除紀錄的指派 MUST NOT 被刪除。

來源：規格 03-03 §未指派的標記作業（排除不可撤回、原因必填）。

#### Scenario: 排除紀錄表擋下不合法的值

- **WHEN** 分別寫入同一筆指派的第二筆紀錄、`reason` 為空字串、指向不存在的指派、指向不存在的帳號，並刪除一筆有排除紀錄的指派
- **THEN** 五次都被資料庫拒絕，兩種資料庫相同
