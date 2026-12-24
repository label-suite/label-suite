# API Contract

兩個新的寫入，兩個既有的讀取各多一個欄位，沒有 BREAKING。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。路徑、`runType`、授權順序與 #1279、#778 的讀取相同，這裡只寫不同的地方。

## 端點總覽

| Method | Path                                                                                                                | operationId                  | 模組（tag） | 角色                   | 異動                           |
| :----- | :------------------------------------------------------------------------------------------------------------------ | :--------------------------- | :---------- | :--------------------- | :----------------------------- |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-draft`      | `updateAnnotationDraft`      | `task`      | 標記員，那一筆是自己的 | 新增                           |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-submission` | `updateAnnotationSubmission` | `task`      | 同上                   | 新增                           |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`                                             | `getAnnotationWorkspace`     | `task`      | 同上                   | 多 `outputTypes[].answerRules` |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}`                       | `getAnnotationWorkspaceItem` | `task`      | 同上                   | 多 `answer`                    |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                              | 異動 | 摘要                                     |
| :--------------------------- | :------------------------------ | :--- | :--------------------------------------- |
| `error-codes.mdx`            | §標記作答的寫入（規劃中）       | 新增 | 六個新的碼                               |
| `endpoint-authorization.mdx` | §儲存草稿與送出的端點（規劃中） | 新增 | 兩個寫入；讀題目多給自己的作答；答案：無 |
| 兩份                         | §決策紀錄                       | 新增 | 各一列，標為規劃                         |

## 共用契約

- envelope、cookie 身分、`Cache-Control: private, no-store` 沿用現況。寫入帶 CSRF 標頭。沒有 `Idempotency-Key`：重送以內容判斷。
- 語言照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。畫面只看 `code`，用自己語言檔的字。
- 使用者寫的字原樣存、原樣回，畫面一律當純文字。
- 位置的單位是 **Unicode 碼位**，`end` 不含在內。

### 一筆作答

`outputs[]` 的一項（`AnnotationOutputData`）。四個鍵都必填，未知欄位回 `422`。

| 欄位           | 型別         | nullable | 說明                                   |
| :------------- | :----------- | :------- | :------------------------------------- |
| `outputType`   | string       | 否       | 外框 `outputTypes[].key` 的一項        |
| `value`        | 下表五種之一 | 是       | `null`：勾了無法判定，或草稿裡還沒作答 |
| `bypassed`     | boolean      | 否       | 勾了時 `value` 必須是 `null`           |
| `bypassReason` | string       | 否       | 最多 500 個字元。沒勾時是空字串        |

| 形狀 | `value`                                                                                              |
| :--- | :--------------------------------------------------------------------------------------------------- |
| 標籤 | `{ "paths": string[][] }`                                                                            |
| 評分 | `{ "scores": { "dimension": string, "value": number }[] }`，至少一筆；一個都沒填時 `value` 是 `null` |
| 範圍 | `{ "spans": Mark[] }`，`Mark` 是 `{ text, label, start, end, segment, utterance }`                   |
| 關係 | `{ "triples": { "subject": Mark, "relation": Mark, "object": Mark, "type": string }[] }`             |
| 文字 | `{ "text": string }`                                                                                 |

- 哪一種輸出類型用哪一種形狀、每個鍵什麼時候有，照資料表字典 `annotation_record` §`answer_payload` 的結構。沒有的鍵**不放**，不寫 `null`；例如沒選關係類型就沒有 `type`。
- `utterance` 是第幾則發言，從 1 起算，只有輸入是對話串時才有。#1318 之前對話串還不能圈選，所以現在送來一律拒絕：不是對話串是 `segment_missing`，是對話串是 `not_answerable_yet`。
- API 的 `outputType`、`bypassReason` 對到存著的 `kind`、`bypass_reason`；其他鍵同名。

## updateAnnotationDraft

- **Method / Path**：`PUT …/annotation-workspace-items/{datasetItemId}/annotation-draft`
- **模組（tag）**：`task`
- **角色**：標記員，那一筆現在在自己那一份裡

把整筆作答存成草稿，取代之前存的那一份。

### Request

path 與 query 的 `runType` 同 #1279。body（`AnnotationWriteRequest`，兩個寫入共用），最多 5 MiB：

| 欄位         | 型別                       | 必填          | 驗證                                                                     |
| :----------- | :------------------------- | :------------ | :----------------------------------------------------------------------- |
| `revision`   | string                     | 是            | 讀到的 `answer.revision` 原樣送回。最多 128 個字元；看不懂的字串回 `422` |
| `startedAt`  | string（ISO 8601，帶時區） | 是            | 這一次開啟的起算時間，換算成平台的時鐘。同一次開啟的每次寫入送同一個值   |
| `leadTimeMs` | integer                    | 是，可 `null` | 累計的毫秒；量不到送 `null`。不合理的值不會被拒絕，記成未知              |
| `outputs`    | `AnnotationOutputData[]`   | 是            | 外框的每一種輸出類型恰好一項，**順序同外框的 `outputTypes`**             |

