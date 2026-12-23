# worker-database Specification

## Purpose

定義 Celery worker 內的背景工作取得同步資料庫 session 的可測行為：兩種資料庫（SQLite、PostgreSQL）的同步連線、設定沿用既有推導、交易由呼叫端控制、例外時放棄未確認的變更並釋放連線、行程層級連線資源的延遲建立與結束釋放，以及 SQLite 的外鍵與等鎖上限。

## Requirements

### Requirement: worker 內的工作取得同步資料庫 session，結束時釋放連線

系統 SHALL 提供 worker 內的背景工作讀寫資料庫的公開入口 `worker_session(app)`：以 `with worker_session(self.app) as db` 使用，進入時交出一個同步資料庫 session，Lite 層（SQLite）與正式層（PostgreSQL）都能讀寫；離開 `with`（不論正常或例外）時 MUST 關閉該 session，並把它占用的連線還回連線池，使連線池中被借出的連線數為 0。傳入的 app 不是平台自己建立的 Celery app 時，入口 MUST 以組裝錯誤（`RuntimeError`）拒絕，MUST NOT 悄悄改用其他連線。同步 session 與非同步連線共用同一組資料表定義，時間欄位在兩種資料庫與兩種驅動下讀回的都是帶時區的 UTC。

來源：Issue #862 §需求目標、§驗收條件；ADR-003 D7；ADR-008 D2；backend-agent-rules B3、B7、B10；#726 `login-state-security` system-design §依賴 R1、R3。

#### Scenario: worker 內的工作讀寫資料庫並在結束時釋放連線

- **WHEN** 一支以 worker 的 Celery app 執行的工作在 `worker_session(self.app)` 內寫入一列並 `commit`、再讀回該列，然後離開 `with`；Lite 層與正式層各跑一次
- **THEN** 兩種資料庫都讀回剛寫入的那一列
- **AND** 離開 `with` 之後，該 app 的資料庫連線池被借出的連線數為 0

#### Scenario: 同步 session 讀回的時間與非同步寫入一致

- **WHEN** 以非同步連線寫入一列含時間欄位的資料，再由 `worker_session(self.app)` 的 session 讀回同一列；Lite 層與正式層各跑一次
- **THEN** 讀回的時間帶時區且為 UTC，與寫入的值相等

#### Scenario: 傳入不是平台建立的 Celery app 時以組裝錯誤拒絕

- **WHEN** 以一個不是平台建立的 Celery app（例如 `Celery()`）呼叫 `worker_session`
- **THEN** 丟出 `RuntimeError`
- **AND** 沒有建立任何資料庫連線

### Requirement: 工作出錯時放棄未確認的變更、釋放連線後把例外原樣往上丟

`worker_session(app)` 的 `with` 內發生例外（含背景工作的軟時間上限逾時與資料庫錯誤）時，系統 MUST 放棄該 session 尚未確認（未 commit）的變更、關閉 session 並把連線還回連線池，然後把原例外原樣往上丟：MUST NOT 吞掉例外、MUST NOT 改寫例外型別或內容、MUST NOT 為它寫 log。已經 commit 的變更 MUST 保留。

來源：Issue #862 §驗收條件；ADR-008 D10；backend-agent-rules B3、B4；#726 `login-state-security` system-design §依賴 R2。

#### Scenario: 工作出錯時放棄未確認的變更並釋放連線後往上丟

- **WHEN** 一支工作在 `worker_session(self.app)` 內寫入一列但未 commit，隨後丟出一個例外；Lite 層與正式層各跑一次
- **THEN** 呼叫端收到的就是那個原例外（型別與訊息不變）
- **AND** 另開一個 session 查詢，找不到那一列
- **AND** 該 app 的資料庫連線池被借出的連線數為 0
- **AND** 入口本身不為那個例外寫任何 log（只斷言 `app.` 開頭的 logger；Celery 追蹤器記錄任務失敗不在此限）

#### Scenario: 例外之前已確認的變更保留

- **WHEN** 一支工作在 `worker_session(self.app)` 內寫入第一列並 commit、再寫入第二列但未 commit，隨後丟出例外
- **THEN** 另開一個 session 查詢，第一列存在、第二列不存在

### Requirement: 交易由呼叫端控制，同一個 session 內可分批確認

`worker_session(app)` MUST NOT 自動 commit：離開 `with` 時未 commit 的變更 SHALL 被丟棄。一個工作一個 session，呼叫端 SHALL 可在同一個 session 內多次 commit；commit 之後，已載入物件的屬性 MUST 仍可讀取而不觸發重新載入，使分批處理能累計上一批的結果。

來源：Issue #862 §需求目標；backend-agent-rules B3、B4；#726 `login-state-security` system-design §依賴 R2、R4。

#### Scenario: 同一個工作分批確認後仍讀得到上一批的結果

