# API Contract

`getTaskMemberOverview` 多一個可以省略的 `sort`。沒有新端點、新錯誤碼、回應欄位或角色的異動，也沒有 BREAKING。沒寫的都和 `openspec/changes/task-list-controls/api-contract.md` 相同。

## 端點總覽

| Method | Path                                          | operationId             | 模組（tag） | 角色                             | 異動                                             |
| :----- | :-------------------------------------------- | :---------------------- | :---------- | :------------------------------- | :----------------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/task-member-overview` | `getTaskMemberOverview` | `task`      | 專案負責人，「管理任務成員」開著 | 新增 query 參數 `sort`；加入時間相同時的順序改變 |

## 常駐文件異動

`error-codes.mdx` 與 `endpoint-authorization.mdx` 不改：錯誤碼、角色、權限的格與遮蔽都不變。同一個 PR 會改 `backend-modules.mdx`（見 `system-design.md`）與 `frontend-routes.mdx`（見 `ui-design.md`）。

## getTaskMemberOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-member-overview`
- **模組（tag）**：`task`
- **角色**：`task.members.manage`，不變

### Request

| 位置  | 欄位   | 型別           | 必填                     | 驗證                                                                                                                                                                           |
| :---- | :----- | :------------- | :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| query | `sort` | string（列舉） | 否，預設 `joined_at.asc` | **新增**。`name.asc`、`name.desc`、`review_load.asc`、`review_load.desc`、`joined_at.asc`、`joined_at.desc`、`last_active.asc`、`last_active.desc`，大小寫要完全相同；一次一欄 |

`limit`、`offset` 不變。

### Response

形狀不變。`data.members.items` 的順序：

1. 專案負責人在最前面，兩個方向都是；好幾位時彼此照下面的規則
2. 選的欄位，照選的方向。`name` 比那一列顯示的字：成員是 `name`，邀請是 `email`；`review_load` 比 `reviewLoad.pending`；`last_active` 比 `lastActivityAt`
3. 沒有值的在兩個方向都排最後：已刪除的帳號依 `name`、`reviewLoad` 是 `null` 的列依 `review_load`、`lastActivityAt` 是 `null` 的列依 `last_active`
4. 相同時依看得到的其他內容，方向固定；全部相同才依那一列的 `id`

`data.reviewAssignments` 不受 `sort` 影響。整個回應是同一刻的資料；兩次請求之間資料沒有變時，一頁一頁翻不重複也不漏掉。

### 欄位遮蔽

| 欄位                         | 誰看不到 | 遮蔽後的值                                                            |
| :--------------------------- | :------- | :-------------------------------------------------------------------- |
| 邀請的 `name`                | 所有人   | `null`，和現在相同。那個 Email 有沒有帳號不在回應裡，**也不影響順序** |
| 已刪除帳號的 `name`、`email` | 所有人   | `null`，和現在相同；資料庫裡的改寫值不影響順序                        |

**測試集答案隔離**：無。回應沒有標記資料；審核員與標記員讀不到這個端點。

### 錯誤

| HTTP     | `code`              | 觸發條件                                                                                                                                                         |
| :------- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401～404 | 不變                | 先於參數驗證，所以 `sort` 無效時也一樣                                                                                                                           |
| 422      | `VALIDATION_FAILED` | 新增一種：`sort` 不是八個值之一，包含 `status.asc`、`name`、方向不對與空字串。`errors` 一項，`location` 是 `query`、`field` 是 `sort`、`code` 是 `literal_error` |

## 網址與 API 的對照

| 網址                  | API               | 說明                                                                     |
| :-------------------- | :---------------- | :----------------------------------------------------------------------- |
| `mm_sort`             | `sort`            | 八個值寫法相同；預設時兩邊都不寫。無效的由前端先拿掉，使用者看不到 `422` |
| `mm_page`、`mm_limit` | `limit`、`offset` | 不變                                                                     |

舊的網址與舊的前端照樣能用。
