# System Design

這份是 change `error-trace-id`（Issue #941）的系統設計，以同目錄的 `system-analysis.md` 為脈絡基準。需求依據是 api-agent-rules A7 §正例「`5xx`：顯示通用錯誤並附 correlation id」，以及規格 07-01 的 Q25、Q26 與驗收 `07-01-S74`～`07-01-S77`（維護者 2026-12-06 裁定，寫在 PR #947 的 `docs/specs/07-shared/01-sidebar.mdx`）。

## 設計結論

**後端不新增、不修改任何端點、模組、類別、資料表、錯誤碼或 `app/core/` 基礎建設。** 前端要的追蹤碼已經從後端一路送到 `ApiError.traceId`，斷點在前端的 hook：各處把失敗化約成「哪一句」（字串鍵、布林或結果列舉），追蹤碼在那一步被丟掉。本次只補這一段。

### 後端已提供、本次照用（已對照程式確認）

| 前端依賴的事                                | 後端現況                                                                                                                                                                                          | 位置                                                                                                  |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------- |
| 每個 `4xx`／`5xx` 錯誤外層都有 `traceId`    | `ErrorResponse` 繼承 `ApiResponse[None]`，`trace_id: str` 必填；`error_response()` 以 `current_trace_id()` 填入                                                                                   | `backend/app/core/schemas.py` `ApiResponse`、`ErrorResponse`；`app/core/envelope.py` `error_response` |
| 未處理例外的 `500` 也帶 `traceId` 與標頭    | `UnhandledExceptionMiddleware` 在 `CorrelationIdMiddleware` 之內，`500 INTERNAL_ERROR` 外層照樣有 `traceId`，回應照樣帶 `X-Correlation-ID`                                                        | `backend/app/core/middleware.py`；`app/main.py` 的掛載順序                                            |
| 外層的 `traceId` 與 `X-Correlation-ID` 同值 | `CorrelationIdMiddleware` 把同一個值放進 `correlation_id_var` 與回應標頭；外層讀的是同一個 contextvar                                                                                             | `backend/app/core/middleware.py` `CorrelationIdMiddleware`                                            |
| 追蹤碼的格式                                | 呼叫端自帶的值完全符合 `^[A-Za-z0-9-]{8,64}$` 才沿用，否則產生小寫、帶連字號的 UUID4（36 字元，也符合同一個格式）                                                                                 | `backend/app/core/middleware.py` `accept_or_generate`                                                 |
| 瀏覽器讀得到標頭                            | CORS `expose_headers=[X-Correlation-ID]`                                                                                                                                                          | `backend/app/main.py` `CORS_EXPOSED_HEADERS`                                                          |
| 前端錯誤物件帶追蹤碼                        | `apiFetch`：錯誤外層 → `ApiError{kind:"http", traceId: body.traceId}`；非外層回應 → `ApiError{kind:"invalidResponse", traceId: X-Correlation-ID 標頭或 null}`；斷線、逾時、取消 → `traceId: null` | `frontend/src/api/mutator.ts`、`frontend/src/api/api-error.ts`                                        |

因此：**沒有 Router／Service／Repository／Model／Pydantic schema 要新增或修改**；`openapi.json`、Orval 產物不變；api-contract 只釘住上表兩個既有欄位（見 `api-contract.md`）。

### 前端的斷點與補法

| 斷點                                                                     | 補法                                                                                                                                                                  |
| :----------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hook 把 `ApiError` 化約成句子鍵或布林，追蹤碼沒有存下來                  | 在**選中通用句子的那個分支**，同一次狀態更新把 `traceIdOf(error)` 存進同一個 state 值；其他分支（欄位錯誤、帳號密碼錯誤、409 衝突等原規格自己的句子）存 `null`（T1）  |
| 跨畫面的說明（#3、#4、#19）只帶句子：登入狀態快取與導覽 state 都只放句子 | 登入狀態快取的 `signedOut` 與兩種導覽 state 各多一個 `traceId` 欄位；讀導覽 state 時用 `isTraceId` 驗證，不合格當成 `null`（Hard Rule 9，那是使用者可竄改的瀏覽紀錄） |
| 四種呈現容器只吃句子                                                     | 容器多一個 `traceId` 屬性（`Toast` 是節點插槽），原樣交給共用的 `TraceIdLine`；`TraceIdLine` 收到 `null` 時不畫任何東西（S75）                                        |

