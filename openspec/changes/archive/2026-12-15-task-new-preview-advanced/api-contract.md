# API Contract

本 change 不新增端點。第二步的整合預覽、階層標籤、無法判定、從資料集帶入、項目對名稱與設定檔工具要的宣告，都掛在既有的 `getTaskCreationOptions` 回應裡，做法是**新增欄位**（理由見 `system-design.md` §為什麼宣告與整份設定的檢查都放在後端）。第二步的設定值、設定內容區的文字、帶入的彙總與預覽的試標都只在瀏覽器，建立任務之前不送到後端；建立任務的端點屬 #762。

本契約只寫這次改到的部分。`getTaskCreationOptions` 沒有改的部分（請求、標頭、其餘回應欄位、錯誤）以 #759、#760 的契約與 `backend/openapi.json` 為準，不重抄：

- #759：`openspec/changes/archive/2026-12-12-task-new-basics/api-contract.md`
- #760：`openspec/changes/archive/2026-12-12-task-new-output-settings/api-contract.md`

system-analysis 的待決 1–13、需求矛盾 M1–M4、system-design 原本的技術待決與 ui-design 的 U1–U6 已由 `clarification.md`（2026-12-15）的 Q1–Q25 決議，本契約照決議寫；改到本契約的決議見「依賴的決議」。

## 端點總覽

