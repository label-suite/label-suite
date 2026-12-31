# database-migration Specification

## Purpose

確保資料庫結構遷移在 Lite 層（SQLite）與正式層（PostgreSQL）都能升級、降級、再升級，遷移與服務連到同一個資料庫，且約束名稱在兩種資料庫一致，作為之後每個模組建表的基礎。

## Requirements

### Requirement: 遷移在兩種資料庫上可升可降可再升

系統 SHALL 讓資料庫結構遷移在 SQLite 與 PostgreSQL 上都能完成「升到最新、降回起點、再升到最新」：遷移鏈從基準遷移開始，基準遷移 MUST NOT 建立任何業務資料表；升到最新後遷移版本紀錄恰好一筆、值為鏈上最新的版本；降回起點後 MUST 完全還原（只剩遷移版本紀錄為空，沒有任何業務資料表）。

來源：ADR-003 D7、backend-agent-rules B6、B7、testing-agent-rules T4、clarification Q8；login-auth-guard PL6。

#### Scenario: 資料庫遷移在兩種資料庫上可升可降

- **WHEN** 對一個空的 SQLite 測試資料庫與一個空的 PostgreSQL 測試資料庫，各依序執行升到最新、降回起點、再升到最新
- **THEN** 三個步驟在兩種資料庫上都成功
- **AND** 每次升到最新後，遷移版本紀錄恰好有一筆、值為鏈上最新的版本；降回起點後遷移版本紀錄為空，除了遷移版本紀錄表以外沒有其他資料表

#### Scenario: 基準遷移不建立業務資料表

- **WHEN** 對空的測試資料庫只升到基準遷移的版本
- **THEN** 資料庫中除了遷移版本紀錄表以外沒有其他資料表

### Requirement: 遷移與服務使用同一份資料庫設定

系統 SHALL 讓資料庫結構遷移依服務相同的設定決定連到哪個資料庫：沒設 `DATABASE_URL` 時遷移 `SQLITE_PATH` 指向的 SQLite 檔，設了時遷移該 PostgreSQL；遷移 MUST NOT 另外要求一組連線設定，也 MUST NOT 要求與資料庫無關的設定（例 `CORS_ALLOWED_ORIGINS`）。

來源：backend-agent-rules B10、ADR-003 D7。

#### Scenario: 遷移連到與服務相同的資料庫

- **WHEN** 只設定 `SQLITE_PATH=<暫存目錄>/m.db`、不設 `DATABASE_URL`，也不設 `CORS_ALLOWED_ORIGINS`，執行升到最新
- **THEN** `<暫存目錄>/m.db` 被建立，且含遷移版本紀錄表

### Requirement: 約束名稱在兩種資料庫一致

系統 SHALL 依固定規則為資料表的主鍵、唯一、檢查、外鍵與索引約束命名，讓同一份遷移在 SQLite 與 PostgreSQL 產生相同的約束名稱，之後的遷移才能在 SQLite 重建表時找到要修改的約束。主鍵 MUST 為 `pk_<表名>`、唯一約束 MUST 為 `uq_<表名>_<欄名>`、外鍵 MUST 為 `fk_<表名>_<欄名>_<被參照表名>`。

來源：backend-agent-rules B6、ADR-003 D7。

#### Scenario: 約束名稱依固定規則產生

- **WHEN** 一個名為 `sample` 的資料表有主鍵 `id`、在 `code` 欄位上有未指定名稱的唯一約束、`owner_id` 欄位參照 `owner` 表
- **THEN** 產生的約束名稱分別為 `pk_sample`、`uq_sample_code`、`fk_sample_owner_id_owner`，在 SQLite 與 PostgreSQL 上相同

### Requirement: 帳號組的三張表在兩種資料庫上可升可降

基準遷移之後的帳號組遷移 SHALL 建立 `users`、`account_session`、`account_refresh_token` 三張表，在 SQLite 與 PostgreSQL 上產生相同的欄位、約束名稱與索引；降回基準遷移時 MUST 依相反順序刪除這三張表。遷移 MUST NOT 寫入任何帳號資料。

來源：規格 01-05 §資料欄位；login-auth-guard 決定表 N1、sa-4；主規格 `user-management`「Seeder 管理員只能由初始化指令建立」；ADR-003 D7；backend-agent-rules B6、B7；testing-agent-rules T4；`docs/diagrams/architecture/data-table-dictionary.mdx` §二 帳號組。

#### Scenario: 升到最新後有三張帳號表且沒有帳號

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `users`、`account_session`、`account_refresh_token` 三張表，`users` 沒有任何列

#### Scenario: 兩種資料庫的約束名稱相同

- **WHEN** 升到最新後列出兩種資料庫上三張表的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同

#### Scenario: 至多一位 Seeder 管理員

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入兩筆 seeder 標記為真的帳號
- **THEN** 第二筆寫入在兩種資料庫上都因唯一限制失敗

#### Scenario: 降回基準遷移時刪除三張表

- **WHEN** 升到最新後降回基準遷移的版本
- **THEN** 兩種資料庫上都沒有 `users`、`account_session`、`account_refresh_token`

### Requirement: 系統管理組的兩張矩陣表在兩種資料庫上可升可降

帳號組之後的系統管理組遷移 SHALL 建立 `admin_role_permission` 與 `admin_role_permission_version` 兩張表，在 SQLite 與 PostgreSQL 上產生相同的欄位、約束名稱與索引，並寫入 62 列初始矩陣與一列矩陣版本；其後的資料修正會把審核員的資料集三格改成關並把矩陣版本由 1 加到 2，所以升到最新後的矩陣版本是 2；降回帳號組遷移時 MUST 依相反順序刪除這兩張表，帳號組的三張表與其中的資料不受影響。

來源：clarification Q2、P1；本 change clarification Q6、規格 06-02 Q43；ADR-003 D7、D14；ADR-004 D6；backend-agent-rules B6、B7；testing-agent-rules T4；`docs/diagrams/architecture/data-table-dictionary.mdx` §三 `admin` 組；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有兩張矩陣表與初始矩陣

