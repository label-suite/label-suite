# System Design

本 change 在 `admin` 模組補上 06-02 角色設定的後端：讀整份矩陣、帶版本儲存、操作紀錄三個端點，一類新的稽核事件，以及 `account` 給其他模組讀操作者名稱的公開函式。授權四步、矩陣資料、初始矩陣、稽核寫入與個資清除都已存在，本次只沿用。目錄照定案放在 `app/modules/admin/`，成功回應包一層 envelope，路徑前綴 `/api/v1`。

## 分層與類別

### 元件清單

標記：**新增**是本次新寫；**修改**是既有檔案要動；**沿用**是不改、直接呼叫。

| 層           | 元件                                                                                                                                                                                                                                                                          | 位置                                                                        | 狀態                           | 職責                                                                                                                                                                                                                                                                                                                                      |
| :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- | :----------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router       | `router`（三個 handler：`get_role_matrix`、`update_role_matrix`、`list_role_matrix_changes`）                                                                                                                                                                                 | `app/modules/admin/router.py`                                               | 修改（原本是空的 `APIRouter`） | `GET /api/v1/role-matrix`、`PUT /api/v1/role-matrix`、`GET /api/v1/role-matrix-changes`；三個 handler 都同時掛 `REQUIRE_VIEW` 與 `REQUIRE_MANAGE`（一個取 `grant`、另一個放 `dependencies=[...]`）、呼叫本模組 service、以 `ok()` 包 envelope；不碰 repository                                                                            |
| Router 依賴  | `REQUIRE_VIEW = require_permission(PermissionKey.ADMIN_ROLE_SETTINGS_VIEW)`、`REQUIRE_MANAGE = require_permission(PermissionKey.ADMIN_ROLE_SETTINGS_MANAGE)`                                                                                                                  | `app/core/authz.py`                                                         | 沿用                           | 授權第 1–3 步；寫法同 `account/router/users.py` 的 `REQUIRE_VIEW`、`REQUIRE_MANAGE`。三個端點都兩個一起宣告，任一格不通過就 `403`（見「權限檢查點」）                                                                                                                                                                                     |
| 組裝         | `create_app`、`OPENAPI_TAGS`                                                                                                                                                                                                                                                  | `app/main.py`                                                               | 修改                           | 把 `admin` router 以 `include_router(tags=["admin"])` 掛進 `/api/v1`；`OPENAPI_TAGS` 依章節順序在 `account` 與 `health` 之間加 `admin`；拿掉「admin router 不掛」的註解                                                                                                                                                                   |
| Service      | `RoleSettingsService`（`get_matrix`、`save_matrix`）與 `get_role_settings_service`                                                                                                                                                                                            | `app/modules/admin/service/role_settings.py`                                | 新增                           | 讀整份矩陣、判斷已儲存的矩陣可不可信、帶版本儲存；擁有儲存的交易（B4）。授權之後讀不到版本列時記 WARNING 並丟沿用的 `PermissionDeniedError`（`app/core/authz.py`，Q9）                                                                                                                                                                    |
| Service      | `RoleMatrixLogService`（`list_changes`）與 `get_role_matrix_log_service`                                                                                                                                                                                                      | `app/modules/admin/service/operation_log.py`                                | 新增                           | 讀操作紀錄一頁，組版本前後值、格子差異與操作者名稱；只讀                                                                                                                                                                                                                                                                                  |
| Service      | `matrix_rules`（`display_order`、`check_submission`、`check_stored`、`diff_cells`；值物件 `StoredCell`、`InvalidCell`、`SubmissionCheck`、`StoredCheck`、`CellChange`）                                                                                                       | `app/modules/admin/service/matrix_rules.py`                                 | 新增                           | 純函式：五個拒絕條件、已儲存內容的可信度、顯示順序、差異；只讀 `core.permissions` 的登錄表                                                                                                                                                                                                                                                |
| Service      | `AdminPermissionMatrixProvider`                                                                                                                                                                                                                                               | `app/modules/admin/service/matrix_provider.py`                              | 搬移並修改                     | `service.py` 改成套件後搬進來；`service/__init__.py` 照舊匯出，`app.main` 的 import 不變。唯一的行為改動：版本列不在（Q9），或固定格的值不是登錄的固定值（Q10）時記一行 WARNING，回傳值不變，授權照舊拒絕                                                                                                                                 |
| Service      | `RoleMatrixInvalidError`（`400`）、`RoleMatrixConflictError`（`409`）、`RoleMatrixStoredInvalidError`（`409`）                                                                                                                                                                | `app/modules/admin/service/errors.py`                                       | 新增                           | 繼承 `AppError`；碼與訊息鍵見下方「錯誤」                                                                                                                                                                                                                                                                                                 |
| Repository   | `AdminRolePermissionRepository` 加 `all_cells`、`lock_version`、`set_allowed`、`bump_version`                                                                                                                                                                                 | `app/modules/admin/repository.py`                                           | 修改                           | 既有的 `get_version`、`cells_for` 不變；新方法都不 commit                                                                                                                                                                                                                                                                                 |
| Repository   | `RoleMatrixChangeRepository`（`page`、`count`）                                                                                                                                                                                                                               | `app/modules/admin/repository.py`                                           | 新增                           | 直接查 `AuditEvent`（`core` 可被任何模組 import，不需放行），寫法同 `account/repository/account_changes.py`，但不 join `users`                                                                                                                                                                                                            |
| Model        | `AdminRolePermission`、`AdminRolePermissionVersion`                                                                                                                                                                                                                           | `app/modules/admin/models.py`                                               | 沿用                           | 欄位不變                                                                                                                                                                                                                                                                                                                                  |
| Schema       | 請求 `RoleMatrixUpdateRequest`、`RoleMatrixCellInput`；回應 `RoleMatrixData`、`RoleMatrixRoleData`、`PermissionKeyData`、`RoleMatrixCellData`、`RoleMatrixUpdateData`、`RoleMatrixChangeData`、`RoleMatrixActorData`、`RoleMatrixCellChangeData`；查詢沿用 `PaginationParams` | `app/modules/admin/schemas.py`                                              | 修改（原本是空檔）             | 繼承 `RequestModel`／`ResponseModel`；回應明確 allowlist，不回 ORM                                                                                                                                                                                                                                                                        |
| 共用（core） | `AppError` 加 keyword `errors`；`handle_app_error` 把它放進外層                                                                                                                                                                                                               | `app/core/errors.py`                                                        | 修改                           | 讓 `400` 的應用規則錯誤逐格帶出 `ErrorDetail`（Q13）；見「給使用者的介面說明」                                                                                                                                                                                                                                                            |
| 共用（core） | `AUDIT_ACTIONS` 加 `role_permission.updated`                                                                                                                                                                                                                                  | `app/core/audit_registry.py`                                                | 修改（只加一筆登錄）           | 新動作的欄位與個資標記；`audit.py` 不改（Hard Rule 5 的同一套做法）                                                                                                                                                                                                                                                                       |
| 共用（core） | `AuditRecorder`、`AuditEntry`、`AuditActor`、`summary_view`、`AuditEvent`                                                                                                                                                                                                     | `app/core/audit.py`                                                         | 沿用                           | 寫入與讀摘要                                                                                                                                                                                                                                                                                                                              |
| 共用（core） | `PERMISSION_REGISTRY`、`PermissionKey`、`PermissionSection`、`SYSTEM_ROLES`、`TASK_ROLES`                                                                                                                                                                                     | `app/core/permissions.py`                                                   | 沿用                           | 白名單、層級、段落、啟用狀態、固定格的唯一來源                                                                                                                                                                                                                                                                                            |
| 共用（core） | `get_db`、`is_write_conflict`、`utc_now`、`ok`、`PaginatedResponse`、`PaginationParams`、`ErrorDetail`                                                                                                                                                                        | `app/core/`                                                                 | 沿用                           | session、寫入衝突辨識、時鐘、外層、分頁                                                                                                                                                                                                                                                                                                   |
| 跨模組       | `actor_names(db, user_ids) -> Mapping[UUID, ActorName]`、`ActorName`                                                                                                                                                                                                          | `app/modules/account/service/actor_names.py`，由 `service/__init__.py` 匯出 | 新增（`account`）              | 一次讀多個操作者目前的姓名；已刪除的回刪除短碼                                                                                                                                                                                                                                                                                            |
| 跨模組       | `UserRepository.names_of(user_ids)`                                                                                                                                                                                                                                           | `app/modules/account/repository/users.py`                                   | 修改（`account`）              | `SELECT id, name, anonymized_at, anonymized_code FROM users WHERE id IN (...)`                                                                                                                                                                                                                                                            |
| i18n         | `admin.role_matrix_invalid`、`admin.role_matrix_conflict`、`admin.role_matrix_stored_invalid`                                                                                                                                                                                 | `app/i18n/{en,zh-TW}/messages.json`                                         | 修改                           | 三個新錯誤的外層 `message`；`admin.role_matrix_invalid` 照 A8 本地化（zh-TW `部分權限設定不合法。`、en `Some permission settings are invalid.`，C3），畫面不直接顯示，通知由前端依 `errors` 組；`admin.role_matrix_conflict`、`admin.role_matrix_stored_invalid` 的句子只在後端這裡，前端原樣顯示 `message`，不在前端語系檔再寫一份（A8） |
| 契約         | independence 契約的 `ignore_imports` 一條                                                                                                                                                                                                                                     | `backend/pyproject.toml`                                                    | 修改                           | 見下方「跨模組取用」                                                                                                                                                                                                                                                                                                                      |

