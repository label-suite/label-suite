# API Contract

本 change 新增一個端點 `createTask`：新增任務第四步按「建立任務」時，一次送出四個步驟的結果與兩組附件。另外，`getTaskCreationOptions` 的回應多四個純新增欄位，給第三步預填與第四步的上限用。做法與交易見 `system-design.md`；畫面怎麼用見 `ui-design.md`，兩者的差異列在文末「與 ui-design 的對齊」。

本契約照 `clarification.md`（2026-12-16）的裁定寫：資料集不交出、只帶總筆數（Q1）、換帳號時擋下（Q6）、失敗文案（Q8）、同一次建立的範圍（Q11）、說明與附件的上限與 0 位元組（Q12）。

## 端點總覽

| Method | Path                            | operationId              | 模組（tag） | 角色                                                                                     | 異動                              |
| :----- | :------------------------------ | :----------------------- | :---------- | :--------------------------------------------------------------------------------------- | :-------------------------------- |
| POST   | `/api/v1/tasks`                 | `createTask`             | `task`      | 平台成員、系統管理員（PRD「新增任務」那一格，`task.create`，每個請求重看）；不看任務角色 | 新增                              |
| GET    | `/api/v1/task-creation-options` | `getTaskCreationOptions` | `task`      | 不變：平台成員、系統管理員（同一格）                                                     | 修改：回應多四個欄位，非 BREAKING |

operationId 的核對：

