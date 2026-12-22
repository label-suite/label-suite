# API Contract

兩個新端點，兩個既有端點加欄位。設計見 `system-design.md`，畫面見 `ui-design.md`。

**沒有 BREAKING**：都是新端點與新欄位。唯一改變意思的是 `getTask` 的 `viewer.canManageLifecycle`：原本恆為 `false`，改成「是不是這個任務的專案負責人」。前端現在用它停用推進按鈕，要在同一個 PR 改成看 `getTaskOverview` 的 `publications`。

## 共用契約

- **沿用現況**：envelope、cookie 身分、CSRF、`Cache-Control: private, no-store`、body 上限 2 MiB。未宣告的欄位一律 `422`。
- **語言**：照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。四個端點的 `data` 只有鍵、數字與時間，不隨語言改變，不帶 `Vary`；`message` 依語言。
- **判定順序**：登入 → 任務角色（404）→ 矩陣的格（403）→ 是不是專案負責人（403）→ `Idempotency-Key` 與 body 的形狀（413、422）→ 重送 → 狀態 → 修訂紀錄與條件。被拒絕的人看不到內容的檢查結果。
- **測試集答案隔離**：每個端點各寫一行。`errors`、`message` 與回應都不列任何項目。

## 端點總覽

| Method | Path                                          | operationId             | 模組（tag） | 角色               | 異動                                          |
| :----- | :-------------------------------------------- | :---------------------- | :---------- | :----------------- | :-------------------------------------------- |
| POST   | `/api/v1/tasks/{taskId}/task-publications`    | `createTaskPublication` | `task`      | 專案負責人         | 新增                                          |
| GET    | `/api/v1/tasks/{taskId}/task-overview`        | `getTaskOverview`       | `task`      | 專案負責人、審核員 | 新增                                          |
| GET    | `/api/v1/tasks/{taskId}`                      | `getTask`               | `task`      | 專案負責人、審核員 | 加一個欄位；`canManageLifecycle` 的意思改變   |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail` | `getTaskSettingsDetail` | `task`      | 專案負責人、審核員 | `sampling` 加一個欄位；五個儲存端點的回應相同 |

兩個新的 operationId 已用專案的產生器核對，沒有和既有的重複。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                     | 異動 | 摘要                                                       |
| :--------------------------- | :--------------------- | :--- | :--------------------------------------------------------- |
| `error-codes.mdx`            | §task 的發布（規劃中） | 新增 | 三個碼、兩種語言的訊息、規則代碼，以及兩個端點會回的既有碼 |
| `error-codes.mdx`            | §已知限制              | 修改 | 狀態轉換的 `409` 只剩 #1147 的部分                         |
| `endpoint-authorization.mdx` | §規劃中的端點與異動    | 新增 | 兩個新端點與兩個異動的角色、矩陣格與遮蔽                   |
| 兩份                         | §決策紀錄              | 新增 | 各一列，標為規劃                                           |

## createTaskPublication

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-publications`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.view` 加第 4 步的專案負責人條件）

一個操作管兩種發布，以 `kind` 區分。全部成立或全部不成立。

### Request

| 位置   | 欄位                                   | 型別                            | 必填 | 驗證                                                                                                                                      |
| :----- | :------------------------------------- | :------------------------------ | :--- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| path   | `taskId`                               | string（UUID）                  | 是   | 格式不對回 `404`                                                                                                                          |
| header | `Idempotency-Key`                      | string（UUID）                  | 是   | 缺少或格式不對回 `422`。沿用既有的 `IDEMPOTENCY_KEY_HEADER`（`createTask` 用的同一個常數，CORS 已放行），不另定義。什麼時候產生與更換見下 |
| body   | `kind`                                 | `"dry_run"` \| `"official_run"` | 是   | 其他值 `422`                                                                                                                              |
| body   | `latestRoundNo`                        | integer，nullable               | 是   | 畫面上的 `currentRoundNo` 原樣送回；草稿是 `null`。不等於目前的最新回合時 `409`                                                           |
| body   | `revisionNotes`                        | object，nullable                | 是   | 第二回合起要有，`null` 是 `400`；第一回合與正式標記一定是 `null`，否則 `400` `note_not_allowed`                                           |
| body   | `revisionNotes.priorRoundFindings`     | string                          | 是   | 前一輪發現摘要。去掉前後空白後不得為空；至多 10,000 字                                                                                    |
| body   | `revisionNotes.guidelineChangeSummary` | string，nullable                | 是   | 指引異動摘要，規則同上。勾了「本輪未變更指引」時送 `null`                                                                                 |
| body   | `revisionNotes.noChangeReason`         | string，nullable                | 是   | 未變更的理由，規則同上。**不是 `null` 就代表勾了**；沒勾送 `null`                                                                         |

- **重送鍵**：第一次送出時產生（有仲裁者的第一回合沒有發布確認，按下按鈕就送出）。沒有得到明確回應（斷線、`500`）而且內容沒改時，再送用同一個；得到成功、`400`、`409`，或改了內容，就換新的（`ui-design.md` §狀態管理）。
- 後兩欄恰好一個不是 `null`：兩個都有時 `noChangeReason` 是 `note_not_allowed`；兩個都是 `null` 時 `guidelineChangeSummary` 是 `note_required`。
- 字數以 Unicode 碼位計（畫面用 `[...text].length`）。含 NUL 字元是 `invalid_characters`。
- 送來的文字照存，**不從任何回應給出**。

```json
{
  "kind": "dry_run",
  "latestRoundNo": 1,
  "revisionNotes": {
    "priorRoundFindings": "兩類客訴常被標成同一類。",
    "guidelineChangeSummary": null,
    "noChangeReason": "定義沒有問題，只需要再練習。"
  }
}
```

### Response

新的發布是 `201`，帶 `Location: /api/v1/tasks/{taskId}/task-overview`（發布沒有自己的讀取端點，結果在概覽看）。同一個鍵、同樣內容的重送是 `200`，`data` 和第一次相同，任務後來又往前走也一樣；沒有期限。

| 欄位                | 型別                            | nullable | 說明                         |
| :------------------ | :------------------------------ | :------- | :--------------------------- |
| `kind`              | `"dry_run"` \| `"official_run"` | 否       | —                            |
| `cycleNo`           | integer                         | 否       | 第幾輪，從 1 起              |
| `roundNo`           | integer                         | 是       | 回合編號；正式標記是 `null`  |
| `itemCount`         | integer                         | 否       | 實際建立的筆數               |
| `annotatorsPerItem` | integer                         | 否       | 每一筆指派幾位；正式標記是 1 |
| `publishedAt`       | string（date-time，UTC）        | 否       | —                            |

`data` 的範例：

```json
{
  "kind": "dry_run",
  "cycleNo": 1,
  "roundNo": 2,
  "itemCount": 20,
  "annotatorsPerItem": 3,
  "publishedAt": "2026-12-22T03:20:00.010Z"
}
```

### 欄位遮蔽

| 欄位 | 誰看不到                       | 遮蔽後的值 |
| :--- | :----------------------------- | :--------- |
| 無   | 只有專案負責人拿得到成功的回應 | —          |

測試集答案隔離：專案負責人可能兼任標記員，所以回應只有編號與筆數，沒有抽中的項目、種子、清單摘要、被指派的人或修訂紀錄。

### 錯誤

| HTTP | `code`                            | 觸發條件                                                                             |
| :--- | :-------------------------------- | :----------------------------------------------------------------------------------- |
| 400  | `TASK_PUBLICATION_INVALID`        | 修訂紀錄或條件有缺；`errors` 一次列完                                                |
| 401  | `AUTH_REQUIRED`                   | 未登入或登入失效                                                                     |
| 403  | `PERMISSION_DENIED`               | 在這個任務有角色，但不是專案負責人                                                   |
| 403  | `CSRF_FAILED`                     | CSRF 驗證沒過                                                                        |
| 404  | `NOT_FOUND`                       | 任務不存在、已封存、`taskId` 不是 UUID，或在這個任務沒有生效角色；不區分             |
| 409  | `TASK_PUBLICATION_STATE_CHANGED`  | 狀態不允許這種發布（含第二次正式標記）；`latestRoundNo` 不是最新；資料庫回報並行衝突 |
| 409  | `TASK_PUBLICATION_CONFLICT`       | 同一個鍵已經用別的內容發布過                                                         |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` | body 超過 2 MiB                                                                      |
| 422  | `VALIDATION_FAILED`               | `Idempotency-Key` 或 body 的形狀不對                                                 |

