# Tasks

## 1. 共用儲存與部署驗證

- [x] 1.1 在 `backend/app/core/upload_storage.py` 提供用途政策、受控範圍、有界讀寫、型別化錯誤及批次暫放、定稿、保留和回復。以 `backend/tests/unit/test_upload_storage.py` 測純檔名、政策與正規路徑驗證。以 `backend/tests/integration/test_upload_storage.py` 測真實檔案的內容拒絕、200 MB 級上限與有界讀取、既有合格檔案保留、同名及並行批次隔離、隱藏暫放、原範圍／跨範圍／符號連結／平台別名、確認失敗回復、提交未知先保留、重複與故障後重試、已確認成功不被後續回復。負向斷言涵蓋安全的錯誤資訊及其他批次內容無異動。依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的入口與交易邊界。驗證：`cd backend && uv run pytest tests/unit/test_upload_storage.py tests/integration/test_upload_storage.py`，以及後端 Ruff、mypy、匯入邊界與檔案行數檢查。（D1–D3、D5） [@backend-developer]
- [x] 1.2 在 `backend/app/core/config.py` 的 API `Settings` 新增儲存根目錄，濃縮同檔設定層級說明以符合 B11。`backend/tests/unit/test_config.py` 驗證預設值、環境覆寫、設定載入不寫入和 API 專用設定。更新 `backend/Dockerfile`、`docker-compose.yml`、`docker-compose.prod.yml` 與 `.env.example`，讓兩層後端以非 root 使用專用持久 volume 並說明本機覆寫。驗證：設定及 B11 測試通過。兩份 `docker compose config --format json` 只讓後端掛載該 volume 且沒有新增對外服務。各以獨立測試專案實際建立專用具名 volume，讓原容器經共用介面寫入一份合格測試檔並保留，再重建後端，核對不同容器 ID、同一 volume、非 root 權限與完整位元組讀回。比較兩層 volume 的實際名稱，驗證互相隔離。只清理由這次驗證新建的容器與 volume，保留可重跑指令及兩層結果。（D4、D5） [@backend-developer]
- [x] 1.3 執行 `pnpm api:sync` 重新產生 OpenAPI 與前端型別，核對 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/` 均與起點相同。核對共用儲存沒有公開入口，兩層只由後端掛載，未新增靜態掛載、HTTP 端點或錯誤碼。驗證：SQLite 與 PostgreSQL 全套後端測試及現行 OpenAPI 漂移檢查通過，接受報告記錄兩輪結果。（D3、D5、`api-contract.md`） [@backend-developer]

## 2. 開發文件與排程（可平行）

- [ ] 2.1 在 `docs/development/workflow/local-development.mdx` 說明本機上傳根目錄、兩層後端專用 volume、保留 volume 的重建方式，以及移除 volume 會一併刪除該層上傳資料。驗證：說明與 `.env.example`、兩份實際 Compose 設定及重建實測一致，文件格式與連結檢查通過。（D4、D5） [@technical-writer]
- [ ] 2.2 在 `docs/product/roadmap.mdx` 同步 §排序依據第 7、8 條與 §決策紀錄。依已核定的依賴記錄 #758 與 #730 可並行、#759 分別依賴兩者、#866 依賴 #758。新決策列依日期由新到舊排列。驗證：文字與 GitHub blocked-by 關係、2026-12-02 核定內容及原有排程一致，文件格式與連結檢查通過。（`clarification.md`、`design.md` §Migration Plan） [@technical-writer]

## Workflow follow-up

- 獨立審查與驗收逐一核對技術 Scenario、兩種部署的實際重建證據、既有 API 無漂移及 roadmap 的依賴同步。將命令與結果寫進 `acceptance.md`。本次沒有直接覆蓋產品規格驗收表列，按各下游 issue 驗收。
- 驗收通過後歸檔同一變更。PR Test Plan 核對兩層 Compose 及其他適用 CI 全數通過後再合併。
