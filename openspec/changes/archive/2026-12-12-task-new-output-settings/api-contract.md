# API Contract

本 change 不新增端點。第二步「標記設定檔」要的每一種輸出類型的設定宣告，掛在既有的 `getTaskCreationOptions` 回應裡，做法是在每個輸出類型上**新增**一個 `settings` 欄位（理由見 `system-design.md` §為什麼宣告放在後端的設定）。第二步的設定值、預覽的資料與試標都只在瀏覽器，建立任務之前不送到後端。建立任務的端點屬 #762。

本契約只寫這次改到的部分。`getTaskCreationOptions` 沒有改的部分（請求、標頭、其餘回應欄位、錯誤）以 #759 的契約與 `backend/openapi.json` 為準，不重抄。#759 的契約在 `openspec/changes/archive/2026-12-12-task-new-basics/api-contract.md`。

## 端點總覽

| Method | Path                            | operationId              | 模組（tag） | 角色                                                           | 異動                                    |
| :----- | :------------------------------ | :----------------------- | :---------- | :------------------------------------------------------------- | :-------------------------------------- |
| GET    | `/api/v1/task-creation-options` | `getTaskCreationOptions` | `task`      | 平台成員、系統管理員（「建立新任務」那一格開著）；不看任務角色 | 修改：回應的每個輸出類型新增 `settings` |

- **operationId 不變**：仍是 `getTaskCreationOptions`，由 `generate_unique_id_function`（`app/core/openapi.py` 的 `generate_operation_id`）算出，不手寫、不覆寫。這次沒有新路徑，不會產生新的 operationId。
- **tag 不變**：`task`，等於 `backend/app/modules/task/`。
- **不是 BREAKING**：只在 `TaskCreationOutputType` 加一個必有的欄位，加上幾個新元件。既有欄位的名稱、型別、順序與錯誤都不變。前端第一步只讀 `key` 與 `name`，不受影響。重新產生 `frontend/src/api/generated/` 之後，型別多一個欄位。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動     | 摘要                                                                                                                                                                                                          |
| :--------------------------- | :-------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `endpoint-authorization.mdx` | §端點     | 修改     | `getTaskCreationOptions` 那一列：遮蔽欄的回應內容加上設定宣告，註明「顯示參考答案給標記者」只以要移除的舊鍵出現、不會是欄位；來源欄加 `output_settings.json`（規劃中）。角色、`task.create` 與 PRD 的格都不變 |
| `endpoint-authorization.mdx` | §決策紀錄 | 新增一列 | 2026-12-12，規劃，待實作後依程式校正                                                                                                                                                                          |

`error-codes.mdx` 不改：沒有新的錯誤碼，這個端點會回的錯誤碼也沒變。`endpoint-authorization.mdx` 那一列沒有超出 PRD §權限矩陣，只用「03 新增任務」，兩個系統角色都是 `C`。

## getTaskCreationOptions

- **Method / Path**：`GET /api/v1/task-creation-options`
- **模組（tag）**：`task`
- **角色**：不變，照 #759 的契約：
  - 授權依賴 `require_permission(task.create)`：只認 httpOnly cookie，角色取自資料庫；呼叫者系統角色的「建立新任務」那一格，與 PRD 上限取交集後是開的才放行。
  - 平台成員與系統管理員（含 Seeder 管理員）都可以。不讀任務角色，因為這一頁在任務存在之前使用。
  - 每次請求都重看權限，不快取。
- **用途**：
  - 第一步的三組選擇與上限（不變）。
  - **第二步**：每一種輸出類型的面板欄位、必填、預設值、檢查參數，預覽的互動種類與四個宣告。
  - 第二步不另發請求，進頁或切回頁籤時拿到的這一份回應就是第二步的全部宣告。

### Request

不變。

| 位置   | 欄位              | 型別   | 必填 | 驗證                                                                                                                                                        |
| :----- | :---------------- | :----- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| header | `Accept-Language` | string | 否   | 依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工) 協商 `en` 或 `zh-TW`；缺少或空白時為 `en`；協商失敗回 `406` |
| cookie | access token      | —      | 是   | httpOnly cookie；不收 `Authorization` header                                                                                                                |

沒有 path、query 或 body。未宣告的 query 參數一律忽略（A2）。`GET` 不經 CSRF 驗證。

