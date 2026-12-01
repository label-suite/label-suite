# System Design

本 change 服務 Issue #867「01-04（二）：個人設定頁與帳號區塊」：在既有的 `account` 模組加上規格 01-04 的個人資料（不含頭像）、密碼設定、通知設定、連結 Google 帳號，以及從 #727 移交的 `01-05-S13`、`S14`、`S19`、`S21` 與「改密碼、第一次設密碼作廢一次性連結」。後端新增七個端點，全部在 `account` 模組內，**沒有跨模組呼叫**。

不在本 change：**換 Email**（`S17`～`S36`、`S73`、`S76`、`S78`～`S84`、`S87`、`S89`、`S91`，屬 #868）與**頭像**（屬 #866）。本文不設計待驗證 Email 變更的表、驗證端點或重新寄送，只在 §給 #868 的接縫 列出它會沿用的地方。`02-01-S83`、`01-04-S54`／`S55`（語言）、`S46`～`S48`、`S61`（外觀，只記在瀏覽器）、`S03`、`S56`～`S59`、`S74`、`S75` 與 #725 的偶發測試只在前端，後端不需要設計。

依據的裁定（Issue #727 留言，維護者 2026-12-01；已由 `spec-writing` 寫進規格 01-04）與它們對設計的意義：

| 裁定                                                                                                  | 對設計的意義                                                                                                                  |
| :---------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| 沒有設定 Google 登入時不顯示整個「連結 Google 帳號」區塊（`S68`）                                     | 前端沿用 `getAuthOptions.googleEnabled` 決定顯示；後端開始連結時仍以既有的 `409 ACCOUNT_GOOGLE_UNAVAILABLE` 拒絕              |
| Google 帳號已連到另一個平台帳號 → 當作驗證不通過；Email 不同或未驗證仍可連結（`S69`、`S70`）          | 連結的所有失敗（含唯一限制撞到）回**同一個**錯誤碼；連結時**不看** `email_verified` 與 Email 是否相同                         |
| 連結 Google 成功後自己這台回登入頁，不另顯示說明（`S77`）                                             | 撤銷全部登入狀態，回應另清這一台的登入 cookie（見 D5）                                                                        |
| 作廢一次性連結：改密碼、第一次設密碼都作廢；連結 Google 不作廢（`S85`、`S86`、`S88`）                 | `PasswordChangeService` 在同一筆交易呼叫既有的 `PasswordTokenRepository.invalidate_open_for_user`；`GoogleLinkService` 不呼叫 |
| 沒有寄信服務時通知設定的 Email 欄照常顯示與儲存（`S90`）                                              | 通知偏好的讀寫不看 `mail_configured()`                                                                                        |
| 通知設定六事件做成設定式清單，#740 再接                                                               | 新增 `app/core/notification_events.py` 設定登錄；本次只驗 `S49`～`S53`、`S90`                                                 |
| 連結時存下 Google 的 Email、每次 Google 登入時更新；還沒記下時只顯示「已連結」（`S64`、`S71`、`S72`） | `users` 新增 `google_email`（可空）；`GoogleLoginService` 也寫它                                                              |

## 分層與類別

### 元件清單

標「沿用」的是 `main` 上已有、這次只呼叫不改的元件；標「修改」的是這次改動的既有元件；其餘是新增。`app/core/` 的元件依 `backend-modules.mdx` §`core/` 各模組。

| 層         | 元件                                                                                    | 狀態         | 職責                                                                                                                                                                                               |
| :--------- | :-------------------------------------------------------------------------------------- | :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| core       | `core.auth.get_current_principal`、`Principal`                                          | 沿用         | 授權第 1、2 步；身分只來自 httpOnly access cookie                                                                                                                                                  |
| core       | `core.authz.require_permission`、`AccessGrant`                                          | 沿用         | 授權第 2b–4 步；讀用 `account.profile.view`、寫用 `account.profile.edit`，兩個鍵已在 `core.permissions` 白名單且已啟用                                                                             |
| core       | `core.csrf.CsrfMiddleware`                                                              | 沿用         | 七個端點都要登入，五個寫入端點照預設檢查 `X-CSRF-Token`；放行清單**不改**                                                                                                                          |
| core       | `core.cookies.SessionCookies`                                                           | 沿用         | `set_oidc_flow`、`clear_oidc_flow`、`clear`；不另寫 cookie                                                                                                                                         |
| core       | `core.passwords.PasswordHasher`、`password_meets_policy`、`MAX_PASSWORD_LENGTH`         | 沿用         | 雜湊與驗證在 worker thread；組成規則與註冊相同                                                                                                                                                     |
| core       | `core.email_identity.normalize_email`                                                   | 沿用         | Google 回報 Email 的正規化（顯示用）                                                                                                                                                               |
| core       | `core.tokens.new_opaque_token`、`sign_payload`、`verify_payload`、`TokenKeys.oidc_flow` | 沿用         | Google 流程 cookie 的簽章，沿用同一把金鑰，payload 多帶用途與綁定                                                                                                                                  |
| core       | `core.clock.utc_now`、`Clock`；`core.envelope.ok`；`core.errors.AppError`               | 沿用         | 時間、成功外層、錯誤外層                                                                                                                                                                           |
| core       | `core.notification_events`                                                              | **新增**     | 通知事件的設定登錄：`NotificationEventKey`（`StrEnum`）、`NotificationEventSpec`（`key`、`configurable`）、`NOTIFICATION_EVENTS`（畫面順序）、`configurable_events()`；理由見下方「為什麼放 core」 |
| entry      | `app.oidc.google.GoogleOidcClient`、`GoogleIdentity`、`GoogleOidcError`                 | 沿用         | Google 授權網址與換 ID token                                                                                                                                                                       |
| Router     | `account/router/`（套件：`auth.py`、`profile.py`、`__init__.py`）                       | 修改         | 既有十二個 handler 搬進 `auth.py` 不改行為；`profile.py` 放新的七個；`__init__.py` 合成單一 `router` 給 `app.main`（B11：單檔會超過 400 行）                                                       |
| Service    | `ProfileService`、`mask_email`                                                          | 新增         | 讀與改自己的姓名、聯絡方式；組 `ProfileData`（Email 在這裡遮住一部分）                                                                                                                             |
| Service    | `PasswordChangeService`                                                                 | 新增         | 改密碼與第一次補設密碼；擁有交易                                                                                                                                                                   |
| Service    | `NotificationPreferenceService`                                                         | 新增         | 讀（缺列當開啟）與整份覆寫                                                                                                                                                                         |
| Service    | `GoogleOidcFlow`（`service/google_flow.py`）                                            | 新增（抽出） | 從 `GoogleLoginService` 抽出流程 cookie 的簽發、讀回、比對與換 token，加上用途 `intent` 與連結時的綁定；登入與連結共用，不重寫一份                                                                 |
| Service    | `GoogleLinkService`                                                                     | 新增         | 從個人設定開始與完成連結；擁有完成時的交易                                                                                                                                                         |
| Service    | `GoogleLoginService`                                                                    | 修改         | 改用 `GoogleOidcFlow`（用途 `login`）；已連結帳號登入時更新 `google_email`、自動連結時寫入                                                                                                         |
| Service    | `SessionService`                                                                        | 修改         | 加 `revoke_others(user_id, keep_session_id, now)`：保留這一段、撤銷其餘，不記登出、不 commit                                                                                                       |
| Service    | `errors.py`                                                                             | 修改         | 加兩個錯誤：現有密碼錯誤、連結 Google 沒有成功                                                                                                                                                     |
| Repository | `NotificationPreferenceRepository`（`repository/notification_preferences.py`）          | 新增         | 讀某帳號的列、刪後整份寫入                                                                                                                                                                         |
| Repository | `AccountSessionRepository`                                                              | 修改         | 加 `revoke_all_except(user_id, keep_session_id, at)`：單一條件式 `UPDATE`                                                                                                                          |
| Repository | `UserRepository`、`PasswordTokenRepository`                                             | 沿用         | `get_by_id`、`get_by_google_subject`；`invalidate_open_for_user`                                                                                                                                   |
| Model      | `User`                                                                                  | 修改         | 加 `google_email`                                                                                                                                                                                  |
| Model      | `AccountNotificationPreference`                                                         | 新增         | 字典的表落地                                                                                                                                                                                       |
| Schema     | `account/schemas/`（套件：`auth.py`、`profile.py`、`__init__.py`）                      | 修改         | 既有 schema 搬進 `auth.py`；新的 request／response 放 `profile.py`；姓名的驗證抽成共用的 `Annotated` 型別 `DisplayName`，註冊與個人設定都用它，不寫第二份                                          |

