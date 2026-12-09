# System Design

本單的核心是「兩格權限關掉之後，畫面與後端各自怎麼認」。後端有五處行為改動（個人資料回應加 `canEdit`、通知設定儲存改看檢視格、九個個人設定寫入多檢查檢視格、換 Email 驗證連結看編輯格、儀表板新增一支讀取），都沿用現有授權底層；前端落點寫在「前端落點」一節，因為待決 2、3、4、8 的答案主要落在那裡。

## 設計結論

先列結論，細節在後面各節。待決的編號沿用 `system-analysis.md`。

| 待決                                 | 結論                                                                                                                                                                                                                                                   | 一句理由                                                                                                 |
| :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| 1 通知設定歸誰管                     | 以 `docs/specs/` 為準：`PUT /notification-preferences` 改掛 `account.profile.view`，不再看 `account.profile.edit`；`notification-preferences` 主規格在本單 spec delta 修改                                                                             | `config.yaml` 規定衝突時 `docs/specs/` 為準；規格 01-04 第 9 條、Q62 已定案，檢視被關掉時第 5 條仍擋下它 |
| 2 要不要多頁共用的「讀自己的權限格」 | 不做 (a)。個人設定的 `getCurrentProfile` 回應加 `canEdit`；儀表板新增 `dashboard` 模組的一支讀取，回兩個布林                                                                                                                                           | 兩頁各自帶出自己要的格，不需要新的共用端點；共用端點等 #730 之後有第三個呼叫者再另開單                   |
| 3 403 怎麼分是哪一格                 | 不改 403 的內容。寫入被 `403 PERMISSION_DENIED` 擋下後，前端重讀 `getCurrentProfile`：讀取也 403 是「檢視」被關，讀取成功且 `canEdit=false` 是「編輯」被關                                                                                             | `PermissionDeniedError` 刻意不帶原因（`app/core/authz.py`），加原因欄位會把矩陣內容洩給任何被擋的呼叫者  |
| 4 已開著的頁籤怎麼判定               | 照規格 07-02 §開啟頁籤與去重與 Q7，不另訂規則；頁籤已存在（含重新整理後從 sessionStorage 還原的）算已開著，這次到達才新開出來的算沒開著                                                                                                                | 07-02 已寫「已開著就切過去、沒開著才新開」，Q7 已寫頁籤只在同一瀏覽器分頁內還原                          |
| 5 換 Email 連結看哪個帳號            | 看這筆待驗證變更所屬帳號的系統角色（讀 `users.role`），與點連結的人登入與否、登入哪個帳號無關                                                                                                                                                          | 規格第 11、13 條與 `S204` 口徑一致，無歧義                                                               |
| 6 前往 Google 回程那一格已關         | 九個個人設定寫入（含 `createGoogleLink`、`createGoogleLinkChange`）原本只掛 `REQUIRE_EDIT`，本單在路由多掛 `REQUIRE_VIEW`，兩格都要開；回程在編輯格或檢視格關掉時被 `403` 擋在 service 之前，不新增 service 行為；前端 callback 不帶失敗旗標回個人設定 | 規格第 10 條已寫「不生效、換成鎖住的樣子、不另加說明」                                                   |
| 7 其他版面的入口                     | 本單範圍內沒有其他受「建立新任務」「檢視任務列表」影響的現有入口；規格 02-01 對管理員與專案負責人版面的「查看全部」與 IAA 卡沒寫這兩格關掉時顯示或隱藏，記成待決（見「待決與風險」T3）                                                                 | 前端只有卡 A 連到任務列表；其他版面還沒實作                                                              |
| 8 被擋下說明的 kind                  | `blockedNoticeKinds` 只加 `profileView` 一個；不為 #730 預留                                                                                                                                                                                           | #730 之後自己加，機制本來就是以 kind 區分的 union                                                        |
| 9                                    | 不在本單範圍                                                                                                                                                                                                                                           | 維護者指示略過                                                                                           |

## 分層與類別

### 這次動到的類別

粗體標「新」的是新增，其餘是修改既有的。`Authorizer`、`PermissionMatrixProvider`、`Principal`、`require_permission`、`AdminPermissionMatrixProvider` 都是沿用的 `app/core/` 與 `admin` 既有元件，沒有新增矩陣讀取。

