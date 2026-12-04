# Spec Delta

## ADDED Requirements

### Requirement: 兩個資料庫 job 平行執行後端測試

CI 的 `backend-sqlite` 與 `backend-postgres` SHALL 以多個行程平行執行後端測試，行程數 SHALL 依 runner 的 CPU 數決定；平行執行選到的測試 MUST 與單一行程執行相同（仍排除 `redis` 標記的測試）。`backend-redis` SHALL 維持單一行程。本機 `check` 的 SQLite、PostgreSQL 兩輪 MUST 使用與這兩個 job 逐字相同的指令。

來源：issue #938 §任務項目第 1 條；#936 調查結論 §方案比較 A 與維護者裁定（2026-12-04）；testing-agent-rules T4、T9；backend-agent-rules B7。

#### Scenario: 兩個資料庫 job 依 CPU 數決定行程數

- **WHEN** 讀取 `.github/workflows/ci.yml` 中 `backend-sqlite` 與 `backend-postgres` 執行 pytest 的步驟
- **THEN** 兩者的指令都帶 `-n auto`，並仍帶 `-m "not redis"`、`--cov=app --cov-branch` 與各自的 `--junitxml` 路徑

#### Scenario: backend-redis 不平行執行

- **WHEN** 讀取 `backend-redis` 執行 pytest 的步驟
- **THEN** 指令沒有 `-n` 參數並以 `-p no:xdist` 停用平行外掛，仍以 `-m redis` 只選 `redis` 標記的測試；`backend-redis` 的 workflow、job 與步驟都不設 `PYTEST_ADDOPTS`

#### Scenario: check 的 Redis 輪不受呼叫者的 PYTEST_ADDOPTS 影響

- **WHEN** 呼叫 `pnpm run check` 的 shell 設了 `PYTEST_ADDOPTS="-n auto"` 與 `TEST_REDIS_URL`
- **THEN** Redis 輪的 pytest 拿不到這個 `PYTEST_ADDOPTS`，指令帶 `-p no:xdist`，以單一行程執行

#### Scenario: 平行與單一行程選到相同的測試

- **WHEN** 在同一個 commit 以 SQLite 那一輪的選擇分別以平行與單一行程各執行一次
- **THEN** 兩份 JUnit 報告的測試案例名稱集合相同，被跳過的測試名稱集合也相同

#### Scenario: check 的兩輪與 CI 指令逐字相同

- **WHEN** 比對 `pnpm run check` 的 SQLite、PostgreSQL 兩輪 pytest 指令與 `backend-sqlite`、`backend-postgres` 的 pytest 步驟
- **THEN** 兩邊的指令與參數逐字相同，都含 `-n auto`

### Requirement: 平行執行時每個行程的測試資料庫互不共用

平行執行且設了 `TEST_DATABASE_URL` 時，每個行程 SHALL 使用以該 URL 的資料庫名加上行程代號命名的資料庫，並在整個行程期間持有以該名稱為鍵的 advisory lock；持鎖後建立資料庫、在註解寫上本測試套件的標記，結束時刪除後才釋放鎖。取不到鎖，或同名資料庫沒有標記時，該行程 MUST 失敗並說明原因，MUST NOT 刪除或建立資料庫；帶標記且無人持鎖的同名資料庫 SHALL 刪除重建。測試 MUST NOT 在其他資料庫建立、修改或刪除物件；無法建立時 MUST 失敗，MUST NOT 以跳過代替。未平行執行時 SHALL 直接使用 `TEST_DATABASE_URL` 的資料庫。SQLite 那一輪每個測試 SHALL 使用自己暫存目錄下的資料庫檔。

來源：issue #938 §任務項目第 2 條；testing-agent-rules T4、T5（共用同一個 test DB 的測試同時只跑一個行程、不清掉別人的資料）；backend-agent-rules B7。

#### Scenario: 每個行程連到自己的資料庫

- **WHEN** `TEST_DATABASE_URL` 的資料庫名為 `postgres`，以 4 個行程平行執行 PostgreSQL 那一輪
- **THEN** 行程 `gw0` 到 `gw3` 的測試分別連到 `postgres_gw0` 到 `postgres_gw3`，沒有兩個行程連到同一個資料庫

#### Scenario: 一輪結束後不留下行程資料庫

- **WHEN** PostgreSQL 那一輪平行執行完畢（不論測試通過或失敗）
- **THEN** 伺服器上沒有任何 `postgres_gw` 開頭的資料庫，`postgres` 資料庫的資料表清單（包含有無 `alembic_version`）與這一輪開始前相同

#### Scenario: 上次中斷留下的同名資料庫被重建

- **WHEN** 伺服器上已有一個帶著本測試套件標記與一張資料表 `leftover` 的 `postgres_gw0`（上次執行被中斷留下），沒有任何一輪持有它的鎖，再平行執行 PostgreSQL 那一輪
- **THEN** 行程 `gw0` 的測試在重新建立的 `postgres_gw0` 上執行，執行期間該資料庫沒有 `leftover` 資料表，這一輪通過

#### Scenario: 沒有標記的同名資料庫不被刪除

- **WHEN** 伺服器上已有一個沒有本測試套件標記的 `postgres_gw0`，其中有一張資料表與三筆資料，平行執行 PostgreSQL 那一輪
- **THEN** 行程 `gw0` 的測試全部失敗，輸出指出 `postgres_gw0` 沒有標記；這一輪結束後 `postgres_gw0` 仍存在，資料表與三筆資料都沒有改變

#### Scenario: 同名資料庫正被另一輪持有時失敗而不動它