**新增共用元件搜過什麼（R1）。** `core.notification_events`：在 `backend/app` 與 `backend/tests` 搜 `notification`（不分大小寫）沒有任何程式；寫法照 `core/permissions.py` 的唯讀登錄表。`GoogleOidcFlow`：不是新功能，是把 `GoogleLoginService` 的 `_client`、`begin`、`_read_flow` 與換 token 抽出來，讓連結不必複製一份。`DisplayName`：從 `RegistrationRequest.name` 抽出。`revoke_others`：`SessionService` 已有 `revoke_all`、`end_on_this_device`、`logout`，沒有「保留一段」的語意，所以加一個方法而不是另開類別。部署能力（有沒有 Google）沿用 `getAuthOptions`，不在 `ProfileData` 重複。

**為什麼放 core。** 通知事件清單的擁有者是規格 07-04，它不設後端模組（`backend-modules.mdx` §預定模組與資料表歸屬）；`account` 讀它決定偏好表有哪幾列，之後送達通知的一方（#740，模組未定）也要讀它決定「第 7、8 列一律送達」。放在 `app/core/` 兩邊都直接 import，不必多一條 `ignore_imports`；它只是資料，不含業務邏輯，符合 Hard Rule 5 的設定驅動。

**跨模組取用。** 本次讀寫的表全部歸 `account`（`users`、`account_session`、`account_password_token`、`account_notification_preference`，依 §預定模組與資料表歸屬），**沒有跨模組呼叫，不加 `ignore_imports`**。規格 01-04 沒有要求寫稽核紀錄，不碰 `audit_events`（system-analysis §範圍）。權限檢查走 `core.authz.require_permission`。

**錯誤**（名稱與 HTTP 狀態由 `api-contract.md` 定案，這裡列出設計上需要分得出來的情況）：

| 情況                                         | 建議                                                                             | 由誰丟                         |
| :------------------------------------------- | :------------------------------------------------------------------------------- | :----------------------------- |
| 現有密碼錯誤（含有本地密碼卻沒送現有密碼）   | `400 ACCOUNT_CURRENT_PASSWORD_INVALID`（不用 `401`，前端才不會當成登入狀態失效） | `PasswordChangeService.change` |
| 連結 Google 沒有成功（任何原因）             | `400 ACCOUNT_GOOGLE_LINK_FAILED`                                                 | `GoogleLinkService`            |
| 部署沒有設定 Google                          | 沿用 `409 ACCOUNT_GOOGLE_UNAVAILABLE`                                            | `GoogleOidcFlow`               |
| 欄位不合（姓名、聯絡方式、新密碼、通知偏好） | 沿用 `422`                                                                       | request schema 與 service      |

### 為什麼這樣設計

| #   | 決定                                                                                                                                      | 理由                                                                                                                                                                                                                                                                                                                          |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 改密碼與補設密碼**不加** `credential_version`，只以 `revoke_others` 撤銷其他登入狀態                                                      | `credential_version` 加一會讓這一台手上的 access token 在下一個請求就被 `AccountPrincipalLoader` 拒絕，違反 01-05「目前這一台維持登入」。其他裝置由 `revoked_at` 擋：principal loader 與延續都先看登入狀態是否撤銷（ADR-004 D2），下一個請求就失效。security-agent-rules S4 列的加一時機是停用與 01-05 的四種改動，不含這一種 |
| D2  | 連結 Google 成功：`credential_version` 加一並 `revoke_all`                                                                                | 屬 01-05 的四種改動，照 S4 與既有 Google 自動連結的做法                                                                                                                                                                                                                                                                       |
| D3  | Google 流程 cookie 的 payload 加 `intent`（`login`／`link`），`link` 另帶 `user_id`、`session_id`；完成時用途與綁定不符一律當成流程不成立 | 同一個 `GOOGLE_REDIRECT_URI`，靠簽章過的 cookie 分辨用途；綁定登入狀態讓別的分頁或別人的 cookie 拿不到這次連結。既有登入 cookie 沒有 `intent` 時當成 `login`（部署當下還在 10 分鐘內的流程不受影響）                                                                                                                          |
| D4  | 連結完成時先在交易外向 Google 換 ID token，再開交易                                                                                       | B4：交易內不做外部網路呼叫；與 `GoogleLoginService.complete` 相同                                                                                                                                                                                                                                                             |
| D5  | 連結 Google 成功回 `204` 並清這一台的三個登入 cookie 與流程 cookie                                                                        | 連結是已登入的呼叫者本人在這一台做的，清 cookie 讓這一台立刻變成未登入，前端直接回登入頁不顯示說明（`S77`）；`204` 是 envelope 的明文例外，沒有資料要回                                                                                                                                                                       |
| D6  | 改密碼回 `204`、不碰 cookie                                                                                                               | D1 讓這一台的 access token 照常可用，沒有新的憑證要發；沒有資料要回                                                                                                                                                                                                                                                           |
| D7  | 通知偏好整份覆寫：同一筆交易刪掉這個帳號的列、寫入每個可設定事件各一列；body 必須恰好列出每個可設定事件一次                               | 規格「儲存設定」是整張表一次存；整份寫讓「存過一次之後缺列」不會發生，缺列只代表「從來沒存過」                                                                                                                                                                                                                                |
| D8  | Email 遮蔽在後端做，`ProfileData` 不帶完整 Email                                                                                          | security-agent-rules S4：遮蔽在後端、回應明列欄位；完整 Email 本人已可從 `getCurrentSession` 取得，個人設定頁不需要                                                                                                                                                                                                           |
| D9  | 開始連結 Google 用 `POST`（要登入、要 CSRF），不沿用登入的 `GET /google-authorization`                                                    | 開始連結會設一個綁定呼叫者登入狀態的 cookie，屬寫入；`POST` 讓 CSRF middleware 照預設檢查，跨站頁面無法替使用者開一個連結流程                                                                                                                                                                                                 |

