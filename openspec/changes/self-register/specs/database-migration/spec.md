# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: 檢查不得因資料模型未載入而空洞通過

系統 SHALL 在判定說明覆蓋前先確認資料模型已完整載入，載入不完整時 MUST 失敗而不得通過。完整的判準有兩項：資料表集合涵蓋已落地的底線（`users`、`account_session`、`account_refresh_token`、`admin_role_permission`、`admin_role_permission_version`、`account_registration_request`）；每個有資料模型檔的模組都至少登錄一個資料模型類別。

來源：ADR-003 D7、testing-agent-rules T4、clarification 技術預設（model 匯入）；self-register `system-design.md` §資料模型異動。

#### Scenario: 資料表集合為空時失敗

- **WHEN** 載入後共用 metadata 內沒有任何資料表
- **THEN** 檢查失敗，訊息指出資料模型載入失敗、沒有檢查任何東西

#### Scenario: 資料表集合缺少已落地的表時失敗

- **WHEN** 載入後的資料表集合缺少底線 6 張表中的任何一張
- **THEN** 檢查失敗，訊息列出缺少的表名

#### Scenario: 有資料模型檔的模組沒有登錄任何資料模型時失敗

- **WHEN** 某個模組存在資料模型檔，但載入後共用 metadata 沒有任何屬於該模組的資料模型類別
- **THEN** 檢查失敗，訊息指出該模組名稱

#### Scenario: 新增資料表不必修改檢查

- **WHEN** 某模組新增一張有完整說明的資料表
- **THEN** 檢查通過，不需要更動檢查的任何設定或清單
