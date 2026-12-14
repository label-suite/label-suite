# Spec Delta

## MODIFIED Requirements

### Requirement: 後端 lint、格式與型別檢查在 CI 執行

CI SHALL 對整個 `backend/` 執行 lint 與格式檢查，對 `backend/app` 與 `backend/tests/support` 執行嚴格型別檢查；任一項有違規 MUST 讓該 job 失敗。lint 的文件註解規則 SHALL 只約束 `backend/app`：公開的模組、類別、函式與方法缺文件註解，或文件註解的 `Args:` 段漏列參數，MUST 讓 lint 失敗；私有 helper（名稱以 `_` 開頭、不是 `__x__` 形式的特殊方法）、公開類別的建構子本身，以及 `backend/tests`、`backend/alembic` 底下的程式 MUST NOT 因文件註解而失敗。在 `backend/` 不帶嚴格參數執行的型別檢查 SHALL 與 CI 的嚴格型別檢查判定相同。

來源：backend-agent-rules B2；testing-agent-rules T4、T9；infra-compose-e2e-ci clarification Q4（取代 #504 Q6）；issue #524 工作項 1 至 3；backend-strict-docstrings clarification Q1、Q2、Q3、Q6；issue #1049 工作項 3（clarification Q6）。

#### Scenario: 後端型別錯誤時 CI 失敗

- **WHEN** PR 在後端加入一個回傳型別與宣告不符的函式
- **THEN** CI 的後端 job 在型別檢查那一步失敗

#### Scenario: 後端格式不符時 CI 失敗

- **WHEN** PR 在後端加入一個未依格式化工具排版的檔案
- **THEN** CI 的後端 job 在格式檢查那一步失敗

#### Scenario: 公開介面缺 docstring 時 CI 失敗

- **WHEN** PR 在 `backend/app` 加入一個沒有文件註解的公開函式（或公開類別裡一個沒有文件註解的公開方法），其餘檢查都通過
- **THEN** CI 的後端 job 在 lint 那一步失敗，輸出列出該函式或方法所在的檔名與行號

#### Scenario: 文件註解漏列參數時 CI 失敗

- **WHEN** PR 在 `backend/app` 加入一個有兩個參數的公開函式，它的文件註解有 `Args:` 段但只描述其中一個參數
- **THEN** CI 的後端 job 在 lint 那一步失敗，輸出指出漏列的參數名

#### Scenario: 私有 helper 與建構子不需要 docstring

- **WHEN** PR 在 `backend/app` 加入一個名稱以 `_` 開頭、沒有文件註解的函式，以及一個有類別文件註解、但建構子沒有文件註解的公開類別，其餘程式都符合規則
- **THEN** CI 的後端 job 的 lint 那一步通過

#### Scenario: 測試與遷移腳本不受文件註解規則約束

- **WHEN** PR 在 `backend/tests` 加入一個沒有文件註解的測試函式，並在 `backend/alembic` 底下加入一個沒有文件註解的模組，其餘程式都符合規則
- **THEN** CI 的後端 job 的 lint 那一步通過

#### Scenario: 型別檢查範圍是 backend/app

- **WHEN** PR 只在 `backend/tests/unit` 加入一個缺型別標註的輔助函式
- **THEN** CI 的後端 job 的型別檢查那一步通過；同一個函式放進 `backend/app` 時，型別檢查那一步失敗

#### Scenario: 型別檢查也涵蓋 backend/tests/support

- **WHEN** PR 只在 `backend/tests/support` 加入一個缺型別標註的輔助函式，其餘程式都符合規則
- **THEN** CI 的後端 job 在型別檢查那一步失敗，輸出指出該檔與行號
- **AND** 本 change 合併時的 `backend/app` 與 `backend/tests/support` 型別檢查零錯誤

#### Scenario: 本機不帶嚴格參數的型別檢查與 CI 一致

- **WHEN** `backend/app` 或 `backend/tests/support` 有一個缺型別標註的公開函式，開發者在 `backend/` 對 `app` 與 `tests/support` 執行不帶嚴格參數的型別檢查
- **THEN** 檢查失敗，回報的錯誤與 CI 嚴格型別檢查回報的相同

#### Scenario: 本機提交前的型別檢查涵蓋測試支援

- **WHEN** 開發者只暫存 `backend/tests/support` 底下一個有型別錯誤的檔案並提交
- **THEN** 提交前的檢查對該檔執行嚴格型別檢查並擋下提交；只暫存 `backend/tests/unit` 底下的檔案時，提交前的檢查不對它執行型別檢查

### Requirement: 後端測試在兩種資料庫各跑一輪

