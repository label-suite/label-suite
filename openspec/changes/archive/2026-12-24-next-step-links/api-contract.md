# API Contract

只新增一個回應欄位。沒有新端點、新錯誤碼、請求欄位或角色的異動，也沒有 BREAKING。

## 端點總覽

| Method | Path                                       | operationId             | 模組（tag） | 角色                                     | 異動                                                     |
| :----- | :----------------------------------------- | :---------------------- | :---------- | :--------------------------------------- | :------------------------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/task-overview`     | `getTaskOverview`       | `task`      | 專案負責人、審核員；新欄位只給專案負責人 | 新增 `unselectedReviewerCount`；兩項審核員人數的數法改變 |
| POST   | `/api/v1/tasks/{taskId}/task-publications` | `createTaskPublication` | `task`      | 專案負責人                               | 請求與回應的形狀不變；同一個數法改變，見下               |

審核設定與設定摘要的端點不變：設定分頁的審核員與仲裁者人數仍照名冊數，包含平台帳號已停用的人。

## 常駐文件異動

錯誤碼與授權的兩份不改：錯誤碼與觸發它的條件種類不變；`endpoint-authorization.mdx` 已寫明 `publications` 只給專案負責人、其他人是 `null`，新欄位在它裡面。

同一個 PR 會改另外兩份：

| 文件                                             | 節                                   | 異動 | 摘要                                                                              |
| :----------------------------------------------- | :----------------------------------- | :--- | :-------------------------------------------------------------------------------- |
| `docs/diagrams/architecture/backend-modules.mdx` | §03-03 發布試標與正式標記、§決策紀錄 | 修改 | 審核員的兩項人數另看平台帳號，標記員與沒有仲裁者的提醒不看；見 `system-design.md` |
| `docs/diagrams/architecture/frontend-routes.mdx` | §路由 的任務詳情那一列、決策紀錄     | 修改 | 「下一步」卡片的前往連結；見 `ui-design.md`                                       |

## getTaskOverview

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-overview`
- **模組（tag）**：`task`
- **角色**：`task.detail.view`；專案負責人與審核員，標記員到不了

### Request

不變。

### Response

只列有異動的欄位，都在 `publications[]`（`TaskPublicationOptionData`）裡。

| 欄位                                    | 型別    | nullable | 說明                                                                                                     |
| :-------------------------------------- | :------ | :------- | :------------------------------------------------------------------------------------------------------- |
| `unselectedReviewerCount`               | integer | 否       | **新增，一定有值**，0 以上。任務裡能審核、但沒有在審核設定勾選的人數；就是畫面上的 `{N}`                 |
| `conditions[]` 的 `reviewers`           | 不變    | 不變     | `actual` 改成名冊上**能審核**的人數；`met` 跟著它                                                        |
| `conditions[]` 的 `nonArbiterReviewers` | 不變    | 不變     | `actual` 改成上面那些人扣掉仲裁者                                                                        |
| `arbiterMissing`                        | boolean | 否       | **不變**：任務裡沒有啟用中的仲裁者。只看任務裡的狀態，不看平台帳號；仲裁者的帳號停用或刪除時仍是 `false` |
| `canPublish`                            | boolean | 否       | 算法不變，仍是所有條件都滿足                                                                             |

**能審核的人**：在任務裡是啟用中的審核員，而且平台帳號沒有停用或刪除。還沒接受邀請、在任務裡停用或已移除的人都不算。標記員的 `annotators` 數法不變，不看平台帳號。

- 草稿有一個項目，等待 IAA 確認有兩個（`official_run`、`dry_run`）；同一個回應裡兩個項目的 `unselectedReviewerCount` 相同
- 其他狀態的 `publications` 是空陣列，所以沒有這個數字
- 它不是條件，不在 `conditions[]` 裡，也不影響 `canPublish`
- 要不要顯示新的說明，看 `reviewers` 那一項的 `met` 是 `false` 而且 `unselectedReviewerCount` 大於 0；`reviewers` 已滿足時它也可能大於 0，那時沒有要顯示的
- 後端不給連結、網址或文字，也不說哪個分頁開放了；這些由前端決定

草稿、兩位審核員都沒勾選（節錄）：

```json
{
  "kind": "dry_run",
  "itemCount": 20,
  "revisionNotesRequired": false,
  "arbiterMissing": true,
  "unselectedReviewerCount": 2,
  "canPublish": false,
  "conditions": [
    { "key": "annotators", "met": true, "required": 3, "actual": 3 },
    { "key": "reviewers", "met": false, "required": 1, "actual": 0 },
    { "key": "nonArbiterReviewers", "met": false, "required": 1, "actual": 0 },
    { "key": "officialPoolAfterSampling", "met": true, "required": 20, "actual": 99 }
  ]
}
```

回應語言、`Content-Language` 與快取標頭不變（api-agent-rules A8）。

### 欄位遮蔽

| 欄位                                               | 誰看不到                   | 遮蔽後的值                                                       |
| :------------------------------------------------- | :------------------------- | :--------------------------------------------------------------- |
| `unselectedReviewerCount`（隨整個 `publications`） | 沒有專案負責人角色的審核員 | `publications` 是 `null`，回應裡沒有這個欄位；後端也不讀這個數字 |
| 同上                                               | 標記員、沒有任務角色的人   | 沒有回應內容：403 或 404                                         |

人數不附姓名、識別碼、帳號或帳號狀態，也不說名冊上有人被扣掉。

**測試集答案隔離**：無風險。數字只來自成員、名冊與帳號，不含資料筆、答案、切分或測試集的任何提示；標記員到不了這個端點。

### 錯誤

不變：401、403（只有標記員角色）、404（沒有任務角色，或任務不存在、已封存）、422（`taskId` 格式）。

### 舊的前端

新增必有的回應欄位是相容的：舊前端不讀它，照樣寫「審核員還差 N 位」，沒有連結。帳號停用或刪除的審核員不再算進兩項審核員人數，它也會直接看到較小的人數與正確的按鈕狀態；沒有仲裁者的提醒和以前一樣。前端型別由 `openapi.json` 重新產生；既有的假資料要補上這個欄位。

## createTaskPublication

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-publications`
- **模組（tag）**：`task`
- **角色**：專案負責人，不變

### Request

不變。

### Response

不變，也不帶 `unselectedReviewerCount`。

### 欄位遮蔽

無，不變。

**測試集答案隔離**：無，回應與錯誤的形狀都不變。

### 錯誤

代碼不變，只有兩個代碼的人數改用上面「能審核的人」：

| HTTP | `code`                     | `errors[].code`               | 觸發條件                             |
| :--- | :------------------------- | :---------------------------- | :----------------------------------- |
| 400  | `TASK_PUBLICATION_INVALID` | `reviewers_short`             | 名冊上沒有能審核的人                 |
| 400  | `TASK_PUBLICATION_INVALID` | `non_arbiter_reviewers_short` | 名冊上能審核的人扣掉仲裁者之後沒有人 |

- 唯一的非仲裁審核員帳號已停用時，以前會發布成功，現在回 `400`；這是規格 03-03 §試標回合與修訂紀錄 第 24 條要的
- `errors` 照舊不帶人數，也不說和帳號有關
- 沒有仲裁者不是錯誤，照樣可以發布；仲裁者的帳號不能用也不會多一種錯誤或提醒
- 已經發布成功的請求以同一個 `Idempotency-Key` 重送，仍回原結果，不重新檢查人數
