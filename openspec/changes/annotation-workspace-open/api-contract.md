# API Contract

三個新的讀取，沒有寫入，沒有改既有的端點，沒有 BREAKING。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。規格以 `origin/docs/spec-workspace-open`（#1281）為準。

用詞：**自己那一份**是登入者以標記員身分在一次執行裡受派、沒有被排除的那些筆；**那一次執行**，試標是目前這一輪最新的回合，正式標記是目前這一輪的那一次；**佇列位置**是在自己那一份裡排第幾，從 1 起算。

## 端點總覽

| Method | Path                                                                                          | operationId                    | 模組（tag） | 角色                         | 異動 |
| :----- | :-------------------------------------------------------------------------------------------- | :----------------------------- | :---------- | :--------------------------- | :--- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`                       | `getAnnotationWorkspace`       | `task`      | 路徑上的作用角色：只有標記員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items`                 | `listAnnotationWorkspaceItems` | `task`      | 同上                         | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}` | `getAnnotationWorkspaceItem`   | `task`      | 同上                         | 新增 |

operationId 由路徑最後一段與回應的形狀算出，不和既有的、也不和 #773 的重複。審核員由 #1228 決定加進這三個還是另開端點。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                           | 異動 | 摘要                                                         |
| :--------------------------- | :--------------------------- | :--- | :----------------------------------------------------------- |
| `error-codes.mdx`            | §task 的標記工作區（規劃中） | 新增 | 沒有新的碼；看不到任務與不是自己的那一筆是同一個 `NOT_FOUND` |
| `endpoint-authorization.mdx` | §標記工作區的端點（規劃中）  | 新增 | 三列：作用角色、對到的 PRD 格、只給自己的、答案：無          |
| 兩份                         | §決策紀錄                    | 新增 | 各一列，標為規劃                                             |

## 共用契約

- **沿用現況**：envelope、cookie 身分。沒有 envelope 的例外。都是 `GET`，沒有 CSRF。
- **標頭**：`Cache-Control: private, no-store`，沒有 `ETag`。`getAnnotationWorkspace`（輸出類型的名稱）與 `listAnnotationWorkspaceItems`（「N 筆資料」這類摘要）帶 `Vary: Accept-Language`；`getAnnotationWorkspaceItem` 沒有依語言的內容，不帶。
- **語言**：照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功的 `message` 固定是 `Success`、`Content-Language: en`；錯誤的 `message` 依 `Accept-Language`。畫面只看 `code`。
- **一致**：一個回應裡的內容讀自同一個時間點。三個回應之間不保證，見[§畫面怎麼處理每一種回應](#畫面怎麼處理每一種回應)。
- **沒有 `annotatorId`、`reviewerId` 參數**，也沒有回合、說明版本或組別的參數。沒宣告的 query 參數會被忽略，不影響結果。
- **讀取不留下任何紀錄**，伺服器不把它當成「他打開了這一筆」。

### 路徑與 `runType`

三個端點相同。

| 位置  | 欄位         | 型別                            | 必填 | 驗證                                                       |
| :---- | :----------- | :------------------------------ | :--- | :--------------------------------------------------------- |
| path  | `taskId`     | string（UUID）                  | 是   | 格式不對回 `404`                                           |
| path  | `actingRole` | `"annotator"`                   | 是   | 其他值（含 `reviewer`、`project_leader`）回 `404`          |
| query | `runType`    | `"dry_run"` \| `"official_run"` | 是   | 沒有預設；缺值與不認得的值由前端先換成試標。不合法回 `422` |

### 授權順序

| 順序 | 檢查                                                                                                      | 不成立時                |
| ---: | :-------------------------------------------------------------------------------------------------------- | :---------------------- |
|    1 | 登入                                                                                                      | `401 AUTH_REQUIRED`     |
|    2 | `taskId` 是 UUID；`actingRole` 是 `annotator`；登入者在這個任務**現在**有標記員身分；任務沒有封存、發布過 | `404 NOT_FOUND`         |
|    3 | 平台開著標記員的 `annotation.annotate`                                                                    | `403 PERMISSION_DENIED` |
|    4 | query 的形狀                                                                                              | `422 VALIDATION_FAILED` |
|    5 | 讀資料的那個時間點再確認一次第 2 步                                                                       | `404 NOT_FOUND`         |
|    6 | 只有 `getAnnotationWorkspaceItem`：那一筆在自己那一份裡                                                   | `404 NOT_FOUND`         |

- 所有的 `404` 除了追蹤編號與時間逐字相同，不帶送來的值，也不說原因。
- 那個格關掉時，從沒發布過的任務仍是 `404`。
- 有別的角色也不會自動換成它，也不會多給任何東西。

### 錯誤

三個端點都只有既有的碼。

| HTTP | `code`              | 觸發條件                                                                                                                                                         |
| :--- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效                                                                                                                                                 |
| 403  | `PERMISSION_DENIED` | 有標記員身分、任務發布過，但平台關掉那一格                                                                                                                       |
| 404  | `NOT_FOUND`         | 任務不存在、已封存、從沒發布過、作用角色不是標記員、他沒有標記員身分。`getAnnotationWorkspaceItem` 另含：那一筆不存在、是別人的、是別的回合的、被排除、不是 UUID |
| 422  | `VALIDATION_FAILED` | `runType` 沒帶或不是兩個值之一；`limit`、`offset` 的形狀不對                                                                                                     |

不是錯誤、回 `200` 的：自己一筆都沒有；`getAnnotationWorkspace` 收到的那一筆不是自己的或格式不對；頁次超過最後一頁；輸出類型是空的。

## getAnnotationWorkspace

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`
- **模組（tag）**：`task`
- **角色**：標記員

