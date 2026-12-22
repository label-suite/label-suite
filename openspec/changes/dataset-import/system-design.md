# System Design

本文件是 change `dataset-import`（issue #1199）的後端設計。用詞沿用 `system-analysis.md`；十六題的決定照 #1199 2026-12-22 的留言，**第 13 題留給維護者，本單照規格不刪舊版本**。端點與欄位在 `api-contract.md`。本 change 建在 #1146 之上，在它之後合併。

## 決定

| #   | 決定                                                                                                              | 理由                                                                                                                                                               |
| :-- | :---------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 匯入在**請求裡**做完，不排背景工作                                                                                | 實測最慢約 50 秒，離 300 秒的上限很遠；背景做就會有「任務還沒好」的中間狀態，違反規格 03-02 §建立任務                                                              |
| D2  | 先讀完全部檔案、檢查完，才開交易；要寫的列先放進不具名的暫存檔                                                    | 交易只剩寫入。Lite 層的寫入鎖從 37 秒降到 13 秒；不合法的內容也永遠到不了資料庫                                                                                    |
| D3  | 自己寫逐筆讀檔，以標準函式庫的 `raw_decode` 解每一筆                                                              | 記憶體固定；不加套件。整份讀進來的話，記憶體隨檔案變大                                                                                                             |
| D4  | Lite 層改用 WAL（開一次、存在檔案裡），busy timeout 由 5 秒改成 60 秒                                             | 匯入寫入時其他請求**不必等就讀得到**；兩個寫入者才要等，最多等 60 秒。不用 WAL 時實測寫入 31 至 45 秒、讀的請求被擋到逾時（見實測表）                              |
| D5  | 受保護紀錄有自己的表、model 檔、repository 與型別，沒有 ORM 關聯                                                  | 一般查詢拿不到型別，就寫不出會漏的查詢；由匯入契約擋，不靠審查                                                                                                     |
| D6  | 摘要一律 HMAC-SHA-256；**讀得到的兩種（版本、來源）各自再加一段隨機值**；內容摘要分成可公開、答案與切分、其他三個 | 只有平台密鑰不夠：任何成員都能建立任務、讀到自己資料集的摘要，拿平台當計算機逐一試答案。內容摘要分三個而不逐欄，因為最壞情況快 3.4 倍（實測 200 MB 18 秒對 62 秒） |
| D7  | 定版後不可變由**資料庫的觸發器**擋，應用層也擋                                                                    | 規格要求兩種部署方式都守得住；`users`、`audit_events` 已有同樣的做法。20 萬筆多花 1 秒（SQLite）到 4 秒（PostgreSQL）                                              |
| D8  | 測試集缺答案的筆數與行序，匯入時算好存在批次                                                                      | 發布由使用者觸發，那一刻不能讀答案                                                                                                                                 |
| D9  | 每批的筆數存成欄位，總筆數是加總                                                                                  | 定版後不會變；概覽、標頭、設定每次都要用                                                                                                                           |
| D10 | `dataset` 模組沒有路由；來源與版本的端點放在 `task`                                                               | 要先知道任務綁哪個版本。放在 `dataset` 會讓兩個模組互相 import                                                                                                     |

## 讀檔

### 和瀏覽器一樣的規則

瀏覽器的規則在 `record-source.ts`、`field-profile.ts`；平台端在 `record_reader.py`、`reading_rules.py`。

| 規則           | 兩邊都是                                                              | 平台端多做的                                                                                                             |
| :------------- | :-------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| 編碼           | 嚴格 UTF-8，去掉檔頭的 BOM                                            | 不合法就 `not_utf8`                                                                                                      |
| 整份或一行一筆 | 先當整份 JSON，不行才一行一筆；只以 `\n` 分行，空行略過               | 不整份讀進來也能判斷：第一個非空白行自己就是完整的 JSON、後面還有內容，才是一行一筆                                      |
| 空行與空白字   | JavaScript `trim()` 的空白集合（含 `U+FEFF`、不含 `U+001C`–`U+001F`） | 用同一份常數，不用 Python 的 `strip()`：兩者的集合不同                                                                   |
| 資料列來源     | 依 `rowSource` 逐層往下；數字是陣列的位置，只認得自己的鍵             | 其餘內容只驗文法、不保留                                                                                                 |
| 什麼是一筆     | 是物件的才算，也只有它們算進 20 萬筆；其他略過                        | 行序照原位置；空行不算一個位置                                                                                           |
| 欄位           | 全部紀錄第一層名稱的聯集                                              | —                                                                                                                        |
| 缺值           | 沒有鍵、`null`、空白字串、空陣列、空物件；`0` 與 `false` 有值         | —                                                                                                                        |
| 數字           | —                                                                     | `NaN`、`Infinity`、超出雙精度範圍、整數超過 4,300 位數：`unsupported_number`                                             |
| 同名欄位       | 瀏覽器靜靜取最後一個，看不出來                                        | 一律 `duplicate_field`（來源檔的每一層，含紀錄**以外**的物件與資料列來源經過的鍵）：否則前一個值會無聲消失，可能就是答案 |
| 巢狀深度       | 沒有上限                                                              | 超過 100 層 `too_deep`                                                                                                   |

**平台比瀏覽器嚴的只有後三列**，都是改檔案就能修的錯；#1200 要顯示它們。紀錄以外的物件有同名欄位時沒有第幾筆，位置只到 `datasetFiles.<n>`；紀錄以外的物件，鍵名個數與合計大小沒有上限：1 MB 以內放在記憶體，超過的移到不具名的暫存檔、讀完再比對，所以照樣找得到同名；單一個鍵名就超過 1 MB 回 `column_name_too_long`。

**反過來，瀏覽器比平台嚴的只有一項**：零筆的檔案，畫面第一步就擋；平台收成空批次，只有繞過畫面才送得到。

### 特殊的檔案

| 檔案                                      | 結果                                                   |
| :---------------------------------------- | :----------------------------------------------------- |
| 0 位元組，或只有空白                      | `invalid_json`                                         |
| `[]`，或陣列裡一個物件都沒有              | 收成空批次：要有審查，分類可以是空的，不和其他檔比欄位 |
| 找不到 `rowSource` 的位置，或那裡不是陣列 | `record_source_missing`                                |
| 第 n 行不是 JSON                          | `invalid_json`，附行序 n；那個檔案不再往下讀           |
| 資料列來源以外的內容                      | 當成受保護：只留在來源檔，不存、不提                   |
| 同一個檔案送兩次                          | 兩批，各有來源順序                                     |

- 錯誤只有檔案序號、行序與代碼。讀檔丟出的例外自己定義、`from None`，不帶 `json` 模組的例外（它的 `doc` 屬性是整段原文）。
- 每一種代碼每檔列前 20 筆，整個回應最多 200 項。

### 證明兩邊相同

新增 `backend/tests/contracts/dataset_reading_cases.json`：每個案例有檔案內容（文字或 base64）、`rowSource`，以及預期的結果、筆數、行序、欄位與每欄缺值數。後端單元測試與前端 vitest 讀**同一份**。

- 內容：既有的 16 個 `caseNames` 全部搬進來，加上空白集合、一行一筆帶 `\r\n`、不是物件的紀錄、零筆、陣列位置的來源、鍵含 `/` 與 `~`、單獨的代理字元、`U+0000`、跨讀取緩衝邊界的字元與數字。
- 只有平台端會擋的案例另有欄位標明，前端測試略過預期的錯誤、只確認自己讀得出來。反方向也標明（`browser: "refused"`）：零筆的案例，前端測試確認自己**擋下**，平台測試確認收成空批次。
- 前端既有的 `dataset-samples.test-helper.ts` 改由它產生，不留第二份。

### 記憶體與暫存