新增共用元件前搜過的地方（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- 逐格錯誤：`app/core/errors.py`、`app/core/envelope.py`、`app/core/schemas.py`。`error_response` 已收 `errors`、`ErrorDetail` 已存在，只缺 `AppError` 把它帶出去，所以擴充 `AppError`，不另開錯誤型別或外層
- 樂觀鎖：`account/repository/users.py` 的 `lock`／`_lock_where`（把欄位設回自己的條件式 `UPDATE` 鎖列）與 `account/service/user_admin.py` 的 `_run`（寫入衝突轉 `409`）。照同一個做法寫在 `admin` 自己的 repository 與 service，不抽成共用
- 操作者名稱：`account/repository/account_changes.py` 與 `account/service/user_directory.py` 的 `_actor`。那是 `account` 模組內的 join，`admin` 不能 import 它（D12），所以在 `account` 開一個公開函式，規則（已刪除只給短碼）與 `_actor` 相同
- 稽核讀取：`backend-modules.mdx` §稽核紀錄 的「讀取」列：`core` 不提供查詢函式，讀的模組自己查 `AuditEvent` 再經 `summary_view`；照做
- 權限白名單、固定格、段落：全部已在 `app/core/permissions.py`，`matrix_rules` 只讀它，不另寫一份

### 跨模組取用

依 [ADR-003 的 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)、[D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)、[ADR-004 的 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)，歸屬依 `backend-modules.mdx` §預定模組與資料表歸屬（`users` 歸 `account`，`admin_role_permission*` 歸 `admin`，`audit_events` 在 `app/core/`）：

| 用到的資料或能力                      | 屬於        | 取用方式                                                                                                                                                                        | 要加的 `ignore_imports`                                                                                                                                    |
| :------------------------------------ | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 操作者目前的姓名與刪除短碼（`users`） | `account`   | `operation_log.py` 以 `import app.modules.account.service as account_service` 呼叫 `account_service.actor_names(db, ids)`；不 import `account` 的 repository、models 或 schemas | `app.modules.admin.service.operation_log -> app.modules.account.service`，上方註解寫理由與來源（`#729`、ADR-003 D12）；粒度寫實際做 import 的子模組（Q12） |
| 寫稽核事件                            | `app/core/` | `AuditRecorder().record(db, AuditEntry(...))`，在儲存的交易裡、commit 之前                                                                                                      | 不需要                                                                                                                                                     |
| 讀稽核事件                            | `app/core/` | `RoleMatrixChangeRepository` 直接查 `AuditEvent`，`summary_view` 讀摘要                                                                                                         | 不需要                                                                                                                                                     |
| 授權第 1–3 步                         | `app/core/` | 端點宣告 `require_permission(...)`；矩陣由本模組的 `AdminPermissionMatrixProvider` 經 Protocol 提供，`app.main` 組裝（已存在）                                                  | 不需要                                                                                                                                                     |

`actor_names` 是 `account` → 呼叫端唯讀的函式，不 commit、不開交易，用呼叫端傳入的 session。回傳型別 `ActorName` 放在 `account` 的 service 層公開介面，由 `service/__init__.py` 匯出，`admin` 只依賴它，不碰 `account` 的 model 或 repository（Q11）。

### Class Diagram

`<<new>>`、`<<modified>>`、`<<reuse>>` 標出本次新增、修改與沿用。Model 只畫屬性；表間關聯以 ER 為準。

