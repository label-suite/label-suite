# Design

## Context

見 [proposal.md](proposal.md) 的 Why。現行 `is_write_conflict` 已先處理 SQLite 整數錯誤碼，再從 PostgreSQL driver error 讀 `sqlstate`；API 的 asyncpg 提供 `sqlstate`，同步 worker 的 psycopg2 則提供 `pgcode`。現行 import-linter 契約只把 `app.modules` 列為來源，但 `backend/app/` 還有 `mail`、`oidc`、`scheduler`、`scripts`、`main.py` 與 `worker.py`。

既有入口契約已用 `test_entry_contracts.py` 的頂層項目盤點機制，檢查每條契約是否漏掉新套件或模組。此 change 沒有 system-design 或 api-contract；技術依據為 issue #929、ADR-003 D3 與 backend-agent-rules B1。

## Goals / Non-Goals

**Goals:**

- 讓同一個公開衝突辨識介面同時支援 asyncpg 與 psycopg2 的公開錯誤碼欄位。
- 讓 import-linter 與其守門測試證明 `app.core` 是唯一可直接 import 資料庫驅動的應用程式邊界。
- 以 TDD 補齊 pgcode-only、非 modules 套件違規與頂層來源完整性案例。

**Non-Goals:**

- 不改變可重試的 SQLSTATE 集合、重試次數或交易策略。
- 不新增 driver、API、資料表、migration 或 runtime fallback。
- 不重整其他入口契約或未受影響的 import 分層。

## Decisions

### D1：先讀 `sqlstate`，只有缺值時才 fallback 到 `pgcode`

SQLite 分支保持在最前面；PostgreSQL 分支以 `getattr(orig, "sqlstate", None)` 取得標準欄位，只有值為 `None` 時才讀 `pgcode`。這使 asyncpg 行為不變，並支援 psycopg2；同時避免兩欄意外不一致時由 fallback 覆蓋主要欄位。

替代方案是直接 import psycopg2 的例外類別，但會讓共用 helper 與特定 driver 類型耦合，且不利於維持單一跨 driver 判斷。

### D2：契約明列 `app.core` 以外的全部頂層來源

將契約改名為 `Only core imports database drivers`，`source_modules` 明列 `app.mail`、`app.modules`、`app.oidc`、`app.scheduler`、`app.scripts`、`app.main` 與 `app.worker`，禁止清單維持四個已安裝 driver。`app.core` 不列入來源，形成唯一例外；只有 JSON、不是 Python package 的 `app/i18n/` 不屬於 import-linter 來源。

替代方案是把來源寫成整個 `app` 再設定豁免；這會需要 import-linter 例外設定，違反目前「沒有 ignore_imports」的契約，也比明列唯一允許邊界更難審查。

### D3：共用既有頂層完整性檢查，不另造第二套盤點邏輯

把 `test_entry_contracts.py` 現有的頂層覆蓋 helper 與測試樹資料移到 `tests/unit/import_tree.py`，讓入口契約測試與 driver 契約測試共用。driver 契約以 `core` 作為唯一排除項；新增 `app` 頂層項目而未同步來源清單時，真實 app 守門測試會點名缺漏。

替代方案是在 layer-boundary 測試複製 `pkgutil` 盤點，會讓兩份邏輯日後漂移。

### D4：PostgreSQL 真實錯誤只在可穩定隔離時加入整合測試

單元測試以 driver-shaped error 完整覆蓋兩個公開欄位與所有衝突碼。整合測試若加入，放在既有同步 engine 測試，使用 `pytest.mark.postgres` 與 `TEST_DATABASE_URL` gate，並以兩條獨立連線製造可回滾、可清理的 lock/serialization error；若會造成 PostgreSQL CI skip、跨測試鎖污染或需手寫 SQL 繞過 B5，則不加入並由真實 PostgreSQL 測試回合執行單元契約。

## Risks / Trade-offs

- [明列來源清單可能隨新頂層項目過期] → 共用守門測試掃描真實 `app` 並點名缺漏。
- [兩個 PostgreSQL 欄位同時存在且值衝突] → 明定 `sqlstate` 優先，測試鎖住順序。
- [真實鎖衝突整合測試可能不穩定] → 只在既有 fixture 能確定取得 psycopg2 錯誤且能可靠清理時加入，否則維持無時間競態的單元案例。

## Migration Plan

1. 先加入會在現行行為失敗的單元與契約樣本。
2. 補上 `pgcode` fallback、擴大契約來源並改名，再同步守門常數。
3. 更新 B1、決策紀錄與 backend-developer 規則。
4. 執行 OpenSpec strict validation；由 main session 在 SQLite 與 PostgreSQL 回合執行後端測試。

回滾時可一併還原 helper fallback、契約來源/名稱、測試與文件；沒有資料或 schema 遷移。
