# API Contract

兩個新端點、一個讀取加欄位、一個既有請求加必填欄位。設計見 `system-design.md`，畫面見 `ui-design.md`。

**BREAKING**：`createTaskPublication` 的 body 多一個必填的 `cycleNo`，沒帶是 `422`。受影響的只有同一個 repo 的前端與 #1146 的測試，本單一起改，見 [§對 #1146 契約的改變](#對-1146-契約的改變)。其餘都是新端點與新欄位。

## 共用契約

- **沿用現況**：envelope、cookie 身分、CSRF、`Cache-Control: private, no-store`、body 上限 2 MiB、未宣告的欄位 `422`。
- **語言**：照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功的 `message` 固定是 `Success`、`Content-Language: en`；錯誤的 `message` 依 `Accept-Language`。`errors[].message` 固定英文。畫面只看 `code`，用自己的語言檔。
- **兩個寫入端點的判定順序**（前面的先成立就回）：

| 順序 | 檢查                                                      | 不成立時                                          |
| ---: | :-------------------------------------------------------- | :------------------------------------------------ |
|    1 | 登入、CSRF                                                | `401 AUTH_REQUIRED`、`403 CSRF_FAILED`            |
|    2 | `taskId` 是 UUID，而且在這個任務有生效的角色              | `404 NOT_FOUND`，和任務不存在、已封存是同一個回應 |
|    3 | `task.detail.view` 的格（標記員一律不通過）               | `403 PERMISSION_DENIED`                           |
|    4 | 是這個任務的專案負責人                                    | `403 PERMISSION_DENIED`                           |
|    5 | body 的大小與形狀                                         | `413`、`422`                                      |
|    6 | 鎖住任務，再確認一次仍是專案負責人、任務未封存            | `404` 或 `403`                                    |
|    7 | 任務還是畫面上看到的那一輪、那一回合與那個狀態            | `409 TASK_LIFECYCLE_STATE_CHANGED`                |
|    8 | 內容與條件，**一次列完**（只有 `createTaskCycleClosure`） | `400 TASK_CLOSURE_INVALID`                        |

- 第 5 步之前就被拒絕的人，回應和 body、任務狀態、條件都無關。任何拒絕都什麼都沒寫入。
- **沒有重送鍵**：第一次已經成立、回應弄丟時，再送會在第 7 步得到 `409`。畫面一起重讀 `getTask` 與 `getTaskOverview`（`read-together.ts`，兩個都讀到才換畫面），由 `cycles[]` 與 `rounds[]` 看要的結果是不是已經在了。

## 端點總覽

| Method | Path                                         | operationId              | 模組（tag） | 角色               | 異動                                                        |
| :----- | :------------------------------------------- | :----------------------- | :---------- | :----------------- | :---------------------------------------------------------- |
| POST   | `/api/v1/tasks/{taskId}/task-cycle-closures` | `createTaskCycleClosure` | `task`      | 專案負責人         | 新增                                                        |
| POST   | `/api/v1/tasks/{taskId}/task-iaa-retries`    | `createTaskIaaRetry`     | `task`      | 專案負責人         | 新增                                                        |
| GET    | `/api/v1/tasks/{taskId}/task-overview`       | `getTaskOverview`        | `task`      | 專案負責人、審核員 | 加 `progress`、`cycles`、`rounds[].agreement`；依語言回名稱 |
| POST   | `/api/v1/tasks/{taskId}/task-publications`   | `createTaskPublication`  | `task`      | 專案負責人         | **BREAKING**：body 加必填的 `cycleNo`                       |

operationId 由路由函式名算出：`create_task_cycle_closure`、`create_task_iaa_retry`；沒有和既有的重複。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                           | 異動 | 摘要                                                       |
| :--------------------------- | :--------------------------- | :--- | :--------------------------------------------------------- |
| `error-codes.mdx`            | §task 的狀態與結案（規劃中） | 新增 | 兩個碼、兩種語言的訊息、規則代碼，以及兩個端點會回的既有碼 |
| `error-codes.mdx`            | §已知限制                    | 修改 | 其餘狀態轉換的 `409` 指到上一列的規劃                      |
| `endpoint-authorization.mdx` | §規劃中的端點與異動          | 新增 | 兩個新端點與兩個異動的角色、矩陣格與遮蔽                   |
| 兩份                         | §決策紀錄                    | 新增 | 各一列，標為規劃                                           |

