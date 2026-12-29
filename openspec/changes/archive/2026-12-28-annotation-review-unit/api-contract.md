# API Contract

五個新的端點，沒有改既有的，沒有 BREAKING。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。寫「同標記員」的部分，指 `backend/openapi.json` 裡現在的 `getAnnotationWorkspace` 等操作。

## 端點總覽

| Method | Path                                                                                            | operationId                | 模組（tag） | 角色                         | 異動 |
| :----- | :---------------------------------------------------------------------------------------------- | :------------------------- | :---------- | :--------------------------- | :--- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-workspace`                             | `getReviewWorkspace`       | `task`      | 路徑上的作用角色：只有審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-workspace-units`                       | `listReviewWorkspaceUnits` | `task`      | 同上                         | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-workspace-units/{unitId}`              | `getReviewWorkspaceUnit`   | `task`      | 同上                         | 新增 |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-workspace-units/{unitId}/review-draft` | `updateReviewDraft`        | `task`      | 同上，單位歸他而且待審       | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-guideline-files/{group}/{index}`       | `getReviewGuidelineFile`   | `task`      | 審核員                       | 新增 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                           | 異動 | 摘要             |
| :--------------------------- | :--------------------------- | :--- | :--------------- |
| `error-codes.mdx`            | §task 的審核工作區（規劃中） | 新增 | 三個新的碼       |
| `endpoint-authorization.mdx` | §審核工作區的端點（規劃中）  | 新增 | 五列；答案：無   |
| 兩份                         | §決策紀錄                    | 新增 | 各一列，標為規劃 |

## 共用契約

- envelope、cookie 身分、`Cache-Control: private, no-store` 沿用現況；寫入帶 CSRF 標頭。只有檔案不包 envelope：檔案下載是 A1 明文的例外
- 語言照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功的 `message` 固定是 `Success`、`Content-Language: en`；錯誤的依 `Accept-Language`。畫面只看 `code`。外框與左欄帶 `Vary: Accept-Language`（輸出類型的名稱、「N 筆資料」這類摘要）
- 使用者寫的字原樣給，畫面一律當純文字
- 送了沒宣告的 query 參數會被忽略；body 的未知欄位回 `422`
- 沒有審核員的參數：永遠是登入的那一位
- 路徑上的識別碼都以文字收，格式不對和不存在是同一個 `404`，不是 `422`

### 路徑與 `runType`

| 位置  | 欄位         | 型別                            | 必填 | 驗證                       |
| :---- | :----------- | :------------------------------ | :--- | :------------------------- |
| path  | `taskId`     | string（UUID）                  | 是   | 格式不對 `404`             |
| path  | `actingRole` | `"reviewer"`                    | 是   | 其他值 `404`               |
| path  | `unitId`     | string（UUID）                  | 是   | 格式不對 `404`             |
| query | `runType`    | `"dry_run"` \| `"official_run"` | 是   | 不合法 `422`。五個端點都要 |

### 授權順序

| 順序 | 檢查                                                                     | 不成立時                               |
| ---: | :----------------------------------------------------------------------- | :------------------------------------- |
|    1 | 登入；寫入另有 CSRF                                                      | `401 AUTH_REQUIRED`、`403 CSRF_FAILED` |
|    2 | 作用角色是審核員，他現在有這個身分；任務沒有封存、發布過                 | `404 NOT_FOUND`                        |
|    3 | 平台開著審核員的 `annotation.review`                                     | `403 PERMISSION_DENIED`                |
|    4 | 請求的形狀                                                               | `422 VALIDATION_FAILED`                |
|    5 | 路徑上的那個名額在現在看的那一次執行裡，沒有被排除；這時還不看有沒有單位 | `404 NOT_FOUND`                        |
|    6 | 自己沒有同一筆還沒送出的標記                                             | `409 REVIEW_OWN_ITEM_PENDING`          |
|    7 | 只有存草稿：單位歸他、待審、他在名冊上                                   | `409 REVIEW_UNIT_NOT_REVIEWABLE`       |

有沒有單位要到第 6 列之後才看，沒有就是 `404 NOT_FOUND`。所以自己還沒送出時，空的、待審、爭議中與已定稿的單位回的都一樣。

存草稿時，第 5 到 7 列在拿任何鎖之前就先判斷，所以被拒絕的人不必等別人的寫入；鎖住單位之後再查一次。

所有的 `404` 除了追蹤編號與時間逐字相同。兼任專案負責人不多給任何東西。

## getReviewWorkspace

- **Method / Path**：`GET …/review-workspace`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

| 位置  | 欄位            | 型別   | 必填 | 驗證                                         |
| :---- | :-------------- | :----- | :--- | :------------------------------------------- |
| query | `datasetItemId` | string | 否   | 網址的 `sample_id`，任何值都收               |
| query | `annotatorId`   | string | 否   | 網址的標記員，是任務成員的識別碼，任何值都收 |

### Response

`ReviewWorkspaceData`：

| 欄位                       | 型別                          | nullable | 說明                                                                    |
| :------------------------- | :---------------------------- | :------- | :---------------------------------------------------------------------- |
| `taskName`                 | string                        | 否       |                                                                         |
| `outputTypes`、`itemNames` | 同標記員的外框                | 否       | 同一個 schema；空陣列是設定不完整                                       |
| `roundNo`                  | integer                       | 是       | 試標的回合；正式標記是 `null`                                           |
| `unitCount`                | integer                       | 否       | 左欄共幾個單位，也是進度的分母                                          |
| `submittedCount`           | integer                       | 否       | 其中自己已送出審核的                                                    |
| `guidelineId`              | string（UUID）                | 是       | 那一次執行釘住的說明版本，開檔案時帶回                                  |
| `guidelineGroups`          | 兩項的陣列                    | 否       | 依序是 `annotator`、`reviewer`，兩項都一定在                            |
| `guidelineGroups[].group`  | `"annotator"` \| `"reviewer"` | 否       |                                                                         |
| `guidelineGroups[].text`   | string                        | 否       | 沒有填是空字串                                                          |
| `guidelineGroups[].files`  | `GuidelineFileData[]`         | 否       | `index`、`fileName`、`mediaType`                                        |
| `current`                  | `ReviewCurrentUnitData`       | 是       | 要開的那一個；`null` 只在他一個單位都沒有，而且網址也沒有帶到空的單位時 |

`ReviewCurrentUnitData`：

| 欄位            | 型別                        | nullable | 說明                                                          |
| :-------------- | :-------------------------- | :------- | :------------------------------------------------------------ |
| `unitId`        | string（UUID）              | 是       | `null`：標記員還沒有送出過，不必再讀單位                      |
| `branch`        | `"empty"` \| `"off_roster"` | 是       | 只在 `unitId` 是 `null` 時有值                                |
| `datasetItemId` | string（UUID）              | 否       | 和網址不同時，畫面把網址換成它，不說明                        |
| `sampleId`      | string                      | 否       | 顯示的樣本編號：`id` 至多 200 個字元加「…」，或整張清單的列號 |
| `annotator`     | `ReviewAnnotatorData`       | 是       | `null`：沒有指定標記員的空單位                                |
| `position`      | integer                     | 是       | 在左欄排第幾；`null` 是不在他的左欄裡                         |

`ReviewAnnotatorData`：

| 欄位          | 型別           | nullable | 說明                                                                                                        |
| :------------ | :------------- | :------- | :---------------------------------------------------------------------------------------------------------- |
| `annotatorId` | string（UUID） | 否       | 任務成員的識別碼，寫回網址用                                                                                |
| `name`        | string         | 是       | 帳號已刪除時 `null`                                                                                         |
| `code`        | string         | 是       | 6 個字元。有它就寫成 `{name} #{code}`；`name` 是 `null` 時寫「已刪除的使用者 #{code}」。沒有同名時是 `null` |

