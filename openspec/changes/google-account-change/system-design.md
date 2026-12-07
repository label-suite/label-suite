# System Design

本 change 讓已連結 Google、而且有本地密碼的帳號在個人設定把連結的 Google 帳號換成另一個；第一次連結（含登入頁的自動連結）與更換都寫一筆稽核紀錄；更換成功後寄一封通知信到平台登入用的 Email。全部落在 `account` 模組，另在 `app/core/audit_registry.py` 加兩筆動作登錄；沒有跨業務模組的呼叫，沒有 schema 異動。

業務脈絡以 `system-analysis.md` 為準。它的待決問題都已定案，本文照定案寫，不再列成待決：

| 代號             | 定案內容                                                                                                                                                                                | 本文落在哪                                                                                                                     |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| sa 第 1 題       | 舊的 Google 帳號 Email 剛好是另一個還沒連結 Google 的帳號 Email、且 Google 回報已驗證 → 照 01-01 的一般規則自動連結那個帳號；01-04 第 13 條的「立刻不能登入」限定為不能再登入原本的帳號 | §關鍵情境「更換 Google 帳號後舊的不能登入」；§技術決定 D10（不記被換掉的 Google 帳號，登入程式不改條件）                       |
| sa 第 2 題       | 平台沒有記下目前的 Google Email 時，更換紀錄的「之前」留空；「之後」與通知信一定有值                                                                                                    | §技術決定 D4（`recorded_email`）；§關鍵情境「更換 Google 帳號後所有裝置重新登入」                                              |
| sa 第 3 題       | 通知信的更換時間固定用台北時間，標「UTC+8」                                                                                                                                             | §技術決定 D8                                                                                                                   |
| sa 第 4 題（T1） | 通知信走帳號模組其他通知信的既有寄信機制；「不重寄」指寄送失敗之後不另外補寄                                                                                                            | §技術決定 D6；§關鍵情境「通知信寄不出去時更換照樣生效」                                                                        |
| sa 第 5、6 題    | 規格流程圖補更換路徑、ADR-004 D5 整段改寫                                                                                                                                               | 不屬後端設計；ADR 由 `technical-writer` 依 tasks 改，本文不動 ADR                                                              |
| sa 第 7 題       | 平台沒有記下 Email 時，「更換 Google 帳號」放在「已連結」那一行旁邊，沒有本地密碼的提示放在它下方                                                                                       | 畫面版面屬 `ui-design.md`；後端只需既有 `ProfileData` 的 `hasPassword`、`googleLinked`、`googleEmail`（可為 `null`），回應不變 |

## 元件清單

「沿用」是 `app/core/` 或 `account` 既有、這次不改的元件；「修改」與「新增」是這次要動的。

| 層         | 元件                                                                                                                                                 | 狀態               | 職責                                                                                                                                                                                                                            |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Router     | `account/router/google_link.py`（新檔）的 `create_google_link_change_authorization`                                                                  | 新增               | `POST /api/v1/google-link-change-authorizations`，掛 `REQUIRE_EDIT`，呼叫 `GoogleAccountChangeService.begin`，設流程 cookie，回 `200` 與授權網址                                                                                |
| Router     | 同檔的 `create_google_link_change`                                                                                                                   | 新增               | `POST /api/v1/google-link-changes`，掛 `REQUIRE_EDIT`，呼叫 `complete`；成功回 `204`、清三個登入 cookie 與流程 cookie，把 `GoogleChangeNotice` 交給 `BackgroundTasks` 執行 `notify`；三種失敗只清流程 cookie（`response_hook`） |
| Router     | `create_google_link_authorization`、`create_google_link`                                                                                             | 搬移               | 從 `router/profile.py` 原封搬到 `router/google_link.py`，簽章、路徑與 operationId 不變；`profile.py` 加兩個 handler 會超過 400 行（B11），連結與更換放同一檔                                                                    |
| Router     | `router/__init__.py`                                                                                                                                 | 修改               | 多 include 一個 `google_link` 的 `APIRouter`                                                                                                                                                                                    |
| 授權       | `core.authz.require_permission(PermissionKey.ACCOUNT_PROFILE_EDIT)`（`profile.py` 的 `REQUIRE_EDIT`）                                                | 沿用               | 授權第 1～3 步；這個鍵對到 PRD「01 帳號」的 `E (o)`                                                                                                                                                                             |
| CSRF       | `core.csrf.CsrfMiddleware`                                                                                                                           | 沿用               | 兩個新端點不進放行清單，帶 access cookie 的 `POST` 照預設驗                                                                                                                                                                     |
| Cookie     | `core.cookies.SessionCookies`（`set_oidc_flow`、`read_oidc_flow`、`clear_oidc_flow`、`clear`）                                                       | 沿用               | 流程 cookie `__Host-ls_oidc` 與三個登入 cookie                                                                                                                                                                                  |
| Service    | `account/service/google_change.py`（新檔）的 `GoogleAccountChangeService`、`GoogleChangeNotice`、`get_google_account_change_service`                 | 新增               | `begin`、`complete`、`notify`，見 §關鍵情境；依賴工廠從 `app.state` 取 `mail_service`                                                                                                                                           |
| Service    | `account/service/google_change_mail.py`（新檔）的 `GoogleChangeMailComposer`、`format_change_time`、`MAIL_KIND`                                      | 新增               | 只組信，不寄；見 §技術決定 D8                                                                                                                                                                                                   |
| Service    | `account/service/google_audit.py`（新檔）的 `GOOGLE_LINKED_ACTION`、`GOOGLE_CHANGED_ACTION`、`google_link_entry`                                     | 新增               | 三個 service 共用的稽核紀錄組法，見 §技術決定 D3                                                                                                                                                                                |
| Service    | `GoogleOidcFlow`、`GoogleFlowResult`、`GoogleFlowIntent`、`CHANGE_STATE_PREFIX`                                                                      | 修改               | 用途多一種 `change`（綁定必填、`state` 以 `change.` 開頭）；結果多 `recorded_email`                                                                                                                                             |
| Service    | `GoogleLinkService.complete`                                                                                                                         | 修改               | 條件式 `UPDATE` 成功之後、commit 之前寫 `user.google_linked`；建構子多 `registry`                                                                                                                                               |
| Service    | `GoogleLoginService.complete`、`_account_for`                                                                                                        | 修改               | 自動連結時，在 `SessionService.start` 之後、commit 之前寫 `user.google_linked`；`_account_for` 回傳是否剛連結；建構子多 `registry`                                                                                              |
| Service    | `ReauthLimitService.verify_current_password`                                                                                                         | 沿用               | 現有密碼與合計嘗試次數，更換與連結、改密碼、換 Email 共用同一個計數                                                                                                                                                             |
| Service    | `SessionService.revoke_all`、`session.lock_for_sign_in`、`session.may_sign_in`                                                                       | 沿用               | 撤銷全部登入狀態；鎖列重讀（帳號刪除時建立的寫法）                                                                                                                                                                              |
| Service    | `service/profile.py` 的 `mask_email`                                                                                                                 | 沿用               | 通知信裡的新 Google Email 與 §個人資料 同一種遮法                                                                                                                                                                               |
| Service    | `service/errors.py` 的 `GoogleChangeFailedError`、`GoogleAccountUnchangedError`                                                                      | 新增               | `400`、`409`，碼見 `api-contract.md`                                                                                                                                                                                            |
| Service    | `AccountUpdateConflictError`、`GoogleUnavailableError`、`CurrentPasswordInvalidError`、`ReauthLimitedError`、`core.auth.AuthenticationRequiredError` | 沿用               | 寫入衝突、部署沒有 Google、現有密碼錯、嘗試次數已滿、帳號在授權之後消失                                                                                                                                                         |
| Repository | `UserRepository.get_by_id`、`get_by_google_subject`、`lock_if_credentials_unchanged`、`link_google_if_unchanged`                                     | 沿用               | 讀、鎖列、第一次連結的條件式寫入；更換的寫入在鎖住之後改 ORM 屬性，不新增 repository 方法                                                                                                                                       |
| Repository | `EmailChangeRequestRepository.delete_for_user`                                                                                                       | 沿用               | 取消待驗證的 Email 變更                                                                                                                                                                                                         |
| Model      | `User`（`google_subject`、`google_email`、`hashed_password`、`credential_version`）                                                                  | 沿用               | 欄位不變                                                                                                                                                                                                                        |
| Schema     | `schemas/profile.py` 的 `GoogleLinkChangeAuthorizationRequest`、`GoogleLinkChangeRequest`                                                            | 新增               | 見 `api-contract.md`                                                                                                                                                                                                            |
| Schema     | `GoogleAuthorizationData`、`ProfileData`                                                                                                             | 沿用               | 開始更換回同一個形狀；個人資料不加欄位                                                                                                                                                                                          |
| core       | `core.audit.AuditRecorder`、`AuditEntry`、`AuditActor.user`                                                                                          | 沿用               | 寫兩種新動作                                                                                                                                                                                                                    |
| core       | `core.audit_registry.AUDIT_ACTIONS`                                                                                                                  | 修改（加兩筆登錄） | `user.google_linked`、`user.google_changed`，見 §技術決定 D3                                                                                                                                                                    |
| core       | `core.audit_retention`（13 個月清除、`personal_data_of_target`）                                                                                     | 沿用               | 兩種新動作的對象是 `user` 與帳號 ID，Email 標 `pii`，刪除帳號時當下清除、否則 13 個月後清除，不必改                                                                                                                             |
| 寄信       | `app.mail.MailService.enqueue`、`MailQueueUnavailableError`、`DispatchStatus`                                                                        | 沿用               | 通知信排進既有的 `send_mail` 工作；暫時失敗的有限重試屬既有機制                                                                                                                                                                 |
| 讀稽核     | `account/repository/account_changes.py` 的 `ACCOUNT_CHANGE_ACTIONS`                                                                                  | 沿用、**不得加入** | 使用者管理的異動紀錄只讀七種動作，兩種新動作不在其中（01-04-S168）                                                                                                                                                              |

