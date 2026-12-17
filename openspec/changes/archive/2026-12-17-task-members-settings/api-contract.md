# API Contract

本 change 在任務模組（tag `task`）新增十五個端點、修改一個：設定分頁「標記說明」「抽樣設定」「審核設定」三個區塊的讀寫（五個新端點，加上 `getTaskSettingsDetail` 多四組欄位）、成員管理分頁（八個任務範圍的端點），以及兩個不帶任務的端點（接受邀請、任務角色彙總）。`account` 模組新增的三個函式只給 `task` 的 service 呼叫，**不開放成 API**，所以沒有 `account` tag 的新端點。

**BREAKING：無。** `getTaskSettingsDetail` 只是加欄位，既有欄位的名稱、型別與意義不變；既有端點的路徑與 operationId 都不變。`TASK_NOT_DRAFT` 多了會回它的端點，碼、HTTP 狀態與訊息不變。

前綴 `/api/v1`，成功回應包一層 envelope。明文例外有兩種：`getTaskGuidelineAttachment` 回**檔案串流**（附件本身，不是 JSON），`deleteTaskMembership` 與 `deleteTaskMemberInvitation` 回 **`204` 無 body**（刪除之後沒有要回的資料，前端重讀分頁）。後端的分層、交易與取捨見 `system-design.md`；畫面的資料來源、狀態與錯誤對應見 `ui-design.md`。

**給 ui-ux 的定案（ui-design U1、U2、U3、U9）**：

- **U1**：本份的路徑、operationId 與欄位是定案，取代 ui-design 的暫名。對照：`getMyTaskRoles` → `getTaskRoleSummary`；`searchTaskMemberCandidates` → `getTaskMemberSearch`；`acceptTaskInvitation` → `createTaskInvitationAcceptance`；`listTaskMembers`、`getTaskReviewAssignment` → 併成 `getTaskMemberOverview`；`createTaskMember` → `createTaskMembership`；`updateTaskMemberStatus` → `updateTaskMembershipStatus`；`deleteTaskMember` → `deleteTaskMembership`；`getTaskMemberActionImpact` → `getTaskMembershipImpact`；`createTaskInvitation` → `createTaskMemberInvitation`；`updateTaskReviewSettings` → `updateTaskReviewRoster`（人選另由 `getTaskReviewRoster` 讀）；`canSendInvites` → `invitationAvailable`；`isLastActiveProjectLeader` → `lastActiveLeader`。`getTaskSettingsDetail`、`updateTaskGuideline`、`updateTaskSampling`、`getTaskGuidelineAttachment` 沿用 ui-design 的名字。
- **U2**：**一次讀**。審核指派隨成員清單由 `getTaskMemberOverview` 一起回（`reviewAssignments`），兩者是同一組推導（規格 03-03 §成員管理 第 28 條）。
- **U3**：隨 U2，審核指派沒有自己的讀取中與失敗；重試是頁面級，照 §載入中 第 5 條。ui-design 的「審核指派載入失敗」字面不再需要。
- **U9**：**沒有另一個碼，回 `409 TASK_SETTINGS_CONFLICT`。** 停用或移除審核員會鎖任務並更新 `task.updated_at`（system-design SD-3），所以拿著停用之前讀到的 `revision` 去存審核設定，一定先在 revision 比對就被擋下。畫面在「審核設定」區塊收到這個碼時，可以用 U9 的字面（「勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。」）並重讀 `getTaskSettingsDetail` 與 `getTaskReviewRoster`；要不要用 U9 字面取代通用的衝突字面由 ui-ux 決定。帶著最新 `revision` 卻送了不是啟用中審核員的人（只有繞過畫面才會）是 `400 TASK_SETTINGS_INVALID`，代碼 `not_assignable`。

## 共用契約

- **身分**：只認 httpOnly cookie（`get_current_principal`）；沒有登入、token 失效或帳號停用回 `401 AUTH_REQUIRED`。
- **CSRF**：八個寫入（`updateTaskGuideline`、`updateTaskSampling`、`updateTaskReviewRoster`、`createTaskMembership`、`updateTaskMembershipStatus`、`deleteTaskMembership`、`createTaskMemberInvitation`、`deleteTaskMemberInvitation`）與 `createTaskInvitationAcceptance` 都不在 CSRF 放行清單：帶著 access cookie 時要帶 `X-CSRF-Token`，驗不過在路由之前回 `403 CSRF_FAILED`。`GET` 不經 CSRF。
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功回應的 `message` 固定 `Success`、`Content-Language: en`；錯誤回應的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`（缺少或空白時 `en`），`Content-Language` 標示實際選用的語言；語言協商失敗回 `406 NOT_ACCEPTABLE`。`errors[].message` 固定英文。本份所有端點的 `data` 都是存著的值、key、數字與名字，不隨語言改變，所以都不帶 `Vary: Accept-Language`。檔案串流與 `204` 沒有外層。
- **快取**：每個成功回應都帶 `Cache-Control: private, no-store`（含檔案串流與 `204`）。
- **錯誤外層**：沿用共用的錯誤 envelope（`success: false`、`code`、`message`、`data: null`，`400` 與 `422` 另帶 `errors`）。訊息不含內部識別碼、堆疊、任務名稱、呼叫者的角色、權限鍵或 Email。`errors` 每一項只有 `location`、`field`（路徑）、`code`（規則代碼）與固定英文的 `message`，**不回送使用者送來的值、Email、檔名、成員資格識別碼或呼叫端取的鍵**：`422` 的 `field` 由 `request_paths.declared_loc` 截在最後一個宣告過的欄位或容器，`400` 的路徑只走宣告過的欄位與清單索引。
- **欄位命名**：JSON 一律 camelCase；UUID 與時間以字串回傳，時間是 UTC 的 ISO 8601（`Z` 結尾）。任務角色與狀態是固定的 key：`taskRole` 為 `project_leader`、`reviewer`、`annotator`；成員列的 `status` 為 `active`、`disabled`、`invited`。
- **權限上限**：不超出 PRD §權限矩陣「03 任務詳情」列（專案負責人 `R/E`、審核員 `R`、標記員 `—`）。標記說明與抽樣設定的寫入看 `task.detail.edit`；審核名冊的人選讀取（`getTaskReviewRoster`）與寫入（`updateTaskReviewRoster`）、成員管理看 `task.members.manage`（clarification Q3：讀取名冊人選與寫入一致），兩格的 PRD 上限都只有專案負責人；設定的讀取看 `task.detail.view`。每個請求都重新判定，沒有快取。放行的角色與對到的格見 [`endpoint-authorization.mdx`](../../../docs/diagrams/architecture/endpoint-authorization.mdx)。
- **錯誤的判定順序**（任務範圍的端點）：`406` 與 `403 CSRF_FAILED` 在路由之前；授權依賴：第 1 步（`401`）→ `taskId` 轉 UUID（不是 UUID 回 `404`）→ 第 2 步生效角色（沒有回 `404`）→ 第 3 步的格（不通過回 `403 PERMISSION_DENIED`）→ 有第 4 步條件的寫入（`TASK_DRAFT_ONLY` 不通過回 `409 TASK_NOT_DRAFT`，`TASK_GUIDELINE_WRITABLE` 不通過回 `409 TASK_GUIDELINE_LOCKED`）。**授權全部通過之後**才讀 body 與其他路徑參數：body 超過上限 `413`、不是 JSON 或不合 schema `422`；`membershipId`、`invitationId`、`versionNo`、`group`、`index` 格式不對一律 `404`（與找不到同一個回應）；接著是 service 的業務條件。所以沒有權限的人不會從 `409`、`413`、`422`、`400` 得知任務的狀態、內容規則或成員。
- **body 的讀取**：JSON 寫入以有上限的方式讀，上限 `TASK_SETTINGS_REQUEST_MAX_BYTES` = 2 MiB，超過回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`；經公開入口時，Nginx 對這些 JSON 寫入路徑放寬到 3m（同 #764），所以 2 MiB 以內的 body 到得了後端，超過 2 MiB 由後端回上述 `413` envelope，而不是 Nginx 的 HTML `413`；`updateTaskGuideline` 是 multipart，上限照建立任務：各段內容合計至多 `payload` 2 MiB 加 20 個附件各 20 MB，框架另給 1 MiB，超過回同一個 `413`。請求模型都是 `extra="forbid"`（A2），未宣告的欄位回 `422`；請求模型登錄成 OpenAPI 元件，`requestBody` 以 `$ref` 指向。
- **`revision`**：沿用 #764：不透明字串，前端只原樣帶回。三個設定區塊的寫入都要帶；不同（含格式不對）回 `409 TASK_SETTINGS_CONFLICT`。**成員異動也會讓 `revision` 前進**（鎖任務時更新 `task.updated_at`），所以設定分頁在成員異動之後要重讀。成員管理的端點不收 `revision`。
- **分頁**：`getTaskMemberOverview` 的 `members` 是 `limit`（1–100，預設 20）與 `offset`（≥ 0，預設 0），排序穩定：專案負責人在前，其餘依加入時間、識別碼；`offset` 超出時 `items` 為空、`total` 照實回，前端依 `total` 退回第一頁（S71）。

