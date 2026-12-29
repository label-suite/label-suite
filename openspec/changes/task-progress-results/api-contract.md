# API Contract

六個讀取、兩個寫入，都是新端點；沒有改既有的端點，沒有 BREAKING。設計見 `system-design.md`，畫面見 `ui-design.md`。

## 共用契約

- **沿用現況**：envelope、cookie 身分、CSRF、`Cache-Control: private, no-store`、body 上限 2 MiB、未宣告的 body 欄位 `422`。沒有 envelope 的例外。
- **語言**：照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功的 `message` 固定是 `Success`、`Content-Language: en`；錯誤的 `message` 依 `Accept-Language`；`errors[].message` 固定英文。畫面只看 `code`。六個讀取帶 `Vary: Accept-Language`，因為輸出類型的名稱與摘要裡的「N 筆資料」依請求語言；換介面語言要重讀。
- **分頁**：[A3](../../../docs/development/rules/api-agent-rules.mdx#a3-分頁) 的七個欄位，`limit` 預設 20、上限 100，`offset` 預設 0；超過總數回空的 `items`，不是錯誤。三個清單在這七個欄位旁邊另有自己的欄位。
- **一致**：一個回應裡的全部內容讀自同一個時間點。兩個回應之間可能差一次別人的動作。
- **授權順序**：

| 順序 | 檢查                                                                   | 不成立時                                          |
| ---: | :--------------------------------------------------------------------- | :------------------------------------------------ |
|    1 | 登入；寫入另有 CSRF                                                    | `401 AUTH_REQUIRED`、`403 CSRF_FAILED`            |
|    2 | `taskId` 是 UUID，而且在這個任務有生效的角色                           | `404 NOT_FOUND`，和任務不存在、已封存是同一個回應 |
|    3 | `task.detail.view` 的格（標記員一律不通過）                            | `403 PERMISSION_DENIED`                           |
|    4 | 寫入：是這個任務的專案負責人，先於讀 body                              | `403 PERMISSION_DENIED`                           |
|    5 | 讀取：在讀資料的那個時間點再確認一次角色。寫入：鎖住任務之後再確認一次 | `404` 或 `403`                                    |

### 階段

`stage` 是 `official` 或 `r{n}`（`n` 從 1 起，不補零）。三個端點收它：不帶，或這一輪沒有那個回合時，用預設：正式標記中與已完成是 `official`，其他是最新的試標回合。**回應的 `stage` 是實際用的那一個**，和送出的不同就把網址的參數拿掉。形狀不對才是 `422`。`cycleNo` 是第幾輪：退回草稿後的 R1 是新的 R1，兩個值一起看才認得出來。任務沒有目前這一輪時，兩個都是 `null`。

### 範例的任務

下面的範例都是同一個任務的同一刻：R2 抽了 50 筆、每筆 2 位標記員，共 100 個名額，其中 1 個已排除、3 個未指派。王小明與張雅婷啟用中，林怡君已停用，她沒交的 3 筆就是那 3 個未指派。清單只示範一筆，所以 `limit` 是 1。

### 共用的型別

`TaskMemberRefData`：一個人的一列成員資格。沒有 Email。

| 欄位           | 型別           | nullable | 說明                                                   |
| :------------- | :------------- | :------- | :----------------------------------------------------- |
| `membershipId` | string（UUID） | 否       | 移除後又加回來的人是另一個值                           |
| `name`         | string         | 是       | 帳號已刪除時 `null`                                    |
| `deletedCode`  | string         | 是       | 帳號已刪除時的短碼；和 `name` 恰好一個有值，同成員清單 |

`TaskOutputAnswerData`：一份作答裡的一種輸出類型。順序同任務設定。

| 欄位           | 型別                                                               | nullable | 說明                                                                                                                           |
| :------------- | :----------------------------------------------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `outputType`   | string                                                             | 否       | 輸出類型的鍵，只當測試與 React 的鍵用；前端不依它分支                                                                          |
| `name`         | string                                                             | 否       | 依請求語言                                                                                                                     |
| `presentation` | `"labels"` \| `"scores"` \| `"spans"` \| `"relations"` \| `"text"` | 否       | 用哪一種畫法；下面五個欄位只有同名的那一個有值                                                                                 |
| `deferred`     | boolean                                                            | 否       | 內容還沒給，見 §放不下的作答；`true` 時下面五個都是 `null`                                                                     |
| `bypassed`     | boolean                                                            | 否       | 勾了「無法判定」。`true` 時下面五個都是 `null`；**理由不回傳**                                                                 |
| `labels`       | string[][]                                                         | 是       | 每個標籤一條從根到節點的完整路徑                                                                                               |
| `scores`       | `TaskAnswerScoreData[]`                                            | 是       | `dimension`（string）、`value`（number）、`band`（`"above"` \| `"within"` \| `"below"`，nullable）                             |
| `spans`        | `TaskAnswerSpanData[]`                                             | 是       | `label`、`text`（string）。不帶位置                                                                                            |
| `relations`    | `TaskAnswerRelationData[]`                                         | 是       | `subject`、`object`（各是 `label`（string，nullable）與 `text`）、`relation`（string：關係類型，沒有類型時是關係觸發詞的文字） |
| `text`         | string                                                             | 是       | 自由文字原文，保留換行                                                                                                         |

- `labels` 是名稱，不是存著的節點識別碼；名稱取自那一輪凍結的設定
- `band` 只在標記結果、而且 `answersWithheld` 是 `false` 時有值：高於、在、低於這一筆樣本全部已提交分數的平均 ± 1.5 倍母體標準差。成員標記細項一律 `null`。
- 使用者打的字與資料集的文字都當純文字顯示。

### 樣本編號

三個清單的 `sampleId` 是同一條規則，對整個資料集版本只決定一次：每一個檔案的 `id` 都可公開、用途不是輸出，而且每一筆紀錄都有不是空的值時，全部是資料的 `id`；有一個檔案或一筆紀錄不符合，全部都是它在清單裡的位置（從 1 起算的數字，以字串回傳）。

- 最多 200 個字元（Unicode 碼位），超過時截斷並在後面加「…」
- 同一張清單不混用兩種。`id` 是數字或布林時，回它的字串值
- 回應不說用的是哪一種。它只供顯示，不當鍵

### 先不顯示的作答

規格 03-03 §標記結果 第 35 到 39 條、Q102。同一次執行裡，看的人**自己還有這一筆樣本的作業沒送出**（還沒開始或只有草稿）時，這一筆**別人的**作答與統計不在回應裡：`answersWithheld` 是 `true`，`statistics` 是 `null`，別人那幾份的 `answers` 是 `null`。樣本編號、摘要、狀態、送出時間、審核狀態與人都照常。他送出之後，下一次讀取就有。

- **他自己的那一份照樣有 `answers`，草稿也有**，`band` 一律 `null`。草稿裡還沒作答的輸出類型，五個內容欄位都是 `null` 而 `bypassed` 是 `false`；還沒填的維度不列。只在標記結果出現：成員標記細項只列已送出的
- 專案負責人與審核員都一樣；沒有兼任標記員的人永遠是 `false`
- 自己的作業已被退回或已排除，就不算
- 不影響篩選、排序、`total` 與標記進度的任何數字
- `answersWithheld` 與 `answersDeferred` 都是 `false` 而 `statistics` 是 `null`，才是「還沒有人送出」

### 放不下的作答

一個回應裡的作答內容最多 8 MiB，看的人自己的草稿也算。由上往下讀，所以放不下的一定是後面的。**一般的任務整頁都放得下，只有一個請求**，下面的欄位都是 `false`。放不下時**不截斷、不省略**，而是標出來，由前端再讀一次：

| 標記                               | 在哪裡                    | 意思                                                                   | 再讀                                                             |
| :--------------------------------- | :------------------------ | :--------------------------------------------------------------------- | :--------------------------------------------------------------- |
| `answersDeferred` 是 `true`        | 結果的一筆樣本            | 這一筆的 `answers` 與 `statistics` 還沒給，都是 `null`                 | `getTaskAnnotationResult`，回來的那一列整列換上                  |
| `answersDeferred` 是 `true`        | 細項的一列                | 那一份的 `answers` 還沒給                                              | `getTaskAnnotationAnswer`                                        |
| `deferred` 是 `true`               | 一份作答裡的一種輸出類型  | 這一種的內容還沒給；只在 `getTaskAnnotationResult` 出現，`scores` 不會 | `getTaskAnnotationAnswer`，只取標了的那幾種，`scores` 保留原本的 |
| `statisticsCursor` 不是 `null`     | `getTaskAnnotationResult` | 關係的種類還有下一段                                                   | 帶著它再讀，`relations` 是下一段                                 |
| `503 TASK_ANNOTATION_ANSWERS_BUSY` | `getTaskAnnotationResult` | 前面還有人在算，這一次沒有讀                                           | 只有那一列等 5 秒再送；見 ui §放不下的作答                       |

**版本**：`answersVersion` 是不透明的字串，同一筆樣本的作答有任何一份改過再送、新送出或被作廢就會不同。單獨補讀一份作答時，它和那一列的不同，就不要把內容放進舊的那一列，整列重讀 `getTaskAnnotationResult`。先不顯示的樣本，它只由看的人自己的那一份決定。

`getTaskAnnotationResult` 在授權通過之後，於從收到請求起 25 秒剩下的時間內回答，排隊的 5 秒算在內；前端等 30 秒。

`answersWithheld` 先看：是 `true` 時別人的內容不會因為再讀而出現，標記只和看的人自己的那一份有關。統計一律由平台從全部已送出的作答算。

### 誰收到什麼

規格 03-03 §標記進度 第 28 條、§標記結果 第 34 到 39 條、Q1、Q102 寫明了每一格，沒有靠預設補的。

| 端點                               | 專案負責人                                                                                                          | 審核員                      | 只有標記員            | 沒有生效的角色 |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------ | :-------------------------- | :-------------------- | :------------- |
| `getTaskAnnotationProgress`        | 個數、時間、姓名與狀態；**沒有任何作答**                                                                            | 相同                        | `403`                 | `404`          |
| `listTaskUnassignedAnnotations`    | 樣本編號、來源成員與原因、可以派的人；**沒有任何作答**，也不說有沒有草稿                                            | 相同，但可以派的人是 `null` | `403`                 | `404`          |
| `listTaskMemberAnnotations`        | 那個人已送出的作答；**看的人自己還沒送出的那幾筆樣本，`answers` 是 `null`**                                         | 相同                        | `403`，指名自己也一樣 | `404`          |
| `listTaskAnnotationResults`        | 每個人已送出的作答與分布；**自己還沒送出的那幾筆，別人的作答與分布是 `null`**，只有自己的那一份；別人的草稿只有狀態 | 相同                        | `403`                 | `404`          |
| `getTaskAnnotationResult`          | 一筆樣本，和 `listTaskAnnotationResults` 的那一列同一套規則                                                         | 相同                        | `403`                 | `404`          |
| `getTaskAnnotationAnswer`          | 一份已送出的作答，或自己的那一份；自己還沒送出的那一筆，別人的是 `null`                                             | 相同                        | `403`                 | `404`          |
| `createTaskAnnotationReassignment` | 作業與成員的識別碼、任務狀態；**沒有時間**                                                                          | `403`                       | `403`                 | `404`          |
| `createTaskAnnotationExclusion`    | 作業的識別碼、排除的時間、任務狀態                                                                                  | `403`                       | `403`                 | `404`          |

審核員還沒送出自己的標記時，在這裡和在工作區、清單一樣，那一筆誰的答案都拿不到；沒有指派給他的照看。標準答案、資料切分與測試集標記，任何角色在任何端點都沒有。

### 排序

`sort` 是欄位加方向，寫成 `<欄位>.asc` 或 `<欄位>.desc`（#1370 的共用寫法），網址與請求相同，大小寫要完全相同。沒有值的列兩個方向都排最後。不在名單裡的值 `422`；網址上無效的值由前端換成預設並拿掉。

## 端點總覽

| Method | Path                                                             | operationId                        | 模組（tag） | 角色               | 異動 |
| :----- | :--------------------------------------------------------------- | :--------------------------------- | :---------- | :----------------- | :--- |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-progress`                | `getTaskAnnotationProgress`        | `task`      | 專案負責人、審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/task-unassigned-annotations`             | `listTaskUnassignedAnnotations`    | `task`      | 專案負責人、審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/task-member-annotations/{membershipId}`  | `listTaskMemberAnnotations`        | `task`      | 專案負責人、審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-results`                 | `listTaskAnnotationResults`        | `task`      | 專案負責人、審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-results/{datasetItemId}` | `getTaskAnnotationResult`          | `task`      | 專案負責人、審核員 | 新增 |
| GET    | `/api/v1/tasks/{taskId}/task-annotation-answers/{assignmentId}`  | `getTaskAnnotationAnswer`          | `task`      | 專案負責人、審核員 | 新增 |
| POST   | `/api/v1/tasks/{taskId}/task-annotation-reassignments`           | `createTaskAnnotationReassignment` | `task`      | 專案負責人         | 新增 |
| POST   | `/api/v1/tasks/{taskId}/task-annotation-exclusions`              | `createTaskAnnotationExclusion`    | `task`      | 專案負責人         | 新增 |

operationId 由路徑最後一段與回應的型別算出，沒有和既有的重複。細項的路徑不寫成 `task-memberships/{membershipId}/annotations`，因為那樣會算成 `listAnnotations`，和之後標記員的端點撞名。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

現在都和 `main` 相同；`tasks.md` 群組 1 照本文寫成規劃，實作後依程式校正。

| 文件                         | 節                                  | 異動 | 摘要                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :--------------------------- | :---------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §task 的重新指派與排除（規劃中）    | 新增 | [§新錯誤碼的訊息](#新錯誤碼的訊息) 的前四個碼（第五個 `TASK_ANNOTATION_ANSWERS_BUSY` 由 #1524 加，本單只在「會回它的端點」補 `getTaskAnnotationResult`），訊息鍵是 `task.` 加小寫的碼（去掉開頭的 `TASK_`）；兩個寫入會回的既有碼：`AUTH_REQUIRED`、`CSRF_FAILED`、`PERMISSION_DENIED`、`NOT_FOUND`、`VALIDATION_FAILED`、`TASK_SETTINGS_REQUEST_TOO_LARGE`。五個碼都什麼都沒寫入，不帶名額、樣本、姓名、送來的原因或例外內容 |
| `endpoint-authorization.mdx` | §標記進度與標記結果的端點（規劃中） | 新增 | 八個端點，欄位照那份文件的表頭：角色照 §授權順序，遮蔽照 §誰收到什麼 與每個端點的「欄位遮蔽」；都是 `Cache-Control: private, no-store`                                                                                                                                                                                                                                                                                        |
| 兩份                         | §決策紀錄                           | 新增 | 各一列                                                                                                                                                                                                                                                                                                                                                                                                                        |

## getTaskAnnotationProgress

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-annotation-progress`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員（`task.detail.view`），任何任務狀態

選中階段的摘要，與整張成員進度表。

### Request

| 位置  | 欄位     | 型別                                                                      | 必填 | 驗證                                |
| :---- | :------- | :------------------------------------------------------------------------ | :--- | :---------------------------------- |
| path  | `taskId` | string（UUID）                                                            | 是   | 格式不對回 `404`                    |
| query | `stage`  | string                                                                    | 否   | 見 §階段                            |
| query | `sort`   | `completed`、`pending`、`speed`、`last_submitted`，各加 `.asc` 或 `.desc` | 否   | 預設 `completed.desc`；其他值 `422` |

### Response

| 欄位      | 型別                       | nullable | 說明                                                                                |
| :-------- | :------------------------- | :------- | :---------------------------------------------------------------------------------- |
| `stage`   | string                     | 是       | 實際用的階段                                                                        |
| `cycleNo` | integer                    | 是       | 第幾輪                                                                              |
| `stages`  | `TaskStageData[]`          | 否       | 這一輪的每個試標回合，由舊到新，最後一個一定是 `official`；沒有目前這一輪時是空陣列 |
| `summary` | `TaskStageSummaryData`     | 是       | 沒有目前這一輪，或選的正式標記還沒開始時 `null`                                     |
| `members` | `TaskMemberProgressData[]` | 否       | 全部成員，不分頁，依 `sort` 排好。`summary` 是 `null` 時是空陣列                    |

`TaskStageData`：

| 欄位        | 型別                                                | nullable | 說明                                                        |
| :---------- | :-------------------------------------------------- | :------- | :---------------------------------------------------------- |
| `stage`     | string                                              | 否       | `r1`、`official`…                                           |
| `status`    | `"not_started"` \| `"in_progress"` \| `"completed"` | 否       | 只有 `official` 會是 `not_started`                          |
| `iaaStatus` | 同 `getTaskOverview` 的 `rounds[].iaaStatus`        | 是       | 正式標記與進行中的回合是 `null`                             |
| `agreement` | `TaskRoundAgreementData`（#1147）                   | 是       | 同 `getTaskOverview`，同一個判定；選中階段的 IAA 也由這裡取 |

`TaskStageSummaryData`：

| 欄位              | 型別                  | nullable | 單位與說明                                                                                                                        |
| :---------------- | :-------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| `itemCount`       | integer               | 否       | 樣本：這個階段抽到幾筆，不扣排除                                                                                                  |
| `assignmentCount` | integer               | 否       | 標記作業：扣掉已排除的，提交進度的分母；可以是 0                                                                                  |
| `submittedCount`  | integer               | 否       | 標記作業：已提交；也是審核單位的總數                                                                                              |
| `unassignedCount` | integer               | 否       | 標記作業                                                                                                                          |
| `excludedCount`   | integer               | 否       | 標記作業；加上 `assignmentCount` 等於這個階段的全部作業                                                                           |
| `submissionRate`  | number                | 是       | 已送出除以 `assignmentCount`，百分比到小數一位；還有沒送出的最多 `99.9`。分母是 0 時 `null`。進度條與提交進度都用它，畫面不自己算 |
| `averageSpeed`    | number                | 是       | 件／時；#771 之前一律 `null`，畫面寫「未知」                                                                                      |
| `remainingHours`  | number                | 是       | 小時；同上                                                                                                                        |
| `review`          | `TaskStageReviewData` | 是       | **一筆都還沒提交時 `null`**（「尚無審核資料」）；整個階段都被排除時是四個 0                                                       |

`TaskStageReviewData`：`finalizedCount`、`disputedCount`（審核單位），`arbitrationItemCount`、`exceptionItemCount`（爭議項），都是 integer、不是 null。四個數不相加。

`TaskMemberProgressData`：`TaskMemberRefData` 的三個欄位，加上：

| 欄位               | 型別                                      | nullable | 說明                                                                             |
| :----------------- | :---------------------------------------- | :------- | :------------------------------------------------------------------------------- |
| `taskRole`         | `"annotator"` \| `"reviewer"`             | 否       | 同一個人兩個角色是兩列                                                           |
| `status`           | `"active"` \| `"disabled"` \| `"removed"` | 否       | 後兩種只有在這個階段提交過的標記員，或送出過審核的審核員才會列                   |
| `submittedCount`   | integer                                   | 否       | 標記員：已提交的標記作業。審核員：歸他、送出過審核的審核單位                     |
| `pendingCount`     | integer                                   | 否       | 標記員：指派給他、還沒提交、沒有排除的。審核員：歸他、還沒有人送出審核的審核單位 |
| `assignmentCount`  | integer                                   | 否       | 前兩個相加                                                                       |
| `submissionRate`   | number                                    | 是       | 同摘要的規則，審核員用審核單位算；分母是 0 時 `null`                             |
| `averageSpeed`     | number                                    | 是       | #771 之前一律 `null`                                                             |
| `lastSubmittedAt`  | string（date-time，UTC）                  | 是       | 他各筆**第一次送出**的時間裡最晚的；改過再送不變。沒有送出過與審核員是 `null`    |
| `insufficientData` | boolean                                   | 是       | 已提交不到 10 筆；審核員 `null`                                                  |
| `riskLevel`        | `"normal"` \| `"watch"` \| `"high"`       | 是       | #785 之前一律 `null`，畫面寫 `—`                                                 |

- 標記員各列的 `submittedCount` 相加等於摘要的 `submittedCount`；`pendingCount` 相加再加 `unassignedCount`，等於 `assignmentCount` 減 `submittedCount`。
- 審核員的三個數是審核單位，和標記員的單位不同，不相加。各列的 `assignmentCount` 相加，再加沒有人接手的單位，等於摘要的 `submittedCount`。
- `speed`：有值的標記員在前、有值的審核員在後，各自照方向；再來是沒有值的。#771 之前依 `speed` 排就是同分的順序
- **同分**（#1370 的規則：看得到的每一欄，方向固定，沒有值在後）：`taskRole`（標記員、審核員）→ `submittedCount` 多到少 → `pendingCount` 少到多 → `averageSpeed` 高到低 → `lastSubmittedAt` 新到舊 → `name` → `status`（`active`、`disabled`、`removed`）→ 姓名原字，已刪除的用 `deletedCode` → `membershipId`（隨機）。其他欄由前兩個數字算出，不另外比。加入時間不在這張表上，不用

```json
{
  "stage": "r2",
  "cycleNo": 1,
  "stages": [
    {
      "stage": "r1",
      "status": "completed",
      "iaaStatus": "failed",
      "agreement": null
    },
    {
      "stage": "r2",
      "status": "in_progress",
      "iaaStatus": null,
      "agreement": null
    },
    {
      "stage": "official",
      "status": "not_started",
      "iaaStatus": null,
      "agreement": null
    }
  ],
  "summary": {
    "itemCount": 50,
    "assignmentCount": 99,
    "submittedCount": 66,
    "submissionRate": 66.7,
    "unassignedCount": 3,
    "excludedCount": 1,
    "averageSpeed": null,
    "remainingHours": null,
    "review": {
      "finalizedCount": 0,
      "disputedCount": 0,
      "arbitrationItemCount": 0,
      "exceptionItemCount": 0
    }
  },
  "members": [
    {
      "membershipId": "5b0c7a52-6c0e-4c39-9a4e-0c1d1b7f2a11",
      "name": "王小明",
      "deletedCode": null,
      "taskRole": "annotator",
      "status": "active",
      "submittedCount": 34,
      "pendingCount": 12,
      "assignmentCount": 46,
      "submissionRate": 73.9,
      "averageSpeed": null,
      "lastSubmittedAt": "2026-12-23T02:10:00.000Z",
      "insufficientData": false,
      "riskLevel": null
    },
    {
      "membershipId": "9e27d6b4-58f1-4d0a-b1c6-3a7f5e2c8d90",
      "name": "張雅婷",
      "deletedCode": null,
      "taskRole": "annotator",
      "status": "active",
      "submittedCount": 22,
      "pendingCount": 18,
      "assignmentCount": 40,
      "submissionRate": 55.0,
      "averageSpeed": null,
      "lastSubmittedAt": "2026-12-23T01:35:00.000Z",
      "insufficientData": false,
      "riskLevel": null
    },
    {
      "membershipId": "c1f4e0de-0a63-4a57-9c57-6c0b8a1b9e01",
      "name": "林怡君",
      "deletedCode": null,
      "taskRole": "annotator",
      "status": "disabled",
      "submittedCount": 10,
      "pendingCount": 0,
      "assignmentCount": 10,
      "submissionRate": 100.0,
      "averageSpeed": null,
      "lastSubmittedAt": "2026-12-22T08:20:00.000Z",
      "insufficientData": false,
      "riskLevel": null
    }
  ]
}
```

### 欄位遮蔽

| 欄位 | 專案負責人 | 審核員 | 標記員 | 不是成員的人、沒有任務角色的系統管理員 |
| :--- | :--------- | :----- | :----- | :------------------------------------- |
| 全部 | 看得到     | 看得到 | `403`  | `404`                                  |

測試集答案隔離：只有個數、時間與成員；沒有樣本、作答、草稿是誰的或失敗代碼。

### 錯誤

| HTTP | `code`              | 觸發條件                       |
| :--- | :------------------ | :----------------------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效               |
| 403  | `PERMISSION_DENIED` | 只有標記員角色，或那一格被關掉 |
| 404  | `NOT_FOUND`         | 見授權順序第 2 步              |
| 422  | `VALIDATION_FAILED` | query 的形狀不對               |

其他三個讀取的錯誤相同，不重寫。

## listTaskUnassignedAnnotations

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-unassigned-annotations`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員

選中階段裡沒有受派者、也沒有被排除的作業，一筆一列。

### Request

| 位置  | 欄位              | 型別           | 必填 | 驗證             |
| :---- | :---------------- | :------------- | :--- | :--------------- |
| path  | `taskId`          | string（UUID） | 是   | 格式不對回 `404` |
| query | `stage`           | string         | 否   | 見 §階段         |
| query | `limit`、`offset` | integer        | 否   | 1–100、0 以上    |

排序固定：清單位置，再依名額序號（同一個階段裡這兩個合起來唯一）。

### Response

分頁的七個欄位，加上：

| 欄位                | 型別                  | nullable | 說明                                                                                                  |
| :------------------ | :-------------------- | :------- | :---------------------------------------------------------------------------------------------------- |
| `stage`、`cycleNo`  | string、integer       | 是       | 見 §階段                                                                                              |
| `assignableMembers` | `TaskMemberRefData[]` | 是       | 啟用中的標記員，依加入時間舊到新、再依識別碼。**不是專案負責人時 `null`**；空陣列是一個啟用中的都沒有 |

`items` 的一筆（`TaskUnassignedAnnotationData`）：

| 欄位                       | 型別                        | nullable | 說明                                                                                                            |
| :------------------------- | :-------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------- |
| `assignmentId`             | string（UUID）              | 否       | 重新指派與排除用它                                                                                              |
| `sampleId`                 | string                      | 否       | 顯示用的樣本編號，見 §樣本編號                                                                                  |
| `sourceMember`             | `TaskMemberRefData`         | 是       | 退回時的受派者；`null` 寫「未知」                                                                               |
| `releaseReason`            | `"disabled"` \| `"removed"` | 是       | 和 `sourceMember` 同時有或同時沒有                                                                              |
| `unavailableMembershipIds` | string[]                    | 是       | `assignableMembers` 裡，這筆樣本已經有一份在他名下、不能再派給他的人；已排除的作業不算。不是專案負責人時 `null` |

可以派的人是 `assignableMembers` 扣掉 `unavailableMembershipIds`。扣完是空的而 `assignableMembers` 不是空的，就是「都已經有這筆樣本」。

```json
{
  "items": [
    {
      "assignmentId": "0f8e1f2c-93a4-4b69-8b0a-0d7b1f0c2d33",
      "sampleId": "ASP-041",
      "sourceMember": {
        "membershipId": "c1f4e0de-0a63-4a57-9c57-6c0b8a1b9e01",
        "name": "林怡君",
        "deletedCode": null
      },
      "releaseReason": "disabled",
      "unavailableMembershipIds": ["5b0c7a52-6c0e-4c39-9a4e-0c1d1b7f2a11"]
    }
  ],
  "total": 3,
  "limit": 1,
  "offset": 0,
  "hasMore": true,
  "totalPages": 3,
  "nextOffset": 1,
  "stage": "r2",
  "cycleNo": 1,
  "assignableMembers": [
    {
      "membershipId": "9e27d6b4-58f1-4d0a-b1c6-3a7f5e2c8d90",
      "name": "張雅婷",
      "deletedCode": null
    },
    {
      "membershipId": "5b0c7a52-6c0e-4c39-9a4e-0c1d1b7f2a11",
      "name": "王小明",
      "deletedCode": null
    }
  ]
}
```

### 欄位遮蔽

| 欄位                                            | 專案負責人 | 審核員     | 標記員 | 不是成員的人、沒有任務角色的系統管理員 |
| :---------------------------------------------- | :--------- | :--------- | :----- | :------------------------------------- |
| `assignableMembers`、`unavailableMembershipIds` | 看得到     | **`null`** | `403`  | `404`                                  |
| 其餘                                            | 看得到     | 看得到     | `403`  | `404`                                  |

測試集答案隔離：沒有樣本文字與作答；不說前任有沒有存過草稿。

### 錯誤

同 `getTaskAnnotationProgress`。

## listTaskMemberAnnotations

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-member-annotations/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員

一位標記員在選中階段**已提交**的作業。草稿與還沒開始的不列，也不說有幾筆。

### Request

| 位置  | 欄位              | 型別           | 必填 | 驗證                                                                                                     |
| :---- | :---------------- | :------------- | :--- | :------------------------------------------------------------------------------------------------------- |
| path  | `taskId`          | string（UUID） | 是   | 格式不對回 `404`                                                                                         |
| path  | `membershipId`    | string（UUID） | 是   | 格式不對 `422`。不是這個任務的標記員（含審核員、別的任務的人）：回空的清單、`member` 是 `null`，不是錯誤 |
| query | `stage`           | string         | 否   | 見 §階段                                                                                                 |
| query | `limit`、`offset` | integer        | 否   | 1–100、0 以上                                                                                            |

排序固定：第一次送出的時間由新到舊，再依清單位置。

### Response

分頁的七個欄位，加上 `stage`、`cycleNo`，與 `member`（`TaskMemberRefData`，nullable）。`items` 的一筆（`TaskMemberAnnotationData`）：

| 欄位              | 型別                                         | nullable | 說明                                                                                                                    |
| :---------------- | :------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------- |
| `assignmentId`    | string（UUID）                               | 否       | 列的鍵                                                                                                                  |
| `sampleId`        | string                                       | 否       | 同上一個端點                                                                                                            |
| `summary`         | string                                       | 是       | 文本摘要；只取用途是輸入或背景的欄位，取不到是 `null`。**最多 1,000 個字元（Unicode 碼位），超過時截斷並在後面加「…」** |
| `submittedAt`     | string（date-time，UTC）                     | 否       | 第一次送出的時間                                                                                                        |
| `reviewState`     | `"pending"` \| `"disputed"` \| `"finalized"` | 否       | 由審核單位的狀態來；全部通過是 `finalized`，有修正或無法裁決是 `disputed`（#1229）                                      |
| `answersWithheld` | boolean                                      | 否       | 這一筆樣本的作答先不顯示，見 §先不顯示的作答                                                                            |
| `answersDeferred` | boolean                                      | 否       | 這一份放不下，見 §放不下的作答；`answersWithheld` 是 `true` 時一律 `false`                                              |
| `answers`         | `TaskOutputAnswerData[]`                     | 是       | `answersWithheld` 或 `answersDeferred` 是 `true` 時是 `null`。不截斷                                                    |

### 欄位遮蔽

| 欄位                             | 專案負責人 | 審核員     | 標記員                | 不是成員的人、沒有任務角色的系統管理員 |
| :------------------------------- | :--------- | :--------- | :-------------------- | :------------------------------------- |
| 自己還沒提交的那一筆的 `answers` | **`null`** | **`null`** | `403`                 | `404`                                  |
| 其餘                             | 看得到     | 看得到     | `403`，指名自己也一樣 | `404`                                  |

測試集答案隔離：`answers` 是標記員自己交的，不是標準答案；沒有標準答案、切分、測試集標記、受保護的欄位名稱與值、來源檔的行序、「無法判定」的理由、備註與作答時間。

### 錯誤

同 `getTaskAnnotationProgress`。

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
| query | `reviewerId`      | string（UUID）                                      | 否   | 成員資格識別碼；#1259 之前沒有人符合                                            |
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
| `reviewerOptions`  | `TaskMemberRefData[]`             | 否       | #1259 之前是空陣列                                                                                            |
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

一份作答的全文，給放不下的那幾份。標記結果與成員標記細項共用。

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

## createTaskAnnotationReassignment

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-annotation-reassignments`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.view` 加第 4 步的專案負責人條件；不看「編輯任務設定」那一格）

把一筆未指派的作業交給另一位標記員。接手的人從空白開始。

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證                                                               |
| :--- | :------------- | :------------- | :--- | :----------------------------------------------------------------- |
| path | `taskId`       | string（UUID） | 是   | 格式不對回 `404`                                                   |
| body | `assignmentId` | string（UUID） | 是   | 格式不對 `422`；這個任務沒有這一筆 `404`                           |
| body | `membershipId` | string（UUID） | 是   | 格式不對 `422`；不是啟用中的標記員，或同一個人已經有這筆樣本 `409` |

沒有重送鍵。先看重送：這一筆已經在那個人名下時，再送一次回 `200` 和同樣的內容，不再寫入；**他已經提交了也一樣**。

```json
{
  "assignmentId": "0f8e1f2c-93a4-4b69-8b0a-0d7b1f0c2d33",
  "membershipId": "9e27d6b4-58f1-4d0a-b1c6-3a7f5e2c8d90"
}
```

### Response

`201`，重送 `200`。`201` 帶 `Location: /api/v1/tasks/{taskId}/task-annotation-progress`，因為一筆指派沒有自己的網址。

| 欄位           | 型別           | nullable | 說明                                   |
| :------------- | :------------- | :------- | :------------------------------------- |
| `assignmentId` | string（UUID） | 否       | —                                      |
| `membershipId` | string（UUID） | 否       | 新的受派者                             |
| `taskStatus`   | `TaskStatus`   | 否       | 任務現在的狀態；重新指派本身不會改變它 |

### 欄位遮蔽

| 欄位 | 專案負責人 | 審核員 | 標記員 | 不是成員的人、沒有任務角色的系統管理員 |
| :--- | :--------- | :----- | :----- | :------------------------------------- |
| 全部 | 看得到     | `403`  | `403`  | `404`                                  |

測試集答案隔離：只有識別碼與狀態；不說前任有沒有草稿。

### 錯誤

| HTTP | `code`                                 | 觸發條件                                                                         | 畫面           |
| :--- | :------------------------------------- | :------------------------------------------------------------------------------- | :------------- |
| 401  | `AUTH_REQUIRED`                        | 未登入或登入失效                                                                 | 既有的登入流程 |
| 403  | `PERMISSION_DENIED`                    | 有角色但不是專案負責人                                                           | 整頁換成無權限 |
| 403  | `CSRF_FAILED`                          | CSRF 驗證沒過                                                                    | 當成沒有回應   |
| 404  | `NOT_FOUND`                            | 任務看不到，或這個任務沒有這一筆作業；不區分                                     | 整頁換成找不到 |
| 409  | `TASK_ANNOTATION_SLOT_CHANGED`         | 這一筆已經在別人名下（不論提交了沒），或已排除                                   | N10            |
| 409  | `TASK_ANNOTATION_ASSIGNEE_UNAVAILABLE` | 那個人不是啟用中的標記員，或已經有這筆樣本                                       | N11            |
| 409  | `TASK_ANNOTATION_RUN_CLOSED`           | 那個階段已經結束，或資料庫回報並行衝突                                           | N12            |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`      | body 超過 2 MiB。入口的 Nginx 對這兩條路徑放寬到 3 MiB，所以回的是平台的錯誤外層 | 正常走不到     |
| 422  | `VALIDATION_FAILED`                    | body 的形狀不對                                                                  | 正常走不到     |
| 500  | `INTERNAL_ERROR`                       | 沒預期的錯誤；**結果不明**                                                       | 重讀再判斷     |

名額上若還有一份已送出的作答，狀態是「已提交」而不是「未指派」，所以是 `409 TASK_ANNOTATION_SLOT_CHANGED`；審核單位不出現在回應。任何拒絕都什麼都沒寫入。先查重送，再依「階段 → 那個人 → 這一筆」的順序檢查，只回第一個不成立的。

## createTaskAnnotationExclusion

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-annotation-exclusions`
- **模組（tag）**：`task`
- **角色**：專案負責人（同上）

排除一筆未指派的作業。不能撤回，也沒有刪除的端點。是試標回合的最後一件事時，回合一起結束。

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證                                                                                                      |
| :--- | :------------- | :------------- | :--- | :-------------------------------------------------------------------------------------------------------- |
| path | `taskId`       | string（UUID） | 是   | 格式不對回 `404`                                                                                          |
| body | `assignmentId` | string（UUID） | 是   | 格式不對 `422`；這個任務沒有這一筆 `404`                                                                  |
| body | `reason`       | string         | 是   | 去掉前後空白後 1 到 500 字（Unicode 碼位）；不含 NUL。不合是 `400`。前端送出前先 `trim()`，重送時才會一樣 |

沒有重送鍵。同一個人以同樣的原因再送一次，回 `200` 和原本的內容；別人排除過，或原因不同，是 `409 TASK_ANNOTATION_SLOT_CHANGED`。

```json
{ "assignmentId": "4d2f6a90-1c7e-4e35-9b8d-6f0a2c5e7b18", "reason": "原文有亂碼，無法標記。" }
```

### Response

`201`，重送 `200`；`Location` 同上。

| 欄位           | 型別                     | nullable | 說明                                                                                                                                                          |
| :------------- | :----------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `assignmentId` | string（UUID）           | 否       | —                                                                                                                                                             |
| `excludedAt`   | string（date-time，UTC） | 否       | 重送時是第一次的時間                                                                                                                                          |
| `taskStatus`   | `TaskStatus`             | 否       | 任務現在的狀態。原本是試標中而這裡是 `waiting_iaa_confirmation`，就是回合跟著結束了，畫面用 N9 的第三句。寫入之後另外讀的，剛好同時有人推進時會是更後面的狀態 |

```json
{
  "assignmentId": "4d2f6a90-1c7e-4e35-9b8d-6f0a2c5e7b18",
  "excludedAt": "2026-12-23T02:10:00.000Z",
  "taskStatus": "dry_run_in_progress"
}
```

### 欄位遮蔽

| 欄位 | 專案負責人 | 審核員 | 標記員 | 不是成員的人、沒有任務角色的系統管理員 |
| :--- | :--------- | :----- | :----- | :------------------------------------- |
| 全部 | 看得到     | `403`  | `403`  | `404`                                  |

回應不帶原因。原因可能引用作答，不進 log、稽核與任何標記員到得了的回應。測試集答案隔離：只有識別碼、時間與狀態。

### 錯誤

同 `createTaskAnnotationReassignment`，但沒有 `TASK_ANNOTATION_ASSIGNEE_UNAVAILABLE`，多一個：

| HTTP | `code`                              | 觸發條件     | 畫面                     |
| :--- | :---------------------------------- | :----------- | :----------------------- |
| 400  | `TASK_ANNOTATION_EXCLUSION_INVALID` | 原因不合規則 | 視窗留著，錯誤寫在欄位下 |

`errors` 恰好一筆，`location` 是 `body`、`field` 是 `reason`：

| `code`               | 意思             | `message`                             |
| :------------------- | :--------------- | :------------------------------------ |
| `blank`              | 沒填或只有空白   | `Must not be blank`                   |
| `too_long`           | 超過 500 字      | `Is longer than allowed`（既有）      |
| `invalid_characters` | 含不能保存的字元 | `Contains control characters`（既有） |

`400` 在鎖任務之前判斷，所以原因不合時不會先說這一筆已經被處理。

## 新錯誤碼的訊息

| `code`                                 | zh-TW                                              | en                                                                       |
| :------------------------------------- | :------------------------------------------------- | :----------------------------------------------------------------------- |
| `TASK_ANNOTATION_SLOT_CHANGED`         | 這筆作業剛被處理過，這次沒有執行。請重新載入。     | This assignment was just handled, so nothing was done. Reload to see it. |
| `TASK_ANNOTATION_ASSIGNEE_UNAVAILABLE` | 這個人現在不能接這筆作業，請改選其他人。           | This person can't take this assignment right now. Choose someone else.   |
| `TASK_ANNOTATION_RUN_CLOSED`           | 狀態剛剛有變動，這次沒有執行。請重新載入後再確認。 | The state just changed, so nothing was done. Reload and check again.     |
| `TASK_ANNOTATION_EXCLUSION_INVALID`    | 排除原因不符合規則，這筆作業沒有變動。             | The reason isn't valid, so the assignment wasn't changed.                |
| `TASK_ANNOTATION_ANSWERS_BUSY`         | 目前讀取的人較多，請稍後再試。                     | Several large answers are being read right now. Try again shortly.       |

```json
{
  "success": false,
  "code": "TASK_ANNOTATION_EXCLUSION_INVALID",
  "message": "排除原因不符合規則，這筆作業沒有變動。",
  "data": null,
  "errors": [
    { "location": "body", "field": "reason", "code": "blank", "message": "Must not be blank" }
  ]
}
```

（`timestamp`、`traceId` 省略。）

## 前端要重讀什麼

| 什麼時候                                      | 重讀                                                                                                                                                                                      |
| :-------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩個寫入的成功、`400`、`409`                  | 一起重讀 `getTask`、`getTaskOverview`、`getTaskAnnotationProgress`、`listTaskUnassignedAnnotations`；`listTaskMemberAnnotations`、`listTaskAnnotationResults`、成員清單、`listTasks` 失效 |
| 沒有回應、`500`、`CSRF_FAILED` 或不認得的回應 | 先重讀 `listTaskUnassignedAnnotations` 與 `getTaskAnnotationProgress`：那一筆還在就是沒有成立；不在了，仍可再送一次同樣的請求，`200` 就是自己那一次成立了                                 |
| 切換介面語言                                  | 六個讀取                                                                                                                                                                                  |
