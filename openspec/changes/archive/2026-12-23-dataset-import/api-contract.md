# API Contract

一個新的唯讀端點，`createTask` 可以帶資料集，另外五個既有端點多欄位，四個設定寫入端點多一個 `422` 代碼。設計見 `system-design.md`。

**沒有 BREAKING**：舊表單送的內容與得到的結果都不變，見 §相容。部署的人升級正式環境前必須先設 `DATASET_DIGEST_KEY`。

## 共用契約

- **沿用現況**：envelope、cookie 身分、CSRF、`Cache-Control: private, no-store`。
- **語言**：照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。`data` 只有鍵、數字與時間，不隨語言改變；`message` 依語言，`errors[].message` 是固定英文。
- **錯誤的位置**：`errors[]` 的 `location` 都是 `body`。只有檔案序號、行序、清單序號與代碼，**不寫檔名、欄位名稱或任何值**。
- **兩種編號**：陣列的序號從 0 起（`datasetFiles.1` 是第二個檔案）；來源順序與行序從 1 起。
- **測試集答案隔離**：每個端點各寫一行。
- **含 `U+0000` 的文字**：PostgreSQL 的 `jsonb`、`text` 存不下它，SQLite 存得下，所以兩種資料庫都在寫入前拒絕，回 `422 VALIDATION_FAILED`、`errors[].code` 為 `invalid_characters`，位置只到宣告的欄位，不帶送來的值。**完整清單**（`createTask` 的 `payload` 與設定分頁的 JSON 相同，後者沒有 `payload.` 這一層）：

  | 文字                                 | 位置（`createTask`）                                                                 | 也適用於                                                            |
  | :----------------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
  | 任務名稱                             | `payload.name`                                                                       | `createTaskBasicInfoImpact`、`updateTaskBasicInfo`：`name`          |
  | 有用途的欄位名稱（輸入、背景、輸出） | `payload.fieldRoles.<i>`（`<i>` 是送來的物件裡第幾個鍵，0 起）                       | 同上：`fieldRoles.<i>`                                              |
  | 清單標題、對話串欄位                 | `payload.listTitle`、`payload.threadFields.<子欄位>`                                 | 同上：`threadFields.<子欄位>`；`updateTaskLabelConfig`：`listTitle` |
  | 資料列來源                           | `payload.rowSource.<i>`                                                              | 只有建立                                                            |
  | 整份設定（標籤、選項、輸出名稱等）   | `payload.config`（只到這一層，因為裡面的鍵可能是送件人自己的字；每一層的鍵與值都查） | `updateTaskLabelConfig`：`config`                                   |
  | 標記員、審核員說明文字               | `payload.annotatorGuidelineText`、`payload.reviewerGuidelineText`                    | `updateTaskGuideline`：同名欄位                                     |
  - 沒有用途（`unused`）的欄位不存進任務，名稱可以含這種字元，照常匯入；檔案本身與紀錄的內容不受影響。
  - 未配對的代理字元到不了這裡，JSON 剖析就拒絕：`422 json_invalid`。
  - 其他文字各有自己的規則，不屬這一條：審查依據（`400 invalid_characters`，見建立的下表）、修訂說明（`400`，`revisionNotes.<欄位>`）、設定檔檔名（`400`，`configFileName`）。分類 `categories` 的值不在平台清單裡，是既有的 `400`。

## 端點總覽

