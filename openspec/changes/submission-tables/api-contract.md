# API Contract

本 change（issue #772，`submission-tables`）**沒有新端點，也不改任何既有端點的路徑、operationId、請求、回應欄位、錯誤碼或授權**；`backend/openapi.json` 與前端產生的型別預期零差異。不是 BREAKING。

變的只有三個既有端點背後的資料（system-design §交接處理器、§數字來源）：

- `getTaskMembershipImpact` 的 `openAnnotations` 從「一律 0」變成真實的未送出標記作業數；`pendingReviews` 仍是 0（審核負荷由 #780 接上）
- `updateTaskMembershipStatus`（停用）與 `deleteTaskMembership` 對**標記員**那一列多了同一個交易裡的後果：他在未關閉週期裡還沒提交的草稿轉為已放棄，還沒有已提交紀錄的指派名額退回未指派；已提交的保留。啟用（`status: active`）不取回任何作業
- `getTaskMemberOverview` 的數字不變：成員清單只對審核員帶負荷，審核指派區塊與三個池子仍是 0

這三點的前提是 system-design 的工作假設 A1–A3，待 clarification 確認（system-analysis 待決 1–4、6、7、10）。

## 共用契約

沿用 #766 的 `task-members-settings` 契約（已歸檔於 `openspec/changes/archive/2026-12-17-task-members-settings/api-contract.md` §共用契約），本 change 不改：

- **身分**：只認 httpOnly cookie；沒有登入或登入狀態失效回 `401 AUTH_REQUIRED`
- **CSRF**：`updateTaskMembershipStatus`、`deleteTaskMembership` 是寫入，不在 CSRF 放行清單，缺或錯回 `403 CSRF_FAILED`
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功回應的 `message` 固定 `Success`、`Content-Language: en`；錯誤回應的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`，`Content-Language` 跟著所選語言
- **外層**：成功回應包一層 envelope（`success`、`code`、`message`、`data`）；`deleteTaskMembership` 回 `204` 無 body，是明文例外（刪除沒有要回的資料）
- **快取**：成功回應帶 `Cache-Control: private, no-store`
- **欄位命名**：JSON 一律 camelCase；UUID 以字串回傳
- **錯誤的判定順序**：第 1 步（`401`）→ `taskId` 轉 UUID（不是 UUID 回 `404`）→ 第 2 步生效角色（沒有回 `404`）→ 第 3 步 `task.members.manage`（不通過回 `403 PERMISSION_DENIED`）→ 服務層（`404`、`409`）。看不到的任務或成員資格一律 `404`，不以 `403` 洩漏存在；訊息不含內部識別碼或堆疊
- **權限上限**：PRD §權限矩陣「03 任務詳情」列，成員管理只有專案負責人；本 change 沒有超出

## 端點總覽

| Method | Path                                                             | operationId                  | 模組（tag） | 角色       | 異動                                     |
| :----- | :--------------------------------------------------------------- | :--------------------------- | :---------- | :--------- | :--------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/task-membership-impacts/{membershipId}`  | `getTaskMembershipImpact`    | `task`      | 專案負責人 | 形狀不變；`openAnnotations` 改讀真實資料 |
| PUT    | `/api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}` | `updateTaskMembershipStatus` | `task`      | 專案負責人 | 形狀不變；停用標記員多了交接後果         |
| DELETE | `/api/v1/tasks/{taskId}/task-memberships/{membershipId}`         | `deleteTaskMembership`       | `task`      | 專案負責人 | 形狀不變；移除標記員多了交接後果         |

三個 operationId 都是既有的、由 `generate_operation_id` 算出，不新增、不改。

## 常駐文件異動

本次無常駐文件異動。沒有新的錯誤碼，也沒有端點開始回它原本不回的碼：交接處理器丟出例外時回的 `500 INTERNAL_ERROR` 在 `error-codes.mdx` 登錄為「每個 `/api/v1` 請求」都可能回的通用碼；三個端點的角色、PRD 權限矩陣的格與遮蔽欄位在 `endpoint-authorization.mdx` 都不變。

## getTaskMembershipImpact

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-membership-impacts/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）；審核員、標記員 `403`；沒有生效角色 `404`

### Request

| 位置 | 欄位           | 型別           | 必填 | 驗證                                                            |
| :--- | :------------- | :------------- | :--- | :-------------------------------------------------------------- |
| path | `taskId`       | string（UUID） | 是   | 不是 UUID 回 `404`                                              |
| path | `membershipId` | string（UUID） | 是   | 授權之後轉換；不是 UUID、不在這個任務、已移除或不存在都回 `404` |

沒有 query 與 body。

### Response

envelope 裡 `data` 的欄位（不變）：

