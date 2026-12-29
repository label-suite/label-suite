# API Contract

兩個新的端點，沒有改既有的，沒有 BREAKING。設計與理由見 `system-design.md`。

## 端點總覽

| Method | Path                                                                            | operationId       | 模組（tag） | 角色                         | 異動 |
| :----- | :------------------------------------------------------------------------------ | :---------------- | :---------- | :--------------------------- | :--- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-units`                 | `listReviewUnits` | `task`      | 路徑上的作用角色：只有審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-items/{datasetItemId}` | `getReviewItem`   | `task`      | 同上                         | 新增 |

`listAnnotationItems` 不變：以審核員身分讀它照舊是空的一頁，畫面不再呼叫。`getAnnotationTask` 對審核員仍然沒有筆數，由 #1479 加。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                          | 異動 | 摘要                                                             |
| :--------------------------- | :-------------------------- | :--- | :--------------------------------------------------------------- |
| `error-codes.mdx`            | §task 的審核工作區          | 修改 | `REVIEW_OWN_ITEM_PENDING` 多一個端點 `getReviewItem`；沒有新的碼 |
| `endpoint-authorization.mdx` | §審核員清單的端點（規劃中） | 新增 | 兩列；答案：無                                                   |
| 兩份                         | §決策紀錄                   | 新增 | 各一列，標為規劃                                                 |

## 共用契約

- envelope、cookie 身分、`Cache-Control: private, no-store`、分頁、`404` 的寫法同 `listReviewWorkspaceUnits`；語言照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)，成功的 `Content-Language` 是 `en`
- `listReviewUnits` 帶 `Vary: Accept-Language`：摘要的「N 筆資料」與搜尋比對的字依語言
- 沒有審核員的參數：永遠是登入的那一位。送了沒宣告的 query 參數會被忽略
- 使用者寫的字原樣給，畫面一律當純文字

### 授權順序

| 順序 | 檢查                                                     | 不成立時                      |
| ---: | :------------------------------------------------------- | :---------------------------- |
|    1 | 登入                                                     | `401 AUTH_REQUIRED`           |
|    2 | 作用角色是審核員，他現在有這個身分；任務沒有封存、發布過 | `404 NOT_FOUND`               |
|    3 | 平台開著審核員的 `annotation.review`                     | `403 PERMISSION_DENIED`       |
|    4 | 請求的形狀                                               | `422 VALIDATION_FAILED`       |
|    5 | 只有 `getReviewItem`：那一筆在這次執行裡                 | `404 NOT_FOUND`               |
|    6 | 只有 `getReviewItem`：自己沒有那一筆還沒送出的標記       | `409 REVIEW_OWN_ITEM_PENDING` |
|    7 | 只有 `getReviewItem`：那一筆有他的單位                   | `404 NOT_FOUND`               |

第 6 列先於第 7 列，所以被擋下的人看不出那一筆有沒有單位。

## listReviewUnits

- **Method / Path**：`GET …/review-units`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

| 位置  | 欄位         | 型別                                         | 必填             | 驗證                                                       |
| :---- | :----------- | :------------------------------------------- | :--------------- | :--------------------------------------------------------- |
| path  | `taskId`     | string（UUID）                               | 是               | 格式不對 `404`                                             |
| path  | `actingRole` | `"reviewer"`                                 | 是               | 其他值 `404`                                               |
| query | `runType`    | `"dry_run"` \| `"official_run"`              | 是               | 不合法 `422`                                               |
| query | `state`      | `"pending"` \| `"disputed"` \| `"finalized"` | 否               | 不合法 `422`                                               |
| query | `search`     | string                                       | 否               | 去掉前後空白後最多 200 個碼位，超過 `422`；空的等於沒有    |
| query | `timeZone`   | string                                       | 有 `search` 時是 | 裝置的 IANA 時區，舊名也認得；最多 64 個字元；不認得 `422` |
| query | `limit`      | integer                                      | 否               | 1–100，預設 20                                             |
| query | `offset`     | integer                                      | 否               | 0 以上，預設 0                                             |

順序固定：清單的順序，同一筆照名額順序；沒有排序參數。`state` 與 `search` 都要符合。`search` 比對什麼見 `system-design.md` §搜尋。

### Response

