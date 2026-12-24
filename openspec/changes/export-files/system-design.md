# System Design

本文件是 change `export-files`（issue #769）的後端設計。用詞沿用 `system-analysis.md`；十一題的決定照 #769 2026-12-23 的留言，之後的三題、修正與規劃審閱照 `clarification.md`。下載的端點與錯誤碼在 `api-contract.md`。

本 change 建在 #1199 之上；#1147、#1199 都已合併。2026-12-24 依規格 03-03 §匯出 第 48 到 59 條與目前的 `main` 修訂，差別見 `system-analysis.md` §待決問題。

## 決定

| #   | 決定                                                                                    | 理由                                                                                                                |
| :-- | :-------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| D1  | 全部放在 `task` 模組，沒有跨模組呼叫                                                    | `task_export` 兩張表本來就歸 `task`；使用方 #1260 也在同一個模組                                                    |
| D2  | 三段：先記「處理中」、再存檔、最後標成可下載。存檔時沒有開著的交易                      | 存 1 GB 要幾秒到十幾秒，不能鎖住資料庫                                                                              |
| D3  | 摘要與大小邊寫邊算，不改 `UploadStorage`                                                | 儲存只要一個可以讀的串流；包一層就能算                                                                              |
| D4  | 單檔上限維持 **1 GB**（1,073,741,824 位元組）                                           | 實測守得住，見 §量測                                                                                                |
| D5  | 下載先把整個檔案核對一次，再從同一個開著的檔案交付                                      | 規格要求驗證過才交付，所以檔案要讀兩次。同一個開著的檔案，核對的與交付的一定相同                                    |
| D6  | 交付前鎖住那一列，把登入、角色、權限與記錄的狀態全部再判斷一次，連同稽核一起 commit     | 排隊與核對的期間可能失去權限、到期或被撤銷。稽核寫不成就不交付                                                      |
| D7  | 清掉檔案後把 `artifact_ref` 改成空值，不加「已清除」的欄位                              | `ready` 而沒有檔案，只有這一個意思                                                                                  |
| D8  | 「清掉沒人用的整批檔案」從 #1199 的 `OrphanFileService` 抽到 `app/core/`                | 迴圈與界線完全相同，會刪使用者檔案的程式只留一份。`dataset` 改成呼叫它，結果不變                                    |
| D9  | 不可變由條件式 `UPDATE`、CHECK 與測試守住，不用觸發器                                   | 規格沒有要求資料庫擋；改記錄的程式只有一個 repository。檔案本身已由儲存層擋：同一個物件鍵寫不了第二次               |
| D10 | 拒絕下載一律用 `409`，權限 `403`、看不到 `404`                                          | 本專案「看得到但狀態不允許」都是 `409`；不為這裡引進 `410`                                                          |
| D11 | 「被撤銷」不存任何欄位，每次讀記錄時用同一句查詢算出來                                  | 規格要在下載的當下判斷，條件不再成立時就能再下載；另存一份就要在封存、停用、移除與恢復時同步，漏一處就不對          |
| D12 | 任務已封存時的「被撤銷」，由這個端點在授權拒絕之後換掉原因；`Authorizer` 與四段順序不動 | 封存的任務沒有生效的角色，授權在第 2 步就停。改共用的讀角色會影響每一個端點；在這裡只換拒絕的原因，不可能放行任何人 |

## 量測

2026-12-23，用 #1199 分支的 `UploadStorage`，檔案剛好 1 GB。容器是目前的後端映像，限制 1 GB 記憶體、1 顆 CPU。

| 量什麼                                      |         開發機（8 核） |                                  容器 |
| :------------------------------------------ | ---------------------: | ------------------------------------: |
| 存檔加摘要，一塊 64 KB                      |                 2.1 秒 |                               10.1 秒 |
| 存檔加摘要，一筆一筆產生 JSON（最慢的寫法） |                10.4 秒 |                               16.3 秒 |
| 多 1 個位元組：停下、刪掉寫到一半的檔案     |                 2.5 秒 |                                3.6 秒 |
| 下載前核對整個檔案                          |                 0.7 秒 |                         0.9 到 1.0 秒 |
| 下載：第一個位元組、全部收完（一塊 256 KB） |            0.7、1.5 秒 |                           0.8、2.3 秒 |
| 同上，一塊 64 KB（附件下載現在的大小）      |            1.0、3.4 秒 |                           1.4、5.8 秒 |
| 四個人同時下載                              |                 3.2 秒 | 第一個位元組最慢 4.9 秒，全部 10.9 秒 |
| 行程的記憶體                                | 存檔 23 MB；下載 65 MB |                存檔 26 MB；下載 61 MB |
| 下載時其他請求最多多等                      |                32 毫秒 |                               85 毫秒 |
| 下載到一半刪掉檔案                          |     照樣收完，摘要相同 |                                沒有量 |

- **1 GB 不必調低。** 背景工作的硬上限是 300 秒，存檔只用掉十幾秒，其餘都留給 #1260 產生內容。
- Nginx 對 `/api/v1/` 已經不緩衝，等第一個位元組的上限是 60 秒；每秒讀不到 18 MB 的磁碟才會超過。Nginx 不必改。
- 經過 Nginx 的完整下載與每日清理的刪檔速度，2026-12-24 以兩種編排量過，見 §接近 1 GB 的驗收：第一個位元組 1.0 到 2.0 秒，全部約 10 秒；清理不到 0.5 秒。

## 儲存

沿用 `UploadStorage`，命名空間 `task-export`，擁有者是任務的識別碼。一筆匯出一批、一批一個檔案。

**依賴這幾樣**，都已在 `main`，2026-12-24 核對過名稱：

| 用什麼                                                                                   | 在哪裡                                      | 用在                                                              |
| :--------------------------------------------------------------------------------------- | :------------------------------------------ | :---------------------------------------------------------------- |
| `UploadListing.list_stale_batches(namespace, cutoff, after, limit, entry_budget)`        | `core/upload_listing.py`                    | 列出 24 小時沒動過的整批，**含沒有定稿的**                        |
| `UploadStorage.delete_batch(scope, batch)`                                               | `core/upload_storage.py`                    | 刪掉整批；找不到算完成，可以重複                                  |
| `StaleUploadBatchPage`、`MAX_ENTRY_BUDGET`                                               | `core/upload_listing.py`                    | 分頁與界線                                                        |
| `OrphanFileService`、`OrphanFilePolicy`、`StoredReferenceRepository.object_keys(owners)` | `modules/dataset/`                          | 抽到 `core` 的來源（D8）                                          |
| `SQLITE_BUSY_TIMEOUT_SECONDS` 是 60 秒，檔案是 WAL 模式                                  | `core/db.py`                                | Lite 層匯入資料集時，下載的讀取不必等，鎖與清理的寫入會等，不會錯 |
| `discard_batch(batch)`                                                                   | `modules/task/service/task_create_files.py` | 刪檔失敗時再試一次                                                |
| Alembic `d8b4f6a21c95`（目前的 head）                                                    | `backend/alembic/versions`                  | migration 的起點                                                  |

已在 `main` 的 `begin`、`stage`、`publish`、`retain`、`rollback`、`open` 照用。

### 邊寫邊算

`ExportFileStore.write` 把使用方給的 `Iterable[bytes]` 包成可以讀的串流，交給 `stage`；每讀一塊就更新 SHA-256 與大小。

| 情況                       | 結果                                                                                                                      |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| 使用方的程式中途丟例外     | 檔案刪掉，丟出**原本那個例外**。`stage` 會把任何例外換成 `UploadStorageError("stage_failed")`，所以包的那一層要自己記住它 |
| 超過 1 GB                  | `stage` 多讀 1 個位元組就停，檔案刪掉，記錄標成失敗 `too_large`，不丟例外                                                 |
| 磁碟滿、寫不進去或定稿不了 | 檔案刪掉，記錄標成失敗 `store_failed`，丟 `TaskExportStoreError`。見 §存檔與收尾                                          |
| 行程被停掉                 | 檔案留在沒有定稿的地方，沒有任何記錄指到它；每日清理刪掉                                                                  |
| 給的是空的區塊             | 略過，不當成結尾                                                                                                          |

`UploadPolicy` 只收 `.json`，內容不檢查：底座不解讀檔案。

## 分層與類別

| 層         | 檔案（`app/modules/task/`）  | 狀態 | 做什麼                                                                                                                                                                                                                                                              |
| :--------- | :--------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Router     | `router/exports.py`          | 新增 | 下載的端點，只做 HTTP；`export_access` 依賴，見 §已封存任務的拒絕原因                                                                                                                                                                                               |
| Router     | `router/file_response.py`    | 新增 | `PrivateFileResponse`：由 `router/guideline_files.py` 的 `GuidelineFileResponse` 抽出送檔案與關檔的部分，說明檔案與匯出共用。一塊的大小由使用方給：說明檔案維持 64 KB，匯出 256 KB                                                                                  |
| Service    | `service/exports.py`         | 新增 | `TaskExportService`：API 端的開始、存檔、失敗、因來源已刪除而停止                                                                                                                                                                                                   |
| Service    | `service/export_worker.py`   | 新增 | `TaskExportWorkerService`：背景端的讀請求、存檔、失敗（同步 session）。存檔的步驟和 API 端共用 `service/export_storing.py`                                                                                                                                          |
| Service    | `service/export_download.py` | 新增 | `TaskExportDownloadService`：下載的全部檢查                                                                                                                                                                                                                         |
| Service    | `service/export_cleanup.py`  | 新增 | `TaskExportCleanupService`：每日清理                                                                                                                                                                                                                                |
| 純函式     | `export_rules.py`            | 新增 | 常數、`export_state`、到期與保留的時間、請求摘要、檔名規則                                                                                                                                                                                                          |
| 檔案       | `export_files.py`            | 新增 | `ExportFileStore`：存檔、核對後開啟、刪除；不碰資料庫                                                                                                                                                                                                               |
| Repository | `repository/exports.py`      | 新增 | 兩個 repository（非同步、同步）共用同一組 SQL 建構函式，照 `iaa_jobs.py` 的做法；不 commit。共用的條件 `export_is_visible(now)`、`export_is_listed(now)` 與 `export_is_revoked()` 在 `repository/export_conditions.py`，清理的查詢在 `repository/export_cleanup.py` |
| Model      | `models/exports.py`          | 新增 | `TaskExport`、`TaskExportRun`                                                                                                                                                                                                                                       |
| Task       | `tasks.py`                   | 修改 | 加 `clean_up_task_exports`                                                                                                                                                                                                                                          |
| 錯誤       | `errors.py`                  | 修改 | 八個錯誤，見 `api-contract.md`；目前 300 行，加完要在 400 行以內                                                                                                                                                                                                    |

