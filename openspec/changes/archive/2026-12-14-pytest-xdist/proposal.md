# Proposal

## Why

#936 的量測（run 47263237475）顯示 `backend-postgres` 要 17 分、`backend-sqlite` 要 11 分，主因是三千多個測試依序跑在 4 vCPU runner 的單一核心上，程式類 PR 的整次 CI 因此超出 10～12 分的目標。維護者 2026-12-04 在 #936 裁定只做方案 A：後端測試以 `pytest-xdist` 平行執行，其餘方案（B～H）待平行化後仍超過目標再評估。

需求來源：issue #938 §任務項目、§附註；#936 調查結論留言 §方案比較 A、§建議順序與維護者裁定留言（2026-12-04）；testing-agent-rules T4（雙資料庫兩輪）、T5（隔離、清理與「共用同一個 test DB 的測試同時只跑一個行程」）、T9（migration 兩層 gate）、T10（覆蓋率合併）、T11（evidence）；backend-agent-rules B7（雙資料庫的測試要求）。本次沒有 docs/specs/ 的業務規格可追溯（spec-migration D4，技術 change）。

## What Changes

- 後端加入 dev 依賴 `pytest-xdist`（`uv add --dev pytest-xdist`）。
- CI 的 `backend-sqlite`、`backend-postgres` 兩個 job 以多個行程平行執行測試；`scripts/check.mjs` 的 SQLite、PostgreSQL 兩輪指令同步，維持與 CI 逐字相同。`backend-redis` 維持單一行程。
- PostgreSQL 那一輪在平行執行時，每個行程使用自己的測試資料庫（名稱由行程代號決定），開始時建立、結束時刪除；除了這些每輪自建的資料庫，測試不在 `TEST_DATABASE_URL` 指向的資料庫裡建立任何物件。SQLite 那一輪維持每個測試自己在 `tmp_path` 下的檔案。
- 找出並修正平行執行下不穩的測試（固定 port、全域或行程層級狀態、`tmp_path` 以外的檔案、依賴執行順序或時序），一律修測試本身，不以重跑或排除平行處理。
- 確認 JUnit 報告、`check-junit-skips`（PostgreSQL 輪 0 skipped、SQLite 輪回報 skipped 數）、`--durations=30` 與覆蓋率資料檔在平行執行下照常產出，`coverage` job 的合併步驟不變。
- 量測前後的 job 時間、測試數、skipped 數與後端覆蓋率，與 run 47263237475 比較，結果記在 #938。
- 文件：testing-agent-rules（T4、T5、T9 的檢查方式）、backend-agent-rules B7 的檢查方式與 `docs/development/workflow/local-development.mdx` §跑測試，改寫成平行執行的指令與每個行程一個資料庫的前提。

無 **BREAKING** 變更：不帶平行參數執行 `uv run pytest` 的行為與現在相同（PostgreSQL 輪仍直接用 `TEST_DATABASE_URL` 的資料庫）。PostgreSQL 測試帳號需要能建立與刪除資料庫，CI 與 local-development 文件用的 `postgres` 帳號本來就有這個權限。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `ci-quality-gates`：新增四條 Requirement——兩個資料庫 job 平行執行後端測試；平行執行時每個行程的測試資料庫互不共用（PostgreSQL 輪不動其他資料庫）；平行執行下 JUnit、跳過檢查、慢測試清單與覆蓋率資料照常產出；測試結果不受行程數與分配順序影響。既有「後端測試在兩種資料庫各跑一輪」「覆蓋率的量測範圍」「Redis 整合測試在獨立的 backend-redis job 執行」不改。

`workspace-commands` 的「check 依固定順序執行與 CI 相同的自查」已要求後端測試步驟與 CI 參數相同，本次只是讓實作跟著 CI 改，Requirement 不變，不另寫 delta。

## Impact

- 相依套件：`backend/pyproject.toml` 的 dev 群組、`backend/uv.lock`（新增 `pytest-xdist` 與其相依 `execnet`）。
- 測試基礎：`backend/tests/conftest.py`（`TEST_DATABASE_URL` 的解析、每個行程的資料庫建立與刪除）；平行稽核找到的不穩測試所在檔案（`backend/tests/**`）。
- CI 與本機自查：`.github/workflows/ci.yml` 的 `backend-sqlite`、`backend-postgres`；`scripts/check.mjs`；`scripts/tests/check.test.mjs`、`scripts/tests/ci-workflow.test.mjs`（C4）。
- 文件：`docs/development/rules/testing-agent-rules.mdx`、`docs/development/rules/backend-agent-rules.mdx`、`docs/development/workflow/local-development.mdx`。
- 不改 `backend/app/`、API、資料模型、migration、`coverage` job 與 `scripts/check-junit-skips.mjs`；`openapi.json` 與前端型別不變。
- 待決問題：無（方案取捨已由維護者在 #936 裁定）。
