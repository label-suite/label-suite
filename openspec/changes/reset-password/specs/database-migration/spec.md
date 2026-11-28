# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: 檢查不得因資料模型未載入而空洞通過

系統 SHALL 在判定說明覆蓋前先確認資料模型已完整載入，載入不完整時 MUST 失敗而不得通過。完整的判準有兩項：資料表集合涵蓋已落地的底線（`users`、`account_session`、`account_refresh_token`、`admin_role_permission`、`admin_role_permission_version`、`account_registration_request`、`account_password_token`、`account_password_reset_request`）；每個有資料模型檔的模組都至少登錄一個資料模型類別。

來源：ADR-003 D7、testing-agent-rules T4、clarification 技術預設（model 匯入）；self-register `system-design.md` §資料模型異動；reset-password `system-design.md` §資料模型異動。

#### Scenario: 資料表集合為空時失敗

- **WHEN** 載入後共用 metadata 內沒有任何資料表
- **THEN** 檢查失敗，訊息指出資料模型載入失敗、沒有檢查任何東西

#### Scenario: 資料表集合缺少已落地的表時失敗

- **WHEN** 載入後的資料表集合缺少底線 8 張表中的任何一張
- **THEN** 檢查失敗，訊息列出缺少的表名

#### Scenario: 有資料模型檔的模組沒有登錄任何資料模型時失敗

- **WHEN** 某個模組存在資料模型檔，但載入後共用 metadata 沒有任何屬於該模組的資料模型類別
- **THEN** 檢查失敗，訊息指出該模組名稱

#### Scenario: 新增資料表不必修改檢查

- **WHEN** 某模組新增一張有完整說明的資料表
- **THEN** 檢查通過，不需要更動檢查的任何設定或清單
