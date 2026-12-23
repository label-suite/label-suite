# API Contract

本次沒有新端點或錯誤碼。變動有四：

- 間距的規則：兩個既有端點的 400 明細多一個規則代碼。
- 固定開啟的宣告：兩個讀選項的端點，`boolean` 欄位多一個 `alwaysOn`。
- 固定開啟的值：寫入時存成 `true`，讀取時一律是 `true`，形狀不變。

- 空清單的筆數：讀已匯入資料集的端點，每一欄多一個 `emptyListCount`。

位置的單位（C）全在瀏覽器，不經過 API。缺值整欄不預填（B）的規則也在瀏覽器，API 只多給上面那個筆數。

## 端點總覽

| Method | Path                                           | operationId              | 模組（tag） | 角色       | 異動                                                         |
| :----- | :--------------------------------------------- | :----------------------- | :---------- | :--------- | :----------------------------------------------------------- |
| POST   | `/api/v1/tasks`                                | `createTask`             | `task`      | 既有，不變 | 400 明細多一個規則代碼；固定開啟的類型送 `false` 存成 `true` |
| PUT    | `/api/v1/tasks/{taskId}/task-label-config`     | `updateTaskLabelConfig`  | `task`      | 既有，不變 | 同上                                                         |
| GET    | `/api/v1/task-creation-options`                | `getTaskCreationOptions` | `task`      | 既有，不變 | 回應多 `alwaysOn`                                            |
| GET    | `/api/v1/tasks/{taskId}/task-settings-options` | `getTaskSettingsOptions` | `task`      | 既有，不變 | 同上，同一個 schema                                          |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`  | `getTaskSettingsDetail`  | `task`      | 既有，不變 | 固定開啟的類型一律讀到 `true`                                |
| PUT    | `/api/v1/tasks/{taskId}/task-basic-info`       | `updateTaskBasicInfo`    | `task`      | 既有，不變 | 回應的設定同上                                               |
| GET    | `/api/v1/tasks/{taskId}/task-dataset`          | `getTaskDataset`         | `task`      | 既有，不變 | 每一欄多 `emptyListCount`                                    |

間距只在標記設定是這次請求送來或改變的內容時擋下。改基本資料（`createTaskBasicInfoImpact`、`updateTaskBasicInfo`）與換資料集（`createTaskDatasetImpact`、`updateTaskDataset`）只是把存著的標記設定帶過去：

- 輸出類型和存著的相同時，內容和存著的完全相同的那幾種設定，本來就有的問題不擋，設定照原樣留著。規則之前建立、間距過大的草稿因此仍然可以改名稱、換檔案。
- 輸出類型有改變時，整份設定都檢查，仍可能回 `400 TASK_SETTINGS_INVALID` 與 `step_exceeds_range`。
- 這次請求自己改到的內容（欄位、項目名稱、換了內容的設定）照舊檢查。

儲存標記設定照舊擋下。沒有標記設定的試算端點。

## 常駐文件異動

兩份 API 的常駐文件都不改：

- `error-codes.mdx`：沒有新的錯誤碼。`TASK_CREATE_INVALID`、`TASK_SETTINGS_INVALID` 只寫「`code` 是規則代碼」，沒有逐一列出。
- `endpoint-authorization.mdx`：角色、權限格、遮蔽欄位都沒變。讀選項的兩列已寫「設定宣告」，`alwaysOn` 是其中一個屬性，仍只有平台設定。

契約檔**要改**，都由指令重新產生，不手改。先前「`openapi.json` 不變」的決定只對規則代碼成立：

| 檔案                                          | 差異                                                     |
| :-------------------------------------------- | :------------------------------------------------------- |
| `backend/openapi.json`                        | `BooleanField` 多 `alwaysOn`：`boolean`，列進 `required` |
| `docs/diagrams/architecture/api.openapi.json` | 同上，後端契約的副本                                     |
| `frontend/src/api/generated/`                 | 型別 `BooleanField` 多 `alwaysOn: boolean`               |

三個檔案另有同一處差異：`getTaskDataset` 的欄位 schema（`TaskDatasetColumnData`）多 `emptyListCount`：`integer`；`TaskDatasetMissingRecordData` 多 `isEmptyList`：`boolean`。兩個都列進 `required`。

其他 schema 不變。#1147、#1200 也改這三處：併入 `origin/main` 後重新產生。

## 空清單的筆數

### getTaskDataset

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-dataset`；**模組（tag）**：`task`；**角色**：既有，不變（#1200 新增的端點：專案負責人、草稿）。
- Request：不變。
- Response：`dataset.columns[]` 多一個值，其他欄位的意思不變。