## 分層與類別

**後端**：本次無新增或修改的類別，不畫後端 Class Diagram（理由見 §設計結論）。

**前端**：下圖只畫這次新增（`<<new>>`）或修改（`<<modified>>`）的型別與元件；`ApiError` 與 `apiFetch` 照用、無異動，畫出來只為標出資料從哪裡來。依 frontend-agent-rules F1：`components/` 不能 import `api/` 或 `features/`，所以 `TraceIdLine` 與各容器收的是原始的 `string | null`，不認識 `ApiError`；把 `ApiError` 轉成追蹤碼的 `traceIdOf` 放在 `api/`，由 `features/` 呼叫。

```mermaid
classDiagram
  direction LR
  class ApiError {
    <<api 照用>>
    +kind ApiErrorKind
    +status number | null
    +code string | null
    +traceId string | null
  }
  class api_error_module {
    <<api/api-error.ts new functions>>
    +isTraceId(value unknown) value is string
    +traceIdOf(error unknown) string | null
  }
  class TraceIdLine {
    <<components/trace-id-line.tsx new>>
    +traceId string | null
    -copied boolean
    -copy() Promise~void~
  }
  class FormErrorBanner {
    <<features/auth modified>>
    +sentence FormErrorSentence | null
    +traceId string | null
    +action FormErrorBannerAction
  }
  class OneTimeLinkRetryPanel {
    <<features/auth modified>>
    +sentence FormErrorSentence
    +traceId string | null
    +retrying boolean
    +onRetry() void
  }
  class FieldMessage {
    <<features/account-profile modified>>
    +id string
    +message string | undefined
    +traceId string | null
  }
  class Toast {
    <<components/ui/toast.tsx modified>>
    +variant ToastVariant
    +message ReactNode
    +description ReactNode
    +trace ReactNode
  }
  class ShellMain {
    <<components/app-shell/shell-main.tsx modified>>
    +notice ShellNotice | null
  }
  class ToastRequest {
    <<features/app-shell modified>>
    +variant ToastVariant
    +message string
    +description string
    +traceId string | null
  }
  class ShellNotice {
    <<components/app-shell modified>>
    +traceId string | null
  }
  class AdminNotice {
    <<features/admin modified>>
    +traceId string | null
  }
  class SessionState_signedOut {
    <<features/auth/session-query modified>>
    +kind "signedOut"
    +notice LoginNotice | null
    +traceId string | null
  }
  class LoginNoticeState {
    <<features/auth/notice modified>>
    +loginNotice LoginNotice
    +traceId string | null
    +readNoticeState(state unknown) LoginNoticeRead | null
  }
  class GoogleLinkNoticeRead {
    <<features/account-profile/google-link modified>>
    +readGoogleLinkNotice(state unknown) GoogleLinkNoticeRead | null
    +notice GoogleLinkNotice
    +traceId string | null
  }

  api_error_module ..> ApiError : reads traceId
  FormErrorBanner --> TraceIdLine
  OneTimeLinkRetryPanel --> FormErrorBanner
  FieldMessage --> TraceIdLine
  ShellMain --> Toast : trace slot
  ShellMain --> TraceIdLine : fills slot
  ToastRequest ..> ShellNotice : same shape
  AdminNotice ..> ToastRequest : passed to showToast
  LoginNoticeState ..> api_error_module : isTraceId
  GoogleLinkNoticeRead ..> api_error_module : isTraceId
```