| 階段         | 放在哪裡                                                                                                                            | 誰清                                         |
| :----------- | :---------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| 收檔         | 既有的 multipart 暫存檔（超過 1 MB 才落地）                                                                                         | 請求結束時關閉；檔案沒有名字，行程停掉就消失 |
| 讀檔中       | `json_names.py`：紀錄以外的鍵名合計超過 1 MB 時，移到 `tempfile.TemporaryFile`；最多約為那個檔案的大小，那些內容不會再進 `RowSpool` | 讀完、拒絕或中斷時關閉；也不得改用具名檔案   |
| 讀完到寫入前 | `RowSpool`：`tempfile.TemporaryFile`，一列是行序加四段文字的長度與內容                                                              | 同上；含受保護的值，所以不得改用具名檔案     |
| 存放         | 上傳儲存的 `dataset-source`、`dataset-review`                                                                                       | 見 §一個交易                                 |

一次 400 MB 的匯入，暫存最多約 1.2 GB（收檔 800 MB 加列 400 MB），永久多約 900 MB（來源檔加資料庫）；寫進部署文件。

## 上限

### 量測

在 Docker 裡以目前的後端映像量，2026-12-22：後端 1 GB 記憶體、2 顆 CPU，PostgreSQL 16 同樣限制。主機當時很忙（平均負載 50 到 97），數字偏保守。**兩份 compose 都沒有設容器的記憶體上限**，1 GB 是本次自訂的。

| 資料                                   | 讀檔加檢查 | 寫入 SQLite | 寫入 PostgreSQL | 後端記憶體 |
| :------------------------------------- | ---------: | ----------: | --------------: | ---------: |
| 20 萬筆、10 欄、370 MB（兩檔）         |      11 秒 |   **13 秒** |     12 到 28 秒 |      83 MB |
| 20 萬筆、8 欄、50 MB                   |       4 秒 |        6 秒 |      9 到 12 秒 |      68 MB |
| 400 筆、每筆約 0.9 MB、376 MB          |       5 秒 |        6 秒 |            4 秒 |      84 MB |
| 57,044 筆、1,000 欄、每格 1 字、400 MB |  **33 秒** |        3 秒 |           16 秒 |      73 MB |

| 其他                                                                | 結果                                                                               |
| :------------------------------------------------------------------ | :--------------------------------------------------------------------------------- |
| 收檔加 SHA-256（370 MB）、複製到上傳儲存                            | 1.8 秒、2.6 秒                                                                     |
| 讀檔時其他請求多等多久                                              | 最多 0.3 秒（讀檔在執行緒裡，不占事件迴圈）                                        |
| SQLite 寫入時，另一個連線讀資料（原本，不用 WAL）                   | timeout 5 秒：**失敗**；30 秒：等到寫完就成功，最久 11.9 秒                        |
| 同上，2026-12-23 再量：不用 WAL，同時 60 至 80 次任務列表與健康檢查 | 寫入 31 至 45 秒；其中 11 至 14 次任務列表回 `500`，健康檢查 13 至 26 次回 `503`   |
| 同上，用 WAL                                                        | 66 次全部 `200`，最慢 0.6 秒                                                       |
| 邊讀邊寫、JSON 全部跳脫的第一版（370 MB）                           | SQLite 的鎖 37 秒、資料庫檔 941 MB；改成 D2 並保留原字元後是 13 秒、507 MB         |
| 觸發器的代價（20 萬筆）                                             | SQLite 2.1 秒變 2.9 秒；PostgreSQL 7.5 秒變 11.9 秒                                |
| 寫入 20 萬筆資料集（SQLite，含 commit）                             | 一般寫入 19.6 至 22.9 秒；用 `bulk_write` 12.8 至 15.6 秒（不含 commit 3 至 4 秒） |
| 取 20 萬個識別碼；正式標記一次發布 20 萬筆                          | 0.7 秒；SQLite 的鎖 21.5 秒（#1146 的寫法），30 秒內                               |

**沒有量**：經過 nginx 的完整請求、比 2 顆 CPU 慢的機器。驗收要在兩種 compose 各送一次接近上限的請求。

### 定下來的上限

**決定裡的數字全部通過，不調低**，前提是 D2、D4、D6 三個做法一起成立。

| 項目           | 上限                     | 在哪裡擋                                                                                                               |
| :------------- | :----------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 檔案數         | 10                       | 收檔時，段數超過就停                                                                                                   |
| 單檔           | 200 MB（既有）           | **收檔時**，讀到第一個超過的就停（`400 too_large`）                                                                    |
| 合計           | 400 MB                   | **收檔時**，超過就停（`400 total_too_large`；附件同理）；`413` 只在 `Content-Length`／串流太大或最後一個位元組才超過時 |
| 總筆數         | 200,000                  | 讀檔時，**只數物件**，和畫面的筆數相同；超過就停                                                                       |
| 欄位           | 1,000，每個名稱 1,000 字 | 讀檔時                                                                                                                 |
| 單筆           | 1 MB（來源檔裡的位元組） | 讀檔時                                                                                                                 |
| 證明文件       | 每檔最多 1 份，20 MB     | 同說明附件                                                                                                             |
| 一次請求的內容 | 1,002 MB                 | `payload` 2、附件 400、來源檔 400、證明文件 200                                                                        |

- MB 都是 1,048,576 位元組，和既有的寫法相同。
- 不是物件的項目不算筆數，只受合計 400 MB 限制。最壞是整份 `1,1,1,…`（約 2 億項），在開發機上約 90 秒讀完；沒有在容器裡量，驗收時一起量。
- `frontend/nginx.conf` 的 `location = /api/v1/tasks`：`client_max_body_size` 410m 改成 **1010m**；兩個 300 秒不變。`task-guideline` 那一段不變。
- 同時最多兩個匯入在讀檔，第三個排隊：讀檔是純 CPU。用自己的 `CapacityLimiter`，不占預設的執行緒池。
- **使用者看到什麼**：舊表單沒有差別。#1200 送出後按鈕停在「建立中」，大的檔案要一到兩分鐘，沒有進度可以查；斷線時用同一個重送鍵再送一次就知道結果。前端的 `CREATE_TASK_TIMEOUT_MS`（300 秒）**含上傳時間**：上傳 400 MB 要在 250 秒內送完得有 14 Mbps，#1200 要改。

## 分層與類別

### `backend/app/modules/dataset/`（新增）

| 層         | 檔案                                              | 做什麼                                                                                             |
| :--------- | :------------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| 純函式     | `record_reader.py`                                | `iter_records(stream, path, limits)`：逐筆給行序與物件                                             |
| 純函式     | `reading_rules.py`                                | 空白集合、缺值、切分的六個寫法、紀錄路徑（RFC 6901）、`PREPROCESSING_VERSION = "dataset-reader/1"` |
| 純函式     | `classification.py`                               | 四類是否完整互斥、審查是否完成且不矛盾、有用途的欄位是否可公開；把一筆拆成四份                     |
| 純函式     | `digests.py`                                      | `ContentDigester`、`source_digest`、`version_digest`、`request_digest`                             |
| 檔案       | `row_spool.py`                                    | 見 §記憶體與暫存                                                                                   |
| Service    | `service/importing.py`                            | `DatasetImportService`                                                                             |
| Service    | `service/sealing.py`、`service/drafts.py`         | 定版；後繼版本、草稿改分類、丟棄                                                                   |
| Service    | `service/source.py`                               | `version_facts`、`item_ids`                                                                        |
| Service    | `service/lineage.py`、`service/answer_gaps.py`    | 來源與版本資訊；缺答案的筆數與行序                                                                 |
| Service    | `service/scoring_access.py`                       | 只給背景計分用的讀取                                                                               |
| Service    | `service/orphan_files.py`                         | 每日清理                                                                                           |
| Repository | `repository/imports.py`、`repository/versions.py` | 四張公開側的表；查詢**明列欄位**，不整列讀批次                                                     |
| Repository | `repository/private_items.py`                     | 唯一 import 受保護 model 的地方                                                                    |
| Model      | `models/`                                         | 五張表；`models/private_items.py` 不從套件轉出                                                     |
| Tasks      | `tasks.py`                                        | `sweep_orphan_dataset_files`                                                                       |

### `backend/app/modules/task/`