成功回應範例（`getTaskMemberOverview`，專案負責人）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "members": {
      "items": [
        {
          "kind": "membership",
          "id": "0c7a8e0e-2b1f-4c55-9a1e-7f3d2a9c1b40",
          "name": "陳小明",
          "deletedCode": null,
          "email": "ming@example.com",
          "taskRole": "project_leader",
          "status": "active",
          "reviewLoad": null,
          "joinedAt": "2026-12-16T02:10:04.512330Z",
          "lastActivityAt": null,
          "lastActiveLeader": true
        },
        {
          "kind": "membership",
          "id": "5b9e3f61-8d2a-4a7e-b1c4-2e6f0a9d8c73",
          "name": "林美華",
          "deletedCode": null,
          "email": "mei@example.com",
          "taskRole": "reviewer",
          "status": "active",
          "reviewLoad": { "assigned": 0, "pending": 0, "completed": 0 },
          "joinedAt": "2026-12-17T01:02:03.000000Z",
          "lastActivityAt": null,
          "lastActiveLeader": false
        },
        {
          "kind": "invitation",
          "id": "9f1d2c3b-4a5e-4f60-8b7a-6c5d4e3f2a10",
          "name": null,
          "deletedCode": null,
          "email": "new.annotator@example.com",
          "taskRole": "annotator",
          "status": "invited",
          "reviewLoad": null,
          "joinedAt": "2026-12-17T02:00:00.000000Z",
          "lastActivityAt": null,
          "lastActiveLeader": false
        }
      ],
      "total": 3,
      "limit": 20,
      "offset": 0,
      "hasMore": false
    },
    "reviewAssignments": {
      "unassignedReviews": 0,
      "reviewers": [
        {
          "membershipId": "5b9e3f61-8d2a-4a7e-b1c4-2e6f0a9d8c73",
          "name": "林美華",
          "deletedCode": null,
          "assigned": 0,
          "pending": 0,
          "completed": 0,
          "arbiter": false
        }
      ],
      "disputesPending": 0,
      "exceptionsPending": 0
    },
    "invitationAvailable": true,
    "searchMinLength": 2,
    "searchLimit": 20
  },
  "timestamp": "2026-12-17T03:20:00.004Z",
  "traceId": "4d2a9c1e-6b7f-4e3a-8c25-1f0b9d7e6a33"
}
```

（回應標頭：`Content-Language: en`、`Cache-Control: private, no-store`。人名與 Email 是示範資料。）

錯誤回應範例（`updateTaskReviewRoster`，`Accept-Language: zh-TW`，兩位都勾成仲裁者）：

```json
{
  "success": false,
  "code": "TASK_SETTINGS_INVALID",
  "message": "設定內容沒有通過檢查。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "reviewers",
      "code": "no_plain_reviewer",
      "message": "At least one reviewer must not be an arbiter"
    }
  ],
  "timestamp": "2026-12-17T03:21:00.010Z",
  "traceId": "8a1b2c3d-4e5f-4a6b-9c7d-0e1f2a3b4c5d"
}
```

（回應標頭：`Content-Language: zh-TW`。`errors[].message` 依 A7 固定英文。）

## 端點總覽

| Method | Path                                                                            | operationId                      | 模組（tag） | 角色                              | 異動                                                        |
| :----- | :------------------------------------------------------------------------------ | :------------------------------- | :---------- | :-------------------------------- | :---------------------------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`                                   | `getTaskSettingsDetail`          | `task`      | 專案負責人、審核員                | 修改：加 `guideline`、`sampling`、`review`、`resetSettings` |
| PUT    | `/api/v1/tasks/{taskId}/task-guideline`                                         | `updateTaskGuideline`            | `task`      | 專案負責人（草稿、等待 IAA 確認） | 新增                                                        |
| GET    | `/api/v1/tasks/{taskId}/task-guideline-attachments/{versionNo}/{group}/{index}` | `getTaskGuidelineAttachment`     | `task`      | 專案負責人、審核員                | 新增（檔案串流）                                            |
| PUT    | `/api/v1/tasks/{taskId}/task-sampling`                                          | `updateTaskSampling`             | `task`      | 專案負責人（草稿）                | 新增                                                        |
| GET    | `/api/v1/tasks/{taskId}/task-review-roster`                                     | `getTaskReviewRoster`            | `task`      | 專案負責人                        | 新增                                                        |
| PUT    | `/api/v1/tasks/{taskId}/task-review-roster`                                     | `updateTaskReviewRoster`         | `task`      | 專案負責人（草稿）                | 新增                                                        |
| GET    | `/api/v1/tasks/{taskId}/task-member-overview`                                   | `getTaskMemberOverview`          | `task`      | 專案負責人                        | 新增                                                        |
| GET    | `/api/v1/tasks/{taskId}/task-member-search`                                     | `getTaskMemberSearch`            | `task`      | 專案負責人                        | 新增                                                        |
| POST   | `/api/v1/tasks/{taskId}/task-memberships`                                       | `createTaskMembership`           | `task`      | 專案負責人                        | 新增                                                        |
| PUT    | `/api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}`                | `updateTaskMembershipStatus`     | `task`      | 專案負責人                        | 新增                                                        |
| DELETE | `/api/v1/tasks/{taskId}/task-memberships/{membershipId}`                        | `deleteTaskMembership`           | `task`      | 專案負責人                        | 新增（`204`）                                               |
| GET    | `/api/v1/tasks/{taskId}/task-membership-impacts/{membershipId}`                 | `getTaskMembershipImpact`        | `task`      | 專案負責人                        | 新增                                                        |
| POST   | `/api/v1/tasks/{taskId}/task-member-invitations`                                | `createTaskMemberInvitation`     | `task`      | 專案負責人                        | 新增                                                        |
| DELETE | `/api/v1/tasks/{taskId}/task-member-invitations/{invitationId}`                 | `deleteTaskMemberInvitation`     | `task`      | 專案負責人                        | 新增（`204`）                                               |
| POST   | `/api/v1/task-invitation-acceptances`                                           | `createTaskInvitationAcceptance` | `task`      | 任何登入者                        | 新增                                                        |
| GET    | `/api/v1/task-role-summary`                                                     | `getTaskRoleSummary`             | `task`      | 任何登入者                        | 新增                                                        |

