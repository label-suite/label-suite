# API Contract

沒有新的端點，沒有 BREAKING。本單替 #1279 的兩個讀取多加欄位：外框多給作答要用的設定，一筆題目多給預填。**這裡只寫不同的地方**；路徑、授權順序、標頭、既有欄位與錯誤的全文在 #1279 的 `annotation-workspace-open/api-contract.md`。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。

## 端點總覽

| Method | Path                                                                                          | operationId                  | 模組（tag） | 角色                         | 異動                                       |
| :----- | :-------------------------------------------------------------------------------------------- | :--------------------------- | :---------- | :--------------------------- | :----------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`                       | `getAnnotationWorkspace`     | `task`      | 路徑上的作用角色：只有標記員 | `outputTypes[]` 多八個欄位；多 `itemNames` |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}` | `getAnnotationWorkspaceItem` | `task`      | 同上，而且那一筆是自己的     | 多 `prefills`                              |

`listAnnotationWorkspaceItems` 不變。儲存與送出由 #1317 加。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                              | 異動 | 摘要                                                    |
| :--------------------------- | :------------------------------ | :--- | :------------------------------------------------------ |
| `endpoint-authorization.mdx` | §標記工作區的作答內容（規劃中） | 新增 | 兩個讀取多給什麼、遮蔽什麼；角色與 PRD 權限矩陣的格不變 |
| `endpoint-authorization.mdx` | §決策紀錄                       | 新增 | 一列，標為規劃                                          |

沒有新的錯誤碼，也沒有新的端點會回既有的碼，所以 `error-codes.mdx` 不改。

## 共用契約

照 #1279：成功回應包一層 envelope；`Cache-Control: private, no-store`；讀取不留下紀錄。語言照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。

- 本單加的欄位**都不依語言變**：設定裡的說明文字是負責人存的那一份，不翻譯。所以題目仍然不帶 `Vary: Accept-Language`
- 內容沒有清理過，畫面一律當純文字顯示
- 前端**不依 `key`、`outputType` 的值分支**，只拿它們互相對照。用哪一種控制項看 `preview`

