# API Contract

本次沒有契約異動：沒有新的端點、欄位、錯誤碼或權限，`backend/openapi.json` 與產生的 client 零差異。

## 端點總覽

| Method | Path                                                                                                                | operationId                  | 模組（tag） | 角色                         | 異動                                    |
| :----- | :------------------------------------------------------------------------------------------------------------------ | :--------------------------- | :---------- | :--------------------------- | :-------------------------------------- |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-submission` | `updateAnnotationSubmission` | `task`      | 不變：標記員，那一筆是自己的 | 無。`nextItemId` 的規則相同，回得比較快 |

錯誤碼：不變。遮蔽欄位：無新增；`open_position` 不進任何回應。

## 常駐文件異動

無。`error-codes.mdx` 與 `endpoint-authorization.mdx` 都不改。
