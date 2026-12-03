# Tasks

## 1. 候選資料表與 migration

- [ ] 1.1 在 `backend/app/modules/account/models.py` 新增 `account_avatar_reclaim_candidate` model，建立 `backend/alembic/versions/<revision>_create_account_avatar_reclaim_candidate.py` 的可逆 migration，並在 `backend/tests/integration/account/test_account_schema.py`、`backend/tests/integration/test_migrations.py` 驗證複合主鍵、CASCADE FK、時間 CHECK、`eligible_at` 索引及 SQLite／PostgreSQL upgrade、downgrade；依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `docs/diagrams/architecture/database-schema.er.json`，為新表標記已落地與 Alembic revision，執行 `pnpm check:er`，並分別以 SQLite 與 `TEST_DATABASE_URL=postgresql+asyncpg://...` 執行相關 pytest 檔案通過。 [@dba]

## 2. 頭像候選寫入、精確刪除與每日回收

- [ ] 2.1 以 TDD 擴充 `backend/app/core/upload_storage.py` 的同 scope 單物件精確刪除與 `DELETED`／`NOT_FOUND` 結果，在 `backend/tests/unit/test_upload_storage.py`、`backend/tests/integration/test_upload_storage.py` 覆蓋重複刪除、檔案已不存在、不安全輸入、符號連結、儲存故障與其他帳號 scope 絕不受影響；分別以 SQLite 與 PostgreSQL 測試設定執行通過。 [@backend-developer]
- [ ] 2.2 在 `backend/app/modules/account/repository/avatar_reclaim.py`、`backend/app/modules/account/service/profile.py` 實作同交易候選寫入與注入時鐘，在 `backend/tests/unit/account/test_profile_avatar.py`、`backend/tests/integration/account/test_profile_avatar_transactions.py` 覆蓋替換、移除、純文字更新、空或 legacy 舊值、相同物件、重試不提早、明確未提交沒有候選、提交結果不明不建立額外候選且不刪檔；分別在 SQLite 與 PostgreSQL 執行通過。 [@backend-developer]
- [ ] 2.3 在 `backend/app/modules/account/repository/avatar_reclaim.py`、`backend/app/modules/account/service/avatar_reclaim.py` 實作穩定排序、每批最多 500 筆、24 小時期限、300 秒預算、本人列鎖與刪前 fresh read，在 `backend/tests/unit/account/test_avatar_reclaim_policy.py`、`backend/tests/integration/account/test_avatar_reclaim.py` 以注入時鐘覆蓋 23 小時 59 分不刪、24 小時後刪、同物件被設回目前頭像不刪、並行替換與回收、檔案已不存在即完成、儲存故障保留候選並重試、提交結果不明且無候選時不刪、其他帳號檔案永遠不刪，以及同日重跑；每個 Scenario 都在 SQLite 與 PostgreSQL 執行，且不新增全量掃描、列舉或游標程式與測試。 [@backend-developer]
- [ ] 2.4 在 `backend/app/modules/account/tasks.py`、`backend/app/worker.py` 登記無參數的頭像每日回收工作並沿用 `default` 佇列與 300 秒上限，在 `backend/tests/integration/account/test_account_retention_tasks.py`、`backend/tests/unit/test_worker_assembly.py`、`backend/tests/unit/account/test_account_retention_log.py` 覆蓋排程登記、批次結果、重試與 log 只有固定計數、不含帳號、物件鍵、路徑、檔案內容、任務或答案資訊；以 SQLite 與 PostgreSQL 執行整合案例通過。 [@backend-developer]
- [ ] 2.5 將 `upload_storage_root` 移至 `WorkerSettings` 並讓 API `Settings` 繼承，在 `backend/app/core/config.py` 與 worker assembly 建立共用 `UploadStorage`，以 `backend/tests/unit/test_worker_settings.py`、`backend/tests/unit/test_worker_assembly.py` 驗證 API 與 worker 讀相同設定、載入設定時不建立目錄，且缺少或不安全設定以既有方式失敗。 [@backend-developer]
- [ ] 2.6 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的 account 分層、每日工作、共用上傳儲存、設定與決策紀錄，確認正文只寫現況、表數與類別簽章符合程式，並執行 `pnpm exec notecraftapp build docs --rebuild` 通過。 [@backend-developer]
- [ ] 2.7 重新產生 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated`，執行 `cd backend && uv run python -m app.scripts.export_openapi`、`pnpm --filter frontend api:generate`，確認生成檔無漂移且與「本次無 API 變更」的 `api-contract.md` 一致。 [@backend-developer]

## 3. Lite 與正式部署的私有 uploads 接線

- [ ] 3.1 修改 `docker-compose.yml` 與 `docker-compose.prod.yml`，讓 worker 設定 `UPLOAD_STORAGE_ROOT=/app/uploads` 並掛載與各自 backend 相同的 `label-suite-uploads:/app/uploads`，不把 volume 掛給 scheduler、migrate、frontend 或 database；以 `docker compose config` 與 `docker compose -f docker-compose.prod.yml config` 檢查兩種部署的展開設定，並在各部署由 API 寫入測試物件、重建 worker、由每日工作處理同一物件以驗證 volume 可見性與部署隔離。 [@backend-developer]
- [ ] 3.2 更新常駐文件 `docs/development/workflow/local-development.mdx`，把私有 uploads 掛載者與 `UPLOAD_STORAGE_ROOT` 讀取者改為 API 與 worker，補上兩種 compose 重建 worker 仍使用同一部署 volume 的操作說明；核對 `.env.example` 的既有設定敘述一致，並執行 `pnpm exec notecraftapp build docs --rebuild` 通過。 [@technical-writer]

## 4. 雙資料庫整合驗證

- [ ] 4.1 以 SQLite 執行本 change 影響的 migration、profile avatar、upload storage、account retention、worker assembly 與 log 測試，再執行 `cd backend && uv run pytest -m 'not redis'`、`uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app`；確認所有新增 Scenario 通過並記錄 pytest 摘要與 skipped 數量。 [@backend-developer]
- [ ] 4.2 以隔離的 PostgreSQL 16 設定 `TEST_DATABASE_URL=postgresql+asyncpg://...`，執行 `cd backend && uv run pytest -m 'not redis'` 並確認 0 skipped；對照 SQLite 結果逐項確認替換、移除、23 小時 59 分、24 小時、同物件設回、並行、檔案不存在、儲存故障、未知提交、跨帳號隔離、300 秒續跑與重跑行為一致。 [@backend-developer]
- [ ] 4.3 在 repo 根目錄執行 `pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate avatar-file-reclaim --strict`，並確認 `git diff` 不含全量孤兒掃描、`UploadStorage` 列舉介面、掃描游標表、HTTP contract 或 UI 變更。 [@backend-developer]