| Method | Path                            | operationId              | 模組（tag） | 角色                                                           | 異動                                                                                                                                                                            |
| :----- | :------------------------------ | :----------------------- | :---------- | :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/v1/task-creation-options` | `getTaskCreationOptions` | `task`      | 平台成員、系統管理員（「建立新任務」那一格開著）；不看任務角色 | 修改：`LabelTreeField` 多三個上限；`TaskOutputSettings` 多 `template`、`prefill`、`entitySource`；`TaskInputTypeOption` 多 `itemNameFallbacks`；`TaskCreationLimits` 多三個上限 |

- **operationId 不變**：仍是 `getTaskCreationOptions`，由 `generate_unique_id_function`（`app/core/openapi.py` 的 `generate_operation_id`）算出，不手寫、不覆寫。沒有新路徑，不會產生新的 operationId。
- **tag 不變**：`task`，等於 `backend/app/modules/task/`（[A1 §OpenAPI tag](../../../docs/development/rules/api-agent-rules.mdx#openapi-tag)）。
- **不是 BREAKING**：只在既有元件加必有的欄位，加上幾個新元件；既有欄位的名稱、型別、順序與錯誤都不變。前端第一步只讀輸入類型的 `key`、`name`、`inputFieldCount`，第二步既有的程式只讀 #760 的欄位，都不受影響。重新產生 `frontend/src/api/generated/` 之後型別多幾個欄位。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動     | 摘要                                                                                                                                                                                                           |
| :--------------------------- | :-------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `endpoint-authorization.mdx` | §端點     | 修改     | `getTaskCreationOptions` 那一列的遮蔽欄：回應內容加上階層樹的上限、範本、帶入的資料形狀、實體來源與項目對的退回名稱（規劃中），註明範本是平台寫的預設設定、載入時擋下舊鍵。角色、`task.create` 與 PRD 的格不變 |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增一列 | 2026-12-15，規劃，待實作後依程式校正                                                                                                                                                                           |

`error-codes.mdx` 不改：沒有新的錯誤碼，這個端點會回的錯誤碼也沒變；本單新增的問題代碼（`too_deep`、`selection_mismatch` 等）是設定檢查的結果，本單不經任何端點回傳，不是 API 錯誤碼。`endpoint-authorization.mdx` 那一列沒有超出 PRD §權限矩陣，只用「03 新增任務」，兩個系統角色都是 `C`。

## getTaskCreationOptions

- **Method / Path**：`GET /api/v1/task-creation-options`
- **模組（tag）**：`task`
- **角色**：不變，照 #759 的契約：
  - 授權依賴 `require_permission(task.create)`：只認 httpOnly cookie，角色取自資料庫；呼叫者系統角色的「建立新任務」那一格，與 PRD 上限取交集後是開的才放行。
  - 平台成員與系統管理員（含 Seeder 管理員）都可以；不讀任務角色，因為這一頁在任務存在之前使用。
  - 每次請求都重看權限，不快取。
- **用途（本單新增的部分）**：範本按鈕、階層樹的上限、從資料集帶入時的形狀對應與要種出的欄位、整合模式的實體來源、項目對名稱卡的退回名稱。第二步仍不另發請求。

### Request

不變。

| 位置   | 欄位              | 型別   | 必填 | 驗證                                                                                                                                                        |
| :----- | :---------------- | :----- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header | `Accept-Language` | string | 否   | 依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工) 協商 `en` 或 `zh-TW`；缺少或空白時為 `en`；協商失敗回 `406` |
| cookie | access token      | —      | 是   | httpOnly cookie；不收 `Authorization` header                                                                                                                |

沒有 path、query 或 body。未宣告的 query 參數一律忽略（A2）。`GET` 不經 CSRF 驗證。

### Response

- 成功是 `200`，包一層 envelope。
- 外層的 `message` 與 `Content-Language` 依 A8 固定為 `Success`、`en`；`data` 裡給人看的字隨請求語言（A8 第二層）。
- 本單新增、隨語言改變的字：`template` 裡 `text` 種類欄位的值，以及 `itemNameFallbacks`。
- 不隨語言改變：樹的三個上限、`template` 的其餘值、`prefill`、`entitySource`、`limits` 的三個新上限。
- 回應標頭不變：`Cache-Control: private, no-store`、`Vary: Accept-Language`。

JSON 欄位用 camelCase（`ResponseModel`）；`template` 與整份設定裡的設定片段是**資料**，鍵沿用設定片段自己的 snake_case（`label_options`、`max_selections`、`source_output`），與 #760 的 `default` 相同。

#### `LabelTreeField`（修改）

| 欄位            | 型別    | nullable | 說明                                                                                    |
| :-------------- | :------ | :------- | :-------------------------------------------------------------------------------------- |
| （#760 的欄位） | —       | —        | 不變：`key`、`kind`（`label_tree`）、`label`、`required`、`hint`、`addLabel`、`default` |
| `maxDepth`      | integer | 否       | **新增**。最多幾層，根算第 1 層；正整數，現值 8（§階層標籤 第 11 條）                   |
| `maxNodes`      | integer | 否       | **新增**。整棵樹最多幾個節點；正整數，現值 500                                          |
| `maxTextLength` | integer | 否       | **新增**。識別碼與顯示名稱各最多幾個字，以 Unicode code point 計；正整數，現值 100      |

`default` 與每一份範本都已在服務啟動時通過這三個上限。

#### `TaskOutputSettings`（修改）

| 欄位            | 型別                     | nullable | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :-------------- | :----------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| （#760 的欄位） | —                        | —        | 不變：`preview`、`rendersInput`、`rendersEvidence`、`showsPreviewTitle`、`previewOrder`、`fields`、`rejectedKeys`、`retiredKeys`                                                                                                                                                                                                                                                                                                                  |
| `template`      | object                   | 是       | **新增**。這一種輸出類型的預設範本：一份完整的設定片段（包含共通的 `allow_bypass`），形狀與 `fields` 的宣告一致，`text` 種類的值已取請求語言那一份。每種 0 或 1 份（Q6），所以是單一物件；`null` 時前端以 `fields[].default` 組出的預設設定當範本。服務啟動時已在每一種語言下通過 `validate_output_settings`。OpenAPI 是 `additionalProperties: true` 的物件；前端型別是 `{ [key: string]: unknown }`，讀進來時照 `fields` 的宣告收窄，不用 `any` |
| `prefill`       | `TaskPrefillDeclaration` | 是       | **新增**。從資料集帶入時這一種接受的資料形狀與要種出的欄位；`null` 代表這一種不從資料集帶入                                                                                                                                                                                                                                                                                                                                                       |
| `entitySource`  | `TaskEntitySource`       | 是       | **新增**。這一種的實體可以來自另一種輸出類型（整合模式）；`null` 代表沒有。現值只有關係識別有                                                                                                                                                                                                                                                                                                                                                     |

每一種已選輸出類型都有一顆範本按鈕，文字「套用預設範本：{輸出類型名稱}」由前端組（Q6），回應不帶按鈕字；不保留「實體辨識＋關係識別」的組合範本。點範本與上傳設定檔一樣只載入設定內容區，按「儲存」才套用；有未儲存的改動時不另確認、直接取代草稿（Q3）。

#### `TaskPrefillDeclaration`（新增）

| 欄位             | 型別             | nullable | 說明                                                                                                                                                                                                                                                                 |
| :--------------- | :--------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shapes`         | `PrefillShape[]` | 否       | 這一種接受的資料形狀，至少一個、不重複。多種輸出類型可以宣告同一種形狀（序列標註與實體辨識都是 `spans`）；一欄只在恰好對到一種已選類型時帶入，對不上或對到多種都不帶入，兩欄對到同一種時都不帶入（Q11，前端 `planPrefill`）                                          |
| `seeds`          | string           | 是       | 帶入時要由資料種出的設定欄位 key（`fields[].key` 之一）；`null` 代表只初始化預覽、不改設定                                                                                                                                                                           |
| `selectionLimit` | string           | 是       | **S157 的上限**：這種輸出類型自己一個 `kind` 為 `number` 的欄位 key，帶入的預標記選了比它的值還多的節點時，指出第一列並擋下；`null` 代表沒有這個檢查。只有 `shapes` 含 `label_list` 或 `label_paths` 時才可能有值，服務啟動時檢查。現值只有多標籤是 `max_selections` |