operationId 都是 `generate_operation_id` 依最後一段非參數路徑算出的「動詞加資源」（`GET` 非分頁取 `get` 加單數；`statuses` 依不規則表轉成 `status`），不手寫、不覆寫；已和 `backend/openapi.json` 的既有 operationId 比對過，沒有重複。`getTaskMemberOverview` 的回應不是 `PaginatedResponse`（分頁在 `members` 這一層），所以是 `get` 而不是 `list`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                 | 異動                             | 摘要                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :--------------------------- | :----------------- | :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §模組專屬碼 › task | 新增八列、修改四列               | 新碼 `TASK_GUIDELINE_LOCKED`、`TASK_ISOLATION_OFF_UNCONFIRMED`、`TASK_MEMBER_INVALID`、`TASK_MEMBER_DUPLICATE`、`TASK_MEMBER_ACCOUNT_UNAVAILABLE`、`TASK_LAST_LEADER`、`TASK_MEMBER_INVITATION_UNAVAILABLE`、`TASK_MEMBER_INVITATION_NOT_SENT`（規劃中）；`TASK_NOT_DRAFT`、`TASK_SETTINGS_INVALID`、`TASK_SETTINGS_CONFLICT`、`TASK_SETTINGS_REQUEST_TOO_LARGE` 的端點欄加上新的寫入，`TaskDraftCondition` 改稱 `TaskStatusCondition`；說明段落加一段 |
| `error-codes.mdx`            | §通用碼            | 修改端點欄                       | `NOT_FOUND`、`PERMISSION_DENIED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`VALIDATION_FAILED`、`INTERNAL_ERROR` 多了本份的端點（以一句列出）                                                                                                                                                                                                                                                                                                                   |
| `error-codes.mdx`            | §決策紀錄          | 新增一列                         | 2026-12-17 規劃列                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `endpoint-authorization.mdx` | §端點              | 開頭段修改、新增十五列、修改一列 | 端點數 51 → 66、任務模組 12 → 27；`getTaskSettingsDetail` 的遮蔽欄寫上新欄位；十五個新端點各一列（放行的角色、任務成員身分、PRD 格與第 4 步、遮蔽與答案）；`TaskDraftCondition` 改稱 `TaskStatusCondition`                                                                                                                                                                                                                                             |
| `endpoint-authorization.mdx` | §已知限制          | 修改一列                         | 第 4 步的條件多 `TASK_GUIDELINE_WRITABLE`；任務層鍵的正式端點加上本份的                                                                                                                                                                                                                                                                                                                                                                                |
| `endpoint-authorization.mdx` | §決策紀錄          | 新增一列                         | 2026-12-17 規劃列                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## getTaskSettingsDetail

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-detail`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員（`task.detail.view`）；標記員 `403`；沒有生效角色 `404`
- **異動**：加四組欄位，既有十三個欄位不變（**不是 BREAKING**）

### Request

| 位置   | 欄位              | 型別           | 必填 | 驗證                         |
| :----- | :---------------- | :------------- | :--- | :--------------------------- |
| path   | `taskId`          | string（UUID） | 是   | 不是 UUID 回 `404`           |
| header | `Accept-Language` | string         | 否   | 只影響錯誤的 `message`（A8） |

### Response

既有欄位見 #764 的契約。新增：

| 欄位                                                 | 型別            | nullable | 說明                                                                                           |
| :--------------------------------------------------- | :-------------- | :------- | :--------------------------------------------------------------------------------------------- |
| `guideline.versionNo`                                | integer         | 否       | 目前的指引版本號，至少 1                                                                       |
| `guideline.forceGuideline`                           | boolean         | 否       | 開始標記前強制顯示                                                                             |
| `guideline.annotator.text`                           | string          | 否       | 標記員說明文字；空字串表示沒有                                                                 |
| `guideline.annotator.attachments[]`                  | array           | 否       | 依上傳順序；空陣列表示沒有                                                                     |
| `guideline.annotator.attachments[].index`            | integer         | 否       | 在這一組的序號（0 起），下載與保留時用                                                         |
| `guideline.annotator.attachments[].fileName`         | string          | 否       | 原檔名，只供顯示                                                                               |
| `guideline.annotator.attachments[].mediaType`        | string          | 否       | `application/pdf`、`image/png`、`image/jpeg`、`image/webp`、`text/markdown`                    |
| `guideline.annotator.attachments[].byteSize`         | integer         | 否       | 位元組                                                                                         |
| `guideline.reviewer`                                 | object          | 否       | 形狀同 `guideline.annotator`，審核員那一組                                                     |
| `sampling.samplingValue`                             | integer         | 否       | 每回合抽樣筆數                                                                                 |
| `sampling.minAnnotators`                             | integer         | 否       | 最少標記者數，至少 2                                                                           |
| `sampling.isolationEnabled`                          | boolean         | 否       | 資料隔離                                                                                       |
| `sampling.isolationLastChange`                       | object          | 是       | 最後一次隔離真的變動；從來沒變動過是 `null`                                                    |
| `sampling.isolationLastChange.changedAt`             | string（時間）  | 否       | —                                                                                              |
| `sampling.isolationLastChange.changedBy.name`        | string          | 是       | 操作者目前的姓名；帳號已刪除時 `null`                                                          |
| `sampling.isolationLastChange.changedBy.deletedCode` | string          | 是       | 帳號已刪除時的短碼，否則 `null`                                                                |
| `sampling.isolationLastChange.before`                | boolean         | 否       | 變動前                                                                                         |
| `sampling.isolationLastChange.after`                 | boolean         | 否       | 變動後                                                                                         |
| `review.reviewerCount`                               | integer         | 否       | 有效名冊的審核員人數（只算啟用中）；0 時畫面寫「未勾選審核員」                                 |
| `review.arbiterCount`                                | integer         | 否       | 其中的仲裁者人數；0 時畫面寫「未指定仲裁者」                                                   |
| `resetSettings`                                      | array of string | 否       | 被基本資料的影響確認重設、還沒再存過那一區的設定；目前只會出現 `samplingValue`；空陣列表示沒有 |

### 欄位遮蔽

| 欄位                           | 誰看不到                       | 遮蔽後的值                             |
| :----------------------------- | :----------------------------- | :------------------------------------- |
| 全部                           | 標記員                         | `403`，沒有任何欄位                    |
| 名冊的人選與姓名               | 審核員、專案負責人都不在這裡回 | 只有人數；人選在 `getTaskReviewRoster` |
| 隔離操作者的帳號識別碼與 Email | 所有人                         | 不回；只有姓名或刪除短碼               |

**測試集答案隔離**：標記員拿不到；審核員那一組說明可能寫判準與範例答案，只回給專案負責人與審核員。答案欄位：無。

### 錯誤

| HTTP | 觸發條件                                                                            |
| :--- | :---------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                     |
| 403  | `PERMISSION_DENIED`：只有標記員角色，或那一格被關掉                                 |
| 404  | `NOT_FOUND`：`taskId` 不是 UUID、任務不存在或已封存、沒有生效角色、授權之後才被封存 |

## updateTaskGuideline

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-guideline`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.edit`）；第 4 步 `TASK_GUIDELINE_WRITABLE`：任務是草稿或等待 IAA 確認

### Request

`multipart/form-data`，三種段：一段 `payload`（JSON）、至多 10 段 `annotatorAttachments`、至多 10 段 `reviewerAttachments`。其他段、第二段 `payload`、不安全的檔名回 `422`（不回送段名或檔名）。