```mermaid
classDiagram
  direction LR
  class AdminRouter {
    <<router new>>
    +get_role_matrix(grant AccessGrant, service RoleSettingsService) ApiResponse~RoleMatrixData~
    +update_role_matrix(body RoleMatrixUpdateRequest, grant AccessGrant, service RoleSettingsService) ApiResponse~RoleMatrixUpdateData~
    +list_role_matrix_changes(query PaginationParams, grant AccessGrant, service RoleMatrixLogService) ApiResponse~PaginatedResponse~
  }
  class require_permission {
    <<core.authz reuse>>
    +require_permission(key PermissionKey) Callable~AccessGrant~
  }
  class get_current_principal {
    <<core.auth reuse>>
    +get_current_principal(request Request, db AsyncSession) Principal
  }
  class RoleSettingsService {
    <<service new>>
    -_db AsyncSession
    -_matrix AdminRolePermissionRepository
    -_recorder AuditRecorder
    -_clock Clock
    +__init__(db AsyncSession, *, matrix AdminRolePermissionRepository | None, recorder AuditRecorder | None, clock Clock = utc_now)
    +get_matrix() RoleMatrixData
    +save_matrix(principal Principal, request RoleMatrixUpdateRequest) RoleMatrixUpdateData
  }
  class RoleMatrixLogService {
    <<service new>>
    -_db AsyncSession
    -_changes RoleMatrixChangeRepository
    +__init__(db AsyncSession, *, changes RoleMatrixChangeRepository | None)
    +list_changes(limit int, offset int) PaginatedResponse~RoleMatrixChangeData~
  }
  class matrix_rules {
    <<service 純函式 new>>
    +display_order(role_key str, permission_key str) tuple~int, int, int~
    +check_submission(cells Sequence~RoleMatrixCellInput~) SubmissionCheck
    +check_stored(rows Sequence~StoredCell~) StoredCheck
    +diff_cells(stored Mapping~CellRef, bool~, submitted Mapping~CellRef, bool~) tuple~CellChange~
  }
  class SubmissionCheck {
    <<frozen dataclass new>>
    +cells Mapping~CellRef, bool~
    +invalid tuple~InvalidCell~
  }
  class InvalidCell {
    <<frozen dataclass new>>
    +role_key str
    +permission_key str
    +reason InvalidReason
  }
  class StoredCheck {
    <<frozen dataclass new>>
    +cells Mapping~CellRef, bool~
    +unknown_keys int
    +fixed_violations int
    +missing int
    +misplaced int
    +trusted() bool
  }
  class CellChange {
    <<frozen dataclass new>>
    +role_key str
    +permission_key str
    +before bool
    +after bool
  }
  class PermissionDeniedError {
    <<core.authz reuse>>
    +code PERMISSION_DENIED
  }
  class RoleMatrixInvalidError {
    <<AppError 400 new>>
    +code ADMIN_ROLE_MATRIX_INVALID
  }
  class RoleMatrixConflictError {
    <<AppError 409 new>>
    +code ADMIN_ROLE_MATRIX_CONFLICT
  }
  class RoleMatrixStoredInvalidError {
    <<AppError 409 new>>
    +code ADMIN_ROLE_MATRIX_STORED_INVALID
  }
  class AppError {
    <<core.errors modified>>
    +status_code int
    +code str
    +message_key str
    +params dict~str, str~
    +errors tuple~ErrorDetail~ | None
    +__init__(params Mapping | None, *, already_logged bool, errors Sequence~ErrorDetail~ | None)
  }
  class AdminRolePermissionRepository {
    <<repository modified>>
    +get_version() int | None
    +cells_for(layer PermissionLayer, key str, role_keys frozenset~str~) dict~str, bool~
    +all_cells() list~StoredCell~
    +lock_version(expected int) bool
    +set_allowed(role_type str, role_key str, permission_key str, allowed bool, now datetime) bool
    +bump_version(expected int, now datetime) bool
  }
  class RoleMatrixChangeRepository {
    <<repository new>>
    +page(limit int, offset int) list~AuditEvent~
    +count() int
  }
  class AdminRolePermission {
    <<model reuse>>
    +role_type str
    +role_key str
    +permission_key str
    +allowed bool
    +updated_at datetime
  }
  class AdminRolePermissionVersion {
    <<model reuse>>
    +id int
    +version int
    +updated_at datetime
  }
  class AuditEvent {
    <<core.audit model reuse>>
    +id int
    +actor_user_id UUID | None
    +actor_role str
    +action str
    +target_type str
    +target_id str
    +payload_summary dict
    +occurred_at datetime
  }
  class AuditRecorder {
    <<core.audit reuse>>
    +record(session AsyncSession, entry AuditEntry) AuditEvent | None
  }
  class summary_view {
    <<core.audit reuse>>
    +summary_view(event AuditEvent) AuditSummaryView
  }
  class AUDIT_ACTIONS {
    <<core.audit_registry modified>>
    +role_permission.updated AuditActionSpec
  }
  class actor_names {
    <<account.service new>>
    +actor_names(db AsyncSession, user_ids Collection~UUID~) Mapping~UUID, ActorName~
  }
  class ActorName {
    <<frozen dataclass account.service new>>
    +name str | None
    +deleted_code str | None
  }
  class UserRepository {
    <<account.repository modified>>
    +names_of(user_ids Collection~UUID~) list~UserNameRow~
  }
  class RoleMatrixUpdateRequest {
    <<schema new>>
    +version int
    +cells list~RoleMatrixCellInput~
  }
  class RoleMatrixCellInput {
    <<schema new>>
    +role_key RoleKey
    +permission_key str
    +allowed bool
  }
  class RoleMatrixData {
    <<schema new>>
    +version int
    +roles list~RoleMatrixRoleData~
    +keys list~PermissionKeyData~
    +cells list~RoleMatrixCellData~
  }
  class RoleMatrixUpdateData {
    <<schema new>>
    +changed bool
    +matrix RoleMatrixData
  }
  class RoleMatrixChangeData {
    <<schema new>>
    +id str
    +occurred_at datetime
    +actor RoleMatrixActorData | None
    +version_before int
    +version_after int
    +cells list~RoleMatrixCellChangeData~
  }
  AdminRouter ..> require_permission : Depends
  require_permission ..> get_current_principal : Depends
  AdminRouter --> RoleSettingsService : Depends
  AdminRouter --> RoleMatrixLogService : Depends
  AdminRouter ..> RoleMatrixUpdateRequest
  RoleSettingsService ..> matrix_rules
  RoleSettingsService --> AdminRolePermissionRepository
  RoleSettingsService --> AuditRecorder
  RoleSettingsService ..> RoleMatrixInvalidError : raises
  RoleSettingsService ..> RoleMatrixConflictError : raises
  RoleSettingsService ..> RoleMatrixStoredInvalidError : raises
  RoleSettingsService ..> PermissionDeniedError : raises（授權後版本列不在）
  RoleSettingsService ..> RoleMatrixData
  RoleSettingsService ..> RoleMatrixUpdateData
  matrix_rules ..> SubmissionCheck
  matrix_rules ..> StoredCheck
  matrix_rules ..> CellChange
  SubmissionCheck --> InvalidCell
  RoleMatrixInvalidError --|> AppError
  RoleMatrixConflictError --|> AppError
  RoleMatrixStoredInvalidError --|> AppError
  RoleMatrixLogService --> RoleMatrixChangeRepository
  RoleMatrixLogService ..> summary_view
  RoleMatrixLogService ..> actor_names : 跨模組（service → service）
  RoleMatrixLogService ..> RoleMatrixChangeData
  actor_names --> UserRepository
  actor_names ..> ActorName
  AuditRecorder ..> AUDIT_ACTIONS
  AdminRolePermissionRepository ..> AdminRolePermission
  AdminRolePermissionRepository ..> AdminRolePermissionVersion
  RoleMatrixChangeRepository ..> AuditEvent
```

### 請求、回應與查詢的形狀

這裡定欄位與驗證規則，給 api-contract 承接；JSON 一律 camelCase。

