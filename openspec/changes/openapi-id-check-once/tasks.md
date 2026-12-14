## 1. 量測與關卡

- [ ] 1.0 在動任何程式之前，於本機執行 `cd backend && uv run pytest -m 'not redis' tests/integration/account --durations=10 -q -p no:cacheprovider` 並記錄總時間與 setup、call 時間，作為「改動前」數字；同一台機器、同一組指令 [@backend-developer]
- [ ] 1.1 實驗（不提交）：暫時把 `backend/app/main.py` 的 `assert_unique_operation_ids(app)` 與 `backend/app/core/openapi.py` `install_openapi` 內的呼叫改成空操作，以 1.0 同一組指令再量一次，記錄省時比例後用 `git checkout -- backend/app` 還原（D1）[@backend-developer]
- [ ] 1.2 關卡：省時 < 5% 時停止，不做第 2 到 4 組；把 1.0、1.1 的數字與 design.md Context 的剖析結論回報維護者，並在 issue #1039 第 4 項留下紀錄，等維護者決定。省時 ≥ 5% 才繼續 [@backend-developer]

## 2. 檢查與快取（TDD，僅 1.2 通過時執行）

- [ ] 2.1 先在 `backend/tests/unit/test_openapi.py` 寫失敗測試，涵蓋 spec 的五個新 Scenario（先建無撞名 app 再建撞名 app 仍失敗、組裝後掛撞名路由器在 `app.openapi()` 失敗、組裝後掛無撞名測試路由不被誤擋、相同撞名集合連續兩次都失敗、帶 `SKIP_OPERATION_ID_CHECK=1` 等環境變數仍失敗）；既有三個撞名測試不得放寬 [@backend-developer]
- [ ] 2.2 在 `backend/app/core/openapi.py` 依 D2 實作：指紋由公開屬性算出、行程層字典只快取通過、撞名不寫入、沒有公開清除或停用入口；`assert_unique_operation_ids` 的簽名、錯誤訊息與 `create_app`、`install_openapi` 兩個呼叫點維持不變。指紋無法只靠公開屬性取得時，回到 1.2 的停止處置 [@backend-developer]

## 3. 驗證與量測

- [ ] 3.1 在 `backend/` 執行 `uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app`，再跑 SQLite（`uv run pytest -m 'not redis'`）與 PostgreSQL（`TEST_DATABASE_URL=… uv run pytest -m 'not redis'`，0 skipped）兩輪與 Redis 測試（`TEST_REDIS_URL=… uv run pytest -m redis`），全部通過；跑測試替身邊界檢查確認沒有新增違規 [@backend-developer]
- [ ] 3.2 以 1.0 同一組指令量改動後時間，把前後數字與差異寫進 PR 本文 [@backend-developer]

## 4. 契約與文件

- [ ] 4.1 確認沒有 API 異動：執行 `cd backend && uv run python -m app.scripts.export_openapi` 後 `git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json` 為空 [@backend-developer]
- [ ] 4.2 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`：`openapi.py` 一列、§app factory 步驟 7、§OpenAPI 匯出與 operationId 檢查的「重複檢查」一列補上行程層快取與「撞名不快取、路由集合變動重新檢查、沒有關閉途徑」，決策紀錄加一列（日期由新到舊、理由一句、連 issue #1039）[@backend-developer]