### Response

- 成功是 `200`，包一層 envelope。
- 外層的 `message` 與 `Content-Language` 依 A8 固定為 `Success`、`en`。
- `data` 裡給人看的字隨請求語言。這次新增的字有：`label`、`hint`、`addLabel`、`placeholder`、選項的 `label`、`rejectedKeys[].message`，以及 `text` 種類的 `default`。
- key、種類、限制、數值預設值與順序都不隨語言改變。
- 回應標頭不變：`Cache-Control: private, no-store`、`Vary: Accept-Language`。

`TaskCreationOutputType`（修改，在 `categories[].outputTypes[]` 裡）：

| 欄位       | 型別                 | nullable | 說明                                       |
| :--------- | :------------------- | :------- | :----------------------------------------- |
| `key`      | string               | 否       | 不變                                       |
| `name`     | string               | 否       | 不變                                       |
| `settings` | `TaskOutputSettings` | 否       | **新增**。這一種輸出類型的設定宣告；一定有 |

`TaskOutputSettings`（新增）：

| 欄位                | 型別                 | nullable | 說明                                                                                                                                                                                                     |
| :------------------ | :------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview`           | `PreviewKind`        | 否       | 預覽的互動種類，封閉集合：`span_tagging`、`entity_spans`、`relation_triples`、`single_choice`、`tree_choice`、`slider`、`slider_list`、`free_text`。前端以它從預覽元件的登錄表選元件，不看輸出類型的 key |
| `rendersInput`      | boolean              | 否       | 這一種自己完整呈現輸入。選了的輸出類型裡只要有一個是 `true`，就不顯示通用的輸入文字區塊（§標記預覽的共通規則 第 6、7 條）                                                                                |
| `rendersEvidence`   | boolean              | 否       | 這一種在預覽最上方顯示背景參考（第 9 條）；沒有指定背景欄位時不顯示空區塊                                                                                                                                |
| `showsPreviewTitle` | boolean              | 否       | 預覽上方要不要顯示輸出類型名稱當卡片標題（補充條：序列標註與自由文字是 `false`）                                                                                                                         |
| `previewOrder`      | integer              | 否       | 預覽的先後，小的在前；各輸出類型之間不重複。只管預覽（Q8）；面板的先後與序號照第一步的勾選順序，不讀它（Q16）                                                                                            |
| `fields`            | `TaskSettingField[]` | 否       | 面板的欄位，依面板順序。這一種自己的欄位在前，平台統一附加的「允許無法判定」在最後；至少一個                                                                                                             |
| `rejectedKeys`      | `TaskRejectedKey[]`  | 否       | 設定片段帶著就判為錯誤的鍵，可以是空陣列                                                                                                                                                                 |
| `retiredKeys`       | string[]             | 否       | 讀進設定時要移除的舊鍵，可以是空陣列；不會和任何欄位的 key 相同                                                                                                                                          |

`TaskRejectedKey`（新增）：

| 欄位      | 型別   | nullable | 說明                                                   |
| :-------- | :----- | :------- | :----------------------------------------------------- |
| `key`     | string | 否       | 被拒絕的鍵，例 `allow_overlapping`                     |
| `message` | string | 否       | 請求語言的說明，前端在 `rejected_key` 的錯誤旁原樣顯示 |

#### `TaskSettingField`：以 `kind` 區分的九種

OpenAPI 是 `oneOf` 加 `discriminator: { propertyName: kind }`，前端產生的型別是以 `kind` 區分的聯集，不需要用 `any`。每一種都有下面這組共通欄位：

| 欄位       | 型別        | nullable | 說明                                                                                  |
| :--------- | :---------- | :------- | :------------------------------------------------------------------------------------ |
| `key`      | string      | 否       | 設定片段裡的鍵，小寫字母與底線；同一種輸出類型內不重複。`dimension` 種類的 key 見下表 |
| `kind`     | `FieldKind` | 否       | 九種之一，決定編輯元件、值的形狀與檢查規則                                            |
| `label`    | string      | 否       | 欄位標籤（請求語言）                                                                  |
| `required` | boolean     | 否       | 必填                                                                                  |
| `hint`     | string      | 是       | 提示文字（請求語言），沒有時是 `null`                                                 |

各種類多出的欄位、`default` 的型別，以及設定片段裡這個欄位的值的形狀：

| `kind`           | 多出的欄位                                               | `default` 的型別                 | 設定片段裡的值                                                                                                                                            |
| :--------------- | :------------------------------------------------------- | :------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label_list`     | `addLabel`: string（依語境的「新增」字樣）               | `TaskLabelItem[]`                | `{ name: string, color: string }[]`                                                                                                                       |
| `label_tree`     | `addLabel`: string                                       | `TaskLabelNode[]`                | `{ id: string, name: string, color: string \| null, children: […] }[]`                                                                                    |
| `tag_list`       | `placeholder`: string \| null                            | string[]                         | `string[]`                                                                                                                                                |
| `choice`         | `options`: `TaskSettingChoice[]`（至少兩個）             | string（必是某個選項的 `value`） | `string`                                                                                                                                                  |
| `boolean`        | —                                                        | boolean                          | `boolean`                                                                                                                                                 |
| `number`         | `minimum`: number \| null；`integer`: boolean            | number \| null                   | `number`；選填時可為 `null`                                                                                                                               |
| `text`           | `maxLength`: integer \| null（以 Unicode code point 計） | string（請求語言）               | `string`                                                                                                                                                  |
| `dimension`      | `dimensionKeys`: `TaskDimensionKeys`                     | `TaskDimension`                  | 片段裡**四個平坦的鍵**，鍵名由 `dimensionKeys` 指定（單維度是 `dimension_name`、`min`、`max`、`step`）。這個欄位的 `key` 只用來識別面板，片段裡沒有這個鍵 |
| `dimension_list` | `minItems`: integer（≥ 1）                               | `TaskDimension[]`                | `{ name: string, min: number, max: number, step: number }[]`                                                                                              |