## createTaskCycleClosure

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-cycle-closures`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.view` 加第 4 步的專案負責人條件）

關掉任務目前這一輪：退回草稿，或在正式標記做完後標記完成。以 `kind` 區分，全部成立或全部不成立。

### Request

| 位置 | 欄位      | 型別                                   | 必填 | 驗證                                                                                                                                                            |
| :--- | :-------- | :------------------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| path | `taskId`  | string（UUID）                         | 是   | 格式不對回 `404`                                                                                                                                                |
| body | `kind`    | `"returned_to_draft"` \| `"completed"` | 是   | 其他值 `422`                                                                                                                                                    |
| body | `cycleNo` | integer                                | 是   | 畫面上的 `currentCycleNo`；不是目前這一輪時 `409`                                                                                                               |
| body | `roundNo` | integer                                | 是   | 畫面上的 `currentRoundNo`；不是這一輪的最新回合時 `409`                                                                                                         |
| body | `reason`  | string                                 | 是   | 退回原因。不填送 `""`，不得省略或送 `null`（`422`）。去掉前後空白後至多 500 字（以 Unicode 碼位計，同 `[...text].length`）。`kind` 是 `completed` 時一定是 `""` |

- 起點：`returned_to_draft` 要在「等待 IAA 確認」，**不看** IAA 算到哪裡、不看人數；`completed` 要在「正式標記中」。其他狀態 `409`。
- 存進去的是去掉前後空白的文字。前端送出前先 `trim()`，之後拿 `cycles[].rejectionReason` 來比對才會一樣。

```json
{
  "kind": "returned_to_draft",
  "cycleNo": 1,
  "roundNo": 2,
  "reason": "標記說明的分類定義要重寫。"
}
```

### Response

`201`，帶 `Location: /api/v1/tasks/{taskId}/task-overview`。

| 欄位       | 型別                                   | nullable | 說明                                 |
| :--------- | :------------------------------------- | :------- | :----------------------------------- |
| `kind`     | `"returned_to_draft"` \| `"completed"` | 否       | —                                    |
| `cycleNo`  | integer                                | 否       | 關掉的那一輪                         |
| `status`   | `TaskStatus`                           | 否       | 任務的新狀態：`draft` 或 `completed` |
| `closedAt` | string（date-time，UTC）               | 否       | —                                    |

```json
{
  "kind": "returned_to_draft",
  "cycleNo": 1,
  "status": "draft",
  "closedAt": "2026-12-23T02:10:00.000Z"
}
```

### 欄位遮蔽

| 欄位 | 專案負責人 | 審核員 | 標記員 | 不是成員的人 | 沒有任務角色的系統管理員 |
| :--- | :--------- | :----- | :----- | :----------- | :----------------------- |
| 全部 | 看得到     | `403`  | `403`  | `404`        | `404`                    |

回應不帶退回原因。測試集答案隔離：只有編號、狀態與時間；`400` 不帶個數，也不說是哪一筆。

### 錯誤