- **WHEN** 對 SQLite 與 PostgreSQL 測試資料庫各先降回帳號組遷移、再升到最新（兩種資料庫都從帳號組遷移重建，不沿用先前測試留下的矩陣）
- **THEN** 兩者都有 `admin_role_permission` 與 `admin_role_permission_version`，前者恰好 62 列，後者恰好一列、`version` 為 2（審核員的資料集三格為關）

#### Scenario: 兩張矩陣表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上兩張矩陣表的主鍵、檢查約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，主鍵分別為 `pk_admin_role_permission` 與 `pk_admin_role_permission_version`

#### Scenario: 角色種類只能是系統或任務

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入一列角色種類為 `global` 的矩陣格
- **THEN** 兩種資料庫都拒絕這次寫入

#### Scenario: 降回帳號組遷移時只刪兩張矩陣表

- **WHEN** 升到最新、寫入一個帳號後，降回帳號組遷移的版本
- **THEN** 兩種資料庫上都沒有 `admin_role_permission` 與 `admin_role_permission_version`，`users` 仍在且那個帳號仍在

#### Scenario: 降回後再升級得到同一份初始矩陣

- **WHEN** 降回帳號組遷移後再升到最新
- **THEN** 矩陣再次恰好 62 列、逐格與初始值相同（審核員的資料集三格為關），矩陣版本恰好一列、值為 2

### Requirement: 每張資料表與每個欄位都有非空說明

系統 SHALL 要求共用資料模型內每一張資料表與每一個欄位都有非空的說明；純關聯表一律適用，MUST NOT 有豁免。說明為缺漏、或去除頭尾空白後為空，都視為缺漏。此檢查與資料庫無關，在 SQLite 與 PostgreSQL 兩輪測試都 MUST 執行。只檢查非空，不檢查說明是否為英文。

來源：`.claude/agents/dba.md` 資料模型準則、clarification Q2、Q3。

#### Scenario: 所有表與欄位都有說明時通過

- **WHEN** 載入所有模組的資料模型後，檢查共用 metadata 內每張表與每個欄位的說明
- **THEN** 沒有任何缺漏，檢查通過
- **AND** 在 SQLite 回合與 PostgreSQL 回合結果相同

#### Scenario: 缺少欄位說明時失敗並指名該欄位

- **WHEN** 某張表的某個欄位沒有說明，或說明只有空白
- **THEN** 檢查失敗
- **AND** 失敗訊息逐條列出缺漏的 `<table>.<column>` 與原因，同時缺漏多處時一次全部列出

#### Scenario: 缺少表說明時失敗並指名該表

- **WHEN** 某張表本身沒有說明，或說明只有空白
- **THEN** 檢查失敗，失敗訊息列出該 `<table>` 與原因

#### Scenario: 純關聯表同樣被要求

- **WHEN** 一張只含外鍵欄位的多對多中介表缺少表說明或欄位說明
- **THEN** 檢查失敗，與一般資料表相同，沒有任何豁免清單可讓它通過

#### Scenario: 英文以外的非空說明不被此檢查擋下

- **WHEN** 某個欄位的說明非空但不是英文
- **THEN** 此檢查不因語言而失敗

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

### Requirement: PostgreSQL 實際儲存的說明與資料模型完全一致

系統 SHALL 讓遷移升到最新後，PostgreSQL 內每張資料表與每個欄位實際儲存的說明都非空，且與資料模型的說明字串**完全相等**（不容許頭尾空白差異）。待檢查的表清單 MUST 只由資料模型推出，不得列舉資料庫內的表，因此遷移版本紀錄表與其他非資料模型的表不被檢查。此檢查只讀資料庫的系統目錄，不得改動資料或 schema。

來源：ADR-003 D7、backend-agent-rules B6、B7、testing-agent-rules T4、clarification Q1。

#### Scenario: 遷移後資料庫說明與資料模型一致時通過

- **WHEN** 對空的 PostgreSQL 測試資料庫升到最新後，讀取每張資料模型內的表與欄位的實際說明
- **THEN** 每個說明都非空，且與資料模型的說明字串完全相等，檢查通過

#### Scenario: 資料庫的說明缺漏時失敗

- **WHEN** 資料庫中某個欄位沒有說明，而資料模型有說明
- **THEN** 檢查失敗，訊息列出該 `<table>.<column>`，原因指出資料庫缺少該欄位說明

#### Scenario: 資料庫的說明與資料模型不同時失敗

- **WHEN** 資料庫中某張表或某個欄位的說明與資料模型的說明字串不相等，包含只差頭尾空白
- **THEN** 檢查失敗，訊息列出該表或 `<table>.<column>`，並同時顯示資料模型與資料庫兩邊的內容

#### Scenario: 表或欄位不在資料庫時失敗

- **WHEN** 資料模型內有某張表，或某個欄位，而遷移升到最新後資料庫沒有它
- **THEN** 檢查失敗，訊息列出該表或 `<table>.<column>`，原因指出資料庫沒有它

#### Scenario: 遷移版本紀錄表不被檢查

- **WHEN** 遷移升到最新後資料庫內有遷移版本紀錄表，它沒有說明且不在資料模型內
- **THEN** 此檢查不因它而失敗

### Requirement: 說明覆蓋的失敗訊息逐條指名並說明原因

系統 SHALL 在說明覆蓋的檢查（資料模型層與 PostgreSQL 層）失敗時，一次列出全部違規，每條一行，格式為 `<table>` 或 `<table>.<column>` 加上原因。違規為零時 MUST 通過。

來源：clarification 技術預設（失敗訊息格式）；issue #822 範圍 1。

#### Scenario: 失敗訊息一次列出全部違規

- **WHEN** 同時有兩個欄位缺少說明、一張表的資料庫說明與資料模型不同
- **THEN** 失敗訊息含三條違規，各占一行，各自以 `<table>.<column>` 或 `<table>` 開頭並附原因

#### Scenario: 檢查邏輯本身可被樣本證明會失敗

- **WHEN** 以一份獨立的樣本資料模型（不登錄進共用 metadata）故意拿掉一個欄位的說明，並對同一欄位構造與資料庫不同的說明
- **THEN** 兩種比對都回報該 `<table>.<column>`
- **AND** 此樣本檢查在 SQLite 回合也會執行，不需要 PostgreSQL

