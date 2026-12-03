# Proposal

## Why

本人儲存替換或移除頭像後，舊網址雖已立即失效，失去業務引用的實體檔目前沒有安全回收者，提交結果不明或補償中止也可能持續留下孤兒檔。這項變更要在不誤刪現用頭像與其他帳號私有檔案的前提下，建立可重試、可驗收的回收生命週期。

## What Changes

- 在本人頭像替換或移除確認生效的同一筆業務交易中，記錄舊私有物件已解除引用及最早可刪除時間；交易未提交或結果不明時不得據此刪檔。
- 為 `profile-avatar` 私有範圍加入精確、冪等的單物件刪除能力；刪除前重新核對該帳號目前的頭像參照，不能以路徑、跨帳號 scope 或未驗證輸入指定目標。
- 由每日工作分批回收解除引用已滿 24 小時的候選；service 使用 240 秒內部預算，排程維持 270 秒 soft limit 與 300 秒 hard limit。單一候選失敗時保留該候選並繼續其餘候選，執行紀錄只含固定計數。
- 只回收已提交的候選，並在刪除前重新核對目前 `avatar_url`；提交結果不明的新檔與過去 crash、補償失敗或舊版本留下的孤兒檔不在本次掃描，交由 #930。
- 以同一套 Alembic schema 與行為契約驗證 SQLite、PostgreSQL 的替換、移除、並行、重試、儲存故障及提交結果不明情境，留下可重跑命令與結果。
- 不新增或修改 HTTP 端點、request、response、錯誤碼、前端路由、畫面、文案或 `docs/specs/` 需求；既有舊網址立即失效與本人授權行為維持不變。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `account-profile`：補上本人頭像引用解除後的候選建立、安全回收，以及並行與提交結果不明時不得傷及現用頭像的可測行為。
- `upload-storage`：補上只有在業務引用已確認解除後，才可在同一私有 scope 精確、冪等刪除物件的契約。
- `account-retention`：補上只由每日維護工作執行頭像實體回收，以及 24 小時期限、240 秒內部預算、270／300 秒排程上限、重跑、失敗保留並繼續與無使用者 API 行為。

`daily-scheduler` 不修改 requirement：本次沿用它既有的 config-driven 登記、`default` 佇列、每日一次、300 秒上限、冪等與分批續跑契約。

## Impact

- 後端：`backend/app/modules/account/` 的 profile service、model、repository、回收 service、Celery task 與測試；`backend/app/core/upload_storage.py` 的精確刪除介面；`backend/app/core/config.py` 讓 API 與 worker 共用私有儲存根目錄。
- 資料庫：新增 `account_avatar_reclaim_candidate` 候選表及 Alembic migration，SQLite 與 PostgreSQL 使用相同欄位、複合主鍵、FK、CHECK 與索引。
- 執行環境：`app/worker.py` 登記工作；Lite 與正式 compose 讓 worker 掛載 API 使用的同一個私有 uploads volume。本次不新增掃描游標表或 `UploadStorage` 列舉介面，完整孤兒掃描交由 #930。
- 常駐文件：更新 `docs/diagrams/architecture/backend-modules.mdx`、`data-table-dictionary.mdx` 與 `database-schema.er.json`；`pnpm check:er` 已驗證一致。
- API 與 UI：無變更；`backend/openapi.json`、生成的前端型別、`error-codes.mdx`、`endpoint-authorization.mdx` 與 `frontend-routes.mdx` 不應產生差異。
- 相依套件：不新增 Python 或 JavaScript 套件。

## 需求來源與決議

- 規格 01-04 §業務流程「改個人資料」、§個人資料 › 頭像 第 1–6 條、§卡控機制、§邊界情況、§已確認決議 Q5、Q8、Q10，以及 01-04-S11～S16、S62。
- PRD §使用者角色、§權限矩陣「01 帳號」、§範圍內、§Site Map；`docs/specs/index.mdx` §模組地圖與 `docs/specs/glossary.mdx` 的本人個人設定術語。
- Issue #916 說明與驗收條件第 1–3 項；`profile-avatar` change 的 clarification Q1；既有 `account-profile`、`upload-storage`、`daily-scheduler`、`account-retention` capabilities。
- `clarification.md` Q1：存檔交易只記錄候選，實體刪除只由每日維護工作執行。
- `clarification.md` Q2：保留期限為從 `detached_at` 起 24 小時，任何重試不得提早期限。
- `clarification.md` Q3：未知提交結果不是證據；只刪除已提交候選，刪除前重查目前 `avatar_url`。
- `clarification.md` Q4：不做全量孤兒掃描、不新增游標表或列舉介面，相關範圍交由 #930。