```mermaid
classDiagram
  direction LR

  class ProfileRouter {
    <<router account/router/profile.py>>
    +get_current_profile(request, response, grant, service, can_edit bool, expected_account_id) ApiResponse~ProfileData~
    +update_notification_preferences(request, body, grant, service) ApiResponse~NotificationPreferencesData~
  }
  class AuthRouter {
    <<router account/router/auth.py>>
    +create_email_change_verification(request, body, service) Response
  }
  class GoogleLinkRouter {
    <<router account/router/google_link.py 不改>>
    +create_google_link(...) Response
    +create_google_link_change(...) Response
  }
  class DashboardRouter {
    <<router dashboard/router.py 新>>
    +get_dashboard_entry_access(request, grant, service) ApiResponse~DashboardEntryAccessData~
  }

  class ProfileService {
    <<service>>
    +get(owner UUID, now datetime, can_edit bool) ProfileData
    +update(owner, name, contact_info, now) ProfileData
  }
  class NotificationPreferenceService {
    <<service 不改>>
    +replace(user_id UUID, items) NotificationPreferencesData
  }
  class EmailChangeVerificationService {
    <<service>>
    +verify(raw_token str, device_refresh str, now datetime) EmailChangeVerified
    -_change(raw_token, device_refresh, now) EmailChangeVerified
  }
  class DashboardService {
    <<service 新>>
    +entry_access(role SystemRole) DashboardEntryAccessData
  }

  class UserRepository {
    <<repository 不改>>
    +get_by_id(user_id UUID) User
  }
  class EmailChangeRequestRepository {
    <<repository 不改>>
    +take_if_usable(user_id, token_hash, now) bool
  }

  class ProfileData {
    <<schema 修改>>
    +can_edit bool
  }
  class DashboardEntryAccessData {
    <<schema 新>>
    +can_create_task bool
    +can_view_task_list bool
  }

  class Authorizer {
    <<core 修改>>
    +authorize(principal, key, db, ...) AccessGrant
    +allows_system_role(key PermissionKey, role SystemRole, db AsyncSession) bool
  }
  class get_authorizer {
    <<core dependency 新>>
    +get_authorizer(request Request) Authorizer
  }
  class require_permission {
    <<core dependency 修改內部>>
  }
  class PermissionMatrixProvider {
    <<core protocol 不改>>
    +lookup(db, layer, key, role_keys) MatrixLookup
  }
  class User {
    <<model 不改>>
    +id UUID
    +role str
  }

  ProfileRouter --> ProfileService : Depends
  ProfileRouter --> Authorizer : can_edit 用 allows_system_role
  AuthRouter --> EmailChangeVerificationService : Depends
  DashboardRouter --> DashboardService : Depends
  ProfileService ..> ProfileData
  DashboardService ..> DashboardEntryAccessData
  DashboardService --> Authorizer : 兩次 allows_system_role
  EmailChangeVerificationService --> Authorizer : 驗證連結看帳號的格
  EmailChangeVerificationService --> UserRepository
  EmailChangeVerificationService --> EmailChangeRequestRepository
  UserRepository --> User
  get_authorizer --> Authorizer
  require_permission --> get_authorizer
  Authorizer --> PermissionMatrixProvider
```

說明：

- Router 都不碰 Repository。`ProfileRouter` 直接用 `Authorizer.allows_system_role` 算 `can_edit`，與 `require_permission` 同屬「授權」這件事，不是資料存取（[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)：權限檢查走 `app/core/` 的 dependency）。
- `ProfileService.get` 不自己判斷權限，只把 Router 算好的 `can_edit` 放進 `ProfileData`；`update` 與頭像 `PUT` 能走到這裡就代表 `account.profile.edit` 已過關，回應固定 `can_edit=true`。
- `EmailChangeVerificationService` 沒有 `Principal`（連結不需要登入），所以不能用 `require_permission`；它建構時多收一個 `Authorizer`，由 `get_authorizer` 提供，與請求同一個 `AsyncSession`。
- `DashboardService` 只有權限讀取，沒有表、沒有 Repository，符合 `backend-modules.mdx` §02-01 儀表板怎麼取資料「沒有表」的規劃；之後 #766 把任務角色摘要接進來時，由它呼叫 `task` 的 service 公開函式（現在不呼叫任何別的模組，不需要 `ignore_imports`）。

### 沿用與新增的 `app/core/` 元件

| 元件                                       | 沿用或新增                      | 說明                                                                                                                                                                                                                                                                                                    |
| :----------------------------------------- | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Authorizer`（`core/authz.py`）            | 沿用，加一個方法                | 加 `allows_system_role`。第 3a 至 3d 步的判定（金鑰在白名單且啟用、層級相符、版本列存在、格存在且至少一格開）原樣重用 `_resolve_spec`、`_require_cell`，不複製一份規則                                                                                                                                  |
| `PermissionMatrixProvider`、`MatrixLookup` | 沿用                            | `AdminPermissionMatrixProvider` 的 `lookup` 不改                                                                                                                                                                                                                                                        |
| `require_permission`                       | 沿用，內部改用 `get_authorizer` | 對外簽章與行為不變；只把「從 `app.state` 組出 `Authorizer`」那幾行抽成 `get_authorizer`，兩處共用                                                                                                                                                                                                       |
| `get_authorizer`（`core/authz.py`）        | 新增                            | 搜過：`grep -rn "permission_matrix_provider\|def allows\|def is_allowed\|def can_" backend/app` 只有 `require_permission` 與 `main.py` 讀寫 `app.state`，沒有任何「問一格開或關、回布林」的現成函式。呼叫端有三個（個人設定、儀表板、換 Email 連結），不能各自複製一份 `app.state` 取值與例外吞掉的邏輯 |
| `PermissionDeniedError`                    | 沿用                            | 不加欄位、不加原因                                                                                                                                                                                                                                                                                      |
| `PERMISSION_REGISTRY`、`PermissionKey`     | 沿用                            | 用到 `ACCOUNT_PROFILE_VIEW`、`ACCOUNT_PROFILE_EDIT`、`DASHBOARD_VIEW`、`TASK_CREATE`、`TASK_LIST_VIEW`，四格都是 `system` 層，皆已登錄、已啟用                                                                                                                                                          |

## 關鍵情境

標題用規格書驗收標準的名稱。畫面層的判斷（導回儀表板、換無權限畫面、換鎖住的樣子）寫在 Note，圖止於 Router 回傳回應。

### Scenario: 檢視權限關掉時直接開網址被帶回儀表板（01-04-S175）與檢視權限關掉時從側欄進入被帶回儀表板（S174）

```mermaid
sequenceDiagram
  participant Client as 前端
  participant Auth as get_current_principal
  participant Perm as require_permission(ACCOUNT_PROFILE_VIEW)
  participant Router as ProfileRouter
  participant Authz as Authorizer
  participant Matrix as PermissionMatrixProvider
  participant DB

  Client->>Auth: GET /api/v1/current-profile（cookie）
  alt 沒有有效登入狀態
    Auth-->>Client: 401
    Note over Client: isAccessLoss 為真，重查登入狀態，守衛帶到登入頁
  else 登入有效
    Auth->>Perm: Principal（role 取自資料庫）
    Perm->>Authz: authorize(principal, ACCOUNT_PROFILE_VIEW, db)
    Authz->>Matrix: lookup(db, system, key, {principal.role})
    Matrix->>DB: 讀矩陣版本與格
    alt 「檢視個人設定頁」關掉、格缺漏或版本列缺漏
      Authz-->>Client: 403 PERMISSION_DENIED（沒有 params，不說是哪一格）
      Note over Client: classifyRejection 為 denied，頁籤是這次才新開的<br/>關掉這個頁籤，replace 導向儀表板，router state 帶 profileView<br/>BlockedNotice 在儀表板頁首下方顯示一次
    else 開著
      Perm-->>Router: AccessGrant
      Router-->>Client: 200 envelope（見下一個情境）
    end
  end