| 位置    | 欄位                       | 型別             | 必填 | 驗證                                                                                                                                              |
| :------ | :------------------------- | :--------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| payload | `revision`                 | string           | 是   | 1–64 字；與目前不同 → `409 TASK_SETTINGS_CONFLICT`                                                                                                |
| payload | `annotatorGuidelineText`   | string           | 是   | 至多 10,000 字（超過 `400 too_long`）；空字串表示沒有                                                                                             |
| payload | `reviewerGuidelineText`    | string           | 是   | 同上                                                                                                                                              |
| payload | `keptAnnotatorAttachments` | array of integer | 是   | 要保留的目前版本附件序號，依新的順序；每個在範圍內（否則 `400 unknown_attachment`）、不重複（`400 duplicate`）                                    |
| payload | `keptReviewerAttachments`  | array of integer | 是   | 同上，審核員那一組                                                                                                                                |
| payload | `forceGuideline`           | boolean          | 是   | 與存著的不同而任務不是草稿 → `409 TASK_NOT_DRAFT`                                                                                                 |
| part    | `annotatorAttachments`     | file             | 否   | 接在保留的之後；格式 PDF、PNG、JPEG、WebP、Markdown（內容也要相符，空檔不收），每個至多 20 MB；保留加新增至多 10 個（`400 too_many_attachments`） |
| part    | `reviewerAttachments`      | file             | 否   | 同上                                                                                                                                              |

範例 `payload`：

```json
{
  "revision": "2026-12-17T03:15:42.123456Z",
  "annotatorGuidelineText": "請依意圖選一個標籤；無法判定時選「無法判定」。",
  "reviewerGuidelineText": "",
  "keptAnnotatorAttachments": [0],
  "keptReviewerAttachments": [],
  "forceGuideline": true
}
```

### Response

`TaskSettingsDetailData`（同 `getTaskSettingsDetail`），含新的 `revision` 與 `guideline.versionNo`。四個內容欄位（兩組文字、兩組附件）真的改過才跳一個版本；只改強制顯示不跳；完全沒變不寫入、不更新 `revision`。

### 欄位遮蔽

無（只有專案負責人能呼叫；回應與 `getTaskSettingsDetail` 相同）。**測試集答案隔離**：無（標記員在第 3 步就被擋下）。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                                                                                                                                          |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`：`errors` 的 `field` 是 `annotatorGuidelineText`、`keptAnnotatorAttachments.1`、`annotatorAttachments`（個數）、`annotatorAttachments.0`（格式或大小）之類的路徑，代碼 `too_long`、`unknown_attachment`、`duplicate`、`too_many_attachments`、`unsupported_format`、`too_large`；不帶檔名 |
| 401  | `AUTH_REQUIRED`                                                                                                                                                                                                                                                                                                   |
| 403  | `PERMISSION_DENIED`（審核員、標記員、格被關掉）；`CSRF_FAILED`                                                                                                                                                                                                                                                    |
| 404  | `NOT_FOUND`：同 `getTaskSettingsDetail`                                                                                                                                                                                                                                                                           |
| 409  | `TASK_GUIDELINE_LOCKED`：任務是試標中、正式標記中或已完成（請求進來時，或寫入那一刻）；`TASK_NOT_DRAFT`：等待 IAA 確認時送來的 `forceGuideline` 與存著的不同；`TASK_SETTINGS_CONFLICT`：`revision` 不同，或寫入時被別的儲存搶先                                                                                   |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                                                                                                                                                                                                                                                                                 |
| 422  | `VALIDATION_FAILED`：`payload` 不合 schema、段落不合規則                                                                                                                                                                                                                                                          |

## getTaskGuidelineAttachment

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-guideline-attachments/{versionNo}/{group}/{index}`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員（`task.detail.view`）
- **envelope 例外**：回附件本身（檔案串流），不是 JSON。理由：附件是使用者上傳的二進位檔，包成 JSON 會讓 20 MB 的檔案膨脹三分之一並整份留在記憶體。

### Request

| 位置 | 欄位        | 型別               | 必填 | 驗證                                             |
| :--- | :---------- | :----------------- | :--- | :----------------------------------------------- |
| path | `taskId`    | string（UUID）     | 是   | 不是 UUID 回 `404`                               |
| path | `versionNo` | string（正整數）   | 是   | 這個任務的指引版本號；不是正整數或不存在回 `404` |
| path | `group`     | string             | 是   | `annotator` 或 `reviewer`；其他回 `404`          |
| path | `index`     | string（非負整數） | 是   | 那一組的序號；超出回 `404`                       |

### Response

`200`，body 是檔案位元組。標頭：`Content-Type` 為存著的媒體型別、`Content-Disposition: attachment; filename*=UTF-8''…`（原檔名）、`Content-Length`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。一律下載、不內嵌（ui-design A2 的「點得開來看」由瀏覽器開下載的檔案）。指引版本不可變，同一個網址永遠是同一個檔案。

### 欄位遮蔽

| 欄位     | 誰看不到 | 遮蔽後的值 |
| :------- | :------- | :--------- |
| 兩組附件 | 標記員   | `403`      |

**測試集答案隔離**：審核員那一組附件可能含範例答案；標記員在第 3 步就被擋下，拿不到任何一組。以版本、組別、序號定位，不接受物件鍵，碰不到別的任務的檔案。

### 錯誤

| HTTP | 觸發條件                                                     |
| :--- | :----------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                              |
| 403  | `PERMISSION_DENIED`：只有標記員角色或格被關掉                |
| 404  | `NOT_FOUND`：`taskId` 同前；版本、組別或序號格式不對或不存在 |
| 500  | `INTERNAL_ERROR`：版本記著的檔案不在儲存裡（伺服器故障）     |

## updateTaskSampling

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-sampling`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.edit`）；第 4 步 `TASK_DRAFT_ONLY`

### Request

| 位置 | 欄位                  | 型別    | 必填               | 驗證                                                                                                             |
| :--- | :-------------------- | :------ | :----------------- | :--------------------------------------------------------------------------------------------------------------- |
| body | `revision`            | string  | 是                 | 1–64 字                                                                                                          |
| body | `samplingValue`       | integer | 是                 | 嚴格整數（`"5"`、`5.0` 是 `422`），32 位元範圍；至少 1 而且小於建立時宣告的資料集總筆數，否則 `400 out_of_range` |
| body | `minAnnotators`       | integer | 是                 | 嚴格整數，32 位元範圍；至少 2，否則 `400 below_minimum`                                                          |
| body | `isolationEnabled`    | boolean | 是                 | —                                                                                                                |
| body | `confirmIsolationOff` | boolean | 否（預設 `false`） | 從開改成關時必須是 `true`，否則 `409 TASK_ISOLATION_OFF_UNCONFIRMED`                                             |

```json
{
  "revision": "2026-12-17T03:15:42.123456Z",
  "samplingValue": 20,
  "minAnnotators": 3,
  "isolationEnabled": false,
  "confirmIsolationOff": true
}
```

### Response

`TaskSettingsDetailData`，含新的 `revision`。全有或全無：任何一項不合法就什麼都不寫（S91 的抽樣例子）。隔離真的變動時，同一個交易寫一筆異動紀錄，`sampling.isolationLastChange` 就是它；值沒變不寫。儲存一律清掉 `resetSettings` 裡的 `samplingValue`。

### 欄位遮蔽

無。**測試集答案隔離**：無（異動紀錄只有布林前後值與固定原因碼）。

### 錯誤

