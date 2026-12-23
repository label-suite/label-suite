# API Contract

四個新端點：換資料集、它的影響確認，以及編輯「基本資料」與「標記設定」時各一個讀取。另外五個既有端點有改變。設計見 `system-design.md`，下文「決定 n」是 #1200 的決定留言。

## 共用契約

- **沿用現況**：envelope、cookie 身分、CSRF 標頭、`Cache-Control: private, no-store`、未宣告的鍵一律 `422`。
- **語言**：照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。`data` 沒有隨語言改變的字；`message` 依語言，`errors[].message` 是固定英文。
- **錯誤的位置**：`400` 的 `location` 都是 `body`；沒帶 `X-Expected-Revision` 的 `422` 是 `header`。只有序號、行序、固定的字與代碼，**不寫檔名、欄位名稱或任何值**。
- **兩種編號**：陣列的序號從 0 起（`datasetFiles.1` 是這次送的第二個檔案）；已匯入檔案的**來源順序**與紀錄的**行序**從 1 起，和發布被擋時相同。
- **`revision`**：整個任務一個，任何區塊存過都會變。
- **看不到的一律同一個答案**：任務不存在、已封存、`taskId` 不是 UUID、沒有生效角色，都是同一個 `404`。

- **含 `U+0000` 的文字**：照 #1199 的共用規則，回 `422 VALIDATION_FAILED`、`errors[].code` 是 `invalid_characters`，位置只到宣告的欄位。新端點的 `name`、有用途的欄位名稱、`listTitle`、`threadFields`、`rowSource` 都算，`updateTaskDataset` 的位置有 `payload.` 開頭；`updateTaskBasicInfo` 多了 `listTitle`。

## 端點總覽

| Method | Path                                             | operationId                 | 模組（tag） | 角色                 | 異動                                           |
| :----- | :----------------------------------------------- | :-------------------------- | :---------- | :------------------- | :--------------------------------------------- |
| PUT    | `/api/v1/tasks/{taskId}/task-dataset`            | `updateTaskDataset`         | `task`      | 專案負責人           | 新增                                           |
| POST   | `/api/v1/tasks/{taskId}/task-dataset-impacts`    | `createTaskDatasetImpact`   | `task`      | 專案負責人           | 新增                                           |
| GET    | `/api/v1/tasks/{taskId}/task-dataset`            | `getTaskDataset`            | `task`      | 專案負責人           | 新增                                           |
| GET    | `/api/v1/tasks/{taskId}/task-label-preview`      | `getTaskLabelPreview`       | `task`      | 專案負責人           | 新增                                           |
| PUT    | `/api/v1/tasks/{taskId}/task-basic-info`         | `updateTaskBasicInfo`       | `task`      | 專案負責人           | **BREAKING**：多必填的 `listTitle`；要有資料集 |
| POST   | `/api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task`      | 專案負責人           | **BREAKING**：同上                             |
| POST   | `/api/v1/tasks`                                  | `createTask`                | `task`      | 平台成員、系統管理員 | **BREAKING**：一定要帶資料集                   |
| GET    | `/api/v1/tasks/{taskId}`                         | `getTask`                   | `task`      | 專案負責人、審核員   | `viewer` 多兩個布林                            |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`    | `getTaskSettingsDetail`     | `task`      | 專案負責人、審核員   | 多 `fieldOrder`；五個儲存端點的回應相同        |

四個新的 operationId 由最後一段路徑算出，沒有和既有的重複。`createTaskPublication` 不變，見 §發布被擋時的位置。

### 誰、在什麼狀態、得到什麼

四個新端點相同；由上往下判定，先成立的那一列就是答案。「讀取」是 `getTaskDataset` 與 `getTaskLabelPreview` 兩個，「另兩個」是換檔與影響確認。任務不存在或已封存時，每一個人都是 `404 NOT_FOUND`。

| 誰                                                       | 草稿                     | 試標中、等待 IAA 確認、正式標記中、已完成 |
| :------------------------------------------------------- | :----------------------- | :---------------------------------------- |
| 沒登入，或登入失效                                       | `401 AUTH_REQUIRED`      | `401 AUTH_REQUIRED`                       |
| 沒有生效的任務角色（含系統管理員、被停用或邀請中的成員） | `404 NOT_FOUND`          | `404 NOT_FOUND`                           |
| 只是標記員、只是審核員，或兩者都是                       | `403 PERMISSION_DENIED`  | `403 PERMISSION_DENIED`                   |
| 專案負責人，「05 資料匯入與版本」的 `R` 被關掉           | `403 PERMISSION_DENIED`  | `403 PERMISSION_DENIED`                   |
| 專案負責人，只有 `C` 被關掉                              | 讀取 `200`；另兩個 `403` | 讀取 `409`；另兩個 `403`                  |
| 專案負責人，「03 任務詳情」的 `E` 被關掉                 | `403 PERMISSION_DENIED`  | `403 PERMISSION_DENIED`                   |
| 專案負責人                                               | `200`                    | `409 TASK_NOT_DRAFT`                      |
| 專案負責人，也是標記員或審核員                           | 和上一列**完全相同**     | 和上一列完全相同                          |

這些都在讀 body 之前判定。

### 錯誤碼與訊息

沒有新的錯誤碼。設定類端點會回的：

| HTTP | `code`                            | 英文 `message`                                                                    | 中文 `message`                                       |
| :--- | :-------------------------------- | :-------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`           | `The settings didn't pass the checks.`                                            | `設定內容沒有通過檢查。`                             |
| 409  | `TASK_SETTINGS_CONFLICT`          | `This section was updated while you were editing, so your changes weren't saved.` | `這個區塊在你編輯時已經被更新，這次的變更沒有儲存。` |
| 409  | `TASK_NOT_DRAFT`                  | `This task is no longer a draft, so this can't be done.`                          | `任務已不是草稿，無法進行這項操作。`                 |
| 409  | `TASK_SETTINGS_RESET_UNCONFIRMED` | `This save resets other settings, so it needs your confirmation first.`           | `這次儲存會重設其他設定，確認之後才能儲存。`         |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` | `The settings sent are larger than allowed.`                                      | `送出的設定超過大小上限。`                           |

`errors[].code` 新增五個，只用在 `TASK_SETTINGS_INVALID`：

| `code`              | 固定的 `message`                                                  | 意思                                                 |
| :------------------ | :---------------------------------------------------------------- | :--------------------------------------------------- |
| `dataset_required`  | `The task needs at least one source file`                         | 存完之後會一個檔案都沒有                             |
| `dataset_unchanged` | `The source files are the same as before`                         | 保留全部、也沒有新檔案；應該用 `updateTaskBasicInfo` |
| `unknown_source`    | `Is not a source file of the current dataset, or is out of order` | `keptSources` 有不存在、重複或沒有遞增的順序         |
| `row_source_fixed`  | `Cannot change while an imported file is kept`                    | 有保留的檔案，卻換了資料列來源                       |
| `too_many_files`    | `The dataset has too many source files`                           | 保留的加新的超過 10 個                               |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                  | 異動 | 摘要                                                                                                              |
| :--------------------------- | :------------------ | :--- | :---------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §換資料集（規劃中） | 新增 | 沒有新的錯誤碼；四個新端點會回的既有碼、五個新的規則代碼、已匯入欄位只有一種答案的規則                            |
| `endpoint-authorization.mdx` | §規劃中的端點與異動 | 修改 | 四個新端點、`getTask` 的兩個布林、`getTaskSettingsDetail` 的 `fieldOrder`、基本資料兩個端點與 `createTask` 的異動 |
| 兩份                         | §決策紀錄           | 新增 | 各一列，標為規劃                                                                                                  |

## updateTaskDataset

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-dataset`
- **模組（tag）**：`task`
- **角色**：專案負責人，草稿。`task.detail.edit`、`dataset.ingestion.view`、`dataset.ingestion.create` 三格都要開（PRD「03 任務詳情」`E`、「05 資料匯入與版本」`R/C`）