### Requirement: PostgreSQL 層在 SQLite 回合略過、在 PostgreSQL 回合必須執行

系統 SHALL 讓 PostgreSQL 層的說明檢查在未設定 `TEST_DATABASE_URL` 的回合（`backend-sqlite`）被略過且不連資料庫，並在設定了的回合（`backend-postgres`）實際執行。`backend-postgres` 回合 MUST NOT 有任何被略過的測試，被略過即讓該回合失敗。

來源：backend-agent-rules B7、testing-agent-rules T4、T9、ADR-003 D7、clarification 技術預設（`postgres` 標記）。

#### Scenario: SQLite 回合略過 PostgreSQL 層

- **WHEN** 未設定 `TEST_DATABASE_URL`，執行後端測試
- **THEN** PostgreSQL 層的說明檢查被略過，不建立資料庫連線，測試回合不因它失敗
- **AND** 資料模型層的說明檢查仍然執行並通過

#### Scenario: PostgreSQL 回合執行 PostgreSQL 層

- **WHEN** 已設定 `TEST_DATABASE_URL` 指向 PostgreSQL，執行後端測試
- **THEN** PostgreSQL 層的說明檢查實際執行並通過
- **AND** 該回合被略過的測試數為 0

#### Scenario: 既有的略過檢查涵蓋 PostgreSQL 層的新測試

- **WHEN** `backend-postgres` 回合有任何測試被略過，包含 PostgreSQL 層的說明檢查
- **THEN** 該回合既有的略過檢查失敗（本 change 依賴此既有保證，不新增機制）

### Requirement: 待驗證註冊請求表在兩種資料庫上可升可降

系統管理組之後的遷移 SHALL 建立 `account_registration_request`，在 SQLite 與 PostgreSQL 上產生相同的欄位、約束名稱與索引；這張表沒有外鍵，也不被任何表參照。表上 MUST 擋下重複的權杖雜湊、長度不在 1–100 字元的姓名，以及同一個 Email 同時有兩筆尚未使用也未作廢的請求。降回系統管理組遷移時 MUST 只刪這一張表，其他表與其中的資料不受影響；遷移 MUST NOT 寫入任何資料。

來源：規格 01-02 §註冊成功 第 4、5 條、§已確認決議 Q11；ADR-003 D7；backend-agent-rules B6、B7；testing-agent-rules T4；`docs/diagrams/architecture/data-table-dictionary.mdx` §`account_registration_request`；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有待驗證註冊請求表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `account_registration_request`，沒有任何列，也沒有任何外鍵

#### Scenario: 待驗證註冊請求表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上 `account_registration_request` 的主鍵、唯一、檢查約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，主鍵為 `pk_account_registration_request`

#### Scenario: 同一個 Email 只能有一筆可用的請求

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入兩筆同一個 Email、`used_at` 與 `invalidated_at` 都為空的請求
- **THEN** 第二筆寫入在兩種資料庫上都因唯一限制失敗
- **AND** 第一筆的 `invalidated_at` 有值時，第二筆寫入成功

#### Scenario: 權杖雜湊不得重複且姓名有長度限制

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入一筆與既有列權杖雜湊相同的請求，以及一筆姓名為 101 字元的請求
- **THEN** 兩種資料庫都拒絕這兩次寫入

#### Scenario: 降回系統管理組遷移時只刪待驗證註冊請求表

- **WHEN** 升到最新、寫入一個帳號與一筆待驗證的註冊請求後，降回系統管理組遷移的版本，再升到最新
- **THEN** 降回後兩種資料庫上都沒有 `account_registration_request`，`users` 與那個帳號仍在，兩張矩陣表仍在
- **AND** 再升到最新後 `account_registration_request` 存在且沒有任何列

### Requirement: 密碼連結與重設申請兩張表在兩種資料庫上可升可降

待驗證註冊請求表之後的遷移 SHALL 建立 `account_password_token` 與 `account_password_reset_request`，兩種資料庫上的欄位、約束名稱與索引相同。前者擋下重複的權杖雜湊、`reset`／`invite` 以外的用途，以及同一個帳號同時有兩條未用也未作廢的連結；後者沒有外鍵。降回前一版時 MUST 只刪這兩張表，遷移 MUST NOT 寫入任何資料。

來源：規格 01-03 §連結無法使用 第 1、6、7 條、§資料欄位、§已確認決議 Q1、Q7、Q13、Q17；ADR-003 D7；backend-agent-rules B6、B7；testing-agent-rules T4；`docs/diagrams/architecture/data-table-dictionary.mdx` §`account_password_token`、§`account_password_reset_request`；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有兩張表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新
- **THEN** 兩者都有 `account_password_token` 與 `account_password_reset_request`，都沒有任何列；`account_password_token` 有一個參照 `users` 的外鍵，`account_password_reset_request` 沒有任何外鍵

#### Scenario: 兩張表的約束名稱在兩種資料庫相同

- **WHEN** 升到最新後列出兩種資料庫上兩張表的主鍵、唯一、檢查、外鍵約束與索引名稱
- **THEN** 兩邊的名稱集合完全相同，主鍵分別為 `pk_account_password_token` 與 `pk_account_password_reset_request`

#### Scenario: 同一個帳號只能有一條可用的連結

- **WHEN** 升到最新後，在兩種資料庫上各為同一個帳號直接寫入兩條 `used_at` 與 `invalidated_at` 都為空的連結
- **THEN** 第二筆寫入在兩種資料庫上都因唯一限制失敗
- **AND** 第一條的 `invalidated_at` 有值時，第二筆寫入成功

#### Scenario: 權杖雜湊不得重複且用途只能是兩種之一

- **WHEN** 升到最新後，在兩種資料庫上各直接寫入一條與既有列權杖雜湊相同的連結，以及一條用途為 `verify` 的連結
- **THEN** 兩種資料庫都拒絕這兩次寫入

#### Scenario: 降回前一版時只刪這兩張表

