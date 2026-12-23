# API Contract

對應 issue #1312。新增一個端點、修改兩個的回應，都是**加法**，沒有 BREAKING；`createTaskMemberInvitation`、`deleteTaskMemberInvitation`、`createTaskMembership` 的契約不變。`createTaskMemberInvitation` 寄出之後會在鎖內再檢查一次重複，回的仍是既有的 `409 TASK_MEMBER_DUPLICATE`，不多一列。

共用約定：成功回應包 envelope；語言與 `Content-Language` 照 api-agent-rules A8（成功訊息固定 `Success`、`en`）；回應都帶 `Cache-Control: no-store`；寫入要過 CSRF。畫面依錯誤碼選自己的字，不顯示後端的 `message`。

## 端點總覽

| Method | Path                                                                                         | operationId                      | 模組（tag） | 角色       | 異動                                        |
| :----- | :------------------------------------------------------------------------------------------- | :------------------------------- | :---------- | :--------- | :------------------------------------------ |
| POST   | `/api/v1/tasks/{taskId}/task-member-invitations/{invitationId}/task-member-invitation-mails` | `createTaskMemberInvitationMail` | `task`      | 專案負責人 | 新增：重寄邀請                              |
| GET    | `/api/v1/tasks/{taskId}/task-member-overview`                                                | `getTaskMemberOverview`          | `task`      | 專案負責人 | 修改：成員列的 `status` 多一個值            |
| POST   | `/api/v1/task-invitation-acceptances`                                                        | `createTaskInvitationAcceptance` | `task`      | 任何登入者 | 修改：回應多 `linkInvalid`；連結有 7 天期限 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                              | 異動 | 摘要                           |
| :--------------------------- | :------------------------------ | :--- | :----------------------------- |
| `error-codes.mdx`            | §task 的重寄邀請（規劃中）      | 新增 | 沒有新的碼，寫出重寄沿用的四個 |
| `endpoint-authorization.mdx` | §重寄邀請與失效的連結（規劃中） | 新增 | 一個新增、兩個修改的端點       |