```json
{
  "taskName": "餐廳評論面向情緒",
  "outputTypes": [],
  "itemNames": [],
  "roundNo": 2,
  "unitCount": 15,
  "submittedCount": 2,
  "guidelineId": "7a1d9e44-3c0b-4f7e-9d52-b8e6f1c02a93",
  "guidelineGroups": [
    {
      "group": "annotator",
      "text": "先讀完整則評論，再判斷。",
      "files": [{ "index": 0, "fileName": "a.pdf", "mediaType": "application/pdf" }]
    },
    { "group": "reviewer", "text": "主要面向不清楚時選無法裁決。", "files": [] }
  ],
  "current": {
    "unitId": "4b0c7f5e-2d61-4a8e-9f13-6c5d0e7a1b24",
    "branch": null,
    "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
    "sampleId": "absa-001",
    "annotator": {
      "annotatorId": "0d6e1c92-58b7-4f3a-8c04-a9e2b7d51f60",
      "name": "王小明",
      "code": "K7QX3M"
    },
    "position": 3
  }
}
```

（`outputTypes` 省略。）

### 欄位遮蔽

| 欄位                                  | 誰看不到 | 遮蔽後的值                   |
| :------------------------------------ | :------- | :--------------------------- |
| 標記員的 Email 與登入帳號、帳號識別碼 | 每個人   | 不在回應裡                   |
| 還有幾位標記員沒送出、有沒有存過草稿  | 每個人   | 不在回應裡                   |
| 單位歸哪一位審核員                    | 每個人   | 不在回應裡                   |
| 有沒有要先讀說明                      | —        | 審核員不必確認，沒有這個欄位 |

