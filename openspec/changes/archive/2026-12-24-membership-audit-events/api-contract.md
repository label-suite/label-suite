# API Contract

本次沒有新增、修改或移除任何端點：路徑、方法、operationId、請求、回應欄位、錯誤碼、授權與欄位遮蔽都不變，不是 BREAKING。重新匯出的 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 必須與現在**逐字相同**（沒有差異）；前端型別不需要重新產生。

這份契約只寫既有端點多了什麼**副作用**：成功時在同一個交易多寫一筆稽核事件（`audit_events`，`app/core/` 的共用表）。事件本期沒有讀取端點、沒有畫面，只供資料庫查核，不出現在任何回應裡。

## 端點總覽

| Method | Path                                                             | operationId                      | 模組（tag） | 角色                                        | 異動                                                                        |
| :----- | :--------------------------------------------------------------- | :------------------------------- | :---------- | :------------------------------------------ | :-------------------------------------------------------------------------- |
| DELETE | `/api/v1/tasks/{taskId}`                                         | `deleteTask`                     | `task`      | 專案負責人、系統管理員（草稿任務）          | 契約不變；成功時多寫一筆 `task.archived`                                    |
| POST   | `/api/v1/tasks/{taskId}/task-memberships`                        | `createTaskMembership`           | `task`      | 專案負責人                                  | 契約不變；成功時多寫一筆 `member.added`（操作者是專案負責人）               |
| PUT    | `/api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}` | `updateTaskMembershipStatus`     | `task`      | 專案負責人                                  | 契約不變；狀態真的改變時多寫一筆 `member.deactivated` 或 `member.activated` |
| DELETE | `/api/v1/tasks/{taskId}/task-memberships/{membershipId}`         | `deleteTaskMembership`           | `task`      | 專案負責人                                  | 契約不變；成功時多寫一筆 `member.removed`                                   |
| POST   | `/api/v1/task-invitation-acceptances`                            | `createTaskInvitationAcceptance` | `task`      | 任何已登入的人（只有受邀的 Email 才會成立） | 契約不變；真的新增成員時多寫一筆 `member.added`（操作者是受邀者自己）       |

不受影響、仍然不寫事件的相鄰端點：`createTaskMemberInvitation`（寄出邀請）、`deleteTaskMemberInvitation`（移除未接受的邀請）、`getTaskMembershipImpact`、`getTaskMemberOverview`、`getTaskMemberSearch`，以及建立任務的 `createTask`（帶進來的專案負責人不寫）。

## 常駐文件異動

本次無常駐文件異動。

`error-codes.mdx` 沒有新的錯誤碼，也沒有新端點會回既有錯誤碼：事件寫不進去時走既有的 `500 INTERNAL_ERROR`（未預期錯誤，不是新碼）。`endpoint-authorization.mdx` 沒有新端點，上面五個端點的角色、PRD 權限矩陣的格與遮蔽欄位都不變，事件也不涉及測試集答案。後端內部的常駐文件（`backend-modules.mdx`、`data-table-dictionary.mdx`）已在 system-design 的「常駐文件異動」節列出。

## 共同規則（五個端點都適用）

- **成功回應**：與現在完全相同。`deleteTask` 仍是 `204` 無 body（沿用既有的明文例外，任務資料保留、不真的刪除）；其餘包一層 envelope，欄位不變。回應語言與 `Content-Language` 依 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)，不變。
- **事件寫入時機**：在已鎖住任務、該寫入影響 1 列之後、commit 之前，與異動同一個交易；下面「事件內容」的值就是事件的欄位，不出現在回應。
- **新增的失敗路徑**：事件寫不進去（登錄或欄位檢查被拒、資料庫 INSERT 或 commit 失敗）時整筆 rollback，回既有的 `500 INTERNAL_ERROR`，body 是既有的未預期錯誤格式與固定訊息，不回傳內部識別碼、堆疊或事件內容。這**不是**新的錯誤碼，也不是使用者能修正的拒絕，使用者重試即可。前端對這種失敗的現有處理：封存顯示「刪除未完成，任務仍在列表上，請重試」，成員異動顯示 `taskDetail.json` 的 `failed`（中文「操作失敗，請稍後再試。」、英文 `The action failed. Please try again later.`）；本卡只確認對得上，不改畫面。
- **不寫事件的情況**：被擋下（`400`、`403`、`404`、`409`、`422`）、取消、狀態本來就相同、邀請未成立（`accepted` 為假）都不寫，回應與現在相同。
- **欄位遮蔽**：無（回應沒有新欄位，事件不在回應裡）。事件本身不含姓名與 Email。
- **測試集答案隔離**：無風險。事件沒有作業、題目、答案或測試集辨識欄位，標記員能到達的端點回應不變，也不會讀到 `audit_events`。

### 事件內容

