# API Contract

本 change 新增任務模組（tag `task`）的四個端點，全部是新增，沒有破壞性變更（**BREAKING**：無；既有端點與前端都不受影響）。前綴一律 `/api/v1`，成功回應包一層 envelope，`204` 無 body。operationId 由 `generate_unique_id_function` 依「動詞加資源」算出，下表的值已對過規則：`GET` 回 `PaginatedResponse` 是 `list`＋複數，其他 `GET` 是 `get`＋單數，`DELETE` 是 `delete`＋單數。

## 共用契約

- **身分**：只認 httpOnly cookie（`get_current_principal`）；`401` 的碼是 `AUTH_REQUIRED`。寫入端點（`deleteTask`）帶著 access cookie 時要過 CSRF：`X-CSRF-Token` 與 CSRF cookie 相同，否則 `403 CSRF_FAILED`。
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功回應的 `message` 固定 `Success`、`Content-Language: en`；錯誤回應的 `message` 依 `Accept-Language`（`en` 或 `zh-TW`，缺少時 `en`），`Content-Language` 標示實際語言；語言協商失敗回 `406 NOT_ACCEPTABLE`；`204` 沒有 body。`listTasks` 與 `getTaskOutputTypeCatalog` 另外用同一個解析出的語言決定「搜尋比對哪一種顯示文字」與「`name` 回哪一種語言」，所以這兩個回應隨語言改變，帶 `Vary: Accept-Language`。
- **快取**：三個讀取端點都回 `Cache-Control: private, no-store`。
- **錯誤外層**：沿用共用的錯誤 envelope（`success: false`、`code`、`message`、`data: null`、`errors`）；訊息不含內部識別碼、堆疊、任務名稱或呼叫者的角色。
- **欄位命名**：JSON 一律 camelCase；大整數與 UUID 以字串回傳；時間是 UTC、毫秒、`Z` 結尾的 ISO 8601 字串（例 `2026-12-09T08:15:30.123Z`）。
- **權限上限**：不超出 PRD §權限矩陣；細節與對到的格見 [`endpoint-authorization.mdx`](../../../docs/diagrams/architecture/endpoint-authorization.mdx)。授權依序是登入者與帳號狀態 → 系統角色 → `task.list.view` 那一格 → 操作本身的條件；每個請求都重新判定、沒有快取。