| Method | Path                                             | operationId                 | 模組（tag） | 角色                 | 異動                                                    |
| :----- | :----------------------------------------------- | :-------------------------- | :---------- | :------------------- | :------------------------------------------------------ |
| POST   | `/api/v1/tasks`                                  | `createTask`                | `task`      | 平台成員、系統管理員 | 可以帶資料集；回應多總筆數                              |
| GET    | `/api/v1/tasks/{taskId}/task-dataset-lineage`    | `getTaskDatasetLineage`     | `task`      | 專案負責人           | 新增                                                    |
| GET    | `/api/v1/task-creation-options`                  | `getTaskCreationOptions`    | `task`      | 平台成員、系統管理員 | `limits` 多六個上限                                     |
| GET    | `/api/v1/tasks/{taskId}`                         | `getTask`                   | `task`      | 專案負責人、審核員   | 多總筆數                                                |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`    | `getTaskSettingsDetail`     | `task`      | 專案負責人、審核員   | 多總筆數；五個儲存端點的回應相同                        |
| POST   | `/api/v1/tasks/{taskId}/task-publications`       | `createTaskPublication`     | `task`      | 專案負責人           | 測試集缺答案時多位置與總數                              |
| POST   | `/api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task`      | 專案負責人           | 多 `422 invalid_characters`                             |
| PUT    | `/api/v1/tasks/{taskId}/task-basic-info`         | `updateTaskBasicInfo`       | `task`      | 專案負責人           | 多 `422 invalid_characters`；回應多總筆數               |
| PUT    | `/api/v1/tasks/{taskId}/task-label-config`       | `updateTaskLabelConfig`     | `task`      | 專案負責人           | 多 `422 invalid_characters`；回應多總筆數               |
| PUT    | `/api/v1/tasks/{taskId}/task-guideline`          | `updateTaskGuideline`       | `task`      | 專案負責人           | 多 `422 invalid_characters`；收檔時擋大小；回應多總筆數 |

新的 operationId 依專案的產生規則（最後一段路徑）算出，沒有和既有的重複。`getTaskOverview` 的形狀不變，只是總筆數來自真的資料集。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                        | 異動 | 摘要                                                                         |
| :--------------------------- | :------------------------ | :--- | :--------------------------------------------------------------------------- |
| `error-codes.mdx`            | §帶資料集的建立（規劃中） | 新增 | 沒有新的錯誤碼；`TASK_CREATE_INVALID`、`TASK_PUBLICATION_INVALID` 的規則代碼 |
| `endpoint-authorization.mdx` | §規劃中的端點與異動       | 修改 | 新端點、`createTask`、發布與兩個讀取的異動                                   |
| 兩份                         | §決策紀錄                 | 新增 | 各一列，標為規劃                                                             |

## createTask

- **Method / Path**：`POST /api/v1/tasks`
- **模組（tag）**：`task`
- **角色**：平台成員、系統管理員（`task.create`，PRD「03 新增任務」`C`）。先於讀 body；重送也重看

任務、資料集、定版與綁定全部成立或全部不成立。在請求裡做完，接近上限時要一到兩分鐘（含上傳另計）。

### Request

`multipart/form-data`。標頭 `Idempotency-Key`、`X-Expected-Account-Id` 不變。

| 段                                            | 型別                     | 必填 | 驗證                                                                     |
| :-------------------------------------------- | :----------------------- | :--- | :----------------------------------------------------------------------- |
| `payload`                                     | JSON，至多 2 MB          | 是   | 既有欄位不變，多選填的 `dataset`                                         |
| `datasetFiles`（新）                          | 檔案，可重複，至多 10 段 | 否   | 只收 `.json`；每個至多 200 MB、合計至多 400 MB；**段的順序就是來源順序** |
| `reviewEvidence`（新）                        | 檔案，可重複，至多 10 段 | 否   | 格式、大小與檢查同說明附件；每一份恰好被一個 `evidenceIndex` 指到        |
| `annotatorAttachments`、`reviewerAttachments` | 檔案                     | 否   | 不變                                                                     |

三種組合只收兩種：`dataset`、`datasetFiles`、`reviewEvidence` 都沒有（舊表單），或 `dataset` 與 `datasetFiles` 都有。其餘是 `400 incomplete_dataset`。

`payload.dataset`（沒有就不送這個鍵，或送 `null`）：

| 欄位                            | 型別              | 必填 | 驗證                                                                                                                                                   |
| :------------------------------ | :---------------- | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `files`                         | object[]          | 是   | 個數與順序同 `datasetFiles`                                                                                                                            |
| `files[].classification.public` | string[]          | 是   | 「可公開」的欄位名                                                                                                                                     |
| `files[].classification.answer` | string[]          | 是   | 「受保護：標準答案」，可以多欄                                                                                                                         |
| `files[].classification.split`  | string[]          | 是   | 「受保護：資料切分」，至多一欄                                                                                                                         |
| `files[].classification.other`  | string[]          | 是   | 「受保護：個資或其他」                                                                                                                                 |
| `files[].review.outcome`        | string            | 是   | `no_sensitive_content`（沒有個資或敏感內容）、`sensitive_fields_protected`（相關欄位都已標成受保護）、`deidentified_before_upload`（上傳前已去識別化） |
| `files[].review.basis`          | string            | 是   | 去掉前後空白後 1 到 500 字（Unicode 碼位）；照送來的存                                                                                                 |
| `files[].review.evidenceIndex`  | integer，nullable | 是   | `reviewEvidence` 的序號；沒有附是 `null`                                                                                                               |

- 未宣告的鍵一律 `422`。用四個清單而不是「欄位對分類」的物件，因為物件的重複鍵會被 JSON 解析悄悄蓋掉。
- 四個清單合起來要**恰好**是那個檔案的全部第一層欄位，各出現一次。零筆的檔案沒有欄位可以核對，四個都可以是空的，審查仍要有。
- 用途是輸入、背景或輸出的欄位、清單標題與 `threadFields.column` 都要在檔案裡，而且在每一個**有紀錄的**檔案都要是 `public`。`threadFields` 的其他四個是 `column` 裡面的子欄位。
- 資料列來源沿用 `payload.rowSource`，所有檔案共用。
- 切分的值只收 `訓練`、`驗證`、`測試`、`train`、`validation`、`test`，逐字比對；缺值照收。
- 帶資料集時，`datasetRecordCount` 只要是整數，**不檢查、不採用**；`samplingValue` 要小於平台數出來的筆數，存下來的也是那個數。

```json
{
  "name": "客訴情緒分類",
  "rowSource": [],
  "datasetRecordCount": 1200,
  "samplingValue": 60,
  "fieldRoles": { "text": "input", "member_name": "unused", "split": "unused", "label": "unused" },
  "dataset": {
    "files": [
      {
        "classification": {
          "public": ["id", "text"],
          "answer": ["label"],
          "split": ["split"],
          "other": ["member_name"]
        },
        "review": {
          "outcome": "sensitive_fields_protected",
          "basis": "姓名欄已標成受保護，其餘欄位逐筆抽查過。",
          "evidenceIndex": 0
        }
      }
    ]
  }
}
```

（範例只列和資料集有關的欄位；其他必填欄位不變。）

### Response

新的建立是 `201`，帶 `Location`；24 小時內同一個鍵、同樣內容的重送是 `200`。

| 欄位                       | 型別    | nullable | 說明                                                                                     |
| :------------------------- | :------ | :------- | :--------------------------------------------------------------------------------------- |
| `taskId`                   | string  | 否       | 不變                                                                                     |
| `datasetRecordCount`（新） | integer | 是       | 平台數出來的總筆數；沒有帶資料集是 `null`。和送出的宣告不同時，由畫面告訴建立者（#1200） |

```json
{ "taskId": "3f0c8a52-6f0e-4f0a-9a44-0a7c2f3b1d10", "datasetRecordCount": 1198 }
```

### 欄位遮蔽

| 欄位 | 誰看不到                   | 遮蔽後的值 |
| :--- | :------------------------- | :--------- |
| 無   | 只有建立者拿得到成功的回應 | —          |

測試集答案隔離：請求帶標準答案與個資，**只進不出**。回應只有編號與總筆數；不說有幾欄受保護、有幾筆測試集、有幾筆缺答案。`404` 與 `409` 不帶原本那個任務。

### 錯誤

HTTP 與錯誤碼都是既有的：

| HTTP     | `code`                          | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :------- | :------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400      | `TASK_CREATE_INVALID`           | 下表；什麼都沒留下                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 401、403 | 不變                            | 未登入；沒有新增任務的權限、CSRF、換了帳號                                                                                                                                                                                                                                                                                                                                                                                               |
| 409      | `TASK_CREATE_CONFLICT`          | 同一個鍵換了內容：任何一個檔案、順序、檔名、分類、審查或證明文件不同都算                                                                                                                                                                                                                                                                                                                                                                 |
| 413      | `TASK_CREATE_REQUEST_TOO_LARGE` | 各段內容合計超過 1,002 MB；經過 nginx 時超過 1,010 MB 由它回 413，沒有外層                                                                                                                                                                                                                                                                                                                                                               |
| 422      | `VALIDATION_FAILED`             | 段的名稱、數量、檔名或 `payload` 的形狀不對；檔名含 `\ / : < > " \| ? *` 或控制字元；任何要存進資料庫的文字含 `U+0000`（名稱、標籤、對話串欄位、`rowSource`、說明文字、設定用到的欄位名稱），代碼 `invalid_characters`，位置在那段文字上，建立與設定分頁（含儲存說明）相同；整份設定裡只到 `payload.config`，因為它的鍵可能是送件人自己的字。未配對的代理字元到不了這裡，是 `422 json_invalid`。設定沒用到的欄位可以有這種名稱，照樣匯入 |
| 500      | `INTERNAL_ERROR`                | 存放或寫入失敗。結果不明時**用同一個鍵再送**；確定沒成立的也可以用同一個鍵                                                                                                                                                                                                                                                                                                                                                               |

