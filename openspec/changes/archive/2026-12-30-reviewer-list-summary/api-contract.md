# API Contract

三個新的端點，都是讀取；既有的 `listReviewUnits` 多一個欄位 `runId`。沒有 BREAKING。設計與理由見 `system-design.md`。標「#1229」的 schema 由那一張建，本單直接用。

## 端點總覽

| Method | Path                                                                 | operationId            | 模組（tag） | 角色                         | 異動 |
| :----- | :------------------------------------------------------------------- | :--------------------- | :---------- | :--------------------------- | :--- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-summary`    | `getReviewSummary`     | `task`      | 路徑上的作用角色：只有審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/unsubmitted-items` | `listUnsubmittedItems` | `task`      | 同上                         | 新增 |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/next-review-unit`  | `getNextReviewUnit`    | `task`      | 同上                         | 新增 |

`listReviewUnits`（#1478）的一頁多 `runId`，其他不變，見 [§是不是同一次執行](#是不是同一次執行)。

`getAnnotationTask` 對審核員的 `itemCount`、`workStats`、`resumeDatasetItemId` 仍然是 `null`；卡片的數字與輪次、回合都改讀 `getReviewSummary`，審核員的卡片不用它的 `cycleNo`、`roundNo`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                              | 異動 | 摘要           |
| :--------------------------- | :------------------------------ | :--- | :------------- |
| `endpoint-authorization.mdx` | §審核員任務摘要的端點（規劃中） | 新增 | 三列；答案：無 |
| 同上                         | §決策紀錄                       | 新增 | 一列，標為規劃 |

沒有新的錯誤碼，也沒有既有的碼多了端點，所以 `error-codes.mdx` 不改。

## 共用契約

- envelope、cookie 身分、`Cache-Control: private, no-store`、分頁與 `404` 的寫法同 `listReviewUnits`；語言照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。三個回應都不依語言改變，所以沒有 `Vary`
- 沒有審核員的參數：永遠是登入的那一位。送了沒宣告的 query 參數會被忽略
- 授權順序：`401 AUTH_REQUIRED` → `404 NOT_FOUND`（作用角色、身分、任務看不到）→ `403 PERMISSION_DENIED` → `422 VALIDATION_FAILED`

三個端點共用的參數：

| 位置  | 欄位         | 型別                            | 必填 | 驗證           |
| :---- | :----------- | :------------------------------ | :--- | :------------- |
| path  | `taskId`     | string（UUID）                  | 是   | 格式不對 `404` |
| path  | `actingRole` | `"reviewer"`                    | 是   | 其他值 `404`   |
| query | `runType`    | `"dry_run"` \| `"official_run"` | 是   | 不合法 `422`   |

### 是不是同一次執行

每個端點各有自己的快照，兩個請求之間可能發布了新的回合或退回草稿。所以說明「哪一次執行」的資料一律和數字在同一個回應裡，畫面也能比對：

| 回應                   | 欄位                                     | 說明                                                                               |
| :--------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------- |
| `getReviewSummary`     | `runType`、`cycleNo`、`roundNo`、`runId` | 卡片的輪次、回合與數字都由這一個回應畫                                             |
| `listUnsubmittedItems` | `runId`                                  | 和摘要的不同時，入口不能放在那一句後面                                             |
| `listReviewUnits`      | `runId`                                  | 和摘要的不同時，列不能放在那張卡下面                                               |
| `getNextReviewUnit`    | 沒有                                     | 按下去才讀、直接開那一個單位，不和卡片的數字並排；開了之後由工作區照當時的執行處理 |

`runId` 是這個階段目前那一次執行，沒有時是 `null`。畫面怎麼做見 `ui-design.md` §兩個回應不是同一次執行。

## getReviewSummary

- **Method / Path**：`GET …/review-summary`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

只有共用的參數。

### Response

`ReviewSummaryData`；這個階段在目前這一輪沒有執行時，個數都是 0：

| 欄位                   | 型別                            | nullable | 說明                                                                              |
| :--------------------- | :------------------------------ | :------- | :-------------------------------------------------------------------------------- |
| `runType`              | `"dry_run"` \| `"official_run"` | 否       | 數字是哪一個標記階段的                                                            |
| `cycleNo`              | integer                         | 是       | 輪次；退回草稿時是下一輪。正式標記是 `null`。算法同 `getAnnotationTask`           |
| `roundNo`              | integer                         | 是       | 那一輪最新的試標回合，還沒有時是 1。正式標記是 `null`                             |
| `runId`                | string（UUID）                  | 是       | 這個階段目前那一次執行；沒有時 `null`，個數都是 0                                 |
| `itemCount`            | integer                         | 否       | 這次執行的全部樣本，不是他的，也不是單位數                                        |
| `unitCount`            | integer                         | 否       | 全部審核單位；摘要的分母                                                          |
| `pendingCount`         | integer                         | 否       | 待審                                                                              |
| `disputedCount`        | integer                         | 否       | 爭議中                                                                            |
| `coverageRate`         | number                          | 否       | 0 到 100，小數一位；還有待審時最多 99.9；沒有單位時 0。只給進度條與儀表板的標題用 |
| `isCompleted`          | boolean                         | 否       | 徽章是不是「已完成」                                                              |
| `unsubmittedItemCount` | integer                         | 否       | 還沒有任何人送出的樣本；全部被排除的不算                                          |
| `agreement`            | `ReviewSummaryAgreementData`    | 是       | `null`：沒有任何一種輸出類型適用，整段不寫                                        |

「已離開待審」是 `unitCount − pendingCount`，畫面相減，不另外給。「未定稿」規格不准寫在畫面上，所以不給。

`ReviewSummaryAgreementData`：

| 欄位                         | 型別                                       | nullable | 說明                              |
| :--------------------------- | :----------------------------------------- | :------- | :-------------------------------- |
| `kind`                       | `"value"` \| `"passed"` \| `"unavailable"` | 否       | 畫面照它選寫法，不自己數輸出類型  |
| `value`                      | number                                     | 是       | 恰好在 `value` 時有；沒有四捨五入 |
| `metCount`、`thresholdCount` | integer                                    | 是       | 恰好在 `passed` 時有              |

```json
{
  "runType": "dry_run",
  "cycleNo": 1,
  "roundNo": 2,
  "runId": "b8a4f3d2-6c17-4e95-8f20-3d7e1c5a9b46",
  "itemCount": 100,
  "unitCount": 4,
  "pendingCount": 1,
  "disputedCount": 1,
  "coverageRate": 75.0,
  "isCompleted": false,
  "unsubmittedItemCount": 96,
  "agreement": { "kind": "passed", "value": null, "metCount": 2, "thresholdCount": 3 }
}
```

### 欄位遮蔽

| 欄位                                               | 誰看不到 | 遮蔽後的值 |
| :------------------------------------------------- | :------- | :--------- |
| 單位歸誰、每位審核員審了幾個、還有幾位標記員沒送出 | 每個人   | 不在回應裡 |
| 用哪一種指標、哪一個回合、為什麼算不出來           | 每個人   | 不在回應裡 |

測試集答案隔離：無。

### 錯誤

| HTTP               | 觸發條件                                                                                                                      |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| 401、403、404、422 | 見 §共用契約                                                                                                                  |
| 500                | `INTERNAL_ERROR`：已送出的名額比審核單位多，不論剩下的單位是 0 個、還有待審或全部定稿；或回合缺了發布時凍結的門檻；不說缺什麼 |

## listUnsubmittedItems

- **Method / Path**：`GET …/unsubmitted-items`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

共用的參數，加 `limit`（1–100，預設 20，畫面送 20）、`offset`（0 以上，預設 0）。順序固定是清單的順序。

### Response

分頁照 [A3](../../../../docs/development/rules/api-agent-rules.mdx#a3-分頁)；`total` 等於同一刻的 `unsubmittedItemCount`。另有 `runId`（string（UUID），nullable）：這一頁是哪一次執行的。`items[]` 是 `UnsubmittedItemData`：

| 欄位            | 型別           | nullable | 說明                             |
| :-------------- | :------------- | :------- | :------------------------------- |
| `datasetItemId` | string（UUID） | 否       | 進工作區的網址用的               |
| `sampleId`      | string         | 否       | 顯示的編號，和清單的 ID 欄同一種 |

兩頁之間有人送出時，後一頁可能跳過一筆；重讀就補回來。

這個端點不檢查有沒有缺審核單位：缺了的時候 `getReviewSummary` 已經是 `500`，畫面不會去讀入口。

### 欄位遮蔽

| 欄位                                           | 誰看不到 | 遮蔽後的值 |
| :--------------------------------------------- | :------- | :--------- |
| 那一筆派給誰、有沒有草稿、是不是他自己也要標的 | 每個人   | 不在回應裡 |

測試集答案隔離：無。

### 錯誤

同 §共用契約。

## getNextReviewUnit

- **Method / Path**：`GET …/next-review-unit`
- **模組（tag）**：`task`
- **角色**：審核員

### Request

只有共用的參數。清單的篩選與搜尋不送，也不影響結果。

### Response

`ReviewQuickEntryData`：

| 欄位         | 型別                            | nullable | 說明                                                                   |
| :----------- | :------------------------------ | :------- | :--------------------------------------------------------------------- |
| `reviewerId` | string（UUID）                  | 否       | 他自己在這個任務的成員識別碼，只寫進網址                               |
| `actionable` | `ReviewActionableData`（#1229） | 否       | `count`、`hasBlocked`、`next`；`next` 是 `null` 恰好在 `count` 是 0 時 |

`next` 是 `ReviewNextUnitData`（#1229）：`unitId`、`datasetItemId`、`annotatorId`。

| 結果                                      | 畫面                                    |
| :---------------------------------------- | :-------------------------------------- |
| `next` 有值                               | 開那一個單位                            |
| `next` 是 `null`，`hasBlocked` 是 `true`  | 留在清單，`notice=own_annotation_first` |
| `next` 是 `null`，`hasBlocked` 是 `false` | 留在清單，`notice=no_actionable_review` |

```json
{
  "reviewerId": "7c9b1f0e-4a52-4d3b-9f61-2e8d5a7c0b14",
  "actionable": {
    "count": 3,
    "hasBlocked": true,
    "next": {
      "unitId": "4b0c7f5e-2d61-4a8e-9f13-6c5d0e7a1b24",
      "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
      "annotatorId": "0d6e1c92-58b7-4f3a-8c04-a9e2b7d51f60"
    }
  }
}
```

### 欄位遮蔽

| 欄位                                         | 誰看不到             | 遮蔽後的值        |
| :------------------------------------------- | :------------------- | :---------------- |
| 要先送出自己的是哪幾筆、有幾個單位、審到哪裡 | 自己還沒送出的審核員 | 只有 `hasBlocked` |
| 別人名下的單位與別人的草稿                   | 每個人               | 不在回應裡        |

測試集答案隔離：無。

### 錯誤

同 §共用契約。沒有可處理的不是錯誤，是 `200`。
