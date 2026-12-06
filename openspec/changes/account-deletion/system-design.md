# System Design

本 change 讓系統管理員刪除一個已停用的帳號：就地匿名化 `users` 那一列、清掉這個帳號的所有個資、解除 Google 連結、當下清除稽核紀錄裡這個帳號的個資，並讓使用者管理的列表、單一帳號與異動紀錄認得「已刪除」這個狀態。全部落在 `account` 模組與 `app/core/` 的稽核元件，沒有跨業務模組的呼叫。

業務脈絡以 `system-analysis.md` 為準。維護者裁定 M1～M4（規格 06-01 Q18～Q20、01-01-S28，PR #950）與主 session 的技術決定 T1、T2、T3、T5 都已定案，本文照它們寫，不再列成待決：

| 代號 | 定案內容                                                                                                                                                                                                                                                     | 本文落在哪                                                 |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| M1   | 06-01-S77（任務成員、標記、審核紀錄保留）移交 #780                                                                                                                                                                                                           | §關鍵情境 不畫 S77；§技術決定 第 6 列                      |
| M2   | 刪除清掉所有個資：姓名、Email、聯絡方式、頭像（含檔案）、Google 回報的 Email、待驗證的新 Email、登入狀態的來源資訊；通知開關照留                                                                                                                             | §關鍵情境「刪除已停用的帳號」、§資料模型異動               |
| M3   | 刪除解除 Google 連結，之後那個 Google 帳號可以連結到其他帳號                                                                                                                                                                                                 | 同上；`google_subject` 清為空值                            |
| M4   | 對已刪除的帳號再刪除一次（含同時刪除）視為已完成：不改、不多記一筆，回成功                                                                                                                                                                                   | §關鍵情境「兩位系統管理員同時刪除同一個帳號」              |
| T1   | 短碼：刪除時配發，6 個字元、同一個帳號固定、不同帳號不同、不含個資，顯示由前端依語言組字                                                                                                                                                                     | §短碼、§資料模型異動                                       |
| T2   | 刪除請求紀錄小表在兩層資料庫都建；備份之外那一份與還原後重新套用交給 #695                                                                                                                                                                                    | §資料模型異動、§技術決定 第 5 列                           |
| T3   | 對已刪除的帳號編輯、停用、啟用或重發（S72、S78～S80，含列表過時時的寫入）回 `409 ACCOUNT_USER_DELETED`；頁面顯示既有 ER-13「這次的變更沒有儲存」加 ER-14「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」，關閉對話框並重查列表，沒有新文案 | §關鍵情境「不經過頁面編輯已刪除的帳號」、§技術決定 第 1 列 |
| T5   | 接受技術預設：頭像實體檔由下一次每日工作回收（刪除時候選立即到期）；重設密碼與註冊申請兩張短期表不動；不為 Seeder 加新觸發器；T2 的備份外副本與還原程序移交 #695；S77 移交 #780                                                                              | §技術決定 第 2～6 列                                       |

## 元件清單

「沿用」是 `app/core/` 或 `account` 既有、這次不改的元件；「修改」與「新增」是這次要動的。

| 層         | 元件                                                                                                                                                             | 狀態               | 職責                                                                                                        |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------- | :---------------------------------------------------------------------------------------------------------- |
| Router     | `account/router/users.py` 的 `delete_user`                                                                                                                       | 新增               | `DELETE /api/v1/users/{userId}`，掛 `REQUIRE_MANAGE`，呼叫 `UserDeletionService.delete`，回 `204` 沒有 body |
| Router     | 同檔其餘七個 handler                                                                                                                                             | 沿用               | 簽章不變；`list_users` 的 `status` 型別改成三值的 `AccountStatus`                                           |
| 授權       | `core.authz.require_permission(PermissionKey.ADMIN_USER_MANAGEMENT_MANAGE)`                                                                                      | 沿用               | 授權第 1～3 步；這個鍵在 06-02 已對到「06 使用者管理」的 `C`／`E`／`D`                                      |
| CSRF       | `core.csrf.CsrfMiddleware`                                                                                                                                       | 沿用               | `deleteUser` 不進放行清單，帶 access cookie 的 `DELETE` 照預設驗                                            |
| Service    | `account/service/user_deletion.py` 的 `UserDeletionService`、`new_deletion_code`、`get_user_deletion_service`                                                    | 新增               | 一筆交易完成刪除（見 §關鍵情境）；短碼產生；依賴工廠                                                        |
| Service    | `UserDirectoryService`、`managed_user_data`、`account_change_data`                                                                                               | 修改               | 三種狀態的篩選；已刪除帳號的回應形狀；`deleted` 動作與已刪除的操作者                                        |
| Service    | `UserAdminService.update`、`set_status`                                                                                                                          | 修改               | 重讀目標後，已匿名化丟 `UserDeletedError`（`409`），在比較任何值之前                                        |
| Service    | `UserInvitationService.resend`                                                                                                                                   | 修改               | 同上，在 `SetupNotPendingError` 之前                                                                        |
| Service    | `SessionService.erase_source_info`                                                                                                                               | 新增方法           | 委派 `AccountSessionRepository.clear_source_info_for_user`，不 commit                                       |
| Service    | `SessionService.revoke_all`                                                                                                                                      | 沿用               | 刪除時再撤銷一次（停用時已撤銷，這次多半是空操作）                                                          |
| Service    | `service/errors.py` 的 `UserNotDeactivatedError`、`UserDeletedError`                                                                                             | 新增               | 都是 `409`，碼見 `api-contract.md`                                                                          |
| Service    | `SeederProtectedError`、`AccountUpdateConflictError`、`core.errors.NotFoundError`                                                                                | 沿用               | 刪除 Seeder、寫入衝突、帳號不存在                                                                           |
| Repository | `ManagedUserRepository`                                                                                                                                          | 修改               | `UserFilters.state` 取代 `active`；`get` 含已匿名化；新增 `code_taken`、`anonymize_if_deactivated`          |
| Repository | `AccountChangeRepository`                                                                                                                                        | 修改               | 七個動作；左外連取操作者的 `anonymized_code`；新增 `clear_personal_data_of`                                 |
| Repository | `repository/deletion_requests.py` 的 `UserDeletionRequestRepository`                                                                                             | 新增               | `add(user_id, requested_at)`，只新增                                                                        |
| Repository | `AccountSessionRepository.clear_source_info_for_user`                                                                                                            | 新增方法           | `UPDATE account_session SET source_info = NULL WHERE user_id = :id AND source_info IS NOT NULL`             |
| Repository | `UserRepository.lock`、`PasswordTokenRepository.invalidate_open_for_user`、`EmailChangeRequestRepository.delete_for_user`、`AsyncAvatarReclaimRepository.upsert` | 沿用               | 鎖目標列、作廢連結、取消 Email 變更、寫頭像回收候選                                                         |
| Model      | `User.anonymized_code`                                                                                                                                           | 修改               | `CHAR(6)`、可空、唯一索引                                                                                   |
| Model      | `models/deletion_requests.py` 的 `UserDeletionRequest`                                                                                                           | 新增               | `user_deletion_request`，`__init__.py` import 並 re-export                                                  |
| Schema     | `AccountStatus`                                                                                                                                                  | 修改               | `active`／`inactive`／`deleted`，回應與列表篩選共用                                                         |
| Schema     | `AccountStatusChange`                                                                                                                                            | 新增               | `active`／`inactive`，只給 `AccountStatusUpdateRequest.status`，`deleted` 在這裡是 `422`                    |
| Schema     | `ManagedUserData`、`AccountChangeActorData`、`AccountChangeAction`                                                                                               | 修改               | 見 `api-contract.md`（`name`、`email` 可為 `null`，加 `deletedCode`；`deleted` 動作）                       |
| core       | `core.audit.AuditRecorder`、`AuditEntry`、`AuditActor.user`                                                                                                      | 沿用               | 寫 `user.deleted`                                                                                           |
| core       | `core.audit_registry.AUDIT_ACTIONS`                                                                                                                              | 修改（加一筆登錄） | `AuditActionSpec("user.deleted", "user", "event", "forbidden", ())`                                         |
| core       | `core.audit_retention.clear_personal_data`                                                                                                                       | 沿用               | 唯一放行的稽核更新                                                                                          |
| core       | `core.audit_retention.personal_data_of_target`                                                                                                                   | 新增               | 某個對象還留著個資的紀錄 ID，見 §給使用者的介面說明                                                         |
| core       | `core.audit.summary_view`                                                                                                                                        | 沿用               | 讀已清除的格                                                                                                |
| core       | `core.db.is_write_conflict`、`core.clock.utc_now`                                                                                                                | 沿用               | 寫入衝突判定、可注入時鐘（B13）                                                                             |
| 每日工作   | `AvatarReclaimService`（`reclaim_avatar_files`）                                                                                                                 | 沿用               | 回收刪除時寫入的立即到期候選，刪掉頭像實體檔                                                                |

