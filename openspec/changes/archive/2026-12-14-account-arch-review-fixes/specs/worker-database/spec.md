# Spec Delta

## ADDED Requirements

### Requirement: 共用層宣告它交出的 session 型別，並提供唯一的判準

共用層 SHALL 自己宣告它交出的兩種資料庫 session：API 請求的 session 確切是非同步資料庫 session 型別本身，worker 內工作的 session 確切是同步資料庫 session 型別本身，都不是工廠產生的子類別。判斷「這是不是共用層交出的那一種 session」的判準 SHALL 由共用層對外提供，以確切型別判定，代理物件與子類別 MUST 判為否。共用層的 worker session 說明 MUST NOT 以業務模組的需要作為理由。

來源：ADR-003 D3；backend-agent-rules B1、B16；issue #1017 維護者決議 12、13；issue #1049 工作項 1（clarification Q1）。

#### Scenario: worker session 確切是同步資料庫 session 型別

- **WHEN** 一支工作在 `worker_session(self.app)` 內取得 session
- **THEN** 它的型別確切是同步資料庫 session 型別本身
- **AND** 共用層的判準以「worker」判定它為是，以「API 請求」判定它為否

#### Scenario: API 請求的 session 確切是非同步資料庫 session 型別

- **WHEN** 以 API 請求的依賴取得資料庫 session
- **THEN** 共用層的判準以「API 請求」判定它為是，以「worker」判定它為否

#### Scenario: 代理物件與子類別不被判為共用層交出的 session

- **WHEN** 以包住真 session 的代理物件、非同步資料庫 session 型別的子類別實例、同步資料庫 session 型別的子類別實例、以及一個任意物件，分別以兩種 kind 呼叫共用層的判準
- **THEN** 每一次都判為否，判準本身不丟例外、不送出任何資料庫語句

#### Scenario: 共用層的 session 說明不提業務模組

- **WHEN** 讀取共用層的資料庫 session 與 worker session 兩支原始檔
- **THEN** 兩支檔都不匯入任何業務模組，也不出現 `account` 字樣（不以帳號模組或帳號列鎖的需要說明 session 的型別）