沒作答的那一種（清空的也一樣）：`{ "outputType": "…", "value": null, "bypassed": false, "bypassReason": "" }`。

```json
{
  "revision": "b1f0…:-:0",
  "startedAt": "2026-12-23T03:10:00.000Z",
  "leadTimeMs": 42000,
  "outputs": [
    {
      "outputType": "single_label",
      "value": { "paths": [["positive"]] },
      "bypassed": false,
      "bypassReason": ""
    },
    { "outputType": "single_dimension", "value": null, "bypassed": false, "bypassReason": "" }
  ]
}
```

### Response

`200`，`AnnotationWriteData`：

| 欄位       | 型別                       | nullable | 說明                   |
| :--------- | :------------------------- | :------- | :--------------------- |
| `status`   | `"saved"` \| `"submitted"` | 否       | 這裡一定是 `"saved"`   |
| `savedAt`  | string（ISO 8601）         | 否       | 最近一次真的寫入的時間 |
| `revision` | string                     | 否       | 下一次寫入要送的記號   |

內容和存著的相同時也是 `200`，三個值都是原本的，沒有寫入。回應不說「這次沒有寫」。

### 欄位遮蔽

| 欄位                     | 誰看不到 | 遮蔽後的值             |
| :----------------------- | :------- | :--------------------- |
| 起算時間、耗時           | 標記員   | 任何回應都沒有         |
| 第一次送出的時間、第幾版 | 標記員   | 不在回應裡；記號不解釋 |

測試集答案隔離：無。沒有答案、切分或計分，不說答對答錯，也不說這一筆不計分。

### 錯誤