一次存下整個基本資料區塊與資料集：全部成立，或什麼都沒發生。追加、移除、整批換掉與第一次補上都是它。在請求裡做完，接近上限時平台要一到兩分鐘，上傳另計，沒有進度可以查。

**送之前一定先呼叫 `createTaskDatasetImpact`**，並讓使用者確認。

### Request

`multipart/form-data`。

| 位置   | 欄位                  | 型別                     | 必填 | 驗證                                                                                          |
| :----- | :-------------------- | :----------------------- | :--- | :-------------------------------------------------------------------------------------------- |
| path   | `taskId`              | string（UUID）           | 是   | 格式不對回 `404`                                                                              |
| header | `X-Expected-Revision` | string，1 到 64 字       | 是   | 讀到的 `revision`。沒帶 `422`；不是目前的（含格式不對）`409`，**不讀 body**                   |
| 段     | `payload`             | JSON，至多 2 MB          | 是   | 見下表                                                                                        |
| 段     | `datasetFiles`        | 檔案，可重複，0 到 10 段 | 否   | 同 `createTask`；段的順序就是來源順序，接在保留的檔案之後。只移除檔案時不帶。第 11 段是 `422` |
| 段     | `reviewEvidence`      | 檔案，可重複，0 到 10 段 | 否   | 同 `createTask`；每份恰好被一個 `evidenceIndex` 指到                                          |

各段內容合計至多 602 MB。經過 nginx 時超過 610 MB 由它回 `413`，沒有外層。

`payload`（全部必填）：