| `app/core/` 與組裝                                                                                                                                                                           | 狀態 | 做什麼                                                                                                                                                                                                        |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `UploadStorage`、`UploadListing`、`AuditRecorder`、`get_current_principal`、`require_permission`、`Clock`、`MonotonicClock`、`months_before`、`dialect_insert`、`worker_session`、`DailyJob` | 沿用 | —                                                                                                                                                                                                             |
| `upload_health.py`                                                                                                                                                                           | 新增 | `check_available(root, scope)`，一個函式。搜過 `app/core/`：`UploadStorage.open` 把「根目錄不見、目錄不安全」和「檔案不見」都回成 `UploadNotFoundError`，分不出來。`upload_storage.py` 已接近行數上限，不動它 |
| `upload_sweep.py`                                                                                                                                                                            | 新增 | `StaleBatchSweeper`（D8）。搜過 `app/core/`：只有列舉與刪除，沒有「對照引用後刪掉」的迴圈                                                                                                                     |
| `audit_registry.py`                                                                                                                                                                          | 修改 | 三個動作，見 §稽核與紀錄檔                                                                                                                                                                                    |
| `app/worker.py`                                                                                                                                                                              | 修改 | `DAILY_JOBS` 加一列                                                                                                                                                                                           |
| `app/main.py`                                                                                                                                                                                | 修改 | `create_app` 建一個核對名額 `CapacityLimiter(2)`，放在 `app.state.export_verification_limiter`                                                                                                                |
| `app/modules/dataset/service/orphan_files.py`                                                                                                                                                | 修改 | 只留「哪些命名空間、引用怎麼查」，迴圈改呼叫 `StaleBatchSweeper`；既有測試不改也要通過。唯一的差別是時間到時停得更早                                                                                          |

`ignore_imports` 不必加。匯入契約也不必加：下載與匯出的檔案不 import 輸出類型與設定的模組，由單元測試檢查。

```mermaid
classDiagram
  direction LR
  class get_task_export_file {
    <<router exports.py>>
  }
  class TaskExportService {
    <<service exports.py>>
    +begin(grant AccessGrant, request ExportRequest) ExportTicket
    +store(export_id UUID, content ExportContent, actor AuditActor) ExportResult
    +fail(export_id UUID, code str) bool
    +stop_source_deleted(task_id UUID, export_id UUID, actor AuditActor) bool
  }
  class TaskExportWorkerService {
    <<service export_worker.py>>
    +load(export_id UUID) PendingExport | None
    +store(export_id UUID, content ExportContent, actor AuditActor) ExportResult
    +fail(export_id UUID, code str) bool
  }
  class ExportStoring {
    <<service export_storing.py>>
    +load(session Session, export_id UUID) PendingExport | None
    +fail(session Session, export_id UUID, code str) bool
    +prepare(session Session, export_id UUID, content ExportContent, actor AuditActor) StorableExport | ExportResult
    +write(export StorableExport, content ExportContent) StoredFile | str
    +finish(session Session, export StorableExport, file StoredFile | str) Ending
    +settle(file StoredFile | str, ending Ending) ExportResult
  }
  class TaskExportDownloadService {
    <<service export_download.py>>
    +open(grant AccessGrant, export_id str, still_wanted StillWanted, authorize_again AuthorizeAgain) ExportDownload | None
    +archived_refusal(principal Principal, task_id UUID, export_id str, cells ReadCells) AppError | None
  }
  class TaskExportCleanupService {
    <<service export_cleanup.py>>
    +run() ExportCleanupOutcome
  }
  class clean_up_task_exports {
    <<celery task tasks.py>>
  }
  class ExportFileStore {
    <<export_files.py>>
    +write(task_id UUID, file_name str, chunks Iterable~bytes~) WrittenExport
    +open_verified(task_id UUID, ref str, sha256 str, size int) BinaryIO
    +delete(task_id UUID, ref str) None
  }
  class StaleBatchSweeper {
    <<core upload_sweep.py>>
    +sweep(namespaces Sequence~str~, references ReferenceReader) SweepOutcome
  }
  class AsyncTaskExportRepository {
    <<repository exports.py>>
    +add(values ExportValues) bool
    +add_runs(values ExportValues) None
    +by_key(values ExportValues) ExportRow
    +find(task_id UUID, export_id UUID, now datetime) ExportRow | None
    +stop_source_deleted(task_id UUID, export_id UUID, at datetime) ExportRow | None
    +archived_task_roles(task_id UUID, user_id UUID) frozenset~TaskRole~
    +lock(export_id UUID) None
  }
  class TaskExportRepository {
    <<repository exports.py>>
    +read(export_id UUID) ExportRow | None
    +pending(export_id UUID) PendingExport
    +complete(export_id UUID, file ExportFileValues, at datetime) bool
    +fail(export_id UUID, code str, at datetime) bool
    +fail_storing(export_id UUID, at datetime) bool
    +fail_overdue(export_id UUID, at datetime) bool
  }
  class TaskExportCleanupRepository {
    <<repository export_cleanup.py>>
    +overdue(now datetime, after UUID | None, limit int) list~UUID~
    +stopped_files(now datetime, after UUID | None, limit int) list~StoppedFile~
    +clear_file(file StoppedFile) bool
    +forgotten(now datetime, limit int) list~UUID~
    +delete(export_ids Collection~UUID~, now datetime) int
    +stored_refs(task_ids Collection~UUID~, batches Collection~str~) set~str~
  }
  class TaskExport {
    <<model>>
    +id UUID
    +task_id UUID
    +status str
    +exported_at datetime | None
    +artifact_ref str | None
    +artifact_sha256 str | None
    +expires_at datetime | None
    +source_deleted_at datetime | None
    +is_background bool
  }
  class TaskExportRun {
    <<model>>
    +export_id UUID
    +run_id UUID
    +task_id UUID
    +position int
  }
  get_task_export_file --> TaskExportDownloadService
  TaskExportDownloadService --> AsyncTaskExportRepository
  TaskExportDownloadService --> ExportFileStore
  TaskExportService --> AsyncTaskExportRepository
  TaskExportService --> ExportStoring
  TaskExportWorkerService --> ExportStoring
  ExportStoring --> TaskExportRepository
  ExportStoring --> ExportFileStore
  clean_up_task_exports --> TaskExportCleanupService
  TaskExportCleanupService --> TaskExportRepository
  TaskExportCleanupService --> TaskExportCleanupRepository
  TaskExportCleanupService --> ExportFileStore
  TaskExportCleanupService --> StaleBatchSweeper
  AsyncTaskExportRepository --> TaskExport
  AsyncTaskExportRepository --> TaskExportRun
  TaskExportRepository --> TaskExport
```

## 給 #1260 的服務

### 傳什麼