`errors` 的內容（`location` 都是 `body`，`message` 是固定英文）：

| `field`                                           | `code`                        | 意思                                           |
| :------------------------------------------------ | :---------------------------- | :--------------------------------------------- |
| 三個文字欄，例 `revisionNotes.priorRoundFindings` | `note_required`               | 這一欄要填                                     |
| `revisionNotes`、`revisionNotes.noChangeReason`   | `note_not_allowed`            | 這一次不收修訂紀錄；或兩種摘要都填了           |
| 三個文字欄                                        | `too_long`                    | 超過 10,000 字                                 |
| 三個文字欄                                        | `invalid_characters`          | 含不能保存的字元                               |
| `""`                                              | `annotators_short`            | 啟用中的標記員不足                             |
| `""`                                              | `reviewers_short`             | 沒有被勾選且啟用中的審核員                     |
| `""`                                              | `non_arbiter_reviewers_short` | 沒有不是仲裁者的啟用中審核員                   |
| `""`                                              | `official_pool_short`         | 會吃光正式標記池（試標）或池是空的（正式標記） |
| `""`                                              | `dataset_missing`             | 這個任務還沒有資料集                           |
| `""`                                              | `dataset_not_ready`           | 資料集現在不能發布；不說哪一筆                 |
| `""`                                              | `iaa_not_computed`            | 最新回合還沒算完或算失敗                       |