```

### Scenario: 切回已開著的頁籤時顯示無權限畫面（01-04-S177）、已開著頁籤時點側欄切到無權限畫面（S194）、停在頁面時檢視權限被關掉後送出被擋（S195）

```mermaid
sequenceDiagram
  participant Client as 前端
  participant Perm as require_permission
  participant Router as ProfileRouter

  Note over Client: 頁籤已存在：切回、重新整理後從 sessionStorage 還原、<br/>網址已有同一頁籤時被切過去，或停在頁面上繼續操作
  Client->>Perm: GET /current-profile，或任一讀寫
  Perm-->>Client: 403 PERMISSION_DENIED（檢視格已關）
  Note over Client: 不導向、不關頁籤<br/>丟掉已快取的個人資料與通知設定，頁籤內容區換成無權限畫面<br/>reportBlocked 標記該頁籤，使用者自己關
  Note over Client: 同時重查登入狀態一次（帳號被換掉時 403 也是同一個碼）
```

### Scenario: 編輯權限關掉時四個區段被鎖住（01-04-S182）

```mermaid
sequenceDiagram
  participant Client as 前端
  participant Perm as require_permission(ACCOUNT_PROFILE_VIEW)
  participant Router as ProfileRouter
  participant Authz as Authorizer
  participant Service as ProfileService
  participant Repo as UserRepository
  participant DB

  Client->>Perm: GET /api/v1/current-profile
  Perm-->>Router: AccessGrant（檢視格開著）
  Router->>Authz: allows_system_role(ACCOUNT_PROFILE_EDIT, grant.principal.role, db)
  Authz->>DB: 讀矩陣
  Authz-->>Router: false（編輯格關掉；格缺漏或版本列缺漏也是 false，從嚴）
  Router->>Service: get(owner, now, can_edit=false)
  Service->>Repo: 讀本人資料
  Repo->>DB: SELECT users
  Service-->>Router: ProfileData（canEdit=false，其餘欄位照舊）
  Router-->>Client: 200 envelope，Cache-Control private no-store
  Note over Client: canEdit=false：頁首下方顯示資訊樣式說明<br/>個人資料、換 Email、連結 Google 三區只顯示目前的值，密碼設定只留標題<br/>偏好設定與通知設定照常可改
```

### Scenario: 編輯權限關掉時繞過畫面送出被拒（01-04-S186）與停在頁面時編輯權限被關掉後送出被鎖區段（S197）

```mermaid
sequenceDiagram
  participant Client as 前端
  participant View as require_permission(ACCOUNT_PROFILE_VIEW)
  participant Perm as require_permission(ACCOUNT_PROFILE_EDIT)
  participant Router as ProfileRouter

  Client->>Perm: PATCH /current-profile、PUT /current-profile-avatar、PUT /current-password、<br/>POST /email-changes、POST /email-change-resends、POST /google-link-authorizations…
  Client->>View: 先看檢視格
  alt 檢視格或編輯格關掉（兩格都要開）
    View-->>Client: 403 PERMISSION_DENIED（任一格關掉都是同一個回應，Service 沒被呼叫，什麼都沒改）
    Note over Client: isAccessLoss 為真：丟掉表單已填的內容<br/>invalidate getCurrentProfile 並重讀
    Client->>View: GET /current-profile（檢視格）
    alt 檢視格也關掉
      View-->>Client: 403 → 換無權限畫面（上一個情境）
    else 檢視格開著
      View-->>Router: AccessGrant
      Router-->>Client: 200，canEdit=false → 頁面直接換成鎖住的樣子，不另加說明
    end
  end
```

### Scenario: 編輯權限關掉時照常儲存通知設定（01-04-S185）

```mermaid
sequenceDiagram
  participant Client as 前端
  participant Perm as require_permission(ACCOUNT_PROFILE_VIEW)
  participant Router as ProfileRouter
  participant Service as NotificationPreferenceService
  participant Repo as NotificationPreferenceRepository
  participant DB

  Client->>Perm: PUT /api/v1/notification-preferences（cookie、X-CSRF-Token、events）
  alt 檢視格關掉
    Perm-->>Client: 403 PERMISSION_DENIED
  else 檢視格開著（編輯格不看）
    Perm-->>Router: AccessGrant
    alt events 缺漏、重複、多出或非布林
      Router-->>Client: 422 VALIDATION_FAILED
    else 合法
      Router->>Service: replace(grant.principal.user_id, body.events)
      Service->>Repo: 整份取代
      Repo->>DB: 同一個交易寫入並 commit
      Service-->>Router: NotificationPreferencesData
      Router-->>Client: 200 envelope
    end
  end