| 型別                     | 欄位                                                                                                                                                                                          |
| :----------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ExportRequest`          | `idempotency_key`、`is_background`、`export_format`、`export_format_version`、`conditions_version`、`conditions_snapshot`、`export_type`、`scope_type`、`run_ids`（依順序，不重複，至少一個） |
| `ExportTicket`           | `export_id`、`created`（這次才建立的嗎）、`state`                                                                                                                                             |
| `ExportContent`          | `file_name`、`exported_at`、`chunks`（`Iterable[bytes]`）、`row_count`（函式，`chunks` 讀完才呼叫）                                                                                           |
| `ExportResult`           | `export_id`、`state`（`ready` 或 `failed`）、`failure_code`、`is_revoked`（存好的那一刻算不算被撤銷；是就不送完成通知，規格第 50 條）                                                         |
| `PendingExport`          | `ExportRequest` 的內容，加上任務、請求人與請求時間                                                                                                                                            |
| `export_state(…)`        | 純函式，用記錄的欄位、`is_revoked` 與現在時間算出 `revoked`、`source_deleted`、`expired`、`processing`、`failed`、`ready`，依這個順序。記錄表與下載用同一個                                   |
| `export_is_visible(now)` | 查詢條件：沒有滿一年。「一年」只寫在這裡，下載、每日清理（取相反）與 #1260 的記錄表用同一個。界線見 §一年的界線                                                                               |
| `export_is_listed(now)`  | 查詢條件：看得到，而且是可下載或背景處理的。當場處理的在做好之前與失敗之後都不列（規格第 52、53 條）；下載不看它                                                                              |
| `export_is_revoked()`    | 查詢裡的一欄，見 §被撤銷                                                                                                                                                                      |

- 記錄表的查詢、排序、分頁與欄位由 #1260 做，一定要帶 `export_is_listed(now)`；物件鍵、檔案摘要與請求摘要不得放進回應。
- 請求摘要由底座算：把 `ExportRequest` 除了重試鍵與 `is_background` 以外的全部內容排成固定的 JSON，取 SHA-256。**它只用來比對「重送的內容是否相同」**，所以也含匯出類型與任務範圍；是不是背景處理由筆數決定、不是使用者送的內容，重送時可能不同，所以不比，沿用第一次的。下載的完整性驗證只看檔案的大小與摘要，不看它（規格 03-03 §匯出 第 20 條）。
- 下列是使用方的程式錯誤，丟 `ValueError`，不寫任何東西：`export_format`、`export_type`、`scope_type` 不在各自固定的清單裡、快照超過 256 KB、`run_ids` 是空的或重複、有屬於別的任務的回合、檔名不合規則、失敗代碼不合 `^[a-z][a-z0-9_]{0,63}$`、`exported_at` 早於請求時間或晚於現在。三份清單放在 `export_rules.py`，資料庫的 CHECK 由它推出；別的任務的回合由複合外鍵擋下，`begin` rollback 後換成 `ValueError`，訊息只說哪一個欄位。
- 檔名只收英數字、`.`、`_`、`-`，不能以點開頭，結尾是 `.json`，最多 125 字。底座只驗這些字元，**驗不出是不是人名**；檔名不含姓名與 Email 是 #1260 的義務。原型的「任務代號-格式-時間」過得了。

### 被撤銷

規格第 48 條的兩種，由一個查詢運算式 `export_is_revoked()` 算出，和記錄的欄位在同一句 `SELECT` 讀回來：

- 任務的 `archived_at` 有值；**或**
- 沒有一列成員資格同時是：這個任務、匯出人、專案負責人、`active`

不存欄位、不寫稽核、不刪檔案。所以：

| 發生什麼                                       | 下一次下載                                                         |
| :--------------------------------------------- | :----------------------------------------------------------------- |
| 匯出人被停用、移除，或只剩審核員、標記員       | 其他專案負責人得到「被撤銷」；匯出人自己在授權就停，`404` 或 `403` |
| 匯出人又被啟用，或移除後重新加入成為專案負責人 | 恢復，直到檔案到期                                                 |
| 任務被封存                                     | 見 §已封存任務的拒絕原因                                           |
| 匯出人的平台帳號被停用或刪除                   | 不影響；條件只看任務裡的成員資格                                   |
| 還在處理時符合條件                             | 照樣做完、照樣留記錄，`ExportResult.is_revoked` 是真               |

`is_revoked` 在收尾的交易裡讀；讀完之後才被移除的，通知可能已經送出，但下載仍會被擋。

### 一年的界線

記錄的起算時間小於或等於 `retention_limit(now)` 就看不到了，之後也由清理刪掉。`retention_limit` 是 `export_rules.py` 的純函式：

- 平常是 `months_before(now, 12)`。
- **今天是 2 月 29 日時，整天都用「去年 2 月 28 日的最後一微秒」。** 去年沒有 2 月 29 日，直接退一年會從 2 月 28 日 23:59 倒退回 2 月 28 日 00:00，已經看不到的記錄會再出現。

2027-02-28T10:00Z 匯出的一筆（UTC，已實算）：

| 現在                      | 直接退一年   | `retention_limit` |
| :------------------------ | :----------- | :---------------- |
| 2028-02-28 09:59          | 看得到       | 看得到            |
| 2028-02-28 10:00 起       | 看不到       | 看不到            |
| 2028-02-29 00:00 到 09:59 | **又看得到** | 看不到            |
| 2028-02-29 10:00 起       | 看不到       | 看不到            |

2027-03-01T00:00Z 匯出的，2028-02-29 整天仍看得到，3 月 1 日 00:00 起看不到；2 月 29 日匯出的，隔年 3 月 1 日 00:00 起看不到。`months_before` 不改，其他保留期限照舊用它。

### 開始

`begin` 要拿到 `dataset.export` 的 `AccessGrant`，其他權限的 grant 丟 `ValueError`。所以沒有檢查過權限的程式開始不了匯出。

1. `INSERT … ON CONFLICT DO NOTHING`，衝突的是任務、請求人、重試鍵三欄；接著寫納入的回合，commit。
2. 沒有插進去：讀原本那一筆。摘要相同回 `created=False`；不同丟 `TaskExportConflictError`。

兩個相同的請求同時到，PostgreSQL 的第二個等第一個 commit 再讀到它（已實測）；SQLite 等寫入鎖。

**重試鍵認的是「同一次匯出」**：原本那一筆失敗了，用同一個鍵再送仍然拿到失敗的那一筆。使用者重新按一次按鈕，要換新的鍵。記錄滿一年刪掉之後，鍵也跟著失效。

### 存檔與收尾

`store` 在兩端的步驟相同；API 端把寫檔放進執行緒。

| 順序 | 做什麼                                                                                                                  | 失敗時                                                                        |
| ---: | :---------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
|    1 | 讀記錄；行為人要是當初的請求人；以 `export_state` 看狀態，不是「處理中」就回目前的結果，不產生檔案；`rollback` 放開連線 | 識別碼不存在、行為人不是請求人（含系統）：`ValueError`，不寫任何東西          |
|    2 | 寫檔、算摘要、定稿                                                                                                      | 使用方的例外：記錄不動，原樣往外丟。儲存故障：見下「存檔失敗」                |
|    3 | 開交易。`UPDATE … SET status='ready', … WHERE status='processing' AND requested_at > 一小時前`                          | 改到 0 列：別的一次先做完，或已逾時。rollback、刪掉這次的檔案、回記錄上的結果 |
|    4 | 同一個交易寫 `task_export.created` 稽核，commit                                                                         | rollback，見下「存檔失敗」                                                    |
|    5 | `retain()`                                                                                                              | 忘了做也不影響，檔案已定稿、記錄已指到它                                      |

**存檔失敗**（第 2 步的儲存故障，或第 3、4 步的資料庫錯誤）由底座自己收尾：另開一個交易，`UPDATE … SET status='failed', failure_code='store_failed' WHERE status='processing'`。

| 這一句的結果 | 表示                                      | 接著                                                                                           |
| :----------- | :---------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 改到 1 列    | 前面的 commit 確定沒有成立                | 刪掉檔案，丟 `TaskExportStoreError`；使用者立刻看得到失敗                                      |
| 改到 0 列    | 已經收尾過，也許就是連線中斷的那次 commit | 讀回記錄：指到這次的檔案就留著，否則刪掉；回記錄上的結果                                       |
| 寫不進去     | 資料庫不能用，不知道有沒有成立            | commit 已經送出的，檔案留給每日清理，其他的刪掉；丟 `TaskExportStoreError`，靠一小時的規則收尾 |

commit 時連線中斷而伺服器還沒做完，這一句會等那一列的鎖，再看到最後的狀態，所以不會把做成的標成失敗。

不管在哪一步停掉，都不會有「可下載卻沒有檔案」的記錄，也不會有永遠沒人清的東西：

| 停在哪裡              | 記錄   | 檔案                   | 誰收尾                                         |
| :-------------------- | :----- | :--------------------- | :--------------------------------------------- |
| 開始之後、寫檔之前    | 處理中 | 沒有                   | 滿一小時就算失敗 `overdue`，每日清理寫進資料庫 |
| 寫到一半              | 處理中 | 沒有定稿的一批         | 同上；檔案滿 24 小時由每日清理刪               |
| 定稿之後、commit 之前 | 處理中 | 定稿了，沒有記錄指到它 | 同上                                           |
| commit 之後           | 可下載 | 有                     | 不必收尾                                       |

**一小時看的是請求時間，讀的時候就算。** 每日清理一天只跑一次，所以 `export_state` 自己判斷逾時，第 3 步也用同一個條件：畫面說過失敗的，之後不會變成可下載。

已經逾時、資料庫裡還寫著「處理中」的記錄，每一個入口都當成失敗：

| 呼叫                    | 已逾時、還沒清理                                            | 識別碼不存在                           |
| :---------------------- | :---------------------------------------------------------- | :------------------------------------- |
| `begin`（同一個重試鍵） | `created=False`、`failed`                                   | 不適用，會建立新的                     |
| `load`                  | 空的，工作直接結束                                          | `ValueError`                           |
| `store`                 | 回 `failed`、`overdue`，不讀 `chunks`、不產生檔案、不改記錄 | `ValueError`                           |
| `fail`                  | 回否，不改記錄；代碼由每日清理寫成 `overdue`                | `ValueError`                           |
| `stop_source_deleted`   | 照常寫一次                                                  | 回否，不改任何記錄；屬於別的任務也一樣 |
| 下載                    | `409 TASK_EXPORT_FAILED`                                    | `404`                                  |

只有底座自己的「存檔失敗」那一句不看一小時：它要等那一列的鎖，才分得出前面的 commit 有沒有成立。

### 失敗與來源已刪除

- `fail(export_id, code)` 只改「處理中」的記錄。底座自己寫的代碼有三個：`too_large`（超過 1 GB）、`store_failed`（存檔失敗）、`overdue`（滿一小時，由每日清理寫）。`too_large` 有自己的錯誤碼，因為規格第 54、55 條要另一句話。
- `stop_source_deleted` 寫一次時間，不能復原；第二次呼叫不改、不多一筆稽核。處理中的也能停。目前沒有任何流程會刪掉來源，所以也沒有端點或按鈕呼叫它；規格第 14、15 條要這個原因，先留能力。

## 下載

| 順序 | 檢查                                                                                            | 沒過                                                                                          | 對到 S3      |
| ---: | :---------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- | :----------- |
|    1 | 登入與帳號狀態                                                                                  | `401`                                                                                         | 第 1 步      |
|    2 | 在這個任務有生效的角色                                                                          | `404`                                                                                         | 第 2 步      |
|    3 | 「匯出資料」對他的角色是開的                                                                    | `403`                                                                                         | 第 3 步      |
|    4 | 這筆記錄屬於這個任務，而且沒有滿一年                                                            | `404`                                                                                         | 第 4 步      |
|    5 | 沒有被撤銷、來源沒有被刪、沒有到期、已經做好                                                    | `409`，依這個順序給第一個原因；失敗的再分超過 1 GB 與其他                                     | 第 4 步      |
|    6 | `rollback` 放開連線；排到核對的位子，對方還在才繼續；打開檔案，比大小，再算整個檔案的摘要       | 見 §檔案不見和儲存故障                                                                        | 完整性       |
|    7 | 開交易鎖住這一列；把第 1 到 3 步重做一次，再用新的時間重做第 4、5 步；最後才看第 6 步核對的結果 | 照原本的 `401`、`404`、`403`，再來 `404`、`409`，最後檔案驗證未通過 `409`。都不交付、不寫稽核 | 第 1 到 4 步 |
|    8 | 同一個交易寫 `task_export.downloaded`，commit                                                   | `500`，不交付                                                                                 | S9           |
|    9 | 從第 6 步那個開著的檔案開頭交付                                                                 | 中途斷掉時長度對不上，瀏覽器會當成失敗                                                        | —            |

- 第 1 到 3 步是既有的 `require_permission(DATASET_EXPORT, task_id_param="taskId")`；**下載的人**是不是當初匯出的人不影響這三步，匯出人的身分在第 5 步才看。沒有權限的人在第 3 步就停，不會知道檔案的狀況。
- **第 7 步的授權重做**：排隊可能等上幾十秒，這段時間失去權限的人不得拿到檔案。Router 交給 service 一個函式 `authorize_again() -> AccessGrant`，內容是依序呼叫既有的 `get_current_principal(request, db)` 與 `export_access` 用的同一個依賴，用同一個 session；service 不碰 HTTP，也沒有第二套授權。第 6 步的 `rollback` 讓 session 讀過的資料失效，所以讀到的一定是新的。稽核的行為人與角色用這次的結果。登入在排隊時過期也是 `401`，前端照常更新登入再送一次。
- **順序**：先拿鎖，再重做授權，但鎖的結果在授權通過之前不往外說。檔案損壞也走完第 7 步，所以失去權限的人只會得到 `401`／`404`／`403`，不會知道檔案壞了。儲存故障直接 `500`，不說檔案的狀況，不必重做。
- 第 7 步的鎖是 `UPDATE task_export SET status = status WHERE id = …`，只用來等別人做完，之後重讀那一列再判斷；兩種資料庫都有效。它擋的是別人改這一列；封存與成員異動改的是別的表，靠鎖到之後重讀看到，不靠鎖。
- 授權重做之後、commit 之前的幾毫秒才失去權限的，算是已經開始交付。
- 第 6 步同時最多核對兩個檔案，其他排隊；名額是**整個 API 行程一個** `CapacityLimiter`，在 `main.py` 建好放在 `app.state`，依賴工廠交給每個請求的 service；不得在 service 裡自己建，否則每個請求各有一份，等於沒有上限。不占預設的執行緒池。
- **排隊沒有上限，也不另給錯誤碼**：等超過 60 秒由 Nginx 結束，使用者可以再按一次。1 GB 約 1 秒，要同時有幾十個接近上限的下載才會發生。
- **排隊中斷線的讓出位子**：排到時先問 `still_wanted()`，對方已經離開就不核對、不寫稽核，回 `None`；router 回一個沒有內容的 `499`，沒有人會收到，存取紀錄看得到。`still_wanted` 由 router 用 `request.is_disconnected()` 給，service 不碰 HTTP。已用真的 uvicorn 驗過：排在中間的斷線，後面的照常往前。已經開始核對的那一兩秒不中斷。
- 任何一步出錯都關掉檔案。`PrivateFileResponse` 在送完、出錯或對方離開時關掉它（已實測）。
- 交付時不占資料庫連線：第 8 步 commit 之後連線就還回去了。Lite 層的長下載因此不會擋住寫入。
- 標頭：`Content-Disposition: attachment`（用 `filename*`）、`Content-Length`、`Cache-Control: private, no-store`、`X-Content-Type-Options: nosniff`、`Content-Type: application/octet-stream`。不支援續傳。

### 已封存任務的拒絕原因

規格 S415 的 (2)：任務已封存，仍是專案負責人的匯出人直接要求下載，要得到「已被撤銷」；自己沒有匯出權限時仍先說沒有權限（第 49、59 條）。授權在第 2 步就會停，因為封存的任務沒有生效的角色。

`router/exports.py` 的依賴 `export_access` 包住既有的 `require_permission(DATASET_EXPORT, task_id_param="taskId")`：

1. 先照原樣跑一次。通過就把 `AccessGrant` 交給端點；`401`、`403` 原樣往外丟
2. 只有得到 `NotFoundError` 時才多問 `archived_refusal`，由上到下，哪一項沒過就停；它回空的時候，丟回**原本那個** `404`

| 順序 | 檢查                                                     | 沒過                    | 怎麼讀                                                                                   |
| ---: | :------------------------------------------------------- | :---------------------- | :--------------------------------------------------------------------------------------- |
|    1 | 任務存在而且已封存；呼叫者在裡面有啟用中的專案負責人資格 | 原本的 `404`            | 一句查詢，回他的角色；不看匯出                                                           |
|    2 | 「匯出資料」對這個角色是開的                             | `403`；那一格不存在也是 | `Authorizer.task_cells(DATASET_EXPORT)` 與 `TaskCells.allows(角色)`，和第 3 步同一條規則 |
|    3 | 識別碼格式正確，那一筆屬於這個任務、沒有滿一年           | 原本的 `404`            | 和下載的第 4 步同一句                                                                    |

三項都成立就丟 `TaskExportRevokedError`（`409`）。

- **不可能放行**：這條路只決定丟哪一個錯誤，不產生 `AccessGrant`。`Authorizer`、`TaskRoleReader` 與四段順序一個字都不改，其他端點不受影響
- 封存任務的審核員、標記員、停用或移除的成員與系統管理員，一律是逐字相同的 `404`，在第 1 步就停，不看矩陣也不看匯出
- 專案負責人沒有匯出權限時，不管那一筆在不在都是 `403`，不說檔案的狀況，和沒有封存時相同
- 能得到這一句的人本來就是這個任務啟用中的專案負責人，知道任務存在，沒有多透露
- 不看是不是匯出人：封存之後對所有專案負責人都是撤銷。不管到期、失敗或處理中都回撤銷（規格第 59 條）
- 交付前重做授權時用同一個依賴，所以排隊期間才封存的也得到同一句
- 目前只有草稿能封存，所以只有測試走得到；規格要求先定好（Q106）

### 交付之後

- **已經開始的下載讓它完成**：到期、撤銷或清理都不中斷它。檔案刪掉後，開著的那一份仍讀得完。

### 檔案不見和儲存故障

`UploadStorage.open` 找不到時，再問一次 `check_available(root, scope)`，分成兩種：

| 情況                                                                                 | 結果                                                |
| :----------------------------------------------------------------------------------- | :-------------------------------------------------- |
| 儲存根目錄不見、不是目錄、是連結、權限不安全；`task-export` 或任務那一層的目錄不安全 | 儲存故障：`500`，不交付，記錄不變，儲存修好就能下載 |
| 打得開目錄但檔案沒有讀取權限，或讀到一半 I/O 錯誤                                    | 同上                                                |
| 根目錄正常，檔案（或它上面的目錄）不在                                               | 先做第 7 步，仍可下載就 `409 TASK_EXPORT_DAMAGED`   |
| 檔案在，但大小或摘要不同，或檔案那一批被換成連結、多了硬連結、改了權限               | 同上                                                |

檔案驗證未通過時不改記錄：也許只是備份還原後檔案還沒放回來。

**分不出來的一種**：映像裡本來就有空的 `/app/uploads`，volume 忘了掛時根目錄看起來是正常的，會回 `409` 而不是 `500`。它和「從備份還原、檔案沒有放回來」長得一樣，所以不另外猜。記錄沒有改，把 volume 掛回去就能下載。

## 每日清理

`clean_up_task_exports` 是 `DAILY_JOBS` 的一支，走 `default`，上限用預設的 270／300 秒，不重試。四步共用 240 秒的預算，以單調時計量；**每處理一筆、每刪一批之前都看一次時間**，不是一頁看一次。到 270 秒的軟上限還有 30 秒，夠把手上那一筆做完。**做不完的隔天繼續**，log 寫 `complete=false`；停止下載不等清理。

| 順序 | 做什麼                                                                                 | 一次最多成功 |
| ---: | :------------------------------------------------------------------------------------- | -----------: |
|    1 | 滿一小時還在處理中的，標成失敗 `overdue`；每筆一個交易                                 |       500 筆 |
|    2 | 到期或來源已刪除、檔案還在的：**先刪檔案，再把 `artifact_ref` 改成空值**；每筆一個交易 |       500 筆 |
|    3 | 滿一年、而且檔案已經清掉的記錄：刪除，納入的回合跟著刪；一個交易 500 筆                |     5,000 筆 |
|    4 | 24 小時沒動過、沒有記錄指到的整批檔案：`StaleBatchSweeper`                             |     1,000 批 |

- **被撤銷的不刪**：條件之後可能不再成立，檔案要留到到期。
- 一步失敗不影響下一步。
- **上限只算成功的**：刪不掉的跳過、計入 `failed`、記一行 `WARNING`（只有匯出的識別碼），再用識別碼往後翻頁，直到做滿、看完或時間到。前面有再多刪不掉的，也不會擋住後面。第 4 步的共用程式也是這樣算。
- 第 2 步之前先問 `check_available`。儲存不能用時跳過第 2、4 步並計為失敗：根目錄不見時 `delete_batch` 會說「找不到」，不能當成已經刪掉。
- 資料庫錯誤時 rollback，其他步驟照做，最後把第一個錯誤丟出去，讓每日工作記為失敗。
- **刪檔之後、改記錄之前停掉**：隔天再刪一次，找不到算完成，再改記錄。這段時間下載已經因為到期或來源已刪除被擋。
- **刪不掉檔案的記錄不會被刪**：滿一年也留著，但讀不到。檔案因此永遠有人記得。
- **和下載同時跑**：到期與來源已刪除都不會反悔，所以清理不必拿鎖。下載若剛好在打開檔案時發現檔案不見，第 7 步會看到已經到期，回「已到期」而不是「驗證未通過」。
- **和存檔同時跑**：存檔要在請求後一小時內完成，第 4 步只看 24 小時沒動過的，兩者碰不到。
- SQLite 每筆的寫入鎖都很短；刪檔在交易外面做。
- 一年從匯出時間算，失敗的從請求時間算。讀取也用同一個界線，不等清理。

除了刪不掉的那幾行，每次只有一行計數：`exportCleanup overdue=… files=… records=… orphans=… failed=… complete=…`。

## 稽核與紀錄檔

| 動作                         | 什麼時候                     | `details`             | 誰                                   |
| :--------------------------- | :--------------------------- | :-------------------- | :----------------------------------- |
| `task_export.created`        | 標成可下載的那個交易         | `format`、`row_count` | 請求人，由使用方交出他目前的系統角色 |
| `task_export.downloaded`     | 第一個位元組之前             | `format`、`row_count` | 按下載的人                           |
| `task_export.source_deleted` | 因來源已刪除而停止的那個交易 | `format`、`row_count` | 呼叫者給的人，或系統                 |

- 三個都是 `event`、一定帶任務、對象是 `task_export` 加匯出的識別碼；欄位都不是個資。**不寫檔名、條件、回合、大小與摘要。** 還沒做好就停止的，`row_count` 是空值。
- **被撤銷沒有自己的稽核**：它不是一個動作。要查原因，看 `task.archived` 與 `member.deactivated`、`member.removed`。
- 被拒絕的下載不進稽核。**進到下載服務之後**才因為記錄或檔案被拒絕的，寫一筆固定代碼的紀錄；`401`、`403` 與沒有任務角色的 `404` 只有既有的存取紀錄，交付前重做授權才被擋下的也一樣。

| 在服務裡被拒絕                                         | 紀錄                                                                                           |
| :----------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 記錄不存在、屬於別的任務、滿一年                       | 一行 `INFO`：匯出的識別碼、`NOT_FOUND`                                                         |
| 識別碼格式不對                                         | 一行 `INFO`：`malformed`、`NOT_FOUND`，**不寫送來的字串**                                      |
| 撤銷（含任務已封存的）、來源已刪除、到期、處理中、失敗 | 一行 `INFO`：匯出的識別碼、錯誤碼                                                              |
| 檔案驗證未通過                                         | 只有一行 `ERROR`：匯出的識別碼、錯誤碼。例外標成已記錄（`already_logged`），存取紀錄不再寫一行 |
| 儲存故障                                               | 由 `UnhandledExceptionMiddleware` 寫一行 `ERROR`，只有例外型別                                 |

這些紀錄都沒有使用者、檔名、位置與摘要。資料庫自己的紀錄見 §權限檢查點。

## 關鍵情境

### Scenario: 匯出檔存好才標成可下載

```mermaid
sequenceDiagram
  participant C as #1260（API 或 worker）
  participant S as TaskExport(Worker)Service
  participant F as ExportFileStore
  participant R as Repository
  participant DB
  C->>S: begin(grant, request)
  S->>R: add（處理中＋納入的回合）
  R->>DB: INSERT … ON CONFLICT DO NOTHING，COMMIT
  S-->>C: ExportTicket(created=true)
  C->>S: store(export_id, content, actor)
  S->>F: write(chunks)，沒有開著的交易
  alt 使用方的例外
    F-->>S: 檔案已刪
    S-->>C: 原本的例外，記錄仍是處理中
  else 超過 1 GB
    F-->>S: 檔案已刪
    S->>DB: failed too_large，COMMIT
    S-->>C: ExportResult(failed)
  else 寫不進去
    F-->>S: 檔案已刪
    S->>DB: failed store_failed，COMMIT
    S-->>C: TaskExportStoreError
  else 寫好
    F-->>S: 物件鍵、大小、SHA-256
    S->>R: complete（只在還是處理中、未滿一小時）
    R->>DB: UPDATE＋稽核
    alt 改到 0 列
      S->>F: 刪掉這次的檔案
      S-->>C: 記錄上的結果
    else commit 成立
      S-->>C: ExportResult(ready)
    else 資料庫錯誤
      S->>DB: 還是處理中就改成 failed store_failed
      alt 改到 1 列
        S->>F: 刪掉這次的檔案
        S-->>C: TaskExportStoreError
      else 改到 0 列
        S-->>C: 記錄上的結果
      else 寫不進去
        S-->>C: TaskExportStoreError，一小時後算失敗
      end
    end
  end