| 欄位                                             | 型別                                                       | 驗證                                                                                                                                                                     |
| :----------------------------------------------- | :--------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`、`categories`、`inputType`、`outputTypes` | 同 `updateTaskBasicInfo`                                   | 同左                                                                                                                                                                     |
| `fieldRoles`                                     | object，欄位名稱對 `unused`／`evidence`／`input`／`output` | 有用途的欄位要在每個有紀錄的檔案都存在而且可公開；輸入與背景不得缺值；輸入的個數符合輸入類型。`unused` 的不檢查也不存                                                    |
| `listTitle`                                      | string，nullable                                           | `null` 是自動。否則用途要是輸入或背景，或名稱是 `id` 而用途不是輸出；同樣要可公開                                                                                        |
| `threadFields`                                   | object，nullable                                           | 形狀不變。`column` 的用途不得是 `unused`；四個子欄位至少在一則發言裡出現過，保留的與新的檔案合起來算：只追加檔案而對應沒改時，新檔案不必有；移除檔案後，剩下的加新的要有 |
| `rowSource`                                      | (string \| integer)[]，至多 3 層                           | 有保留的檔案時要等於存著的那一個                                                                                                                                         |
| `dataset.keptSources`                            | integer[]，至多 10                                         | 保留的**來源順序**，由小到大、不重複。`[]` 是全部換掉，或任務還沒有資料集                                                                                                |
| `dataset.files`                                  | object[]，至多 10                                          | 只寫**新檔案**，個數與順序同 `datasetFiles`；每一項和 `createTask` 的 `dataset.files[]` 完全相同                                                                         |
| `acknowledgeResets`                              | boolean                                                    | 要是 `true`，**沒有值會被重設時也一樣**                                                                                                                                  |

- 新舊檔案合起來算上限：10 個、400 MB、2 到 200,000 筆。上限從 `getTaskSettingsOptions` 的 `limits` 讀：它看的是任務詳情的權限，而 `getTaskCreationOptions` 要「新增任務」的權限，沒有那個權限的負責人會得到 `403`。
- 新檔案的第一層欄位要和保留的檔案完全相同，含受保護的欄位。
- `classification.public` 要照畫面上欄位的順序送：保留的檔案裡有紀錄時沿用原本的順序；沒有保留檔案，或保留的都是零筆時，由第一個有紀錄的新檔案的這份清單決定 `fieldOrder`。
- `fieldRoles.<i>` 的 `<i>` 是**送出的 JSON 文字**裡第幾個鍵。瀏覽器會把整數樣子的鍵排到最前面，所以畫面要用送出的那個物件對回欄位，不要用欄位表的位置。
- 已匯入的檔案不能改分類；要改就不保留它，重新上傳。
- 沒有 `datasetRecordCount`、`samplingValue` 與項目名稱：筆數由平台數，另外兩樣由平台決定。

```json
{
  "name": "客訴情緒分類",
  "categories": ["classification"],
  "inputType": "single_item",
  "outputTypes": ["single_label"],
  "fieldRoles": {
    "text": "input",
    "channel": "evidence",
    "member_name": "unused",
    "label": "unused"
  },
  "listTitle": null,
  "threadFields": null,
  "rowSource": [],
  "dataset": {
    "keptSources": [1],
    "files": [
      {
        "classification": {
          "public": ["id", "text", "channel"],
          "answer": ["label"],
          "split": ["split"],
          "other": ["member_name"]
        },
        "review": {
          "outcome": "sensitive_fields_protected",
          "basis": "姓名欄已標成受保護，其餘欄位逐筆抽查過。",
          "evidenceIndex": null
        }
      }
    ]
  },
  "acknowledgeResets": true
}
```

### Response

`200`，`data` 是既有的 `TaskSettingsDetailData`，和 `getTaskSettingsDetail` 同一個 schema（多的 `fieldOrder` 見 §getTaskSettingsDetail）。存完會變的：

| 欄位                           | 存完之後                                                                                                   |
| :----------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `revision`、`updatedAt`        | 新的                                                                                                       |
| `fieldOrder`                   | 有用途的欄位，照新資料集的順序                                                                             |
| `totalItemCount`               | 平台數的總筆數。和畫面自己算的不同時，告訴使用者「實際匯入 n 筆，和剛才顯示的 m 筆不同。」（決定 10）      |
| `sampling.samplingValue`       | 依新的總筆數算的預設值                                                                                     |
| `resetSettings`                | 抽樣筆數真的改了就含 `samplingValue`                                                                       |
| `sampling.agreementThresholds` | 只有三組選擇也改了才重設                                                                                   |
| `config.item_names`            | 移除過已匯入的檔案，或輸入欄位、輸入類型改了時，是每項一個空字串；畫面顯示輸入欄位的名稱。只追加檔案時不變 |
| `config.outputs`               | 三組選擇沒改就不變                                                                                         |

片段：

```json
{
  "totalItemCount": 1698,
  "revision": "2026-12-23T02:41:07.318204Z",
  "resetSettings": ["samplingValue"],
  "sampling": { "samplingValue": 85 }
}
```

任務綁到同一個資料集的下一版；原本沒有資料集時是新資料集的第 1 版。以前的回合仍指著它們當時的版本。

### 欄位遮蔽

| 沒有給的                                                               | 誰看不到 | 怎麼表示     |
| :--------------------------------------------------------------------- | :------- | :----------- |
| 檔名、大小、分類、受保護欄位的名稱與欄數、審查、證明文件、缺答案的筆數 | 所有人   | 沒有這個欄位 |

測試集答案隔離：請求帶標準答案與個資，**只進不出**。標記員與審核員拿不到 `200`。

### 錯誤

| HTTP | `code`                             | 觸發條件                                                                                                               |
| :--- | :--------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`            | 下表                                                                                                                   |
| 401  | `AUTH_REQUIRED`                    | 未登入或登入失效                                                                                                       |
| 403  | `CSRF_FAILED`、`PERMISSION_DENIED` | CSRF 不符；三格之一不通過，**上傳期間才被關掉也算**                                                                    |
| 404  | `NOT_FOUND`                        | 見 §共用契約                                                                                                           |
| 409  | `TASK_NOT_DRAFT`                   | 任務不是草稿，含上傳期間被發布                                                                                         |
| 409  | `TASK_SETTINGS_CONFLICT`           | `revision` 不是目前的。收 body 之前、讀檔之前與寫入那一刻各看一次                                                      |
| 409  | `TASK_SETTINGS_RESET_UNCONFIRMED`  | `acknowledgeResets` 不是 `true`；讀檔之前就回                                                                          |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`  | 各段內容合計超過 602 MB                                                                                                |
| 422  | `VALIDATION_FAILED`                | 沒帶 `X-Expected-Revision`；段的名稱、個數、檔名或 `payload` 的形狀不對；要存的文字含 `U+0000`（`invalid_characters`） |
| 500  | `INTERNAL_ERROR`                   | 存放或寫入失敗。通常什麼都沒留下；結果不明時照下面的做法判斷                                                           |

`400` 的 `errors[]`，依序：整體與設定 → 分類與審查 → 每個檔案 → 紀錄。不必讀檔就看得出來的先回，那時不讀檔。**收檔的當下**就檢查大小：讀到第一個超過 200 MB 的新檔案、超過 20 MB 的證明文件，或某一組合計超過上限（新的來源檔 400 MB、證明文件 200 MB）就停，只回那一項；保留的加新的一起算的合計，收完才檢查。每檔每種代碼至多 20 筆，總共至多 200 項。`<n>` 是這次的檔案序號（0 起），`<s>` 是已匯入檔案的來源順序（1 起），`<r>` 是行序（1 起），`<i>` 是 `fieldRoles` 送來的第幾個鍵（0 起）。

| `field`                                                                              | `code`                                                    | 意思                                                                       |
| :----------------------------------------------------------------------------------- | :-------------------------------------------------------- | :------------------------------------------------------------------------- |
| `payload.dataset`                                                                    | `dataset_required`、`dataset_unchanged`、`too_many_files` | 見 §錯誤碼與訊息                                                           |
| `payload.dataset`                                                                    | `incomplete_dataset`                                      | `dataset.files` 和 `datasetFiles` 的個數不同，或只有證明文件               |
| `payload.dataset.keptSources`                                                        | `unknown_source`                                          | 見 §錯誤碼與訊息                                                           |
| `payload.rowSource`                                                                  | `row_source_fixed`                                        | 同上                                                                       |
| `payload.<設定的欄位>`                                                               | 同 `updateTaskBasicInfo`                                  | 名稱、三組選擇、輸入的個數                                                 |
| `payload.fieldRoles.<i>`、`payload.listTitle`、`payload.threadFields.<固定的欄位名>` | `not_a_column`                                            | 不是可以用的欄位。**已匯入的檔案裡沒有這一欄，或它受保護，都是這一個代碼** |
| `payload.listTitle`                                                                  | `role_not_allowed`、`list_title_column`                   | 用途是輸出；沒有用途而且不是 `id`                                          |
| `payload.fieldRoles.<i>` 與 `dataset.files.<s>.records.<r>`                          | `missing_value`                                           | 已匯入的紀錄在這一欄缺值：先一項指出哪一欄，再列至多 20 筆                 |
| `datasetFiles`                                                                       | `total_too_large`、`too_many_records`、`too_few_records`  | 保留的加新的合計。`reviewEvidence` 也可能是 `total_too_large`              |
| `datasetFiles.<n>`                                                                   | `columns_differ`                                          | 欄位和保留的檔案或第一個新檔案不同；不說差哪裡                             |
| `datasetFiles.<n>…`、`payload.dataset.files.<n>…`、`reviewEvidence.<i>`              | 其餘同 `createTask`                                       | 見 `openspec/changes/dataset-import/api-contract.md` §createTask 錯誤      |

已匯入那一項的 `dataset.files.<s>` 沒有 `payload.` 開頭，和送來的宣告 `payload.dataset.files.<n>` 不同。

```json
{
  "success": false,
  "code": "TASK_SETTINGS_INVALID",
  "message": "設定內容沒有通過檢查。",
  "data": null,
  "timestamp": "2026-12-23T02:41:07.318Z",
  "traceId": "4f0c2b8e-7a13-4c55-9d0e-2f6a1b9c3d47",
  "errors": [
    {
      "location": "body",
      "field": "datasetFiles.0",
      "code": "columns_differ",
      "message": "The columns differ from those of the first file"
    }
  ]
}
```

**斷線、逾時或 `5xx` 之後不自動重送。** 重讀 `getTaskSettingsDetail` 與 `getTaskDataset`：

| 讀到                                                                                            | 意思                                          |
| :---------------------------------------------------------------------------------------------- | :-------------------------------------------- |
| `revision` 和送出的相同                                                                         | 還沒換，或平台還在做；讓使用者再按一次        |
| `revision` 變了，`versionNo` 是原本的加一（原本沒有就是 1），來源的檔名、大小、順序和送出的相同 | 已經換好                                      |
| `revision` 變了，其他不符                                                                       | 別的儲存先成立，等於 `TASK_SETTINGS_CONFLICT` |

再按之後得到 `409 TASK_SETTINGS_CONFLICT` 時也照這張表判斷。同一個 `revision` 至多成立一次，所以再按不會多一個版本。

重讀或再按被拒絕時：

| 哪一個                  | 回應                                       | 畫面                                                                           |
| :---------------------- | :----------------------------------------- | :----------------------------------------------------------------------------- |
| `getTaskDataset`、再按  | `409 TASK_NOT_DRAFT`                       | 任務已離開草稿：離開編輯，說明狀態已改變，照重讀到的設定顯示                   |
| `getTaskSettingsDetail` | `403`、`404`                               | 任務詳情既有的無權限或找不到畫面                                               |
| `getTaskDataset`、再按  | `403`，而 `getTaskSettingsDetail` 是 `200` | 重讀 `getTask`：不能編輯任務就照上一列；還能編輯就離開編輯、寫沒有資料集的權限 |
| 任一個                  | 連不上、`5xx`                              | 留在編輯，內容都在，請他稍後再試                                               |

## createTaskDatasetImpact

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-dataset-impacts`
- **模組（tag）**：`task`
- **角色**：和 `updateTaskDataset` 相同，三格都要開，草稿