```

### Scenario: 編輯權限關掉時驗證連結被擋（01-04-S199）與編輯權限重新打開後驗證連結照常可用（S201）

```mermaid
sequenceDiagram
  participant Client as 前端（驗證信落地頁）
  participant Router as AuthRouter
  participant Service as EmailChangeVerificationService
  participant Repo as EmailChangeRequestRepository / UserRepository
  participant Authz as Authorizer
  participant DB

  Client->>Router: POST /api/v1/email-change-verifications（token；不需登入）
  Router->>Service: verify(token, device_refresh, now)
  Service->>Repo: 以 token 雜湊找待驗證變更
  alt 找不到
    Service-->>Client: 400 ACCOUNT_LINK_UNUSABLE（現行）
  else 找到
    Service->>Repo: lock(user_id)，take_if_usable（條件式 DELETE，同一個交易）
    Service->>Repo: get_by_id(user_id)，may_sign_in 檢查
    Service->>Authz: allows_system_role(ACCOUNT_PROFILE_EDIT, user.role, db)
    alt 這個帳號所屬系統角色的「編輯個人資料與密碼」關掉
      Service->>DB: rollback（待驗證變更與連結原封不動）
      Service-->>Client: 400 ACCOUNT_LINK_UNUSABLE（與過期、已用過同一個碼與同一句訊息，不說原因）
    else 開著
      Service->>Repo: change_email_if_unchanged、作廢一次性連結、revoke_all
      Service->>DB: commit
      Router-->>Client: 204（只在這一台屬於該帳號時清登入 cookie）
    end
  end
  Note over Client,DB: 那一格重新打開後，沒過期的同一條連結照常走到 else 開著，因為關掉時沒有取消那筆變更
```

### Scenario: 前往 Google 時編輯權限被關掉（01-04-S198）

```mermaid
sequenceDiagram
  participant Client as 前端（google-callback）
  participant View as require_permission(ACCOUNT_PROFILE_VIEW)
  participant Perm as require_permission(ACCOUNT_PROFILE_EDIT)
  participant Router as GoogleLinkRouter

  Client->>View: POST /google-links 或 /google-link-changes（code、state）
  alt 檢視格關掉
    View-->>Client: 403 PERMISSION_DENIED（Service 沒被呼叫，帳號與連結都沒改）
  else 檢視格開著
    View->>Perm: 接著看編輯格
    Perm-->>Client: 編輯格關掉時 403 PERMISSION_DENIED（同上）
  end
  Note over Client: 不帶 googleLinkFailed、googleChangeFailed 旗標，replace 回個人設定<br/>個人設定重讀：canEdit=false 為鎖住的樣子，連檢視也 403 則依頁籤是否已開著處理<br/>流程 cookie 沒被清，依既有有效期自行失效；完成連結要檢視與編輯兩格都開著才會走到 service，所以這個 cookie 在兩格之一關著時用不了
```

### Scenario: 建立新任務關掉時不顯示卡 A（02-01-S91）、檢視任務列表關掉時不顯示卡 A（S92）

```mermaid
sequenceDiagram
  participant Client as 前端
  participant Perm as require_permission(DASHBOARD_VIEW)
  participant Router as DashboardRouter
  participant Service as DashboardService
  participant Authz as Authorizer
  participant DB

  Note over Client: 只有系統角色是 user、任務角色來源已回答且沒有任務角色時才發這個請求<br/>super_admin 與有任務角色的人不發
  Client->>Perm: GET /api/v1/（dashboard 入口權限讀取，路徑由 api-contract 定）
  alt 沒有有效登入狀態
    Perm-->>Client: 401
  else 「檢視儀表板」固定開啟
    Perm-->>Router: AccessGrant
    Router->>Service: entry_access(grant.principal.role)
    Service->>Authz: allows_system_role(TASK_CREATE, role, db)
    Service->>Authz: allows_system_role(TASK_LIST_VIEW, role, db)
    Authz->>DB: 讀矩陣
    Service-->>Router: DashboardEntryAccessData（canCreateTask、canViewTaskList）
    Router-->>Client: 200 envelope，Cache-Control private no-store
    Note over Client: 兩個都為 true 顯示三張卡，副標寫三個<br/>任一為 false 只顯示卡 B、C，兩欄均分，副標寫兩個（S93、S94）
  end
```

### 個人設定頁的存取狀態

```mermaid
stateDiagram-v2
  [*] --> loading
  loading --> unlocked : 讀取成功且 canEdit=true
  loading --> locked : 讀取成功且 canEdit=false
  loading --> redirected : 403 且頁籤是這次才新開的
  loading --> denied : 403 且頁籤已開著
  loading --> failed : 其他失敗（網路、逾時、5xx）
  unlocked --> locked : 寫入 403 後重讀得 canEdit=false（stillAllowed 設成這次的 true）
  unlocked --> denied : 任一讀寫 403 後重讀也 403
  locked --> denied : 任一讀寫 403 後重讀也 403
  locked --> unlocked : 重新載入頁面且 canEdit=true
  denied --> loading : 帳號換掉（X-Expected-Account-Id 不符的 403 重置 hook、改讀新帳號）或重新載入頁面
  failed --> loading : 重試
  redirected --> [*]
