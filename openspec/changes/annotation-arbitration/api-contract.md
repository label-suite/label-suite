# API Contract

一個審核員的寫入、一個既有讀取多幾個欄位，加上四個專案負責人的端點。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。2026-12-30 照合併了 #1229 與 #1479 的 `backend/openapi.json` 對過。路徑、`runType`、CSRF 與共用契約同 #1228、#1229，這裡**只寫不同的地方**。

**範圍**（2026-12-29，`clarification.md` Q2）：本單只做仲裁（甲）。標「乙」的是最終例外池，**留在這裡給 [#1517](https://github.com/label-suite/label-suite/issues/1517) 帶走**，本單不做；`specs/`、`design.md`、`tasks.md` 只寫甲。本單因此只有第一列與第二列，和五個 `ARBITRATION_*` 的碼。

## 端點總覽

`{base}` 是 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}`。

| Method | Path                                                        | operationId                       | 模組（tag） | 角色                         | 異動                                                            |
| :----- | :---------------------------------------------------------- | :-------------------------------- | :---------- | :--------------------------- | :-------------------------------------------------------------- |
| PUT    | `{base}/review-workspace-units/{unitId}/review-arbitration` | `updateReviewArbitration`         | `task`      | 審核員，有這個單位的仲裁資格 | 新增                                                            |
| GET    | `{base}/review-workspace-units/{unitId}`                    | `getReviewWorkspaceUnit`          | `task`      | 不變                         | 多 `arbitration`、`ruling`；`branch`、`route`、`finalCard` 多值 |
| GET    | `{base}/exception-workspace`                                | `getExceptionWorkspace`（乙）     | `task`      | 專案負責人                   | 新增                                                            |
| GET    | `{base}/exception-items`                                    | `listExceptionItems`（乙）        | `task`      | 專案負責人                   | 新增                                                            |
| GET    | `{base}/exception-items/{exceptionId}`                      | `getExceptionItem`（乙）          | `task`      | 專案負責人                   | 新增                                                            |
| PUT    | `{base}/exception-items/{exceptionId}/resolution`           | `updateExceptionResolution`（乙） | `task`      | 專案負責人                   | 新增                                                            |

`listReviewWorkspaceUnits` 與審核員清單的 `branch` 同樣多兩個值，其他不變。#1479 的 `getNextReviewUnit` 欄位不變，只是爭議中的單位開始算。

**相容**：`branch` 與 `route` 是列舉多值，前端與後端同一版上線，沒有 BREAKING。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

由 `tasks.md` 1.3 先寫進去並標為規劃。端點總數 98 → 99（任務模組五十九 → 六十）。

| 文件                         | 節                     | 異動 | 摘要                                                        |
| :--------------------------- | :--------------------- | :--- | :---------------------------------------------------------- |
| `error-codes.mdx`            | §task 的仲裁與最終例外 | 新增 | 九個新的碼；沿用 `REVIEW_OWN_ITEM_PENDING` 等；本單先加五個 |
| `endpoint-authorization.mdx` | §審核工作區的端點      | 修改 | 加一列；讀單位多給什麼                                      |
| `endpoint-authorization.mdx` | §最終例外池的端點      | 新增 | 四列；答案：給專案負責人兩邊的作答，沒有標準答案            |

## 共用的型別

爭議項的一側 `DisputeSideData`：

| 欄位           | 型別                                       | nullable | 說明                                                                            |
| :------------- | :----------------------------------------- | :------- | :------------------------------------------------------------------------------ |
| `kind`         | `"value"` \| `"absent"` \| `"undecidable"` | 否       | `absent` 是「不標這一項」；`undecidable` 是「無法判定」，或審核員的「無法裁決」 |
| `value`        | 同 `AnswerValue`                           | 是       | 只有 `kind` 是 `value` 時有。逐項的只有那一項，整個類型一項的是整份             |
| `relationUses` | `RelationUsesData[]`                       | 否       | `value` 是關係時，用到實體的那幾筆；其他形狀、`absent` 與 `undecidable` 是空的  |

一筆關係用到哪一端 `RelationUsesData`，**一律一筆關係一項**，有爭議、沒有爭議、整個類型一項都相同：

| 欄位    | 型別                        | nullable | 說明                                                                            |
| :------ | :-------------------------- | :------- | :------------------------------------------------------------------------------ |
| `index` | integer                     | 否       | 第幾筆，從 0；在這一側送出的 `value` 裡數，沒有爭議的在 `answer` 那一種類型裡數 |
| `ends`  | `("subject" \| "object")[]` | 否       | 哪一端用到自己那一側答案裡的實體，至少一個                                      |

由平台算好。沒有列出的那一筆不會跟著實體不列入。它只說那一筆關係自己的兩端，**不說那一側還有哪些實體**。

結果 `outcome`：`"annotator"` \| `"reviewer"` \| `"custom"` \| `"excluded"` \| `"pending"`。`pending` 是裁定為兩者皆非、還沒處置。

## updateReviewArbitration

- **Method / Path**：`PUT {base}/review-workspace-units/{unitId}/review-arbitration`
- **模組（tag）**：`task`
- **角色**：審核員

一次送出整個單位的裁定。送出之後不能改。

### Request

body（`ReviewArbitrationRequest`），最多 5 MiB：

| 位置 | 欄位                            | 型別                                         | 必填          | 驗證                                           |
| :--- | :------------------------------ | :------------------------------------------- | :------------ | :--------------------------------------------- |
| body | `reviewRevision`                | string                                       | 是            | 讀到的原樣送回，至多 128 個字元                |
| body | `startedAt`、`leadTimeMs`       | 同 #1229                                     | 是            | 同 #1229                                       |
| body | `items`                         | array                                        | 是            | 讀到的每一項恰好一次；缺、重複或不認得是 `422` |
| body | `items[].outputType`、`itemKey` | string                                       | 是            | 原樣送回，不解釋                               |
| body | `items[].choice`                | `"annotator"` \| `"reviewer"` \| `"neither"` | 是，可 `null` | `null` 是還沒裁定，回 `400`                    |
| body | `items[].reason`                | string                                       | 是            | 至多 500 個字元，可以是空的                    |

```json
{
  "reviewRevision": "1",
  "startedAt": "2026-12-29T03:10:00.000Z",
  "leadTimeMs": 42000,
  "items": [
    {
      "outputType": "single_label",
      "itemKey": "whole",
      "choice": "reviewer",
      "reason": "語氣是反諷"
    }
  ]
}
```

### Response

`200`，`ReviewSubmissionData`，和 #1229 的送出審核相同：`state` 與 `actionable`。有兩者皆非時 `state` 是 `disputed`，而 `next` 不會是這個單位。

內容和他自己送出過的相同：`200`，沒有寫入，`actionable` 重算。讓回合結束的那一次重送也一樣。

### 欄位遮蔽

無：回應只有狀態與他自己的下一個單位。測試集答案隔離：不讀標準答案與切分。

### 錯誤

見 [§錯誤](#錯誤)。

## getReviewWorkspaceUnit

- **Method / Path**：`GET {base}/review-workspace-units/{unitId}`
- **模組（tag）**：`task`
- **角色**：不變

### Request

不變。

### Response

| 欄位             | 型別                              | nullable | 說明                                                                                                       |
| :--------------- | :-------------------------------- | :------- | :--------------------------------------------------------------------------------------------------------- |
| `branch`         | 多 `"ruled"`、`"annotated"`       | 否       | `ruled`：已經裁定、等專案負責人，只能看。`annotated`：你標記過它，不能仲裁。`arbitration` 只在還能裁的時候 |
| `reviewRevision` | string                            | 是       | `branch` 是 `arbitration` 時也有                                                                           |
| `arbitration`    | `ArbitrationData`                 | 是       | 只在 `branch` 是 `arbitration`                                                                             |
| `ruling`         | `RulingData`                      | 是       | 爭議中而且已經裁定時，每個打得開這個單位的審核員都有；沒有裁定過是 `null`                                  |
| `route`          | 多 `"arbitration"`、`"exception"` | 是       | 有任何收尾是 `exception`，否則裁定過是 `arbitration`                                                       |

`ArbitrationData.items[]`，依設定的輸出類型、再依差異的順序：

| 欄位                    | 型別                                   | nullable | 說明                                                                                                                                                                                                                          |
| :---------------------- | :------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outputType`、`itemKey` | string                                 | 否       | 送出時原樣送回                                                                                                                                                                                                                |
| `isWhole`               | boolean                                | 否       | 這一項的值就是那一種輸出類型的整份答案，所以同一種不會有別的項；標題只寫輸出類型的名稱。單選、自由文本、只有一個維度的評分、任一側「無法判定」與審核員的「無法裁決」是 `true`，其他是 `false`。`itemKey` 長什麼樣子不代表什麼 |
| `annotator`、`reviewer` | `DisputeSideData`                      | 否       | A 與 B                                                                                                                                                                                                                        |
| `reviewerDecision`      | `"accept"` \| `"modify"` \| `"bypass"` | 否       | 決定 B 怎麼寫                                                                                                                                                                                                                 |
| `reviewerReason`        | string                                 | 是       | `null`：通過但改過答案，沒有理由那一行；空字串：沒有寫                                                                                                                                                                        |