- `revisionNotes` 在第二回合起是 `null` 時，`priorRoundFindings` 與 `guidelineChangeSummary` 各一項 `note_required`。
- 人數與筆數不在 `errors` 裡。收到條件類的 `400` 或任何 `409` 時照 §前端要重讀什麼 重讀，用 `getTaskOverview` 的條件清單顯示「還差 N 位」。
- `500` 或斷線時結果不明：用**同一個鍵**再送一次。

## getTaskOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-overview`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員（`task.detail.view`），任何任務狀態

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證             |
| :--- | :------- | :------------- | :--- | :--------------- |
| path | `taskId` | string（UUID） | 是   | 格式不對回 `404` |

### Response

| 欄位                    | 型別                          | nullable | 說明                                                                                                     |
| :---------------------- | :---------------------------- | :------- | :------------------------------------------------------------------------------------------------------- |
| `status`                | `TaskStatus`                  | 否       | 和其餘欄位同一次讀出                                                                                     |
| `currentCycleNo`        | integer                       | 是       | 目前這一輪；草稿是 `null`，已完成的任務是最後一輪                                                        |
| `currentRoundNo`        | integer                       | 是       | 目前這一輪的最新回合；和 `getTask` 的同名欄位相同                                                        |
| `nextRoundNo`           | integer                       | 是       | 按鈕「新增試標回合 R{n}」的編號：草稿是 1，試標中與等待 IAA 確認是下一個，其他狀態 `null`                |
| `totalItemCount`        | integer                       | 是       | 資料總筆數；沒有資料集時 `null`                                                                          |
| `usedTrialItemCount`    | integer                       | 是       | 目前這一輪試標用掉的筆數；草稿 `null`                                                                    |
| `officialPoolItemCount` | integer                       | 是       | 總筆數減已用試標；開始正式標記之後不變。草稿或沒有總筆數時 `null`                                        |
| `rounds`                | `TaskTrialRoundData[]`        | 否       | 全部的回合，含舊的輪，依輪、回合由小到大。不分頁：一次發布一列，數量很小                                 |
| `publications`          | `TaskPublicationOptionData[]` | 是       | 現在可以走的發布。不是專案負責人時 `null`。草稿一項、等待 IAA 確認兩項（正式標記在前）、其他狀態是空陣列 |

`TaskTrialRoundData`：

| 欄位                | 型別                                                          | nullable | 說明                                       |
| :------------------ | :------------------------------------------------------------ | :------- | :----------------------------------------- |
| `cycleNo`           | integer                                                       | 否       | 屬於第幾輪；樣本池只畫 `currentCycleNo` 的 |
| `roundNo`           | integer                                                       | 否       | 同一輪裡的編號                             |
| `itemCount`         | integer                                                       | 否       | 實際抽出的筆數                             |
| `annotatorsPerItem` | integer                                                       | 否       | 「標記者」欄                               |
| `completedAt`       | string（date-time，UTC）                                      | 是       | 還在進行時 `null`                          |
| `iaaStatus`         | `"pending"` \| `"failed"` \| `"computed"` \| `"uncomputable"` | 是       | 見下表                                     |