### Class Diagram

只畫這次新增或修改的類別，與它們直接用到的既有類別；Model 只畫屬性，表間關聯以 ER 為準。

```mermaid
classDiagram
  direction LR
  class ProfileRouter {
    <<router router/profile.py>>
    +get_current_profile(request, grant AccessGrant, service ProfileService) ApiResponse~ProfileData~
    +update_current_profile(request, body ProfileUpdateRequest, grant AccessGrant, service ProfileService) ApiResponse~ProfileData~
    +update_current_password(body PasswordUpdateRequest, grant AccessGrant, service PasswordChangeService) Response
    +get_notification_preferences(request, grant AccessGrant, service NotificationPreferenceService) ApiResponse~NotificationPreferencesData~
    +update_notification_preferences(request, body NotificationPreferencesUpdateRequest, grant AccessGrant, service NotificationPreferenceService) ApiResponse~NotificationPreferencesData~
    +create_google_link_authorization(request, response, body GoogleLinkAuthorizationRequest, grant AccessGrant, service GoogleLinkService) ApiResponse~GoogleAuthorizationData~
    +create_google_link(request, body GoogleLinkRequest, grant AccessGrant, service GoogleLinkService) Response
  }
  class require_permission {
    <<core authz 沿用>>
    +require_permission(key PermissionKey) Callable~AccessGrant~
  }
  class ProfileService {
    <<service>>
    +__init__(db AsyncSession, *, users UserRepository | None)
    +get(user_id UUID) ProfileData
    +update(user_id UUID, name str, contact_info str) ProfileData
  }
  class PasswordChangeService {
    <<service>>
    +__init__(db AsyncSession, *, sessions SessionService, hasher PasswordHasher | None, users UserRepository | None, tokens PasswordTokenRepository | None)
    +change(principal Principal, current_password str | None, new_password str, now datetime) None
  }
  class NotificationPreferenceService {
    <<service>>
    +__init__(db AsyncSession, *, events Sequence~NotificationEventKey~ | None, preferences NotificationPreferenceRepository | None)
    +get(user_id UUID) NotificationPreferencesData
    +replace(user_id UUID, items Sequence~NotificationPreferenceItem~) NotificationPreferencesData
  }
  class GoogleOidcFlow {
    <<service google_flow.py>>
    -_clock Clock
    +__init__(settings Settings, flow_key bytes, *, clock Clock = utc_now)
    +begin(intent GoogleFlowIntent, binding GoogleFlowBinding | None) GoogleAuthorization
    +identify(code str, state str, flow_cookie str | None, intent GoogleFlowIntent) GoogleFlowResult
  }
  class GoogleFlowResult {
    <<value object>>
    +identity GoogleIdentity
    +binding GoogleFlowBinding | None
    +display_email str | None
  }
  class GoogleLinkService {
    <<service>>
    +__init__(db AsyncSession, *, flow GoogleOidcFlow, sessions SessionService, users UserRepository | None)
    +begin(principal Principal) GoogleAuthorization
    +complete(principal Principal, code str, state str, flow_cookie str | None, now datetime) None
  }
  class GoogleLoginService {
    <<service 修改>>
    +__init__(db AsyncSession, sessions SessionService, flow GoogleOidcFlow)
    +begin() GoogleAuthorization
    +complete(code str, state str, flow_cookie str | None, source SourceInfo, now datetime) IssuedSession
  }
  class SessionService {
    <<service 修改>>
    +revoke_all(user_id UUID, now datetime) int
    +revoke_others(user_id UUID, keep_session_id UUID, now datetime) int
  }
  class NotificationPreferenceRepository {
    <<repository>>
    +list_for_user(user_id UUID) list~AccountNotificationPreference~
    +replace_for_user(user_id UUID, rows Sequence~AccountNotificationPreference~) None
  }
  class AccountSessionRepository {
    <<repository 修改>>
    +revoke_all_for_user(user_id UUID, at datetime) int
    +revoke_all_except(user_id UUID, keep_session_id UUID, at datetime) int
  }
  class UserRepository {
    <<repository 沿用>>
    +get_by_id(user_id UUID) User | None
    +get_by_google_subject(subject str) User | None
  }
  class PasswordTokenRepository {
    <<repository 沿用>>
    +invalidate_open_for_user(user_id UUID, now datetime) int
  }
  class NotificationEventRegistry {
    <<core notification_events.py>>
    +NOTIFICATION_EVENTS tuple~NotificationEventSpec~
    +configurable_events() tuple~NotificationEventKey~
  }
  class GoogleOidcClient {
    <<entry app/oidc 沿用>>
    +authorization_url(state str, nonce str, code_verifier str) str
    +exchange(code str, code_verifier str, nonce str) GoogleIdentity
  }
  class User {
    <<model 修改>>
    +id UUID
    +email str
    +name str
    +contact_info str
    +hashed_password str | None
    +google_subject str | None
    +google_email str | None
    +credential_version int
    +is_active bool
    +anonymized_at datetime | None
  }
  class AccountNotificationPreference {
    <<model>>
    +user_id UUID
    +event_key str
    +in_app_enabled bool
    +email_enabled bool
  }
  ProfileRouter ..> require_permission : Depends
  ProfileRouter --> ProfileService : Depends
  ProfileRouter --> PasswordChangeService : Depends
  ProfileRouter --> NotificationPreferenceService : Depends
  ProfileRouter --> GoogleLinkService : Depends
  ProfileService --> UserRepository
  PasswordChangeService --> UserRepository
  PasswordChangeService --> PasswordTokenRepository
  PasswordChangeService --> SessionService
  NotificationPreferenceService --> NotificationPreferenceRepository
  NotificationPreferenceService --> NotificationEventRegistry
  GoogleLinkService --> GoogleOidcFlow
  GoogleLinkService --> UserRepository
  GoogleLinkService --> SessionService
  GoogleLoginService --> GoogleOidcFlow
  GoogleOidcFlow --> GoogleOidcClient
  GoogleOidcFlow ..> GoogleFlowResult
  SessionService --> AccountSessionRepository
```

- `ProfileRouter` 只 import `service` 與 `schemas`；它從 `grant.principal` 取 `user_id` 與 `session_id` 交給 service，路徑與 body 都沒有帳號識別碼，所以**沒有「動別人的帳號」的入口**
- `GoogleFlowIntent` 是 `Literal["login", "link"]`；`GoogleFlowBinding` 帶 `user_id`、`session_id`；`GoogleFlowResult.display_email` 是 Google 回報的 Email 經 `normalize_email` 之後的值，超過 254 字為 `None`
- 依賴工廠：`get_profile_service`、`get_password_change_service`、`get_notification_preference_service`、`get_google_oidc_flow`（從 `app.state` 取 settings 與 `token_keys.oidc_flow`）、`get_google_link_service`；`get_google_login_service` 改成注入 `GoogleOidcFlow`。全部經 `get_db` 取同一個請求 session，`SessionService` 由 `get_session_service` 注入，撤銷因此加入同一筆交易
- 通知事件鍵（T6）：`annotation_completed`、`review_completed`、`trial_completed`、`formal_annotation_completed`、`annotation_list_assigned`、`review_list_assigned`，依 07-04 第 1 到 6 列的順序，全部 `configurable=True`