子型別（新增）：

| 元件                | 欄位                                                                                 | 說明                                                                                      |
| :------------------ | :----------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| `TaskLabelItem`     | `name`: string；`color`: string                                                      | `color` 是 `#RRGGBB`                                                                      |
| `TaskLabelNode`     | `id`: string；`name`: string；`color`: string \| null；`children`: `TaskLabelNode[]` | 遞迴，OpenAPI 以 `$ref` 指向自己。`id` 在整棵樹內不重複；沒有子節點時 `children` 是空陣列 |
| `TaskSettingChoice` | `value`: string；`label`: string                                                     | `label` 是請求語言                                                                        |
| `TaskDimension`     | `name`: string；`min`: number；`max`: number；`step`: number                         | 數值可以是小數                                                                            |
| `TaskDimensionKeys` | `name`: string；`min`: string；`max`: string；`step`: string                         | 四個值是設定片段裡的鍵名                                                                  |

JSON 型別：所有數值都是 JSON number，沒有大整數，不必以字串回傳。

#### 八種輸出類型的宣告

先後值照 clarification Q8：序列標註、實體辨識、關係識別在前，其餘照輸出類型名單的順序，自由文字最後，各類型不重複。`entity_recognition` 的 `allow_overlapping` 預設 `false`，照 clarification P3。多標籤本單的編輯器與預覽只做一層，資料形狀仍是 `label_tree`（Q3）。標籤與預設的字照原型（M4 裁定），最終字面以 ui-design 為準。

