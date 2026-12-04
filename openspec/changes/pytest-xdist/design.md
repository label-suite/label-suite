# Design

## Context

動機見 proposal.md §Why；時間分布見 #936 調查結論 §時間花在哪（第 1、5、6 點）。

和本設計有關的現況：

- `.github/workflows/ci.yml` 的 `backend-sqlite`、`backend-postgres` 以 `uv run pytest -m "not redis" --cov=app --cov-branch --junitxml=test-results/junit-<db>.xml` 依序執行，`PYTEST_ADDOPTS=--durations=30`，`COVERAGE_FILE` 分別是 `.coverage.sqlite`、`.coverage.postgres`；之後 `scripts/check-junit-skips.mjs` 讀 JUnit 檢查跳過，覆蓋率檔與 JUnit 各自上傳。`coverage` job 以 `uv run coverage combine .coverage.sqlite .coverage.postgres .coverage.redis` 合併。`scripts/check.mjs` 的第 11、12 步逐字使用同一組指令，`scripts/tests/check.test.mjs` 與 `scripts/tests/ci-workflow.test.mjs`（C4）把字串鎖住。
- `backend/tests/conftest.py` 在 import 時把 `TEST_DATABASE_URL` 讀成模組常數；`db_engine`、`make_test_settings`、`make_test_database_settings` 都用它，另有多個測試模組 `from tests.conftest import TEST_DATABASE_URL`（例如 `test_audit_events_schema.py`、`test_sync_engine.py`）。SQLite 的資料庫檔在每個測試的 `tmp_path` 下。
- PostgreSQL 輪目前所有測試共用 `TEST_DATABASE_URL` 指向的同一個資料庫，所以 `backend/tests/integration/conftest.py` 的 `clear_accounts`、`reset_matrix`、`reset_audit_schema` 會在測試前後清空共用的表，`test_migrations.py` 會把整個資料庫降到 `base` 再升回來。這些作法只在「同一時間只有一個行程用這個資料庫」時成立（testing-agent-rules T5 正例「共用同一個 test DB 的測試同時只跑一個行程」）。
- `backend/pyproject.toml` 的 `[tool.coverage.run]` 是 `source = ["app"]`、`branch = true`、`concurrency = ["greenlet", "thread"]`。
- GitHub 的 `ubuntu-latest` runner 有 4 個 vCPU。

## Goals / Non-Goals

**Goals:**

- 兩個資料庫 job 平行執行，PostgreSQL 輪各行程的資料庫完全分開，結果與單一行程相同（specs「兩個資料庫 job 平行執行後端測試」「平行執行時每個行程的測試資料庫互不共用」）。
- JUnit、跳過檢查、慢測試清單、覆蓋率合併不改下游腳本與 `coverage` job 就能照常運作（specs「平行執行下測試報告與覆蓋率照常產出」）。
- 平行下不穩的測試全部找出並修正（specs「測試結果不受行程數與分配順序影響」）。

**Non-Goals:**

- #936 的方案 B～H（測試用 argon2 參數、operationId 檢查快取、migration 範本、hooks 路徑條件、可注入逾時、e2e 分片、sysmon 覆蓋率）。維護者裁定平行化後仍超過目標再評估。
- `backend-redis` 平行化（見 D9）。
- 不改 `backend/app/`、`scripts/check-junit-skips.mjs`、`scripts/check-coverage.mjs` 與 `coverage` job。
- 不改 `openspec/config.yaml` apply 指引中的單一行程指令：不帶 `-n` 仍是合法的執行方式（D4 的退路），那幾行描述的是測試的選擇條件，不是 CI 的逐字指令。

## Decisions

### D1 平行參數寫在指令上，不寫進 `addopts`

`-n auto` 只加在 `backend-sqlite`、`backend-postgres` 的 pytest 指令與 `scripts/check.mjs` 對應的兩步。