新增共用元件前搜過的地方（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- `personal_data_of_target`：搜過 `backend/app/core/audit_retention.py`（只有依時間的 `due_personal_data`）、`audit.py`（只寫不讀）、`audit_summary.py`（只解析單列）、`account/repository/account_changes.py`（只讀七個動作的頁面），沒有「依對象找還留著個資的紀錄」的敘述；寫在 `core` 而不寫在 `account`，因為規格 06-02 的「帳號被刪除時當下清除」是稽核紀錄的規則，對象不限 `account` 自己登錄的動作，之後別的模組登錄以 `user` 為對象的動作也要被清到
- 短碼產生：搜過 `core/tokens.py`（連結權杖，`secrets.token_urlsafe`，長度與字元集不合）、`account/service/password_link.py`、`registration.py`（同一套權杖），沒有 6 字元、去除易混淆字元的產生器；只有 `account` 用，放在 `user_deletion.py`
- 頭像回收：沿用 `AsyncAvatarReclaimRepository.upsert` 與每日 `AvatarReclaimService`，不新增刪檔路徑

### 短碼

- 字元集：`23456789ABCDEFGHJKMNPQRSTUVWXYZ`（31 個，去掉 `0`、`O`、`1`、`I`、`L`），只有大寫
- 產生：`new_deletion_code()` 以 `secrets.choice` 逐字抽 6 個；與 `id`、姓名、Email 都沒有推導關係，看不出任何個資（31⁶ ≈ 8.9 億種）
- 唯一：配發前以 `code_taken` 查，撞號就重抽，最多 5 次（5 次都撞號丟 `RuntimeError`，伺服器故障）；`users.anonymized_code` 的唯一索引擋住兩個交易同時配發同一個值。撞到時 driver 丟的是唯一限制違反（PostgreSQL `23505`、SQLite `SQLITE_CONSTRAINT_UNIQUE`），SQLAlchemy 包成 `IntegrityError`，**不是** `core.db.is_write_conflict` 認得的寫入衝突（它只認 SQLite busy／locked 與 PostgreSQL `40001`、`40P01`、`55P03`），不另外處理會變成 `500`。所以 `UserDeletionService` 在執行 `anonymize_if_deactivated`（與其後的 flush、commit）時明確接住 `IntegrityError`：rollback 後重讀 `anonymized_code` 是否已被別的帳號占用來判定撞的是 `ix_users_anonymized_code`，是就丟 `AccountUpdateConflictError`（`409 ACCOUNT_UPDATE_CONFLICT`），什麼都不寫，系統管理員再按一次即可；其他 `IntegrityError` 照樣往外丟成 `500`。可重現：比照既有測試的 `HoldingAdmins` 注入 `ManagedUserRepository` 的子類別，讓 `code_taken` 一律回 `False`，再注入回傳已被使用短碼的 `code_source`，刪除應回 `409`、帳號維持停用
- 固定：寫入後不再改；整列匿名化之後沒有任何寫入路徑
- 顯示：API 只回 `deletedCode`，前端依介面語言組成「已刪除的使用者 #XXXXXX」或 `Deleted user #XXXXXX`；存放的 `name`（「已刪除的使用者」）與 `email`（`deleted-<id>@invalid`）**不回給任何人**，也不參與關鍵字搜尋

## 分層與類別

這次新增或修改的類別；`<<沿用>>` 是不改的既有元件。Model 只畫屬性，表間關聯以 ER 為準。