測試集答案隔離：無。沒有題目以外的內容，不說切分。

### 錯誤

[§錯誤](#錯誤)。`REVIEW_OWN_ITEM_PENDING` 有兩種：網址那一筆自己還沒送出；或他有單位，但每一個都要先送出自己的。帶哪一位標記員都一樣，也不說他存不存在。

## listReviewWorkspaceUnits

- **Method / Path**：`GET …/review-workspace-units`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

`limit`（1–100，預設 20，畫面送 50）、`offset`（0 以上），同標記員。順序固定：清單的順序，同一筆照名額順序；沒有篩選。

### Response

分頁照 [A3](../../../../docs/development/rules/api-agent-rules.mdx#a3-分頁)；`total` 等於 `unitCount`。空的一頁同標記員。列出四種單位：歸他的、他的帳號審過的、他能仲裁的、他裁定過的；最後一種在仲裁送得出去（#1350）之後才有。一列（`ReviewWorkspaceUnitData`）：

| 欄位                                      | 型別                                         | nullable | 說明                                                             |
| :---------------------------------------- | :------------------------------------------- | :------- | :--------------------------------------------------------------- |
| `unitId`                                  | string（UUID）                               | 否       |                                                                  |
| `position`                                | integer                                      | 否       | `offset` 加這一頁第幾列                                          |
| `annotator`                               | `ReviewAnnotatorData`                        | 否       |                                                                  |
| `state`                                   | `"pending"` \| `"disputed"` \| `"finalized"` | 否       | 待審、爭議中、已定稿                                             |
| `blocked`                                 | boolean                                      | 否       | 自己還沒送出這一筆：列出但停用，上一筆、下一筆跳過               |
| `sample`                                  | object                                       | 否       | 這一筆的共用資訊。同一筆的每一列都相同，畫面只在表頭畫一次       |
| `sample.datasetItemId`                    | string（UUID）                               | 否       | 分組的鍵；同一筆的列一定相鄰，可能跨頁                           |
| `sample.sampleId`                         | string                                       | 否       | 同外框                                                           |
| `sample.unitCount`                        | integer                                      | 否       | 這一筆在左欄共幾列，就是表頭的標記員人數                         |
| `sample.summary`                          | string                                       | 是       | 同標記員，最多 1,000 個字元加「…」。`null` 時畫面顯示 `sampleId` |
| `sample.turnCount`、`sample.speakerCount` | integer                                      | 是       | 同標記員                                                         |

```json
{
  "items": [
    {
      "unitId": "4b0c7f5e-2d61-4a8e-9f13-6c5d0e7a1b24",
      "position": 3,
      "annotator": {
        "annotatorId": "0d6e1c92-58b7-4f3a-8c04-a9e2b7d51f60",
        "name": "王小明",
        "code": null
      },
      "state": "pending",
      "blocked": false,
      "sample": {
        "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
        "sampleId": "absa-001",
        "unitCount": 3,
        "summary": "甜點普通，但是咖啡值得再來。",
        "turnCount": null,
        "speakerCount": null
      }
    }
  ],
  "total": 15,
  "limit": 1,
  "offset": 2,
  "hasMore": true,
  "totalPages": 15,
  "nextOffset": 3
}
```

### 欄位遮蔽

同外框。`blocked` 的列也沒有任何答案。左欄不說自己有沒有決策草稿：那是畫面自己的事。測試集答案隔離：無。

### 錯誤

[§錯誤](#錯誤)。

## getReviewWorkspaceUnit

- **Method / Path**：`GET …/review-workspace-units/{unitId}`
- **模組（tag）**：`task`
- **角色**：審核員，不必是歸他的

### Request

[§路徑與 `runType`](#路徑與-runtype)。

### Response

`ReviewWorkspaceUnitContentData`：

| 欄位                                                                    | 型別                      | nullable | 說明                                                                                                                             |
| :---------------------------------------------------------------------- | :------------------------ | :------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `unitId`、`datasetItemId`                                               | string（UUID）            | 否       |                                                                                                                                  |
| `state`                                                                 | 同左欄                    | 否       | 橫幅的 pill 與狀態軌用                                                                                                           |
| `branch`                                                                | 下表六種之一              | 否       | 畫面**只看它**決定畫什麼                                                                                                         |
| `fields`                                                                | `ItemFieldData[]`         | 否       | 題目；對話串一則一則給（`format` 是 `turns`），同標記員                                                                          |
| `answer.revision`                                                       | string                    | 否       | 看的是哪一版答案，64 個十六進位字元的雜湊。看不出標記員存過或送出過幾次；#1229 送出審核時送回                                    |
| `answer.outputs`                                                        | `ReviewedOutputData[]`    | 否       | 依設定的順序                                                                                                                     |
| `answer.outputs[]` 的 `outputType`、`value`、`bypassed`、`bypassReason` | 同 `AnnotationOutputData` | —        | 標記員送出的原樣                                                                                                                 |
| `answer.outputs[].answerMark`                                           | string                    | 是       | 這一種答案的記號，存決策時原樣送回。只在 `reviewable` 有                                                                         |
| `entities`                                                              | `Mark[]`                  | 否       | 純關係任務在修正區可以選的實體；其他任務與其他分支是空陣列。`Mark` 同 `AnswerMarkData`，沒有位置時不放 `start`、`end`、`segment` |
| `draft`                                                                 | `ReviewDraftData`         | 是       | 只在 `reviewable` 有；沒存過時也有，`decisions` 是空的                                                                           |

| `branch`       | 意思                          |
| :------------- | :---------------------------- |
| `reviewable`   | 可互動的審核卡                |
| `arbitration`  | 他可以仲裁（畫面由 #1350 做） |
| `own_dispute`  | 他審的，正在爭議中            |
| `finalized`    | 已定稿                        |
| `off_roster`   | 他不在名冊上                  |
| `not_assigned` | 不歸他                        |

空的單位不在這裡，由外框的 `current` 說。

`ReviewDraftData`：

| 欄位                     | 型別                                   | nullable | 說明                                                                                                                   |
| :----------------------- | :------------------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------- |
| `revision`               | string                                 | 否       | 下一次存要送的記號                                                                                                     |
| `decisions`              | `ReviewDecisionData[]`                 | 否       | 還原得回來的那幾種。答案改過的那幾種不在裡面                                                                           |
| `outdatedCount`          | integer                                | 否       | 標記員改過答案，所以沒有還原、要重新決定的有幾種。沒有是 0。只有個數，不說是哪幾種、改了什麼；重新決定、存下之後就是 0 |
| `decisions[].outputType` | string                                 | 否       |                                                                                                                        |
| `decisions[].decision`   | `"accept"` \| `"modify"` \| `"bypass"` | 否       | 通過、修正、無法裁決                                                                                                   |
| `decisions[].reason`     | string                                 | 否       | 沒有是空字串                                                                                                           |
| `decisions[].edited`     | boolean                                | 否       | 存的時候改過修正內容。畫面手上沒有那份內容時，這一種不還原並提示                                                       |

```json
{
  "unitId": "4b0c7f5e-2d61-4a8e-9f13-6c5d0e7a1b24",
  "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
  "state": "pending",
  "branch": "reviewable",
  "fields": [{ "name": "review", "role": "input", "format": "text", "text": "甜點普通。" }],
  "answer": {
    "revision": "77ac…",
    "outputs": [
      {
        "outputType": "single_label",
        "value": { "paths": [["positive"]] },
        "bypassed": false,
        "bypassReason": "",
        "answerMark": "9f2c…"
      }
    ]
  },
  "entities": [],
  "draft": {
    "revision": "c81e…:1",
    "outdatedCount": 0,
    "decisions": [
      { "outputType": "single_label", "decision": "bypass", "reason": "語氣不明", "edited": false }
    ]
  }
}
```

### 欄位遮蔽

| 欄位                                                                       | 誰看不到               | 遮蔽後的值                          |
| :------------------------------------------------------------------------- | :--------------------- | :---------------------------------- |
| 題目、答案、理由                                                           | 自己還沒送出同一筆的人 | `409`，沒有內容                     |
| 決策草稿                                                                   | 本人以外的每個人       | `draft` 是 `null`，和沒有草稿時相同 |
| 單位歸誰、別的審核員有沒有動作                                             | 每個人                 | 不在回應裡                          |
| 標記員第幾次送出、什麼時候、花了多久；改了什麼（`outdatedCount` 只有個數） | 每個人                 | 不在回應裡；`revision` 是雜湊       |
| 用途是輸出、沒有用途、受保護的欄位（**答案**）                             | 每個人                 | 名稱與值都不在，也不說有            |

測試集答案隔離：`fields`、`entities` 只來自可公開而且用途是輸入或背景參考的欄位，以及標記員自己的作答。沒有標準答案、切分，也沒有遮蔽的記號。

### 錯誤

[§錯誤](#錯誤)。單位不存在、是別的回合的、被排除，都是同一個 `404`；畫面帶著網址重讀外框。

## updateReviewDraft

- **Method / Path**：`PUT …/review-workspace-units/{unitId}/review-draft`
- **模組（tag）**：`task`
- **角色**：審核員，單位歸他、待審、他在名冊上

存下這個單位目前全部的決策，取代之前那一份。每一次選、取消或改理由都存。

### Request

`ReviewDraftRequest`：

| 位置 | 欄位                     | 型別     | 必填 | 驗證                                                                           |
| :--- | :----------------------- | :------- | :--- | :----------------------------------------------------------------------------- |
| body | `revision`               | string   | 是   | 讀到或上次存到的那一個，最多 128 個字元                                        |
| body | `decisions`              | array    | 是   | 每一種輸出類型至多一項；取消的不放。可以是空的                                 |
| body | `decisions[].outputType` | string   | 是   | 這個任務有的                                                                   |
| body | `decisions[].decision`   | 同上三種 | 是   |                                                                                |
| body | `decisions[].reason`     | string   | 是   | 最多 500 個字元（Unicode 碼位），不得有落單的代理字元；`accept` 時必須是空字串 |
| body | `decisions[].edited`     | boolean  | 是   | 修正內容現在和受審的答案不同                                                   |
| body | `decisions[].answerMark` | string   | 是   | 做這個決策時畫面上那一種的記號。64 個小寫十六進位字元                          |

body 最多 256 KiB，授權通過之後才讀。**不送修正內容**：它只留在頁籤裡。

### Response

`200`，`ReviewDraftSavedData`：只有 `revision`。內容和存著的相同時也是 `200`，沒有寫入。

### 欄位遮蔽

不附內容。測試集答案隔離：無。

### 錯誤

[§錯誤](#錯誤)。答案剛被標記員改過**不是錯誤**：照存，下次讀回時那一種不還原，算進 `outdatedCount`。

## getReviewGuidelineFile

- **Method / Path**：`GET …/review-guideline-files/{group}/{index}`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

| 位置  | 欄位          | 型別                          | 必填 | 驗證                   |
| :---- | :------------ | :---------------------------- | :--- | :--------------------- |
| path  | `group`       | `"annotator"` \| `"reviewer"` | 是   | 其他值 `404`           |
| path  | `index`       | string（整數）                | 是   | 沒有那一個 `404`       |
| query | `guidelineId` | string（UUID）                | 是   | 不是釘住的那一版 `404` |

### Response

檔案本身，標頭與 PDF 內嵌的規則同 `getAnnotationGuidelineFile`。

### 欄位遮蔽

其他版本：`404`，和沒有那個檔案相同。測試集答案隔離：說明是專案負責人寫的檔案，不碰資料集；審核員那一組可能有範例答案，標記員打這個端點是 `404`。

### 錯誤

`401`、`403`、`404`、`422`，儲存故障 `500`。

## 錯誤

拒絕時沒有任何寫入，`data` 是 `null`，不附單位、姓名或另一份草稿。

| HTTP          | `code`                         | 哪些端點           | 觸發條件                                                 | 畫面                                                                      |
| :------------ | :----------------------------- | :----------------- | :------------------------------------------------------- | :------------------------------------------------------------------------ |
| 401、403、422 | 既有的碼                       | 全部               | [§授權順序](#授權順序)。`422` 另含不認得或重複的輸出類型 | 同標記員                                                                  |
| 404           | `NOT_FOUND`                    | 全部               | 看不到任務、不是審核員；單位不在這一次執行裡             | 帶著網址重讀外框；外框也 `404` 就是「找不到這個任務」或導回清單，同標記員 |
| 413           | `ANNOTATION_REQUEST_TOO_LARGE` | 存草稿             | body 超過 256 KiB。沿用現有的碼                          | 正常使用不會發生；當作沒有存下來，不自動再試                              |
| 409           | `REVIEW_OWN_ITEM_PENDING`      | 外框、單位、存草稿 | 自己也被指派標記這一筆，還沒送出                         | 導回清單並顯示那一句；沒送出的草稿留著                                    |
| 409           | `REVIEW_UNIT_NOT_REVIEWABLE`   | 存草稿             | 不歸他了、不在名冊上、不是待審                           | 重讀那一個單位，照新的 `branch` 畫；丟掉它的決策與修正內容                |
| 409           | `REVIEW_DRAFT_CONFLICT`        | 存草稿             | 內容不同，而記號不是現在的                               | 決策留著，請他重新載入，不再自動試                                        |
| 500           | `INTERNAL_ERROR`               | 全部               | 平台出錯；存草稿時**不確定有沒有存入**                   | 存草稿：當作沒有存下來並自動再試                                          |

### 一個單位在畫面上是一份快照

`answer`（`revision`、`outputs`、每一種的 `answerMark`）、`entities`、決策、修正內容與 `draft.revision` 是同一份，不拆開換。

- **背景重讀**（切回頁籤、網路恢復、換語言）讀到不同的 `answer.revision` 或 `draft.revision`：只看 `branch` 有沒有變，其他整份不用。之後存草稿仍送快照裡的 `answerMark` 與記號；舊的 `answerMark` 照存，下次打開時那一種不還原
- **`draft.revision` 只由自己存成功的回應更新**。從背景重讀拿來用，會用舊的決策蓋掉別的視窗較新的那一份；不拿就會得到 `REVIEW_DRAFT_CONFLICT`
- **重新打開**（重新載入，或從別的單位換回來）才整份換成新讀到的：`answerMark` 相同的那幾種留著決策與修正內容，不同的那幾種兩樣都丟掉

### 自動再試

- 同一個單位一次只送一個請求；送的期間又改了，等回來再送最新的那一份，記號用剛拿到的
- 連線中斷或 `5xx`：重試時送**同一份內容與記號**。之前其實有存入的話，內容相同就是 `200`
- 失敗之後他又改了決策：先把失敗的那一份送成功，再送新的。不這樣做的話，上一次其實有存入時，新的會被誤判成別的視窗存的

## 誰拿到什麼

一列一種人，一欄一個端點；「—」是 `404`，和任務不存在逐字相同。由 `test_review_access_matrix.py` 逐格驗。

| 誰                                                 | 外框             | 左欄                                           | 一個單位                               | 存草稿 | 說明檔案 |
| :------------------------------------------------- | :--------------- | :--------------------------------------------- | :------------------------------------- | :----- | :------- |
| 沒有登入                                           | `401`            | `401`                                          | `401`                                  | `401`  | `401`    |
| 標記員、只當專案負責人、沒有任務角色、停用或移除的 | —                | —                                              | —                                      | —      | —        |
| 審核員，單位歸他、待審                             | 有               | 他的份量                                       | 題目、受審的答案、實體、自己的草稿     | 寫得進 | 兩組     |
| 審核員，單位歸別人或沒有人接手                     | 有               | 沒有這一個                                     | 題目、受審的答案；沒有草稿，也不說歸誰 | `409`  | 兩組     |
| 審核員，不在名冊上                                 | 有               | 他送出過審核的                                 | 題目、受審的答案                       | `409`  | 兩組     |
| 審核員，單位爭議中或已定稿                         | 有               | 歸他的、他審過的、他能仲裁的、他裁定過的       | 題目、受審的答案；沒有任何人的決策     | `409`  | 兩組     |
| 審核員，**自己還沒送出同一筆**                     | 開那一筆時 `409` | 照列，`blocked` 是真的；有摘要與姓名，沒有答案 | `409`                                  | `409`  | 兩組     |

審核員和標記員是同一個人時，只看路徑上的作用角色；以標記員身分打這五個端點是 `404`。`blocked` 的列照規格 04-01 第 90、91 條、04-02 §審核員的導覽單位 第 14 條與 04-01-S217：姓名、審核狀態、筆數與人數不變，不給的是答案、標記分布與理由。那一列只有上面列出的鍵：沒有差異的個數、`answerMark`、`revision`、任何時間、有沒有草稿、歸誰；外框的數字只算他自己那一份。左欄的摘要是題目的文字，他自己標這一筆時本來就看得到（規格 04-01 第 91 條）。

## 一定不會出現的

五個端點的本文、標頭、錯誤訊息與 log 都適用。怎麼證明見 `system-design.md` §測試。

| 內容                                                 |
| :--------------------------------------------------- |
| 標準答案、切分、是不是測試集題目、受保護欄位的名稱   |
| 別的審核員的決策、理由、修正內容，或「他已經有動作」 |
| 標記員還沒送出的內容，或「他存過草稿」               |
| 標記員的 Email 與登入帳號                            |
| 作答、理由與決策出現在 log                           |

## 給後面的單

已定稿的單位走的是哪一條路（直接通過、仲裁、裁定或例外）不在本單：由 #1229 在第一次能定稿時加進 `getReviewWorkspaceUnit`，在那之前狀態軌不標走過的路。

Python 介面，標明檔案的只在 `task` 模組內用：

```python
# answer_diff.py；合併鍵用 answer_values.py 現有的 merge_key、answer_entries
def compare(annotator: Output, reviewer: Output, form: AnswerFormat) -> OutputDiff: ...
def mark_text(mark: Mark, texts: Sequence[str]) -> str: ...
def answer_mark(output: Output, form: AnswerFormat) -> str: ...

@dataclass(frozen=True, slots=True)
class OutputDiff:
    items: tuple[DiffItem, ...]   # 空的就是相同

    @property
    def same(self) -> bool: ...

@dataclass(frozen=True, slots=True)
class DiffItem:
    item_key: str                 # 同一種輸出類型裡不重複、固定；整個值時是固定的一個字串
    before: object | None         # 標記員的；None 是新增的
    after: object | None          # 審核員的；None 是移除的

# answer_revision.py
def review_revision(assignment_id: UUID, record_id: UUID, version: int) -> str: ...

# service/review_viewer.py
class ReviewViewerReader:
    async def viewer(self, task_id: UUID, user_id: UUID, membership_id: UUID) -> ReviewViewer: ...
    async def own_open_items(self, run_id: UUID, user_id: UUID, item_ids: Collection[UUID]) -> frozenset[UUID]: ...
    async def branch(self, viewer: ReviewViewer, unit: ReviewUnitRow | None) -> ReviewBranch: ...
```

| 誰           | 用什麼                                                                                                     |
| :----------- | :--------------------------------------------------------------------------------------------------------- |
| #776         | `ReviewerShareRepository`、`own_open_items`、`branch`                                                      |
| #1229        | `compare`、`branch`、`review_revision`；`REVIEW_OWN_ITEM_PENDING` 與 `REVIEW_UNIT_NOT_REVIEWABLE` 同義沿用 |
| #1350、#1259 | `compare` 的 `item_key` 當爭議項的鍵；`branch`                                                             |