### 交易邊界與 session 生命週期

所有端點走 API 的 async session（`get_db`，每個請求一個），由 service commit；repository 不 commit。本次沒有背景工作，不用 worker 的同步 session。

| 操作                      | 交易外                                                         | 交易內（一次 commit）                                                                                                                                                                                                                                                       | 失敗時                                                                                                                     |
| :------------------------ | :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| 改姓名與聯絡方式          | —                                                              | `UPDATE users SET name, contact_info`（`updated_at` 由 ORM 更新）                                                                                                                                                                                                           | 欄位錯誤在 request schema 就擋下（`422`），不進 service                                                                    |
| 改密碼／補設密碼          | 雜湊新密碼；有本地密碼時驗證現有密碼（兩者都在 worker thread） | 條件式 `UPDATE users SET hashed_password WHERE id = :u AND credential_version = :讀到的值`（受影響列數 0 表示這期間憑證被改，整筆失敗）→ `invalidate_open_for_user` → `revoke_others` → commit                                                                              | 現有密碼錯：不開寫入、丟 `400`。寫入之後任何一步丟例外：rollback 後往上丟，密碼、連結與登入狀態都不變（`01-05-S21`）       |
| 存通知偏好                | —                                                              | `DELETE` 這個帳號的列 → `INSERT` 每個可設定事件一列 → commit                                                                                                                                                                                                                | PostgreSQL 上兩個並發的儲存可能撞主鍵：rollback 後重做一次，再撞就往上丟（`500`）；SQLite 整個檔案一把寫鎖，不會撞         |
| 開始連結 Google           | 組授權網址（與登入相同的 discovery 呼叫）                      | 只讀：帳號是否已連結                                                                                                                                                                                                                                                        | 已連結丟 `400 ACCOUNT_GOOGLE_LINK_FAILED`；沒設定 Google 丟 `409`                                                          |
| 完成連結 Google           | 驗流程 cookie、向 Google 換 ID token                           | 查 `sub` 是否已連到別的帳號 → 呼叫者還沒連結 → 條件式 `UPDATE users SET google_subject, google_email, hashed_password = NULL, credential_version + 1 WHERE id = :u AND google_subject IS NULL` 並 flush（受影響列數 0 即丟 `GoogleLinkFailedError`）→ `revoke_all` → commit | 任何一項不成立、Google 失敗、唯一限制撞到：rollback（若已開）後丟 `400 ACCOUNT_GOOGLE_LINK_FAILED`，router 只清流程 cookie |
| Google 登入（既有，修改） | 同既有                                                         | 既有步驟之外：已連結帳號把 `google_email` 改成這次的顯示用 Email；自動連結時一併寫入                                                                                                                                                                                        | 同既有                                                                                                                     |

### 權限檢查點

- **對到的 PRD 格**：§權限矩陣「01 帳號（自己的帳號與個人設定）」平台成員、系統管理員都是 `R/E (o)`；Seeder 管理員同系統管理員。讀用 `account.profile.view`、寫用 `account.profile.edit`，兩個鍵都是平台層、兩個系統角色的初始值都開（`core.permissions`）。**沒有超出 PRD**
- **`(o)` 的落點**：七個端點都只從 `grant.principal.user_id` 取帳號，不收路徑或 body 裡的帳號識別碼；沒有任何操作能讀或改別人的帳號、改自己的系統角色或狀態（`01-04-S04`）
- **順序**：寫入端點依序是 CSRF → `401 AUTH_REQUIRED` → `403 PERMISSION_DENIED` → `422`（body）→ 業務錯誤
- **欄位遮蔽**：`ProfileData` 明列欄位：`name`、`contactInfo`、遮住一部分的 Email、`hasPassword`（真假，不帶雜湊）、Google 連結（`linked`、顯示用 Email 或 `null`）。**不回**完整 Email、`hashed_password`、`google_subject`、`credential_version`、`is_seeder`、`role`、`is_active`、登入狀態識別碼。`google_email` 只出現在本人的 `ProfileData`
- **測試集答案隔離**：標記員能到達這七個端點，但它們只讀寫呼叫者自己的帳號資料；`account` 模組不 import 任何任務、資料集或答案的表。無風險
- **登入失敗鎖定**：改密碼時的現有密碼錯誤**不經過** `LoginLockoutService`（規格 01-04 Q15，system-analysis §需求矛盾 第 4 條）

## 關鍵情境

每個關鍵 Scenario 一張，標題用規格書「驗收標準」的名稱；同一張圖的 `alt` 涵蓋同一段流程的其他驗收列（括號內列出）。`require_permission` 代表 core 的授權依賴（含 `get_current_principal`）。

### Scenario: 頁面依序顯示五個區塊

涵蓋 `01-04-S01`、`S02`（未登入）、`S68`（沒有 Google 時四個區塊，由 `getAuthOptions` 決定）、`S49`（預設全開的讀取）、`S64`、`S72`（Google 區塊顯示什麼）。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as ProfileRouter
  participant P as ProfileService
  participant N as NotificationPreferenceService
  participant U as UserRepository
  participant Q as NotificationPreferenceRepository
  participant DB as 資料庫
  Note over C: 另以既有的 GET /api/v1/auth-options 取得 googleEnabled（S68）
  C->>A: GET /api/v1/current-profile（access cookie）
  alt 沒有 cookie、登入狀態失效、帳號停用
    A-->>C: 401 AUTH_REQUIRED（前端帶到登入頁，S02）
  end
  A->>A: account.profile.view 的格（不通過 403 PERMISSION_DENIED）
  A-->>R: AccessGrant
  R->>P: get(principal.user_id)
  P->>U: get_by_id(user_id)
  U->>DB: SELECT users
  P->>P: mask_email(email)；hasPassword = hashed_password 不為空；Google = linked 與 google_email（沒記下時為 null，S72）
  Note over P: 遮蔽處理點：不放完整 Email、雜湊、google_subject、credential_version
  P-->>R: ProfileData
  R-->>C: 200 成功外層
  C->>A: GET /api/v1/notification-preferences
  A-->>R: AccessGrant（account.profile.view）
  R->>N: get(principal.user_id)
  N->>Q: list_for_user(user_id)
  Q->>DB: SELECT account_notification_preference WHERE user_id
  N->>N: 依 configurable_events() 的順序組六列；缺列的事件兩個頻道都當開啟，不建列（S49）
  N-->>R: NotificationPreferencesData
  R-->>C: 200 成功外層
