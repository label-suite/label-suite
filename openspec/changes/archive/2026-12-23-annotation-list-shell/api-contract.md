# API Contract

三個新的讀取，沒有寫入，沒有改既有的端點，沒有 BREAKING。設計見 `system-design.md`，畫面見 `ui-design.md`。

## 端點總覽

| Method | Path                                                                | operationId           | 模組（tag） | 角色                                 | 異動 |
| :----- | :------------------------------------------------------------------ | :-------------------- | :---------- | :----------------------------------- | :--- |
| GET    | `/api/v1/annotation-tasks`                                          | `listAnnotationTasks` | `task`      | 登入即可；只列自己是標記員或審核員的 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-task`  | `getAnnotationTask`   | `task`      | 路徑上的作用角色：標記員或審核員     | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-items` | `listAnnotationItems` | `task`      | 同上                                 | 新增 |

operationId 由路徑最後一段與回應的形狀算出，和現在的產生函式一致，也不和既有的重複。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                         | 異動 | 摘要                                                       |
| :--------------------------- | :------------------------- | :--- | :--------------------------------------------------------- |
| `error-codes.mdx`            | §task 的標記清單（規劃中） | 新增 | 沒有新的碼；三個端點各回哪些既有的碼，四種情況同一個 `404` |
| `endpoint-authorization.mdx` | §標記清單的端點（規劃中）  | 新增 | 三列：作用角色、對到的 PRD 格、只給自己的，答案：無        |
| 兩份                         | §決策紀錄                  | 新增 | 各一列，標為規劃                                           |

## 共用契約