回答「存下去會重設哪些值」，不寫入。它也是上傳前的檢查。

### Request

JSON，至多 2 MB，全部必填。

| 位置 | 欄位                                                                                                     | 型別                   | 驗證                                                                       |
| :--- | :------------------------------------------------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------- |
| path | `taskId`                                                                                                 | string（UUID）         | 格式不對回 `404`                                                           |
| body | `revision`                                                                                               | string，1 到 64 字     | 不是目前的回 `409`                                                         |
| body | `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`rowSource` | 同 `updateTaskDataset` | 同左，但**不查**欄位存不存在、可不可公開與缺值：新檔案還沒送，留給儲存時查 |
| body | `dataset.keptSources`                                                                                    | integer[]              | 同 `updateTaskDataset`                                                     |
| body | `dataset.newFileCount`、`dataset.newRecordCount`、`dataset.newByteSize`                                  | integer，不小於 0      | 瀏覽器數的新檔案個數、筆數與位元組。加上保留的之後要在上限內               |

### Response

`200`，`data` 是既有的 `TaskBasicInfoImpactData`：

| 欄位     | 型別     | nullable | 說明                                                                                                |
| :------- | :------- | :------- | :-------------------------------------------------------------------------------------------------- |
| `resets` | object[] | 否       | 真的會變的值。只換檔案時至多一項 `samplingValue`；三組選擇也改了時，另有既有的 `agreementThreshold` |

```json
{ "resets": [{ "setting": "samplingValue", "current": 60, "after": 85 }] }
```

- `resets` 是空的也要問使用者，說明標記預覽會跟著改變。
- `after` 由平台算，畫面不自己算；和儲存呼叫同一個函式，只差筆數從哪裡來。

### 欄位遮蔽

| 欄位 | 誰看不到                   | 遮蔽後的值 |
| :--- | :------------------------- | :--------- |
| 無   | 只有專案負責人拿得到 `200` | —          |

測試集答案隔離：無風險，請求沒有任何分類或資料，回應只有數字。

### 錯誤

`401`、`403`、`404`、`409 TASK_NOT_DRAFT`、`409 TASK_SETTINGS_CONFLICT`、`422` 同 `updateTaskDataset`；body 超過 2 MB 是 `413`。`400` 的位置沒有 `payload.` 開頭：`dataset`（`dataset_required`、`dataset_unchanged`、`total_too_large`、`too_many_records`、`too_few_records`、`too_many_files`）、`dataset.keptSources`（`unknown_source`）、`rowSource`（`row_source_fixed`），與名稱、三組選擇、輸入的個數、清單標題的用途。

## getTaskDataset

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-dataset`
- **模組（tag）**：`task`
- **角色**：專案負責人，草稿。依序看 `task.detail.edit`（PRD「03 任務詳情」`E`）、`dataset.ingestion.view`（「05 資料匯入與版本」`R`）、任務狀態

