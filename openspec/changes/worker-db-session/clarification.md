# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份。`specs/`、`design.md`、`tasks.md` 尚未產生，只能對它們檢查的項目標「後續產物」。

本 change 是共用基礎設施，`docs/specs/` 沒有對應的規格頁，需求依據改追溯到 issue #862、`AGENTS.md` §Project Board and Dispatch（Size gate、Dependencies）、ADR-003 D7／D8、ADR-008 D2／D10／D11、`backend-agent-rules.mdx` B3／B4／B7／B10，以及 #726 `login-state-security` system-design §依賴 的 R1 至 R4。

`sa` 留下 9 題待決問題，全部是技術選擇；維護者於 2026-11-30 在對話中授權照建議採用，`system-design.md` §依據與已定案的前提 已逐題落點，本關卡不再重問，只在下方留痕。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                                                                                                                                                                                                           | 問題數                |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------- |
| 規格完整性       | 通過：issue #862 的四項驗收條件在 proposal 都有對應（連線落地、兩種資料庫的測試、常駐文件、roadmap 同步）；#726 要求的 R1 至 R4 在 system-design §元件清單 逐條對到；spec delta 涵蓋 Scenario 屬後續產物                                                                                                                                                                       | 0                     |
| API Contract     | 通過：`api-contract.md` 明寫本次無端點、無欄位、`openapi.json` 不應有差異；與 proposal §Impact、ui-design 一致                                                                                                                                                                                                                                                                 | 0                     |
| 邏輯一致性       | 通過：sa 需求矛盾 2（B3「一個 task 一個 session」與 #726「每批自己 commit」）由定案 4 解開，兩份一致；proposal 的 Capabilities（新增 `worker-database`、無修改）與 system-design 的改動範圍一致；`runtime-config` 只接受 `postgresql://`、`postgresql+asyncpg://`、`postgres://` 的規則不變，`sync_database_url()` 從正規化後的 `postgresql+asyncpg://` 換前綴，三種寫法都涵蓋 | 0                     |
| 可行性           | 通過：技術棧符合 `architecture.mdx` §驅動與設定存放（同步驅動 `psycopg2`）；新相依以 `uv add` 加入（Hard Rule 3）；程式不 import `psycopg2`，不需新的 import-linter 入口契約；`app/worker.py`、`app/scheduler/` 不動，既有「Scheduler entry does not import modules」等契約不受影響；未碰 `architecture.mdx` §待決 的兩列                                                      | 1（Q1，已依授權決議） |
| 邊界情況         | 通過：例外時 rollback 後往上丟、結束一律 close；fork 後以 pid 判斷重建；不帶資料庫設定的行程（API 排入端、scheduler 容器）建 app 不連資料庫；Lite 層 API 與 worker 同時寫 SQLite 時有界等待 5 秒，逾時 task 失敗、每日工作冪等隔天補做；連線逾時沿用 5 秒。查詢參數的驅動差異見 Q1                                                                                             | 0                     |
| 跨功能影響       | 通過：只動 `app/core/`（`config.py`、`db.py`、`celery_app.py`、新檔 `worker_db.py`）；無資料表、無 migration，資料表字典與 ER 不動；被 #726 依賴（blocked-by 已設），#757 之後使用；Compose 的 worker 已有資料庫設定與 Lite volume，不需改                                                                                                                                     | 0                     |
| 可測試性         | 通過（Scenario 名稱的沿用屬後續產物）：七個關鍵情境都可由 pytest 驗證；兩種資料庫都測，PostgreSQL 直接呼叫 task 函式不用 eager（`config.py` 不允許 eager 與 `DATABASE_URL` 並存）；CI 的 `backend-postgres` job 已有 `postgres:16` service；斷言含 `pool.checkedout() == 0`、PRAGMA 值、`UtcDateTime` 兩驅動讀回一致、延遲建立、fork 重建、signal 觸發 dispose                 | 0                     |
| 規格範圍         | 通過：proposal 明列不含清除、保留、稽核邏輯，不登記新 task 或 `DAILY_JOBS`；證明用 task 只放 `backend/tests/`；不改 `docs/specs/`、`00-prd.mdx`、`design/prototype/`；tasks 是否超出範圍屬後續產物                                                                                                                                                                             | 0                     |
| 任務設定驅動     | 通過：本 change 只提供連線，與標記任務類型無關，沒有任何任務類型分支或專用欄位（Hard Rule 5）                                                                                                                                                                                                                                                                                  | 0                     |
| 測試集答案不外露 | 通過：不新增標記員可到達的端點或畫面，不讀寫標準答案（Hard Rule 6）                                                                                                                                                                                                                                                                                                            | 0                     |