| 欄位             | 型別    | nullable | 說明                                                                       |
| :--------------- | :------ | :------- | :------------------------------------------------------------------------- |
| `emptyListCount` | integer | 否       | 值恰好是空清單 `[]` 的筆數。這幾筆也算在 `missingCount` 裡，所以不會大於它 |

- 用途是輸出時，畫面算「有值」為 `presentCount + emptyListCount`、「沒有值」為 `missingCount - emptyListCount`；輸入與背景照舊用 `missingCount`。平台不替使用者選，因為用途在畫面上可以改。
- 錯誤：不變。
- 欄位遮蔽：無新增。只有每個檔案都可公開的欄位才列出，和 `presentCount` 相同。測試集答案隔離：只有筆數，沒有值；標記員讀這個端點是 `403`。

```json
{ "name": "spans", "types": ["array"], "presentCount": 95, "missingCount": 5, "emptyListCount": 3 }
```

`missingRecords[]` 的每一筆也多一個值，其他不變：

| 欄位          | 型別    | nullable | 說明                        |
| :------------ | :------ | :------- | :-------------------------- |
| `isEmptyList` | boolean | 否       | 這一筆的值是不是空清單 `[]` |

為什麼需要它：任務詳情可以先移除其中幾個檔案再存。那時畫面只能從列出的缺值紀錄重算留下的檔案，要知道哪幾筆是空清單。缺值超過 3 筆而且移除了檔案時，照 #1200 的做法不寫筆數。

（上面的範例省略 `missingRecords`。）

## 規則代碼 `step_exceeds_range`

- 出現在 `errors[]` 的一個 `ErrorDetail`：`location: "body"`，`field` 為該維度的 `step` 路徑，`code: "step_exceeds_range"`；沒有參數，訊息固定英文、不帶數值、欄位名稱或送來的值（前端依代碼顯示自己語言檔的文字並自行算出差）。
- 觸發：`max > min`、`step > 0`，且 `step > max - min`（以小數位數換算成整數比較，超過 20 位退回浮點比較）；剛好相等或除不盡都不觸發。
- 多個問題同時存在時，同一欄位內的順序是 `min_not_below_max`、`step_not_positive`、`step_exceeds_range`、`too_few_items`。
- 同一個維度的 `min_not_below_max` 與 `step_exceeds_range` 不會同時出現。
- 兩端都套用在欄位種類 `dimension` 與 `dimension_list`，不依任務類型分支。

### createTask

- **Method / Path**：`POST /api/v1/tasks`；**模組（tag）**：`task`；**角色**：既有，不變。
- Request：欄位不變；`payload.config.outputs.N.config` 內維度的 `step` 受新規則約束。
- 錯誤：`400 TASK_CREATE_INVALID`，`errors` 多一種 `code`。範例 `field`：`payload.config.outputs.0.config.dimensions.1.step`。其餘錯誤碼不變。
- 欄位遮蔽：無。測試集答案隔離：無（設定檢查不含答案或測試集資訊）。