- **WHEN** 一支工作在同一個 `worker_session(self.app)` 內，依序寫入第一批資料並 commit、讀取第一批物件的屬性、再寫入第二批並 commit；Lite 層與正式層各跑一次
- **THEN** commit 之後讀取上一批物件的屬性成功，值與寫入時相同，且該次讀取沒有對資料庫送出任何查詢
- **AND** 兩批資料離開 `with` 後都存在

#### Scenario: 沒有 commit 就離開 with，變更不保留

- **WHEN** 一支工作在 `worker_session(self.app)` 內寫入一列、不 commit、正常離開 `with`
- **THEN** 另開一個 session 查詢，找不到那一列
- **AND** 該 app 的資料庫連線池被借出的連線數為 0

### Requirement: 資料庫連線資源在行程第一次使用時才建立，以行程為單位持有

資料庫引擎與連線池 MUST 在 worker 行程第一次呼叫 `worker_session` 時才建立；建立 Celery app、匯入 worker 組裝點、API 行程建 app、scheduler 行程建 app 都 MUST NOT 建立引擎、開啟連線、或建立 Lite 層資料庫檔所在的目錄。連線資源 MUST 以行程為單位持有：行程分叉後，子行程第一次使用時 SHALL 丟棄繼承來的連線池（不關閉父行程的連線）並重建自己的，MUST NOT 與父行程共用連線。

來源：Issue #862 §需求目標；ADR-008 D10；backend-agent-rules B3、B10；#726 `login-state-security` system-design §依賴 R1。

#### Scenario: 不帶資料庫設定的行程建立 Celery app 時不連資料庫

- **WHEN** 以只含佇列與觸發時刻設定（不含資料庫設定）的環境建立平台的 Celery app，並且資料庫檔所在的目錄尚不存在
- **THEN** 建立成功，沒有任何資料庫連線被開啟
- **AND** 該 app 的資料庫引擎尚未建立
- **AND** 資料庫檔所在的目錄仍不存在

#### Scenario: 第一次使用才建立引擎，之後重用

- **WHEN** 對同一個 app 連續兩次呼叫 `worker_session`
- **THEN** 第一次呼叫之前引擎尚未建立；兩次呼叫使用的是同一個引擎，但各自得到不同的 session

#### Scenario: 行程分叉後在子行程重建連線池

- **WHEN** 以替換行程識別來源的方式模擬行程分叉：父行程已使用過 `worker_session`，之後以不同的行程識別再呼叫一次
- **THEN** 該次呼叫使用的是新建的引擎，不是繼承來的那一個
- **AND** 繼承來的引擎被丟棄時沒有關閉父行程已開啟的連線

### Requirement: worker 行程結束時釋放資料庫連線

worker 行程結束（含 prefork 子行程結束與主行程或單一行程模式結束）時，系統 SHALL 釋放該行程持有的全部資料庫連線並回到「引擎尚未建立」的狀態；從未建立過引擎的行程結束時 MUST 無事可做且不得出錯；重複釋放 MUST 不出錯。

來源：Issue #862 §驗收條件；ADR-008 D10（warm shutdown）、D11；backend-agent-rules B3。

#### Scenario: worker 行程結束時釋放資料庫連線

- **WHEN** 某個 app 已使用過 `worker_session`，之後收到 worker 行程結束的 Celery 事件（子行程結束事件與主行程結束事件各驗證一次）
- **THEN** 該 app 的資料庫引擎回到尚未建立的狀態，原連線池內的連線全部關閉

#### Scenario: 從未使用過資料庫的行程結束，以及重複釋放

- **WHEN** 一個從未呼叫過 `worker_session` 的 app 收到行程結束事件，之後再收到一次
- **THEN** 兩次都沒有丟出例外，引擎維持尚未建立的狀態

### Requirement: 同步連線沿用既有的資料庫設定，不新增環境變數

同步連線位址 SHALL 由既有的 `DATABASE_URL`／`SQLITE_PATH` 推導，MUST NOT 讀任何新的環境變數：未設 `DATABASE_URL`（Lite 層）時為 `SQLITE_PATH` 絕對路徑的 SQLite 位址；有設時，`postgres://`、`postgresql://`、`postgresql+asyncpg://` 三種寫法 MUST 都得到同步 PostgreSQL 驅動的位址，主機、帳密、資料庫名稱與查詢字串原樣保留（不轉譯查詢參數，`DATABASE_URL` 的查詢參數 MUST 是兩個驅動都認得的）。非同步連線位址的推導結果 MUST 不變。PostgreSQL 同步連線 MUST 設連線逾時 5 秒，並在借出連線前確認連線仍有效。

來源：Issue #862 §需求目標、§驗收條件；ADR-003 D7；backend-agent-rules B10；`architecture.mdx` §驅動與設定存放；clarification Q1。

#### Scenario: 同步連線沿用既有的資料庫設定

