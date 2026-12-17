# System Design

本 change 的後端提供設定分頁「基本資料」與「標記設定」兩個區塊的讀取與儲存：五個任務範圍的端點、`task` 模組裡第一個授權第 4 步的業務條件（只有草稿可寫），以及一套「全有或全無、帶版本核對」的寫入路徑。#766 的「標記說明」「抽樣設定」「審核設定」三個區塊沿用這套路徑與條件，不在本次實作。

照已定案的三件事寫：目錄是模組內分層（`app/modules/task/`），成功回應包一層 envelope，路徑前綴 `/api/v1`。不改 `app/core/`、不改資料表、沒有 migration。

**本設計的取捨都已由 clarification 定案**（維護者 2026-12-16 授權、主 session 於 2026-12-17 依建議決議，詳見 §system-analysis 待決的處理）：資料集的檔案清單、大小、預覽、移除、追加、替換，以及任何要讀資料列的功能（以真實資料畫的標記預覽、對話串偵測）都移交 #737，本次只改已存在儲存裡的欄位（Q1）；合計筆數沒有經過驗證的來源，回應不帶（Q2）；改了輸出或輸入類型時，由後端組新的整份設定，基本資料的儲存不會因標記設定不完整而被擋（Q3）；「編輯任務設定」那一格被關掉的專案負責人比照審核員（Q6）；只有草稿可寫的條件做在 `task` 模組裡、沿用 `app/core/` 既有的掛點，不另開共用單（Q8）；以版本前置條件回 `409` 衝突，途中狀態被推進時回 `409 TASK_NOT_DRAFT`（Q9）；S155 的結果與匯出那一半 partial 移交 #770（Q11）。

## 分層與類別

### 元件清單