- **WHEN** 升到最新、寫入一個帳號、一條連結與一筆申請紀錄後，降回待驗證註冊請求表那一版，再升到最新
- **THEN** 降回後兩種資料庫上都沒有這兩張表，`users` 與那個帳號仍在，`account_registration_request` 仍在
- **AND** 再升到最新後兩張表存在且沒有任何列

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

### Requirement: 標記作業資料的九張表在兩種資料庫上可升可降

接在任務成員遷移之後的遷移 SHALL 建立標記作業資料的九張表（發布與執行五張、指派名額、評分工作、標記紀錄、歷程事件），兩種資料庫上的欄位、約束名稱與索引相同，每個約束與索引都有明確名稱；三個 JSON 欄的 `None` MUST 存成 SQL `NULL`。一個名額至多一份沒有作廢的紀錄、一個任務至多一個未關閉的週期與字典列出的值域限制 MUST 由資料庫擋下。遷移 MUST NOT 修改既有表或寫入資料；降回前一版 MUST 只刪這九張表，有資料也不得失敗；途中經過標記歷程表之後的遷移時，先適用那一次遷移的降版條件。

來源：ADR-003 D7、D10、D14；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §四、§六、§七；規格 03-03 §資料欄位、§移除與停用的後果；規格 04-02 §提交紀錄怎麼定址 第 1–8 條；clarification Q1–Q4、Q9。本次修改來源：issue #774；`system-design.md` §資料模型異動。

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
- **AND** `annotation_history_event`：`pk_annotation_history_event`、`uq_annotation_history_event_run_assignment_event_no`、`ix_annotation_history_event_occurred_at`、`ix_annotation_history_event_account_session_id`、`fk_annotation_history_event_assignment`、`fk_annotation_history_event_actor_membership`、`fk_annotation_history_event_account_session`、`ck_annotation_history_event_event_no_positive`、`ck_annotation_history_event_action_allowed`、`ck_annotation_history_event_snapshot_for_answer_changes`、`ck_annotation_history_event_one_source_at_most`、`ck_annotation_history_event_lead_time_nonnegative`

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

### Requirement: 標記歷程表的耗時、索引與只能追加的保護可升可降

新的遷移 SHALL 只改 `annotation_history_event`：拿掉「起算時間與耗時同時有或同時沒有」的限制，加上登入紀錄的索引，並讓兩種資料庫都拒絕修改與刪除。其他欄位、限制、索引與既有事件 MUST NOT 改變。能降版時，降回前一版 SHALL 還原限制、拿掉索引與保護，事件一筆不少。

來源：ADR-003 D7；backend-agent-rules B5、B6、B7；testing-agent-rules T4；資料表字典 §七「歷程事件」；`system-analysis.md` 第 7、19 題。

#### Scenario: 有事件時升版只改這三件事

- **WHEN** 在兩種資料庫的前一版寫入兩筆歷程事件，一筆起算時間與耗時都有、一筆都沒有，再升到新的一版
- **THEN** 兩筆所有欄位不變；限制與索引的名稱和前一版相比，只少 `ck_annotation_history_event_lead_time_pair`、多 `ix_annotation_history_event_account_session_id`
- **AND** 修改或刪除任一筆都被拒絕，其他表的欄位與限制不變

#### Scenario: 起算時間與耗時的四種組合都存得下

- **WHEN** 升版後分別寫入兩者都有、只有起算時間、都沒有、只有耗時的事件，再寫一筆耗時是 -1 的事件
- **THEN** 前四筆成立，最後一筆被拒絕

#### Scenario: 成對的事件可以降版再升版

- **WHEN** 只有成對的事件時降回前一版，寫入一筆只有起算時間的事件，再升回新的一版
- **THEN** 降版後那一次寫入被拒絕、索引與保護都不在；升回後原有事件一筆不少，又拒絕修改與刪除

### Requirement: 有不成對的耗時時拒絕降版

歷程表有任何一筆起算時間與耗時不成對的事件時，降到前一版或更早 MUST 失敗並說明原因，MUST NOT 替事件補值或刪除事件。失敗時限制、索引、只能追加的保護與全部事件 SHALL 維持原狀，資料庫仍在新的一版。

來源：規格 04-02 §責任鏈與它誠實的那一句 第 9 條、§耗時 第 9 條；backend-agent-rules B6；`clarification.md` §交給後續產出 第 3 點。

#### Scenario: 有未知耗時的事件時降版被拒絕

- **WHEN** 在兩種資料庫上，歷程表分別有一筆只有起算時間、一筆只有耗時的事件，各降版一次
- **THEN** 每一次都失敗並說明有不成對的耗時；事件與版本都不變，修改或刪除事件仍被拒絕

### Requirement: SQLite 的升版與降版中斷後可以重跑

在 SQLite 上，歷程表的升版或降版在任何一步中斷後，再執行一次 SHALL 完成，事件 MUST NOT 遺失，結果和沒有中斷過相同。

來源：backend-agent-rules B6、B7；`clarification.md` P9。

#### Scenario: 升版中斷後重跑

- **WHEN** 在 SQLite 上，升版分別在新舊兩份表都在、只剩新的一份、以及已改名但還沒加上保護時中斷，再升版一次
- **THEN** 三次都完成，事件一筆不少，限制、索引與只能追加的保護齊全

#### Scenario: 降版中斷後重跑

- **WHEN** 在 SQLite 上，降版分別在保護已拿掉、新舊兩份表都在、只剩新的一份時中斷，再降版一次
- **THEN** 三次都完成，事件一筆不少，前一版的限制與索引齊全，沒有殘留的暫存表

### Requirement: 整欄紀錄的欄位在兩種資料庫上可升可降

新增的遷移 SHALL 為 `dataset_import_batch` 加上可空的 `public_column_facts`，兩種資料庫的欄位說明與資料表字典相同。升級 MUST NOT 補算既有的批次，也 MUST NOT 改動其他欄位、資料、限制與定版後不能改的保護。降回前一版 MUST 只拿掉這一欄，有已定版的資料時也不得失敗。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 `dataset_import_batch`；clarification Q10。

#### Scenario: 有已定版的資料也能升級