CI SHALL 以 SQLite 與 PostgreSQL 各執行一次後端測試，兩輪都包含遷移的升降升，且都排除標了 `redis` 或 `lint` 的測試；`redis` 標記的測試由獨立的 `backend-redis` job 執行，`lint` 標記的測試由後端架構 lint 那一步執行。PostgreSQL 那一輪被跳過的測試數 MUST 為 0，不為 0 時 MUST 失敗並列出被跳過的測試名；SQLite 那一輪 SHALL 在 job 摘要回報被跳過的測試數。

來源：backend-agent-rules B6、B7；testing-agent-rules T1、T3、T4、T11；clarification Q12；`architecture.mdx` §部署與維運「本機與 CI」；issue #1049 工作項 2（clarification Q2、Q3）。

#### Scenario: PostgreSQL 那一輪有測試被跳過時 CI 失敗

- **WHEN** PR 讓一個標記為 PostgreSQL 的測試在 PostgreSQL 那一輪被跳過（其餘測試全部通過）
- **THEN** CI 的 PostgreSQL job 失敗，輸出列出被跳過的測試名

#### Scenario: SQLite 那一輪回報跳過數

- **WHEN** PR 的後端測試在 SQLite 那一輪全部通過
- **THEN** CI 的 SQLite job 成功，job 摘要寫出該輪被跳過的測試數

#### Scenario: 只在 PostgreSQL 失敗的測試讓 CI 失敗

- **WHEN** PR 加入一個在 SQLite 通過、在 PostgreSQL 失敗的測試
- **THEN** CI 的 PostgreSQL job 失敗，SQLite job 成功

#### Scenario: 兩個資料庫輪不收集架構 lint 的測試

- **WHEN** 讀取 `backend-sqlite` 與 `backend-postgres` 兩輪的 JUnit 報告
- **THEN** 兩份報告都沒有 `backend/tests/lint/` 底下的測試案例
- **AND** 兩輪的測試案例數，各等於同一個 commit 不排除 `lint` 標記時收集到的數目減去 `lint` 標記的測試數

## ADDED Requirements

### Requirement: 後端架構 lint 在 CI 以獨立步驟執行一次

架構靜態檢查（以讀原始碼判定的檢查與它們的違規樣本測試）SHALL 放在 `backend/tests/lint/`，該目錄的每個測試 SHALL 自動帶 `lint` 標記。`backend-sqlite` SHALL 在匯入契約檢查之後，以單一行程只執行 `lint` 標記的測試一次，受與其他檢查相同的通過紀錄控制；任一測試失敗 MUST 讓 job 失敗。`backend-postgres` 與 `backend-redis` MUST NOT 執行它們。本機 `check` MUST 有逐字相同的一步。

來源：testing-agent-rules T1、T3、T9；backend-agent-rules B16；agent-rules R8；issue #1049 工作項 2（clarification Q2、Q3）。

#### Scenario: 架構檢查有違規時 lint 步驟失敗

- **WHEN** PR 讓帳號模組的某個 service 直接設定帳號欄位，其餘程式都符合規則
- **THEN** `backend-sqlite` 的後端架構 lint 那一步失敗，輸出含該違規與 `AccountWriteGate.enter`；兩個資料庫的測試輪不會因此失敗

#### Scenario: lint 步驟的位置與執行條件

- **WHEN** 讀取 `.github/workflows/ci.yml` 的 `backend-sqlite` job
- **THEN** 後端架構 lint 那一步緊接在匯入契約檢查之後、SQLite 測試之前，指令只選 `lint` 標記的測試、停用平行外掛、不帶覆蓋率參數，條件與 lint、型別檢查等步驟相同（通過紀錄命中時略過）
- **AND** `backend-postgres` 與 `backend-redis` 沒有執行 `lint` 標記測試的步驟

#### Scenario: lint 目錄的測試自動帶標記

- **WHEN** 在 `backend/tests/lint/` 新增一個沒有寫任何標記的測試檔
- **THEN** 以 `lint` 標記選測試時會收集到它，以兩個資料庫輪的選擇收集時不會收集到它

#### Scenario: 帳號入口的架構檢查都在 lint 步驟執行

- **WHEN** 在同一個 commit 以後端架構 lint 那一步的指令執行
- **THEN** 收集到的測試恰好是 `backend/tests/lint/` 底下帳號寫入入口三個架構檢查測試檔的全部測試，全部通過
- **AND** `backend/tests/unit/` 底下不再有這三個檔，也不再有它們的反例樣本目錄
- **AND** 搬移本身不增減測試：收集數等於搬移之前這三個檔的測試數，加上本 change 為撤銷方法新增的檢查樣本數

#### Scenario: 本機 check 與 CI 的 lint 指令逐字相同

- **WHEN** 比對 `pnpm run check` 的後端架構 lint 那一步與 `backend-sqlite` 的同名步驟
- **THEN** 兩邊的指令與參數逐字相同
