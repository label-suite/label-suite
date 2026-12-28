# API Contract

沒有新的端點，沒有 BREAKING。一個讀取多一個欄位，兩個寫入多兩個錯誤碼；這裡**只寫不同的地方**，其他在 #1317 的契約（已歸檔的 `annotation-submission/api-contract.md`，程式是 `backend/openapi.json`）。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。

## 端點總覽

路徑都以 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}` 開頭。

| Method | Path                                      | operationId                  | 模組（tag） | 角色                         | 異動               |
| :----- | :---------------------------------------- | :--------------------------- | :---------- | :--------------------------- | :----------------- |
| GET    | `…/{datasetItemId}`                       | `getAnnotationWorkspaceItem` | `task`      | 不變：標記員，那一筆是自己的 | `answer` 多 `lock` |
| PUT    | `…/{datasetItemId}/annotation-draft`      | `updateAnnotationDraft`      | `task`      | 不變                         | 多兩個 `409`       |
| PUT    | `…/{datasetItemId}/annotation-submission` | `updateAnnotationSubmission` | `task`      | 不變                         | 多兩個 `409`       |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                              | 異動 | 摘要                                              |
| :--------------------------- | :------------------------------ | :--- | :------------------------------------------------ |
| `error-codes.mdx`            | §審核開始後的作答鎖定（規劃中） | 新增 | 兩個新的碼與先後                                  |
| `endpoint-authorization.mdx` | §審核開始後的作答鎖定（規劃中） | 新增 | 多給什麼、遮蔽什麼；角色與 PRD 的格不變；答案：無 |
| 兩份                         | §決策紀錄                       | 新增 | 各一列，標為規劃                                  |

## getAnnotationWorkspaceItem

- **Method / Path**：`GET …/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

| 欄位          | 型別                                               | nullable | 說明                                      |
| :------------ | :------------------------------------------------- | :------- | :---------------------------------------- |
| `answer.lock` | `"finalized"` \| `"round_closed"` \| `"in_review"` | 是       | 現在為什麼不能改。`null` 是沒有這三種原因 |

| 值             | 意思                                                                                           |
| :------------- | :--------------------------------------------------------------------------------------------- |
| `finalized`    | 正式標記，已定稿                                                                               |
| `round_closed` | 這一回合已經結束，新的還沒開始。自己還沒送出的那一筆也會是這個值；任務已完成時試標的那一筆也是 |
| `in_review`    | 審核員送出過審核。**試標已定稿、回合還沒結束時也是它**，不另外說                               |

- 同時成立時只給一個，先後就是上表
- `lock` 不是 `null`：作答只能看，兩顆按鈕停用，`changeableAfterSubmission` 不必再看。是 `null`：照 #1317
- `answer` 的其他欄位不因鎖住而變：仍是他自己送出的作答，不是定案結果；`savedAt` 是他最後寫入的時間
- 任務已完成時，正式標記已定稿的那一筆是 `finalized`
- 還沒有人送出審核時一律是 `null`（回合進行中），不分有沒有審核員、有沒有指派、有沒有決策草稿
- 每次讀都重算。沒有推播，也不必定時去問

```json
{
  "answer": {
    "revision": "b1f0…:77ac…:2",
    "status": "submitted",
    "savedAt": "2026-12-23T03:12:00.000Z",
    "outputs": [
      {
        "outputType": "single_label",
        "value": { "paths": [["positive"]] },
        "bypassed": false,
        "bypassReason": ""
      }
    ],
    "changeableAfterSubmission": true,
    "lock": "in_review"
  }
}
```

（省略題目的其他欄位。）

### 欄位遮蔽

| 欄位                                                   | 誰看不到 | 遮蔽後的值                   |
| :----------------------------------------------------- | :------- | :--------------------------- |
| 審核員是誰、決策、理由、修正值、什麼時候、審過幾次     | 標記員   | 不在回應裡                   |
| 試標的單位已經定稿、有沒有爭議                         | 標記員   | `lock` 一律是 `in_review`    |
| 有沒有審核員、有沒有人接手、有沒有打開、有沒有決策草稿 | 標記員   | 不在回應裡，`lock` 是 `null` |

測試集答案隔離：`lock` 只來自審核的狀態與回合，不看答案或切分。

### 錯誤

不變。

## updateAnnotationDraft

- **Method / Path**：`PUT …/{datasetItemId}/annotation-draft`
- **模組（tag）**：`task`
- **角色**：不變

請求與回應不變；多的錯誤見[§錯誤](#錯誤)。

## updateAnnotationSubmission

- **Method / Path**：`PUT …/{datasetItemId}/annotation-submission`
- **模組（tag）**：`task`
- **角色**：不變

請求與回應的欄位不變。找 `nextItemId` 變快，結果的規則不變。**內容和存著的已送出那一份相同時仍是 `200`**，鎖住了也一樣：沒有寫入，`savedAt`、`revision` 是原本的，`nextItemId` 照現在的情況。沒收到回應再送一次、沒改過就按送出，都是這一種。

## 錯誤

拒絕時什麼都沒有寫入，也沒有歷程事件，`data` 是 `null`，`errors` 是 `null`。訊息是固定的字，不說是誰、什麼時候與結果。

| HTTP | `code`                 | 觸發條件                                         | 畫面                                                           |
| :--- | :--------------------- | :----------------------------------------------- | :------------------------------------------------------------- |
| 409  | `ANNOTATION_FINALIZED` | 正式標記的那一筆已定稿：存草稿，或送出不同的內容 | 重讀那一筆，改看已送出的那一份，說明已定稿與最後的修改沒有存入 |
| 409  | `ANNOTATION_IN_REVIEW` | 審核員送出過審核，不是上一列：同上               | 同上，說明是審核中                                             |

兩個寫入的 `409` 只回第一個成立的：

1. `ANNOTATION_FINALIZED`
2. `ANNOTATION_ROUND_CLOSED`
3. `ANNOTATION_IN_REVIEW`
4. `ANNOTATION_SUBMISSION_FINAL`
5. `ANNOTATION_ALREADY_SUBMITTED`（只有存草稿）
6. `ANNOTATION_VERSION_CONFLICT`

不是自己的那一筆仍是 `404`，先於全部；作答不符合設定仍是 `400`，也先於它們，因為那是交易之前的檢查。畫面送出之前自己會查，正常不會兩種同時發生。

## 一定不會出現的

三個端點的本文、標頭、錯誤與 log，以及外框、左欄與標記清單。怎麼證明見 `system-design.md` §測試。

| 內容                                     |
| :--------------------------------------- |
| 審核員、仲裁者或裁定的人是誰，包含識別碼 |
| 決策、理由、修正值、爭議或仲裁的字樣     |
| 審核的時間、次數、版本                   |
| 試標的單位其實已經定稿                   |
| 標準答案、切分、是不是測試集題目         |