| `iaaStatus`    | 意思                         | 結果欄   | IAA 欄   |
| :------------- | :--------------------------- | :------- | :------- |
| `null`         | 回合還沒結束                 | 進行中   | `—`      |
| `pending`      | 結束了，還在算               | 計算中   | `—`      |
| `failed`       | 計算失敗                     | 計算失敗 | `—`      |
| `uncomputable` | 算完，沒有任何輸出類型有數值 | 無法判定 | 無法計算 |
| `computed`     | 算完，至少一個輸出類型有數值 | 無法判定 | `—`      |

它不代表達標與否，數值也不在這個端點；`computed` 的寫法等數值的規格定案（#1147 開工前）。

`TaskPublicationOptionData`：

| 欄位                    | 型別                             | nullable | 說明                                                                            |
| :---------------------- | :------------------------------- | :------- | :------------------------------------------------------------------------------ |
| `kind`                  | `"dry_run"` \| `"official_run"`  | 否       | 原樣送給 `createTaskPublication`                                                |
| `itemCount`             | integer                          | 是       | 會建立幾筆：試標是抽樣筆數，正式標記是剩餘的池（不知道時 `null`）               |
| `revisionNotesRequired` | boolean                          | 否       | 第二回合起是 `true`                                                             |
| `arbiterMissing`        | boolean                          | 否       | 沒有啟用中的仲裁者：發布確認要警示，**不擋發布**                                |
| `canPublish`            | boolean                          | 否       | 全部條件都成立。**草稿**的按鈕依它停用；**等待 IAA 確認**的按鈕不直接看它，見下 |
| `conditions`            | `TaskPublicationConditionData[]` | 否       | 固定順序，成立的也列                                                            |

等待 IAA 確認時，按鈕只看這一種發布的資料池（`officialPool` 或 `officialPoolAfterSampling`）、`iaaComputed` 與 `datasetReady`（沒有這一項就是成立）。人數不足時按鈕仍可按，由後端回 `400`，畫面再說缺幾位：人數列等 #1147 才有，先停用會看不出原因（`ui-design.md` §「下一步」卡片（專案負責人））。

`TaskPublicationConditionData`：`key`（下表的字串之一）、`met`（boolean）、`required`（integer，nullable）、`actual`（integer，nullable）。

| `key`                       | 出現在                | `required`   | `actual`                                                      | 畫面怎麼用                                                                                                           |
| :-------------------------- | :-------------------- | :----------- | :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------- |
| `annotators`                | 兩種                  | 最少標記者數 | 啟用中的標記員                                                | 還差 `required − actual` 位                                                                                          |
| `reviewers`                 | 兩種                  | 1            | 被勾選且啟用中的審核員                                        | 同上                                                                                                                 |
| `nonArbiterReviewers`       | 兩種                  | 1            | 其中不是仲裁者的                                              | 「至少需 1 位未被指定為仲裁者的啟用中審核員」                                                                        |
| `officialPoolAfterSampling` | 試標                  | 抽樣筆數 n   | 這一次最多能抽幾筆：剩餘的池減 1，最少 0；沒有資料集時 `null` | 成立：剩餘 `actual + 1 − required` 筆。不成立：{n}、{max} 就是這兩個數。`actual` 是 `null`：「這個任務還沒有資料集」 |
| `officialPool`              | 正式標記              | 1            | 剩餘的池；不知道時 `null`                                     | 不成立時說資料池筆數，不提 IAA                                                                                       |
| `iaaComputed`               | 等待 IAA 確認時的兩種 | `null`       | `null`                                                        | 只看 `met`；原因從最新回合的 `iaaStatus` 判斷                                                                        |
| `datasetReady`              | 資料集現在不能發布時  | `null`       | `null`                                                        | 只在不成立時出現。#1199 之前沒有來源會產生它，文字由 #1199 定                                                        |

審核員讀到的 `data`：