- 替代方案：寫進 `[tool.pytest.ini_options].addopts`。這樣 `backend-redis` 與開發者單跑一個測試檔也會變成平行，`backend-redis` 還得另加 `-p no:xdist` 或 `-n 0` 抵銷；而且 CI 指令看不出它是平行的，`ci-workflow.test.mjs` 也鎖不到。
- 理由：平行與否是 job 的選擇，放在 job 的指令上最直接；`workspace-commands`「check 依固定順序執行與 CI 相同的自查」要求兩邊逐字相同，寫在指令上才比得出來。

### D2 行程數用 `-n auto`，不固定 `-n 4`

- `-n auto` 在沒有 `psutil` 時取邏輯 CPU 數，在 4 vCPU 的 runner 上就是 4 個行程；本機依機器核心數調整。
- 替代方案：固定 `-n 4`。CI 上結果相同，但本機核心多的機器用不滿、核心少的機器會超賣；runner 規格改變時也要回頭改數字。
- 取捨：本機核心多時 PostgreSQL 連線數會跟著變多，見 §Risks 第 1 點。

### D3 分配模式維持預設的 `load`

- `--dist load` 依空閒程度逐一派發測試，負載最平均。#936 的量測顯示時間是平均分散在三千多個測試上的固定成本（§時間花在哪第 1 點），不是集中在少數檔案，按測試派發最能攤平。
- 替代方案：`--dist loadfile`／`loadscope` 把同一檔或同一模組的測試綁在同一個行程。好處是 `scope="module"` 的 fixture 每個模組只建一次；壞處是大檔（帳號整合測試約 700 個）會拖成長尾。另一個理由是它會掩蓋同一模組內測試之間的順序依賴，正好違反 D7 的修正規則。
- 結果：`scope="module"` 的 fixture（例如 `test_audit_events_schema.py`、`test_audit_recorder.py`、`test_trusted_proxy.py`）會在收到該模組測試的每個行程各建一次。只要測試彼此獨立（T5），這只影響時間、不影響正確性；依賴順序的測試由 D7 修掉。

### D4 PostgreSQL 每個行程一個資料庫，名稱是「基底資料庫名_行程代號」

- **命名**：pytest-xdist 會在 worker 行程 import conftest 之前設好環境變數 `PYTEST_XDIST_WORKER`（`gw0`、`gw1`…）。`backend/tests/conftest.py` 在 import 時：
  - 把原本的 URL 另存成基底 URL；
  - 有 `PYTEST_XDIST_WORKER` 時，把模組常數 `TEST_DATABASE_URL` 換成同一台伺服器、資料庫名改為 `<基底資料庫名>_<行程代號>` 的 URL（例：`postgres` → `postgres_gw0`）；
  - 沒有時沿用原值。
    這樣所有 `from tests.conftest import TEST_DATABASE_URL` 的模組與 `make_test_settings`、`make_test_database_settings` 不必修改，就會連到自己行程的資料庫。命名與驗證寫成純函式，放在 `backend/tests/support/database.py`（T1：跨模組的支援函式放 `backend/tests/support/`）。