| 檔案                                                                                    | 狀態 | 改什麼                                                                                          |
| :-------------------------------------------------------------------------------------- | :--- | :---------------------------------------------------------------------------------------------- |
| `creation_form.py`                                                                      | 修改 | 兩組新的段；新增任務與標記說明各有自己的段與上限                                                |
| `schemas/task_create.py`                                                                | 修改 | 選填的 `dataset`；`TaskCreateDatasetFile`、回應的總筆數；檔名、串流不進 `repr`                  |
| `task_create_rules.py`                                                                  | 修改 | 有資料集時：宣告的筆數不檢查，抽樣筆數以真實筆數檢查；清單標題與對話串欄位要可公開              |
| `service/task_create.py`、`service/task_create_payload.py`                              | 修改 | 見 §一個交易；比對摘要見 §重送。寫任務五列的部分移到 `service/task_create_rows.py`，守住 400 行 |
| `service/dataset_sources.py`                                                            | 修改 | `BoundDatasetSource` 取代兩個來源；發布被擋時取位置                                             |
| `service/publication.py`                                                                | 修改 | 只在 `incomplete_records` 時多附位置                                                            |
| `service/detail.py`、`service/settings.py`                                              | 修改 | `totalItemCount`                                                                                |
| `service/dataset_lineage.py`、`router/dataset_lineage.py`、`schemas/dataset_lineage.py` | 新增 | 來源與版本資訊的端點                                                                            |
| `models/tasks.py`、`models/run_cycles.py`、`models/run_items.py`                        | 修改 | 綁定欄與兩個 FK                                                                                 |
| `creation_options.py`、`schemas/creation_options.py`                                    | 修改 | 六個新的上限                                                                                    |

### 共用

| 項目                    | 處理                                                                                                                                                                                |
| :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 沿用 `core`             | `UploadStorage`、`UploadBatch`、`UploadScope`、`AuditRecorder`、`is_core_session`、`worker_session`、`Clock`、`require_permission`、`DailyJob`                                      |
| 新增或修改 `core`       | 見 §給使用者的介面說明。搜過 `app/core/`：`auth_secret.py` 有密鑰檔的做法但寫死一個名字；`upload_listing.py` 不看沒有定稿的批次                                                     |
| `ignore_imports` 加三條 | `app.modules.task.service.{task_create, dataset_sources, dataset_lineage} -> app.modules.dataset.service`                                                                           |
| 新的匯入契約兩條        | 除了 `dataset.repository.private_items`，誰都不能 import `dataset.models.private_items`；除了登記過的計分工作，誰都不能 import `dataset.service.scoring_access`（現在沒有任何例外） |

```mermaid
classDiagram
  direction LR
  class create_task {
    <<router>>
  }
  class get_task_dataset_lineage {
    <<router>>
  }
  class TaskCreateService {
    <<task service>>
    +create(principal, key, form TaskCreateForm) TaskCreateOutcome
  }
  class TaskDatasetLineageService {
    <<task service>>
    +get(grant AccessGrant) TaskDatasetLineageData
  }
  class BoundDatasetSource {
    <<task service>>
    +binding(db, task_id UUID, version_id UUID | None) DatasetBinding | None
    +item_ids(db, task_id UUID, version_id UUID) Sequence~UUID~
  }
  class DatasetImportService {
    <<service>>
    +prepare(files, plan ImportPlan) PreparedImport
    +store(prepared PreparedImport, dataset_id UUID) StoredFiles
    +write(db AsyncSession, prepared, stored, context ImportContext) SealedVersion
  }
  class DatasetSealingService {
    <<service>>
    +seal(db AsyncSession, version_id UUID, context SealContext) SealedVersion
  }
  class DatasetDraftService {
    <<service>>
    +open_successor(db, base_version_id, kept_ordinals, prepared, stored, context) UUID
    +protect_column(db, version_id, ordinal int, column str) None
    +discard(db, version_id) DiscardedFiles
  }
  class ScoringReader {
    <<service, 只收同步 Session>>
    +answers(item_ids) Iterator~ProtectedAnswer~
    +other_values(item_ids) Iterator~ProtectedValues~
    +source_refs(version_id) list~SourceRef~
  }
  class DatasetImportRepository {
    <<repository>>
    +add_version(values) None
    +add_items(rows) None
  }
  class DatasetVersionRepository {
    <<repository>>
    +facts(version_id UUID) VersionFacts | None
    +item_ids(version_id UUID) list~UUID~
    +lineage(version_id UUID) VersionLineage | None
    +answer_gaps(version_id UUID) AnswerGaps
  }
  class PrivateItemRepository {
    <<repository>>
    +add(rows) None
    +copy_batch(source UUID, target UUID) None
    +count(version_id UUID) int
  }
  class DatasetVersion {
    <<model>>
    +id UUID
    +dataset_id UUID
    +version_no int
    +parent_version_id UUID | None
    +state str
    +content_digest str | None
    +sealed_at datetime | None
  }
  class DatasetItemPrivate {
    <<model>>
    +dataset_item_id UUID
    +declared_split str | None
    +hidden_answer dict | None
    +protected_payload dict | None
  }
  create_task --> TaskCreateService
  get_task_dataset_lineage --> TaskDatasetLineageService
  TaskCreateService --> DatasetImportService
  TaskDatasetLineageService --> DatasetVersionRepository : 經 service.lineage
  BoundDatasetSource --> DatasetVersionRepository : 經 service.source
  DatasetImportService --> DatasetImportRepository
  DatasetImportService --> PrivateItemRepository
  DatasetImportService --> DatasetSealingService
  DatasetDraftService --> DatasetSealingService
  DatasetDraftService --> PrivateItemRepository
  DatasetSealingService --> DatasetVersionRepository
  ScoringReader --> PrivateItemRepository
  DatasetVersionRepository --> DatasetVersion
  PrivateItemRepository --> DatasetItemPrivate
```

## 一個交易

`TaskCreateService` 擁有交易；`dataset` 的寫入函式收它的 session、不 commit。

| 順序 | 做什麼                                                                                                                                                                                                              | 失敗時                                                         |
| ---: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------- |
|    1 | 授權、核對帳號、`Idempotency-Key`，才開始收內容                                                                                                                                                                     | 401、403、422；不讀 body                                       |
|    2 | 收檔（單檔、合計的上限在收的時候擋）；形狀檢查；任何要存的文字含 `U+0000`（`422 invalid_characters`，整份設定每一層的鍵與值都查，位置只到 `payload.config`；未配對代理字元是 `422 json_invalid`；沒用到的欄位不查） | 413、422                                                       |
|    3 | 算比對摘要、找重送紀錄；讀完就 rollback 放開連線                                                                                                                                                                    | 相同回原任務；不同 409                                         |
|    4 | 檢查 `payload`、附件、分類有沒有重複或衝突、審查                                                                                                                                                                    | 400，一次列完；不讀檔                                          |
|    5 | 逐檔讀、檢查、算摘要、寫 `RowSpool`；核對分類恰好涵蓋檔案的欄位；以真實筆數檢查抽樣筆數                                                                                                                             | 400，一次列完                                                  |
|    6 | 存放附件、來源檔、證明文件，各一批，三批都定稿                                                                                                                                                                      | 刪掉已經建的批，500 或 400（證明文件的內容不符）               |
|    7 | **開交易**：任務、設定、指引、成員、重送紀錄五列                                                                                                                                                                    | 撞上重送鍵：刪檔，讀對方的結果                                 |
|    8 | 資料集、草稿版本、批次；項目與受保護紀錄每 5,000 列或 8 MB 一批，兩張表輪流                                                                                                                                         | rollback、刪檔                                                 |
|    9 | 定版（§定版），再以「版本已定版」為條件把版本寫進任務                                                                                                                                                               | 同上；更新 0 列是程式錯誤                                      |
|   10 | commit；成功才 `retain()` 三批                                                                                                                                                                                      | 確定沒成立：刪檔。**不知道有沒有成立**：檔案留著，交給每日清理 |