- `generate_operation_id`（`app/core/openapi.py`）取 `/api/v1` 之後最後一個非參數段 `tasks`，`POST` 的動詞是 `create`，最後一個字取單數 `task`，結果是 `createTask`；不手寫、不覆寫。
- `backend/openapi.json` 目前沒有 `createTask`；`POST /api/v1/tasks` 與既有的 `GET /api/v1/tasks`（`listTasks`）同路徑不同方法，operationId 不同。`assert_unique_operation_ids` 匯出時再擋一次。
- 不是 BREAKING：只新增端點與回應欄位，既有端點的路徑、欄位與錯誤都不變。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                 | 異動     | 摘要                                                                                                                                                                                                    |
| :--------------------------- | :----------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error-codes.mdx`            | §通用碼            | 修改     | `VALIDATION_FAILED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED`、`INTERNAL_ERROR` 的端點欄加 `createTask` 與各自的觸發條件                                                                     |
| `error-codes.mdx`            | §模組專屬碼 › task | 修改     | 開頭說明分成刪除與建立兩段；新增 `TASK_CREATE_INVALID`（`400`）、`TASK_CREATE_CONFLICT`（`409`）、`TASK_CREATE_REQUEST_TOO_LARGE`（`413`）、`TASK_CREATE_ACCOUNT_MISMATCH`（`403`）四列                 |
| `error-codes.mdx`            | §決策紀錄          | 新增一列 | 2026-12-16，規劃，待實作後依程式校正                                                                                                                                                                    |
| `endpoint-authorization.mdx` | §端點              | 修改     | 開頭的端點總數 44 → 45、任務模組五個 → 六個，說明 `createTask` 掛 `task.create`、重送也重看；`getTaskCreationOptions` 的遮蔽欄改成九個上限常數與大分類的試標比例                                        |
| `endpoint-authorization.mdx` | §端點              | 新增一列 | `createTask`：放行平台成員與系統管理員、不檢查任務成員身分、PRD「新增任務」那一格（`task.create`；「03 新增任務」兩格 `C`）、選用的 `X-Expected-Account-Id` 帳號核對、沒有遮蔽、只回 `taskId`、答案：無 |
| `endpoint-authorization.mdx` | §決策紀錄          | 新增一列 | 2026-12-16，規劃，待實作後依程式校正                                                                                                                                                                    |

`endpoint-authorization.mdx` 新增那一列沒有超出 PRD §權限矩陣：只用「03 新增任務」，兩個系統角色在 PRD 都是 `C`。

## createTask

- **Method / Path**：`POST /api/v1/tasks`
- **模組（tag）**：`task`
- **角色**：平台成員、系統管理員（含 Seeder 管理員），系統角色取自資料庫當下的值，再看 PRD「新增任務」那一格（`task.create`；PRD「03 新增任務」兩格 `C`）。那一格被關掉的人回 `403`；**每個請求都重看**，第一次送出之後才被關掉的人用同一次建立重送也是 `403`（規格 03-02 §建立任務 第 7 條）。任務還不存在，不檢查任務成員身分；帶了 `X-Expected-Account-Id` 而與目前登入的帳號不同時回 `403 TASK_CREATE_ACCOUNT_MISMATCH`（Q6）。成功後呼叫者是新任務生效中的專案負責人，其他人不因此取得任務角色。
- **測試集答案隔離**：無風險。請求不帶資料集內容（Q1），只帶總筆數、欄位名與第一步的選擇；回應只有 `taskId`；錯誤只有欄位路徑與規則代碼。標記員是任務角色，到不了任何別人的任務內容。審核員那一組說明與附件可能有判準或範例答案，與標記員那一組分開存，本端點不回任何一組；之後讀指引的端點對標記員只能回標記員那一組（字典 §`task_guideline_version`）。

### Request

`Content-Type: multipart/form-data`，CSRF 照常檢查（`X-CSRF-Token`，不在放行清單）。端點不宣告 Form／File 參數，multipart 由 handler 自己以有界串流讀，所以**授權與帳號核對都在讀 body 之前判定**。判定順序固定為：登入狀態（`401`）→ PRD「新增任務」那一格（`403 PERMISSION_DENIED`）→ 帳號核對（`403 TASK_CREATE_ACCOUNT_MISMATCH`）→ `Idempotency-Key` 的格式（`422`）→ 讀 multipart。帳號核對是接在 `require_permission(task.create)` 之後的依賴；`Idempotency-Key` 不是型別化的標頭參數，由 handler 讀出再驗，所以一定排在帳號核對之後（它仍以必填標頭列在 OpenAPI 的參數裡）。`X-Expected-Account-Id` 本身格式不對的 `422` 由帳號核對依賴的參數驗證產生，也在 `Idempotency-Key` 之前。

| 位置   | 欄位                    | 型別                         | 必填 | 驗證                                                                                                                                                                                                                                      |
| :----- | :---------------------- | :--------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header | `Idempotency-Key`       | string（UUID）               | 是   | 瀏覽器在第一次按「建立任務」時產生的 UUID，同一次建立的每次重送都相同（Q11：從第一次按到成功或離開這一頁，F5 還原後仍相同）；缺少或不是 UUID 回 `422`（`errors[].location` 為 `header`、`field` 為 `Idempotency-Key`），排在帳號核對之後  |
| header | `X-Expected-Account-Id` | string（UUID）               | 否   | 與個人設定 `getCurrentProfile`、`updateCurrentProfile`、`updateCurrentProfileAvatar` 同一個標頭：進新增任務頁時登入的帳號 ID。帶了而不等於目前登入的帳號 → `403 TASK_CREATE_ACCOUNT_MISMATCH`，不讀 body；不是 UUID → `422`；沒帶就不核對 |
| header | `X-CSRF-Token`          | string                       | 是   | 由共用 HTTP 邊界帶上；驗不過回 `403 CSRF_FAILED`                                                                                                                                                                                          |
| header | `Accept-Language`       | string                       | 否   | 依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工) 協商錯誤外層的語言                                                                                                                        |
| form   | `payload`               | string（`application/json`） | 是   | 恰好一段；內容是下表 `TaskCreateFields` 的 JSON。不是 JSON、不符 schema 或有未宣告的欄位回 `422`                                                                                                                                          |
| form   | `annotatorAttachments`  | file（可重複）               | 否   | 標記員那一組的附件，依出現順序；個數、大小與格式見下方「附件」                                                                                                                                                                            |
| form   | `reviewerAttachments`   | file（可重複）               | 否   | 審核員那一組的附件，同上                                                                                                                                                                                                                  |

其他名稱的表單段、第二段 `payload`、或段數超過 `payload` 加兩組附件上限的總和，回 `422`。整個請求超過總量上限（`payload` 上限 2 MiB 加兩組附件上限的總和）回 `413`。

**`TaskCreateFields`**（`payload` 的 JSON；只認 camelCase，未知欄位一律拒收，`extra="forbid"`）：

| 欄位                     | 型別                                                     | 必填 | schema 驗證（`422`）          | 規則驗證（`400 TASK_CREATE_INVALID` 的 `code`）                                                                                                                                                                                                                        |
| :----------------------- | :------------------------------------------------------- | :--- | :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                   | string                                                   | 是   | 字串                          | 去頭尾空白後為空 `blank`；超過 `limits.taskNameMaxLength`（100 個 code point）`too_long`。存的是送來的值                                                                                                                                                               |
| `categories`             | string[]                                                 | 是   | 字串陣列                      | 不在建立選項 `unknown_option`；重複 `duplicate`；空陣列 `blank`                                                                                                                                                                                                        |
| `inputType`              | string                                                   | 是   | 字串                          | 不在建立選項 `unknown_option`                                                                                                                                                                                                                                          |
| `outputTypes`            | string[]                                                 | 是   | 字串陣列                      | 空陣列 `blank`；不在名單 `unknown_option`；重複 `duplicate`；不屬於已選的大分類 `output_outside_category`；`selection` 為 `single` 的大分類選了兩個以上 `single_selection_exceeded`。順序就是任務的輸出類型順序                                                        |
| `config`                 | object                                                   | 是   | 物件                          | 第二步設定內容區的整份設定（`input_type`、`item_names`、`outputs[]`，鍵是 snake_case，與 `task_config_cases.json` 同形）；以 `validate_task_config(config, {inputType, outputTypes})` 檢查，它的代碼原樣帶出（`selection_mismatch`、`too_deep`、`source_mismatch` 等） |
| `fieldRoles`             | object：string → `unused`／`evidence`／`input`／`output` | 是   | 值是四種之一；最多 1,000 個鍵 | 鍵為空或超過 1,000 字 `too_long`／`blank`；用途是 `input` 的個數不等於輸入類型的 `inputFieldCount` `input_count_mismatch`                                                                                                                                              |
| `listTitle`              | string \| null                                           | 是   | 字串或 `null`；`null` 是自動  | 不在 `fieldRoles` 的鍵 `not_a_column`；用途是 `output` `role_not_allowed`                                                                                                                                                                                              |
| `threadFields`           | `TaskThreadFields` \| null                               | 是   | `null` 表示沒有對話串         | 見下                                                                                                                                                                                                                                                                   |
| `rowSource`              | (string \| integer)[]                                    | 是   | 最多 3 段；整數至少 0         | —                                                                                                                                                                                                                                                                      |
| `datasetRecordCount`     | integer                                                  | 是   | 整數（布林不算）              | 小於 `limits.datasetMinRecords`（2）`too_few_records`（Q1）                                                                                                                                                                                                            |
| `samplingValue`          | integer                                                  | 是   | 整數（布林、小數不算）        | 不在 1 到 `datasetRecordCount - 1` `out_of_range`（S178、S185）                                                                                                                                                                                                        |
| `isolationEnabled`       | boolean                                                  | 是   | 布林                          | —（畫面預設 `true`）                                                                                                                                                                                                                                                   |
| `annotatorGuidelineText` | string                                                   | 是   | 字串，可為 `""`               | 超過 `limits.guidelineTextMaxLength` `too_long`（Q12）                                                                                                                                                                                                                 |
| `reviewerGuidelineText`  | string                                                   | 是   | 字串，可為 `""`               | 同上                                                                                                                                                                                                                                                                   |
| `forceGuideline`         | boolean                                                  | 是   | 布林                          | —（畫面預設 `false`）                                                                                                                                                                                                                                                  |

`TaskThreadFields`：`column`（string，必填）、`text`（string，必填）、`speaker`、`turnId`、`replyTo`（string \| null，必填欄位、可為 `null`）；未知欄位拒收。任一個不是 `null` 的值不在 `fieldRoles` 的鍵 → `not_a_column`。

**附件**：

| 規則                 | 值                                                                                    | 違反時                                       |
| :------------------- | :------------------------------------------------------------------------------------ | :------------------------------------------- |
| 每組個數             | 最多 `limits.guidelineAttachmentsMaxCount`（10，Q12）                                 | `too_many_attachments`（`field` 是組別本身） |
| 單一檔案大小         | 不超過 `limits.guidelineAttachmentMaxBytes`（20 MB = 20,971,520，Q12）                | `too_large`                                  |
| 空檔                 | 0 位元組的檔案視為格式不支援（Q12）                                                   | `unsupported_format`                         |
| 副檔名（不分大小寫） | `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`                          | `unsupported_format`（`.gif` 也是，S196）    |
| 內容                 | PDF 以 `%PDF-` 開頭；PNG、JPEG、WebP 的檔頭與副檔名相符；Markdown 是不含 NUL 的 UTF-8 | `unsupported_format`                         |
| 檔名                 | 經共用上傳儲存的檔名規則（非空、不含路徑與控制字元）                                  | `422`（讀 multipart 時就擋）                 |

同名檔案可以重複出現，各自一個附件。整個請求只要有一個附件不合格就整個不建立（畫面在選檔時已逐檔擋下，後端是第二道）。

**請求範例**（`payload` 段的內容；值是合成的）：

```json
{
  "name": "Sentiment review",
  "categories": ["classification"],
  "inputType": "single_item",
  "outputTypes": ["single_label"],
  "config": {
    "input_type": "single_item",
    "outputs": [
      {
        "type": "single_label",
        "config": {
          "label_options": [
            { "name": "positive", "color": "#10B981" },
            { "name": "negative", "color": "#EF4444" }
          ],
          "allow_bypass": true
        }
      }
    ]
  },
  "fieldRoles": { "text": "input", "label": "output", "source": "unused" },
  "listTitle": null,
  "threadFields": null,
  "rowSource": [],
  "datasetRecordCount": 100,
  "samplingValue": 12,
  "isolationEnabled": true,
  "annotatorGuidelineText": "Read the whole sentence before choosing a label.",
  "reviewerGuidelineText": "",
  "forceGuideline": false
}
```

### Response

**新任務 `201 Created`**：包一層 envelope，另帶 `Location: /api/v1/tasks/{taskId}`（api-agent-rules A1；那個資源的讀取端點屬 #763）。外層 `message` 與 `Content-Language` 依 A8 固定為 `Success`、`en`。

**同一次建立的相同重送 `200 OK`**：24 小時內同一個人以同一個 `Idempotency-Key` 再送、內容（`payload` 與附件的檔名、大小、內容與順序）相同時，回原本那一個任務，形狀與 `201` 相同、不帶 `Location`，什麼都不寫入（S208）。這不是「建立成功回 `200`」：這次請求沒有建立任何東西，狀態碼讓呼叫端與記錄分得出是重送。超過 24 小時的重送當成新的建立，成功時回 `201` 與新的任務（S202）。

`data` 是 `TaskCreatedData`：

| 欄位     | 型別           | nullable | 說明                                                    |
| :------- | :------------- | :------- | :------------------------------------------------------ |
| `taskId` | string（UUID） | 否       | 建立出來（或重送時原本那一個）的任務 ID，前往任務詳情用 |

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": { "taskId": "3f2b8c1e-5d6a-4e7b-9c0d-1a2b3c4d5e6f" },
  "timestamp": "2026-12-16T08:00:00Z",
  "traceId": "8b1f0c2a9e4d4f6b"
}
```