- **名稱檢查**：組出的名稱必須只含英數字與底線、且不超過 63 位元組（PostgreSQL 識別字上限），否則在建立任何資料庫之前就失敗並印出名稱與原因。不截斷，因為截斷可能讓兩個行程撞名。
- **生命週期**：`backend/tests/conftest.py` 加一個 `scope="session"`、`autouse=True` 的 fixture，只在「有 `PYTEST_XDIST_WORKER` 且有 `TEST_DATABASE_URL`」時動作（SQLite 輪與不平行時直接 `yield`）。它以 AUTOCOMMIT 連到基底 URL，執行 `backend/tests/support/database.py` 的 `owned_worker_database`：
  1. 開一條連到基底資料庫的專用連線，`SELECT pg_try_advisory_lock(<鍵>)`，鍵是由資料庫名稱算出的固定 64 位元整數（`worker_database_lock_key`，blake2b 雜湊）。取不到鎖表示另一輪正擁有這個名稱，拋錯說明另一輪正在使用它，不刪除也不建立任何資料庫。這條連線與鎖保留到整個行程結束；只看「有沒有連線連到該資料庫」不夠，因為另一輪的行程可能此刻剛好沒有連線，卻會在結束時刪掉它；
  2. 持有鎖之後，同名資料庫已存在時讀它的資料庫註解。不等於固定標記 `label-suite pytest-xdist worker database; safe to drop` 的，拋錯並指出名稱、**不刪除**（名稱可預測，可能是別人的資料庫）；帶著標記的是失去擁有者的殘留（擁有者已不持有鎖），以 `DROP DATABASE "<名稱>" WITH (FORCE)` 刪除，連同它殘留的連線；
  3. `CREATE DATABASE "<名稱>"`，接著 `COMMENT ON DATABASE "<名稱>" IS '<標記>'`；
  4. `yield`；
  5. 仍持有鎖時執行 `DROP DATABASE IF EXISTS "<名稱>" WITH (FORCE)`，接著釋放鎖並關閉連線。
     連基底 URL 只為了下這幾道指令，不在基底資料庫裡建立任何物件；`DROP` 只會對 `<基底資料庫名>_gw<數字>` 這個格式、且帶著標記的名稱下，不會碰到其他資料庫。xdist 的控制行程不執行測試，也不跑 session fixture，所以只有 worker 會建庫。`WITH (FORCE)` 需要 PostgreSQL 13 以上，CI 與 local-development 都用 `postgres:16`。
- **失敗時的行為**：建庫失敗（例如帳號沒有 CREATEDB 權限）時，讓 fixture 拋出錯誤，使該行程所有測試記為 error，不呼叫 `pytest.skip`，所以 PostgreSQL 輪不會出現「0 失敗但有跳過」。
- **替代方案**：
  - 同一個資料庫、每個行程一個 schema（`search_path`）：`alembic_version`、觸發器、`test_db_comments_postgres.py` 都假設在 `public`，要改的地方多，也更容易漏。
  - 名稱加 `testrun_uid`，讓每次執行都是新名字：同一台伺服器上兩個同時執行的測試不會撞名，但被中斷的執行會留下名字無法預測的資料庫，越積越多。目前兩個同時執行的測試共用基底資料庫，本來就會互相干擾，所以以行程代號命名不會比現況更差，而且下一次執行會自動清掉殘留。
  - 範本資料庫（`CREATE DATABASE … TEMPLATE`）：屬於 #936 方案 D，本次不做。
- **驗證方式**：命名與名稱檢查由 unit 測試 `backend/tests/unit/test_parallel_test_database.py` 驗。「連到自己行程的資料庫」由 integration 測試 `backend/tests/integration/test_parallel_test_database.py` 驗（`postgres` 標記，查 `current_database()`，與行程代號比對）；同一檔也以隨機編號的 `<基底>_gw<n>` 直接驗 `owned_worker_database`：建立後帶標記、結束後刪除，沒有標記或帶其他註解的同名資料庫被保留且拋錯，帶標記的殘留（即使還有殘留連線）被重建，另一個擁有者持有鎖時第二個擁有者拋錯且第一個的資料庫不受影響（即使第一個此刻沒有連到它），鎖釋放後下一個擁有者能取得同名資料庫。「一輪結束不留資料庫」「不動其他資料庫」「沒有建庫權限時失敗」「上次的殘留被重建」「名稱過長失敗」這五個 Scenario 屬於整輪執行的結果，pytest 自己測不到，改由 tasks 2.3 以實際指令驗證並把輸出附進回報。

### D5 覆蓋率交給 pytest-cov 的 xdist 支援，`coverage` job 不動

- pytest-cov 在 xdist 下讓每個 worker 寫自己的資料檔，控制行程在結束時合併成 `COVERAGE_FILE` 指定的那一份（`.coverage.sqlite`、`.coverage.postgres`），所以上傳路徑、`coverage combine` 指令與 `check-coverage.mjs` 都不變。`concurrency = ["greenlet", "thread"]` 在每個 worker 內照常生效。
- 替代方案：改用 `coverage run --parallel-mode` 再手動合併。多一步，也偏離 `check` 與 CI 共用的指令形式。
- 驗證：spec「平行與單一行程的後端覆蓋率一致」，在 tasks 5.1 以同一個 commit 的平行與單一行程結果比對。