| 欄位                 | 型別    | nullable | 說明                                                                                                                                                                             |
| :------------------- | :------ | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openAnnotations`    | integer | 否       | **改**：這一列成員資格在未關閉的週期裡受派、還沒有已提交紀錄的指派名額數，就是停用或移除時會退回未指派的筆數；審核員與專案負責人那一列是 0。排除紀錄落地（#770）之後不計已排除的 |
| `pendingReviews`     | integer | 否       | 仍一律 0（#780）                                                                                                                                                                 |
| `annotatorShortfall` | boolean | 否       | 不變                                                                                                                                                                             |
| `reviewerShortfall`  | boolean | 否       | 不變                                                                                                                                                                             |

範例（標記員有 1 筆已提交、2 筆未提交，03-03-S179 的 Given）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "openAnnotations": 2,
    "pendingReviews": 0,
    "annotatorShortfall": false,
    "reviewerShortfall": false
  }
}
```

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

**測試集答案隔離**：無。只有整數與布林，沒有作答內容、標準答案或測試集辨識資訊；標記員在第 3 步就被擋下。

### 錯誤

| HTTP | 觸發條件                                                                                            |
| :--- | :-------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`：未登入或登入狀態失效                                                               |
| 403  | `PERMISSION_DENIED`：審核員、標記員                                                                 |
| 404  | `NOT_FOUND`：任務不存在、已封存、呼叫者沒有生效角色；`membershipId` 不是 UUID、不在這個任務或已移除 |

## updateTaskMembershipStatus

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

不變：

| 位置 | 欄位           | 型別           | 必填 | 驗證                                              |
| :--- | :------------- | :------------- | :--- | :------------------------------------------------ |
| path | `taskId`       | string（UUID） | 是   | 同上                                              |
| path | `membershipId` | string（UUID） | 是   | 同上                                              |
| body | `status`       | string         | 是   | `active` 或 `disabled`；未宣告的欄位拒絕（`422`） |

### Response

不變：`data` 是那一列成員（`TaskMemberData`，見 #766 契約）。

**行為的改變**（回應形狀不變）：

| 情況                     | 本 change 之後多做的事                                                                                                                                         |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 停用一列**標記員**       | 同一個交易裡：他在未關閉週期裡還沒提交的紀錄轉為已放棄（保留原作者）；還沒有已提交紀錄的名額受派者改為空值（退回未指派）；已提交的名額與紀錄不變（03-03-S179） |
| 停用審核員、專案負責人   | 不變（審核員那一側由 #780 接上）                                                                                                                               |
| 啟用（`status: active`） | 不呼叫交接，不取回任何作業：退回的名額仍是未指派，已放棄的草稿仍是已放棄（03-03-S181）                                                                         |
| 交接過程失敗             | 整筆 rollback，成員狀態、名額與紀錄都不變，回 `500 INTERNAL_ERROR`                                                                                             |

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

**測試集答案隔離**：無。回應只有成員列；作答內容不回。

### 錯誤

不變：

| HTTP | 觸發條件                                              |
| :--- | :---------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                       |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED`                    |
| 404  | `NOT_FOUND`                                           |
| 409  | `TASK_LAST_LEADER`：停用最後一位啟用中的專案負責人    |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`                     |
| 422  | `VALIDATION_FAILED`                                   |
| 500  | `INTERNAL_ERROR`：交接處理器丟出例外（整筆 rollback） |

## deleteTaskMembership

- **Method / Path**：`DELETE /api/v1/tasks/{taskId}/task-memberships/{membershipId}`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.members.manage`）

### Request

不變：path 的 `taskId`、`membershipId`，沒有 body。

### Response

不變：`204` 無 body（envelope 的明文例外：移除沒有要回的資料）。

**行為的改變**：移除一列**標記員**時，後果與停用相同（同上表第一列）；只作用在那一列成員資格，同一個人的審核員那一列與它的作業不受影響（03-03 §移除與停用的後果 第 7 條）。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

**測試集答案隔離**：無（沒有 body）。

### 錯誤

不變：

| HTTP | 觸發條件                                              |
| :--- | :---------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                                       |
| 403  | `PERMISSION_DENIED`；`CSRF_FAILED`                    |
| 404  | `NOT_FOUND`：含已移除的那一列                         |
| 409  | `TASK_LAST_LEADER`                                    |
| 500  | `INTERNAL_ERROR`：交接處理器丟出例外（整筆 rollback） |

## 不在本 change 的讀取入口

`current_record`（system-design §讀目前作答）是服務層函式，沒有端點；讀作答的端點由 #777 定，屆時它的契約要寫明「只回呼叫者本人、目前受派、沒有放棄的那一份，前任的紀錄不回」。
