# API Contract

四個專案負責人的端點；兩個既有的讀取開始給例外的值。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。2026-12-30 照 #1350 分支（`a80e0649a`）的 `backend/openapi.json` 對過。沒有寫到的照 `annotation-arbitration/api-contract.md`，`DisputeSideData`、`RelationUsesData` 也在那裡。

## 端點總覽

`{base}` 是 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}`，`actingRole` 只能是 `project_leader`。

| Method | Path                                                        | operationId                 | 模組（tag） | 角色                 | 異動                                                    |
| :----- | :---------------------------------------------------------- | :-------------------------- | :---------- | :------------------- | :------------------------------------------------------ |
| GET    | `{base}/exception-workspace`                                | `getExceptionWorkspace`     | `task`      | 專案負責人           | 新增                                                    |
| GET    | `{base}/exception-items`                                    | `listExceptionItems`        | `task`      | 專案負責人           | 新增                                                    |
| GET    | `{base}/exception-items/{exceptionId}`                      | `getExceptionItem`          | `task`      | 專案負責人           | 新增                                                    |
| PUT    | `{base}/exception-items/{exceptionId}/exception-resolution` | `updateExceptionResolution` | `task`      | 專案負責人           | 新增                                                    |
| GET    | `{base}/review-workspace-units/{unitId}`                    | `getReviewWorkspaceUnit`    | `task`      | 不變                 | `ruling`、`finalCard`、`route` 開始有例外的值，型別不變 |
| GET    | `{base}/review-guideline-files/{group}/{index}`             | `getReviewGuidelineFile`    | `task`      | 審核員，加專案負責人 | 修改（Q2 同意時）；路徑與回應不變                       |

- 路徑最後一段決定 operationId（#1350 Q4），所以是 `exception-resolution`
- `exceptionId` 是那張票的識別碼，不含內容
- 端點總數 99 → 103（任務模組六十 → 六十四）。列舉值 #1350 已經在契約裡，沒有 **BREAKING**

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

由 `tasks.md` 1.3 先改成規劃：#1350 還沒合併，兩份都在它的分支上改過。

| 文件                         | 節                | 異動 | 摘要                                             |
| :--------------------------- | :---------------- | :--- | :----------------------------------------------- |
| `error-codes.mdx`            | §task 的最終例外  | 新增 | 四個新的碼；沿用 `REVIEW_OWN_ITEM_PENDING`       |
| `endpoint-authorization.mdx` | §最終例外池的端點 | 新增 | 四列；答案：給專案負責人兩邊的作答，沒有標準答案 |
| `endpoint-authorization.mdx` | §說明檔案         | 修改 | 多專案負責人（Q2）                               |

## 授權

四個端點相同：`TASK_DETAIL_VIEW` 加「只限專案負責人」，和標記完成一樣；看路徑上的作用角色，兼任不放寬。「處置最終例外」的鍵維持待啟用，不拿來判斷。看不到任務、角色不對、階段沒有執行都是 `404 NOT_FOUND`；專案負責人那一格關著是 `403 PERMISSION_DENIED`。

## getExceptionWorkspace

- **Method / Path**：`GET {base}/exception-workspace`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

`runType`：`dry_run` 或 `official_run`。

### Response

| 欄位                             | 型別                    | nullable | 說明                                    |
| :------------------------------- | :---------------------- | :------- | :-------------------------------------- |
| `taskName`                       | string                  | 否       |                                         |
| `runType`                        | string                  | 否       |                                         |
| `roundNo`                        | integer                 | 是       | 正式標記是 `null`                       |
| `outputTypes`、`itemNames`       | 同 `getReviewWorkspace` | 否       | 作答控制項與預覽要的設定                |
| `guidelineId`、`guidelineGroups` | 同 `getReviewWorkspace` | 同左     | 兩組說明（Q2）                          |
| `pendingCount`                   | integer                 | 否       | 這個階段還有幾項，和清單的 `total` 相同 |
| `firstId`                        | string（UUID）          | 是       | 清單第一個開得了的；`null` 是沒有       |

### 欄位遮蔽

沒有標準答案、切分，也不說哪一個欄位是答案。

### 錯誤

[§錯誤](#錯誤) 的 `404`、`403`、`422`。

## listExceptionItems

- **Method / Path**：`GET {base}/exception-items`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

`runType`、`limit`、`offset`，同 `listReviewWorkspaceUnits`。

### Response

分頁照共用契約；`total` 是項數。順序是資料、名額、爭議項：

| 欄位                                              | 型別                     | nullable | 說明                                                                                                   |
| :------------------------------------------------ | :----------------------- | :------- | :----------------------------------------------------------------------------------------------------- |
| `exceptionId`                                     | string（UUID）           | 否       |                                                                                                        |
| `unitId`、`datasetItemId`、`sampleId`、`position` | 同審核單位的左欄         | 否       |                                                                                                        |
| `summary`                                         | string                   | 是       | 文本摘要；取不到時 `null`                                                                              |
| `itemExceptionCount`                              | integer                  | 否       | 這一筆資料有幾項                                                                                       |
| `annotator`                                       | 同左欄的標記員           | 否       | 姓名、短碼或已刪除的代碼                                                                               |
| `outputType`                                      | string                   | 否       |                                                                                                        |
| `item`                                            | 同 `ruling.items[].item` | 是       | 是哪一項，和卡上的標題同一份；評分也帶著分數，畫面只寫維度。整個輸出類型一項、或 `isBlocked` 時 `null` |
| `isBlocked`                                       | boolean                  | 否       | 他自己還沒送出這一筆的標記，開不了                                                                     |

### 欄位遮蔽

`item` 只用來說是哪一項，不說是哪一邊標的；自己還沒送出同一筆的那幾列一律 `null`。沒有兩邊各自的答案，也沒有理由與審核員。`summary` 只取可公開而且有用途的欄位。

### 錯誤

同上。

## getExceptionItem

- **Method / Path**：`GET {base}/exception-items/{exceptionId}`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

path 與 `runType`。

### Response

| 欄位                                                 | 型別                                                    | nullable | 說明                                                                                                                                                              |
| :--------------------------------------------------- | :------------------------------------------------------ | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exceptionId`、`unitId`、`datasetItemId`、`sampleId` | string                                                  | 否       |                                                                                                                                                                   |
| `position`                                           | integer                                                 | 否       | 在清單裡是第幾項，從 1                                                                                                                                            |
| `item`                                               | 同 `getReviewWorkspaceUnit` 的題目                      | 否       | 遮蔽相同                                                                                                                                                          |
| `answer`                                             | 同左的 `answer.outputs`                                 | 否       | 標記員送出的整份                                                                                                                                                  |
| `annotator`、`reviewer`、`ruler`                     | `{ name, shortCode, deletedCode }`                      | 否       | 三個人；`ruler` 另有 `role`，現在一律 `arbiter`，#1259 加 `project_leader`                                                                                        |
| `rulingReason`                                       | string                                                  | 否       | 可以是空的                                                                                                                                                        |
| `resolutionRevision`                                 | integer                                                 | 否       | 這個單位收尾過幾次；確認時送回                                                                                                                                    |
| `openItem`                                           | integer                                                 | 否       | 打開的是 `items` 的第幾項，從 0                                                                                                                                   |
| `items[]`                                            | `ArbitrationItemData` 去掉 `itemKey`，加 `outcome`      | 否       | 這個單位的**每一項**；`outcome` 同 `SettledOutcome`                                                                                                               |
| `agreedRelations`                                    | 同 `ArbitrationData`                                    | 否       |                                                                                                                                                                   |
| `settledCustom`                                      | `{ outputType, value, bypassed }[]`                     | 否       | 已經用自訂答案換掉的輸出類型                                                                                                                                      |
| `connectableEntities`                                | 同審核單位 `entities` 的每一項（`text`、`label`、位置） | 是       | 關係的自訂答案可以拉的實體。任務也有實體時是目前已定案的；只有關係時是資料集提供、標記員看得到的。打開的不是關係、或不提供自訂答案時 `null`；一個都沒有是空的清單 |
| `customAnswer`                                       | `{ isOffered, refusedBecause }`                         | 否       | `refusedBecause`：`"dry_run"`、`"excluded"` 或 `null`                                                                                                             |