| 層          | 元件                                                                                                                                                                                                                                           | 新增／修改／沿用             | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router      | `app/modules/task/router/`（套件）：`__init__.py`、`common.py`、`listing.py`、`creation.py`、`detail.py`                                                                                                                                       | 修改（`router.py` 拆成套件） | 加上五個端點後 `router.py` 會超過 400 行（B11），比照 `account` 拆成套件；`__init__.py` 組出 `router` 與 `OPENAPI_COMPONENT_MODELS`，`app.main` 的 import 不變；既有端點的路徑、operationId 與行為都不變，只搬家。`common.py` 放 `_ERROR`、`_no_store`、`_locale`、`TaskId` 這些共用片段                                                                                                                                                                                                                                                                                                                                |
| Router      | `app/modules/task/router/settings.py` 的五個 handler                                                                                                                                                                                           | 新增                         | `get_task_settings_detail`、`get_task_settings_options`、`create_task_basic_info_impact`、`update_task_basic_info`、`update_task_label_config`；授權依賴先於 body 驗證執行：三個寫入端點不宣告 `Body` 參數，handler 在授權通過之後以有上限的方式讀 body（2 MiB，超過 `413`）再以請求模型驗證（`422`），請求模型由 `register_component_models` 登錄成 OpenAPI 元件（做法同 `createTask`，api-contract C3）；任務編號取自 `grant.task_id`（路徑參數只為 API 文件宣告）；包 envelope，讀取設定 `Cache-Control: private, no-store`，選項另加 `Vary: Accept-Language`。handler 的 docstring 成為公開的操作說明，不寫內部名稱 |
| Router 組裝 | `app/main.py` 的 `OPENAPI_TAGS` 中 `task` 的說明                                                                                                                                                                                               | 修改                         | 說明加上任務設定，例：`Task list, task creation, task details, task settings and moving draft tasks to the archive.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Service     | `app/modules/task/service/settings.py` 的 `TaskSettingsService`、依賴工廠 `get_task_settings_service`                                                                                                                                          | 新增                         | `detail(grant)`：讀當前設定，經 `account` 的 `actor_names` 取建立者目前的姓名或刪除短碼，組出 `TaskSettingsDetailData`；只讀、不 commit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Service     | `app/modules/task/service/settings_update.py` 的 `TaskSettingsUpdateService`、依賴工廠 `get_task_settings_update_service`                                                                                                                      | 新增                         | `impact`（只讀）、`update_basic_info`、`update_label_config`：比對 revision、內容檢查、組出新的設定版本、條件式寫入、commit 或 rollback；成功後回 `TaskSettingsService.detail` 的結果。擁有交易（B4）                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Service     | `app/modules/task/service/conditions.py` 的 `TaskDraftCondition`、常數 `TASK_DRAFT_ONLY`                                                                                                                                                       | 新增                         | 實作 `core.authz.AccessCondition`，`kind = "task_state"`；讀不到任務丟 `NotFoundError`，不是草稿丟 `TaskNotDraftError`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Service     | `app/modules/task/service/creation.py` 的 `TaskCreationService.options` 與 `get_task_creation_service`                                                                                                                                         | 沿用                         | `getTaskSettingsOptions` 直接用它組回應，只換授權的格                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Service     | `app/modules/task/service/task_create_payload.py`                                                                                                                                                                                              | 修改                         | `config_payload_of(fields)` 改由新的 `build_config_payload(...)` 組出（參數是三組選擇、整份設定、欄位用途、清單標題、對話串、資料列來源、宣告的總筆數、設定檔檔名），建立任務與設定分頁寫同一種 `config_payload`；`content_digest` 沿用                                                                                                                                                                                                                                                                                                                                                                                 |
| Service     | `app/modules/task/service/memberships.py` 的 `TaskRoleReader`                                                                                                                                                                                  | 沿用                         | 寫入沒更新到列時，重讀生效角色說明原因（與 `TaskArchiveService._refusal` 同一個做法）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Repository  | `app/modules/task/repository/settings.py` 的 `TaskSettingsRepository`、frozen dataclass `TaskSettingsRow`、`TaskCurrentValues`                                                                                                                 | 新增                         | `find_settings`：一個 `SELECT` 連當前設定版本；`update_current`：條件式 `UPDATE task`，以影響列數回 `bool`；`add_config_version`：讀最大 `version_no` 再新增一列。不回 ORM、不 commit                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Repository  | `app/modules/task/repository/listing.py` 的 `TaskRepository.find_for_archive`                                                                                                                                                                  | 沿用                         | `TaskDraftCondition` 與寫入失敗後的重讀都用它讀「未封存任務的狀態」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Repository  | `app/modules/task/repository/memberships.py` 的 `active_membership(user_id)`                                                                                                                                                                   | 沿用                         | 條件式 `UPDATE` 的「呼叫者仍是有效專案負責人」`EXISTS` 子查詢，與 `archive_draft` 同一個條件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Schemas     | `app/modules/task/schemas/settings.py`                                                                                                                                                                                                         | 新增                         | 回應 `TaskSettingsDetailData`、`TaskCreatorData`、`TaskBasicInfoImpactData`、`TaskSettingResetData`；請求 `TaskBasicInfoDraft`、`TaskBasicInfoUpdate`（多 `acknowledge_resets`）、`TaskLabelConfigUpdate`；繼承 `app/core/schemas.py` 的 `RequestModel`（未宣告欄位一律拒絕）與 `ResponseModel`                                                                                                                                                                                                                                                                                                                         |
| Schemas     | `app/modules/task/schemas/task_create.py` 的 `TaskThreadFields`、`FieldRole`；`schemas/creation_options.py` 的 `TaskCreationOptionsData`                                                                                                       | 沿用                         | 對話串對應與欄位用途的型別、設定選項的回應                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 規則        | `app/modules/task/task_settings_rules.py`                                                                                                                                                                                                      | 新增                         | 純函式：`check_basic_info`、`check_label_config`、`compose_config`、`plan_resets`、`suggested_sampling`、`revision_of`、`updated_at_of`；值物件 `StoredSettings`、`SettingsSelection`、`SettingReset`；`check_config_file_name`                                                                                                                                                                                                                                                                                                                                                                                         |
| 規則        | `app/modules/task/task_create_rules.py`                                                                                                                                                                                                        | 修改                         | 把 `check_task_create` 裡的名稱、第一步選擇、欄位用途三段拆成公開函式 `check_task_name`、`check_first_step`、`check_columns`，參數改成明確的值與路徑前綴；`check_task_create` 改呼叫它們，行為與問題順序不變                                                                                                                                                                                                                                                                                                                                                                                                            |
| 規則        | `task_config_rules.py` 的 `validate_task_config`、`TaskSelection`、`TaskConfigCatalog`；`output_settings.py` 的 `default_settings`、`OUTPUT_SETTINGS_CATALOG`；`creation_options.py` 的 `TASK_CREATION_OPTIONS` 與上限常數                     | 沿用                         | 整份設定的檢查、新加輸出類型的預設片段、試標比例、名稱與項目對名稱上限                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 錯誤        | `app/modules/task/errors.py`                                                                                                                                                                                                                   | 修改                         | 新增 `TaskSettingsInvalidError`（`400 TASK_SETTINGS_INVALID`，帶 `errors`）、`TaskSettingsConflictError`（`409 TASK_SETTINGS_CONFLICT`）、`TaskSettingsResetUnconfirmedError`（`409 TASK_SETTINGS_RESET_UNCONFIRMED`）、`TaskSettingsRequestTooLargeError`（`413 TASK_SETTINGS_REQUEST_TOO_LARGE`）；沿用 `TaskNotDraftError`（`409 TASK_NOT_DRAFT`），訊息改成通用的「已不是草稿」（api-contract C4）。錯誤碼字面、訊息鍵與 HTTP 狀態由 api-contract 定稿                                                                                                                                                              |
| Model       | `Task`、`TaskConfigVersion`、`TaskMembership`                                                                                                                                                                                                  | 沿用                         | 不加欄位                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| core        | `app/core/authz.py` 的 `require_permission(..., task_id_param=, conditions=)`、`AccessCondition`、`AccessContext`、`AccessGrant`、`PermissionDeniedError`                                                                                      | 沿用                         | 授權四段；第 4 步的掛點已存在，本次第一次有正式端點傳入業務條件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| core        | `app/core/permissions.py` 的 `PermissionKey.TASK_DETAIL_VIEW`、`TASK_DETAIL_EDIT`                                                                                                                                                              | 沿用                         | 兩個鍵都已啟用；`task.detail.edit` 的 PRD 上限只有專案負責人                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| core        | `app/core/errors.py` 的 `AppError`、`NotFoundError`；`app/core/envelope.py` 的 `ok`；`app/core/schemas.py` 的 `ApiResponse`、`ErrorResponse`、`ErrorDetail`；`app/core/clock.py` 的 `Clock`、`utc_now`；`app/core/i18n.py` 的 `MessageCatalog` | 沿用                         | 錯誤、成功外層、問題清單、時間與請求語言                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 跨模組      | `app/modules/account/service` 的 `actor_names(db, user_ids)`                                                                                                                                                                                   | 沿用（跨模組呼叫）           | 建立者目前的姓名；帳號已刪除時回刪除短碼                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**新增前搜過什麼**（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- 第 4 步條件：`app/core/authz.py` 已有 `conditions=` 參數、`Authorizer.check_conditions` 與 Protocol `AccessCondition`，`ConditionKind` 已有 `task_state`；只缺實作者。實作放 `task` 模組（狀態的資料在這裡），不動 `core`。
- 讀任務狀態：`TaskRepository.find_for_archive` 回 `id` 與 `status`、條件是未封存，正是條件要讀的；不另寫查詢。
- 條件式寫入與失敗後說明原因：`TaskRepository.archive_draft` 加 `TaskArchiveService._refusal` 是同一個模式（一個 `UPDATE` 同時判狀態與有效專案負責人，0 列時重讀分出 `404`、`403`、`409`）；`update_current` 照它寫，多一個 `updated_at` 條件。
- 內容檢查：`task_create_rules.py` 已有名稱、第一步選擇、欄位用途的檢查，但收 `TaskCreateFields`；拆成收明確值的公開函式讓兩邊共用，不複製規則。整份設定直接用 `validate_task_config`。
- 寫 `config_payload`：`config_payload_of` 已定義鍵與形狀；抽出 `build_config_payload` 共用，不另寫一份鍵名。
- 新加輸出類型的預設片段：`default_settings(entry, common, locale)` 已存在，而且每一份預設值在載入時都已通過 `validate_output_settings`。
- 設定選項：`TaskCreationService.options` 已組出完全相同的回應；只新增一個換授權格的 handler。
- 建立者姓名：`account` 的 `actor_names` 已是 `admin` 操作紀錄在用的公開函式，處理了已刪除帳號的短碼。
- 抽樣建議值：前端 `startup-rules.ts` 的 `prefillSampling` 是 03-02 第三步的同一條規則（總筆數乘已選大分類中最高的試標比例、四捨五入）；後端沒有現成實作，`suggested_sampling` 照它寫，比例來自 `creation_options.json`。

**跨模組取用**（[ADR-003 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)）：只有一處，`service/settings.py` 呼叫 `account` service 的公開函式 `actor_names`，對應 `backend-modules.mdx` §預期的跨模組呼叫 第 1 列（`task` → `account`：顯示使用者姓名）。`backend/pyproject.toml` 的 independence 契約加一條：

```toml
# Task settings name the creator through account_service.actor_names; users belong to account (#764, ADR-003 D12).
"app.modules.task.service.settings -> app.modules.account.service",
```

不直接讀 `users` 表或 `account` 的 repository、model。稽核：不寫（見 §稽核）。權限檢查走 `app/core/` 的 `require_permission`（[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）。表的歸屬與 §預定模組與資料表歸屬一致：`task`、`task_config_version`、`task_membership` 都屬 `task`。

### Class Diagram

```mermaid
classDiagram
  direction LR
  class TaskSettingsRouter {
    <<router settings.py 新增>>
    +get_task_settings_detail(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskSettingsService) ApiResponse~TaskSettingsDetailData~
    +get_task_settings_options(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskCreationService) ApiResponse~TaskCreationOptionsData~
    +create_task_basic_info_impact(request Request, _task_id UUID, grant AccessGrant, body TaskBasicInfoDraft, service TaskSettingsUpdateService) ApiResponse~TaskBasicInfoImpactData~
    +update_task_basic_info(request Request, _task_id UUID, grant AccessGrant, body TaskBasicInfoUpdate, service TaskSettingsUpdateService) ApiResponse~TaskSettingsDetailData~
    +update_task_label_config(request Request, _task_id UUID, grant AccessGrant, body TaskLabelConfigUpdate, service TaskSettingsUpdateService) ApiResponse~TaskSettingsDetailData~
  }
  class TaskSettingsService {
    <<service settings.py 新增>>
    +__init__(db AsyncSession, *, tasks TaskSettingsRepository | None)
    +detail(grant AccessGrant) TaskSettingsDetailData
  }
  class TaskSettingsUpdateService {
    <<service settings_update.py 新增>>
    +__init__(db AsyncSession, *, rules TaskCreateRules, options TaskCreationOptions, roles TaskRoleReader, reader TaskSettingsService, tasks TaskSettingsRepository | None, clock Clock)
    +impact(grant AccessGrant, draft TaskBasicInfoDraft) TaskBasicInfoImpactData
    +update_basic_info(grant AccessGrant, update TaskBasicInfoUpdate, locale str) TaskSettingsDetailData
    +update_label_config(grant AccessGrant, update TaskLabelConfigUpdate) TaskSettingsDetailData
    -_write(grant AccessGrant, stored StoredSettings, expected datetime, values TaskCurrentValues, payload dict | None) None
    -_refusal(grant AccessGrant) NoReturn
  }
  class TaskDraftCondition {
    <<service conditions.py 新增>>
    +kind ConditionKind
    +check(context AccessContext, db AsyncSession) None
  }
  class TaskCreationService {
    <<service creation.py 沿用>>
    +options(locale str) TaskCreationOptionsData
  }
  class TaskRoleReader {
    <<service memberships.py 沿用>>
    +active_roles(db AsyncSession, task_id UUID, user_id UUID) frozenset~TaskRole~
  }
  class TaskSettingsRepository {
    <<repository settings.py 新增>>
    +find_settings(task_id UUID) TaskSettingsRow | None
    +update_current(task_id UUID, *, expected_updated_at datetime, leader_user_id UUID, values TaskCurrentValues, now datetime) bool
    +add_config_version(task_id UUID, *, version_id UUID, payload dict, digest str, now datetime) int
  }
  class TaskRepository {
    <<repository listing.py 沿用>>
    +find_for_archive(task_id UUID) ArchiveTarget | None
  }
  class TaskSettingsRow {
    <<frozen dataclass 新增>>
    +id UUID
    +name str
    +status str
    +created_by_user_id UUID
    +created_at datetime
    +updated_at datetime
    +sampling_value int
    +config_version_id UUID
    +config_payload dict
    +content_digest str
  }
  class TaskCurrentValues {
    <<frozen dataclass 新增>>
    +name str
    +config_version_id UUID
    +sampling_value int
  }
  class TaskSettingsRules {
    <<functions task_settings_rules.py 新增>>
    +check_basic_info(draft TaskBasicInfoDraft, stored StoredSettings, rules TaskCreateRules) list~CreateProblem~
    +check_label_config(update TaskLabelConfigUpdate, stored StoredSettings, rules TaskCreateRules) list~CreateProblem~
    +compose_config(stored StoredSettings, selection SettingsSelection, catalog TaskConfigCatalog, locale str) dict
    +plan_resets(stored StoredSettings, selection SettingsSelection, options TaskCreationOptions) tuple~SettingReset~
    +suggested_sampling(record_count int, ratios Sequence~float~) int
    +check_config_file_name(value str) list~CreateProblem~
    +revision_of(updated_at datetime) str
    +updated_at_of(revision str) datetime | None
  }
  class TaskCreateRulesFns {
    <<functions task_create_rules.py 修改>>
    +check_task_name(name str, path Path) list~CreateProblem~
    +check_first_step(categories Sequence~str~, input_type str, output_types Sequence~str~, rules TaskCreateRules, path Path) list~CreateProblem~
    +check_columns(field_roles Mapping, input_type str, list_title str | None, thread TaskThreadFields | None, rules TaskCreateRules, path Path) list~CreateProblem~
    +check_task_create(fields TaskCreateFields, attachments Sequence, rules TaskCreateRules) list~CreateProblem~
  }
  class validate_task_config {
    <<function task_config_rules.py 沿用>>
    +validate_task_config(document object, selection TaskSelection, catalog TaskConfigCatalog) list~ConfigProblem~
  }
  class build_config_payload {
    <<function task_create_payload.py 修改>>
    +build_config_payload(...) dict
    +content_digest(value object) str
  }
  class TaskSettingsDetailData {
    <<schema 新增>>
    +name str
    +categories list~str~
    +input_type str
    +output_types list~str~
    +config dict
    +field_roles dict~str, FieldRole~
    +list_title str | None
    +thread_fields TaskThreadFields | None
    +config_file_name str | None
    +created_by TaskCreatorData
    +created_at datetime
    +updated_at datetime
    +revision str
  }
  class TaskBasicInfoDraft {
    <<schema 新增 request>>
    +revision str
    +name str
    +categories list~str~
    +input_type str
    +output_types list~str~
    +field_roles dict~str, FieldRole~
    +thread_fields TaskThreadFields | None
  }
  class TaskBasicInfoUpdate {
    <<schema 新增 request>>
    +acknowledge_resets bool
  }
  class TaskLabelConfigUpdate {
    <<schema 新增 request>>
    +revision str
    +config dict
    +config_file_name str | None
  }
  class TaskBasicInfoImpactData {
    <<schema 新增>>
    +resets list~TaskSettingResetData~
  }
  class Task {
    <<model 沿用>>
    +id UUID
    +created_by_user_id UUID
    +current_config_version_id UUID
    +name str
    +status str
    +sampling_value int
    +archived_at datetime | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskConfigVersion {
    <<model 沿用>>
    +id UUID
    +task_id UUID
    +version_no int
    +config_payload dict
    +content_digest str
    +created_at datetime
  }
  class TaskMembership {
    <<model 沿用>>
    +task_id UUID
    +user_id UUID
    +task_role str
    +membership_status str
  }
  class AccessCondition {
    <<Protocol core.authz 沿用>>
  }
  class require_permission {
    <<core authz 沿用>>
  }
  class actor_names {
    <<account service 跨模組>>
    +actor_names(db AsyncSession, user_ids Collection~UUID~) Mapping~UUID, ActorName~
  }
  TaskSettingsRouter ..> require_permission : task.detail.view／task.detail.edit
  TaskSettingsRouter ..> TaskDraftCondition : conditions=(TASK_DRAFT_ONLY,)
  TaskSettingsRouter --> TaskSettingsService
  TaskSettingsRouter --> TaskSettingsUpdateService
  TaskSettingsRouter --> TaskCreationService
  TaskDraftCondition ..|> AccessCondition
  TaskDraftCondition --> TaskRepository
  TaskSettingsService --> TaskSettingsRepository
  TaskSettingsService ..> actor_names
  TaskSettingsUpdateService --> TaskSettingsService
  TaskSettingsUpdateService --> TaskSettingsRepository
  TaskSettingsUpdateService --> TaskRepository
  TaskSettingsUpdateService --> TaskRoleReader
  TaskSettingsUpdateService ..> TaskSettingsRules
  TaskSettingsUpdateService ..> build_config_payload
  TaskSettingsRules ..> TaskCreateRulesFns
  TaskSettingsRules ..> validate_task_config
  TaskSettingsRepository ..> TaskSettingsRow
  TaskSettingsRepository ..> TaskCurrentValues
  TaskSettingsRepository ..> Task
  TaskSettingsRepository ..> TaskConfigVersion
  TaskSettingsRepository ..> TaskMembership
  TaskBasicInfoUpdate --|> TaskBasicInfoDraft
  TaskSettingsService ..> TaskSettingsDetailData
  TaskSettingsUpdateService ..> TaskBasicInfoImpactData
```

三張表之間的 FK 與多重性見候選資料表 ER 圖（`docs/diagrams/architecture/database-schema.er.json`）；本圖的 Model 只列本次讀寫的屬性。

### 端點一覽與權限檢查點

端點的路徑、欄位、錯誤碼字面由 api-contract 定稿；下表是設計上的分工。operationId 由 `generate_operation_id` 自動產生（最後一段非參數路徑轉成資源名），路徑取名讓它不必改 `app/core/openapi.py` 的不規則單數表（見 SD-6，已決 Q17）。

| 端點                                                  | operationId                 | 第 3 步的格                                        | 第 4 步           | 交易                  |
| :---------------------------------------------------- | :-------------------------- | :------------------------------------------------- | :---------------- | :-------------------- |
| `GET /api/v1/tasks/{taskId}/task-settings-detail`     | `getTaskSettingsDetail`     | `task.detail.view`（專案負責人 `R/E`、審核員 `R`） | 無                | 只讀                  |
| `GET /api/v1/tasks/{taskId}/task-settings-options`    | `getTaskSettingsOptions`    | `task.detail.view`                                 | 無                | 不碰資料庫的業務表    |
| `POST /api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task.detail.edit`（只有專案負責人在上限內）       | `TASK_DRAFT_ONLY` | 只讀，結束時 rollback |
| `PUT /api/v1/tasks/{taskId}/task-basic-info`          | `updateTaskBasicInfo`       | `task.detail.edit`                                 | `TASK_DRAFT_ONLY` | 一個交易              |
| `PUT /api/v1/tasks/{taskId}/task-label-config`        | `updateTaskLabelConfig`     | `task.detail.edit`                                 | `TASK_DRAFT_ONLY` | 一個交易              |

授權四段（[security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序)），每一段都有負向測試：

1. **登入者與帳號狀態**：`get_current_principal`，只認 httpOnly cookie；沒有登入、token 失效、帳號停用 → `401`。
2. **任務成員身分**：`TaskRoleReader.active_roles`；不是成員、邀請中、已停用、已移除、任務已封存或不存在、沒有任務角色的系統管理員、`taskId` 不是 UUID → `404 NOT_FOUND`，與任務不存在同一個回應。
3. **格**：讀取看 `task.detail.view`，只有標記員角色 → `403 PERMISSION_DENIED`；寫入與試算看 `task.detail.edit`，審核員、「編輯任務設定」那一格被關掉的專案負責人 → `403 PERMISSION_DENIED`。多角色取聯集。
4. **附加條件**：`TaskDraftCondition` 讀任務狀態，不是草稿 → `409 TASK_NOT_DRAFT`（與 `deleteTask` 對非草稿任務同一個碼）。讀到任務已不存在 → `404`。第 4 步排在第 3 步之後，所以沒有編輯權的人不會從 `409` 得知任務狀態。

寫入那一刻的第二道確認：`TaskSettingsRepository.update_current` 的條件式 `UPDATE` 同時要求 `status = 'draft'`、`archived_at IS NULL`、`updated_at = :expected` 與 `EXISTS`（呼叫者是這個任務的有效專案負責人，用 `active_membership`）。授權之後才發生的狀態推進、封存、移除成員都在這裡被擋下，不會寫進去。

### 寫入的流程與全有或全無

`update_basic_info` 與 `update_label_config` 走同一個骨架：

1. `find_settings(task_id)` 讀任務與當前設定版本（`TaskSettingsRow`），轉成 `StoredSettings`。讀不到（授權之後被封存）→ `404`。
2. `updated_at_of(update.revision)` 與 `row.updated_at` 比對，不同 → `409 TASK_SETTINGS_CONFLICT`。內容檢查排在版本比對之後：拿過時的版本檢查沒有意義。
3. 內容檢查（各自的規則，見下兩節），有問題 → `400 TASK_SETTINGS_INVALID`，`errors` 每一項只有路徑與代碼。
4. 組出新的 `config_payload`（`build_config_payload`）與 `content_digest`；基本資料另算 `plan_resets`。
5. 名稱、摘要都沒變，也沒有重設項 → 不寫入，直接回 `detail`（不更新 `updated_at`，見 SD-8）。
6. 有重設項而 `acknowledge_resets` 不是 `true`（只有基本資料）→ `409 TASK_SETTINGS_RESET_UNCONFIRMED`。
7. `update_current(...)`：一個條件式 `UPDATE task SET name, current_config_version_id, sampling_value, updated_at = now`；摘要沒變時 `current_config_version_id` 維持原值。影響 0 列 → `_refusal`：`find_for_archive` 讀不到或 `active_roles` 為空 → `404`；有角色但沒有 `project_leader` → `403 PERMISSION_DENIED`；不是草稿 → `409 TASK_NOT_DRAFT`；其餘 → `409 TASK_SETTINGS_CONFLICT`。
8. 摘要有變時 `add_config_version(...)`：同一個交易裡讀這個任務最大的 `version_no`、加一後新增一列。第 7 步已經鎖住（PostgreSQL 的列鎖、SQLite 的寫入鎖）這個任務，所以版本號不會撞；萬一撞上唯一限制 `uq_task_config_version_task_id_version_no` 也只會整筆 rollback。
9. `COMMIT`；延後複合 FK `(id, current_config_version_id)` 在此時檢查。任何一步丟出例外都 `rollback` 後原樣往上傳；資料庫錯誤是 `500 INTERNAL_ERROR`。
10. commit 之後呼叫 `TaskSettingsService.detail(grant)` 重讀，回新的設定與新的 `revision`。

試算 `impact` 只做 1–4 與 `plan_resets`，不比對 `acknowledge_resets`，結束時 rollback。它也比對 revision：過時的試算結果不會被拿去確認。

### 基本資料的內容與檢查

依 Q1 的決議 (b)，基本資料這次可改的是**已存在儲存裡**的值：

| 欄位                                             | 儲存位置                                                  | 本次                                             | 檢查（與 03-02 同一條規則）                                                                                                                                      |
| :----------------------------------------------- | :-------------------------------------------------------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 任務名稱                                         | `task.name`                                               | 可改                                             | `check_task_name`：去空白後不得為空、至多 `TASK_NAME_MAX_LENGTH`（100）字                                                                                        |
| 大分類、輸入類型、輸出類型                       | `config_payload` 的 `categories`、`input_type`、`outputs` | 可改                                             | `check_first_step`：在建立選項裡、不重複、輸出類型屬於已選大分類、單選大分類只選一個                                                                             |
| 欄位用途                                         | `config_payload.field_role_map`                           | 可改，**只能在已存的欄位之間**                   | `check_columns`：欄位名不得在已存的 `field_role_map` 之外（`not_a_column`）；輸入欄位數等於輸入類型的 `inputFieldCount`；改成 `unused` 的欄位不再寫入（見 SD-4） |
| 清單標題                                         | `config_payload.list_title`                               | 沿用已存的值（ui-design U3：本次不顯示、不可改） | 欄位用途改動不得讓清單標題那一欄變成輸出或不使用：`check_columns` 回 `list_title_column`，路徑是 `fieldRoles`（不帶欄位名稱，錯誤不回送值）                      |
| 對話串對應                                       | `config_payload.thread_field_map`                         | 可改；`null` 存成「沒有」（S100）                | `check_columns`：每個欄位名都在欄位用途裡                                                                                                                        |
| 資料列來源                                       | `config_payload.row_source`                               | 沿用已存的值                                     | —                                                                                                                                                                |
| 宣告的資料集總筆數                               | `config_payload.dataset_record_count`                     | 沿用已存的值，回應不帶（Q2）                     | —                                                                                                                                                                |
| 資料集檔案（清單、大小、預覽、追加、移除、替換） | 不存在                                                    | 移交 #737                                        | —                                                                                                                                                                |

整份設定不由請求送來，由 `compose_config(stored, selection, catalog, locale)` 依新的三組選擇調整（見 SD-3，已決 Q3）：

- 仍選著的輸出類型保留已存的片段，取消的移除；`outputs[]` 依請求的輸出類型順序。
- 新加的輸出類型以 `default_settings(declaration, common_fields, locale)` 組出預設片段；`text` 種類的預設值取請求語言，與 03-02 精靈在瀏覽器裡以介面語言預填相同。預設值在載入時已通過 `validate_output_settings`，所以「新需要的標記設定在儲存前就要完整」（Q3）由預設片段滿足，不必擋下基本資料的儲存。
- 宣告了實體來源（`entitySource`）的輸出類型：來源類型有被選時片段帶 `entitySource.key`、值是來源類型；沒被選時拿掉那個鍵。這是 `validate_task_config` 的 `source_mismatch` 規則的另一面，只讀宣告，不認得任何輸出類型的名字。
- 輸入類型改了：新的輸入類型有項目對名稱的退回名稱時，`item_names` 重設成同樣個數的空字串（空字串表示用退回名稱）；沒有時拿掉 `item_names`。輸入類型沒改時保留已存的名稱（規格 03-03 §標記設定 第 29 條）。
- 調整後的整份設定再過一次 `validate_task_config`；不通過（理論上不會發生）回 `400 TASK_SETTINGS_INVALID`，路徑在 `config` 之下。

### 標記設定的內容與檢查

- 請求帶整份設定 `config`（`input_type`、有退回名稱的輸入類型才有的 `item_names`、`outputs[]` 的 `type` 與 `config`），形狀與 `createTask` 送出的 `config` 相同，前端共用同一套引擎。
- `check_label_config` 以 `validate_task_config(update.config, TaskSelection(已存的輸入類型, 已存的輸出類型), catalog)` 檢查：輸入類型或輸出類型集合和已存的三組選擇不同、少了某個輸出類型（S147）、片段不合宣告，都是 `400`，路徑在 `config` 之下。存入時 `outputs[]` 依已存的輸出類型順序排列，順序由基本資料決定。
- `config_file_name`：`null` 沿用已存的檔名（規格 03-03 §標記設定 第 1 條：之後手動改設定仍保留檔名）；字串時 `check_config_file_name` 只取最後一段路徑、不得含控制字元、去空白後不得為空、至多 255 字，寫進 `config_payload.config_file_name`。錯誤只有路徑與代碼，不回送檔名。「套用」只在前端，後端只看到「儲存」送來的整份設定。
- 標記設定的儲存不改三組選擇、不重設任何值（規格 03-03 第 20 條「只改標記設定時不問」）。

### 要被重設的值

`plan_resets(stored, selection, options)` 是試算與儲存共用的唯一實作，回 `tuple[SettingReset, ...]`，每一項是 `(setting, current, after)`：

- **觸發**：三組選擇（大分類、輸入類型、輸出類型）有任何一組和已存的不同。只改名稱、欄位用途或對話串時沒有重設項。依 Q1，「換資料集」這個觸發在 #737。
- **抽樣筆數**（`task.sampling_value`）：`suggested_sampling(dataset_record_count, 新選擇的大分類的 dryRunSampleRatio)` = 總筆數乘最高比例、四捨五入（0.5 進位，與前端 `Math.round` 一致；Python 的 `round` 是銀行家捨入，不用它），再夾在 1 與 `dataset_record_count - 1` 之間，讓結果一定通過 `sampling_value >= 1` 與「小於總筆數」。和目前值相同時不列為重設項（見 SD-5）。
- **目標門檻**：`task.target_agreement_overrides` 還沒落地（字典標明由任務詳情的 migration 補上），本次沒有這一項；#766 落地那一欄時在 `plan_resets` 加上它，試算與儲存自動帶到。
- 最少標記者數、資料隔離不重設（規格 03-03 Q20 只講抽樣筆數與目標門檻）。

### 欄位遮蔽與測試集答案隔離（Hard Rule 6）

- 專案負責人與審核員讀到相同的欄位集合（規格 03-03 S85：五個區塊的內容都看得到）；沒有依角色的遮蔽。標記員在授權第 3 步就被擋下（`403`），拿不到任何設定。
- `getTaskSettingsDetail` 的回應明列欄位，不回 raw ORM：不帶 `dataset_record_count`（Q2）、`row_source`、`sampling_value`、`isolation_enabled`、`force_guideline`、指引、成員名單、封存資訊、設定版本號或內部識別碼；建立者只回目前的姓名或刪除短碼，不回帳號識別碼或 Email。
- 欄位用途只有欄位名稱與用途，沒有任何資料值；用途為輸出的欄位名稱只讓有任務詳情檢視權的人看到。標記預覽與清單標題不取用途為輸出的欄位（S115）是前端的規則，後端不提供任何資料列。
- 設定片段不含參考答案：自由文字的「顯示參考答案」只以要移除的舊鍵存在，建立與儲存的檢查都會擋下帶著它的片段（`retired_key`）。
- 錯誤回應不回送使用者送來的值、檔名、任務名稱或角色（比照建立任務）。
- **答案：無**。本模組沒有任何答案欄位，五個端點都不讀資料集或標記結果。

### 設定驅動（Hard Rule 5）

- 可選的大分類、輸入類型、輸出類型與每一種的設定欄位，全部來自 `creation_options.json`、`output_types.json`、`output_settings.json`；`compose_config`、`plan_resets`、`check_*` 只讀宣告與比例，不出現任何輸出類型或大分類的 key。
- 新增一種沿用既有欄位種類的輸出類型，只改三個 JSON 檔，設定分頁的讀取、儲存、預設片段、實體來源調整與重設都不必改程式。
- 不推導、不儲存單一的任務類型（S155、Q67）：設定版本只存三組選擇。

### 稽核

基本資料與標記設定的儲存不寫 `audit_events`：規格 03-03 只要求「關掉資料隔離」寫進異動紀錄（#766），這兩個區塊沒有異動紀錄的要求；歷史由不可變的 `task_config_version` 保留，與建立任務、封存草稿任務都不寫稽核的做法一致。

### 交易、並發與 session

- 只用 API 的 async session（`get_db`）；沒有背景工作、沒有 worker 的 sync session。
- 交易由 `TaskSettingsUpdateService` 擁有（[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)）；repository 不 commit；`TaskSettingsService.detail` 與 `TaskDraftCondition` 只讀。
- **兩個頁籤或兩位專案負責人同時儲存**：先到的更新 `updated_at`，後到的在第 2 步或第 7 步被判 `409 TASK_SETTINGS_CONFLICT`；後到的人保留畫面上的內容，重新載入後再存（文案見 Q9、Q15）。PostgreSQL 在 READ COMMITTED 下，第二個 `UPDATE` 等到第一個 commit 後重新評估 `WHERE`，`updated_at` 已變所以 0 列；SQLite 同一時間只有一個寫入者，後到的交易在拿到寫入鎖後看到新的 `updated_at`。
- **編輯途中任務被推進離開草稿**（#768）：請求進來時由 `TaskDraftCondition` 擋；授權之後才被推進的由條件式 `UPDATE` 擋，兩者都回 `409 TASK_NOT_DRAFT`，與版本衝突用不同的碼。
- revision 是 `task.updated_at` 的不透明字串（`revision_of`：UTC、微秒、ISO 8601）。前端只原樣帶回、不解析；改成專用欄位時契約不變（見 SD-1）。

### 狀態

本次不新增、不改任何任務狀態轉換；只讀 `task.status` 判斷是否為草稿。編輯是否可用的狀態圖如下（審核員與格被關掉的專案負責人在第 3 步就被擋，不在圖內）：

```mermaid
stateDiagram-v2
  state "可寫入（基本資料、標記設定）" as writable
  state "唯讀（409 TASK_NOT_DRAFT）" as readonly
  [*] --> draft
  draft --> writable
  dry_run_in_progress --> readonly
  waiting_iaa_confirmation --> readonly : 標記說明的指引內容另由 #766 處理
  official_run_in_progress --> readonly
  completed --> readonly
  writable --> [*] : 200
  readonly --> [*]
```

### 與前端的交接（給 ui-design 與 design.md）

- 「編輯」入口三態由前端以 `getTask` 已有的 `viewer.canEditSettings`、`viewer.roles` 與 `status` 判斷：不是專案負責人（或格被關掉，Q6）→ 不出現；專案負責人而任務不是草稿 → 看得到但不可用；專案負責人而任務是草稿 → 可用。後端不另回每個區塊的布林；後端對同一組情況分別回 `403` 與 `409`，前端不必靠錯誤判斷入口。
- 進編輯時的初值取 `getTaskSettingsDetail`；檢視與編輯需要的名稱、宣告、範本、上限取 `getTaskSettingsOptions`（不看「建立新任務」那一格，所以不必用 `getTaskCreationOptions`）。
- 基本資料按「儲存」：只有大分類、輸入類型、輸出類型任一組改了，才先呼叫 `createTaskBasicInfoImpact` 並開影響確認（Q4）；`resets` 非空顯示核准的畫面 4（表頭「設定／目前／儲存後」），選「儲存並重設」才以 `acknowledgeResets: true` 呼叫 `updateTaskBasicInfo`；`resets` 為空時照樣問一次（標題「儲存會改變標記預覽」、不畫表格）。只改名稱、欄位用途、對話串或標記設定時不試算、不開確認，直接呼叫 `updateTaskBasicInfo`。
- 每次寫入都帶回最近一次讀到的 `revision`；成功回應帶新的 `revision`，前端以它取代快取。
- `409 TASK_SETTINGS_CONFLICT`、`409 TASK_SETTINGS_RESET_UNCONFIRMED`、`400 TASK_SETTINGS_INVALID` 都留在編輯狀態、內容保留；`400` 的 `errors` 路徑對到欄位，文案由前端語言檔決定（Q9、Q15）。`409 TASK_NOT_DRAFT` 不同：回到檢視狀態、改過的內容不保留，出現要手動關閉的錯誤通知，重讀 `getTask` 後「編輯」變成不可用並寫明原因。
- 「套用」、文字區的邊打邊檢查、寫法切換鎖、未儲存保護、對話框焦點、區塊導覽與 `section` 網址參數都只在前端。

## 關鍵情境

下表把本單 47 列加上移交進來的兩列對到後端；「無」表示純前端，沒有對應的 Sequence Diagram。

| 驗收列                                                               | 後端涉及                                                                    | 對應的圖                           |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------- | :--------------------------------- |
| S78–S84、S87–S90、S94、S106、S108–S110、S112、S113、S146、S149、S152 | 無（導覽、網址、焦點、未儲存保護、文字區、範本按鈕；S149 的資料由讀取提供） | —                                  |
| S53、S93、S97、S98、S99、S101、S102、S104、S105、S107、S153          | 讀取 `getTaskSettingsDetail`、`getTaskSettingsOptions`                      | 審核員直連設定分頁正常進入         |
| S85                                                                  | 讀取 + 寫入被第 3 步擋下                                                    | 審核員的設定分頁沒有編輯入口       |
| S86                                                                  | 讀取 + 寫入被第 4 步擋下                                                    | 離開草稿之後編輯不可用但看得到     |
| S156、S157                                                           | 寫入被第 4 步擋下（標記說明的編輯屬 #766）                                  | 等待 IAA 確認時只有標記說明能編輯  |
| S49                                                                  | 讀取失敗                                                                    | 載入失敗顯示重試                   |
| S91                                                                  | 寫入的全有或全無與版本衝突                                                  | 一次儲存是全有或全無               |
| S92                                                                  | 試算與確認後儲存                                                            | 改任務類型後儲存要先確認影響       |
| S100                                                                 | 基本資料寫入                                                                | 取消提議後存成「沒有」             |
| S103、S111                                                           | 標記設定寫入（S111 的阻擋在前端，後端只收到「儲存」）                       | 標籤是「設定檔」                   |
| S147                                                                 | 標記設定寫入被內容檢查擋下                                                  | 設定檔少了某個輸出類型就不通過     |
| S155                                                                 | 基本資料寫入（結果與匯出那一半屬 #770）                                     | 改輸出類型後結果與匯出讀目前的選擇 |
| S95、S96、S114、S115、S154                                           | 依 Q1 移交 #737（S115 的「不取 Output 欄位」規則由前端守，資料來源在 #737） | —                                  |

S91 的規格例子是抽樣設定（#766）；本單以基本資料與標記設定的同一條規則驗，抽樣那一例由 #766 補。

### Scenario: 審核員直連設定分頁正常進入

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core，task.detail.view）
  participant Router as settings router
  participant Service as TaskSettingsService
  participant Repo as TaskSettingsRepository
  participant Account as account.actor_names
  participant Creation as TaskCreationService
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-settings-detail（cookie）
  alt 沒有登入、token 失效或帳號停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else taskId 不是 UUID，或第 2 步沒有生效角色
    Auth-->>Client: 404 NOT_FOUND
  else 第 3 步不通過（只有標記員角色、格被關掉）
    Auth-->>Client: 403 PERMISSION_DENIED
  else 通過（審核員或專案負責人）
    Auth->>Router: AccessGrant
    Router->>Service: detail(grant)
    Service->>Repo: find_settings(task_id)
    Repo->>DB: SELECT task.*, cv.config_payload, cv.content_digest FROM task JOIN task_config_version cv ON cv.task_id = task.id AND cv.id = task.current_config_version_id WHERE task.id = :id AND task.archived_at IS NULL
    alt 讀不到（授權之後被封存）
      Service-->>Client: 404 NOT_FOUND
    else 讀到
      Service->>Account: actor_names(db, {created_by_user_id})
      Account->>DB: SELECT id, name, anonymized_at, 短碼 FROM users WHERE id IN (...)
      Service->>Service: 明列欄位：不帶總筆數、資料列來源、抽樣、版本號；revision_of(updated_at)
      Service-->>Router: TaskSettingsDetailData
      Router-->>Client: 200 envelope（Cache-Control: private, no-store）
    end
  end
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-settings-options
  Auth->>Router: AccessGrant（拒絕同上）
  Router->>Creation: options(locale)
  Creation-->>Router: TaskCreationOptionsData（只讀設定檔，不碰業務表）
  Router-->>Client: 200 envelope（Cache-Control: private, no-store；Vary: Accept-Language）
```

### Scenario: 審核員的設定分頁沒有編輯入口

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core，task.detail.edit）
  participant Cond as TaskDraftCondition
  participant Router as settings router
  Note over Client: 審核員讀取兩個端點都是 200（同上一張圖）；畫面不出現「編輯」
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-basic-info（直接呼叫）
  Auth->>Auth: 第 2 步：生效角色 {reviewer}
  Auth->>Auth: 第 3 步：task.detail.edit 的審核員格在 PRD 上限外，存成開也當關
  Auth-->>Client: 403 PERMISSION_DENIED（不帶任務名稱或角色）
  Note over Cond,Router: 第 4 步與 handler 都沒有執行，body 也沒有被驗證或寫入
```

`PUT .../task-label-config` 與 `POST .../task-basic-info-impacts` 相同。「編輯任務設定」那一格被關掉的專案負責人走同一條路（Q6）。

### Scenario: 離開草稿之後編輯不可用但看得到

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core，task.detail.edit）
  participant Cond as TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Repo as TaskSettingsRepository
  participant DB as 資料庫
  Note over Client: 讀取兩個端點照常 200；前端依 status 與 canEditSettings 顯示停用的「編輯」與唯讀原因
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config
  Auth->>Auth: 第 1–3 步通過（專案負責人）
  Auth->>Cond: check(context, db)
  Cond->>DB: SELECT id, status FROM task WHERE id = :id AND archived_at IS NULL
  alt status 是 official_run_in_progress（或其他非草稿）
    Cond-->>Client: 409 TASK_NOT_DRAFT
  else 請求進來時仍是草稿，之後才被推進
    Cond->>Router: 通過
    Router->>Service: update_label_config(grant, update)
    Service->>Repo: update_current(…)
    Repo->>DB: UPDATE task … WHERE status = 'draft' AND …
    DB-->>Repo: 0 列
    Service->>DB: 重讀狀態（find_for_archive）與生效角色
    Service->>DB: ROLLBACK
    Service-->>Client: 409 TASK_NOT_DRAFT
  end
```

### Scenario: 等待 IAA 確認時只有標記說明能編輯

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core，task.detail.edit）
  participant Cond as TaskDraftCondition
  participant DB as 資料庫
  Note over Client: 任務狀態 waiting_iaa_confirmation，使用者是專案負責人
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-basic-info
  Auth->>Cond: check(context, db)
  Cond->>DB: SELECT id, status FROM task WHERE id = :id AND archived_at IS NULL
  Cond-->>Client: 409 TASK_NOT_DRAFT
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config
  Auth->>Cond: check(context, db)
  Cond-->>Client: 409 TASK_NOT_DRAFT
  Note over Client,DB: 標記說明的指引內容可寫、強制顯示維持草稿限定，由 #766 的端點與它自己的狀態條件實作
```

### Scenario: 載入失敗顯示重試

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（core）
  participant Router as settings router
  participant Service as TaskSettingsService
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-settings-detail
  Auth->>Router: AccessGrant
  Router->>Service: detail(grant)
  Service->>DB: SELECT …
  alt 資料庫錯誤或 actor_names 丟出例外
    DB-->>Service: 例外
    Service-->>Client: 500 INTERNAL_ERROR（envelope 帶追蹤碼，不帶內部識別碼或堆疊）
  end
  Note over Client: 前端在設定分頁顯示錯誤與「重試」；重試是頁面級，重新呼叫 getTask 與兩個讀取端點，每次都重新判定授權
```

### Scenario: 一次儲存是全有或全無

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Rules as task_settings_rules
  participant Repo as TaskSettingsRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-basic-info（名稱與輸出類型都改了，其中一處不合法）
  Auth->>Router: AccessGrant
  alt body 不合 schema（未宣告的欄位、型別錯）
    Router-->>Client: 422 VALIDATION_FAILED（不寫入）
  else 通過 schema
    Router->>Service: update_basic_info(grant, update, locale)
    Service->>Repo: find_settings(task_id)
    alt revision 與 updated_at 不同
      Service->>DB: ROLLBACK
      Service-->>Client: 409 TASK_SETTINGS_CONFLICT（名稱也沒有被存）
    else 版本相同
      Service->>Rules: check_basic_info → compose_config → validate_task_config
      alt 有任何問題
        Service->>DB: ROLLBACK
        Service-->>Client: 400 TASK_SETTINGS_INVALID（errors：路徑與代碼；名稱也沒有被存）
      else 全部通過
        Service->>Repo: update_current（name、新設定版本、sampling_value 一起）
        Repo->>DB: 條件式 UPDATE task
        Service->>Repo: add_config_version
        Repo->>DB: INSERT task_config_version
        alt 任一步失敗（0 列、唯一限制、連線中斷）
          Service->>DB: ROLLBACK
          Service-->>Client: 409 或 500（任務與設定版本都維持原狀）
        else 成功
          Service->>DB: COMMIT
          Service-->>Router: TaskSettingsDetailData（新 revision）
          Router-->>Client: 200 envelope
        end
      end
    end
  end
```

### Scenario: 改任務類型後儲存要先確認影響

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Rules as task_settings_rules
  participant Repo as TaskSettingsRepository
  participant DB as 資料庫
  Client->>Auth: POST /api/v1/tasks/{taskId}/task-basic-info-impacts（改了大分類或輸出類型）
  Auth->>Router: AccessGrant
  Router->>Service: impact(grant, draft)
  Service->>Repo: find_settings(task_id)
  alt revision 過時
    Service-->>Client: 409 TASK_SETTINGS_CONFLICT
  else 內容不合法
    Service-->>Client: 400 TASK_SETTINGS_INVALID
  else
    Service->>Rules: plan_resets(stored, selection, options)
    Rules->>Rules: suggested_sampling(總筆數, 新大分類的最高試標比例)，夾在 1 與總筆數減 1
    Service->>DB: ROLLBACK（只讀）
    Service-->>Router: TaskBasicInfoImpactData（resets：samplingValue 的目前值與儲存後的值）
    Router-->>Client: 200 envelope
  end
  Note over Client: resets 非空時前端顯示畫面 4；選「取消」不再呼叫，留在編輯狀態
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-basic-info（acknowledgeResets: true）
  Auth->>Router: AccessGrant
  Router->>Service: update_basic_info(grant, update, locale)
  Service->>Repo: find_settings(task_id)
  Service->>Rules: 比對 revision → check_basic_info → compose_config → plan_resets
  alt 有重設項而 acknowledgeResets 不是 true
    Service->>DB: ROLLBACK
    Service-->>Client: 409 TASK_SETTINGS_RESET_UNCONFIRMED
  else
    Service->>Repo: update_current（sampling_value = 建議值、新設定版本）
    Service->>Repo: add_config_version
    Service->>DB: COMMIT
    Service-->>Router: TaskSettingsDetailData
    Router-->>Client: 200 envelope
  end
```

### Scenario: 取消提議後存成「沒有」

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Repo as TaskSettingsRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-basic-info（threadFields: null，其餘不變）
  Auth->>Router: AccessGrant
  Router->>Service: update_basic_info(grant, update, locale)
  Service->>Repo: find_settings(task_id)
  Service->>Service: 比對 revision、check_columns（thread 為 null 不檢查）
  Service->>Service: build_config_payload(thread_field_map = None)；摘要與已存的不同
  Service->>Repo: update_current（新的設定版本）
  Service->>Repo: add_config_version（thread_field_map: null）
  Service->>DB: COMMIT
  Service-->>Router: TaskSettingsDetailData（threadFields: null）
  Router-->>Client: 200 envelope
  Note over Client: 再進編輯時對話串開關維持關閉；後端不偵測對話串，也不預填
```

### Scenario: 標籤是「設定檔」

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Rules as task_settings_rules
  participant Repo as TaskSettingsRepository
  participant DB as 資料庫
  Note over Client: 使用者上傳設定檔、按「套用」（只在前端），再按區塊標題列的「儲存」
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config（config、configFileName: "labels.yaml"）
  Auth->>Router: AccessGrant
  Router->>Service: update_label_config(grant, update)
  Service->>Repo: find_settings(task_id)
  Service->>Rules: 比對 revision；check_label_config（validate_task_config 依已存的選擇）；check_config_file_name
  alt 檔名不合（控制字元、空白、超過 255 字）
    Service-->>Client: 400 TASK_SETTINGS_INVALID（路徑 configFileName，不回送檔名）
  else
    Service->>Service: build_config_payload(config_file_name = "labels.yaml")
    Service->>Repo: update_current、add_config_version
    Service->>DB: COMMIT
    Service-->>Router: TaskSettingsDetailData（configFileName: "labels.yaml"）
    Router-->>Client: 200 envelope
  end
  Note over Client,DB: 之後手動改設定再儲存時 configFileName 送 null，沿用已存的檔名；從沒上傳過的任務讀到 null（S104）
```

### Scenario: 設定檔少了某個輸出類型就不通過

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Rules as validate_task_config
  participant DB as 資料庫
  Note over Client: 任務選了兩個輸出類型；前端的同一套檢查應先擋下，這張圖是直接呼叫或前端漏擋時
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config（config.outputs 只有其中一個）
  Auth->>Router: AccessGrant
  Router->>Service: update_label_config(grant, update)
  Service->>Rules: validate_task_config(config, TaskSelection(已存的輸入類型, 已存的兩個輸出類型), catalog)
  Rules-->>Service: 根層問題：輸出類型集合與已存的選擇不同
  Service->>DB: ROLLBACK
  Service-->>Client: 400 TASK_SETTINGS_INVALID（errors：路徑 config.outputs 與代碼）
```

### Scenario: 改輸出類型後結果與匯出讀目前的選擇

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TaskDraftCondition
  participant Router as settings router
  participant Service as TaskSettingsUpdateService
  participant Rules as task_settings_rules
  participant Repo as TaskSettingsRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-basic-info（outputTypes 改成另一組，acknowledgeResets 依試算）
  Auth->>Router: AccessGrant
  Router->>Service: update_basic_info(grant, update, locale)
  Service->>Rules: compose_config：保留仍選著的片段、移除取消的、新加的用預設片段、調整實體來源鍵
  Service->>Service: build_config_payload：只寫 categories、input_type、outputs[]、output_configs{}，沒有單一的任務類型鍵
  Service->>Repo: update_current、add_config_version
  Service->>DB: COMMIT
  Service-->>Router: TaskSettingsDetailData（三組選擇是儲存後的值）
  Router-->>Client: 200 envelope
  Note over Client,DB: 「標記結果」的呈現分流與匯出讀同一個 config_payload 的三組選擇，由 #770 實作與驗收
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                  | 異動     | 摘要                                                                                                                                                                                                                                                                                       |
| :------------------ | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §task 開頭段        | 修改     | 端點清單加上設定分頁的五個端點；`OPENAPI_TAGS` 的說明涵蓋任務設定；「沒有 `ignore_imports`」改成一條（`service/settings.py` → `account` service 的 `actor_names`）                                                                                                                         |
| §task 分層表        | 修改     | Router 改成 `router/` 套件（`__init__.py`、`common.py`、`listing.py`、`creation.py`、`detail.py`、`settings.py`）；Service、Repository、Schemas 各加設定分頁的檔案；設定列加 `task_settings_rules.py`，`task_create_rules.py` 拆出三個公開檢查；錯誤列加三種拒絕並沿用 `TaskNotDraftError` |
| §03-03 調整任務設定 | 新增     | 五個端點與授權、只有草稿可寫的條件、revision 前置條件、全有或全無、基本資料與標記設定的內容、要被重設的值、錯誤不回送值、不推導單一任務類型、不寫稽核、答案隔離、依賴；分層表、Class 圖與兩張主要 Sequence 圖（儲存標記設定、儲存基本資料並確認重設）                                      |
| §已知限制           | 修改     | 第 4 步業務條件那一列改成：已有 `task` 的 `TaskDraftCondition`，其餘種類仍只有 Protocol；任務範圍的正式端點加上設定分頁五個                                                                                                                                                                |
| §決策紀錄           | 新增一列 | 2026-12-17 規劃列，待實作後依程式校正                                                                                                                                                                                                                                                      |

§後端基礎建設 不變：本次不動 `app/core/`。`endpoint-authorization.mdx` 與 `error-codes.mdx` 由 api-contract 改。

## 資料模型異動

本次無資料模型異動。寫入的都是既有欄位：`task.name`、`task.current_config_version_id`、`task.sampling_value`、`task.updated_at`，以及新增 `task_config_version` 的列；`config_payload` 的 `config_file_name` 鍵已在字典的結構表裡（「沒上傳時為空；新增任務不寫這個鍵」），本次是第一個寫它的功能，不改字典。字典 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 ER `docs/diagrams/architecture/database-schema.er.json` 都不動，沒有 migration。

兩種資料庫在執行期的差異（沒有 schema 差異）：

| 項目                     | PostgreSQL                                                   | SQLite（Lite）                                                                          |
| :----------------------- | :----------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `config_payload`         | `jsonb`                                                      | JSON 文字；本次不在 SQL 裡比對 JSON，只整份讀寫                                         |
| `updated_at = :expected` | `timestamptz` 以微秒比對                                     | `UtcDateTime` 寫成固定格式的 UTC 文字，`:expected` 經同一個型別轉換，文字相等即時間相等 |
| 兩個寫入同時進來         | 第二個 `UPDATE` 等列鎖，第一個 commit 後重評 `WHERE` 得 0 列 | 只有一個寫入者；第二個等寫入鎖，逾時時是資料庫錯誤（`500`），與封存草稿任務相同         |
| 延後複合 FK              | `DEFERRABLE INITIALLY DEFERRED`，commit 時檢查               | 靠每條連線的 `PRAGMA foreign_keys`，commit 時檢查                                       |

## 共用元件

本次無共用元件異動（不新增、不修改 `backend/app/core/`）。`TaskDraftCondition` 實作的是 `core.authz.AccessCondition` 這個既有介面，放在 `task` 模組；`require_permission(conditions=)` 與 `Authorizer.check_conditions` 都照現有行為使用。#766 的「抽樣設定」「審核設定」與資料隔離寫入直接沿用 `TASK_DRAFT_ONLY`；#766 的標記說明（草稿與等待 IAA 確認都可寫指引內容）與 #768 的推進需要別的狀態集合，由各自的 change 在 `service/conditions.py` 加自己的條件。

## system-analysis 待決的處理

待決 1–25 都已由 clarification 定案（維護者 2026-12-16 授權、2026-12-17 決議）；下表是定案後本設計採取的寫法，最後一欄保留「若維護者覆核時改判」要回頭改的地方。

| 待決                              | 本設計採取的寫法                                                                                                                                                                                                              | 定案不同時後端要改什麼                                                                                              |
| :-------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| 1 換資料集（已決 Q1）             | 決議 (b)：本次不收、不存資料集檔案；資料列來源與宣告總筆數沿用已存的值；欄位用途只能在已存欄位之間改（SD-4）                                                                                                                  | 採 (a) 要加「重新宣告總筆數與欄位」的請求欄位與 `plan_resets` 的資料集觸發；採 (c) 本單被 #737 擋住                 |
| 2 合計筆數（已決 Q2）             | 回應不帶 `dataset_record_count`                                                                                                                                                                                               | 改成顯示宣告的總筆數時，只在 `TaskSettingsDetailData` 加一個欄位                                                    |
| 3 改類型後標記設定（已決 Q3）     | `compose_config` 以預設片段補齊新加的輸出類型，所以基本資料的儲存永遠得到一份完整的設定                                                                                                                                       | 若定案改成「標記設定可暫時不完整、發布前才擋」，`compose_config` 不變，但 `validate_task_config` 改在 #768 發布前跑 |
| 4 重設哪些值（已決 Q4）           | 三組選擇任一改變就重算抽樣筆數；目標門檻等 #766；最少標記者數、資料隔離不動；只改輸入類型也算                                                                                                                                 | 只改 `plan_resets` 一個函式                                                                                         |
| 5 資料列來源、清單標題（已決 Q5） | 兩者本次都沿用已存的值、不在請求裡（對齊 ui-design U3）；改欄位用途時不得讓清單標題那一欄變成輸出或不使用                                                                                                                     | 若定案可改清單標題，在 `TaskBasicInfoDraft` 加 `list_title`                                                         |
| 6 格被關掉的專案負責人（已決 Q6） | 後端回 `403`；前端比照審核員不顯示「編輯」                                                                                                                                                                                    | 後端不變                                                                                                            |
| 7 設定選項的來源（已決 Q7）       | 新端點 `getTaskSettingsOptions` 掛 `task.detail.view`，與建立選項同一個回應                                                                                                                                                   | —                                                                                                                   |
| 8 第 4 步條件（已決 Q8）          | 做在 `task` 模組（`TaskDraftCondition`），沿用 `core` 既有掛點，不另開共用單                                                                                                                                                  | 若定案另開共用單，本單改成依賴它，條件類別搬過去                                                                    |
| 9 內容過時（已決 Q9）             | revision 前置條件 → `409 TASK_SETTINGS_CONFLICT`；狀態途中改變 → `409 TASK_NOT_DRAFT`                                                                                                                                         | 若定案「後存的覆蓋」，拿掉 revision 比對與 `updated_at` 條件                                                        |
| 10 #766 的區塊（已決 Q10）        | 本次不提供那三個區塊的端點；S156、S157 只驗到本單兩個區塊被 `409` 擋下                                                                                                                                                        | —                                                                                                                   |
| 11 S155（已決 Q11）               | 只驗儲存那一半；結果與匯出 partial 移交 #770                                                                                                                                                                                  | —                                                                                                                   |
| 12 頁籤未儲存狀態（已決 Q12）     | 純前端，後端不涉及                                                                                                                                                                                                            | —                                                                                                                   |
| 13 最近更新時間（已決 Q13）       | 有實際寫入時更新 `task.updated_at`；完全沒變的儲存不更新（SD-8）；影響確認造成的重設與這次儲存同一個時間                                                                                                                      | 若定案「按儲存就算」，第 5 步也寫一次 `updated_at`                                                                  |
| 14 業務流程補回規格（已決 Q14）   | 不影響後端                                                                                                                                                                                                                    | —                                                                                                                   |
| 15–25 文案（已決 Q15）            | 後端只回錯誤碼與路徑，不回畫面文字；待決 18 的「途中狀態改變」對 `409 TASK_NOT_DRAFT`，「內容已過時」對 `409 TASK_SETTINGS_CONFLICT`；待決 19、20 的文字由前端依 `400` 的路徑與代碼選；待決 23 由前端依 `resets` 是否為空決定 | —                                                                                                                   |

## 技術待決問題

| #     | 問題                                                                                                                                                                                                                                                         | 建議                                                                                                                                                                                                                                                                                    | 狀態                         |
| :---- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- |
| SD-1  | revision 用 `task.updated_at` 還是新增專用欄位（例如 `settings_revision integer`）？`updated_at` 也會被封存、#766 的其他區塊與 #768 的推進更新，所以兩個頁籤分別改不同區塊時，後存的也會被判衝突；時鐘解析度很粗的平台上，兩次寫入落在同一個微秒時版本不會變 | 用 `updated_at`，不加 migration：誤判衝突只會讓使用者重新載入一次、不會遺失資料；同一微秒內兩次寫入不在實際使用範圍內。revision 對前端是不透明字串，之後改成專用欄位不是破壞性變更                                                                                                      | 已決（clarification Q9）     |
| SD-2  | 影響確認要列「目前／儲存後」的值，後端怎麼提供？(a) 另一個只試算的端點 `createTaskBasicInfoImpact`；(b) 儲存端點在需要確認時回 `409` 並在錯誤裡帶值                                                                                                          | (a)：錯誤外層的 `errors` 只有路徑與代碼，不適合帶值；試算與儲存呼叫同一個 `plan_resets`，儲存時重算一次並要求 `acknowledgeResets`，試算之後有人改了任務會被 revision 擋下                                                                                                               | 已決（clarification Q17）    |
| SD-3  | 基本資料改了輸出類型時，新的整份設定由誰組？(a) 後端依宣告組（`compose_config`）；(b) 前端送整份設定，後端只驗                                                                                                                                               | (a)：基本資料區塊不該能改到仍選著的輸出類型的片段（一次只改一個區塊），由後端組就不必再比對「保留的片段有沒有被偷改」；前端儲存後重讀即可，不需要同一份邏輯                                                                                                                             | 已決（clarification Q3）     |
| SD-4  | 欄位用途只能在已存的欄位之間改：`field_role_map` 只存用途不是「不使用」的欄位，所以原本「不使用」的欄位在設定分頁無法改成輸入；把輸入類型從單一項目改成項目對時，若已存欄位裡沒有第二個可用的欄位，就存不了                                                  | 依 Q1 (b) 接受，錯誤是 `400` 的 `input_count_mismatch`；完整的欄位表要讀資料集，屬 #737。若維護者覆核改判，選項是在 `config_payload` 另存完整欄位名單（只有新建的任務會有）或把改輸入類型也移交 #737                                                                                    | 已決（clarification Q1）     |
| SD-5  | 抽樣建議值以已存的「宣告總筆數」計算，但依待決 2 這個數字不顯示在畫面上；總筆數很小時四捨五入可能得到 0 或等於總筆數                                                                                                                                         | 用宣告總筆數（它也是建立時檢查抽樣上限的依據）；夾在 1 與總筆數減 1 之間，保證存得進去。03-02 第三步不夾、讓使用者自己改，這裡沒有讓使用者改的步驟，所以要夾                                                                                                                            | 已決（clarification Q2、Q4） |
| SD-6  | 讀取端點的路徑：`/task-settings` 會被 `singularize` 轉成 `getTaskSetting`，要改 `app/core/openapi.py` 的不規則單數表才得到 `getTaskSettings`                                                                                                                 | 用 `/task-settings-detail`（`getTaskSettingsDetail`），不動 `app/core/`：動到共用層會讓本單不能與其他產品單同一波平行（`AGENTS.md` Dispatch）                                                                                                                                           | 已決（clarification Q17）    |
| SD-7  | JSON 請求沒有全域的大小上限；標記設定一次最多 8 種輸出類型、每棵標籤樹 500 個節點，設定檔上傳上限是 1 MB                                                                                                                                                     | 比照 `createTask` 的做法在 router 先看 `Content-Length`、再以有上限的方式讀 body（把 `creation_form.py` 的 `_declared_size`、`_bounded_chunks` 改成公開函式共用），上限 2 MiB，超過回 `413`（新碼 `TASK_SETTINGS_REQUEST_TOO_LARGE`）；或接受與其他 JSON 端點一樣不設上限、交給反向代理 | 已決（clarification Q17）    |
| SD-8  | 完全沒有改變的儲存要不要寫入？只改名稱時要不要建新的設定版本？                                                                                                                                                                                               | 完全沒變不寫入、不更新 `updated_at`、照樣回 `200`；只改名稱只更新 `task`，不建設定版本（設定版本的摘要沒變）。（Q13）                                                                                                                                                                   | 已決（clarification Q13）    |
| SD-9  | `router.py` 加上五個端點會超過 B11 的 400 行                                                                                                                                                                                                                 | 改成套件（比照 `account`），既有端點只搬家、路徑與 operationId 不變；`openapi.json` 的差異應該只有新增的五個操作，實作時以匯出比對確認                                                                                                                                                  | 已決（clarification Q17）    |
| SD-10 | `configFileName` 的檢查規則（只取最後一段路徑、控制字元、255 字）規格沒寫；03-02 的上傳設定檔不保存檔名                                                                                                                                                      | 照本設計；字面與上限在 api-contract 定稿                                                                                                                                                                                                                                                | 已決（clarification Q17）    |
| SD-11 | 一次寫入的查詢數：授權四段約 5 個查詢、讀設定 1 個、條件式更新 1 個、讀最大版本號與新增 2 個、commit 後重讀設定與建立者 2 個                                                                                                                                 | 接受：都是主鍵或索引查詢，設定分頁的寫入頻率很低                                                                                                                                                                                                                                        | 已決（clarification Q17）    |
