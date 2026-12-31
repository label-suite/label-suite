# Spec Delta

## ADDED Requirements

### Requirement: 大張的表較早重新統計而且可升可降

升版後，PostgreSQL 的名額、作答與審核單位三張表 SHALL 在改變超過 1%（加上資料庫固定的起算筆數）時重新統計，不等到 10%。升版與降版 MUST NOT 改變任何一列、索引或限制，也 MUST NOT 擋住讀寫。SQLite 沒有這個設定，升降版 SHALL 照樣成功、什麼都不改。

來源：issue #1483（從 #1479 移交）；backend-agent-rules B6、B7；ADR-004。

#### Scenario: 設定升得上去也降得回來

- **WHEN** 兩種資料庫都有資料時升版、降版、再升版
- **THEN** PostgreSQL 的三張表升版後有這個設定、降版後回到資料庫的預設，其他表沒有；每一列、索引與限制在每一步都和之前相同；SQLite 的結構完全沒有變

#### Scenario: 超過百分之一就重新統計

- **WHEN** PostgreSQL 的自動整理是開的，作答有 200,000 列、統計過；再寫入 3,000 列，超過完整的門檻（`autovacuum_analyze_threshold` 加上 1%，預設是 2,050），最多等三個 `autovacuum_naptime`
- **THEN** 期限內重新統計了那張表；同樣寫入 3,000 列、但沒有這個設定時（門檻 20,050）不會
