# API Contract

本次沒有新端點、欄位或錯誤碼，只在兩個既有端點的 400 明細裡多一個規則代碼。成功回應的 envelope、狀態碼與形狀都不變。

## 端點總覽

| Method | Path                                       | operationId             | 模組（tag） | 角色       | 異動                   |
| :----- | :----------------------------------------- | :---------------------- | :---------- | :--------- | :--------------------- |
| POST   | `/api/v1/tasks`                            | `createTask`            | `task`      | 既有，不變 | 400 明細多一個規則代碼 |
| PUT    | `/api/v1/tasks/{taskId}/task-label-config` | `updateTaskLabelConfig` | `task`      | 既有，不變 | 400 明細多一個規則代碼 |

沒有其他端點執行這項檢查：`createTaskBasicInfoImpact` 與 `updateTaskBasicInfo` 只走 `check_basic_info`，不呼叫 `check_config`；沒有標記設定的試算端點。

## 常駐文件異動

本次無常駐文件異動。查證方式：

- `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`：對 `step_not_positive`、`min_not_below_max` 搜尋都是 0 筆，兩份只把 `code` 當字串欄位，不列舉規則代碼，所以新增 `step_exceeds_range` 不改它們（實作後重新匯出，確認沒有差異）。
- `error-codes.mdx` §task：`TASK_CREATE_INVALID`、`TASK_SETTINGS_INVALID` 的列只寫「`code` 是規則代碼」，沒有逐一列出；錯誤碼、HTTP 狀態、訊息鍵、產生位置都沒變。
- `endpoint-authorization.mdx`：角色、權限格、遮蔽欄位都沒變。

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

`errors` 的一項示意：`{ "location": "body", "field": "config.outputs.0.config.dimensions.1.step", "code": "step_exceeds_range" }`；外層欄位、訊息與 `Content-Language` 照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工) 與既有錯誤相同。

## BREAKING

沒有欄位或形狀變更；行為上，過去能存的「間距大於範圍」設定現在會被 400 擋下。前端要認得新代碼：檢查器、第二步的提示句、設定內容區的錯誤文字。已發布任務不受影響。

## 測試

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