```mermaid
classDiagram
  direction TB
  class UsersRouter {
    <<router users.py 修改>>
    +list_users(request, grant AccessGrant, service UserDirectoryService, q UserListKeyword, role SystemRole, status AccountStatus, limit int, offset int) ApiResponse~PaginatedResponse~ManagedUserData~~
    +get_user(request, user_id UUID, grant AccessGrant, service UserDirectoryService) ApiResponse~ManagedUserData~
    +list_account_changes(request, user_id UUID, grant AccessGrant, service UserDirectoryService, limit int, offset int) ApiResponse~PaginatedResponse~AccountChangeData~~
    +delete_user(user_id UUID, grant AccessGrant, service UserDeletionService) Response
  }
  class UserDeletionService {
    <<service user_deletion.py 新增>>
    +__init__(db AsyncSession, *, sessions SessionService, registry AuditRegistry, clock Clock, code_source Callable, users, managed, tokens, email_changes, avatar_reclaims, deletion_requests, changes)
    +delete(principal Principal, user_id UUID) None
    -_allocate_code() str
    -_run(step Awaitable) T
  }
  class UserDirectoryService {
    <<service user_directory.py 修改>>
    +list_users(*, keyword str | None, role str | None, status AccountStatus | None, limit int, offset int) PaginatedResponse~ManagedUserData~
    +get_user(user_id UUID) ManagedUserData
    +list_changes(user_id UUID, limit int, offset int) PaginatedResponse~AccountChangeData~
  }
  class UserAdminService {
    <<service user_admin.py 修改>>
    +update(principal Principal, user_id UUID, name str, email str, role SystemRole) UpdatedUserData
    +set_status(principal Principal, user_id UUID, *, active bool) UpdatedUserData
    -_lock_target(user_id UUID) User
  }
  class UserInvitationService {
    <<service user_invitation.py 修改>>
    +resend(principal Principal, user_id UUID) PasswordSetupMailData
  }
  class SessionService {
    <<service session.py 修改>>
    +revoke_all(user_id UUID, now datetime) int
    +erase_source_info(user_id UUID) int
  }
  class ManagedUserRepository {
    <<repository managed_users.py 修改>>
    +search(filters UserFilters, limit int, offset int) list~User~
    +count(filters UserFilters) int
    +get(user_id UUID, *, fresh bool) User | None
    +code_taken(code str) bool
    +anonymize_if_deactivated(user_id UUID, values AnonymizedValues) bool
  }
  class UserFilters {
    <<frozen dataclass 修改>>
    +keyword str | None
    +role str | None
    +state AccountStatus | None
  }
  class AnonymizedValues {
    <<frozen dataclass 新增>>
    +code str
    +email str
    +name str
    +anonymized_at datetime
  }
  class AccountChangeRepository {
    <<repository account_changes.py 修改>>
    +page_for_user(user_id UUID, limit int, offset int) list~AccountChangeRow~
    +count_for_user(user_id UUID) int
    +clear_personal_data_of(user_id UUID) int
  }
  class AccountChangeRow {
    <<frozen dataclass 修改>>
    +event AuditEvent
    +actor_name str | None
    +actor_deleted_code str | None
  }
  class UserDeletionRequestRepository {
    <<repository deletion_requests.py 新增>>
    +add(user_id UUID, requested_at datetime) None
  }
  class AccountSessionRepository {
    <<repository sessions.py 修改>>
    +revoke_all_for_user(user_id UUID, at datetime) int
    +clear_source_info_for_user(user_id UUID) int
  }
  class UserRepository {
    <<沿用>>
    +lock(user_id UUID) bool
  }
  class PasswordTokenRepository {
    <<沿用>>
    +invalidate_open_for_user(user_id UUID, now datetime) int
  }
  class EmailChangeRequestRepository {
    <<沿用>>
    +delete_for_user(user_id UUID) int
  }
  class AsyncAvatarReclaimRepository {
    <<沿用>>
    +upsert(user_id UUID, object_key str, detached_at datetime, eligible_at datetime) None
  }
  class AuditRecorder {
    <<沿用 core.audit>>
    +record(session, entry AuditEntry) AuditEvent | None
  }
  class audit_retention_statements {
    <<core.audit_retention 修改>>
    +clear_personal_data(event_ids Collection~int~) Update
    +personal_data_of_target(target_type str, target_id str, limit int) Select
  }
  class User {
    <<model 修改>>
    +anonymized_at datetime | None
    +anonymized_code str | None
  }
  class UserDeletionRequest {
    <<model deletion_requests.py 新增>>
    +user_id UUID
    +requested_at datetime
  }
  class UserNotDeactivatedError {
    <<AppError 409>>
  }
  class UserDeletedError {
    <<AppError 409>>
  }
  UsersRouter --> UserDeletionService : Depends
  UsersRouter --> UserDirectoryService : Depends
  UserDeletionService --> UserRepository : lock
  UserDeletionService --> ManagedUserRepository : get、code_taken、anonymize_if_deactivated
  UserDeletionService --> UserDeletionRequestRepository : add
  UserDeletionService --> SessionService : revoke_all、erase_source_info
  UserDeletionService --> PasswordTokenRepository
  UserDeletionService --> EmailChangeRequestRepository
  UserDeletionService --> AsyncAvatarReclaimRepository
  UserDeletionService --> AccountChangeRepository : clear_personal_data_of
  UserDeletionService --> AuditRecorder : user.deleted
  UserDeletionService ..> UserNotDeactivatedError : raises
  UserAdminService ..> UserDeletedError : raises
  UserInvitationService ..> UserDeletedError : raises
  SessionService --> AccountSessionRepository
  UserDirectoryService --> ManagedUserRepository
  UserDirectoryService --> AccountChangeRepository
  ManagedUserRepository ..> UserFilters
  ManagedUserRepository ..> AnonymizedValues
  ManagedUserRepository --> User
  AccountChangeRepository ..> AccountChangeRow
  AccountChangeRepository ..> audit_retention_statements
  UserDeletionRequestRepository --> UserDeletionRequest
```

`UserDeletionService.__init__` 的完整簽章：`db: AsyncSession, *, sessions: SessionService, registry: AuditRegistry = AUDIT_REGISTRY, clock: Clock = utc_now, code_source: Callable[[], str] = new_deletion_code`，以及各 repository（`users`、`managed`、`tokens`、`email_changes`、`avatar_reclaims`、`deletion_requests`、`changes`）皆為 `X | None = None`，省略時建在 `db` 上。

`anonymize_if_deactivated` 的條件式 `UPDATE`：

- 條件：`id = :id AND is_active = false AND anonymized_at IS NULL AND is_seeder = false`
- 寫入：`anonymized_at`、`anonymized_code`、`name = '已刪除的使用者'`、`email = 'deleted-<id>@invalid'`、`contact_info = ''`，`avatar_url`、`google_subject`、`google_email`、`hashed_password` 為 `NULL`，`credential_version + 1`，`updated_at`
- 不動：`role`、`is_active`（維持 false）、`created_at`、`is_seeder`、通知開關

## 狀態轉換

帳號狀態由 `is_active` 與 `anonymized_at` 推導，不另存狀態欄。

