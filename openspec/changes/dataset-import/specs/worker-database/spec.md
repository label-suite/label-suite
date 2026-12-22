# Spec Delta

## MODIFIED Requirements

### Requirement: SQLite 同步連線啟用外鍵並限制等鎖時間

Lite 層的同步連線 SHALL 在每條新連線上啟用外鍵約束，行為與非同步連線一致；遇到另一個行程持有寫鎖時 SHALL 最多等待 30 秒，逾時 MUST 以資料庫錯誤（`database is locked`）失敗並依「工作出錯」的規則放棄未確認的變更與釋放連線。系統 MUST NOT 變更 SQLite 的日誌模式。

來源：Issue #862 §需求目標；ADR-008 D2；backend-agent-rules B3、B7；#726 `login-state-security` system-design §依賴 R3；#1199 system-design D4（實測：一次大的匯入寫入約 13 秒，5 秒會讓其他請求失敗）。

#### Scenario: SQLite 同步連線啟用外鍵並設有界的等鎖時間

- **WHEN** 在 Lite 層經 `worker_session(self.app)` 查詢 `PRAGMA foreign_keys`、`PRAGMA busy_timeout` 與 `PRAGMA journal_mode`
- **THEN** `foreign_keys` 為 `1`，`busy_timeout` 為 `30000`（系統明確寫入，不是驅動的預設值），`journal_mode` 與資料庫檔建立時的預設相同（不是 `wal`）
- **AND** 寫入一列違反外鍵的資料並 commit 時以完整性錯誤失敗
- **AND** 以等鎖秒數 `1` 建立連線，`PRAGMA busy_timeout` 為 `1000`（斷言隨實作改變，不會在未明確設定時也通過）

#### Scenario: Lite 層 worker 與 API 同時寫入同一個 SQLite 檔

- **WHEN** 另一條連線持有同一個 SQLite 檔的寫鎖，worker 的 session 嘗試寫入；情況一是等鎖時間內對方 commit，情況二是超過等鎖時間仍未釋放
- **THEN** 情況一：寫入在等待後成功
- **AND** 情況二：等鎖時間到了之後丟出 `database is locked` 的資料庫錯誤，未確認的變更被放棄、連線池被借出的連線數為 0

#### Scenario: 非同步連線用同樣的等鎖時間

- **WHEN** 在 Lite 層經處理請求用的連線查詢 `PRAGMA busy_timeout`
- **THEN** 是 `30000`，和同步連線相同