- **沿用現況**：envelope、cookie 身分、`Cache-Control: private, no-store`。沒有 envelope 的例外。都是 `GET`，沒有 CSRF。
- **語言**：照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功的 `message` 固定是 `Success`、`Content-Language: en`；錯誤的 `message` 依 `Accept-Language`；`errors[].message` 固定英文。畫面只看 `code`。`listAnnotationTasks` 與 `getAnnotationTask` 帶 `Vary: Accept-Language`，因為輸出類型的名稱依請求語言；`listAnnotationItems` 沒有依語言的內容，不帶。
- **分頁**：[A3](../../../../docs/development/rules/api-agent-rules.mdx#a3-分頁) 的七個欄位 `items`、`total`、`limit`、`offset`、`hasMore`、`totalPages`、`nextOffset`；`limit` 預設 20、上限 100，`offset` 預設 0。超過總數回空的 `items`，不是錯誤，`total` 照給；前端據此回第 1 頁。
- **一致**：一個回應裡的全部內容讀自同一個時間點。
- **沒有 `annotatorId`、`reviewerId` 參數**。自己那一份只由登入者決定；送了沒宣告的 query 參數會被忽略，不影響結果。
- **算不出來是 `null`，不是 0**。
- **沒有任何角色看得出哪幾筆屬於測試集**（規格 04-01 §路由上下文與回退 第 13 條、05-03 Q29）：標記員、審核員、兼任專案負責人的人都一樣。回應、篩選、排序與錯誤訊息都沒有這個資訊，也沒有遮蔽的記號。
- **審核員的部分只承諾現在的樣子**：空的一頁與 `null`。看不看得到別人的作答、打不打得開審核，由 #776、#1228、#781 的契約定。沒有「最後動作」的欄位。

### 授權順序

| 順序 | 檢查                                                                                                              | 不成立時                |
| ---: | :---------------------------------------------------------------------------------------------------------------- | :---------------------- |
|    1 | 登入                                                                                                              | `401 AUTH_REQUIRED`     |
|    2 | `taskId` 是 UUID；`actingRole` 是 `annotator` 或 `reviewer`；登入者在這個任務現在有那個角色；任務沒有封存、發布過 | `404 NOT_FOUND`         |
|    3 | 平台開著那個角色自己的格：標記員 `annotation.annotate`、審核員 `annotation.review`                                | `403 PERMISSION_DENIED` |
|    4 | query 的形狀                                                                                                      | `422 VALIDATION_FAILED` |
|    5 | 讀資料的那個時間點再確認一次角色、封存與發布過                                                                    | `404 NOT_FOUND`         |

- 任務不存在、已封存、從沒發布過、沒有那個作用角色：回應除了 `traceId` 與回答的時間 `timestamp` 逐字相同，也不帶送來的值。那個格關掉時，從沒發布過的任務仍是 `404`。
- 有別的角色也不會自動換成它。`project_leader` 是 `404`。

### 共用的型別

`AnnotationWorkStatsData`：標記員自己那一份的工作統計。清單筆數是 0 時整個物件是 `null`。#736 的標記員任務列用同一個來源。

| 欄位                    | 型別    | nullable | 說明                                                                                                           |
| :---------------------- | :------ | :------- | :------------------------------------------------------------------------------------------------------------- |
| `completionRate`        | number  | 否       | 0 到 100，百分比，四捨五入到小數一位；還沒全部送出時最多 99.9（規格 04-01 Q44）。畫面補足一位小數，不再算      |
| `submittedToday`        | integer | 否       | 台北時間今天 00:00 起送出的筆數，只算這一份                                                                    |
| `averageMinutesPerItem` | number  | 是       | 分鐘／筆，到小數一位。`null` 是未知；#771 之前一律 `null`                                                      |
| `allSubmitted`          | boolean | 否       | 全部送出。`true` 時 `completionRate` 一定是 100，徽章是「已完成」；其他情況（含統計是 `null`）徽章是「進行中」 |

`OutputTypeOption`（既有）：`key`、`name`（依請求語言）、`group`（色組），都是 string、不是 `null`。順序是任務設定的順序，讀自最近一次發布凍結的設定。前端不依 `key` 分支。

### 範例的任務

範例是同一個任務的同一刻：台北時間 2026-12-23 10:00，第 1 輪的 R2，王小明是標記員，分到 10 筆：4 筆已送出（3 筆是今天）、1 筆草稿、5 筆待處理。他同時是另一個任務的審核員。

## listAnnotationTasks

- **Method / Path**：`GET /api/v1/annotation-tasks`
- **模組（tag）**：`task`
- **角色**：登入的人。只列他生效的標記員與審核員角色

可以挑的任務，一個任務的一種角色一筆。發布過、沒有封存的才列；退回草稿的也列。不需要也不檢查「檢視任務列表」的權限。

### Request

| 位置  | 欄位     | 型別    | 必填 | 驗證           |
| :---- | :------- | :------ | :--- | :------------- |
| query | `limit`  | integer | 否   | 1–100，預設 20 |
| query | `offset` | integer | 否   | 0 以上，預設 0 |

排序固定：任務最近更新的在前，再依 `taskId` 由大到小；同一個任務的兩筆相鄰，標記員在前。這三個合起來唯一。

### Response

分頁的七個欄位。`total` 算的是筆數，不是任務數。`items` 的一筆（`AnnotationTaskOptionData`）：

| 欄位          | 型別                            | nullable | 說明                                                                                  |
| :------------ | :------------------------------ | :------- | :------------------------------------------------------------------------------------ |
| `taskId`      | string（UUID）                  | 否       | —                                                                                     |
| `taskName`    | string                          | 否       | 只有一個，不分語言                                                                    |
| `actingRole`  | `"annotator"` \| `"reviewer"`   | 否       | 挑這一筆時用的角色。列的鍵是 `taskId` 加它                                            |
| `runType`     | `"dry_run"` \| `"official_run"` | 否       | 任務現在的階段：正式標記中與已完成是 `official_run`，其他是 `dry_run`（退回草稿也是） |
| `outputTypes` | `OutputTypeOption[]`            | 否       | 見上                                                                                  |
| `workStats`   | `AnnotationWorkStatsData`       | 是       | 標記員在 `runType` 那個階段的統計；自己沒有資料時 `null`。**審核員一律 `null`**       |

```json
{
  "items": [
    {
      "taskId": "5b1e7a52-8c0d-4c55-9b1b-2f6f3d0a9e11",
      "taskName": "餐廳評論面向情緒",
      "actingRole": "annotator",
      "runType": "dry_run",
      "outputTypes": [{ "key": "single_label", "name": "Single Label", "group": "single" }],
      "workStats": {
        "completionRate": 40.0,
        "submittedToday": 3,
        "averageMinutesPerItem": null,
        "allSubmitted": false
      }
    },
    {
      "taskId": "0c9a4f7d-21b3-4e0e-8a55-6d5c1b7e4f20",
      "taskName": "客服對話意圖",
      "actingRole": "reviewer",
      "runType": "official_run",
      "outputTypes": [{ "key": "single_label", "name": "Single Label", "group": "single" }],
      "workStats": null
    }
  ],
  "total": 2,
  "limit": 20,
  "offset": 0,
  "hasMore": false,
  "totalPages": 1,
  "nextOffset": null
}
```

### 欄位遮蔽

| 欄位                               | 誰看不到 | 遮蔽後的值                     |
| :--------------------------------- | :------- | :----------------------------- |
| `workStats`                        | 審核員   | `null`                         |
| 沒有角色、已封存、從沒發布過的任務 | 每個人   | 那一筆不在回應裡，`total` 不算 |
| 平台關掉那一格的角色               | 那個角色 | 同上                           |

測試集答案隔離：只有任務名稱、輸出類型與自己的數字；沒有題目、答案、切分或別人的數字。

### 錯誤

| HTTP | `code`              | 觸發條件         |
| :--- | :------------------ | :--------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效 |
| 422  | `VALIDATION_FAILED` | query 的形狀不對 |

沒有 `403`、`404`：一個都沒有就是空的 `items`。

## getAnnotationTask

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-task`
- **模組（tag）**：`task`
- **角色**：標記員、審核員，以路徑上的那一個為準

麵包屑、任務資訊卡與快速入口。

### Request

| 位置  | 欄位         | 型別                            | 必填 | 驗證                                       |
| :---- | :----------- | :------------------------------ | :--- | :----------------------------------------- |
| path  | `taskId`     | string（UUID）                  | 是   | 格式不對回 `404`                           |
| path  | `actingRole` | `"annotator"` \| `"reviewer"`   | 是   | 其他值回 `404`                             |
| query | `runType`    | `"dry_run"` \| `"official_run"` | 是   | 沒有預設；缺值與不認得的值由前端先換成試標 |

### Response

`AnnotationTaskData`：

| 欄位                  | 型別                            | nullable | 說明                                                                                                                                                                                                                                                                                                 |
| :-------------------- | :------------------------------ | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taskId`              | string（UUID）                  | 否       | —                                                                                                                                                                                                                                                                                                    |
| `taskName`            | string                          | 否       | —                                                                                                                                                                                                                                                                                                    |
| `actingRole`          | `"annotator"` \| `"reviewer"`   | 否       | 同路徑                                                                                                                                                                                                                                                                                               |
| `runType`             | `"dry_run"` \| `"official_run"` | 否       | 同請求                                                                                                                                                                                                                                                                                               |
| `outputTypes`         | `OutputTypeOption[]`            | 否       | 見上                                                                                                                                                                                                                                                                                                 |
| `cycleNo`             | integer                         | 是       | 試標：第幾輪；退回草稿時是下一輪。正式標記一律 `null`                                                                                                                                                                                                                                                |
| `roundNo`             | integer                         | 是       | 試標：這一輪最新的回合；還沒有回合時是 1。正式標記一律 `null`                                                                                                                                                                                                                                        |
| `itemCount`           | integer                         | 是       | **標記員**：自己那一份的筆數，不套篩選；沒有是 0。**審核員**：`null`（#776 之前沒有這個數字）                                                                                                                                                                                                        |
| `workStats`           | `AnnotationWorkStatsData`       | 是       | 標記員而且 `itemCount` 大於 0 才有。審核員 `null`                                                                                                                                                                                                                                                    |
| `resumeDatasetItemId` | string（UUID）                  | 是       | **標記員**：「快速繼續」開哪一筆：最後一筆待處理，沒有就最後一筆草稿，再沒有就最後一筆。只在這一份裡找，不受篩選影響；沒有資料是 `null`，按鈕停用（規格 04-01 Q43）。**審核員**：`null`，因為要開哪個審核單位還沒有推導（#776）；「快速審核」照樣可按，留在清單並顯示規格 04-01 第 82 條的標題與說明 |

```json
{
  "taskId": "5b1e7a52-8c0d-4c55-9b1b-2f6f3d0a9e11",
  "taskName": "餐廳評論面向情緒",
  "actingRole": "annotator",
  "runType": "dry_run",
  "outputTypes": [{ "key": "single_label", "name": "Single Label", "group": "single" }],
  "cycleNo": 1,
  "roundNo": 2,
  "itemCount": 10,
  "workStats": {
    "completionRate": 40.0,
    "submittedToday": 3,
    "averageMinutesPerItem": null,
    "allSubmitted": false
  },
  "resumeDatasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43"
}
```

退回草稿的任務，`runType=dry_run`（其他欄位同上）：

```json
{
  "cycleNo": 2,
  "roundNo": 1,
  "itemCount": 0,
  "workStats": null,
  "resumeDatasetItemId": null
}
```

看還沒開始的正式標記：`cycleNo`、`roundNo` 是 `null`，`itemCount` 是 0，其餘同上。不說整個階段有幾筆，也不說何時開始。

### 欄位遮蔽

| 欄位                                            | 標記員   | 審核員     | 沒有作用角色的人 |
| :---------------------------------------------- | :------- | :--------- | :--------------- |
| `itemCount`、`workStats`、`resumeDatasetItemId` | 只有自己 | **`null`** | `404`            |
| 其餘                                            | 看得到   | 看得到     | `404`            |

兼任專案負責人的人，以標記員身分讀到的和其他標記員相同。測試集答案隔離：沒有題目、答案、切分、別人或整個任務的數字；欄位裡沒有「被遮住」的記號。

### 錯誤

| HTTP | `code`              | 觸發條件                                                     |
| :--- | :------------------ | :----------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效                                             |
| 403  | `PERMISSION_DENIED` | 有這個角色、任務發布過，但平台關掉那一格                     |
| 404  | `NOT_FOUND`         | 任務不存在、已封存、從沒發布過、沒有那個作用角色：同一個回應 |
| 422  | `VALIDATION_FAILED` | `runType` 沒帶或不是兩個值之一                               |

## listAnnotationItems

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-items`
- **模組（tag）**：`task`
- **角色**：同 `getAnnotationTask`

標記員自己那一份的一頁。試標是目前這一輪最新的回合，正式標記是目前這一輪的那一次。審核員在 #776 之前一律是空的一頁。

### Request

| 位置  | 欄位         | 型別                                      | 必填 | 驗證                                                       |
| :---- | :----------- | :---------------------------------------- | :--- | :--------------------------------------------------------- |
| path  | `taskId`     | string（UUID）                            | 是   | 格式不對回 `404`                                           |
| path  | `actingRole` | `"annotator"` \| `"reviewer"`             | 是   | 其他值回 `404`                                             |
| query | `runType`    | `"dry_run"` \| `"official_run"`           | 是   | 同上一個端點                                               |
| query | `status`     | `"submitted"` \| `"saved"` \| `"pending"` | 否   | 不帶就是全部；其他值 `422`。審核員送合法的值，結果仍是空的 |
| query | `limit`      | integer                                   | 否   | 1–100，預設 20                                             |
| query | `offset`     | integer                                   | 否   | 0 以上，預設 0                                             |

排序固定：發布時定下的清單順序，在一次執行裡唯一。沒有排序與搜尋的參數；搜尋由 #775 加。

### Response

分頁的七個欄位；`total` 是套篩選之後自己的筆數，沒有篩選時等於 `itemCount`。`items` 的一筆（`AnnotationItemData`）：

| 欄位            | 型別                                      | nullable | 說明                                                                                                                                                                                              |
| :-------------- | :---------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `datasetItemId` | string（UUID）                            | 否       | 平台識別碼：列的鍵，也是進工作區網址的 `sample_id`。不顯示                                                                                                                                        |
| `sampleId`      | string                                    | 否       | ID 欄顯示的字。**同一張清單只有一種**：全部是資料的 `id`，或全部是清單裡的位置（從 1 起算，以字串回傳）。最多 200 個字元（Unicode 碼位），超過時截斷加「…」。不說是哪一種；#1258 之後用同一個函式 |
| `status`        | `"submitted"` \| `"saved"` \| `"pending"` | 否       | 已送出、已儲存、待處理                                                                                                                                                                            |
| `submittedAt`   | string（date-time，UTC）                  | 是       | 送出的時間；只有 `submitted` 才有。草稿的儲存時間不給                                                                                                                                             |

`limit=3` 的第一頁：

```json
{
  "items": [
    {
      "datasetItemId": "1d7b0f3e-6a52-4c1d-8e0f-52b9f7c4a610",
      "sampleId": "ASP-012",
      "status": "submitted",
      "submittedAt": "2026-12-22T08:20:00.000Z"
    },
    {
      "datasetItemId": "a94c2e18-0f7d-4b35-b2c6-7e81d5f3096a",
      "sampleId": "ASP-047",
      "status": "submitted",
      "submittedAt": "2026-12-23T01:05:12.480Z"
    },
    {
      "datasetItemId": "c25f8d90-3b1e-47a6-9d04-e6f2a81b7c35",
      "sampleId": "ASP-003",
      "status": "saved",
      "submittedAt": null
    }
  ],
  "total": 10,
  "limit": 3,
  "offset": 0,
  "hasMore": true,
  "totalPages": 4,
  "nextOffset": 3
}
```

空的一頁（沒有資料、篩不到、審核員、還沒開始的階段都是這個形狀）：`items` 是 `[]`，`total` 0、`hasMore` `false`、`totalPages` 0、`nextOffset` `null`。要分「本來就沒有」與「篩不到」，看 `getAnnotationTask` 的 `itemCount` 是不是 0。

### 欄位遮蔽

| 欄位                                                                      | 誰看不到            | 遮蔽後的值                                    |
| :------------------------------------------------------------------------ | :------------------ | :-------------------------------------------- |
| 資料的 `id`：有任何一個檔案把它列為受保護、用途是輸出，或有任何一筆沒有值 | 每個人              | `sampleId` 每一列都是清單裡的位置，不說明原因 |
| 指派給別人的列、別人的筆數                                                | 標記員              | 不在回應裡，`total` 不算                      |
| 全部的列                                                                  | 審核員（#776 之前） | 空的一頁                                      |

用哪一種對整個資料集版本只決定一次，不逐列判斷。測試集答案隔離：四個欄位之外什麼都沒有；沒有標準答案、切分、測試集標記、受保護的欄位名稱與值、項目內容、作答、來源順序與檔名；每一列的鍵與型別相同；篩選、筆數與順序只依自己的狀態與清單位置。

### 錯誤

同 `getAnnotationTask`；`422` 另含 `status`、`limit`、`offset` 的形狀不對。頁次超過最後一頁不是錯誤。
