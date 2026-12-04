# Tasks

## 1. 依賴與每個行程的 PostgreSQL 資料庫

- [ ] 1.1 在 `backend/` 執行 `uv add --dev pytest-xdist`，只動 `backend/pyproject.toml` 的 dev 群組與 `backend/uv.lock`。驗證：`uv sync --locked` 成功；`uv.lock` 有 `pytest-xdist` 與 `execnet`；`uv run pytest backend/tests/unit/test_runtime_dependencies.py` 通過（兩者都不在 runtime closure 內）（design D1） [@backend-developer]
- [ ] 1.2 TDD：先寫 unit 測試 `backend/tests/unit/test_parallel_test_database.py`，再在 `backend/tests/support/database.py` 實作命名與名稱檢查的純函式。測試涵蓋以下情境：
  - 沒有行程代號時，URL 原樣傳回；
  - `postgres` 加 `gw3` 得到 `postgres_gw3`，其餘 URL 部分（帳號、密碼、主機、埠、driver）不變；
  - 組出的名稱一定不等於基底名，且符合 `<基底>_gw<數字>`；
  - 含英數字與底線以外字元的名稱，以及超過 63 位元組的名稱，都拋出錯誤，訊息含名稱與原因。

  驗證：先紅後綠，`uv run pytest tests/unit/test_parallel_test_database.py` 通過（design D4） [@backend-developer]

- [ ] 1.3 TDD：先寫 integration 測試 `backend/tests/integration/test_parallel_test_database.py`（`postgres` 標記，以 `skipif(TEST_DATABASE_URL is None)` 跳過 SQLite 輪）。它以 `db_engine` 查 `current_database()`：有 `PYTEST_XDIST_WORKER` 時等於 `<基底>_<行程代號>`，沒有時等於基底名。接著修改 `backend/tests/conftest.py`：
  - 在 import 時保留基底 URL，並依 `PYTEST_XDIST_WORKER` 改寫模組常數 `TEST_DATABASE_URL`；
  - 加一個 `scope="session"`、`autouse=True` 的 fixture，以 AUTOCOMMIT 連基底 URL，依序 `DROP DATABASE IF EXISTS … WITH (FORCE)`、`CREATE DATABASE`、`yield`，最後再 `DROP … WITH (FORCE)`；SQLite 輪與不平行時不動作；
  - 建庫失敗時拋錯，不呼叫 `pytest.skip`；
  - 模組 docstring 改寫成新的行為。

  驗證：PostgreSQL 輪以 `-n auto` 與不帶 `-n` 各跑這支測試都通過、0 skipped；SQLite 輪以 `-n auto` 跑這支測試，結果是 skipped（design D4） [@backend-developer]

## 2. 平行不穩測試的盤點、修正與整輪驗證

- [ ] 2.1 依 design D7 的五類，靜態盤點 `backend/tests/**`：固定或預先探測的 port（含 `backend/tests/integration/uvicorn_process.py` 的 `free_port()`）、不經 `monkeypatch` 寫 `os.environ`、模組層級可變狀態與會改內容的 `scope="module"`／`"session"` fixture、寫到 `tmp_path` 以外的檔案、依賴同模組執行順序的測試。每一處都列出檔案、行號、判斷（安全或需修）與理由。驗證：盤點清單附在回報裡，五類每一類都有結論（沒有命中的也要寫「無」） [@backend-developer]
- [ ] 2.2 動態驗證並修正：
  - 先以單一行程各跑一次 SQLite 輪（`uv run pytest -m "not redis" --junitxml=…`）與 PostgreSQL 輪，作為基準；
  - 再以 `-n 2`、`-n 4`、`-n auto` 各跑兩輪，`-n auto` 連跑 3 次；
  - 每次比對 JUnit 的測試案例集合、跳過集合與基準是否相同。

  2.1 判為需修的項目與動態驗證抓到的失敗，都在原測試檔依 T5 修隔離（`free_port()` 撞 port，改成在綁定失敗時換 port 重新啟動行程）。不加失敗重跑、不用 `xdist_group`、不把測試標成只能單一行程跑；需要改 `backend/app/` 才修得好的，停下回報。另外在 10 核開發機上以 `-n auto` 跑 PostgreSQL 輪，確認沒有 `too many clients`；出現就停下回報。

  驗證：每次執行的指令、行程數、通過數、跳過數、退出碼都附進回報，全部退出碼 0，集合與基準相同，PostgreSQL 輪 0 skipped（spec「測試結果不受行程數與分配順序影響」、design D7） [@backend-developer]

- [ ] 2.3 以實際指令驗證整輪結果，五個 Scenario 都把指令與輸出附進回報（spec「平行執行時每個行程的測試資料庫互不共用」，design D4 §驗證方式）。準備：在拋棄式 `postgres:16` 容器上建一個 `other_db`，裡面放一張資料表與三筆資料，再以 `-n 4` 跑 PostgreSQL 輪。
  - **一輪結束不留資料庫、不動其他資料庫**：跑完後 `psql -l` 沒有 `postgres_gw*`；`postgres` 的資料表清單與執行前相同；`other_db` 的結構與資料不變。
  - **上次的殘留被重建**：預先建好帶 `leftover` 資料表的 `postgres_gw0`，再跑一輪，結果通過，跑完 `postgres_gw0` 不存在。
  - **沒有建庫權限時失敗**：用沒有 CREATEDB 權限的帳號跑，退出碼非 0，訊息含資料庫名與權限不足，JUnit 中 skipped 為 0。
  - **名稱過長失敗**：用長度超過上限的基底資料庫名跑，退出碼非 0，訊息指出名稱過長，`psql -l` 沒有新的資料庫。

  驗證：五項的輸出都符合上述預期 [@backend-developer]