```

### Scenario: 同一次匯出重送得到同一筆

```mermaid
sequenceDiagram
  participant C as #1260 的請求
  participant S as TaskExportService
  participant DB
  C->>S: begin(grant, 同一個重試鍵)
  S->>DB: INSERT … ON CONFLICT DO NOTHING
  Note over DB: 第一個還沒 commit 時在這裡等
  DB-->>S: 0 列
  S->>DB: 讀原本那一筆，比請求摘要
  alt 內容相同
    S-->>C: ExportTicket(created=false, 目前的狀態)
  else 內容不同
    S-->>C: TaskExportConflictError
  end
```

### Scenario: 重新下載給的是原檔

```mermaid
sequenceDiagram
  participant Client
  participant A as 授權依賴
  participant Router
  participant S as TaskExportDownloadService
  participant F as ExportFileStore
  participant DB
  Client->>A: GET /api/v1/tasks/{taskId}/task-export-files/{exportId}
  A->>DB: 帳號、任務角色、矩陣的格
  A-->>Router: AccessGrant
  Router->>S: open(grant, exportId)
  S->>DB: 讀記錄、判斷狀態，rollback
  Note over S: 排隊；對方已離開就停在這裡
  S->>F: open_verified（大小、SHA-256）
  F-->>S: 開著的檔案，回到開頭
  S->>DB: 鎖住這一列
  S->>A: authorize_again()，同一個交易
  A->>DB: 帳號、任務角色、矩陣的格
  S->>DB: 重讀記錄、再判斷一次、寫稽核，COMMIT
  S-->>Router: 檔案、原始檔名、大小
  Router-->>Client: 200，串流交付
