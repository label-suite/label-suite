# API Contract

`listUsers` 多一個可以省略的 `sort`。沒有新端點、新錯誤碼、回應欄位或角色的異動，也沒有 BREAKING。沒寫的都和 `openspec/changes/task-list-controls/api-contract.md` 相同。

## 端點總覽

| Method | Path            | operationId | 模組（tag） | 角色       | 異動                                             |
| :----- | :-------------- | :---------- | :---------- | :--------- | :----------------------------------------------- |
| GET    | `/api/v1/users` | `listUsers` | `account`   | 系統管理員 | 新增 query 參數 `sort`；建立時間相同時的順序改變 |

## 常駐文件異動

`error-codes.mdx` 與 `endpoint-authorization.mdx` 不改：錯誤碼、角色、權限的格與遮蔽都不變。同一個 PR 會改 `docs/diagrams/architecture/backend-modules.mdx`（見 `system-design.md`）與 `docs/diagrams/architecture/frontend-routes.mdx`（見 `ui-design.md`）。

## listUsers

- **Method / Path**：`GET /api/v1/users`
- **模組（tag）**：`account`
- **角色**：`admin.user_management.view`；只有系統管理員

### Request

| 位置  | 欄位   | 型別           | 必填                       | 驗證                                                                                                                          |
| :---- | :----- | :------------- | :------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| query | `sort` | string（列舉） | 否，預設 `created_at.desc` | **新增**。`name.asc`、`name.desc`、`email.asc`、`email.desc`、`created_at.asc`、`created_at.desc`，大小寫要完全相同；一次一欄 |

其他參數不變：`q`、`role`、`status`、`limit`（1 到 100，預設 20）、`offset`（0 以上，預設 0）。`role` 與 `status` 各收**一個值**；不給 `status` 時只含啟用與停用的帳號，已刪除的要給 `status=deleted`。

範例：`GET /api/v1/users?role=user&sort=email.asc&limit=20&offset=0`

### Response

形狀不變，仍是十個欄位。順序：

1. 選的欄位，照選的方向。`name` 是數字、英文（不分大小寫）、中文（筆劃少的在前）；`email` 比回應裡的那個值，它本來就是小寫；`created_at` 用完整的時間
2. **已刪除的帳號依 `name`、`email` 排時沒有值**，兩個方向都排在最後
3. 相同時依序看：`createdAt`（新到舊）、`name`、`email`、`role`、`status`、`isSeeder`、能不能重發設定密碼信、`deletedCode`、`name` 的原字；方向固定
4. 最後是帳號的識別碼，由小到大。它是隨機的

`items` 與 `total` 是同一刻的資料；換頁的保證與空頁和任務列表那份相同。

### 欄位遮蔽

| 欄位                         | 誰看不到 | 遮蔽後的值                                                   |
| :--------------------------- | :------- | :----------------------------------------------------------- |
| 已刪除帳號的 `name`、`email` | 所有人   | `null`，和現在相同；資料庫裡的替代值不回傳，也**不影響順序** |

**測試集答案隔離**：無。回應沒有任何標記資料，標記員到不了這個端點。

### 錯誤

| HTTP | `code`              | 觸發條件                                                                                                                                                       |
| :--- | :------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 不變                                                                                                                                                           |
| 403  | `PERMISSION_DENIED` | 不變；先於參數驗證                                                                                                                                             |
| 422  | `VALIDATION_FAILED` | 新增一種：`sort` 不是六個值之一，包含 `role.asc`、`name`、方向不對與空字串。`errors` 一項，`location` 是 `query`、`field` 是 `sort`、`code` 是 `literal_error` |

## 網址與 API 的對照

網址多一個 `sort`，寫法和 API 相同，預設時兩邊都不寫；`q`、`role`、`status`、`limit` 與 `page` 不變。無效的值由前端先拿掉，使用者看不到 `422`。舊的網址與舊的前端照樣能用。

`sort` 以前是不認得的參數，會被忽略；現在直接呼叫 API 帶無效的 `sort` 會得到 `422`。平台自己的前端從來沒有送過它。