`errors[]`，依序：整體 → 分類與審查 → 每個檔案 → 紀錄。不必讀檔就看得出來的問題（`payload`、附件、分類重複或衝突、審查）先回，那時不讀檔；分類有沒有恰好涵蓋檔案的欄位，讀完才知道。單檔 200 MB 與來源檔合計 400 MB（附件同理）**在收檔時**就檢查：讀到第一個超過的檔案或合計超過的那一刻就停，回 `400`、`too_large` 或 `total_too_large`，不會把超過的內容暫存下來；`413` 只在宣告的 `Content-Length` 或讀到的串流太大，或合計多出的那一個位元組最後才到時回。儲存說明（`updateTaskGuideline`）相同。每檔每種代碼至多 20 筆，總共至多 200 項。`<n>` 是檔案序號（0 起），`<r>` 是行序（1 起），`<i>` 是清單序號（0 起）。

| `field`                                                                              | `code`                                                                | 意思                                                                                                                                                                                                                                              |
| :----------------------------------------------------------------------------------- | :-------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `payload.dataset`                                                                    | `incomplete_dataset`                                                  | 分類、檔案只給了一部分，或個數不同                                                                                                                                                                                                                |
| `datasetFiles`                                                                       | `total_too_large`                                                     | 合計超過 400 MB                                                                                                                                                                                                                                   |
| `datasetFiles`                                                                       | `too_many_records`、`too_few_records`                                 | 總筆數超過 200,000，或少於 2；只數物件                                                                                                                                                                                                            |
| `payload.samplingValue`                                                              | `out_of_range`                                                        | 不小於真實的總筆數                                                                                                                                                                                                                                |
| `payload.fieldRoles.<i>`                                                             | `not_a_column`                                                        | 有用途的欄位不在檔案裡；`<i>` 是送來的物件裡第幾個鍵（0 起）                                                                                                                                                                                      |
| `payload.listTitle`、`payload.threadFields.<column、text、speaker、turnId、replyTo>` | `not_a_column`                                                        | 不在檔案裡；後四個是任何一則發言都沒有這個子欄位                                                                                                                                                                                                  |
| `datasetFiles.<n>`                                                                   | `unsupported_format`、`too_large`                                     | 不是 `.json`；超過 200 MB                                                                                                                                                                                                                         |
| `datasetFiles.<n>`                                                                   | `not_utf8`、`invalid_json`                                            | 編碼不對；整份不是 JSON，也不是一行一筆                                                                                                                                                                                                           |
| `datasetFiles.<n>`                                                                   | `record_source_missing`                                               | 這個檔案在 `rowSource` 的位置沒有陣列                                                                                                                                                                                                             |
| `datasetFiles.<n>`                                                                   | `columns_differ`                                                      | 欄位集合和第一個有紀錄的檔案不同                                                                                                                                                                                                                  |
| `datasetFiles.<n>`                                                                   | `too_many_columns`、`column_name_too_long`、`duplicate_field`         | 超過 1,000 欄；名稱超過 1,000 字；紀錄**以外**的物件（含 `rowSource` 經過的鍵，也含和紀錄並排的）有同名的欄位。那些物件的鍵名個數與合計大小沒有上限；只有單一個鍵名就超過 1 MB（一筆紀錄的上限）時，回 `column_name_too_long`。這幾項都沒有第幾筆 |
| `datasetFiles.<n>.records.<r>`                                                       | `invalid_json`                                                        | 這一筆不是 JSON，後面沒有再讀                                                                                                                                                                                                                     |
| `datasetFiles.<n>.records.<r>`                                                       | `duplicate_field`                                                     | 紀錄裡有同名的欄位，巢狀的也算                                                                                                                                                                                                                    |
| `datasetFiles.<n>.records.<r>`                                                       | `record_too_large`、`too_deep`、`unsupported_number`                  | 超過 1 MB；超過 100 層；數字存不下                                                                                                                                                                                                                |
| `datasetFiles.<n>.records.<r>`                                                       | `unknown_split`                                                       | 切分不是六個寫法之一                                                                                                                                                                                                                              |
| `datasetFiles.<n>.records.<r>`                                                       | `missing_value`                                                       | 用途是輸入或背景的某一欄缺值                                                                                                                                                                                                                      |
| `payload.dataset.files.<n>.classification`                                           | `unclassified_column`                                                 | 檔案裡有欄位沒有分類；不說哪一欄，一個檔案一項                                                                                                                                                                                                    |
| `payload.dataset.files.<n>.classification.<類別>.<i>`                                | `not_a_column`、`duplicate`                                           | 檔案裡沒有這一欄；出現兩次或分成兩類                                                                                                                                                                                                              |
| `payload.dataset.files.<n>.classification.<類別>.<i>`                                | `role_not_public`、`list_title_not_public`、`thread_field_not_public` | 有用途、是清單標題或對話串欄位，卻標成受保護                                                                                                                                                                                                      |
| `payload.dataset.files.<n>.classification.split`                                     | `several_split_columns`                                               | 超過一欄                                                                                                                                                                                                                                          |
| `payload.dataset.files.<n>.review.basis`                                             | `blank`、`too_long`、`invalid_characters`                             | 沒填、超過 500 字、含 NUL                                                                                                                                                                                                                         |
| `payload.dataset.files.<n>.review.outcome`                                           | `review_contradicts_classification`                                   | 說已標成受保護，但沒有任何一欄受保護                                                                                                                                                                                                              |
| `payload.dataset.files.<n>.review.evidenceIndex`、`reviewEvidence.<i>`               | `evidence_mismatch`                                                   | 指到不存在的檔案，或有檔案沒被指到、被指到兩次                                                                                                                                                                                                    |
| `reviewEvidence.<i>`                                                                 | `unsupported_format`、`too_large`                                     | 同說明附件                                                                                                                                                                                                                                        |