```

### Scenario: 每次下載重新檢查權限

```mermaid
sequenceDiagram
  participant Client
  participant A as 授權依賴
  participant DB
  Client->>A: GET 下載（當初匯出的人）
  A->>DB: 這個任務目前的角色
  alt 沒有生效的角色
    A-->>Client: 404 NOT_FOUND
  else 有角色
    A->>DB: 「匯出資料」目前的格
    alt 沒有一格是開的
      A-->>Client: 403 PERMISSION_DENIED，不說檔案的狀況
    else 通過
      Note over A,DB: 排隊與核對之後，交付之前再檢查一次
      A->>DB: 帳號、角色、「匯出資料」的格
      alt 這段時間失去權限
        A-->>Client: 401、404 或 403，先於任何 409，不寫稽核
      end
    end
  end
```

### Scenario: 被撤銷的匯出不能下載

03-03-S415；S416 的 (2) 走 (1) 那一條。

```mermaid
sequenceDiagram
  participant Client
  participant A as export_access
  participant S as TaskExportDownloadService
  participant DB
  Client->>A: GET 下載
  A->>DB: 既有的授權：帳號、任務角色、矩陣的格
  alt 通過（任務沒有封存，下載的人是專案負責人）
    A->>S: open(grant, exportId)
    S->>DB: 讀記錄，同一句算出匯出人還是不是專案負責人
    alt 已經不是
      S-->>Client: 409 TASK_EXPORT_REVOKED
    else 仍是
      Note over S: 照一般下載
    end
  else 401 或 403
    A-->>Client: 原樣
  else 404
    A->>S: archived_refusal(principal, taskId, exportId, cells)
    S->>DB: 任務已封存？呼叫者啟用中的角色
    alt 不是已封存任務的專案負責人
      A-->>Client: 原本的 404
    else 「匯出資料」關掉或缺格
      A-->>Client: 403
    else 那一筆看得到
      A-->>Client: 409 TASK_EXPORT_REVOKED
    else 不存在、別的任務或滿一年
      A-->>Client: 原本的 404
    end
  end
```

### Scenario: 到期或驗證不符就拒絕

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant S as TaskExportDownloadService
  participant F as ExportFileStore
  participant DB
  Client->>Router: GET 下載（已授權）
  Router->>S: open(grant, exportId)
  S->>DB: 讀記錄
  alt 沒有這一筆、別的任務的、滿一年
    S-->>Router: NotFoundError
    Router-->>Client: 404
  else 被撤銷、來源已刪除、到期、處理中或失敗
    S-->>Router: 固定的錯誤
    Router-->>Client: 409，沒有位置與內容
  else 可下載
    S->>F: open_verified
    alt 儲存不能用
      F-->>S: UploadStorageError
      S-->>Router: 原樣往上
      Router-->>Client: 500，記錄不變
    else 不見、大小或摘要不同
      F-->>S: 檔案驗證未通過
      S->>DB: 鎖住、重做授權、再判斷一次
      S-->>Router: 失去權限就回 401、404 或 403；剛好到期就回到期；否則檔案驗證未通過
      Router-->>Client: 對應的錯誤，不寫稽核
    end
  end
```

### Scenario: 每日清掉到期的檔案與滿一年的記錄

```mermaid
sequenceDiagram
  participant B as 每日排程
  participant T as clean_up_task_exports
  participant S as TaskExportCleanupService
  participant F as 儲存
  participant DB
  B->>T: 觸發
  T->>S: run()
  S->>DB: 逾時的處理中 → failed overdue
  loop 到期或來源已刪除、檔案還在
    S->>F: 刪掉整批
    alt 刪掉了，或本來就沒有
      S->>DB: artifact_ref → 空值，COMMIT
    else 刪不掉
      Note over S: 跳過、計數，繼續下一筆
    end
  end
  S->>DB: 刪掉滿一年、檔案已清掉的記錄
  S->>F: 列出 24 小時沒動過的整批
  S->>DB: 這些任務目前指到的物件鍵
  S->>F: 刪掉沒有人指到的
  T-->>B: 一行計數
```

## 狀態

```mermaid
stateDiagram-v2
  [*] --> processing : begin
  processing --> ready : 檔案存好
  processing --> failed : 使用方回報、超過 1 GB、存檔失敗、滿一小時
  processing --> processing : 寫一次來源已刪除
  ready --> ready : 寫一次來源已刪除；清掉檔案
  ready --> [*] : 滿一年刪除
  failed --> [*] : 滿一年刪除
```

到期、來源已刪除與檔案已清掉都不是狀態，由 `expires_at`、`source_deleted_at`、`artifact_ref` 看出來；被撤銷每次現算，不在記錄裡。處理中就被撤銷的照常收尾，檔案留到到期。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                  | 異動 | 摘要                                                                  |
| :------------------ | :--- | :-------------------------------------------------------------------- |
| §匯出檔的保存與下載 | 新增 | `task` 模組的一節，標「規劃中」：分層表、Class 圖與下載的 Sequence 圖 |
| §`core/` 各模組     | 修改 | 加 `upload_sweep.py`、`upload_health.py` 各一列（規劃中）             |
| §每日排程           | 修改 | 加 `clean_up_task_exports` 一列（規劃中）                             |
| §決策紀錄           | 新增 | 一列                                                                  |