新增共用寫法前搜過的地方（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- 台北時間：搜過 `backend/app`（`Asia/Taipei`、`UTC+8`、`zoneinfo`、`timezone(timedelta`），沒有任何時區換算；只有這封信用，放在 `google_change_mail.py`，不進 `core`
- 遮 Email：沿用 `service/profile.py` 的 `mask_email`，不另寫
- 稽核紀錄組法：搜過 `user_admin.py`、`user_invitation.py`、`user_deletion.py`，它們各自在檔內組 `AuditEntry`；這次有三個 service 寫同兩種動作，所以抽到模組內的 `google_audit.py`，不進 `core`
- 鎖列重讀：沿用 `session.lock_for_sign_in`（`UserRepository.lock_if_credentials_unchanged` 加重讀），不另寫鎖
- 通知信寄送：沿用 `PasswordResetService.deliver` 的做法（回應送出之後以 `BackgroundTasks` 排一次、排不進只記 log），不另寫寄送路徑

## 分層與類別

Router 只依賴 Service 與 Schema；Service 擁有交易並呼叫 Repository、`core` 與 `app.mail`；Model 只畫這次讀寫到的屬性，表間關聯以 ER 為準。

```mermaid
classDiagram
  direction LR
  class GoogleLinkRouter {
    <<router router/google_link.py>>
    +create_google_link_authorization(request, response, body GoogleLinkAuthorizationRequest, grant AccessGrant, service GoogleLinkService) ApiResponse~GoogleAuthorizationData~
    +create_google_link(request, body GoogleLinkRequest, grant AccessGrant, service GoogleLinkService) Response
    +create_google_link_change_authorization(request, response, body GoogleLinkChangeAuthorizationRequest, grant AccessGrant, service GoogleAccountChangeService) ApiResponse~GoogleAuthorizationData~
    +create_google_link_change(request, background BackgroundTasks, body GoogleLinkChangeRequest, grant AccessGrant, service GoogleAccountChangeService) Response
  }
  class GoogleLinkChangeAuthorizationRequest {
    <<schema>>
    +current_password CurrentPassword
  }
  class GoogleLinkChangeRequest {
    <<schema>>
    +code str
    +state str
  }
  class GoogleAccountChangeService {
    <<service google_change.py>>
    +__init__(db AsyncSession, *, flow GoogleOidcFlow, sessions SessionService, reauth ReauthLimitService, composer GoogleChangeMailComposer, mail MailService, users UserRepository | None, email_changes EmailChangeRequestRepository | None, registry AuditRegistry = AUDIT_REGISTRY)
    +begin(principal Principal, current_password str) GoogleAuthorization
    +complete(principal Principal, code str, state str, flow_cookie str | None, now datetime) GoogleChangeNotice
    +notify(notice GoogleChangeNotice) None
  }
  class GoogleChangeNotice {
    <<dataclass frozen>>
    +to str
    +new_google_email str
    +changed_at datetime
  }
  class GoogleChangeMailComposer {
    <<service google_change_mail.py>>
    +notice(to str, new_google_email str, changed_at datetime) MailMessage
  }
  class google_audit {
    <<module google_audit.py>>
    +GOOGLE_LINKED_ACTION str
    +GOOGLE_CHANGED_ACTION str
    +google_link_entry(action str, user_id UUID, role str, previous str | None, new str) AuditEntry
  }
  class GoogleLinkService {
    <<service google_link.py 修改>>
    +__init__(db AsyncSession, *, flow GoogleOidcFlow, sessions SessionService, reauth ReauthLimitService, users UserRepository | None, email_changes EmailChangeRequestRepository | None, registry AuditRegistry = AUDIT_REGISTRY)
    +begin(principal Principal, current_password str | None) GoogleAuthorization
    +complete(principal Principal, code str, state str, flow_cookie str | None, now datetime) None
  }
  class GoogleLoginService {
    <<service google.py 修改>>
    +__init__(db AsyncSession, sessions SessionService, flow GoogleOidcFlow, *, email_changes EmailChangeRequestRepository | None, users UserRepository | None, registry AuditRegistry = AUDIT_REGISTRY)
    +complete(code str, state str, flow_cookie str | None, source SourceInfo, now datetime) IssuedSession
    -_account_for(result GoogleFlowResult, now datetime) tuple
  }
  class GoogleOidcFlow {
    <<service google_flow.py 修改>>
    +enabled bool
    +begin(intent GoogleFlowIntent, binding GoogleFlowBinding | None) GoogleAuthorization
    +identify(code str, state str, flow_cookie str | None, intent GoogleFlowIntent, *, binding GoogleFlowBinding | None) GoogleFlowResult
  }
  class GoogleFlowResult {
    <<dataclass frozen 修改>>
    +identity GoogleIdentity
    +binding GoogleFlowBinding | None
    +display_email str | None
    +recorded_email str
  }
  class ReauthLimitService {
    <<service 沿用>>
    +verify_current_password(principal Principal, hashed_password str, supplied str | None) None
  }
  class SessionService {
    <<service 沿用>>
    +revoke_all(user_id UUID, now datetime) int
    +start(user User, source SourceInfo, now datetime) IssuedSession
  }
  class session_helpers {
    <<module session.py 沿用>>
    +may_sign_in(user User) bool
    +lock_for_sign_in(users UserRepository, user User) User | None
  }
  class UserRepository {
    <<repository 沿用>>
    +get_by_id(user_id UUID, *, fresh bool) User | None
    +get_by_google_subject(subject str) User | None
    +lock_if_credentials_unchanged(user_id UUID, credentials Credentials) bool
    +link_google_if_unchanged(user_id UUID, *, credential_version int, subject str, google_email str | None) bool
  }
  class EmailChangeRequestRepository {
    <<repository 沿用>>
    +delete_for_user(user_id UUID) int
  }
  class AuditRecorder {
    <<core audit.py 沿用>>
    +record(session, entry AuditEntry) AuditEvent | None
  }
  class MailService {
    <<entry app/mail 沿用>>
    +enqueue(message MailMessage) MailDispatch
  }
  class User {
    <<model 沿用>>
    +id UUID
    +email str
    +role str
    +hashed_password str | None
    +google_subject str | None
    +google_email str | None
    +credential_version int
    +is_active bool
    +anonymized_at datetime | None
  }
  class AuditEvent {
    <<model core 沿用>>
    +actor_user_id UUID | None
    +actor_role str
    +action str
    +target_type str
    +target_id str
    +payload_summary dict
    +pii_values dict | None
    +occurred_at datetime
  }
  class GoogleChangeFailedError {
    <<AppError 400>>
  }
  class GoogleAccountUnchangedError {
    <<AppError 409>>
  }
  GoogleLinkRouter ..> GoogleLinkChangeAuthorizationRequest
  GoogleLinkRouter ..> GoogleLinkChangeRequest
  GoogleLinkRouter --> GoogleLinkService : Depends
  GoogleLinkRouter --> GoogleAccountChangeService : Depends
  GoogleAccountChangeService --> GoogleOidcFlow : 用途 change
  GoogleAccountChangeService --> ReauthLimitService
  GoogleAccountChangeService --> UserRepository
  GoogleAccountChangeService --> session_helpers : may_sign_in、lock_for_sign_in
  GoogleAccountChangeService --> SessionService : revoke_all
  GoogleAccountChangeService --> EmailChangeRequestRepository : delete_for_user
  GoogleAccountChangeService --> google_audit
  GoogleAccountChangeService --> AuditRecorder : 以 clock=lambda: now 建構
  GoogleAccountChangeService --> GoogleChangeMailComposer
  GoogleAccountChangeService --> MailService : enqueue，commit 之後
  GoogleAccountChangeService ..> GoogleChangeNotice
  GoogleAccountChangeService ..> GoogleChangeFailedError
  GoogleAccountChangeService ..> GoogleAccountUnchangedError
  GoogleLinkService --> google_audit
  GoogleLinkService --> AuditRecorder : 以 clock=lambda: now 建構
  GoogleLoginService --> google_audit
  GoogleLoginService --> AuditRecorder : 自動連結時，以 clock=lambda: now 建構
  GoogleOidcFlow ..> GoogleFlowResult
  google_audit ..> AuditRecorder : 組 AuditEntry
  UserRepository ..> User
  AuditRecorder ..> AuditEvent
```