| Schema                    | 欄位                            | 規則                                                                                                                                                                                        |
| :------------------------ | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RoleMatrixUpdateRequest` | `version`                       | 整數（不收字串或布林），1 到 2147483647                                                                                                                                                     |
|                           | `cells`                         | 陣列，1 到 200 個 `RoleMatrixCellInput`；上限只擋濫用（62 格加上重複與白名單外的鍵仍裝得下）                                                                                                |
|                           | 其他欄位                        | 拒絕（`RequestModel` 的 `extra="forbid"`），回 `422 VALIDATION_FAILED`                                                                                                                      |
| `RoleMatrixCellInput`     | `roleKey`                       | 只收 `user`、`super_admin`、`project_leader`、`reviewer`、`annotator`；角色層級由角色推得，兩層的角色名稱不重疊，所以 body 不帶 `roleType`                                                  |
|                           | `permissionKey`                 | 字串，1 到 64 字元，只收 `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$`；**不是**列舉：白名單外的鍵要進到 service 由五個拒絕條件點名，不是在 schema 層變成看不出是哪一格的 `422 VALIDATION_FAILED` |
|                           | `allowed`                       | 只收布林                                                                                                                                                                                    |
| `RoleMatrixData`          | `version`                       | 整數；版本小於 2³¹，不需以字串回傳                                                                                                                                                          |
|                           | `roles`                         | 五個角色，依矩陣欄的順序：`SYSTEM_ROLES` 再 `TASK_ROLES`；每個 `{key, layer}`                                                                                                               |
|                           | `keys`                          | 24 個鍵，依顯示順序（段落依 `PermissionSection` 的順序，同段依登錄順序）；每個 `{key, layer, section, enabled}`                                                                             |
|                           | `cells`                         | 62 個適用格，依顯示順序；每格 `{roleKey, permissionKey, allowed, fixed}`。錯層的格**不在**這裡，前端由 `key.layer` 與 `role.layer` 不同推出徽章；`fixed` 由登錄表的 `fixed` 推出            |
| `RoleMatrixUpdateData`    | `changed`、`matrix`             | `changed` 為假時 `matrix.version` 等於送上的版本                                                                                                                                            |
| `RoleMatrixChangeData`    | `id`                            | 稽核列的 `id`，以字串回傳（`bigint`）                                                                                                                                                       |
|                           | `occurredAt`                    | UTC ISO 8601                                                                                                                                                                                |
|                           | `actor`                         | `{name, deletedCode}`；帳號已刪除時 `name` 為 `null`、`deletedCode` 為短碼；系統事件（不會發生，這一類只由人觸發）或查不到帳號時整個 `actor` 為 `null`                                      |
|                           | `versionBefore`、`versionAfter` | 整數                                                                                                                                                                                        |
|                           | `cells`                         | 有差異的格，依顯示順序；每格 `{roleKey, permissionKey, before, after}`，`before`、`after` 是布林，畫面自己轉成 `OFF`／`ON`                                                                  |
| 查詢                      | `limit`、`offset`               | 沿用 `PaginationParams`：`limit` 預設 20、1 到 100，`offset` 至少 0；排序 `occurred_at DESC, id DESC`（穩定）；超過總數回空的 `items`                                                       |

稽核事件 `role_permission.updated` 的登錄與摘要：

| 項目                       | 值                                                                                                                                                      |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `kind`                     | `change`                                                                                                                                                |
| `target_type`、`target_id` | `role_permission_matrix`、`1`（版本列的 `id`）                                                                                                          |
| `task_scope`               | `forbidden`                                                                                                                                             |
| 欄位                       | `version`（`pii=False`，放 `before`／`after`）；`cells`（`pii=False`、`max_length=64`，只放 `details`）                                                 |
| `payload_summary` 範例     | `{"changes": {"version": {"from": 3, "to": 4}}, "details": {"cells": [{"role": "reviewer", "key": "dataset.export", "before": false, "after": true}]}}` |
| 大小                       | 能改的格最多 50 格（62 格扣 12 個固定格），每格約 90 位元組，全改也約 4.6 KB，低於 16384 位元組的上限                                                   |

`cells` 的差異由 service 依**鎖住之後重讀的已儲存列**與送上的值比出，不收前端送的差異（06-02 §稽核事件與保存期限 第 3 條）。

### 錯誤

| HTTP  | `code`                             | 觸發                                                                                                                                                                                                                                                                                                                                                                                                              | 由誰丟                                                          |
| :---- | :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- |
| `400` | `ADMIN_ROLE_MATRIX_INVALID`        | 五個拒絕條件任一成立（依 A7 屬應用規則錯誤，Q13）；外層 `message` 照 A8 依 `Accept-Language` 本地化（C3）；`errors` 每格一筆：`location` 為 `body`、`field` 為 `cells.<roleKey>.<permissionKey>`（前兩個 `.` 之後整段是權限鍵）、`code` 為 `unknown_key`／`cross_layer`／`duplicate`／`missing`／`fixed_cell`、`message` 為固定的英文句子；依顯示順序排列，白名單外的鍵排最後                                     | `RoleSettingsService.save_matrix`                               |
| `401` | `AUTH_REQUIRED`                    | 沒有可通行的登入狀態                                                                                                                                                                                                                                                                                                                                                                                              | `get_current_principal`（沿用）                                 |
| `403` | `CSRF_FAILED`                      | `PUT` 沒帶或帶錯 CSRF                                                                                                                                                                                                                                                                                                                                                                                             | `CsrfMiddleware`（沿用）                                        |
| `403` | `PERMISSION_DENIED`                | 不是系統管理員、`admin.role_settings.view` 或 `.manage` 任一格不通過（三個端點都兩格一起檢查）、版本列不在（授權第 3 步；版本列不在與固定格被改壞時 `AdminPermissionMatrixProvider` 記 WARNING，Q9、Q10）；授權通過之後版本列才消失（`get_matrix` 讀到 `None`，或 `save_matrix` 的 `lock_version` 得 0 列後重讀 `get_version()` 為 `None`），service 記 WARNING `roleMatrix=version_missing` 後丟同一個錯誤（Q9） | `Authorizer`（沿用）；授權後才消失的由 `RoleSettingsService` 丟 |
| `422` | `VALIDATION_FAILED`                | body 或 query 的形狀不對                                                                                                                                                                                                                                                                                                                                                                                          | `RequestValidationError`（沿用）                                |
| `409` | `ADMIN_ROLE_MATRIX_CONFLICT`       | 鎖版本列得 0 列且重讀 `get_version()` 不是 `None`（版本不符）；資料庫回報寫入衝突                                                                                                                                                                                                                                                                                                                                 | `RoleSettingsService.save_matrix`                               |
| `409` | `ADMIN_ROLE_MATRIX_STORED_INVALID` | 已儲存的矩陣不可信，任一種不合法都整份拒絕（讀取與儲存都會判斷；T5、T6）                                                                                                                                                                                                                                                                                                                                          | `RoleSettingsService.get_matrix`、`save_matrix`                 |
| `500` | `INTERNAL_ERROR`                   | 其他例外，含資料庫連不上（P3）、`AuditEntryError`、`AuditSummaryError`、固定格 CHECK 擋下的 `IntegrityError`（應用層已先擋，出現就是程式錯誤）                                                                                                                                                                                                                                                                    | `UnhandledExceptionMiddleware`（沿用）                          |

錯誤訊息只回訊息鍵翻出的通用句子，不回內部識別碼或堆疊；`errors` 的 `field` 會回顯送上的權限鍵，但它已在 schema 層限定為小寫英數、底線與點，最多 64 字元。

## 關鍵情境

每張圖畫到 Router 回傳回應為止。參與者：`Client`、`Auth`（`get_current_principal`，授權第 1、2 步）、`Authz`（`require_permission` 建的 `Authorizer`，第 3 步；本次的操作沒有第 4 步的附加條件）、`Router`、`Service`、`Repo`、`DB`。

### Scenario: 進入矩陣頁

同一張圖也涵蓋 06-02-S02 從側欄進入矩陣頁、S03 分辨兩層角色、S11 儲存後重整仍是最新設定、S23 系統管理員看到可編輯的矩陣、S30 適用格的總數、S31 權限鍵全部顯示、S40 待啟用的鍵仍有適用列（資料側），以及 S52 重新載入清掉衝突狀態（重新載入就是再讀一次）。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as Auth（core.auth）
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repo as AdminRolePermissionRepository
  participant DB
  Client->>Auth: GET /api/v1/role-matrix（cookie）
  Auth->>DB: 讀帳號、登入狀態、目前的系統角色
  Auth-->>Authz: Principal（role = super_admin）
  Authz->>DB: lookup(system, admin.role_settings.view, {super_admin})、lookup(system, admin.role_settings.manage, {super_admin})
  Authz-->>Router: AccessGrant（兩格都通過）
  Router->>Service: get_matrix()
  Service->>Repo: get_version()
  Repo->>DB: SELECT version FROM admin_role_permission_version
  alt 版本列在授權之後才消失（None）
    Service->>Service: log WARNING roleMatrix=version_missing
    Service-->>Router: PermissionDeniedError（Q9）
    Router-->>Client: 403 PERMISSION_DENIED（data = null）
  end
  Service->>Repo: all_cells()
  Repo->>DB: SELECT role_type, role_key, permission_key, allowed FROM admin_role_permission
  DB-->>Repo: 62 列
  Service->>Service: check_stored(rows) → 可信
  Service->>Service: 依 display_order 排 roles、keys、cells；fixed 取自登錄表
  Service-->>Router: RoleMatrixData（version、5 個角色、24 個鍵含 enabled、62 格）
  Router-->>Client: 200 envelope（data = RoleMatrixData）
```

### Scenario: 沒有權限讀不到矩陣資料

同一張圖涵蓋 06-02-S21 平台成員被導回儀表板、S22 未登入被導向登入（後端只回狀態碼，導頁由前端依 `401`、`403` 決定），三個端點都一樣。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as Auth（core.auth）
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  Client->>Auth: GET /api/v1/role-matrix、GET /api/v1/role-matrix-changes 或 PUT /api/v1/role-matrix
  alt 沒有 cookie、登入狀態失效或帳號停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else 已登入
    Auth-->>Authz: Principal（role 由資料庫當下讀出，不看 JWT 的 role claim）
    Authz->>Authz: view 與 manage 兩個鍵各判一次：鍵已啟用、層級是 system、版本列在、principal.role 的格存在且為開
    alt role = user（admin.role_settings.* 固定關），或系統管理員的兩格任一被改壞（Q10）
      Authz-->>Client: 403 PERMISSION_DENIED（不帶任何矩陣資料）
    end
  end
  Note over Router: 平台成員與未登入的請求都到不了 Router；body 驗證排在授權之後，所以也拿不到 422 的逐欄位錯誤
```

### Scenario: 讀回不合法的矩陣整份拒絕

同一張圖涵蓋 06-02-S07 讀回不合法時不還原預設值、S08 讀回不合法時進不了編輯模式（儲存也會被同一個判斷擋下，見「多格不合法時只點名第一格」之後的儲存圖）、S09 讀回不合法時不寫稽核事件、S10 固定格被改過也整份拒絕載入。「不可信」的範圍依 T5：任一種不合法都整份拒絕。S10 分兩種：(1) 一般固定格（例如 `admin.user_management.view`）被改壞，走本圖，回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，畫面顯示不合法橫幅；(2) 系統管理員 × `admin.role_settings.*` 那兩格被改壞，授權第 3 步就回 `403 PERMISSION_DENIED`（Q10），畫面顯示沒有權限、不顯示不合法橫幅，不進本圖。

```mermaid
sequenceDiagram
  participant Client
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repo as AdminRolePermissionRepository
  participant DB
  Client->>Authz: GET /api/v1/role-matrix
  Authz-->>Router: AccessGrant（admin.role_settings.view 與 .manage 兩格本身都沒壞）
  Router->>Service: get_matrix()
  Service->>Repo: get_version()、all_cells()
  Repo->>DB: SELECT
  DB-->>Repo: 含白名單外的鍵，或固定格的值不對
  Service->>Service: check_stored(rows) → unknown_keys、fixed_violations 等筆數
  alt 不可信
    Service->>Service: log WARNING roleMatrix=stored_invalid unknownKeys=… fixedCells=… missing=… misplaced=…（只記筆數，不記鍵名與值）
    Service-->>Router: RoleMatrixStoredInvalidError（already_logged）
    Router-->>Client: 409 ADMIN_ROLE_MATRIX_STORED_INVALID（data = null，一格都不回）
  end
  Note over Service,DB: 只讀：不改任何一列、不還原預設值、不寫稽核；重新整理再讀一次得到同一個結果