實作時另由 `technical-writer` 在 `docs/development/architecture.mdx` §部署與維運 與 `local-development.mdx` 寫明：匯出檔放在 uploads volume。每日自動的 `pg_dump` 沒有這些檔案，只用它還原時，下載會得到「檔案驗證未通過」；升級前的完整備份含 uploads volume，有這些檔案；空間要留 30 天內全部匯出檔的大小，每檔最多 1 GB。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                | 異動 | 欄位／索引                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 波及的表（依字典 FK 與被參照）                | Alembic migration 可逆                                                                                                                            | SQLite 與 PostgreSQL 的差異                                                                                                           |
| :---------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------ |
| `task_export`     | 新增 | 24 欄照字典。相對原本的規劃：`status` 拿掉 `pending`；`scope_label` 改成代碼 `scope_type`；重試鍵改 `uuid`；`artifact_ref` 改 `varchar(65)`；`revoked_at` 改名 `source_deleted_at`；加 `is_background`；`requested_at` 不加索引。FK 兩個，都是 RESTRICT。唯一 `(task_id, id)`、`(task_id, requested_by_user_id, request_idempotency_key)`。CHECK 十二條：四個固定值、兩個版本、列數、大小、期限晚於匯出時間，以及收尾時間、`ready` 的六欄加物件鍵、失敗代碼各一條 | `task`、`users`（被參照，結構不變）           | 可以。沒有任何匯出時往返都不留痕跡。**有匯出記錄，或 `task-export` 底下還有檔案時，downgrade 停下並說明**：刪了表，磁碟上的檔案就沒有人知道，見下 | `conditions_snapshot` 在 PostgreSQL 是 `json`、不用 `jsonb`，鍵的順序與數字的寫法不變；SQLite 是 JSON 文字。時間、`uuid` 照既有的對應 |
| `task_export_run` | 新增 | 4 欄照字典。主鍵 `(export_id, run_id)`；FK `(task_id, export_id)` CASCADE、`(task_id, run_id)` RESTRICT；唯一 `(export_id, position)`；CHECK `position >= 1`                                                                                                                                                                                                                                                                                                      | `task_export`、`task_run`（被參照，結構不變） | 同上                                                                                                                                              | 無                                                                                                                                    |

- **起點**：接在 `main` 目前的 head `d8b4f6a21c95`（#1280）之後。其他進行中的單也會加 migration，開工與合併前都要重看實際的 head，只能有一個。
- **約束明確命名**：`task_export` 的兩個唯一約束都從 `task_id` 開始，照專案的命名規則會同樣叫 `uq_task_export_task_id`。所以寫成 `uq_task_export_task_id_id` 與 `uq_task_export_task_id_requester_idempotency_key`。`task_export_run` 也明確命名：`uq_task_export_run_export_id_position`、`fk_task_export_run_task_export`、`fk_task_export_run_task_run`。都不超過 63 個字元。
- **降級的條件**：沒有匯出記錄，而且儲存的 `task-export` 底下沒有任何檔案或整批，不管定稿了沒、多新。只看記錄不夠：檔案定稿之後、寫進資料庫之前停掉，會留下沒有記錄的檔案；表不在之後，沒有程式會再清它。空的目錄不算。

  | 儲存的狀況                                 | 降級                       |
  | :----------------------------------------- | :------------------------- |
  | 根目錄在，`task-export` 不在或底下沒有檔案 | 繼續                       |
  | 有任何檔案或整批                           | 停下，說明有幾批、怎麼處理 |
  | 根目錄不在、讀不到或不安全                 | 停下：沒辦法確認           |

  位置和程式一樣取自 `UPLOAD_STORAGE_ROOT`，沒有設時是同一個預設；不載入其他設定。測試由 `alembic_config` 給一個空的暫存目錄。`migrate` 容器沒有掛 uploads volume，所以降級要在 `backend` 或 `worker` 的容器執行；在 `migrate` 執行會因為找不到根目錄而停下。升級不看儲存。

- 只建兩張表，不改既有的表，SQLite 不必重建任何表。
- 第一版的 24 欄、CHECK、CASCADE 與兩種並行，已用拋棄式的 SQLite 與 PostgreSQL 16 驗過語法與行為；修訂後少一條 CHECK，一欄改名、一欄換成布林，實作時重驗。
- 不加其他索引：記錄表的排序由 #1260 決定；清理一天掃一次，一年的匯出最多幾千筆。
- 字典：51 張表不變；439 欄加 `is_background` 是 440 欄。落地後已落地 40 → 42 張。

## 給使用者的介面說明

| 項目           | `core/upload_sweep.py` 的 `StaleBatchSweeper.sweep(namespaces, references)`                                                                                                         |
| :------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 做什麼         | 逐頁列出太舊的整批，問 `references` 這些擁有者目前指到哪些物件鍵，刪掉沒被指到的。上限只算刪成功的；每刪一批之前都看時間                                                            |
| 例外歸哪一類   | 沒有使用者可修正的拒絕。儲存故障不丟出，計入 `failed` 並讓 `complete` 為否；界線不合法是 `UploadValidationError`，程式錯誤。**`references` 自己丟的例外原樣往上，那一頁一批都不刪** |
| 同步或 async   | 同步阻塞，只在每日工作裡呼叫。`references` 也是同步的，由呼叫端結束自己的交易                                                                                                       |
| 失敗後誰負責   | 呼叫端隔天再跑；每次從頭列，不存位置                                                                                                                                                |
| 生命週期與邊界 | 一個物件跑一次，不跨行程。界線在 `SweepPolicy`：最短 24 小時、最多刪幾批、一頁幾批、時間預算                                                                                        |
| 呼叫者         | `dataset` 的 `OrphanFileService`（改成呼叫它）、本單的 `TaskExportCleanupService`；說明附件的清理之後可以用                                                                         |

| 項目           | `core/upload_health.py` 的 `check_available(root, scope)`                                                            |
| :------------- | :------------------------------------------------------------------------------------------------------------------- |
| 做什麼         | 確認根目錄在、而且安全；命名空間與擁有者那兩層在的話也要安全。不在不算錯。只讀                                       |
| 例外歸哪一類   | `UploadStorageError`：儲存故障，不帶路徑。沒有使用者可修正的拒絕，沒有 callback                                      |
| 同步或 async   | 同步阻塞，只看目錄，不讀檔案                                                                                         |
| 失敗後誰負責   | 呼叫端不當成檔案不見，記錄不動；部署的人修好儲存                                                                     |
| 生命週期與邊界 | 沒有狀態；答案只代表那一刻                                                                                           |
| 呼叫者         | `ExportFileStore`（`open` 說找不到之後）、`TaskExportCleanupService`（刪檔之前）。頭像與說明附件之後可以用，本單不改 |

`AUDIT_ACTIONS` 多三筆，寫法不變。給 #1260 的服務不在 `core`，它的約定：

| 項目         | `begin`、`fail`、`stop_source_deleted`                                      | `store`                                                                                                                                                                                                                                                            |
| :----------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類 | `TaskExportConflictError` 使用者可修正，要重新載入；`ValueError` 是程式錯誤 | 識別碼不存在、行為人不是當初的請求人是程式錯誤，`ValueError`；`chunks` 或 `row_count` 自己丟的例外原樣往上，由使用方判斷；`TaskExportStoreError` 是平台故障，記錄已經是失敗，**同一筆不能再試**，要用新的重試鍵重新匯出；超過 1 GB 不是例外，回 `failed too_large` |
| 同步或 async | API 端 async；背景端同步                                                    | 同左。**API 端的 `chunks` 在執行緒裡被讀，不得碰 `AsyncSession`**；先把資料讀好再交出來                                                                                                                                                                            |
| 交易         | 自己 commit                                                                 | 自己 commit。呼叫前不要留著沒 commit 的寫入。背景端的 `chunks` 分頁讀資料，每頁結束交易，否則 Lite 層的寫入會被擋住                                                                                                                                                |
| 失敗後誰負責 | 使用方以同一個重試鍵再呼叫 `begin`                                          | 檔案由底座清，存檔失敗也由底座記成失敗。使用方自己的例外才由使用方決定：重試 `store`，或呼叫 `fail`；兩者都沒做，滿一小時自動算失敗                                                                                                                                |
| 重複執行     | 結果相同                                                                    | 兩個 worker 同時做同一筆，先 commit 的算數，另一個的檔案刪掉、拿到同樣的結果                                                                                                                                                                                       |

**#1260 會這樣呼叫**：授權 → 自己的檢查（任務已完成、回合、切詞版本）→ `begin` → `created` 是否就直接回那一筆。筆數少：`store`；自己產生內容時失敗就 `fail`。筆數多：commit 之後把 `export_id` 送進 `scoring` 佇列，工作裡 `load`（空的就結束）→ 重新檢查權限 → `store`，讀資料時的暫時錯誤照 60／180／540 秒重試，用盡就 `fail`；收到 `TaskExportStoreError` 就結束，不重試。

## 權限檢查點

| 動作             | 檢查                                                                                               |
| :--------------- | :------------------------------------------------------------------------------------------------- |
| 下載             | `dataset.export`，任務層；PRD「03 匯出標記結果」只有專案負責人。審核員與標記員在上限外，矩陣改不開 |
| 開始匯出         | `begin` 收 `dataset.export` 的 grant；端點由 #1260 做                                              |
| 撤銷             | 沒有動作可以授權；每次下載現算                                                                     |
| 來源已刪除、清理 | 沒有端點                                                                                           |

一個人同時是專案負責人與標記員時可以下載：檔案裡本來就不能有受保護的內容，這是 #1260 的責任。

**Hard Rule 5**：底座不 import 輸出類型、設定與標記的模組，也沒有任何一處比較 `export_format` 的值。測試用一個虛構的輸出類型寫進條件快照，走完存檔、下載與清理。

**Hard Rule 6**：底座看不懂內容，只能保證自己不洩漏。分三級：

| 什麼                                                   | 不得出現在                                                                                            |
| :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| 匯出的內容、條件快照、姓名與 Email、使用方丟的例外文字 | **任何**紀錄，含應用程式、稽核與 PostgreSQL 自己的紀錄；下載的 body 以外的任何回應與標頭              |
| 帳號代號                                               | 應用程式的紀錄、回應與標頭。稽核表的行為人欄位本來就放它；PostgreSQL 自己的紀錄只在寫稽核失敗時才會有 |
| 物件鍵、檔案摘要、請求摘要；檔名（成功下載的標頭除外） | 應用程式的紀錄、稽核、回應與標頭                                                                      |

**接受的例外**：worker 的資料庫驅動程式把值直接寫進 SQL，所以一句 SQL 出錯時（違反限制、逾時、死結），PostgreSQL 會把整句記進它自己的紀錄。`store` 收尾的交易有兩句：