**只給編輯「基本資料」用**：已匯入的檔案清單與資料的可公開部分。檔名與大小在整個 API 只有這裡有（規格 05-03 Q26、S68），所以別的畫面不得呼叫它；標記設定的預覽用 `getTaskLabelPreview`。**沒有查詢參數、沒有分頁**；帶了 `page` 之類的參數沒有作用。

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證             |
| :--- | :------- | :------------- | :--- | :--------------- |
| path | `taskId` | string（UUID） | 是   | 格式不對回 `404` |

### Response

| 欄位                                                  | 型別                  | nullable | 說明                                                                                                                  |
| :---------------------------------------------------- | :-------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------- |
| `dataset`                                             | object                | 是       | 沒有資料集是 `null`                                                                                                   |
| `dataset.versionNo`                                   | integer               | 否       | 綁定的版本號，從 1 起                                                                                                 |
| `dataset.itemCount`                                   | integer               | 否       | 總筆數                                                                                                                |
| `dataset.rowSource`                                   | (string \| integer)[] | 否       | 存著的資料列來源；有保留的檔案時原樣送回                                                                              |
| `dataset.sources`                                     | object[]，1 到 10     | 否       | 依來源順序                                                                                                            |
| `sources[].ordinal`                                   | integer               | 否       | 來源順序，給 `keptSources` 用                                                                                         |
| `sources[].name`                                      | string                | 否       | 檔名                                                                                                                  |
| `sources[].byteSize`                                  | integer               | 否       | 位元組                                                                                                                |
| `sources[].itemCount`                                 | integer               | 否       | 收下幾筆；可以是 0                                                                                                    |
| `dataset.columns`                                     | object[]              | 否       | **每一個有紀錄的檔案都可公開**的欄位，照第一個有紀錄的檔案的順序；可以是空的                                          |
| `columns[].name`                                      | string                | 否       | 欄位名稱                                                                                                              |
| `columns[].types`                                     | string[]              | 否       | 全部紀錄出現過的：`string`、`number`、`boolean`、`array`、`object`。超過一種就是混合；空的就是全部缺值                |
| `columns[].presentCount`、`missingCount`              | integer               | 否       | 有值、缺值的筆數，合起來是總筆數                                                                                      |
| `columns[].missingRecords`                            | object[]，至多 3      | 否       | 最前面的缺值紀錄                                                                                                      |
| `missingRecords[].sourceOrdinal`、`rowNo`             | integer               | 否       | 來源順序、來源行序，都從 1 起                                                                                         |
| `missingRecords[].recordId`                           | string                | 是       | `id` 也在 `columns` 裡、而且這一筆是文字或數字時，它的值，至多 200 字；否則 `null`，畫面改寫行序                      |
| `dataset.records`                                     | object[]，至多 3      | 否       | 整個資料集最前面的 3 筆                                                                                               |
| `records[].sourceOrdinal`、`rowNo`                    | integer               | 否       | 同上                                                                                                                  |
| `records[].content`                                   | string                | 否       | 一段 JSON 物件的**文字**，只有 `columns` 裡的欄位；那一筆沒有的欄位就沒有這個鍵。保留檔案原本的寫法，由瀏覽器自己解析 |
| `dataset.threadShapes`                                | object[]，至多 20     | 否       | 最前面 20 筆各一項，偵測對話串用，**沒有任何值**                                                                      |
| `threadShapes[].columns`                              | object[]              | 否       | 那一筆裡有值、而且在 `columns` 裡的欄位                                                                               |
| `threadShapes[].columns[].name`                       | string                | 否       | 欄位名稱                                                                                                              |
| `threadShapes[].columns[].fields`                     | object[]              | 是       | 不是非空的物件清單時是 `null`                                                                                         |
| `fields[].name`                                       | string                | 否       | 子欄位名稱。每個欄位至多 100 個，超過 200 個 UTF-16 單位的不列，和瀏覽器自己的上限相同                                |
| `fields[].isText`、`isTurnId`、`isScalar`、`isFilled` | boolean               | 否       | 每一則都是文字；每一則都是文字或數字；每一則都是文字、數字、`null` 或沒有；至少一則有值                               |

