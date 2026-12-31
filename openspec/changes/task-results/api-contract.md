# API Contract

兩個新的讀取端點，另在 `getTaskAnnotationAnswer`（#1258）加欄位，沒有 BREAKING。**共用契約、階段、範例的任務、樣本編號、共用的錯誤（`getTaskAnnotationProgress` §錯誤）都照 #1258 的 `api-contract.md`**（`openspec/changes/task-progress/`，歸檔後在 `archive/` 之下），這裡只寫多的。設計見 `system-design.md`，畫面見 `ui-design.md`。

## 共用契約

`TaskOutputAnswerData`：#1258 已有，本單加 `deferred` 與評分的 `band`。

| 欄位       | 型別                    | nullable | 說明                                                              |
| :--------- | :---------------------- | :------- | :---------------------------------------------------------------- |
| `deferred` | boolean                 | 否       | 內容還沒給，見 §放不下的作答；`true` 時下面五個都是 `null`        |
| `scores`   | `TaskAnswerScoreData[]` | 是       | 每一筆加 `band`（`"above"` \| `"within"` \| `"below"`，nullable） |

- `band` 只在標記結果、而且 `answersWithheld` 是 `false` 時有值：高於、在、低於這一筆樣本全部已提交分數的平均 ± 1.5 倍母體標準差。成員標記細項與 `getTaskAnnotationAnswer` 一律 `null`。

### 先不顯示的作答

規格 03-03 §標記結果 第 35 到 39 條、Q102。同一次執行裡，看的人**自己還有這一筆樣本的作業沒送出**（還沒開始或只有草稿）時，這一筆**別人的**作答與統計不在回應裡：`answersWithheld` 是 `true`，`statistics` 是 `null`，別人那幾份的 `answers` 是 `null`。樣本編號、摘要、狀態、送出時間、審核狀態與人都照常。他送出之後，下一次讀取就有。

- **他自己的那一份照樣有 `answers`，草稿也有**，`band` 一律 `null`。草稿裡還沒作答的輸出類型，五個內容欄位都是 `null` 而 `bypassed` 是 `false`；還沒填的維度不列。只在標記結果與 `getTaskAnnotationAnswer` 出現：成員標記細項只列已送出的
- `answersWithheld` 與 `answersDeferred` 都是 `false` 而 `statistics` 是 `null`，才是「還沒有人送出」

### 放不下的作答

一個回應裡的作答內容最多 8 MiB，看的人自己的草稿也算。由上往下讀，所以放不下的一定是後面的。**一般的任務整頁都放得下，只有一個請求**，下面的欄位都是 `false`。放不下時**不截斷、不省略**，而是標出來，由前端再讀一次：

| 標記                               | 在哪裡                    | 意思                                                                   | 再讀                                                             |
| :--------------------------------- | :------------------------ | :--------------------------------------------------------------------- | :--------------------------------------------------------------- |
| `answersDeferred` 是 `true`        | 結果的一筆樣本            | 這一筆的 `answers` 與 `statistics` 還沒給，都是 `null`                 | `getTaskAnnotationResult`，回來的那一列整列換上                  |
| `deferred` 是 `true`               | 一份作答裡的一種輸出類型  | 這一種的內容還沒給；只在 `getTaskAnnotationResult` 出現，`scores` 不會 | `getTaskAnnotationAnswer`，只取標了的那幾種，`scores` 保留原本的 |
| `statisticsCursor` 不是 `null`     | `getTaskAnnotationResult` | 關係的種類還有下一段                                                   | 帶著它再讀，`relations` 是下一段                                 |
| `503 TASK_ANNOTATION_ANSWERS_BUSY` | `getTaskAnnotationResult` | 前面還有人在算，這一次沒有讀                                           | 只有那一列等 5 秒再送；見 ui §放不下的作答                       |

