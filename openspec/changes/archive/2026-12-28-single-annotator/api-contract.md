# API Contract

沒有新端點、新錯誤碼或角色的異動，也沒有 BREAKING。

## 端點總覽

| Method | Path                                   | operationId          | 模組（tag） | 角色                           | 異動                                        |
| :----- | :------------------------------------- | :------------------- | :---------- | :----------------------------- | :------------------------------------------ |
| PUT    | `/api/v1/tasks/{taskId}/task-sampling` | `updateTaskSampling` | `task`      | 專案負責人，「編輯任務設定」開 | `minAnnotators` 的下限由 2 改成 1；訊息的字 |
| GET    | `/api/v1/tasks/{taskId}/task-overview` | `getTaskOverview`    | `task`      | 專案負責人、審核員             | `publications` 的每一項多 `singleAnnotator` |

## 常駐文件異動

`error-codes.mdx` 與 `endpoint-authorization.mdx` 不改：錯誤碼、角色與權限的格都不變。同一個 PR 會改 `backend-modules.mdx`、資料字典、ER 與盤點總帳（見 `system-design.md`）、`frontend-routes.mdx`（見 `ui-design.md`）。

## updateTaskSampling

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-sampling`
- **模組（tag）**：`task`
- **角色**：不變

### Request

| 位置 | 欄位            | 型別           | 必填 | 驗證                                     |
| :--- | :-------------- | :------------- | :--- | :--------------------------------------- |
| body | `minAnnotators` | integer(int32) | 是   | 至少 1（原本是 2）。不是整數照舊回 `422` |

其他欄位不變。沒有上限：比啟用中的標記員多時照樣存得起來，發布時才擋。

### Response

形狀不變。`getTaskSettingsDetail` 的 `sampling.minAnnotators` 可能是 1。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

### 錯誤

| HTTP | `code`                  | 觸發條件                                                                                                                       |
| :--- | :---------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID` | `minAnnotators` 小於 1：`errors` 一項 `field` 是 `minAnnotators`、`code` 是 `below_minimum`、`message` 是 `Must be at least 1` |

其他錯誤不變。

## getTaskOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-overview`
- **模組（tag）**：`task`
- **角色**：不變

### Response

`publications[]` 多一個一定會有的欄位：

| 欄位              | 型別    | 說明                                                                                                                                                                 |
| :---------------- | :------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `singleAnnotator` | boolean | 是不是真的只有 1 位標記員，所以算不出標記員之間的一致性。怎麼判斷見 `system-design.md` §是不是只有 1 位標記員。不是條件，不影響 `canPublish`；同一次回應裡每一項相同 |

```json
{
  "kind": "dry_run",
  "itemCount": 6,
  "revisionNotesRequired": false,
  "arbiterMissing": true,
  "unselectedReviewerCount": 0,
  "singleAnnotator": true,
  "canPublish": true,
  "conditions": [
    { "key": "annotators", "met": true, "required": 1, "actual": 1 },
    { "key": "reviewers", "met": true, "required": 1, "actual": 1 },
    { "key": "nonArbiterReviewers", "met": true, "required": 1, "actual": 1 },
    { "key": "officialPoolAfterSampling", "met": true, "required": 6, "actual": 13 }
  ]
}
```

`rounds[].annotatorsPerItem` 可能是 1，型別不變。

### 欄位遮蔽

| 欄位                         | 誰看不到       | 遮蔽後的值         |
| :--------------------------- | :------------- | :----------------- |
| `publications`（含新的布林） | 只有審核員的人 | `null`，和現在相同 |

**測試集答案隔離**：無風險。標記員讀概覽是 `403`；新的欄位只說幾個人標，不含姓名、人數、答案或測試集的提示。

### 錯誤

不變。

## 相容性

- 舊的前端不認得 `singleAnnotator`，照舊寫原本的提醒
- 舊的前端仍會自己擋下 1；換版之後重新載入就好
