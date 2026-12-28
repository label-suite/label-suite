# API Contract

`listTasks` 多一個可以省略的 `sort`。沒有新端點、新錯誤碼、回應欄位或角色的異動，也沒有 BREAKING。

## 端點總覽

| Method | Path            | operationId | 模組（tag） | 角色                 | 異動                                             |
| :----- | :-------------- | :---------- | :---------- | :------------------- | :----------------------------------------------- |
| GET    | `/api/v1/tasks` | `listTasks` | `task`      | 平台成員、系統管理員 | 新增 query 參數 `sort`；更新時間相同時的順序改變 |

## 常駐文件異動

`error-codes.mdx` 與 `endpoint-authorization.mdx` 不改：錯誤碼、角色、權限的格與遮蔽都不變。同一個 PR 會改 `docs/diagrams/architecture/backend-modules.mdx`（見 `system-design.md`）與 `docs/diagrams/architecture/frontend-routes.mdx`（見 `ui-design.md`）。

## listTasks

- **Method / Path**：`GET /api/v1/tasks`
- **模組（tag）**：`task`
- **角色**：`task.list.view`；平台成員只看到自己有效參與的任務，系統管理員看到全部未封存的

### Request

| 位置  | 欄位   | 型別           | 必填                       | 驗證                                                                                                         |
| :---- | :----- | :------------- | :------------------------- | :----------------------------------------------------------------------------------------------------------- |
| query | `sort` | string（列舉） | 否，預設 `updated_at.desc` | **新增**。`task_name.asc`、`task_name.desc`、`updated_at.asc`、`updated_at.desc`，大小寫要完全相同；一次一欄 |

其他參數不變：`keyword`、`outputType`、`annotationStage`、`status`、`limit`（1 到 100，預設 20）、`offset`（0 以上，預設 0）。三個篩選各收**一個值**，沒宣告的參數照舊忽略。

範例：`GET /api/v1/tasks?status=draft&sort=task_name.asc&limit=20&offset=20`

### Response

形狀不變，也不回傳用了哪個排序。`total` 是呼叫者看得到而且符合條件的任務數，和現在相同。

**順序**，照 `list-sorting` 的共用規則：

1. 選的欄位，照選的方向。`task_name` 由小到大是數字、英文（不分大小寫）、中文（筆劃少的在前），和 `Accept-Language` 無關；`updated_at` 用完整的時間
2. 相同時依序看：更新時間（新到舊）、任務名稱、輸出類型、標記階段、狀態、`canDelete`（可以刪除的在前）、任務名稱的原字；方向固定，不隨 `sort` 改變
3. 全部相同時依任務的識別碼，由小到大。它是隨機的，不代表先後

先排完整的結果再切頁。`items` 與 `total` 是同一刻的資料；兩次請求之間資料沒有變時，一頁一頁翻不重複也不漏掉。`offset` 大於等於 `total` 時照舊回空的 `items`。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

呼叫者看不到的任務不會出現，也不影響順序、`total` 或錯誤。

**測試集答案隔離**：無風險。標記員可以用這個端點；排序與同分只用回應裡本來就有的欄位，不含標記結果、標準答案或測試集的提示。

### 錯誤

| HTTP | `code`              | 觸發條件                                                                                                                                                                  |
| :--- | :------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`     | 不變                                                                                                                                                                      |
| 403  | `PERMISSION_DENIED` | 不變；先於參數驗證，所以 `sort` 無效時也是 `403`                                                                                                                          |
| 422  | `VALIDATION_FAILED` | 新增一種：`sort` 不是四個值之一，包含不能排序的欄位（`status.asc`）、方向不對與空字串。`errors` 一項，`location` 是 `query`、`field` 是 `sort`、`code` 是 `literal_error` |

## 網址與 API 的對照

| 網址                                            | API                                                  | 說明                             |
| :---------------------------------------------- | :--------------------------------------------------- | :------------------------------- |
| `sort`                                          | `sort`                                               | 四個值寫法相同；預設時兩邊都不寫 |
| `keyword`、`output_type`、`run_stage`、`status` | `keyword`、`outputType`、`annotationStage`、`status` | 不變                             |
| `limit`、`page`                                 | `limit`、`offset`                                    | 不變                             |

- 網址上無效的 `sort` 由前端先拿掉、改用預設，不送到後端，使用者看不到 `422`
- 舊的網址沒有 `sort`，看到的仍是更新時間新到舊
- 舊的前端不送 `sort`，照樣能用
