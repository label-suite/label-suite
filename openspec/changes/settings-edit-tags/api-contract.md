# API Contract

本次無 API 變更。

本 change 只補 03-03-S336–S342 的測試標籤與缺的測試，不新增、修改或移除任何端點，也沒有 BREAKING。下列既有端點的契約**維持不變**，完整定義見已歸檔 change `openspec/changes/archive/2026-12-17-task-settings-edit/api-contract.md`；`backend/app/modules/task/router/settings.py` 為實作。

## 端點總覽

| Method | Path                                             | operationId                 | 模組（tag） | 角色 | 異動                      |
| :----- | :----------------------------------------------- | :-------------------------- | :---------- | :--- | :------------------------ |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`    | `getTaskSettingsDetail`     | `task`      | 沿用 | 無（S341 驗證儲存後檔名） |
| POST   | `/api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task`      | 沿用 | 無（S339 斷言不被呼叫）   |
| PUT    | `/api/v1/tasks/{taskId}/task-label-config`       | `updateTaskLabelConfig`     | `task`      | 沿用 | 無（S339、S341）          |

## 常駐文件異動

本次無常駐文件異動

## 測試要鎖住的既有契約

- `updateTaskLabelConfig`：request body 的 `configFileName` 為 `string | null`，必填；`null` 表示沿用存著的檔名（從沒存過就維持 `null`），字串只取最後一段路徑。S341 的後端整合測試鎖住「送 `null` 後 `getTaskSettingsDetail` 的 `configFileName` 不變」。
- `createTaskBasicInfoImpact`：標記設定的儲存路徑不得呼叫它（S339）；既有行為。
- 欄位遮蔽：無（這三個端點只有專案負責人可達，回應沒有依角色遮蔽的欄位）。
- 測試集答案隔離：無（回應不含標準答案或測試集辨識資訊）。
- 錯誤碼：沿用既有（401、403、404、409 `TASK_SETTINGS_CONFLICT`、400、422），不新增。