成功回應範例（`getTaskListAccess`）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": { "canCreateTask": true },
  "timestamp": "2026-12-09T08:15:30.123Z",
  "traceId": "0b1c4f64-7a3e-4a61-9a58-3d3b52f0c8a1"
}
```

## 端點總覽

| Method | Path                               | operationId                | 模組（tag） | 角色                                                                                                   | 異動 |
| :----- | :--------------------------------- | :------------------------- | :---------- | :----------------------------------------------------------------------------------------------------- | :--- |
| GET    | `/api/v1/tasks`                    | `listTasks`                | `task`      | 平台成員（只含自己有效參與的任務）、系統管理員（全部未封存的任務）；兩者都要 `task.list.view` 那一格開 | 新增 |
| GET    | `/api/v1/task-list-access`         | `getTaskListAccess`        | `task`      | 同上                                                                                                   | 新增 |
| GET    | `/api/v1/task-output-type-catalog` | `getTaskOutputTypeCatalog` | `task`      | 同上                                                                                                   | 新增 |
| DELETE | `/api/v1/tasks/{taskId}`           | `deleteTask`               | `task`      | 系統管理員（任何草稿任務）、平台成員中該任務的有效專案負責人（草稿）；也要 `task.list.view` 那一格開   | 新增 |

### 定案說明

| 項目                       | 定案                                                                                                                                                                                                                                                                                   | 理由                                                                                                                                                                                                                                                                                    |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 「新增任務」是否顯示       | 獨立的 `getTaskListAccess`，不併進 `listTasks`                                                                                                                                                                                                                                         | 規格與原型要求列表載入失敗時「新增任務」仍照實顯示（原型 `#param-view-error`）；併進 `listTasks` 的話，列表失敗就沒有這個旗標。併進輸出類型名單也不採：名單讀不到時要降級成只剩「全部輸出類型」（見下），不能連帶讓按鈕消失。兩個旗標與名單各自失敗互不影響。ui-design 的 UI-4 照此定案 |
| 輸出類型名單               | `getTaskOutputTypeCatalog`（ui-design 暫定的 `listTaskOutputTypes` 改名）                                                                                                                                                                                                              | 名單是八筆的平台設定，不分頁；依 operationId 規則，`list` 只用在回 `PaginatedResponse` 的 `GET`，其他 `GET` 是 `get`＋路徑最後一段的單數。路徑最後一段取 `task-output-type-catalog`，名稱才與回應形狀（單一物件）相符，且不必為了湊動詞把八筆名單假裝成分頁                             |
| 輸出類型名單的降級（UI-5） | 名單是啟動時載入的資料檔，載入失敗時服務不啟動；執行中這個端點只會回 `401`、`403`、`406` 與基礎設施的 `5xx`。前端讀不到時的降級沿用 ui-design：篩選器退成只有「全部輸出類型」且停用、標籤退成純文字 key，並**不得**再把網址上的 `output_type` 傳給 `listTasks`（不認得的值會是 `422`） | 規格沒寫，列入「依賴 clarification」                                                                                                                                                                                                                                                    |
| 頁碼跳轉                   | 見 [§分頁與 A3](#分頁與-a3)                                                                                                                                                                                                                                                            | 需要維護者確認                                                                                                                                                                                                                                                                          |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節          | 異動                     | 摘要                                                                                                                                                           |
| :--------------------------- | :---------- | :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §模組專屬碼 | 新增 `task` 一節         | `TASK_DELETE_FORBIDDEN`（`403`）、`TASK_NOT_DRAFT`（`409`）                                                                                                    |
| `error-codes.mdx`            | §通用碼     | 既有碼的端點欄加四個端點 | `NOT_FOUND`（`deleteTask`）、`VALIDATION_FAILED`（`listTasks`、`deleteTask`）、`PERMISSION_DENIED`、`AUTH_REQUIRED`（四個端點）、`CSRF_FAILED`（`deleteTask`） |
| `error-codes.mdx`            | §決策紀錄   | 新增一列                 | 規劃，待實作後依程式校正                                                                                                                                       |
| `endpoint-authorization.mdx` | §端點       | 新增四列                 | 角色、PRD 權限矩陣的格、遮蔽欄位與答案隔離；端點總數 39 → 43                                                                                                   |
| `endpoint-authorization.mdx` | §決策紀錄   | 新增一列                 | 規劃，待實作後依程式校正                                                                                                                                       |

## 分頁與 A3

[A3](../../../docs/development/rules/api-agent-rules.mdx#a3-分頁) 規定列表端點只用 `limit`（預設 20、上限 100）與 `offset`，回七個欄位，且禁止「各模組自選 `page`／`page_size`」與「讓前端自己算下一頁的 offset」。規格 03-01 §排序與分頁第 3 條與 S27 要求頁碼可以直接點、直接跳到第 3 頁，而 ui-design 的網址用 `page`。逐項核對：

| 做法                                                                                                                                                                                                                                        | 對照 A3                                                                                                                                                                                                   | 評估                                                                                          |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| **P1（本契約採用）**：API 維持 `limit`、`offset`，七個欄位不變；網址的 `page` 只是前端的狀態。上一頁、下一頁用回應的 `nextOffset` 與 `offset - limit`；點頁碼 N 時前端以 `(N - 1) × limit` 換算成 `offset`，頁碼總數取自回應的 `totalPages` | **只有「點頁碼直接跳頁」那一步違反 A3 的字面**（前端算 offset）；`limit` 上限、排序尾鍵、空頁行為、七個欄位都符合。不違反 A3 的目的（排序穩定、不重複不漏列），因為 `offset` 仍是伺服器依唯一排序鍵解釋的 | 契約不新增參數，後端與共用的 `PaginatedResponse` 不動；風險是別的列表頁也照樣做時沒有統一約束 |
| P2：`listTasks` 另收 `page`（與 `offset` 擇一）                                                                                                                                                                                             | 違反 A3 禁止「自選 `page`」，也讓兩個參數並存                                                                                                                                                             | 前端不必換算，但每個列表端點的參數集合開始分歧                                                |
| P3：回應多一個每頁起點清單                                                                                                                                                                                                                  | 違反「回應固定七個欄位」                                                                                                                                                                                  | 改動共用契約，影響所有列表端點                                                                |
| P0：不提供頁碼直接跳轉，只有上一頁、下一頁                                                                                                                                                                                                  | 完全符合 A3                                                                                                                                                                                               | **違反規格 03-01 S27**，規格優先，不採                                                        |

結論：採 P1，並把「A3 要不要為頁碼元件開明文例外」列入「依賴 clarification」交給維護者；若維護者改選 P2 或 P3，只影響 `listTasks` 的 Request 與 Response 兩節與共用契約。空頁：`offset` 大於等於 `total` 時回空 `items`、`hasMore: false`，不回 `404`，前端依 Q25 自己停在最後一頁並重新請求。

## listTasks

- **Method / Path**：`GET /api/v1/tasks`
- **模組（tag）**：`task`
- **角色**：平台成員與系統管理員（登入有效）。授權依序：`get_current_principal` → `task.list.view`（平台層，呼叫者系統角色那一格）→ 可見範圍。範圍只由登入者的系統角色與有效任務成員資格決定：平台成員只看到自己有**有效**角色（`membership_status = active`）的任務；系統管理員看到全部；兩者都不含已封存的任務。沒有任何參數能改變範圍。任務角色（專案負責人、審核員、標記員）不是閘門，只影響每列的兩個布林。

### Request

| 位置   | 欄位              | 型別    | 必填 | 驗證                                                                                                |
| :----- | :---------------- | :------ | :--- | :-------------------------------------------------------------------------------------------------- |
| query  | `keyword`         | string  | 否   | 去掉前後空白後最多 200 字；空字串或只有空白視為沒有。比對規則見下                                   |
| query  | `outputType`      | string  | 否   | 必須是 `getTaskOutputTypeCatalog` 回的某個 `key`，否則 `422`                                        |
| query  | `annotationStage` | enum    | 否   | `dry_run`、`official_run`；「未建立清單」不是階段，不能當值                                         |
| query  | `status`          | enum    | 否   | `draft`、`dry_run_in_progress`、`waiting_iaa_confirmation`、`official_run_in_progress`、`completed` |
| query  | `limit`           | integer | 否   | 1 到 100，預設 20（畫面只用 20、50、100）                                                           |
| query  | `offset`          | integer | 否   | 至少 0，預設 0                                                                                      |
| header | `Accept-Language` | string  | 否   | 見共用契約；決定搜尋比對的語言                                                                      |

- **未知參數的政策**：沒宣告的 query 參數被忽略（例如 `userId`、`scope`），不報錯、不影響範圍。
- 網址上無效值「忽略、改用預設」的整理由前端在送出前做；後端收到無效值一律 `422`，不替前端猜。
- `annotationStage` 與 `status` 同時給時取交集，結果可能為空；其餘條件一律 AND。
- **關鍵字比對**（依 clarification 待決問題第 3 條，暫採讀法 A：任務只有一個 `name`）：關鍵字轉小寫後，**逐欄**部分比對、不分大小寫：`name`；狀態的內部值與目前語言的顯示文字；標記階段的內部值與目前語言的顯示文字（含草稿任務的「未建立清單」／`No List Yet`，依設計點 E3）；輸出類型的 `key` 與目前語言的名稱；任何一欄命中即符合。不跨欄接字，不比對更新時間、任務識別碼或另一種語言的文字。顯示文字與規格 03-01 Q31 對照表逐字相同。
- **排序**：固定 `updatedAt` 由新到舊，同值時以任務 `id` 由大到小打破（唯一尾鍵，翻頁不重複不漏列）。
- **範例**：`GET /api/v1/tasks?keyword=draft&status=draft&limit=20&offset=0`，`Accept-Language: en`。

### Response

成功 `200`，envelope 的 `data` 是 `PaginatedResponse<TaskListItem>`：

| 欄位         | 型別             | nullable | 說明                                       |
| :----------- | :--------------- | :------- | :----------------------------------------- |
| `items`      | `TaskListItem[]` | 否       | 這一頁的任務；沒有符合時是空陣列           |
| `total`      | integer          | 否       | 符合條件的總筆數                           |
| `limit`      | integer          | 否       | 實際套用的每頁筆數                         |
| `offset`     | integer          | 否       | 實際套用的偏移量                           |
| `hasMore`    | boolean          | 否       | `offset + limit < total`（由前四者推導）   |
| `totalPages` | integer          | 否       | `ceil(total / limit)`，`total` 為 0 時是 0 |
| `nextOffset` | integer          | 是       | 有下一頁時是 `offset + limit`，否則 `null` |

`TaskListItem`（逐欄 allowlist，不回 ORM）：

| 欄位              | 型別           | nullable | 說明                                                                                                                                        |
| :---------------- | :------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`              | string（UUID） | 否       | 任務識別碼；前往任務詳情與刪除用                                                                                                            |
| `name`            | string         | 否       | 任務名稱，最多 100 字，可重複                                                                                                               |
| `outputTypes`     | string[]       | 否       | 輸出類型的 `key`，依任務設定的順序，至少一個；顯示名稱查 `getTaskOutputTypeCatalog`                                                         |
| `annotationStage` | enum           | 是       | `dry_run`、`official_run`；草稿任務是 `null`（畫面顯示「未建立清單」，那是顯示值不是階段）                                                  |
| `status`          | enum           | 否       | 五個狀態的 key                                                                                                                              |
| `updatedAt`       | string（時間） | 否       | UTC；畫面只顯示到日、依瀏覽者時區                                                                                                           |
| `canDelete`       | boolean        | 否       | 任務是草稿，且呼叫者是系統管理員或該任務的有效專案負責人。只描述呼叫者自己，不受 `task.delete` 那一格影響（暫採，見「依賴 clarification」） |
| `canViewDetail`   | boolean        | 否       | 呼叫者在該任務有有效的專案負責人或審核員角色（暫採，見「依賴 clarification」）；標記員與沒有角色的系統管理員是 `false`                      |

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "7f6c1d0e-3b8a-4c52-9a1e-5d2f0b9e8c41",
        "name": "Sentiment Round 3",
        "outputTypes": ["single_label", "free_text"],
        "annotationStage": null,
        "status": "draft",
        "updatedAt": "2026-12-08T14:02:11.000Z",
        "canDelete": true,
        "canViewDetail": true
      }
    ],
    "total": 1,
    "limit": 20,
    "offset": 0,
    "hasMore": false,
    "totalPages": 1,
    "nextOffset": null
  },
  "timestamp": "2026-12-09T08:15:30.123Z",
  "traceId": "0b1c4f64-7a3e-4a61-9a58-3d3b52f0c8a1"
}
```

### 欄位遮蔽

| 欄位 | 誰看不到                                                                                                 | 遮蔽後的值 |
| :--- | :------------------------------------------------------------------------------------------------------- | :--------- |
| 無   | 無依角色的遮蔽：所有角色的欄位集合相同；平台成員的差別只在範圍（不含別人的任務，連名稱都沒有），不在欄位 | —          |

**測試集答案隔離（Hard Rule 6）**：標記員、審核員與所有角色能到達這個端點，所以逐欄確認：`id`、`name`、`outputTypes`、`annotationStage`、`status`、`updatedAt`、`canDelete`、`canViewDetail` 都是任務本身的資訊或呼叫者自己的權限布林；回應與資料來源（`task`、`task_config_version` 的 `outputs` 路徑、`task_membership`）都沒有標記結果、標準答案、測試集辨識資訊，也不讀 `dataset_item_private`；建立者、成員名單、成員角色、封存人與時間、設定內容（輸出類型以外）一律不回。結論：無風險。

### 錯誤

| HTTP     | 觸發條件                                                                                                                                                                                                                        |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 401      | `AUTH_REQUIRED`：未登入、登入狀態失效或帳號已停用                                                                                                                                                                               |
| 403      | `PERMISSION_DENIED`：呼叫者系統角色的 `task.list.view` 缺列、關閉或矩陣版本列缺漏；任何角色一樣，系統管理員也不豁免；不分原因、不帶 `params`。前端依 Q23、Q27、Q33 處理（帶回儀表板或換成頁籤內的無權限畫面），不顯示成載入失敗 |
| 406      | `NOT_ACCEPTABLE`：`Accept-Language` 沒有任何支援的語言                                                                                                                                                                          |
| 422      | `VALIDATION_FAILED`：`limit`、`offset` 超出範圍、`keyword` 超過 200 字、`outputType` 不在名單、`annotationStage` 或 `status` 不是列舉值；逐欄位在 `errors`                                                                      |
| 503／500 | 資料庫連不上或其他伺服器錯誤：一律是錯誤外層，**絕不回 `200` 與空 `items`**，前端才分得出「載入失敗」與「尚無任務」                                                                                                             |

沒有 `404`（列表沒有「不存在」）、沒有 `409`、沒有 `400`。

## getTaskListAccess

- **Method / Path**：`GET /api/v1/task-list-access`
- **模組（tag）**：`task`
- **角色**：平台成員、系統管理員；`task.list.view` 那一格要開（格關了就是 `403`，整頁本來就進不來）。

### Request

無 path、query 與 body 參數。

### Response

| 欄位            | 型別    | nullable | 說明                                                                                                  |
| :-------------- | :------ | :------- | :---------------------------------------------------------------------------------------------------- |
| `canCreateTask` | boolean | 否       | 呼叫者系統角色在 `task.create` 那一格是否開啟；格關閉、缺列或矩陣版本列缺漏時是 `false`，**不是**拒絕 |

與篩選條件、列表是否讀得到都無關，所以列表載入失敗時前端仍能照實顯示「新增任務」。只回呼叫者自己的那一格，不回別的格、角色或矩陣版本。

### 欄位遮蔽

| 欄位 | 誰看不到       | 遮蔽後的值 |
| :--- | :------------- | :--------- |
| 無   | 無依角色的遮蔽 | —          |

**測試集答案隔離**：無（只有一個權限布林，不讀任務、資料集或答案）。

### 錯誤

| HTTP | 觸發條件                                                     |
| :--- | :----------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                              |
| 403  | `PERMISSION_DENIED`：`task.list.view` 缺列、關閉或版本列缺漏 |
| 406  | `NOT_ACCEPTABLE`                                             |

## getTaskOutputTypeCatalog

- **Method / Path**：`GET /api/v1/task-output-type-catalog`
- **模組（tag）**：`task`
- **角色**：平台成員、系統管理員；`task.list.view` 那一格要開。（03-02 新增任務要用同一份名單時，以那個 change 的閘門另行說明，不在這裡預先放寬。）

### Request

| 位置   | 欄位              | 型別   | 必填 | 驗證                               |
| :----- | :---------------- | :----- | :--- | :--------------------------------- |
| header | `Accept-Language` | string | 否   | 決定 `name` 的語言，規則見共用契約 |

### Response

| 欄位          | 型別                 | nullable | 說明                                                                                                                  |
| :------------ | :------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------- |
| `outputTypes` | `OutputTypeOption[]` | 否       | 平台設定的輸出類型名單，依設定的順序（目前八筆）；筆數與順序來自後端的設定檔，不是前端或程式裡的固定值（Hard Rule 5） |

`OutputTypeOption`：

| 欄位    | 型別   | nullable | 說明                                                                                                                             |
| :------ | :----- | :------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `key`   | string | 否       | 穩定識別，只含小寫字母與底線，例 `entity_recognition`；`listTasks` 的 `outputType` 與 `outputTypes` 用它                         |
| `name`  | string | 否       | 依請求語言的顯示名稱，與規格 03-01 Q31 對照表逐字相同（例 `實體辨識`／`Entity Recognition`）                                     |
| `group` | string | 否       | 標籤顏色分組，設定檔的值，初值沿用原型的分組（`single`、`scoring`、`sequence`、`relation`、`pairs`）；顏色只是輔助，標籤另有文字 |

```json
{
  "data": {
    "outputTypes": [
      { "key": "single_label", "name": "Single Label", "group": "single" },
      { "key": "entity_recognition", "name": "Entity Recognition", "group": "sequence" }
    ]
  }
}
```

（範例只列 `data` 與兩筆；實際八筆，外層與其他端點相同。）

### 欄位遮蔽

| 欄位 | 誰看不到                                         | 遮蔽後的值 |
| :--- | :----------------------------------------------- | :--------- |
| 無   | 無依角色的遮蔽；名單是平台設定，不含任何任務資料 | —          |

**測試集答案隔離**：無（名單只有 key、名稱與分組）。

### 錯誤

| HTTP | 觸發條件                                                                                                                         |
| :--- | :------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                                  |
| 403  | `PERMISSION_DENIED`：`task.list.view` 缺列、關閉或版本列缺漏                                                                     |
| 406  | `NOT_ACCEPTABLE`                                                                                                                 |
| 5xx  | 基礎設施錯誤；名單是啟動時載入的資料檔，載入失敗時服務不啟動，所以執行中沒有「名單讀不到」的應用層錯誤。前端的降級見「定案說明」 |

## deleteTask

- **Method / Path**：`DELETE /api/v1/tasks/{taskId}`
- **模組（tag）**：`task`
- **角色**：系統管理員，或該任務的有效專案負責人（平台成員）。授權依序：登入者 → `task.list.view`（刪除也是「向平台存」的操作，格被關掉時擋下、任務不會被封存）→ 操作條件（見錯誤順序）。系統管理員只看系統角色，不看他在該任務有沒有任務角色；不使用尚未啟用的 `task.delete`（依 clarification 待決問題第 4 條，暫採讀法 A）。
- 語意是「移到封存」：任務資料保留，只記下 `archived_at` 與 `archived_by_user_id`，不真的刪除；平台沒有復原入口。

### Request

| 位置   | 欄位           | 型別           | 必填                      | 驗證                |
| :----- | :------------- | :------------- | :------------------------ | :------------------ |
| path   | `taskId`       | string（UUID） | 是                        | 不是 UUID 回 `422`  |
| header | `X-CSRF-Token` | string         | 是（帶 access cookie 時） | 與 CSRF cookie 相同 |

沒有 body。

### Response

成功 `204`，**無 body**。envelope 的例外，理由：刪除沒有要回的資料，與 api-agent-rules A1 對 `204` 的明文例外一致；前端成功後只需重讀列表。

### 欄位遮蔽

| 欄位 | 誰看不到                                                              | 遮蔽後的值 |
| :--- | :-------------------------------------------------------------------- | :--------- |
| 無   | 沒有 body，也沒有可遮蔽的欄位；錯誤不帶任務名稱、識別碼或呼叫者的角色 | —          |

**測試集答案隔離**：無（不讀標記結果、標準答案或測試集辨識資訊）。

### 錯誤

判定順序固定，後面的不會蓋掉前面的；「不是專案負責人」先於「不是草稿」，所以呼叫者已失去負責人資格而任務又被推進時，回 `403` 而不是 `409`（S61）：

| 順序 |   HTTP   | `code`                                   | 觸發條件                                                                                                                                                                                   |
| :--: | :------: | :--------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|  0   |   401    | `AUTH_REQUIRED`                          | 未登入或登入狀態失效                                                                                                                                                                       |
|  0   |   403    | `CSRF_FAILED`                            | 帶著 access cookie 而 CSRF 驗證不過                                                                                                                                                        |
|  0   |   422    | `VALIDATION_FAILED`                      | `taskId` 不是 UUID                                                                                                                                                                         |
|  1   |   403    | `PERMISSION_DENIED`                      | `task.list.view` 缺列、關閉或版本列缺漏。**碼分得開**：前端靠 `code` 把它顯示成整頁的無權限畫面（Q33），不是「無權限刪除任務」的通知                                                       |
|  2   |   404    | `NOT_FOUND`                              | 任務不存在**或已被移到封存**（例如別人剛封存）；兩者同一個回應，不洩漏哪一種。畫面怎麼顯示見 ui-design UI-3                                                                                |
|  3   |   403    | `TASK_DELETE_FORBIDDEN`                  | 任務存在且未封存，而呼叫者不是系統管理員、也不是該任務的有效專案負責人（例如只是審核員、標記員，或負責人資格剛被移除而仍有別的角色）；任務同時不是草稿時也是這個碼。對應「無權限刪除任務」 |
|  4   |   409    | `TASK_NOT_DRAFT`                         | 呼叫者有權刪除，但任務的狀態不是 `draft`。對應「此任務狀態不允許刪除」                                                                                                                     |
|  —   | 503／500 | `DATABASE_UNAVAILABLE`／`INTERNAL_ERROR` | 資料庫連不上、逾時或 commit 失敗：任務維持原狀（封存只有一個條件式語句，沒有部分寫入），前端顯示「刪除未完成，任務仍在列表上，請重試」；重試安全（已封存時第二次是 `404`）                 |

**E1（待維護者裁定，兩種都寫）**：呼叫者既不是系統管理員、在該任務也沒有任何有效角色（例如剛被移除的成員）時：

- **讀法 X**：順序 3 之前就回 `404 NOT_FOUND`，符合「看不到的資源回 404、不洩漏它存在」；但規格 03-01 S61 要的「無權限刪除任務」得由前端把刪除的 `404` 也顯示成那句通知。
- **讀法 Y**：回 `403 TASK_DELETE_FORBIDDEN`，與 S61 字面一致；代價是剛被移除的成員得知任務仍存在（他剛才才在列表上看過它，洩漏有限）。

實作前不得自行挑選；錯誤碼與前端對應表等 clarification 裁定後再定稿，目前兩種都不影響其餘各列。

## 依賴 clarification

「暫採」都是 system-analysis 建議的讀法 A；標「衝突」的兩種讀法都與規格或規則字面有出入，這裡不自己挑。

| 待決問題                         | 暫採                                      | 契約裡依賴它的地方                                                      | 若改判                                                                    |
| :------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------- | :------------------------------------------------------------------------ |
| 1 落地多少任務資料               | A：最小集合、標記階段由狀態推出           | `annotationStage` 的來源；種子資料                                      | B：回應欄位不變，來源改讀 `task_run`                                      |
| 2 輸出類型來源                   | A：後端設定檔                             | `getTaskOutputTypeCatalog`；`outputType` 的驗證                         | B：端點可省，名單改前端常數（違反 Hard Rule 5 字面）                      |
| 3 任務有無中英兩個名稱           | A：單一 `name`                            | `TaskListItem.name`、關鍵字比對範圍                                     | B：`name` 依語言取值，比對範圍多一欄，牽動 03-02、03-03                   |
| 4 「刪除草稿任務」格是否收窄刪除 | A：不收窄，不使用 `task.delete`           | `canDelete`、`deleteTask` 的授權                                        | B：啟用 `task.delete`，授權改走任務層，順序 3 的判斷與錯誤順序要重排      |
| 5 停用成員是否仍看得到任務       | A：只認 `active`                          | 平台成員的可見範圍                                                      | B：範圍含 `disabled`                                                      |
| 6 「看不了詳情」的判準           | A：只看任務角色                           | `canViewDetail`                                                         | B：還要查 `task.detail.view` 的任務層格，需新增 `Authorizer` 的任務層查詢 |
| 11 查詢條件名稱                  | A：沿用原型名稱                           | `keyword`、`outputType`、`annotationStage`、`status`、`limit`、`offset` | B：名稱由規格定，只改 Request 表                                          |
| 13 刪除寫稽核                    | A：不寫                                   | `deleteTask` 只有一個 `UPDATE`                                          | B：登錄 `task.archived` 稽核動作，同一交易寫入，回應不變                  |
| E1（衝突）                       | 兩種都寫                                  | `deleteTask` 的 `404` 與 `403` 邊界                                     | 見 `deleteTask` §錯誤                                                     |
| E2（衝突）                       | P1：`limit`／`offset`，頁碼跳轉由前端換算 | 「分頁與 A3」整節                                                       | P2、P3 改 `listTasks` 的 Request 與 Response                              |
| E3                               | 關鍵字也比對「未建立清單」                | `listTasks` 的比對規則                                                  | 不比：草稿只能用狀態文字搜到                                              |
| E4                               | 搜尋語言取自 `Accept-Language`，帶 `Vary` | `listTasks`、`getTaskOutputTypeCatalog` 的語言                          | 明確的語言參數：Request 多一欄，回應可快取                                |
| E5                               | `DELETE` 加 `204`，語意是封存             | `deleteTask` 的 method 與回應                                           | 改成 `POST` 的封存動作（需對照 A1 的動詞規則）                            |
| UI-3                             | `404` 時前端當成「刪除未完成」並重讀      | `deleteTask` 的 `404`                                                   | 另訂文案                                                                  |
| UI-5                             | 名單讀不到時降級，不擋整頁                | `getTaskOutputTypeCatalog` 的失敗處理                                   | 改成整頁載入失敗                                                          |

其餘 7、8、9、10、12、14 是前端行為或驗收歸屬，契約無差異（後端只回 UTC 時間戳，日期格式與時區由前端處理）。

## 與 ui-design 對不上、需要 ui-ux 同步的地方

| #   | ui-design 現在寫的                                  | 本契約定案                                                                                                                                                              | 需要做的同步                                                                      |
| :-- | :-------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| 1   | `listTaskOutputTypes`                               | `getTaskOutputTypeCatalog`，`GET /api/v1/task-output-type-catalog`，回 `{ outputTypes: [{ key, name, group }] }`                                                        | §資料來源與 hooks 名稱改成 `useGetTaskOutputTypeCatalog`                          |
| 2   | `getTaskListAccess`（暫定）                         | 保留，路徑 `GET /api/v1/task-list-access`，回 `{ canCreateTask }`；不併進 `listTasks`，UI-4 結案                                                                        | 去掉「若併進 `listTasks`」的備案文字                                              |
| 3   | 查詢參數 `output_type`、`run_stage`、`page`（網址） | 網址維持原樣由前端保管；API 參數是 camelCase：`outputType`、`annotationStage`、`limit`、`offset`；前端要把 `page` 換成 `offset = (page - 1) × limit`（見「分頁與 A3」） | `use-task-list-params.ts` 與 `listTasks` 呼叫處做對應；工作頁籤同一性仍用網址參數 |
| 4   | 暫定錯誤碼 `TASK_NOT_DRAFT`                         | 沿用同名 `TASK_NOT_DRAFT`（`409`）；`TASK_DELETE_FORBIDDEN`（`403`）也沿用；兩者與 `PERMISSION_DENIED`（`403`）靠 `code` 分，不靠 HTTP 狀態                             | 無需改名，把「暫定」拿掉                                                          |
| 5   | 刪除遇 `404` 當成「刪除未完成」並重讀（UI-3）       | 契約確認 `deleteTask` 的 `404` 涵蓋「不存在」與「已封存」，且 E1 讀法 X 下沒有角色的人也可能收到 `404`                                                                  | 維持暫採，E1 裁定後再確認文案                                                     |
| 6   | 無效網址值一律忽略                                  | 後端對無效值回 `422`，所以前端必須在送出前自己整理；`outputType` 是否有效要靠名單，名單讀不到時不得傳 `output_type`                                                     | `use-task-list.ts` 在名單就緒（或降級）之後才送第一個 `listTasks`                 |
| 7   | 搜尋比對目前語言                                    | 語言取自 `Accept-Language`（HTTP 邊界已送）；查詢鍵含語言，語言切換要重查；`keyword` 前後空白由前端去掉，最多 200 字                                                    | 輸入框加長度上限或截斷                                                            |
| 8   | 「輸出類型標籤」「狀態」「標記階段」文字            | 列表只回 key；輸出類型名稱查名單，狀態與標記階段的文字在前端語系檔（Q31 對照表），`annotationStage` 為 `null` 時顯示「未建立清單」                                      | 確認語系檔鍵                                                                      |
| 9   | 每列「可刪除」「可看詳情」旗標                      | 欄位名定為 `canDelete`、`canViewDetail`                                                                                                                                 | 依此取名                                                                          |
| 10  | 列表失權時清掉整組 `listTasks` 快取                 | 四個端點都可能回 `403 PERMISSION_DENIED`（格被關），`getTaskListAccess` 與名單也要一起收成失權                                                                          | 失權判斷不要只看 `listTasks`                                                      |
