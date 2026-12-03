# Tasks

## 1. 共用資料庫邊界與機械檢查

- [x] 1.1 先在 `backend/tests/unit/test_db.py` 加入 SQLite、PostgreSQL 與非衝突例外的失敗測試，再把 `backend/app/modules/account/service/profile.py` 的衝突辨識搬到 `backend/app/core/db.py` 公開的 `is_write_conflict`，改由 service 呼叫，並依實作校正 `docs/diagrams/architecture/backend-modules.mdx`；由 Claude main session 執行 `cd backend && uv run pytest tests/unit/test_db.py tests/unit/account/test_profile_avatar.py tests/unit/account/test_profile_errors.py` 驗證。[@backend-developer]
- [x] 1.2 先擴充 `backend/tests/unit/test_layer_boundaries.py` 與 `backend/tests/unit/import_tree.py`，證明 service 直接匯入 `sqlite3` 時新契約失敗，再於 `backend/pyproject.toml` 新增涵蓋 `app.modules` 且只禁止可解析 driver 的契約；由 Claude main session 執行 `cd backend && uv run pytest tests/unit/test_layer_boundaries.py && uv run lint-imports` 驗證。[@backend-developer]
- [x] 1.3 重新產生後端 OpenAPI 與前端型別並確認沒有 API 契約異動；由 Claude main session 執行 `pnpm api:sync`，再執行 `git diff --exit-code -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 與 `test -z "$(git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated)"` 驗證。[@backend-developer]

## 2. 開發規則與角色指引

- [x] 2.1 更新 `docs/development/rules/backend-agent-rules.mdx` 的 B1 與 2026-12-03 決策紀錄，寫明 service 不匯入 driver 且由 CI `lint-imports` 強制；檢查文件沒有 raw pipe 或不合法 MDX。[@technical-writer]
- [x] 2.2 更新 `.claude/agents/backend-developer.md` 的程式標準：依賴優先於自寫 parser、自寫時 commit body 記理由與輸入上限並連到 B14、service 經共用資料庫 helper、只替實際部署平台寫 guard，並為公開介面的型別與英文 docstring 規則補 Google-style 範例；以人工核對三項規則與範例皆存在驗證。[@technical-writer]

## 3. 整合驗證

- [x] 3.1 由 Claude main session 在 `backend/` 執行 `uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app`、`uv run lint-imports` 與 `uv run pytest -m 'not redis'`，確認完整後端靜態檢查與 SQLite 測試通過。[@backend-developer]
- [x] 3.2 執行 `pnpm exec openspec validate service-no-db-driver --strict`，確認 OpenSpec artifacts 與 delta spec 通過 strict validation。[@technical-writer]
