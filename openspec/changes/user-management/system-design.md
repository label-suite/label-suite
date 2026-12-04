# System Design

本份把 `system-analysis.md` 的範圍（規格 06-01 整頁 S01～S61，加上 #724、#726、#727／#868、#720 五批移交）轉成後端藍圖。程式全部落在 `account` 模組（ADR-003 D14；`backend-modules.mdx` §預定模組與資料表歸屬 把 06-01 與它讀寫的 `users`、`account_password_token`、`account_email_change_request`、`account_session` 都歸 `account`），所以**沒有跨模組呼叫、不加任何 `ignore_imports`**。稽核寫入走 `app.core.audit` 的 `AuditRecorder`（D13），權限檢查走 `app.core.authz` 的 `require_permission`（ADR-004 D6）。

目錄分層照定案的 `app/modules/account/`，成功回應包 envelope、前綴 `/api/v1`；這三件不列待決。system-analysis 的待決 1（整頁）已由維護者 2026-12-04 定案；其餘待決中會影響後端的，各給一個設計提案與建議，列在 [§技術待決問題](#技術待決問題)，**以建議值設計**，並標出改了會動到哪裡。待決 2（S02 角色設定分頁）與待決 10（Ready gate 的畫面落差）只影響畫面與驗收，後端沒有對應的設計。

## 分層與類別

### 元件清單

標「既有」的直接沿用、不改簽章；標「新增」的是這次要寫的。新增前搜過的範圍寫在最後一欄（R1）。

| 層         | 元件                                                                                   | 新增／既有       | 職責                                                                                                                                                                                                                                                                                                                                                                                                          | 搜過什麼                                                                                                                                          |
| :--------- | :------------------------------------------------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| Router     | `router/users.py` 的 `UsersRouter`（七個 handler）                                     | 新增             | 只做 HTTP：取 `AccessGrant`、把 body／query 交給 service、組 envelope、`201` 加 `Location`；service 回報「這一台已被登出」時以 `SessionCookies.clear` 清三個登入 cookie                                                                                                                                                                                                                                       | `router/auth.py`、`router/profile.py` 已近 B11 上限，不併入；`router/__init__.py` 多 include 一個                                                 |
| Router     | `core.authz.require_permission`                                                        | 既有             | 授權第 1～3 步：`admin.user_management.view`（讀）、`admin.user_management.manage`（寫）                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                 |
| Router     | `core.cookies.SessionCookies.clear`                                                    | 既有             | 自己被停用或自己的 Email 被改時清 cookie                                                                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                 |
| Service    | `service/user_directory.py` 的 `UserDirectoryService`                                  | 新增             | 唯讀：帳號列表、單一帳號、單一帳號的異動紀錄；推導「設定密碼狀態」與「信未寄出」；不 commit                                                                                                                                                                                                                                                                                                                   | `ProfileService.get` 只讀本人且遮 Email，不適用                                                                                                   |
| Service    | `service/user_admin.py` 的 `UserAdminService`                                          | 新增             | 編輯（姓名、Email、系統角色）與停用、啟用；Seeder 與「至少保留一位啟用中的系統管理員」保護；同交易寫稽核；擁有交易；建構子注入 `clock`（B13），每次操作只取一次 `now`                                                                                                                                                                                                                                         | `EmailChangeVerificationService` 的換 Email 是本人流程、不寫稽核、不鎖管理員列，不共用                                                            |
| Service    | `service/user_invitation.py` 的 `UserInvitationService`                                | 新增             | 新增帳號與重發設定密碼信：產生受邀連結、當場寄（`send_now`）、沒有寄信服務時 `record_unsent_link`；擁有交易；建構子注入 `clock`（B13），每次操作只取一次 `now`                                                                                                                                                                                                                                                | `PasswordResetService` 是排入背景且不回報寄送結果，規格 06-01 要求寄不出就不建立，不能共用                                                        |
| Service    | `service/password_setup_mail.py` 的 `PasswordSetupMailComposer`、`PasswordSetupPolicy` | 新增             | 組設定密碼信（`kind` 為 `password_setup`）與連結；受邀連結有效期 24 小時                                                                                                                                                                                                                                                                                                                                      | 連結形式沿用 `PasswordResetMailComposer` 的 `/account/reset-password#token=…`（#724 D24），兩個 composer 共用同一個組連結的模組內函式，不複製字串 |
| Service    | `SessionService.revoke_all`                                                            | 既有             | 停用、改 Email 時撤銷全部登入狀態，不寫 `logged_out_at`（01-05-S38）                                                                                                                                                                                                                                                                                                                                          | —                                                                                                                                                 |
| Service    | `AccountPrincipalLoader`、`may_sign_in`                                                | 既有             | 每個請求依資料庫當下的角色、啟用狀態與 `credential_version` 判定（S06、S07、01-05-S11）                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                 |
| Entry      | `app.mail.MailService.send_now`、`record_unsent_link`                                  | 既有             | 當場寄一次並回報 `SENT`／`FAILED`／`NOT_CONFIGURED`；沒有寄信服務時把連結寫進專用 logger                                                                                                                                                                                                                                                                                                                      | email-celery-worker clarification Q1 已定 06-01 用當場寄                                                                                          |
| Repository | `repository/managed_users.py` 的 `ManagedUserRepository`                               | 新增             | 列表的搜尋、篩選、計數與排序；鎖住全部啟用中的系統管理員列；計數其餘啟用中的系統管理員；改姓名、角色、啟用狀態                                                                                                                                                                                                                                                                                                | `UserRepository`（`users.py`）只有單列查詢與憑證類寫入，再加列表會超過 B11，另開檔                                                                |
| Repository | `repository/account_changes.py` 的 `AccountChangeRepository`                           | 新增             | 讀 `audit_events` 中目標是這個帳號的列，左外連 `users` 取操作者姓名；分頁計數                                                                                                                                                                                                                                                                                                                                 | `core.audit` 不提供讀取（`backend-modules.mdx` §稽核紀錄「讀取」），依該節由讀的模組自己查                                                        |
| Repository | `UserRepository.get_by_email`、`lock`、`change_email_if_unchanged`、`add`              | 既有             | 單列讀、鎖列、換 Email 並把 `credential_version` 加一                                                                                                                                                                                                                                                                                                                                                         | —                                                                                                                                                 |
| Repository | `PasswordTokenRepository.add`、`invalidate_open_for_user`                              | 既有             | 寫受邀連結；停用、改 Email、重發時作廢未使用的連結（#724 T16）                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                                                 |
| Repository | `EmailChangeRequestRepository.delete_for_user`                                         | 既有             | 停用與改 Email 時取消待驗證的 Email 變更（01-04 Q34、S89）                                                                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                 |
| Model      | `User`、`AccountPasswordToken`、`AccountEmailChangeRequest`、`AccountSession`          | 既有             | 欄位不變；`users` 只加 Seeder 保護觸發器（見 [§資料模型異動](#資料模型異動)）                                                                                                                                                                                                                                                                                                                                 | —                                                                                                                                                 |
| Model      | `core.audit.AuditEvent`                                                                | 既有             | 只讀（列表）與經 `AuditRecorder` 新增                                                                                                                                                                                                                                                                                                                                                                         | —                                                                                                                                                 |
| Core       | `core.audit.AuditRecorder.record`、`AuditEntry`、`AuditActor.user`                     | 既有             | 同交易加稽核列；`actor_role` 記請求的 `Principal.role`，是這個請求開始時（授權當下、任何寫入之前）的系統角色快照，所以把自己降級時記 `super_admin`                                                                                                                                                                                                                                                            | —                                                                                                                                                 |
| Core       | `core.audit_registry.AUDIT_ACTIONS`                                                    | 修改（只加資料） | 登錄六個動作，Email、姓名標 `pii=True`                                                                                                                                                                                                                                                                                                                                                                        | 登錄目前是空的，本次是第一個呼叫端                                                                                                                |
| Core       | `core.openapi._IRREGULAR_SINGULARS`                                                    | 修改（只加資料） | 加 `"status": "status"`，讓 `PUT /api/v1/users/{userId}/account-status` 算成 `updateAccountStatus`（預設規則會去掉結尾的 `s` 變成 `updateAccountStatu`）                                                                                                                                                                                                                                                      | 常數的說明就是「規則算錯的字加一筆」；`preferences` 是前例                                                                                        |
| Core       | `core.schemas.PaginatedResponse`、`PaginationParams`、`Timestamp`                      | 既有             | 兩個列表端點的分頁與時間序列化                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                                                 |
| Schemas    | `schemas/users.py`                                                                     | 新增             | request：`UserCreateRequest`、`UserUpdateRequest`、`AccountStatusUpdateRequest`、`PasswordSetupMailRequest`；response：`ManagedUserData`、`CreatedUserData`、`UpdatedUserData`、`PasswordSetupMailData`、`AccountChangeData`、`AccountChangeActorData`、`AccountChangeFieldData`                                                                                                                              | 沿用 `schemas/fields.py` 的 `DisplayName`、`NormalizedEmail`，不另寫姓名與 Email 規則                                                             |
| Errors     | `service/errors.py` 加五個                                                             | 新增             | `UserEmailExistsError`（409）、`SetupMailFailedError`（503）、`SeederProtectedError`（409）、`LastAdminError`（409）、`SetupNotPendingError`（409）；沿用 `AccountUpdateConflictError`（409）與 `core.errors.NotFoundError`（404），兩者訊息不變。五個新碼各一個訊息鍵，`backend/app/i18n/{zh-TW,en}/messages.json` 的字面是維護者核可的 ER-01、ER-02、ER-05、ER-09、ER-12（對照表見 api-contract §共用約定） | 既有 `EmailInUseError` 的訊息與規格 06-01 的「Email 已存在」不同，見 T8                                                                           |

### 類別圖

只畫這次新增的類別與它們直接依賴的既有類別（標「既有」）；Model 只畫屬性，表間關聯以 ER 為準。

```mermaid
classDiagram
  direction LR
  class UsersRouter {
    <<router router/users.py>>
    +list_users(request, grant AccessGrant, service UserDirectoryService, q str | None, role SystemRole | None, status AccountStatus | None, limit int, offset int) ApiResponse~PaginatedResponse~ManagedUserData~~
    +get_user(request, user_id UUID, grant AccessGrant, service UserDirectoryService) ApiResponse~ManagedUserData~
    +create_user(request, response, body UserCreateRequest, grant AccessGrant, service UserInvitationService) ApiResponse~CreatedUserData~
    +update_user(request, response, user_id UUID, body UserUpdateRequest, grant AccessGrant, service UserAdminService) ApiResponse~UpdatedUserData~
    +update_account_status(request, response, user_id UUID, body AccountStatusUpdateRequest, grant AccessGrant, service UserAdminService) ApiResponse~UpdatedUserData~
    +create_password_setup_mail(request, response, user_id UUID, body PasswordSetupMailRequest, grant AccessGrant, service UserInvitationService) ApiResponse~PasswordSetupMailData~
    +list_account_changes(request, user_id UUID, query PaginationParams, grant AccessGrant, service UserDirectoryService) ApiResponse~PaginatedResponse~AccountChangeData~~
  }
  class require_permission {
    <<既有 core.authz>>
    +require_permission(key PermissionKey) Depends~AccessGrant~
  }
  class UserDirectoryService {
    <<service user_directory.py>>
    +__init__(db AsyncSession, *, mail_configured bool, users ManagedUserRepository optional, changes AccountChangeRepository optional)
    +list_users(*, keyword str | None, role str | None, status AccountStatus | None, limit int, offset int) PaginatedResponse~ManagedUserData~
    +get_user(user_id UUID) ManagedUserData
    +list_changes(user_id UUID, limit int, offset int) PaginatedResponse~AccountChangeData~
  }
  class UserAdminService {
    <<service user_admin.py>>
    +__init__(db AsyncSession, *, sessions SessionService, mail_configured bool, registry AuditRegistry optional, clock Clock optional, users UserRepository optional, managed ManagedUserRepository optional, tokens PasswordTokenRepository optional, email_changes EmailChangeRequestRepository optional)
    +update(principal Principal, user_id UUID, name str, email str, role SystemRole) UpdatedUserData
    +set_status(principal Principal, user_id UUID, *, active bool) UpdatedUserData
  }
  class UserInvitationService {
    <<service user_invitation.py>>
    +__init__(db AsyncSession, *, mail MailService, composer PasswordSetupMailComposer, policy PasswordSetupPolicy, registry AuditRegistry optional, clock Clock optional, users UserRepository optional, managed ManagedUserRepository optional, tokens PasswordTokenRepository optional, unsent_link Callable optional)
    +create(principal Principal, name str, email str, role SystemRole) CreatedUserData
    +resend(principal Principal, user_id UUID) PasswordSetupMailData
  }
  class PasswordSetupMailComposer {
    <<service password_setup_mail.py>>
    +link_for(raw_token str) str
    +setup(to str, name str, link str) MailMessage
  }
  class PasswordSetupPolicy {
    <<value object>>
    +link_ttl timedelta
    +expires_at(now datetime) datetime
  }
  class UserFilters {
    <<value object repository managed_users.py>>
    +keyword str | None
    +role SystemRole | None
    +active bool | None
  }
  class ManagedUserRepository {
    <<repository managed_users.py>>
    +search(filters UserFilters, limit int, offset int) list~User~
    +count(filters UserFilters) int
    +get(user_id UUID, *, fresh bool) User | None
    +lock_active_admins() int
    +count_active_admins(excluding UUID) int
    +set_name(user_id UUID, name str) bool
    +set_role(user_id UUID, role str) bool
    +deactivate_if_active(user_id UUID) bool
    +activate_if_inactive(user_id UUID) bool
  }
  class AccountChangeRepository {
    <<repository account_changes.py>>
    +page_for_user(user_id UUID, limit int, offset int) list~tuple~
    +count_for_user(user_id UUID) int
  }
  class UserRepository {
    <<既有 repository users.py>>
    +get_by_email(normalized str) User | None
    +lock(user_id UUID) bool
    +change_email_if_unchanged(user_id UUID, *, credential_version int, current_email str, new_email str) bool
    +add(user User) None
  }
  class PasswordTokenRepository {
    <<既有 repository passwords.py>>
    +add(row AccountPasswordToken) None
    +invalidate_open_for_user(user_id UUID, now datetime) int
  }
  class EmailChangeRequestRepository {
    <<既有 repository email_changes.py>>
    +delete_for_user(user_id UUID) int
  }
  class SessionService {
    <<既有 service session.py>>
    +revoke_all(user_id UUID, now datetime) int
  }
  class MailService {
    <<既有 entry app/mail>>
    +send_now(message MailMessage) MailOutcome
  }
  class record_unsent_link {
    <<既有 entry app/mail>>
    +record_unsent_link(kind str, link str) None
  }
  class AuditRecorder {
    <<既有 core.audit>>
    +record(session, entry AuditEntry) AuditEvent | None
  }
  class User {
    <<既有 model users>>
    +id UUID
    +email str
    +name str
    +role str
    +is_active bool
    +hashed_password str | None
    +google_subject str | None
    +credential_version int
    +is_seeder bool
    +anonymized_at datetime | None
    +created_at datetime
  }
  class AccountPasswordToken {
    <<既有 model account_password_token>>
    +id UUID
    +user_id UUID
    +purpose str
    +token_hash str
    +expires_at datetime
    +used_at datetime | None
    +invalidated_at datetime | None
  }
  class AuditEvent {
    <<既有 model audit_events>>
    +id int
    +actor_user_id UUID | None
    +actor_role str
    +action str
    +target_type str
    +target_id str
    +payload_summary dict
    +occurred_at datetime
  }
  UsersRouter --> require_permission : Depends
  UsersRouter --> UserDirectoryService : Depends
  UsersRouter --> UserAdminService : Depends
  UsersRouter --> UserInvitationService : Depends
  UserDirectoryService --> ManagedUserRepository
  UserDirectoryService --> AccountChangeRepository
  UserDirectoryService ..> UserFilters : 由 keyword、role、status 組成
  ManagedUserRepository ..> UserFilters
  UserAdminService --> UserRepository
  UserAdminService --> ManagedUserRepository
  UserAdminService --> PasswordTokenRepository : invalidate_open_for_user
  UserAdminService --> EmailChangeRequestRepository : delete_for_user
  UserAdminService --> SessionService : revoke_all
  UserAdminService --> AuditRecorder : 以 clock=lambda: now 建構
  UserInvitationService --> UserRepository
  UserInvitationService --> ManagedUserRepository : get
  UserInvitationService --> PasswordTokenRepository
  UserInvitationService --> PasswordSetupMailComposer
  UserInvitationService --> PasswordSetupPolicy
  UserInvitationService --> MailService : send_now
  UserInvitationService --> record_unsent_link : 沒有寄信服務時
  UserInvitationService --> AuditRecorder : 以 clock=lambda: now 建構
  ManagedUserRepository ..> User
  AccountChangeRepository ..> AuditEvent
  AccountChangeRepository ..> User : 操作者姓名
  PasswordTokenRepository ..> AccountPasswordToken
```

依賴工廠都在各自的 service 檔：`get_user_directory_service`、`get_user_admin_service`、`get_user_invitation_service`。`mail_configured` 由工廠從 `Settings.mail_configured()` 取，`MailService` 與 `PUBLIC_BASE_URL` 從 `app.state` 取（同 `get_registration_service`），service 本身不讀 `app.state`；時間照 B13：`UserAdminService` 與 `UserInvitationService` 在建構子收 keyword-only 的 `clock: Clock = utc_now`（`app.core.clock`），方法不收 `now`；每次操作開頭只呼叫一次 `now = self._clock()`，連結的 `created_at` 與 `expires_at`（`PasswordSetupPolicy.expires_at(now)`）、`invalidate_open_for_user`、`revoke_all` 的時間與稽核的 `occurred_at` 都用這一個值。稽核的 `occurred_at` 由 `AuditRecorder` 自己的 clock 取，所以 service 在該次操作以 `AuditRecorder(registry=self._registry, clock=lambda: now)` 建一個綁住這個 `now` 的 recorder（它除了登錄與時鐘沒有狀態），不改 `core.audit`；`registry` 預設 `AUDIT_REGISTRY`。測試注入固定時鐘即可控制到期、權杖與稽核時間。`UserDirectoryService` 不判斷時間（兩個推導值都不看時間），不收 `clock`。三個 service 都只從 `service/__init__.py` 匯出，router 只 import `service` 與 `schemas`（契約 `Routers do not use the data layer`）。

### 「設定密碼狀態」與「信未寄出」的推導

兩者都不存欄位（字典 §`account` 組不進表的推導值），在組 `ManagedUserData` 時推導；判斷能否重發時用同一個模組內函式 `password_setup_pending(user)`，不各寫一份。

| 推導值                                 | 判定（T2、T3 的建議值）                                      | 用在哪裡                                          |
| :------------------------------------- | :----------------------------------------------------------- | :------------------------------------------------ |
| `passwordSetupPending`（尚未設定密碼） | `hashed_password IS NULL AND google_subject IS NULL`         | 列上「重發設定密碼信」是否出現（S44）；重發的卡控 |
| `setupMailUnsent`（信未寄出）          | `passwordSetupPending AND is_active AND NOT mail_configured` | 列上「信未寄出」標記（S50）                       |

### 交易與寄信的順序

規格要求「寄不出去就不建立；重發不生效、不留紀錄」（S27、S47），而 B4 禁止在交易裡做外部呼叫。採**先寄後寫**（T1 的建議 B）：

1. 授權與唯讀檢查在請求的 session 上完成後，service 先 `rollback` 結束這段唯讀交易，不把 SQLite 的讀鎖帶進寄信期間
2. 在記憶體產生帳號識別碼（新增時）與連結權杖，組信，呼叫 `MailService.send_now`（worker thread、只試一次、逾時 10 秒）
3. `FAILED` → 丟 `SetupMailFailedError`（`503`），**什麼都沒寫**：新增時沒有帳號；重發時舊連結照常可用、沒有異動紀錄
4. `SENT` 或 `NOT_CONFIGURED` → 開新交易：寫帳號（新增時）或鎖列重讀並作廢舊連結（重發時）、寫 `invite` 連結、寫異動紀錄，一起 commit
5. `NOT_CONFIGURED` → commit **之後**才 `record_unsent_link("password_setup", link)`，印出的連結一定已存在

寄出後寫入失敗（例如同時有人新增同一個 Email）時，收件人拿到一條不存在的連結，打開只看到「連結無法使用」；殘餘風險與替代方案見 T1。

編輯、停用、啟用沒有外部呼叫，一筆交易做完。**停用、啟用，以及新角色是 `user` 的編輯，先鎖全部啟用中的系統管理員列、再鎖目標列、再重讀**；其餘編輯只鎖目標列。鎖列沿用既有的「對自己做一次 `UPDATE`」寫法：PostgreSQL 是列鎖，SQLite 是這個語句開的寫鎖；固定的先後順序避免兩個請求互等。SQLite 上後到的寫入者在 busy timeout（5 秒）內等前一個 commit，拿到寫鎖後照常重讀與判斷，所以 S41 的輸家在兩種資料庫都得到 `409 ACCOUNT_LAST_ADMIN`。寫入衝突（`core.db.is_write_conflict`，含 SQLite 等寫鎖超過 busy timeout）一律 rollback 後丟 `AccountUpdateConflictError`（`409`），不重試。

## 關鍵情境

參與者縮寫：`C` Client，`A` `require_permission`（core，內含 `get_current_principal` 與 `AccountPrincipalLoader`），`R` `UsersRouter` 的 handler，`S` 該情境的 service，`Q`、`U`、`P`、`E`、`H` 各 repository，`M` `MailService`，`L` `AuditRecorder`，`DB` 資料庫。每張圖都止於 Router 回傳回應；`401`、`403` 只在第一張與「被降級的系統管理員送出異動」畫出，其餘端點相同。

### Scenario: 列出所有帳號

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as list_users
  participant S as UserDirectoryService
  participant Q as ManagedUserRepository
  participant DB as 資料庫
  C->>A: GET /api/v1/users?q=&role=&status=&limit=20&offset=0
  alt cookie 不在、過期，或帳號已停用、憑證版本不符
    A-->>C: 401 AUTH_REQUIRED
  else 當下系統角色不是系統管理員（S05、S06）
    A-->>C: 403 PERMISSION_DENIED，不含任何帳號資料
  end
  A->>R: AccessGrant（admin.user_management.view）
  alt query 型別或範圍不合（limit 超過 100、role 或 status 不是列舉值）
    R-->>C: 422 VALIDATION_FAILED
  end
  R->>S: list_users(keyword=q, role, status, limit, offset)
  S->>Q: count(UserFilters)、search(UserFilters, limit, offset)
  Q->>DB: SELECT users WHERE anonymized_at IS NULL AND (lower(name) LIKE :kw OR email LIKE :kw) AND role AND is_active ORDER BY created_at DESC, id DESC LIMIT OFFSET
  DB-->>Q: 列（offset 不小於總數時為空）
  S->>S: 逐列推導 passwordSetupPending、setupMailUnsent，只放 allowlist 欄位
  S-->>R: PaginatedResponse~ManagedUserData~
  R-->>C: 200 envelope，data 為七欄分頁
```

關鍵字先去前後空白、`casefold`，`%`、`_`、`\` 以 `\` 跳脫後包成 `%kw%`（`ESCAPE '\'`）；Email 存的是正規化後的值，直接比對；姓名以 `lower()` 比對（兩種資料庫的差異見 T10）。本圖同時涵蓋 S10～S16 的查詢條件、分頁與排序。

### Scenario: 新增帳號成功

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as create_user
  participant S as UserInvitationService
  participant U as UserRepository
  participant P as PasswordTokenRepository
  participant M as MailService
  participant L as AuditRecorder
  participant DB as 資料庫
  C->>A: POST /api/v1/users {name, email, role}（帶 CSRF）
  A->>R: AccessGrant（admin.user_management.manage）
  alt 姓名空白或超過 100 字、Email 空白或超過 254 字或格式不符、role 不是兩個值之一、多了欄位
    R-->>C: 422 VALIDATION_FAILED（S21～S23、S25），什麼都不寫
  end
  R->>S: create(principal, name, email, role)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>U: get_by_email(正規化後的 Email)
  alt 已有帳號（大小寫不同也算）
    R-->>C: 409 ACCOUNT_USER_EMAIL_EXISTS（S26），不寄信
  end
  S->>DB: rollback（結束唯讀交易）
  S->>S: 產生帳號 id 與連結權杖，組設定密碼信
  S->>M: send_now(信)
  M-->>S: SENT
  S->>U: add(User：啟用、hashed_password 為空)
  S->>P: add(invite 連結，expires_at = now + 24h，只存雜湊)
  S->>L: record(user.created：after 含 name、email、role、is_active；details.delivery = sent)
  S->>DB: commit
  alt Email 唯一限制撞到（同時有另一個新增）
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_USER_EMAIL_EXISTS（信已寄出、連結不存在，見 T1）
  end
  S-->>R: CreatedUserData（user、setupMail = sent）
  R-->>C: 201 envelope，Location: /api/v1/users/{id}；回應沒有連結
```

### Scenario: 新增時郵件服務無法寄信

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_user
  participant S as UserInvitationService
  participant U as UserRepository
  participant M as MailService
  participant DB as 資料庫
  C->>R: POST /api/v1/users（已通過授權與欄位驗證）
  R->>S: create(...)
  S->>U: get_by_email → 沒有
  S->>DB: rollback（唯讀交易）
  S->>M: send_now(信)
  M-->>S: FAILED（寄信服務拒絕、逾時、連線錯誤；只試一次）
  S-->>R: SetupMailFailedError
  R-->>C: 503 ACCOUNT_SETUP_MAIL_FAILED；資料庫沒有任何寫入，列表沒有這個帳號
```

### Scenario: 沒有設定寄信服務時新增帳號

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_user
  participant S as UserInvitationService
  participant U as UserRepository
  participant P as PasswordTokenRepository
  participant M as MailService
  participant L as AuditRecorder
  participant K as record_unsent_link
  participant DB as 資料庫
  C->>R: POST /api/v1/users（已通過授權與欄位驗證）
  R->>S: create(...)
  S->>U: get_by_email → 沒有
  S->>DB: rollback（唯讀交易）
  S->>M: send_now(信)
  M-->>S: NOT_CONFIGURED（不碰寄信服務，不產生信件識別碼）
  S->>U: add(User)
  S->>P: add(invite 連結)
  S->>L: record(user.created，details.delivery = not_configured)
  S->>DB: commit
  S->>K: record_unsent_link("password_setup", 連結)（commit 之後，只進專用 logger）
  S-->>R: CreatedUserData（setupMail = not_configured，user.setupMailUnsent = true）
  R-->>C: 201 envelope；回應與異動紀錄都沒有連結
```

### Scenario: 修改登入中帳號的 Email

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as update_user
  participant S as UserAdminService
  participant U as UserRepository
  participant P as PasswordTokenRepository
  participant E as EmailChangeRequestRepository
  participant SS as SessionService
  participant L as AuditRecorder
  participant DB as 資料庫
  C->>A: PUT /api/v1/users/{userId} {name, email, role}
  A->>R: AccessGrant（admin.user_management.manage）
  R->>S: update(principal, user_id, name, email, role)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>U: lock(user_id)（新的 role 是 user 時先 ManagedUserRepository.lock_active_admins）
  alt 帳號不存在或已匿名化
    R-->>C: 404 NOT_FOUND
  end
  S->>U: ManagedUserRepository.get(user_id, fresh=True)、get_by_email(新 Email)
  alt 另一個帳號已在用
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_USER_EMAIL_EXISTS，帳號不變
  end
  S->>U: change_email_if_unchanged(credential_version, 舊 Email, 新 Email)（credential_version 加一）
  S->>SS: revoke_all(user_id, now)（不寫 logged_out_at）
  S->>P: invalidate_open_for_user(user_id, now)
  S->>E: delete_for_user(user_id)（01-04-S89）
  S->>L: record(user.updated：email 的前後值，姓名有改時一併)
  S->>DB: commit
  S-->>R: UpdatedUserData（this_device_signed_out = 目標是操作者自己）
  opt 目標是操作者自己（T5）
    R->>R: SessionCookies.clear(response)
  end
  R-->>C: 200 envelope，data 為 user 與 thisDeviceSignedOut
```

B 的下一個請求因登入狀態已撤銷、`credential_version` 不符而在 `AccountPrincipalLoader` 被擋成 `401`（S31、01-05-S18）。同一次儲存也改了系統角色時，同一筆交易再寫一筆 `user.role_changed`（共兩筆）。

### Scenario: 降級最後一位系統管理員

```mermaid
sequenceDiagram
  participant C as Client
  participant R as update_user
  participant S as UserAdminService
  participant Q as ManagedUserRepository
  participant U as UserRepository
  participant L as AuditRecorder
  participant DB as 資料庫
  C->>R: PUT /api/v1/users/{userId}（role = user；已通過授權）
  R->>S: update(...)
  S->>Q: lock_active_admins()
  Q->>DB: UPDATE users SET updated_at = updated_at WHERE role = 'super_admin' AND is_active AND anonymized_at IS NULL
  S->>U: lock(user_id)；ManagedUserRepository.get(user_id, fresh=True)
  alt 目標是 Seeder 管理員（S33）
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_SEEDER_PROTECTED，系統角色不變
  end
  S->>Q: count_active_admins(excluding = user_id)
  alt 目標啟用中，且其餘啟用中的系統管理員為 0（S34）
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_LAST_ADMIN，系統角色不變
  end
  S->>Q: set_role(user_id, user)
  S->>L: record(user.role_changed)
  S->>DB: commit
  R-->>C: 200 envelope
```

### Scenario: 停用登入中的帳號

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as update_account_status
  participant S as UserAdminService
  participant Q as ManagedUserRepository
  participant U as UserRepository
  participant P as PasswordTokenRepository
  participant E as EmailChangeRequestRepository
  participant SS as SessionService
  participant L as AuditRecorder
  participant DB as 資料庫
  C->>A: PUT /api/v1/users/{userId}/account-status {status: inactive}
  A->>R: AccessGrant（admin.user_management.manage）
  R->>S: set_status(principal, user_id, active=False)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>Q: lock_active_admins()
  S->>U: lock(user_id)；ManagedUserRepository.get(user_id, fresh=True)
  alt 不存在或已匿名化
    R-->>C: 404 NOT_FOUND
  else Seeder 管理員（S38）
    R-->>C: 409 ACCOUNT_SEEDER_PROTECTED
  else 已經是停用
    R-->>C: 200，什麼都不寫（值沒變不留紀錄）
  end
  S->>Q: count_active_admins(excluding = user_id)（目標是系統管理員時）
  alt 其餘為 0（S40）
    R-->>C: 409 ACCOUNT_LAST_ADMIN
  end
  S->>Q: deactivate_if_active(user_id)（is_active = false，credential_version 加一）
  S->>SS: revoke_all(user_id, now)（不寫 logged_out_at，01-05-S38）
  S->>P: invalidate_open_for_user(user_id, now)
  S->>E: delete_for_user(user_id)（01-04 Q34）
  S->>L: record(user.deactivated：is_active true → false)
  S->>DB: commit
  S-->>R: UpdatedUserData
  R-->>C: 200 envelope；B 的下一次操作被擋成 401，重新登入與 Google 登入都不成功（01-05-S11）
```

### Scenario: 兩位系統管理員同時停用對方

```mermaid
sequenceDiagram
  participant X as A 的請求（停用 B）
  participant Y as B 的請求（停用 A）
  participant DB as 資料庫
  X->>DB: lock_active_admins（鎖住 A、B 兩列）
  Y->>DB: lock_active_admins（等 X）
  X->>DB: count_active_admins(excluding B) = 1；停用 B、revoke_all、稽核、commit
  alt PostgreSQL
    DB-->>Y: 取得鎖；UPDATE 重新評估條件後只剩 A 一列
  else SQLite
    DB-->>Y: X commit 後取得寫鎖（等待上限是 busy timeout 5 秒）
  end
  Y->>DB: count_active_admins(excluding A) = 0 → rollback
  Y-->>Y: 409 ACCOUNT_LAST_ADMIN（兩種資料庫相同）
  opt 等寫鎖超過 busy timeout（只有 SQLite 會發生）
    DB-->>Y: SQLITE_BUSY（is_write_conflict）
    Y-->>Y: rollback，409 ACCOUNT_UPDATE_CONFLICT
  end
  Note over X,Y: 只有一個成功，平台仍有一位啟用中的系統管理員（S41）
```

### Scenario: 確認停用自己

```mermaid
sequenceDiagram
  participant C as Client（操作者自己）
  participant R as update_account_status
  participant S as UserAdminService
  participant DB as 資料庫
  C->>R: PUT /api/v1/users/{自己的 id}/account-status {status: inactive}（已通過授權）
  R->>S: set_status(principal, principal.user_id, active=False)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>DB: 與「停用登入中的帳號」相同：鎖、Seeder 與最後一位的保護、停用、revoke_all、作廢連結、取消待驗證 Email、稽核、commit
  alt 違反保護規則
    R-->>C: 409 ACCOUNT_SEEDER_PROTECTED 或 ACCOUNT_LAST_ADMIN，帳號維持啟用
  end
  S-->>R: UpdatedUserData（this_device_signed_out = true）
  R->>R: SessionCookies.clear(response)
  R-->>C: 200 envelope，thisDeviceSignedOut = true
```

### Scenario: 啟用停用中的帳號

```mermaid
sequenceDiagram
  participant C as Client
  participant R as update_account_status
  participant S as UserAdminService
  participant Q as ManagedUserRepository
  participant U as UserRepository
  participant L as AuditRecorder
  participant DB as 資料庫
  C->>R: PUT /api/v1/users/{userId}/account-status {status: active}（已通過授權）
  R->>S: set_status(principal, user_id, active=True)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>Q: lock_active_admins()
  S->>U: lock(user_id)；ManagedUserRepository.get(user_id, fresh=True)
  alt 不存在或已匿名化
    R-->>C: 404 NOT_FOUND
  else 已經是啟用
    R-->>C: 200，什麼都不寫
  end
  S->>Q: activate_if_inactive(user_id)
  S->>L: record(user.activated：is_active false → true)
  S->>DB: commit
  R-->>C: 200 envelope；停用時撤銷的登入狀態不恢復
```

### Scenario: 重發設定密碼信成功

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as create_password_setup_mail
  participant S as UserInvitationService
  participant U as UserRepository
  participant P as PasswordTokenRepository
  participant M as MailService
  participant L as AuditRecorder
  participant K as record_unsent_link
  participant DB as 資料庫
  C->>A: POST /api/v1/users/{userId}/password-setup-mails {}
  A->>R: AccessGrant（admin.user_management.manage）
  R->>S: resend(principal, user_id)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>U: ManagedUserRepository.get(user_id)，記下當下的 Email
  alt 不存在或已匿名化
    R-->>C: 404 NOT_FOUND
  else 已設定密碼，或停用中（T3）
    R-->>C: 409 ACCOUNT_SETUP_NOT_PENDING，什麼都不寫
  end
  S->>DB: rollback（唯讀交易）
  S->>S: 產生新權杖，組信
  S->>M: send_now(信)
  M-->>S: SENT 或 NOT_CONFIGURED（FAILED 見下一張）
  S->>U: lock(user_id)；ManagedUserRepository.get(user_id, fresh=True)
  alt 這段時間內已設定密碼、被停用，或 Email 被改掉（和寄出的收件地址不同）
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_SETUP_NOT_PENDING，什麼都不寫（舊連結照常、沒有新連結、沒有紀錄）
  end
  S->>P: invalidate_open_for_user(user_id, now)（舊連結作廢，S46）
  S->>P: add(新的 invite 連結，24h)
  S->>L: record(user.setup_mail_resent，details.delivery)
  S->>DB: commit
  opt NOT_CONFIGURED（S49）
    S->>K: record_unsent_link("password_setup", 連結)
  end
  S-->>R: PasswordSetupMailData（setupMail = sent 或 not_configured）
  R-->>C: 201 envelope，Location: /api/v1/users/{userId}
```

### Scenario: 重發時郵件服務無法寄信

```mermaid
sequenceDiagram
  participant C as Client
  participant R as create_password_setup_mail
  participant S as UserInvitationService
  participant U as UserRepository
  participant M as MailService
  participant DB as 資料庫
  C->>R: POST /api/v1/users/{userId}/password-setup-mails（已通過授權）
  R->>S: resend(...)
  S->>U: ManagedUserRepository.get → 尚未設定密碼、啟用中
  S->>DB: rollback（唯讀交易）
  S->>M: send_now(信)
  M-->>S: FAILED
  S-->>R: SetupMailFailedError
  R-->>C: 503 ACCOUNT_SETUP_MAIL_FAILED；舊連結沒有作廢、沒有新連結、沒有異動紀錄（S47）
```

### Scenario: 只看到目標帳號的紀錄

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as list_account_changes
  participant S as UserDirectoryService
  participant Q as ManagedUserRepository
  participant H as AccountChangeRepository
  participant DB as 資料庫
  C->>A: GET /api/v1/users/{userId}/account-changes?limit=&offset=
  A->>R: AccessGrant（admin.user_management.view）
  R->>S: list_changes(user_id, limit, offset)
  S->>Q: 確認帳號存在且未匿名化
  alt 不存在
    R-->>C: 404 NOT_FOUND
  end
  S->>H: count_for_user、page_for_user
  H->>DB: SELECT audit_events LEFT JOIN users（操作者）WHERE target_type = 'user' AND target_id = :id AND action IN（六個）ORDER BY occurred_at DESC, id DESC
  S->>S: 只取 payload_summary.changes 的登錄欄位，is_active 轉成 status；不帶 request_id、actor_role、details
  S-->>R: PaginatedResponse~AccountChangeData~（沒有紀錄時 items 為空，S58）
  R-->>C: 200 envelope；時間以 UTC ISO 8601 回傳，前端依裝置時區顯示（S57）
```

### Scenario: 紀錄寫入失敗

```mermaid
sequenceDiagram
  participant R as update_account_status
  participant S as UserAdminService
  participant L as AuditRecorder
  participant DB as 資料庫
  R->>S: set_status(principal, B, active=False)
  S->>S: now = self._clock()（這次操作唯一的現在時間）
  S->>DB: 鎖、停用、revoke_all、作廢連結、取消待驗證 Email（都還沒 commit）
  S->>L: record(user.deactivated)
  alt AuditEntryError（程式錯誤）
    L-->>S: 丟出，什麼都沒 add
  else audit_events 在 flush 或 commit 失敗
    DB-->>S: 例外
  end
  S-->>R: 例外往外拋（不接住、不轉成 4xx）
  Note over R,DB: get_db rollback，停用、撤銷、作廢一起回復；UnhandledExceptionMiddleware 回 500 INTERNAL_ERROR，B 維持啟用（S53）
```

### Scenario: 被降級的系統管理員送出異動

```mermaid
sequenceDiagram
  participant C as Client（A，原本是系統管理員）
  participant A as require_permission（core）
  participant P as AccountPrincipalLoader
  participant DB as 資料庫
  C->>A: PUT /api/v1/users/{B}/account-status（A 的 access token 仍在效期內）
  A->>P: load(claims)
  P->>DB: SELECT account_session JOIN users
  P-->>A: Principal（role 取自資料庫，現在是 user）
  A->>DB: 讀矩陣格 user × admin.user_management.manage（固定關）
  A-->>C: 403 PERMISSION_DENIED；handler 沒有執行，B 維持啟用（S07）
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                               | 異動 | 摘要                                                                                                                                                                                                                                                                                                  |
| :------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                        | 修改 | `account` 列的端點加上使用者管理的七個 operationId                                                                                                                                                                                                                                                    |
| §預定模組與資料表歸屬            | 修改 | `account` 列的現況拿掉「06-01 的使用者管理頁面尚未實作」                                                                                                                                                                                                                                              |
| §account                         | 修改 | 開頭補使用者管理一段（七個端點、兩個權限鍵、三個 service 的分工、先寄後寫、鎖的順序）；分層表的 Router、Repository、Schemas 列加新檔；`service/` 檔案表加 `user_directory.py`、`user_admin.py`、`user_invitation.py`、`password_setup_mail.py` 四列，`errors.py` 列加五個錯誤；Class 圖加新類別與依賴 |
| §account §主要情境               | 新增 | 「新增帳號成功」與「停用登入中的帳號」兩張 Sequence 圖                                                                                                                                                                                                                                                |
| §稽核紀錄                        | 修改 | 「動作登錄」列補上目前登錄的六個 `user.*` 動作與呼叫端                                                                                                                                                                                                                                                |
| §OpenAPI 匯出與 operationId 檢查 | 修改 | 單數化的不規則表加 `status`                                                                                                                                                                                                                                                                           |
| §背景工作與寄信                  | 修改 | 消費者加上 `UserInvitationService`：當場寄、只在沒有寄信服務時 `record_unsent_link`、寄不出回報呼叫端                                                                                                                                                                                                 |
| §已知限制                        | 修改 | 平台層正式端點那一列補上使用者管理；新增一列「寄出後寫入失敗留下無效連結」                                                                                                                                                                                                                            |
| §決策紀錄                        | 新增 | 一列記本次的分層、三個 service 的切分與先寄後寫                                                                                                                                                                                                                                                       |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

沒有新表、新欄位、新索引；只在 `users` 加 Seeder 保護的觸發器（既有 capability `user-management`「SQLite 與 PostgreSQL 都 MUST 在資料庫層阻擋」，字典原本就把這層保護留給 06-01 的 change），並把字典 `users` 的「寫入者」改成與 06-01 一致（system-analysis §需求矛盾 第 5 列）。`audit_events` 只新增列，結構不變。`pnpm check:er` 已在改完字典與 ER 後跑過。

| 表             | 異動                                                         | 欄位／索引                                                                                                                                                                                                                        | 波及的表（依字典 FK 與被參照）                                                                                                                                              | Alembic migration 可逆                                             | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                                     |
| :------------- | :----------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`        | 新增觸發器（新 revision，`down_revision` 為 `bf7c320e6b58`） | 不動欄位與索引。擋三件事：Seeder 列的 `is_active` 改成 false、`role` 改成 `super_admin` 以外；任何列以 `UPDATE` 改變 `is_seeder`（兩個方向都擋，只能由初始化指令以 `INSERT` 寫入）；`DELETE` Seeder 列                            | 不改任何 FK；參照 `users` 的 `account_session`、`account_password_token`、`account_email_change_request`、`audit_events` 等不受影響，觸發器只看 `users` 自己的 `OLD`／`NEW` | 可逆：`downgrade` drop 觸發器（PostgreSQL 另 drop 函式），資料不變 | PostgreSQL 一個 `plpgsql` 函式加 `BEFORE UPDATE OR DELETE` 列觸發器，`RAISE EXCEPTION … USING ERRCODE = 'restrict_violation'`；SQLite 三個帶 `WHEN` 的 `BEFORE UPDATE`／`BEFORE DELETE` 觸發器，`RAISE(ABORT, …)`。兩者都被 SQLAlchemy 包成 `IntegrityError`；寫法比照 `audit_events` 的只新增觸發器。SQLite 加觸發器不必重建表 |
| `users`        | 字典說明修改                                                 | `is_seeder` 的「鍵／限制」補上觸發器；「寫入者」改為系統管理員改 `name`、`email`、`role`、`is_active`（06-01），`email` 的例外加上 06-01 的編輯                                                                                   | —                                                                                                                                                                           | —                                                                  | —                                                                                                                                                                                                                                                                                                                               |
| `audit_events` | 只新增列                                                     | 結構不變；新增 `user.created`、`user.updated`、`user.role_changed`、`user.deactivated`、`user.activated`、`user.setup_mail_resent` 六種 `action`，`target_type` 為 `user`；讀取走既有索引 `(target_type, target_id, occurred_at)` | —                                                                                                                                                                           | 不需 migration                                                     | 無                                                                                                                                                                                                                                                                                                                              |

列表的排序 `created_at DESC, id DESC` 與搜尋不加索引：帳號數是平台人數的量級，全表掃描可接受；量變大時再加 `users (created_at, id)`，記在 T10。

## 給使用者的介面說明

本次只改 `app/core/` 兩個檔案的資料，介面一行不改：`backend/app/core/openapi.py` 的 `_IRREGULAR_SINGULARS` 加 `"status": "status"`（只影響資源名最後一個字是 `status` 的路由；目前沒有其他路由用到，既有 operationId 不變，由既有的 operationId 唯一性測試與 OpenAPI 匯出的 drift 檢查把關）；`backend/app/core/audit_registry.py` 的 `AUDIT_ACTIONS` 加六筆 `AuditActionSpec`，`AuditRecorder`、`AuditRegistry`、`AuditEntry` 不變。以下五項是稽核登錄的部分。

| 動作                     | `kind`   | `task_scope` | 登錄欄位（`pii`、字串上限、列舉）                                                                                                             |
| :----------------------- | :------- | :----------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| `user.created`           | `change` | `forbidden`  | `name`（pii，100）、`email`（pii，254）、`role`（`user`／`super_admin`）、`is_active`；`delivery`（`sent`／`not_configured`，只放 `details`） |
| `user.updated`           | `change` | `forbidden`  | `name`（pii，100）、`email`（pii，254）                                                                                                       |
| `user.role_changed`      | `change` | `forbidden`  | `role`（`user`／`super_admin`）                                                                                                               |
| `user.deactivated`       | `change` | `forbidden`  | `is_active`                                                                                                                                   |
| `user.activated`         | `change` | `forbidden`  | `is_active`                                                                                                                                   |
| `user.setup_mail_resent` | `event`  | `forbidden`  | `delivery`（`sent`／`not_configured`）                                                                                                        |

- **例外的歸類**：`AuditEntryError` 一律是呼叫端的程式錯誤（漏登錄欄位、角色不是系統角色之類），不是使用者可修正的拒絕；`UserAdminService` 與 `UserInvitationService` 不接住它，由 `get_db` rollback、`UnhandledExceptionMiddleware` 回 `500 INTERNAL_ERROR`，業務異動一起回復（S53）。使用者可能超出的長度（姓名 100、Email 254）先在 request schema 擋成 `422`，合法請求不會觸發 `invalid_value`。登錄本身不合規則時 import 就丟 `ValueError`，app 起不來
- **同步或 async**：`record` 是同步、不做 I/O 的函式，在 async service 裡直接呼叫，不 `await`
- **重試與清理**：失敗由呼叫端的交易 rollback 清掉，不重試；寄信發生在寫入之前，所以稽核失敗時唯一的殘留是已寄出的信（見 T1）
- **生命週期與執行邊界**：登錄是 import 時建好的唯讀物件，可跨請求與 worker 共用；`AuditRecorder` 由 service 在每次操作以 `AuditRecorder(registry=…, clock=lambda: now)` 建立，綁住該次操作唯一的 `now`（B13），只活在這次操作、不跨請求；`AuditEvent` 加進請求的 `AsyncSession`，不跨 session
- **操作者快照**：`AuditActor.user(principal.user_id, principal.role)` 的 `role` 取自請求的 `Principal`，也就是 `AccountPrincipalLoader` 在授權當下從資料庫讀到、任何寫入之前的系統角色；service 不在寫入後重讀操作者。所以系統管理員把自己降為平台成員時，那筆 `user.role_changed` 的 `actor_role` 是 `super_admin`
- **下一個已知呼叫者**：06-02 角色設定（#729）以同樣方式登錄自己的動作並在自己的 service 呼叫 `record`，本次的六筆不影響它；#934 的去識別化以 `AUDIT_REGISTRY.pii_fields("user.created")`、`pii_fields("user.updated")` 取得要清的 `name`、`email`

## 權限檢查點

| 檢查                        | 在哪一層                                                                  | 內容                                                                                                                                                                                                                                                                                                                                                                                      |
| :-------------------------- | :------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第 1 步：登入者與帳號狀態   | `require_permission` → `get_current_principal` → `AccountPrincipalLoader` | httpOnly cookie 的 access token；登入狀態未撤銷、未過期，帳號啟用、未匿名化、`credential_version` 相同。停用與改 Email 讓被改的人下一個請求在這一步被擋成 `401`                                                                                                                                                                                                                           |
| 第 2 步：系統角色           | 同上                                                                      | `Principal.role` 取自資料庫，不看 JWT 的 `role`；本頁沒有任務成員身分                                                                                                                                                                                                                                                                                                                     |
| 第 3 步：權限鍵與矩陣格     | `require_permission`（`Authorizer` 讀 `admin` 的矩陣）                    | 讀（`listUsers`、`getUser`、`listAccountChanges`）用 `admin.user_management.view`；寫（`createUser`、`updateUser`、`updateAccountStatus`、`createPasswordSetupMail`）用 `admin.user_management.manage`。兩格對系統管理員固定開、對平台成員固定關（06-02 §固定格不能改），平台成員一律 `403 PERMISSION_DENIED`；與 PRD「06 使用者管理」系統管理員 `R/C/E`、平台成員 `—` 相同，**沒有超出** |
| 第 4 步：操作本身的附加條件 | `UserAdminService`、`UserInvitationService`（交易內、鎖列之後重讀）       | 目標存在且未匿名化（否則 `404`）；Seeder 管理員不能停用、降級（`409`）；停用或降級後至少保留一位啟用中的系統管理員（`409`）；只有尚未設定密碼且啟用中的帳號能重發（`409`）。能進本頁的人本來就看得到每個帳號，這幾條不是「看不看得到」，所以用 `409` 而不是 `404`                                                                                                                         |
| Seeder 保護的最後一層       | 資料庫觸發器                                                              | 繞過 API 的直接寫入也擋（S38、S39）。API 本身沒有刪除帳號與改 Seeder 標記的路徑：`/api/v1/users/{userId}` 沒有 `DELETE`（`405`），`isSeeder` 出現在 body 時被 `extra="forbid"` 擋成 `422`                                                                                                                                                                                                 |

**欄位遮蔽**（回應是明列欄位的 allowlist，不回 ORM）：

| 回應                                       | 系統管理員看得到                                                                                                     | 任何角色都不回                                                                                                                         |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| `ManagedUserData`                          | `id`、`name`、完整 `email`、`role`、`status`、`createdAt`、`isSeeder`、`passwordSetupPending`、`setupMailUnsent`     | `hashed_password`、`google_subject`、`google_email`、`credential_version`、`contact_info`、`avatar_url`、`anonymized_at`、`updated_at` |
| `AccountChangeData`                        | `id`、`occurredAt`、`action`、操作者的 `id` 與目前的 `name`、`changes`（`name`、`email`、`role`、`status` 的前後值） | `request_id`、`actor_role`、`details`（含 `delivery`）、任何連結或權杖                                                                 |
| `CreatedUserData`、`PasswordSetupMailData` | 新帳號、`setupMail`（`sent`／`not_configured`）                                                                      | 設定密碼連結與權杖（§卡控機制 第 11 條）                                                                                               |

平台成員在第 3 步就被擋下，拿不到上表任何一欄。

**測試集答案**：本頁的資料是帳號與帳號的異動紀錄，不經過任何任務、資料集或標記資料；回應與稽核摘要都沒有標準答案或測試集辨識資訊，稽核登錄的欄位名另經 `FORBIDDEN_FIELD_FRAGMENTS` 檢查。標記員是平台成員，在第 3 步就被擋，碰不到本頁任何端點。Hard Rule 5 也沒有交集：系統角色只有兩種，與任務類型無關。

## 技術待決問題

T1～T7、T9 延續 system-analysis 的待決 6、3、4、5、7、8、9、11，**只提方案與建議，需求面由 clarification 定**；其餘是設計本身的問題。本份與 `api-contract.md` 以「建議」欄的值設計。

| #                | 問題                                                                      | 方案                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 建議                                                                                                                                                                                                                                                                                                                               | 改了會動到                                                                                                                |
| :--------------- | :------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| T1（SA 待決 6）  | 「設定密碼信寄不出去」以什麼為準、寄信與寫入的順序                        | **A 交易開著時當場寄，寄成功才 commit**：B4 明文禁止在交易裡做外部呼叫，SQLite 上整個資料庫的寫入會被擋最多 10 秒，否決。**B 先寄後寫**：唯讀檢查後結束交易、`send_now`，`FAILED` 什麼都不寫，`SENT`／`NOT_CONFIGURED` 才開交易寫帳號、連結、紀錄；殘餘風險是寄出後寫入失敗（同時新增同一個 Email、資料庫故障），收件人拿到一條不存在的連結，打開只看到「連結無法使用」。**C 先寫後寄再補償**：寄不出時刪掉帳號與連結，但 `audit_events` 只能新增，「新增」紀錄刪不掉，違反 S27「列表沒有該帳號」的一致性與 S47「異動紀錄沒有新增」，否決 | **B**。「寄不出去」＝`send_now` 回 `FAILED`（寄信服務拒絕、逾時 10 秒、連線錯誤、`429`／`5xx`，只試一次、不重試），回 `503 ACCOUNT_SETUP_MAIL_FAILED`。email-celery-worker clarification Q1 已定 06-01 用當場寄；B4 禁止「把寄完信再 commit 當成預設做法」，這裡是規格要求的例外，請 clarification 確認，由 planner 寫進 design.md | `UserInvitationService` 的順序、`503` 錯誤碼、S27／S47 的驗收前提（以寄信服務替身回 `503`）；新增與重發的回應最慢約 10 秒 |
| T2（SA 待決 3）  | 只用 Google 登入、沒有本地密碼的帳號算不算「尚未設定密碼」                | **a** 只看 `hashed_password IS NULL`（#724 D19）：連結過 Google 的帳號都會出現「重發」，沒有寄信服務時還會標「信未寄出」。**b** `hashed_password IS NULL AND google_subject IS NULL`：受邀後用 Google 登入而自動連結的人也不再算在等連結                                                                                                                                                                                                                                                                                                  | **b**：規格說標記是「讓系統管理員找得到哪些人在等連結」，已能用 Google 登入的人沒有在等                                                                                                                                                                                                                                            | `password_setup_pending` 一個函式與 S44、S50 的測試資料；api-contract 欄位不變                                            |
| T3（SA 待決 4）  | 停用中、尚未設定密碼的帳號能不能重發、要不要標「信未寄出」                | **a** 照常重發：產生一條使用時必定被擋的連結並留紀錄。**b** 後端擋下（`409 ACCOUNT_SETUP_NOT_PENDING`），列上不出現重發，也不標「信未寄出」                                                                                                                                                                                                                                                                                                                                                                                               | **b**：停用時已作廢連結（#724 移交），對停用帳號重發沒有用途                                                                                                                                                                                                                                                                       | `resend` 的卡控、`setupMailUnsent` 的推導；ui-design 的列操作條件                                                         |
| T4（SA 待決 5）  | 系統管理員改了受邀者的 Email 之後，要不要自動寄新的設定密碼信             | **a** 只作廢舊連結，由管理員自己按「重發」。**b** 同一次儲存自動重發：編輯也要先寄後寫、寄不出時整個編輯失敗，並多一筆「重發」紀錄                                                                                                                                                                                                                                                                                                                                                                                                        | **a**：編輯維持一筆交易、不碰寄信；前端可在儲存成功後對尚未設定密碼的帳號提示可以重發（文案屬 ui-ux）                                                                                                                                                                                                                              | 若選 b：`update` 要照 T1 的順序、多一個 `503`、`UpdatedUserData` 多 `setupMail`，且要以 spec-writing 回寫 06-01           |
| T5（SA 待決 7）  | 系統管理員改了**自己**的 Email、或把自己降為平台成員                      | 改自己 Email：**a** 回應清 cookie 並回 `thisDeviceSignedOut: true`，前端回登入頁（與 01-05 §四種改動 第 2 條「操作者現在這一台也要回到登入頁」一致）；**b** 不清，等下一個請求 `401`。降級自己：後端不需特別處理，下一個請求 `403`，前端導向儀表板                                                                                                                                                                                                                                                                                        | 改 Email 選 **a**；降級自己照現況                                                                                                                                                                                                                                                                                                  | `update_user` 是否清 cookie；ui-design 的落點與提示                                                                       |
| T6（SA 待決 8）  | 已匿名化的帳號在本頁怎麼處理                                              | **a** 列表排除、單一帳號的端點一律 `404`、最後一位系統管理員的計數不算它；異動紀錄的操作者顯示 `users.name` 目前的值（匿名化時已改寫成「已刪除的使用者」）。**b** 列出並顯示成獨立狀態、禁止所有操作。**c** 交給觸發匿名化的 issue，本次完全不處理                                                                                                                                                                                                                                                                                        | **a**：目前沒有任何功能會匿名化帳號，a 只多一個 `anonymized_at IS NULL` 條件；日後要列出時是新增欄位，不是破壞性變更                                                                                                                                                                                                               | `ManagedUserRepository` 的查詢條件、`404` 的範圍；若選 b，`ManagedUserData` 的 `status` 多一個值                          |
| T7（SA 待決 9）  | 設定密碼信的語言與內容                                                    | 比照 01-02 Q16 與 01-03 的重設信：中英雙語、繁中在前，`kind` 為 `password_setup`；內容只有收件人姓名、平台名稱、一條連結、24 小時內有效且只能用一次；不寫帳號狀態與系統角色                                                                                                                                                                                                                                                                                                                                                               | 照方案；字面由 ui-ux 或 clarification 定稿                                                                                                                                                                                                                                                                                         | `PasswordSetupMailComposer` 的字面；acceptance 驗信的依據                                                                 |
| T8               | 重複 Email 的錯誤碼與訊息                                                 | **a** 沿用 `ACCOUNT_EMAIL_IN_USE`：訊息是「這個電子郵件已被使用，請換一個」，與 06-01 S26 的「Email 已存在」不同，而 A8 不准前端改寫後端訊息。**b** 新碼 `ACCOUNT_USER_EMAIL_EXISTS`（`409`），zh-TW「Email 已存在」、en「Email already exists」                                                                                                                                                                                                                                                                                          | **b**；01-05-S31「顯示這個 Email 已被使用」沒有加引號、是轉述，與 b 的語意相同                                                                                                                                                                                                                                                     | `error-codes.mdx`、i18n 目錄兩個鍵                                                                                        |
| T9（SA 待決 11） | 最後一位系統管理員的三條（S34、S40、S41）在有 Seeder 管理員的平台造不出來 | 測試資料不建 Seeder 管理員，只建一或兩位一般系統管理員；後端的計數不看 `is_seeder`，兩種資料都能測                                                                                                                                                                                                                                                                                                                                                                                                                                        | 以沒有 Seeder 的測試資料驗，acceptance 寫明前提                                                                                                                                                                                                                                                                                    | tasks 的測試資料準備                                                                                                      |
| T10              | 搜尋與列表在兩種資料庫的差異與效能                                        | 姓名比對用 `lower()`：PostgreSQL 依 Unicode 轉小寫，SQLite 的 `lower()` 只轉 ASCII，含大寫非 ASCII 字母（如 `Ä`）的姓名在 SQLite 上不分大小寫會失效；中文姓名沒有大小寫，不受影響。Email 存的是正規化後的值，兩邊結果相同。不加索引                                                                                                                                                                                                                                                                                                       | 接受差異；整合測試在兩種資料庫都用 ASCII 與中文案例；量大時加 `users (created_at, id)` 索引                                                                                                                                                                                                                                        | 若要求兩邊完全相同，要新增正規化後的搜尋欄（字典與 migration 都要改）                                                     |
| T11              | 保護規則的拒絕訊息沒有規格字面                                            | `ACCOUNT_SEEDER_PROTECTED`、`ACCOUNT_LAST_ADMIN`、`ACCOUNT_SETUP_NOT_PENDING`、`ACCOUNT_SETUP_MAIL_FAILED` 中，只有最後一個有規格字面（「設定密碼信寄送失敗」）；S38 的「說明原因」是畫面上的按鈕說明                                                                                                                                                                                                                                                                                                                                     | 暫訂 zh-TW「Seeder 管理員不能被停用或降級」「平台至少要保留一位啟用中的系統管理員」「這個帳號目前不需要設定密碼信」，由 clarification 或 ui-ux 定稿                                                                                                                                                                                | i18n 目錄                                                                                                                 |
| T12              | 異動紀錄面板要分頁還是一次全拿                                            | 規格寫「列出這個帳號的所有紀錄」，A3 規定列表端點一律 offset 分頁                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 端點照 A3（預設 20、上限 100）；前端以 `limit=100` 讀，捲到底再讀下一頁，呈現由 ui-ux 決定                                                                                                                                                                                                                                         | ui-design 的面板狀態                                                                                                      |
| T13              | 寫入衝突的回應                                                            | S41 的輸家在兩種資料庫都拿到 `409 ACCOUNT_LAST_ADMIN`：SQLite 上它在寫鎖等前一個 commit（busy timeout 5 秒，`core.db.SQLITE_BUSY_TIMEOUT_SECONDS`），PostgreSQL 上等列鎖，取得後重讀計數為 0。只有在 SQLite 上等寫鎖超過 busy timeout 時才回 `409 ACCOUNT_UPDATE_CONFLICT`（訊息沿用全站「平台暫時沒有回應，請稍後再試。」）；兩者都只有一個成功                                                                                                                                                                                          | 接受；不自動重試，避免把衝突放大                                                                                                                                                                                                                                                                                                   | 無                                                                                                                        |