## getAnnotationWorkspace

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`
- **模組（tag）**：`task`
- **角色**：標記員

### Request

不變。

### Response

`outputTypes` 的一項由 `OutputTypeOption` 換成 `AnnotationWorkspaceOutputTypeData`：原本的 `key`、`name`、`group` 照舊，順序仍是凍結的設定的順序。

| 欄位                                   | 型別                                                                                                                                                   | nullable | 說明                                                                                                                                       |
| :------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `outputTypes[].preview`                | `"span_tagging"` \| `"entity_spans"` \| `"relation_triples"` \| `"single_choice"` \| `"tree_choice"` \| `"slider"` \| `"slider_list"` \| `"free_text"` | 否       | 互動種類，和 `getTaskCreationOptions` 同一個列舉                                                                                           |
| `outputTypes[].showsPreviewTitle`      | boolean                                                                                                                                                | 否       | 要不要顯示輸出類型的名稱。值取自輸出類型清單既有的登錄 `showsPreviewTitle`，和新增任務同一個來源                                           |
| `outputTypes[].rendersInput`           | boolean                                                                                                                                                | 否       | 自己會呈現題目，所以不另外放「原始文本」                                                                                                   |
| `outputTypes[].rendersEvidence`        | boolean                                                                                                                                                | 否       | 自己會呈現背景參考，所以不另外放背景參考卡                                                                                                 |
| `outputTypes[].entitySource`           | string                                                                                                                                                 | 是       | 它的實體可以從哪一種輸出類型來。等於清單裡另一項的 `key` 時，兩者合成整合區塊；只有它自己時照樣給，畫面找不到那一項就是純模式              |
| `outputTypes[].allowsBypass`           | boolean                                                                                                                                                | 否       | 有沒有「無法判定」。**看這一個，不看 `settings`**：固定允許的三種一律是 `true`，不管凍結的設定寫什麼                                       |
| `outputTypes[].fields`                 | `{ key, kind, dimensionKeys }[]`                                                                                                                       | 否       | 清單登錄的設定欄位，不含「允許無法判定」。`kind` 是 `getTaskCreationOptions` 設定欄位的九種之一                                            |
| `outputTypes[].fields[].dimensionKeys` | `{ name, min, max, step }`，四個都是 string                                                                                                            | 是       | `kind` 是 `dimension` 時，四個設定各在 `settings` 的哪一個鍵；其他是 `null`                                                                |
| `outputTypes[].settings`               | object                                                                                                                                                 | 否       | 凍結的設定值。鍵只會是 `fields` 列出的那些；選填而沒有設定的，鍵可能不在。每一種 `kind` 的值和 `getTaskCreationOptions` 的預設值同一種形狀 |
| `itemNames`                            | string[]                                                                                                                                               | 否       | 項目對的名稱，依輸入欄位的順序；空字串表示退回欄位名稱。不是項目對時是空陣列                                                               |

**`outputTypes` 是空陣列就是任務設定不完整**，原因不只「沒有輸出類型」：清單沒有登錄其中一種、少了必填的設定、標籤是空的、維度用不了，都是同一個回應。只要有一種不成立，整份就是空的，其他欄位照常。**回應不說缺什麼**。

```json
{
  "taskName": "餐廳評論面向情緒",
  "outputTypes": [
    {
      "key": "single_label",
      "name": "Single Label",
      "group": "single",
      "preview": "single_choice",
      "showsPreviewTitle": true,
      "rendersInput": false,
      "rendersEvidence": false,
      "entitySource": null,
      "allowsBypass": true,
      "fields": [{ "key": "label_options", "kind": "label_list", "dimensionKeys": null }],
      "settings": {
        "label_options": [
          { "name": "positive", "color": "#10B981" },
          { "name": "negative", "color": "#EC4899" }
        ]
      }
    },
    {
      "key": "single_dimension",
      "name": "Single Dimension",
      "group": "scoring",
      "preview": "slider",
      "showsPreviewTitle": true,
      "rendersInput": false,
      "rendersEvidence": false,
      "entitySource": null,
      "allowsBypass": false,
      "fields": [
        {
          "key": "dimension",
          "kind": "dimension",
          "dimensionKeys": { "name": "dimension_name", "min": "min", "max": "max", "step": "step" }
        }
      ],
      "settings": { "dimension_name": "score", "min": 1, "max": 5, "step": 1 }
    }
  ],
  "itemNames": [],
  "itemCount": 10,
  "submittedCount": 4,
  "guidelineText": "先讀完整則評論，再判斷。",
  "currentItem": { "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43", "position": 10 }
}
```

項目對時：`"itemNames": ["前提", ""]`，第二段的小標退回它的欄位名稱。設定不完整時：`"outputTypes": []`，其他欄位照常。

### 欄位遮蔽

| 欄位                                                     | 誰看不到 | 遮蔽後的值             |
| :------------------------------------------------------- | :------- | :--------------------- |
| 宣告的預填欄位、用途是輸出或沒有用途的欄位名稱           | 標記員   | 不在回應裡，也不說有   |
| 片段裡清單沒有登錄、不收或已淘汰的鍵，以及實體來源的紀錄 | 標記員   | 同上                   |
| 大分類、抽樣、筆數、門檻、設定檔檔名                     | 標記員   | 同上                   |
| 設定缺了什麼                                             | 標記員   | 只有空的 `outputTypes` |

測試集答案隔離：設定是整個任務共用的，沒有題目、答案或切分；兼任專案負責人的標記員收到的完全相同。

### 錯誤

不變，見[§錯誤](#錯誤-2)。設定不完整**不是錯誤**，回 `200`。

## getAnnotationWorkspaceItem

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}`
- **模組（tag）**：`task`
- **角色**：標記員，而且那一筆現在在自己那一份裡

### Request

不變。

### Response

`AnnotationWorkspaceItemContentData` 多一個欄位；`datasetItemId` 與 `fields` 不變。

| 欄位                    | 型別                               | nullable | 說明                                                                                           |
| :---------------------- | :--------------------------------- | :------- | :--------------------------------------------------------------------------------------------- |
| `prefills`              | `AnnotationWorkspacePrefillData[]` | 否       | 有預填的輸出類型一項，依設定的順序，一種最多一項。**沒有預填的那一種不在裡面**；都沒有是空陣列 |
| `prefills[].outputType` | string                             | 否       | 等於外框 `outputTypes[]` 其中一項的 `key`                                                      |
| `prefills[].value`      | 下表八種之一，以 `shape` 分辨      | 否       | 這一筆的預填內容                                                                               |

| `value.shape`   | `value.value`                                 | 說明                                                                                             |
| :-------------- | :-------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| `"label"`       | string                                        | 單選標籤是標籤的名稱；自由文本是那段文字                                                         |
| `"number"`      | number                                        | 原樣，不校正到範圍內，不吸附到級距                                                               |
| `"label_list"`  | string[]                                      | 一層的標籤                                                                                       |
| `"label_paths"` | string[][]                                    | 每條從根到節點                                                                                   |
| `"number_map"`  | `{ name: string, value: number }[]`           | 維度的名稱與分數                                                                                 |
| `"spans"`       | `{ segment, start, end, label }[]`            | `label` 是 string；其他三個同下面的位置，而且 `start`、`end` 一定有                              |
| `"triples"`     | `{ first, relation, second, relationType }[]` | 前三個是 `{ text: string, position: 位置 \| null }`；`relationType` 是 string，資料沒寫是 `null` |
| `"empty"`       | `[]`，固定是空的                              | 這一筆的值是空清單。不管那一欄是哪一種形狀都用它                                                 |