```mermaid
stateDiagram-v2
  [*] --> 啟用 : createUser、註冊
  啟用 --> 停用 : updateAccountStatus(inactive)，Seeder 與最後一位系統管理員擋下
  停用 --> 啟用 : updateAccountStatus(active)
  停用 --> 已刪除 : deleteUser
  已刪除 --> 已刪除 : deleteUser，不改、不記，回 204
  已刪除 --> [*]
  note right of 已刪除
    updateUser、updateAccountStatus、
    createPasswordSetupMail 一律 409 ACCOUNT_USER_DELETED
  end note
  note right of 啟用
    deleteUser 回 409 ACCOUNT_USER_NOT_DEACTIVATED
  end note
```

## 關鍵情境

每張圖的標題是規格 06-01、06-02 §驗收標準 的 Scenario 名稱，畫到 Router 回傳回應為止。授權依賴（`require_permission`）在每張圖的第一步都已通過；未登入回 `401 AUTH_REQUIRED`、平台成員回 `403 PERMISSION_DENIED`、缺 CSRF 回 `403 CSRF_FAILED`，各張不重畫。

沒有單獨畫圖的 Scenario：

| Scenario                                                                                                            | 走哪一張圖或哪條既有路徑                                                                                                                                                                                        |
| :------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 06-01-S65 啟用中的帳號沒有刪除、S67 取消刪除、S71 已刪除的帳號沒有其他操作、S83 沒有已刪除的帳號、S86、S87 手機寬度 | 畫面行為，見 `ui-design.md`；資料來自下列的 `listUsers` 與 `deleteUser`                                                                                                                                         |
| 06-01-S68 確認前帳號被重新啟用                                                                                      | 與「不經過頁面刪除啟用中的帳號」同一條路徑：重讀時 `is_active` 為真，回 `409 ACCOUNT_USER_NOT_DEACTIVATED`                                                                                                      |
| 06-01-S81 不經過頁面再刪除一次                                                                                      | 與「兩位系統管理員同時刪除同一個帳號」的後到者同一條路徑：重讀時已匿名化，回 `204`、不寫                                                                                                                        |
| 06-01-S72 啟用、S79 停用、S80 重發已刪除的帳號                                                                      | 與「不經過頁面編輯已刪除的帳號」同一條路徑，分別在 `set_status`、`resend` 重讀後丟 `UserDeletedError`                                                                                                           |
| 06-01-S73 預設列表不列已刪除的帳號、S84 搜尋比對不到已刪除的帳號                                                    | 「只看已刪除的帳號」圖的 `alt` 與 `opt`                                                                                                                                                                         |
| 06-01-S88 刪除時清掉其他個資、S89 刪除時解除 Google 連結、06-02-S73 帳號刪除時一併清除個資                          | 「刪除已停用的帳號」圖的交易步驟                                                                                                                                                                                |
| 06-01-S70 已刪除的帳號無法登入、S85 以刪除前的登入狀態操作                                                          | 既有路徑不改：`PasswordLoginService.login` 與 `AccountPrincipalLoader`（`may_sign_in`）都已把 `anonymized_at` 有值視為不能登入；Email 已改寫，原 Email 對不到這個帳號；登入狀態在停用時已撤銷，刪除時再撤銷一次 |
| 06-01-S75 刪除後重用 Email                                                                                          | 既有 `createUser`：原 Email 已改寫，`get_by_email` 對不到，照常建立；新帳號的異動紀錄以新的 `id` 查，看不到舊帳號的                                                                                             |
| 06-01-S90 解除後的 Google 帳號可以連到新帳號                                                                        | 既有 `createGoogleLink`：`google_subject` 已清空，唯一限制不會撞到                                                                                                                                              |
| 06-01-S77 刪除後留下的紀錄照舊保留                                                                                  | 移交 #780（M1），本 change 不驗收                                                                                                                                                                               |

### Scenario: 刪除已停用的帳號

06-01-S64；交易步驟同時涵蓋 S88、S89 與 06-02-S73。

```mermaid
sequenceDiagram
  participant C as Client
  participant G as require_permission(manage)
  participant R as delete_user
  participant S as UserDeletionService
  participant U as UserRepository
  participant Q as ManagedUserRepository
  participant SS as SessionService
  participant O as 其他 Repository
  participant A as AccountChangeRepository
  participant L as AuditRecorder
  participant DB as 資料庫
  C->>G: DELETE /api/v1/users/{userId}（cookie 加 X-CSRF-Token）
  G-->>R: AccessGrant（系統管理員）
  R->>S: delete(principal, user_id)
  S->>S: now = clock()
  S->>U: lock(user_id)
  U->>DB: UPDATE users SET updated_at = updated_at WHERE id = :id
  S->>Q: get(user_id, fresh=True)
  Q->>DB: SELECT users
  Note over S: 停用中、未匿名化、不是 Seeder
  loop 最多 5 次
    S->>S: code = code_source()
    S->>Q: code_taken(code)
  end
  S->>Q: anonymize_if_deactivated(user_id, values)
  Q->>DB: 條件式 UPDATE users（個資清空、解除 Google、寫短碼）
  alt 受影響列數 0
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_UPDATE_CONFLICT
  end
  S->>O: UserDeletionRequestRepository.add(user_id, now)
  S->>SS: revoke_all(user_id, now)、erase_source_info(user_id)
  SS->>DB: account_session 的 revoked_at、source_info = NULL
  S->>O: invalidate_open_for_user、delete_for_user
  opt 原本有頭像
    S->>O: AsyncAvatarReclaimRepository.upsert(user_id, object_key, now, now)
  end
  S->>L: record(user.deleted, actor = principal)
  L->>DB: session.add(AuditEvent)，沒有個資
  S->>A: clear_personal_data_of(user_id)
  loop 直到沒有還留著個資的紀錄
    A->>DB: personal_data_of_target("user", id, 1000)
    A->>DB: clear_personal_data(ids)，pii_values = NULL
  end
  S->>DB: commit
  alt 任何一步失敗（稽核寫不進去、觸發器拒絕、資料庫錯誤）
    S->>DB: rollback，帳號維持停用、什麼都沒清
    R-->>C: 500 INTERNAL_ERROR；寫入衝突時 409 ACCOUNT_UPDATE_CONFLICT
  end
  R-->>C: 204（沒有 body）
```

### Scenario: 不經過頁面刪除啟用中的帳號

06-01-S66；S68 走同一條路徑。