- [ ] 2.4 確認本群組沒有改到 `backend/app/`：在 `backend/` 執行 `uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json`，再執行 `pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated`。另跑 `uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app`。驗證：以上指令退出碼都是 0 [@backend-developer]

## 3. CI 與本機自查同步

- [ ] 3.1 TDD：先改測試：
  - `scripts/tests/ci-workflow.test.mjs` C4 的 `backend-sqlite`、`backend-postgres` pytest 正規式，要求帶 `-n auto`；
  - C4 加一個斷言：`backend-redis` 的 pytest 指令沒有 `-n`；
  - `scripts/tests/check.test.mjs` 鎖住的第 11、12 步指令字串加上 `-n auto`，第 13 步不變。

  再改 `.github/workflows/ci.yml` 兩個 job 的 pytest 步驟（只加 `-n auto`，其餘參數、`PYTEST_ADDOPTS`、`COVERAGE_FILE`、上傳步驟與註解中的指令不變），以及 `scripts/check.mjs` 第 11、12 步。驗證：先紅後綠，`pnpm test:scripts` 通過，`check.test.mjs` 中「step 11／12 runs the same pytest … as backend-sqlite／backend-postgres」兩個測試都通過（spec「兩個資料庫 job 平行執行後端測試」、design D1、D2、D8、D9） [@backend-developer]

## 4. 規則與本機開發文件（可平行）

- [ ] 4.1 更新 `docs/development/rules/testing-agent-rules.mdx`：
  - T4、T9 檢查方式裡的後端測試指令改為實際的平行指令；
  - T5 的「檢查方式：待建置」改成「平行執行已在 CI 跑（`-n auto`）；只清自己的資料仍靠審查」；
  - T5 正例補一句：平行時以每個行程一個 PostgreSQL 資料庫滿足「同時只跑一個行程」；
  - 開頭「在 CI 跑的」段落一併校正；
  - 結尾決策紀錄加一列（2026-12-04，#938）。

  驗證：`pnpm exec notecraftapp build docs --rebuild` 成功，文中的指令與 `.github/workflows/ci.yml` 逐字相同（design D11） [@technical-writer]

- [ ] 4.2 更新 `docs/development/rules/backend-agent-rules.mdx` B7 的檢查方式：兩個資料庫 job 改為 `uv run pytest -n auto -m "not redis"`（以 ci.yml 實際字串為準），並寫明 PostgreSQL 輪每個行程使用 `<基底>_gw<n>` 資料庫，且帳號需要建庫權限；`backend-redis` 維持單一行程。結尾決策紀錄加一列。驗證：`pnpm exec notecraftapp build docs --rebuild` 成功，文中的指令與 ci.yml 逐字相同（design D4、D9、D11） [@technical-writer]
- [ ] 4.3 更新 `docs/development/workflow/local-development.mdx` §跑測試：
  - SQLite、PostgreSQL 兩輪的指令加 `-n auto`，Redis 輪不變；
  - 說明 PostgreSQL 輪會在同一台伺服器建立並刪除 `<基底>_gw<n>` 資料庫，帳號需要建庫權限，文中的 `postgres` 帳號已具備；
  - 寫出中斷後手動清除殘留資料庫的 `psql` 指令；
  - 註明不帶 `-n` 仍可單一行程執行。

  驗證：`pnpm exec notecraftapp build docs --rebuild` 成功；照文件指令在拋棄式 `postgres:16` 上跑一次 PostgreSQL 輪，退出碼 0、0 skipped（design D4、D11） [@technical-writer]

## 5. 量測與整體驗證

- [ ] 5.1 在同一個 commit 比對覆蓋率：
  - 本機以單一行程與 `-n auto` 各跑一次 SQLite、PostgreSQL 兩輪，加上 Redis 輪（`TEST_REDIS_URL` 指向拋棄式 `redis:7-alpine`，埠 6380）；
  - 各自以 `uv run coverage combine` 合併後，用 `uv run coverage report` 取後端百分比；
  - 確認平行執行後只留下 `.coverage.sqlite`、`.coverage.postgres` 各一份，沒有殘留的 `.coverage.*.<host>.<pid>.*`。

  驗證：兩個百分比相差不超過 `coverage-baseline.json` 的容許誤差，數字附進回報（spec「平行與單一行程的後端覆蓋率一致」、design D5） [@backend-developer]

- [ ] 5.2 PR 的 CI 跑完後：
  - 以 `gh run view <run-id> --json jobs` 讀 `backend-sqlite`、`backend-postgres` 與整次 run 的時間；
  - 從 `junit-backend-sqlite`、`junit-backend-postgres` 取測試數與跳過數，從 `coverage` job 取後端百分比，並確認兩個 job 的 log 都列出 30 筆最慢階段；
  - 和 run 47263237475（backend-postgres 17 分、backend-sqlite 11 分）列表比較，以留言記在 #938；
  - 未達程式類 PR 整次 CI 10～12 分的目標時，只記錄並回報，不開始方案 B～F。

  驗證：#938 有這則留言；`backend-postgres` 的「Fail on skipped tests」通過；`coverage` job 通過（spec「平行執行下測試報告與覆蓋率照常產出」、design D6、D10） [@backend-developer]

- [ ] 5.3 執行 `pnpm exec openspec validate pytest-xdist --strict` 與 `pnpm check:specs`。驗證：兩者退出碼都是 0 [@backend-developer]

## Workflow follow-up

- 全部 task 完成後交 code-reviewer 審查，接著做驗收，再由 ops 歸檔（`ci-quality-gates` 主規格同步本次四條 ADDED Requirements）。
- PR 合併前勾選 #938 的任務項目；PR 本文寫 `Closes #938`。