| HTTP | `code`                            | 觸發條件                                                       | 畫面                                                                                                                |
| :--- | :-------------------------------- | :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| 400  | `TASK_CLOSURE_INVALID`            | 原因不合規則，或結案條件沒有全部滿足                           | 有原因欄的項目：視窗留著、錯誤寫在欄位下。條件：一起重讀任務與概覽，一則通知列出全部未滿足的條件                    |
| 401  | `AUTH_REQUIRED`                   | 未登入或登入失效                                               | 既有的登入流程                                                                                                      |
| 403  | `PERMISSION_DENIED`               | 在這個任務有角色，但不是專案負責人                             | 一起重讀 `getTask` 與 `getTaskOverview`：仍能讀頁面（例如仍是審核員）就留在頁面，顯示唯讀卡；讀不到才整頁換成無權限 |
| 403  | `CSRF_FAILED`                     | CSRF 驗證沒過                                                  | 當成沒有回應：一起重讀任務與概覽，沒有成立就通知 N5、N6                                                             |
| 404  | `NOT_FOUND`                       | 任務不存在、已封存、`taskId` 不是 UUID，或沒有生效角色；不區分 | 整頁換成找不到                                                                                                      |
| 409  | `TASK_LIFECYCLE_STATE_CHANGED`    | 狀態、輪或回合不符（含重送、兩個人同時按）；資料庫回報並行衝突 | 一起重讀任務與概覽；要的結果已經成立就當成功，否則通知 N2、N3                                                       |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` | body 超過 2 MiB                                                | 正常走不到；當成沒有回應                                                                                            |
| 422  | `VALIDATION_FAILED`               | body 的形狀不對                                                | 同上                                                                                                                |
| 500  | `INTERNAL_ERROR`                  | 沒預期的錯誤；**結果不明**                                     | 一起重讀任務與概覽再判斷；沒有成立就通知 N5、N6，可以再按                                                           |

`400` 的 `errors`（`location` 都是 `body`）：

| `field`  | `code`               | 意思                             | `message`                                               |
| :------- | :------------------- | :------------------------------- | :------------------------------------------------------ |
| `reason` | `too_long`           | 超過 500 字                      | `Is longer than allowed`（既有）                        |
| `reason` | `invalid_characters` | 含不能保存的字元（NUL）          | `Contains control characters`（既有）                   |
| `reason` | `reason_not_allowed` | `kind` 是 `completed` 卻帶了原因 | `Completing a task does not take a reason`              |
| `""`     | `work_not_submitted` | 還有沒送出或未指派的作業         | `Some annotation work is not submitted yet`             |
| `""`     | `reviews_not_final`  | 還有待審核的單位                 | `Some reviews are not final yet`                        |
| `""`     | `disputes_open`      | 還有爭議中的單位                 | `Some disputes are not settled yet`                     |
| `""`     | `exceptions_open`    | 最終例外池還有待處置的項目       | `Some exceptions are not handled yet`                   |
| `""`     | `quality_not_ready`  | 最新回合的 IAA 還在算或算失敗    | `The agreement of the latest round is not computed yet` |

條件的順序就是上表的順序。讀不到個數的條件也算沒有滿足，照樣列出。

兩種語言的外層（`timestamp`、`traceId` 省略）：

```json
{
  "success": false,
  "code": "TASK_CLOSURE_INVALID",
  "message": "檢查沒有通過，任務沒有變動。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "",
      "code": "disputes_open",
      "message": "Some disputes are not settled yet"
    }
  ]
}
```

| `code`                         | zh-TW                                                    | en                                                                 |
| :----------------------------- | :------------------------------------------------------- | :----------------------------------------------------------------- |
| `TASK_CLOSURE_INVALID`         | 檢查沒有通過，任務沒有變動。                             | Some checks didn't pass, so the task wasn't changed.               |
| `TASK_LIFECYCLE_STATE_CHANGED` | 這個任務剛剛有變動，這次沒有執行。請重新載入後再試一次。 | This task just changed, so nothing was done. Reload and try again. |

## createTaskIaaRetry

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-iaa-retries`
- **模組（tag）**：`task`
- **角色**：專案負責人（同上）

把最新一個已結束、而且計算失敗的回合重新排入計算。不改任務狀態、不建立回合。

### Request

| 位置 | 欄位      | 型別           | 必填 | 驗證                       |
| :--- | :-------- | :------------- | :--- | :------------------------- |
| path | `taskId`  | string（UUID） | 是   | 格式不對回 `404`           |
| body | `cycleNo` | integer        | 是   | 畫面上那一回合的 `cycleNo` |
| body | `roundNo` | integer        | 是   | 畫面上那一回合的 `roundNo` |

任務最新一個**已結束**的回合必須就是這一個，而且現在是計算失敗；否則 `409`。不看任務狀態，所以退回草稿之後仍然收；這一頁的按鈕只在「等待 IAA 確認」出現。

```json
{ "cycleNo": 1, "roundNo": 1 }
```

### Response

`201`，帶 `Location: /api/v1/tasks/{taskId}/task-overview`。