- **WHEN** 分別以未設 `DATABASE_URL`（Lite）、`postgres://u:p@h:5432/d`、`postgresql://u:p@h:5432/d`、`postgresql+asyncpg://u:p@h:5432/d?application_name=x` 取得同步連線位址
- **THEN** Lite 得到以 `SQLITE_PATH` 絕對路徑組成的 `sqlite:///` 位址
- **AND** 三種 PostgreSQL 寫法都得到 `postgresql+psycopg2://u:p@h:5432/d` 開頭的位址，最後一種的查詢字串 `?application_name=x` 原樣保留
- **AND** 同一份設定的非同步連線位址與本變更之前的結果相同
- **AND** 全部測試不需要設定任何新的環境變數

#### Scenario: PostgreSQL 同步連線帶連線逾時與借出前檢查

- **WHEN** 以正式層設定建立同步引擎
- **THEN** 引擎的連線逾時為 5 秒，且借出連線前會確認連線仍有效
- **AND** 引擎不輸出綁定參數的值（錯誤與 log 不含 SQL 參數）

### Requirement: SQLite 同步連線啟用外鍵並限制等鎖時間

Lite 層的資料庫檔 SHALL 使用 WAL 日誌模式：處理請求用的連線與 worker 用的同步連線都是 `wal`，模式寫進資料庫檔，只需開啟一次；已經是舊模式的既有資料庫 MUST 在升級後自動變成 WAL，不需任何人手動操作。同步連線 SHALL 在每條新連線上啟用外鍵約束，行為與非同步連線一致；遇到另一條連線持有寫鎖時 SHALL 最多等待 60 秒，逾時 MUST 以資料庫錯誤（`database is locked`）失敗並依「工作出錯」的規則放棄未確認的變更與釋放連線。一條連線持有寫入交易期間，其他連線的讀取 SHALL 立即得到結果，不必等寫入結束。大的寫入之後的第一次寫入，WAL 檔 SHALL 縮回有上限的大小（`journal_size_limit`）。切換日誌模式時若另一條連線正持有資料庫檔，該連線 SHALL 以舊模式繼續工作，下一條新連線再試一次。

來源：Issue #862 §需求目標；ADR-008 D2；backend-agent-rules B3、B7；#726 `login-state-security` system-design §依賴 R3；#1199 clarification Q18、system-design D4 與 §量測（不開 WAL 時大的匯入寫入 31 到 45 秒，期間讀取有錯誤）。

#### Scenario: SQLite 同步連線啟用外鍵並設有界的等鎖時間

- **WHEN** 在 Lite 層經 `worker_session(self.app)` 與處理請求用的連線，各查詢 `PRAGMA foreign_keys`、`PRAGMA busy_timeout` 與 `PRAGMA journal_mode`
- **THEN** `foreign_keys` 為 `1`，`busy_timeout` 為 `60000`（系統明確寫入，不是驅動的預設值），`journal_mode` 為 `wal`
- **AND** 寫入一列違反外鍵的資料並 commit 時以完整性錯誤失敗
- **AND** 以等鎖秒數 `1` 建立連線，`PRAGMA busy_timeout` 為 `1000`（斷言隨實作改變，不會在未明確設定時也通過）

#### Scenario: 舊模式的既有資料庫升級後自動變成 WAL

- **WHEN** 一個日誌模式為 `delete` 的既有 SQLite 資料庫，經平台的升級流程升到最新版本後，以新連線查詢 `PRAGMA journal_mode`
- **THEN** 結果為 `wal`，過程中沒有任何人手動執行指令

#### Scenario: 大的寫入交易進行中，另一條連線的讀取立即回應

- **WHEN** 一條連線持有開著的寫入交易，已寫入的資料大於 SQLite 的頁面快取（使快取溢出到檔案），另一條連線在同一時間讀取
- **THEN** 讀取在寫入交易仍開著時就得到結果，沒有 `database is locked` 錯誤，也沒有等到寫入 commit
- **AND** 同一個測試在日誌模式為 `delete` 的資料庫上會失敗（讀取被擋住或出錯）

#### Scenario: 大的寫入之後的第一次寫入，WAL 檔縮回

- **WHEN** 大的寫入交易 commit 後（此時 WAL 檔仍大），再做一次寫入，之後查詢 `PRAGMA journal_size_limit` 與 WAL 檔的大小
- **THEN** `journal_size_limit` 為系統設定的上限，WAL 檔大小不超過該上限（縮回發生在這第一次寫入，不在大的寫入 commit 當下）

#### Scenario: Lite 層 worker 與 API 同時寫入同一個 SQLite 檔

- **WHEN** 另一條連線持有同一個 SQLite 檔的寫鎖，worker 的 session 嘗試寫入；情況一是等鎖時間內對方 commit，情況二是超過等鎖時間仍未釋放
- **THEN** 情況一：寫入在等待後成功
- **AND** 情況二：等鎖時間到了之後丟出 `database is locked` 的資料庫錯誤，未確認的變更被放棄、連線池被借出的連線數為 0

#### Scenario: 非同步連線用同樣的等鎖時間

- **WHEN** 在 Lite 層經處理請求用的連線查詢 `PRAGMA busy_timeout`
- **THEN** 是 `60000`，和同步連線相同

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