```json
{
  "dataset": {
    "versionNo": 1,
    "itemCount": 1198,
    "rowSource": [],
    "sources": [{ "ordinal": 1, "name": "complaints.json", "byteSize": 482133, "itemCount": 1198 }],
    "columns": [
      {
        "name": "id",
        "types": ["string"],
        "presentCount": 1198,
        "missingCount": 0,
        "missingRecords": []
      },
      {
        "name": "text",
        "types": ["string"],
        "presentCount": 1198,
        "missingCount": 0,
        "missingRecords": []
      },
      {
        "name": "channel",
        "types": ["string"],
        "presentCount": 1197,
        "missingCount": 1,
        "missingRecords": [{ "sourceOrdinal": 1, "rowNo": 42, "recordId": "c-042" }]
      }
    ],
    "records": [
      {
        "sourceOrdinal": 1,
        "rowNo": 1,
        "content": "{\"id\":\"c-001\",\"text\":\"等了三天還沒收到。\",\"channel\":\"app\"}"
      }
    ],
    "threadShapes": [
      {
        "columns": [
          { "name": "id", "fields": null },
          { "name": "text", "fields": null },
          { "name": "channel", "fields": null }
        ]
      }
    ]
  }
}
```

（範例只列第一筆。）

給畫面的規則：

- 按下「基本資料」的「編輯」才讀；檢視狀態不讀。
- 欄位表畫前 2 筆，清單標題畫 3 筆。
- 有保留的檔案時，可以選用途的欄位就是 `columns` 這些。新檔案裡有、這裡沒有的欄位不列進選單，也**不要寫出原因**：原因就是它在已匯入的檔案裡受保護。
- 欄位的順序用這裡的，不要用 `fieldRoles` 的鍵順序；檢視狀態沒有這份回應，用 `getTaskSettingsDetail` 的 `fieldOrder`。
- 對話串偵測把 `threadShapes` 接上新檔案的，只看前 20 筆。
- 離開編輯就把這份回應從快取丟掉，不寫進瀏覽器的任何儲存空間。

### 欄位遮蔽

| 沒有給的                                                           | 誰看不到                         | 怎麼表示                     |
| :----------------------------------------------------------------- | :------------------------------- | :--------------------------- |
| 受保護欄位的名稱、欄數與值；在某個檔案受保護、別的檔案可公開的欄位 | 所有人                           | 不在 `columns`，也不提有沒有 |
| 分類清單、審查、證明文件、切分、哪一筆是測試集、缺答案的筆數       | 所有人                           | 沒有這個欄位                 |
| 原始檔、第 4 筆以後的內容、舊版本                                  | 所有人                           | 沒有這個欄位                 |
| `id` 的值，當 `id` 不能公開                                        | 所有人                           | `recordId` 是 `null`         |
| 整個回應                                                           | 審核員、標記員、沒有任務角色的人 | `403`、`403`、`404`          |

測試集答案隔離：只有標記員身分的人拿不到 `200`。兼任標記員的專案負責人拿到的內容和其他專案負責人相同，都沒有答案、受保護的名稱或測試集的任何線索。平台不解讀使用者取的檔名與欄名；檔名照規格 05-03 Q26 只給編輯草稿基本資料的專案負責人。

### 錯誤

| HTTP | `code`              | 觸發條件                                     |
| :--- | :------------------ | :------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效                             |
| 403  | `PERMISSION_DENIED` | 有任務角色但不是專案負責人，或兩格之一被關掉 |
| 404  | `NOT_FOUND`         | 見 §共用契約                                 |
| 409  | `TASK_NOT_DRAFT`    | 任務不是草稿；離開草稿後沒有地方可以編輯     |

## getTaskLabelPreview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-label-preview`
- **模組（tag）**：`task`
- **角色**：專案負責人，草稿。依序看 `task.detail.edit`（PRD「03 任務詳情」`E`）、`dataset.ingestion.view`（「05 資料匯入與版本」`R`）、任務狀態

**只給編輯「標記設定」用**：預覽要的第 1 筆，只有輸入與背景。沒有查詢參數，拿不到第 2 筆。

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證             |
| :--- | :------- | :------------- | :--- | :--------------- |
| path | `taskId` | string（UUID） | 是   | 格式不對回 `404` |

### Response

| 欄位                     | 型別     | nullable | 說明                                                                                 |
| :----------------------- | :------- | :------- | :----------------------------------------------------------------------------------- |
| `record`                 | object   | 是       | 任務沒有資料集是 `null`，這時用範例文本                                              |
| `record.inputColumns`    | string[] | 否       | 存著的用途是輸入的欄位，依來源檔的順序；項目對時第一個是項目一                       |
| `record.evidenceColumns` | string[] | 否       | 存著的用途是背景的欄位；沒有就是空的。輸出類型需要時才顯示                           |
| `record.content`         | string   | 否       | 整個資料集最前面那一筆，一段 JSON 物件的**文字**，只有上面兩組欄位。由瀏覽器自己解析 |

```json
{
  "record": {
    "inputColumns": ["text"],
    "evidenceColumns": ["channel"],
    "content": "{\"text\":\"等了三天還沒收到。\",\"channel\":\"app\"}"
  }
}
```

- 對話串的對應用 `getTaskSettingsDetail` 的 `threadFields`。
- 進入「標記設定」的編輯時讀，離開就從快取丟掉，不寫進瀏覽器的任何儲存空間。
- `403`（資料集的格被關掉）時改用範例文本，標記設定照常能改。

### 欄位遮蔽

