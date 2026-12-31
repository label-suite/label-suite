# API Contract

專案負責人的四個端點；三個既有的讀取開始有負責人裁定的值。設計見 `system-design.md`，畫面見 `ui-design.md`。沒有寫到的照 `annotation-arbitration/api-contract.md` 與 `final-exceptions/api-contract.md`。

## 端點總覽

`{base}` 是 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}`，`actingRole` 只能是 `project_leader`。

| Method | Path                                           | operationId              | 模組（tag） | 角色       | 異動                            |
| :----- | :--------------------------------------------- | :----------------------- | :---------- | :--------- | :------------------------------ |
| GET    | `{base}/leader-rulings`                        | `listLeaderRulings`      | `task`      | 專案負責人 | 新增                            |
| GET    | `{base}/leader-rulings/{unitId}`               | `getLeaderRuling`        | `task`      | 專案負責人 | 新增                            |
| PUT    | `{base}/leader-rulings/{unitId}/leader-ruling` | `updateLeaderRuling`     | `task`      | 專案負責人 | 新增                            |
| GET    | `{base}/final-exceptions`                      | `listFinalExceptions`    | `task`      | 專案負責人 | 新增                            |
| GET    | `{base}/review-workspace-units/{unitId}`       | `getReviewWorkspaceUnit` | `task`      | 不變       | 列舉多負責人裁定的值、`ruledAs` |
| GET    | `{base}/exception-items/{exceptionId}`         | `getExceptionItem`       | `task`      | 專案負責人 | `ruler` 多 `ruledAs`            |

端點 103 → 107（main `44491a3c1` 的 `backend/openapi.json` 是 103 個）。列舉加值與可以省略的欄位，沒有 **BREAKING**。`updateReviewArbitration` 等鎖時不再是審核員，從 `403` 改成 `404`（和停用相同）；`updateLeaderRuling` 加進 `frontend/nginx.conf` 的 6m 路徑。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

由 `tasks.md` 1.3 先改成規劃。

| 文件                         | 節                | 異動 | 摘要                                                               |
| :--------------------------- | :---------------- | :--- | :----------------------------------------------------------------- |
| `error-codes.mdx`            | §task 的仲裁      | 修改 | 加 `LEADER_RULING_NOT_OPEN`；四個 `ARBITRATION_*` 多一個會回的端點 |
| `endpoint-authorization.mdx` | §最終例外池的端點 | 修改 | 四列                                                               |

## 授權

四個都是 `TASK_DETAIL_VIEW` 加「只限專案負責人」，看路徑上的作用角色。「裁定爭議」「處置最終例外」的鍵維持待啟用。看不到任務、角色不對、階段沒有執行是 `404 NOT_FOUND`；那一格關著是 `403 PERMISSION_DENIED`。

## listLeaderRulings

- **Method / Path**：`GET {base}/leader-rulings`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

`runType`、`limit`（預設 20）、`offset`。

### Response

分頁照共用契約，`total` 是單位數；另有：

| 欄位                       | 型別                                                | nullable | 說明                                                  |
| :------------------------- | :-------------------------------------------------- | :------- | :---------------------------------------------------- |
| `itemCount`                | integer                                             | 否       | 全部開放單位的爭議項數，標題用                        |
| `opening`                  | `"no_arbiter"` \| `"arbiters_involved"` \| `"none"` | 否       | 為什麼開放；`none` 是有能裁的仲裁者而且沒有開放的單位 |
| `outputTypes`、`itemNames` | 同 `getReviewWorkspace`                             | 否       | 答案怎麼寫、預覽要的設定                              |

每一列：

| 欄位                                  | 型別                  | nullable | 說明               |
| :------------------------------------ | :-------------------- | :------- | :----------------- |
| `unitId`、`datasetItemId`、`sampleId` | 同審核單位的左欄      | 否       |                    |
| `annotator`、`reviewer`               | `ExceptionPersonData` | 否       |                    |
| `itemCount`                           | integer               | 否       | 這個單位有幾項     |
| `isBlocked`                           | boolean               | 否       | 自己還沒送出同一筆 |

### 欄位遮蔽

沒有答案、理由。有能裁的仲裁者的單位不列，也不說有幾個。

### 錯誤

[§錯誤](#錯誤) 的 `404`、`403`、`422`。

## getLeaderRuling

- **Method / Path**：`GET {base}/leader-rulings/{unitId}`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

path 與 `runType`。

### Response

| 欄位             | 型別                        | nullable | 說明                                               |
| :--------------- | :-------------------------- | :------- | :------------------------------------------------- |
| `unitId`         | string                      | 否       |                                                    |
| `fields`         | 同 `getReviewWorkspaceUnit` | 否       | 題目                                               |
| `answer`         | 同左的 `answer.outputs`     | 是       | 標記員送出的整份；`isBlocked` 時 `null`            |
| `reviewRevision` | string                      | 是       | 確認時送回；`isBlocked` 時 `null`                  |
| `arbitration`    | `ArbitrationData`           | 是       | 和仲裁者拿到的同一份；`isBlocked` 時 `null`        |
| `hiddenItems`    | `{ outputType, count }[]`   | 否       | `isBlocked` 時每一種輸出類型有幾項；其他時候是空的 |
| `isBlocked`      | boolean                     | 否       |                                                    |

### 欄位遮蔽

| 欄位                                      | 誰看不到             | 遮蔽後的值                 |
| :---------------------------------------- | :------------------- | :------------------------- |
| `answer`、`arbitration`、`reviewRevision` | 自己還沒送出同一筆的 | `null`，只剩 `hiddenItems` |
| 審核員選「無法裁決」之前改過的內容        | 每個人               | 那一側是 `undecidable`     |
| 還沒送出的審核                            | 每個人               | 不在回應裡，也看不出有     |

測試集答案隔離：沒有標準答案、切分與記號。

### 錯誤

不開放、裁定過、不存在、被排除都是 `404`，分不出來。

## updateLeaderRuling

- **Method / Path**：`PUT {base}/leader-rulings/{unitId}/leader-ruling`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

body 和 `updateReviewArbitration` 相同（`ReviewArbitrationRequest`），授權之後才讀，最多 5 MiB。

```json
{
  "reviewRevision": "1",
  "items": [{ "outputType": "sentiment", "itemKey": "…", "choice": "reviewer", "reason": "" }],
  "startedAt": "2026-12-30T03:10:00.000Z",
  "leadTimeMs": 18000
}
```

### Response

| 欄位             | 型別                          | nullable | 說明                                                                 |
| :--------------- | :---------------------------- | :------- | :------------------------------------------------------------------- |
| `state`          | `"finalized"` \| `"disputed"` | 否       | **這一次裁定**讓單位變成什麼，從票算；重送時相同，不是單位現在的狀態 |
| `exceptionCount` | integer                       | 否       | 這一次裁定有幾項是兩者皆非，同樣從票算                               |

同一個人的同樣內容：`200`，沒有寫入，兩個欄位和第一次相同，例外項之後收尾過也一樣。不說回合有沒有結束。

### 欄位遮蔽

無。

### 錯誤

[§錯誤](#錯誤)。

## listFinalExceptions

- **Method / Path**：`GET {base}/final-exceptions`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

`runType`、`limit`（預設 20）、`offset`。

### Response

分頁照共用契約；`total` 是待處置的項數，和 `listExceptionItems`、概覽、成員管理相同。每一列：

| 欄位                                    | 型別                                                                 | nullable | 說明                              |
| :-------------------------------------- | :------------------------------------------------------------------- | :------- | :-------------------------------- |
| `exceptionId`、`sampleId`、`outputType` | string                                                               | 否       |                                   |
| `annotator`、`reviewer`                 | `ExceptionPersonData`                                                | 否       |                                   |
| `ruledAs`                               | `"arbiter"` \| `"leader_no_arbiter"` \| `"leader_arbiters_involved"` | 否       | 定案來源                          |
| `arbiter`                               | 同上的人                                                             | 是       | `ruledAs` 是 `arbiter` 時才有     |
| `reason`                                | string                                                               | 是       | 可以是空的；`isBlocked` 時 `null` |
| `enteredAt`                             | string（date-time）                                                  | 否       | 落入的時間                        |
| `isBlocked`                             | boolean                                                              | 否       |                                   |

### 欄位遮蔽

沒有答案與鍵。

### 錯誤

同 `listLeaderRulings`。

## getReviewWorkspaceUnit

- **Method / Path**：`GET {base}/review-workspace-units/{unitId}`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

| 欄位                                                          | 多的值                                                                                                                                                      |
| :------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `finalCard.basis[]`、`ruling` 各項的依據                      | `leader_annotator_no_arbiter`、`leader_reviewer_no_arbiter`、`leader_annotator_arbiters_involved`、`leader_reviewer_arbiters_involved`                      |
| `ruling.items[].by`                                           | `leader_no_arbiter`、`leader_arbiters_involved`                                                                                                             |
| `ruledAs`（新的欄位）                                         | `"arbiter"`、`"project_leader"` 或 `null`（還沒有人裁定）；還沒定稿時也有。`route` 不加值：負責人裁定而定稿的仍是 `arbitration`，例外收尾的仍是 `exception` |
| `finalCard.conflicts[].steps[].role`                          | 裁定那一段是 `project_leader`，`decision` 是 `annotator`、`reviewer`、`neither`                                                                             |
| `finalCard.conflicts[].steps[].isRuling`（新的欄位，boolean） | 這一段是裁定（仲裁者的與專案負責人的）；例外收尾、審核與標記是 `false`。專案負責人採某一邊時，只看角色分不出是裁定還是例外收尾                              |

### 欄位遮蔽

沒有裁定的理由。

### 錯誤

不變。

## getExceptionItem

- **Method / Path**：`GET {base}/exception-items/{exceptionId}`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

不變。

### Response

`ruler.role` 開始有 `project_leader`；`ruler` 多 `ruledAs`，值同 `listFinalExceptions`。

### 欄位遮蔽

不變。

### 錯誤

不變。

## 錯誤

拒絕時什麼都沒有寫入，先後照 `system-design.md` §確認裁定。

| HTTP | `code`                         | 觸發條件                               | 畫面                                                                   |
| :--- | :----------------------------- | :------------------------------------- | :--------------------------------------------------------------------- |
| 409  | `REVIEW_OWN_ITEM_PENDING`      | 自己也被指派標記同一筆，還沒送出       | 那個單位換成「送出後顯示」                                             |
| 409  | `ARBITRATION_ALREADY_RULED`    | 已經有人裁定                           | 既有的那一句，單位離開這一塊                                           |
| 409  | `ARBITRATION_REVIEW_CHANGED`   | 審核改過，或已經不在爭議中             | 既有的那一句；仍爭議中時選的留著，按「重新載入」才換；已定稿時單位離開 |
| 409  | `LEADER_RULING_NOT_OPEN`       | 有能裁的仲裁者了                       | 新的那一句，單位離開這一塊                                             |
| 400  | `ARBITRATION_INVALID`          | 有一項沒選、合不起來                   | 指名                                                                   |
| 409  | `ARBITRATION_CONFLICT`         | 執行不再進行，或資料庫放棄了同時的寫入 | 重讀；沒有變就自動再送一次                                             |
| 413  | `ANNOTATION_REQUEST_TOO_LARGE` | body 超過 5 MiB                        | 既有的那一句                                                           |
| 422  | `VALIDATION_FAILED`            | body 的形狀、項目不齊                  | 當成平台出錯                                                           |
| 500  | `INTERNAL_ERROR`               | 不確定有沒有成立                       | 可以再按一次                                                           |

## 一定不會出現的

| 內容                                 |
| :----------------------------------- |
| 標準答案、切分、測試集的記號         |
| 有能裁的仲裁者的單位，或它們有幾個   |
| 還沒送出的審核、裁定與處置           |
| 答案、鍵、理由出現在網址、log 或錯誤 |