`router/google_link.py` 從 `router/profile.py` import `REQUIRE_EDIT`（同一層），不 import `app.mail`（import-linter 的「Routers do not import the mail entry」）；寄信只在 service 裡發生。

## 狀態轉換

一個帳號的 Google 連結與本地密碼的組合，只列本 change 動到的轉換；刪除帳號（`anonymized_at`）屬既有的 06-01 流程，不在圖上。

```mermaid
stateDiagram-v2
  [*] --> 未連結有密碼
  [*] --> 未連結無密碼
  未連結有密碼 --> 已連結無密碼 : 第一次連結（個人設定或登入頁自動連結）／清本地密碼、寫 user.google_linked
  未連結無密碼 --> 已連結無密碼 : 第一次連結／寫 user.google_linked
  已連結無密碼 --> 已連結有密碼 : 補設密碼（既有）
  已連結有密碼 --> 已連結有密碼 : 更換成另一個 Google 帳號／保留本地密碼、寫 user.google_changed、寄通知信
  已連結有密碼 --> 已連結有密碼 : 選到目前連結的那一個／什麼都不寫
  已連結無密碼 --> 已連結無密碼 : 要求更換／拒絕（400），不前往 Google
```

「未連結無密碼」只在受邀還沒設定密碼的帳號出現，那些帳號登入不了個人設定，第一次連結只會經登入頁的自動連結發生。

## 關鍵情境

