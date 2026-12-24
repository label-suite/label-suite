# Spec Delta

## MODIFIED Requirements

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