```

### Scenario: 儲存成功回到閱覽模式

同一張圖涵蓋 06-02-S57 稽核事件與矩陣一起完成、S58 稽核差異由伺服器計算、S12 儲存成功回到閱覽模式（含橫幅收起）與 S55 成功通知三秒後消失的後端側（回 `changed` 為真，畫面據此顯示通知）。

```mermaid
sequenceDiagram
  participant Client
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repo as AdminRolePermissionRepository
  participant Audit as AuditRecorder（core）
  participant DB
  Client->>Authz: PUT /api/v1/role-matrix {version: 3, cells: [...]}（cookie、X-CSRF-Token）
  Authz-->>Router: AccessGrant（admin.role_settings.view 與 .manage 都通過）
  Router->>Router: 驗 RoleMatrixUpdateRequest（形狀不對 → 422 VALIDATION_FAILED）
  Router->>Service: save_matrix(grant.principal, request)
  Service->>Service: now = clock()；check_submission(cells) → 通過
  Service->>Repo: lock_version(3)
  Repo->>DB: UPDATE admin_role_permission_version SET updated_at = updated_at WHERE id = 1 AND version = 3
  DB-->>Repo: 1 列（鎖住）
  Service->>Repo: all_cells()
  Repo->>DB: SELECT（鎖住之後重讀）
  Service->>Service: check_stored → 可信；diff_cells(stored, submitted) → 有差異的格
  loop 每一個有差異的格
    Service->>Repo: set_allowed(role_type, role_key, permission_key, allowed, now)
    Repo->>DB: UPDATE admin_role_permission SET allowed, updated_at WHERE 主鍵
  end
  Service->>Repo: bump_version(3, now)
  Repo->>DB: UPDATE … SET version = 4, updated_at = now WHERE id = 1 AND version = 3
  Service->>Audit: record(db, role_permission.updated，before version 3、after version 4、details.cells = 伺服器算的差異，actor = principal 的帳號與系統角色)
  Audit->>DB: session.add(AuditEvent)（不 flush、不 commit）
  Service->>DB: commit（矩陣、版本、稽核同一筆交易）
  alt commit 失敗
    DB-->>Service: 例外 → rollback，三者都沒寫（寫入衝突轉 409 ADMIN_ROLE_MATRIX_CONFLICT，其他照常往外拋）
  end
  Service-->>Router: RoleMatrixUpdateData(changed = true, matrix 的 version = 4)
  Router-->>Client: 200 envelope
```

### Scenario: 版本相同且無變更不遞增

同一張圖涵蓋 06-02-S47 每次儲存都帶版本、S60 失敗或無變更不寫事件。「改了又改回原值」不算變更（Q2）：伺服器以已儲存的列比對，沒有差異就回 `changed: false`。

```mermaid
sequenceDiagram
  participant Client
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repo as AdminRolePermissionRepository
  participant DB
  Client->>Authz: PUT /api/v1/role-matrix {version: 3, cells: 與已儲存相同}
  Authz-->>Router: AccessGrant
  Router->>Service: save_matrix(principal, request)
  Service->>Service: check_submission → 通過
  Service->>Repo: lock_version(3)
  Repo->>DB: UPDATE … WHERE id = 1 AND version = 3
  DB-->>Repo: 1 列
  Service->>Repo: all_cells()
  Service->>Service: diff_cells → 空
  Service->>DB: rollback（放掉鎖；版本仍是 3，不寫稽核）
  Service-->>Router: RoleMatrixUpdateData(changed = false, matrix 的 version = 3)
  Router-->>Client: 200 envelope（畫面依 changed 為假不顯示通知、直接回閱覽模式）
```

### Scenario: 版本不一致被拒絕

同一張圖涵蓋 06-02-S50 版本資料不存在被拒絕（Q9：版本列不在時照授權順序在第 3 步回 `403`，並記一行 WARNING；授權通過之後版本列才消失，`lock_version` 得 0 列後重讀 `get_version()` 為 `None`，同樣記 WARNING 並回 `403`，不回衝突；S50 改寫為此情況一律拒絕）、S51 衝突不覆蓋別人的變更。

```mermaid
sequenceDiagram
  participant Client
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Repo as AdminRolePermissionRepository
  participant DB
  Client->>Authz: PUT /api/v1/role-matrix {version: 3, ...}（另一位管理員已存成 4）
  alt 版本列不在
    Note over Authz: AdminPermissionMatrixProvider 記 WARNING roleMatrix=version_missing
    Authz-->>Client: 403 PERMISSION_DENIED（授權第 3 步，Q9）
  end
  Authz-->>Router: AccessGrant
  Router->>Service: save_matrix(principal, request)
  Service->>Service: check_submission → 通過
  Service->>Repo: lock_version(3)
  Repo->>DB: UPDATE … WHERE id = 1 AND version = 3
  alt 0 列
    Service->>Repo: get_version()（重讀，分辨版本不符與版本列消失）
    alt None（版本列在授權之後才消失）
      Service->>DB: rollback
      Service->>Service: log WARNING roleMatrix=version_missing
      Service-->>Router: PermissionDeniedError（Q9）
      Router-->>Client: 403 PERMISSION_DENIED
    else 版本是 4
      Service->>DB: rollback
      Service-->>Router: RoleMatrixConflictError
      Router-->>Client: 409 ADMIN_ROLE_MATRIX_CONFLICT
    end
  else 另一筆儲存正持有鎖
    DB-->>Repo: PostgreSQL 等到對方 commit 後重新比對 → 0 列（再走上一段的重讀）；SQLite 回 busy（讀交易升級成寫鎖時常立即回，不一定等滿 5 秒）→ 寫入衝突
    Service->>DB: rollback
    Service-->>Router: RoleMatrixConflictError（is_write_conflict）
    Router-->>Client: 409 ADMIN_ROLE_MATRIX_CONFLICT
  end
  Note over DB: 已儲存的矩陣仍是另一位管理員存的第 4 版
```

### Scenario: 多格不合法時只點名第一格

同一張圖涵蓋 06-02-S35 白名單外的鍵被拒絕、S36 缺列被拒絕、S37 多列被拒絕，以及 S26、S27 的「硬送出也被拒絕」（`fixed_cell`）。也畫出儲存時已儲存的矩陣不可信的那一條（S08 的伺服器端，以及 S76 儲存時發現存檔不可信就丟掉修改）。儲存的先後：先授權（第 3 步，系統管理員 × `admin.role_settings.*` 壞掉時回 `403`，S10 (2)），通過後才在鎖住之後的重讀判斷 `check_stored`（Q36），不可信回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，前端丟掉未儲存的修改（S76）。

```mermaid
sequenceDiagram
  participant Client
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant Rules as matrix_rules
  participant Repo as AdminRolePermissionRepository
  participant DB
  Client->>Authz: PUT /api/v1/role-matrix（三格不合法）
  Authz-->>Router: AccessGrant
  Router->>Service: save_matrix(principal, request)
  Service->>Rules: check_submission(cells)
  Rules->>Rules: 每格：鍵在白名單？角色層級等於鍵的層級？同一組出現第二次？固定格的值等於登錄值？
  Rules->>Rules: 每個已啟用的鍵：每個適用角色都有一格？（待啟用的鍵缺列不算）
  Rules-->>Service: invalid = [annotator × task.detail.view, reviewer × task.detail.edit, annotator × task.detail.edit]（依 display_order）
  alt invalid 不為空
    Service-->>Router: RoleMatrixInvalidError(errors = 每格一筆 ErrorDetail)
    Router-->>Client: 400 ADMIN_ROLE_MATRIX_INVALID，errors 依顯示順序（畫面點名第一格並寫出共 3 格）
  end
  Note over Service,DB: 不合法時還沒碰資料庫：沒鎖、沒寫、沒有稽核
  Service->>Repo: lock_version(expected)、all_cells()
  Service->>Rules: check_stored(rows)
  alt 已儲存的矩陣不可信
    Service->>DB: rollback
    Router-->>Client: 409 ADMIN_ROLE_MATRIX_STORED_INVALID
  end