- 第 7 步放在最前面：第二個相同的請求在寫 20 萬筆之前就知道自己輸了。PostgreSQL 等在唯一鍵上，SQLite 等另一個寫入者（最多 60 秒；讀的請求不用等）。
- 時間只讀一次；項目的識別碼是 UUID 第 4 版，看不出順序。
- 項目以 Core 寫入，JSON 用已經算好的文字，不經 ORM，也不在事件迴圈上再序列化一次。
- commit 之後行程才停：檔案已定稿、資料庫有參照，`retain()` 沒跑到也不影響。

### 重送

| 情況           | 做法                                                                                                                                                 |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 沒有帶資料集   | 比對摘要和今天**一字不差**：`dataset` 是空的時候不放進計算。部署前後的重送認得出來                                                                   |
| 帶資料集       | 內容是 `payload`、附件，加上每個來源檔與證明文件的順序、檔名、大小與 SHA-256；整份連同帳號與重送鍵改以 `DATASET_DIGEST_KEY` 計算，因為它含答案的摘要 |
| 重送成功的回應 | 同一個 `taskId` 與總筆數（從綁定的版本讀）。任務後來換過檔案時，總筆數是現在的                                                                       |

### 沒人用的檔案

`sweep_orphan_dataset_files` 每日一次，兩個命名空間依序：

1. `list_stale_batches` 列出最後修改超過 24 小時的整批，**含還沒定稿的**：服務在複製途中停掉時，答案會留在 `.staged`，既有的列舉看不到它。
2. 以擁有者（資料集）讀出全部批次的 `source_ref` 與證明文件的物件編號，取出整批的編號；不在裡面就 `delete_batch`。
3. 不需要候選表：參照只會在建立那一批的同一個請求裡產生，或由既有批次複製，所以超過 24 小時沒有參照就不會再有。
4. 每天從頭列舉，**不存位置**，要留的批次也會列到。實測 50,000 批列完 15 秒（1 顆 CPU、檔案系統快取是熱的），資料庫以每 500 批一次查；30 萬批估計 90 秒，在 270 秒內。一次匯入最多兩批，30 萬批是 15 萬個以上的版本，單機部署到不了。
5. 每次最多刪 1,000 批。log 只有看過、刪掉、失敗的批數，以及有沒有列完；沒列完就是該改成存位置的訊號。

說明附件有同樣的問題，本單只記下，不修。

## 用途、清單標題與對話串對到檔案

讀完檔案才核對；位置只有序號或固定的欄位名，不寫送來的名稱。

| 送來的                                                     | 結果                                                                                                                               |
| :--------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| 用途是輸入、背景或輸出的欄位，檔案裡沒有                   | `payload.fieldRoles.<序號>`、`not_a_column`；序號是送來那個物件裡的第幾個鍵，從 0 起                                               |
| 用途是「不使用」的欄位，檔案裡沒有                         | 不擋，本來就不存                                                                                                                   |
| 清單標題，檔案裡沒有                                       | `payload.listTitle`、`not_a_column`                                                                                                |
| 對話串的 `column`，檔案裡沒有                              | `payload.threadFields.column`、`not_a_column`                                                                                      |
| 對話串的 `text`、`speaker`、`turnId`、`replyTo`            | 是 `column` 那一欄**裡面**的子欄位，不是第一層欄位；沒有任何一則發言有它時，`payload.threadFields.<哪一個>`、`not_a_column`        |
| 上面的欄位（用途、清單標題、`column`）在某個檔案標成受保護 | 那個檔案的 `role_not_public`、`list_title_not_public`、`thread_field_not_public`                                                   |
| **零筆的檔案**                                             | 沒有欄位可以核對：不查「恰好涵蓋」「在每個檔案都可公開」「欄位相同」與切分值。清單有沒有重複、審查有沒有完成與矛盾照查（S19、S65） |

**既有的錯，在這裡一起修**：`check_columns` 把 `text`、`speaker`、`turnId`、`replyTo` 也當成第一層欄位查，而畫面送的是子欄位的名稱，所以帶對話串的建立現在會被擋下（`not_a_column`）。改成只查 `column`；設定分頁用同一個函式，跟著修。

## 舊表單

| 送來的                                                                  | 結果                                                                 |
| :---------------------------------------------------------------------- | :------------------------------------------------------------------- |
| 沒有 `payload.dataset`、沒有 `datasetFiles`、沒有 `reviewEvidence`      | 和今天完全相同；`task.dataset_version_id` 是空的，不能發布           |
| 三者齊全：檔案數等於 `dataset.files` 的個數、每份證明文件恰好被指到一次 | 匯入                                                                 |
| 其他任何組合                                                            | `400`，`incomplete_dataset` 或 `evidence_mismatch`；**不當成舊表單** |

判斷只看有沒有帶，不看內容。#1200 完成後把第一列改成 `400`。

## 定版

`DatasetSealingService.seal` 是唯一把草稿轉成已定版的地方；建立任務與 #1200 換檔都呼叫它。

| 順序 | 做什麼                                                                                                                                          |
| ---: | :---------------------------------------------------------------------------------------------------------------------------------------------- |
|    1 | 條件式 `UPDATE … WHERE id = :v AND state = 'draft'` 鎖住版本。0 列：已定版就回它既有的結果，不寫、不多一筆稽核；不存在是程式錯誤                |
|    2 | 核對每一批：分類清單的格式與完整互斥、審查五欄、來源摘要與三個內容摘要都在、來源順序是連續的正整數、項目列數與受保護紀錄列數都等於 `item_count` |
|    3 | 版本摘要 = HMAC（這個版本的 `digest_salt`、各批依順序的來源摘要、紀錄路徑、前處理版本、筆數、分類清單、內容摘要）                               |
|    4 | 寫摘要、時間、狀態，並寫一筆 `dataset_version.sealed`                                                                                           |

- 第 2 步數受保護紀錄只用主鍵，**不讀任何內容欄位**，也不重開來源檔（S34）。單元測試以 SQL 監聽鎖住：定版期間沒有任何敘述提到 `hidden_answer`、`protected_payload`、`declared_split`。
- 沒過就丟 `DatasetNotSealableError`（固定代碼），呼叫端 rollback，版本仍是草稿。建立任務時整件事一起消失。
- 只保證**同一個版本**重試得到同樣的摘要；內容相同的兩個版本，摘要不同。
- 稽核：種類 `event`、對象 `dataset_version`、帶任務；細節只有 `version_no`、`batch_count`、`item_count`。

### 資料庫的觸發器

照 `users`、`audit_events` 的做法，兩種資料庫各一套。下表每一格都已在 PostgreSQL 16 與 SQLite 3.46 上試過原型。

| 擋什麼                                       | PostgreSQL                                                                         | SQLite                                                                                 |
| :------------------------------------------- | :--------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 改或刪已定版的版本、批次、項目、受保護紀錄   | 每張表一個 `BEFORE INSERT OR UPDATE OR DELETE … FOR EACH ROW`                      | 每張表三個 `BEFORE` 觸發器                                                             |
| 新增批次、項目、**受保護紀錄**到已定版的版本 | 同上                                                                               | 同上                                                                                   |
| 把草稿的列**搬進**已定版的，或把已定版的搬出 | 新舊兩邊的版本都查                                                                 | 同左；識別碼不能改                                                                     |
| 和定版同時寫                                 | 觸發器以 `SELECT state … FOR SHARE` 鎖住版本列，等定版 commit 之後看到已定版而拒絕 | 整個檔案只有一個寫入者，不需要                                                         |
| `INSERT OR REPLACE`、`UPDATE OR REPLACE`     | 沒有這種寫法；`ON CONFLICT DO UPDATE` 會觸發                                       | 取代時**不會**觸發刪除，所以新增的觸發器另查同識別碼、同資料集同版本號的列是不是已定版 |
| `TRUNCATE`                                   | 四張表各一個 `BEFORE TRUNCATE … FOR EACH STATEMENT`，一律拒絕，含 `CASCADE` 帶到的 | 沒有這個指令                                                                           |
| 直接新增一個已定版的版本；把已定版改回草稿   | 拒絕                                                                               | 拒絕                                                                                   |