不回任務名稱、狀態、設定、說明或附件；任務一律是草稿（S204），由之後的讀取端點與任務列表查看。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

回應只有呼叫者自己剛建立（或重送拿回）的任務 ID，所有放行的角色看到相同的形狀。錯誤回應不回送來的值、檔名、原本那一個任務的 ID 或內部識別碼（設定版本、指引版本、重送紀錄的 ID）。

### 錯誤

錯誤外層照 [api-agent-rules A7](../../../docs/development/rules/api-agent-rules.mdx#a7-錯誤處理與安全訊息)：`success: false`、`data: null`；外層 `message` 依 A8 隨 `Accept-Language`，`errors[].message` 固定英文。前端依 `code` 分流，不顯示也不比對 `message`。所有錯誤都**什麼都沒寫入**（含附件）。

| HTTP | `code`                          | 觸發條件                                                                                                                                                                                                                                                                                                                                                                                                        |
| :--- | :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_CREATE_INVALID`           | 新的建立（沒有 24 小時內的重送紀錄）沒通過規則：上表的規則驗證、附件規則、`validate_task_config` 的問題。帶 `errors`，每個問題一筆：`location` 為 `body`，`field` 為從表單段開始、以點串接的路徑（`payload.samplingValue`、`payload.config.outputs.0.config.label_options.2`、`annotatorAttachments.1`；附件只給組別與序號、不給檔名），`code` 是規則代碼。順序：`payload` 依上表欄位順序，再依組別與序號的附件 |
| 401  | `AUTH_REQUIRED`                 | 沒有可通行的登入狀態，或帳號已停用、刪除                                                                                                                                                                                                                                                                                                                                                                        |
| 403  | `CSRF_FAILED`                   | 帶著 access cookie 而 CSRF 驗不過                                                                                                                                                                                                                                                                                                                                                                               |
| 403  | `TASK_CREATE_ACCOUNT_MISMATCH`  | 帶了 `X-Expected-Account-Id` 而與目前登入的帳號不同（另一個分頁換了帳號，Q6）。判定在授權依賴之後、讀 body 之前；不讀 body、不查重送紀錄、什麼都沒寫入。個人設定在同樣情況回 `PERMISSION_DENIED`，這裡另立一個碼，讓畫面能把它與權限被收回分開顯示                                                                                                                                                              |
| 403  | `PERMISSION_DENIED`             | 呼叫者系統角色在 PRD「新增任務」那一格（`task.create`）缺列、關閉，或矩陣版本列缺漏；**含**第一次送出之後才被關掉、以同一個 `Idempotency-Key` 重送的請求（S201）。不讀 body、不查重送紀錄、不回任務                                                                                                                                                                                                             |
| 404  | —                               | 不適用：沒有路徑參數，沒有「看不到的資源」                                                                                                                                                                                                                                                                                                                                                                      |
| 409  | `TASK_CREATE_CONFLICT`          | 同一個人以同一個 `Idempotency-Key` 在 24 小時內再送，內容與第一次不同（S209）；不建立新任務、**不帶**原本那一個任務的 ID。內容不同就一律是它，不論新內容合不合規則                                                                                                                                                                                                                                              |
| 413  | `TASK_CREATE_REQUEST_TOO_LARGE` | 整個請求超過總量上限，讀到超過就停止                                                                                                                                                                                                                                                                                                                                                                            |
| 422  | `VALIDATION_FAILED`             | `Idempotency-Key` 缺少或不是 UUID；`payload` 缺少、重複、不是 JSON 或不符 `TaskCreateFields`（缺欄位、型別不對、未宣告的欄位、超過 schema 的上限）；表單段名稱不認得或段數超過上限；附件檔名不合法。`errors` 逐欄位                                                                                                                                                                                             |
| 500  | `INTERNAL_ERROR`                | 附件存不進共用上傳儲存、寫入或 commit 失敗（含資料庫無法連線）；資料庫與這一批附件一起回到原狀（S206）。網路中斷造成結果不明時，以同一個 `Idempotency-Key` 重送會拿到已建立的那一個（`200`）或照常建立（`201`）                                                                                                                                                                                                 |

另有全站共用的 `405 METHOD_NOT_ALLOWED`、`406 NOT_ACCEPTABLE`（語言協商失敗），依 `error-codes.mdx` §通用碼。

四個新碼的外層訊息（前端不顯示它，畫面文字以 `ui-design.md` 的文案表為準；衝突與換帳號兩句取 clarification Q8、Q6 的定稿，其餘兩句是後端目錄的文字）：

| `code`                          | 訊息鍵                          | zh-TW                                                                                              | en                                                                                                                                                                 |
| :------------------------------ | :------------------------------ | :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TASK_CREATE_INVALID`           | `task.create_invalid`           | 建立任務的內容沒有通過檢查。                                                                       | The task content didn't pass the checks.                                                                                                                           |
| `TASK_CREATE_CONFLICT`          | `task.create_conflict`          | 這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。 | This creation was already submitted with different content, so no new task was created. The earlier submission may have created a task. Check the task list first. |
| `TASK_CREATE_ACCOUNT_MISMATCH`  | `task.create_account_mismatch`  | 你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。                       | You switched accounts in another tab, so the task wasn't created. Reload and try again with the current account.                                                   |
| `TASK_CREATE_REQUEST_TOO_LARGE` | `task.create_request_too_large` | 建立任務的請求太大。                                                                               | The task creation request is too large.                                                                                                                            |

`400` 範例（`Accept-Language: zh-TW`，`Content-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "TASK_CREATE_INVALID",
  "message": "建立任務的內容沒有通過檢查。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "payload.samplingValue",
      "code": "out_of_range",
      "message": "Must be at least 1 and less than datasetRecordCount"
    },
    {
      "location": "body",
      "field": "annotatorAttachments.1",
      "code": "unsupported_format",
      "message": "Attachments must be PDF, PNG, JPEG, WebP or Markdown"
    }
  ],
  "timestamp": "2026-12-16T08:00:00Z",
  "traceId": "8b1f0c2a9e4d4f6b"
}
```

**`CreateProblemCode` 的全部值**：`blank`、`too_long`、`unknown_option`、`duplicate`、`output_outside_category`、`single_selection_exceeded`、`input_count_mismatch`、`not_a_column`、`role_not_allowed`、`too_few_records`、`out_of_range`、`too_many_attachments`、`unsupported_format`、`too_large`；`payload.config` 底下另有 `validate_task_config` 的 `ConfigProblemCode`（`wrong_type`、`required`、`unknown_key`、`unknown_output_type`、`duplicate_output`、`selection_mismatch`、`item_names_invalid`、`source_mismatch`）與片段的 `ProblemCode`（#760、#761 已定，原樣帶出）。新增代碼是純新增，前端遇到不認得的代碼照「建立失敗」處理。

## getTaskCreationOptions（修改）

- **Method / Path**：`GET /api/v1/task-creation-options`
- **模組（tag）**：`task`
- **角色**：不變（平台成員、系統管理員；`task.create`）
- **測試集答案隔離**：無風險，不變：只有平台設定。新加的四個欄位是平台寫的比例與上限，不含資料集、任務或答案。

### Request

不變。

### Response

只列新增的欄位；其餘欄位、形狀與 `Cache-Control: private, no-store`、`Vary: Accept-Language` 都不變。

| 欄位                                  | 型別    | nullable | 說明                                                                                                                                                                                                                                                                |
| :------------------------------------ | :------ | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `categories[].dryRunSampleRatio`      | number  | 否       | 這個大分類的試標比例，大於 0、小於 1（分類 0.12、回歸 0.15、序列 0.15、生成 0.18）。第三步預填抽樣筆數 = 四捨五入（總筆數 × 已選大分類中最高的比例）；畫面不顯示比例（規格 03-02 §啟動設定 第 4–6 條）。來自 `creation_options.json`，前端不寫死比例（Hard Rule 5） |
| `limits.guidelineTextMaxLength`       | integer | 否       | 每段說明的字數上限，以 code point 計（10,000，Q12）                                                                                                                                                                                                                 |
| `limits.guidelineAttachmentsMaxCount` | integer | 否       | 每組附件的個數上限（10，Q12）                                                                                                                                                                                                                                       |
| `limits.guidelineAttachmentMaxBytes`  | integer | 否       | 單一附件的位元組上限（20,971,520，Q12）                                                                                                                                                                                                                             |

```json
{
  "categories": [
    {
      "key": "classification",
      "name": "分類",
      "selection": "single",
      "dryRunSampleRatio": 0.12,
      "outputTypes": ["…不變…"]
    }
  ],
  "limits": {
    "taskNameMaxLength": 100,
    "datasetFileMaxBytes": 209715200,
    "datasetMinRecords": 2,
    "configFileMaxBytes": 1048576,
    "itemNameMaxLength": 100,
    "prefillDistinctValuesMax": 500,
    "guidelineTextMaxLength": 10000,
    "guidelineAttachmentsMaxCount": 10,
    "guidelineAttachmentMaxBytes": 20971520
  }
}
```

（只列 `data` 裡相關的部分；`…不變…` 表示既有內容。）

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

### 錯誤

不變（`401 AUTH_REQUIRED`、`403 PERMISSION_DENIED`、`406`、`500`）。

## 預期的 openapi.json 與前端型別異動

- `backend/openapi.json` 多 `POST /api/v1/tasks`（`createTask`）：header 參數 `Idempotency-Key`（`format: uuid`，必填）與 `X-Expected-Account-Id`（`format: uuid`，選用），`requestBody` 由 `openapi_extra` 描述成 `multipart/form-data`（`payload` 為 `string`、`contentMediaType: application/json`；兩組附件為 `array` of `string`／`binary`）；`201`（`ApiResponse_TaskCreatedData_`，`Location` header）、`200`（同一個 schema）、`400`、`401`、`403`、`409`、`413`、`422` 都宣告 `ErrorResponse`。`TaskCreateFields` 與 `TaskThreadFields` 另以元件登錄，讓前端拿得到型別。
- `TaskCategoryOption` 多 `dryRunSampleRatio`、`TaskCreationLimits` 多三個欄位。
- 前端 `pnpm --filter frontend api:generate` 之後多 `createTask` 與 `useCreateTask`（Orval 設定 `headers: true`，`Idempotency-Key` 是參數）；`payload` 由呼叫端 `JSON.stringify(TaskCreateFields)` 放進表單段。
- 成功後依 [A9](../../../docs/development/rules/api-agent-rules.mdx#a9-server-state-與快取) 以 `getListTasksQueryKey()` 前綴失效任務列表；送出中「建立任務」disabled。

## 與 ui-design 的對齊

| #   | `ui-design.md` 的預期                                                   | 本契約                                                                                                                   | 結論                                                                                                                                                                                                                             |
| :-- | :---------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 預期 `createTask`、`POST`、multipart、重送識別放標頭、不送資料集內容    | 相同：`createTask`、`POST /api/v1/tasks`、multipart、`Idempotency-Key` 標頭、只送總筆數                                  | 一致                                                                                                                                                                                                                             |
| 2   | `201`／`200` 都走成功流程，用回應的任務 ID 前往任務詳情                 | 相同；`data.taskId`                                                                                                      | 一致                                                                                                                                                                                                                             |
| 3   | 成功後 invalidate `getListTasksQueryKey()` 前綴；不 invalidate 建立選項 | 相同                                                                                                                     | 一致                                                                                                                                                                                                                             |
| 4   | 設定檢查沒過時預期平台回 **`422`**，畫面走 U6                           | 規則問題回 **`400 TASK_CREATE_INVALID`**；`422 VALIDATION_FAILED` 只用在 schema 與 multipart 形狀（A7 的 400／422 分界） | **不一致，ui-design 要改**：`TASK_CREATE_INVALID` 而且有一筆 `errors[].field` 以 `payload.config` 開頭 → U6「設定沒過」；`TASK_CREATE_INVALID` 的其他欄位與 `422` → 「建立失敗」（畫面已先擋住，到得了後端表示前後端規則不一致） |
| 5   | 錯誤對照沒有 `413`                                                      | 有 `413 TASK_CREATE_REQUEST_TOO_LARGE`                                                                                   | **ui-design 要補一列**：歸「建立失敗」；畫面依 `limits` 先擋，正常不會出現                                                                                                                                                       |
| 6   | `409`（重送內容不同）                                                   | `409 TASK_CREATE_CONFLICT`                                                                                               | 一致；ui-design 補上錯誤碼名稱                                                                                                                                                                                                   |
| 7   | `403 PERMISSION_DENIED` 留在第四步、`403 CSRF_FAILED` 歸建立失敗        | 相同；兩者以 `code` 區分                                                                                                 | 一致                                                                                                                                                                                                                             |
| 8   | 試標比例的來源待對齊（建立選項加欄位，或前端常數）                      | `categories[].dryRunSampleRatio`                                                                                         | **ui-design 改成讀這個欄位**；不用前端常數（Hard Rule 5：大分類由設定決定）                                                                                                                                                      |
| 9   | 附件個數、大小與說明字數上限待 clarification #12                        | `limits.guidelineTextMaxLength`、`guidelineAttachmentsMaxCount`、`guidelineAttachmentMaxBytes`                           | **ui-design 改成讀 `limits`**；數值由 Q12 定案                                                                                                                                                                                   |
| 10  | 附件格式錯誤通知要指出檔名                                              | 後端的 `errors` 不給檔名，只給組別與序號                                                                                 | 一致：檔名的通知是畫面在選檔時發的，不靠後端；後端擋下時畫面以序號對回自己的清單                                                                                                                                                 |
| 11  | 送出時沒有帳號核對的標頭                                                | 選用的 `X-Expected-Account-Id`，不符時 `403 TASK_CREATE_ACCOUNT_MISMATCH`（Q6）                                          | **ui-design 要補**：進頁時記下帳號、送出時帶上標頭；`TASK_CREATE_ACCOUNT_MISMATCH` → 留在第四步顯示 Q6 的句子（第五種失敗狀態）                                                                                                  |
| 12  | 0 位元組附件的代碼沒定（P5）                                            | `unsupported_format`                                                                                                     | **ui-design 補前端逐檔規則**：0 位元組的檔案在選檔時就當成格式不支援擋下                                                                                                                                                         |

## 部署注意

`createTask` 單一請求上限約 402 MiB（`payload` 2 MiB 加兩組 × 10 個 × 20 MB，Q12）。反向代理的請求大小上限與讀取逾時不得小於它，部署文件的待辦由 planner 列成 task；見 `system-design.md` §部署注意。

## 待決問題

本次沒有待決問題：原本的 A1（另一個分頁換了帳號）已由 clarification Q6 裁定，照上文的 `X-Expected-Account-Id` 與 `TASK_CREATE_ACCOUNT_MISMATCH` 寫。