```mermaid
sequenceDiagram
  participant C as Client
  participant G as require_permission(manage)
  participant R as delete_user
  participant S as UserDeletionService
  participant U as UserRepository
  participant Q as ManagedUserRepository
  participant DB as 資料庫
  C->>G: DELETE /api/v1/users/{userId}
  alt userId 不是 UUID
    G-->>C: 422 VALIDATION_FAILED
  end
  G-->>R: AccessGrant
  R->>S: delete(principal, user_id)
  S->>U: lock(user_id)
  alt 帳號不存在
    S->>DB: rollback
    R-->>C: 404 NOT_FOUND
  end
  S->>Q: get(user_id, fresh=True)
  alt is_seeder
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_SEEDER_PROTECTED
  else is_active，含確認前被重新啟用
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_USER_NOT_DEACTIVATED，帳號維持啟用、沒有異動紀錄
  end
```

Seeder 管理員永遠是啟用中（既有觸發器拒絕停用它），先判 Seeder 是為了回它專屬的說明；`anonymize_if_deactivated` 的條件另含 `is_seeder = false`，即使前面的判斷被繞過也改不到它。

### Scenario: 兩位系統管理員同時刪除同一個帳號

06-01-S69；S81 的再刪除一次走後到者這條路徑。

```mermaid
sequenceDiagram
  participant A1 as 系統管理員甲
  participant A2 as 系統管理員乙
  participant R as delete_user
  participant S as UserDeletionService
  participant U as UserRepository
  participant Q as ManagedUserRepository
  participant DB as 資料庫
  A1->>R: DELETE /api/v1/users/{X}
  A2->>R: DELETE /api/v1/users/{X}
  R->>S: delete（甲的請求）
  S->>U: lock(X)：取得列鎖（SQLite 為資料庫寫鎖）
  R->>S: delete（乙的請求）
  S->>U: lock(X)：等甲的交易結束
  Note over S: 甲的請求照「刪除已停用的帳號」做完並 commit
  R-->>A1: 204
  U-->>S: 乙取得鎖
  S->>Q: get(X, fresh=True)
  Q-->>S: anonymized_at 有值
  S->>DB: rollback，不寫、不記 user.deleted
  R-->>A2: 204
```

SQLite 上乙等寫鎖超過 busy timeout（5 秒）時回 `409 ACCOUNT_UPDATE_CONFLICT`，什麼都不寫；畫面重新整理後看到帳號已刪除。X 的異動紀錄只有一筆 `deleted`。

### Scenario: 不經過頁面編輯已刪除的帳號

06-01-S78；S72、S79 在 `set_status`、S80 在 `resend` 同樣在重讀之後判斷。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as update_user
  participant S as UserAdminService
  participant U as UserRepository
  participant Q as ManagedUserRepository
  participant DB as 資料庫
  C->>R: PUT /api/v1/users/{X} {name, email, role}
  R->>S: update(principal, X, name, email, role)
  opt role 為 user
    S->>Q: lock_active_admins()
  end
  S->>U: lock(X)
  S->>Q: get(X, fresh=True)
  alt 帳號不存在
    S->>DB: rollback
    R-->>C: 404 NOT_FOUND
  else anonymized_at 有值
    S->>DB: rollback，不比較、不寫、不記
    R-->>C: 409 ACCOUNT_USER_DELETED
  end
```

`set_status` 的判斷在「狀態已是目標值就不寫」之前：已刪除的帳號 `is_active` 為假，不先擋的話「停用」會被當成沒有變更而回 `200`。

### Scenario: 只看已刪除的帳號

06-01-S82；`alt` 與 `opt` 涵蓋 S73 與 S84。

```mermaid
sequenceDiagram
  participant C as Client
  participant G as require_permission(view)
  participant R as list_users
  participant S as UserDirectoryService
  participant Q as ManagedUserRepository
  participant DB as 資料庫
  C->>G: GET /api/v1/users?status=deleted&q=...
  alt status 不是 active、inactive、deleted
    G-->>C: 422 VALIDATION_FAILED
  end
  G-->>R: AccessGrant
  R->>S: list_users(keyword, role, status, limit, offset)
  S->>Q: count(UserFilters(state=status))、search(...)
  alt status 未給（S73）
    Q->>DB: WHERE anonymized_at IS NULL
  else status = deleted（S82）
    Q->>DB: WHERE anonymized_at IS NOT NULL
  else active 或 inactive
    Q->>DB: WHERE anonymized_at IS NULL AND is_active = :bool
  end
  opt 有關鍵字（S84）
    Q->>DB: AND anonymized_at IS NULL AND (lower(name) LIKE … OR email LIKE …)
    Note over Q: 已刪除的列永遠比對不到；與 deleted 同時給時結果為空
  end
  S->>S: managed_user_data：已刪除的列 name、email 為 null，deletedCode 為短碼
  R-->>C: 200 {items, total, limit, offset}
```

### Scenario: 刪除時一併清除紀錄裡的個資

06-01-S74：刪除之後開啟這個帳號的異動紀錄。

```mermaid
sequenceDiagram
  participant C as Client
  participant G as require_permission(view)
  participant R as list_account_changes
  participant S as UserDirectoryService
  participant Q as ManagedUserRepository
  participant A as AccountChangeRepository
  participant DB as 資料庫
  C->>G: GET /api/v1/users/{B}/account-changes
  G-->>R: AccessGrant
  R->>S: list_changes(B, limit, offset)
  S->>Q: get(B)
  alt 帳號不存在
    R-->>C: 404 NOT_FOUND
  end
  Note over S: 已刪除的帳號照常往下讀
  S->>A: count_for_user(B)、page_for_user(B, …)
  A->>DB: audit_events 七個 user.* 動作，左外連 users 取操作者姓名與短碼
  S->>S: account_change_data 經 summary_view 讀每一格
  Note over S: user.created 的 name、email 為 null 且 afterRemoved 為真；最上面一筆 action = deleted、changes = []
  R-->>C: 200 {items, total, limit, offset}
```

### Scenario: 已刪除的操作者

06-01-S76：系統管理員 A 停用過帳號 C，之後 A 被刪除。

```mermaid
sequenceDiagram
  participant C as Client
  participant R as list_account_changes
  participant S as UserDirectoryService
  participant A as AccountChangeRepository
  participant DB as 資料庫
  C->>R: GET /api/v1/users/{C}/account-changes
  R->>S: list_changes(C, limit, offset)
  S->>A: page_for_user(C, …)
  A->>DB: SELECT audit_events, users.name, users.anonymized_code（左外連操作者）
  A-->>S: AccountChangeRow(event, actor_name, actor_deleted_code)
  alt 操作者已刪除，actor_deleted_code 有值
    S->>S: actor = {id, name: null, deletedCode: 短碼}
  else 操作者未刪除
    S->>S: actor = {id, name: 目前姓名, deletedCode: null}
  end
  R-->>C: 200；那筆 deactivated 的 actor.deletedCode 與 A 在 status=deleted 列表上的 deletedCode 相同