```

### Scenario: 改姓名後側欄立刻更新

涵蓋 `01-04-S05`、`S06`、`S07`、`S08`、`S10`、`S60`。側欄「立刻更新」由前端在成功後 invalidate `getCurrentSession`，後端只需讓那一支讀到新姓名。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as ProfileRouter
  participant P as ProfileService
  participant U as UserRepository
  participant DB as 資料庫
  C->>A: PATCH /api/v1/current-profile（name、contactInfo；X-CSRF-Token）
  A-->>R: AccessGrant（account.profile.edit）
  R->>R: request schema：name 去前後空白後 1–100 字；contactInfo 0–255 字、不去空白、不檢查格式；未宣告欄位拒收
  alt 姓名空白（S06）、超過 100 字（S60）、聯絡方式超過 255 字（S10）
    R-->>C: 422，不寫資料庫
  end
  R->>P: update(principal.user_id, name, contact_info)
  P->>U: get_by_id(user_id)
  U->>DB: SELECT users
  P->>DB: UPDATE users SET name, contact_info, updated_at（聯絡方式空字串照存，S08）
  P->>DB: commit
  P-->>R: ProfileData（同上，遮蔽後）
  R-->>C: 200 成功外層；之後 GET /api/v1/current-session 讀到新的 name（S05）
```

### Scenario: 改密碼成功只踢掉其他裝置

涵蓋 `01-04-S37`、`S38`、`S39`、`S41`、`S43`、`S85`、`S86`，`01-05-S13`、`S14`。`S40`（兩次不一致）只在前端比，`S42`、`S44`、`S45` 是畫面。

```mermaid
sequenceDiagram
  participant C as Client（裝置 A）
  participant A as require_permission（core）
  participant R as ProfileRouter
  participant S as PasswordChangeService
  participant H as PasswordHasher
  participant U as UserRepository
  participant T as PasswordTokenRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>A: PUT /api/v1/current-password（currentPassword 可省略、newPassword；X-CSRF-Token）
  A-->>R: AccessGrant（account.profile.edit；principal.session_id = A 這一段）
  R->>R: request schema：newPassword 8–1024 字且合組成規則；currentPassword 若有則 1–1024 字
  alt newPassword 不合規則（S41）
    R-->>C: 422，不寫資料庫
  end
  R->>S: change(principal, current_password, new_password, now)
  S->>H: hash(new_password)（在任何寫入之前）
  S->>U: get_by_id(user_id)
  U->>DB: SELECT users
  alt 帳號有本地密碼
    S->>H: verify(hashed_password, current_password or "")
    alt 不相符（S38）
      S-->>C: 400 ACCOUNT_CURRENT_PASSWORD_INVALID；不寫資料庫、不經過登入失敗鎖定（S39 每次都同一句）
    end
  else 沒有本地密碼（S43：已連結 Google、第一次補設）
    Note over S: 不看 currentPassword
  end
  S->>DB: UPDATE users SET hashed_password（credential_version 不變）
  S->>T: invalidate_open_for_user(user_id, now)
  T->>DB: UPDATE account_password_token SET invalidated_at（S85、S86）
  S->>SS: revoke_others(user_id, principal.session_id, now)
  SS->>DB: UPDATE account_session SET revoked_at WHERE user_id AND id ≠ A AND revoked_at IS NULL
  S->>DB: commit
  R-->>C: 204，不發也不清 cookie；A 的 access token 照常可用（S37、01-05-S13）
  Note over C,DB: 裝置 B 的下一個請求與延續：登入狀態已撤銷 → 401（01-05-S13、S14）
```

### Scenario: 改動中途失敗就全部回到原狀

涵蓋 `01-05-S21`。測試直接建構 `PasswordChangeService`，從建構子注入一個 `revoke_others` 會丟例外的 `SessionService` 子類別（不用 mock、不替換 `app` 物件、不寫 `dependency_overrides`）。

```mermaid
sequenceDiagram
  participant C as 測試
  participant S as PasswordChangeService
  participant T as PasswordTokenRepository
  participant SS as SessionService（測試替身）
  participant DB as 資料庫
  C->>S: change(principal, current, new, now)
  S->>DB: UPDATE users SET hashed_password
  S->>T: invalidate_open_for_user(...)
  S->>SS: revoke_others(...)
  SS-->>S: 例外
  S->>DB: rollback（密碼、設定密碼連結、所有登入狀態都回到原狀）
  S-->>C: 例外原樣往上丟（經 HTTP 時是 500 INTERNAL_ERROR）
  Note over C,DB: 舊密碼仍可登入，重設連結仍可用，兩台都還登入著
```

### Scenario: 儲存通知設定

涵蓋 `01-04-S51`、`S52`、`S50`、`S90`。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission（core）
  participant R as ProfileRouter
  participant N as NotificationPreferenceService
  participant Q as NotificationPreferenceRepository
  participant DB as 資料庫
  C->>A: PUT /api/v1/notification-preferences（events：每列 eventKey、inAppEnabled、emailEnabled；X-CSRF-Token）
  A-->>R: AccessGrant（account.profile.edit）
  R->>R: request schema：每個值是 StrictBool、未宣告欄位拒收；model validator 檢查事件鍵恰好是 configurable_events() 各一次（未知、重複、缺漏都拒絕）
  alt 不符
    R-->>C: 422（errors[].code = notification_events），不寫
  end
  R->>N: replace(principal.user_id, items)
  N->>Q: replace_for_user(user_id, rows)
  Q->>DB: DELETE WHERE user_id；INSERT 六列
  N->>DB: commit（PostgreSQL 並發撞主鍵時 rollback 後重做一次）
  N-->>R: NotificationPreferencesData（依登錄順序）
  R-->>C: 200 成功外層（S51）；之後任何裝置 GET 讀到同一份（S52）；不看 mail_configured()（S90）
```

### Scenario: 連結 Google 帳號後所有裝置重新登入

涵蓋 `01-04-S63`、`S70`、`S77`、`S88`，`01-05-S19`。

```mermaid
sequenceDiagram
  participant C as Client（個人設定 → Google → 回程頁）
  participant A as require_permission（core）
  participant R as ProfileRouter
  participant L as GoogleLinkService
  participant F as GoogleOidcFlow
  participant G as Google
  participant U as UserRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>A: POST /api/v1/google-link-authorizations（{}；X-CSRF-Token）
  A-->>R: AccessGrant（account.profile.edit）
  R->>L: begin(principal)
  L->>U: get_by_id(user_id)
  alt 已經連結過
    L-->>C: 400 ACCOUNT_GOOGLE_LINK_FAILED
  end
  L->>F: begin(intent=link, binding=(user_id, session_id))
  alt 部署沒有設定 Google
    F-->>C: 409 ACCOUNT_GOOGLE_UNAVAILABLE
  end
  F-->>L: 授權網址、簽章過的流程 cookie（state 以 link. 開頭，見 T1）
  R->>R: SessionCookies.set_oidc_flow
  R-->>C: 200 成功外層（authorizationUrl）；前端整頁導向 Google
  Note over C,G: 使用者在 Google 那一側同意後帶 code 與 state 回到回程頁
  C->>A: POST /api/v1/google-links（code、state；X-CSRF-Token）
  A-->>R: AccessGrant（account.profile.edit）
  R->>L: complete(principal, code, state, 流程 cookie, now)
  L->>F: identify(code, state, flow_cookie, intent=link)
  F->>F: 驗簽章、到期、state、用途是 link
  F->>G: 以 code 與 PKCE verifier 換 ID token（交易外）
  G-->>F: GoogleIdentity（sub、email、email_verified）
  F-->>L: GoogleFlowResult（綁定、顯示用 Email）
  L->>L: 綁定的 user_id 與 session_id 必須是呼叫者這一段；不看 email_verified 與 Email 是否相同（S70）
  L->>U: get_by_google_subject(sub)、get_by_id(user_id)
  U->>DB: SELECT users
  L->>DB: UPDATE users SET google_subject、google_email、hashed_password = NULL、credential_version + 1；flush
  L->>SS: revoke_all(user_id, now)
  SS->>DB: UPDATE account_session SET revoked_at（不寫 logged_out_at）
  L->>DB: commit；不呼叫 invalidate_open_for_user（S88）
  R->>R: SessionCookies.clear、clear_oidc_flow
  R-->>C: 204；前端回登入頁，不顯示說明（S77）
  Note over C,DB: 其他裝置的下一個請求 → 401；之後只能用 Google 登入，直到補設密碼或用重設連結（S63、01-05-S19）