**版本**：`answersVersion` 是不透明的字串，同一筆樣本的作答有任何一份改過再送、新送出或被作廢就會不同。單獨補讀一份作答時，它和那一列的不同，就不要把內容放進舊的那一列，整列重讀 `getTaskAnnotationResult`。先不顯示的樣本，它只由看的人自己的那一份決定。

`getTaskAnnotationResult` 在授權通過之後，於從收到請求起 25 秒剩下的時間內回答，排隊的 5 秒算在內；前端等 30 秒。

`answersWithheld` 先看：是 `true` 時別人的內容不會因為再讀而出現，標記只和看的人自己的那一份有關。統計一律由平台從全部已送出的作答算。

### 誰收到什麼

規格 03-03 §標記結果 第 34 到 39 條、Q1、Q102 寫明了每一格，沒有靠預設補的。

| 端點                                                                                                                                                           | 專案負責人                                                                                                          | 審核員                      | 只有標記員            | 沒有生效的角色 |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | :-------------------------- | :-------------------- | :------------- |
| `getTaskAnnotationProgress`                                                                                                                                    | 個數、時間、姓名與狀態；**沒有任何作答**                                                                            | 相同                        | `403`                 | `404`          |
| `listTaskUnassignedAnnotations`                                                                                                                                | 樣本編號、來源成員與原因、可以派的人；**沒有任何作答**，也不說有沒有草稿                                            | 相同，但可以派的人是 `null` | `403`                 | `404`          |
| `listTaskMemberAnnotations`                                                                                                                                    | 那個人已送出的作答；**看的人自己還沒送出的那幾筆樣本，`answers` 是 `null`**                                         | 相同                        | `403`，指名自己也一樣 | `404`          |
| `listTaskAnnotationResults`                                                                                                                                    | 每個人已送出的作答與分布；**自己還沒送出的那幾筆，別人的作答與分布是 `null`**，只有自己的那一份；別人的草稿只有狀態 | 相同                        | `403`                 | `404`          |
| `getTaskAnnotationResult`                                                                                                                                      | 一筆樣本，和 `listTaskAnnotationResults` 的那一列同一套規則                                                         | 相同                        | `403`                 | `404`          |
| `getTaskAnnotationAnswer`                                                                                                                                      | 一份已送出的作答，或自己的那一份；自己還沒送出的那一筆，別人的是 `null`                                             | 相同                        | `403`                 | `404`          |
| 審核員還沒送出自己的標記時，在這裡和在工作區、清單一樣，那一筆誰的答案都拿不到；沒有指派給他的照看。標準答案、資料切分與測試集標記，任何角色在任何端點都沒有。 |

### 排序

寫法照 #1258；可以用的值在 `listTaskAnnotationResults` §Request。

## 端點總覽

| Method | Path                                                             | operationId                 | 模組（tag） | 角色               | 異動   |
| :----- | :--------------------------------------------------------------- | :-------------------------- | :---------- | :----------------- | :----- |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-progress`                | `getTaskAnnotationProgress` | `task`      | 專案負責人、審核員 | 新增   |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-results`                 | `listTaskAnnotationResults` | `task`      | 專案負責人、審核員 | 新增   |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-results/{datasetItemId}` | `getTaskAnnotationResult`   | `task`      | 專案負責人、審核員 | 新增   |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-answers/{assignmentId}`  | `getTaskAnnotationAnswer`   | `task`      | 專案負責人、審核員 | 加欄位 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                                               | 異動 | 摘要                                                                                 |
| :--------------------------- | :----------------------------------------------- | :--- | :----------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §task 的 `TASK_ANNOTATION_ANSWERS_BUSY`（#1524） | 修改 | 「會回它的端點」補 `getTaskAnnotationResult`                                         |
| `endpoint-authorization.mdx` | §標記進度的端點（#1258）                         | 修改 | 加兩個端點，節名改成標記進度與標記結果；`getTaskAnnotationAnswer` 的遮蔽補自己的草稿 |
| 兩份                         | §決策紀錄                                        | 新增 | 各一列                                                                               |