| 沒有給的                         | 誰看不到                         | 怎麼表示                         |
| :------------------------------- | :------------------------------- | :------------------------------- |
| 檔名、大小、來源、筆數、版本號   | 所有人                           | 沒有這個欄位                     |
| 用途是輸出的欄位、沒有用途的欄位 | 所有人                           | 不在兩組名稱裡，也不在 `content` |
| 受保護欄位的名稱、欄數與值       | 所有人                           | 同上，不提有沒有                 |
| 整個回應                         | 審核員、標記員、沒有任務角色的人 | `403`、`403`、`404`              |

測試集答案隔離：只有標記員身分的人拿不到 `200`；兼任標記員的專案負責人拿到的內容和其他專案負責人相同。

### 錯誤

| HTTP | `code`              | 觸發條件                                     |
| :--- | :------------------ | :------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效                             |
| 403  | `PERMISSION_DENIED` | 有任務角色但不是專案負責人，或兩格之一被關掉 |
| 404  | `NOT_FOUND`         | 見 §共用契約                                 |
| 409  | `TASK_NOT_DRAFT`    | 任務不是草稿                                 |

## updateTaskBasicInfo

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-basic-info`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人，`task.detail.edit`，草稿）。「05 資料匯入與版本」關掉時照常能用（決定 14）

給**沒有動到檔案**的儲存。不變的不重列。

### Request

| 位置 | 欄位           | 型別             | 必填           | 驗證                                                                                           |
| :--- | :------------- | :--------------- | :------------- | :--------------------------------------------------------------------------------------------- |
| body | `listTitle`    | string，nullable | 是（**新增**） | 同 `updateTaskDataset`                                                                         |
| body | `fieldRoles`   | object           | 是             | 改成可以是綁定版本裡可公開的任何欄位，不再限於存著的。這次才變成輸入或背景的，全部紀錄都要有值 |
| body | `threadFields` | object，nullable | 是             | 對應有改時，四個子欄位至少在一則發言裡出現過（**新增**的檢查，和建立任務相同）                 |

### Response

形狀和 `getTaskSettingsDetail` 相同（`TaskSettingsDetailData`，多 `fieldOrder`）。輸入欄位有改時，`config.item_names` 重設成空字串。

### 欄位遮蔽

無。測試集答案隔離：送受保護的欄名與送不存在的欄名，回應完全相同（`not_a_column`）。

### 錯誤

HTTP 與錯誤碼不變。`400 TASK_SETTINGS_INVALID` 多：

| `field`                                                | `code`                                  | 意思                                                                     |
| :----------------------------------------------------- | :-------------------------------------- | :----------------------------------------------------------------------- |
| `dataset`                                              | `dataset_required`                      | 任務沒有資料集（決定 5），只改名稱也一樣                                 |
| `fieldRoles.<i>`、`listTitle`、`threadFields.column`   | `not_a_column`                          | 不是可以用的欄位                                                         |
| `threadFields.text`、`.speaker`、`.turnId`、`.replyTo` | `not_a_column`                          | 任何一則發言都沒有這個子欄位；代碼與位置同 `createTask`，只少 `payload.` |
| `listTitle`                                            | `role_not_allowed`、`list_title_column` | 用途是輸出；沒有用途而且不是 `id`                                        |
| `fieldRoles.<i>` 與 `dataset.files.<s>.records.<r>`    | `missing_value`                         | 同 `updateTaskDataset`                                                   |

`not_a_column` 的位置由 `fieldRoles` 改成 `fieldRoles.<i>`；清單標題的問題由 `fieldRoles` 改到 `listTitle`。

`422 VALIDATION_FAILED` 另含 `listTitle` 的 `invalid_characters`。

**BREAKING**：沒有更新的舊分頁送出會是 `422`，內容留著，重新整理後就能存。前後端在同一個 PR。

## createTaskBasicInfoImpact

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-basic-info-impacts`
- **模組（tag）**：`task`
- **角色**：不變

Request 與錯誤的改變同 `updateTaskBasicInfo`，但**不查缺值與子欄位**，所以不會回 `missing_value`，也不會在 `threadFields` 的四個子欄位回 `not_a_column`；Response 不變。沒有動到檔案才用它；動到檔案用 `createTaskDatasetImpact`。欄位遮蔽：無。測試集答案隔離：同上。

## createTask

- **Method / Path**：`POST /api/v1/tasks`
- **模組（tag）**：`task`
- **角色**：不變（`task.create`）

**BREAKING**：`payload.dataset` 與 `datasetFiles` 都沒有的請求不再收，回 `400 TASK_CREATE_INVALID`，一項 `payload.dataset`、`incomplete_dataset`、`Send the classification and the source files together, one for each`。

- `dataset` 在 schema 裡仍不是必填：先找重送紀錄才檢查，所以部署前建好的任務，24 小時內以同樣內容重送仍回原本的任務（`200`）。
- 存下的欄位順序取自第一個有紀錄的檔案的 `classification.public`，所以這份清單要照畫面上欄位的順序送。工作 10.1 之前還能不帶資料集建立，那時照 `fieldRoles` 送來的鍵順序。請求的形狀不變。
- 用途是「不使用」的欄位，只有名稱叫 `id` 的可以當清單標題；其他的回 `payload.listTitle`、`list_title_column`。
- 受影響的：部署時還開著的四步畫面，按「建立任務」會被拒絕，內容留著，重新整理後從「欄位分類」繼續（決定 12）；不帶資料集建立任務的測試與腳本。

其餘 Request、Response、遮蔽與錯誤不變。測試集答案隔離：不變，只進不出。

## getTask

- **Method / Path**：`GET /api/v1/tasks/{taskId}`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人、審核員）