| 事件 action          | 觸發的端點                                          | 操作者（`actor_user_id`、`actor_role`）  | `target_type`／`target_id`          | `task_id`      | `details`              |
| :------------------- | :-------------------------------------------------- | :--------------------------------------- | :---------------------------------- | :------------- | :--------------------- |
| `task.archived`      | `deleteTask`                                        | 呼叫者；系統角色 `user` 或 `super_admin` | `task`／任務識別碼                  | 該任務         | 無                     |
| `member.added`       | `createTaskMembership`                              | 呼叫的專案負責人                         | `task_membership`／新成員資格識別碼 | 該任務         | `user_id`、`task_role` |
| `member.added`       | `createTaskInvitationAcceptance`                    | 受邀者自己（寄出邀請的人不是）           | 同上                                | 邀請所屬的任務 | 同上                   |
| `member.deactivated` | `updateTaskMembershipStatus`（`status = disabled`） | 呼叫的專案負責人                         | `task_membership`／該成員資格識別碼 | 該任務         | 同上                   |
| `member.activated`   | `updateTaskMembershipStatus`（`status = active`）   | 同上                                     | 同上                                | 同上           | 同上                   |
| `member.removed`     | `deleteTaskMembership`                              | 同上                                     | 同上                                | 同上           | 同上                   |

`occurred_at` 與那一次異動讀的 `now` 相同（封存的 `archived_at`）。`details.user_id` 是被異動帳號的識別碼（UUID 字串，不是個資），`details.task_role` 是 `project_leader`、`reviewer`、`annotator` 其中之一。

## deleteTask

- **Method / Path**：`DELETE /api/v1/tasks/{taskId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（有效的任務成員）；系統管理員（不需要任務角色）。授權與 PRD §權限矩陣不變。

### Request

不變（`taskId` 路徑參數；沒有 query 與 body）。

### Response

不變：`204`，沒有 body（既有的 envelope 例外：沒有資料可回）。

### 欄位遮蔽

無。

### 錯誤

| HTTP | 觸發條件                                                                                 |
| :--- | :--------------------------------------------------------------------------------------- |
| 401  | 未登入，或登入狀態已失效（不變）                                                         |
| 403  | 有任務角色但不是專案負責人（`TASK_DELETE_FORBIDDEN`，不變）                              |
| 404  | 任務不存在、已封存，或平台成員沒有任何生效角色（不變）                                   |
| 409  | 不是草稿（`TASK_NOT_DRAFT`，不變）                                                       |
| 500  | 既有的 `INTERNAL_ERROR`；**新增的觸發條件**：事件寫不進去，整筆 rollback，任務仍在列表上 |

## createTaskMembership

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-memberships`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）。不變。

### Request

不變。

### Response

不變：`200` 或既有的成功狀態，envelope 裡是成員那一列。

### 欄位遮蔽

無。

### 錯誤

| HTTP                    | 觸發條件                                                                                     |
| :---------------------- | :------------------------------------------------------------------------------------------- |
| 401、403、404、409、422 | 不變（含帳號不可用、已持有該角色的 `409`、授權失敗）                                         |
| 500                     | 既有的 `INTERNAL_ERROR`；**新增的觸發條件**：事件寫不進去，成員不變、同 Email 的邀請也不結清 |

## updateTaskMembershipStatus

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）。不變。

### Request

不變。

### Response

不變。目標狀態與現況相同時仍回那一列，**不寫事件**。

### 欄位遮蔽

無。

### 錯誤

| HTTP                    | 觸發條件                                                                                |
| :---------------------- | :-------------------------------------------------------------------------------------- |
| 401、403、404、409、422 | 不變（含最後一位專案負責人的 `TASK_LAST_LEADER`）                                       |
| 500                     | 既有的 `INTERNAL_ERROR`；**新增的觸發條件**：事件寫不進去，成員狀態與被退回的作業都回復 |

## deleteTaskMembership

- **Method / Path**：`DELETE /api/v1/tasks/{taskId}/task-memberships/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）。不變。

### Request

不變。

### Response

不變（沿用既有的成功回應，沒有新欄位）。

### 欄位遮蔽

無。

### 錯誤

| HTTP               | 觸發條件                                                                                        |
| :----------------- | :---------------------------------------------------------------------------------------------- |
| 401、403、404、409 | 不變（含已移除的 `404`、最後一位專案負責人的 `409`）                                            |
| 500                | 既有的 `INTERNAL_ERROR`；**新增的觸發條件**：事件寫不進去，成員、審核員名冊與被退回的作業都回復 |

## createTaskInvitationAcceptance

- **Method / Path**：`POST /api/v1/task-invitation-acceptances`
- **模組（tag）**：`task`
- **角色**：任何已登入的人；只有登入者目前的 Email 等於受邀 Email、任務未封存、邀請還在時才成立。不變。

### Request

不變（body 帶邀請代碼）。

### Response

不變：`200`，envelope 的 `accepted` 為真或假，**不洩漏是哪個任務**。受邀者本來就有那個角色時，邀請被消耗、`accepted` 為真，但**沒有新成員、不寫事件**；回應仍與現在相同，所以呼叫端看不出差別。

### 欄位遮蔽

無。

### 錯誤

| HTTP | 觸發條件                                                                        |
| :--- | :------------------------------------------------------------------------------ |
| 401  | 未登入（不變）                                                                  |
| 422  | 請求格式不符（不變）                                                            |
| 500  | 既有的 `INTERNAL_ERROR`；**新增的觸發條件**：事件寫不進去，邀請仍在、沒有新成員 |

邀請失效、Email 不符或任務已封存時照舊回 `200` 與 `accepted` 為假，不寫事件。

## 契約漂移檢查

實作完成後的最後一個 task：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json`，兩個檔必須沒有任何差異；`pnpm --filter frontend api:generate` 後 `frontend/src/api/generated` 也必須沒有差異。有差異就是這份契約被打破，要回頭查。
