# System Design

本 change 實作規格 03-02 新增任務的第二步「標記設定檔」（#760 的 47 條驗收標準），範圍、需求矛盾與 11 題待決問題以 `system-analysis.md` 為準。那 11 題都還沒決議；本文依賴其中幾題時，在「依賴的待決問題」一節寫出採用的假設，題目照樣留給 clarification。

結論先講：**第二步要動後端，但只動設定與一個既有端點的回應**。

- 不新增端點：`GET /api/v1/task-creation-options`（`getTaskCreationOptions`）的每一個輸出類型多帶一份**設定宣告** `settings`，內容放在 `task` 模組新的設定檔 `output_settings.json`。
- 新增 `output_settings.py`：載入時對照輸出類型名單驗證宣告，並提供依宣告檢查一份設定的 `validate_output_settings`。本單用它在載入時驗每一份預設值；建立任務（#762）的重驗也用它。
- 回應的變更是**純新增欄位**，不是 BREAKING。
- 沒有新表、沒有 migration、不動 `app/core/`、沒有跨模組取用。第二步的設定在建立任務之前只在瀏覽器的記憶體裡（#759 決議 10），本單不寫入任何資料。

## 第二步要後端做什麼

| #   | 需求                                                                                                                            | 設計                                                                                                                                                                                                                     | 依據                                                                                                                                   |
| :-- | :------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 面板裡的設定欄位由平台的輸出類型清單決定，不寫死在這一頁；新增一種輸出類型時自動沿用同一套版面、選得到也看得到它的設定          | 每一種輸出類型的欄位、必填、標籤、限制與預設值寫在 `output_settings.json`，隨建立選項一起回傳；前端依欄位的 `kind` 選編輯元件，不依輸出類型的 key 分支                                                                   | §每一種輸出類型的設定欄位 第 4 條；§標記設定與標記預覽的版面 補充條；S72、S143、S214；Hard Rule 5；ADR-006 D1；security-agent-rules S7 |
| 2   | 「自己呈現輸入」的四種、背景參考只在自由文字、序列標註與自由文字不顯示卡片標題、預覽的固定先後，都依輸出類型自己的宣告推導      | 宣告帶 `rendersInput`、`rendersEvidence`、`showsPreviewTitle`、`previewOrder`；前端只讀這幾個值，不看任務名稱，也不寫死組合                                                                                              | §標記預覽的共通規則 第 6、7、9 條與補充條；S82、S83、S84、S85、S173                                                                    |
| 3   | 預覽的互動（圈選、建構三元組、單選、階層選擇、滑桿、作答框）                                                                    | 宣告帶互動種類 `preview`（封閉集合，八個值）；前端以它從預覽元件的登錄表選元件。新類型沿用既有互動時只加設定，新的互動種類是程式工作                                                                                     | §八種輸出類型的預覽互動；ADR-006 D1「全新的 output 能力仍要寫設定片段的 schema、registry 的 renderer」；S7 例外                        |
| 4   | 必填與設定內容的檢查（清單不得為空或有空白項目、最小值小於最大值、間距大於 0、至少一個維度、說明去空白後不得為空且最多 100 字） | 檢查規則**以欄位種類定義**，參數（必填、字數上限、下限、最少幾項）寫在宣告；前端（第二步的即時檢查、#761 的設定內容區與上傳）與後端（`validate_output_settings`，#762 建立前重驗）照同一份宣告、同一組規則代碼各實作一次 | §設定欄位表；§卡控機制 第二步各列；S77、S144–S149；system-analysis「一套檢查、三個入口」                                               |
| 5   | 「允許無法判定」由平台統一附加                                                                                                  | 只寫在 `output_settings.json` 的 `commonFields` 一處；service 組回應時附加到每一種的欄位最後；載入時擋下任何一種自己再宣告同名欄位                                                                                       | §每一種輸出類型的設定欄位 第 7 條；S151                                                                                                |
| 6   | 序列標註不得有「允許重疊標記」，帶著它要判為錯誤                                                                                | 宣告的 `rejectedKeys` 列出 `allow_overlapping` 與依語言的說明；檢查時判為 `rejected_key`，不默默改值                                                                                                                     | §每一種輸出類型的設定欄位 補充條；S150、S151；security-agent-rules S8                                                                  |
| 7   | 自由文字不得有「顯示參考答案給標記者」（含舊名），讀進舊設定要移除並補預設值                                                    | 宣告的 `retiredKeys` 列出舊鍵；載入時擋下任何欄位用到這些鍵，所以面板與預設值都不可能有它。讀進設定時的移除與補值在前端；後端的 `validate_output_settings` 把舊鍵判為 `retired_key`，建立任務時收到就拒絕                | §每一種輸出類型的設定欄位 第 8、9 條；S152、S153；Hard Rule 6                                                                          |
| 8   | 進第二步的權限                                                                                                                  | 不變：第二步不發新的請求，權限沿用進頁時的 `require_permission(task.create)`（#759）                                                                                                                                     | §卡控機制 第 1、2 列；#759 決議 6                                                                                                      |
| 9   | 預覽用的資料、試標的內容、第二步的設定值                                                                                        | **不經後端**：預覽取第一步已在瀏覽器剖析的資料；試標與設定值都只在本頁的記憶體，不送出、不進頁籤層                                                                                                                       | §四個步驟 補充條；#759 決議 4、5、10；capability `workspace-tabs`                                                                      |

### 為什麼宣告放在後端的設定

候選做法有兩個：前端自己帶一份輸出類型的欄位登錄表（原型就是這樣做的，`task-config.data.js` 的 `OUTPUT_TYPE_REGISTRY`）；或後端的設定檔宣告、經建立選項回傳。選後者：