- **WHEN** 在前一版有一個已定版與一個草稿的資料集，升到新增這一欄的那一版
- **THEN** 兩種資料庫都成功；既有批次的這一欄是空的，筆數、摘要與項目都不變

#### Scenario: 整欄紀錄的欄位可以還原再升級

- **WHEN** 承上，匯入一個有整欄紀錄的資料集，降回前一版，再升上來
- **THEN** 兩種資料庫都成功；降回後只少這一欄；再升級後那個資料集的這一欄是空的，其他資料都在

#### Scenario: 升降之後保護還在

- **WHEN** 升級之後，與降回再升級之後，各嘗試修改已定版批次的筆數與整欄紀錄、刪除它的項目
- **THEN** 兩種資料庫每一次都拒絕

### Requirement: 標記清單搜尋用的字可升可降

升級 SHALL 建立空的 `task_item_search_text`，並在 `annotation_history_event` 加一個以作業、操作者、序號排的索引；除此之外 MUST NOT 寫入資料或改變既有的表。降級 SHALL 只刪除這張表與這個索引。在 SQLite 上中斷之後再執行一次 SHALL 完成。兩種資料庫的欄位、約束名稱與結果 SHALL 相同。

來源：`system-design.md` §資料模型異動；clarification Q8、P1；backend-agent-rules B6、B7。

#### Scenario: 升到最新後有一張空的搜尋文字表

- **WHEN** 資料庫已有每一種狀態的任務與執行，升到最新，降回前一版，再升一次
- **THEN** 升級後多一張空表與一個索引，降級後兩者都不在，其他表的欄位與列都沒有變

#### Scenario: 升降版中斷後可以重跑

- **WHEN** 在 SQLite 上，升級在建表之後、降級在刪表之後，各在記下版本之前中斷，再執行一次
- **THEN** 兩次都完成，和沒有中斷過相同

### Requirement: 搜尋用的字一個設定版本一筆只有一份

資料庫 SHALL 拒絕同一個設定版本、同一筆資料的第二列，指向不存在的設定版本或資料的列，以及只有數字沒有種類（或相反）的摘要筆數。設定版本或那一筆資料刪除時 SHALL 一起刪除。

來源：`system-design.md` §資料模型異動；data-table-dictionary §task_item_search_text。

#### Scenario: 搜尋用的字擋下不合法的列

- **WHEN** 分別寫入同一筆的第二列、不存在的設定版本、不存在的資料、只有數字、只有種類、不認得的種類
- **THEN** 六次都被資料庫拒絕，兩種資料庫相同

#### Scenario: 資料刪除時搜尋用的字一起刪

- **WHEN** 刪除一個沒有發布過、已經備妥的資料集版本的項目
- **THEN** 它們的搜尋文字也不在了，其他版本的不變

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

### Requirement: 審核的三張表在兩種資料庫上可升可降

新的遷移 SHALL 建立 `annotation_review_unit`、`annotation_review_draft`、`annotation_review_submission_revision`，兩種資料庫的欄位、約束與索引名稱相同。一個名額至多一個審核單位、送出過審核就一定有審核員、審核次數和時間一致、定稿的一定送出過審核、一位審核員對一個單位至多一份有效草稿，MUST 由資料庫擋下。既有的表 MUST NOT 改變結構。

來源：ADR-003 D7；backend-agent-rules B5、B6、B7；testing-agent-rules T4；資料表字典 `review` 組；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有三張審核的表

- **WHEN** 對空的 SQLite 與 PostgreSQL 各升到最新，再降回前一版、再升
- **THEN** 三張表在升版後存在而且沒有任何列、名稱集合在兩邊相同；降版後都不在，其他表和前一版相同

#### Scenario: 不合理的審核單位存不進去

- **WHEN** 分別寫入：同一個名額的第二個單位、審核次數 1 而沒有審核員、次數 0 而有審核時間、次數 1 而沒有審核時間、次數 0 而已定稿、另一個任務的成員當審核員、同一個人對同一個單位的第二份有效草稿
- **THEN** 兩種資料庫都拒絕這七次；把第一份草稿改成失效之後，第二份成立

### Requirement: 升版時補分已經送出的單位

升版 SHALL 替每一份已送出的標記各建一個審核單位。只有正在進行的回合 SHALL 補分：照第一次送出的先後，試標以資料筆、正式標記以單位，平均分給可以分派的人；沒有人時留著。任務不是草稿、在目前這一輪開始之後加入、啟用中而不在名冊上的審核員，SHALL 先排到名冊最後、不是仲裁者。草稿 MUST NOT 有單位。

來源：`system-analysis.md` §上線之前就送出的；`clarification.md` Q3；backend-agent-rules B5（資料遷移）。

#### Scenario: 之前送出的單位平均分好

- **WHEN** 在前一版，正式標記中的任務有 3 位可以分派的審核員、7 份已送出與 1 份草稿；試標中的任務有 2 位審核員、4 筆資料各有 2 份已送出；升到最新
- **THEN** 前者 7 個單位各有一位審核員，每人 2 或 3 個，草稿沒有單位；後者同一筆的兩個單位都是同一位，每人 2 筆

#### Scenario: 不能接工作的人補分時也不接

- **WHEN** 在前一版，名冊上有仲裁者、任務裡停用、平台帳號停用與平台帳號刪除的審核員各一位，另一個任務完全沒有可以分派的人，兩個任務都有已送出的紀錄；升到最新
- **THEN** 那四位都沒有分到；沒有人可以分派的任務每個單位都沒有審核員

#### Scenario: 後來加入的審核員補排進名冊

- **WHEN** 在前一版，試標中的任務有三位不在名冊上的審核員：這一輪開始之前加入、開始之後加入、開始之後加入但已停用；草稿任務另有一位剛加入；升到最新
- **THEN** 只有第二位排進名冊的最後、不是仲裁者，並分到還沒有人接手的單位

#### Scenario: 較早的回合只建單位不分派

- **WHEN** 在前一版，任務的第一輪已關閉、第二輪的 R1 已結束而 R2 進行中，三處都有已送出的紀錄；升到最新
- **THEN** 三處都有單位；只有 R2 的有審核員

### Requirement: SQLite 的這一次升版與降版中斷後可以重跑