位置是 `{ segment, start, end }`：

| 欄位           | 型別    | nullable | 說明                                                                                                            |
| :------------- | :------ | :------- | :-------------------------------------------------------------------------------------------------------------- |
| `segment`      | integer | 是       | 第幾段輸入，從 0 起算。資料沒寫是 `null`；寫了但不是整數一律是 `-1`，當成「記的段落不存在」。不是項目對時忽略它 |
| `start`、`end` | number  | 否       | 從那一段開頭算的**字元**位置（Unicode 碼位），`end` 不含在內。原樣照給：可能超出文字、前後顛倒、是負的或有小數  |

- `position` 是 `null` 代表資料沒有寫位置。**畫面不得用文字去找**
- **平台不判斷合不合法**：標籤在不在設定裡、有沒有超過上限、位置對不對、有沒有相交，都由畫面照 `system-design.md` §畫面用這些資料時要守的處理
- 項目對的位置不合法時，畫面的句子要寫是哪一段：以 `segment` 對到 `itemNames`，空字串退回那個輸入欄位的 `fields[].name`
- 只在這一筆第一次讀到時帶入；重新讀取時一樣會給，畫面不再帶一次
- **空清單**：資料寫 `[]` 是「看過了，這一筆沒有」，算有值，所以其他筆照常預填；這一筆的那一種照樣在 `prefills` 裡，內容是 `{ "shape": "empty", "value": [] }`。畫面是空白的控制項，不說明，也不算已作答。每一筆都是空清單的欄位對不到任何輸出類型，等於沒有預填
- 任務設定不完整時 `prefills` 是空陣列，`fields` 照給
- 用途是背景參考、又被宣告成預填來源的欄位，內容在 `fields` 與 `prefills` 各出現一次

單選標籤與單一維度都有預填：

```json
{
  "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
  "fields": [
    {
      "name": "review",
      "role": "input",
      "format": "text",
      "text": "甜點普通，\n但是咖啡值得再來。"
    }
  ],
  "prefills": [
    { "outputType": "single_label", "value": { "shape": "label", "value": "positive" } },
    { "outputType": "single_dimension", "value": { "shape": "number", "value": 3.4 } }
  ]
}
```

項目對的實體與三元組；三元組的主體有位置，客體沒有：

```json
{
  "prefills": [
    {
      "outputType": "entity_recognition",
      "value": {
        "shape": "spans",
        "value": [{ "segment": 1, "start": 4, "end": 6, "label": "aspect" }]
      }
    },
    {
      "outputType": "relation_identification",
      "value": {
        "shape": "triples",
        "value": [
          {
            "first": { "text": "咖啡", "position": { "segment": 1, "start": 4, "end": 6 } },
            "relation": { "text": "值得", "position": null },
            "second": { "text": "再來", "position": null },
            "relationType": null
          }
        ]
      }
    }
  ]
}
```

（第二例省略 `datasetItemId` 與 `fields`，真的回應一定有。）

### 沒有預填時不說原因

下面每一種，回應裡都**只是少了那一項**，沒有原因、旗標、欄位名稱或 `null`，彼此逐字相同：

- 沒有用途是輸出的欄位，或形狀和這一種對不上（含每一筆都是空清單，沒有形狀可以對）
- 整份資料集有任何一筆沒有值（沒有這個鍵、`null`、空字串；空清單算有值）；不說幾筆，也不說是哪一筆
- 一欄對到兩種輸出類型，或兩欄對到同一種
- 宣告的預填欄位用途是輸出、沒有用途、不存在或不可公開
- 輸入是物件陣列，而實體或關係沒有宣告預填欄位
- 資料集有任何一個檔案在本單之前匯入，平台沒有它的整欄事實

有沒有預填由整份資料集與凍結的設定決定，和是哪一筆、誰來讀無關。所以同一次執行裡，**每一筆的 `prefills` 都是同樣幾種輸出類型**，空清單的那一筆也一樣；它只說出可公開的內容是空的，和是不是測試集題目無關。畫面也不說明，只是空白的控制項。

### 大小