本次範圍的驗收標準（含規格 PR #965 補上的 01-04-S170～S173、01-01-S56）的後端落點。只有畫面差異、沒有後端分支的列不畫序列圖：

| 驗收標準                                                  | 後端落點                                                                                                                                                                                                                                                                                                   |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01-04-S64、S136～S139、S141、S144、S161、S162、S167、S169 | 只有畫面；資料都來自既有 `getCurrentProfile` 的 `hasPassword`、`googleLinked`、`googleEmail`（S141 的補設密碼是既有 `updateCurrentPassword`）                                                                                                                                                              |
| 01-04-S140                                                | 「沒有本地密碼時繞過畫面要求更換被拒」                                                                                                                                                                                                                                                                     |
| 01-04-S142、S143                                          | 「更換前現有密碼錯誤」（S143 是同一張圖的 `429` 分支）                                                                                                                                                                                                                                                     |
| 01-04-S147、S146、S148、S149、S150、S163、S165、01-05-S57 | 「更換 Google 帳號後所有裝置重新登入」：同一筆交易的改寫、保留密碼、取消待驗證的 Email 變更、不碰設定密碼連結、不看 Google Email、寫 `user.google_changed`                                                                                                                                                 |
| 01-04-S151、S152、S153                                    | 「通知信寄不出去時更換照樣生效」（S151 寄出、S152 沒有寄信服務都是同一張圖的分支）                                                                                                                                                                                                                         |
| 01-04-S154、S155                                          | 「選了目前連結的 Google 帳號」                                                                                                                                                                                                                                                                             |
| 01-04-S156、S159、S160、S166                              | 在 Google 那一側取消時回程頁不呼叫後端（沒有 `code`），什麼都不寫；前端依 `state` 的 `change.` 前綴回到個人設定。驗證不通過的那一半見下一列                                                                                                                                                                |
| 01-04-S157、S158                                          | 「更換時新的 Google 帳號已連在另一個帳號」（S157 是同一張圖的 `identify` 失敗分支）                                                                                                                                                                                                                        |
| 01-04-S145                                                | 「更換 Google 帳號後舊的不能登入」                                                                                                                                                                                                                                                                         |
| 01-04-S164、01-05-S20                                     | 「第一次連結 Google 帳號寫稽核紀錄」（S20 是既有的清密碼，圖上同一步）                                                                                                                                                                                                                                     |
| 01-04-S168                                                | 不改程式：`ACCOUNT_CHANGE_ACTIONS` 只有七種 `user.*` 動作，兩種新動作不在其中；驗收要有負向測試                                                                                                                                                                                                            |
| 01-01-S26、S54、S55                                       | 「Google 登入自動連結寫稽核紀錄」（S54 是同一張圖的拒絕分支，S26 是成功分支）                                                                                                                                                                                                                              |
| 01-04-S170、01-01-S56                                     | 「更換 Google 帳號後舊的不能登入」的第三個分支（Email 相同的是另一個還沒連結 Google 的帳號、而且已驗證），接著走「Google 登入自動連結寫稽核紀錄」的成功分支連結帳號 B 並登入；帳號 A 的 `google_subject` 是乙，不在這次登入的交易裡，所以仍連結乙。登入的自動連結條件不改、不記被換掉的 Google 帳號（D10） |
| 01-04-S171                                                | 「更換 Google 帳號後所有裝置重新登入」的 `record(user.google_changed)` 那一步：`previous_google_email` 取鎖住重讀時的 `google_email`，沒有記下時為 `null`；`new_google_email` 是 `recorded_email`，一定有值（D4）                                                                                          |
| 01-04-S172、S173                                          | 只有畫面：既有 `getCurrentProfile` 在沒有記下 Google Email 時回 `googleLinked: true`、`googleEmail: null`，有沒有本地密碼看 `hasPassword`；後端回應不變，版面屬 `ui-design.md`                                                                                                                             |

### Scenario: 更換前現有密碼錯誤

```mermaid
sequenceDiagram
  participant C as Client（個人設定）
  participant A as require_permission（core）
  participant R as create_google_link_change_authorization
  participant S as GoogleAccountChangeService
  participant U as UserRepository
  participant RL as ReauthLimitService
  participant F as GoogleOidcFlow
  C->>A: POST /api/v1/google-link-change-authorizations（currentPassword；X-CSRF-Token）
  alt 沒有 access cookie、登入狀態失效
    A-->>C: 401 AUTH_REQUIRED
  else 矩陣把 account.profile.edit 關掉
    A-->>C: 403 PERMISSION_DENIED
  end
  A-->>R: AccessGrant
  alt body 不合（currentPassword 缺、null、空或超過 1024 字元）
    R-->>C: 422 VALIDATION_FAILED
  end
  R->>S: begin(grant.principal, currentPassword)
  S->>F: enabled
  alt 部署沒有設定 Google
    R-->>C: 409 ACCOUNT_GOOGLE_UNAVAILABLE
  end
  S->>U: get_by_id(principal.user_id)
  alt 帳號在授權之後消失
    R-->>C: 401 AUTH_REQUIRED
  else 沒有連結 Google，或沒有本地密碼
    R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED（不計嘗試次數）
  end
  S->>RL: verify_current_password(principal, hashed_password, currentPassword)
  alt 這一段登入狀態已輸錯滿 10 次、未滿 30 分鐘（S143，連正確的密碼也擋）
    R-->>C: 429 ACCOUNT_REAUTH_LIMITED，不設流程 cookie
  else 現有密碼不相符（計入合計次數）
    R-->>C: 400 ACCOUNT_CURRENT_PASSWORD_INVALID，不設流程 cookie
  end
  S->>F: begin(intent=change, binding=呼叫者的帳號與登入狀態)
  F-->>S: GoogleAuthorization（url、flow_cookie；state 以 change. 開頭）
  R-->>C: 200 authorizationUrl；Set-Cookie __Host-ls_oidc
```

### Scenario: 沒有本地密碼時繞過畫面要求更換被拒

```mermaid
sequenceDiagram
  participant C as Client（繞過畫面）
  participant A as require_permission（core）
  participant R as create_google_link_change_authorization
  participant S as GoogleAccountChangeService
  participant U as UserRepository
  C->>A: POST /api/v1/google-link-change-authorizations（currentPassword 任意值）
  A-->>R: AccessGrant
  R->>S: begin(grant.principal, currentPassword)
  S->>U: get_by_id(principal.user_id)
  U-->>S: User（google_subject 有值、hashed_password 為空）
  Note over S: 先判斷連結與本地密碼，不驗密碼、不經 ReauthLimitService
  R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED；不設流程 cookie，連結不變
```