| 輸出類型（`key`）         | `preview`          | `rendersInput` | `rendersEvidence` | `showsPreviewTitle` | `previewOrder` | `fields`（不含最後的 `allow_bypass`）與預設值                                                                                                                       | `rejectedKeys`      | `retiredKeys`                                   |
| :------------------------ | :----------------- | :------------- | :---------------- | :------------------ | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------ | :---------------------------------------------- |
| `sequence_tagging`        | `span_tagging`     | true           | false             | false               | 10             | `entities`（`label_list`，必填；PER、ORG、LOC）、`snap_unit`（`choice`，必填；`character`）                                                                         | `allow_overlapping` | —                                               |
| `entity_recognition`      | `entity_spans`     | true           | false             | true                | 20             | `entities`（`label_list`，必填；target、aspect、opinion）、`snap_unit`（`choice`，必填；`character`）、`allow_overlapping`（`boolean`，選填；`false`）              | —                   | —                                               |
| `relation_identification` | `relation_triples` | true           | false             | true                | 30             | `relation_types`（`tag_list`，選填；空陣列）                                                                                                                        | —                   | —                                               |
| `single_label`            | `single_choice`    | false          | false             | true                | 40             | `label_options`（`label_list`，必填；positive、neutral、negative）                                                                                                  | —                   | —                                               |
| `multi_label`             | `tree_choice`      | false          | false             | true                | 50             | `label_options`（`label_tree`，必填；一層清單：原型的兩個根節點 emotion、surprise，不帶子節點，P6）、`max_selections`（`number`，選填，整數，下限 0；`0` 代表不限） | —                   | —                                               |
| `single_dimension`        | `slider`           | false          | false             | true                | 60             | `dimension`（`dimension`，必填；`dimensionKeys` 為 `dimension_name`、`min`、`max`、`step`；預設 score、1、5、1）                                                    | —                   | —                                               |
| `multi_dimension`         | `slider_list`      | false          | false             | true                | 70             | `dimensions`（`dimension_list`，必填，`minItems` 1；valence 1–9 間距 1、arousal 1–9 間距 1）                                                                        | —                   | —                                               |
| `free_text`               | `free_text`        | true           | true              | false               | 90             | `input_instruction`（`text`，必填，100 字）、`output_instruction`（`text`，必填，100 字）、`max_length`（`number`，選填，整數，下限 1；512）                        | —                   | `show_reference`、`show_reference_to_annotator` |

每一種的 `fields` 最後都是同一個 `allow_bypass`（`boolean`，選填，預設 `true`），由後端從 `commonFields` 附加。

#### 範例