### D6 JUnit 與 `--durations` 不需改動

- xdist 下 `--junitxml` 由控制行程彙整，輸出一份檔案，`<skipped>` 元素的格式與單一行程相同，所以 `check-junit-skips.mjs` 照常運作。
- `PYTEST_ADDOPTS=--durations=30` 保留。各 worker 回報的每個階段都帶耗時，控制行程照樣列出最慢的 30 個。平行之後，測試耗時加總不再等於 job 時間，所以量測（D10）以 job 時間為準，JUnit 的耗時只用來找慢測試。

### D7 平行不穩的測試：怎麼找、怎麼修

**找**（tasks 2.1、2.2）：

1. **靜態盤點** `backend/tests/**`，逐項記錄位置與判斷：
   - 固定或預先探測的 port：`free_port()` 會先探測一個空的 port 再交給 uvicorn，兩個 worker 之間可能撞到同一個 port；
   - 不經 `monkeypatch` 直接寫 `os.environ`；
   - 模組層級的可變狀態，以及會改內容的 `scope="module"`、`scope="session"` fixture；
   - 寫到 `tmp_path` 以外的檔案（`BACKEND_DIR`、repo 根目錄、固定路徑）；
   - 依賴同模組其他測試先跑的測試，特別是 `loop_scope="module"` 的模組。
2. **動態驗證**：
   - SQLite、PostgreSQL 兩輪各以 `-n 2`、`-n 4`、`-n auto` 執行，`-n auto` 連跑 3 次；
   - 每次的 JUnit 測試案例集合、跳過集合都和單一行程的基準比對；
   - 出現失敗或集合不同就追到根因。

**修**：一律修測試本身的隔離，依 T5 的正例（`tmp_path`、`monkeypatch`、每個測試自己準備、自己清理、固定時鐘）。不加失敗重跑的套件或設定，不用 `xdist_group`，也不把測試標成只能單一行程跑（spec「測試結果不受行程數與分配順序影響」）。`free_port()` 撞 port 屬於測試基礎設施的競態，正確的修法是在 uvicorn 綁定失敗時換一個 port 重新啟動行程，而不是重跑測試。

**停下回報的條件**：如果修正需要改 `backend/app/` 的行為，或某個測試本質上只能獨佔一項外部資源，就停下來回報，不自行開例外。

### D8 `check.mjs` 與 C 系列測試同步

- `scripts/check.mjs` 第 11、12 步的指令改成與 CI 逐字相同（加 `-n auto`）；第 13 步（Redis）加 `-p no:xdist` 並拿掉 `PYTEST_ADDOPTS`，見 D9。
- `scripts/tests/check.test.mjs` 鎖住的指令字串、`scripts/tests/ci-workflow.test.mjs` C4 的 pytest 正規式都一起更新。C4 另加一個斷言：`backend-redis` 的指令沒有 `-n`。
- `PG_SKIP_MESSAGE` 與跳過檢查的流程不變。

### D9 `backend-redis` 維持單一行程

`redis` 標記的測試共用 `TEST_REDIS_URL` 的同一個 DB index（`/2`），登入鎖定的計數鍵也在同一處。要平行，就得像 D4 那樣每個行程分一個 index 並各自清理。這些測試數量少，job 也不在瓶頸上（#936 §CI 現況），本次不做。

單一行程要明確保證，不能只靠「指令沒寫 `-n`」：呼叫者 shell 的 `PYTEST_ADDOPTS=-n auto` 會被 pytest 讀進去。所以 `backend-redis` 與 `check.mjs` 第 13 步的指令都帶 `-p no:xdist`（寫在 `-m redis` 之後，文件引用的 `uv run pytest -m redis` 前綴不變），`check.mjs` 第 13 步再把 `PYTEST_ADDOPTS` 從環境拿掉，和 CI 那一步不設它一致；C4 斷言 workflow、job、步驟三層都不設 `PYTEST_ADDOPTS`（PR #939 審查）。

