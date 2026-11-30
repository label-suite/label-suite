## ADDED Requirements

### Requirement: Redis 整合測試在獨立的 backend-redis job 執行

CI SHALL 有一個獨立的 `backend-redis` job，只執行標了 `redis` 的後端測試，起 `redis:7-alpine` service container（主機埠 6380），並設 `TEST_REDIS_URL` 為 `redis://localhost:6380/2`；job 內任何測試被跳過時 MUST 讓 job 失敗。`backend-sqlite` 與 `backend-postgres` MUST 排除標了 `redis` 的測試，仍不起 Redis 或 worker。

來源：clarification Q12；testing-agent-rules T6；登入失敗鎖定的原子計數只有真的 Redis 驗得到（`login-lockout` 「同時送出多筆不能多試」）。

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

來源：clarification Q12；testing-agent-rules T6；兩個既有 job 排除 `redis` 測試後，只有 `backend-redis` 跑得到計數服務的 Redis 實作，不合併會拉低覆蓋率基準線。

#### Scenario: 與兩個既有後端 job 同條件執行

- **WHEN** 讀取 `backend-redis` 的 job 層級條件
- **THEN** 條件與 `backend-sqlite`、`backend-postgres` 相同：`changes` 的 `code` 輸出為 `true`，或 `changes` 沒有成功

#### Scenario: 覆蓋率合併包含 backend-redis

- **WHEN** 讀取 `coverage` job
- **THEN** 它等待 `backend-redis` 成功，下載其覆蓋率資料並與 SQLite、PostgreSQL 兩份一起合併；`backend-redis` 失敗時 `coverage` 不執行
