# API Contract

一個新的寫入，一個既有的讀取多四個欄位，沒有 BREAKING。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。2026-12-28 照 #1228 分支上的 `backend/openapi.json` 對過。路徑、`runType`、授權順序與共用契約同 `annotation-review-unit/api-contract.md`，這裡**只寫不同的地方**。

## 端點總覽

路徑都以 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/review-workspace-units/{unitId}` 開頭。

| Method | Path                           | operationId              | 模組（tag） | 角色                                         | 異動                                                |
| :----- | :----------------------------- | :----------------------- | :---------- | :------------------------------------------- | :-------------------------------------------------- |
| PUT    | `…/{unitId}/review-submission` | `updateReviewSubmission` | `task`      | 審核員，單位歸他；待審，或是自己審過而爭議中 | 新增                                                |
| GET    | `…/{unitId}`                   | `getReviewWorkspaceUnit` | `task`      | 不變                                         | 多 `reviewRevision`、`review`、`route`、`finalCard` |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                        | 異動 | 摘要                           |
| :--------------------------- | :------------------------ | :--- | :----------------------------- |
| `error-codes.mdx`            | §送出審核（規劃中）       | 新增 | 三個新的碼；沿用兩個 #1228 的  |
| `endpoint-authorization.mdx` | §送出審核的端點（規劃中） | 新增 | 一列；讀單位多給什麼；答案：無 |
| 兩份                         | §決策紀錄                 | 新增 | 各一列，標為規劃               |

## updateReviewSubmission

- **Method / Path**：`PUT …/{unitId}/review-submission`
- **模組（tag）**：`task`
- **角色**：審核員

送出這個單位的整份審核。第一次送出與修改自己的審核是同一個端點。

### Request

path、`runType` 與 CSRF 同 #1228。body（`ReviewSubmissionRequest`），授權之後才讀，最多 5 MiB：

| 位置 | 欄位                                          | 型別                                   | 必填          | 驗證                                                                                 |
| :--- | :-------------------------------------------- | :------------------------------------- | :------------ | :----------------------------------------------------------------------------------- |
| body | `answerRevision`                              | string                                 | 是            | 畫面上那一份快照的 `answer.revision` 原樣送回，不是最後一次重讀到的；至多 128 個字元 |
| body | `reviewRevision`                              | string                                 | 是            | 讀到的 `reviewRevision` 原樣送回，至多 128 個字元                                    |
| body | `startedAt`                                   | string（ISO 8601，帶時區）             | 是            | 這一次開啟的起算時間，規則同 #1317                                                   |
| body | `leadTimeMs`                                  | integer                                | 是，可 `null` | 累計的毫秒；不合理時記成未知，不拒絕                                                 |
| body | `outputs`                                     | array                                  | 是            | 外框的每一種輸出類型恰好一項；缺、重複或不認得是 `422`                               |
| body | `outputs[].outputType`                        | string                                 | 是            |                                                                                      |
| body | `outputs[].decision`                          | `"accept"` \| `"modify"` \| `"bypass"` | 是，可 `null` | `null` 是還沒決策，回 `400`                                                          |
| body | `outputs[].reason`                            | string                                 | 是            | 至多 500 個字元；`accept` 時平台存空字串                                             |
| body | `outputs[].value`、`bypassed`、`bypassReason` | 同 #1317 的一筆作答                    | 是            | **畫面上現在的答案**，沒有改也要送                                                   |

不必說有沒有改過：平台自己比。順序不必照設定。答案、決策、修正內容與 `answerRevision` 是同一份快照（#1228 §一個單位在畫面上是一份快照）。

```json
{
  "answerRevision": "77ac…",
  "reviewRevision": "0",
  "startedAt": "2026-12-23T03:10:00.000Z",
  "leadTimeMs": 42000,
  "outputs": [
    {
      "outputType": "single_label",
      "decision": "modify",
      "reason": "語氣是反諷",
      "value": { "paths": [["negative"]] },
      "bypassed": false,
      "bypassReason": ""
    }
  ]
}
```

### Response

`200`，`ReviewSubmissionData`：

| 欄位         | 型別                          | nullable | 說明                                                                    |
| :----------- | :---------------------------- | :------- | :---------------------------------------------------------------------- |
| `state`      | `"finalized"` \| `"disputed"` | 否       | 這個單位現在的狀態。`finalized` 時停在原單位並重讀它；`disputed` 時前進 |
| `actionable` | `ReviewActionableData`        | 否       | 見下                                                                    |

`ReviewActionableData`：

| 欄位         | 型別                                                          | nullable | 說明                                                                      |
| :----------- | :------------------------------------------------------------ | :------- | :------------------------------------------------------------------------ |
| `count`      | integer                                                       | 否       | 這個階段裡他還有幾個可處理的單位                                          |
| `hasBlocked` | boolean                                                       | 否       | 有沒有因為自己還沒送出標記而不能審的。`count` 是 0 時用它決定顯示哪一句   |
| `next`       | `{ unitId, datasetItemId, annotatorId }`，都是 string（UUID） | 是       | 優先序最高的那一個，可能排在目前這一筆之前。`null` 恰好在 `count` 是 0 時 |

```json
{
  "state": "disputed",
  "actionable": {
    "count": 3,
    "hasBlocked": false,
    "next": {
      "unitId": "a91e4d07-3c2b-4f58-8e60-1b7d9c5f2a34",
      "datasetItemId": "1d7b0f3e-6a52-4c1d-8e0f-52b9f7c4a610",
      "annotatorId": "0d6e1c92-58b7-4f3a-8c04-a9e2b7d51f60"
    }
  }
}
```

- 不說有幾個爭議項，也不說回合有沒有結束
- **內容和最近一次送出的相同**：`200`，沒有寫入，`state` 是現在的，`actionable` 重算，不看 `reviewRevision`。讓回合結束的那一次重送也一樣

### 欄位遮蔽

回應只有狀態與他自己的單位，沒有姓名、答案、決策或理由。測試集答案隔離：無，不讀標準答案與切分。

### 錯誤

[§錯誤](#錯誤)。

## getReviewWorkspaceUnit

- **Method / Path**：`GET …/{unitId}`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

多四個欄位，其他不變；`branch` 是 `own_dispute` 時 `entities` 也有內容。

| 欄位               | 型別                      | nullable | 說明                                                                                                                                  |
| :----------------- | :------------------------ | :------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| `reviewRevision`   | string                    | 是       | 送出時送回的記號，不解釋。只在 `reviewable`、`own_dispute` 有                                                                         |
| `review`           | `OwnReviewData`           | 是       | **他自己的帳號**最近一次送出的審核，而且單位還沒定稿。離冊或重新加入的人也有                                                          |
| `review.outputs[]` | 每種輸出類型一項          | 否       | `outputType`、`decision`、`reason`、`value`、`bypassed`、`bypassReason`，平台存下的那一份                                             |
| `route`            | `"direct"` \| `"revised"` | 是       | 已定稿時走過的路：一次就通過、改過自己的審核才通過。其他狀態，或不是審核員自己定稿的，是 `null`。之後會多別的值，畫面不認得時不標路線 |
| `finalCard`        | `ReviewFinalCardData`     | 是       | 只在 `finalized` 有                                                                                                                   |

`branch` 是 `own_dispute` 就可以修改；按「修改我的審核」不必再問平台。

`ReviewFinalCardData`：

| 欄位                                      | 型別                                   | nullable | 說明                                                                                                        |
| :---------------------------------------- | :------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------- |
| `conflicts`                               | array                                  | 否       | 曾經有爭議的項目各一列，依輸出類型、差異的順序。`direct` 時是空的。有任何一列時，畫面才出現「標記員原答案」 |
| `conflicts[].outputType`                  | string                                 | 否       |                                                                                                             |
| `conflicts[].item`                        | 同 `AnswerValue`，只有那一項           | 是       | 是哪一項。`null`：整個輸出類型一項；或那一項只有別的審核員加過，不說是什麼（見[§欄位遮蔽](#欄位遮蔽-1)）    |
| `conflicts[].steps`                       | array                                  | 否       | 依時間                                                                                                      |
| `conflicts[].steps[].role`                | `"annotator"` \| `"reviewer"`          | 否       | 之後會多別的值                                                                                              |
| `conflicts[].steps[].name`、`deletedCode` | string                                 | 是       | 恰好一個有值                                                                                                |
| `conflicts[].steps[].at`                  | string（ISO 8601）                     | 否       |                                                                                                             |
| `conflicts[].steps[].decision`            | `"accept"` \| `"modify"` \| `"bypass"` | 是       | 標記員那一步是 `null`                                                                                       |
| `remaining`                               | `{ count, hasBlocked }`                | 否       | 同 `ReviewActionableData` 的兩個欄位；每次讀都重算                                                          |

最終結果現在就是 `answer.outputs`：這兩條路定案的都是標記員的答案。

```json
{
  "state": "finalized",
  "branch": "finalized",
  "reviewRevision": null,
  "review": null,
  "route": "revised",
  "finalCard": {
    "conflicts": [
      {
        "outputType": "single_label",
        "item": { "paths": [["positive"]] },
        "steps": [
          {
            "role": "annotator",
            "name": "王小明",
            "deletedCode": null,
            "at": "2026-12-23T03:12:00.000Z",
            "decision": null
          },
          {
            "role": "reviewer",
            "name": "李小華",
            "deletedCode": null,
            "at": "2026-12-23T05:00:00.000Z",
            "decision": "modify"
          },
          {
            "role": "reviewer",
            "name": "李小華",
            "deletedCode": null,
            "at": "2026-12-23T05:20:00.000Z",
            "decision": "accept"
          }
        ]
      }
    ],
    "remaining": { "count": 0, "hasBlocked": false }
  }
}
```

（省略既有的欄位。）

### 欄位遮蔽

| 欄位                             | 誰看不到                 | 遮蔽後的值                                                     |
| :------------------------------- | :----------------------- | :------------------------------------------------------------- |
| 決策、理由、修正值，單位爭議中   | 送出的那個人以外的每個人 | `review` 是 `null`，和沒有人送過審核時相同；`state` 仍是爭議中 |
| 理由，單位已定稿                 | 每個人                   | 不在 `finalCard` 裡                                            |
| 審核員改過的值，單位已定稿       | 不是審這個單位的人       | 不在 `finalCard` 裡；標記員那一側沒有的項目，`item` 是 `null`  |
| 送出過幾次、什麼時候，單位爭議中 | 別人                     | 不在回應裡                                                     |
| 全部內容                         | 自己還沒送出同一筆的人   | `409`                                                          |
| 操作者的 Email 與帳號識別碼      | 每個人                   | 不在回應裡                                                     |

測試集答案隔離：四個欄位只來自標記員與審核員自己寫的內容，沒有標準答案、切分或遮蔽的記號。

### 錯誤

不變。

## 錯誤

拒絕時什麼都沒有寫入，決策草稿也不動，`data` 是 `null`。全部的拒絕在拿任何鎖之前就先判斷，所以被拒絕的人不必等別人的寫入；鎖住之後再查一次。`404` 與既有的碼同 #1228。同時成立時照 `system-design.md` §一、只讀 的順序：自己還沒送出 → 不歸他 → 形狀 → 答案改過 → （內容相同就是 `200`）→ 別的視窗送過 → 不能審 → 內容有問題。

| HTTP | `code`                         | 觸發條件                                                                       | 畫面                                                                                                                     |
| :--- | :----------------------------- | :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| 413  | `ANNOTATION_REQUEST_TOO_LARGE` | body 超過 5 MiB                                                                | 同 #1317                                                                                                                 |
| 409  | `REVIEW_OWN_ITEM_PENDING`      | 自己也被指派標記這一筆，還沒送出                                               | 導回清單並說明；**唯一會離開這一頁的**                                                                                   |
| 409  | `REVIEW_ANSWER_CHANGED`        | 標記員又送出過，答案不是他看的那一版                                           | 留在原地，顯示規格 S409 (1) 的句子；內容留著                                                                             |
| 400  | `REVIEW_INVALID`               | 還沒決策、答案是空的、選了修正而沒有改，或改過的答案不合設定                   | 指名 `errors` 裡的全部輸出類型                                                                                           |
| 409  | `REVIEW_SUBMISSION_CONFLICT`   | 他自己在別的視窗送出過不同的內容；或那一次執行不再進行、資料庫放棄了同時的寫入 | 重讀單位。`reviewRevision` 變了：換成現在的樣子並通知，丟掉這個視窗的內容。沒有變：自動再送一次，再失敗就照 `500` 那一列 |
| 409  | `REVIEW_UNIT_NOT_REVIEWABLE`   | 不歸他了、不在名冊上、已定稿                                                   | 同 #1228：重讀並照新的 `branch` 畫                                                                                       |
| 422  | `VALIDATION_FAILED`            | body 的形狀；少一種、重複或不認得的輸出類型；理由超過 500 字                   | 當成平台出錯                                                                                                             |
| 500  | `INTERNAL_ERROR`               | 平台出錯，**不確定有沒有成立**                                                 | 說明沒有確認送出，可以再按一次；內容相同就是重送                                                                         |

### `REVIEW_INVALID` 的 `errors`

`location` 是 `body`；`field` 是 `outputs.{第幾項}`，依請求的順序。一次列出全部，不遇到第一個就停：

| `code`              | 意思                                                 |
| :------------------ | :--------------------------------------------------- |
| `decision_required` | 還沒決策                                             |
| `answer_required`   | 選了通過或修正，而答案是空的                         |
| `answer_unchanged`  | 選了修正，而答案沒有改                               |
| 其他                | #1317 的 `ANNOTATION_INVALID` 那一組，位置寫到哪一筆 |

畫面一次只說一句，先後是：還沒決策、答案是空的、沒有改。`errors` 不含送來的值、標籤或題目的文字。

## 一定不會出現的

兩個端點的本文、標頭、錯誤與 log 都適用。怎麼證明見 `system-design.md` §測試。

| 內容                                             |
| :----------------------------------------------- |
| 標準答案、切分、是不是測試集題目                 |
| 別人還沒定稿的審核內容，或別人還沒送出的決策     |
| 送出審核讓回合結束了                             |
| 決策、理由與答案出現在 log                       |
| 標記員的任何回應因為審核的**結果**而不同（試標） |
| 標記員的任務卡因為有人送出審核而換位置           |

## 給後面的單

Python 介面，只在 `task` 模組內用：

```python
# review_outcome.py
def review_outcome(sent: Sequence[SentDecision], annotator: Sequence[Output], rules: AnswerRules, item: AnsweredItem) -> ReviewOutcome: ...

# repository/reviewer_share.py
async def remaining(self, viewer: ReviewViewer, run_id: UUID) -> Remaining: ...
async def next_actionable(self, viewer: ReviewViewer, task_id: UUID, run_id: UUID) -> ReviewUnitRow | None: ...

# service/review_events.py；commit 之後，至少一次，不得丟例外
async def after_all_reviewed(task_id: UUID, run_id: UUID, membership_id: UUID) -> None: ...
```