在 SQLite 上，這一次的升版或降版中斷之後，再執行一次 SHALL 完成，結果 SHALL 和沒有中斷過相同。中斷期間既有的標記與名冊 MUST NOT 遺失或重複。

來源：backend-agent-rules B6、B7；`clarification.md` R3。

#### Scenario: 升版中斷後重跑結果相同

- **WHEN** 在 SQLite 上，同一份資料的升版分別在建完三張表之後、補分到一半時中斷，再升版一次；另一份沒有中斷
- **THEN** 三份的單位、審核員與名冊都相同，沒有多出或少了任何一列

#### Scenario: 降版中斷後重跑

- **WHEN** 在 SQLite 上，還沒有任何審核，降版在刪掉一張表之後中斷，再降版一次
- **THEN** 完成；三張表都不在，標記與名冊和降版前相同

### Requirement: 有送出過的審核時拒絕降版

有任何單位送出過審核，或存著任何一份審核內容時，降到前一版或更早 MUST 失敗並說明原因，什麼都不改。沒有時 SHALL 降得回去；補排進名冊的人留著。

來源：規格 04-02 §責任鏈與它誠實的那一句 第 9 條；backend-agent-rules B6；`system-design.md` §資料模型異動。

#### Scenario: 有審核紀錄時降版被拒絕

- **WHEN** 在兩種資料庫上，一個單位送出過審核、有一份審核內容，降版一次；拿掉那個任務、只剩還沒審的單位與一份決策草稿，再降版一次
- **THEN** 第一次失敗並說明已經有審核，三張表、觸發器與版本都不變；第二次成功，標記與名冊都還在

#### Scenario: 只有審核內容時也拒絕降版

- **WHEN** 在兩種資料庫上，存著一份審核內容，但那個單位的次數仍是 0，降版一次
- **THEN** 失敗並說明已經有審核，那一份內容與三張表都還在

### Requirement: 匯出的兩張表在兩種資料庫上可升可降

接在目前最新版本之後的一個遷移 SHALL 建立 `task_export` 與 `task_export_run`，兩種資料庫的欄位、可空、約束名稱與索引相同，等於資料表字典所列。遷移 MUST NOT 修改既有的表或寫入資料。沒有匯出記錄，而且儲存裡沒有任何匯出的檔案（含沒有定稿的）時 SHALL 可以降級；有任何一筆記錄、任何檔案，或儲存讀不到時，MUST 停止降級並說明，什麼都不改。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 §八；規格 03-03 §匯出 第 17–20、53 條；system-design §資料模型異動；clarification R16。

#### Scenario: 升到最新後有兩張匯出表且沒有資料

- **WHEN** 對空的 SQLite 與 PostgreSQL 各升到最新
- **THEN** 兩張表都在、沒有任何列；兩邊的欄位、可空、約束名稱與索引集合相同，每個名稱不重複、不超過 63 個字元，每張表與每一欄都有說明；既有的表和升級前相同

#### Scenario: 沒有匯出時可以還原與再升級

- **WHEN** 有任務、成員與回合但沒有匯出記錄也沒有匯出的檔案（只剩空的目錄），降回前一版，再升到最新
- **THEN** 兩種資料庫都成功；降回後只少了兩張匯出表，既有的資料都還在；再升級後兩張表存在、沒有任何列

#### Scenario: 有匯出記錄時停止降級

- **WHEN** 有一筆匯出記錄，嘗試降級
- **THEN** 遷移失敗，說明有幾筆與為什麼不能刪；記錄、檔案與遷移版本都沒有改變

#### Scenario: 沒有匯出記錄但有沒人用的檔案時停止降級

- **WHEN** 沒有任何匯出記錄，儲存裡分別有一個剛定稿、一個 25 小時前定稿、一批還沒定稿的匯出檔案，各嘗試降級一次；清掉之後再降級
- **THEN** 前三次都失敗，說明有幾批、要先停掉 API 與 worker 再清；兩張表、檔案與遷移版本都沒有改變；清掉之後降級成功
- **AND** 別的功能的檔案不影響降級，也沒有被改動

#### Scenario: 儲存讀不到時停止降級

- **WHEN** 沒有任何匯出記錄，儲存的根目錄不在，嘗試降級
- **THEN** 遷移失敗，說明沒辦法確認有沒有匯出的檔案；表與遷移版本都沒有改變

#### Scenario: 匯出的表擋下不合法的值

- **WHEN** 在兩種資料庫上各直接寫入：狀態 `pending`、格式 `csv`、匯出類型 `some`、任務範圍 `all`、格式版本 0、條件版本 0、筆數 -1、大小 -1、期限不晚於匯出時間、處理中而有收尾時間、可下載而缺檔名、不是可下載而指到檔案、失敗而沒有失敗代碼、可下載而有失敗代碼、條件快照明確寫入 `None`、位置 0 的回合
- **THEN** 兩種資料庫都拒絕這十六次寫入

#### Scenario: 匯出的表擋下重複與跨任務的引用

- **WHEN** 在兩種資料庫上各直接寫入：同一個任務、請求人、重試鍵的第二筆；同一筆匯出的同一個回合兩次；同一筆匯出的兩個回合用同一個位置；指到別的任務的回合
- **THEN** 兩種資料庫都拒絕這四次寫入

#### Scenario: 刪掉匯出記錄時納入的回合跟著刪

- **WHEN** 刪掉一筆納入兩個回合的匯出記錄；再嘗試刪掉另一筆匯出仍納入的回合
- **THEN** 前者連同兩列納入的回合一起不在，任務的回合本身還在；後者被拒絕

### Requirement: 刪除版本內容的結構在兩種資料庫上可升可降

這次遷移 SHALL 替 `dataset_version` 加上匯入的人與內容刪除時間、多一種狀態、對應的限制與保護，替 `task_run_item` 加上以項目查詢的索引。既有版本的匯入的人依序取定版稽核的操作者、最後一個來源檔的審查人、資料集的建立者。兩種資料庫的欄位、限制名稱、索引與保護 SHALL 相同；既有的列、外鍵與其他保護 MUST NOT 改變。