`ArbitrationData.agreedRelations[]`：沒有爭議的關係。整個類型一項時，那一種類型的關係都在那一項裡，這裡沒有它。

| 欄位           | 型別                 | nullable | 說明                                       |
| :------------- | :------------------- | :------- | :----------------------------------------- |
| `outputType`   | string               | 否       | 一種輸出類型至多一項                       |
| `relationUses` | `RelationUsesData[]` | 否       | 用到實體的那幾筆，看標記員那一側；不是空的 |

畫面用 `items`、`agreedRelations`、`answer` 與外框的輸出設定就算得出預覽，和平台相同。每一種爭議項的形狀都查過，只有關係需要這份資料：

| 爭議項                           | 畫面還缺什麼                                                                                                                                                        |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 單選、單維度、自由文本：整份一項 | 沒有。兩邊的值都在，沒有別的類型看它                                                                                                                                |
| 多選、多維度、序列：逐項         | 沒有。留下的由 `answer` 與各項算，合不合得起來只看留下的                                                                                                            |
| 實體：逐項                       | 沒有。兩邊的值都在，位置帶段落或發言                                                                                                                                |
| 實體：整個類型一項               | 選到的那一邊是 `value` 就是整份；是 `undecidable` 時關係一併「無法判定」。看不到的只有審核員改過的實體，它不會進最後的答案，只影響他的關係用到什麼 → `relationUses` |
| 關係：逐項                       | 那一側的實體 → `relationUses`，至多一筆，`index` 是 0                                                                                                               |
| 關係：整個類型一項               | 同上，那一側的 `value` 有幾筆就可能有幾項                                                                                                                           |
| 配對任務、對話串                 | 沒有。段落與發言在每一個位置裡，也在關係的兩端                                                                                                                      |
| 任何類型選兩者皆非               | 還沒定案的不算不在。逐項時，那一項兩邊的位置都算還在；**實體整個類型選兩者皆非時，沒有任何關係會列出來**，因為看不到的那一邊也可能是最後的結果                      |