```

`denied` 與 `locked` 不會自己變回去：權限恢復後，已顯示的無權限畫面要等頁面重新載入或重新進入才換回來（`S191`、`S192`、`S193`），不推播（07-02 §權限或資料失效第 4 條）。

## 前端落點

後端只需要上面五處改動；其餘是前端怎麼用它們，這裡只寫元件、職責與依據，細節由 ui-design 與 tasks 展開。

| 位置                                                                                                                                     | 改動                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 回應的待決                             |
| :--------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| `frontend/src/features/account-profile/profile-query.ts`                                                                                 | 刪 `shouldRecheckProfileSession`，改用 `@/api/api-error` 的 `isAccessLoss`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 修掉「無權限被顯示成平台暫時沒有回應」 |
| `features/account-profile/use-profile-data.ts`                                                                                           | 狀態加 `denied` 與 `canEdit`：`isAccessLoss(profile.error)` 為真時回 `denied`（即使還有舊資料也不再顯示）；通知設定讀取的 403 同樣處理；只有 401 與 403 才重查登入狀態；其餘失敗仍是 `error` 加重試                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 3                                      |
| `frontend/src/lib/use-access-loss.ts`（由 `features/admin/use-access-loss.ts` 搬來）和 `features/admin/use-access-loss.ts`（留成薄包裝） | F1 規定跨 feature 共用要往下搬到 `lib/`，而 `lib/` 只能依賴第三方，所以 `useAccessLoss` 搬到 `lib/`，並拿掉它對 `@/api/generated` 的 import：`recheck` 改成必填，沒有預設值。admin 的 `features/admin/use-access-loss.ts` 留成幾行的包裝，補上原本的預設（重查登入狀態、回 `false`），所以 `use-role-matrix.ts` 與 `user-management-view.tsx` 兩個呼叫點不用改。個人設定頁直接用 `lib/` 那份，帶不清任何東西的 `clears`（`() => false`）與 `recheck`（重查登入狀態，再 `fetchQuery` 重讀 `getCurrentProfile`：成功回 `true`，頁面依 `canEdit` 畫鎖住的樣子；`isAccessLoss` 為真回 `false`，頁面畫無權限畫面）。因為個人設定頁在同一次停留裡可能先被鎖住、之後檢視也被關掉，hook 加一個選項 `rearm`：只在最近一次重查結果是「仍可進入」時，才重新開放下一次 `report` 再重查（已經無權限之後，在途讀取晚回的 403 不會多觸發一次重查，「被擋下後只重查一次」不看時序）；admin 不傳，行為不變。語意（個人設定頁依賴）：(1) 每次重查（含 `rearm` 之後的）開始時 `stillAllowed` 先歸 `false`，結果出來後設成那一次的結果，不是只會設成 `true`，所以先鎖住、再被關掉檢視時畫面會從鎖住換成無權限；(2) 個人資料與通知設定兩個讀取一律設 `refetchOnWindowFocus: false` 與 `refetchOnReconnect: false`（恢復連線時預設也會重讀，等於在切回頁籤以外的時機重新檢查，違反 07-02 第 4 條；比照 `use-role-matrix.ts`）（比照 `use-role-matrix.ts` 與 `session-query.ts`，07-02 §權限或資料失效第 4 條與 Q12，主規格 `workspace-tabs` 不得在視窗重新取得焦點時重新檢查），任何狀態都不因回焦重讀；兩個讀取的 `enabled` 規則是「沒有 `report` 過，或 `stillAllowed` 為 `true`」：從 `report` 那一刻起就暫停讀取，最近一次重查結果是「仍可進入」才恢復，不破壞 S191；暫停的查詢保留已有的資料。個人設定頁不在 `report` 時清快取：被鎖區段送出被擋下後，重查期間保留上次的內容（比照 07-02 Q18），重查的 `fetchQuery` 讀回 `canEdit=false` 時快取直接更新，頁面直接畫鎖住的樣子，中間沒有整頁骨架，符合規格 01-04 第 10 條「頁面直接換成鎖住的樣子」；只有重查結果是「無權限」（`lost` 且 `stillAllowed` 為 `false`、重查已結束）時，頁面自己移除個人資料與通知設定的快取，再畫無權限畫面。共用 hook 的介面不變，後台管理照舊在 `report` 時就用自己的 `clears` 清快取；(2b) `reset()` 之前就開始的重查，結果一律丟掉：舊帳號的重查帶舊的 `X-Expected-Account-Id`，必定 403，晚回來時不得把新帳號判成無權限；(3) 帳號被換掉（`X-Expected-Account-Id` 不符）也回 `403`：頁面在登入帳號變動時呼叫 `reset()`，hook 回到初始狀態並改讀新帳號，對應狀態圖的 `denied --> loading`，現況行為見 `frontend/src/app/profile-page.test.tsx` 的「reads the new account's profile when a session recheck observes a different user」寫入端的表單草稿由 account-profile 自己丟（各 `use-*-form` 在 `isAccessLoss` 時 reset），不進 hook | 3                                      |
| `features/account-profile/` 各區段元件                                                                                                   | 吃 `locked`（等於 `!profile.canEdit`）：不渲染輸入與按鈕，只畫目前的值；密碼區只畫標題；三句提示不畫；偏好設定與通知設定不看 `locked`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 3、S182、S202、S203                    |
| `pages/account-profile/profile-page.tsx`                                                                                                 | `denied` 時畫 `components/blocked-screen.tsx` 的 `BlockedScreen`（`kind="denied"`、標題「無法開啟個人設定」、返回「回儀表板」去處為儀表板），頁首與五個區塊都不畫；`locked` 時在頁首下方加資訊樣式 `Alert`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 3、4                                   |
| `features/app-shell/workspace-tabs/`                                                                                                     | 狀態加只存在執行期、不寫入 sessionStorage 的 `freshIds`（比照 `blockedIds`）：`reconcileLocation` 結果為 `open`，或 `reopenTab` 結果為 `opened`（重開剛關閉的頁籤不經過 `reconcileLocation` 的 `open`，直接插入頁籤，之後 reconcile 看到的是 `sync`）時加入該頁籤 id；頁面第一次讀取有結果（成功或失敗）後移出。新增 `consumeFresh(id)` 與 `reportBlocked` 並用。`singleTab` 模式（儲存空間不可用）每次到達都算新開                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 4                                      |
| `features/app-shell/blocked-notice-state.ts` 與 `appShell` i18n                                                                          | `blockedNoticeKinds` 加 `"profileView"`；文案「無權限檢視個人設定」與 `No permission to view profile settings` 逐字取自規格 01-04 Q61。`BlockedNotice` 元件不改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 8                                      |
| `features/auth/google-callback-handler.tsx`                                                                                              | `completeLink` 的 `catch` 先判 `classifyRejection(error) === "denied"`：直接 `navigate(PROFILE_HREF, { replace: true })` 且不帶 `googleLinkFailed`、`googleChangeFailed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 6                                      |
| `features/dashboard/` 與 `pages/dashboard/dashboard-page.tsx`                                                                            | 新增讀取兩格的 hook（只在 `role=user`、任務角色來源 `ready` 且 `heldRoles` 為空時啟用）；`resolveDashboardView` 對這個情況在兩格回來前仍是 `loading`（骨架），失敗是 `error` 加重試；`ActionEntrySection` 吃 `showLeaderCard` 與副標選擇，卡片排版兩張時兩欄均分                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 2                                      |