| HTTP | 觸發條件                                                                                                                        |
| :--- | :------------------------------------------------------------------------------------------------------------------------------ |
| 400  | `TASK_SETTINGS_INVALID`：`samplingValue` `out_of_range`、`minAnnotators` `below_minimum`；兩個都錯時兩項都列                    |
| 401  | `AUTH_REQUIRED`                                                                                                                 |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED`                                                                                              |
| 404  | `NOT_FOUND`                                                                                                                     |
| 409  | `TASK_NOT_DRAFT`：任務不是草稿（含等待 IAA 確認）；`TASK_SETTINGS_CONFLICT`；`TASK_ISOLATION_OFF_UNCONFIRMED`：關隔離而沒帶確認 |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                                                                                               |
| 422  | `VALIDATION_FAILED`                                                                                                             |

## getTaskReviewRoster

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-review-roster`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`，讀取名冊人選與寫入一致，Q3；沒有狀態條件：離開草稿後照樣讀得到，只是存不了）

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證 |
| :--- | :------- | :------------- | :--- | :--- |
| path | `taskId` | string（UUID） | 是   | —    |

### Response

| 欄位                               | 型別           | nullable | 說明                                                                                         |
| :--------------------------------- | :------------- | :------- | :------------------------------------------------------------------------------------------- |
| `eligibleReviewers[]`              | array          | 否       | 任務裡每一位**啟用中**的審核員；名冊上的依名冊順序在前，其餘依加入時間、識別碼；沒有時空陣列 |
| `eligibleReviewers[].membershipId` | string（UUID） | 否       | 審核員那一列成員資格                                                                         |
| `eligibleReviewers[].name`         | string         | 是       | 目前的姓名；帳號已刪除時 `null`                                                              |
| `eligibleReviewers[].deletedCode`  | string         | 是       | 帳號已刪除時的短碼                                                                           |
| `eligibleReviewers[].selected`     | boolean        | 否       | 在審核員名冊上                                                                               |
| `eligibleReviewers[].arbiter`      | boolean        | 否       | 在仲裁者名冊上；`selected` 為假時一定為假                                                    |
| `revision`                         | string         | 否       | 與 `getTaskSettingsDetail` 同一個值                                                          |

### 欄位遮蔽

| 欄位       | 誰看不到       | 遮蔽後的值 |
| :--------- | :------------- | :--------- |
| 人選與姓名 | 審核員、標記員 | `403`      |
| Email      | 所有人         | 不回       |

**測試集答案隔離**：無（只有成員資格與姓名）。

### 錯誤

| HTTP | 觸發條件                                                              |
| :--- | :-------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                       |
| 403  | `PERMISSION_DENIED`：審核員、標記員、`task.members.manage` 的格被關掉 |
| 404  | `NOT_FOUND`                                                           |

## updateTaskReviewRoster

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-review-roster`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`，clarification Q3）；第 4 步 `TASK_DRAFT_ONLY`；設定分頁的「編輯」入口依 `viewer.canManageMembers`

### Request

| 位置 | 欄位                       | 型別           | 必填 | 驗證                                                                                                                       |
| :--- | :------------------------- | :------------- | :--- | :------------------------------------------------------------------------------------------------------------------------- |
| body | `revision`                 | string         | 是   | 1–64 字                                                                                                                    |
| body | `reviewers`                | array          | 是   | 依顯示順序，至多 500 項（超過 `422`）；空陣列 `400 required`；全部都是仲裁者 `400 no_plain_reviewer`                       |
| body | `reviewers[].membershipId` | string（UUID） | 是   | 這個任務啟用中的審核員，否則 `400 not_assignable`（路徑 `reviewers.{i}.membershipId`，不回送識別碼）；重複 `400 duplicate` |
| body | `reviewers[].arbiter`      | boolean        | 是   | 是否也是仲裁者                                                                                                             |

```json
{
  "revision": "2026-12-17T03:15:42.123456Z",
  "reviewers": [
    { "membershipId": "5b9e3f61-8d2a-4a7e-b1c4-2e6f0a9d8c73", "arbiter": false },
    { "membershipId": "1e2d3c4b-5a69-4788-97a6-b5c4d3e2f101", "arbiter": true }
  ]
}
```

### Response

`TaskSettingsDetailData`（`review.reviewerCount`、`review.arbiterCount` 是存後的人數），含新的 `revision`。停用中的審核員那一列名冊不動（重新啟用時恢復，規格 §審核設定 第 16 條）。

### 欄位遮蔽

無。**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件                                                                                                                |
| :--- | :---------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`：`required`、`no_plain_reviewer`（S138、S139）、`not_assignable`、`duplicate`；全部問題一次列出 |
| 401  | `AUTH_REQUIRED`                                                                                                         |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED`                                                                                      |
| 404  | `NOT_FOUND`                                                                                                             |
| 409  | `TASK_NOT_DRAFT`；`TASK_SETTINGS_CONFLICT`（含讀取之後有審核員被停用或移除，見 U9）                                     |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                                                                                       |
| 422  | `VALIDATION_FAILED`                                                                                                     |

## getTaskMemberOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-member-overview`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

| 位置  | 欄位     | 型別           | 必填 | 驗證                         |
| :---- | :------- | :------------- | :--- | :--------------------------- |
| path  | `taskId` | string（UUID） | 是   | —                            |
| query | `limit`  | integer        | 否   | 1–100，預設 20；範圍外 `422` |
| query | `offset` | integer        | 否   | ≥ 0，預設 0；範圍外 `422`    |

### Response

| 欄位                                          | 型別                               | nullable | 說明                                                                                                                                       |
| :-------------------------------------------- | :--------------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `members.items[]`                             | array                              | 否       | 這一頁的成員列（成員資格不含已移除，加上還沒接受的邀請）                                                                                   |
| `members.items[].kind`                        | string                             | 否       | `membership` 或 `invitation`；決定刪除走哪個端點                                                                                           |
| `members.items[].id`                          | string（UUID）                     | 否       | 成員資格或邀請的識別碼                                                                                                                     |
| `members.items[].name`                        | string                             | 是       | 目前的姓名；邀請列與已刪除的帳號為 `null`（邀請列畫面顯示 `email`）                                                                        |
| `members.items[].deletedCode`                 | string                             | 是       | 帳號已刪除時的短碼                                                                                                                         |
| `members.items[].email`                       | string                             | 是       | 帳號的 Email 或受邀的 Email；帳號已刪除時 `null`                                                                                           |
| `members.items[].taskRole`                    | string                             | 否       | `project_leader`、`reviewer`、`annotator`                                                                                                  |
| `members.items[].status`                      | string                             | 否       | `active`、`disabled`、`invited`                                                                                                            |
| `members.items[].reviewLoad`                  | object                             | 是       | 只有審核員；`assigned`（恆等於 `pending + completed`）、`pending`、`completed`；標記員、專案負責人與邀請列為 `null`（畫面 `—`）            |
| `members.items[].joinedAt`                    | string（時間）                     | 否       | 成員資格是加入（含接受邀請）的時間，邀請列是邀請時間                                                                                       |
| `members.items[].lastActivityAt`              | string（時間）                     | 是       | 標記活動寫入之前一律 `null`                                                                                                                |
| `members.items[].lastActiveLeader`            | boolean                            | 否       | 這一列是最後一位啟用中的專案負責人；為真時停用與移除會被拒絕                                                                               |
| `members.total`、`limit`、`offset`、`hasMore` | integer、integer、integer、boolean | 否       | 共用分頁形狀                                                                                                                               |
| `reviewAssignments.unassignedReviews`         | integer                            | 否       | 未指派的審核筆數                                                                                                                           |
| `reviewAssignments.reviewers[]`               | array                              | 否       | 每一位啟用中的審核員（不分頁）；`membershipId`、`name`、`deletedCode`、`assigned`、`pending`、`completed`、`arbiter`（在有效仲裁者名冊上） |
| `reviewAssignments.disputesPending`           | integer                            | 否       | 爭議池待仲裁數                                                                                                                             |
| `reviewAssignments.exceptionsPending`         | integer                            | 否       | 最終例外池待處置數                                                                                                                         |
| `invitationAvailable`                         | boolean                            | 否       | 部署有沒有寄信服務；為假時畫面停用電子郵件邀請（S348）                                                                                     |
| `searchMinLength`                             | integer                            | 否       | 搜尋的最短關鍵字（2）                                                                                                                      |
| `searchLimit`                                 | integer                            | 否       | 搜尋一次最多回幾筆（20）                                                                                                                   |