其他既有的代碼（名稱、設定、附件）不變。

## getTaskDatasetLineage

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-dataset-lineage`
- **模組（tag）**：`task`
- **角色**：專案負責人（`dataset.ingestion.view`，PRD「05 資料匯入與版本」`R/C`），任何任務狀態

本期沒有畫面用它。只回任務**現在綁定**的那一個版本，不列舊版本。

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證             |
| :--- | :------- | :------------- | :--- | :--------------- |
| path | `taskId` | string（UUID） | 是   | 格式不對回 `404` |

### Response

| 欄位                                     | 型別                     | nullable | 說明                                                                              |
| :--------------------------------------- | :----------------------- | :------- | :-------------------------------------------------------------------------------- |
| `version`                                | object                   | 是       | 沒有資料集是 `null`                                                               |
| `version.datasetId`、`version.versionId` | string（UUID）           | 否       | —                                                                                 |
| `version.versionNo`                      | integer                  | 否       | 從 1 起                                                                           |
| `version.parentVersionNo`                | integer                  | 是       | 第一版是 `null`                                                                   |
| `version.state`                          | `"sealed"`               | 否       | 任務只能綁已定版的                                                                |
| `version.digest`                         | string                   | 否       | 64 個十六進位字元。以平台密鑰與隨機值計算；內容相同的兩個版本也不同，不能拿來比對 |
| `version.createdAt`、`version.sealedAt`  | string（date-time，UTC） | 否       | —                                                                                 |
| `version.itemCount`                      | integer                  | 否       | 總筆數                                                                            |
| `version.sources`                        | object[]                 | 否       | 依來源順序，至多 10 個，不分頁                                                    |
| `sources[].ordinal`                      | integer                  | 否       | 來源順序，從 1 起                                                                 |
| `sources[].digest`                       | string                   | 否       | 以平台密鑰與隨機值計算，**不是檔案的 SHA-256**；同一個檔案送兩次也不同            |
| `sources[].recordPath`                   | string                   | 否       | `$` 或 RFC 6901，例 `/data/items`                                                 |
| `sources[].preprocessingVersion`         | string                   | 否       | 平台讀檔規則的版本                                                                |
| `sources[].itemCount`                    | integer                  | 否       | 收下幾筆；可以是 0                                                                |

```json
{
  "version": {
    "datasetId": "8f1f0f58-9f0f-4e53-8a7a-3d7a3a0f6f11",
    "versionId": "b0b6a1c4-2f0d-4c39-9d64-6d1c0f3a7e25",
    "versionNo": 1,
    "parentVersionNo": null,
    "state": "sealed",
    "digest": "5b0f3c1d9a7e4f6281c3d5e7f9a1b3c5d7e9f1a3b5c7d9e1f3a5b7c9d1e3f5a7",
    "createdAt": "2026-12-22T03:20:00.010Z",
    "sealedAt": "2026-12-22T03:20:00.010Z",
    "itemCount": 1198,
    "sources": [
      {
        "ordinal": 1,
        "digest": "0c2e4a6880a2c4e60c2e4a6880a2c4e60c2e4a6880a2c4e60c2e4a6880a2c4e6",
        "recordPath": "$",
        "preprocessingVersion": "dataset-reader/1",
        "itemCount": 1198
      }
    ]
  }
}
```

### 欄位遮蔽

| 沒有給的                                                               | 誰看不到 | 怎麼表示                                                                    |
| :--------------------------------------------------------------------- | :------- | :-------------------------------------------------------------------------- |
| 受限來源參照                                                           | 所有人   | 沒有這個欄位                                                                |
| 分類清單、受保護欄位的名稱與欄數、審查結果、審查依據、證明文件有沒有附 | 所有人   | 沒有這個欄位                                                                |
| 兩種摘要的隨機值                                                       | 所有人   | 沒有這個欄位                                                                |
| 舊版本的來源與摘要                                                     | 所有人   | 只有 `parentVersionNo`                                                      |
| 來源檔的檔名（來源名稱）與大小                                         | 所有人   | 沒有這兩個欄位；只有專案負責人編輯草稿任務的基本資料時讀得到，由 #1200 提供 |

測試集答案隔離：標記員與審核員拿不到 `200`。兼任標記員的專案負責人看到的也只有檔案層級的資訊，沒有測試集或缺答案的筆數。

### 錯誤

| HTTP | 觸發條件                                                                              |
| :--- | :------------------------------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`：未登入或登入失效                                                     |
| 403  | `PERMISSION_DENIED`：在這個任務有角色，但不是專案負責人，或那一格被關掉               |
| 404  | `NOT_FOUND`：任務不存在、已封存、`taskId` 不是 UUID，或在這個任務沒有生效角色；不區分 |