### updateTaskLabelConfig

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-label-config`；**模組（tag）**：`task`；**角色**：既有，不變。
- Request：欄位不變。
- 錯誤：`400 TASK_SETTINGS_INVALID`，`errors` 多一種 `code`。範例 `field`：`config.outputs.0.config.dimensions.1.step`。已發布任務仍回 `409 TASK_NOT_DRAFT`，不重新檢查。其餘錯誤碼不變。
- 欄位遮蔽：無。測試集答案隔離：無。

`errors` 的一項示意：`{ "location": "body", "field": "config.outputs.0.config.dimensions.1.step", "code": "step_exceeds_range" }`；外層欄位、訊息與 `Content-Language` 照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工) 與既有錯誤相同。

## 固定開啟的欄位

### getTaskCreationOptions、getTaskSettingsOptions

- **Method / Path**：`GET /api/v1/task-creation-options`、`GET /api/v1/tasks/{taskId}/task-settings-options`；**模組（tag）**：`task`；**角色**：既有，不變（前者看 `task.create`，後者看 `task.detail.view`）。
- Request：不變。
- Response：`categories[].outputTypes[].settings.fields[]` 裡 `kind` 是 `boolean` 的欄位多一個值。

| 欄位       | 型別    | nullable | 說明                                                                                                              |
| :--------- | :------ | :------- | :---------------------------------------------------------------------------------------------------------------- |
| `alwaysOn` | boolean | 否       | `true`：這個開關固定開啟，畫面不能關。序列標註、實體辨識、關係識別的 `allow_bypass` 是 `true`，其他五種是 `false` |

```json
{
  "key": "allow_bypass",
  "kind": "boolean",
  "label": "允許無法判定 (Bypass)",
  "required": false,
  "hint": null,
  "default": true,
  "alwaysOn": true
}
```

- 錯誤：不變。欄位遮蔽：無。
- 測試集答案隔離：無。內容只有平台設定；只有標記員身分的人讀 `getTaskSettingsOptions` 是 `403`。

### 寫入與讀取的值

`createTask`、`updateTaskLabelConfig` 的 `config.outputs[].config`，`alwaysOn` 的那個鍵：

| 送來的               | 結果                                |
| :------------------- | :---------------------------------- |
| `true`，或沒有這個鍵 | 存 `true`                           |
| `false`              | 存 `true`。不報錯，回應也不另外說明 |
| `null` 或其他型別    | 照舊 `400`，`code` 是 `wrong_type`  |

- `updateTaskBasicInfo` 不收設定，但會重組整份設定，存下來的同樣是 `true`。
- `getTaskSettingsDetail` 與兩個儲存的回應：以前存的 `false` 讀到 `true`，草稿與已發布相同，不改資料庫。只有這樣的差異時，儲存算「沒有改變」，不多一個設定版本。
- `createTask` 的重送以送來的內容比對：先送 `false`、再以同一個 `Idempotency-Key` 送 `true`，仍是 `409 TASK_CREATE_CONFLICT`。
- `alwaysOn` 是 `false` 的欄位照送來的存。
- 沒有匯入設定檔的端點。設定檔由瀏覽器讀，「維持開啟」的提示也由瀏覽器自己判斷，平台不回哪幾種被改過。
- 欄位遮蔽：這兩個讀取的值對看得到的角色都相同，沒有新的遮蔽。測試集答案隔離：無（設定裡沒有答案；標記員讀不到這幾個端點）。

## BREAKING

沒有破壞性的形狀變更：`alwaysOn` 與 `emptyListCount` 都是回應多一個欄位，請求不變。行為上，過去能存的「間距大於範圍」設定現在會被 400 擋下。前端要認得新代碼：檢查器、第二步的提示句、設定內容區的錯誤文字。已發布任務不受影響。

## 測試

`alwaysOn` 與存取的測試見 [system-design](system-design.md) §接手的八條「測試」；另在新檔 `test_task_creation_options_always_on.py` 斷言三種是 `true`、五種是 `false`，兩種語言相同。以下是間距的測試。

- 共用案例清單 `backend/tests/unit/task/output_settings_cases.json`（前後端各一個讀取者，答案要一致）：
  - 0.1 到 0.3：間距 0.2 通過、0.21 回 `step_exceeds_range`（浮點會誤擋 0.2）
  - 0.2 到 0.7：間距 0.5 通過（浮點會誤擋）
  - 0.1 到 0.4：間距 0.3 只驗前端顯示的差沒有雜訊
  - 1 到 6：間距 5 通過、7 回 `step_exceeds_range`
  - 間距剛好等於範圍通過；除不盡通過
  - 最小值不小於最大值時只有 `min_not_below_max`
  - 同欄位多個問題的順序
  - 一個小數位數遠超 20 的極長小數，固定兩端一致
- 整合測試各一個：`test_task_create_validation.py`（`createTask`）與 `test_task_label_config_update.py`（`updateTaskLabelConfig`），斷言 400、錯誤碼、`field` 與 `code`，且什麼都沒寫入。