- **WHEN** 同一台伺服器上另一輪測試的行程 `gw0` 正持有 `postgres_gw0` 的鎖（即使它此刻沒有連到 `postgres_gw0`），平行執行 PostgreSQL 那一輪
- **THEN** 這一輪的行程 `gw0` 測試全部失敗，輸出指出另一輪正在使用 `postgres_gw0`；`postgres_gw0` 沒有被刪除或重建，另一輪照常通過

#### Scenario: 不動其他資料庫

- **WHEN** 伺服器上另有一個資料庫 `other_db`，其中有一張資料表與三筆資料，平行執行 PostgreSQL 那一輪
- **THEN** 這一輪結束後 `other_db` 仍存在，資料表結構與三筆資料都沒有改變

#### Scenario: 帳號不能建立資料庫時失敗而不是跳過

- **WHEN** `TEST_DATABASE_URL` 的帳號沒有建立資料庫的權限，平行執行 PostgreSQL 那一輪
- **THEN** 指令以非 0 結束，輸出指出無法建立的資料庫名與權限不足；JUnit 報告沒有任何被跳過的測試

#### Scenario: 資料庫名稱超過長度上限時失敗

- **WHEN** `TEST_DATABASE_URL` 的資料庫名長到加上行程代號後超過 PostgreSQL 識別字的 63 位元組上限，平行執行 PostgreSQL 那一輪
- **THEN** 指令以非 0 結束，輸出指出名稱過長與該資料庫名，沒有建立任何資料庫

#### Scenario: 未平行執行時沿用原資料庫

- **WHEN** 設了 `TEST_DATABASE_URL`（資料庫名 `postgres`），不帶平行參數執行後端測試
- **THEN** 測試連到 `postgres` 資料庫本身，伺服器上沒有建立任何 `postgres_gw` 開頭的資料庫

#### Scenario: SQLite 那一輪每個測試使用自己的檔案

- **WHEN** 平行執行 SQLite 那一輪
- **THEN** 每個測試的 SQLite 資料庫檔位於該測試自己的暫存目錄下，沒有兩個測試開啟同一個資料庫檔

### Requirement: 平行執行下測試報告與覆蓋率照常產出

平行執行時，兩個資料庫 job SHALL 各產生一份涵蓋所有行程結果的 JUnit 報告與一份覆蓋率資料檔，路徑與 artifact 名稱不變；跳過檢查 SHALL 照舊（PostgreSQL 輪任何 skipped 即失敗、SQLite 輪在 job 摘要回報數字）；最慢 30 個階段的清單 SHALL 照舊印在 job log。`coverage` job 合併後的後端覆蓋率 MUST 與同一個 commit 單一行程執行的結果相差不超過基準檔的容許誤差。

來源：issue #938 §任務項目第 4 條；testing-agent-rules T10、T11；主規格本檔「後端測試在兩種資料庫各跑一輪」「覆蓋率的量測範圍」。

#### Scenario: JUnit 報告涵蓋所有行程

- **WHEN** `backend-postgres` 平行執行完畢
- **THEN** `backend/test-results/junit-postgres.xml` 只有一份，其中的測試案例數等於該輪收集到的測試數，並以 `junit-backend-postgres` 上傳

#### Scenario: 平行執行下 PostgreSQL 輪有跳過仍讓 job 失敗

- **WHEN** 平行執行的 PostgreSQL 那一輪中，任一行程有一個測試被跳過（其餘全部通過）
- **THEN** 「Fail on skipped tests」步驟以非 0 結束並列出該測試名，整個 job 失敗

#### Scenario: 平行執行下 SQLite 輪回報跳過數

- **WHEN** 平行執行的 SQLite 那一輪全部通過
- **THEN** job 摘要寫出該輪被跳過的測試數，數字等於同一個 commit 單一行程執行時的跳過數

#### Scenario: 每個 job 只上傳一份覆蓋率資料檔

- **WHEN** `backend-sqlite` 平行執行完畢
- **THEN** `backend/.coverage.sqlite` 存在並以 `coverage-backend-sqlite` 上傳，`coverage` job 的合併步驟以原指令成功

#### Scenario: 平行與單一行程的後端覆蓋率一致

- **WHEN** 在同一個 commit 以平行與單一行程各跑一次兩個資料庫 job 與 `backend-redis`，各自合併後端覆蓋率
- **THEN** 兩個合併後的後端百分比相差不超過 `coverage-baseline.json` 的容許誤差

#### Scenario: 慢測試清單照常印出

- **WHEN** 檢視平行執行的 `backend-sqlite` 或 `backend-postgres` 的測試步驟 log
- **THEN** log 有最慢階段的清單，列出 30 筆

### Requirement: 測試結果不受行程數與分配順序影響

後端測試 SHALL 在任何行程數與測試分配下都得到相同結果；平行下不穩的測試 MUST 修測試本身的隔離，MUST NOT 以失敗重跑、把測試排除在平行之外或固定分配到同一個行程來掩蓋。

來源：issue #938 §任務項目第 3 條；testing-agent-rules T5、T11（不得為了讓 CI 變綠而關規則或加 skip）。

#### Scenario: 不同行程數結果相同

- **WHEN** 在同一個 commit 對 SQLite 與 PostgreSQL 兩輪各以 2 個行程、4 個行程與依 CPU 數決定的行程數執行
- **THEN** 每一次都全部通過，測試數與跳過數都與單一行程執行相同

#### Scenario: 不以重跑或排除平行掩蓋不穩

- **WHEN** 讀取 `backend/pyproject.toml`、`backend/tests/` 與 `.github/workflows/ci.yml`
- **THEN** 沒有失敗重跑的設定或套件，沒有把測試固定到單一行程或排除在平行執行之外的標記
