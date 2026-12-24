# API Contract

一個讀取的回應改變，兩個寫入的請求與回應形狀不變、只換一個規則代碼。沒有新端點。設計與理由見 `system-design.md`。沒寫到的都和 `annotation-answering`、`annotation-submission` 的契約相同。

## 端點總覽

| Method | Path                                                                                                                | operationId                  | 模組（tag） | 角色                   | 異動                                                                      |
| :----- | :------------------------------------------------------------------------------------------------------------------ | :--------------------------- | :---------- | :--------------------- | :------------------------------------------------------------------------ |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}`                       | `getAnnotationWorkspaceItem` | `task`      | 標記員，那一筆是自己的 | **BREAKING**：`fields[]` 多 `turns` 與兩種 `format`；預填的起訖可以是空值 |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-draft`      | `updateAnnotationDraft`      | `task`      | 同上                   | 對話串的位置開始收；`not_markable` 取代 `not_answerable_yet`              |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-submission` | `updateAnnotationSubmission` | `task`      | 同上                   | 同上                                                                      |

BREAKING 只影響標記工作區這一頁，同一張單一起改；沒有別的使用者。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                  | 異動 | 摘要                                                  |
| :--------------------------- | :------------------ | :--- | :---------------------------------------------------- |
| `error-codes.mdx`            | §task 的標記作答    | 修改 | 規劃中的一條：規則代碼 `not_markable`；沒有新的錯誤碼 |
| `endpoint-authorization.mdx` | §規劃中的端點與異動 | 修改 | 讀題目的回應多了什麼、哪些不給；放行不變；答案：無    |
| 兩份                         | §決策紀錄           | 新增 | 各一列，標為規劃                                      |

## 共用契約

- envelope、cookie 身分、CSRF、`Cache-Control: private, no-store` 與授權順序不變
- 語言與 `Content-Language` 照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)；題目與作答是資料，原樣給，不翻譯
- 位置的單位是 Unicode 碼位，`end` 不含在內；對話串從那一則文字的開頭算

## getAnnotationWorkspaceItem

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：標記員，而且那一筆現在在自己那一份裡

### Request

不變。

### Response

`fields[]`（`ItemFieldData`），`name`、`role` 不變：

| 欄位     | 型別                                               | nullable | 說明                                                                                 |
| :------- | :------------------------------------------------- | :------- | :----------------------------------------------------------------------------------- |
| `format` | `"text"` \| `"json"` \| `"turns"` \| `"raw_turns"` | 否       | 見下表。背景參考只有前兩種                                                           |
| `text`   | string                                             | 否       | `turns` 時是空字串；其他照舊是全文                                                   |
| `turns`  | `ItemTurnData[]`                                   | 是       | 只有 `format` 是 `turns` 時有；其他一律 `null`。**空陣列**：有發言，但一則文字都沒有 |

| `format`    | 意思                                                                     | 畫面                                                                   |
| :---------- | :----------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| `text`      | 一段文字；沒有值是空字串                                                 | 照一般文字圈選                                                         |
| `json`      | 物件，或沒有任何物件的清單（清單裡的清單也是）；背景參考的任何清單或物件 | 照那段 JSON 文字圈選。清單裡的清單現在不能圈選，改成可以               |
| `turns`     | 對話串，一則一則；`turns` 是空陣列時一則文字都沒有                       | 在各則裡圈選；空陣列時只寫一次「沒有內容」，沒有字可圈                 |
| `raw_turns` | 至少有一個物件的清單，但任務沒有設定對話串欄位                           | 摺疊的原始內容；要圈選的項目只能勾「無法判定」，它們的預填不帶入也不說 |

`ItemTurnData`，四個欄位一定都在，順序同資料檔，**不截斷、不分頁**：

| 欄位      | 型別   | nullable | 說明                                                                      |
| :-------- | :----- | :------- | :------------------------------------------------------------------------ |
| `text`    | string | 否       | 那一則的全文，數字與布林也當文字；沒有文字是空字串，那一則照樣佔一個順序  |
| `speaker` | string | 是       | 發言者；沒有或只有空白是 `null`；空白照 JavaScript `trim()`，含 `U+FEFF`  |
| `number`  | string | 否       | 畫面上 `#` 後面的編號；資料沒有就是第幾則。**可能重複**，不得拿來認哪一則 |
| `replyTo` | string | 是       | 這一則回應的編號，已經判斷過；`null` 就不縮排、不顯示回應標記             |

