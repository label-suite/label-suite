## MODIFIED Requirements

### Requirement: 後端測試在兩種資料庫各跑一輪

CI SHALL 以 SQLite 與 PostgreSQL 各執行一次後端測試，兩輪都包含遷移的升降升，且都排除標了 `redis` 的測試；`redis` 標記的測試由獨立的 `backend-redis` job 執行。PostgreSQL 那一輪被跳過的測試數 MUST 為 0，不為 0 時 MUST 失敗並列出被跳過的測試名；SQLite 那一輪 SHALL 在 job 摘要回報被跳過的測試數。

來源：backend-agent-rules B6、B7；testing-agent-rules T4、T11；clarification Q12；`architecture.mdx` §部署與維運「本機與 CI」。

#### Scenario: PostgreSQL 那一輪有測試被跳過時 CI 失敗

- **WHEN** PR 讓一個標記為 PostgreSQL 的測試在 PostgreSQL 那一輪被跳過（其餘測試全部通過）
- **THEN** CI 的 PostgreSQL job 失敗，輸出列出被跳過的測試名

#### Scenario: SQLite 那一輪回報跳過數

- **WHEN** PR 的後端測試在 SQLite 那一輪全部通過
- **THEN** CI 的 SQLite job 成功，job 摘要寫出該輪被跳過的測試數

#### Scenario: 只在 PostgreSQL 失敗的測試讓 CI 失敗

- **WHEN** PR 加入一個在 SQLite 通過、在 PostgreSQL 失敗的測試
- **THEN** CI 的 PostgreSQL job 失敗，SQLite job 成功

### Requirement: 覆蓋率的量測範圍

後端覆蓋率 SHALL 合併 SQLite、PostgreSQL 與 `backend-redis` 三份的結果，分母只含 `backend/app/`（不含遷移腳本與設定）。前端覆蓋率的分母 SHALL 涵蓋 `frontend/src/` 下所有原始檔，排除產生的呼叫層、測試輔助目錄、測試檔、型別宣告檔與設定檔；未被任何測試載入的原始檔 MUST 以 0% 計入分母。

來源：ADR-007 D2；clarification Q12；testing-agent-rules T10；clarification Q7、Q8。

#### Scenario: 新增未測試的前端檔案時覆蓋率下降

- **WHEN** PR 在 `frontend/src/lib/` 新增一個沒有任何測試 import 的原始檔
- **THEN** 前端 statements 的實測值低於新增前，該檔出現在覆蓋率報告中

#### Scenario: 產物不算進分母

- **WHEN** 檢視前端覆蓋率報告列出的檔案
- **THEN** 沒有 `src/api/generated/` 與 `src/test/` 下的檔案

#### Scenario: 只在 PostgreSQL 走到的分支計入後端覆蓋率

- **WHEN** 一段後端分支只有在 PostgreSQL 那一輪會執行
- **THEN** 合併後的後端覆蓋率報告把該分支標為已覆蓋

## ADDED Requirements

### Requirement: Redis 整合測試在獨立的 backend-redis job 執行

CI SHALL 有一個獨立的 `backend-redis` job，只執行標了 `redis` 的後端測試，起 `redis:7-alpine` service container（主機埠 6380），並設 `TEST_REDIS_URL` 為 `redis://localhost:6380/2`；job 內任何測試被跳過時 MUST 讓 job 失敗。`backend-sqlite` 與 `backend-postgres` MUST 排除標了 `redis` 的測試，仍不起 Redis 或 worker。

來源：clarification Q12；testing-agent-rules T4；ADR-004 D7；登入失敗鎖定的原子計數只有真的 Redis 驗得到（`login-lockout` 「同時送出多筆不能多試」）。

#### Scenario: backend-redis 起 Redis 並指向 6380

- **WHEN** 讀取 `.github/workflows/ci.yml` 的 `backend-redis` job
- **THEN** `services` 有 `redis:7-alpine`，埠對應為主機 6380 到容器 6379，並有 `redis-cli ping` 健康檢查；執行 pytest 的步驟環境變數 `TEST_REDIS_URL` 為 `redis://localhost:6380/2`

#### Scenario: backend-redis 只跑 redis 標記的測試

- **WHEN** 讀取 `backend-redis` 執行 pytest 的步驟
- **THEN** 指令以 `-m redis` 只選 `redis` 標記的測試，產生自己的 JUnit 報告與覆蓋率資料檔

#### Scenario: backend-redis 有測試被跳過就失敗

- **WHEN** `backend-redis` 的 pytest 完成後，JUnit 報告中有任何一個被跳過的測試
- **THEN** 緊接的跳過檢查步驟以非 0 結束，整個 job 失敗

#### Scenario: Redis 連不上時 redis 測試失敗而不是跳過

- **WHEN** 設了 `TEST_REDIS_URL` 但該位址沒有 Redis 在執行，執行 `redis` 標記的測試
- **THEN** 這些測試失敗，不是被跳過

#### Scenario: 兩個既有後端 job 排除 redis 測試

- **WHEN** 讀取 `backend-sqlite` 與 `backend-postgres` 執行 pytest 的步驟
- **THEN** 兩者的指令都排除 `redis` 標記的測試，`services` 都沒有 Redis，且 `backend-postgres` 的「Fail on skipped tests」仍在，不因排除而出現被跳過的測試

### Requirement: backend-redis 與兩個既有後端 job 同條件執行並併入覆蓋率

`backend-redis` SHALL 與 `backend-sqlite`、`backend-postgres` 使用相同的執行條件，並上傳自己的覆蓋率資料；`coverage` job MUST 在三個後端 job 都成功後，合併三份覆蓋率資料。

來源：clarification Q12；testing-agent-rules T4；ADR-004 D7；兩個既有 job 排除 `redis` 測試後，只有 `backend-redis` 跑得到計數服務的 Redis 實作，不合併會拉低覆蓋率基準線。

#### Scenario: 與兩個既有後端 job 同條件執行

- **WHEN** 讀取 `backend-redis` 的 job 層級條件
- **THEN** 條件與 `backend-sqlite`、`backend-postgres` 相同：`changes` 的 `code` 輸出為 `true`，或 `changes` 沒有成功

#### Scenario: 覆蓋率合併包含 backend-redis

- **WHEN** 讀取 `coverage` job
- **THEN** 它等待 `backend-redis` 成功，下載其覆蓋率資料並與 SQLite、PostgreSQL 兩份一起合併；`backend-redis` 失敗時 `coverage` 不執行
