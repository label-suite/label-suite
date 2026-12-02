# Tasks

## 1. 後端既有測試依主責模組歸位

- [ ] 1.1 依 `system-design.md` 的逐檔搬移矩陣與 `design.md` D1–D4，在同一個可建置的單位完成模組測試、fixture、守門測試及現行引用的搬移。先留存 pytest 和 Scenario 基準，再核對搬移後逐案、逐模組、靜態掃描及全套測試的證據。[@backend-developer]

  - 在 `backend/` 以 `uv run pytest --collect-only` 留存原始 `nodeid` 與 `integration`、`postgres`、`redis` marker。同步留存 `scanTestTags` 的各筆命中與格式檢查結果。
  - 依矩陣把 89 個檔案搬至 `backend/tests/unit/account/`、`backend/tests/unit/health/`、`backend/tests/integration/account/`、`backend/tests/integration/admin/`、`backend/tests/integration/health/`，各自加入 `__init__.py`。保留測試斷言、參數、marker 與原有共用基礎設施測試的位置。校正 `backend/tests/unit/account/test_account_contract_surface.py` 的 `backend/openapi.json` 取用路徑，逐檔核對其他相對匯入及資源取用。
  - 從 `backend/tests/integration/conftest.py` 將 Google 和註冊專用 fixture 及其替身安裝 helper 搬至 `backend/tests/integration/account/conftest.py`。共用 fixture 繼續由 `backend/tests/conftest.py` 與 `backend/tests/integration/conftest.py` 提供。同步 `backend/tests/unit/test_test_apps_use_the_fake_lockout_store.py` 的 fixture 掃描路徑、Seeder 例外及唯一真 Redis 測試路徑。
  - 校正 `docs/diagrams/architecture/backend-modules.mdx` 的 Redis 測試路徑，以及 `backend/tests/unit/account/` 下 `test_create_seeder_args.py`、`test_password_link_purposes.py`、`test_password_link_service.py`、`test_password_reset_policy.py`、`test_registration_schemas.py` 對整合測試的現行引用。按映射檢查後端、API、測試規範、DBA 指引、現行 ADR 和 OpenSpec，記錄查找結果。
  - 依映射還原 `nodeid` 的檔案部分並比對排序多重集合，保留案例參數與三組 marker。比對 `scanTestTags` 的 Scenario key、測試層及來源檔，確認 `node scripts/check-scenario-coverage.mjs --check-input` 通過。保留兩次收集摘要、正規化比對及實際命中證據。
  - 在 SQLite 按五個模組目錄各自收集及執行 `uv run pytest <目錄> -m 'not redis'`，再依 marker 結果執行各目錄適用的 PostgreSQL 及 Redis 測試。完整驗證依 `backend-sqlite`、`backend-postgres` 各跑 `uv run pytest -m 'not redis'`，依 `backend-redis` 跑 `uv run pytest -m redis`。使用隔離的測試服務及 CI 的環境變數，對同一 PostgreSQL 測試資料庫依序執行，記錄測試摘要與 skipped 數。
  - 依 `system-design.md` §關鍵情境，用 CI 版本的 Semgrep 在暫存副本證明巢狀 integration 探針會被擋、對應 unit 探針仍在檢查範圍外，保留違規路徑與規則 ID。正式工作樹通過樣本驗證、T4/T6 邊界掃描與現行專案禁令掃描。另通過後端 Ruff lint 及格式、mypy、import-linter，以及 `pnpm check:specs` 與文件站建置。

- [ ] 1.2 執行 `pnpm api:sync` 重新匯出 `backend/openapi.json` 及 `docs/diagrams/architecture/api.openapi.json` 並產生 `frontend/src/api/generated/`。用 Git 差異及狀態確認三處與基準一致，記錄匯出、型別產生及無差異結果，對齊 `api-contract.md`。[@backend-developer]

## Workflow follow-up

- 獨立程式審查通過後，依 `system-design.md` §關鍵情境驗收，將映射、逐案和 Scenario 比對、fixture、掃描、模組及完整測試證據寫進 `acceptance.md`，附可重跑的人工驗收命令。本次為技術遷移，`docs/specs/` 驗收標準覆蓋表記為不適用。
- 驗收通過後以 OpenSpec 歸檔。PR Test Plan 保留 `backend-sqlite`、`backend-postgres`、`backend-redis`（含報告及 skipped 數）、`semgrep` 和相關 CI 檢查結果。