- **規格說欄位由「平台的輸出類型清單」決定**。這份清單已經是 `task` 模組的 `output_types.json`，名稱與大分類也已由後端設定提供；欄位放在前端，新增一種輸出類型就要同時改後端兩個 JSON 與前端程式。
- **一套檢查、三個入口**。建立任務（#762）必須在後端重驗（Hard Rule 9），規則參數（必填、100 字、至少一個維度、哪些鍵會被拒絕）只有一份，前後端才不會各說各話。
- **載入時就能擋錯**。宣告寫錯（漏了一種輸出類型、預設值自己過不了檢查、自由文字的欄位用到舊鍵）在服務啟動時就失敗，不會等到建立者進第二步或標記員作答才發現。

代價：前後端各有一份**規則的實作**（依欄位種類），用同一份案例清單鎖住，見「技術待決問題與風險」第 1 列。

## 元件清單

全部在 `backend/app/modules/task/`；不新增模組、不動 `app/core/`。

| 層                | 元件                                                                                                                                                                                                                                                                                                                                                                    | 職責                                                                                                                                                                     | 新增或沿用 |
| :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| Router            | `router.py` 的 `get_task_creation_options`                                                                                                                                                                                                                                                                                                                              | 不變：授權依賴、語言、`Cache-Control: private, no-store`、`Vary: Accept-Language`、`ok()`                                                                                | 沿用       |
| Service           | `service/creation.py` 的 `TaskCreationService`、`get_task_creation_service`                                                                                                                                                                                                                                                                                             | 多注入 `OutputSettingsCatalog`；組 `TaskCreationOutputType` 時帶上它的 `settings`，附加共通欄位，字依 locale 取                                                          | 修改       |
| 設定              | `output_settings.py` 的 `OutputSettingsCatalog`、`OutputSettingsEntry`、`FieldEntry`、`RejectedKeyEntry`、`FieldKind`、`PreviewKind`、`SettingsProblem`、`ProblemCode`、`validate_output_settings`、`OUTPUT_SETTINGS_FILE`、`OUTPUT_SETTINGS_CATALOG`、`OutputSettingsError`                                                                                            | 讀 `output_settings.json`，載入時對照輸出類型名單驗證並驗每一份預設值，不合就讓服務起不來；`validate_output_settings` 依宣告檢查一份設定，回問題清單，不丟例外、不改輸入 | 新增       |
| 設定資料          | `output_settings.json`                                                                                                                                                                                                                                                                                                                                                  | `commonFields`（允許無法判定）與八種輸出類型的宣告                                                                                                                       | 新增       |
| Schemas           | `schemas.py` 的 `TaskCreationOutputType`                                                                                                                                                                                                                                                                                                                                | 多一個欄位 `settings: TaskOutputSettings`                                                                                                                                | 修改       |
| Schemas           | `schemas.py` 的 `TaskOutputSettings`、`TaskSettingField`（以 `kind` 區分的聯集）與九個成員 `LabelListField`、`LabelTreeField`、`TagListField`、`ChoiceField`、`BooleanField`、`NumberField`、`TextField`、`DimensionField`、`DimensionListField`，子型別 `TaskSettingChoice`、`TaskLabelItem`、`TaskLabelNode`、`TaskDimension`、`TaskDimensionKeys`、`TaskRejectedKey` | 回應；以 `ResponseModel` 為基底，JSON 用 camelCase；每一種欄位的預設值有自己的型別，前端產生的型別不必用 `any`                                                           | 新增       |
| Repository／Model | —                                                                                                                                                                                                                                                                                                                                                                       | 不讀也不寫任何表                                                                                                                                                         | 無         |
| 沿用              | `task/creation_options.py` 的 `TaskCreationOptions`；`task/output_types.py` 的 `OutputTypeCatalog`                                                                                                                                                                                                                                                                      | 大分類與名稱不變；新宣告只以名單的 key 引用輸出類型                                                                                                                      | 沿用       |
| 沿用              | `app/core/authz.py` 的 `require_permission`、`AccessGrant`；`app/core/envelope.py` 的 `ok`；`app/core/schemas.py` 的 `ApiResponse`、`ResponseModel`；`app/core/i18n.py` 的 `MessageCatalog.effective_locale`、`SUPPORTED_LOCALES`                                                                                                                                       | 授權第 1–3 步、回應外層、請求語言、宣告的每一段字都要有每一種支援的語言                                                                                                  | 沿用       |

