# API Contract

本 change 只新增一個端點：新增任務第一步進頁時讀建立選項，同時當作「建立新任務」那一格的進頁判斷。資料集在瀏覽器讀取與檢查，建立任務之前不送到後端，所以第一步沒有上傳端點（理由見 `system-design.md` §為什麼資料集不送到後端）。建立任務的端點屬 #762。

## 端點總覽

| Method | Path                            | operationId              | 模組（tag） | 角色                                                           | 異動 |
| :----- | :------------------------------ | :----------------------- | :---------- | :------------------------------------------------------------- | :--- |
| GET    | `/api/v1/task-creation-options` | `getTaskCreationOptions` | `task`      | 平台成員、系統管理員（「建立新任務」那一格開著）；不看任務角色 | 新增 |

operationId 的核對：

- `generate_operation_id`（`app/core/openapi.py`）取 `/api/v1` 之後最後一個非參數段 `task-creation-options`，轉成 PascalCase；`GET` 而且回傳註記不是 `ApiResponse[PaginatedResponse[...]]`，動詞是 `get`；最後一個字 `options` 在不規則表裡，單數仍是 `options`。結果是 `getTaskCreationOptions`，不手寫、不覆寫
- `backend/openapi.json` 目前沒有 `getTaskCreationOptions`，也沒有 `/api/v1/task-creation-options`；與既有的 `getTaskListAccess`、`getTaskOutputTypeCatalog`、`getDashboardEntryAccess` 都不同名。`assert_unique_operation_ids` 會在匯出時再擋一次
- 不是 BREAKING：只新增端點，既有端點的路徑、欄位與錯誤都不變

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動     | 摘要                                                                                                                                                                 |
| :--------------------------- | :-------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `endpoint-authorization.mdx` | §端點     | 修改     | 開頭的端點總數 43 → 44、任務模組四個 → 五個，並說明 `getTaskCreationOptions` 掛 `task.create`                                                                        |
| `endpoint-authorization.mdx` | §端點     | 新增一列 | `getTaskCreationOptions`（規劃中）：放行平台成員與系統管理員、不檢查任務成員身分、`task.create` 對到 PRD「03 新增任務」兩格 `C`、沒有遮蔽、只回平台設定              |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增一列 | 2026-12-12，規劃，待實作後依程式校正                                                                                                                                 |
| `error-codes.mdx`            | §通用碼   | 修改     | `AUTH_REQUIRED`、`PERMISSION_DENIED` 的端點欄加 `getTaskCreationOptions`；`NOT_ACCEPTABLE`、`METHOD_NOT_ALLOWED`、`INTERNAL_ERROR` 本來就寫每個 `/api/v1` 端點，不改 |
| `error-codes.mdx`            | §決策紀錄 | 新增一列 | 2026-12-12，規劃，待實作後依程式校正；沒有新的錯誤碼                                                                                                                 |

`endpoint-authorization.mdx` 新增那一列沒有超出 PRD §權限矩陣：只用「03 新增任務」，兩個系統角色在 PRD 都是 `C`。

## getTaskCreationOptions

- **Method / Path**：`GET /api/v1/task-creation-options`
- **模組（tag）**：`task`
- **角色**：
  - 授權依賴 `require_permission(task.create)`：先以 httpOnly cookie 確認登入與帳號狀態，角色取自資料庫；再看呼叫者系統角色在「建立新任務」那一格，與 PRD 上限取交集。平台成員與系統管理員（含 Seeder 管理員）那一格開著才放行
  - 任務角色（專案負責人、審核員、標記員）不給也不擋：這一頁在任務存在之前使用，不讀任務成員身分（03-02 §使用角色）
  - 權限每一次請求都重看，不快取；前端每次掛載這一頁（含切回已開著的頁籤）都重打一次（§卡控機制、07-02-S28）
- **用途**：第一步三組選擇的內容、自動猜測輸入欄位的規則與三個上限；拿到 `200` 才顯示精靈，`403` 時前端帶回任務列表顯示「無權限建立任務」（這次才到達），或在已開著的頁籤內顯示「無法開啟新增任務」（決議 6）

### Request

| 位置   | 欄位              | 型別   | 必填 | 驗證                                                                                                                                                        |
| :----- | :---------------- | :----- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header | `Accept-Language` | string | 否   | 依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工) 協商 `en` 或 `zh-TW`；缺少或空白時為 `en`；協商失敗回 `406` |
| cookie | access token      | —      | 是   | httpOnly cookie；不收 `Authorization` header                                                                                                                |

- 沒有 path、query 或 body。未宣告的 query 參數一律忽略、不影響結果（A2）
- `GET` 不經 CSRF 驗證

### Response

成功 `200`，包一層 envelope；外層 `message` 與 `Content-Language` 依 A8 固定為 `Success`、`en`。`data` 是 `TaskCreationOptionsData`，裡面的名稱隨請求語言（`zh-TW` 或 `en`），其餘值不隨語言改變。

回應標頭：