`PrefillShape` 是封閉集合（OpenAPI `enum`）：`label`、`label_list`、`label_paths`、`spans`、`triples`、`number`、`number_map`、`text`。每一種形狀的資料長相與可以種的欄位種類見 `system-design.md` §帶入的種法；資料集裡的確切鍵名照 Q16，由 design 列表。前端對它做窮舉的 `switch`，後端多一個值而前端沒有對應時型別檢查就失敗。

現值（實作時寫進 `output_settings.json`）：

| 輸出類型                  | `shapes`                        | `seeds`          | `selectionLimit` |
| :------------------------ | :------------------------------ | :--------------- | :--------------- |
| `sequence_tagging`        | `["spans"]`                     | `null`           | `null`           |
| `entity_recognition`      | `["spans"]`                     | `null`           | `null`           |
| `relation_identification` | `["triples"]`                   | `relation_types` | `null`           |
| `single_label`            | `["label"]`                     | `label_options`  | `null`           |
| `multi_label`             | `["label_list", "label_paths"]` | `label_options`  | `max_selections` |
| `single_dimension`        | `["number"]`                    | `null`           | `null`           |
| `multi_dimension`         | `["number_map"]`                | `dimensions`     | `null`           |
| `free_text`               | `["text"]`                      | `null`           | `null`           |

#### `TaskEntitySource`（新增）

