# API Contract

一個既有端點多一種錯誤。成功的回應、路徑與參數都不變，沒有 BREAKING。

## 端點總覽

| Method | Path                                                                            | operationId     | 模組（tag） | 角色   | 異動         |
| :----- | :------------------------------------------------------------------------------ | :-------------- | :---------- | :----- | :----------- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-items/{datasetItemId}` | `getReviewItem` | `task`      | 審核員 | 多一個 `503` |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`

| 文件              | 節    | 異動     | 摘要                                         |
| :---------------- | :---- | :------- | :------------------------------------------- |
| `error-codes.mdx` | §task | 新增一列 | `TASK_ANNOTATION_ANSWERS_BUSY`；決策紀錄一列 |

`endpoint-authorization.mdx` 不變。由實作的 task 改，規劃時不先改。

## getReviewItem

- **Method / Path**：同上
- **模組（tag）**：`task`
- **角色**：審核員

### Request

不變。

### Response

不變。

### 欄位遮蔽

不變：自己還沒送出那一筆時 `409`；沒有標準答案、資料切分或測試集標記。

### 錯誤

既有的 `401`、`403`、`404`、`409 REVIEW_OWN_ITEM_PENDING`、`422` 不變，另有：

| HTTP | code                           | 訊息鍵                         | 觸發條件                                                                                                                             |
| :--- | :----------------------------- | :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| 503  | `TASK_ANNOTATION_ANSWERS_BUSY` | `task.annotation_answers_busy` | 5 秒內輪不到，或從收到請求起（含登入與授權花的時間）25 秒還沒算完。什麼都沒有寫入，再送一次就好；不帶 `errors`，也不說那一筆存不存在 |

訊息：

| 語言  | 文字                                                               |
| :---- | :----------------------------------------------------------------- |
| zh-TW | 目前讀取的人較多，請稍後再試。                                     |
| en    | Several large answers are being read right now. Try again shortly. |

- 畫面只看 `code`，顯示自己語言檔的字（`ui-design.md` §文案）
- 沒有 `Retry-After`：間隔由畫面固定 5 秒，瀏覽器不會照這個標頭自己重送
- 讀的人已經離開時，連線關掉、沒有回應；伺服器紀錄是 `499`，不進 OpenAPI
- 同一個碼 #1258 的 `getTaskAnnotationResult` 也會回，條件相同
