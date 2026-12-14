## 1. 改動前量測

- [x] 1.0 在動任何程式之前，於本機執行 `cd backend && uv run pytest -m 'not redis' tests/integration/account --durations=10`（SQLite）並記錄總時間與 setup、call 時間，作為 PR 本文的「改動前」數字；同一台機器、同一組指令 [@backend-developer]

## 2. 密碼雜湊覆寫入口與測試（TDD）

- [x] 2.1 先在 `backend/tests/unit/test_passwords.py` 寫失敗測試，再在 `backend/app/core/passwords.py` 實作 `HashingParameters` 與 `set_hashing_parameters`（D1）：預設雜湊帶 `m=65536,t=3,p=4`；設定 `ARGON2_TIME_COST`、`ARGON2_MEMORY_COST`、`ARGON2_PARALLELISM` 環境變數仍帶預設；套用低成本後雜湊帶 `m=8,t=1,p=1`；還原後回預設；假驗證的比對雜湊跟著參數；低成本與預設雜湊互相驗證通過；`not-a-hash` 驗證失敗不丟例外 [@backend-developer]
- [x] 2.2 新增 `backend/tests/unit/test_password_parameters_boundary.py`：以 AST 掃 `backend/app/` 除 `core/passwords.py` 外沒有任何檔案引用 `set_hashing_parameters` 或 `HashingParameters`（D6）[@backend-developer]
- [x] 2.3 在 `backend/tests/conftest.py` 加 session 範圍的 autouse fixture（D2、D3），並在 `backend/tests/unit/test_passwords.py` 加函式範圍 fixture 讓驗證正式預設的測試在預設參數下執行（D5）；在 `backend/tests/integration/account/` 既有的註冊或登入測試旁補兩個斷言測試：建立帳號後儲存的雜湊以 `$argon2id$v=19$m=8,t=1,p=1$` 開頭，且該帳號可登入、錯誤密碼登入失敗 [@backend-developer]
- [x] 2.4 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`：「後端基礎建設」的 `passwords.py` 一列補上覆寫入口與「正式環境不呼叫、只由測試行程層設定使用」，決策紀錄加一列（日期由新到舊、理由一句、連 issue #1039）[@backend-developer]

## 3. 驗證與量測

- [ ] 3.1 在 `backend/` 執行 `uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app`，再跑 SQLite（`uv run pytest -m 'not redis'`）與 PostgreSQL（`TEST_DATABASE_URL=… uv run pytest -m 'not redis'`，0 skipped）兩輪，並以 `TEST_REDIS_URL=… uv run pytest -m redis` 跑 Redis 測試，全部通過；跑測試替身邊界檢查與 harness 組裝比對（`scripts/` 的 Semgrep 檢查，指令見 testing-agent-rules T4 的檢查方式）確認沒有新增違規 [@backend-developer]
- [ ] 3.2 套用改動後以同一組指令（同 1.0）再量一次，把前後總時間與差異寫進 PR 本文；再各以完整 `uv run pytest -m 'not redis'` 量一次整合測試套件前後的總時間（前者以 1.0 同時間點的基準為準）[@backend-developer]

## 4. 契約與文件

- [ ] 4.1 確認沒有 API 異動：執行 `cd backend && uv run python -m app.scripts.export_openapi` 後 `git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json` 為空 [@backend-developer]