```

## 權限檢查點

| 步驟               | 在哪                                                                                     | 內容                                                                                                                                                                      |
| :----------------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 登入者與帳號狀態 | `core.auth.get_current_principal` → `AccountPrincipalLoader`                             | cookie 驗證、登入狀態未撤銷、帳號啟用且未匿名化、`credential_version` 相符；否則 `401`                                                                                    |
| 2 系統角色         | 同上，取資料庫當下的 `role`                                                              | 不看 JWT 的 `role` claim                                                                                                                                                  |
| 3 權限鍵           | `require_permission(ADMIN_USER_MANAGEMENT_MANAGE)`（刪除與三種寫入）、`VIEW`（三種讀取） | 系統管理員的格固定開；平台成員 `403 PERMISSION_DENIED`。PRD「06 使用者管理」系統管理員 `R/C/E/D`，沒有超出                                                                |
| 4 附加條件         | `UserDeletionService`、`UserAdminService`、`UserInvitationService` 在鎖列重讀之後        | 帳號存在（`404`）、已刪除的處理（刪除回 `204`、其他寫入 `409`）、Seeder（`409`）、停用中才能刪（`409`）                                                                   |
| 欄位遮蔽           | `managed_user_data`、`account_change_data`                                               | 已刪除的帳號與操作者不回 `name`、`email`；任何回應都不回 `anonymized_at`、存放的改寫值、`google_*`、`hashed_password`、`credential_version`、`contact_info`、`avatar_url` |
| 測試集答案         | —                                                                                        | 這些端點只有系統管理員能到，不讀任務、資料集或答案；稽核登錄 `user.deleted` 沒有任何欄位                                                                                  |

## 交易邊界與 session

- 刪除只用 API 的 async session（`get_db`），`UserDeletionService` 一筆交易從 `lock` 到 `commit`，由它自己 commit 或 rollback（[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)）；`SessionService` 與各 repository 都不 commit
- 稽核寫入與稽核個資清除都在同一筆交易：`user.deleted` 寫不進去（`AuditEntryError`、flush 失敗）、清除被觸發器拒絕，整筆 rollback，帳號維持停用，06-01 §卡控機制「異動紀錄沒有留下 → 該次異動一併失敗」成立
- 不碰檔案系統：頭像實體檔由 worker 的同步 session 在每日 `reclaim_avatar_files` 回收（既有工作，一個候選一筆短交易）；API 與 worker 的 session 各自獨立，刪除交易只寫候選列
- 交易內沒有外部 I/O（不寄信、不連 Redis），鎖持有時間只有幾個 SQL
- 時鐘：`now` 只取一次，`anonymized_at`、`requested_at`、`revoked_at`、候選的 `detached_at` 與 `eligible_at`、`occurred_at` 都用它（[B13](../../../docs/development/rules/backend-agent-rules.mdx#b13-可測的時鐘)）

## 跨模組取用

- 讀寫的表全在 `account`（`users`、`account_session`、`account_password_token`、`account_email_change_request`、`account_avatar_reclaim_candidate`、`user_deletion_request`）與 `app/core/` 的 `audit_events`，和 `backend-modules.mdx` §預定模組與資料表歸屬 一致
- 稽核寫入走 `core.audit.AuditRecorder`，稽核個資清除走 `core.audit_retention` 的兩個敘述產生函式（[ADR-003 D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)）；權限檢查走 `core.authz.require_permission`（[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）
- 沒有呼叫其他業務模組的 service，**不加 `ignore_imports`**
- 之後 `task`、`dataset` 顯示已刪除的使用者時，經 `account` service 的公開函式取短碼（[ADR-003 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)），本 change 不先做，記在 `backend-modules.mdx` §已知限制

## 給使用者的介面說明

`app/core/` 這次有兩處異動：`audit_registry.AUDIT_ACTIONS` 多一筆 `user.deleted`（純資料登錄，介面不變），以及 `audit_retention` 新增 `personal_data_of_target`。

`personal_data_of_target(target_type: str, target_id: str, limit: int) -> Select[int]`：回傳「這個對象還留著個資的紀錄 ID」的 `SELECT`，條件 `target_type = :t AND target_id = :id AND pii_values IS NOT NULL`，依 `occurred_at`、`id` 由舊到新、`LIMIT :limit`，走既有索引 `(target_type, target_id, occurred_at)`。

| 項目               | 說明                                                                                                                                                                                                                                                                            |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 例外的分類         | 只有一種：`ValueError`（`target_type` 或 `target_id` 不是 1～64 字元、`limit` 不在 1～`MAX_BATCH_SIZE`），是呼叫端的程式錯誤，不是使用者可修正的拒絕，不轉成 `4xx`，讓它成為 `500`。函式不收 callback 或驗證器。執行敘述時的資料庫錯誤由呼叫端的 session 丟出，屬伺服器故障     |
| 同步或 async       | 純函式、同步、不做 I/O，只組敘述；呼叫端以自己的 `AsyncSession.execute` 或 worker 的 `Session.execute` 執行，兩種 session 都能用                                                                                                                                                |
| 失敗後誰負責       | 呼叫端：敘述在呼叫端的交易裡執行，失敗時由交易的擁有者 rollback；與 `clear_personal_data` 搭配時，同一筆交易內清到沒有為止，沒有部分完成需要另外清理。清除可重跑（已清的列不會再被選到）                                                                                        |
| 生命週期與執行邊界 | 回傳的 `Select` 是不可變的值，不綁 session、不綁 event loop，可以跨執行緒或在 API 與 worker 之間共用；每次呼叫產生新的敘述，沒有模組層級的狀態                                                                                                                                  |
| 下一個已知的呼叫者 | `account/repository/account_changes.py` 的 `AccountChangeRepository.clear_personal_data_of(user_id)`：在刪除的交易裡反覆以 `personal_data_of_target("user", str(user_id), MAX_BATCH_SIZE)` 取 `ids`，非空就執行 `clear_personal_data(ids)`，直到 `ids` 為空，回加總的受影響列數 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                         | 異動     | 摘要                                                                                                                                                                                                                                                                                   |
| :------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                  | 修改     | `account` 的端點加 `deleteUser`                                                                                                                                                                                                                                                        |
| §預定模組與資料表歸屬      | 修改     | `user_deletion_request` 歸 `account`，model 放 `models/deletion_requests.py`；逐表對照的註記不再把它列為歸屬未決                                                                                                                                                                       |
| §account 開頭段落          | 修改     | 使用者管理八個端點、帳號三種狀態、`UserDeletionService` 的一筆交易、已刪除帳號的讀與寫入擋下                                                                                                                                                                                           |
| §account 分層表            | 修改     | Router 加 `delete_user`；Repository 的 `ManagedUserRepository`、`AccountChangeRepository` 新方法與 `UserDeletionRequestRepository`、`clear_source_info_for_user`；Models 加 `UserDeletionRequest`、`anonymized_code`；Schemas 的三值 `AccountStatus`、`AccountStatusChange` 與回應欄位 |
| §account `service/` 檔案表 | 修改     | `session.py` 加 `erase_source_info`；`user_directory.py`、`user_admin.py`、`user_invitation.py` 的已刪除處理；新增 `user_deletion.py` 一列；`errors.py` 二十七 → 二十九個繼承 `AppError` 的錯誤                                                                                        |
| §account Class 圖          | 修改     | 加 `UserDeletionService`、`UserDeletionRequestRepository`、`UserDeletionRequest` 與新方法、依賴                                                                                                                                                                                        |
| §account 主要情境          | 新增     | 「刪除已停用的帳號」序列圖與同時刪除的說明                                                                                                                                                                                                                                             |
| §`core/` 各模組、§稽核紀錄 | 修改     | `audit_registry` 七個 `user.*` 動作；`audit_retention` 加 `personal_data_of_target`；動作登錄、清除個資兩列與 Class 圖                                                                                                                                                                 |
| §已知限制                  | 新增兩列 | 其他模組顯示已刪除的使用者；別的對象的紀錄帶著這個人的個資                                                                                                                                                                                                                             |
| §待決                      | 修改     | 第 2 列不再含 `user_deletion_request`                                                                                                                                                                                                                                                  |
| §決策紀錄                  | 新增一列 | 2026-12-06 帳號刪除（規劃，待實作後校正）                                                                                                                                                                                                                                              |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`（已同步，`pnpm check:er` 通過）

