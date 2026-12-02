# Design

## Context

pytest 以 `backend/tests/` 為測試根目錄，現有測試同時仰賴 Python 套件名稱、`conftest.py` 的目錄作用範圍和相對於測試檔的資源路徑。遷移動機見 [proposal.md](proposal.md)，逐檔映射見 [system-design.md](system-design.md) §搬移矩陣。

## Goals / Non-Goals

**Goals**

- 讓主責模組的測試可用目錄獨立執行，保留共用測試的層級與 harness 行為。
- 用逐案證據核對搬移、fixture 取用、Scenario 追溯及測試替身邊界。

**Non-Goals**

- 適用範圍以 `system-analysis.md` §範圍為準。API 契約沿用 `api-contract.md` 所記錄的現況。

## Decisions

### D1 保留 pytest 套件匯入模式

依 `system-design.md` §搬移矩陣，同一批次完成五個模組目錄、各自的 `__init__.py` 與對應測試搬移。pytest 用原有模式匯入，各測試的套件名稱保留測試層級及模組資訊，兩層同名檔可同時收集。變更全域匯入模式會影響整套測試的匯入行為。依新目錄深度校正 `test_account_contract_surface.py` 讀取 `backend/openapi.json` 的路徑，並核對同批相對匯入與資源引用。

### D2 以 fixture 使用範圍決定位置

按 `system-design.md` §Fixture 與共用測試支援，將 Google 與註冊專用 fixture 從整合層移入 `backend/tests/integration/account/conftest.py`，交易、資料庫重置和共用應用程式仍由原層級提供。沿用原 fixture scope 與替身注入時機，讓兩種帳號 harness 仍在發請求前使用同一個替身處理三種計數。同步原有守門測試的 fixture 路徑、Seeder 例外和唯一真 Redis 檔案路徑，讓搬到巢狀目錄的測試仍接受同樣的限制。

### D3 以逐案資料與掃描探針驗證搬移

只比 pytest 統計數無法發現等量遺漏及重複收集。依 `system-design.md` §關鍵情境，在同一組測試設定留存基準與變更後的完整 `nodeid`，只用逐檔映射還原檔案部分，再比對含 `integration`、`postgres`、`redis` marker 的排序多重集合。用 `scanTestTags` 的 `key`、`location` 和 `file` 同樣比較 Scenario 命中，另檢查 `malformed`。檔案行號供定位，位置相等依路徑映射判定。保留指令、版本與輸出供獨立驗收重現。

在暫存副本使用 CI 版本的 Semgrep，以巢狀 integration 與 unit 的相同規則探針確認既有掃描範圍。移除探針後，用專案現行規則跑乾淨掃描和樣本驗證。模組層與完整測試均依原 marker 選擇執行，對同一測試資料庫依序執行。

### D4 同步現行的路徑引用並證明契約一致

使用 `system-design.md` §搬移矩陣逐檔查找舊路徑。校正 `backend-modules.mdx` 的 Redis 測試路徑與搬移測試內指向其他測試的現行 docstring，並檢查 §常駐文件異動所列文件。依 `api-contract.md` 沿用既有契約，再重新匯出兩份 OpenAPI 文件並產生前端 API 型別，以位元組及 Git 狀態確認契約產物一致。

## Risks / Trade-offs

- 同名檔或匯入錯誤可在收集階段攔下。完整 `nodeid` 保留案例名稱與所有參數，模組目錄再獨立收集及執行。
- fixture 僅由較上層 `conftest.py` 提供時，跨目錄使用可能不易察覺。完整 SQLite、PostgreSQL 與 Redis 驗證連同各模組獨立執行，覆蓋共用組裝及專用 fixture 的取用。
- 流程範例可先列出已定落點，歷史檔與合成樣本也可能出現相同檔名。以實際舊路徑與引用用途判定需要校正的現行檔案。

## Migration Plan

測試目錄、fixture、守門路徑與文件在同一個可驗證的提交交付。回滾時整體還原該提交即可，資料庫沿用原有 migration。