| 欄位      | 型別    | nullable | 說明                                                                                                         |
| :-------- | :------ | :------- | :----------------------------------------------------------------------------------------------------------- |
| `cycleNo` | integer | 否       | —                                                                                                            |
| `roundNo` | integer | 否       | —                                                                                                            |
| `queued`  | boolean | 否       | 有沒有排進佇列。`false`：計算服務連不上，那一回合已經又是計算失敗。**仍是成功的回應**，不是錯誤；畫面通知 N8 |

`queued` 是 `true` 不代表算完；結果一起重讀任務與概覽才知道。

```json
{ "cycleNo": 1, "roundNo": 1, "queued": true }
```

### 欄位遮蔽

| 欄位 | 專案負責人 | 審核員 | 標記員 | 不是成員的人 | 沒有任務角色的系統管理員 |
| :--- | :--------- | :----- | :----- | :----------- | :----------------------- |
| 全部 | 看得到     | `403`  | `403`  | `404`        | `404`                    |

測試集答案隔離：不帶數值、失敗代碼、工作識別或作答。

### 錯誤

| HTTP          | `code`                                                                | 觸發條件                                                                         | 畫面                                                                                              |
| :------------ | :-------------------------------------------------------------------- | :------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------ |
| 401           | `AUTH_REQUIRED`                                                       | 未登入或登入失效                                                                 | 既有的登入流程                                                                                    |
| 403           | `PERMISSION_DENIED`                                                   | 有角色但不是專案負責人                                                           | 一起重讀 `getTask` 與 `getTaskOverview`：仍能讀頁面就留在頁面，顯示唯讀卡；讀不到才整頁換成無權限 |
| 404           | `NOT_FOUND`                                                           | 同 `createTaskCycleClosure`                                                      | 整頁換成找不到                                                                                    |
| 409           | `TASK_LIFECYCLE_STATE_CHANGED`                                        | 不是最新一個已結束的回合、已經不是計算失敗（含同時按兩次），或資料庫回報並行衝突 | 一起重讀任務與概覽；那一回合已經不是計算失敗就不通知，否則 N4                                     |
| 403、413、422 | `CSRF_FAILED`、`TASK_SETTINGS_REQUEST_TOO_LARGE`、`VALIDATION_FAILED` | 同 `createTaskCycleClosure`                                                      | 當成沒有回應：一起重讀任務與概覽，還是計算失敗就通知 N7                                           |
| 500           | `INTERNAL_ERROR`                                                      | 沒預期的錯誤；結果不明                                                           | 同上一列                                                                                          |

沒有 `400`。`409` 的兩種語言同上一個端點的表。

## getTaskOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-overview`
- **模組（tag）**：`task`
- **角色**：不變：專案負責人、審核員（`task.detail.view`），任何任務狀態

讀取不會觸發任何轉換。檢查順序是共用表的第 1 步的登入、第 2 步與第 3 步。

### Request

不變。`rounds[].agreement.outputs[].name` 依 `Accept-Language`，所以回應多了 `Vary: Accept-Language`；介面換語言時前端要重讀。

### Response

#1146 的欄位都不變，多三個：

| 欄位                 | 型別                     | nullable | 說明                                                                                    |
| :------------------- | :----------------------- | :------- | :-------------------------------------------------------------------------------------- |
| `progress`           | `TaskRunProgressData`    | 是       | 試標中：這一回合的完成條件；正式標記中：結案條件。其他狀態、不是專案負責人時 `null`     |
| `cycles`             | `TaskRunCycleData[]`     | 否       | 每一輪一筆，由舊到新；還沒發布過是空陣列。`rounds[].cycleNo` 對到這裡                   |
| `rounds[].agreement` | `TaskRoundAgreementData` | 是       | `iaaStatus` 是 `computed` 或 `uncomputable` 時才有；進行中、計算中、計算失敗一律 `null` |

`TaskRunProgressData`：`canComplete`（boolean，全部條件都成立）、`conditions`（`TaskProgressConditionData[]`：`key`、`met`、`actual`（integer，nullable））。順序固定，成立的也列：