只要有一則有文字，每一則都在。一則文字都沒有時是 `"format": "turns", "text": "", "turns": []`；那一欄沒有值時是 `"format": "text", "text": "", "turns": null`，兩者分得開。空陣列時預填的 `utterance` 都是 `null`，作答帶了 `utterance` 是 `segment_missing`；已經存著的作答照原樣讀回。

第幾則是在陣列裡的順序加 1，也就是作答裡的 `utterance`。沒有指到的子欄位不在裡面，回應不說有沒有。

`prefills[].value`，只有兩種形狀多了欄位：

| 位置                                                            | 欄位           | 型別    | nullable | 說明                                                               |
| :-------------------------------------------------------------- | :------------- | :------ | :------- | :----------------------------------------------------------------- |
| `spans` 的一筆（`PrefillSpanData`）                             | `start`、`end` | number  | **是**   | 兩個一起是 `null` 代表資料沒有寫起訖；只在對話串任務的宣告欄位發生 |
|                                                                 | `text`         | string  | 是       | 只有沒有起訖時才有                                                 |
|                                                                 | `utterance`    | integer | 是       | 第幾則，從 1 起算                                                  |
| `triples` 的 `first`、`relation`、`second`（`PrefillPartData`） | `utterance`    | integer | 是       | 同上；沒有 `position` 時也可能有                                   |

- 資料檔寫的是編號，平台換成第幾則。沒有寫、重複、找不到、格式不對，以及題目不是 `turns`，都是 `null`，不分辨
- `segment` 在對話串上沒有意義，照舊原樣給，畫面忽略
- 平台不找位置，也不判斷合不合法；畫面照 `system-design.md` §預填
- 題目是 `text` 時（對話串任務也可能有），`utterance` 一律是 `null`，有起訖的照一般文字帶入，不算「沒有記是哪一則」
- 題目是 `raw_turns` 時，`prefills` 仍然照給；畫面略過要圈選的那幾種，不列錯誤、不計數，取消「無法判定」之後也一樣
- 沒有預填時照舊不說原因，包含以前匯入、認不得沒有起訖的實體的資料集，以及**宣告的欄位就是對話串欄位**：回應只是少了那一項，和其他原因逐字相同

```json
{
  "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
  "fields": [
    {
      "name": "talk",
      "role": "input",
      "format": "turns",
      "text": "",
      "turns": [
        { "text": "這台咖啡機好用嗎？", "speaker": "阿明", "number": "u1", "replyTo": null },
        { "text": "好用，\n但是有點吵。", "speaker": null, "number": "2", "replyTo": "u1" }
      ]
    },
    {
      "name": "background",
      "role": "evidence",
      "format": "text",
      "text": "商品討論串",
      "turns": null
    }
  ],
  "prefills": [
    {
      "outputType": "entity_recognition",
      "value": {
        "shape": "spans",
        "value": [
          {
            "label": "PRODUCT",
            "text": null,
            "segment": null,
            "utterance": 1,
            "start": 2,
            "end": 5
          },
          {
            "label": "ASPECT",
            "text": "吵",
            "segment": null,
            "utterance": null,
            "start": null,
            "end": null
          }
        ]
      }
    }
  ],
  "answer": {
    "revision": "b1f0…:-:0",
    "status": "pending",
    "savedAt": null,
    "outputs": null,
    "changeableAfterSubmission": true
  }
}
```

大小：題目仍是一筆最多 1 MiB 的內容，一則另加約 60 個位元組的欄位名稱。1 MiB、20,000 則時 `fields` 一般約 1.6 MiB、最多約 2.2 MiB，加上 5,000 個存著的標記約 0.4 MiB，整個回應在 5 MiB 以內。更碎的資料沒有上限：只有一則有文字、其他都是很短的元素時，約 524,000 則、30 MiB，照樣給，是接受的風險；一則文字都沒有時不到 1 KB。

### 欄位遮蔽