| 欄位         | 型別   | nullable | 說明                                                                                                                                                                                      |
| :----------- | :----- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`        | string | 否       | 記錄寫在這一種設定片段的哪一個鍵；現值 `source_output`。不會和這一種的欄位、共通欄位、`rejectedKeys`、`retiredKeys` 撞名，也不出現在 `fields`（面板上沒有這個控制項，由第一步的選擇推得） |
| `outputType` | string | 否       | 實體的來源輸出類型 key；現值 `entity_recognition`。兩種都選時進整合模式、片段寫入 `key: outputType`；來源沒選時片段沒有這個鍵（§整合預覽 第 4、5、7 條）                                  |

單獨使用（來源輸出類型沒選）時，唯讀的既有實體只取這一種自己那一欄三元組的兩端，不讀其他欄位（Q2）；所以宣告 `entitySource` 的輸出類型，自己的 `prefill.shapes` 一定有 `triples`（載入時檢查）。那一欄沒有任何三元組時顯示 Q7 的提示（S182）。

#### `TaskInputTypeOption`（修改）

| 欄位                | 型別     | nullable | 說明                                                                                                                                                                                                           |
| :------------------ | :------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| （#759 的欄位）     | —        | —        | 不變：`key`、`name`、`inputFieldCount`                                                                                                                                                                         |
| `itemNameFallbacks` | string[] | 是       | **新增**。請求語言的每一個輸入欄位的退回名稱，長度等於 `inputFieldCount`；`null` 代表這種輸入類型沒有項目對名稱卡。現值：`item_pair` 是「句子 A」「句子 B」，`single_item` 是 `null`（§項目對名稱 第 4、8 條） |

項目對名稱卡的預設值是第一步兩個輸入欄位的原始欄位名稱，由前端從第一步取；取不到時才用 `itemNameFallbacks`（S136、S168）。

#### `TaskCreationLimits`（修改）

| 欄位                       | 型別    | nullable | 說明                                                                                                              |
| :------------------------- | :------ | :------- | :---------------------------------------------------------------------------------------------------------------- |
| （#759 的欄位）            | —       | —        | 不變：`taskNameMaxLength`、`datasetFileMaxBytes`、`datasetMinRecords`                                             |
| `configFileMaxBytes`       | integer | 否       | **新增**。上傳設定檔的位元組上限，現值 `1048576`（1 MB）；超過不讀並提示（Q15）                                   |
| `itemNameMaxLength`        | integer | 否       | **新增**。項目對名稱每一個的字數上限，以 Unicode code point 計，現值 100；超過以 `item_names_invalid` 擋下（Q17） |
| `prefillDistinctValuesMax` | integer | 否       | **新增**。單一標籤從資料帶入的不重複值上限，現值 500；超過判資料錯誤、不帶入，指出第 501 個值出現的列（Q18）      |

#### 範例

請求 `Accept-Language: zh-TW`。只列這次新增的部分；範本的內容是**示意**，實際內容照 Q6 由原型既有範本改寫。

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "categories": [
      {
        "key": "classification",
        "name": "分類",
        "selection": "single",
        "outputTypes": [
          {
            "key": "multi_label",
            "name": "多標籤",
            "settings": {
              "preview": "tree_choice",
              "rendersInput": false,
              "rendersEvidence": false,
              "showsPreviewTitle": true,
              "previewOrder": 50,
              "fields": [
                {
                  "key": "label_options",
                  "kind": "label_tree",
                  "label": "標籤選項",
                  "required": true,
                  "hint": null,
                  "addLabel": "新增根標籤",
                  "maxDepth": 8,
                  "maxNodes": 500,
                  "maxTextLength": 100,
                  "default": [
                    { "id": "emotion", "name": "emotion", "color": null, "children": [] },
                    { "id": "surprise", "name": "surprise", "color": "#F59E0B", "children": [] }
                  ]
                }
              ],
              "rejectedKeys": [],
              "retiredKeys": [],
              "template": {
                "label_options": [
                  {
                    "id": "emotion",
                    "name": "emotion",
                    "color": null,
                    "children": [{ "id": "joy", "name": "joy", "color": "#10B981", "children": [] }]
                  }
                ],
                "max_selections": 0,
                "allow_bypass": true
              },
              "prefill": {
                "shapes": ["label_list", "label_paths"],
                "seeds": "label_options",
                "selectionLimit": "max_selections"
              },
              "entitySource": null
            }
          }
        ]
      },
      {
        "key": "sequence",
        "name": "序列",
        "selection": "multiple",
        "outputTypes": [
          {
            "key": "relation_identification",
            "name": "關係識別",
            "settings": {
              "preview": "relation_triples",
              "template": null,
              "prefill": {
                "shapes": ["triples"],
                "seeds": "relation_types",
                "selectionLimit": null
              },
              "entitySource": {
                "key": "source_output",
                "outputType": "entity_recognition"
              }
            }
          }
        ]
      }
    ],
    "inputTypes": [
      { "key": "single_item", "name": "單一項目", "inputFieldCount": 1, "itemNameFallbacks": null },
      {
        "key": "item_pair",
        "name": "項目對",
        "inputFieldCount": 2,
        "itemNameFallbacks": ["句子 A", "句子 B"]
      }
    ],
    "limits": {
      "taskNameMaxLength": 100,
      "datasetFileMaxBytes": 209715200,
      "datasetMinRecords": 2,
      "configFileMaxBytes": 1048576,
      "itemNameMaxLength": 100,
      "prefillDistinctValuesMax": 500
    }
  }
}
```

（每個大分類只列一種輸出類型；`relation_identification` 的 `settings` 省略了 #760 的欄位；`fields` 的 `maxDepth` 等三個鍵只出現在 `label_tree` 欄位。）

### 共用的檢查規則

這組規則在本單**不經任何端點回傳**：第二步的檢查在前端完成，本單沒有送出設定的請求。下面是前後端共同的形狀，前後端以共用案例清單對齊（system-design「技術決定」第 2 列）；#762 建立任務的錯誤回應要沿用它。

#### `SettingsProblemCode` 新增的三個值

#760 的 16 個值與意思不變。新的三個排在 `duplicate_id` 之後（同一個欄位內的排列順序）；`blank_item` 與 `too_long` 多適用 `label_tree`。