| `key`                | 試標中 | 正式標記中 | `actual`                                                              |
| :------------------- | :----- | :--------- | :-------------------------------------------------------------------- |
| `assignedWork`       | 有     | —          | 未指派的作業（筆）                                                    |
| `submittedWork`      | 有     | 有         | 還沒送出的作業（筆）；正式標記中**包含未指派的**                      |
| `reviewsFinalized`   | 有     | 有         | 待審核的單位（個）；還沒有任何一筆送出時 `null`                       |
| `disputesResolved`   | 有     | 有         | 爭議中的單位（個），包含只剩例外要收尾的；還沒有任何一筆送出時 `null` |
| `exceptionsResolved` | 有     | 有         | 例外池待處置的項目（項）                                              |
| `qualityReady`       | —      | 有         | 一律 `null`；計算中或失敗看最新回合的 `iaaStatus`                     |

- `actual` 是剩餘數，`0` 才算成立。`null` 時 `met` 一定是 `false`（`qualityReady` 除外，它一律是 `null`），畫面不得寫成 0；文字見 `ui-design.md`。筆、個、項不相加。`null` 有兩種意思：讀不到；或者只在 `reviewsFinalized` 與 `disputesResolved`，這一個試標回合（正式標記中是這一次正式標記）還沒有任何一筆送出，而且不是全部被排除。
- 全部被排除時，這兩列是成立、`0`，否則那個回合永遠完成不了。
- 還沒有任何一筆送出時，`submittedWork` 或 `assignedWork` 一定不成立，所以 `canComplete` 不受影響。這時標記完成的 `errors` 只列 `work_not_submitted`，不列 `reviews_not_final` 與 `disputes_open`。
- 試標中的 `canComplete` 沒有對應的按鈕；轉換由系統做。

`TaskRunCycleData`：

| 欄位              | 型別                                   | nullable | 說明                                                                     |
| :---------------- | :------------------------------------- | :------- | :----------------------------------------------------------------------- |
| `cycleNo`         | integer                                | 否       | —                                                                        |
| `closedAt`        | string（date-time，UTC）               | 是       | 還沒關是 `null`                                                          |
| `closeReason`     | `"returned_to_draft"` \| `"completed"` | 是       | 還沒關是 `null`                                                          |
| `rejectionReason` | string                                 | 是       | 退回原因；沒填是 `""`。不是退回的一律 `null`。使用者打的字，當純文字顯示 |

「表上有兩輪以上才畫分隔列」是畫面的規則，資料每次都給。

`TaskRoundAgreementData`：

| 欄位             | 型別                                         | nullable | 說明                                                       |
| :--------------- | :------------------------------------------- | :------- | :--------------------------------------------------------- |
| `result`         | `"passed"` \| `"failed"` \| `"undetermined"` | 否       | 已通過、未通過、無法判定                                   |
| `metCount`       | integer                                      | 否       | 達標的類型數                                               |
| `thresholdCount` | integer                                      | 否       | 有門檻的類型數，算不出來的也在內。`0` 時數字卡寫「不適用」 |
| `outputs`        | `TaskOutputAgreementData[]`                  | 否       | 這一輪凍結的每一種輸出類型，依設定的順序                   |

`TaskOutputAgreementData`：

| 欄位         | 型別                                                 | nullable | 說明                                                                                                                                      |
| :----------- | :--------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| `outputType` | string                                               | 否       | 輸出類型的鍵；前端不依它分支                                                                                                              |
| `name`       | string                                               | 否       | 依請求語言；平台名單已經沒有的類型回它的鍵                                                                                                |
| `status`     | `"computed"` \| `"uncomputable"` \| `"not_measured"` | 否       | 有數值；有自動指標但這次算不出來；**這種類型沒有自動指標**（例如自由文字）。`not_measured` 只看發布時留存的指標是不是空的，不看有沒有結果 |
| `value`      | number                                               | 是       | 只有 `computed` 才有；原始數值，不四捨五入                                                                                                |
| `std`        | number                                               | 是       | 標準差；#784 之前一律 `null`                                                                                                              |
| `threshold`  | number                                               | 是       | **那一回合發布時**的門檻；沒有門檻是 `null`                                                                                               |
| `met`        | boolean                                              | 是       | 有數值也有門檻才有；`value >= threshold`                                                                                                  |