```

### Scenario: 伺服器端再驗一次

同一張圖涵蓋 06-02 §邊界情況「系統管理員在別的分頁被降為平台成員 → 下一次操作就進不來」：編輯中途被降級的人，下一次讀或存都在授權第 3 步被擋。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as Auth（core.auth）
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant DB
  Note over Client: 前端把按鈕打開，或使用者在編輯中途被另一位管理員降為平台成員
  Client->>Auth: PUT /api/v1/role-matrix
  Auth->>DB: 讀 users 這一列的 role、is_active、credential_version
  alt 帳號被停用或登入狀態已撤銷
    Auth-->>Client: 401 AUTH_REQUIRED
  end
  Auth-->>Authz: Principal（role = user，取自資料庫，JWT 的 role claim 不參與）
  Authz->>DB: lookup(system, admin.role_settings.view, {user})、lookup(system, admin.role_settings.manage, {user})
  DB-->>Authz: allowed = false（兩格都固定關，任一個不通過就擋）
  Authz-->>Client: 403 PERMISSION_DENIED（Router、Service 都沒有執行，矩陣沒被改）
```

### Scenario: 一般儲存失敗保留修改

同一張圖涵蓋 06-02-S54 儲存失敗不默默失敗、S56 錯誤通知不自動消失的後端側：失敗時什麼都沒寫，回帶 `code` 的錯誤外層；保留修改與通知由前端負責。

```mermaid
sequenceDiagram
  participant Client
  participant Router as AdminRouter
  participant Service as RoleSettingsService
  participant DB
  Client->>Router: PUT /api/v1/role-matrix（已通過授權與 body 驗證）
  Router->>Service: save_matrix(principal, request)
  Service->>DB: lock_version、all_cells、set_allowed、bump_version、record、commit
  alt 資料庫連不上，或其他非預期錯誤（含 AuditEntryError）
    DB-->>Service: 例外 → rollback
    Router-->>Client: 500 INTERNAL_ERROR（附 traceId）
  end
  Note over DB: 矩陣、版本、稽核都沒有寫入；用同一個版本重送仍可成功
```

### Scenario: 操作紀錄列出三樣

同一張圖涵蓋 06-02-S62 操作紀錄空狀態、S74 操作紀錄不受個資清除影響、S09 的「沒有多出紀錄」（載入不寫事件，所以這裡讀不到新列），以及 S59 稽核紀錄至少保留一個曆年（紀錄不刪，查得到）。

```mermaid
sequenceDiagram
  participant Client
  participant Authz as Authz（core.authz）
  participant Router as AdminRouter
  participant Service as RoleMatrixLogService
  participant Repo as RoleMatrixChangeRepository
  participant Account as account_service.actor_names
  participant DB
  Client->>Authz: GET /api/v1/role-matrix-changes?limit=20&offset=0
  Authz-->>Router: AccessGrant（admin.role_settings.view 與 .manage 都通過）
  Router->>Service: list_changes(20, 0)
  Service->>Repo: count()
  Repo->>DB: SELECT count(*) FROM audit_events WHERE action = 'role_permission.updated' AND target_type = 'role_permission_matrix' AND target_id = '1'
  Service->>Repo: page(20, 0)
  Repo->>DB: 同條件 ORDER BY occurred_at DESC, id DESC LIMIT 20 OFFSET 0
  alt 還沒有任何紀錄
    Service-->>Router: PaginatedResponse(items = [], total = 0)
    Router-->>Client: 200（畫面顯示「尚無操作紀錄」）
  end
  Service->>Account: actor_names(db, 這一頁不重複的 actor_user_id)
  Account->>DB: SELECT id, name, anonymized_at, anonymized_code FROM users WHERE id IN (...)
  Account-->>Service: {id: ActorName(name, None)}；已刪除的是 ActorName(None, 短碼)
  loop 每一列
    Service->>Service: summary_view(event) → changes.version 的前後值、details.cells
  end
  Service-->>Router: PaginatedResponse[RoleMatrixChangeData]
  Router-->>Client: 200 envelope
  Note over Service: 這一類摘要沒有個資欄位，13 個月的清除不動它；操作者名稱取自 users 當下的值，不取自稽核紀錄
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                       | 異動     | 摘要                                                                                                                                                                                             |
| :----------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                | 修改     | `admin` 列寫上三個端點的 operationId 與承接 06-02 的 capability                                                                                                                                  |
| §預定模組與資料表歸屬    | 修改     | `admin` 列的現況加上讀整份矩陣、帶版本儲存與操作紀錄                                                                                                                                             |
| §預期的跨模組呼叫        | 修改     | 加第 6 列 `admin` → `account`（操作紀錄的操作者名稱），條數 5 改 6                                                                                                                               |
| §account                 | 修改     | service 檔案表加 `actor_names.py`（公開函式與 `ActorName`）；repository 列加 `UserRepository.names_of`                                                                                           |
| §admin                   | 改寫     | 說明、分層表（service 改成套件，新增各檔的職責）、Class 圖、主要 Sequence 圖（授權讀矩陣加上版本列不在與固定格被改壞時的 WARNING 與已知限制（Q9、Q10），新增讀整份矩陣、帶版本儲存、讀操作紀錄） |
| §`core/` 各模組          | 修改     | `errors.py` 列加 `AppError(errors=...)`                                                                                                                                                          |
| §稽核紀錄                | 修改     | 「動作登錄」列加 `role_permission.updated` 的形狀與欄位                                                                                                                                          |
| §錯誤怎麼對到 envelope   | 修改     | `AppError` 列與收合區塊寫明 `errors` 原樣帶出，`400`（應用規則）與 `422`（schema）都可帶 `errors`                                                                                                |
| §app factory 與 lifespan | 修改     | 步驟 2 的 tag 順序加 `admin`；步驟 6 改成三個 router 都掛                                                                                                                                        |
| §決策紀錄                | 新增一列 | 2026-12-08，本 change 的上述異動                                                                                                                                                                 |

## 資料模型異動

本次無資料模型異動。

- 不加表、欄位、索引或 CHECK，因此**不需要 Alembic migration**
- `admin_role_permission` 與 `admin_role_permission_version` 只多了應用層的寫入（`UPDATE`），欄位與限制照 `docs/diagrams/architecture/data-table-dictionary.mdx` 的 `admin` 組；字典已寫明寫入者是系統管理員、「真的沒變更就不遞增」屬應用層，不必改字典
- `audit_events` 的新動作只是 `app/core/audit_registry.py` 的一筆登錄，`action` 欄不加 CHECK（字典已寫「值由設定登錄管理」）；查詢走既有的 `(target_type, target_id, occurred_at)` 索引
- `pnpm check:er` 已跑：字典、ER 與已落地的 revision 一致

兩種資料庫在本次寫入路徑的差異（沒有 schema 差異）：

| 項目                     | SQLite（Lite）                                                                                                                                                                                                | PostgreSQL                                                                                                                                              |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lock_version` 的鎖      | 這個 `UPDATE` 開出資料庫層級的寫鎖，直到 commit 或 rollback；另一筆儲存最多等 `SQLITE_BUSY_TIMEOUT_SECONDS`（5 秒），但讀交易升級成寫鎖時 SQLite 常立即回 busy、不等；兩種都經 `is_write_conflict` 轉成 `409` | 列鎖；另一筆儲存等對方結束後重新比對 `WHERE version = :expected`，得 0 列而回 `409`                                                                     |
| 固定格 CHECK 的布林      | 以 `0`／`1` 比較                                                                                                                                                                                              | 原生布林；兩邊 CHECK 文字相同（既有）                                                                                                                   |
| `updated_at`             | `UtcDateTime` 讀寫時補成 UTC（既有）                                                                                                                                                                          | `timestamptz`                                                                                                                                           |
| 測試塞不合法的已儲存矩陣 | 測試內以 `PRAGMA ignore_check_constraints = ON` 寫入違反固定格的列                                                                                                                                            | 測試交易內 `ALTER TABLE … DROP CONSTRAINT ck_admin_role_permission_fixed_cells` 後寫入，交易結束 rollback 還原（PostgreSQL 的 DDL 可在交易內 rollback） |