```

### Scenario: Google 驗證不通過後回到個人設定

涵蓋 `01-04-S66`、`S67`、`S69`。`S65`（在 Google 那一側取消）時 Google 帶 `error` 回來，前端看 `state` 的 `link.` 前綴直接回個人設定，不呼叫後端；`S74`、`S75`（橫幅收起）是前端。

```mermaid
sequenceDiagram
  participant C as Client（回程頁）
  participant A as require_permission（core）
  participant R as ProfileRouter
  participant L as GoogleLinkService
  participant F as GoogleOidcFlow
  participant G as Google
  participant U as UserRepository
  participant DB as 資料庫
  C->>A: POST /api/v1/google-links（code、state）
  alt 這一台的登入狀態已失效
    A-->>C: 401 AUTH_REQUIRED（前端的延續機制先試一次，仍失敗則回登入頁）
  end
  A-->>R: AccessGrant
  R->>L: complete(...)
  L->>F: identify(..., intent=link)
  alt 流程 cookie 不在、偽造、過期、state 不同、用途是 login
    F-->>L: 流程不成立
  else Google 換 token 失敗或 ID token 驗不過（S66）
    F->>G: exchange
    G-->>F: 錯誤
  end
  L->>U: get_by_google_subject(sub)
  U->>DB: SELECT
  alt 那個 Google 帳號已連到別的帳號（S69）；綁定不是呼叫者；呼叫者已經連結；UPDATE 撞到 google_subject 唯一限制
    L->>DB: rollback（兩個帳號都不變）
  end
  L-->>R: 一律 GoogleLinkFailedError
  R->>R: response_hook = SessionCookies.clear_oidc_flow（只清流程 cookie）
  R-->>C: 400 ACCOUNT_GOOGLE_LINK_FAILED，不說明原因、不透露那個 Google 帳號屬於誰；所有登入狀態不變（S67）
```

### Scenario: 用 Google 登入後顯示的 Email 跟著更新

涵蓋 `01-04-S71`；修改既有的 Google 登入。

```mermaid
sequenceDiagram
  participant C as Client（登入頁回程）
  participant R as AccountRouter.create_google_session
  participant L as GoogleLoginService
  participant F as GoogleOidcFlow
  participant U as UserRepository
  participant SS as SessionService
  participant DB as 資料庫
  C->>R: POST /api/v1/google-sessions（code、state）
  R->>L: complete(code, state, 流程 cookie, source, now)
  L->>F: identify(..., intent=login)
  alt 流程 cookie 的用途是 link
    F-->>C: 400 ACCOUNT_GOOGLE_FLOW_INVALID（既有碼）
  end
  F-->>L: GoogleFlowResult（identity、display_email）
  L->>U: get_by_google_subject(sub)
  alt 已連結
    L->>DB: UPDATE users SET google_email = display_email（與先前相同就不寫）
  else 依既有規則自動連結既有帳號
    L->>DB: UPDATE users SET google_subject、google_email、hashed_password = NULL、credential_version + 1
    L->>SS: revoke_all(user_id, now)
  end
  L->>SS: start(user, source, now)
  L->>DB: commit
  R-->>C: 201（既有回應不變）；之後 GET /api/v1/current-profile 顯示新的 Google Email