即使有人繞過開始那一步、自己拼出用途 `change` 的流程 cookie，簽章驗不過；`complete` 也會在重讀帳號時再判斷一次「有連結而且有本地密碼」。

### Scenario: 更換 Google 帳號後所有裝置重新登入

```mermaid
sequenceDiagram
  participant C as Client（Google 回程頁）
  participant A as require_permission（core）
  participant R as create_google_link_change
  participant S as GoogleAccountChangeService
  participant F as GoogleOidcFlow
  participant G as Google
  participant U as UserRepository
  participant E as EmailChangeRequestRepository
  participant SS as SessionService
  participant L as AuditRecorder（core）
  participant DB as 資料庫
  C->>A: POST /api/v1/google-link-changes（code、state；X-CSRF-Token）
  A-->>R: AccessGrant（account.profile.edit）
  alt code 或 state 缺、空或超長
    R-->>C: 422 VALIDATION_FAILED
  end
  R->>S: complete(grant.principal, code, state, 流程 cookie, now)
  S->>F: identify(code, state, flow_cookie, intent=change, binding=呼叫者的帳號與登入狀態)
  F->>F: 驗流程 cookie 簽章、到期、state、用途是 change、綁定是呼叫者這一段（不符就不連 Google）
  F->>G: 以 code 與 PKCE verifier 換 ID token（交易外）
  G-->>F: GoogleIdentity（sub、email、email_verified）
  F-->>S: 身分、display_email、recorded_email
  alt 流程不成立或 Google 驗證不通過
    R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED，只清流程 cookie
  end
  S->>U: get_by_id(principal.user_id, fresh=True)
  alt 帳號不能登入、沒有連結或沒有本地密碼
    S->>DB: rollback
    R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED，只清流程 cookie
  end
  Note over S: sub 等於目前的 google_subject → 見「選了目前連結的 Google 帳號」
  S->>U: get_by_google_subject(sub)
  Note over S: 已連到別的帳號 → 見「更換時新的 Google 帳號已連在另一個帳號」
  S->>U: lock_for_sign_in(users, user)：lock_if_credentials_unchanged（憑證版本、密碼雜湊、google_subject 等於讀到的值，且啟用、未刪除），再 get_by_id(fresh=True)
  U->>DB: UPDATE users SET updated_at = updated_at WHERE ...
  alt 受影響列數 0（同時的改動先寫入，或帳號在讀取之後被停用、刪除）
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_UPDATE_CONFLICT，只清流程 cookie，登入狀態不變
  end
  Note over S: previous = 鎖住重讀時的 google_email（沒有記下時為空）
  S->>DB: 改寫 google_subject = sub、google_email = display_email、credential_version + 1；hashed_password 不動
  S->>E: delete_for_user(user_id)
  S->>SS: revoke_all(user_id, now)
  SS->>DB: UPDATE account_session SET revoked_at（全部，含這一段）
  S->>L: record(user.google_changed，details：previous_google_email = previous，new_google_email = recorded_email)
  S->>DB: commit
  alt 撞到 google_subject 唯一限制（同時有別的帳號連了同一個 Google 帳號）
    S->>DB: rollback
    R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED，只清流程 cookie
  end
  S-->>R: GoogleChangeNotice（to = users.email，new_google_email = recorded_email，changed_at = now）
  R-->>C: 204，清三個登入 cookie 與流程 cookie；交給 BackgroundTasks：notify(notice)
```

設定密碼連結（`account_password_token`）不在這筆交易裡，所以 S150 的重設密碼連結照常可用；`credential_version` 加一與 `revoke_all` 讓另一台裝置的下一個請求拿到 `401`（S147）。

### Scenario: 選了目前連結的 Google 帳號

```mermaid
sequenceDiagram
  participant C as Client（Google 回程頁）
  participant A as require_permission（core）
  participant R as create_google_link_change
  participant S as GoogleAccountChangeService
  participant F as GoogleOidcFlow
  participant U as UserRepository
  participant DB as 資料庫
  C->>A: POST /api/v1/google-link-changes（code、state）
  A-->>R: AccessGrant
  R->>S: complete(...)
  S->>F: identify(..., intent=change, binding)
  F-->>S: sub = 甲
  S->>U: get_by_id(principal.user_id, fresh=True)
  U-->>S: User（google_subject = 甲，有本地密碼）
  S->>DB: rollback（還沒有任何寫入）
  S-->>R: GoogleAccountUnchangedError
  R-->>C: 409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED，只清流程 cookie；登入狀態、連結、待驗證的 Email 變更都不變，不寫稽核紀錄、不寄信
```

### Scenario: 更換時新的 Google 帳號已連在另一個帳號

```mermaid
sequenceDiagram
  participant C as Client（Google 回程頁）
  participant A as require_permission（core）
  participant R as create_google_link_change
  participant S as GoogleAccountChangeService
  participant F as GoogleOidcFlow
  participant U as UserRepository
  participant DB as 資料庫
  C->>A: POST /api/v1/google-link-changes（code、state）
  A-->>R: AccessGrant
  R->>S: complete(...)
  S->>F: identify(..., intent=change, binding)
  alt 流程 cookie 不在、偽造、過期、用途不是 change、綁定不是這一段，或 Google 驗證不通過（S157）
    F-->>S: GoogleFlowInvalidError 或 GoogleUnavailableError
    R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED，只清流程 cookie
  end
  F-->>S: sub = 乙
  S->>U: get_by_id(principal.user_id, fresh=True)
  U-->>S: User（google_subject = 甲）
  S->>U: get_by_google_subject(乙)
  U-->>S: 另一個帳號
  S->>DB: rollback（還沒有任何寫入）
  R-->>C: 400 ACCOUNT_GOOGLE_CHANGE_FAILED（與取消、驗證不通過同一個碼與訊息），只清流程 cookie；兩個帳號與登入狀態都不變，不透露乙屬於誰
```

### Scenario: 通知信寄不出去時更換照樣生效