| 出錯的是                    | PostgreSQL 的紀錄裡會有                          | 為什麼接受                                                                           |
| :-------------------------- | :----------------------------------------------- | :----------------------------------------------------------------------------------- |
| 把記錄標成可下載的 `UPDATE` | 物件鍵、檔案摘要、檔名、大小、筆數與時間         | 物件鍵是隨機的，拿到也下載不了；看得到資料庫紀錄的人本來就看得到檔案                 |
| 寫稽核的 `INSERT`           | 行為人的帳號代號、任務、匯出的識別碼、格式與筆數 | 帳號代號是內部識別碼，不是姓名或 Email；稽核表也把行為人放在 `pii_values` 之外（S9） |

這兩句**只寫上面這些欄位**，不得帶條件快照、請求摘要、姓名或 Email；條件快照只由 API 端的 `begin` 寫，值與 SQL 分開送。

**前提**：PostgreSQL 以 `log_error_verbosity=terse` 與 `log_parameter_max_length=0` 啟動，由 #1199 在正式層的 `docker-compose.prod.yml` 設定；本單不改它，但依賴它。用預設值時，違反限制會另外印出**整列**，裡面有請求人與條件快照（`planner` 已在 `postgres:16` 量過），上面的保證就不成立。自己架 PostgreSQL 的部署也要這樣設。

PostgreSQL 自己的紀錄由 `tasks.md` 8.1 的步驟手動檢查，驗收時重跑，不在 CI：測試讀不到容器的紀錄。

所以負向測試有兩組，PostgreSQL 那一輪以同樣的兩個設定啟動。第一組在條件快照、檔案內容、使用方的例外文字各放一個記號，並記下姓名與 Email，走完每一種成功與拒絕，**再讓 worker 收尾的兩句在 PostgreSQL 上各失敗一次**，找所有的回應、標頭、應用程式的紀錄、稽核表與 PostgreSQL 的紀錄，都沒有這些。第二組找物件鍵、摘要、檔名與帳號代號，範圍不含 PostgreSQL 的紀錄，帳號代號也不含稽核表的行為人欄位：

| 誰                                                                           | 預期                                                |
| :--------------------------------------------------------------------------- | :-------------------------------------------------- |
| 專案負責人成功下載                                                           | 只有檔案內容有記號；標頭只有使用方給的檔名與大小    |
| 專案負責人被拒絕                                                             | 找不到任何記號、物件鍵、摘要與路徑                  |
| 審核員、標記員                                                               | `403`，和檔案的狀況無關                             |
| 沒有角色的人、系統管理員、別的任務的負責人、已封存任務裡不是專案負責人的成員 | `404`，和不存在的記錄逐字相同（追蹤編號與時間除外） |

## 怎麼測

整合測試走真的路由、真的授權、真的資料庫與真的磁碟，兩種資料庫都跑。不替換本專案的任何程式。

規格 03-03 的 S278 到 S281、S415 到 S417、S440 到 S447 由 #1260 從畫面驗完並結清，本單的測試**不貼這幾個編號**，`scenario-ledger.json` 不動；測試的名稱用本 change `specs/` 的 Scenario。

| 要控制的          | 怎麼控制                                                                                                                                                                                                                                                                                                                        |
| :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 時間              | 走路由的測試把記錄的時間寫成過去；剛好在界線上的，直接建 service、交固定的 `Clock`。時間預算交假的 `MonotonicClock`                                                                                                                                                                                                             |
| 1 GB              | `ExportFileStore` 的建構參數可以給小的上限，和 `OrphanFilePolicy` 同一種做法；真的 1 GB 不進自動測試，見 §接近 1 GB 的驗收                                                                                                                                                                                                      |
| 檔案壞掉（`409`） | 直接改磁碟上那個檔案的一個位元組、截短、刪掉                                                                                                                                                                                                                                                                                    |
| 儲存故障（`500`） | 真的 I/O 錯誤：把根目錄改名、把根目錄改成別人可讀、把檔案的權限拿掉（已實測都分得出來）；讀到一半的錯誤，用 `ExportFileStore` 的建構參數交一個開出「只能寫」的檔案描述元的 `UploadStorage` 子類別，第一次讀就得到系統的 `EBADF`。每一種都確認記錄不變、沒有稽核，還原之後下載成功                                               |
| 排隊與斷線        | 在測試的行程裡起真的 uvicorn，由測試拿住 `app.state` 的兩個名額；兩個下載排隊，切斷第一個的連線，再放開名額：第一個沒有核對、沒有稽核，第二個照常完成。另一個單元測試確認兩個請求拿到的是同一個名額物件                                                                                                                         |
| 等待中失去權限    | 先由測試拿住 `app.state` 的兩個名額，讓下載在排隊；停用成員、移除成員、關掉「匯出資料」、停用帳號各一次，再放開名額：依序是 `404`、`404`、`403`、`401`，沒有稽核、沒有交付。檔案同時也壞掉、到期或被撤銷時結果相同                                                                                                              |
| 被撤銷            | 甲匯出、乙下載：把甲停用、移除、只留審核員角色，各得到 `409 TASK_EXPORT_REVOKED`；恢復之後 `200`、同樣的位元組。甲的平台帳號停用或刪除，乙仍是 `200`。排隊期間甲被移除、任務被封存，乙都是 `409`。跑每日清理之後檔案還在                                                                                                        |
| 已封存            | 直接把已完成任務的 `archived_at` 與封存者寫進資料庫（平台沒有這個操作）。甲與乙都是 `409`，兩種語言逐字；「匯出資料」關掉或缺格的負責人是 `403`，不管匯出在不在；開著而匯出不存在、屬於別的任務、滿一年是 `404`。審核員、標記員、停用的負責人、系統管理員是 `404`，和不存在的任務逐字相同。同一批人呼叫任務詳情，全部仍是 `404` |
| 2 月 29 日        | `retention_limit` 的單元測試照 §一年的界線 的表，另外從 2027 走到 2033 年、每 30 分鐘一步，界線從不倒退                                                                                                                                                                                                                         |
| 清理的時間        | 假的 `MonotonicClock` 每讀一次往前走：同一頁裡刪了兩批就到時間，第三批還在、`complete=false`                                                                                                                                                                                                                                    |
| 清理的上限        | 上限設成 2，識別碼最前面放三筆刪不掉的（把那一批的目錄改成不能寫），後面放三筆刪得掉的：刪掉 2 筆、`complete=false`，再跑一次刪完                                                                                                                                                                                               |
| 寫到一半停掉      | `chunks` 在中途丟例外；行程被停掉的，用真的 `UploadStorage` 留下沒有定稿的一批，再把時間改舊                                                                                                                                                                                                                                    |
| 資料庫失敗        | 另一條連線拿著鎖（SQLite 給短的等待時間），或以 SQLAlchemy 的事件在 commit 時切斷連線；`task_create` 的 rollback 測試已有同樣的做法。三種結果各一個：標成失敗、其實已經成立、資料庫完全不能用                                                                                                                                   |
| 稽核寫不成        | 用測試的觸發器擋下 `audit_events` 的寫入，確認一個位元組都沒交付                                                                                                                                                                                                                                                                |
| 記憶體            | 在 `uvicorn_process.py` 起真的伺服器，下載 200 MB，行程增加的記憶體少於 50 MB                                                                                                                                                                                                                                                   |

**PostgreSQL 的並行測試**，用 `until_one_waits` 確定真的在等：

| 兩件事同時                     | 預期                                            |
| :----------------------------- | :---------------------------------------------- |
| 兩個相同的 `begin`             | 一筆記錄，兩邊拿到同一個識別碼                  |
| 兩個 `store` 同一筆            | 一個檔案、一筆稽核                              |
| `store` 收尾和逾時清理         | 只有一個成立；輸的不留檔案                      |
| 下載的最後檢查和「來源已刪除」 | 停止先：`409`、沒有下載的稽核；下載先：完整交付 |
| 下載中跑清理                   | 收到的位元組與摘要完全相同                      |
| 兩個清理同時跑                 | 結果和跑一次相同                                |

SQLite 只有一個寫入者，同樣的案例照順序各跑一次。

### 接近 1 GB 的驗收

沒有端點能產生匯出檔，而映像只有 `app/`、沒有測試，所以用腳本準備檔案，不進產品程式。

- **第一次由 `backend-developer` 在 2026-12-24 做完**（`tasks.md` 10.1），數字與腳本全文見下。
- **驗收時由 `acceptance-verifier` 用同一份腳本重做一次**，結果寫進 `acceptance.md`。
- 兩種 compose 各做一次。它們用同一個網段，**一次只起一套**，做完收掉再起另一套。

步驟：

1. 登入並建立一個任務，自己就是專案負責人；記下任務的識別碼。底座不檢查任務是否已完成。
2. 以 `docker compose cp` 把腳本放進 `worker` 容器，再以 `docker compose exec` 執行。腳本用 `WorkerDatabase` 開 session，直接寫一筆處理中的 `task_export`（請求人是自己、不寫納入的回合），呼叫 `TaskExportWorkerService.store` 交出剛好 1,073,741,824 個位元組，印出匯出的識別碼與 SHA-256。
3. 同一個腳本再做一筆多 1 個位元組的，結果是 `failed too_large`，儲存裡沒有多的檔案。
4. 以登入的 session 開下載的網址，經過 Nginx 收完；比對大小與 SHA-256，記下第一個位元組與全部的時間。
5. 把記錄的時間改成滿 30 日，執行 `python -m app.scripts.run_daily_jobs --job clean_up_task_exports`：檔案不見、記錄還在、再下載是 `409`。記下花的時間。

#### 量到的數字

2026-12-24，開發機的 Docker Desktop（8 核、7.7 GB 記憶體，容器沒有另外限制）。檔案剛好 1,073,741,824 個位元組，經 Nginx 收兩次。