```

## 常駐文件異動

規劃階段已改好，內容以常駐文件為準；這裡只摘要。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                         | 異動 | 摘要                                                                                                                                                                                                                                                                                                                                      |
| :------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                  | 修改 | `account` 列加七個 operationId；契約欄加承接 01-04 的 capability                                                                                                                                                                                                                                                                          |
| §預定模組與資料表歸屬      | 修改 | `account` 列：model 7 張（加 `account_notification_preference`）；未實作改成 `account_email_change_request`、`user_deletion_request`、01-04 的換 Email 與頭像、06-01 的頁面                                                                                                                                                               |
| §account（開頭）           | 修改 | 加一段個人設定：七個端點、`require_permission`、改密碼與連結 Google 的登入狀態後果、作廢設定密碼連結的範圍                                                                                                                                                                                                                                |
| §account 分層表            | 修改 | Router 與 Schemas 改成套件並列出新 handler 與 schema；Repository 加 `NotificationPreferenceRepository` 與 `revoke_all_except`；Models 加一張表與 `google_email`                                                                                                                                                                           |
| §account `service/` 檔案表 | 修改 | 新增 `google_flow.py`、`google_link.py`、`profile.py`、`password_change.py`、`notification_preferences.py`；修改 `google.py`、`session.py`（`revoke_others`）、`errors.py`（新增兩個類別 `ACCOUNT_CURRENT_PASSWORD_INVALID`、`ACCOUNT_GOOGLE_LINK_FAILED`；原有十一個類別不動，檔案共十三個）；Google 時間的摺疊區塊改指 `GoogleOidcFlow` |
| §account 分層與類別        | 修改 | Class 圖加 `ProfileRouter`、四個 service、`GoogleOidcFlow`、`NotificationPreferenceRepository`、`NotificationEventRegistry` 與連線；`GoogleLoginService` 改連 `GoogleOidcFlow`；兩個 session 類別加方法                                                                                                                                   |
| §account 主要情境          | 新增 | 兩張：「改密碼成功只踢掉其他裝置」「連結 Google 帳號後所有裝置重新登入」（本文同名兩張的精簡版）                                                                                                                                                                                                                                          |
| §`core/` 各模組            | 新增 | `notification_events.py` 一列                                                                                                                                                                                                                                                                                                             |
| §已知限制                  | 修改 | 授權第 2、4 步那一列：平台層的正式端點只有個人設定掛 `require_permission`                                                                                                                                                                                                                                                                 |
| §決策紀錄                  | 新增 | 一列：個人設定的端點與類別、`revoke_others`、套件化、`notification_events.py`；改密碼不加 `credential_version`                                                                                                                                                                                                                            |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動（兩個新錯誤碼、七個新端點的角色與遮蔽）屬 `api-contract.md`，不在本文。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

字典先改、ER 依字典同步，`pnpm check:er` 在本 worktree 執行通過（2026-12-01）。表數 44、單欄 FK 42 不變，欄數 382 → 383（加 `users.google_email`，字典的 §規模、附錄算式與 ER 的摘要一併改）。`account_email_change_request` 不動，留給 #868。已落地標記由 `dba` 在 migration 落地後加。schema 只由一個新的 Alembic revision 建立。

| 表                                | 異動 | 欄位／索引                                                                                                                                                                     | 波及的表（依字典 FK 與被參照）                                                                                                                                      | Alembic migration 可逆                                                                                                           | SQLite 與 PostgreSQL 的差異                                                                                                                                                   |
| :-------------------------------- | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                           | 修改 | 加 `google_email varchar(254)` 可空；不加索引或唯一                                                                                                                            | 被 `account_session`（RESTRICT）、`account_password_token`（CASCADE）、`account_notification_preference`（CASCADE）與其他組的多張表參照；只加一個可空欄，不影響它們 | 可逆：down 移除這一欄（顯示用 Email 遺失，下次 Google 登入時重新寫入）。**SQLite 的 down 不得重建 `users`**，見 §技術待決問題 T2 | up 在兩邊都是 `ADD COLUMN`（可空、無預設值，SQLite 不重建表）；down 在 PostgreSQL 是 `DROP COLUMN`，在 SQLite 要用原生的 `ALTER TABLE … DROP COLUMN`（SQLite 3.35 起）        |
| `account_notification_preference` | 新增 | 複合 PK `(user_id, event_key)`；`user_id` FK → `users.id` CASCADE；`event_key varchar(64)`，**不加 CHECK**；`in_app_enabled`、`email_enabled` boolean NOT NULL、無資料庫預設值 | 只參照 `users`；沒有表參照它                                                                                                                                        | 可逆：down 刪表（偏好回到「從來沒存過」＝全部開啟）                                                                              | boolean 在 SQLite 是 0／1；CASCADE 在 SQLite 依賴 `PRAGMA foreign_keys=ON`（`core.db` 每條連線都開）；並發儲存只有 PostgreSQL 可能撞主鍵（service 重做一次），SQLite 一把寫鎖 |

不寫入任何資料列（偏好缺列即全開，不必回填）。`account_password_token` 只改字典的「寫入者」文字（補設密碼也作廢、連結 Google 不作廢），結構不變。

## 部署與設定

- 不新增環境變數：Google 沿用三個 `GOOGLE_*` 與同一個 `GOOGLE_REDIRECT_URI`；Google Cloud 端不必多登記轉址位址（連結與登入共用同一個回程頁，見 T1）
- 不新增背景工作或每日工作

## 給 #868 的接縫

#868（換 Email）會沿用而不必改的地方：

- 作廢一次性連結：`PasswordTokenRepository.invalidate_open_for_user(user_id, now)`，在新 Email 驗證成功的同一筆交易呼叫，做法同本次的 `PasswordChangeService`
- 撤銷全部登入狀態：`SessionService.revoke_all(user_id, now)` 加 `credential_version + 1`，做法同本次的 `GoogleLinkService`
- 端點與 schema 的位置：`router/profile.py`、`schemas/profile.py`、`service/` 加檔；寫入端點掛 `require_permission(account.profile.edit)`；驗證落地頁那一支不需要登入，屆時要在 `core.csrf.CSRF_EXEMPT_OPERATIONS` 加一條（理由同既有的點驗證連結）
- `ProfileData` 加「待驗證的 Email 變更」欄位是增加欄位，不是 BREAKING；本次的 `mask_email` 與 `getAuthOptions.selfRegistrationEnabled`（＝有設定寄信服務）可直接用
- 字典的 `account_email_change_request` 維持原樣，由 #868 的 `sd` 依它的設計校正

## 測試

後端測試在 SQLite 與 PostgreSQL 兩個回合都跑。整合測試不替換 `app` 物件、不寫 `dependency_overrides`、不用 mock（`test-boundary-checks`）：Google 沿用 `tests/support/google_oidc.py` 的 `FakeGoogle`；要讓內部步驟失敗時，直接建構 service 並從建構子注入測試替身類別。

| 層          | 檔案（建議）                                           | 驗什麼                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 對應                                                         |
| :---------- | :----------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------- |
| unit        | `tests/unit/test_mask_email.py`                        | 遮蔽規則的各種長度與多個 `.`；結果不含完整的本地部分                                                                                                                                                                                                                                                                                                                                                                                                                            | `S01`、D8                                                    |
| unit        | `tests/unit/test_notification_events.py`               | 登錄有六個可設定事件、順序固定、鍵不重複、鍵長度 ≤ 64                                                                                                                                                                                                                                                                                                                                                                                                                           | `S50`、Hard Rule 5                                           |
| unit        | `tests/unit/test_google_flow.py`                       | 流程 cookie 帶 `intent` 與綁定；用途不符、舊 cookie 沒有 `intent` 時當 `login`；連結用途的 `state` 有 `link.` 前綴；顯示用 Email 的正規化與超長時為 `None`                                                                                                                                                                                                                                                                                                                      | D3、T1                                                       |
| integration | `tests/integration/test_profile.py`                    | 讀：回應鍵的集合恰好是 allowlist、Email 已遮蔽、`hasPassword`、Google 未連結／已連結有 Email／已連結沒有 Email；改：姓名去空白、空白與 101 字 `422`、聯絡方式空字串可存與 256 字 `422`、未宣告欄位 `422`；改完 `getCurrentSession` 讀到新姓名；未登入 `401`；寫入沒帶 CSRF `403`；矩陣把 `account.profile.edit` 關掉時 `403`                                                                                                                                                    | `S01`、`S02`、`S04`～`S08`、`S10`、`S60`、`S64`、`S72`       |
| integration | `tests/integration/test_password_change.py`            | 兩台登入：A 改密碼 `204`、A 繼續操作 `200`、B 下一個請求 `401`、B 延續 `401`；現有密碼錯 `400`、連續五次都同一句、之後正確密碼登入不被鎖；沒有本地密碼的帳號不帶 `currentPassword` 成功、之後可用 Email 與密碼登入；`credential_version` 不變；改密碼與補設密碼之後，先前申請的重設連結經 `createPasswordLinkCheck` 回 `ACCOUNT_LINK_UNUSABLE`；`newPassword` 6 字元 `422`                                                                                                      | `S37`～`S39`、`S41`、`S43`、`S85`、`S86`、`01-05-S13`、`S14` |
| integration | `tests/integration/test_password_change_atomicity.py`  | 直接建構 `PasswordChangeService`，注入 `revoke_others` 丟例外的 `SessionService` 子類別：例外往上丟、密碼雜湊沒變、設定密碼連結沒被作廢、兩段登入狀態都沒撤銷                                                                                                                                                                                                                                                                                                                   | `01-05-S21`                                                  |
| integration | `tests/integration/test_notification_preferences.py`   | 從來沒存過：六列全開且沒有寫入任何列；存一次後重讀一致；另一段登入狀態（另一台）讀到同一份；缺列、重複、未知鍵 `422`；沒有寄信服務的 app 照樣可存、可讀回                                                                                                                                                                                                                                                                                                                       | `S49`～`S52`、`S90`                                          |
| integration | `tests/integration/test_google_link.py`                | 以 `FakeGoogle`：開始時設流程 cookie、已連結 `400`、沒設定 Google `409`；完成：`204`、三個登入 cookie 被清、`google_subject` 與 `google_email` 寫入、密碼清掉、`credential_version` 加一、另一台 `401`、先前申請的重設連結仍可用來設密碼；Google Email 與平台不同且未驗證可連結；失敗：state 不同、流程 cookie 偽造或用途是 login、Google 驗證不過、那個 Google 帳號已連到別的帳號（兩個帳號都不變）、綁定的是另一段登入狀態——一律同一個 `400`、只清流程 cookie、兩台都還登入著 | `S63`、`S66`、`S67`、`S69`、`S70`、`S77`、`S88`、`01-05-S19` |
| integration | `tests/integration/test_google_login.py`（既有，擴充） | 已連結帳號登入時 `google_email` 更新；自動連結時寫入；連結用途的流程 cookie 拿來登入回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`                                                                                                                                                                                                                                                                                                                                                        | `S71`、D3                                                    |
| integration | `tests/integration/test_migrations.py`（既有，擴充）   | 新 revision 在兩種資料庫 up → down → up；**SQLite 的 down 在已有 `account_session` 與 `account_password_token` 列時成功，且那些列還在**                                                                                                                                                                                                                                                                                                                                         | T2                                                           |
| unit        | 既有的 import 與 OpenAPI 檢查                          | `uv run lint-imports` 在 router 與 schemas 套件化後通過；operationId 唯一、匯出的 `openapi.json` 與前端產生的 client 同步                                                                                                                                                                                                                                                                                                                                                       | T5、api-agent-rules                                          |