## getTaskCreationOptions

- **Method / Path**：`GET /api/v1/task-creation-options`
- **模組（tag）**：`task`
- **角色**：不變（`task.create`）

Request、錯誤不變。`limits` 多六個 integer，都不是空值：

| 欄位                    |          值 | 說明           |
| :---------------------- | ----------: | :------------- |
| `datasetFilesMaxCount`  |          10 | 檔案數         |
| `datasetTotalMaxBytes`  | 419,430,400 | 合計           |
| `datasetMaxRecords`     |     200,000 | 總筆數         |
| `datasetRecordMaxBytes` |   1,048,576 | 單筆           |
| `datasetMaxColumns`     |       1,000 | 每檔的欄位數   |
| `reviewBasisMaxLength`  |         500 | 審查依據的字數 |

欄位遮蔽：無。測試集答案隔離：無風險，只有平台設定。

## getTask

- **Method / Path**：`GET /api/v1/tasks/{taskId}`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人、審核員）

Request、錯誤不變。

| 欄位                   | 型別    | nullable | 說明                                                            |
| :--------------------- | :------ | :------- | :-------------------------------------------------------------- |
| `totalItemCount`（新） | integer | 是       | 綁定版本的總筆數；沒有資料集是 `null`，**不拿建立時宣告的充數** |