```mermaid
sequenceDiagram
  participant C as Client（Google 回程頁）
  participant R as create_google_link_change
  participant S as GoogleAccountChangeService
  participant DB as 資料庫
  participant K as GoogleChangeMailComposer
  participant M as MailService
  C->>R: POST /api/v1/google-link-changes（授權通過）
  R->>S: complete(...)
  S->>DB: 改寫連結、取消 Email 變更、撤銷登入狀態、寫 user.google_changed、commit
  S-->>R: GoogleChangeNotice
  R-->>C: 204，清三個登入 cookie 與流程 cookie
  Note over R,S: 回應送出之後，BackgroundTasks 執行 notify；不用請求的資料庫 session
  R->>S: notify(notice)
  S->>K: notice(to, new_google_email, changed_at)
  K-->>S: MailMessage（中英雙語、新的 Google Email 遮住一部分、時間 UTC+8 到分鐘）
  S->>M: enqueue(message)
  alt 沒有設定寄信服務（S152）
    M-->>S: NOT_CONFIGURED，什麼都不寄
  else 佇列排不進
    M-->>S: MailQueueUnavailableError
    S->>S: 記一行 warning（kind、outcome，不含收件人），不補寄、不往外丟
  else 排進佇列（S151）
    M-->>S: QUEUED；之後 send_mail 照既有機制寄出，暫時失敗的有限重試用盡就記為最終失敗，不另外補寄
  end
```

稽核紀錄在 commit 之前已寫下，所以信寄不出去不影響它（S153）。

### Scenario: 更換 Google 帳號後舊的不能登入

```mermaid
sequenceDiagram
  participant C as Client（登入頁回程）
  participant R as create_google_session
  participant S as GoogleLoginService
  participant F as GoogleOidcFlow
  participant U as UserRepository
  participant DB as 資料庫
  C->>R: POST /api/v1/google-sessions（code、state）
  R->>S: complete(code, state, flow_cookie, source, now)
  S->>F: identify(..., intent=login)
  F-->>S: sub = 甲（已被換掉）、email = 原本帳號的 Email、email_verified
  S->>U: get_by_google_subject(甲)
  U-->>S: None（甲已不連到任何帳號）
  S->>U: get_by_email(正規化後的 Email)
  alt Email 相同的是原本的帳號，它已連結乙
    S->>DB: rollback
    R-->>C: 401 ACCOUNT_GOOGLE_REJECTED，清流程 cookie
  else 平台上沒有 Email 相同的帳號
    R-->>C: 401 ACCOUNT_GOOGLE_REJECTED
  else Email 相同的是另一個還沒連結 Google 的帳號、而且已驗證
    Note over S: 照一般規則自動連結那個帳號，見「Google 登入自動連結寫稽核紀錄」
  end
```

登入程式的條件不變：舊的 `sub` 已從 `users` 消失，原本的帳號又有 `google_subject`，既有的 `found.google_subject is not None` 判斷就擋下它。

### Scenario: 第一次連結 Google 帳號寫稽核紀錄

```mermaid
sequenceDiagram
  participant C as Client（Google 回程頁）
  participant A as require_permission（core）
  participant R as create_google_link
  participant S as GoogleLinkService
  participant F as GoogleOidcFlow
  participant U as UserRepository
  participant SS as SessionService
  participant L as AuditRecorder（core）
  participant DB as 資料庫
  C->>A: POST /api/v1/google-links（code、state）
  A-->>R: AccessGrant
  R->>S: complete(grant.principal, code, state, 流程 cookie, now)
  S->>F: identify(..., intent=link, binding)
  F-->>S: 身分、display_email、recorded_email
  S->>U: get_by_google_subject(sub)、get_by_id(principal.user_id, fresh=True)
  alt 流程不成立、Google 驗證不通過、已連到別的帳號、呼叫者已經連結過
    S->>DB: rollback
    R-->>C: 400 ACCOUNT_GOOGLE_LINK_FAILED，不寫稽核紀錄
  end
  S->>U: link_google_if_unchanged（google_subject IS NULL、credential_version 相同、啟用、未刪除）：寫 sub、display_email，hashed_password = NULL，credential_version + 1
  alt 受影響列數 0
    S->>DB: rollback
    R-->>C: 409 ACCOUNT_UPDATE_CONFLICT，不寫稽核紀錄
  end
  S->>DB: delete_for_user（取消待驗證的 Email 變更）
  S->>SS: revoke_all(user_id, now)
  S->>L: record(user.google_linked，actor = principal，details：previous_google_email = null，new_google_email = recorded_email)
  S->>DB: commit（撞到唯一限制 rollback，回同一個 400，紀錄一起消失）
  R-->>C: 204，清三個登入 cookie 與流程 cookie
```

### Scenario: Google 登入自動連結寫稽核紀錄

```mermaid
sequenceDiagram
  participant C as Client（登入頁回程）
  participant R as create_google_session
  participant S as GoogleLoginService
  participant F as GoogleOidcFlow
  participant U as UserRepository
  participant SS as SessionService
  participant L as AuditRecorder（core）
  participant DB as 資料庫
  C->>R: POST /api/v1/google-sessions（code、state）
  R->>S: complete(code, state, flow_cookie, source, now)
  S->>F: identify(..., intent=login)
  F-->>S: 身分（sub 沒有連到任何帳號、email 已驗證）、display_email、recorded_email
  S->>U: get_by_google_subject(sub) → None；get_by_email(正規化後的 Email)
  alt 沒有 Email 相同的帳號、不能登入，或那個帳號已連結另一個 Google 帳號（01-01-S54）
    S->>DB: rollback
    R-->>C: 401 ACCOUNT_GOOGLE_REJECTED；那個帳號的連結、本地密碼與登入狀態都不變，不寫稽核紀錄
  end
  S->>U: lock_for_sign_in(users, found)，重讀；Email 仍相同
  alt 鎖不到（帳號在讀取之後被停用、刪除或憑證改了）
    S->>DB: rollback
    R-->>C: 401 ACCOUNT_GOOGLE_REJECTED
  end
  S->>DB: 寫 google_subject、google_email，hashed_password = NULL，credential_version + 1
  S->>DB: delete_for_user（取消待驗證的 Email 變更）
  S->>SS: revoke_all(user_id, now)，再 start(user, source, now)
  S->>L: record(user.google_linked，actor = 這個帳號與鎖住那一列的 role，details：previous_google_email = null，new_google_email = recorded_email)
  S->>DB: commit
  R-->>C: 201 SessionData；設三個登入 cookie，不顯示任何連結的通知
```

稽核紀錄在 `SessionService.start` 之後才寫：帳號列上的角色若不是兩種系統角色之一，`start` 先以 `401` 拒絕，不會讓 `AuditEntryError` 變成 `500`。

## 權限檢查點