| `code`                 | 觸發條件                                               | 路徑                                                    | 適用的 `kind` | 對到的驗收 |
| :--------------------- | :----------------------------------------------------- | :------------------------------------------------------ | :------------ | :--------- |
| `too_deep`             | 節點在第 `maxDepth + 1` 層；同一條分支只回最淺的那一個 | 那個節點，例 `["label_options", 0, "children", 0, ...]` | `label_tree`  | S112       |
| `too_many_nodes`       | 節點總數超過 `maxNodes`；只回一次，走訪停止            | 欄位本身，例 `["label_options"]`                        | `label_tree`  | S112       |
| `branch_color`         | 有子節點的節點帶顏色（不默默拿掉）                     | 那個節點的 `color`                                      | `label_tree`  | S160       |
| `blank_item`（加適用） | 節點的識別碼或名稱去空白後是空的                       | 那個節點的 `id` 或 `name`                               | `label_tree`  | S160       |
| `too_long`（加適用）   | 節點的識別碼或名稱超過 `maxTextLength`                 | 那個節點的 `id` 或 `name`                               | `label_tree`  | S112       |
| `required`（不變）     | 必填的樹是空的（沒有根節點）                           | 欄位本身                                                | `label_tree`  | S160       |
| `wrong_type`（不變）   | 節點的 `children` 不是清單（不當成葉節點）             | 那個節點的 `children`                                   | `label_tree`  | S112、S160 |

宣告了 `entitySource` 的輸出類型，片段裡的 `entitySource.key` 不判 `unknown_key`；它的值不是 `entitySource.outputType` 時判 `not_an_option`。

#### 整份設定與 `ConfigProblem`

整份設定是設定內容區顯示與儲存的內容，也是 #762 建立任務時要送的設定（形狀照 Q14，鍵是資料、用 snake_case）：

| 鍵           | 型別     | 必填                                              | 說明                                                                                      |
| :----------- | :------- | :------------------------------------------------ | :---------------------------------------------------------------------------------------- |
| `input_type` | string   | 是                                                | 第一步選的輸入類型 key                                                                    |
| `item_names` | string[] | 輸入類型的 `itemNameFallbacks` 不是 `null` 時才有 | 長度等於 `inputFieldCount`；去空白後為空不是錯誤，顯示時退回預設                          |
| `outputs`    | object[] | 是                                                | 每一項 `{ "type": 輸出類型 key, "config": 設定片段 }`；順序不檢查，以第一步的勾選順序為準 |

一個問題（Python 是 `ConfigProblem(path, code, output_type)`；前端用 camelCase）：

| 欄位         | 型別                                         | 說明                                                                                       |
| :----------- | :------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `path`       | (string \| integer)[]                        | 從整份設定的根開始，例 `["outputs", 1, "config", "label_options", 0, "children", 2, "id"]` |
| `code`       | `ConfigProblemCode` 或 `SettingsProblemCode` | 下表之一，或片段問題原本的代碼                                                             |
| `outputType` | string \| null                               | 問題在某一種輸出類型的片段裡時是它的 key，否則是 `null`                                    |

| `ConfigProblemCode`   | 觸發條件                                                                                                                           | 路徑                                    | 對到的驗收    |
| :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- | :------------ |
| `wrong_type`          | 根不是物件；`outputs` 不是清單；某一項不是物件；`config` 不是物件                                                                  | 那一層                                  | S75           |
| `required`            | 缺 `input_type` 或 `outputs`；某一項缺 `type` 或 `config`                                                                          | 那個鍵                                  | S75           |
| `unknown_key`         | 根或某一項帶了以外的鍵                                                                                                             | 那個鍵                                  | S75           |
| `unknown_output_type` | `type` 不在輸出類型名單                                                                                                            | `["outputs", i, "type"]`                | S75           |
| `duplicate_output`    | 同一種輸出類型出現兩次                                                                                                             | 第二次的 `["outputs", i, "type"]`       | S75           |
| `selection_mismatch`  | `input_type` 或輸出類型的集合與第一步不同；內容區不能改第一步的選擇（Q14）                                                         | `["input_type"]` 或 `["outputs"]`       | S75           |
| `item_names_invalid`  | 有退回名稱的輸入類型：`item_names` 不是恰好那幾個字串，或任一個超過 `itemNameMaxLength`；沒有退回名稱的輸入類型卻帶了 `item_names` | `["item_names"]` 或 `["item_names", i]` | S161          |
| `source_mismatch`     | 宣告了 `entitySource` 的那一種：來源也在 `outputs` 裡卻沒有記錄，或記錄了但來源不在 `outputs` 裡                                   | `["outputs", i, "config", key]`         | S97、S98      |
| （片段的代碼）        | 每一項的 `config` 經 `validate_output_settings`，路徑接在 `["outputs", i, "config"]` 之後                                          | —                                       | S112、S160 等 |