一個新的 Alembic revision，接在 `ca7b3831f63d` 之後。

| 表                                 | 異動     | 欄位／索引                                                                                                                                                                          | 波及的表（依字典 FK 與被參照）                                                                                                                                                                                                                                                    | Alembic migration 可逆                                                                                                                                                                                                                                                      | SQLite 與 PostgreSQL 的差異                                                                                                                                              |
| :--------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                            | 加欄     | `anonymized_code CHAR(6)`，可空、無預設；唯一索引 `ix_users_anonymized_code`（`mapped_column(unique=True, index=True)`）。不加 CHECK                                                | 被 `account_session`（RESTRICT）、`account_password_token`、`account_notification_preference`、`account_email_change_request`、`account_avatar_reclaim_candidate`（CASCADE）與 `audit_events.actor_user_id`（RESTRICT）參照；只加欄、不重建表，這些 FK 與 Seeder 觸發器都不受影響 | 可還原結構：`downgrade` 先刪索引，再以原生 `ALTER TABLE … DROP COLUMN` 刪欄（SQLite 3.35+，比照 `31d64e7c8477`，不用 `batch_alter_table`，免得重建 `users` 撞上 RESTRICT、CASCADE 刪掉子表、Seeder 觸發器消失）。資料有損：已配發的短碼遺失，已刪除帳號的匿名化本身不會還原 | `add_column` 與建索引在兩層都是原生 DDL。`CHAR(6)` 在 SQLite 是 TEXT affinity、不檢查長度，長度與字元集由應用層保證、測試在兩層各驗一次；唯一索引在兩層都允許多個 `NULL` |
| `users`                            | 寫入範圍 | 匿名化改寫 `name`、`email`、`contact_info`，清空 `avatar_url`、`google_subject`、`google_email`、`hashed_password`，`credential_version + 1`，寫 `anonymized_at`、`anonymized_code` | 同上；`google_subject` 唯一限制因此釋出                                                                                                                                                                                                                                           | 不涉及 DDL                                                                                                                                                                                                                                                                  | 條件式 `UPDATE` 兩層相同；鎖：PostgreSQL 鎖列，SQLite 鎖整個資料庫寫入                                                                                                   |
| `user_deletion_request`            | 新表     | `user_id UUID` PK（`pk_user_deletion_request`）、`requested_at`（`UtcDateTime`，NOT NULL）；**不對 `users` 加 FK**，沒有其他索引                                                    | 無 FK、無被參照                                                                                                                                                                                                                                                                   | 可還原：`downgrade` `DROP TABLE`；資料有損，刪除請求紀錄遺失                                                                                                                                                                                                                | 兩層都建（T2）。`Uuid` 在 SQLite 存成 32 字元字串、PostgreSQL 為 `uuid`；時間在 SQLite 由 `UtcDateTime` 存 UTC 文字、PostgreSQL 為 `timestamptz`                         |
| `account_session`                  | 寫入範圍 | 刪除時 `source_info` 清為 `NULL`，列保留                                                                                                                                            | —                                                                                                                                                                                                                                                                                 | 不涉及 DDL                                                                                                                                                                                                                                                                  | 相同                                                                                                                                                                     |
| `account_avatar_reclaim_candidate` | 寫入範圍 | 刪除時寫一列，`eligible_at = detached_at`                                                                                                                                           | —                                                                                                                                                                                                                                                                                 | 不涉及 DDL                                                                                                                                                                                                                                                                  | 沿用 `candidate_insert` 的 dialect 分支（`ON CONFLICT DO UPDATE`）                                                                                                       |
| `audit_events`                     | 寫入範圍 | 新動作 `user.deleted`（`pii_values` 為 `NULL`）；刪除時把 `target_type = 'user'`、目標是這個帳號的紀錄 `pii_values` 清成 `NULL`                                                     | —                                                                                                                                                                                                                                                                                 | 不涉及 DDL                                                                                                                                                                                                                                                                  | 兩層的只新增觸發器都已放行這一種更新（`ca7b3831f63d`）；`JSON` 在 SQLite 是文字、PostgreSQL 是 `json`，清除是設成 SQL `NULL`，兩層相同                                   |

升級不回填：目前沒有任何流程寫過 `anonymized_at`，升級時不會有已匿名化卻沒有短碼的列；讀取端遇到這種列時丟 `ValueError`（伺服器故障），不默默顯示空白。

## 既有 capability 要改寫的條文

依 context 以 `docs/specs/` 為準，下列既有 requirement 與已定案的規格 06-01（含 Q18～Q20）、01-01-S28 相反或不足，由 planner 寫成 MODIFIED（或 ADDED）delta：