搜過的既有元件與為什麼不直接用（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- **`output_types.json` 加欄位**：把宣告寫進名單也可以，但名單也是 03-01 任務列表讀的檔案（`getTaskOutputTypeCatalog`），而且 `OutputTypeCatalog.from_entries` 驗的是名稱與 `group`。宣告比名單大一個量級，放在另一份檔案、以 key 引用名單，做法和 #759 的 `creation_options.json` 相同，03-01 讀的檔案不必改。
- **`creation_options.json` 加一段**：同一份檔案放大分類與欄位宣告會讓 `TaskCreationOptions` 同時負責兩種驗證；分開檔案，各自的載入器與錯誤各自獨立。
- **`TaskCreationOptions` 的驗證輔助（`_items`、`_entry`、`_repeats`）**：都是模組內的私有函式，只處理名稱與 key 的格式。`output_settings.py` 要的同一種檢查（key 格式、每一種語言都有字）照同一個寫法；兩份檔案都只有兩三個用處，不另抽共用模組（[R4](../../../docs/development/rules/agent-rules.mdx#r4-不過度抽象)）。
- **以 Pydantic 為每一種輸出類型各寫一個設定 model**：那就是在核心程式為每一種輸出類型各寫一條路徑，新增一種輸出類型必須改程式，違反 S7。改成依**欄位種類**實作規則，輸出類型只在設定裡組合欄位。
- **`app/core/` 下沒有現成的設定宣告或 JSON 檢查元件**（搜過 `app/core/` 與各模組的 `*.json` 載入器：只有 `output_types.py`、`creation_options.py`、`app/core/permissions.py` 的矩陣常數）。宣告只屬於 `task`，不放 `core`。

## 分層與類別

這次新增或修改的類別。`OutputSettingsEntry`、`FieldEntry` 是載入器內部不可變的 dataclass；回應的 Pydantic 類別只畫到欄位聯集為止，九個成員的欄位寫在下方表格。

```mermaid
classDiagram
  direction LR
  class TaskRouter {
    <<router 既有，不變>>
    +get_task_creation_options(request Request, response Response, grant AccessGrant, service TaskCreationService) ApiResponse~TaskCreationOptionsData~
  }
  class TaskCreationService {
    <<service creation.py 修改>>
    +__init__(*, options TaskCreationOptions, catalog OutputTypeCatalog, settings OutputSettingsCatalog)
    +options(locale str) TaskCreationOptionsData
    -_output_type(key str, locale str) TaskCreationOutputType
    -_settings(key str, locale str) TaskOutputSettings
  }
  class OutputSettingsCatalog {
    <<config output_settings.py 新增>>
    +load(path Path, catalog OutputTypeCatalog) OutputSettingsCatalog$
    +from_data(data Any, catalog OutputTypeCatalog) OutputSettingsCatalog$
    +declaration(key str) OutputSettingsEntry
    +common_fields() tuple~FieldEntry~
  }
  class OutputSettingsEntry {
    <<config 不可變 dataclass 新增>>
    +key str
    +preview PreviewKind
    +renders_input bool
    +renders_evidence bool
    +shows_preview_title bool
    +preview_order int
    +fields tuple~FieldEntry~
    +rejected_keys tuple~RejectedKeyEntry~
    +retired_keys tuple~str~
  }
  class FieldEntry {
    <<config 不可變 dataclass 新增>>
    +key str
    +kind FieldKind
    +required bool
    +labels Mapping~str, str~
    +constraints Mapping~str, Any~
    +default_for(locale str) Any
  }
  class SettingsProblem {
    <<config 不可變 dataclass 新增>>
    +output_type str
    +path tuple~str | int~
    +code ProblemCode
  }
  class validate_output_settings {
    <<function output_settings.py 新增>>
    +validate_output_settings(entry OutputSettingsEntry, common tuple~FieldEntry~, settings Mapping~str, Any~) list~SettingsProblem~
  }
  class OutputTypeCatalog {
    <<config output_types.py 沿用>>
    +keys() tuple~str~
    +is_known(key str) bool
    +name(key str, locale str) str
  }
  class TaskCreationOutputType {
    <<schema 修改>>
    +key str
    +name str
    +settings TaskOutputSettings
  }
  class TaskOutputSettings {
    <<schema 新增>>
    +preview PreviewKind
    +renders_input bool
    +renders_evidence bool
    +shows_preview_title bool
    +preview_order int
    +fields list~TaskSettingField~
    +rejected_keys list~TaskRejectedKey~
    +retired_keys list~str~
  }
  class TaskSettingField {
    <<schema 新增，以 kind 區分的聯集>>
    +key str
    +kind FieldKind
    +label str
    +required bool
    +hint str | None
  }
  class require_permission {
    <<core.authz 沿用>>
    +require_permission(key PermissionKey) Callable
  }
  TaskRouter ..> require_permission : task.create
  TaskRouter --> TaskCreationService
  TaskCreationService --> OutputTypeCatalog
  TaskCreationService --> OutputSettingsCatalog
  OutputSettingsCatalog ..> OutputTypeCatalog : 載入時驗證 key
  OutputSettingsCatalog *-- OutputSettingsEntry
  OutputSettingsEntry *-- FieldEntry
  OutputSettingsCatalog ..> validate_output_settings : 載入時驗每一份預設值
  validate_output_settings ..> SettingsProblem : 回傳
  TaskCreationService ..> TaskCreationOutputType : 組出
  TaskCreationOutputType *-- TaskOutputSettings
  TaskOutputSettings *-- TaskSettingField
```

沒有 Repository 與 Model。`TaskCreationService` 依然同步、不讀資料庫；依賴工廠 `get_task_creation_service` 依然不收參數，改以 `TASK_CREATION_OPTIONS`、`OUTPUT_TYPE_CATALOG` 與 `OUTPUT_SETTINGS_CATALOG` 組出，三者是載入時互相驗證過的同一組；測試以 `app.dependency_overrides` 換成替身設定建的 service。

### 封閉集合

兩個 `Literal` 是程式的一部分，新增一個值就是程式工作（S7 例外）；設定只能從中挑。

| 集合          | 值                                                                                                                       | 誰依它分支                                              |
| :------------ | :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `FieldKind`   | `label_list`、`label_tree`、`tag_list`、`choice`、`boolean`、`number`、`text`、`dimension`、`dimension_list`             | 後端的 `validate_output_settings`；前端的編輯元件與檢查 |
| `PreviewKind` | `span_tagging`、`entity_spans`、`relation_triples`、`single_choice`、`tree_choice`、`slider`、`slider_list`、`free_text` | 前端的預覽元件登錄表                                    |

前端以產生的型別對 `PreviewKind` 與 `FieldKind` 做窮舉檢查，後端多一個值而前端沒有對應元件時，型別檢查就失敗。

### 欄位種類、限制與規則

每一種欄位的宣告都有 `key`、`kind`、`label`、`required`、`hint`（可空）與 `default`；下表是各種類多出的限制與檢查規則。規則代碼前後端共用，`SettingsProblem.code` 與前端的阻擋訊息都以它對照；訊息的字面由前端依代碼與欄位標籤組出（ui-design）。

| `kind`           | 值的形狀                             | 宣告多出的限制                          | 檢查規則（代碼）                                                                                        | 本單用在                                                                 |
| :--------------- | :----------------------------------- | :-------------------------------------- | :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------- |
| `label_list`     | `[{ name, color }]`                  | `addLabel`（依語境的「新增」按鈕字）    | 必填時不得為空 `required`；名稱去空白後為空 `blank_item`；顏色不是 `#RRGGBB` `invalid_color`            | 序列標註的標籤類型、實體辨識的實體類型、單一標籤的標籤選項               |
| `label_tree`     | `[{ id, name, color?, children[] }]` | `addLabel`                              | 同上，逐層檢查；`id` 在整棵樹內重複 `duplicate_id`                                                      | 多標籤的標籤選項（一層的清單就是深度 1 的樹，見依賴的待決問題 3）        |
| `tag_list`       | `[string]`                           | `placeholder`                           | 項目去空白後為空 `blank_item`                                                                           | 關係識別的語意類型標籤（選填）                                           |
| `choice`         | `string`                             | `options[{ value, label }]`             | 不在選項裡 `not_an_option`                                                                              | 選取吸附                                                                 |
| `boolean`        | `boolean`                            | —                                       | 不是布林 `wrong_type`                                                                                   | 實體辨識的允許重疊、共通的允許無法判定                                   |
| `number`         | `number`；選填時可為 `null`          | `minimum`、`integer`                    | 小於下限 `below_minimum`；要整數卻有小數 `not_an_integer`                                               | 多標籤的最多可選數量（整數、下限 0）、自由文字的最大字數（整數、下限 1） |
| `text`           | `string`                             | `maxLength`；`default` 依語言           | 必填時去空白後為空 `blank_text`；超過字數 `too_long`（以 Unicode code point 計）                        | 自由文字的輸入區說明、作答區說明                                         |
| `dimension`      | 設定片段裡的四個平坦鍵               | `dimensionKeys{ name, min, max, step }` | 名稱去空白後為空 `blank_text`；最小值不小於最大值 `min_not_below_max`；間距不大於 0 `step_not_positive` | 單維度（一張卡，沒有新增與刪除）                                         |
| `dimension_list` | `[{ name, min, max, step }]`         | `minItems`（1）                         | 少於 `minItems` `too_few_items`；每一張卡照 `dimension` 的規則                                          | 多維度                                                                   |

所有種類共通的三條：值的型別不對 `wrong_type`；設定帶著宣告以外的鍵 `unknown_key`；帶著 `rejectedKeys` 的鍵 `rejected_key`（優先於 `unknown_key`，前端顯示宣告附的說明）；帶著 `retiredKeys` 的鍵 `retired_key`。`SettingsProblem.path` 從設定片段的鍵開始（例如 `["dimensions", 1, "step"]`），讓錯誤「指得出位置」（S148）。

`validate_output_settings` 是純函式：不改輸入、不丟例外、回傳的問題依欄位宣告的順序排列，同一個欄位的問題依規則表的順序。它只檢查一種輸出類型的片段；跨輸出類型的規則（關係識別的 `source_output`、輸入類型與輸出類型的相容）屬 #761、#762。

### `output_settings.json` 的形狀

只列兩種示意，其餘六種照同一個形狀。標籤、說明與預設的字照原型（M4 已裁定沿用原型的文案），最終字面以 ui-design 為準；`previewOrder` 的值見依賴的待決問題 8。

```json
{
  "commonFields": [
    {
      "key": "allow_bypass",
      "kind": "boolean",
      "required": false,
      "label": { "zh-TW": "允許無法判定 (Bypass)", "en": "Allow \"Cannot determine (Bypass)\"" },
      "default": true
    }
  ],
  "outputTypes": [
    {
      "key": "sequence_tagging",
      "preview": "span_tagging",
      "rendersInput": true,
      "rendersEvidence": false,
      "showsPreviewTitle": false,
      "previewOrder": 10,
      "fields": [
        {
          "key": "entities",
          "kind": "label_list",
          "required": true,
          "label": { "zh-TW": "標籤類型", "en": "Label types" },
          "addLabel": { "zh-TW": "新增標籤類型", "en": "Add label type" },
          "default": [
            { "name": "PER", "color": "#EC4899" },
            { "name": "ORG", "color": "#14B8A6" },
            { "name": "LOC", "color": "#0EA5E9" }
          ]
        },
        {
          "key": "snap_unit",
          "kind": "choice",
          "required": true,
          "label": { "zh-TW": "選取吸附", "en": "Selection snapping" },
          "options": [
            { "value": "character", "label": { "zh-TW": "字元（Character）", "en": "Character" } },
            { "value": "word", "label": { "zh-TW": "詞（Word）", "en": "Word" } }
          ],
          "default": "character"
        }
      ],
      "rejectedKeys": [
        {
          "key": "allow_overlapping",
          "message": {
            "zh-TW": "序列標註永遠不重疊，不接受「允許重疊標記」，請移除這個設定。",
            "en": "Sequence tagging never overlaps and does not accept allow_overlapping. Remove the key."
          }
        }
      ],
      "retiredKeys": []
    },
    {
      "key": "free_text",
      "preview": "free_text",
      "rendersInput": true,
      "rendersEvidence": true,
      "showsPreviewTitle": false,
      "previewOrder": 90,
      "fields": [
        {
          "key": "input_instruction",
          "kind": "text",
          "required": true,
          "maxLength": 100,
          "label": { "zh-TW": "輸入區說明", "en": "Input section instruction" },
          "default": { "zh-TW": "請閱讀以下內容", "en": "Read the following content" }
        },
        {
          "key": "output_instruction",
          "kind": "text",
          "required": true,
          "maxLength": 100,
          "label": { "zh-TW": "作答區說明", "en": "Response section instruction" },
          "default": { "zh-TW": "請輸入回答", "en": "Enter your response" }
        },
        {
          "key": "max_length",
          "kind": "number",
          "required": false,
          "integer": true,
          "minimum": 1,
          "label": { "zh-TW": "最大字數", "en": "Max length" },
          "default": 512
        }
      ],
      "rejectedKeys": [],
      "retiredKeys": ["show_reference", "show_reference_to_annotator"]
    }
  ]
}
```

- 設定片段的鍵沿用 `architecture.mdx` §任務設定 的片段名（`entities`、`snap_unit`、`allow_overlapping`、`relation_types`、`label_options`、`max_selections`、`dimension_name`、`min`、`max`、`step`、`dimensions`、`max_length`）；自由文字的兩段說明 `input_instruction`、`output_instruction` 與共通的 `allow_bypass` 是那張表沒列、本單照原型加的鍵（見技術待決第 2 列）
- 回應裡的字只帶請求語言的那一份：`label`、`hint`、`addLabel`、`placeholder`、選項的 `label`、`rejectedKeys` 的 `message`，以及 `text` 種類的 `default`。key、種類、限制、數值預設值與順序不隨語言改變
- 欄位在回應裡的順序就是面板裡的順序；共通欄位排在每一種自己的欄位之後
- `previewOrder` 只決定預覽的先後；面板的先後照第一步選的輸出類型在大分類裡的順序，不讀它

### 載入時的驗證

`OutputSettingsCatalog.from_data` 收集所有問題後一起丟 `OutputSettingsError`，服務起不來：

1. `commonFields`、`outputTypes` 都是非空清單；key 只含小寫字母與底線
2. 名單裡的每一個輸出類型**恰好一份**宣告；宣告裡沒有名單外的 key
3. `kind`、`preview` 都在封閉集合裡；各種類只帶自己的限制（例如 `text` 才有 `maxLength`），限制的值型別正確（正整數、非負數）
4. 同一種輸出類型的欄位 key 不重複，也不與共通欄位、自己的 `rejectedKeys`、`retiredKeys` 撞名（S151、S152 因此在啟動時就成立）
5. 每一段字在每一種支援的語言都有、不是空字串
6. `previewOrder` 是整數，而且各輸出類型之間不重複（先後不得有平手）
7. 每一種輸出類型的預設設定（自己的欄位加共通欄位）在**每一種語言下**都通過 `validate_output_settings`，沒有任何問題

## 關鍵情境

後端只在三件事上出場：進頁時回傳宣告（第二步不另發請求）、服務啟動時驗證宣告、宣告保證的兩條答案隔離與型別固有性質。其餘第二步的 Scenario（S70、S71、S76、S77、S79–S93、S101、S102、S115–S120、S122、S144–S149、S154、S155、S163–S165、S173）在瀏覽器完成，不發任何請求，不畫 Sequence Diagram；它們依賴的宣告都來自第一張圖的同一個回應。S144–S149 的擋下是前端依宣告即時檢查，後端在 #762 的建立任務以 `validate_output_settings` 再驗一次。

### Scenario: 設定欄位由平台的清單產生

S72；S70、S71、S118、S119、S151、S173 的欄位、面板數與預覽先後也都來自這個回應。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Router as TaskRouter
  participant Service as TaskCreationService
  participant Settings as OutputSettingsCatalog
  participant DB

  Client->>Auth: GET /api/v1/task-creation-options（cookie，Accept-Language；新增任務頁掛載時）
  alt 沒有有效登入狀態或帳號已停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else 登入有效
    Auth->>Perm: Principal（角色取自資料庫）
    Perm->>DB: 讀矩陣版本與這個系統角色的 task.create 格（只讀，不快取）
    alt 格缺漏、關閉或版本列缺漏
      Perm-->>Client: 403 PERMISSION_DENIED（錯誤外層，訊息不含權限鍵或角色）
    else 格開啟
      Perm->>Router: AccessGrant
      Router->>Router: locale = MessageCatalog.effective_locale(request.state.locale)
      Router->>Service: options(locale)
      loop 每個大分類裡的每一種輸出類型（設定順序）
        Service->>Settings: declaration(key)
        Settings-->>Service: OutputSettingsEntry（載入時已驗過，不可變）
        Service->>Settings: common_fields()
        Service->>Service: 自己的欄位加上共通欄位；字與 text 的預設值取 locale 那一份
      end
      Service-->>Router: TaskCreationOptionsData（每一種輸出類型多帶 settings）
      Router-->>Client: 200 envelope，Cache-Control private, no-store，Vary Accept-Language
    end
  end
  Note over Client: 第二步依 fields 的 kind 畫面板、依 preview 選預覽元件、依 rendersInput 與 previewOrder 決定通用輸入區塊與先後；不另發請求
```

### Scenario: 新增一種輸出類型不必改流程

S143；S214（六種現行情境都以輸出類型的組合設定得出來）也由同一個載入保證。名單、大分類與宣告三份設定在 `task` 模組匯入時依序載入並互相核對；新增一種沿用既有欄位種類與互動種類的輸出類型，只改三個 JSON 檔。

```mermaid
sequenceDiagram
  participant Boot as app 匯入 task 模組
  participant Catalog as OutputTypeCatalog
  participant Options as TaskCreationOptions
  participant Settings as OutputSettingsCatalog
  participant Validate as validate_output_settings

  Boot->>Catalog: OutputTypeCatalog.load()（名單，驗證 key 與名稱）
  Boot->>Options: TaskCreationOptions.load(CREATION_OPTIONS_FILE, catalog)
  alt 新的 key 沒有歸到大分類，或其他大分類問題
    Options-->>Boot: TaskCreationOptionsError
    Note over Boot: 服務起不來
  else 通過
    Options-->>Boot: TASK_CREATION_OPTIONS
  end
  Boot->>Settings: OutputSettingsCatalog.load(OUTPUT_SETTINGS_FILE, catalog)
  Settings->>Settings: 第 1–6 條：每一種恰好一份宣告、種類與互動種類在封閉集合裡、key 不撞名、每種語言都有字、previewOrder 不重複
  loop 每一種輸出類型 × 每一種語言
    Settings->>Validate: validate_output_settings(entry, common, 預設設定)
    Validate-->>Settings: list[SettingsProblem]（應為空）
  end
  alt 有任何問題（例如新類型沒有宣告、kind 不在封閉集合、預設的標籤清單是空的）
    Settings-->>Boot: OutputSettingsError（列出所有問題）
    Note over Boot: 服務起不來，不會等到建立者進第二步才發現
  else 全部通過
    Settings-->>Boot: OUTPUT_SETTINGS_CATALOG（不可變）
    Note over Boot: 下一次 GET /api/v1/task-creation-options 就帶著新類型與它的設定宣告；四個步驟與前端程式不變
  end
```

### Scenario: 自由文字沒有顯示參考答案的設定

S152；S151「序列標註的面板沒有允許重疊」由同一個載入檢查保證。兩條都是宣告層的保證：面板只畫宣告裡的欄位，而宣告在啟動時就不可能帶著這兩個鍵。

```mermaid
sequenceDiagram
  participant Boot as app 匯入 task 模組
  participant Settings as OutputSettingsCatalog
  participant Router as TaskRouter
  participant Client

  Boot->>Settings: from_data(output_settings.json, catalog)
  alt free_text 的某個欄位 key 在自己的 retiredKeys 裡（show_reference、show_reference_to_annotator）
    Settings-->>Boot: OutputSettingsError「field key is retired」
  else sequence_tagging 的某個欄位 key 在自己的 rejectedKeys 裡（allow_overlapping）
    Settings-->>Boot: OutputSettingsError「field key is rejected」
  else 任何預設設定帶著舊鍵或被拒絕的鍵
    Settings-->>Boot: OutputSettingsError（validate_output_settings 回 retired_key 或 rejected_key）
  else 通過
    Settings-->>Boot: OUTPUT_SETTINGS_CATALOG
  end
  Client->>Router: GET /api/v1/task-creation-options（授權同第一張圖）
  Router-->>Client: 200 envelope：free_text 的 fields 只有兩段說明、最大字數與允許無法判定；retiredKeys 列出兩個舊鍵供前端讀進設定時移除
  Note over Client: 讀進舊設定時的移除與補預設值（S153）在前端；建立任務（#762）的後端重驗收到舊鍵就以 retired_key 拒絕
```

## 前端要遵守的技術約束

給 ui-design、design 與前端實作；畫面、版面與文案以 ui-design 為準。

1. **依宣告，不依 key**：面板依欄位的 `kind` 選編輯元件，預覽依 `preview` 選預覽元件，通用輸入區塊依「選了的輸出類型裡有沒有 `rendersInput`」決定，背景參考依 `rendersEvidence`，卡片標題依 `showsPreviewTitle`，先後依 `previewOrder`。程式裡不出現 `if outputType === "free_text"` 這類分支（S7；§標記預覽的共通規則 補充條）。
2. **一套檢查**：前端的檢查實作成依宣告的純函式（輸入宣告與一份設定，回 `{ outputType, path, code }[]`），代碼與後端相同。第二步的「下一步」、#761 的設定內容區與上傳、03-03 任務詳情都呼叫它，不另寫一套。
3. **設定值的初始化**：選進一種輸出類型時以宣告的 `default` 建一份設定（深拷貝）；第一步取消某一種時只移除那一種的設定，其餘保留；回到第一步再回來，保留的設定不重設（§設定檔工具 補充條；system-analysis §範圍）。
4. **保存位置**：第二步的設定放在 #759 的新增任務記憶體 store，沿用同一套保留、還原與清除；不寫 `sessionStorage`、不進頁籤層。預覽上的試標痕跡只是預覽元件的狀態，不寫進設定；切回頁籤要不要還原它由 ui-design 決定，兩種做法都只在記憶體。
5. **答案不外流**：預覽的輸入文字只取用途是輸入的欄位，取不到時是空的，不回退到背景或輸出（S154）；作答框的預填只來自建立者指定為輸出的欄位（S120）。這兩條在前端的預覽資料選取函式裡各有一個負向測試。
6. **選取吸附**：「詞」用 `Intl.Segmenter`（`granularity: "word"`）在放開滑鼠時對齊；環境沒有 `Intl.Segmenter` 或建構失敗時退回不吸附，**不改寫設定值**（S93）。測試以移除 `Intl.Segmenter` 模擬。存下的位置一律是半開字元 offset（ADR-006 D3）。
7. **語言**：宣告的字跟著請求語言回傳。切換語言時前端以新的語言重新取得建立選項，只換顯示的字；已建立的設定值不因此改寫（自動換標籤的規則 §設定檔工具 第 7 條屬 #761）。

## 依賴的待決問題

這幾題都還沒決議，留在 clarification；下列是本設計採用的假設與它被推翻時要改的地方。

| system-analysis 待決  | 本設計採用的假設                                                                                                                                                                                        | 被推翻時要改的地方                                                                                                  |
| :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------ |
| 2（設定內容區與上傳） | 宣告與 `validate_output_settings` 已涵蓋 `rejected_key`、`retired_key` 兩條規則，S150、S153 的**規則**在本單就有、可單元測試；設定內容區與上傳的畫面歸誰不影響後端                                      | 不影響後端；只影響前端與驗收的歸屬                                                                                  |
| 3（多標籤的階層）     | 多標籤的 `label_options` 從本單起就是 `label_tree`，資料形狀是樹；本單的編輯器能做到哪一層由 clarification 決定。一層的清單就是深度 1 的樹，#761 升級編輯器時不必轉換資料                               | 若決定改用平坦清單，`kind` 要改成 `label_list`，#761 再改回時要轉換已存在前端記憶體的設定（還沒有寫入資料庫的設定） |
| 4（整合預覽之前）     | 實體辨識與關係識別同時選時，本單當成兩塊獨立的預覽，依 `previewOrder` 相鄰排列（20、30）                                                                                                                | 若決定兩者不能同時進第二步，後端不變，第一步要回到規格                                                              |
| 5（允許無法判定）     | 「允許無法判定」在本單就附加到每一種的欄位（預設開啟），也存在設定裡；預覽底部的行為屬 #761                                                                                                             | 若決定本單不出現，前端不畫那一欄，但 `commonFields` 與預設值照樣存在，#761 不必再改後端                             |
| 8（預覽的先後）       | `previewOrder`：序列標註 10、實體辨識 20、關係識別 30、單一標籤 40、多標籤 50、單維度 60、多維度 70、自由文字 90。也就是自帶輸入的三種在前，其餘照名單順序，自由文字最後                                | 只改 `output_settings.json` 的數值，不改程式                                                                        |
| 9（設定驅動的界線）   | 欄位、必填、預設值、檢查參數、`rendersInput` 與先後都在設定；預覽的互動是前端元件，以 `preview` 的封閉集合對到元件。沿用既有互動的新類型只改設定；新的互動種類是程式工作（ADR-006 D1、S7 例外已這樣寫） | 若決定連新的互動也不得改程式，需要外掛式的預覽元件，超出 ADR-006 D2 已延後的外掛系統，要回到 ADR                    |

第 1、6、7、10、11 題只影響前端或驗收的歸屬，與後端無關。

## 狀態

第二步沒有後端狀態，也沒有狀態轉換；設定在建立任務（#762）時才成為任務設定的第一個版本。前端的保留、還原與清除沿用 #759 的狀態圖，第二步的設定只是那份頁面內容多出的一部分。

## 權限檢查點

| 檢查點         | 做法                                                                                                                                                                                                                                                                                                                                                                           | 依據                                                                 |
| :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| 第 1、2 步     | 不變：`get_current_principal` 只認 httpOnly cookie，角色與帳號狀態取自資料庫                                                                                                                                                                                                                                                                                                   | security-agent-rules S1、S3                                          |
| 第 3 步        | 不變：`require_permission(PermissionKey.TASK_CREATE)`，平台層的鍵，與 PRD 上限取交集                                                                                                                                                                                                                                                                                           | PRD §權限矩陣「03 新增任務」平台成員 `C`、系統管理員 `C`；ADR-004 D6 |
| 第 4 步        | 沒有附加條件                                                                                                                                                                                                                                                                                                                                                                   | —                                                                    |
| 每次請求都重看 | 不變：不快取權限，回應 `no-store`；第二步不另發請求，停在第二步期間那一格被關掉，要到切回頁籤、重新整理或建立任務才會發現（#759 技術待決第 6 列，照規格）                                                                                                                                                                                                                      | §卡控機制「權限每一次請求都重新看一次」；07-02-S29                   |
| 遮蔽           | 無：回應只多了平台的設定宣告，沒有任何使用者、任務或資料集的資料                                                                                                                                                                                                                                                                                                               | —                                                                    |
| 測試集答案隔離 | **無風險，並由宣告加一道保證**。端點不讀資料集、不讀答案。宣告本身不含答案；自由文字的「顯示參考答案給標記者」在載入時就不可能成為欄位，`retiredKeys` 讓前端讀進舊設定時移除、讓建立任務的重驗拒絕（S152、S153）。預覽裡看得到的輸出欄位值是建立者自己在瀏覽器裡指定的預標記，不經後端。宣告之後會原樣交給標記工作區（#778），那時改由標記員能到達的端點提供，裡面依然沒有答案 | Hard Rule 6；ADR-006 D4；05-03 §匯入前的預覽只屬於匯入前             |

權限沒有超出 PRD §權限矩陣：只用「03 新增任務」那一列。

跨模組取用：無。`task` 不 import 其他業務模組，沒有新增的 `ignore_imports`；不寫稽核（只讀設定）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                    | 異動     | 摘要                                                                                                                                                                                                                                                                                                                                                                                           |
| :-------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬 | 修改     | `task` 列的現況改成「03-02 新增任務的建立選項端點（第一步已實作；第二步的輸出類型設定宣告規劃中）」                                                                                                                                                                                                                                                                                            |
| §task                 | 修改     | 開頭一段不再限定「第一步」；分層表加 `output_settings.py`、`output_settings.json` 一列                                                                                                                                                                                                                                                                                                         |
| §03-02 新增任務       | 修改     | 開頭改成「建立任務之前只有一個端點」；加「第二步的設定宣告（規劃中）」一條（回應多帶的 `settings`、九種欄位種類、共通欄位、拒絕與舊鍵、載入時驗證、`validate_output_settings` 的用途、新增類型只改三個 JSON）；第一步那條去掉「只改兩個 JSON 檔」；Service、Schemas 兩列與新的設定列；Class 圖加 `OutputSettingsCatalog` 與 `validate_output_settings`；Sequence 圖的 service 步驟加上設定宣告 |
| §決策紀錄             | 新增一列 | 2026-12-12，規劃，待實作後依程式校正                                                                                                                                                                                                                                                                                                                                                           |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 由 api-contract 那一步判斷；本設計沒有新端點、新錯誤碼，也不改授權。

## 資料模型異動

本次無資料模型異動。不建表、不加欄位、沒有 Alembic migration；字典與 ER 不動，`pnpm check:er` 不受影響。宣告是隨程式部署的 JSON 檔，不是資料；第二步的設定在建立任務（#762）時才寫進 `task_config_version` 的設定欄位（SQLite JSON、PostgreSQL JSONB），那時的雙資料庫差異由 #762 處理。

## 給使用者的介面說明

本次無共用元件異動。

## 技術待決問題與風險

都不是要維護者裁定的業務問題；第 2、3、4 列交 clarification 確認，其餘是交給下游的技術約束。

| #   | 問題                                                                                                                                                                                                                                                | 影響                                                                     | 提案                                                                                                                                                                                                                                            | 交給                      |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| 1   | 檢查規則在前端（TypeScript）與後端（Python）各有一份實作                                                                                                                                                                                            | 兩邊判斷不同時，第二步過了、建立時被擋，或反過來                         | 規則參數只有宣告一份；兩邊的實作以同一份案例清單（每一種 `kind` 的每一條規則各一正一反，加上 `unknown_key`、`rejected_key`、`retired_key`、路徑與排序）寫單元測試，後端以 pytest parametrize、前端以 Vitest `each` 照清單重建。比照 #759 決策 3 | design、tasks；#762       |
| 2   | `architecture.mdx` §任務設定 的片段表和現行設定不一致：它寫 `single_dim`、`multi_dim`，名單的 key 是 `single_dimension`、`multi_dimension`；它只給序列標註 `snap_unit`，規格給實體辨識也有選取吸附；它沒列自由文字的兩段說明與共通的 `allow_bypass` | 宣告照名單的 key 與規格的欄位寫，和技術基線文件的片段表不一致            | 本單照名單與規格寫；`architecture.mdx` 不是本角色可改的文件，由主 session 判斷要不要另開或折進既有 issue 校正那張表                                                                                                                             | 主 session、clarification |
| 3   | 實體辨識「允許重疊標記」的預設值：規格沒寫；原型的欄位預設是 `false`，但 `defaultConfig`（畫面實際用的）是 `true`                                                                                                                                   | 新選進實體辨識時面板顯示開或關                                           | 照原型畫面實際顯示的 `true`；請 clarification 確認                                                                                                                                                                                              | clarification             |
| 4   | 標籤清單裡的名稱重複：規格只要求「不得為空、不得有空白項目」                                                                                                                                                                                        | 兩個同名標籤會讓標記結果與統計無法區分                                   | 本單不檢查（不自行加規則）；`label_tree` 的 `id` 重複一定要擋（樹的節點靠 `id` 區分），其餘請 clarification 確認是否加 `duplicate_name`                                                                                                         | clarification             |
| 5   | 宣告帶著的鍵以外的鍵（`unknown_key`）                                                                                                                                                                                                               | 第二步的面板只會產生宣告內的鍵，問題在 #761 的貼上與上傳、#762 的建立    | 一律判為錯誤，不默默丟掉（與「序列標註帶允許重疊要擋下、不默默改」同一個原則；Hard Rule 9）                                                                                                                                                     | #761、#762                |
| 6   | 舊鍵的處理在讀進與建立兩處不同                                                                                                                                                                                                                      | 讀進設定檔時要移除並補值（S153），建立任務時若還收到舊鍵代表前端漏了一步 | 前端的讀進流程先移除 `retiredKeys`、缺的欄位補 locale 的預設值，再檢查；後端只檢查、收到舊鍵以 `retired_key` 拒絕。「補值」只補缺的欄位，存在但空白的說明照樣以 `blank_text` 擋下（S149），細節由 #761 依 §設定檔工具 第 6 條定                 | #761、#762                |
| 7   | 回應變大：每一種輸出類型多一份宣告                                                                                                                                                                                                                  | 進頁時多傳數 KB                                                          | 可接受：宣告固定大小、不隨資料成長；回應仍 `no-store`，每次掛載重打一次                                                                                                                                                                         | 無須處理                  |
| 8   | 標記工作區（#778）也要讀同一份宣告（`rendersInput`、`preview`、欄位），但標記員沒有 `task.create`                                                                                                                                                   | 宣告不能只經新增任務的端點提供                                           | #778 由標記員能到達的端點回傳任務設定時，一併帶上該任務用到的輸出類型宣告，讀同一個 `OUTPUT_SETTINGS_CATALOG`；宣告不含答案，可以交給標記員                                                                                                     | #778                      |
| 9   | 數值的精度                                                                                                                                                                                                                                          | 維度的最小值、最大值、間距與數字欄位都可以是小數                         | JSON number，Python 端以 `int \| float` 接、拒絕布林與 `NaN`、`Infinity`（`wrong_type`）；不做十進位精度的運算，只比較大小                                                                                                                      | design                    |

session 生命週期與交易：這個端點不開交易、不寫資料庫，只有授權依賴經 `get_db` 讀矩陣（API 的 async session）；沒有 worker 工作。宣告在模組匯入時載入一次、之後不可變，跨請求共用沒有並發問題。