`Toast`（`components/ui/`）不 import `components/` 的 `TraceIdLine`，改為多一個選填的節點插槽 `trace`（名稱以實作為準），畫在補充說明之下；`AppShellLayout` 把 `useToast()` 的值原樣交給 `ShellMain`，由 `ShellMain` 把 `<TraceIdLine traceId={notice.traceId} />` 放進插槽（依 `ui-design.md` §D）。直接用 `Alert` 畫的四處（#11 個人設定整頁、#18／#19 Google 區塊、#20 帳號列表、#21 異動紀錄面板）在 `AlertDescription` 裡、句子下方直接放 `<TraceIdLine traceId={…} />`，不另包容器。

### 沿用與新增（R1 搜過什麼）

| 元件                                                                | 沿用或新增 | 理由與搜尋                                                                                                                                                                                                                                                                                                             |
| :------------------------------------------------------------------ | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ApiError.traceId`、`apiFetch`                                      | 沿用       | 已帶追蹤碼，不改                                                                                                                                                                                                                                                                                                       |
| `isTraceId`、`traceIdOf`                                            | 新增       | grep `traceId` 於 `frontend/src`（測試與產物以外）只有 `features/system-health/to-health-view-state.ts` 直接讀 `error.traceId`，沒有共用的取值或驗證函式。開發用健康檢查頁不動，不改去用新函式                                                                                                                         |
| `TraceIdLine`                                                       | 新增       | grep `clipboard`、`getSelection`、`selectAllChildren` 於 `frontend/src` 皆無；`design/system/components/` 沒有「追蹤碼」或「複製」元件；健康檢查頁的追蹤碼是 `HealthStatusPanel` 的一列欄位、沒有複製按鈕、字面是開發用的，不是同一個概念（F5、R4）。23 處是同一個概念（同一行、同一字面、同一行為），所以抽成一個元件 |
| `FormErrorBanner`、`OneTimeLinkRetryPanel`、`FieldMessage`、`Toast` | 修改       | 既有的四種呈現容器各多一個選填屬性（前三者收 `traceId`，`Toast` 收節點插槽），不新增容器                                                                                                                                                                                                                               |
| 新的共用載體型別                                                    | **不新增** | 各處既有的「哪一句」表示法差很多（布林、字串鍵、結果列舉、查詢狀態聯集）。為它們包一層共同型別要同時改 23 處的比較與渲染，換不到額外保證；改成「與句子放在同一個 state 值、同時設定與清除」的 `traceId: string \| null` 欄位即可（R4）                                                                                 |

## 23 處的傳遞路徑

「取值處」是呼叫 `traceIdOf(error)` 的那個分支；只在該分支選中通用句子時取值，其他分支一律 `null`（T1：只要畫面顯示的是通用句子、且這次失敗帶有追蹤碼就顯示，不限 5xx）。「清除」與該處通用句子原本消失的時機完全相同（改欄位、換語言、再次送出、重試開始），追蹤碼跟著句子一起清。

| #   | 畫面與時機                         | 狀態持有者（`frontend/src/…`）                                                                             | 今天的表示法                                                | 取值處                                                                                                                                     | 呈現容器                                            |
| :-- | :--------------------------------- | :--------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------- |
| 1   | 登入送出失敗                       | `features/auth/login/use-login-controller.ts`                                                              | `notice: LoginNotice`                                       | `signIn` 的 catch，`noticeForSignInError` 回 `unavailable` 時；登入成功後重查登入狀態仍是 `signedOut` 時取 `state.traceId`                 | `FormErrorBanner`                                   |
| 2   | 開始 Google 登入失敗               | 同上                                                                                                       | 同上                                                        | `leaveForGoogle` 的 catch；網址不是 http(s) 時那個 `Error` 不是 `ApiError`，`traceIdOf` 回 `null`                                          | 同上                                                |
| 3   | 檢查登入狀態失敗（含被帶回登入頁） | `features/auth/session-query.ts` → `login/login-view.tsx` `useInitialNotice`                               | 快取 `SessionState.signedOut.notice`                        | `fetchSessionState` 的 catch，`noticeForSessionError` 回 `unavailable` 時                                                                  | 同上（經 `useLoginController` 的初始值）            |
| 4   | 從 Google 回到登入頁               | `features/auth/google-callback-handler.tsx` → 導覽 state → `login-view.tsx`                                | 導覽 state `{ loginNotice }`                                | `completeSignIn` 的 catch（`noticeForCompletionError` 回 `unavailable`）；重查登入狀態後的 `session.traceId`                               | 同上                                                |
| 5   | 註冊送出失敗（含無法受理寄信）     | `features/auth/registration/use-register-controller.ts`                                                    | `unavailable: boolean`                                      | `register` 的 else 分支（含 422 與 `ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` 503）；`409 ACCOUNT_REGISTRATION_UNAVAILABLE` 走關閉說明，不取 | `FormErrorBanner`                                   |
| 6   | 註冊驗證連結落地頁檢查失敗         | `features/auth/email-verification/use-verify-email-controller.ts`                                          | `outcome: "unavailable"`                                    | `verify` 的 catch，`outcomeForError` 回 `unavailable` 時                                                                                   | `OneTimeLinkRetryPanel`                             |
| 7   | 換 Email 驗證連結落地頁檢查失敗    | `features/auth/email-verification/use-verify-email-change-controller.ts`                                   | 同上                                                        | 同上                                                                                                                                       | 同上                                                |
| 8   | 忘記密碼送出失敗                   | `features/auth/password-recovery/use-forgot-password-controller.ts`                                        | `unavailable: boolean`                                      | `request` 的 catch                                                                                                                         | `FormErrorBanner`                                   |
| 9   | 設定新密碼頁檢查連結失敗           | `features/auth/password-recovery/use-reset-password-controller.ts`（連結檢查）                             | 檢查結果 `outcome: "unavailable"`                           | 檢查的 catch 回 `unavailable` 時                                                                                                           | `OneTimeLinkRetryPanel`                             |
| 10  | 設定新密碼送出失敗                 | 同上（表單）                                                                                               | `form.unavailable: boolean`                                 | 送出 catch 的兩個 `form.setUnavailable(true)` 分支                                                                                         | `FormErrorBanner`                                   |
| 11  | 個人設定頁整頁載入失敗             | `features/account-profile/use-profile-data.ts` → `pages/account-profile/profile-page.tsx`                  | `ProfileDataState` `status: "error"`                        | `traceIdOf(profile.error)`；只取個人資料那一個請求（T3）                                                                                   | `Alert`（頁面直接放 `TraceIdLine`）                 |
| 12  | 通知設定區塊載入失敗               | `use-profile-data.ts` `preferencesState` → `notification-preferences/notification-section.tsx`             | `PreferencesState` `status: "error"`                        | `traceIdOf(preferences.error)`                                                                                                             | `FieldMessage`                                      |
| 13  | 通知設定儲存失敗                   | `features/account-profile/notification-preferences/use-notification-form.ts`                               | `unavailable: boolean`                                      | `onError`（含 401 時同時重查登入狀態那一支）                                                                                               | `FieldMessage`                                      |
| 14  | 個人資料儲存失敗                   | `features/account-profile/use-profile-info-form.ts`                                                        | `unavailable: boolean`                                      | `onError` 中設 `unavailable` 的分支；回欄位錯誤的分支不取                                                                                  | `FieldMessage`                                      |
| 15  | 改密碼失敗                         | `features/account-profile/use-password-form.ts`                                                            | `sectionError: "error.unavailable" \| "password.failed"`    | 對應函式回 `{ section: "error.unavailable" }` 時；`password.failed` 不取                                                                   | `FieldMessage`                                      |
| 16  | 送出新 Email 失敗                  | `features/account-profile/email-change/use-email-change-form.ts`                                           | `blockError: "error.unavailable"`                           | `submitFailure` 回 `{ block: "error.unavailable" }` 時；`ACCOUNT_EMAIL_CHANGE_UNAVAILABLE` 走部署不開放，不取                              | `FieldMessage`                                      |
| 17  | 待驗證 Email 重新寄送失敗          | `features/account-profile/email-change/use-email-change-resend.ts`                                         | `error: "emailChange.error.tooMany" \| "error.unavailable"` | 回 `error.unavailable` 時                                                                                                                  | `FieldMessage`（`pending-email-change-notice.tsx`） |
| 18  | 連結 Google 帳號失敗               | `features/account-profile/google-link/use-google-link.ts` → `use-google-link-notice.ts`                    | `notice: "failed" \| "unavailable"`                         | `failureOf` 回 `{ notice: "unavailable" }` 時                                                                                              | `Alert`（`google-link-section.tsx`）                |
| 19  | 從 Google 回到個人設定頁           | `features/auth/google-callback-handler.tsx` `linkFlagFor` → 導覽 state → `use-google-link-notice.ts`       | 導覽 state `{ googleLinkUnavailable: true }`                | `completeLink` 的 catch，`linkFlagFor` 回 unavailable 時                                                                                   | 同上                                                |
| 20  | 帳號列表載入失敗                   | `features/admin/user-management/use-user-list.ts` → `user-list-load-error.tsx`                             | `status: "error"`                                           | `traceIdOf(query.error)`                                                                                                                   | `Alert`（`UserListLoadError` 多一個屬性）           |
| 21  | 異動紀錄面板載入失敗               | `features/admin/audit-log/audit-log-sheet.tsx`                                                             | `query.error !== null`                                      | `traceIdOf(query.error)`                                                                                                                   | `Alert`                                             |
| 22  | 使用者管理寫入失敗的通用提示       | `features/admin/user-management/user-error-notice.ts` `reactToError` → `use-user-actions.ts` → `showToast` | `AdminNotice`                                               | `unexpected()` 那一支（收 `traceIdOf(value)`）；`ACCOUNT_UPDATE_CONFLICT`、`NOT_FOUND`、保護類等原規格自己的句子不取                       | `Toast`（錯誤層級，不自動消失）                     |
| 23  | 設定密碼信寄送失敗                 | 同上，`ACCOUNT_SETUP_MAIL_FAILED`（503）那一支                                                             | `AdminNotice`                                               | 該 case                                                                                                                                    | `Toast`                                             |

說明：

- #23 的標題是後端訊息「設定密碼信寄送失敗」而不是「平台暫時沒有回應」，但它在維護者核可的 23 處清單上、又是 `503`，依清單納入；T1 只決定**通用句子那幾處**哪些失敗要附，不把清單上的 #23 排除。
- `use-profile-data.ts` 的 `ProfileDataState` 與 `PreferencesState` 的 `status: "error"` 兩個分支各多 `traceId: string | null`；其餘狀態不變。
- 登入狀態快取的 `signedOut` 多 `traceId`；`clearSessionNotice`、`markSignedOut`、未知系統角色那一支都設 `null`。`useLoginController` 的初始參數從 `LoginNotice | null` 改成帶 `traceId` 的值，`notice` 與 `traceId` 放在同一個 state。
- `noticeState(notice, traceId)` 與 `linkFlagFor` 寫入導覽 state 時，`traceId` 為 `null` 就不寫那個鍵；讀的一側一律 `isTraceId` 驗證。
- 儀表板（D3）：`features/dashboard/dashboard-load-error.tsx` 第 24–26 行的註解改寫成「接上真的資料來源後，改用共用的追蹤碼那一行」，元件行為不變，不加 `TraceIdLine`。

## 關鍵情境

後端在四個 Scenario 中都只是照既有路徑回應；前端的部分畫到「呈現容器拿到 `traceId`」為止，不畫畫面本身。S76、S77 沒有任何請求，只畫元件與瀏覽器剪貼簿之間的往來。

### Scenario: 通用錯誤附上追蹤碼

`07-01-S74`。以 #8 忘記密碼為代表，其他直接在同一畫面顯示的各處只差在「哪個 hook、哪個容器」（見 §23 處的傳遞路徑）。

```mermaid
sequenceDiagram
  participant Hook as useForgotPasswordController
  participant Client as apiFetch（mutator）
  participant MW as CorrelationIdMiddleware
  participant Router as account router
  participant Service as PasswordResetService
  participant DB
  Hook->>Client: createPasswordResetRequest({email})
  Client->>MW: POST /api/v1/password-reset-requests
  MW->>MW: accept_or_generate() → 9c1d7e2a…（放進 correlation_id_var）
  MW->>Router: 轉交
  Router->>Service: request(email)
  Service->>DB: 查詢／寫入
  alt 後端或依賴故障（5xx，或其他會讓本頁顯示通用句子的錯誤）
    Service-->>Router: 例外
    Router-->>MW: 錯誤外層 {success:false, code, message, traceId:"9c1d7e2a…"}
    MW-->>Client: 同一回應，加上標頭 X-Correlation-ID: 9c1d7e2a…
    Client-->>Hook: throw ApiError{kind:"http", traceId:"9c1d7e2a…"}
  else 代理或後端回非外層內容
    MW-->>Client: 非 JSON 外層，標頭帶 X-Correlation-ID
    Client-->>Hook: throw ApiError{kind:"invalidResponse", traceId: 標頭值}
  end
  Hook->>Hook: traceIdOf(error)：isApiError 且 isTraceId 通過 → "9c1d7e2a…"，否則 null
  Hook->>Hook: 同一次 setState：{unavailable:true, traceId:"9c1d7e2a…"}
  Note over Hook: 呈現容器 FormErrorBanner 收到 sentence 與 traceId，<br/>交給 TraceIdLine；後端訊息、code、status 都不往下傳