| 量什麼                                |                                     Lite |                                   正式層 |
| :------------------------------------ | ---------------------------------------: | ---------------------------------------: |
| 背景工作存檔                          |                                   7.1 秒 |                                   2.6 秒 |
| 多 1 個位元組                         | `failed too_large`，6.9 秒，沒有多的檔案 | `failed too_large`，3.3 秒，沒有多的檔案 |
| 下載：第一個位元組                    |                              2.0、1.6 秒 |                              1.1、1.0 秒 |
| 下載：全部收完，大小與 SHA-256 都相同 |                             11.1、9.7 秒 |                              9.0、9.1 秒 |
| 每日清理（worker 的 `durationMs`）    |                                 471 毫秒 |                                 310 毫秒 |
| 清理之後再下載                        |                `409 TASK_EXPORT_EXPIRED` |                `409 TASK_EXPORT_EXPIRED` |
| 存檔的行程，記憶體高點                |                                   112 MB |                                   121 MB |
| `backend` 的行程，下載前、後的高點    |                         204 MB，沒有增加 |                         207 MB，沒有增加 |

`backend` 的高點是啟動時留下的，下載沒有超過它。以程式收檔，沒有用瀏覽器。

#### 怎麼重做

另一套編排停著時，它的網路仍占住預設的子網段，所以量測用自己的子網段與映像名稱，不動別人的東西。`<資料夾>` 放下面三個檔與一份只給量測用的 `measure.env`（`CORS_ALLOWED_ORIGINS=http://localhost:18769`、`FRONTEND_PORT=18769`、`POSTGRES_PASSWORD`、`AUTH_SECRET`、`DATASET_DIGEST_KEY`，後三個現產）。`!override` 要 Compose 2.24.4 以上。

```bash
C="docker compose -p label-suite-769 --env-file <資料夾>/measure.env -f $PWD/docker-compose.yml -f <資料夾>/override.yml"
# 正式層：-p label-suite-769-prod，-f $PWD/docker-compose.prod.yml
$C up --build --wait --wait-timeout 300
echo "<密碼>" | $C exec -T backend python -m app.scripts.create_seeder --email measure@example.com --name Measure --password-stdin
(cd backend && uv run python <資料夾>/measure.py <資料夾> measure@example.com "<密碼>" $C)
$C logs worker | grep "exportCleanup\|dailyJob="
$C down -v
docker rmi label-suite-769-backend label-suite-769-frontend
```

`override.yml`：

```yaml
# Only for the measurement: images of its own, and a subnet beside the one another stack holds.
services:
  migrate: { image: "label-suite-769-backend:latest" }
  backend:
    image: label-suite-769-backend:latest
    environment: { FORWARDED_ALLOW_IPS: 10.77.251.10 }
  worker: { image: "label-suite-769-backend:latest" }
  scheduler: { image: "label-suite-769-backend:latest" }
  frontend:
    image: label-suite-769-frontend:latest
    networks: !override
      default: { ipv4_address: 10.77.251.10 }
networks:
  default:
    ipam:
      config: !override
        - subnet: 10.77.251.0/24
          ip_range: 10.77.251.128/25
```

`make_export.py`，在 `worker` 容器裡執行：

```python
"""Store an export in the worker's container, or let one expire (export-files 10.1).

python make_export.py store <e-mail> <task id> <bytes>    python make_export.py expire <export id>
"""

import hashlib
import json
import resource
import sys
import time
import uuid
from collections.abc import Iterator
from datetime import timedelta

from sqlalchemy import select, update

from app.core.audit import AuditActor
from app.core.clock import utc_now
from app.core.config import WorkerSettings, load_settings
from app.core.worker_db import WorkerDatabase
from app.modules.account.models import User
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import ExportContent, expiry_of
from app.modules.task.models import TaskExport
from app.modules.task.service import TaskExportWorkerService

settings = load_settings(WorkerSettings)
command, *arguments = sys.argv[1:]

with WorkerDatabase(settings).session() as db:
    if command == "expire":
        old = utc_now() - timedelta(days=30)
        db.execute(
            update(TaskExport)
            .where(TaskExport.id == uuid.UUID(arguments[0]))
            .values(requested_at=old, exported_at=old, expires_at=expiry_of(old))
        )
        db.commit()
        sys.exit()
    email, task_id, size = arguments[0], uuid.UUID(arguments[1]), int(arguments[2])
    user_id, role = db.execute(select(User.id, User.role).where(User.email == email)).one()
    export_id = uuid.uuid4()
    db.add(
        TaskExport(
            id=export_id,
            task_id=task_id,
            requested_by_user_id=user_id,
            requested_at=utc_now(),
            status="processing",
            is_background=True,
            export_format="json",
            export_format_version=1,
            conditions_version=1,
            conditions_snapshot={},
            scope_type="task",
            export_type="all",
            request_idempotency_key=uuid.uuid4(),
            request_digest="0" * 64,
        )
    )
    db.commit()
    digest = hashlib.sha256()

    def chunks() -> Iterator[bytes]:
        left = size
        while left:
            block = (left.to_bytes(8, "big") * 8192)[: min(left, 65536)]
            digest.update(block)
            left -= len(block)
            yield block

    began = time.monotonic()
    result = TaskExportWorkerService(db, ExportFileStore(settings.upload_storage_root)).store(
        export_id,
        ExportContent(f"T-{size}.json", utc_now(), chunks(), lambda: 0),
        AuditActor.user(user_id, role),
    )
    print(
        json.dumps(
            {
                "export": str(export_id),
                "state": result.state,
                "failure": result.failure_code,
                "sha256": digest.hexdigest(),
                "seconds": round(time.monotonic() - began, 1),
                "peak_mb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024,
            }
        )
    )
```

`measure.py`，在開發機執行：

```python
"""Measure one running stack through its public entry (export-files 10.1).

Run it from ``backend/``: uv run python measure.py <folder of make_export.py> <e-mail> <password>
<docker compose and its options...>
"""

import asyncio
import hashlib
import json
import subprocess
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, ".")
from tests.support.browser import Browser  # noqa: E402
from tests.support.task_create_dataset import plain_file, send_dataset  # noqa: E402

FOLDER, EMAIL, PASSWORD, *COMPOSE = sys.argv[1:]
GIGABYTE = 1_073_741_824
STORAGE = "find /app/uploads/task-export -type f 2>/dev/null | wc -l"


def run(service: str, *command: str) -> str:
    done = subprocess.run(
        [*COMPOSE, "exec", "-T", service, *command], capture_output=True, text=True
    )
    assert done.returncode == 0, done.stderr[-2000:]
    return done.stdout


def make(*arguments: str) -> str:
    return run("worker", "env", "PYTHONPATH=/app", "python", "/tmp/make_export.py", *arguments)


def peak(service: str) -> str:
    """The highest memory of the service's own process since it started."""
    status = run(service, "sh", "-c", "grep VmHWM /proc/[0-9]*/status")
    return max(status.splitlines(), key=lambda line: int(line.split()[1]))


async def main() -> None:
    subprocess.run(
        [*COMPOSE, "cp", str(Path(FOLDER) / "make_export.py"), "worker:/tmp/make_export.py"],
        check=True,
        capture_output=True,
    )
    async with httpx.AsyncClient(base_url="http://localhost:18769", timeout=120) as client:
        browser = Browser(client)
        assert (await browser.sign_in(EMAIL, PASSWORD)).status_code == 201
        made = await send_dataset(browser, [plain_file()])
        assert made.status_code == 201, made.text
        task = made.json()["data"]["taskId"]
        exact = json.loads(make("store", EMAIL, task, str(GIGABYTE)))
        print("stored", exact)
        files = run("worker", "sh", "-c", STORAGE).strip()
        over = json.loads(make("store", EMAIL, task, str(GIGABYTE + 1)))
        print("one byte more", over, "files", files, "->", run("worker", "sh", "-c", STORAGE).strip())
        path = f"/api/v1/tasks/{task}/task-export-files/{exact['export']}"
        for name in ("backend", "worker"):
            print("peak before", name, peak(name))
        for _ in range(2):
            cookies = "; ".join(f"{k}={v}" for k, v in browser.cookies.items())
            began, size, digest = time.monotonic(), 0, hashlib.sha256()
            async with client.stream("GET", path, headers={"Cookie": cookies}) as response:
                assert response.status_code == 200
                first = None
                async for block in response.aiter_bytes(1 << 20):
                    first = first or time.monotonic() - began
                    size += len(block)
                    digest.update(block)
            whole = time.monotonic() - began
            assert (size, digest.hexdigest()) == (GIGABYTE, exact["sha256"])
            print(f"downloaded {size} bytes, same digest, first {first:.1f} s, all {whole:.1f} s")
        print("peak after", peak("backend"))
        make("expire", exact["export"])
        began = time.monotonic()
        run("backend", "python", "-m", "app.scripts.run_daily_jobs", "--job", "clean_up_task_exports")
        while run("worker", "sh", "-c", STORAGE).strip() != "0":
            assert time.monotonic() - began < 60
            time.sleep(0.2)
        print(f"file gone {time.monotonic() - began:.1f} s after the command")
        refused = await browser.request("GET", path)
        print("then", refused.status_code, refused.json()["code"])


asyncio.run(main())
```

## 技術待決問題

| #   | 問題                                                                                                                                                | 處理                                                                                            |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| O1  | 背景工作要「執行時重新檢查權限」（B9），但 `Authorizer` 只有非同步的版本，worker 只有同步 session。請求人目前的系統角色（稽核要用）也沒有同步的讀法 | 屬 #1260，它的 Ready gate 要先定做法。底座只收使用方交出的 `AuditActor`                         |
| O2  | 前端唯一的 HTTP 出口 `apiFetch` 只接受圖片的檔案回應，預設 15 秒逾時；1 GB 的下載過不去                                                             | 屬 #1260：放行檔案回應、給長的逾時。附件下載的「開新分頁」不適合，被拒絕時使用者會看到一頁 JSON |
| O3  | 處理中與失敗的記錄被直接要求下載時的句子                                                                                                            | 已由規格 03-03 第 54、55 條定字，寫在 `api-contract.md`                                         |
| O4  | 超過 1 GB 時使用者看到什麼                                                                                                                          | 已由規格 03-03 第 55 條定字；底座給 `TASK_EXPORT_TOO_LARGE` 與代碼 `too_large`                  |
| O5  | 儲存不強制寫入磁碟（`fsync`），剛標成可下載就斷電時檔案可能不完整                                                                                   | 接受：下載前的核對會擋下，重新匯出即可                                                          |

決定全部做得到。唯一的限度是 §檔案不見和儲存故障 最後那一種：忘了掛 volume 時分不出來。