| 標頭            | 值                  | 理由                                             |
| :-------------- | :------------------ | :----------------------------------------------- |
| `Cache-Control` | `private, no-store` | 回應依呼叫者的權限而定，不得被快取後拿來判斷權限 |
| `Vary`          | `Accept-Language`   | 名稱隨請求語言改變                               |

`TaskCreationOptionsData`：

| 欄位             | 型別                    | nullable | 說明                                                                   |
| :--------------- | :---------------------- | :------- | :--------------------------------------------------------------------- |
| `categories`     | `TaskCategoryOption[]`  | 否       | 大分類，依設定順序（分類、回歸、序列、生成）；至少一個                 |
| `inputTypes`     | `TaskInputTypeOption[]` | 否       | 輸入類型，依設定順序（單一項目、項目對）；至少一個；互斥單選由前端處理 |
| `autoInputGuess` | `TaskAutoInputGuess`    | 否       | 自動猜測輸入欄位的規則                                                 |
| `limits`         | `TaskCreationLimits`    | 否       | 三個上限常數                                                           |

`TaskCategoryOption`：

| 欄位          | 型別                       | nullable | 說明                                                                                                            |
| :------------ | :------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------- |
| `key`         | string                     | 否       | 小寫字母與底線，例 `classification`；畫面與前端狀態只存它                                                       |
| `name`        | string                     | 否       | 請求語言的名稱，例 `分類`、`Classification`；不帶英文括註                                                       |
| `selection`   | `"single"` \| `"multiple"` | 否       | 這個大分類底下輸出類型的選擇方式：`single` 同組互斥單選，`multiple` 可多選（§選這個任務要產出什麼 第 4、10 條） |
| `outputTypes` | `TaskCreationOutputType[]` | 否       | 底下的輸出類型，依設定順序；至少一個。每一種輸出類型只出現在一個大分類裡                                        |

`TaskCreationOutputType`：

| 欄位   | 型別   | nullable | 說明                                                                              |
| :----- | :----- | :------- | :-------------------------------------------------------------------------------- |
| `key`  | string | 否       | 輸出類型名單的 key，例 `entity_recognition`；與 `getTaskOutputTypeCatalog` 同一組 |
| `name` | string | 否       | 名單裡這個 key 在請求語言的名稱，例 `實體辨識`、`Entity Recognition`              |

不帶輸出類型名單的 `group`：它是任務列表的標籤分組，不是大分類。

`TaskInputTypeOption`：

| 欄位              | 型別    | nullable | 說明                                                           |
| :---------------- | :------ | :------- | :------------------------------------------------------------- |
| `key`             | string  | 否       | `single_item` 或 `item_pair`，與任務設定的 `input_type` 同值   |
| `name`            | string  | 否       | 例 `單一項目`、`Single item`                                   |
| `inputFieldCount` | integer | 否       | 這種輸入類型要恰好幾個輸入欄位（單一項目 1、項目對 2）；正整數 |

`TaskAutoInputGuess`：

| 欄位                    | 型別     | nullable | 說明                                                                                                    |
| :---------------------- | :------- | :------- | :------------------------------------------------------------------------------------------------------ |
| `cues`                  | string[] | 否       | 線索詞，小寫、不重複、非空，依設定順序；欄名（不分大小寫）包含任一個就命中（§自動猜測輸入欄位 第 1 條） |
| `limitWithoutInputType` | integer  | 否       | 還沒選輸入類型時最多猜幾個輸入欄位（1）；選了之後上限是那個輸入類型的 `inputFieldCount`                 |

只用來猜輸入；背景與輸出永遠不猜，所以沒有對應的欄位（Q15）。

`TaskCreationLimits`：

| 欄位                  | 型別    | nullable | 說明                                                                                   |
| :-------------------- | :------ | :------- | :------------------------------------------------------------------------------------- |
| `taskNameMaxLength`   | integer | 否       | 任務名稱的字數上限（100）                                                              |
| `datasetFileMaxBytes` | integer | 否       | 單一資料集檔案的位元組上限，`209715200`（`200 * 1024 * 1024`）；大於它就擋下那一個檔案 |
| `datasetMinRecords`   | integer | 否       | 合併後資料集最少要幾筆（2）                                                            |

三個值都在 JavaScript 的安全整數範圍內，以 JSON number 回傳。建立任務的端點（#762）重驗時用同一份常數。