排序：根層、`item_names`、`outputs` 的每一項依序；同一項先 `type` 的問題、再 `source_mismatch`、再片段的問題（片段內照 #760 的排序）。語法錯誤不是 `ConfigProblem`，由前端的解析器回行與字（Q8）。訊息字面由前端依 `code` 組出（結構錯誤「{輸出類型名稱} › {欄位路徑}：{原因}」，一次只顯示第一筆，Q8），後端不回訊息文字。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

回應只有平台設定與常數，新增的上限、範本、帶入形狀、實體來源與退回名稱也一樣；沒有任何使用者、任務、資料集或權限矩陣的內容，也不隨呼叫者改變。

**測試集答案隔離**：無風險。

- 這個端點不讀資料集、標準答案或任何受保護紀錄。
- 範本是平台寫的預設設定，不含答案；服務啟動時以 `validate_output_settings` 檢查每一份範本，帶著 `retiredKeys`（例如「顯示參考答案給標記者」）的範本讓服務起不來。
- `prefill` 與 `entitySource` 只宣告形狀與鍵名，不含任何資料值；它們也只讓前端讀**用途是輸出**的欄位（見下一節）。
- 標記員呼叫得到這個端點也只拿到同一份設定（Hard Rule 6；ADR-006 D4）。

### 錯誤

不變。錯誤外層的 `message` 依 A8 隨 `Accept-Language`；訊息不含權限鍵、角色、內部識別碼或堆疊。

| HTTP | code                 | 觸發條件                                                         |
| :--- | :------------------- | :--------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`      | 沒有 access cookie、token 驗不過或過期，或帳號已停用或刪除       |
| 403  | `PERMISSION_DENIED`  | 呼叫者系統角色的「建立新任務」那一格關閉、缺列，或矩陣版本列缺漏 |
| 405  | `METHOD_NOT_ALLOWED` | 用 `GET` 以外的 method                                           |
| 406  | `NOT_ACCEPTABLE`     | `Accept-Language` 協商失敗                                       |
| 500  | `INTERNAL_ERROR`     | 讀權限矩陣失敗或其他未預期的錯誤                                 |

沒有 `400`、`404`、`409`、`422`。`output_settings.json` 或 `creation_options.json` 的新宣告不合規則時（範本過不了檢查、形狀不在集合、`itemNames` 個數不對），服務在啟動時就以 `OutputSettingsError` 或 `TaskCreationOptionsError` 失敗，不會在請求時回錯誤。

## 帶入的資料不經 API：Worker 的訊息契約

瀏覽器內的契約，不是 HTTP，但前端的 Worker 與頁面要照它對齊；它取代 ui-design §資料來源「預覽與帶入的資料」那一列的「做法待 `system-design.md` 定」。訊息照 #759 的做法帶 request id，頁面逐欄驗證 Worker 回的訊息（`worker-messages.ts`、`message-guards.ts`），不合就當成讀不出來。

**請求**（每個檔案一個工作，依上傳順序排進既有的佇列）：

| 欄位            | 型別                                                                  | 說明                                                                                                        |
| :-------------- | :-------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- |
| `kind`          | `"prefill"`                                                           | 工作種類                                                                                                    |
| `sourcePath`    | `SourcePath`                                                          | 目前的資料列來源                                                                                            |
| `outputColumns` | string[]                                                              | 用途是輸出的欄位名稱；**只有這些欄位的值會被讀進彙總**                                                      |
| `limits`        | `{ maxDepth, maxNodes, maxTextLength, distinctValuesMax, errorsMax }` | 取自 `LabelTreeField`、`TaskCreationLimits.prefillDistinctValuesMax` 與前端常數 `PREFILL_ERRORS_MAX`（100） |

**回應** `PrefillFileSummary`（全部有上限；頁面照 `summary-budget.ts` 的做法檢查，超出就拒收，整次帶入當成「讀不出」：改用預設設定、不擋前進（Q25），**不是**資料錯誤，因為拿不到列號）：

| 欄位          | 型別                               | 說明                                                                                                                                                                                                                                                                                                                                                              |
| :------------ | :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recordCount` | integer                            | 這個檔案在資料列來源下的筆數，給跨檔連續編號                                                                                                                                                                                                                                                                                                                      |
| `columns`     | `[string, PrefillColumnSummary][]` | 每一個輸出欄位一份                                                                                                                                                                                                                                                                                                                                                |
| `firstRecord` | `PrefillFirstRecord \| null`       | **每個檔案**都回：這個檔案在目前資料列來源下的第一筆，每個輸出欄位的完整預標記（字串最多 `PREFILL_TEXT_MAX`，10,000 字；作答框依 `max_length` 截斷在畫面做）；沒有紀錄時是 `null`。請求沒有「你是第一個檔案」的旗標，頁面以 `firstPrefillRecord` 依檔案順序取第一個不是 `null` 的，就是 #760 D4 的「第一筆」。**不含任何輸入欄位的內容或長度**，Worker 不檢查位置 |