分頁照 [A3](../../../../docs/development/rules/api-agent-rules.mdx#a3-分頁)，另加：

| 欄位        | 型別    | nullable | 說明                                                                              |
| :---------- | :------ | :------- | :-------------------------------------------------------------------------------- |
| `unitCount` | integer | 否       | 他在這個階段共幾個單位，**不看** `state` 與 `search`；是 0 才是「目前尚無資料。」 |

`items[]` 是 `ReviewListUnitData`：

| 欄位             | 型別                                         | nullable | 說明                                                           |
| :--------------- | :------------------------------------------- | :------- | :------------------------------------------------------------- |
| `unitId`         | string（UUID）                               | 否       | 一列的識別                                                     |
| `datasetItemId`  | string（UUID）                               | 否       | 分組的鍵，也是進工作區的網址用的；同一筆的列一定相鄰，可能跨頁 |
| `sampleId`       | string                                       | 否       | 顯示的編號，同標記員的清單                                     |
| `summary`        | string                                       | 否       | 同標記員的清單，最多 1,000 個碼位加「…」                       |
| `annotator`      | `ReviewAnnotatorData`                        | 否       | 既有的 schema：`annotatorId`、`name`、`code`                   |
| `state`          | `"pending"` \| `"disputed"` \| `"finalized"` | 否       |                                                                |
| `action`         | `"edit"` \| `"arbitrate"`                    | 否       | 他這時對這個單位的動作；自己還沒送出的列也給，按鈕停用         |
| `submittedAt`    | string（date-time，UTC）                     | 否       | 那位標記員第一次送出的時間                                     |
| `lastAction`     | string                                       | 是       | 最後動作；畫面不認得的值原樣顯示                               |
| `lastActivityAt` | string（date-time，UTC）                     | 是       | 和 `lastAction` 同時有或沒有                                   |
| `review`         | `ReviewListContentData`                      | 是       | `null`：**他自己還沒送出這一筆的標記**，沒有別的意思           |

`ReviewListContentData`：

| 欄位              | 型別                         | nullable | 說明                                                                           |
| :---------------- | :--------------------------- | :------- | :----------------------------------------------------------------------------- |
| `answersDeferred` | boolean                      | 否       | `true`：這一筆放不下，`results`、`statistics` 是 `null`，用 `getReviewItem` 補 |
| `results`         | `ReviewListResultData[]`     | 是       | 那位標記員的答案，每一種輸出類型一筆，依設定的順序                             |
| `statistics`      | `ReviewListStatisticsData[]` | 是       | 那一筆樣本的分布，依設定的順序；同一筆的每一列都相同                           |
| `totalTime`       | `ReviewTotalTimeData`        | 是       | 累計耗時；`null`：這種列沒有這一項，畫面整行不畫                               |

`ReviewListResultData`：

| 欄位         | 型別                                                | nullable | 說明                                                                                                                      |
| :----------- | :-------------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------ |
| `outputType` | string                                              | 否       | 名稱取自 `getAnnotationTask` 的 `outputTypes`                                                                             |
| `lines`      | string[][]                                          | 是       | 一行一個陣列，裡面的幾段依序相連，畫面先在段與段之間換行；合計最多 40 個碼位，超過加「…」；`null` 是沒作答，或 `bypassed` |
| `bypassed`   | boolean                                             | 否       | 標了「無法判定」；不給理由                                                                                                |
| `tone`       | `"within"` \| `"over_one"` \| `"over_one_and_half"` | 是       | 評分偏離平均幾個標準差；不是評分或 `bypassed` 時 `null`                                                                   |

`ReviewListStatisticsData`：

| 欄位           | 型別                                                               | nullable | 說明                                                                                           |
| :------------- | :----------------------------------------------------------------- | :------- | :--------------------------------------------------------------------------------------------- |
| `outputType`   | string                                                             | 否       |                                                                                                |
| `presentation` | `"labels"` \| `"scores"` \| `"spans"` \| `"relations"` \| `"text"` | 否       | 畫面照它選寫法，不看 `outputType`                                                              |
| `counts`       | `{ name: string, count: integer }[]`                               | 否       | 次數最多的最多 10 個，由多到少，同次數照設定的順序，關係照第一次出現的順序；評分與文字是空陣列 |
| `hasMore`      | boolean                                                            | 否       | 還有沒列出的標籤                                                                               |
| `dimensions`   | `{ name: string \| null, mean, std, lower, upper }[]`              | 否       | 依設定的順序，沒有四捨五入；只有一個維度時 `name` 是 `null`；沒有人評的維度不列                |

`counts` 與 `dimensions` 都空、而且 `presentation` 不是 `text`：沒有可統計的答案，寫「（無）」。

`ReviewTotalTimeData`：

| 欄位         | 型別                        | nullable | 說明                                                              |
| :----------- | :-------------------------- | :------- | :---------------------------------------------------------------- |
| `state`      | `"measured"` \| `"unknown"` | 否       | 有任何一段算不出來就是 `unknown`；一段時間都沒有記錄到也是（A-3） |
| `leadTimeMs` | integer                     | 是       | 恰好在 `measured` 時有值                                          |

```json
{
  "items": [
    {
      "unitId": "4b0c7f5e-2d61-4a8e-9f13-6c5d0e7a1b24",
      "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
      "sampleId": "absa-001",
      "summary": "餐點份量十足，服務生態度親切。",
      "annotator": {
        "annotatorId": "0d6e1c92-58b7-4f3a-8c04-a9e2b7d51f60",
        "name": "王小明",
        "code": null
      },
      "state": "pending",
      "action": "edit",
      "submittedAt": "2026-12-28T07:24:00Z",
      "lastAction": "submitted",
      "lastActivityAt": "2026-12-28T07:24:00Z",
      "review": {
        "answersDeferred": false,
        "results": [
          {
            "outputType": "single_dimension",
            "lines": [["5"]],
            "bypassed": false,
            "tone": "over_one"
          }
        ],
        "statistics": [
          {
            "outputType": "single_dimension",
            "presentation": "scores",
            "counts": [],
            "hasMore": false,
            "dimensions": [
              {
                "name": null,
                "mean": 4.333333333333333,
                "std": 0.4714045207910317,
                "lower": 3.6262265521467856,
                "upper": 5.04044011451988
              }
            ]
          }
        ],
        "totalTime": { "state": "measured", "leadTimeMs": 45000 }
      }
    }
  ],
  "total": 1,
  "limit": 20,
  "offset": 0,
  "unitCount": 4
}
```

（其餘分頁欄位省略。）

### 欄位遮蔽

| 欄位                                                 | 誰看不到                                 | 遮蔽後的值 |
| :--------------------------------------------------- | :--------------------------------------- | :--------- |
| `review`（標記結果、統計、累計耗時、放不放得下）     | 自己也被指派標記那一筆、還沒送出的審核員 | `null`     |
| `review.totalTime`                                   | 對這個單位只有仲裁資格的，或只裁定過的   | `null`     |
| 理由、修正值、定案結果；單位歸誰、誰審的；別人的草稿 | 每個人                                   | 不在回應裡 |
| 標記員的 Email、登入帳號、帳號識別碼                 | 每個人                                   | 不在回應裡 |

測試集答案隔離：無。沒有標準答案、切分、測試集或受保護欄位的任何內容、名稱與記號。

### 錯誤

| HTTP | 觸發條件                                                             |
| :--- | :------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                      |
| 403  | `PERMISSION_DENIED`：審核員那一格關掉                                |
| 404  | `NOT_FOUND`：看不到的任務，或沒有審核員身分                          |
| 422  | `VALIDATION_FAILED`：`errors` 只指出參數，不帶送來的字               |
| 500  | `INTERNAL_ERROR`：搜尋時有還沒備妥的字，或存著的資料壞了；不說缺什麼 |

## getReviewItem

- **Method / Path**：`GET …/review-items/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：審核員

只在清單的某一筆 `answersDeferred` 是 `true` 時才用。

### Request

`taskId`、`actingRole`、`runType` 同上；path `datasetItemId` 是 string，格式不對和不存在是同一個 `404`。

### Response

`ReviewListItemData`：

| 欄位            | 型別                                                    | nullable | 說明                             |
| :-------------- | :------------------------------------------------------ | :------- | :------------------------------- |
| `datasetItemId` | string（UUID）                                          | 否       |                                  |
| `statistics`    | `ReviewListStatisticsData[]`                            | 否       | 同清單                           |
| `units`         | `{ unitId: string, results: ReviewListResultData[] }[]` | 否       | 那一筆裡**他的**單位，照名額順序 |

### 欄位遮蔽

同 `listReviewUnits`；自己還沒送出時整個是 `409`，不是空的內容。測試集答案隔離：無。

### 錯誤

| HTTP          | 觸發條件                                                                  |
| :------------ | :------------------------------------------------------------------------ |
| 401、403、422 | 同 `listReviewUnits`                                                      |
| 404           | `NOT_FOUND`：看不到的任務；那一筆不在這次執行、全部被排除，或沒有他的單位 |
| 409           | `REVIEW_OWN_ITEM_PENDING`：自己還沒送出那一筆                             |
| 500           | `INTERNAL_ERROR`：存著的資料壞了                                          |