## 給使用者的介面說明

本次改到 `app/core/` 的兩個共用元件：`AppError` 的 `errors`，以及稽核登錄的一筆新動作。`account` 的 `actor_names` 不在 `core`，但它是第一個給其他模組呼叫的公開函式，一併寫在這裡。

### `AppError(errors=...)`（`app/core/errors.py`）

| 項目               | 說明                                                                                                                                                                                                                                                                                                        |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的性質         | 帶 `errors` 的 `AppError` 子類別是**使用者可修正的拒絕**（`400` 應用規則錯誤，改了內容再送就可能通過；Q13 依 A7）。在 `status_code` 不是 `400` 或 `422` 的類別上傳 `errors`，建構時丟 `ValueError`：這是**呼叫端的程式錯誤**，不得接住轉成 4xx，讓它成為 `500 INTERNAL_ERROR`。`errors` 為空序列等同 `None` |
| 同步或 async       | 建構子同步、純 Python、沒有 I/O；`handle_app_error` 是既有的 async handler，只多把 `errors` 交給 `error_response`                                                                                                                                                                                           |
| 失敗後誰處理       | 丟出的 service 在丟之前不得有未 commit 的寫入要保留；`get_db` 照舊在請求結束時 rollback。重送由前端在使用者修正後發起，後端不重試                                                                                                                                                                           |
| 生命週期與執行邊界 | 建構時把 `errors` 複製成 tuple，之後不可變；一個請求一個實例，不跨請求、不跨執行緒共用。`ErrorDetail` 的 `field`、`message` 會原樣回到前端，不得放內部識別碼、值或祕密                                                                                                                                      |
| 下一個已知呼叫者   | `admin` 的 `RoleSettingsService.save_matrix`：`raise RoleMatrixInvalidError(errors=[ErrorDetail(location="body", field=f"cells.{role}.{key}", code=reason, message=...) for ...])`。既有的 `AppError(params)`、`already_logged`、`response_hook` 行為不變，既有錯誤不受影響                                 |

### 稽核動作 `role_permission.updated`（`app/core/audit_registry.py`）

| 項目               | 說明                                                                                                                                                                                                                                                                                                                                                            |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的性質         | 登錄本身在 import 時驗證，名稱或欄位不合規則丟 `ValueError`（啟動失敗，伺服器故障）。寫入時 `AuditRecorder.record` 對不合登錄的 entry 丟 `AuditEntryError`，一律是**呼叫端的程式錯誤**：`RoleSettingsService` 不接住，讓它成為 `500`，整筆儲存 rollback                                                                                                         |
| 同步或 async       | `record` 同步、不做 I/O，只 `session.add`；在 async 的儲存流程中直接呼叫，不 await                                                                                                                                                                                                                                                                              |
| 失敗後誰處理       | 交易由 `RoleSettingsService` 擁有：`record` 之後才 commit，commit 失敗時矩陣、版本與稽核一起 rollback；`record` 本身不重試、不清理                                                                                                                                                                                                                              |
| 生命週期與執行邊界 | 登錄表在 import 時建好、唯讀，可跨請求與執行緒共用；`AuditRecorder` 無狀態，可共用一個實例或每次新建。只在 API 的 async session 使用，worker 不寫這個動作                                                                                                                                                                                                       |
| 下一個已知呼叫者   | `RoleSettingsService.save_matrix` 在有差異時呼叫一次 `record(db, AuditEntry(action="role_permission.updated", target_type="role_permission_matrix", target_id="1", actor=AuditActor.user(principal.user_id, principal.role), before={"version": n}, after={"version": n + 1}, details={"cells": [...]}))`；讀的一方是 `RoleMatrixLogService`，經 `summary_view` |

### `account_service.actor_names`（`app/modules/account/service/actor_names.py`）

| 項目               | 說明                                                                                                                                                                                                  |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的性質         | `user_ids` 超過 100 個丟 `ValueError`（呼叫端程式錯誤）；某個帳號已匿名化卻沒有短碼丟 `ValueError`（資料損毀，伺服器故障）；都不接住，成為 `500`。查不到的識別碼不算錯，只是不在結果裡                |
| 同步或 async       | async，用呼叫端傳入的 `AsyncSession` 查一次；`user_ids` 為空時不查                                                                                                                                    |
| 失敗後誰處理       | 只讀、不 commit、不開新交易；失敗由呼叫端的請求照常結束，不重試                                                                                                                                       |
| 生命週期與執行邊界 | 純函式加一次查詢，不持有狀態；回傳的 `Mapping` 與 `ActorName`（frozen dataclass）不可變。只用在 API 的 async session，不給 worker 的同步 session                                                      |
| 下一個已知呼叫者   | `RoleMatrixLogService.list_changes`：`names = await account_service.actor_names(self._db, {e.actor_user_id for e in events if e.actor_user_id})`；之後 `task`、`dataset` 顯示操作者時可呼叫同一個函式 |

## 權限檢查點

| 層                                    | 檢查什麼                                                                                                                                                                                                                                                                                                                                                                                                                   | 不通過                   |
| :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------- |
| `CsrfMiddleware`                      | `PUT` 的 CSRF 標頭與 cookie 相符                                                                                                                                                                                                                                                                                                                                                                                           | `403 CSRF_FAILED`        |
| `get_current_principal`（第 1、2 步） | 身分只來自 httpOnly cookie；帳號存在、啟用、登入狀態有效；**系統角色由資料庫當下讀出**，JWT 的 `role` claim 不參與                                                                                                                                                                                                                                                                                                         | `401 AUTH_REQUIRED`      |
| `require_permission`（第 3 步）       | 三個端點都同時要求 `admin.role_settings.view` 與 `admin.role_settings.manage`，兩個依賴各跑一次第 3 步，任一個不通過就 `403`：讓這兩格任一在資料庫被改壞時，三個端點都在 `check_stored` 之前一致回 `403`（Q10）。每個鍵都要已啟用、層級是 `system`；版本列存在；呼叫者系統角色那一格存在且為開。兩格對系統管理員固定開、對平台成員固定關，與 PRD §權限矩陣「06 角色設定」系統管理員 `R/E`、平台成員 `—` 一致，**沒有放寬** | `403 PERMISSION_DENIED`  |
| 第 4 步                               | 本次的操作沒有資源條件：矩陣不屬於任何任務，也不含任務資料                                                                                                                                                                                                                                                                                                                                                                 | —                        |
| `RoleSettingsService`                 | 授權之後版本列才消失時回 `403`（Q9）；送上的內容不得改固定格、不得有錯層或白名單外的鍵（防止繞過畫面的硬送出）；已儲存的矩陣不可信時不給讀、不給存                                                                                                                                                                                                                                                                         | `400`／`409`，見「錯誤」 |

- 遮蔽：沒有依角色遮蔽的欄位。進得來的只有系統管理員，看到的是整份矩陣；進不來的連一格都拿不到，不是部分遮蔽。操作紀錄只回 `RoleMatrixChangeData` 的六個欄位，不回 `request_id`、`actor_role`、`actor_user_id` 與其他稽核欄位；已刪除的操作者只回短碼
- 每個端點都不靠前端：入口（讀）與每一次儲存都在伺服器端再走一次第 1–3 步（06-02 §怎麼進來 第 7 條）
- 被降級的系統管理員：降級 commit 之後的下一個請求就在第 3 步被擋，不需要登出；降級與儲存同時進行時的時間差是已知限制（T8）
- **測試集答案隔離**：三個端點都只碰 `admin_role_permission*`、`audit_events` 中 `role_permission.updated` 的列與 `users` 的姓名與短碼，不碰任何任務、資料集或標準答案；矩陣沒有、也不能有讀取標準答案的格（PRD §不是角色的讀取對象）。標記員不是能進這一頁的角色。新登錄的稽核欄位 `version`、`cells` 不含答案，欄位名也過了登錄表的禁用片段檢查。結論：無答案外露風險