標記作業與審核的資料表落地之前，`reviewLoad`、`reviewAssignments` 的數字都是 0（交接給 #772、#780、#781）。

### 欄位遮蔽

| 欄位                     | 誰看不到       | 遮蔽後的值                 |
| :----------------------- | :------------- | :------------------------- |
| 全部（含 Email）         | 審核員、標記員 | `403`                      |
| 已刪除帳號的姓名與 Email | 所有人         | `null`，只回 `deletedCode` |

**測試集答案隔離**：無（成員、數字與 Email，沒有標記內容）。

### 錯誤

| HTTP | 觸發條件                                                                                        |
| :--- | :---------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                 |
| 403  | `PERMISSION_DENIED`：審核員、標記員、`task.members.manage` 的格被關掉（S77、S159 的後端那一半） |
| 404  | `NOT_FOUND`                                                                                     |
| 422  | `VALIDATION_FAILED`：`limit`、`offset` 不合                                                     |

## getTaskMemberSearch

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-member-search`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

| 位置  | 欄位       | 型別           | 必填 | 驗證                                                                     |
| :---- | :--------- | :------------- | :--- | :----------------------------------------------------------------------- |
| path  | `taskId`   | string（UUID） | 是   | —                                                                        |
| query | `keyword`  | string         | 是   | 至多 100 字（超過 `422`）；去空白後少於 2 個字時不搜尋，回空結果（S346） |
| query | `taskRole` | string         | 是   | `reviewer` 或 `annotator`；其他 `422`                                    |

### Response

| 欄位                      | 型別           | nullable | 說明                                                                                                                                                                                                                          |
| :------------------------ | :------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items[]`                 | array          | 否       | 至多 `searchLimit`（20）筆，超過時不提示、回應沒有 `truncated`（Q7）；比對姓名或 Email 的部分字串（不分大小寫）；只有啟用中、未刪除的帳號；排除已在這個任務持有 `taskRole` 那個角色（未移除）的人（S164）；依姓名、識別碼排序 |
| `items[].userId`          | string（UUID） | 否       | 帳號識別碼，加入時帶回                                                                                                                                                                                                        |
| `items[].name`            | string         | 否       | 姓名                                                                                                                                                                                                                          |
| `items[].email`           | string         | 否       | Email（本平台的登入帳號就是 Email）                                                                                                                                                                                           |
| `items[].activeTaskCount` | integer        | 否       | 目前已在任務數量：成員資格啟用中、任務未封存而且不是已完成的不同任務數                                                                                                                                                        |

### 欄位遮蔽

| 欄位 | 誰看不到       | 遮蔽後的值 |
| :--- | :------------- | :--------- |
| 全部 | 審核員、標記員 | `403`      |

沒有可瀏覽的全平台名單：必須有關鍵字、有上限。**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件                                                                         |
| :--- | :------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                  |
| 403  | `PERMISSION_DENIED`                                                              |
| 404  | `NOT_FOUND`                                                                      |
| 422  | `VALIDATION_FAILED`：缺 `keyword` 或 `taskRole`、`keyword` 太長、`taskRole` 不合 |

## createTaskMembership

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-memberships`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）；未封存的任務在任何狀態都可以（待決 9，Q6）

### Request

| 位置 | 欄位       | 型別           | 必填 | 驗證                                                                                     |
| :--- | :--------- | :------------- | :--- | :--------------------------------------------------------------------------------------- |
| body | `userId`   | string（UUID） | 是   | —                                                                                        |
| body | `taskRole` | string         | 是   | `reviewer` 或 `annotator`；`project_leader` 與其他值 `422`（本期不能加第二位專案負責人） |

```json
{ "userId": "7c6b5a49-3827-4615-a4b3-c2d1e0f9a8b7", "taskRole": "annotator" }
```

### Response

`201`，`TaskMemberData`（同 `members.items[]` 的一列），`status` 為 `active`。同一個 Email、同一個角色還沒接受的邀請在同一個交易結清。

### 欄位遮蔽

無（只有專案負責人）。**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件                                                                                                                   |
| :--- | :------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                                                                                            |
| 403  | `PERMISSION_DENIED`（S77）；`CSRF_FAILED`                                                                                  |
| 404  | `NOT_FOUND`                                                                                                                |
| 409  | `TASK_MEMBER_ACCOUNT_UNAVAILABLE`：帳號不存在、已刪除或停用；`TASK_MEMBER_DUPLICATE`：他已在這個任務持有這個角色（未移除） |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                                                                                          |
| 422  | `VALIDATION_FAILED`                                                                                                        |

## updateTaskMembershipStatus

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證                                              |
| :--- | :------------- | :------------- | :--- | :------------------------------------------------ |
| path | `membershipId` | string（UUID） | 是   | 不是 UUID、不在這個任務或已移除 → `404`           |
| body | `status`       | string         | 是   | `active`（啟用）或 `disabled`（停用）；其他 `422` |

### Response

`200`，`TaskMemberData`（那一列）。目標狀態與現況相同時不寫入、照樣回那一列。停用時同一個交易呼叫交接點（未送出作業退回、待審退回由 #772、#780 接上）；停用的審核員移出有效名冊；啟用不取回任何作業，審核員恢復停用前的名冊勾選。只作用在這一列，他的其他角色不變。

### 欄位遮蔽

無。**測試集答案隔離**：無（交接點作廢草稿的保證屬 #772）。

### 錯誤

| HTTP | 觸發條件                                                   |
| :--- | :--------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                            |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED`                         |
| 404  | `NOT_FOUND`                                                |
| 409  | `TASK_LAST_LEADER`：停用最後一位啟用中的專案負責人（S343） |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                          |
| 422  | `VALIDATION_FAILED`                                        |

## deleteTaskMembership

- **Method / Path**：`DELETE /api/v1/tasks/{taskId}/task-memberships/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）
- **envelope 例外**：`204` 無 body；移除之後那一列不再出現，沒有資料可回，前端重讀 `getTaskMemberOverview`。

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證 |
| :--- | :------------- | :------------- | :--- | :--- |
| path | `membershipId` | string（UUID） | 是   | 同上 |

### Response

`204`。那一列標成已移除（不刪列）；審核員同時刪掉名冊列（重新加入是新的一列，不恢復）；同一個交易呼叫交接點。

### 欄位遮蔽

無。**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件                           |
| :--- | :--------------------------------- |
| 401  | `AUTH_REQUIRED`                    |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED` |
| 404  | `NOT_FOUND`：含已經移除過          |
| 409  | `TASK_LAST_LEADER`                 |

## getTaskMembershipImpact

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-membership-impacts/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證 |
| :--- | :------------- | :------------- | :--- | :--- |
| path | `membershipId` | string（UUID） | 是   | 同上 |

### Response

| 欄位                 | 型別    | nullable | 說明                                                                                         |
| :------------------- | :------ | :------- | :------------------------------------------------------------------------------------------- |
| `openAnnotations`    | integer | 否       | 他還沒送出的標記作業數（確認視窗的「{n} 筆還沒送出的作業」）；目前一律 0                     |
| `pendingReviews`     | integer | 否       | 他的待審筆數；目前一律 0                                                                     |
| `annotatorShortfall` | boolean | 否       | 這一列是啟用中的標記員，而且停用或移除之後啟用中的標記員少於最少標記者數（S182）             |
| `reviewerShortfall`  | boolean | 否       | 這一列在有效名冊上、不是仲裁者，而且停用或移除之後沒有未被指定為仲裁者的啟用中審核員（S344） |

