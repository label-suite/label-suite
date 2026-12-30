# API Contract

兩個既有的讀取各多兩個欄位（`clarification.md` Q6），沒有新的端點、錯誤碼或權限。沒有 **BREAKING**：只多欄位。

## 端點總覽

`{base}` 是 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}`，`actingRole` 只能是 `annotator`。

| Method | Path                                                | operationId                  | 模組（tag） | 角色   | 異動         |
| :----- | :-------------------------------------------------- | :--------------------------- | :---------- | :----- | :----------- |
| GET    | `{base}/annotation-workspace`                       | `getAnnotationWorkspace`     | `task`      | 標記員 | 修改（回應） |
| GET    | `{base}/annotation-workspace-items/{datasetItemId}` | `getAnnotationWorkspaceItem` | `task`      | 標記員 | 修改（回應） |

## 新增的欄位

| 欄位      | 型別            | `getAnnotationWorkspace`      | `getAnnotationWorkspaceItem` | 說明                              |
| :-------- | :-------------- | :---------------------------- | :--------------------------- | :-------------------------------- |
| `cycleNo` | integer，1 以上 | 這個階段沒有執行時是 `null`   | 一定有值                     | 讀的那一次執行是第幾輪發布        |
| `roundNo` | integer，1 以上 | 沒有執行、正式標記時是 `null` | 正式標記時是 `null`          | 試標的第幾回合，每一輪從 1 重新算 |

- **一定是那一次執行的**：和找到執行的那一句一起讀出來（`AnnotationTaskRow.numbers`），不多一次查詢，兩者不會不同
- **`(階段, cycleNo, roundNo)` 在一個任務裡只指一次執行**：`(task_id, cycle_no)` 與 `(task_run_cycle_id, round_no)` 是唯一鍵，退回草稿再發布是下一輪，號碼不重用；一個任務最多一次正式標記，也是唯一鍵。一個回合只有一次試標執行由發布保證（回合與執行在同一個交易裡一起建立），資料庫沒有另外的限制
- **不是新的資訊**：標記員從 `getAnnotationTask` 以 `runType=dry_run` 本來就讀得到這一輪與最新回合的號碼。那一個端點在正式標記時兩個都給 `null`，這裡的 `cycleNo` 仍有值，和同一輪試標的相同
- 退回草稿之後這兩個讀取沒有執行，所以是 `null`；`getAnnotationTask` 這時給的是下一輪的號碼，兩邊的意思不同，不要拿來互相比

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節    | 異動 | 摘要                           |
| :--------------------------- | :---- | :--- | :----------------------------- |
| `endpoint-authorization.mdx` | §端點 | 修改 | 兩列的回應多輪與回合；答案：無 |

`error-codes.mdx` 不變。