## createTaskMemberInvitationMail

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-member-invitations/{invitationId}/task-member-invitation-mails`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）；沒有任務角色的系統管理員與不是成員的人同樣 `404`
- **命名**：和重發設定密碼信的 `createPasswordSetupMail` 同一種寫法，建立的是「一封信」。

### Request

沒有 body。

| 位置 | 欄位           | 型別           | 必填 | 驗證                                        |
| :--- | :------------- | :------------- | :--- | :------------------------------------------ |
| path | `taskId`       | string（UUID） | 是   | 不是 UUID → `404`                           |
| path | `invitationId` | string（UUID） | 是   | 不是 UUID、不屬於這個任務、已經不在 → `404` |

### Response

`201`，`TaskMemberData`，和寄出邀請相同的形狀。沒有 `Location`：成員列沒有單筆讀取的位址，和 `createTaskMemberInvitation` 相同。

| 欄位               | 型別                     | nullable | 說明                   |
| :----------------- | :----------------------- | :------- | :--------------------- |
| `kind`             | string                   | 否       | 固定 `invitation`      |
| `id`               | string（UUID）           | 否       | 同一筆邀請，識別碼不變 |
| `name`             | string                   | 是       | 固定 `null`            |
| `deletedCode`      | string                   | 是       | 固定 `null`            |
| `email`            | string                   | 是       | 受邀的 Email，不變     |
| `taskRole`         | `reviewer`／`annotator`  | 否       | 不變                   |
| `status`           | string                   | 否       | 固定 `invited`         |
| `reviewLoad`       | object                   | 是       | 固定 `null`            |
| `joinedAt`         | string（date-time，UTC） | 否       | 第一次邀請的時間，不變 |
| `lastActivityAt`   | string（date-time，UTC） | 是       | 固定 `null`            |
| `lastActiveLeader` | boolean                  | 否       | 固定 `false`           |

副作用：寄出一封信到同一個 Email；從那一刻起 7 天有效，先前的連結全部失效。不寫稽核事件。同時送兩次兩邊都 `201`，後記下的那一封有效。

### 欄位遮蔽

無。連結代碼與到期時間不在回應裡；受邀的 Email 有沒有帳號、是不是已屬於這個角色的成員，回應都不說。**測試集答案隔離**：無風險，信與回應都沒有標記內容或答案。

### 錯誤

| HTTP | 觸發條件                                                                                                                                 |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                                          |
| 403  | `PERMISSION_DENIED`：在任務裡但不是專案負責人，或寄信期間失去這個角色；`CSRF_FAILED`                                                     |
| 404  | `NOT_FOUND`：看不到任務（含已封存），或邀請已被接受、移除、改用搜尋加入。畫面顯示狀態已經改變並重讀清單；重讀也是 `404` 時照失去權限處理 |
| 409  | `TASK_MEMBER_INVITATION_UNAVAILABLE`：部署沒有寄信服務                                                                                   |
| 503  | `TASK_MEMBER_INVITATION_NOT_SENT`：信沒有寄出（只試一次）；先前的連結與期限照舊                                                          |

除了「寄出之後才發現邀請已不在、已封存或失去權限」，錯誤都代表沒有新的信寄出。每一種錯誤都不改變邀請。

## getTaskMemberOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-member-overview`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`），不變

### Request

不變：`limit` 預設 20、上限 100，`offset` 預設 0。

### Response

只有 `members.items[].status` 的值改變，其他欄位、排序（專案負責人在前，其餘依 `joinedAt`、`id`）與空頁的行為都不變。

| 值                   | 什麼時候                                                    | `kind`       |
| :------------------- | :---------------------------------------------------------- | :----------- |
| `active`             | 啟用                                                        | `membership` |
| `disabled`           | 停用                                                        | `membership` |
| `invited`            | 還沒接受，最近一次寄出未滿 7 天                             | `invitation` |
| `invitation_expired` | **新增**。還沒接受，已滿 7 天（剛好滿也算）；仍計入 `total` | `invitation` |

狀態以平台讀取那一刻的時間算；畫面不自己算期限。「重寄邀請」能不能按看既有的 `invitationAvailable`。

### 欄位遮蔽

不變。**測試集答案隔離**：無。

### 錯誤

不變：`401`、`403`、`404`、`422`。

## createTaskInvitationAcceptance

- **Method / Path**：`POST /api/v1/task-invitation-acceptances`
- **模組（tag）**：`task`
- **角色**：任何登入者，不讀矩陣

### Request

不變。

| 位置 | 欄位    | 型別   | 必填 | 驗證                             |
| :--- | :------ | :----- | :--- | :------------------------------- |
| body | `token` | string | 是   | 1 到 128 字；未知欄位拒絕（422） |

### Response

`200`，`TaskInvitationAcceptanceData`。

| 欄位          | 型別    | nullable | 說明                                                                     |
| :------------ | :------ | :------- | :----------------------------------------------------------------------- |
| `accepted`    | boolean | 否       | 這一次接受成立；意思和現在相同                                           |
| `linkInvalid` | boolean | 否       | **新增**。連結已失效，而且他不在那個任務的那個角色裡；為真時畫面顯示通知 |

| 情況                                                       | `accepted` | `linkInvalid` | 資料有沒有變                  |
| :--------------------------------------------------------- | :--------- | :------------ | :---------------------------- |
| 連結有效，Email 相同                                       | `true`     | `false`       | 加入任務，邀請結清            |
| 連結有效，Email 相同，但他本來就有那個角色                 | `true`     | `false`       | 只結清邀請，不寫稽核事件      |
| 連結有效，Email 不同                                       | `false`    | `false`       | 沒有，邀請仍有效              |
| 連結失效，但他已經以那個角色在任務裡（含停用）             | `false`    | `false`       | 沒有                          |
| 連結失效：過期、已重寄、已移除、任務封存，或接受後又被移除 | `false`    | `true`        | 沒有；用哪個 Email 登入都一樣 |
| 認不得的代碼                                               | `false`    | `true`        | 沒有                          |

兩個都是 `true` 不會出現。有沒有過期看的是接受的那一刻，不是點連結的那一刻。範例：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": { "accepted": false, "linkInvalid": true },
  "timestamp": "2026-12-24T08:00:00.000Z",
  "traceId": "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d"
}
```

### 欄位遮蔽

| 欄位                                         | 誰看不到 | 遮蔽後的值                       |
| :------------------------------------------- | :------- | :------------------------------- |
| 失效的原因、任務、角色、邀請人、受邀的 Email | 所有人   | 沒有這些欄位，也不寫進 `message` |
| 「已在任務裡」與「連結是別人的」的分別       | 所有人   | 回應相同                         |

**測試集答案隔離**：無風險，回應只有兩個布林。

### 錯誤

不變。這些都**不代表連結失效**，畫面不顯示通知；除了 `422`，代碼不算用掉，留在分頁裡下次再試。畫面最多等 5 秒，超過就當成沒有答案。

| HTTP | 觸發條件                              |
| :--- | :------------------------------------ |
| 401  | `AUTH_REQUIRED`                       |
| 403  | `CSRF_FAILED`                         |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`     |
| 422  | `VALIDATION_FAILED`；不回送送出的代碼 |
| 500  | `INTERNAL_ERROR`；什麼都沒變          |

## 前端受影響處

- 重新匯出 `openapi.json` 並重新產生型別。
- `memberRowAccess` 與狀態標籤要認得 `invitation_expired`；沒有認得時會落到「啟用」那一組按鈕，所以要和後端在同一個 PR。
- 接受邀請的三處呼叫收成一處，見 `system-design.md` §連結怎麼撐過登入。