```

跨畫面的變體（#3、#4、#19）：說明在下一個畫面才顯示，追蹤碼跟著句子一起帶過去，讀的一側先驗證。以 #3（從側欄換頁重查登入狀態失敗，被帶回登入頁）為代表：

```mermaid
sequenceDiagram
  participant Shell as AppShellLayout（換頁重查）
  participant Query as session query（fetchSessionState）
  participant Client as apiFetch（mutator）
  participant Router as account router（getCurrentSession）
  participant Guard as 守門（route-guards）
  participant Login as LoginView.useInitialNotice
  Shell->>Query: refetch
  Query->>Client: getCurrentSession()
  Client->>Router: GET /api/v1/current-session
  Router-->>Client: 500 錯誤外層，traceId:"9c1d7e2a…"
  Client-->>Query: throw ApiError{kind:"http", status:500, traceId}
  Query->>Query: noticeForSessionError → "unavailable"；traceIdOf → "9c1d7e2a…"
  Query-->>Guard: 快取 {kind:"signedOut", notice:"unavailable", traceId:"9c1d7e2a…"}
  Guard->>Login: 導向登入頁
  Login->>Login: readNoticeState(location.state) 優先（#4 的導覽 state，traceId 經 isTraceId 驗證）；沒有才用快取的 notice 與 traceId
  Login->>Query: clearSessionNotice（notice 與 traceId 一起清成 null）
  Note over Login: useLoginController 的初始值帶 notice 與 traceId；<br/>使用者改欄位或換語言時兩者一起清掉