[§錯誤](#錯誤-2)。

## updateAnnotationSubmission

- **Method / Path**：`PUT …/annotation-workspace-items/{datasetItemId}/annotation-submission`
- **模組（tag）**：`task`
- **角色**：同上

把整筆作答送出。已經送出、審核員還沒送出審核的那一筆，可以改過再送；從第一次送出到現在，在這個任務有過啟用中的審核員或專案負責人角色的人不行，只有內容相同的重送照成功處理。

### Request

同 `updateAnnotationDraft`。每一種輸出都要有作答，或勾了無法判定並有理由。

### Response

`200`，`AnnotationSubmissionData`：上面三個欄位（`status` 是 `"submitted"`），加上：

| 欄位         | 型別           | nullable | 說明                                                                                  |
| :----------- | :------------- | :------- | :------------------------------------------------------------------------------------ |
| `nextItemId` | string（UUID） | 是       | 自己那一份裡，依清單順序往後第一筆還沒送出的；到尾端從頭找。`null` 是全部送完，回清單 |

```json
{
  "status": "submitted",
  "savedAt": "2026-12-23T03:12:00.000Z",
  "revision": "b1f0…:77ac…:2",
  "nextItemId": "c25f8d90-3b1e-47a6-9d04-e6f2a81b7c35"
}
```

同內容重送：`savedAt`、`revision` 是原本的，`nextItemId` 依現在的情況重算。

### 欄位遮蔽

同上。`nextItemId` 只會是自己的。測試集答案隔離：無。

### 錯誤

[§錯誤](#錯誤-2)。

## getAnnotationWorkspace

- **Method / Path**：`GET …/annotation-workspace`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

`outputTypes[]` 的每一項多 `answerRules`，其他不變。平台檢查作答用的是登錄的欄位，不是「第一個這種欄位」；瀏覽器照同樣的登錄判斷，兩邊才會一致。六個都一定有：

| 欄位                | 型別    | nullable | 說明                                                          |
| :------------------ | :------ | :------- | :------------------------------------------------------------ |
| `maxPaths`          | integer | 是       | 最多幾個標籤。`null`：由 `selectionSetting` 決定，或不限      |
| `positionsRequired` | boolean | 否       | 圈選的每一筆是不是一定要有位置                                |
| `overlapSetting`    | string  | 是       | 哪一個設定說範圍能不能相交。`null`：一律不能                  |
| `labelSetting`      | string  | 是       | 標籤或關係類型的選項在哪一個設定。`null`：沒有選項，也就不收  |
| `lengthSetting`     | string  | 是       | 字數上限在哪一個設定。`null`：不限                            |
| `selectionSetting`  | string  | 是       | 最多可選幾個在哪一個設定；值是 0 就不限。`null`：沒有這個設定 |

`*Setting` 的值都是同一項 `fields[].key` 的一個。評分的維度與範圍不必另外指明：宣告為 `dimension`、`dimension_list` 的欄位全部都算。

### 欄位遮蔽

不變；登錄的內容和任務、資料集與答案無關。測試集答案隔離：無。

### 錯誤

不變。

## getAnnotationWorkspaceItem

- **Method / Path**：`GET …/annotation-workspace-items/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

多一個欄位，其他不變：

| 欄位                               | 型別                                      | nullable | 說明                                                                                                                                |
| :--------------------------------- | :---------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| `answer.revision`                  | string                                    | 否       | 沒有紀錄時也有                                                                                                                      |
| `answer.status`                    | `"pending"` \| `"saved"` \| `"submitted"` | 否       | 和左欄同一個意思                                                                                                                    |
| `answer.savedAt`                   | string（ISO 8601）                        | 是       | 最近一次寫入；`pending` 時 `null`                                                                                                   |
| `answer.outputs`                   | `AnnotationOutputData[]`                  | 是       | 依設定的順序；`pending` 時 `null`                                                                                                   |
| `answer.changeableAfterSubmission` | boolean                                   | 否       | 還沒送出時：送出之後還能不能改。已送出時：現在還能不能改。`false` 是因為**他自己**在這個任務也負責審核或管理（規格 04-02 第 14 條） |

- 打開一筆時畫面依序用：還沒儲存的內容、`answer.outputs`、`prefills`
- `outputs` 不是 `null` 時整筆照它，**不帶入 `prefills`**；空的那一種就是空的。
- 存著的內容不重新檢查，照原樣給；位置超出題目時由畫面標出來並擋送出。
- 接手的人看到的是 `pending`，不說之前有人作答過。
- `changeableAfterSubmission` 每次讀都重算：角色中途加上或結束都會變。它是 `false` 而 `status` 不是 `submitted` 時，照常作答、照常存，只多一行說明；是 `submitted` 時兩顆按鈕停用、作答唯讀。只看他自己的成員資格，不說是哪一個角色、什麼時候，也不說有沒有別人作答或審核。回合結束與審核中**不影響它**，由 #1319 另給

### 欄位遮蔽

| 欄位                             | 誰看不到 | 遮蔽後的值                                             |
| :------------------------------- | :------- | :----------------------------------------------------- |
| 別人的、已作廢的作答             | 標記員   | `answer` 是 `pending` 的樣子；不是自己的那一筆是 `404` |
| 起算時間、耗時、第一次送出的時間 | 標記員   | 不在回應裡                                             |

測試集答案隔離：`answer` 只有他自己寫的內容。

### 錯誤

不變。

## 錯誤

兩個寫入相同，除了標明的。拒絕時什麼都沒有寫入，`data` 是 `null`。

| HTTP | `code`                         | 觸發條件                                                                                                                   | 畫面                                                                                                                                                                                           |
| :--- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `ANNOTATION_INVALID`           | 作答不符合設定、題目，或送出時還沒完成；`errors` 列出**每一個**                                                            | 標出每一塊，焦點到第一塊                                                                                                                                                                       |
| 401  | `AUTH_REQUIRED`                | 未登入或登入失效                                                                                                           | 既有的做法                                                                                                                                                                                     |
| 403  | `CSRF_FAILED`                  | 沒有或不符的 CSRF 標頭                                                                                                     | 既有的做法                                                                                                                                                                                     |
| 403  | `PERMISSION_DENIED`            | 平台關掉標記員那一格                                                                                                       | 無權限的畫面                                                                                                                                                                                   |
| 404  | `NOT_FOUND`                    | 任務看不到、角色不再有效；那一筆不存在、不是自己的、改派、被排除、別的回合、記號屬於上一輪、格式不對。逐字相同，先於 `400` | 帶著這一筆重讀外框：外框也 `404` 就是「找不到這個任務」。`currentItem` 仍是這一筆（上一輪的記號）：清掉它沒存的內容、留在這一筆、重讀。不是：到 `currentItem`。兩種都說 `剛才的內容沒有存入。` |
| 409  | `ANNOTATION_VERSION_CONFLICT`  | 內容不同，而記號不是現在的                                                                                                 | 留在原地，版本衝突的那一句                                                                                                                                                                     |
| 409  | `ANNOTATION_ROUND_CLOSED`      | 這一回合不再進行，新的還沒開始                                                                                             | `這一回合已經結束，不能再修改或送出。`                                                                                                                                                         |
| 409  | `ANNOTATION_SUBMISSION_FINAL`  | 那一筆已經送出，而他在這個任務也負責審核或管理：存草稿，或送出不同的內容。先於下一列與版本衝突                             | 說 `剛才的內容沒有存入。`，重讀那一筆並清掉沒存的內容                                                                                                                                          |
| 409  | `ANNOTATION_ALREADY_SUBMITTED` | **只有存草稿**：那一筆已經送出                                                                                             | 重讀那一筆                                                                                                                                                                                     |
| 413  | `ANNOTATION_REQUEST_TOO_LARGE` | body 超過 5 MiB                                                                                                            | 說明內容太大，沒有存入                                                                                                                                                                         |
| 422  | `VALIDATION_FAILED`            | 缺欄位、型別不對、未知欄位、含 NUL、單獨的代理字元、起算時間沒有時區、`runType` 或記號不合法                               | 一般的錯誤；正常的畫面不會發生                                                                                                                                                                 |
| 500  | `INTERNAL_ERROR`               | 平台出錯；**不確定有沒有存入**                                                                                             | 說明沒有確認存入，可以再按一次；網路中斷也一樣                                                                                                                                                 |

`500` 或網路中斷之後，再按一次不算版本衝突（S407）。內容沒再改過時直接再送就好；改過、或中間去看過別筆的話，畫面先重讀那一筆：`answer.outputs` 和上次送的相同，就改用新的 `revision` 再送。

### `ANNOTATION_INVALID` 的 `errors`

`location` 一律是 `body`。`field` 是位置：`outputs.{第幾項}`，再接 `value.{paths,scores,spans,triples}.{第幾筆}`、`bypassReason` 或 `outputType`，從 0 起算，順序是**請求裡的順序**；整筆的問題是 `outputs`。`code`：

| `code`                                            | 意思                                                                   |
| :------------------------------------------------ | :--------------------------------------------------------------------- |
| `settings_incomplete`                             | 任務設定不完整，沒有可作答的項目                                       |
| `invalid_shape`、`duplicate`                      | 形狀不對，或少了某一種輸出、順序和設定不同；同一種輸出或同一筆出現兩次 |
| `required`                                        | 還沒作答（只有送出）                                                   |
| `bypass_not_allowed`                              | 這一種不允許無法判定                                                   |
| `bypass_reason_required`                          | 沒有理由（只有送出）                                                   |
| `unknown_option`、`too_many`                      | 輸出類型、標籤、關係類型或維度不在設定裡；超過最多可選                 |
| `out_of_range`、`too_long`                        | 分數超出範圍；字數超過上限                                             |
| `segment_missing`、`out_of_text`、`text_mismatch` | 記的段落不存在；位置超出那一段；文字和位置不一致                       |
| `overlap`                                         | 範圍相交                                                               |
| `input_missing`                                   | 題目缺了一段內容，`field` 是 `outputs`（只有送出）                     |
| `not_answerable_yet`                              | 要在對話串上標記，還不能作答                                           |

`message` 是固定的英文。前五類中的 `invalid_shape`、`duplicate`、`required`、`bypass_reason_required`，以及輸出類型與維度的 `unknown_option`，來自 #774 的 `check_answer_payload`，位置用請求的鍵名：`kind` 換成 `outputType`、`bypass_reason` 換成 `bypassReason`。**`errors` 不含**送來的值、標籤與維度的名稱、設定的範圍、題目的文字或欄位名稱；畫面自己有這些。實體的無法判定缺理由時，只列實體那一項。

```json
{
  "success": false,
  "code": "ANNOTATION_INVALID",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "outputs.0.bypassReason",
      "code": "bypass_reason_required",
      "message": "A reason is required"
    },
    {
      "location": "body",
      "field": "outputs.1",
      "code": "required",
      "message": "Is not answered yet"
    }
  ]
}
```

（省略外層的 `message`、`timestamp`、`traceId`。）

## 一定不會出現的

三個端點的本文、標頭、錯誤與 log 都適用。

| 內容                             | 怎麼證明                                                                       |
| :------------------------------- | :----------------------------------------------------------------------------- |
| 標準答案、切分、是不是測試集題目 | 只差受保護部分的兩份資料集，成功與每一種拒絕逐字相同；比對另有一定要失敗的反例 |
| 為什麼不是自己的                 | `404` 的每一種原因各送一次，逐字相同                                           |
| 他為什麼不能再改                 | `409` 只有「這一筆已經送出，不能再改」；別人有沒有作答或審核過，回應都逐字相同 |
| 別的分頁或別人存了什麼           | 版本衝突只有錯誤碼                                                             |
| 作答與理由出現在 log             | 內容帶記號，log 裡找不到                                                       |