| 層                                              | 檢查什麼                                                                                                                                                                    |
| :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 認證依賴（`core.auth` 經 `require_permission`） | 授權第 1 步：access cookie 的 token 有效、登入狀態沒撤銷、帳號啟用未刪除、憑證版本相符；不符回 `401 AUTH_REQUIRED`                                                          |
| `require_permission(account.profile.edit)`      | 第 2、3 步：以資料庫當下的系統角色查矩陣「01 帳號」的 `E (o)`；平台成員與系統管理員（含 Seeder 管理員）都放行，矩陣關掉時回 `403 PERMISSION_DENIED`。沒有任務成員身分這一步 |
| `GoogleAccountChangeService.begin`              | 第 4 步的附加條件：帳號就是 `grant.principal`（路徑與 body 沒有帳號識別碼）、已連結 Google 而且有本地密碼、現有密碼正確且嘗試次數未滿                                       |
| `GoogleOidcFlow.identify`                       | 流程 cookie 的用途是 `change`，綁定的帳號與登入狀態就是呼叫者這一段；不符就不連 Google                                                                                      |
| `GoogleAccountChangeService.complete`           | 鎖列重讀後再判斷一次能登入、有連結、有本地密碼；新的 Google 帳號沒有連到別的帳號                                                                                            |

遮蔽：成功回應只有授權網址（開始）或 `204` 沒有 body（完成）；錯誤訊息不說明是哪一種原因、不透露那個 Google 帳號屬於誰；Google 的 `sub`、Email 與 `email_verified` 一律不回。稽核紀錄的前後 Google Email 不經任何端點回給任何角色（`listAccountChanges` 只讀七種 `user.*` 動作）。通知信只寄到本人平台登入用的 Email，新的 Google Email 以 `mask_email` 遮住一部分。

測試集答案：這幾條路徑只讀寫 `users`、`account_session`、`account_email_change_request` 與 `audit_events`，不讀任務、資料集、標記或答案；登錄的兩個稽核欄位名不含 `FORBIDDEN_FIELD_FRAGMENTS`，值只有 Google Email。標記員也是平台成員，能到達這兩個端點，但回應與稽核紀錄裡都沒有答案或測試集辨識資訊。

## 交易邊界與 session

- 全部在 API 的 async session（`get_db`），一個請求一筆交易，由 service commit 或 rollback；沒有 worker 的 sync session，通知信的寄送沿用 `app.mail` 既有的 `send_mail` 工作，本 change 不改它
- 與 Google 的兩次往返（換 token、取 JWKS）都在交易外，失敗時沒有開交易
- 更換的交易順序：重讀 → 三個判斷（都不寫）→ `lock_for_sign_in` 鎖 `users` 那一列（PostgreSQL 是列鎖，SQLite 是這個敘述開的寫鎖）→ 重讀 → 改寫 → 取消 Email 變更 → 撤銷登入狀態 → 稽核紀錄 → commit。`users` 那一列一律最先鎖，和帳號刪除、換 Email 的鎖順序一致，同時的停用、刪除或另一次更換要嘛先寫入讓這次鎖不到（`409`），要嘛等這次 commit 之後才看得到新的憑證版本
- 稽核紀錄與業務異動同進同退：`AuditRecorder.record` 只 `session.add`，紀錄隨 commit 落地，rollback 時一起消失
- 通知信在 commit 之後、回應送出之後才排（B4）；`notify` 只用 composer 與 `MailService`，不碰請求的資料庫 session
- SQLite 與 PostgreSQL：沒有 DDL；`lock_if_credentials_unchanged` 是單一 `UPDATE`，兩種資料庫都適用；`google_subject` 的唯一限制在兩種資料庫都會在 flush 或 commit 時丟 `IntegrityError`，統一接住後 rollback 回 `400`

## 跨模組取用

