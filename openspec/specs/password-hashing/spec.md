# password-hashing Specification

## Purpose

規範後端密碼雜湊的參數：正式環境維持 argon2 函式庫預設的 argon2id 參數，測試行程才可透過單一覆寫入口降低成本，以縮短整合測試時間而不削弱正式環境的雜湊強度。

## Requirements

### Requirement: 正式環境的密碼雜湊使用函式庫預設參數

後端 SHALL 以 argon2id 雜湊密碼，且在沒有任何覆寫時，新產生的雜湊 MUST 使用 argon2 函式庫的預設參數（RFC 9106 低記憶體 profile：時間成本 3、記憶體 65536 KiB、平行度 4）。

來源：ADR-004；security-agent-rules A04；issue #1039 第 4 項方案 B（「正式預設不變」）。

#### Scenario: 未覆寫時雜湊帶函式庫預設參數

- **WHEN** 在沒有套用任何參數覆寫的行程中雜湊密碼 `Correct-Horse-7`
- **THEN** 雜湊字串以 `$argon2id$v=19$m=65536,t=3,p=4$` 開頭，且不含明文 `Correct-Horse-7`

#### Scenario: 假驗證使用同一組參數

- **WHEN** 在沒有套用任何參數覆寫的行程中，對不存在的帳號執行一次假驗證
- **THEN** 假驗證所用的比對雜湊帶 `m=65536,t=3,p=4`，與真實帳號的驗證成本相同

### Requirement: 密碼雜湊參數只能由程式內明確覆寫

密碼雜湊的強度參數 SHALL NOT 由環境變數、設定檔或應用程式設定讀取；唯一的覆寫途徑 MUST 是程式內明確呼叫的覆寫入口，且 `backend/app/` 底下除密碼雜湊模組本身外，MUST NOT 有任何程式引用該入口。

來源：issue #1039 第 4 項方案 B 風險欄（「需確保正式環境不會讀到測試參數」）；security-agent-rules A04。

#### Scenario: 環境變數改不了參數

- **WHEN** 行程環境設定了 `ARGON2_TIME_COST=1`、`ARGON2_MEMORY_COST=8`、`ARGON2_PARALLELISM=1`，且沒有呼叫覆寫入口，然後雜湊密碼
- **THEN** 雜湊字串仍以 `$argon2id$v=19$m=65536,t=3,p=4$` 開頭

#### Scenario: app 內沒有其他程式引用覆寫入口

- **WHEN** 掃描 `backend/app/` 底下除密碼雜湊模組以外的所有 Python 檔
- **THEN** 沒有任何一個檔案引用覆寫入口

#### Scenario: 還原後回到函式庫預設

- **WHEN** 先以覆寫入口套用低成本參數，再以還原的方式清除覆寫，然後雜湊密碼
- **THEN** 雜湊字串以 `$argon2id$v=19$m=65536,t=3,p=4$` 開頭

### Requirement: 不同參數產生的雜湊彼此都能驗證

驗證 SHALL 依雜湊字串內記錄的參數進行，與目前套用的參數無關；格式不是 argon2 的雜湊 MUST 回傳驗證失敗，而不是丟出例外。

來源：issue #1039 第 4 項方案 B；既有 `PasswordHasher.verify` 對格式錯誤雜湊回 `False` 的行為（system-design T6）。

#### Scenario: 低成本參數產生的雜湊可通過驗證

- **WHEN** 套用低成本參數後雜湊 `Correct-Horse-7`，再以同一個密碼驗證
- **THEN** 驗證結果為通過；以 `Wrong-Horse-7` 驗證則為不通過

#### Scenario: 正式參數產生的雜湊在低成本參數下仍可驗證

- **WHEN** 以函式庫預設參數產生 `Correct-Horse-7` 的雜湊後，套用低成本參數再驗證該雜湊
- **THEN** 驗證結果為通過

#### Scenario: 低成本參數產生的雜湊在還原後仍可驗證

- **WHEN** 套用低成本參數產生 `Correct-Horse-7` 的雜湊後，還原為函式庫預設參數再驗證該雜湊
- **THEN** 驗證結果為通過

#### Scenario: 非 argon2 格式的雜湊驗證失敗

- **WHEN** 以任一組參數驗證 `Correct-Horse-7` 對上字串 `not-a-hash`
- **THEN** 驗證結果為不通過，且不丟出例外

### Requirement: 後端測試行程使用低成本的密碼雜湊參數

後端的單元測試、整合測試（SQLite 與 PostgreSQL 兩輪）與 `redis` 標記的測試 SHALL 在同一個測試行程層設定下以低成本參數雜湊與驗證密碼（時間成本 1、記憶體 8 KiB、平行度 1）；行程結束時 MUST 還原為函式庫預設參數。專門驗證正式預設參數的測試 MUST 在函式庫預設參數下執行，不受這個行程層設定影響。

來源：issue #1039 第 4 項方案 B；testing-agent-rules T4（雙資料庫兩輪）、T6（測試設定不替換本專案模組）。

#### Scenario: 整合測試產生的雜湊使用低成本參數

- **WHEN** 在後端測試行程中，經註冊或建立使用者的端點建立帳號，並讀取該帳號儲存的雜湊
- **THEN** 雜湊字串以 `$argon2id$v=19$m=8,t=1,p=1$` 開頭

#### Scenario: 用低成本參數建立的帳號可以登入

- **WHEN** 在後端測試行程中先建立帳號，再以同一組 Email 與密碼呼叫登入端點
- **THEN** 回應為登入成功；以錯誤密碼登入則回應與既有的登入失敗相同

#### Scenario: 驗證正式預設的測試不受低成本設定影響

- **WHEN** 後端測試行程已套用低成本參數，執行驗證正式預設參數的測試
- **THEN** 該測試在函式庫預設參數下產生的雜湊以 `$argon2id$v=19$m=65536,t=3,p=4$` 開頭，測試結束後行程恢復低成本參數