範例（`Accept-Language: zh-TW`）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "categories": [
      {
        "key": "classification",
        "name": "分類",
        "selection": "single",
        "outputTypes": [
          { "key": "single_label", "name": "單一標籤" },
          { "key": "multi_label", "name": "多標籤" }
        ]
      },
      {
        "key": "regression",
        "name": "回歸",
        "selection": "single",
        "outputTypes": [
          { "key": "single_dimension", "name": "單維度" },
          { "key": "multi_dimension", "name": "多維度" }
        ]
      },
      {
        "key": "sequence",
        "name": "序列",
        "selection": "multiple",
        "outputTypes": [
          { "key": "sequence_tagging", "name": "序列標註" },
          { "key": "entity_recognition", "name": "實體辨識" },
          { "key": "relation_identification", "name": "關係識別" }
        ]
      },
      {
        "key": "generation",
        "name": "生成",
        "selection": "multiple",
        "outputTypes": [{ "key": "free_text", "name": "自由文字" }]
      }
    ],
    "inputTypes": [
      { "key": "single_item", "name": "單一項目", "inputFieldCount": 1 },
      { "key": "item_pair", "name": "項目對", "inputFieldCount": 2 }
    ],
    "autoInputGuess": {
      "cues": ["text", "content", "sentence", "passage", "document", "body", "context"],
      "limitWithoutInputType": 1
    },
    "limits": {
      "taskNameMaxLength": 100,
      "datasetFileMaxBytes": 209715200,
      "datasetMinRecords": 2
    }
  },
  "timestamp": "2026-12-12T08:00:00Z",
  "traceId": "0f8e7c1a2b3d4e5f6a7b8c9d0e1f2a3b"
}
```

`Accept-Language: en` 時 `message` 與 `Content-Language` 不變，名稱換成 `Classification`、`Regression`、`Sequence`、`Generation`、`Single item`、`Item pair`，輸出類型用名單的英文（例 `Single Label`、`Entity Recognition`、`Free Text`）。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

回應只有平台設定與常數，不帶任何使用者、任務、資料集或權限矩陣的內容。

**測試集答案隔離**：無風險。這個端點不讀資料集、標準答案或任何受保護紀錄，回應只有設定。標記員能不能呼叫只看他的系統角色那一格，呼叫得到也只拿到同一份設定。資料集在建立任務之前不送到後端，所以第一步沒有任何一條讀原始資料的後端管道（Hard Rule 6；05-03 §匯入前的預覽只屬於匯入前）。

### 錯誤

錯誤外層的 `message` 依 A8 隨 `Accept-Language`；訊息不含權限鍵、角色、內部識別碼或堆疊。

| HTTP | code                 | 觸發條件                                                                                             |
| :--- | :------------------- | :--------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`      | 沒有 access cookie、token 驗不過或過期，或帳號已停用或刪除                                           |
| 403  | `PERMISSION_DENIED`  | 呼叫者系統角色的「建立新任務」那一格關閉、缺列，或矩陣版本列缺漏；與「檢視任務列表」那一格開或關無關 |
| 405  | `METHOD_NOT_ALLOWED` | 用 `GET` 以外的 method 呼叫這個路徑                                                                  |
| 406  | `NOT_ACCEPTABLE`     | `Accept-Language` 協商失敗（例如只接受不支援的語言，或 `en`、`zh-TW` 都是 `q=0`）                    |
| 500  | `INTERNAL_ERROR`     | 讀權限矩陣失敗或其他未預期的錯誤；不把它當成「沒有權限」                                             |

沒有 `400`、`404`、`409`、`422`：沒有路徑參數、沒有 body、沒有要驗的 query，也沒有狀態。設定檔不合規則時服務在啟動時就失敗，不會在請求時回錯誤。

## 預期的 openapi.json 與前端型別異動

由實作那一組重新匯出與產生，不手寫：

- `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`：
  - 新路徑 `/api/v1/task-creation-options`，`get`，`operationId: getTaskCreationOptions`，`tags: ["task"]`
  - `200` 的 schema 是 `TaskCreationOptionsDataResponse`（`ApiResponse[TaskCreationOptionsData]` 依標題改名），帶 `Cache-Control`、`Vary` 兩個回應標頭的說明；`401`、`403` 是 `ErrorResponse`
  - 新元件：`TaskCreationOptionsData`、`TaskCategoryOption`、`TaskCreationOutputType`、`TaskInputTypeOption`、`TaskAutoInputGuess`、`TaskCreationLimits`、`TaskCreationOptionsDataResponse`；`selection` 是 `enum: ["single", "multiple"]`
  - 既有路徑與元件不變
- `frontend/src/api/generated/`：`pnpm --filter frontend api:generate` 多出上面這些型別與 `getTaskCreationOptions` 的呼叫；前端只經這份產生的 client 呼叫（A6），不另寫型別

## 與 ui-design 的對齊

`ui-design.md` §資料來源 的「待對齊」已核對，欄位名一致，ui-design 不必改：

| ui-design 用到的                 | 本契約                                                                 |
| :------------------------------- | :--------------------------------------------------------------------- |
| `categories`、`inputTypes`       | `data.categories`、`data.inputTypes`                                   |
| 大分類的單選或多選               | `categories[].selection`（`single`、`multiple`）                       |
| 大分類底下的輸出類型             | `categories[].outputTypes[]`（`key`、`name`）                          |
| `inputTypes[].inputFieldCount`   | 同名                                                                   |
| `autoInputGuess`（線索詞與上限） | `autoInputGuess.cues`、`autoInputGuess.limitWithoutInputType`          |
| `limits` 的三個值                | `limits.taskNameMaxLength`、`datasetFileMaxBytes`、`datasetMinRecords` |
| 進頁與切回時的權限判斷           | `200` 進精靈；`403 PERMISSION_DENIED` 依決議 6 處理                    |