代價（20 萬筆、每筆兩列）：SQLite 2.1 秒變 2.9 秒，PostgreSQL 7.5 秒變 11.9 秒，仍遠低於上限。之後 SQLite 重建這四張表的 migration 要把觸發器補回來。

### 後繼版本與草稿

本期沒有入口會停在草稿；規則先做好，直接測。

**每一個改草稿的動作，第一句都是和定版相同的條件式 `UPDATE`**（`lock_draft`：`WHERE id = :v AND state = 'draft'`）：加檔案、改分類、丟棄、定版。0 列就停，不讀也不寫別的。所以和定版同時發生時一定排隊，後到的看到已定版而被拒絕，不會兩邊都成功。開後繼版本沒有草稿可鎖，改鎖 `dataset` 那一列。每一種組合都有 PostgreSQL 的並行測試（改分類對定版、丟棄對定版、加檔案對定版，兩種先後）。

| 動作               | 規則                                                                                                                                                                          |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 開後繼版本         | 同一個資料集、父版本已定版、版本號是目前最大加一；已有草稿就拒絕（DB 也擋）。父版本建立後不改、版本號一定大於父版本，所以不會循環                                             |
| 保留舊批次         | `INSERT … SELECT` 複製批次、項目與受保護紀錄，**值不經過 Python**；新的項目有新的識別碼，受保護紀錄以批次與行序對到新項目。來源檔指向同一個物件，不複製                       |
| 加上新檔案         | 和建立任務同一個 `prepare`、`store`；來源順序接在保留的後面                                                                                                                   |
| 改分類             | 只收「可公開 → 其他受保護」。從 `public_payload` 拿掉、寫進 `protected_payload`；重算可公開那一個摘要，搬走的欄位另記一個摘要，既有的受保護內容不讀                           |
| 其他方向、沒分類的 | 拒絕，固定代碼 `reupload_required`                                                                                                                                            |
| 丟棄草稿           | 已定版或有項目在 `task_run_item` 就拒絕（FK 也擋）。同一個交易依序刪受保護紀錄、項目、批次、版本；資料集沒有其他版本時一起刪。commit 之後才刪檔案，而且只刪沒有別的批次指向的 |

`protect_column` 以同一句 `UPDATE` 把新的鍵與值接在 `protected_payload` 既有文字的開頭（兩種資料庫都以文字處理），程式看不到既有的值。不用 JSON 函式：PostgreSQL 要先轉成 `jsonb`，遇到 `U+0000` 會失敗。

## 受保護的內容

### 一般查詢為什麼碰不到

| 防線 | 怎麼成立                                                                                                                                                                                                                                              | 怎麼測                                                                                                                                                                                                           |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 型別 | `DatasetItem` 沒有指向受保護紀錄的關聯；`dataset` service 給 `task` 的型別沒有任何內容欄位                                                                                                                                                            | 單元測試鎖住公開函式回傳型別的欄位名稱                                                                                                                                                                           |
| 匯入 | 兩條匯入契約（§共用）                                                                                                                                                                                                                                 | `import-linter`；另有一個故意違反的反例                                                                                                                                                                          |
| 查詢 | 批次的查詢明列欄位，不選受限來源參照、分類、審查、內容摘要、兩種摘要的隨機值，也不選 `missing_answer_count`、`missing_answer_rows`：這兩欄說得出哪幾筆是測試集。`version_facts` 只取「有沒有缺」的真假值；筆數與行序只有發布被擋時的 `answer_gaps` 讀 | SQL 監聽：以每種身分打 `openapi.json` 的**每一個**路徑，除了 `createTask`，沒有敘述提到 `dataset_item_private`、`missing_answer_rows`，`missing_answer_count` 只以「大於 0」的條件出現；唯一的例外是被擋下的發布 |
| 回應 | 明確的 allowlist                                                                                                                                                                                                                                      | 帶記號的假值與假欄名，掃每一個回應                                                                                                                                                                               |
| 儲存 | 來源檔與證明文件各有命名空間；說明附件的端點以固定的命名空間開檔，拿到別的編號是 `404`                                                                                                                                                                | 直接拿編號去要                                                                                                                                                                                                   |

### 兩個只在背景工作能用的讀取

`ScoringReader(db, reader, grants)`：

| 條件                          | 做法                                                                                                                   |
| :---------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 只在背景                      | `db` 必須是 `is_core_session(db, "worker")`；請求的 `AsyncSession`、代理與子類別一律 `PermissionError`                 |
| 分開授權                      | `SCORING_READ_GRANTS`：工作名稱對到 `answers`、`other_values` 兩個權利的集合。**現在是空的**；測試以參數帶進自己的一份 |
| `answers`                     | 切分與答案。只有 `other_values` 的工作呼叫就丟例外                                                                     |
| `other_values`、`source_refs` | 其他受保護的值、受限來源參照（規格把它算在「其他受保護的內容」）                                                       |
| 回傳的型別                    | 自己的 frozen 類別，`__repr__` 只寫識別碼；不是 Pydantic，也不能 JSON 序列化                                           |

### 其他會留下痕跡的地方

| 地方                  | 今天會怎樣                                                                                     | 做法                                                                                                                                                      |
| :-------------------- | :--------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL 自己的紀錄 | **會漏**（實測）：違反 CHECK 時寫 `Failing row contains (…, {"g":"…"})`；JSON 不合法時寫出內容 | `docker-compose.prod.yml` 的 `db` 加 `-c log_error_verbosity=terse -c log_parameter_max_length=0`；實測後兩種都只剩固定的句子。用外部資料庫的部署寫進文件 |
| 資料庫例外            | `asyncpg` 的例外文字帶同一段內容                                                               | 既有的 log 只寫例外型別；`hide_parameters` 已開。寫入前全部驗過，所以正常不會發生                                                                         |
| `repr` 與除錯輸出     | dataclass 預設印出全部欄位                                                                     | 表單、計畫與受保護的型別都關掉內容欄位的 `repr`                                                                                                           |
| 欄位驗證的錯誤        | 既有的 `declared_loc` 不帶送來的鍵                                                             | 分類是四個**清單**，位置只有序號；不用欄位名稱當鍵                                                                                                        |
| 稽核、log、背景工作   | —                                                                                              | 只有識別碼、筆數、耗時、固定代碼；背景工作的參數不帶內容                                                                                                  |
| 任務設定              | 設定裡有用途的欄位名稱、清單標題                                                               | 有資料集時全部要可公開，否則 `400`                                                                                                                        |

### 摘要的密鑰

| 問題                     | 做法                                                                                                                                                                                                                                                                                                    |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 放在哪裡                 | 正式層：環境變數 `DATASET_DIGEST_KEY`，至少 32 字元。Lite 層：沒設就在 `SQLITE_PATH` 旁產生 `dataset_digest_key`（`0600`），和 `auth_secret` 同一種做法                                                                                                                                                 |
| 沒有的話                 | 正式層啟動失敗，compose 也在展開時就失敗。只有 API 讀；worker、scheduler、migrate 不需要                                                                                                                                                                                                                |
| 換掉或遺失               | 資料、發布、計分都不受影響；舊版本的摘要再也核對不了，24 小時內的重送會變成衝突。沒有東西會自動發現，所以文件要寫清楚                                                                                                                                                                                   |
| 怎麼進備份               | Lite 層：同在 `label-suite-data` volume，照現有的備份就有。正式層：`pg_dump` **不含**它，也不含上傳的檔案；部署文件加一段：`.env` 的這個值與 `label-suite-uploads` 要一起備份                                                                                                                           |
| 讀得到的摘要怎麼防試答案 | 版本有 `digest_salt`、每一批有 `source_digest_salt`，都是 `secrets.token_bytes(32)`，寫入時產生，進 HMAC 的輸入，**任何回應、log 與稽核都沒有**。來源的隨機值放在批次而不是版本：否則負責人保留舊批次、加上一份猜的檔案，兩個來源摘要相同就是猜中。後繼版本複製批次時，摘要與隨機值一起複製，不重讀檔案 |
| 內容摘要                 | 不加隨機值：不回傳、一般查詢不選，只當版本摘要的輸入。看得到它的人已經看得到資料庫裡的答案                                                                                                                                                                                                              |
| 重送紀錄的比對摘要       | 輸入另加帳號與重送鍵，所以同樣的內容在別的帳號或別的鍵下是另一個值。不回傳；「相同」與「衝突」只有同一個帳號拿同一個鍵才問得到，而那個人就是送出內容的人                                                                                                                                                |
| 輸入怎麼分開             | 每一種摘要開頭各有固定的用途字串，不同用途的值不能互換                                                                                                                                                                                                                                                  |

