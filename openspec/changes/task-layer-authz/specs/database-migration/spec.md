# Spec Delta

## ADDED Requirements

### Requirement: 任務組的三張表在兩種資料庫上可升可降

接在現有最新遷移之後的任務組遷移 SHALL 建立 `task`（第一批九欄）、`task_config_version`、`task_membership`，兩種資料庫上的欄位、約束名稱與索引相同。任務狀態、名稱長度、封存兩欄成對、設定版本號、任務角色與成員狀態的限制，以及同一任務同一人同一角色只能有一列未移除的成員資格，MUST 由資料庫擋下；任務與它的當前設定版本 MUST 在同一個交易寫完才能提交。降回前一版時 MUST 只刪這三張表，表內有資料也不得失敗；遷移 MUST NOT 寫入任何資料。

來源：ADR-003 D7、D14；backend-agent-rules B6、B7；testing-agent-rules T4；`docs/diagrams/architecture/data-table-dictionary.mdx` §五；規格 03-02 §建立任務 第 1 條；規格 03-03 §成員管理、§移除與停用的後果；task-layer-authz clarification D1、D2、D10。

#### Scenario: 升到最新後有三張任務表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `task`、`task_config_version`、`task_membership`，三張表都沒有任何列；`task` 恰好九欄：`id`、`created_by_user_id`、`current_config_version_id`、`name`、`status`、`archived_at`、`archived_by_user_id`、`created_at`、`updated_at`

#### Scenario: 三張任務表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上三張表的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，主鍵為 `pk_task`、`pk_task_config_version`、`pk_task_membership`，含延後的複合外鍵 `fk_task_id_task_config_version`，以及索引 `ix_task_updated_at_id`、`ix_task_membership_user_status`、`ix_task_membership_task_user_role_not_removed`

#### Scenario: 三張表在兩種資料庫都能升級也能還原

- **WHEN** 升到最新，寫入一個帳號、一個任務與它的第一份設定、一筆成員資格後，降回前一版，再升到最新
- **THEN** 降回在兩種資料庫上都成功，三張表都不在，`users` 與那個帳號仍在，其他已落地的表仍在
- **AND** 再升到最新後三張表存在且沒有任何列

#### Scenario: 任務與第一份設定要在同一個交易寫完

- **WHEN** 升到最新後，在兩種資料庫上各以三個交易寫入：第一個只寫任務，它的當前設定版本指向一個沒有寫入的版本；第二個寫任務，以及一份屬於另一個既有任務的設定版本，並讓任務的當前設定版本指向它；第三個寫任務與它自己的第一份設定
- **THEN** 前兩個交易提交時失敗，三張表都沒有留下它們寫的列；第三個交易提交成功

#### Scenario: 已移除的成員資格不擋同一個角色再加入

- **WHEN** 升到最新後，在兩種資料庫上為任務 T、使用者 U、任務角色 `reviewer` 依序寫入一列成員狀態為 `removed` 的資格、一列為 `active` 的資格，再寫入一列為 `invited` 的資格
- **THEN** 前兩列寫入成功；第三列因唯一限制失敗

#### Scenario: 任務組三張表擋下不合法的值

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入：狀態不是五個任務狀態之一的任務、名稱 101 字元的任務、有封存時間卻沒有封存者的任務、版本號為 0 的設定、與既有設定同任務同版本號的設定、任務角色為 `owner` 的成員資格、成員狀態為 `left` 的成員資格
- **THEN** 兩種資料庫都拒絕這七次寫入

## MODIFIED Requirements

### Requirement: 檢查不得因資料模型未載入而空洞通過

系統 SHALL 在判定說明覆蓋前先確認資料模型已完整載入，載入不完整時 MUST 失敗而不得通過。完整的判準有兩項：資料表集合涵蓋已落地的底線（17 張，列於下方 Scenario）；每個有資料模型檔的模組，以及共用核心的稽核紀錄資料模型，都至少登錄一個資料模型類別。

來源：ADR-003 D7、D13、testing-agent-rules T4、clarification 技術預設（model 匯入）；self-register、reset-password、audit-log-core `system-design.md` §資料模型異動；task-layer-authz clarification D12。

#### Scenario: 資料表集合為空時失敗

- **WHEN** 載入後共用 metadata 內沒有任何資料表
- **THEN** 檢查失敗，訊息指出資料模型載入失敗、沒有檢查任何東西

#### Scenario: 資料表集合缺少已落地的表時失敗

- **WHEN** 載入後的資料表集合缺少底線 17 張表（`users`、`account_session`、`account_refresh_token`、`admin_role_permission`、`admin_role_permission_version`、`account_registration_request`、`account_password_token`、`account_password_reset_request`、`account_notification_preference`、`account_email_change_request`、`account_avatar_reclaim_candidate`、`account_avatar_orphan_scan_cursor`、`audit_events`、`user_deletion_request`、`task`、`task_config_version`、`task_membership`）中的任何一張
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
