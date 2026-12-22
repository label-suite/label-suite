# API Contract

本次無 API 變更：端點、欄位、錯誤碼、權限、遮蔽都不變，沒有 BREAKING。原因見 `system-design.md` 開頭的查證。

## 端點總覽

兩個畫面用到的既有端點，全部維持現況：

| Method | Path                                           | operationId              | 模組（tag） | 角色                               | 異動 |
| :----- | :--------------------------------------------- | :----------------------- | :---------- | :--------------------------------- | :--- |
| GET    | `/api/v1/task-creation-options`                | `getTaskCreationOptions` | `task`      | 平台成員、系統管理員               | 無   |
| POST   | `/api/v1/tasks`                                | `createTask`             | `task`      | 平台成員、系統管理員               | 無   |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`  | `getTaskSettingsDetail`  | `task`      | 該任務的專案負責人、審核員         | 無   |
| GET    | `/api/v1/tasks/{taskId}/task-settings-options` | `getTaskSettingsOptions` | `task`      | 該任務的專案負責人、審核員         | 無   |
| PUT    | `/api/v1/tasks/{taskId}/task-label-config`     | `updateTaskLabelConfig`  | `task`      | 該任務的專案負責人（任務是草稿時） | 無   |

- 前端判斷要不要記段落，讀兩個選項端點**已有的** `inputTypes[].inputFieldCount`。
- `settings.prefill.shapes` 仍然只回形狀名稱（例如 `spans`、`triples`），不描述 `segment`。
- `createTask` 與 `updateTaskLabelConfig` 不收也不存位置；`segment` 不會出現在任何請求或回應裡。
- 欄位遮蔽：無異動。測試集答案隔離：無異動，這些回應都不含資料集內容或答案。

## 常駐文件異動

本次無常駐文件異動

`error-codes.mdx` 與 `endpoint-authorization.mdx` 都不用改。