儀表板目前讀任務角色的地方是 `features/app-shell/task-role-source.ts` 的 `useTaskRoleSource`：沒有 provider 時一律回「ready、沒有任務角色」，不發任何請求（任務與任務成員資料還不存在，#766 會換掉它的內部）。這表示儀表板今天沒有任何後端資料來源可以「帶出」卡 A 的兩格，所以才需要 `dashboard` 模組的那支讀取；#766 落地時，任務角色與兩格可以併成同一支讀取，那是 #766 的事。

任務角色來源不應讀這兩格：它的職責是「持有的任務角色」，兩格是系統角色的格，兩者本來就不同層。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

`backend-modules.mdx` 已在規劃階段先改（標明「規劃，待實作後依程式校正」，決策紀錄一列），下表是已改的內容；apply 階段只依實作與程式不同之處校正，不重新撰寫。

| 節                      | 異動   | 摘要                                                                                                                                                                                                                                                              |
| :---------------------- | :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬   | 改     | `dashboard` 列的現況由「未實作」改成「已有程式，見 §dashboard」                                                                                                                                                                                                   |
| §dashboard              | 新增   | 新模組一節：`router.py`、`service.py`、`schemas.py`、`repository.py`；`DashboardService.entry_access`、`DashboardEntryAccessData`；一個端點；`repository.py`（只有模組說明）；Class 圖。本單主要 Sequence 一張（`getDashboardEntryAccess`，新增模組檢查清單要求） |
| §account                | 改     | 個人設定一節：`ProfileData.can_edit`；`updateNotificationPreferences` 改掛 `account.profile.view`；`EmailChangeVerificationService` 多收 `Authorizer`、點連結時看帳號的編輯格；九個寫入多掛檢視格                                                                 |
| §`core/` 各模組         | 改     | `authz.py`：`Authorizer.allows_system_role`、`get_authorizer`                                                                                                                                                                                                     |
| §新增業務模組的檢查清單 | 視情況 | 用 `dashboard` 當第一個照清單新增的模組時，若清單有缺漏就補                                                                                                                                                                                                       |

`ignore_imports`：`dashboard` 模組本次只 import `app.core`，不 import 別的業務模組；`account` 沒有新增對別的業務模組的 import。本次無新增跨模組呼叫，所以沒有要加的 `ignore_imports`。

## 資料模型異動

本次無資料模型異動。