整頁的外框：進不進得來、麵包屑、進度、操作指引，以及實際要開哪一筆。

### Request

[§路徑與 `runType`](#路徑與-runtype)，加上：

| 位置  | 欄位            | 型別   | 必填 | 驗證                                                                                     |
| :---- | :-------------- | :----- | :--- | :--------------------------------------------------------------------------------------- |
| query | `datasetItemId` | string | 否   | 網址的 `sample_id`，原樣送。任何值都收，不回 `422`；不是自己的那一筆時，等於沒有帶這個值 |

### Response

`AnnotationWorkspaceData`：

| 欄位             | 型別                                           | nullable | 說明                                                                                                                                                  |
| :--------------- | :--------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taskName`       | string                                         | 否       | 只有一個，不分語言                                                                                                                                    |
| `outputTypes`    | `OutputTypeOption[]`（既有）                   | 否       | `key`、`name`（依請求語言）、`group`；依那一輪凍結的設定的順序。**空陣列**就是任務設定不完整（04-02-S05）。前端不依 `key` 分支                        |
| `itemCount`      | integer                                        | 否       | 自己那一份的筆數，和 `getAnnotationTask.itemCount` 同一個來源。沒有是 0                                                                               |
| `submittedCount` | integer                                        | 否       | 其中已送出的                                                                                                                                          |
| `guidelineText`  | string                                         | 否       | 那一次執行釘住的版本裡，標記員那一組的說明內容，純文字、保留換行。沒有填、或 `itemCount` 是 0 時是空字串。最多 10,000 個字元                          |
| `currentItem`    | `{ datasetItemId: string, position: integer }` | 是       | 要開的那一筆：帶來的那一筆是自己的就是它，否則是自己的第一筆。`null` 只在 `itemCount` 是 0 時出現。**換過了也沒有旗標或原因**，前端拿它和網址比就知道 |

標記階段不回，用請求的 `runType`。

```json
{
  "taskName": "餐廳評論面向情緒",
  "outputTypes": [{ "key": "single_label", "name": "Single Label", "group": "single" }],
  "itemCount": 10,
  "submittedCount": 4,
  "guidelineText": "先讀完整則評論，再判斷。\n同一則提到兩種面向時，以主要面向為準。",
  "currentItem": {
    "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
    "position": 10
  }
}
```

自己一筆都沒有（沒有分到、退回草稿、正式標記還沒開始都是這個形狀）：

```json
{
  "taskName": "餐廳評論面向情緒",
  "outputTypes": [{ "key": "single_label", "name": "Single Label", "group": "single" }],
  "itemCount": 0,
  "submittedCount": 0,
  "guidelineText": "",
  "currentItem": null
}
```

### 欄位遮蔽

| 欄位                                     | 誰看不到 | 遮蔽後的值                       |
| :--------------------------------------- | :------- | :------------------------------- |
| 審核員那一組的說明、其他版本、說明檔案   | 標記員   | 不在回應裡，也不說有             |
| 整個回合與資料集的筆數、別人的筆數與進度 | 標記員   | 不在回應裡                       |
| 帶來的那一筆為什麼沒有用                 | 標記員   | 不說；`currentItem` 直接是第一筆 |

測試集答案隔離：任務名稱、輸出類型、自己的筆數與指引，沒有題目、答案、切分或別人的東西。

### 錯誤

[§錯誤](#錯誤)。

## listAnnotationWorkspaceItems

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items`
- **模組（tag）**：`task`
- **角色**：標記員

左欄的一頁，也是「上一筆」「下一筆」的唯一來源。

### Request

[§路徑與 `runType`](#路徑與-runtype)，加上：

| 位置  | 欄位     | 型別    | 必填 | 驗證                                                                         |
| :---- | :------- | :------ | :--- | :--------------------------------------------------------------------------- |
| query | `limit`  | integer | 否   | 1–100，預設 20；畫面固定送 50，和網址上清單的 `limit` 無關                   |
| query | `offset` | integer | 否   | 0 以上，預設 0。某一筆所在的那一頁是 `floor((position - 1) / limit) * limit` |

排序固定：發布時定下的清單順序，在一次執行裡唯一。沒有排序、篩選與搜尋的參數。

### Response

分頁照 [A3](../../../docs/development/rules/api-agent-rules.mdx#a3-分頁) 的七個欄位；`total` 等於 `itemCount`。`items` 的一筆（`AnnotationWorkspaceItemData`）：

| 欄位            | 型別                                      | nullable | 說明                                                                                                                                                                                                 |
| :-------------- | :---------------------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `datasetItemId` | string（UUID）                            | 否       | 平台識別碼：列的鍵，也是網址的 `sample_id`。不顯示                                                                                                                                                   |
| `position`      | integer                                   | 否       | 佇列位置，一定等於 `offset` 加這一頁的第幾列。**不是**標記清單的列號                                                                                                                                 |
| `status`        | `"submitted"` \| `"saved"` \| `"pending"` | 否       | 已送出、已儲存、待標記                                                                                                                                                                               |
| `summary`       | string                                    | 是       | 文本摘要（規格 04-01 第 26–29、34 條），最多 1,000 個字元（Unicode 碼位），超過時截斷加「…」。`null`：輸入的欄位都產不出文字，或任務指定 `id` 當清單標題；**不退回資料的 `id`**，畫面顯示 `position` |
| `turnCount`     | integer                                   | 是       | 摘要取自對話串時的則數，其他是 `null`                                                                                                                                                                |
| `speakerCount`  | integer                                   | 是       | 摘要取自對話串、設定點名了發言者、而且至少 1 位時的人數，其他是 `null`                                                                                                                               |

`limit=3` 的第一頁：

```json
{
  "items": [
    {
      "datasetItemId": "1d7b0f3e-6a52-4c1d-8e0f-52b9f7c4a610",
      "position": 1,
      "status": "submitted",
      "summary": "湯頭很濃，但等了四十分鐘。",
      "turnCount": null,
      "speakerCount": null
    },
    {
      "datasetItemId": "a94c2e18-0f7d-4b35-b2c6-7e81d5f3096a",
      "position": 2,
      "status": "submitted",
      "summary": "服務生態度不錯，價格偏高。",
      "turnCount": null,
      "speakerCount": null
    },
    {
      "datasetItemId": "c25f8d90-3b1e-47a6-9d04-e6f2a81b7c35",
      "position": 3,
      "status": "saved",
      "summary": null,
      "turnCount": null,
      "speakerCount": null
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

對話串任務的一列：`"summary": "客人：想改訂位時間"`、`"turnCount": 6`、`"speakerCount": 2`。

空的一頁：`items` 是 `[]`、`total` 0、`hasMore` `false`、`totalPages` 0、`nextOffset` `null`。`offset` 超過總數時 `items` 是空的，`total` 照給。

### 欄位遮蔽

| 欄位                               | 誰看不到 | 遮蔽後的值                            |
| :--------------------------------- | :------- | :------------------------------------ |
| 資料的 `id`、整張清單的列號        | 標記員   | 不在回應裡；要用到的地方是 `position` |
| 用途是輸出、沒有用途或受保護的欄位 | 標記員   | 不拿來當摘要，也不說有                |
| 別人的列                           | 標記員   | 不在回應裡，`total` 不算              |

測試集答案隔離：六個欄位之外什麼都沒有，每一列的鍵相同；順序與狀態只來自清單順序與自己的作業。

### 錯誤

[§錯誤](#錯誤)。

## getAnnotationWorkspaceItem

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：標記員，而且那一筆現在在自己那一份裡

一筆題目的全文。

### Request

[§路徑與 `runType`](#路徑與-runtype)，加上：

| 位置 | 欄位            | 型別           | 必填 | 驗證                                       |
| :--- | :-------------- | :------------- | :--- | :----------------------------------------- |
| path | `datasetItemId` | string（UUID） | 是   | 格式不對、不是自己的都是 `404`，不回 `422` |

### Response

`AnnotationWorkspaceItemContentData`：

| 欄位              | 型別                      | nullable | 說明                                                                                                                                                        |
| :---------------- | :------------------------ | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `datasetItemId`   | string（UUID）            | 否       | 同路徑                                                                                                                                                      |
| `fields`          | `ItemFieldData[]`         | 否       | 設定裡用途是輸入或背景參考的欄位，依宣告的順序。**同一次執行裡每一筆都是同樣的幾項、同樣的順序**。`id` 被指定成這兩種用途時也在裡面                         |
| `fields[].name`   | string                    | 否       | 資料集的欄位名稱                                                                                                                                            |
| `fields[].role`   | `"input"` \| `"evidence"` | 否       | 輸入、背景參考                                                                                                                                              |
| `fields[].format` | `"text"` \| `"json"`      | 否       | 清單與物件是 `json`（對話串也是），其他是 `text`                                                                                                            |
| `fields[].text`   | string                    | 否       | **全文，不截**；一筆資料最多約 1 MB。`json` 時是縮排兩格的 JSON 文字，只供閱讀，不要再解析。沒有值是空字串，此時 `format` 照原本的值，沒有原本的值是 `text` |

- 數字照檔案的寫法；寫不進 UTF-8 的字元每一個換成 `U+FFFD`。
- 對話串的每一則只有設定點名的子欄位，沒有「還有別的」的記號。
- 內容沒有清理過，畫面一律當純文字顯示。
- #778、#779 之後只會加欄位，不改這四項的意思。

```json
{
  "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
  "fields": [
    {
      "name": "review",
      "role": "input",
      "format": "text",
      "text": "甜點普通，\n但是咖啡值得再來。"
    },
    {
      "name": "restaurant",
      "role": "evidence",
      "format": "json",
      "text": "{\n  \"city\": \"臺北\",\n  \"rating\": 4.10\n}"
    }
  ]
}
```

某一筆的 `restaurant` 沒有值時，那一項仍在：`{ "name": "restaurant", "role": "evidence", "format": "text", "text": "" }`。

### 欄位遮蔽

| 欄位                                 | 誰看不到 | 遮蔽後的值                 |
| :----------------------------------- | :------- | :------------------------- |
| 用途是輸出的欄位、沒有用途的公開欄位 | 標記員   | 不在 `fields` 裡，也不說有 |
| 受保護的欄位（**答案**），名稱與值   | 標記員   | 同上                       |
| 對話串裡設定沒有點名的子欄位         | 標記員   | 不在 `text` 裡             |

測試集答案隔離：見下一節。

### 錯誤

[§錯誤](#錯誤)。

## 一定不會出現的

三個端點的本文、標頭、錯誤訊息與 log 都適用。測試的全文在 `system-design.md` §測試。

| 內容                                                              | 怎麼證明                                                                                                              |
| :---------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| 標準答案、切分、是不是測試集題目、受保護欄位的名稱與值            | 公開內容相同、只有受保護的部分不同的兩個資料集，三個端點逐字相同；全部端點的掃描找不到記號                            |
| 「這裡有東西被遮住」的記號                                        | 同一個任務裡公開內容相同的兩筆，題目的回應除了 `datasetItemId` 逐字相同；沒有鍵、`null`、空字串三種的 `fields` 一樣多 |
| 用途是輸出、沒有用途的欄位，對話串沒點名的子欄位                  | 名稱與值都帶記號，回應、SQL 參數都找不到                                                                              |
| 資料的 `id`（它不是題目的欄位時）、整張清單的列號、來源順序、檔名 | 04-02-S377 的兩種情形；清單排第 7、自己排第 3 時只有 3                                                                |
| 設定的其他部分：抽樣、資料集筆數、一致性門檻、設定檔檔名、名冊    | 設定裡多放帶記號的鍵，回應不變                                                                                        |
| 審核員那一組的說明、檔案清單、其他版本                            | 04-02-S378 的文字部分；另存新版之後仍是釘住的那一版                                                                   |
| 別人的作答、進度、姓名、筆數；整個回合的筆數                      | 自己的、回合的、資料集的三個數字都不同，只出現自己的                                                                  |
| 作答內容（含自己的）、審核與仲裁的狀態、歷程、耗時                | 單元測試鎖住三個 schema 的欄位名單                                                                                    |
| 兼任專案負責人而多出來的東西                                      | 加上那個角色前後，三個端點逐字相同（04-02-S313）                                                                      |

## 畫面怎麼處理每一種回應

「剛進來」是這個頁籤這次還沒畫出過工作區；重新整理也算。

| 回應                                            | 剛進來                                                   | 已經開著                                                                                       |
| :---------------------------------------------- | :------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 外框 `200`，`currentItem` 就是網址那一筆        | 畫出工作區                                               | 更新                                                                                           |
| 外框 `200`，`currentItem` 不是網址那一筆        | 網址以取代的方式改成它，不說明                           | 同左                                                                                           |
| 外框 `200`，`itemCount` 0                       | 導回清單                                                 | 導回清單                                                                                       |
| 外框 `200`，`outputTypes` 是空的                | 題目的位置只有任務設定不完整的錯誤；其他照常             | 同左                                                                                           |
| 外框 `404`                                      | 導回清單，由清單寫「找不到這個任務」                     | 留在原地換成「找不到這個任務」，清掉三個端點的快取；剛換過筆的，網址換回按之前的那一筆（S376） |
| 任何一個 `403`                                  | 無權限的畫面                                             | 同左，清掉快取                                                                                 |
| 題目 `404`                                      | 帶著網址那一筆讀外框，照上面幾列處理；不直接當成失去角色 | 同左                                                                                           |
| 左欄 `404`                                      | 同題目 `404`                                             | 同左                                                                                           |
| 左欄 `200`，`currentItem.position` 那一列不是它 | 三個一起從外框重讀一次；還是不對就當成左欄載入失敗       | 同左                                                                                           |
| 任何一個 `401`                                  | 全站既有的做法，回到登入頁                               | 同左                                                                                           |
| `422`、`5xx`、連不上                            | 那一塊的載入失敗與「重試」；外框的話是整頁               | 同左                                                                                           |

- **快取的鍵**：外框的鍵**不含 `datasetItemId`**，否則每換一筆就會重讀整個外框。生成的鍵會包含所有 query，所以要自己給鍵：任務、作用角色、`runType`、語言。重讀時帶網址目前的那一筆。
- 題目一筆一個鍵。預先讀的只先畫，換過去時一定再讀一次。
