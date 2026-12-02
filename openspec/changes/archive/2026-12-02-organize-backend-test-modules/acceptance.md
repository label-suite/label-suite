## 驗收：organize-backend-test-modules

結論：通過。基準為 `11dc711dac32338bb10669dcd4b05fc7ae4f6e60`，驗收提交為 `62fa2f18d0a3def06417ca46141aaa9c06a5722b`。以逐案比對、獨立收集、完整 JUnit 與掃描輸出驗證測試搬移。合併前檢查 [PR #891 的 GitHub CI](https://github.com/label-suite/label-suite/pull/891/checks)。

### Scenario 結果

| 技術驗收情境                 | 證據                                                                                                                                                                                             | 結果 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| 模組目錄可獨立收集與執行     | 五個模組測試目錄分別收集並執行，`account` 與 `health` 的 PostgreSQL 專用案例及 `account` 的 Redis 案例另在對應服務執行                                                                           | 通過 |
| 搬移前後的案例及 marker 一致 | 從 Git 的 89 個逐檔 rename 還原完整 `nodeid`，保留 `::` 後的名稱與參數。基準、實作證據及驗收重新收集的 2,562 個項目逐筆相同。三種 marker 也逐筆相同，`integration` 941、`postgres` 7、`redis` 12 | 通過 |
| Scenario 追溯一致            | 逐筆比對 `scanTestTags` 的 Scenario key、書寫標籤、測試層及還原後的檔案，580 筆相同，含後端 211 筆。格式錯誤 0，`check-scenario-coverage --check-input` 通過                                     | 通過 |
| 巢狀整合測試仍受替身邊界防護 | Semgrep 1.186.0 在巢狀 integration 探針回報唯一違規 `semgrep.label-suite-test-mock-objects`，相同的 unit 探針未納入。乾淨掃描的 90 個檔案包含三個 integration 模組，0 違規                       | 通過 |
| 完整後端驗證                 | SQLite、PostgreSQL、Redis 全套及八個模組選擇式回合的 11 份 JUnit 報告皆無 failures 或 errors。Ruff、mypy、import-linter 通過                                                                     | 通過 |

### 規格頁驗收標準覆蓋

不適用。本次驗收對應 `system-design.md` 的五項技術情境，既有 `docs/specs/` 驗收標準與 Scenario 標記照原有涵蓋範圍。

### Decision Table

| 條件                                                              | 預期                                                                                                  | 實測證據                                                                                  |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 單獨收集 `unit/account` 與 `integration/account`                  | 同名 `test_password_link_service.py` 各有自己的套件名及測試識別                                       | 完整收集 2,562 筆，無重複 `nodeid`，兩個目錄各自通過                                      |
| 分別列出 `integration/account` 與 `integration/admin` 的 fixtures | `account_db`、`matrix_db` 在兩層皆可用，Google、註冊及 `publish` 的六項專用 fixture 只在 account 可用 | 驗收實跑 `pytest --fixtures -q` 核對名稱與來源。五項共用及七項帳號函式的 AST 與搬移前相同 |
| 讀取搬移後的 OpenAPI 契約測試及讀取替身守門測試                   | 契約讀取同一份 OpenAPI，三種計數 store 仍有替身防護，正式 Redis 例外仍由 marker 控制                  | 驗收直接跑兩檔共 12 案例全部通過                                                          |
| 專用 PostgreSQL 或 Redis 服務已就緒                               | 各標記案例執行，服務回合無任何 skip                                                                   | 全套 PostgreSQL 2,550 通過，Redis 12 通過                                                 |
| 同一個 `MagicMock()` 探針放入兩層巢狀目錄                         | integration 受到 T4/T6 掃描並阻擋，unit 維持原層級範圍                                                | 已閱讀 Semgrep JSON targets 與唯一 finding，且正式掃描無探針與違規                        |

### 畫面對照

本次無 UI 變更。

### API、文件和必驗規則

- `pnpm api:sync` 重新產出兩份 OpenAPI 及四份前端 API 產物，六檔逐位元組同於基準。兩份 OpenAPI 的 SHA-256 同為 `2ed2dc8acef9a7a2d4aff4ea34e3a07aaa1f97a5228ec2efb59ac12af57e5810`。
- 以逐檔映射核查現行引用。架構文件、三種計數 store 的測試守門及既有測試的路徑引用均指向新位置。保留舊路徑的命中屬 checker 的合成輸入或歷史歸檔。文件規則及嚴格引用檢查退出 0。
- Hard Rule 5、6 以基準及驗收提交逐路徑比較確認交付範圍。應用程式、Alembic、前端、E2E 與公開契約無差異，既有整合 harness、資料與認證模式由兩個資料庫的全套測試驗證。這次沒有新的任務型態、產品流程或需驗收的資料曝光路徑。

### DoD

環境為 Python 3.12、pytest 9.2.0、SQLite 3.50.4、PostgreSQL 16、Redis 7、Node 26.13.1、pnpm 10.18.3 和 Semgrep 1.186.0。本節列驗收提交的執行結果。

| 環境與指令                                                       | 通過 | 略過 | 未選 | 退出 |
| ---------------------------------------------------------------- | ---: | ---: | ---: | ---: |
| SQLite `uv run pytest -m 'not redis'`                            | 2543 |    7 |   12 |    0 |
| PostgreSQL `uv run pytest -m 'not redis'`                        | 2550 |    0 |   12 |    0 |
| Redis `uv run pytest -m redis`                                   |   12 |    0 | 2550 |    0 |
| SQLite `uv run pytest tests/unit/account -m 'not redis'`         |  401 |    0 |    0 |    0 |
| SQLite `uv run pytest tests/unit/health -m 'not redis'`          |    9 |    0 |    0 |    0 |
| SQLite `uv run pytest tests/integration/account -m 'not redis'`  |  576 |    2 |   12 |    0 |
| SQLite `uv run pytest tests/integration/admin -m 'not redis'`    |   86 |    0 |    0 |    0 |
| SQLite `uv run pytest tests/integration/health -m 'not redis'`   |   17 |    4 |    0 |    0 |
| PostgreSQL `uv run pytest tests/integration/account -m postgres` |    2 |    0 |  588 |    0 |
| PostgreSQL `uv run pytest tests/integration/health -m postgres`  |    4 |    0 |   17 |    0 |
| Redis `uv run pytest tests/integration/account -m redis`         |   12 |    0 |  578 |    0 |

- SQLite 的七個略過均為 `postgres` 專用。其中六個分屬 account 和 health，一個由整合層根目錄收集。SQLite 與 PostgreSQL 的完整套件均涵蓋既有 migration 升級、降級後再升級案例。
- 驗收從乾淨的提交重新跑 `uv run pytest --collect-only`、fixture 可見性與契約路徑／Redis 守門兩檔，分別收集 2,562 案例並重跑 12 案例通過。
- `uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app`、`uv run lint-imports` 均退出 0，12 項匯入契約全數通過。
- `semgrep --test .semgrep/` 7/7 通過，專案掃描及 integration 邊界掃描的 findings 均為 0，退出 0。刻意加入探針時退出 1，移除後再掃的正式證據無違規。
- `node scripts/check-specs.mjs docs --base 11dc711d`、`node scripts/check-citations.mjs --strict docs`、`pnpm exec notecraftapp build docs --rebuild` 和 `pnpm test:scripts` 均退出 0。文件站建置 85 頁，嚴格引用檢查 0 錯誤與 0 WARN，腳本 837 案例通過。

### 人工驗收步驟（留作紀錄）

1. 用兩個獨立 checkout 分別開啟基準提交與驗收提交。安裝鎖定的依賴 `pnpm install --frozen-lockfile` 及 `(cd backend && uv sync --locked)`。在驗收 checkout 以 `git diff --name-status -M 11dc711d 62fa2f18 -- backend/tests` 取得 89 項搬移。
2. 將此收集 hook 存成暫存目錄的 `collection_snapshot.py`。在兩個 checkout 的 `backend/` 分別跑 `PYTHONPATH="$EVIDENCE_DIR" LABEL_SUITE_COLLECTION="$EVIDENCE_DIR/pytest.before.json" uv run pytest --collect-only -p collection_snapshot`，驗收 checkout 將輸出檔名改成 `pytest.after.json`。
   ```python
   import json
   import os
   from pathlib import Path

   def pytest_collection_finish(session):
       markers = ("integration", "postgres", "redis")
       entries = [
           (item.nodeid, [name for name in markers if item.get_closest_marker(name)])
           for item in session.items
       ]
       Path(os.environ["LABEL_SUITE_COLLECTION"]).write_text(
           json.dumps(sorted(entries)), encoding="utf-8"
       )
   ```
   從各 checkout 的根目錄執行 `node --input-type=module -e 'import { scanTestTags } from "./scripts/check-scenario-coverage.mjs"; console.log(JSON.stringify(scanTestTags(process.cwd())))'`，分別留存 `scenarios.before.json` 與 `scenarios.after.json`。將 Git rename 的目的路徑反查為來源路徑。pytest 比對只轉換 `::` 前的檔案，原樣保留案例名稱、參數和 marker。Scenario 比對以 `key`、`written`、`location`、還原後的 `file` 建立多重集合，兩次 `malformed` 應為空。
3. 無資料庫參數時使用 pytest 的暫存 SQLite。用保留本機測試的 PostgreSQL 16 和 Redis 7 設定 `TEST_DATABASE_URL`、`TEST_REDIS_URL`，連線資訊從環境變數傳入。對照 DoD 表執行三個完整回合及八個模組回合，後端的 PostgreSQL 回合依序執行。一個回合可加 `--junitxml="$EVIDENCE_DIR/<回合>.xml"` 保留報告。用 `uv run pytest --fixtures -q tests/integration/account` 與 `tests/integration/admin` 核對共用和專用 fixture 的可見性。
4. 在乾淨的暫存副本建立 `backend/tests/integration/account/scope_probe.py` 和 `backend/tests/unit/account/scope_probe.py`，內容都是 `from unittest.mock import MagicMock` 與下一行 `dependency = MagicMock()`。讓兩檔進暫存副本的 index，再執行 `semgrep scan --error --json --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/`。預期退出 1，唯一 finding 是巢狀 integration 的 `label-suite-test-mock-objects`。用乾淨驗收 checkout 重跑同一指令，應退出 0，掃描範圍含 account、admin、health。
5. 由 checkout 根目錄跑 `pnpm api:sync`，再以 `git diff --exit-code -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 核對。跑 DoD 所列 lint、Scenario、文件與腳本檢查。結束時關閉本次測試服務，測試資料保留範圍限暫存環境。

### 缺陷

無。

### 觀察

pytest 發出既有的 Authlib 相依套件棄用警告。嚴格文件引用檢查另有 19 筆既有 Logic Flow NOTE，未產生錯誤或 WARN。

### 待處理

無。本次沒有驗收項目移交。