`PrefillColumnSummary`：`shape`（`PrefillShape`、`"mixed"`、`"unknown"` 或 `"empty"`；`empty` 是這個檔案在這一欄完全沒有值，`unknown` 是有值但認不出，跨檔合併時 `empty` 不蓋掉別的檔案認得出的形狀）；依形狀的彙總（不重複值、合併的樹、每個鍵的最小值最大值與有沒有小數（最多 1,000 個鍵）、不重複的語意類型，各依出現順序）；`selectionCounts`（integer[]，第 c 個是「選了至少 c 個的第一列」，長度不超過 `maxNodes`，給 S157 不重讀就能指出列）；`errors`（`{ row, code }[]`，`row` 從 1 起算，最多 `errorsMax` 筆）與 `errorCount`。`code` 是 `mixed_shapes`、`non_string_segment`、`other_parent`、`not_from_root`、`too_many_values` 五個之一，觸發條件與原因文字見 `system-design.md` §資料錯誤的代碼。`not_from_root` 同時涵蓋「路徑沒有從根開始」與「對不上任何一條完整路徑」（S159，維護者 2026-12-15 裁定）；停在分支節點的路徑不算錯誤。

位置檢查（S162、Q12）在頁面以 `checkPrefillPositions` 做：原文長度 L 取 #760 `FirstRecordView` 裡第一個輸入欄位那一格，項目對也只看第一個輸入欄位（維護者 2026-12-15 裁定，規格缺口記在 #1079）。依那一格的種類（照 design D7）：`text` → L 是 `length`（完整長度；畫面上單一項目截在 500 字、項目對每塊截在 300 字）；`empty` → L 是 0；`raw`（含對話串與未確認的物件）、`omitted`，或整個檢視是 `null` → 只略過 `end > L`。`start`、`end` 不是整數、`start < 0` 或 `start >= end` 不論哪一種都一律拒絕。被拒的放進 `rejected`，其餘照常。

頁面以 `mergePrefillSummaries` 依檔案順序合併（列號加上前面檔案的 `recordCount`；沒有資料錯誤時與一次讀完相同，有錯誤時第一筆錯誤的列號與代碼相同，畫面只顯示第一筆），再以 `planPrefill` 依 `TaskPrefillDeclaration` 對到輸出類型並種出設定，最後經 `validateTaskConfig`。合併後列號跨檔連續（Q7）；資料錯誤併進第二步的問題清單、排在設定問題之後，「下一步」因此不能點（Q1）；讀不出檔案或被取消不擋前進（Q25）。換資料集、資料列來源或欄位用途時清掉「已帶過」的依據，再進第二步重新帶入並覆蓋上次帶入的值（Q4）。結果只在新增任務的記憶體 store。

## 預期的 openapi.json 與前端型別異動

由實作那一組重新匯出與產生，不手寫。

- `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`：
  - `/api/v1/task-creation-options` 的路徑、method、`operationId`、`tags`、回應碼都不變。
  - `LabelTreeField` 多三個必有的 integer：`maxDepth`、`maxNodes`、`maxTextLength`。
  - `TaskOutputSettings` 多三個必有的欄位：`template`（`additionalProperties: true` 的物件或 `null`）、`prefill`（`TaskPrefillDeclaration` 或 `null`）、`entitySource`（`TaskEntitySource` 或 `null`）。
  - `TaskCreationLimits` 多三個必有的 integer：`configFileMaxBytes`、`itemNameMaxLength`、`prefillDistinctValuesMax`。
  - `TaskInputTypeOption` 多 `itemNameFallbacks`（string 陣列或 `null`），必有。
  - 新元件：`TaskPrefillDeclaration`、`TaskEntitySource`；`PrefillShape` 是 `enum`，八個值。
  - 其餘元件不變。`SettingsProblem` 與 `ConfigProblem` 本單不出現在 OpenAPI，因為沒有端點回它們；#762 的錯誤回應用到時才加。
