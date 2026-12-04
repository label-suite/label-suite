# Spec Delta

## ADDED Requirements

### Requirement: 稽核紀錄表在兩種資料庫上可升可降

接在現有最新遷移之後的遷移 SHALL 建立 `audit_events` 與只新增保護，兩種資料庫上的欄位、約束名稱與索引相同；`actor_user_id` 參照 `users`，`task_id` 沒有外鍵。升級後修改與刪除 MUST 被拒絕（見 `audit-log`）。降回前一版時 MUST 只刪這張表與它的保護，遷移 MUST NOT 寫入任何資料。

來源：ADR-003 D7；ADR-008 D6；backend-agent-rules B5、B6、B7；testing-agent-rules T4；`docs/diagrams/architecture/data-table-dictionary.mdx` §三 `audit_events`；clarification 技術預設 T3、T6。

#### Scenario: 升到最新後有稽核紀錄表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `audit_events`，沒有任何列；恰好有一個外鍵 `fk_audit_events_actor_user_id_users` 參照 `users`，`task_id` 沒有外鍵

#### Scenario: 稽核紀錄表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上 `audit_events` 的主鍵、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，主鍵為 `pk_audit_events`，檢查約束為 `ck_audit_events_actor_matches_role`，索引含 `ix_audit_events_target_type`、`ix_audit_events_task_id`、`ix_audit_events_occurred_at`

#### Scenario: 主鍵自動遞增且摘要原樣讀回

- **WHEN** 升到最新後在兩種資料庫上各依序寫入兩列，第二列的摘要含巢狀物件與陣列
- **THEN** 第二列的 `id` 大於第一列，讀回的摘要與寫入時相等，`occurred_at` 讀回為帶時區的 UTC 時間

#### Scenario: 降回前一版時只刪稽核紀錄表

- **WHEN** 升到最新、寫入一個帳號與一列稽核紀錄後，降回前一版，再升到最新
- **THEN** 降回後兩種資料庫上都沒有 `audit_events` 與它的保護，`users` 與那個帳號仍在，其他已落地的表仍在
- **AND** 再升到最新後 `audit_events` 存在且沒有任何列，對新寫入列的修改與刪除仍被拒絕

## MODIFIED Requirements

### Requirement: 檢查不得因資料模型未載入而空洞通過

系統 SHALL 在判定說明覆蓋前先確認資料模型已完整載入，載入不完整時 MUST 失敗而不得通過。完整的判準有兩項：資料表集合涵蓋已落地的底線（13 張，列於下方 Scenario）；每個有資料模型檔的模組，以及共用核心的稽核紀錄資料模型，都至少登錄一個資料模型類別。

來源：ADR-003 D7、D13、testing-agent-rules T4、clarification 技術預設（model 匯入）；self-register、reset-password、audit-log-core `system-design.md` §資料模型異動。

#### Scenario: 資料表集合為空時失敗

- **WHEN** 載入後共用 metadata 內沒有任何資料表
- **THEN** 檢查失敗，訊息指出資料模型載入失敗、沒有檢查任何東西

#### Scenario: 資料表集合缺少已落地的表時失敗

- **WHEN** 載入後的資料表集合缺少底線 13 張表（`users`、`account_session`、`account_refresh_token`、`admin_role_permission`、`admin_role_permission_version`、`account_registration_request`、`account_password_token`、`account_password_reset_request`、`account_notification_preference`、`account_email_change_request`、`account_avatar_reclaim_candidate`、`account_avatar_orphan_scan_cursor`、`audit_events`）中的任何一張
- **THEN** 檢查失敗，訊息列出缺少的表名

#### Scenario: 有資料模型檔的模組沒有登錄任何資料模型時失敗

- **WHEN** 某個模組存在資料模型檔，但載入後共用 metadata 沒有任何屬於該模組的資料模型類別
- **THEN** 檢查失敗，訊息指出該模組名稱

#### Scenario: 稽核紀錄資料模型沒有載入時失敗

- **WHEN** 載入資料模型時只載入各模組的資料模型檔，沒有載入共用核心的稽核紀錄資料模型
- **THEN** 檢查失敗，訊息列出缺少的 `audit_events`

#### Scenario: 新增資料表不必修改檢查

- **WHEN** 某模組新增一張有完整說明的資料表
- **THEN** 檢查通過，不需要更動檢查的任何設定或清單