來源：規格 05-03 §資料欄位、§兩種部署方式要有同樣的保護；ADR-003 D7；backend-agent-rules B5、B6、B7；testing-agent-rules T4；clarification Q10、P9；05-03-S76。

#### Scenario: 有資料時可以升、降、再升

- **WHEN** 兩種資料庫都有兩個已定版的版本，一個是另一個的父版本，底下有批次、項目與受保護紀錄，並有任務與回合指著它們；升版、降版、再升版
- **THEN** 三步都成功；每一列與所有外鍵都在；降版之後的結構與每一列和升版前完全相同，定版的保護在每一步之後都有效

#### Scenario: 補上匯入的人

- **WHEN** 既有的三個版本分別有定版稽核、沒有稽核但有來源檔的審查人、兩者都沒有，升版
- **THEN** 三個版本匯入的人依序是稽核的操作者、最後一個來源檔的審查人、資料集的建立者

#### Scenario: 有內容已刪除的版本時拒絕降版

- **WHEN** 有兩個內容已刪除的版本，嘗試降版
- **THEN** 降版失敗，說明原因與有 2 個；資料、結構與版本紀錄都沒有改變

#### Scenario: 結構不是預期的樣子時不改動

- **WHEN** Lite 層的 `dataset_version` 結構和前一版遷移留下的不同，嘗試升版
- **THEN** 升版失敗並說明原因，資料、結構與版本紀錄都沒有改變，資料庫仍能正常開啟

#### Scenario: 狀態與欄位不合的版本寫不進去

- **WHEN** 在兩種資料庫上各直接寫入：草稿而有刪除時間、草稿而沒有摘要的隨機值、沒有匯入的人、內容已刪除而仍有摘要、內容已刪除而沒有刪除時間、狀態是 `deleted`
- **THEN** 兩種資料庫都拒絕這六次寫入

### Requirement: 最少標記者數的下限在兩種資料庫上可升可降

接在目前最新版本之後的一個遷移 SHALL 把 `task` 與 `task_sample_snapshot` 的最少標記者數的檢查由至少 2 改成至少 1，約束名稱不變，預設值仍是 2。升級與降級 MUST NOT 改動任何一列、其他約束、索引或外鍵。兩張表都沒有小於 2 的值時 SHALL 可以降級；有任何一列時 MUST 停止降級，說明兩張表各有幾列，什麼都不改。SQLite 上，升級與降級改完之後 MUST 檢查整個資料庫的完整性與外鍵，有任何問題就整個回復。中途失敗 MUST 整個回復，可以重跑。

來源：Issue #1406 §預期調整 第 1 項；規格 03-03 §資料欄位「最少標記者數」、Q124；backend-agent-rules B5、B6、B7；system-design §Migration；clarification O1、O2。

#### Scenario: 升級後可以存 1

- **WHEN** 資料庫裡已有任務、成員、回合與指派，兩種資料庫各升到最新，再分別寫入最少標記者數是 1 與 0 的任務與試標清單
- **THEN** 1 都成功，0 都被同名的約束擋下；沒有給值的新任務是 2；升級前就開著的連線也得到相同的結果

#### Scenario: 升級與降級不動資料

- **WHEN** 有任務、成員、回合、清單與指派，記下兩張表的每一列、欄位、約束、索引與外鍵，升級、降級、再升級
- **THEN** 每一步都成功；除了那兩個檢查，記下的都沒有改變；降級後寫入 1 被擋下；外鍵與完整性的檢查都沒有問題

#### Scenario: 已經有 1 時停止降級

- **WHEN** 分三種各降級一次：(1) 一個草稿任務是 1；(2) 任務都是 2 以上，但一份已發布的試標清單是 1；(3) 是 1 的任務已封存
- **THEN** 三次都失敗，說明兩張表各有幾列；資料、約束與遷移版本都沒有改變

#### Scenario: 定義和預期不同時不改

- **WHEN** SQLite 上其中一張表找不到預期的檢查，嘗試升級
- **THEN** 遷移失敗並說明是哪一張表，兩張表的定義與遷移版本都沒有改變

#### Scenario: 外鍵檢查有問題時整個回復

- **WHEN** SQLite 的資料庫裡有一列的外鍵指不到任何資料；分兩種：(1) 升級；(2) 已升級、兩張表都沒有 1，再降級
- **THEN** 兩種都失敗並說明外鍵有問題；兩張表的定義、每一列與遷移版本都和之前相同；修好那一列之後重跑成功

### Requirement: 審核修訂的爭議項個數可升可降

新的遷移 SHALL 在 `annotation_review_submission_revision` 加上不可為空的整數欄 `dispute_count`，兩種資料庫相同；只能追加的保護 MUST 仍然有效。存著任何一份審核內容時，降到前一版 MUST 失敗並說明原因，什麼都不改；沒有時 SHALL 降得回去。

來源：規格 04-02 §爭議項是推導出來的 第 3 條、Q99；ADR-003 D7；backend-agent-rules B5、B6；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後有個數

- **WHEN** 對 SQLite 與 PostgreSQL 各升到最新、降回前一版、再升
- **THEN** 升版後有那一欄，不可為空；修改、刪除一份內容仍被拒絕；降版後沒有那一欄，其他和前一版相同

#### Scenario: 有審核內容時拒絕降版

- **WHEN** 在兩種資料庫上，存著一份個數是 2 的審核內容，降版一次
- **THEN** 失敗並說明已經有審核；那一份的個數仍是 2，版本不變

### Requirement: 仲裁的兩張表與單位的兩欄可升可降

新的遷移 SHALL 建立仲裁票與最後答案兩張表，在審核單位加上什麼時候裁定、誰裁定兩欄，並放寬歷程「仲裁定案一定有快照」的限制，兩種資料庫相同。一個單位的一個爭議項 SHALL 至多一張票；票與最後答案 MUST NOT 能修改或刪除；歷程只能追加的保護 MUST 仍然有效。單位有裁定之後，資料庫 MUST 拒絕替它新增審核的修訂，不靠程式自己檢查。鍵很長的爭議項 SHALL 存得進去。存著任何一張票時降到前一版 MUST 失敗並說明原因，什麼都不改；沒有時 SHALL 降得回去。