沒有新的錯誤碼。兩個寫入成功、`400`、`409` 之後，`listTaskAnnotationResults` 跟著失效；切換介面語言時一起重讀。

## listTaskAnnotationResults

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-annotation-results`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員

這一輪全部階段的樣本，每筆底下是每一份作業。

### Request

| 位置  | 欄位              | 型別                                                | 必填 | 驗證                                                                            |
| :---- | :---------------- | :-------------------------------------------------- | :--- | :------------------------------------------------------------------------------ |
| path  | `taskId`          | string（UUID）                                      | 是   | 格式不對回 `404`                                                                |
| query | `runType`         | `"dry_run"` \| `"official_run"`                     | 否   | 標記階段；不帶是全部                                                            |
| query | `status`          | `"submitted"` \| `"draft"` \| `"pending"`           | 否   | 樣本的完成狀態                                                                  |
| query | `annotatorId`     | string（UUID），可重複                              | 否   | 成員資格識別碼，最多 100 個；任一個人有這筆樣本就留下。找不到的不會符合任何樣本 |
| query | `reviewerId`      | string（UUID）                                      | 否   | 成員資格識別碼；#1531 之前沒有人符合                                            |
| query | `reviewState`     | `"pending"` \| `"disputed"` \| `"finalized"`        | 否   | 任一份的審核狀態符合就留下                                                      |
| query | `sort`            | `sample_id`、`completed_at`，各加 `.asc` 或 `.desc` | 否   | 預設 `completed_at.desc`                                                        |
| query | `limit`、`offset` | integer                                             | 否   | 1–100、0 以上                                                                   |

條件之間是「而且」，對象是樣本；留下的樣本仍列出全部子列。其他值 `422`。網址的 `ar_stage=dry` 由前端換成 `runType=dry_run`。

**同分**（方向固定，沒有值在後）：`stage`（試標由舊到新、正式標記最後）→ `status`（`submitted`、`draft`、`pending`）→ `completedAt` 新到舊 → `sampleId` → `sampleId` 原字 → `datasetItemId`（隨機）。換頁不會重複或漏掉，也看不出哪幾筆屬於測試集。`statistics` 是拿答案算的，不能用；清單顯示 `id` 時也不用清單位置，因為畫面上看不到。`summary` 不參與同分（U7）。

`sample_id` 排的是畫面上的 `sampleId`：全部是位置時照數字；是 `id` 時，整個都是數字的在前、照大小，其他的照名稱規則。排序用的字串在後端啟動之前就補好；萬一缺了，依 `sample_id` 排回 `500 INTERNAL_ERROR` 並留下紀錄，不回錯的順序（U4；和 #1338 的搜尋同一種做法）；依 `completed_at` 排照常，缺值的列同分時由 `datasetItemId` 決定（U8）。`total`、`completedAt` 與 `answersWithheld` 都不因排序改變。

### Response

分頁的七個欄位，加上：

| 欄位               | 型別                              | nullable | 說明                                                                                                          |
| :----------------- | :-------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------ |
| `cycleNo`          | integer                           | 是       | 第幾輪；沒有目前這一輪時 `null`                                                                               |
| `hasSubmissions`   | boolean                           | 否       | 這一輪有沒有任何一份提交，**不受篩選影響**。`false`：「尚無標記結果」；`true` 而 `total` 是 0：篩選後沒有     |
| `annotatorOptions` | `TaskResultAnnotatorOptionData[]` | 否       | `TaskMemberRefData` 加 `status`；啟用中的，加上這一輪送出過的已停用或已移除的人。依加入時間舊到新、再依識別碼 |
| `reviewerOptions`  | `TaskMemberRefData[]`             | 否       | #1531 之前是空陣列                                                                                            |
| `reviewStates`     | string[]                          | 否       | 三個狀態，依選單的順序                                                                                        |

`items` 的一筆（`TaskAnnotationResultData`）：

| 欄位              | 型別                                      | nullable | 說明                                                                                                    |
| :---------------- | :---------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------ |
| `datasetItemId`   | string（UUID）                            | 否       | 列的鍵，不顯示；同一輪裡一筆樣本只在一個階段                                                            |
| `sampleId`        | string                                    | 否       | 同上                                                                                                    |
| `summary`         | string                                    | 是       | 同上                                                                                                    |
| `stage`           | string                                    | 否       | `r1`、`official`…                                                                                       |
| `status`          | `"submitted"` \| `"draft"` \| `"pending"` | 否       | 沒有排除的作業全部已提交；有草稿或交了一部分；其他。未指派的算還沒交                                    |
| `completedAt`     | string（date-time，UTC）                  | 是       | `status` 是 `submitted` 才有，最後一份的提交時間                                                        |
| `answersWithheld` | boolean                                   | 否       | 這一筆樣本的作答先不顯示，見 §先不顯示的作答                                                            |
| `answersDeferred` | boolean                                   | 否       | 這一筆放不下，見 §放不下的作答                                                                          |
| `answersVersion`  | string                                    | 是       | 這一筆樣本作答的版本，見 §放不下的作答；一份都看不到時 `null`                                           |
| `statistics`      | `TaskOutputStatisticsData[]`              | 是       | 每種輸出類型一筆，只算已提交的。一份都沒交，或 `answersWithheld`、`answersDeferred` 是 `true` 時 `null` |
| `slots`           | `TaskAnnotationResultSlotData[]`          | 否       | 每一份作業一筆，依名額序號；未指派與已排除的不列，所以可能是空的                                        |

- 作業**全部被排除**的樣本不列，`total` 也不算它。

`TaskAnnotationResultSlotData`：

| 欄位           | 型別                                         | nullable | 說明                                                                                                                     |
| :------------- | :------------------------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------- |
| `assignmentId` | string（UUID）                               | 否       | —                                                                                                                        |
| `annotator`    | `TaskMemberRefData`                          | 否       | 目前的受派者；已提交的就是作者                                                                                           |
| `status`       | `"submitted"` \| `"draft"` \| `"pending"`    | 否       | `draft` 只說有草稿                                                                                                       |
| `submittedAt`  | string（date-time，UTC）                     | 是       | `submitted` 才有；第一次送出的時間，改過再送不變                                                                         |
| `reviewState`  | `"pending"` \| `"disputed"` \| `"finalized"` | 是       | 還沒提交是 `null`，**不是** `pending`                                                                                    |
| `answers`      | `TaskOutputAnswerData[]`                     | 是       | 已送出而且 `answersWithheld` 是 `false` 時有；`true` 時只有看的人自己的那一份有，草稿也算。別人的草稿一律 `null`。不截斷 |

`TaskOutputStatisticsData`：

| 欄位                                 | 型別                                           | nullable | 說明                                                                                                        |
| :----------------------------------- | :--------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------- |
| `outputType`、`name`、`presentation` | 同 `TaskOutputAnswerData`                      | 否       | —                                                                                                           |
| `bypassedCount`                      | integer                                        | 否       | 幾個人勾了「無法判定」；其他統計都不算他們                                                                  |
| `labels`                             | `{ path: string[], count: integer }[]`         | 是       | `labels` 與 `spans` 有；`spans` 的 `path` 是一個類型名稱。次數由多到少                                      |
| `dimensions`                         | `{ dimension, mean, std, lower, upper }[]`     | 是       | `scores` 有；依設定的順序，都是 number、不四捨五入，和審核員清單（#1478）同一份算法。沒有任何分數的維度不列 |
| `relations`                          | `TaskAnswerRelationData` 加 `count`（integer） | 是       | `relations` 有；每一種關係一筆，次數由多到少，同次數依第一次出現的位置                                      |

`text` 沒有統計，三個都是 `null`。

```json
{
  "items": [
    {
      "datasetItemId": "a6d3c1f2-7a0f-4b7a-8d53-2f6d8c0a9b10",
      "sampleId": "ASP-012",
      "summary": "這台筆電的螢幕很漂亮，但電池撐不久。",
      "stage": "r2",
      "status": "draft",
      "completedAt": null,
      "answersWithheld": false,
      "answersDeferred": false,
      "answersVersion": "b1c7e0a94f2d",
      "statistics": [
        {
          "outputType": "multi_dimension",
          "name": "多維度",
          "presentation": "scores",
          "bypassedCount": 0,
          "labels": null,
          "dimensions": [
            {
              "dimension": "valence",
              "mean": 6,
              "std": 0,
              "lower": 6,
              "upper": 6
            },
            {
              "dimension": "arousal",
              "mean": 5.5,
              "std": 0,
              "lower": 5.5,
              "upper": 5.5
            }
          ],
          "relations": null
        }
      ],
      "slots": [
        {
          "assignmentId": "7c0f8b52-32b5-4a52-9f0e-51c8f0de7a22",
          "annotator": {
            "membershipId": "5b0c7a52-6c0e-4c39-9a4e-0c1d1b7f2a11",
            "name": "王小明",
            "deletedCode": null
          },
          "status": "submitted",
          "submittedAt": "2026-12-23T02:10:00.000Z",
          "reviewState": "pending",
          "answers": [
            {
              "outputType": "multi_dimension",
              "name": "多維度",
              "presentation": "scores",
              "deferred": false,
              "bypassed": false,
              "labels": null,
              "scores": [
                {
                  "dimension": "valence",
                  "value": 6,
                  "band": "within"
                },
                {
                  "dimension": "arousal",
                  "value": 5.5,
                  "band": "within"
                }
              ],
              "spans": null,
              "relations": null,
              "text": null
            }
          ]
        },
        {
          "assignmentId": "e3b1a8c4-1d1c-4d0c-8a55-8e0f3f1b6c44",
          "annotator": {
            "membershipId": "9e27d6b4-58f1-4d0a-b1c6-3a7f5e2c8d90",
            "name": "張雅婷",
            "deletedCode": null
          },
          "status": "draft",
          "submittedAt": null,
          "reviewState": null,
          "answers": null
        }
      ]
    }
  ],
  "total": 50,
  "limit": 1,
  "offset": 0,
  "hasMore": true,
  "totalPages": 50,
  "nextOffset": 1,
  "cycleNo": 1,
  "hasSubmissions": true,
  "annotatorOptions": [
    {
      "membershipId": "9e27d6b4-58f1-4d0a-b1c6-3a7f5e2c8d90",
      "name": "張雅婷",
      "deletedCode": null,
      "status": "active"
    },
    {
      "membershipId": "c1f4e0de-0a63-4a57-9c57-6c0b8a1b9e01",
      "name": "林怡君",
      "deletedCode": null,
      "status": "disabled"
    },
    {
      "membershipId": "5b0c7a52-6c0e-4c39-9a4e-0c1d1b7f2a11",
      "name": "王小明",
      "deletedCode": null,
      "status": "active"
    }
  ],
  "reviewerOptions": [],
  "reviewStates": ["pending", "disputed", "finalized"]
}
```

### 欄位遮蔽

| 欄位                                                   | 專案負責人、審核員                                                                 | 標記員 | 不是成員的人、沒有任務角色的系統管理員 |
| :----------------------------------------------------- | :--------------------------------------------------------------------------------- | :----- | :------------------------------------- |
| 別人草稿的 `answers`                                   | **`null`**，也不進 `statistics`                                                    | `403`  | `404`                                  |
| 自己還沒送出的那一筆：別人的 `answers` 與 `statistics` | **`null`**，`answersWithheld` 是 `true`；自己的 `answers` 看得到，`band` 是 `null` | `403`  | `404`                                  |
| 其餘                                                   | 看得到                                                                             | `403`  | `404`                                  |

測試集答案隔離：同 `listTaskMemberAnnotations`。兼任標記員的專案負責人與審核員看得到別人已提交的作答，自己還沒提交的那一筆除外；看不到標準答案與測試集標記。

### 錯誤

同 `getTaskAnnotationProgress`。

## getTaskAnnotationResult

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-annotation-results/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員

目前這一輪的一筆樣本，給一頁放不下的那幾筆。

### Request

| 位置  | 欄位               | 型別           | 必填 | 驗證                                                    |
| :---- | :----------------- | :------------- | :--- | :------------------------------------------------------ |
| path  | `taskId`           | string（UUID） | 是   | 格式不對回 `404`                                        |
| path  | `datasetItemId`    | string（UUID） | 是   | 格式不對 `422`                                          |
| query | `statisticsCursor` | string         | 否   | 上一次回應給的值，最多 200 個字元，超過或格式不對 `422` |

### Response

| 欄位               | 型別                       | nullable | 說明                                                                                                                                     |
| :----------------- | :------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| `result`           | `TaskAnnotationResultData` | 是       | 和清單的那一列相同，`answersDeferred` 一律 `false`；放不下的輸出類型標 `deferred`。這一輪沒有這一筆、或作業全部被排除時 `null`，不是錯誤 |
| `statisticsCursor` | string                     | 是       | 關係還有下一段時才有。一段最多 200 種、內容合計 20,000 個字元，先到的算，至少一種                                                        |

帶著 `statisticsCursor` 時，`slots` 是空的，`statistics` 只有接下去的 `relations`。作答在中間改過時從第一段重來：`slots` 不是空的，前端整列換掉。

### 欄位遮蔽

同 `listTaskAnnotationResults`，在自己的時間點重新判斷。`answersWithheld` 是 `true` 時 `statistics` 與 `statisticsCursor` 都是 `null`，帶著以前的 `statisticsCursor` 也一樣。

測試集答案隔離：同 `listTaskAnnotationResults`。

### 錯誤

同 `getTaskAnnotationProgress`，另有：

| HTTP | code                           | 情境                                             | 前端                                |
| :--- | :----------------------------- | :----------------------------------------------- | :---------------------------------- |
| 503  | `TASK_ANNOTATION_ANSWERS_BUSY` | 5 秒內輪不到，或到 25 秒還沒算完；什麼都沒有回傳 | 只影響那一列，5 秒後自動再送（N25） |

## getTaskAnnotationAnswer

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-annotation-answers/{assignmentId}`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員

