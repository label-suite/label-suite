# Spec Delta

## ADDED Requirements

### Requirement: 說明確認紀錄表在兩種資料庫上可升可降

升級 SHALL 建立空的 `task_guideline_confirmation`，恰有 `id`、`user_id`、`guideline_version_id`、`confirmed_at` 四欄，每欄不得為空；一個帳號對一個指引版本至多一列。它指向帳號與指引版本，兩者的列還被指向時 MUST NOT 刪得掉。既有的表與資料 MUST NOT 改變。降級 SHALL 只刪除這張表。兩種資料庫的欄位、約束名稱與結果 SHALL 相同。

來源：規格 04-02 §上下文與身分「說明確認紀錄」、Q61；主規格「約束名稱在兩種資料庫一致」；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有說明確認紀錄表且沒有資料

- **WHEN** 資料庫已有任務、指引版本與回合，升級到最新
- **THEN** 有 `task_guideline_confirmation`、0 列，其他表的列都和之前相同

#### Scenario: 說明確認紀錄表可以還原再升級

- **WHEN** 有確認紀錄時降回前一個版本再升級，SQLite 與 PostgreSQL 各一次
- **THEN** 降級後只少這張表；再升級後結構和第一次相同，確認紀錄是空的

#### Scenario: 一個帳號一版只有一列

- **WHEN** 對同一個帳號與同一版寫入第二列；另一次直接刪除被指向的帳號或版本
- **THEN** 都被資料庫擋下