`Accept-Language: zh-TW`，只展開「回歸」與「生成」兩個大分類，其他照同一個形狀。

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "categories": [
      {
        "key": "regression",
        "name": "回歸",
        "selection": "single",
        "outputTypes": [
          {
            "key": "single_dimension",
            "name": "單維度",
            "settings": {
              "preview": "slider",
              "rendersInput": false,
              "rendersEvidence": false,
              "showsPreviewTitle": true,
              "previewOrder": 60,
              "fields": [
                {
                  "key": "dimension",
                  "kind": "dimension",
                  "label": "維度設定",
                  "required": true,
                  "hint": null,
                  "dimensionKeys": {
                    "name": "dimension_name",
                    "min": "min",
                    "max": "max",
                    "step": "step"
                  },
                  "default": { "name": "score", "min": 1, "max": 5, "step": 1 }
                },
                {
                  "key": "allow_bypass",
                  "kind": "boolean",
                  "label": "允許無法判定 (Bypass)",
                  "required": false,
                  "hint": null,
                  "default": true
                }
              ],
              "rejectedKeys": [],
              "retiredKeys": []
            }
          },
          {
            "key": "multi_dimension",
            "name": "多維度",
            "settings": {
              "preview": "slider_list",
              "rendersInput": false,
              "rendersEvidence": false,
              "showsPreviewTitle": true,
              "previewOrder": 70,
              "fields": [
                {
                  "key": "dimensions",
                  "kind": "dimension_list",
                  "label": "維度設定",
                  "required": true,
                  "hint": null,
                  "minItems": 1,
                  "default": [
                    { "name": "valence", "min": 1, "max": 9, "step": 1 },
                    { "name": "arousal", "min": 1, "max": 9, "step": 1 }
                  ]
                },
                {
                  "key": "allow_bypass",
                  "kind": "boolean",
                  "label": "允許無法判定 (Bypass)",
                  "required": false,
                  "hint": null,
                  "default": true
                }
              ],
              "rejectedKeys": [],
              "retiredKeys": []
            }
          }
        ]
      },
      {
        "key": "generation",
        "name": "生成",
        "selection": "multiple",
        "outputTypes": [
          {
            "key": "free_text",
            "name": "自由文字",
            "settings": {
              "preview": "free_text",
              "rendersInput": true,
              "rendersEvidence": true,
              "showsPreviewTitle": false,
              "previewOrder": 90,
              "fields": [
                {
                  "key": "input_instruction",
                  "kind": "text",
                  "label": "輸入區說明",
                  "required": true,
                  "hint": "顯示在輸入內容上方，告訴標記員要閱讀或處理什麼。例：請閱讀以下文章",
                  "maxLength": 100,
                  "default": "請閱讀以下內容"
                },
                {
                  "key": "output_instruction",
                  "kind": "text",
                  "label": "作答區說明",
                  "required": true,
                  "hint": "顯示在自由文字欄位上方，告訴標記員要輸入什麼。例：請用一句話摘要文章重點",
                  "maxLength": 100,
                  "default": "請輸入回答"
                },
                {
                  "key": "max_length",
                  "kind": "number",
                  "label": "最大字數",
                  "required": false,
                  "hint": null,
                  "minimum": 1,
                  "integer": true,
                  "default": 512
                },
                {
                  "key": "allow_bypass",
                  "kind": "boolean",
                  "label": "允許無法判定 (Bypass)",
                  "required": false,
                  "hint": null,
                  "default": true
                }
              ],
              "rejectedKeys": [],
              "retiredKeys": ["show_reference", "show_reference_to_annotator"]
            }
          }
        ]
      }
    ],
    "inputTypes": [
      { "key": "single_item", "name": "單一項目", "inputFieldCount": 1 },
      { "key": "item_pair", "name": "項目對", "inputFieldCount": 2 }
    ],
    "autoInputGuess": {
      "cues": ["text", "content", "sentence", "passage", "document", "body", "context"],
      "limitWithoutInputType": 1
    },
    "limits": {
      "taskNameMaxLength": 100,
      "datasetFileMaxBytes": 209715200,
      "datasetMinRecords": 2
    }
  },
  "timestamp": "2026-12-12T08:00:00Z",
  "traceId": "0f8e7c1a2b3d4e5f6a7b8c9d0e1f2a3b"
}
```

`Accept-Language: en` 時：

- 外層的 `message` 與 `Content-Language` 不變。
- 字換成英文，例如 `Input section instruction`、`Read the following content`、`Enter your response`、`Max length`。
- key、`kind`、`preview`、四個宣告、`previewOrder`、限制與數值預設值都不變。

多標籤的 `label_options` 欄位（P6：一層的預設清單，取原型的根層節點、拿掉子節點；`emotion` 在原型沒有顏色，所以是 `null`。原型那段講「父、子標籤分別勾選」的提示屬階層標籤，本單是一層清單，所以 `hint` 是 `null`，由 #761 帶回）：

```json
{
  "key": "label_options",
  "kind": "label_tree",
  "label": "標籤選項",
  "required": true,
  "hint": null,
  "addLabel": "新增根標籤",
  "default": [
    { "id": "emotion", "name": "emotion", "color": null, "children": [] },
    { "id": "surprise", "name": "surprise", "color": "#F59E0B", "children": [] }
  ]
}
```

序列標註的 `rejectedKeys` 範例：

```json
[
  {
    "key": "allow_overlapping",
    "message": "序列標註永遠不重疊，不接受「允許重疊標記」，請移除這個設定。"
  }
]
```

### 共用的檢查規則

U7 的答覆（clarification P5）：**檢查規則後端也有一份。** `system-design.md` 已設計 `task/output_settings.py` 的 `validate_output_settings`，它是依宣告檢查一份設定片段的唯一後端實作：

- 本單用它在服務啟動時驗每一份預設值。
- #762 建立任務前的重驗也呼叫它。
- 前端 ui-design 的 `validate-label-config.ts` 照同一份宣告、同一組代碼實作，給畫面即時判斷用。
- 兩邊用同一份案例清單鎖住（system-design 技術待決第 1 列）。

這組規則在本單**不經任何端點回傳**：第二步的檢查在前端完成，本單沒有送出設定的請求。下面是前後端共同的形狀，#762 的錯誤回應要沿用它。

一個問題（Python 是 `SettingsProblem(output_type, path, code)`；JSON 與前端用 camelCase）：

| 欄位         | 型別                  | 說明                                                                                                         |
| :----------- | :-------------------- | :----------------------------------------------------------------------------------------------------------- |
| `outputType` | string                | 輸出類型的 key                                                                                               |
| `path`       | (string \| integer)[] | 從設定片段的鍵開始的路徑，例 `["dimensions", 1, "step"]`、`["entities", 0, "name"]`、`["allow_overlapping"]` |
| `code`       | `SettingsProblemCode` | 下表之一                                                                                                     |

`SettingsProblemCode` 的值與觸發條件：

| `code`              | 觸發條件                                                                     | 適用的 `kind`                          | 對到的驗收               |
| :------------------ | :--------------------------------------------------------------------------- | :------------------------------------- | :----------------------- |
| `required`          | 必填欄位沒有值，或清單是空的                                                 | `dimension_list` 以外的全部            | S77                      |
| `wrong_type`        | 值的型別不對（含布林冒充數字、`NaN`、`Infinity`）                            | 全部                                   | —                        |
| `blank_item`        | 清單項目或樹節點的名稱、標籤列的項目，去掉空白後是空的                       | `label_list`、`label_tree`、`tag_list` | S147                     |
| `invalid_color`     | 顏色不是 `#RRGGBB`                                                           | `label_list`、`label_tree`             | —                        |
| `duplicate_id`      | 樹節點的 `id` 在整棵樹內重複                                                 | `label_tree`                           | —                        |
| `not_an_option`     | 值不是任何一個選項的 `value`                                                 | `choice`                               | —                        |
| `below_minimum`     | 小於 `minimum`                                                               | `number`                               | —                        |
| `not_an_integer`    | `integer` 為 `true` 卻有小數                                                 | `number`                               | —                        |
| `blank_text`        | 必填文字、維度名稱去掉空白後是空的                                           | `text`、`dimension`、`dimension_list`  | S149                     |
| `too_long`          | 超過 `maxLength`                                                             | `text`                                 | S148                     |
| `min_not_below_max` | 最小值不小於最大值                                                           | `dimension`、`dimension_list`          | S144                     |
| `step_not_positive` | 間距不大於 0                                                                 | `dimension`、`dimension_list`          | S145                     |
| `too_few_items`     | 維度少於 `minItems`，含沒有這個鍵與空陣列；這時只回這一條，不另回 `required` | `dimension_list`                       | S146                     |
| `rejected_key`      | 帶著 `rejectedKeys` 列的鍵；前端顯示那一列的 `message`                       | 片段層                                 | S150                     |
| `retired_key`       | 帶著 `retiredKeys` 列的鍵。前端讀進設定時應已移除，還出現就代表漏了一步      | 片段層                                 | S152、S153（後端那一道） |
| `unknown_key`       | 帶著宣告以外的鍵（`rejectedKeys` 列的鍵判為 `rejected_key`，不判這一條）     | 片段層                                 | —                        |