例：標記員的關係是「無法判定」，實體沒有 p2。審核員改成兩筆關係，第一筆只用到標記員也有的實體，第二筆的客體用到他自己在 p2 加的實體，再對實體選「無法裁決」。關係是整個類型一項，B 那一側是 `"relationUses": [{ "index": 0, "ends": ["subject", "object"] }, { "index": 1, "ends": ["subject", "object"] }]`。仲裁者對實體採 A、對關係採 B：第二筆的客體位置在最後的答案裡沒有實體，恰好那一筆不列入。如果他沒有在 p2 加實體，差別只有第二筆的 `ends` 是 `["subject"]`，兩筆都留下。

`RulingData`：

| 欄位                            | 型別                              | nullable | 說明                                                                                                |
| :------------------------------ | :-------------------------------- | :------- | :-------------------------------------------------------------------------------------------------- |
| `pendingCount`                  | integer                           | 否       | 還有幾項等專案負責人處置；大於 0 時橫幅寫「待專案負責人處置」                                       |
| `items[].outputType`、`isWhole` | string、boolean                   | 否       | `isWhole` 同 `ArbitrationData.items[]`                                                              |
| `items[].item`                  | 同 `AnswerValue`                  | 是       | 是哪一項。`null`：`isWhole` 是 `true`，或只有審核員那一側有、沒有被採用，而他不是當事人也沒有裁定它 |
| `items[].outcome`               | 見上                              | 否       |                                                                                                     |
| `items[].value`                 | `DisputeSideData`                 | 是       | 定案值；`pending`、`excluded` 是 `null`                                                             |
| `items[].by`                    | `"arbiter"` \| `"exception_pool"` | 否       | 依據；#1259 加 `project_leader`                                                                     |

沒有裁定的理由與裁定的人；人在定稿後的責任鏈裡。`items[].value.relationUses` 在這裡一律是空的：已經沒有東西要預覽。