| 欄位                       | 型別    | nullable | 說明                                                                                                                |
| :------------------------- | :------ | :------- | :------------------------------------------------------------------------------------------------------------------ |
| `viewer.canViewDataset`    | boolean | 否       | `task.detail.edit` 與 `dataset.ingestion.view` 都開，也就是能用兩個編輯用的讀取；不看任務狀態。審核員一定是 `false` |
| `viewer.canReplaceDataset` | boolean | 否       | `task.detail.edit`、`dataset.ingestion.view` 與 `.create` 都開；不看任務狀態                                        |

Request、錯誤不變。欄位遮蔽：無。測試集答案隔離：無風險，只有呼叫者自己的權限。只供顯示，平台每次都另外檢查。

## getTaskSettingsDetail

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-detail`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人、審核員）

| 欄位         | 型別     | nullable | 說明                                                                                                                                       |
| :----------- | :------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `fieldOrder` | string[] | 否       | 有用途的欄位名稱，照宣告的順序，和 `fieldRoles` 的鍵恰好相同；沒有欄位時是空的。沒有存過順序的舊設定，是平台讀到的物件順序，不保證是宣告的 |

畫面列出欄位、決定哪個是項目一，都照 `fieldOrder`；`fieldRoles` 是物件，鍵的順序不可靠。五個儲存設定的端點回同一個 schema，所以都多這一欄。Request、錯誤不變。欄位遮蔽：無。測試集答案隔離：無風險，名稱都已在 `fieldRoles` 裡，沒有用途或受保護的欄位不會出現；標記員拿不到 `200`。

## 發布被擋時的位置

`createTaskPublication` 已由 #1199 改好，本單**只加畫面**。測試集有紀錄缺答案時，`400 TASK_PUBLICATION_INVALID` 的 `errors[]`：

| `field`                                   | `code`                 | 誰拿得到                                       |
| :---------------------------------------- | :--------------------- | :--------------------------------------------- |
| `""`                                      | `dataset_not_ready`    | 按下發布的專案負責人                           |
| `dataset.missingAnswerTotal.<筆數>`       | `missing_answer_total` | 同上                                           |
| `dataset.files.<來源順序>.records.<行序>` | `missing_answer`       | 同上，而且在這個任務**不是標記員**；至多 50 項 |

畫面照「第幾個來源檔的第幾筆」寫，**不要換成檔名**：規格 05-03 §誰讀得到什麼 第 6 條只准寫順序。位置不存進瀏覽器的任何儲存空間。

## BREAKING 的呼叫端

三個端點的呼叫端都在這個 repo，同一個 PR 一起改。

| 端點                                               | 誰在呼叫                                                                                                                                                                         | 要改什麼                                                       |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- |
| `createTask`                                       | 前端 `frontend/src/features/task-management/task-new/create/` 與它的測試                                                                                                         | 一定帶資料集                                                   |
| `createTask`                                       | E2E 的 `e2e/shared/task-settings.ts`、`e2e/public-entry/` 的 `task-create-upload`、`task-guideline-upload`、`task-settings-request-size` 三支、`e2e/task-management/` 的建立旅程 | 送小的假資料集；要舊草稿時用測試工具準備                       |
| `createTask`                                       | 後端 `backend/tests/support/` 的 `task_create.py`、`task_settings.py`、`task_list.py` 與用它們的測試                                                                             | 同上                                                           |
| `createTask`                                       | `scripts/sample-tasks/seed.mjs`；`scripts/tests/` 的範例任務測試與假伺服器 `fixtures/sample-tasks/fake-app.mjs`                                                                  | #1199 已改成帶資料集；假伺服器改成沒有資料集就拒絕             |
| `updateTaskBasicInfo`、`createTaskBasicInfoImpact` | 前端 `frontend/src/features/task-management/task-detail/settings/` 與它的測試                                                                                                    | 送 `listTitle`；錯誤的位置改讀 `fieldRoles.<i>` 與 `listTitle` |
| `updateTaskBasicInfo`、`createTaskBasicInfoImpact` | E2E 的 `e2e/shared/task-settings.ts`、`e2e/public-entry/task-settings-request-size.spec.ts` 與用到它們的設定測試                                                                 | 送 `listTitle`；任務要有資料集                                 |
| `updateTaskBasicInfo`、`createTaskBasicInfoImpact` | 後端 `backend/tests/support/task_settings.py` 與基本資料、門檻重設的測試                                                                                                         | 同上                                                           |

`task-detail/` 以外沒有別的正式程式呼叫後兩個；`frontend/src/api/generated/` 由契約重新產生。

## 前端要配合的

| #   | 事情                                                                                                                                       |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 動到檔案：先 `createTaskDatasetImpact`、使用者確認，再 `updateTaskDataset`。沒動到檔案：照舊，三組選擇有改才問影響                         |
| 2   | `updateTaskDataset` 與 `createTask` 都等 15 分鐘；nginx 的 300 秒是兩次讀取之間與等回應，不必改                                            |
| 3   | 錯誤只有序號，由畫面對回自己的檔名；`datasetFiles.<n>` 只數這次的新檔案                                                                    |
| 4   | 檔名含 `: < > " \| ? *` 是 `422`，選檔的當下先擋                                                                                           |
| 5   | 上傳前的檢查把保留的檔案算進去：個數、大小與筆數都從 `getTaskDataset` 來                                                                   |
| 6   | 任務詳情的上限、檔案數與選項都從 `getTaskSettingsOptions` 讀；`getTaskCreationOptions` 只給新增任務                                        |
| 7   | 得到 `TASK_SETTINGS_CONFLICT` 而不是自己剛存好的：內容留著，直到使用者按「取消」；重新編輯要重選檔案、重做分類。不得自動換 `revision` 重送 |
| 8   | `getTaskDataset` 與 `updateTaskBasicInfo` 等 60 秒，不用一般的 15 秒：接近上限的資料集要掃一遍，同時至多兩個人在掃                         |
