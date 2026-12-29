# Spec Delta

## ADDED Requirements

### Requirement: 審核修訂的爭議項個數可升可降

新的遷移 SHALL 在 `annotation_review_submission_revision` 加上不可為空的整數欄 `dispute_count`，兩種資料庫相同；只能追加的保護 MUST 仍然有效。存著任何一份審核內容時，降到前一版 MUST 失敗並說明原因，什麼都不改；沒有時 SHALL 降得回去。

來源：規格 04-02 §爭議項是推導出來的 第 3 條、Q99；ADR-003 D7；backend-agent-rules B5、B6；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有個數

- **WHEN** 對 SQLite 與 PostgreSQL 各升到最新、降回前一版、再升
- **THEN** 升版後有那一欄，不可為空；修改、刪除一份內容仍被拒絕；降版後沒有那一欄，其他和前一版相同

#### Scenario: 有審核內容時拒絕降版

- **WHEN** 在兩種資料庫上，存著一份個數是 2 的審核內容，降版一次
- **THEN** 失敗並說明已經有審核；那一份的個數仍是 2，版本不變