畫面用 `answer`、`items`、`agreedRelations` 與 `settledCustom` 算合不合得起來、會取代哪幾項、哪些關係會不列入。

```json
{
  "exceptionId": "5b0e…",
  "resolutionRevision": 1,
  "openItem": 1,
  "rulingReason": "兩邊的範圍都不對",
  "ruler": { "name": "李雅婷", "shortCode": null, "deletedCode": null, "role": "arbiter" },
  "settledCustom": [],
  "connectableEntities": null,
  "customAnswer": { "isOffered": true, "refusedBecause": null }
}
```

（省略其他欄位。）

### 欄位遮蔽

| 欄位                               | 誰看不到             | 遮蔽後的值                    |
| :--------------------------------- | :------------------- | :---------------------------- |
| 全部內容                           | 自己還沒送出同一筆的 | `409 REVIEW_OWN_ITEM_PENDING` |
| 審核員選「無法裁決」之前改過的內容 | 每個人               | B 是 `undecidable`            |
| 還沒送出的審核、裁定與處置         | 每個人               | 不在回應裡，也看不出有        |
| 三個人的 Email 與帳號識別碼        | 每個人               | 不在回應裡                    |

測試集答案隔離：沒有標準答案、切分與遮蔽的記號；以埋進去的記號逐欄驗（S313）。