#1258 已有的端點。本單加 `answersVersion`，並讓看的人讀得到自己的草稿。

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證             |
| :--- | :------------- | :------------- | :--- | :--------------- |
| path | `taskId`       | string（UUID） | 是   | 格式不對回 `404` |
| path | `assignmentId` | string（UUID） | 是   | 格式不對 `422`   |

### Response

| 欄位              | 型別                     | nullable | 說明                                                                                                                                                               |
| :---------------- | :----------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `answersWithheld` | boolean                  | 否       | 看的人自己還沒送出那一筆，而這一份是別人的                                                                                                                         |
| `answers`         | `TaskOutputAnswerData[]` | 是       | 全部的輸出類型，`deferred` 都是 `false`、`band` 都是 `null`。拿不到時 `null`：先不顯示、別人還沒送出（不說有沒有草稿）、未指派、已排除、別的任務、舊的一輪或不存在 |
| `answersVersion`  | string                   | 是       | 這一份所屬樣本的版本，和清單的同一種；`answers` 是 `null` 時 `null`                                                                                                |

### 欄位遮蔽

| 欄位                                   | 專案負責人、審核員 | 標記員 | 不是成員的人、沒有任務角色的系統管理員 |
| :------------------------------------- | :----------------- | :----- | :------------------------------------- |
| 自己還沒送出的那一筆，別人的 `answers` | **`null`**         | `403`  | `404`                                  |
| 別人的草稿                             | **`null`**         | `403`  | `404`                                  |
| 其餘                                   | 看得到             | `403`  | `404`                                  |

測試集答案隔離：同 `listTaskMemberAnnotations`。

### 錯誤

同 `getTaskAnnotationProgress`。