## 決議（Q）

### Q1. `DATABASE_URL` 的查詢參數在兩個 PostgreSQL 驅動之間不通用

- **來源**：`system-design.md` §技術待決問題 T1
- **問題**：`sync_database_url()` 只換前綴、查詢字串原樣。asyncpg 專用的參數（例如 `?ssl=require`）psycopg2 不認得（它用 `sslmode=`），同一個 `DATABASE_URL` 可能讓 API 連得上而 worker 連不上。目前 `docker-compose.prod.yml` 與 `.env.example` 的 `DATABASE_URL` 都沒有查詢字串，現況不受影響。
- **決議**：本單不轉譯查詢參數；在常駐文件 `backend-modules.mdx` §資料庫雙層 寫明「`DATABASE_URL` 的查詢參數兩個驅動都要認得」。日後需要 TLS 等參數時，由那個 change 決定轉譯規則。
- **理由**：現況沒有任何部署帶查詢字串，轉譯規則沒有實際需求可依；寫明限制比猜一套對照表安全。這是技術選擇，維護者授權照建議採用。
- **已回修**：無需回修上游；交給 `tasks.md` 的常駐文件工作項
- **日期**：2026-11-30（維護者於對話中授權本 change 的技術待決照建議採用）

### 留痕：sa 的 9 題待決

維護者 2026-11-30 授權照建議採用，`system-design.md` §依據與已定案的前提 第 1 至 9 列為落點：同步驅動 `psycopg2-binary`；`sync_database_url()` 推導、不加環境變數；SQLite busy timeout 5 秒、不用 WAL；`contextmanager` 入口、不自動 commit、例外 rollback 後往上丟、`expire_on_commit=False`；engine 延遲建立、以行程持有、結束時 dispose；常駐文件與 roadmap 由 apply 的 tasks 改；PostgreSQL 測試直接呼叫 task 函式；證明用 task 不登記到 `app/worker.py`。

## 已修正（P）

| 編號 | 位置                                                                               | 問題                                                                                                                                                                                                                                                                                             | 修正                                                                                                                                                                                                                               |
| :--- | :--------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | 本文件 §交給後續產出 的 tasks；`system-design.md` §常駐文件異動；`tasks.md` 群組 2 | 把 `backend-modules.mdx` 的修改交給 `[@technical-writer]` 在 apply 時改，違反 `openspec/config.yaml` 的兩條規則：system-design 動到 `app/core/` 基礎建設時要**先改**該檔的「後端基礎建設」節；依實作校正常駐文件由寫那段程式的實作角色在自己的 task 內完成，不另拆 `[@technical-writer]` 的 task | `sd` 在規劃階段先改 `backend-modules.mdx`；`tasks.md` 改由 `[@backend-developer]` 在自己的 task 內依實作校正該檔；`[@technical-writer]` 只留 `docs/product/roadmap.mdx`（不是常駐文件）。`design.md` D8 的「刻意例外」說法一併拿掉 |

## 移出本次的驗收標準

無（本 change 沒有對應的規格頁驗收標準）。

## 交給後續產出

- **specs**：新 capability `worker-database`；每條 requirement 的「來源」寫 issue #862 與 ADR／規則條號（ADR-003 D7／D8、ADR-008 D2／D10／D11、B3／B4／B7／B10），不寫 NN-NN；Scenario 名稱沿用 `system-design.md` §關鍵情境 的七個標題。
- **design**：照 `system-design.md` 的元件清單與狀態圖寫，公開入口名稱固定為 `worker_session(app)`（#726 依此撰寫），Q1 的限制寫進風險與取捨。
- **tasks**：
  - `[@backend-developer]` 實作與兩種資料庫的測試，新相依以 `uv add psycopg2-binary` 加入，`backend/openapi.json` 不得有差異。
  - `docs/diagrams/architecture/backend-modules.mdx` 已由 `sd` 在規劃階段改好（含 Q1 的限制句，見 P1）；`[@backend-developer]` 在自己的 task 內依實作校正它，照 `openspec/config.yaml` 的常駐文件四條寫法。
  - `[@technical-writer]` 改 `docs/product/roadmap.mdx`（`## 排序依據` 與其決策紀錄記 #862 插在 #726 之前）。
  - 不另建 CI job；驗證以 `backend-sqlite`、`backend-postgres` 兩個既有 job 為準。