`DATASET_DIGEST_KEY` 對既有的正式部署是**升級時必須先設**的新變數，寫進 `.env.example`、`CHANGELOG` 與 `local-development.mdx`。

## 接上發布

| 項目                 | 做法                                                                                                                                                                                                     |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BoundDatasetSource` | 不帶版本時讀 `task.dataset_version_id`，帶版本時用那一個；再問 `dataset` 的 `version_facts`。沒有綁定回 `None`。介面維持兩個方法、三個欄位                                                               |
| `block_reason`       | 草稿 `not_sealed`；任何一批的 `missing_answer_count` 大於 0 是 `incomplete_records`；`withdrawn` 沒有來源會產生                                                                                          |
| 缺答案怎麼算         | 切分是「測試」，而且**全部**的答案欄都缺值。有切分欄而沒有答案欄的檔案，測試的每一筆都算缺；沒有切分欄的檔案不算測試集                                                                                   |
| 發布被擋             | `TaskPublicationService` 在條件不成立而且原因是 `incomplete_records` 時，另呼叫 `answer_gap_problems`：專案負責人得到總數與前 50 筆的來源順序、行序；`grant.task_roles` 含標記員時只有總數               |
| 概覽                 | 不變：`datasetReady` 只說沒成立，不帶筆數                                                                                                                                                                |
| 總筆數               | `getTask`、`getTaskSettingsDetail` 與概覽都來自 `binding`；沒有資料集是 `null`，不拿宣告的充數                                                                                                           |
| 替身                 | 刪掉 `StandInDatasetSource`、`NoDatasetSource`、`is_stand_in_version`、`DATASET_SOURCE_STAND_IN_ENABLED`，以及 #1146 `system-design.md` 列的八個檔案裡的設定                                             |
| 測試與工具           | `backend/tests/factories/datasets.py` 與 `e2e/shared/task_db.py add-dataset` 經**真的** `prepare`、`write` 寫入假資料，不直接插列；`scripts/sample-tasks/seed.mjs` 在 #1200 之前改成直接送帶資料集的請求 |

## 關鍵情境

共同的前段：沒登入 401；不能新增任務 403；這兩個都先於讀 body。

### Scenario: 建立任務時就定版

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task
  participant T as TaskCreateService
  participant D as DatasetImportService
  participant F as UploadStorage
  participant DB
  Client->>Router: POST /tasks（payload.dataset、datasetFiles、reviewEvidence）
  Router->>T: create(principal, key, form)
  T->>DB: 找重送紀錄 → 沒有；ROLLBACK
  T->>D: prepare(files, plan)
  D->>D: 逐筆讀、檢查、分成四份、算摘要、寫 RowSpool
  D-->>T: PreparedImport（真實筆數）
  T->>T: 抽樣筆數小於真實筆數
  T->>F: 附件、來源檔、證明文件：begin、stage、publish
  T->>DB: BEGIN、任務五列
  T->>D: write(db, …)
  D->>DB: 資料集、草稿版本、批次、項目與受保護紀錄
  D->>DB: 定版（摘要、時間、狀態）、一筆稽核
  T->>DB: 綁定版本（條件：已定版）、COMMIT
  T->>F: retain
  T-->>Router: TaskCreateOutcome
  Router-->>Client: 201（taskId、datasetRecordCount）
```

### Scenario: 建立任務失敗時不留資料

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task
  participant T as TaskCreateService
  participant D as DatasetImportService
  participant F as UploadStorage
  participant DB
  Client->>Router: POST /tasks
  Router->>T: create
  alt 第 4、5 步：內容不對
    T-->>Client: 400 TASK_CREATE_INVALID（檔案序號、行序、代碼）
  else 第 6 到 9 步，或 COMMIT 確定失敗
    T->>DB: ROLLBACK
    T->>F: 三批都 rollback，失敗再試一次
    T-->>Client: 500 INTERNAL_ERROR
  else COMMIT 時斷線，不知道有沒有成立
    T->>DB: ROLLBACK
    Note over F: 檔案留著；沒有參照的由每日工作刪掉
    T-->>Client: 500（用同一個鍵再送就知道）
  end
```

故障注入：第 6 到 10 步的每一個寫入點，兩種資料庫都跑；每一次都看五張表、任務五張表與兩個命名空間都是空的。

### Scenario: 測試集沒答案就擋下發布

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant P as TaskPublicationService
  participant S as BoundDatasetSource
  participant DB
  Client->>Router: POST …/task-publications
  Router->>P: publish
  P->>S: binding(task)
  S->>DB: 版本狀態、筆數、有沒有缺答案（真假值，不碰受保護紀錄）
  S-->>P: block_reason = incomplete_records
  P->>S: answer_gap_problems(version, 兼任標記員？)
  alt 只有專案負責人的角色
    S->>DB: 前 50 筆的來源順序與行序
  else 也是標記員
    S-->>P: 只有總筆數
  end
  P->>DB: ROLLBACK
  P-->>Client: 400 TASK_PUBLICATION_INVALID
```

### Scenario: 並行定版不重複發布

```mermaid
sequenceDiagram
  participant A as 呼叫端 A
  participant B as 呼叫端 B
  participant S as DatasetSealingService
  participant DB
  A->>S: seal(version)
  S->>DB: UPDATE … WHERE state='draft' → 1 列（鎖住）
  B->>S: seal(version)
  S->>DB: 同一句 UPDATE，等待
  S->>DB: A：摘要、時間、狀態、稽核、COMMIT
  DB-->>S: B 得到 0 列
  S->>DB: B：讀到已定版
  S-->>B: 同一個摘要與時間（already_sealed）
```

### Scenario: 答案只有計分程序讀得到

```mermaid
sequenceDiagram
  participant W as 背景工作
  participant R as ScoringReader
  participant P as PrivateItemRepository
  participant DB
  W->>R: ScoringReader(worker session, 工作名稱)
  alt session 不是 worker 的，或工作沒有這個權利
    R-->>W: PermissionError（固定文字）
  else 有 answers 的權利
    W->>R: answers(item_ids)
    R->>P: 只選切分與答案兩欄
    P->>DB: SELECT
    R-->>W: ProtectedAnswer（repr 不含值）
    W->>R: other_values(item_ids)
    R-->>W: PermissionError（分開授權，S25）
  end
```

