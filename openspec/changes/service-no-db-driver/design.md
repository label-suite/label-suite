# Design

## Context

動機見 `proposal.md`。目前寫入衝突辨識位於帳號個人資料 service，直接依賴標準庫 SQLite 驅動常數並讀取 PostgreSQL driver 暴露的 SQLSTATE；`app.core.db` 已是 engine、session 與資料庫雙層差異的共用邊界，但沒有等價的衝突辨識介面。專案安裝且 import-linter 可解析的 driver import 名稱為 `sqlite3`、`aiosqlite`、`asyncpg` 與 `psycopg2`。

## Goals / Non-Goals

**Goals:**

- 讓業務 service 只依賴共用資料庫介面，不知道 driver 套件或錯誤欄位。
- 保持 SQLite busy／locked 與 PostgreSQL serialization failure、deadlock、lock unavailable 的現有判斷結果。
- 由 CI 的 `lint-imports` 與常駐違規樣本阻止 `app.modules` 再直接匯入已安裝 driver。

**Non-Goals:**

- 不改寫入衝突的 API 回應、交易或 rollback 流程。
- 不新增 driver、不調整資料庫 URL、engine 或 session 生命週期。
- 不禁止 `app.core` 使用 driver，也不處理尚未安裝、import-linter 無法解析的套件。

## Decisions

### D1：衝突辨識集中在共用資料庫邊界

在 `app.core.db` 提供 `is_write_conflict(exc: BaseException) -> bool`，由它檢查 SQLAlchemy `DBAPIError`、連線失效狀態、SQLite error code 與 PostgreSQL SQLSTATE。公開函式列入 `__all__`，使用完整型別與 Google-style `Args`、`Returns` docstring；帳號 service 只呼叫此介面。

替代方案是保留 service 私有 helper，或讓每個 service 透過 Protocol 注入判斷器；前者維持 driver 洩漏，後者對無狀態且全站一致的判斷增加不必要的組裝成本。

### D2：禁止整個業務模組樹直接匯入可解析的 driver

新增 forbidden import-linter 契約「Modules do not import database drivers」，來源為 `app.modules`，禁止 `sqlite3`、`aiosqlite`、`asyncpg`、`psycopg2`，並設 `allow_indirect_imports = true`。因此 `app.core` 可擁有 driver 細節，業務模組經它間接到達 driver 不會被誤判。

替代方案是只禁止 `app.modules.*.service`，但維護者決策要求 `app.modules` 全層都不能依賴 driver；列入未安裝的 `psycopg` 也不可行，因為 import-linter 會把未知 external module 當成設定錯誤。

### D3：分別鎖住行為與邊界

`backend/tests/unit/test_db.py` 直接覆蓋公開衝突判斷介面的 SQLite、PostgreSQL 與非衝突分支；`backend/tests/unit/test_layer_boundaries.py` 在暫存樣本 service 匯入 `sqlite3`，證明新契約會失敗並同步契約名稱與總數。既有整合測試繼續證明帳號 service 對衝突回應與 rollback 行為不變。

只檢查真實程式目前無違規不足以證明契約有效，因為契約被誤寫得過寬仍可能通過。

## Risks / Trade-offs

- [driver 例外欄位日後改變] → 判斷集中在單一公開函式，新增 driver 時同時擴充該函式與單元測試。
- [import-linter 不解析未安裝套件] → 禁止清單只列目前可解析的四個 import 名稱；依賴變更時再同步契約。
- [行為搬移造成衝突誤判] → 搬移原條件與代碼集合，不改比較順序，並以參數化單元測試鎖定。

## Migration Plan

1. 先加入單元測試與 import-linter 違規樣本，確認它們因公開函式與契約尚未存在而失敗。
2. 搬移衝突辨識、改接 service，新增 import-linter 契約並同步文件。
3. 執行單元測試、`lint-imports`、ruff、mypy 與 OpenSpec strict validation。

回滾時可在同一版回復 service 私有 helper、移除新契約與相應測試／文件；沒有資料遷移、API 契約或持久資料需要復原。