專案負責人在試標中讀到的部分欄位：

```json
{
  "status": "dry_run_in_progress",
  "currentCycleNo": 2,
  "currentRoundNo": 1,
  "progress": {
    "canComplete": false,
    "conditions": [
      { "key": "assignedWork", "met": false, "actual": 1 },
      { "key": "submittedWork", "met": true, "actual": 0 },
      { "key": "reviewsFinalized", "met": false, "actual": 12 },
      { "key": "disputesResolved", "met": true, "actual": 0 },
      { "key": "exceptionsResolved", "met": true, "actual": 0 }
    ]
  },
  "cycles": [
    {
      "cycleNo": 1,
      "closedAt": "2026-12-23T02:10:00.000Z",
      "closeReason": "returned_to_draft",
      "rejectionReason": "標記說明的分類定義要重寫。"
    },
    { "cycleNo": 2, "closedAt": null, "closeReason": null, "rejectionReason": null }
  ]
}
```

一個算完的回合的 `agreement`（`Accept-Language: zh-TW`；`en` 時三個 `name` 是平台名單的英文名稱）：

```json
{
  "result": "failed",
  "metCount": 1,
  "thresholdCount": 2,
  "outputs": [
    {
      "outputType": "single_label",
      "name": "單一標籤",
      "status": "computed",
      "value": 0.84,
      "std": null,
      "threshold": 0.8,
      "met": true
    },
    {
      "outputType": "entity_recognition",
      "name": "實體辨識",
      "status": "computed",
      "value": 0.71,
      "std": null,
      "threshold": 0.8,
      "met": false
    },
    {
      "outputType": "free_text",
      "name": "自由文字",
      "status": "not_measured",
      "value": null,
      "std": null,
      "threshold": null,
      "met": null
    }
  ]
}
```

### 欄位遮蔽

| 欄位                                          | 專案負責人 | 審核員     | 標記員 | 不是成員的人 | 沒有任務角色的系統管理員 |
| :-------------------------------------------- | :--------- | :--------- | :----- | :----------- | :----------------------- |
| `progress`、`publications`                    | 看得到     | **`null`** | `403`  | `404`        | `404`                    |
| `cycles`（含退回原因）、`rounds`、`agreement` | 看得到     | 看得到     | `403`  | `404`        | `404`                    |

同一個人有多個角色取聯集。測試集答案隔離：標記員拿不到 `200`。兼任標記員的審核員看得到 IAA 與退回原因，和審核員相同；看不到剩餘數、是哪一筆、是誰、失敗代碼或演算法識別。退回原因可能引用答案，所以不進 log、紀錄與任何標記員到得了的回應。

### 錯誤

不變：`401 AUTH_REQUIRED`、`403 PERMISSION_DENIED`、`404 NOT_FOUND`。畫面照既有的無權限、找不到與「載入失敗」。讀不到個數**不是**錯誤，是 `actual: null`。