- 不新增表、欄位、索引或 Alembic migration，也不需要動 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`，所以不跑 `pnpm check:er` 的異動檢查（照常跑即可）。
- 權限格讀自既有的 `admin_role_permission` 與 `admin_role_permission_version`，只讀；`users.role` 既有。
- SQLite 與 PostgreSQL 沒有差異：新增的三處都是對矩陣兩張表的唯讀 `SELECT`，沒有新的 JSON、約束、日期或並發行為。換 Email 驗證沿用原有的 `lock(user_id)` 之後才讀矩陣，鎖的順序不變。

## 給使用者的介面說明

這一節對應 `app/core/authz.py` 新增的 `Authorizer.allows_system_role` 與 `get_authorizer`。

| 項目                                   | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 例外分類                               | `allows_system_role` 對所有「使用者可修正或設定造成的拒絕」回 `False`，不丟例外：金鑰不在白名單或未啟用、金鑰不是 `system` 層、矩陣版本列缺漏、角色的格缺漏、格全部關著。這些都是矩陣設定的結果，不是呼叫端的錯。它不會丟 `PermissionDeniedError`，因為呼叫端要的是一個布林，不是一次拒絕。矩陣提供者自己丟出的例外（資料庫連不上、查詢失敗）是伺服器故障，原樣往上傳，由既有的 `DatabaseUnavailableError` 或 `InternalError` 處理，不吞成 `False`，否則資料庫故障會被誤顯示成「那一格關掉」。`app.state.permission_matrix_provider` 沒設是接線錯誤，`get_authorizer` 丟 `RuntimeError`，與 `require_permission` 一致。呼叫端傳入的 `role` 若不是 `SYSTEM_ROLES` 內的值，視為矩陣沒有那一格，回 `False` |
| 同步或非同步                           | `async`，在請求的事件迴圈裡使用，用呼叫端傳進來的 `AsyncSession`；只讀，不 commit，不開新交易                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 失敗後誰重試或清理                     | 沒有副作用，不需要清理。讀取失敗時呼叫端什麼都沒改，整個請求失敗，由前端的重試處理；換 Email 驗證沿用該服務既有的整筆 rollback，所以待驗證變更與連結保持可用，使用者之後重新點同一條連結即可                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 物件與狀態的生命週期、可跨越的執行邊界 | `Authorizer` 每個請求建一個，內部不快取矩陣（沿用 `authz.py` 的「Nothing is cached」），所以兩次呼叫之間矩陣被改了，後一次讀到新值。同一個請求內的多次呼叫可能讀到不同版本，這在本單可接受：個人設定的 `canEdit` 與檢視格是兩次讀取，差距只會讓畫面在下一次重讀時校正。不可跨越到 worker：worker 用同步 session，API 的 async session 與 worker 的 sync session 分離，`allows_system_role` 不提供同步版本                                                                                                                                                                                                                                                                                               |
| 下一個已知呼叫者                       | #730 的任務列表：`task` 模組 service 判斷「檢視任務列表」與「建立新任務」（「新增任務」入口與被擋下的說明）時呼叫 `allows_system_role(PermissionKey.TASK_CREATE, role, db)`，並用 `Depends(get_authorizer)` 取得；呼叫方式與本單的 `DashboardService` 相同。任務層的格（`layer == "task"`）不走這個方法，它們需要任務成員身分，仍走 `authorize`                                                                                                                                                                                                                                                                                                                                                         |

### `useAccessLoss` 的介面說明（`lib/`）

| 項目               | 說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外分類           | hook 自己不丟例外。呼叫端在 `isAccessLoss` 為真時才呼叫 `report`，所以 `report` 代表使用者可修正的拒絕（權限被關掉或登入失效），不代表伺服器故障。`recheck` 丟出的例外（網路、5xx）是故障：hook 不吞它，視為「不確定還在不在」，`stillAllowed` 維持 `false`，頁面走各自的錯誤畫面與重試；個人設定的 `recheck` 自己把 `isAccessLoss` 轉成 `false`、其他失敗往外丟                                                                                                                              |
| 同步或非同步       | `report` 同步回傳，`recheck` 在背景非同步執行；快取清除同步完成                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 失敗後誰重試或清理 | 快取由 `clears` 在 `report` 時丟掉（後台管理）；個人設定頁改為結果是「無權限」時才由頁面自己移除，`recheck` 失敗時由頁面的重試重新讀取；表單草稿由 account-profile 的各表單自己丟                                                                                                                                                                                                                                                                                                             |
| 生命週期與執行邊界 | 狀態綁在使用它的頁面元件，頁面卸載即消失；`clears` 只作用在目前的 `QueryClient`，不跨瀏覽器分頁。預設只重查一次；`rearm` 只在最近一次重查結果是「仍可進入」時才重新開放重查；個人設定頁的 `clears` 不清任何東西，結果是「無權限」才由頁面自己移除快取，重查期間保留上次的內容；兩個讀取不因回焦或恢復連線重讀；每次重查開始時 `stillAllowed` 先歸 `false`；從 `report` 起暫停、`stillAllowed` 為 `true` 才恢復；帳號換掉時由頁面呼叫 `reset()` 回到初始狀態，`reset()` 之前開始的重查結果丟掉 |
| 下一個已知呼叫者   | #730 任務列表頁：帶自己的 `clears` 與 `recheck`                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## 權限檢查點

授權依序四件事（`architecture.mdx` §認證與授權）：登入者與帳號狀態、系統角色與任務成員身分、permission key 與矩陣的 cell、附加條件。本單新增的檢查都落在第 3 步，都在後端，前端不以 `canEdit` 取代授權。

| 端點                                                                                                                                                                                                                                                                    | 角色與格                                                                  | 本次改動                                                                                                                                                                                                                                                               | 遮蔽與答案隔離                                                                   |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| `getCurrentProfile`                                                                                                                                                                                                                                                     | 系統角色 `user`、`super_admin`；`account.profile.view`，PRD「01 帳號」`R` | 回應加 `canEdit`，由 `account.profile.edit` 的格算出，不丟例外                                                                                                                                                                                                         | `canEdit` 是呼叫者自己的一個布林，不帶其他角色、其他格或矩陣版本；沒有測試集答案 |
| `updateNotificationPreferences`                                                                                                                                                                                                                                         | 同上；改掛 `account.profile.view`                                         | 授權格由 `account.profile.edit` 改為 `account.profile.view`；PRD 的「07 共用介面」`R/E (o)` 兩種系統角色都有，沒有超出 PRD 權限矩陣（規格 01-04 Q62 把偏好與通知歸在那裡）                                                                                             | 回應不變                                                                         |
| `createEmailChangeVerification`                                                                                                                                                                                                                                         | 不需登入；看權杖所屬帳號的系統角色的 `account.profile.edit`               | 點連結當下檢查，格關掉回既有的 `400 ACCOUNT_LINK_UNUSABLE`                                                                                                                                                                                                             | 不說原因，與過期、已用過的訊息相同；不洩漏帳號是否存在或角色                     |
| 個人設定的九個寫入：`updateCurrentProfile`、`updateCurrentProfileAvatar`、`updateCurrentPassword`、`createEmailChange`、`createEmailChangeResend`、`createGoogleLinkAuthorization`、`createGoogleLink`、`createGoogleLinkChangeAuthorization`、`createGoogleLinkChange` | `account.profile.view` 與 `account.profile.edit` 兩格都要開               | 路由在既有 `REQUIRE_EDIT` 之外多掛 `REQUIRE_VIEW`（先例：`getRoleMatrix` 等角色設定端點同時掛兩格），任一格關掉回 `403 PERMISSION_DENIED`，Service 沒被呼叫。檢視格關掉時停在頁面上的任何寫入都被擋，與 S195 一致；兩格都在第 3 步檢查，沒有放寬任何角色，沒有超出 PRD | 回應不變                                                                         |
| 儀表板入口權限讀取（新）                                                                                                                                                                                                                                                | `user`、`super_admin`；`dashboard.view`（固定開啟）                       | 新端點；內部再算 `task.create`、`task.list.view` 兩格，不要求它們開著才能讀                                                                                                                                                                                            | 只回兩個布林，不回其他格；`super_admin` 前端不發這個請求，但後端不因此拒絕       |

測試集答案隔離：本單不讀任務、資料集、標記或答案，標記員能到達的端點沒有新增，所以每個端點的答案隔離欄都是「無」。`canEdit` 與兩個儀表板布林只是呼叫者自己的系統角色在矩陣裡的格，沒有任務角色、任務 ID 或測試集辨識資訊（Hard Rule 6）。

任務設定驅動（Hard Rule 5）：本單沒有任務類型相關邏輯，四個權限鍵都來自 `PERMISSION_REGISTRY`，沒有寫死角色或鍵的比對以外的業務判斷。

## 待決與風險

| #   | 事項                                                                                                                                                                                                                                                                                                                                                                                                             | 分類                                                                                                   | 處理                                                                                                                                                                                                                                                                                                                                                                                               |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 儀表板的讀取放在新的 `dashboard` 模組，是本單第一個 `dashboard` 的端點，且 #766 會重畫它的資料來源                                                                                                                                                                                                                                                                                                               | 已決：依維護者 2026-11-25 起的常設指示（技術決定採用建議並留痕）採用建議 A，放新的 `dashboard` 模組    | 建議：放 `dashboard`，只回兩個布林，#766 併入。選項 B：放 `account`，名稱用 `current-` 開頭（例如讀自己的入口權限）；少開一個模組，但儀表板的資料不在 `dashboard`，與 `backend-modules.mdx` §02-01 儀表板怎麼取資料矛盾。選項 C：做 (a)，多頁共用的讀自己所有權限格的端點，依 Size gate 另開單排在本單前面，涵蓋個人設定的 `canEdit`、儀表板兩格與 #730 之後的需求；範圍較大，且目前只有兩個呼叫者 |
| T2  | `getCurrentProfile` 的 `canEdit` 與檢視格是兩次矩陣讀取，同一請求內可能讀到兩個版本                                                                                                                                                                                                                                                                                                                              | 風險，已接受                                                                                           | 差距只會造成一次畫面校正；若要一致，須在同一個交易內讀一次矩陣，需要改 `PermissionMatrixProvider`，不在本單                                                                                                                                                                                                                                                                                        |
| T3  | 規格 02-01 沒寫：系統管理員與專案負責人版面的「查看全部」按鈕與「等待 IAA 確認」卡的數值，在「檢視任務列表」關掉時要隱藏、停用還是照常顯示再被 03-01 擋下；審核員、標記員版面的「快速繼續」「快速審核」依賴的是任務角色與 04-01，不是這兩格                                                                                                                                                                      | 已記到 #766，不屬本單（https://github.com/label-suite/label-suite/issues/766#issuecomment-7539054749） | 目前這些版面都沒實作（`LayoutArea` 對專案負責人、審核員、標記員回 `null`，管理員版面的 `PlatformUserStats` 沒有任務列表連結），不影響本單。依現行規格，被擋下會由 03-01 §已確認決議 Q23 帶回儀表板並顯示說明。建議維持這樣，不新增隱藏規則；若維護者要隱藏，需先用 `spec-writing` 補進 02-01，由實作那些版面的單處理                                                                               |
| T4  | 新開頁籤的「新開出來」記號只在記憶體，若頁面在第一次讀取結果出來前就被切走再切回                                                                                                                                                                                                                                                                                                                                 | 風險，已接受                                                                                           | 記號在第一次讀取有結果時才移除，切走再切回仍算新開，與使用者看到的「這一頁還沒真的打開過」一致                                                                                                                                                                                                                                                                                                     |
| T5  | 通知設定的授權格由 `edit` 改 `view`，會連動 `docs/diagrams/architecture/endpoint-authorization.mdx` 的 `updateNotificationPreferences` 一列、`error-codes.mdx` 沒有新碼                                                                                                                                                                                                                                          | 下一步                                                                                                 | api-contract 步驟先改常駐文件，再寫契約                                                                                                                                                                                                                                                                                                                                                            |
| T6  | `openspec/specs/` 要由本單的 spec delta 修改：`notification-preferences`（編輯被關掉仍可儲存、檢視被關掉被拒）、`account-profile`（`canEdit`、鎖住與無權限呈現）、`account-email-change`（點連結看編輯格）、`dashboard`（卡 A 條件與副標）、`denied-and-not-found-screens` 與 `app-shell-sidebar`（`profileView` 說明）、`workspace-tabs`（新開頁籤與已開著頁籤）、`google-account-link`（回程被擋不帶失敗旗標） | 下一步                                                                                                 | planner 在 specs 步驟處理；每條 requirement 追溯到 01-04、02-01 的 Scenario 編號                                                                                                                                                                                                                                                                                                                   |