### Scenario: 來源資訊只有專案負責人讀得到

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission(dataset.ingestion.view)
  participant Router as get_task_dataset_lineage
  participant S as TaskDatasetLineageService
  participant DB
  Client->>Auth: GET …/task-dataset-lineage
  alt 沒有生效角色
    Auth-->>Client: 404
  else 審核員或標記員
    Auth-->>Client: 403
  else 專案負責人
    Auth->>Router: grant
    Router->>S: get(grant)
    S->>DB: 任務綁定的版本；版本與批次的公開欄位
    S-->>Client: 200（沒有資料集時 version 是 null）
  end
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                               | 異動 | 摘要                                                                      |
| :----------------------------------------------- | :--- | :------------------------------------------------------------------------ |
| §dataset（規劃中）                               | 新增 | 分層表、類別圖、「建立任務時就定版」一張 Sequence、讀檔、隔離與清理的規則 |
| §預定模組與資料表歸屬、§預期的跨模組呼叫         | 修改 | `dataset` 的現況；`task` → `dataset` 三處呼叫                             |
| §03-02 新增任務、§03-03 發布試標與正式標記       | 修改 | 帶資料集的建立；來源換成真實資料                                          |
| §`core/` 各模組、§設定、§log 安全規則、§每日排程 | 修改 | 新的密鑰、共用的密鑰檔、整批清理、WAL 與 busy timeout、一支每日工作       |
| §決策紀錄                                        | 新增 | 一列，標為規劃                                                            |
| §資料庫雙層                                      | 修改 | Lite 層用 WAL、等另一個寫入者最多 60 秒（`backend-modules.mdx`）          |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 寫在 `api-contract.md`。`data-field-inventory.mdx` 已凍結，不改；規格 03-02 §資料欄位 指名由本單補的四列落在字典。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                                | 異動       | 欄位／索引                                                                                                              | 波及的表                        | Alembic migration 可逆               | SQLite 與 PostgreSQL 的差異                                                                                                                            |
| :-------------------------------- | :--------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------------------ | :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataset`                         | 新表       | 拿掉規劃的 `name`                                                                                                       | `users`                         | 有任何資料集就停下並說明；沒有才刪表 | 無                                                                                                                                                     |
| `dataset_version`                 | 新表       | 摘要改名 `content_digest`，加 `digest_salt`；同一個資料集一個草稿的部分唯一；狀態、摘要、時間成對的 CHECK。撤回兩欄不建 | `task`、`task_run_cycle` 指向它 | 同上                                 | 部分唯一兩邊都支援                                                                                                                                     |
| `dataset_import_batch`            | 新表       | 個資審查五欄、大小、筆數、內容摘要、缺答案兩欄；`source_digest` 與 `source_digest_salt`                                 | `users`（審查的人）             | 同上                                 | JSON 欄位在 PostgreSQL 用 `json` 不用 `jsonb`：`jsonb` 收不下 `U+0000` 與單獨的代理字元，也會改數字的寫法                                              |
| `dataset_item`                    | 新表       | 唯一 `(dataset_import_batch_id, source_row_no)`，兼當依批次讀取的索引                                                   | `task_run_item` 指向它          | 同上                                 | 同上                                                                                                                                                   |
| `dataset_item_private`            | 新表       | 切分三值的 CHECK；FK 改 `RESTRICT`                                                                                      | 無                              | 同上                                 | 同上                                                                                                                                                   |
| `dataset` 以外的四張              | 觸發器     | 見 §資料庫的觸發器                                                                                                      | 無                              | 一起刪                               | 各寫一套，都以 `IntegrityError` 到程式                                                                                                                 |
| `task`                            | 第六批一欄 | `dataset_version_id` 可空、FK `RESTRICT`；唯一索引 `uq_task_dataset_version_id`                                         | `dataset_version`               | `DROP COLUMN`                        | 同一句 `ADD COLUMN … REFERENCES`，不重建 `task`                                                                                                        |
| `task_run_cycle`、`task_run_item` | 補 FK      | `dataset_version_id`、`dataset_item_id`，都是 `RESTRICT`                                                                | 指向這兩張的其他表，結構不變    | 可以                                 | PostgreSQL 用 `ADD CONSTRAINT`；SQLite 要重建這兩張表，**只在它們沒有列時**做得到。已用真的 migration 鏈試過升級與降級：外鍵檢查乾淨、部分唯一索引還在 |

一個 revision，接在 #1146 的後面。升級的順序：

| 順序 | 做什麼                                                                                                                                                                                   |
| ---: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|    1 | Lite 層：每一輪的 `dataset_version_id` 都要等於替身的算法（`uuid5(固定命名空間, 任務)`，值抄進 migration，不 import 程式）。**有一個不符就停下**，訊息說明有幾輪、要怎麼處理，什麼都不改 |
|    2 | Lite 層：刪掉那些輪的歷程、標記紀錄、背景工作、名額、項目、計算結果、執行、回合、快照與輪；任務回草稿、清掉 `current_run_cycle_id`。稽核紀錄不刪、也不補一筆                             |
|    3 | 正式層：有任何一輪就停下（替身在那裡開不起來，不該有）                                                                                                                                   |
|    4 | 建五張表與觸發器、加任務的欄位、補兩個 FK                                                                                                                                                |

降級：`dataset` 有列就停下，因為已定版的資料不能刪。替身的輪不會回來。升級前後都以有列、沒有列、有不認得的輪三種資料測，兩種資料庫都跑。

## 給使用者的介面說明

| 項目           | `stored_secret.resolve_stored_secret(settings, spec)`                                            | `UploadListing.list_stale_batches(…)`、`UploadStorage.delete_batch(scope, batch)`                          | `SQLITE_BUSY_TIMEOUT_SECONDS`（60 秒）、`Settings.dataset_digest_key`                                                                                                                                |
| :------------- | :----------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `ConfigError`：部署的人可以修正，服務起不來。沒有 callback                                       | `UploadValidationError`：參數不對，程式錯誤；`UploadStorageError`：儲存故障。都不會到使用者。沒有 callback | 等不到另一個寫入者的鎖是 `OperationalError`，伺服器忙碌：`is_write_conflict` 認得；密鑰不合法是 `ConfigError`                                                                                        |
| 同步或 async   | 啟動時同步讀一次                                                                                 | 同步阻塞；只在每日工作裡呼叫                                                                               | 等待在 `aiosqlite` 的執行緒，不占事件迴圈                                                                                                                                                            |
| 失敗後誰負責   | 部署的人改設定後重啟                                                                             | 呼叫端：跳過那一批，隔天再試。`delete_batch` 找不到算完成，可以重複呼叫                                    | 呼叫端照既有的寫法：可重試的寫入回 409，其他 500                                                                                                                                                     |
| 生命週期與邊界 | 只在行程啟動時用；值放在 `Settings`，不跨行程                                                    | 沒有狀態；結果只有擁有者、批次編號與最後修改時間，不帶路徑                                                 | WAL 與 `journal_size_limit`（64 MB）由連線建立的 hook `_configure_sqlite` 設定，API、worker 與 Alembic 的 engine 共用；那一刻檔案被別的連線占住時，這條連線照舊模式，下一條新的再試。密鑰只有 API 有 |
| 下一個呼叫者   | `resolve_auth_secret` 改成呼叫它，行為與訊息不變；`create_app` 再呼叫一次取 `DATASET_DIGEST_KEY` | 本單的 `sweep_orphan_dataset_files`；說明附件的清理之後可以用同一組                                        | 兩個 engine 都用同一個常數；測試照舊以參數給短的值                                                                                                                                                   |

`core/db.py` 新增 `bulk_write(session: AsyncSession) -> AsyncIterator[None]`（async context manager）：

- **做什麼**：定版後的表有觸發器，SQLite 對每一列寫一份復原日誌到暫存檔；進入後日誌留在記憶體（`temp_store = MEMORY`），快取從 2 MB 變 16 MB，列不經 ORM 寫入。PostgreSQL 什麼都不做。
- **例外**：資料庫拒絕設定時丟 `DBAPIError`（伺服器故障，不是使用者可修正的）；不開也不結束交易，沒有 callback。
- **邊界**：在交易的第一次寫入之前進入、commit 之前離開；離開時設定還原。只用在建立帶資料集的任務。**每一句只能寫一列**：整份資料集複製或更動的一句（#1200 的草稿複製）會要整份的記憶體，不得在裡面執行。
- **失敗後**：呼叫端照既有的寫法 rollback；設定在 `finally` 還原。

`list_stale_batches` 沿用既有列舉的規則：不跟隨連結、名稱要正規、每讀一個目錄項都計入預算。`AUDIT_ACTIONS` 多一筆 `dataset_version.sealed`，欄位都不是個資。

## 權限檢查點

| 動作           | 檢查                                                                                                                 |
| :------------- | :------------------------------------------------------------------------------------------------------------------- |
| 帶資料集建立   | `task.create`，先於讀 body；重送也重看。不看 `dataset.ingestion.create`，那一格是建立之後專案負責人換檔用的（#1200） |
| 讀來源與版本   | `dataset.ingestion.view`：PRD「05 資料匯入與版本」只有專案負責人；審核員與標記員在上限外，矩陣改不開                 |
| 發布被擋的位置 | 既有的 `TASK_LEADER_ONLY` 之後，再看是不是兼任標記員                                                                 |
| 讀受保護的內容 | 沒有任何權限鍵打得開；`GroundTruthBarrier` 不變                                                                      |

**Hard Rule 5**：`dataset` 模組不 import 輸出類型與任務設定；測試以一個虛構的輸出類型跑完整條匯入。欄位用途只有四個值，由 `task` 轉成「必須可公開」與「不得缺值」兩個集合再交過去。

**Hard Rule 6 的負向測試**（真的路由、兩種資料庫）。資料集帶記號：假答案、假切分、假個資、受保護的欄名、審查依據、證明文件的內容與檔名各一個字串。

| 誰                                           | 打什麼                                                                                                                                   | 預期                                                                                    |
| :------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| 專案負責人                                   | `openapi.json` 每一個 `GET`、每一個寫入（含會失敗的）                                                                                    | 找不到任何記號，也沒有來源檔的檔名與大小；只有摘要碼與行序看得到                        |
| 兼任標記員的專案負責人                       | 發布被擋                                                                                                                                 | 只有總筆數                                                                              |
| 審核員、標記員、沒有任務角色的人、系統管理員 | 同第一列，加上 `getTaskDatasetLineage`                                                                                                   | 找不到任何記號；403、403、404、404                                                      |
| 任何人                                       | 拿來源檔與證明文件的物件編號去要說明附件                                                                                                 | 404                                                                                     |
| —                                            | 整個過程的應用程式 log、稽核表、PostgreSQL 的 log、背景佇列的訊息                                                                        | 找不到任何記號                                                                          |
| —                                            | 每一種建立失敗之後：儲存根目錄、暫存目錄、五張表                                                                                         | 什麼都沒有                                                                              |
| 另一位平台成員；開了後繼版本的專案負責人     | S16、S63：知道全部公開內容，把三種可能的答案各填成一份檔案，**經平台建立任務**，再讀自己的摘要來比對；後者另在同一個版本裡放原檔與猜的檔 | 沒有任何一個版本摘要或來源摘要相同；連完全相同的檔案也不同；檔案的一般 SHA-256 也對不上 |

## 規格做不到或要改的

| #   | 規格                                              | 情況                                                                                                                           |
| :-- | :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------- |
| R1  | 05-03 §保存與刪除 第 3、5 條                      | 照做，不刪。後果是誤標成可公開的個資，換檔後仍留在資料庫與磁碟；等維護者決定第 13 題                                           |
| R2  | 05-03 §受保護紀錄 第 6 條對 §誰讀得到什麼         | 說出「第幾筆缺答案」就是說出它屬於測試集。照決定 1 做，規格要補這個例外（文件 PR）                                             |
| R3  | 05-03 §資料欄位「來源摘要碼：定版時要驗憑證」     | 定版不重讀來源檔，所以只能驗摘要在、格式對、和批次一起被版本摘要蓋住；驗不到「磁碟上的檔案後來被改掉」。那要另做核對，本單沒有 |
| R5  | 05-03 §誰讀得到什麼 第 6 條（兼任標記員只說總數） | 專案負責人可以先停用自己的標記員身分、看完位置再啟用。規格允許，本單不擋；發布與成員異動各有紀錄可查                           |
| R4  | 03-02 §資料欄位「由 #1199 補上總帳」              | 總帳已凍結，不補；規格那一句要改成只指向字典（文件 PR）                                                                        |

其他規則都做得到。

## 我自己決定的

| #   | 決定                                                                                                | 另一個選擇                                                                                                                                                                                                           | 狀態                          |
| :-- | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| T1  | Lite 層用 WAL，busy timeout 5 秒改 60 秒（全站）；WAL 開一次、存在檔案裡，開在哪裡由 `design.md` 定 | 不用 WAL、只加長等待：讀的請求仍被寫入擋住（2026-12-23 實測見上表）。當初不用 WAL 的理由是單檔備份會漏資料，現在備份步驟先停服務再打包整個 volume，不成立；2026-11-30 的決定本來就說出現 `database is locked` 時重看 | 已定，Q18（clarification.md） |
| T2  | 同名欄位在來源檔的每一層都拒絕，含紀錄以外的物件（例：`{"x":1,"x":2,"data":[…]}`）                  | 只擋第一層；巢狀裡的前一個值會無聲消失                                                                                                                                                                               | 已定，主 session 2026-12-22   |
| T3  | 有切分欄而沒有答案欄時，測試的每一筆都算缺答案，不能發布                                            | 沒有答案欄就不檢查；那會讓測試集默默沒有答案，違反 05-03 §受保護紀錄 第 5 條                                                                                                                                         | 已定，主 session 2026-12-22   |
| T4  | 有用途是輸入或背景的欄位，平台也擋缺值                                                              | 只靠畫面擋                                                                                                                                                                                                           | 已定，主 session 2026-12-22   |
| T5  | 定版後不可變用觸發器                                                                                | 只在應用層擋，匯入快 1 到 4 秒                                                                                                                                                                                       | 已定，主 session 2026-12-22   |
| T6  | 內容摘要分三個，不逐欄                                                                              | 逐欄各一個：改分類時更單純，最壞情況慢 3.4 倍                                                                                                                                                                        | 已定，主 session 2026-12-22   |
| T7  | 缺答案的行序存在批次，每批最多 50 個；回應最多 50 筆加總數                                          | 全部存、全部回；20 萬筆時錯誤回應會有好幾 MB                                                                                                                                                                         | 已定，主 session 2026-12-22   |
| T8  | 來源與版本的端點放在 `task`，只給現在綁定的版本，不給建立者的姓名                                   | 放在 `dataset`（兩個模組互相 import）；列出全部版本（和第 13 題的保證衝突）                                                                                                                                          | 已定，主 session 2026-12-22   |
| T9  | 發布被擋的位置寫在 `errors[].field` 的路徑裡，總數也是                                              | 替共用的錯誤外層加 `count` 欄位，影響每一個端點                                                                                                                                                                      | 已定，主 session 2026-12-22   |
| T10 | PostgreSQL 以 `log_error_verbosity=terse` 啟動                                                      | 不改；違反限制時答案會進資料庫的紀錄。代價是查問題時少了細節                                                                                                                                                         | 已定，主 session 2026-12-22   |
| T11 | 同時最多兩個匯入在讀檔                                                                              | 不限；十個人同時建立時每個都會接近 300 秒                                                                                                                                                                            | 已定，主 session 2026-12-22   |
| T12 | 巢狀深度上限 100                                                                                    | 不設，靠 Python 的遞迴上限；錯誤會不一致                                                                                                                                                                             | 已定，主 session 2026-12-22   |
| T13 | 降級遇到任何資料集就停下                                                                            | 刪掉全部；來源檔會留在磁碟上沒有人知道                                                                                                                                                                               | 已定，主 session 2026-12-22   |
| T14 | 密鑰遺失不自動偵測，只寫進文件                                                                      | 每個版本多存一個密鑰指紋，啟動時比對                                                                                                                                                                                 | 已定，主 session 2026-12-22   |
| T15 | 讀檔的案例檔放 `backend/tests/contracts/`，前端測試讀同一份                                         | 兩邊各寫一份、比對名稱（現在的做法），內容仍可能不同                                                                                                                                                                 | 已定，主 session 2026-12-22   |
| T16 | 建立帶資料集的任務時用 `bulk_write`：日誌留記憶體、快取 16 MB、列不經 ORM（SQLite）                 | 一般寫入：觸發器讓 SQLite 每列寫暫存檔，20 萬筆多 7 秒左右（19.6 至 22.9 秒對 12.8 至 15.6 秒）；不加方法限制會讓整份複製的一句吃光記憶體                                                                            | 已定                          |
