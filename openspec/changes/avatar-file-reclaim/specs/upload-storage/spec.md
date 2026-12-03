# Spec Delta

## ADDED Requirements

### Requirement: 已確認解除引用的單一私有物件可精確刪除

已授權的後端維護服務 SHALL 能以正規化的私有資源範圍與完整物件參照刪除單一物件。刪除 SHALL 只作用於該範圍中的精確物件，重複刪除或目標已不存在 SHALL 視為完成。輸入不安全、範圍不同、物件不同或無法確認結果時 MUST NOT 回報已刪除，也 MUST NOT 影響任何其他物件。

來源：規格 01-04 §個人資料 › 頭像、Scenario「舊網址或他人版本讀不到圖片」；Issue #916 驗收條件第 1、2 項；security-agent-rules S3、S6；`clarification.md` Q1、Q3。

#### Scenario: 同一私有範圍精確刪除單一物件

- **WHEN** 在以 SQLite 與 PostgreSQL 為業務資料庫的測試環境各執行一次：同一本人頭像私有範圍內有目標物件與另一個物件，維護服務以完整參照刪除目標物件
- **THEN** 目標物件不存在，另一個物件仍可用原參照讀取

#### Scenario: 目標已不存在時視為刪除完成

- **WHEN** 在以 SQLite 與 PostgreSQL 為業務資料庫的測試環境各執行一次：維護服務刪除已不存在的精確物件，並以相同範圍與參照重跑
- **THEN** 兩次都得到可判定為完成的結果，沒有建立檔案，也沒有影響同一範圍內的其他物件

#### Scenario: 其他帳號的物件永遠不被刪除

- **WHEN** 在以 SQLite 與 PostgreSQL 為業務資料庫的測試環境各執行一次：帳號 A 與帳號 B 各有一個頭像物件，維護服務以帳號 A 的私有範圍處理候選
- **THEN** 不論候選參照是否與帳號 B 的物件參照相同，帳號 B 的物件仍可用帳號 B 的範圍讀取
- **AND** 不安全的路徑、萬用字元、owner 或 namespace 輸入都不能成為刪除目標

#### Scenario: 儲存故障不被當成刪除完成

- **WHEN** 在以 SQLite 與 PostgreSQL 為業務資料庫的測試環境各執行一次：刪除精確物件時發生權限、I/O 或無法確認結果的儲存故障
- **THEN** 維護服務取得不含內部路徑的型別化失敗，目標物件不被回報為已刪除
- **AND** 故障排除後可用相同範圍與參照重試，其他帳號與其他物件不受影響

### Requirement: 每日維護工作使用部署的同一份私有儲存

Lite 與正式部署的 API 及每日維護 worker SHALL 掛載各自部署的同一份私有 uploads 儲存。兩種部署之間 MUST 保持隔離，其他服務 MUST NOT 因此取得私有 uploads 掛載；worker 重建後仍 SHALL 能依候選的範圍與參照處理 API 先前保存的物件。

來源：Issue #916 驗收條件第 1 項；ADR-008 D1；`clarification.md` §交給後續產出「worker 掛載與 API 同一個私有 uploads volume」。

#### Scenario: Lite 的 API 與 worker 共用私有 uploads

- **WHEN** 在以 SQLite 與 PostgreSQL 為業務資料庫的 Lite 驗證各執行一次：API 保存一個本人頭像物件後重建 worker，再由每日維護工作處理該物件
- **THEN** worker 能以原私有範圍與參照找到該物件，Lite 的其他服務沒有這份 uploads 掛載

#### Scenario: 正式部署的 API 與 worker 共用私有 uploads

- **WHEN** 在以 SQLite 與 PostgreSQL 為業務資料庫的正式部署驗證各執行一次：API 保存一個本人頭像物件後重建 worker，再由每日維護工作處理該物件
- **THEN** worker 能以原私有範圍與參照找到該物件，正式部署的其他服務沒有這份 uploads 掛載
- **AND** Lite 與正式部署無法讀取彼此的私有物件