| capability          | Requirement                             | 改成什麼                                                                                                                                                                                  |
| :------------------ | :-------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user-management`   | 找不到或已匿名化的帳號回 404            | 只有不存在回 `404`；已刪除的帳號可讀（單一帳號、異動紀錄 `200`），編輯、停用、啟用、重發回 `409 ACCOUNT_USER_DELETED`、不改；操作者已刪除時顯示「已刪除的使用者 #短碼」（不再照目前名稱） |
| `user-management`   | 列表涵蓋全平台帳號                      | 回應改十個欄位（加 `deletedCode`，`name`、`email` 可為 `null`）；狀態三種；已刪除只在「已刪除」篩選出現                                                                                   |
| `user-management`   | 依帳號狀態篩選                          | 選項加「已刪除」（`deleted`），「全部狀態」不含已刪除                                                                                                                                     |
| `user-management`   | 以關鍵字搜尋帳號                        | 關鍵字比對不到已刪除的帳號                                                                                                                                                                |
| `user-management`   | 每次帳號異動都寫入異動紀錄              | 六種 → 七種，加「刪除」（`deleted`，`changes` 為空），重複刪除不多記                                                                                                                      |
| `user-management`   | 其他異動不受清除影響                    | 四種 → 五種（加「刪除」）；「操作者名稱不受清除影響」的 Scenario 補上操作者已刪除時的顯示                                                                                                 |
| `user-management`   | 異動帳號須另具備管理權限才會被接受      | 端點清單加 `DELETE /api/v1/users/{userId}`                                                                                                                                                |
| `user-management`   | Seeder 管理員不能被停用、降級或移除保護 | 「刪除」經 `deleteUser` 回 `409 ACCOUNT_SEEDER_PROTECTED`                                                                                                                                 |
| `user-management`   | 窄螢幕仍可完成帳號管理                  | 加啟用與刪除                                                                                                                                                                              |
| `user-management`   | 新增                                    | 刪除已停用的帳號（含 Q18～Q20 的範圍、Google 解除、`204`、未停用 `409`）；交易中途失敗不留部分結果                                                                                        |
| `audit-log`         | 新增                                    | 帳號刪除時當下清除這個帳號的個資（06-02 §稽核事件與保存期限 第 4 條、06-02-S73），清除只換掉個資的既有保證不變                                                                            |
| `account-retention` | 頭像候選滿二十四小時後才可回收          | 加例外：帳號刪除寫入的候選立即到期，由下一次每日工作回收                                                                                                                                  |
| `account-login`     | Google 登入被拒一律同一句               | Scenario「匿名化的帳號用 Google 登入」的 WHEN 改成 01-01-S28 的新 Given：原本連結的帳號已被刪除、連結隨刪除解除                                                                           |

`login-session`、`auth-guard`、`password-reset`、`account-email-change`、`google-account-link` 對「已匿名化」的既有條文仍成立，不必改。

## 技術決定

原本列為技術待決的七項都已定案（T3、T5 與 M1、T2），本文照下表寫；沒有剩下的待決問題。

| #   | 項目                                                                                  | 定案內容                                                                                                                                                                                                                                                 | 依據                    | 影響                                                                                              |
| :-- | :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------- | :------------------------------------------------------------------------------------------------ |
| 1   | 對已刪除的帳號編輯、停用、啟用或重發（S72、S78～S80），含列表過時時的寫入             | 回 `409 ACCOUNT_USER_DELETED`，什麼都不寫、沒有異動紀錄、不寄信。後端訊息鍵 `account.user_deleted` 沿用核可文案「帳號已刪除」／`Account deleted`（A8 要求每個碼在目錄有訊息）；頁面不顯示它，改顯示既有 ER-13 加 ER-14、關閉對話框並重查列表，沒有新文案 | T3                      | 錯誤碼與 i18n 目錄；S72、S78～S80 的斷言                                                          |
| 2   | 頭像實體檔什麼時候刪                                                                  | 刪除的交易清掉 `avatar_url` 並寫一筆立即到期的回收候選，實體檔由下一次每日頭像工作刪除（最多晚一天）；不在請求內刪檔，維持「頭像實體檔只由每日維護工作回收」                                                                                             | T5                      | `account-retention` 一條 MODIFIED；S88 以 `avatar_url` 為空，加上執行一次每日工作後檔案不在來斷言 |
| 3   | `account_password_reset_request`、`account_registration_request` 可能存著原本的 Email | 不在刪除時處理：它們不連到帳號，保留最多一小時、每日清除                                                                                                                                                                                                 | T5                      | 無                                                                                                |
| 4   | 資料庫層拒絕匿名化 Seeder 管理員                                                      | 不加新觸發器：Seeder 永遠是啟用中，匿名化的條件式 `UPDATE` 要求停用且 `is_seeder = false`                                                                                                                                                                | T5                      | 無                                                                                                |
| 5   | `user_deletion_request` 的備份之外那一份、還原後重新套用的程序                        | 移交 #695；本 change 只在兩層建表與寫入                                                                                                                                                                                                                  | T2、T5                  | 字典 §待決 第 2 列；clarification 記移交                                                          |
| 6   | 06-01-S77                                                                             | 移交 #780                                                                                                                                                                                                                                                | M1、T5                  | clarification「移出本次的驗收標準」與 scenario-ledger                                             |
| 7   | 清除稽核個資的效能                                                                    | 每批至多 1000 筆、走 `(target_type, target_id, occurred_at)` 索引；目前每個帳號只有個位數到數十筆，不需另外處理                                                                                                                                          | 主 session 標為不需處理 | 無                                                                                                |

`system-analysis.md` 的待決問題處理方式：

| sa 待決                | 處理                                                                             |
| :--------------------- | :------------------------------------------------------------------------------- |
| 1 短碼怎麼產生         | T1 定案，本文 §短碼                                                              |
| 2 刪除請求紀錄的三件事 | T2 定案：兩層都建表；備份之外那一份與還原程序移交 #695（本文 §技術決定 第 5 列） |
| 3 S77                  | M1 定案，移交 #780                                                               |
| 4 個資範圍             | M2 定案，本文 `anonymize_if_deactivated` 與資料模型異動                          |
| 5 Google 連結          | M3 定案，`google_subject` 清空；`account-login` 一條 MODIFIED                    |
| 6 同時刪除的結果       | M4 定案，重讀已匿名化就回 `204`、不寫                                            |
| 需求矛盾 1、2          | 由 M3、M4 解掉                                                                   |