```

### Scenario: 沒有追蹤碼時不顯示那一行

`07-01-S75`。

```mermaid
sequenceDiagram
  participant Hook as 任一處的 hook
  participant Client as apiFetch（mutator）
  participant Net as fetch／網路
  Hook->>Client: 呼叫產生的 API 函式
  Client->>Net: fetch(…)
  alt 斷線
    Net-->>Client: reject TypeError
    Client-->>Hook: throw ApiError{kind:"network", traceId:null}
  else 逾時
    Client-->>Hook: throw ApiError{kind:"timeout", traceId:null}
  else 代理自己回的錯誤頁（沒有 X-Correlation-ID）
    Net-->>Client: 502 HTML，沒有標頭
    Client-->>Hook: throw ApiError{kind:"invalidResponse", traceId:null}
  end
  Hook->>Hook: traceIdOf(error) → null
  Hook->>Hook: setState {通用句子, traceId:null}
  Note over Hook: 容器把 null 交給 TraceIdLine，TraceIdLine 回傳 null，<br/>畫面只有原本的通用句子
```

`aborted`（取消）照原本的處理：各處本來就不顯示錯誤，不會走到這裡。

### Scenario: 複製追蹤碼

`07-01-S76`。沒有請求。

```mermaid
sequenceDiagram
  participant User as 使用者
  participant Line as TraceIdLine
  participant Clip as navigator.clipboard
  participant Timer as setTimeout
  User->>Line: 點「複製」（無障礙名稱「複製追蹤碼」）
  Line->>Clip: writeText("9c1d7e2a…")
  Clip-->>Line: resolve
  Line->>Line: copied = true（按鈕字「已複製」）
  Line->>Timer: 約 2000 ms
  Timer-->>Line: 到期
  Line->>Line: copied = false（按鈕字回「複製」）
  opt 計時中元件卸載，或 traceId 換成另一個值
    Line->>Timer: clearTimeout；新的 traceId 從 copied = false 開始
  end