欄位遮蔽：無。測試集答案隔離：無風險，只多一個總數。

## getTaskSettingsDetail

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-detail`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人、審核員）

Request、錯誤不變。最外層多 `totalItemCount`，意思同上。五個儲存端點的回應是同一個 schema，跟著多。

欄位遮蔽：無。測試集答案隔離：無風險；`fieldRoles`、`listTitle`、`threadFields` 在有資料集時一定只有可公開的欄位。

## createTaskPublication

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-publications`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人）

Request 與成功的回應不變。資料集不能發布時，`400 TASK_PUBLICATION_INVALID` 仍有一項 `field` 是 `""`、`code` 是 `dataset_not_ready`；原因是**測試集有紀錄缺答案**時，後面多：

| `field`                                   | `code`                 | 誰拿得到                             | 說明                                            |
| :---------------------------------------- | :--------------------- | :----------------------------------- | :---------------------------------------------- |
| `dataset.missingAnswerTotal.<筆數>`       | `missing_answer_total` | 按下發布的專案負責人                 | 恰好一項；最後一段就是總筆數                    |
| `dataset.files.<來源順序>.records.<行序>` | `missing_answer`       | 同上，而且他在這個任務**不是標記員** | 依來源順序、行序，至多 50 項；兩個編號都從 1 起 |