來源：規格 04-02 §仲裁版面 第 10、11 條、§跨回合、凍結與併發 第 4、6、7 條；ADR-003 D7；backend-agent-rules B5、B6；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後擋得住第二張票

- **WHEN** 對 SQLite 與 PostgreSQL 各升到最新；替同一個單位的同一項寫兩張票；再以一萬個字的鍵寫一張；修改與刪除一張票、一份最後答案與一筆歷程
- **THEN** 第二張票被拒絕；長的鍵寫得進去；六次修改與刪除都被拒絕

#### Scenario: 兩欄要一起有值

- **WHEN** 直接在資料庫只寫裁定的時間、只寫裁定的人、替沒有審核過的單位寫兩者
- **THEN** 三次都被拒絕

#### Scenario: 有票時拒絕降版

- **WHEN** 在兩種資料庫上，(1) 存著一張票，降版一次；(2) 沒有任何票，降版再升版
- **THEN** (1) 失敗並說明已經有裁定，內容與版本不變；(2) 成功，原有的單位與歷程逐筆相同

#### Scenario: 前一版的程式改不了已裁定的審核

- **WHEN** 在兩種資料庫上，單位已裁定，分還有兩者皆非與已定稿；照前一版送出審核的順序，在一個交易裡新增修訂、再改單位的審核次數與定稿時間；另對還沒有裁定的爭議單位做同樣的事
- **THEN** 前兩種在新增修訂時就被資料庫拒絕，退回之後修訂、票、單位、歷程與最後的答案逐筆不變；第三種成立

### Requirement: 例外收尾的表可升可降

新的遷移 SHALL 建立例外收尾一張表，兩種資料庫相同，MUST NOT 改變其他的表。同一次確認裡一張票 SHALL 至多一列；處置 SHALL 只有四種；自訂的答案 SHALL 只在自訂時有值；每一列 SHALL 有請求的摘要。收尾 MUST NOT 能修改或刪除。存著任何一筆時降到前一版 MUST 失敗並說明原因，什麼都不改；沒有時 SHALL 降得回去。

來源：規格 04-02 §最終例外池是最後一道出口 第 5、7、11 條、§跨回合、凍結與併發 第 8 條；ADR-003 D7；backend-agent-rules B5、B6；`system-design.md` §資料模型異動。

#### Scenario: 升到最新後擋得住不合的收尾

- **WHEN** 對 SQLite 與 PostgreSQL 各升到最新；寫入同一次確認裡同一張票兩列、第五種處置、不是自訂而有答案、第 0 次；修改與刪除一列
- **THEN** 六次都被拒絕；其他的表和升版之前相同

#### Scenario: 有收尾時拒絕降版

- **WHEN** 在兩種資料庫上，(1) 存著一筆收尾，降版一次；(2) 沒有任何收尾，降版再升版
- **THEN** (1) 失敗並說明已經有收尾，內容與版本不變；(2) 成功

#### Scenario: 前一版的程式讀得了收尾過的資料

- **WHEN** 收尾過一部分與收尾而定稿的單位各一個，以前一版讀單位、定稿卡、完成檢查與標記完成要用的那幾句讀
- **THEN** 都讀得到、沒有錯誤；定稿的最終結果是存下的那一份；任務照樣可以標記完成

### Requirement: 大張的表較早重新統計而且可升可降

升版後，PostgreSQL 的名額、作答與審核單位三張表 SHALL 在改變超過 1%（加上資料庫固定的起算筆數）時重新統計，不等到 10%。升版與降版 MUST NOT 改變任何一列、索引或限制，也 MUST NOT 擋住讀寫。SQLite 沒有這個設定，升降版 SHALL 照樣成功、什麼都不改。

來源：issue #1483（從 #1479 移交）；backend-agent-rules B6、B7；ADR-004。

#### Scenario: 設定升得上去也降得回來

- **WHEN** 兩種資料庫都有資料時升版、降版、再升版
- **THEN** PostgreSQL 的三張表升版後有這個設定、降版後回到資料庫的預設，其他表沒有；每一列、索引與限制在每一步都和之前相同；SQLite 的結構完全沒有變

#### Scenario: 超過百分之一就重新統計

- **WHEN** PostgreSQL 的自動整理是開的，作答有 200,000 列、統計過；再寫入 3,000 列，超過完整的門檻（`autovacuum_analyze_threshold` 加上 1%，預設是 2,050），最多等三個 `autovacuum_naptime`
- **THEN** 期限內重新統計了那張表；同樣寫入 3,000 列、但沒有這個設定時（門檻 20,050）不會

### Requirement: 票記得是誰以什麼身分裁的

新的遷移 SHALL 替票加上裁定的身分：仲裁者、沒有指定仲裁者時的專案負責人、仲裁者都是當事人時的專案負責人，不可為空，既有的票 SHALL 是仲裁者。兩種資料庫 SHALL 都不重建表，票仍 MUST NOT 能修改或刪除。存著任何一張專案負責人的票時降到前一版 MUST 失敗並說明原因，什麼都不改。

來源：規格 03-03 §負責人裁定 第 9 條、Q97；ADR-003 D7；`system-design.md` §資料模型異動。

#### Scenario: 升版之後舊的票都是仲裁者裁的

- **WHEN** 在兩種資料庫上，已有票與例外收尾的資料庫升到最新；再寫入第四種身分、修改一張票
- **THEN** 既有的票都是仲裁者，其他欄位逐筆相同；兩次都被拒絕

#### Scenario: 有負責人裁定時拒絕降版

- **WHEN** (1) 有一張專案負責人的票，降版一次；(2) 沒有，降版再升版
- **THEN** (1) 失敗並說明，內容與版本不變；(2) 成功

#### Scenario: 前一版的程式讀得了負責人裁定過的單位

- **WHEN** 由專案負責人裁定、分定稿與等處置的兩個單位，以前一版讀單位、定稿卡、例外項與完成檢查的句子讀，再以前一版寫一張票
- **THEN** 都讀得到、沒有錯誤，答案與狀態相同；新寫的那一張是仲裁者