本次沒有跨業務模組的讀寫：用到的表（`users`、`account_session`、`account_email_change_request`）都歸 `account`（[§預定模組與資料表歸屬](../../../docs/diagrams/architecture/backend-modules.mdx#預定模組與資料表歸屬)）。稽核寫入走 `app/core/audit.py` 的 `AuditRecorder`（[ADR-003 D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)），權限檢查走 `app/core/authz.py` 的 `require_permission`（[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)），寄信走 `app.mail` 的入口。不需要新增 `ignore_imports`。

## 給使用者的介面說明

本次在 `app/core/audit_registry.py` 只加兩筆 `AuditActionSpec` 登錄，`AuditRecorder` 與登錄表的介面都不變。下一個已知呼叫者就是本 change 的三個 service，呼叫方式照既有的寫法：

| 項目         | 說明                                                                                                                                                                                                                               |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的歸類   | `AuditEntryError` 一律是伺服器故障（呼叫端組錯了紀錄），不是使用者能修正的拒絕；三個 service 都不接住，讓它往外拋成 `500 INTERNAL_ERROR`，交易由 service 的 `except BaseException` rollback。這次沒有 callback 或驗證器傳入 `core` |
| 同步或 async | `record` 是同步、不做 I/O 的函式，在 async service 裡直接呼叫，不 `await`                                                                                                                                                          |
| 重試與清理   | 失敗時由呼叫端 rollback，紀錄與業務異動一起消失；`core` 不重試                                                                                                                                                                     |
| 生命週期     | 每次操作以 `AuditRecorder(registry=self._registry, clock=lambda: now)` 建一個，只在這一筆交易內使用；不跨請求、不跨執行緒保存。登錄表在 import 時建好、唯讀                                                                        |
| 下一個呼叫者 | `GoogleLinkService.complete`、`GoogleLoginService.complete`、`GoogleAccountChangeService.complete` 經 `google_audit.google_link_entry(...)` 組 `AuditEntry`，再 `recorder.record(self._db, entry)`                                 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                         | 異動           | 摘要                                                                                                                                                                                                                           |
| :------------------------- | :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                  | 修改           | `account` 的端點加 `createGoogleLinkChangeAuthorization`、`createGoogleLinkChange`                                                                                                                                             |
| §account 開頭段落          | 修改           | 個人設定十一個 → 十三個端點；第一次連結與更換對密碼、登入狀態與待驗證 Email 變更的不同後果；兩種稽核動作；完成更換以 `lock_for_sign_in` 鎖列重讀                                                                               |
| §account 分層表            | 修改           | Router 拆成四檔（新增 `google_link.py` 放連結與更換的四個 handler）；Schemas 加兩個 request                                                                                                                                    |
| §account `service/` 檔案表 | 修改、新增三列 | `google_flow.py` 的用途 `change`、`change.` 前綴與 `recorded_email`；`google.py`、`google_link.py` 寫 `user.google_linked`；新增 `google_change.py`、`google_change_mail.py`、`google_audit.py`；`errors.py` 二十九 → 三十一個 |
| §account Class 圖          | 修改           | 加 `GoogleLinkRouter`、`GoogleAccountChangeService`、`GoogleChangeMailComposer` 與依賴；`GoogleLinkService`、`GoogleLoginService` 的建構子加 `registry`                                                                        |
| §account 主要情境          | 修改、新增     | 「連結 Google 帳號後所有裝置重新登入」加稽核紀錄一步；新增「更換 Google 帳號後所有裝置重新登入」                                                                                                                               |
| §`core/` 各模組、§稽核紀錄 | 修改           | `AUDIT_ACTIONS` 加兩種動作；「操作者」列註明沒有 `Principal` 的寫入取鎖住那一列的角色                                                                                                                                          |
| §決策紀錄                  | 新增一列       | 2026-12-07 更換連結的 Google 帳號（規劃，待實作後校正）                                                                                                                                                                        |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

本次沒有表、欄位、索引或限制的異動，沒有 Alembic migration，ER 不必同步；字典只更新 `users` 的寫入者敘述，`pnpm check:er`（`node scripts/check-er-data.mjs`）已通過。

| 表             | 異動         | 欄位／索引                                                                                    | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆 | SQLite 與 PostgreSQL 的差異 |
| :------------- | :----------- | :-------------------------------------------------------------------------------------------- | :----------------------------- | :--------------------- | :-------------------------- |
| `users`        | 只改字典敘述 | `google_subject`、`google_email` 多一個寫入者（本人更換連結）；`hashed_password` 在更換時保留 | 無                             | 沒有 migration         | 無                          |
| `audit_events` | 不改         | 新增兩種 `action` 值，`action` 不加 CHECK、值由設定登錄管理                                   | 無                             | 沒有 migration         | 無                          |

## 技術決定

sd 的提案，`clarification.md` 可在停點覆核；本文其餘段落照這些寫。

| #   | 決定                                                                                                                                                                                                               | 理由                                                                                                                                                                                                                                             |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 更換用兩個新端點與一種新的流程用途 `change`，不擴充既有的連結端點                                                                                                                                                  | 前置條件（已連結且有密碼 vs 未連結）、失敗訊息與「選到同一個」的結果都不同；Google 那一側取消時回程頁拿不到 `code`，只能靠 `state` 前綴（`change.`）知道要顯示「沒有更換」而不是「沒有連結」；用途分開也讓連結、更換與登入的流程 cookie 互不通用 |
| D2  | 選到目前連結的那一個回 `409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`，不是 `2xx`                                                                                                                                          | 沒有發生任何改變，要求與目前狀態衝突；成功一律是 `204` 並清登入 cookie，前端不必分辨兩種成功；訊息照規格的提示句，前端依碼顯示成提示橫幅                                                                                                         |
| D3  | 兩種動作登錄成 `event`，欄位 `previous_google_email`、`new_google_email` 放在 `details`，都標 `pii=True`、`max_length=1024`；對象 `user` 與帳號 ID、`task_scope` 為 `forbidden`                                    | `change` 動作在前後值相同時不寫紀錄；兩個不同的 Google 帳號可能回報同一個 Email，規格要求每次更換都留一筆。對象是帳號，所以刪除帳號時 `personal_data_of_target` 當下清掉這兩欄，其餘 13 個月後清                                                 |
| D4  | `GoogleFlowResult.recorded_email`：`display_email` 有值就用它，否則用 `fold_email` 摺疊後的原值（摺疊後是空字串時用原值），截到 1024 字；稽核紀錄的「之後」與通知信用它，`users.google_email` 仍存 `display_email` | Google 剛驗證過，「之後」一定要有值；`users.google_email` 是 254 字的顯示欄位，超長時照舊存空值；1024 是登錄欄位的上限，實際上 Google 的 Email 不會超過 254 字                                                                                   |
| D5  | 完成更換以 `lock_for_sign_in`（憑證版本、密碼雜湊、`google_subject`、啟用、未刪除都等於讀到的值才鎖到）鎖列重讀後才寫；第一次連結維持既有的條件式 `UPDATE`                                                         | 更換要在鎖住之後讀「之前」的 `google_email` 寫進紀錄，條件式 `UPDATE` 拿不到鎖住當下的值；同時的停用或刪除要嘛先寫入讓這次鎖不到，要嘛等這次 commit，不會被蓋掉                                                                                  |
| D6  | 通知信在 commit 之後、回應送出之後以 `BackgroundTasks` 執行 `notify`，經 `MailService.enqueue` 排進既有的 `send_mail`；沒有寄信服務時不寄、也不交給 unsent-link 通道（信裡沒有連結）；佇列排不進只記 warning       | 與重設密碼信同一套機制（T1）；回應不等寄信；Q59 的「不重寄」指這裡不另外補寄，`send_mail` 對暫時失敗的有限重試是既有寄信機制的一部分                                                                                                             |
| D7  | 連結與更換的四個 handler 放新檔 `router/google_link.py`，既有兩個從 `profile.py` 搬過去                                                                                                                            | `profile.py` 已 348 行，加兩個 handler 與 import 會超過 400 行（B11）；路徑與 operationId 由路徑算出，搬檔不影響契約                                                                                                                             |
| D8  | 通知信的時間換算成固定的 `timezone(timedelta(hours=8))`，格式中文 `2026-12-07 14:05（UTC+8）`、英文 `2026-12-07 14:05 (UTC+8)`，秒數捨去                                                                           | 台灣沒有日光節約時間，固定位移就是台北時間，不必多依賴 `tzdata`                                                                                                                                                                                  |
| D9  | 登入頁的自動連結在 `SessionService.start` 之後、commit 之前寫稽核紀錄，操作者是被連結的帳號、角色取鎖住重讀那一列的 `role`                                                                                         | 登入時還沒有 `Principal`；`start` 先驗角色，壞角色以 `401` 拒絕而不是讓稽核登錄變成 `500`                                                                                                                                                        |
| D10 | 登入時的自動連結條件不改，也不記被換掉的 Google 帳號                                                                                                                                                               | 既有程式已只對 `google_subject` 為空的帳號自動連結；舊的 `sub` 換掉之後不連到任何帳號，用它登入原本的帳號落在既有的拒絕分支（sa 第 1 題）                                                                                                        |

## 技術待決問題

- 沒有阻擋實作的技術待決問題。D1～D10 是 sd 的提案，`clarification.md` 若要改，影響範圍：D2 改成 `2xx` 時 `api-contract.md` 的 `createGoogleLinkChange` 回應與 `error-codes.mdx` 要跟著改；D3 改成 `change` 時要另外處理兩個 Google 帳號回報同一個 Email 的情形
- 效能：更換是低頻的個人操作，一次請求兩次 Google 往返加一筆短交易，沒有疑慮
- 既有 capability 的條文（`google-account-link`、`account-login`、`login-session`、`audit-log`、`mail-delivery`）要改寫哪些，由 `planner` 在 specs delta 處理；本文的後端行為是那些條文的依據