### D10 量測

PR 的 CI 跑完後，用 `gh run view <run-id> --json jobs` 讀 `backend-sqlite`、`backend-postgres` 與整次 run 的時間，和 run 47263237475（backend-postgres 17 分、backend-sqlite 11 分）並列比較。同時記下兩輪的測試數、跳過數（取自 `junit-backend-*`），以及 `coverage` job 的後端百分比，以留言記在 #938。

目標是程式類 PR 的整次 CI 在 10～12 分。沒有達到時只記錄並回報維護者，不自行開始方案 B～F。

### D11 文件

testing-agent-rules 的 T4、T5、T9 檢查方式，backend-agent-rules B7 的檢查方式，以及 local-development §跑測試，都改寫成實際的平行指令與「每個行程一個資料庫、帳號需要建庫權限」的前提。

T5 的「檢查方式：待建置」改成：平行執行已在 CI 跑（`-n auto`）；「只清自己的資料」仍靠審查。T5 正例「共用同一個 test DB 的測試同時只跑一個行程」維持原意，補充平行時由每個行程一個資料庫來滿足。各文件結尾的決策紀錄各加一列。

## Risks / Trade-offs

- [本機核心多時 PostgreSQL 連線數超過 `max_connections`（預設 100）] → 每個測試在結束時 dispose 自己的 engine，同一時間每個行程通常只開 1～2 條連線。tasks 2.2 在 10 核的開發機上以 `-n auto` 實跑確認；若出現 `too many clients`，停下回報（是否限制本機行程數要維護者決定），不自行改指令。
- [資源競爭讓固定等待的測試（鎖定逾時、健康檢查逾時，#936 §時間花在哪第 7 點）在 4 個行程下變慢或逾時] → D7 的動態驗證會在 CI 上重複跑 `-n auto`；逾時造成的失敗依 D7 修測試的等待條件，不放寬斷言。
- [`scope="module"` 的 fixture 在多個行程重複建立，省下的時間比預期少] → D10 的量測會呈現實際結果；不改用 `loadfile`（理由見 D3）。
- [中斷的執行（例如 SIGKILL）跳過 teardown，留下 `<基底資料庫名>_gw*`] → 殘留帶著標記，它的鎖隨連線中斷而釋放，下一次執行取得鎖後重建；local-development 文件寫出只刪帶標記資料庫的手動清除指令。
- [`<基底>_gw<n>` 的名稱可預測，可能撞到別人的資料庫或同時執行的另一輪] → 以名稱為鍵的 advisory lock 決定擁有者，取不到鎖就失敗、不動資料庫；只刪帶著標記的資料庫；沒有標記時讓該行程失敗並說明原因（PR #939 兩輪審查的裁定，保留規格的固定命名）。
- [`DROP DATABASE` 的對象寫錯會刪到不該刪的資料庫] → 名稱只由純函式組出，並檢查只含英數字與底線；`DROP` 只對 `<基底>_gw<數字>` 格式且帶著標記的名稱下。unit 測試覆蓋格式檢查與「名稱一定不等於基底」，integration 測試覆蓋標記的檢查。
- [4 個行程同時以正式強度做 argon2 雜湊（每次 64 MiB），記憶體用量上升] → runner 有 16 GB，4 個行程合計約 256 MiB，可以接受；量測時順便看 job 有無 OOM。
- [平行後 JUnit 的耗時加總不再代表 job 時間] → D6、D10 以 job 時間為準。

## Migration Plan

- 沒有資料或 schema 的 migration。
- 上線：tasks 依序合併。CI 在同一個 PR 內就改用平行指令，不需要分段。
- 回滾：revert 本 change 的 commit，即可去掉 `-n auto` 與 `pytest-xdist` 依賴。只拿掉 `-n auto` 也可以：D4 的邏輯只在有 `PYTEST_XDIST_WORKER` 時動作，不平行時與現況完全相同。
- 開發者本機的殘留資料庫：依 local-development 寫的指令，刪掉 `<基底>_gw*`。
