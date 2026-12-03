# Proposal

## Why

Issue #929 發現 PostgreSQL 同步 worker 使用的 psycopg2 只提供 `pgcode`，現行共用衝突辨識只讀 `sqlstate`，因此會漏判可重試的並發衝突；同時資料庫驅動 import 契約只涵蓋 `app.modules`，未落實維護者於 2026-12-03 確認的「只有 `app.core` 可 import 資料庫驅動」邊界。

需求來源：issue #929；Epic #918；backend-agent-rules B1、B7、B11、B13；ADR-003 D3。

## What Changes

- 共用資料庫衝突辨識先讀 driver 的 `sqlstate`，缺少時再讀 psycopg2 的 `pgcode`，並維持既有 SQLite 判斷。
- 將資料庫驅動 import 契約擴至 `app.core` 以外每個 `app` 頂層套件與模組，並以守門測試確保新增頂層項目不會漏列。
- 以常駐違規樣本證明 `app.mail` 等非業務模組套件直接 import 資料庫驅動時契約會失敗。
- 同步 B1 與 backend-developer 的實作規則，使文件與機械契約描述同一個邊界。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `backend-code-boundaries`：擴大資料庫驅動 import 邊界，並補上同步 PostgreSQL driver 的衝突代碼辨識契約。

## Impact

- 受影響程式：`backend/app/core/db.py`。
- 受影響契約與測試：`backend/pyproject.toml`、`backend/tests/unit/test_db.py`、`backend/tests/unit/import_tree.py`、`backend/tests/unit/test_layer_boundaries.py`、`backend/tests/unit/test_entry_contracts.py`；若可在既有 PostgreSQL 測試架構中安全重現，另補同步 engine 整合案例。
- 受影響文件：`docs/development/rules/backend-agent-rules.mdx`、`.claude/agents/backend-developer.md`。
- 無 API、資料模型、migration 或相依套件變更。