## 技術待決問題

本設計沒有未決的問題。system-analysis 的待決與本設計原本提出的問題都已在 clarification 決議，結果已寫進上面各節；下表記每一題的決議與在設計上的落點。

### 延續 system-analysis 的待決問題

| SA # | 對後端設計的影響                 | 決議與落點                                                                                                                           |
| :--- | :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 後端不受影響：未儲存狀態只在前端 | Q1：不攔離開本頁、不加 `beforeunload`。屬 ui-design 與前端，後端無異動                                                               |
| 2    | 改回原值算不算變更               | Q2：不算。伺服器依已儲存的列逐格比，沒有差異就 rollback、不加版本、不寫稽核，回 `changed: false`（§版本相同且無變更不遞增）          |
| 3    | 待啟用的鍵能不能編輯、要不要標示 | Q3：不標示、可編輯。後端照存它們的列並寫稽核，沒送不算缺列；`keys[].enabled` 照回                                                    |
| 4    | S34 的「重設」                   | Q5：解讀為管理員手動改回原值並儲存，不做重設功能；S34 以既有的初始矩陣與 `applicable_cells()` 的對照測試，加一次改值再改回的儲存涵蓋 |
| 5    | 已刪除的操作者顯示什麼           | Q6：回 `name` 為 `null` 與 `deletedCode`，畫面顯示「已刪除的使用者 #短碼」，與 06-01 一致                                            |
| 6    | 操作紀錄要不要分頁、排序與時區   | Q7：A3 分頁，`limit` 預設 20、上限 100，`occurred_at DESC, id DESC`，時間以 UTC 回傳，前端轉台北時間                                 |
| 7    | S39、S42–S46 的驗收方式          | Q19：移交 03／04 的實作單（`#763`、`#766`、`#777`、`#780`、`#781`），本單標部分驗證；後端沒有新程式                                  |
| 8    | 個人設定的兩格被收窄後的畫面     | Q8：本次不動，另開 `#989`。個人設定的端點已掛 `require_permission`，格關掉就回 `403 PERMISSION_DENIED`（現行行為）                   |
| 9    | 讀回不合法時怎麼恢復             | Q20：不提供修復端點、不還原預設值，列為已知限制；偵測到時記一行 WARNING（只記筆數，不含值），修復走資料庫維運                        |

### 本次設計提出的問題

| #   | 問題                                                         | 決議與落點                                                                                                                                                                                                                                                                                                                                                                                                       |
| :-- | :----------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 跨模組呼叫的回傳型別放哪裡（ADR-003 §待決 第 2 列）          | Q11：`ActorName` 是 frozen dataclass，放在 `account` 的 service 層公開介面，由 `service/__init__.py` 匯出；`admin` 只依賴它，不碰 `account` 的 model 或 repository                                                                                                                                                                                                                                               |
| T2  | `ignore_imports` 的粒度（ADR-003 §待決 第 1 列）             | Q12：寫實際做 import 的子模組，一條：`app.modules.admin.service.operation_log -> app.modules.account.service`                                                                                                                                                                                                                                                                                                    |
| T3  | 版本列不在時，授權第 3 步先於 06-02 要的「提示衝突」         | Q9：照授權順序回 `403 PERMISSION_DENIED`；`AdminPermissionMatrixProvider` 讀到版本列不在時記一行 WARNING（`roleMatrix=version_missing`）。版本列在授權之後才消失也回 `403`：`get_matrix` 讀到 `None`，或 `save_matrix` 的 `lock_version` 得 0 列後重讀 `get_version()` 為 `None`，service 記同一行 WARNING 再丟 `PermissionDeniedError`；`409 ADMIN_ROLE_MATRIX_CONFLICT` 只給重讀後版本仍在的版本不符與寫入衝突 |
| T4  | `admin.role_settings.*` 的系統管理員格本身被改壞時先回 `403` | Q10：列為已知限制（見下表）。三個端點都同時要求兩格，所以任一格壞掉時三個端點都在授權第 3 步回 `403`，不到 `check_stored` 的 `409`（S10 (2)、Q36）。`AdminPermissionMatrixProvider` 讀到固定格的值不是登錄的固定值時記一行 WARNING（`roleMatrix=fixed_cell_invalid`，只記鍵與角色，不記值）；S10 (1) 的測試挑其他固定格，S10 (2) 另寫一個 `403` 的測試                                                           |
| T5  | 讀回時「不可信」的範圍                                       | 白名單外的鍵、固定格的值不對、啟用中的鍵缺適用列、錯層的列、認不得的角色或層級對不上，任一種都整份拒絕；只有待啟用的鍵缺列不算                                                                                                                                                                                                                                                                                   |
| T6  | 已儲存不可信用哪個狀態碼                                     | `409 ADMIN_ROLE_MATRIX_STORED_INVALID`：請求本身沒錯，是伺服器上資源的現況不允許；與讀不到（網路、`5xx`）分得開                                                                                                                                                                                                                                                                                                  |
| T7  | 五個拒絕條件用 `422` 還是 `400`                              | Q13：依 A7 用 `400 ADMIN_ROLE_MATRIX_INVALID`，帶依顯示順序排列的 `errors[]`；`AppError` 的 `errors` 放寬為 `400` 與 `422` 都可帶，`api-envelope` 的修改由 proposal 承接                                                                                                                                                                                                                                         |
| T10 | 交易與 session                                               | 只用 API 的 async session（`get_db`），沒有 worker；授權第 3 步與 service 共用同一個請求 session，`save_matrix` 以 `lock_version` 作為第一個寫入、由它 commit 或 rollback；讀的兩個操作不 commit                                                                                                                                                                                                                 |
| T11 | 效能                                                         | 讀整份矩陣是兩個查詢（1 列加 62 列）；儲存最多 50 個單列 `UPDATE` 加兩個版本列 `UPDATE`，全在一筆交易；操作紀錄一頁兩個查詢加一次 `IN`（最多 100 個識別碼）。三個端點的授權各多一次矩陣查詢（兩個鍵各一次，`get_current_principal` 由 FastAPI 在同一請求快取）。不需要快取，授權也維持不快取                                                                                                                     |
| C3  | `ADMIN_ROLE_MATRIX_INVALID` 的外層 `message`                 | 照 A8 依 `Accept-Language` 本地化，與其他錯誤相同：zh-TW `部分權限設定不合法。`、en `Some permission settings are invalid.`；畫面不直接顯示，通知由前端依 `errors` 組                                                                                                                                                                                                                                            |

### 已知限制

| #        | 限制                                                                                                                                                                                                                                           | 為什麼接受                                                                  |
| :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| Q10      | `admin.role_settings.view` 或 `.manage` 的系統管理員格在資料庫被改壞時，三個端點都在授權第 3 步回 `403`，系統管理員看不到「已儲存的設定有問題」橫幅；只留 WARNING                                                                              | 只有直接改資料庫才會發生；不在授權前開例外                                  |
| Q20      | 已儲存的矩陣不可信時沒有修復端點，也不還原預設值；部署者依 WARNING 日誌在資料庫修正                                                                                                                                                            | 只有直接改資料庫才會發生，修復走資料庫維運                                  |
| T8       | 降級在授權之後、儲存 commit 之前 commit 時，這一次儲存仍會成功；下一個請求就被擋                                                                                                                                                               | 與其他所有端點相同，授權不鎖 `users` 列                                     |
| T9       | SQLite 上兩筆儲存同時進來，後到的那一筆回 busy：讀交易升級成寫鎖時 SQLite 常立即回 busy、不等滿 5 秒；不論等多久，結果都是 `409 ADMIN_ROLE_MATRIX_CONFLICT`，畫面顯示版本衝突                                                                  | 重新載入後拿到最新版本再存即可；PostgreSQL 上是精確的版本比對               |
| 殘餘風險 | 本輪不修：若有人繞過資料庫的固定格 CHECK，把平台成員 × `admin.role_settings.view` 與 `.manage` 都打開，`getRoleMatrix` 與 `updateRoleMatrix` 會被 `check_stored` 擋成 `409`，但 `listRoleMatrixChanges` 沒有可信度檢查，平台成員讀得到操作紀錄 | 要先繞過 CHECK 直接改資料庫才會發生；紀錄只有格子差異與操作者姓名，不含答案 |
