# API Contract

本次無 API 變更。三個列表端點的 method、path、operationId、tag、query 參數（`limit`／`offset`，以及使用者列表的 `q`、`role`、`status` 與任務列表的篩選參數）與回應形狀維持現況，前端共用分頁只改讀取端的程式，不改契約。

## 端點總覽

| Method | Path                                          | operationId             | 模組（tag） | 角色     | 異動                 |
| :----- | :-------------------------------------------- | :---------------------- | :---------- | :------- | :------------------- |
| GET    | `/api/v1/users`                               | `listUsers`             | `account`   | 沿用現況 | 無（沿用，參數不變） |
| GET    | `/api/v1/tasks`                               | `listTasks`             | `task`      | 沿用現況 | 無（沿用，參數不變） |
| GET    | `/api/v1/tasks/{taskId}/task-member-overview` | `getTaskMemberOverview` | `task`      | 沿用現況 | 無（沿用，參數不變） |

前端既有列表讀取這三個操作：使用者列表經 `useListUsers`（`listUsers`）、任務列表經 `use-task-list-params.ts` 所用的 `listTasks`、成員列表經 `use-member-list.ts` 所用的 `getTaskMemberOverview`。三者的 `limit`（預設 20）與 `offset`（預設 0）及回應的 `items`、`total`、`limit`、`offset` 欄位維持不變。

## 常駐文件異動

本次無常駐文件異動。