排序：依欄位宣告的順序，同一個欄位依上表的順序。片段層的三條排在所有欄位之後。阻擋訊息的字面由前端依 `code` 與欄位的 `label` 組出（ui-design §文案）。後端不回訊息文字。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

回應只有平台設定與常數，新增的 `settings` 也一樣。宣告裡沒有任何使用者、任務、資料集或權限矩陣的內容，也不隨呼叫者改變。

**測試集答案隔離**：無風險，宣告還多加一道保證。

- 這個端點不讀資料集、標準答案或任何受保護紀錄。
- 宣告裡沒有答案。自由文字的「顯示參考答案給標記者」在服務啟動時就不可能成為欄位：載入時擋下欄位 key 與 `retiredKeys` 撞名。它只以 `retiredKeys` 出現，讓前端讀進舊設定時移除、讓 #762 的重驗拒絕（S152、S153）。
- 標記員能不能呼叫這個端點只看他的系統角色那一格；呼叫得到也只拿到同一份設定。
- 預覽的資料不經這個端點，見下一節（Hard Rule 6；ADR-006 D4）。

### 錯誤

不變。錯誤外層的 `message` 依 A8 隨 `Accept-Language`；訊息不含權限鍵、角色、內部識別碼或堆疊。

| HTTP | code                 | 觸發條件                                                         |
| :--- | :------------------- | :--------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`      | 沒有 access cookie、token 驗不過或過期，或帳號已停用或刪除       |
| 403  | `PERMISSION_DENIED`  | 呼叫者系統角色的「建立新任務」那一格關閉、缺列，或矩陣版本列缺漏 |
| 405  | `METHOD_NOT_ALLOWED` | 用 `GET` 以外的 method                                           |
| 406  | `NOT_ACCEPTABLE`     | `Accept-Language` 協商失敗                                       |
| 500  | `INTERNAL_ERROR`     | 讀權限矩陣失敗或其他未預期的錯誤                                 |

沒有 `400`、`404`、`409`、`422`。`output_settings.json` 不合規則時，服務在啟動時就以 `OutputSettingsError` 失敗，不會在請求時回錯誤。

## 預覽的資料不經 API：Worker 摘要的字串上限

ui-design §資料來源 問：第一步 Worker 摘要的字串上限，會不會截掉第二步預覽要的文字？**會。現有的摘要不夠第二步用，要加一個專給預覽的檢視**。這是前端的資料，不影響本契約；clarification P1 已採下面的提案，交給 design 與 tasks。

現有的上限與它們對第二步的影響：

| 檢視與上限                                                                                                                                                       | 位置                                                                                                                                           | 對第二步的影響                                                                                                                                                                                                                                                                               |
| :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 欄位預覽表格的前 2 列（`TABLE_ROWS`）：每格的顯示字串上限 `CELL_TEXT_MAX` = 200，懸停的原始 JSON 上限 `CELL_RAW_MAX` = 600；陣列只留 `{ kind: "array", length }` | `frontend/src/features/task-management/task-new/dataset/record-views.ts` 第 23、25、37 行；`cellSummary` 第 119–131 行、`tableRow` 第 134 行起 | **不夠**。ui-design §標記預覽 說文字超過 500 字（項目對每塊 300 字）才截斷，表格格子 200 字就截了；JSON 物件只剩前三個鍵名；對話串欄位只剩筆數，沒有任何一則的文字                                                                                                                           |
| 清單標題的前 3 列（`TITLE_ROWS`）：每個字串欄位的 `text`、對話串子欄位的串接文字，上限 `TITLE_TEXT_MAX` = 2,000                                                  | 同檔第 27、38 行；`titleRow` 第 200–214 行                                                                                                     | **字數夠，但不可靠**。這些文字在 `fitSummary` 的填入順序裡排最後（第 4 步）。超出 `SUMMARY_BUDGET` 時，那一格與之後的格子都留 `""`，和「這一欄真的是空的」分不出來，會讓預覽誤顯示空值（S154 的「取不到就是空的」被誤用）。非字串的值是 `""`；對話串只有串接文字，沒有逐則的發言者與回覆對象 |
| 每個檔案摘要的總預算 `SUMMARY_BUDGET` = 4,000,000（字元加元素）                                                                                                  | `frontend/src/features/task-management/task-new/dataset/summary-budget.ts` 第 30 行；填入順序見第 13–24 行                                     | 表格的列屬於必要部分，不會被預算截掉，但上一列的 200 字上限已經不夠；清單標題的文字會被預算截掉                                                                                                                                                                                              |
| 單檔預覽的分頁 `PREVIEW_PAGE_CHARACTERS` = 1,000,000                                                                                                             | `frontend/src/features/task-management/task-new/dataset/analyze-dataset.ts` 第 64 行                                                           | 不適用。它是第一步「預覽單一檔案」以新的 Worker 重讀、回傳縮排後的 JSON 一頁，給人看原始紀錄，不是依欄位取值；而且每換一頁就重讀一次檔案                                                                                                                                                     |

給 design 的提案：

- 在 Worker 產生摘要時，多產生一個**預覽檢視**：目前資料列來源的第一筆紀錄，每一欄一份有上限的值。
  - 字串取到 500 字，並帶原長度與 `truncated`。原長度留給 #761 的 S162 判斷預標記位置有沒有超出原文。
  - 對話串欄位帶逐則的「發言編號、發言者、文字、回覆對象」，則數與每則字數都有上限，給第二步預覽的對話串呈現用（clarification Q14）。
  - 其他形狀照現有的 `cellSummary` 呈現。
- 依「每一欄」產生、不依用途產生，所以第一步改欄位用途時不必重讀檔案。
- 預覽檢視放進 `fitSummary` 的必要部分：一筆紀錄乘上欄數上限（#759 clarification Q21）是有界的大小，不會被預算截掉。這樣「是空的」只代表資料本身是空的。
- 預覽檢視只在記憶體，和其他摘要一樣在確認離開、關掉頁籤、登入狀態結束時清掉，不送後端、不進頁籤層。

## 預期的 openapi.json 與前端型別異動

由實作那一組重新匯出與產生，不手寫。

- `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`：
  - `/api/v1/task-creation-options` 的路徑、method、`operationId`、`tags`、回應碼都不變。
  - `TaskCreationOutputType` 多一個必有的 `settings`，`$ref` 指向 `TaskOutputSettings`。
  - 新元件：
    - `TaskOutputSettings`、`TaskRejectedKey`
    - 九個欄位元件 `LabelListField`、`LabelTreeField`、`TagListField`、`ChoiceField`、`BooleanField`、`NumberField`、`TextField`、`DimensionField`、`DimensionListField`。每一個的 `kind` 是單一值的 `enum`（`const`）；`fields` 的 `items` 是這九個的 `oneOf`，帶 `discriminator.mapping`。
    - `TaskLabelItem`、`TaskLabelNode`（遞迴）、`TaskSettingChoice`、`TaskDimension`、`TaskDimensionKeys`
    - `preview` 是 `enum`，八個值
  - 匯出時的 `rename_generic_components` 會連 discriminator mapping 一起改寫參照（`app/core/openapi.py` 第 248 行起），不需要特別處理。
  - 既有元件除了 `TaskCreationOutputType` 都不變。
  - `SettingsProblem` 本單不出現在 OpenAPI，因為沒有端點回它；#762 的錯誤回應用到時才加。
- `frontend/src/api/generated/`：`pnpm --filter frontend api:generate` 後，`TaskCreationOutputType` 多 `settings`，並多出上面的型別。
  - 前端只經這份產生的 client 呼叫（A6）。
  - 對 `kind` 與 `preview` 的聯集做窮舉的 `switch`，後端多一個值而前端沒有對應時，型別檢查就失敗。
  - `SettingsProblemCode` 的聯集由前端的檢查模組自己定義。前後端一致靠共用的案例清單，不是靠產生的型別。

## 與 ui-design 的對齊

`ui-design.md`（afc1f360）§資料來源「待對齊」那一列已有答案：**擴充 `getTaskCreationOptions` 的輸出類型名單，不另開端點**。快取鍵與重讀時機照 ui-design 寫的，和建立選項相同。

| ui-design 預期的資料                                                         | 本契約                                                                                                                                             |
| :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| key、名稱、分組                                                              | `categories[].outputTypes[].key`、`name`；分組是外層的 `categories[]`                                                                              |
| 欄位清單的種類（清單、選取吸附、標籤列、維度、單行文字、數字、開關、階層樹） | `kind`：`label_list`、`choice`、`tag_list`、`dimension` 或 `dimension_list`、`text`、`number`、`boolean`、`label_tree`                             |
| 必填、預設值、上下限、字數上限、雙語標籤、提示文字、清單的「新增」字樣       | `required`、`default`、`minimum`、`maxLength`、`label`、`hint`、`addLabel`。字只回請求語言那一份；換語言時重新取得（ui-design 已寫用前一份當佔位） |
| 「自帶輸入」「顯示背景」「不顯示卡片標題」三個宣告                           | `rendersInput`、`rendersEvidence`、`showsPreviewTitle`（是「顯示」，`false` 代表不顯示）                                                           |
| 先後等級                                                                     | `previewOrder`                                                                                                                                     |
| Bypass 由平台統一附加                                                        | 回應裡已附加在每一種 `fields` 的最後（`key` 為 `allow_bypass`）；後端的設定只寫一處                                                                |
| `validate-label-config.ts` 要不要放後端（U7）                                | 後端有 `validate_output_settings`，代碼見「共用的檢查規則」                                                                                        |

有三處和 ui-design 的寫法不同，都已由 clarification 決議，本契約的欄位不變：

1. **預覽的先後（Q8）**：`previewOrder` 各類型不重複、不平手，順序固定是序列標註、實體辨識、關係識別、單一標籤、多標籤、單維度、多維度、自由文字。ui-design 的「同一級內照勾選順序」拿掉。
2. **預覽元件的登錄表（Q9）**：以 `preview`（互動種類）為鍵，不用輸出類型的 key，新的輸出類型沿用既有互動時才能只改設定（S143）。ui-design 的 `output-preview-registry.ts` 照這個改。
3. **檢查的回傳（P2）**：規則回傳完整清單、排序固定，畫面只顯示第一筆。

`entity_recognition` 的 `showsPreviewTitle` 是 `true`，`relation_identification` 單獨使用時不顯示內層重複標題（ui-design §八種預覽互動），這是元件內的版面，不是另一個宣告。
