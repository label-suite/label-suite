# API Contract

本次無 API 變更：沒有新增、移除或修改任何端點、請求欄位、回應欄位、狀態碼、錯誤代碼或授權，`openapi.json` 重新匯出後必須沒有差異。

下面只列哪些**既有端點**在後端多了什麼行為，給實作與審查核對；契約本身一個字都不改。模組（tag）都是 `task`。

## 端點總覽

| Method | Path                                             | operationId                 | 模組（tag） | 角色                         | 異動                                                                                                                                                                                             |
| :----- | :----------------------------------------------- | :-------------------------- | :---------- | :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PUT    | `/api/v1/tasks/{taskId}/task-dataset`            | `updateTaskDataset`         | `task`      | 不變：專案負責人，任務是草稿 | 成功 commit 之後多送一則背景訊息；送不出去也是 `200`。第一次補上資料集時沒有舊版本，不送。檢查中途版本又被換掉：既有的 `409 TASK_SETTINGS_CONFLICT`；任務已經發布時是既有的 `409 TASK_NOT_DRAFT` |
| POST   | `/api/v1/tasks/{taskId}/task-dataset-impacts`    | `createTaskDatasetImpact`   | `task`      | 不變                         | 檢查中途版本被換掉：既有的 `409 TASK_SETTINGS_CONFLICT`                                                                                                                                          |
| PUT    | `/api/v1/tasks/{taskId}/task-basic-info`         | `updateTaskBasicInfo`       | `task`      | 不變                         | 同上；任務已經發布時是既有的 `409 TASK_NOT_DRAFT`                                                                                                                                                |
| POST   | `/api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task`      | 不變                         | 同 `createTaskDatasetImpact`                                                                                                                                                                     |
| GET    | `/api/v1/tasks/{taskId}/task-dataset`            | `getTaskDataset`            | `task`      | 不變                         | 讀取中途版本被換掉：重讀新的版本，仍是 `200`                                                                                                                                                     |
| GET    | `/api/v1/tasks/{taskId}/task-label-preview`      | `getTaskLabelPreview`       | `task`      | 不變                         | 同上；`record: null` 仍只表示任務沒有資料集或沒有任何一筆                                                                                                                                        |
| GET    | `/api/v1/tasks/{taskId}/task-dataset-lineage`    | `getTaskDatasetLineage`     | `task`      | 不變                         | 同上。`state` 仍只會是 `sealed`；父版本內容已刪除時，`parentVersionNo` 照樣是它的號碼                                                                                                            |
| GET    | `/api/v1/tasks/{taskId}/task-overview`           | `getTaskOverview`           | `task`      | 不變                         | 讀取中途版本被換掉：總筆數讀新的版本                                                                                                                                                             |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`    | `getTaskSettingsDetail`     | `task`      | 不變                         | 同上                                                                                                                                                                                             |
| POST   | `/api/v1/tasks/{taskId}/task-publications`       | `createTaskPublication`     | `task`      | 不變                         | 不改。綁著的版本不是已定版（含內容已刪除）時，是既有的 `400 TASK_PUBLICATION_INVALID`                                                                                                            |
| POST   | `/api/v1/tasks`                                  | `createTask`                | `task`      | 不變                         | 建立時多記下匯入的人；重送既有請求時，筆數讀任務現在綁的版本。回應欄位不變                                                                                                                       |

沒有 **BREAKING**。前端不必改，也不必重新產生型別。

## 不進回應的東西

| 東西                                               | 誰看得到                                     |
| :------------------------------------------------- | :------------------------------------------- |
| 版本狀態 `content_deleted`、內容刪除時間、匯入的人 | 沒有任何端點回傳                             |
| 舊版本刪了沒有、刪除失敗                           | 沒有任何端點回傳，只有執行紀錄；成功另有稽核 |
| 被換掉的版本的識別碼、內容、檔名、摘要             | 沒有任何端點回傳，和以前相同                 |

- **欄位遮蔽**：無異動。
- **測試集答案隔離**：無新的風險。標記員能到達的端點都不在上表的異動裡；上表的回應也沒有多任何欄位，錯誤不說哪一個版本或檔案，也不說是因為刪除。

## 背景工作的訊息

不是 HTTP 契約，寫在這裡供核對：`remove_replaced_dataset` 只有一個參數，就是被換掉的版本的識別碼（UUID 文字），走 `default` 佇列；沒有回傳值。收到的識別碼不被信任，工作自己重查能不能刪。

## 常駐文件異動

本次無常駐文件異動：`error-codes.mdx` 沒有新的錯誤碼或新的來源端點，`endpoint-authorization.mdx` 沒有新的端點、角色或遮蔽。
