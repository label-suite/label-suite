# Tasks

## 1. 跨 driver 寫入衝突辨識

- [x] 1.1 先在 `backend/tests/unit/test_db.py` 加入 pgcode-only 的 `40001`、`40P01`、`55P03`、非衝突碼與 `sqlstate` 優先案例，再於 `backend/app/core/db.py` 實作 fallback；由 main session 執行該單元測試確認先紅後綠 [@backend-developer]
- [x] 1.2 評估 `backend/tests/integration/test_sync_engine.py` 的既有 PostgreSQL fixture 能否不引入 skip、手寫 SQL 或不穩定競態地產生真實 psycopg2 鎖／序列化錯誤；可行時加入 `pytest.mark.postgres` 案例並由 PostgreSQL 回合驗證，否則在回報記錄不加入的具體理由 [@backend-developer]

## 2. 資料庫驅動 import 邊界

- [x] 2.1 先在 `backend/tests/unit/test_layer_boundaries.py` 加入 `app.mail` 違規樣本、唯一 `app.core` 例外與頂層來源完整性案例，並在 `backend/tests/unit/test_entry_contracts.py`／`backend/tests/unit/import_tree.py` 共用既有盤點機制，再更新 `backend/pyproject.toml` 與測試常數；由 main session 執行契約測試確認先紅後綠 [@backend-developer]
- [x] 2.2 重新產生 `backend/openapi.json` 與前端型別並確認與既有輸出逐字一致；由 main session 執行專案既定產生與差異檢查指令 [@backend-developer]

## 3. 規則文件同步

- [x] 3.1 更新 `docs/development/rules/backend-agent-rules.mdx` 的 B1 適用範圍、禁止、例外、檢查方式與 2026-12-03 決策紀錄，並更新 `.claude/agents/backend-developer.md` 的 driver import 規則；以 diff 確認文件與 `Only core imports database drivers` 契約一致 [@technical-writer]

## 4. 整體驗證

- [x] 4.1 執行 `pnpm exec openspec validate db-driver-boundary-followup --strict`，並由 main session 在 SQLite 與 PostgreSQL 回合執行相關單元、整合、import-linter、ruff 與 mypy 檢查；全部通過且無 skip 才完成 [@backend-developer]