## createTaskPublication

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-publications`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人）

只寫改變的地方，其餘照 `openspec/changes/archive/2026-12-23-trial-rounds/api-contract.md`。

### Request

| 位置 | 欄位      | 型別              | 必填 | 驗證                                                         |
| :--- | :-------- | :---------------- | :--- | :----------------------------------------------------------- |
| body | `cycleNo` | integer，nullable | 是   | 畫面上的 `currentCycleNo` 原樣送回；和目前這一輪不同時 `409` |

- **一輪的第一次發布送 `null`**：草稿沒有目前這一輪，不論是全新的任務，還是退回過的草稿。`null` 不是「新一輪的編號」；開出來的是第幾輪，看回應的 `cycleNo`。
- 第二回合起與正式標記送目前這一輪的編號。`cycleNo` 與 `latestRoundNo` 只有兩種合法的組合：都是 `null`，或都不是；其他組合一定對不上，得到 `409`，不另設錯誤碼。
- 擋下的情況：分頁停在第一輪的 R1，任務已經退回、又做完第二輪的 R1。只比回合編號會通過，把針對第一輪寫的修訂紀錄發成第二輪的 R2。
- `cycleNo` 算進重送的內容摘要：同一個 `Idempotency-Key` 換了 `cycleNo` 是 `409 TASK_PUBLICATION_CONFLICT`。先查重送、再看輪與回合的順序不變，所以成功過的重送仍然回原結果。

```json
{
  "kind": "official_run",
  "cycleNo": 1,
  "latestRoundNo": 1,
  "revisionNotes": null
}
```

### Response

不變。

### 欄位遮蔽

不變：無。測試集答案隔離：只多一個使用者送來的編號，不從回應給出別的東西。

### 錯誤

| HTTP | `code`                           | 改變                                                                 | 畫面                            |
| :--- | :------------------------------- | :------------------------------------------------------------------- | :------------------------------ |
| 409  | `TASK_PUBLICATION_STATE_CHANGED` | 多一個觸發條件：`cycleNo` 不是目前這一輪。代碼與兩種語言的訊息都不變 | 不變：重讀，用 #1146 既有的通知 |
| 422  | `VALIDATION_FAILED`              | 沒帶 `cycleNo` 也是                                                  | 正常走不到                      |

其餘不變。

## 對 #1146 契約的改變

| 哪裡                                | 改成                                                                                          | 要跟著改的                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :---------------------------------- | :-------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createTaskPublication` 的 body     | 加必填的 `cycleNo`                                                                            | `schemas/publications.py`、`service/publication.py`；測試的 `support/publications.py`、`test_publication_checks.py` 與 `test_task_publication_*`；前端 `publish-store.ts` 的 `PublishSteps`、`use-publish-flow.ts`（含 `stillOffered`）、`publication-errors.ts` 的 `keepsRevisionNotes`，三處都要連 `currentCycleNo` 一起比；`publication-errors`、`use-publish-task` 與概覽分頁的測試；`e2e/shared/trial-rounds.ts`、`trial-rounds-access.spec.ts` |
| `getTaskOverview` 的 `iaaStatus` 表 | `computed` 與 `uncomputable` 的結果欄改看 `agreement.result`，IAA 欄改看 `agreement.outputs`  | 回合表、數字卡、判定框                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `publications[].canPublish`         | 等待 IAA 確認的按鈕**直接看它**；「人數不足仍可按」那一段作廢，因為現在有人數兩列可以說明原因 | `next-step-card.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 「不隨語言改變、不帶 `Vary`」       | 只剩 `getTaskOverview` 帶 `Vary: Accept-Language`                                             | `router/overview.py`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `getTask`、`getTaskSettingsDetail`  | 不變                                                                                          | —                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

介面描述裡名稱含 `iaa` 的，在 #1146 的 `iaaStatus` 之外，多了 `createTaskIaaRetry` 的路徑、操作識別與它的 schema；`test_iaa_isolation.py` 的名單改成恰好這些。`iaaComputed` 是條件 `key` 的值，不是名稱，不算在內。

## 前端要重讀什麼

| 什麼時候                                                    | 重讀                                                                                    |
| :---------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| 兩個新端點的成功、`400`、`409`                              | `getTask`、`getTaskOverview`、`getTaskSettingsDetail`、成員清單、`listTasks`（同發布）  |
| 沒有回應、`500`、`CSRF_FAILED`、`413`、`422` 或不認得的回應 | 只重讀 `getTask` 與 `getTaskOverview`，看要的結果在不在                                 |
| `403 PERMISSION_DENIED`                                     | `getTask` 與 `getTaskOverview` 一起重讀：還讀得到就留下，顯示唯讀卡；`404` 一律整頁換掉 |
| 切換介面語言                                                | `getTaskOverview`                                                                       |

重讀之後怎樣算「已經成立」：

| 動作     | 看什麼                                                                                                     |
| :------- | :--------------------------------------------------------------------------------------------------------- |
| 退回草稿 | `cycles[]` 裡送出的那一輪 `closeReason` 是 `returned_to_draft`，而且 `rejectionReason` 等於送出的 `reason` |
| 標記完成 | 送出的那一輪 `closeReason` 是 `completed`                                                                  |
| 重試計算 | `rounds[]` 裡送出的那一回合 `iaaStatus` 不是 `failed`                                                      |

不輪詢；計算要多久由 #784 決定之後再說。