- `frontend/src/api/generated/`：`pnpm --filter frontend api:generate` 後多上面的欄位與型別。
  - 前端只經這份產生的 client 呼叫（A6）。
  - `TaskOutputSettings.template` 產生的型別是 `{ [key: string]: unknown } | null`，不得以 `any` 接。
  - 對 `PrefillShape` 做窮舉的 `switch`。
  - `ConfigProblemCode` 與新的 `SettingsProblemCode` 值由前端的檢查模組自己定義，前後端一致靠共用案例清單，不是靠產生的型別。

## 與 ui-design 的對齊

`ui-design.md` §資料來源 有三列「待對齊」，答案如下；快取鍵與重讀時機照 ui-design 寫的，和建立選項相同。

| ui-design 預期的資料                                                 | 本契約                                                                                                                                                                                                    |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 範本按鈕的範本內容與按鈕文字，放在 `settings` 宣告裡、以輸出類型為鍵 | 一致：`settings.template`（每種 0 或 1 份，`null` 時用預設設定，Q6）。按鈕文字「套用預設範本：{輸出類型名稱}」由 ui-design §文案 組                                                                       |
| 帶入用的形狀判斷由 `settings` 宣告提供                               | 一致：`settings.prefill`（`shapes`、`seeds`）。形狀**辨識**（一欄資料是哪一種形狀）在 Worker，形狀**對應**（對到哪一種輸出類型）依宣告；多個相符時不帶入（Q11）                                           |
| 預覽與帶入的資料（第一筆、所有紀錄的輸出欄位、完整原文）             | 不經 API。**與 ui-design 的預期不同**：資料不是第一步讀檔時就產生，而是進第二步時另排一種 Worker 工作 `prefill` 從 `File` 重讀（理由見 `system-design.md` §從資料集帶入的資料從哪裡來）；訊息契約見上一節 |

第三列的差異會影響畫面：ui-design §畫面狀態「loading」寫「帶入用的資料在第一步讀資料集時就已產生」，並留了「若帶入另跑非同步計算，進第二步時的等待畫面待對齊」。帶入確實是非同步的，所以第二步要有「帶入讀取中」的狀態，以及帶入被取消、失敗時的呈現；ui-design 已在 `cb6efb24` 補上，呈現照 Q25（讀取中「下一步」不能點，取消不顯示訊息，失敗顯示 error Alert、不擋前進）。

另有兩點和 ui-design 的寫法一致、在此確認：

- 實體來源的記錄（S97、S98）由 `entitySource` 宣告推得，面板上沒有控制項，與 ui-design §整合預覽 相同。
- 項目對名稱卡是否出現依 `itemNameFallbacks` 是不是 `null`，不依輸入類型的 key；退回名稱的字由後端依語言給，ui-design §文案 的「句子 A／句子 B」與英文寫進 `creation_options.json`。

## 依賴的決議

改到本契約的決議；其餘決議只影響前端或 ui-design，不改回應形狀。

| 決議          | 本契約怎麼寫                                                                                                                   |
| :------------ | :----------------------------------------------------------------------------------------------------------------------------- |
| Q1            | 資料錯誤併進第二步的問題清單、設定問題在前（Worker 訊息契約一節）                                                              |
| Q2            | `TaskEntitySource` 只有 `key` 與 `outputType`；單獨使用時的既有實體只取自己那一欄三元組的兩端                                  |
| Q3            | 範本與上傳只載入設定內容區，按「儲存」才套用                                                                                   |
| Q4            | 換資料集、資料列來源或欄位用途後重新帶入                                                                                       |
| Q6            | `TaskOutputSettings.template` 是單一物件或 `null`，沒有範本清單，不保留組合範本                                                |
| Q7、Q8        | 資料錯誤的列號跨檔連續；設定內容錯誤的位置由 `ConfigProblem.path` 組成                                                         |
| Q11           | `TaskPrefillDeclaration.shapes` 只宣告接受的形狀；對應規則在前端                                                               |
| Q1（S157）    | `TaskPrefillDeclaration.selectionLimit` 宣告上限讀哪個欄位，不靠欄位順序推測（Hard Rule 5）                                    |
| Q12           | `PrefillFileSummary.firstRecord` 是唯一做位置檢查的地方                                                                        |
| Q14           | 整份設定的形狀與 `selection_mismatch`                                                                                          |
| Q15、Q17、Q18 | `TaskCreationLimits` 多 `configFileMaxBytes`、`itemNameMaxLength`、`prefillDistinctValuesMax`；`item_names_invalid` 含字數上限 |
| Q16、Q19      | 不改回應；資料集的鍵名表與項目對的 span 對法由 design 寫                                                                       |