`finalCard` 多：

| 欄位                           | 型別                                                                  | nullable | 說明                                                                                                                                                                                                            |
| :----------------------------- | :-------------------------------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results`                      | array                                                                 | 否       | 每種輸出類型一項：`outputType`、`value`、`bypassed`、`bypassReason`（採審核員的「無法裁決」時是空字串）、`excluded`（被排除的項，`AnswerValue \| null` 的陣列）。`direct`、`revised` 時和 `answer.outputs` 相同 |
| `basis`                        | array of string                                                       | 否       | 出現過的依據各一次：`arbitration_annotator`、`arbitration_reviewer`、`exception_annotator`、`exception_reviewer`、`exception_custom`。沒有時是空的，不畫「定稿依據」                                            |
| `leftOut`                      | array                                                                 | 否       | 一起不列入的關係：`outputType`、`relation`（`AnswerValue`，只有那一筆）                                                                                                                                         |
| `undecidableWith`              | array                                                                 | 否       | 連帶「無法判定」的：`outputType`、`source`（實體的輸出類型）                                                                                                                                                    |
| `conflicts[].steps[].role`     | 多 `"arbiter"`、`"project_leader"`                                    | 否       |                                                                                                                                                                                                                 |
| `conflicts[].steps[].decision` | 多 `"annotator"`、`"reviewer"`、`"neither"`、`"custom"`、`"excluded"` | 是       |                                                                                                                                                                                                                 |

```json
{
  "state": "disputed",
  "branch": "ruled",
  "arbitration": null,
  "ruling": {
    "pendingCount": 1,
    "items": [
      {
        "outputType": "entity_recognition",
        "isWhole": false,
        "item": { "spans": [{ "label": "部位", "start": 0, "end": 2 }] },
        "outcome": "reviewer",
        "value": { "kind": "absent", "value": null },
        "by": "arbiter"
      },
      {
        "outputType": "single_label",
        "isWhole": true,
        "item": null,
        "outcome": "pending",
        "value": null,
        "by": "arbiter"
      }
    ]
  }
}
```

（省略既有的欄位；`item` 的形狀以 `answer_values` 為準。）

### 欄位遮蔽

| 欄位                                                 | 誰看不到                     | 遮蔽後的值                                                    |
| :--------------------------------------------------- | :--------------------------- | :------------------------------------------------------------ |
| 兩邊、審核員的決策與理由，還沒裁定                   | 沒有仲裁資格的每個人         | `arbitration` 是 `null`                                       |
| 審核員那一側還有哪些實體，而他對實體選了「無法裁決」 | 有仲裁資格的人也一樣         | B 只有 `undecidable`；`relationUses` 只說列出的關係自己的兩端 |
| 還沒送出的改判                                       | 每個人                       | 不在任何地方；仲裁者看不出有                                  |
| 裁定與處置的理由                                     | 這個端點的每個人             | 不在回應裡（操作紀錄 #1351）                                  |
| 沒有被採用的審核員那一側                             | 不是當事人、也沒有裁定它的人 | `items[].item` 是 `null`                                      |
| 全部內容                                             | 自己還沒送出同一筆的人       | `409`                                                         |

測試集答案隔離：同 #1229。

### 錯誤

不變。

## getExceptionWorkspace

（乙）

- **Method / Path**：`GET {base}/exception-workspace`
- **模組（tag）**：`task`
- **角色**：專案負責人

例外處置畫面的外框。

### Request

`runType`，同 #1228。

### Response

`200`：`taskName`、`runType`、`round`（正式標記是 `null`）、`outputs`（每種輸出類型的名稱與作答設定，同工作區的外框）、`pendingCount`。

### 欄位遮蔽

測試集答案隔離：輸出設定沒有標準答案、切分或哪一欄是答案的記號。

### 錯誤

`404`、`403 PERMISSION_DENIED`，同既有的專案負責人端點。

## listExceptionItems

（乙）

- **Method / Path**：`GET {base}/exception-items`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

`runType`、`limit`、`offset`，同 `listReviewWorkspaceUnits`。

### Response

分頁，`meta.pagination` 照既有的共用契約，`total` 是例外項數，和 `pendingCount`、任務詳情的數字同一個來源。依資料、名額、項目的順序：

| 欄位                                          | 型別           | nullable | 說明                               |
| :-------------------------------------------- | :------------- | :------- | :--------------------------------- |
| `exceptionId`                                 | string（UUID） | 否       | 識別碼，不含內容                   |
| `datasetItemId`、`sampleId`、`position`       | 同審核單位清單 | 否       | 分組表頭                           |
| `itemExceptionCount`                          | integer        | 否       | 這一筆資料有幾項                   |
| `summary`                                     | string         | 是       | 文本摘要；取不到時 `null`          |
| `annotatorId`、`annotatorName`、`deletedCode` | 同審核單位清單 | —        | 姓名，同名時加短碼                 |
| `outputType`                                  | string         | 否       |                                    |
| `isBlocked`                                   | boolean        | 否       | 他自己還沒送出這一筆的標記，開不了 |

### 欄位遮蔽

沒有兩邊的答案與理由；`summary` 只取可公開而且有用途的欄位。

### 錯誤

同上，`422` 是分頁參數。

## getExceptionItem

（乙）

- **Method / Path**：`GET {base}/exception-items/{exceptionId}`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

path 與 `runType`。

### Response

| 欄位                                  | 型別                                               | nullable | 說明                                                                             |
| :------------------------------------ | :------------------------------------------------- | :------- | :------------------------------------------------------------------------------- |
| `unitId`、`datasetItemId`、`sampleId` | string                                             | 否       |                                                                                  |
| `item`                                | 同 `getReviewWorkspaceUnit` 的題目                 | 否       | 題目，遮蔽相同                                                                   |
| `annotator`、`reviewer`               | `{ name, deletedCode }`                            | 否       | 兩位當事人                                                                       |
| `answer`                              | 標記員的整份答案                                   | 否       | 畫面用它算                                                                       |
| `resolutionRevision`                  | integer                                            | 否       | 這個單位收尾過幾次；確認時送回                                                   |
| `exceptionItemId`                     | string                                             | 否       | 打開的是 `disputes` 裡哪一項                                                     |
| `disputes[]`                          | 同 `ArbitrationData.items[]` 加 `outcome`、`value` | 否       | 這個單位的每一項，含已定案的；畫面算會取代哪幾項、合不合得起來、哪些關係會不列入 |
| `ruler`                               | `{ name, deletedCode, role }`                      | 否       | `role` 現在一律 `arbiter`                                                        |
| `rulingReason`                        | string                                             | 否       | 可以是空的                                                                       |
| `customAnswer`                        | `{ isAllowed, refusedBecause }`                    | 否       | `refusedBecause`：`"dry_run"`、`"excluded"` 或 `null`                            |

### 欄位遮蔽

自己還沒送出同一筆時 `409 REVIEW_OWN_ITEM_PENDING`，沒有任何內容。測試集答案隔離：同審核員讀單位；逐欄測過埋進去的標準答案與切分都不在裡面（S313）。

### 錯誤

已經處置過的例外項是 `409 EXCEPTION_ALREADY_RESOLVED`，不給內容；不存在是 `404`。

## updateExceptionResolution

（乙）

- **Method / Path**：`PUT {base}/exception-items/{exceptionId}/resolution`
- **模組（tag）**：`task`
- **角色**：專案負責人

### Request

| 位置 | 欄位                      | 型別                                                       | 必填          | 驗證                               |
| :--- | :------------------------ | :--------------------------------------------------------- | :------------ | :--------------------------------- |
| body | `resolutionRevision`      | integer                                                    | 是            | 讀到的原樣送回                     |
| body | `action`                  | `"annotator"` \| `"reviewer"` \| `"custom"` \| `"exclude"` | 是            | `custom` 只限正式標記              |
| body | `reason`                  | string                                                     | 是            | 至多 500 個字元，可以是空的        |
| body | `customAnswer`            | `{ value, bypassed }`                                      | 是，可 `null` | 恰好在 `custom` 時有值，否則 `422` |
| body | `startedAt`、`leadTimeMs` | 同 #1229                                                   | 是            |                                    |

```json
{
  "resolutionRevision": 1,
  "action": "exclude",
  "reason": "",
  "customAnswer": null,
  "startedAt": "2026-12-29T03:10:00.000Z",
  "leadTimeMs": 18000
}
```

### Response

`200`：

| 欄位           | 型別                                          | nullable | 說明                                                    |
| :------------- | :-------------------------------------------- | :------- | :------------------------------------------------------ |
| `pendingCount` | integer                                       | 否       | 這個階段還有幾項                                        |
| `next`         | `{ exceptionId, datasetItemId, annotatorId }` | 是       | 清單順序第一個開得了的。`null` 時回任務詳情的最終例外池 |

重送相同的內容：`200`，沒有寫入。

### 欄位遮蔽

無。

### 錯誤

見下。

## 錯誤

拒絕時什麼都沒有寫入，`data` 是 `null`。全部的拒絕在拿任何鎖之前就先判斷，鎖住之後再查一次。先後照 `system-design.md`。

| HTTP | `code`                             | 觸發條件                                                                   | 畫面                                                 |
| :--- | :--------------------------------- | :------------------------------------------------------------------------- | :--------------------------------------------------- |
| 409  | `REVIEW_OWN_ITEM_PENDING`          | 自己也被指派標記這一筆，還沒送出                                           | 仲裁者回清單並說明；專案負責人回任務詳情的最終例外池 |
| 409  | `ARBITRATION_NOT_ALLOWED`          | 沒有這個單位的仲裁資格                                                     | 重讀，照新的 `branch` 畫                             |
| 409  | `ARBITRATION_ALREADY_RULED`        | 別人已經裁定，或自己在別的視窗裁定過不同的內容；那一次讓回合結束也是這個碼 | 換成現在的樣子並通知（S474）；留著的選擇丟掉         |
| 409  | `ARBITRATION_REVIEW_CHANGED`       | 審核員改過，含單位因此定稿、回合因此結束                                   | 通知（S475）；仍爭議中時選的還在，定稿時換成定稿卡   |
| 400  | `ARBITRATION_INVALID`              | 沒有選完，或合不起來                                                       | 指名                                                 |
| 409  | `ARBITRATION_CONFLICT`             | 這個單位沒有變，而那一次執行不再進行，或資料庫放棄了同時的寫入             | 重讀；沒有變就自動再送一次                           |
| 409  | `EXCEPTION_ALREADY_RESOLVED`（乙） | 那一項已經收尾；或自訂答案時同一種類型在他讀到之後有變                     | S357 的那一句                                        |
| 409  | `EXCEPTION_ENTITIES_CHANGED`（乙） | 只有用到的實體變了                                                         | 重讀，選的與寫的留著，Q128 的那一句                  |
| 400  | `EXCEPTION_INVALID`（乙）          | 自訂答案不合法或不提供；採 A、採 B 合不起來                                | 指名                                                 |
| 409  | `EXCEPTION_CONFLICT`（乙）         | 同 `ARBITRATION_CONFLICT`                                                  | 同左                                                 |
| 422  | `VALIDATION_FAILED`                | body 的形狀；項目不是恰好那幾項；理由太長                                  | 當成平台出錯                                         |
| 500  | `INTERNAL_ERROR`                   | 不確定有沒有成立                                                           | 可以再按一次，內容相同就是重送                       |

`errors[].field` 只寫第幾項（`items.{n}`），不寫鍵：鍵裡有答案的文字。

| `errors[].code`   | 意思                                     |
| :---------------- | :--------------------------------------- |
| `ruling_required` | 還沒裁定                                 |
| `overlap`         | 選的範圍互相重疊；互相衝突的每一項各一筆 |
| `too_many`        | 標籤太多；同上                           |
| 其他              | 自訂答案不合法，同 #1317 的那一組        |

## 一定不會出現的

| 內容                                                     |
| :------------------------------------------------------- |
| 標準答案、切分、是不是測試集題目                         |
| 還沒送出的裁定、處置或改判                               |
| 裁定或處置讓回合結束了                                   |
| 答案、鍵、理由出現在網址、log 或錯誤                     |
| 標記員的任何回應因為有人裁定或處置而不同（試標結束之前） |

## 給後面的單

```python
# repository/arbitration_rules.py，對 AnnotationReviewUnit 的一列
def not_a_party(viewer: ReviewViewer) -> ColumnElement[bool]: ...
def can_rule(viewer: ReviewViewer) -> ColumnElement[bool]: ...
def ruled_by(viewer: ReviewViewer) -> ColumnElement[bool]: ...

# service/ruling_writer.py：呼叫前已鎖住任務、成員資格、名額與單位，而且已判斷過誰能裁
async def write(self, locked: LockedRun, unit: UnitRulings, ruling: Ruling) -> ReviewUnitState: ...

# repository/rulings.py：匯出（#1260）與回饋（#1339）
async def final_answers(self, assignment_ids: Collection[UUID]) -> Mapping[UUID, FinalAnswer]: ...
```