### 錯誤

那一項已經收尾是 `409 EXCEPTION_ALREADY_RESOLVED`，不給內容；不存在、別的階段、被排除是 `404`。自己還沒送出先於這兩種。

## updateExceptionResolution

- **Method / Path**：`PUT {base}/exception-items/{exceptionId}/exception-resolution`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

body 授權之後才讀，最多 5 MiB（`frontend/nginx.conf` 的 6m 路徑加上它，太大時才回得了平台的錯誤）：

| 位置 | 欄位                      | 型別                                                       | 必填          | 驗證                                           |
| :--- | :------------------------ | :--------------------------------------------------------- | :------------ | :--------------------------------------------- |
| body | `resolutionRevision`      | integer                                                    | 是            | 讀到的原樣送回，0 以上                         |
| body | `action`                  | `"annotator"` \| `"reviewer"` \| `"custom"` \| `"exclude"` | 是            |                                                |
| body | `reason`                  | string                                                     | 是            | 至多 500 個字元，可以是空的                    |
| body | `customAnswer`            | `{ value, bypassed }`                                      | 是，可 `null` | 恰好在 `action` 是 `custom` 時有值，否則 `422` |
| body | `startedAt`、`leadTimeMs` | 同 #1229                                                   | 是            |                                                |

```json
{
  "resolutionRevision": 1,
  "action": "custom",
  "reason": "",
  "customAnswer": {
    "value": { "spans": [{ "label": "部位", "start": 0, "end": 3 }] },
    "bypassed": false
  },
  "startedAt": "2026-12-30T03:10:00.000Z",
  "leadTimeMs": 18000
}
```

### Response

| 欄位           | 型別           | nullable | 說明                                                    |
| :------------- | :------------- | :------- | :------------------------------------------------------ |
| `pendingCount` | integer        | 否       | 這個階段還有幾項                                        |
| `nextId`       | string（UUID） | 是       | 同一個單位的下一項，再照清單順序；`null` 是沒有開得了的 |
| `hasBlocked`   | boolean        | 否       | 剩下的都是他自己還沒送出標記的                          |

同一個人的同一份請求（那一項、`resolutionRevision`、處置、理由與自訂的答案都相同；`startedAt` 與 `leadTimeMs` 不算）：`200`，沒有寫入，三個欄位重算。中間別人處置過別的項也一樣。不說單位有沒有定稿、回合有沒有結束。

### 欄位遮蔽

無。

### 錯誤