```

### Scenario: 剪貼簿不允許寫入

`07-01-S77`。

```mermaid
sequenceDiagram
  participant User as 使用者
  participant Line as TraceIdLine
  participant Clip as navigator.clipboard
  participant Sel as window.getSelection()
  User->>Line: 點「複製」
  alt navigator.clipboard 不存在（非安全環境）
    Line->>Sel: 選取追蹤碼那段文字
  else writeText 被拒絕
    Line->>Clip: writeText("9c1d7e2a…")
    Clip-->>Line: reject
    Line->>Sel: 選取追蹤碼那段文字
  end
  Note over Line: copied 維持 false，按鈕字仍是「複製」；不丟例外、不顯示其他訊息
```

## 前端技術要點

範本只有後端章節；以下只記 `ui-design.md`（ui-ux 負責）不會涵蓋的技術前提。字面、位置、顏色、無障礙播報以 `ui-design.md` 為準。

- **`isTraceId(value)`**：`typeof value === "string"` 且完全符合 `^[A-Za-z0-9-]{8,64}$`，與後端 `accept_or_generate` 同一個格式。**`traceIdOf(error)`**：`isApiError(error) && isTraceId(error.traceId)` 時回 `error.traceId`，否則 `null`。標頭值可能來自代理，也要過同一道驗證。兩者都是同步純函式，放在 `frontend/src/api/api-error.ts`。
- **一致性**：追蹤碼只在通用句子出現時存在。做法是把它和句子放在**同一個 state 值**（或同一個 `setState`）設定與清除，不另開一個獨立的 `useState`，避免句子已消失而追蹤碼還在的中間狀態。各處的測試要驗「句子清掉時那一行也消失」。
- **`TraceIdLine`**：放 `frontend/src/components/trace-id-line.tsx`（與 `blocked-screen.tsx` 同層，依 `ui-design.md`；它組合了按鈕、文案與複製行為，不是 shadcn 原語），只 import `components/ui/`、`lib/` 與第三方（F1）；`null` 或空字串都不畫。追蹤碼完整顯示、不截短。複製用 `navigator.clipboard.writeText`，失敗或不存在時用 Selection API 選取追蹤碼那段文字。「已複製」的計時器在卸載與 `traceId` 改變時清掉（F3）。
- **i18n**：新字面放 `common` 命名空間（`TraceIdLine` 在 `components/`，不屬於任何 feature），中英各一份；鍵名由 `ui-design.md` 定。追蹤碼本身是插值參數，不翻譯。
- **A7「correlation id 不送第三方」**：追蹤碼只顯示在畫面、只在使用者按下時寫進他自己的剪貼簿，不送任何外部服務，不進前端 log。
- **測試前提**：jsdom 沒有 `navigator.clipboard`，元件測試要自己 stub（成功與拒絕兩種）並用假時鐘驗約 2 秒；各處的整合測試沿用 `frontend/src/test/*-fixtures.ts` 已有的 `traceId` 欄位，另加一個斷線或逾時的案例驗不出現那一行。登入狀態的 fixture 要補 `signedOut.traceId`。
- **不改的**：`api/mutator.ts`、`ApiError`、Orval 產物、開發用健康檢查頁、無權限與找不到畫面（403／404 不顯示追蹤碼的條文維持）。

### 給使用者的介面說明

後端 `app/core/`：本次無共用元件異動。前端新增的兩個共用件依同樣五點說明：

| 項目                   | `traceIdOf` ／ `isTraceId`                                            | `TraceIdLine`                                                                                                                          |
| :--------------------- | :-------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的分類             | 不丟例外；任何輸入（含非 `ApiError`、格式不合）都回 `null` 或 `false` | 不丟例外；剪貼簿拒絕或不存在屬「使用者環境不允許」，改為選取文字，不當成故障、不顯示錯誤                                               |
| 同步或 async           | 同步純函式                                                            | 渲染同步；複製是 async（`writeText` 的 Promise），點擊處理器不等它，結果以元件 state 呈現                                              |
| 失敗後誰重試或清理     | 無                                                                    | 不自動重試；使用者再按一次即重來。計時器由元件在卸載與 `traceId` 改變時清掉                                                            |
| 生命週期與可跨越的邊界 | 無狀態                                                                | `copied` 只活在這個元件實例；不寫 storage、不進 query 快取。跨畫面時傳的是 `traceId` 字串（經導覽 state 或登入狀態快取），不是元件狀態 |
| 下一個已知呼叫者怎麼用 | 儀表板接上真的資料來源時：讀取失敗的分支呼叫 `traceIdOf(query.error)` | 儀表板的 `DashboardLoadError` 收一個 `traceId` 屬性，在說明下方放 `<TraceIdLine traceId={traceId} />`                                  |

## 常駐文件異動

本次無常駐文件異動。後端模組、基礎建設、錯誤碼與端點授權都沒有變；前端畫面與元件的文件屬 ui-ux。

## 資料模型異動

本次無資料模型異動。不動字典、ER，沒有 Alembic migration。

## 權限檢查點

無異動。追蹤碼是每次請求隨機產生（或呼叫端自帶且通過格式檢查）的編號，不含帳號、任務、資料集或標準答案，每個角色看到的都只是自己那一次請求的編號，不需要遮蔽；PRD §權限矩陣 不受影響。

- **Hard Rule 6（測試集答案不外露）**：無風險。本次不新增任何回傳資料的途徑；追蹤碼不帶任何測試集辨識資訊。
- **Hard Rule 5（任務設定驅動）**：無關。顯示與否只看「通用句子」與「有沒有追蹤碼」，不依任務類型。
- **Hard Rule 9（輸入驗證）**：從導覽 state 與回應標頭讀到的追蹤碼一律經 `isTraceId` 驗證；顯示時以 React 文字節點輸出，不進 HTML。
- 01-02-S51（已有帳號的 Email 看不出差別）：兩種情況都是各自隨機的追蹤碼，不構成差別。

## 技術待決問題

無需維護者決定的項目。system-analysis 的待決 1–6 已由維護者裁定 D1–D3 與主 session 決定 T1–T3 處理，本文件照用：

| system-analysis 待決 | 處理                                                                                                |
| :------------------- | :-------------------------------------------------------------------------------------------------- |
| 1                    | D1：追蹤碼不算系統內部資訊；`app-shell-sidebar` 那條 Scenario 由 planner 寫 MODIFIED（#3 照常顯示） |
| 2                    | T1：通用句子出現且有追蹤碼就顯示，不限 5xx（§23 處的傳遞路徑「取值處」照此寫）                      |
| 3                    | T2：剪貼簿拒絕改為選取文字，按鈕維持「複製」（S77）                                                 |
| 4                    | T3：個人設定整頁只取個人資料請求的追蹤碼（#11）                                                     |
| 5                    | D2：依據寫在 07-01 Q25、Q26 與 S74–S77，加上 A7                                                     |
| 6                    | D3：儀表板只改說明與 `dashboard` 的 Scenario 措辭，不加追蹤碼那一行                                 |