停用與移除共用這一個回應；確認之前什麼都不寫（S178）。

### 欄位遮蔽

無。**測試集答案隔離**：無（只有數字與布林）。

### 錯誤

| HTTP | 觸發條件            |
| :--- | :------------------ |
| 401  | `AUTH_REQUIRED`     |
| 403  | `PERMISSION_DENIED` |
| 404  | `NOT_FOUND`         |

## createTaskMemberInvitation

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-member-invitations`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

| 位置 | 欄位       | 型別   | 必填 | 驗證                                                                                                                                             |
| :--- | :--------- | :----- | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `email`    | string | 是   | 1–320 字（schema）；正規化後要符合 Email 形狀、至多 254 字，否則 `400 TASK_MEMBER_INVALID`（`field` 為 `email`、代碼 `invalid_email`，不回送值） |
| body | `taskRole` | string | 是   | `reviewer` 或 `annotator`                                                                                                                        |

### Response

`201`，`TaskMemberData`：`kind` 為 `invitation`、`status` 為 `invited`、`name` 為 `null`、`email` 是正規化之後的受邀 Email。寄出之後才記下邀請；寄送失敗什麼都不寫。

### 欄位遮蔽

無。**測試集答案隔離**：邀請信只帶任務名稱、任務角色與連結，信件參數與寄信紀錄不含任何標記內容或答案；連結代碼不出現在任何回應。

### 錯誤

| HTTP | 觸發條件                                                                                                                                                                                     |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_MEMBER_INVALID`：Email 格式不對或太長（S166）                                                                                                                                          |
| 401  | `AUTH_REQUIRED`                                                                                                                                                                              |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED`                                                                                                                                                           |
| 404  | `NOT_FOUND`                                                                                                                                                                                  |
| 409  | `TASK_MEMBER_INVITATION_UNAVAILABLE`：部署沒有寄信服務（S348）；`TASK_MEMBER_DUPLICATE`：同一個 Email、同一個角色已有還沒接受的邀請，或那個 Email 的帳號已持有這個角色（S167；別的角色不算） |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                                                                                                                                                            |
| 422  | `VALIDATION_FAILED`                                                                                                                                                                          |
| 503  | `TASK_MEMBER_INVITATION_NOT_SENT`：寄信服務拒絕、逾時或連不上（只試一次）                                                                                                                    |

## deleteTaskMemberInvitation

- **Method / Path**：`DELETE /api/v1/tasks/{taskId}/task-member-invitations/{invitationId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）
- **envelope 例外**：`204` 無 body，理由同 `deleteTaskMembership`。

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證                             |
| :--- | :------------- | :------------- | :--- | :------------------------------- |
| path | `invitationId` | string（UUID） | 是   | 不是 UUID 或不在這個任務 → `404` |

### Response

`204`。邀請刪除，信裡的連結從此接受不了。

### 欄位遮蔽

無。**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件                           |
| :--- | :--------------------------------- |
| 401  | `AUTH_REQUIRED`                    |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED` |
| 404  | `NOT_FOUND`：含已被接受或已移除    |

## createTaskInvitationAcceptance

- **Method / Path**：`POST /api/v1/task-invitation-acceptances`
- **模組（tag）**：`task`
- **角色**：任何登入者（只認身分，不檢查權限格；接受之前他還不是成員）

### Request

| 位置 | 欄位    | 型別   | 必填 | 驗證                                           |
| :--- | :------ | :----- | :--- | :--------------------------------------------- |
| body | `token` | string | 是   | 1–128 字；來自信裡連結的 `taskInvitation` 參數 |

### Response

| 欄位       | 型別    | nullable | 說明                                                                                                                        |
| :--------- | :------ | :------- | :-------------------------------------------------------------------------------------------------------------------------- |
| `accepted` | boolean | 否       | 登入者目前的 Email 等於受邀的 Email、邀請還在、任務未封存時為真（成員資格變啟用，S170、S171）；否則為假，什麼都不變（S347） |

`accepted` 為假時也是 `200`：前端不論結果都照規格 01-01 §登入頁 第 8、9 條進儀表板，並重讀 `getTaskRoleSummary`。

### 欄位遮蔽

| 欄位                   | 誰看不到 | 遮蔽後的值                               |
| :--------------------- | :------- | :--------------------------------------- |
| 任務識別碼、名稱、角色 | 所有人   | 不回；拿到別人連結的人得不到任何任務資訊 |

**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件                          |
| :--- | :-------------------------------- |
| 401  | `AUTH_REQUIRED`                   |
| 403  | `CSRF_FAILED`                     |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` |
| 422  | `VALIDATION_FAILED`               |

## getTaskRoleSummary

- **Method / Path**：`GET /api/v1/task-role-summary`
- **模組（tag）**：`task`
- **角色**：任何登入者（只回自己的；與 `getCurrentSession` 相同，不檢查權限格）

### Request

無參數。

### Response

| 欄位        | 型別            | nullable | 說明                                                                                                                                                            |
| :---------- | :-------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heldRoles` | array of string | 否       | 登入者在任何任務**生效中**的任務角色，不重複，依 `project_leader`、`reviewer`、`annotator` 的順序；邀請中、已停用、已移除、已封存任務的角色都不算；沒有時空陣列 |

不帶任務識別碼。「目前任務」的角色由前端在任務詳情頁取 `getTask` 的 `viewer.roles`（待決 16，clarification Q10）。

### 欄位遮蔽

無（只有自己的角色名稱）。**測試集答案隔離**：無。

### 錯誤

| HTTP | 觸發條件        |
| :--- | :-------------- |
| 401  | `AUTH_REQUIRED` |

## 錯誤碼與訊息（A8）

新的碼都在 `task` 組，訊息鍵放 `app/i18n/{zh-TW,en}/messages.json`；前端依 `code` 分流，不比對 `message`。

| `code`                               | HTTP | 訊息鍵                               | zh-TW                                            | en                                                                                       |
| :----------------------------------- | :--- | :----------------------------------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------- |
| `TASK_GUIDELINE_LOCKED`              | 409  | `task.guideline_locked`              | 這個任務的標記說明已不能編輯。                   | This task's guideline can no longer be edited.                                           |
| `TASK_ISOLATION_OFF_UNCONFIRMED`     | 409  | `task.isolation_off_unconfirmed`     | 關掉資料隔離要先確認，這次的變更沒有儲存。       | Turning off data isolation needs your confirmation first, so your changes weren't saved. |
| `TASK_MEMBER_INVALID`                | 400  | `task.member_invalid`                | 成員資料沒有通過檢查。                           | The member details didn't pass the checks.                                               |
| `TASK_MEMBER_DUPLICATE`              | 409  | `task.member_duplicate`              | 這個人已經是這個任務的這個角色，或已經被邀請過。 | This person already has this role in the task or has already been invited to it.         |
| `TASK_MEMBER_ACCOUNT_UNAVAILABLE`    | 409  | `task.member_account_unavailable`    | 這個帳號目前無法加入任務。                       | This account can't be added to the task right now.                                       |
| `TASK_LAST_LEADER`                   | 409  | `task.last_leader`                   | 最後一位專案負責人不能停用或移除。               | The last project leader can't be disabled or removed.                                    |
| `TASK_MEMBER_INVITATION_UNAVAILABLE` | 409  | `task.member_invitation_unavailable` | 這個平台沒有設定寄信服務，無法寄送邀請。         | This platform has no mail service set up, so invitations can't be sent.                  |
| `TASK_MEMBER_INVITATION_NOT_SENT`    | 503  | `task.member_invitation_not_sent`    | 邀請沒有寄出，請稍後再試。                       | The invitation wasn't sent. Try again later.                                             |

沿用的碼與訊息不變：`TASK_NOT_DRAFT`、`TASK_SETTINGS_INVALID`、`TASK_SETTINGS_CONFLICT`、`TASK_SETTINGS_REQUEST_TOO_LARGE`、`NOT_FOUND`、`PERMISSION_DENIED`、`AUTH_REQUIRED`、`CSRF_FAILED`、`VALIDATION_FAILED`、`INTERNAL_ERROR`。

新的規則代碼（`errors[].code`，固定英文訊息在 `service/problems.py`）：

| 代碼                 | 訊息                                          | 用在                                                          |
| :------------------- | :-------------------------------------------- | :------------------------------------------------------------ |
| `unknown_attachment` | Is not an attachment of the current guideline | `keptAnnotatorAttachments.{i}`、`keptReviewerAttachments.{i}` |
| `below_minimum`      | Must be at least 2                            | `minAnnotators`                                               |
| `required`           | At least one reviewer is required             | `reviewers`                                                   |
| `not_assignable`     | Is not an active reviewer of this task        | `reviewers.{i}.membershipId`                                  |
| `no_plain_reviewer`  | At least one reviewer must not be an arbiter  | `reviewers`                                                   |
| `invalid_email`      | Is not a valid email address                  | `email`（`TASK_MEMBER_INVALID`）                              |

沿用：`too_long`、`duplicate`、`out_of_range`、`too_many_attachments`、`unsupported_format`、`too_large`。

## Scenario 對照

規格 03-03 的 Scenario 以名稱列出；帳依 clarification.md 的裁定（2026-12-17）。

| Scenario                                                                                                                 | 端點                                                                      | 帳                                                            |
| :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ | :------------------------------------------------------------ |
| S116 標記說明分兩個角色、S121 抽樣設定的檢視欄位（門檻以外）、S122、S124、S133、S135、S136、S150、03-02-S188、03-02-S200 | `getTaskSettingsDetail`                                                   | 本單                                                          |
| S85 審核員的設定分頁沒有編輯入口（後一半）                                                                               | `getTaskSettingsDetail`；寫入 `403`                                       | 本單                                                          |
| S117 兩個角色的說明各自維護、S118 改了指引內容就跳版本、S119 只改強制顯示不跳版本                                        | `updateTaskGuideline`、`getTaskGuidelineAttachment`                       | 本單                                                          |
| S156 等待 IAA 確認時只有標記說明能編輯（後一半）、S157 等待階段改不了強制顯示、S242                                      | `updateTaskGuideline`（`TASK_NOT_DRAFT`）；其餘區塊 `TASK_NOT_DRAFT`      | 本單（S242 是畫面文字）                                       |
| S120 回合釘住當時的指引版本、S123 已建立的回合顯示實際筆數                                                               | 回合不存在                                                                | 裁定：moved → #768（Q10）                                     |
| S121（門檻欄位那一半）                                                                                                   | —                                                                         | 裁定：partial → #1115                                         |
| S125、S126、S127、S128、S148、S151                                                                                       | —                                                                         | 裁定：moved → #1115                                           |
| S129 抽樣筆數的範圍會擋、S130 最少標記者數的下限會擋、S91 一次儲存是全有或全無（抽樣例子）                               | `updateTaskSampling`（`400`）                                             | 本單                                                          |
| S131、S132、S158                                                                                                         | 無（畫面）                                                                | 本單                                                          |
| S134 關掉資料隔離要先警示                                                                                                | `updateTaskSampling`（`TASK_ISOLATION_OFF_UNCONFIRMED`、異動紀錄）        | 本單                                                          |
| S137–S141                                                                                                                | `updateTaskReviewRoster`                                                  | 本單                                                          |
| S142–S145                                                                                                                | `getTaskReviewRoster`；其餘畫面                                           | 本單                                                          |
| S77 審核員改不到成員資料、S159                                                                                           | 成員管理端點 `403`                                                        | 本單                                                          |
| S55、S71                                                                                                                 | `getTaskMemberOverview` 的分頁                                            | 本單（#763 移交的後一半）                                     |
| S160、S161、S162、S163、S164、S346                                                                                       | `getTaskMemberSearch`                                                     | 本單                                                          |
| S165、03-02-S199                                                                                                         | `createTaskMembership`、`getTaskMemberOverview`                           | 本單                                                          |
| S166、S167、S168、S348                                                                                                   | `createTaskMemberInvitation`、`getTaskMemberOverview.invitationAvailable` | 本單                                                          |
| S169                                                                                                                     | 無（連結落在登入頁）                                                      | 本單                                                          |
| S170、S171、S347                                                                                                         | `createTaskInvitationAcceptance`                                          | 本單                                                          |
| S172、S173、S175、S176、S177、S324                                                                                       | `getTaskMemberOverview`                                                   | 本單                                                          |
| S178、S182                                                                                                               | `getTaskMembershipImpact`                                                 | 本單                                                          |
| S183、S325                                                                                                               | `updateTaskMembershipStatus`、`deleteTaskMembership`                      | 本單                                                          |
| S343                                                                                                                     | `TASK_LAST_LEADER`、`lastActiveLeader`                                    | 本單                                                          |
| S185 仲裁者有標籤                                                                                                        | `reviewAssignments.reviewers[].arbiter`                                   | 本單                                                          |
| S174                                                                                                                     | `reviewLoad` 的形狀（數字 0）                                             | 裁定：partial → #780                                          |
| S179、S181                                                                                                               | 停用、啟用與交接點                                                        | 裁定：partial → #772                                          |
| S180                                                                                                                     | —                                                                         | 裁定：moved → #772                                            |
| S184、S186、S187                                                                                                         | `reviewAssignments`（數字 0）                                             | 裁定：partial → #780                                          |
| S188                                                                                                                     | `disputesPending`、`exceptionsPending`（0）                               | 裁定：partial → #781                                          |
| S326、S344、S345                                                                                                         | 移除、停用、啟用與名冊（本單）；待審退回                                  | 裁定：partial → #780                                          |
| 06-02-S43 失效的成員身分被拒絕                                                                                           | 授權第 2 步 `404`                                                         | 本單                                                          |
| 07-01 的七條                                                                                                             | `getTaskRoleSummary`                                                      | S03、S04、S16、S18 本單；S05、S06、S14 partial → #1028（Q10） |

## 開放事項

| #    | 問題                                                                                                                                                                                                                                                                                        | 本份的做法                                         | 誰定 |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------- | :--- |
| AC-1 | system-design SD-1 至 SD-14 與 21 條待決照設計寫進契約；改判時影響的欄位：SD-1 → `resetSettings`；SD-2 → `confirmIsolationOff` 與 `TASK_ISOLATION_OFF_UNCONFIRMED`；SD-3 → U9 的碼；待決 9 → 成員寫入多一個 `409`；待決 13 → `503 TASK_MEMBER_INVITATION_NOT_SENT`；待決 14 → `searchLimit` | 已決（Q6、Q7、Q8；見 clarification）               | 已決 |
| AC-2 | `getTaskMembershipImpact` 的兩個數字在交接之前恆為 0，確認視窗因此不會出現「{n} 筆」那一句                                                                                                                                                                                                  | 照規格「沒有未完成作業時省略那一句」               | 已知 |
| AC-3 | `TASK_GUIDELINE_LOCKED` 的字面只說「已不能編輯」，沒說哪些狀態；畫面的唯讀原因由前端語言檔寫                                                                                                                                                                                                | 已決（Q11）：訊息維持通用句                        | 已決 |
| AC-4 | 邀請信的中英文案（含主旨）還沒定                                                                                                                                                                                                                                                            | 已決（Q11、P13）：ui-ux 補中英文字面；不帶任何答案 | 已決 |