前端負責的列（`S03`、`S09`、`S40`、`S42`、`S44`～`S48`、`S53`～`S59`、`S61`、`S65`、`S68`、`S74`、`S75`、`02-01-S83`）與 #725 的 `reset-password-view.test.tsx:592` 由 ui-design 與 `tasks.md` 的前端組負責；e2e 至少走一次「改密碼只踢掉其他裝置」。

## 技術待決問題

| #   | 問題                                                                                                                                                                                                                                             | 建議                                                                                                                                                                                                                                                                                                                                                                                | 影響                                                                          |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| T1  | Google 回程頁怎麼分辨「登入」與「連結」？只有一個 `GOOGLE_REDIRECT_URI`；使用者在 Google 那一側取消時（`S65`）回程頁拿不到後端的判斷（對應 ui-design 待決 2）                                                                                    | 後端開始連結時發的 `state` 以 `link.` 開頭（登入的 `state` 維持不帶前綴；`new_opaque_token` 不含 `.`），回程頁只看前綴決定呼叫 `createGoogleLink` 或 `createGoogleSession`、或取消時回個人設定；前綴不是祕密，竄改會讓整個 `state` 與簽章過的 cookie 不符而失敗。回程頁要移出 `PublicOnlyRoute`（ui-design 已提）。替代：前端在 `sessionStorage` 記標記，但換分頁或被清掉時會走錯路 | `api-contract.md` 寫明 `state` 的這個形狀；ui-design 待決 2；`GoogleOidcFlow` |
| T2  | `users.google_email` 的 down 在 SQLite：`render_as_batch` 會重建 `users`，而 `core.db` 的 engine 每條連線開 `PRAGMA foreign_keys=ON`，重建時 `DROP TABLE users` 會被 `account_session` 的 RESTRICT 擋下，或依 CASCADE 刪掉設定密碼連結與通知偏好 | down 以原生 `ALTER TABLE users DROP COLUMN google_email` 移除（SQLite 3.35 起支援沒有索引與限制的欄；B5 例外 (2) 的 DDL，在 migration docstring 寫明），或以 `batch_alter_table(..., recreate="never")` 達成同樣效果；`test_migrations.py` 在有參照列的資料庫上做 up → down → up                                                                                                    | `dba` 的 migration 與測試                                                     |
| T3  | 遮住一部分的 Email 怎麼遮：prototype 只有一個例子 `ms.***@gmail.com`                                                                                                                                                                             | 本地部分長度大於 3 時留前 3 個字元、否則只留第 1 個，後面接 `***`；網域完整顯示。由 `api-contract.md` 定案並寫成範例                                                                                                                                                                                                                                                                | `mask_email`、`api-contract.md`                                               |
| T4  | 匿名化（ADR-008 D7）還沒有實作，它要清 `users.google_email`                                                                                                                                                                                      | 字典已寫明；做匿名化的 change 照字典做，本單不實作                                                                                                                                                                                                                                                                                                                                  | 之後的資料保留與匿名化 change                                                 |
| T5  | Router 與 schemas 拆成套件之後，`Only the assembly point imports routers`（protected）與 `Module layers` 契約是否照樣通過                                                                                                                        | `router/__init__.py` import 自己套件內的 `auth`、`profile` 屬套件內部，`app.main` 照舊只 import `app.modules.account.router`；`service/`、`repository/` 已是同樣的套件寫法。實作的第一步先拆套件、行為不變，跑 `uv run lint-imports` 確認；若 protected 契約擋下套件內部的 import，停下來回報，不以放寬行數上限或改契約繞過                                                         | `tasks.md` 的第一組                                                           |
| T6  | 通知事件鍵的名稱：規格只有中文名稱與「來源給的英文識別名」，本 repo 找不到那些識別名                                                                                                                                                             | 用 §Class Diagram 下方列的六個鍵；#740 加第 7、8 列時標 `configurable=False`。前端的事件名稱與觸發說明以事件鍵當語言檔的鍵                                                                                                                                                                                                                                                          | `core.notification_events`、前端語言檔、#740                                  |
| T7  | 改密碼不加 `credential_version`（D1）：其他裝置手上的 access token 在 15 分鐘內仍通過簽章，只靠 principal loader 每次讀登入狀態擋下                                                                                                              | 接受：ADR-004 D2 已定每個已驗證的請求都從資料庫重讀登入狀態，撤銷在下一個請求就生效；這正是 `revoke_all` 之外既有的防線。不另加「保留這一台的版本號」機制                                                                                                                                                                                                                           | 無；`security-agent-rules` S4 的列舉不必改                                    |

## 給 `planner` 的提示

- spec delta：個人資料、改密碼、通知偏好、連結 Google 可放進一個新的 capability（例如 `profile-settings`）；改密碼保留這一台、連結 Google 撤銷全部，修改既有 `login-session`；Google 流程 cookie 的用途與 `google_email` 的更新修改 `account-login`。名稱由 `planner` 定，`backend-modules.mdx` 的模組一覽跟著寫
- `tasks.md` 的分組建議：router 與 schemas 套件化（T5，先做、行為不變）→ migration 與 model（`dba`，含 T2）→ `core.notification_events` → `SessionService.revoke_others` → 個人資料 → 改密碼 → 通知偏好 → `GoogleOidcFlow` 抽出 → 連結 Google 與登入的 `google_email` → 前端 → 常駐文件依實作校正
- 七個 operationId 由 `api-contract.md` 定案；本文用的名稱與 ui-design 不一致的只有開始連結（本文 `createGoogleLinkAuthorization`、ui-design `createGoogleLink`），`createGoogleLink` 在本文是完成連結；ui-design 列的換 Email 那幾支屬 #868