```json
{
  "status": "waiting_iaa_confirmation",
  "currentCycleNo": 1,
  "currentRoundNo": 1,
  "nextRoundNo": 2,
  "totalItemCount": 100,
  "usedTrialItemCount": 20,
  "officialPoolItemCount": 80,
  "rounds": [
    {
      "cycleNo": 1,
      "roundNo": 1,
      "itemCount": 20,
      "annotatorsPerItem": 3,
      "completedAt": "2026-12-20T08:00:00.000Z",
      "iaaStatus": "uncomputable"
    }
  ],
  "publications": null
}
```

專案負責人在同一個任務，`publications` 的第一項：

```json
{
  "kind": "official_run",
  "itemCount": 80,
  "revisionNotesRequired": false,
  "arbiterMissing": true,
  "canPublish": false,
  "conditions": [
    { "key": "annotators", "met": false, "required": 3, "actual": 2 },
    { "key": "reviewers", "met": true, "required": 1, "actual": 2 },
    { "key": "nonArbiterReviewers", "met": true, "required": 1, "actual": 2 },
    { "key": "officialPool", "met": true, "required": 1, "actual": 80 },
    { "key": "iaaComputed", "met": true, "required": null, "actual": null }
  ]
}
```

### 欄位遮蔽

| 欄位           | 誰看不到                   | 遮蔽後的值 |
| :------------- | :------------------------- | :--------- |
| `publications` | 任務角色不含專案負責人的人 | `null`     |

測試集答案隔離：只有彙總的數字與狀態。標記員拿不到 `200`；兼任標記員的審核員看得到計算狀態，看不到數值、失敗代碼、任何項目或別人的作答。

### 錯誤

| HTTP | 觸發條件                                                                              |
| :--- | :------------------------------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`：未登入或登入失效                                                     |
| 403  | `PERMISSION_DENIED`：在這個任務只有標記員角色，或這一格被關掉                         |
| 404  | `NOT_FOUND`：任務不存在、已封存、`taskId` 不是 UUID，或在這個任務沒有生效角色；不區分 |

## getTask

- **Method / Path**：`GET /api/v1/tasks/{taskId}`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人、審核員）

### Request

不變。

### Response

| 欄位                        | 型別    | nullable | 說明                                                                                             |
| :-------------------------- | :------ | :------- | :----------------------------------------------------------------------------------------------- |
| `currentRoundNo`（新）      | integer | 是       | 目前這一輪的最新回合，沒有時 `null`。標頭只在試標中與等待 IAA 確認時加「· 第 N 回合」            |
| `viewer.canManageLifecycle` | boolean | 否       | 改成：呼叫者是不是這個任務的專案負責人。**不代表現在就能發布**，那看 `publications[].canPublish` |

### 欄位遮蔽

無。測試集答案隔離：無風險，只多一個回合編號。

### 錯誤

不變（401、403、404）。

## getTaskSettingsDetail

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-detail`
- **模組（tag）**：`task`
- **角色**：不變（專案負責人、審核員）

### Request

不變。

### Response

| 欄位                                  | 型別    | nullable | 說明                                                                                                                                |
| :------------------------------------ | :------ | :------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| `sampling.latestRoundItemCount`（新） | integer | 是       | 最新回合實際抽出的筆數；**草稿一律 `null`**。檢視時不是 `null` 就顯示它，否則顯示 `samplingValue`；編輯的初值一律是 `samplingValue` |

`updateTaskBasicInfo`、`updateTaskLabelConfig`、`updateTaskGuideline`、`updateTaskSampling`、`updateTaskReviewRoster` 的成功回應是同一個 schema，跟著多這一欄；請求不變。

### 欄位遮蔽

無。測試集答案隔離：無風險，只多一個筆數。

### 錯誤

不變（401、403、404）。

## 前端要重讀什麼

| 什麼時候                                                    | 重讀                                                                         |
| :---------------------------------------------------------- | :--------------------------------------------------------------------------- |
| 發布之後：成功（201 或 200）、條件類的 400、任何 409 都一樣 | `getTask`、`getTaskOverview`、`getTaskSettingsDetail`、成員清單、`listTasks` |
| 成員、名冊或抽樣設定改變                                    | `getTaskOverview`（條件清單會變）                                            |

被拒絕代表別人改過這個任務，成員與設定也可能變了，所以和成功時重讀同樣的資料（`ui-design.md` §資料來源「發布之後」）。
