# Proposal

## Why

既有頭像回收只處理已提交的候選，無法發現功能上線前、行程中止、補償失敗或資料庫提交結果不明後確認無引用而留下的實體孤兒檔。這些檔案需要在本人頭像私有範圍內以可續跑、可重查且不傷害目前頭像的方式納入既有 24 小時回收生命週期。

需求來源：Issue #930 驗收條件第 1～4 項；規格 01-04 §個人資料 › 頭像、§卡控機制、§邊界情況「並行儲存或結果未確認」；Issue #916 `clarification.md` Q3、Q4；`upload-storage`、`account-profile`、`account-retention` 既有 capability；backend-agent-rules B9、B11、B13、B14。

## What Changes

- 為 `profile-avatar` 私有命名空間增加有界、穩定排序的分頁列舉，回傳正規 owner 與不透明物件鍵，不暴露實體路徑、未定稿檔案或其他上傳用途。
- 以持久 owner 加物件游標記錄掃描輪次與最後已提交位置，讓每日工作在 300 秒硬上限內中止並跨日續跑；同一物件的判斷與游標推進以短交易提交。
- 掃描先鎖定並重讀 owner 的目前頭像，排除仍被引用的物件；第一次確認無引用後才開始 24 小時保留，重跑不重設首次確認時間。
- 沿用既有頭像回收候選與每日精確刪除流程，刪除前再次鎖定並核對目前引用；並行替換、移除、未知提交後 reconciliation 與重跑都不得刪除最後已提交的目前頭像或其他帳號的檔案。
- 讓 SQLite 與 PostgreSQL 以相同可觀察行為驗證分頁、中止續跑、首次確認、24 小時、刪前重查、並行與固定計數紀錄。
- 不新增 UI、HTTP API、使用者角色、permission key 或外部相依套件；沒有破壞性 API 變更。

上列具體取捨仍受 `system-analysis.md` 的 8 個待決問題約束，尤其是是否沿用既有候選、列舉已知帳號或整個命名空間、未知 owner 的處置，以及與既有回收工作的預算與先後。建議答案已列在 `system-design.md` §技術待決問題與建議，需由 clarification 關卡確認後才能形成後續 spec delta 與實作設計。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `upload-storage`：新增只限私有命名空間、總量有界且可由穩定游標續跑的已定稿物件列舉行為與安全失敗界線。
- `account-retention`：每日頭像維護增加孤兒發現、持久續跑、首次確認後 24 小時、刪除前重查、並行安全、可重跑與固定計數紀錄。

## Impact

- 後端共用儲存：`backend/app/core/upload_storage.py` 與安全路徑 helper 需支援命名空間內的有界列舉和值物件，但維持同步、內部專用與不暴露路徑。
- 帳號模組：新增孤兒掃描 service、同步 repository、游標 model 與 Alembic migration；既有 `reclaim_avatar_files` 共享 240 秒內部 deadline，先處理到期候選，再以剩餘預算續跑掃描。
- 資料：新增 `account_avatar_orphan_scan_cursor` 單列持久游標；既有 `account_avatar_reclaim_candidate` 不改欄位，只增加掃描的 insert-if-absent 寫入來源。
- 驗證：增加 core 列舉單元測試，以及 SQLite、PostgreSQL 的 worker 整合、並行與重跑紀錄；不執行資料回填，部署後從私有儲存第一輪開始逐步發現既有孤兒。
- 常駐文件：`data-table-dictionary.mdx`、`database-schema.er.json`、`backend-modules.mdx` 已依規劃同步；`pnpm check:er` 通過。
- 不影響 `docs/specs/`、PRD、prototype、前端路由、OpenAPI、錯誤碼或端點授權。
