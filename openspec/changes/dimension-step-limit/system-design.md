# System Design

本次只改一條共用檢查規則，沒有新端點、新類別、新表。Router、Repository、Model 都不動，下面只畫被改的函式。

## 分層與類別

```mermaid
classDiagram
  class TaskCreateService {
    +create(...)
  }
  class TaskSettingsUpdateService {
    +update_label_config(...)
  }
  class task_settings_rules {
    +check_label_config(document, ...) list~CreateProblem~
  }
  class output_settings_rules {
    +validate_output_settings(entry, common, settings) list~SettingsProblem~
    -_dimension(path, values, keys) _Found  «改»
    -_scaled(low, high, step) tuple|None  «新，模組內私有»
  }
  TaskCreateService --> task_create_rules
  TaskSettingsUpdateService --> task_settings_rules
  task_create_rules --> task_config_rules
  task_settings_rules --> task_config_rules
  task_config_rules --> output_settings_rules
  output_settings --> output_settings_rules : 啟動時檢查預設與範本
```

- 沿用：整條路徑（service → `check_*` → `validate_task_config` → `validate_output_settings`）都已存在；`app/core/` 沒有異動。
- 規則掛在欄位種類 `dimension` 與 `dimension_list` 共用的 `_dimension`，不看任務類型或輸出類型（Hard Rule 5）。這個函式已被建立任務、儲存任務設定、啟動時檢查預設與範本三條路共用。
- 新增的 `_scaled` 是 `output_settings_rules.py` 內的私有函式。搜過 `backend/app/`，沒有現成的十進位換算（`Decimal` 只用在別處的計分，與設定檢查無關），所以不抽成共用元件。
- 測試集答案：這條規則只看設定的最小值、最大值、間距，沒有答案或測試集資訊，不涉及隔離。

### 規則定義（前後端同一份）

1. 取三個數的十進位文字（Python `Decimal(repr(float(x)))`；前端 `String(x)`，兩邊都是最短來回可還原的文字，含指數寫法一併解析），找出最長的小數位數，三個數都乘成整數（Python `int`、TS `BigInt`）再比較。
2. `min_not_below_max`：換算後 `min >= max`，改用這個比較；`step_not_positive` 維持 `step <= 0`（與換算無關）。
3. 新代碼 `step_exceeds_range`：只在 `max > min` 且 `step > 0` 時檢查，條件是 `step > max - min`。剛好相等、除不盡都不觸發。路徑是該維度的 `step`；沒有參數，後端訊息固定英文、不帶數值，前端自己算差並格式化。
4. 代碼順序：`step_not_positive` 之後、`too_few_items` 之前；後端 `ProblemCode` 與前端 `settingsProblemCodes` 同名同序。
5. 最小值不小於最大值時只報 `min_not_below_max`；`step <= 0` 與 `step_exceeds_range` 不會同時成立。
6. 小數位數超過 20 時，兩端都退回直接的浮點數比較。不會讓兩端不一致的原因：是否退回只取決於最短來回文字的小數位數，兩端的最短文字相同；退回後兩端比的是同一組 IEEE 754 雙精度數，同一個減法與比較，答案相同。20 位足夠涵蓋人會輸入的小數，更多位數只會是惡意或誤貼，那時兩端同樣不精準但同樣一致（案例清單放一個極長小數固定這一點）。
   退回時，訊息顯示的差（前端格式化）四捨五入到 15 位有效數字，因為雙精度數只有這麼多有效位，後面都是雜訊；案例清單加一個超過 20 位小數、驗證顯示的差不帶長串尾數的案例（前端單元測試斷言）。
   案例（浮點會誤擋，整數比較才答對）：0.1 到 0.3 配 0.2 通過（浮點差是 0.19999999999999998）、配 0.21 擋下且顯示的差是 0.2；0.2 到 0.7 配 0.5 通過（浮點差 0.49999999999999994）。0.1 到 0.4 配 0.3 只用來驗顯示的差沒有雜訊（浮點也會通過，證明不了比較）。已用 Python 與 Node 驗過這些浮點值。
7. 只有 `is_number` 為真的值才進換算（有限的 JSON 數字，布林不是），其他維持原有 `wrong_type`。

## 關鍵情境

### Scenario: 03-02-S226 間距大於最大值與最小值的差（建立任務）

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與授權依賴
  participant Router
  participant Service as TaskCreateService
  participant Rules as check_task_create / validate_output_settings
  Client->>Auth: POST /api/v1/tasks（cookie）
  alt 401 / 403
    Auth-->>Client: 既有錯誤
  end
  Auth->>Router: 通過
  Router->>Service: create(...)
  Service->>Rules: 檢查整份設定
  Note over Rules: _dimension：max>min 且 step>0 且 step>max-min<br/>回 (dimensions, i, step, step_exceeds_range)
  alt 有問題
    Rules-->>Service: problems
    Service-->>Router: TaskCreateInvalidError
    Router-->>Client: 400 TASK_CREATE_INVALID，errors 含 step_exceeds_range
  end
```

### Scenario: 03-03 設定分頁儲存間距過大的設定

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與授權依賴
  participant Router
  participant Service as TaskSettingsUpdateService
  participant Rules as check_label_config
  participant Repo as Repository
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config
  alt 401 / 403 / 404
    Auth-->>Client: 既有錯誤
  end
  Router->>Service: update_label_config(...)
  Service->>Repo: 讀已存設定
  alt 不是草稿
    Service-->>Client: 409 TASK_NOT_DRAFT（既有，不重新檢查）
  end
  Service->>Rules: check_label_config
  alt 有問題（含 step_exceeds_range）
    Service-->>Router: TaskSettingsInvalidError
    Router-->>Client: 400 TASK_SETTINGS_INVALID，什麼都沒寫入
  end
```

### Scenario: 03-02-S228、S229 除不盡與剛好等於範圍可前進

同上兩張圖的成功分支：規則不觸發，行為與現況相同。

## 資料模型異動

無。不新增表、欄位、索引，沒有 Alembic migration（SQLite 與 PostgreSQL 都不受影響）。已存任務的設定不遷移：草稿重新送出時才被新規則擋下；已發布任務設定凍結，後端不重新檢查（儲存端點在檢查之前就以 `TASK_NOT_DRAFT` 拒絕）。

## 技術待決問題

無。交易、session 沿用既有；規則是純函式，無 I/O。

## 常駐文件異動

本次無常駐文件異動。`backend-modules.mdx` 的分層與圖不變（沒有新模組或新類別）。