[§錯誤](#錯誤)。

## getReviewWorkspaceUnit

- **Method / Path**：`GET {base}/review-workspace-units/{unitId}`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

型別不變，開始出現的值：

| 欄位                            | 值                                                                                                            |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------ |
| `ruling.pendingCount`           | 扣掉已經收尾的                                                                                                |
| `ruling.items[].outcome`        | `custom`、`excluded`；`by` 是 `exception_pool`。`custom` 的 `value` 只在那一種輸出類型的第一項，其他是 `null` |
| `route`                         | `exception`：有任何收尾                                                                                       |
| `finalCard.results[].excluded`  | 被排除的項；整個類型一項的是一個 `null`                                                                       |
| `finalCard.basis`               | 三種 `exception_*`                                                                                            |
| `finalCard.conflicts[].steps[]` | `role: "project_leader"`；`decision` 是 `annotator`、`reviewer`、`custom`、`excluded`                         |

### 欄位遮蔽

沒有處置的理由。只有審核員那一側有、沒有被採用的項，照 #1350 只告訴當事審核員與裁定的人。自訂答案是最後的結果，每個打得開的審核員都看得到。

### 錯誤

不變。

## 錯誤

拒絕時什麼都沒有寫入，`data` 是 `null`。全部的拒絕在拿任何鎖之前先判斷，鎖住之後再查；先後照 `system-design.md` §確認處置。

| HTTP | `code`                         | 觸發條件                                                           | 畫面                                              |
| :--- | :----------------------------- | :----------------------------------------------------------------- | :------------------------------------------------ |
| 409  | `REVIEW_OWN_ITEM_PENDING`      | 自己也被指派標記這一筆，還沒送出                                   | 回任務詳情的最終例外池並說明                      |
| 409  | `EXCEPTION_ALREADY_RESOLVED`   | 那一項已經收尾；或自訂答案時，同一種輸出類型在他讀到之後有任何收尾 | S357 (1) 的那一句；重新載入之後再處置             |
| 409  | `EXCEPTION_ENTITIES_CHANGED`   | 會不列入的關係、或給他選的實體，在他讀到之後變了                   | S357 (2) 的那一句；自動換成現在的清單，選的都留著 |
| 400  | `EXCEPTION_INVALID`            | 自訂答案不合法或不提供；採用的那一邊合不起來                       | 指名                                              |
| 409  | `EXCEPTION_CONFLICT`           | 那一項沒有變，而那一次執行不再進行，或資料庫放棄了同時的寫入       | 重讀；沒有變就自動再送一次                        |
| 413  | `ANNOTATION_REQUEST_TOO_LARGE` | body 超過 5 MiB                                                    | 既有的那一句                                      |
| 422  | `VALIDATION_FAILED`            | body 的形狀                                                        | 當成平台出錯                                      |
| 500  | `INTERNAL_ERROR`               | 不確定有沒有成立                                                   | 可以再按一次，內容相同就是重送                    |

`EXCEPTION_INVALID` 的 `errors`，`field` 只寫位置，不含鍵、標籤或文字：

| `field`                    | `code`                                                         | 意思                                                                   |
| :------------------------- | :------------------------------------------------------------- | :--------------------------------------------------------------------- |
| `action`                   | `overlap`、`too_many`                                          | 採用的那一邊和已定案的合不起來                                         |
| `action`                   | `custom_not_offered`                                           | 試標，或同一種輸出類型已經有一項排除                                   |
| `customAnswer…`            | #1317 的 `ANNOTATION_INVALID` 那一組，不含「無法判定要寫理由」 | 自訂答案不合法，位置寫到哪一筆；不因為別的輸出類型是「無法判定」而略過 |
| `customAnswer.value.….<n>` | `place_required`                                               | 那一筆範圍、或關係的某一個部分沒有位置                                 |
| `customAnswer.value.….<n>` | `not_connectable`                                              | 主體或客體不是給過他選的實體，或帶的類型不是那個實體的                 |

## 一定不會出現的

| 內容                                           |
| :--------------------------------------------- |
| 標準答案、切分、是不是測試集題目               |
| 處置讓單位定稿或回合結束了                     |
| 答案、鍵、理由出現在網址、log 或錯誤           |
| 標記員的任何回應因為處置而不同（試標結束之前） |
| 任何頁面上連到例外處置的連結（到 #1259 為止）  |

## 給後面的單

```python
# repository/exceptions.py：#1259 的例外池清單
def open_exceptions(task_id: UUID, run_id: UUID) -> Select[...]: ...   # 清單順序，和計數同一份條件

# repository/rulings.py：匯出（#1260）與回饋（#1339），#1350 已有
async def final_answers(self, assignment_ids: Collection[UUID]) -> dict[UUID, Mapping[str, Any]]: ...  # FinalAnswer.payload
```