| 項目       | 上限                                                                                                                                                                                                                                                                           |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fields`   | 約 5 MiB（#1279）                                                                                                                                                                                                                                                              |
| `prefills` | 約 5 MiB。一筆紀錄最多 1 MiB，整理後變大最多的是只有空字串的三元組，27 個位元組變 134 個，約 5 倍。一欄最多給一種輸出類型，不會重複算。2026-12-24 量過：整個回應 5,204,117 位元組、38,834 筆三元組，兩種資料庫、10 筆與 200,000 筆的資料集都在 0.8 秒內，後端記憶體高點 256 MB |
| 合計       | 約 10 MiB。平台不截斷，也不因為大而不給                                                                                                                                                                                                                                        |

### 欄位遮蔽

| 欄位                                     | 誰看不到 | 遮蔽後的值                     |
| :--------------------------------------- | :------- | :----------------------------- |
| 預填來自哪一欄                           | 標記員   | 不在回應裡                     |
| 沒有拿來預填的輸出欄位、沒有用途的欄位   | 標記員   | 名稱與值都不在回應裡，也不說有 |
| 受保護的欄位（**答案**）、切分，名稱與值 | 標記員   | 同上                           |
| 預填內容裡上表沒有列到的子欄位           | 標記員   | 不在 `value` 裡                |

測試集答案隔離：見[§一定不會出現的](#一定不會出現的)。

### 錯誤

不變，見[§錯誤](#錯誤-2)。

## 錯誤

兩個端點相同，沒有新的碼。全文與授權順序在 #1279。

| HTTP | `code`              | 觸發條件                                                                                                                                                                                                                       |
| :--- | :------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 未登入或登入失效                                                                                                                                                                                                               |
| 403  | `PERMISSION_DENIED` | 有標記員身分、任務發布過，但平台關掉那一格                                                                                                                                                                                     |
| 404  | `NOT_FOUND`         | 任務不存在、已封存、從沒發布過、作用角色不是標記員、沒有標記員身分；一筆題目另含不存在、不是自己的、別的回合的、被排除、格式不對。全部逐字相同，不說原因                                                                       |
| 422  | `VALIDATION_FAILED` | `runType` 沒帶或不合法                                                                                                                                                                                                         |
| 500  | `INTERNAL_ERROR`    | 存著的資料和匯入時記下的不同（形狀不同，或那一筆沒有值；空清單不算），也就是資料壞了；或凍結的資料集版本不是已定版的（內容已刪除的版本不會被回合用到，正常走不到）。**不當成沒有預填**；訊息是固定的那一句，沒有欄位名稱與內容 |

預填的內容和設定對不上**不是錯誤**，仍是 `200`，由畫面說明。

## 一定不會出現的

兩個端點的本文、標頭、錯誤訊息與 log 都適用，接在 #1279 的同名一節之後。測試的名稱在 `system-design.md` §測試。

| 內容                               | 怎麼證明                                                                                           |
| :--------------------------------- | :------------------------------------------------------------------------------------------------- |
| 標準答案、切分、是不是測試集題目   | 公開內容相同、只有受保護的部分不同的兩份資料集，外框與每一筆題目逐字相同；比對另有一定要失敗的反例 |
| 為什麼沒有預填                     | [§沒有預填時不說原因](#沒有預填時不說原因)的每一種各讀一次，除了識別碼、時間與追蹤編號逐字相同     |
| 哪一筆沒有值                       | 少一筆時每一筆的 `prefills` 都沒有那一種，包含有值的與缺值的那一筆                                 |
| 來源欄位的名稱、沒有拿來預填的欄位 | 名稱與值都帶記號，回應與 SQL 參數都找不到。同時是題目的欄位只在 `fields` 出現名稱                  |
| 設定裡沒有登錄的部分               | 片段與設定裡多放帶記號的鍵，回應不變；單元測試鎖住欄位名單                                         |

## 畫面怎麼處理

其餘照 #1279 的同名一節。

| 回應                                        | 畫面                                                                           |
| :------------------------------------------ | :----------------------------------------------------------------------------- |
| `outputTypes` 是空的                        | 中欄只有任務設定不完整的那一則，沒有任何控制項，也不用預設值頂替               |
| `outputTypes` 有內容、`prefills` 沒有那一種 | 空白的控制項，不說明                                                           |
| `prefills` 有那一種，內容是 `empty`         | 空白的控制項，不說明，不算已作答；只有關係識別時，原文上方說明沒有可以連的實體 |
| `prefills` 有那一種                         | 帶入合法的；不合法的照 `ui-design.md` §沒帶入的預標記                          |
| `prefills` 的 `outputType` 在外框裡找不到   | 忽略它。兩個回應讀自不同的時間點，剛好跨過重新發布時才會發生；外框重讀後就一致 |
| 同一筆重讀後 `prefills` 不同                | 不動正在填的內容                                                               |