- 檢查的是整個版本，不只抽到的，所以看不出抽到了誰。
- 其他原因（還沒定版）只有 `dataset_not_ready`。
- 位置不寫進 log、稽核，也不在 `getTaskOverview`；要再看就再按一次發布。

欄位遮蔽：兼任標記員時沒有 `missing_answer`。測試集答案隔離：**這是規格的例外**，說出位置等於說出那幾筆屬於測試集；不寫欄位、值與檔名。

## 設定分頁的四個寫入端點

`createTaskBasicInfoImpact`、`updateTaskBasicInfo`、`updateTaskLabelConfig`、`updateTaskGuideline`（都在 `task` 模組，角色與其他錯誤不變）。這次只多兩件事，Request 與其他錯誤不變：

- **`422 VALIDATION_FAILED`、`invalid_characters`**：位置見 §共用契約的清單，body 的欄位名不帶 `payload.`（`updateTaskGuideline` 是 multipart，位置是 `payload.annotatorGuidelineText`、`payload.reviewerGuidelineText`）。檢查在規則檢查之前，所以什麼都沒寫入。
- **回應多 `totalItemCount`**：`updateTaskBasicInfo`、`updateTaskLabelConfig`、`updateTaskGuideline` 與 `getTaskSettingsDetail` 同一個 schema（`TaskSettingsDetailData`），見該節。
- `updateTaskGuideline`：單一附件超過上限或附件合計超過上限時，讀到那一刻就停，回 `400 TASK_SETTINGS_INVALID`（`too_large`，位置 `annotatorAttachments.<i>`、`reviewerAttachments.<i>`）；`413` 只在整份 `Content-Length` 或串流超過上限時回。