| 欄位                                                 | 誰看不到 | 遮蔽後的值                                |
| :--------------------------------------------------- | :------- | :---------------------------------------- |
| 發言裡沒有指到的子欄位（名稱、值、有沒有）           | 標記員   | 不在回應裡，也不說有                      |
| 點名的子欄位是物件或清單                             | 標記員   | 和沒有值相同                              |
| 預填寫的發言編號對不到                               | 標記員   | `utterance` 是 `null`，不說重複還是找不到 |
| 輸出、沒有用途、受保護的欄位；宣告的欄位為什麼不能用 | 標記員   | 不變：不在回應裡，也不說有                |

測試集答案隔離：沒有標準答案、切分或測試集的線索。沒有起訖的實體的文字只來自宣告而且用途是輸入或背景參考的欄位，對話串欄位自己除外，否則沒有指到的子欄位會跟著出去。`raw_turns` 給整欄，那一欄在匯入時已經整欄分類為可公開。

### 錯誤

不變：`401`、`403`、`404`（看不到與不是自己的逐字相同）、`422`、`500`。

## updateAnnotationDraft

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-draft`
- **模組（tag）**：`task`
- **角色**：標記員，那一筆現在在自己那一份裡

### Request

形狀不變；`utterance` 本來就在 `Mark` 裡。題目是 `turns` 時：

| 位置 | 欄位                | 型別    | 必填                           | 驗證                                             |
| :--- | :------------------ | :------ | :----------------------------- | :----------------------------------------------- |
| body | `Mark.utterance`    | integer | 有 `start` 時必填              | 1 到則數；沒有 `start` 時可以不放                |
| body | `Mark.start`、`end` | integer | 依那一種的 `positionsRequired` | `end` 不超過那一則的長度                         |
| body | `Mark.text`         | string  | 是                             | 有起訖時逐字等於那一段；沒有起訖時不比對、不修正 |
| body | `Mark.segment`      | integer | 不得有                         | —                                                |

題目不是 `turns` 時不得有 `utterance`。三元組的三個部分各自適用，可以在不同的則。沒有的鍵不放，不寫 `null`。

```json
{
  "outputType": "relation_identification",
  "value": {
    "triples": [
      {
        "subject": { "text": "咖啡機", "label": "PRODUCT", "start": 2, "end": 5, "utterance": 1 },
        "relation": { "text": "有點", "start": 6, "end": 8, "utterance": 2 },
        "object": { "text": "吵", "label": "ASPECT", "start": 8, "end": 9, "utterance": 2 }
      }
    ]
  },
  "bypassed": false,
  "bypassReason": ""
}
```

（`outputs[]` 的一項。）

### Response

不變：`status`、`savedAt`、`revision`。

### 欄位遮蔽

無新增。測試集答案隔離：無風險，回應沒有題目內容。

### 錯誤

HTTP 狀態與錯誤碼不變。`400 ANNOTATION_INVALID` 的 `errors[].code`：

| `code`            | 位置                                             | 什麼時候                                                                                   |
| :---------------- | :----------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `segment_missing` | `outputs.{i}.value.spans.{j}` 或 `….triples.{j}` | 對話串：有起訖卻沒有 `utterance`、那一則不存在，或帶了 `segment`；其他題目帶了 `utterance` |
| `out_of_text`     | 同上                                             | 超出那一則                                                                                 |
| `text_mismatch`   | 同上                                             | 文字和那一段不同                                                                           |
| `overlap`         | 同上                                             | 同一則裡相交，而那一種不允許                                                               |
| `invalid_shape`   | 同上                                             | 那一種一定要有起訖卻沒有                                                                   |
| `not_markable`    | `outputs.{i}`                                    | 題目是 `raw_turns`，那一項有標記。**取代 `not_answerable_yet`**                            |

- `raw_turns` 上沒有標記：草稿可以；送出是一般的 `required`。勾了「無法判定」並有理由就收
- `errors` 不含文字、標籤、編號、則數，也不說那一則有多長

## updateAnnotationSubmission

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}/annotation-submission`
- **模組（tag）**：`task`
- **角色**：同 `updateAnnotationDraft`

Request、欄位遮蔽與錯誤的異動同 `updateAnnotationDraft`；Response 不變，仍多一個 `nextItemId`。完整性照舊：每一種至少一筆，沒有起訖的實體也算一筆。測試集答案隔離：無風險，下一筆只有自己的識別碼。
