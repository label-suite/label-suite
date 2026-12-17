# System Design

本 change（issue #1114）只替 03-03-S336–S342 補測試標籤與缺的測試，**不新增或修改任何端點、Model、Pydantic schema、Alembic migration**，後端程式碼不變。以下只列測試會經過的既有元件，以及兩條碰到後端的 Scenario。待決問題（sa 的 1–7）原樣延續，這裡不回答。

## 分層與類別

沿用既有 `backend/app/modules/task/` 的分層，無新增類別，也沒有新增 `app/core/` 共用元件。測試經過的路徑：

```mermaid
classDiagram
  class SettingsRouter {
    +get_task_settings_detail()
    +create_task_basic_info_impact()
    +update_task_label_config()
  }
  class SettingsUpdateService {
    +update_label_config(grant, update) TaskSettingsDetailData
  }
  class TaskSettingsRules {
    +check_label_config(document, config_file_name, stored, rules) list
    +config_file_name_of(value) str
  }
  class TaskRepository
  class TaskSettingsRow
  SettingsRouter --> SettingsUpdateService
  SettingsUpdateService --> TaskSettingsRules
  SettingsUpdateService --> TaskRepository
  TaskRepository --> TaskSettingsRow
```

權限檢查走 `app/core/` 既有的 task-scoped dependency，沒有新增。沒有跨模組呼叫，故無新的 `ignore_imports`。

## 關鍵情境

### Scenario: 03-03-S339 只改標記設定後儲存，不出現影響確認

這一列在後端的可觀察結果是：標記設定的儲存只打 `updateTaskLabelConfig`，**從不打 `createTaskBasicInfoImpact`**。測試（前端單元與 e2e）要斷言影響檢查端點零次呼叫、沒有影響對話框。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與任務授權依賴
  participant Router as SettingsRouter
  participant Service as SettingsUpdateService
  participant Repository as TaskRepository
  participant DB
  Note over Client,Router: 套用後按「儲存」，Client 不呼叫 createTaskBasicInfoImpact
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config
  alt 未登入
    Auth-->>Client: 401
  else 無 task.detail.edit
    Auth-->>Client: 403
  end
  Auth->>Router: AccessGrant
  Router->>Service: update_label_config(grant, update)
  Service->>Repository: find_settings(task_id)
  Repository->>DB: SELECT
  alt 任務不存在或已封存
    Service-->>Client: 404
  else revision 不符
    Service-->>Client: 409 TASK_SETTINGS_CONFLICT
  else 內容違規
    Service-->>Client: 400
  end
  Service->>Repository: 寫入設定（revision 換新）
  Repository->>DB: UPDATE
  Router-->>Client: 200（含新 revision）
```

### Scenario: 03-03-S341 套用檔名並儲存後，設定檔那一列仍是那個檔名

編輯起點前端送 `configFileName: null`；後端把 `null` 解讀為「沿用存著的檔名」（`task_settings_rules.py:294`、`service/settings_update.py:299`）。需要後端整合測試鎖住：已存 `labels.yaml`、送 `null` 與修改過的 `config`，儲存後 `getTaskSettingsDetail` 仍回 `labels.yaml`。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與任務授權依賴
  participant Router as SettingsRouter
  participant Service as SettingsUpdateService
  participant Repository as TaskRepository
  participant DB
  Client->>Auth: PUT task-label-config（config 已改，configFileName: null）
  Auth->>Router: AccessGrant
  Router->>Service: update_label_config(grant, update)
  Service->>Repository: find_settings(task_id)
  Repository->>DB: SELECT（stored.config_file_name = labels.yaml）
  Service->>Service: check_label_config：檔名為 None 不檢查檔名
  alt config 違規
    Service-->>Client: 400
  end
  Service->>Service: file_name = stored.config_file_name
  Service->>Repository: 寫入（config 新、檔名不變）
  Repository->>DB: UPDATE
  Router-->>Client: 200
  Client->>Router: GET task-settings-detail
  Router-->>Client: 200（configFileName = labels.yaml）
```

S336、S337、S338、S340、S342 的行為只在前端（對話框、側欄切換、`beforeunload`、確認區渲染、必填紅星），測試不碰新的後端行為，不畫 Sequence Diagram。S340 若要斷言「存成沒有」，只讀既有的 `getTaskSettingsDetail`。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 給使用者的介面說明

本次無共用元件異動

## 權限檢查點

- 無新增檢查。`updateTaskLabelConfig`、`createTaskBasicInfoImpact` 沿用 `task.detail.edit`（PRD「03 任務詳情」`E`，上限內只有專案負責人）加草稿條件；`getTaskSettingsDetail` 沿用既有讀取權限。
- 測試集答案隔離：這些端點只由專案負責人到達，回應不含標準答案或測試集辨識資訊；新增的測試不改變這點。
- 新測試的資料用既有 e2e／整合測試 fixture，不引入含答案的資料。