欄位遮蔽：無（回應與 `getTaskSettingsDetail` 相同）。測試集答案隔離：無風險，請求只有任務的設定與說明文字，回應沒有資料集內容。

## 相容

| 誰送的、什麼時候                                   | 結果                                                         |
| :------------------------------------------------- | :----------------------------------------------------------- |
| 部署後，還是舊的前端                               | 照常建立；多出的回應欄位不影響。任務沒有資料集，**不能發布** |
| 部署前送過、部署後用同一個鍵再送                   | 認得出來，回原本的任務                                       |
| 舊的前端讀 `getTask`、設定、建立選項               | 多欄位，不影響                                               |
| 已經存在的草稿                                     | 不變；總筆數是 `null`                                        |
| 開發環境裡用替身發布過的任務                       | 升級時回到草稿、回合清掉；不能再發布，要重新建立             |
| 打開過 `DATASET_SOURCE_STAND_IN_ENABLED` 的 `.env` | 那一行失去作用，不會讓服務起不來                             |
| 正式環境沒有設 `DATASET_DIGEST_KEY`                | 起不來，訊息指名這個變數                                     |

## #1200 要知道的

| #   | 事情                                                                                                                                                                                                                 |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 回應的 `datasetRecordCount` 和畫面上的不同時，告訴建立者                                                                                                                                                             |
| 2   | 三種畫面檢查不出來、只有平台會擋的錯誤要有文字：`duplicate_field`、`unsupported_number`、`too_deep`。檔名含 `: < > " \| ? *` 是 `422`，畫面要先擋                                                                    |
| 3   | 畫面的列號（`#n`）是「第幾筆物件」，平台的行序是「原位置」；檔案裡有不是物件的紀錄時兩者不同。顯示平台的錯誤時照平台的                                                                                               |
| 4   | 錯誤沒有檔名與欄位名稱，由畫面用序號對回自己的清單                                                                                                                                                                   |
| 5   | 六個上限從 `limits` 讀，不寫死                                                                                                                                                                                       |
| 6   | `CREATE_TASK_TIMEOUT_MS`（300 秒）含上傳；400 MB 在 10 Mbps 要五分半鐘，會先逾時。改成至少 15 分鐘。nginx 的 300 秒是「兩次讀取之間」與「等回應」，不必改                                                            |
| 7   | 送出後沒有進度；逾時或斷線時用**同一個** `Idempotency-Key` 再送                                                                                                                                                      |
| 8   | 有切分欄而沒有標準答案欄時可以建立，但測試的每一筆都缺答案、不能發布。欄位分類那一步的提示要說出這個後果                                                                                                             |
| 9   | 概覽的 `datasetReady` 沒成立時的文字，以及發布被擋時的位置，由 #1200 顯示                                                                                                                                            |
| 10  | 換檔的端點由 #1200 新增：掛 `dataset.ingestion.create` 加 `TASK_DRAFT_ONLY`，用 `DatasetDraftService.open_successor` 接 `seal`；`payload.dataset` 的形狀可以沿用。nginx 要替那個路徑另加一段，並重新確認回合都已清掉 |
| 11  | 舊表單的入口關掉（沒有 `dataset` 就 `400`），範例任務與測試不受影響，因為它們已經送資料集                                                                                                                            |
| 12  | 來源檔的檔名與大小只給正在編輯草稿任務基本資料的專案負責人（05-03-S68）；讀取的出口由 #1200 新增，讀 `source_name` 與 `source_byte_size`                                                                             |
