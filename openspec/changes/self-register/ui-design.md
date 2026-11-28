# UI Design

本份是 change `self-register`（Issue #723，規格 01-02 註冊）的前端設計：註冊頁（四欄表單與「目前不開放自行註冊」說明卡兩種樣子）與驗證連結落地頁（帳號已建立、連結無法使用）。畫面長相以 `design/prototype/pages/account/register.html` 與 `verify-email.html` 為準，元件與狀態以 `design/system/` 為準，業務規則以規格 01-02 為準，「連結無法使用」那一句以規格 01-03 §連結無法使用 為準。

`system-analysis.md` 的待決問題中，維護者 2026-11-28 已裁定的（記在 Issue #723 最後一則檢查點）本份照裁定寫，標「已裁定 #N」；其餘仍標「待決 #N」（沿用 `system-analysis.md` 的編號），本份新發現的畫面缺口另編「UQ-N」，UQ-1 到 UQ-7 已全部裁定（`clarification.md` D12–D15、Q10、Q11），記在 [§待決問題](#待決問題)；落地頁「沒有回應」的重試狀態經維護者 2026-11-28 確認畫面 artifact（<https://claude.ai/artifact/AhRUHj8rAjWTJZuEEipLCN>），prototype 沒有，本份為它的唯一依據。新端點的 operationId 與錯誤碼以 `api-contract.md` 為準：`createRegistration`、`createRegistrationVerification`，錯誤碼 `ACCOUNT_REGISTRATION_UNAVAILABLE`（409）、`ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`（503）、`ACCOUNT_LINK_UNUSABLE`（400）。

## Prototype 對照

| 畫面                               | 來源（唯讀）                                                                                                   | design system                                         | 對應的規格                                                               |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- | :----------------------------------------------------------------------- |
| 註冊頁：四欄表單                   | `design/prototype/pages/account/register.html`（`#state-default`）                                             | `design/system/pages/account-register.md`             | 規格 01-02 §註冊頁 第 1–6 條、§填寫與送出 第 1–3、16–19 條               |
| 註冊頁：欄位錯誤                   | 同上，空白送出（`#state-field-error`）                                                                         | 同上                                                  | 規格 01-02 §填寫與送出 第 4–10 條、§卡控機制、§邊界情況                  |
| 註冊頁：送出中                     | 同上，填妥後送出的 1.5 秒（交付包沒有這個視圖，已登記 `design-gaps.md` G-31）                                  | 同上                                                  | 規格 01-02 §填寫與送出 第 11 條、Q8                                      |
| 註冊頁：驗證信已寄出               | 同上，填妥後送出（`#state-submitted`）                                                                         | 同上                                                  | 規格 01-02 §驗證信已寄出、§填寫與送出 第 13、14 條、Q1                   |
| 註冊頁：平台沒有回應               | 同上的 `#errorBanner`（有容器、沒有文案；文案已裁定，見 D13、Q8）                                              | 同上                                                  | 規格 01-02 §填寫與送出 第 12 條、E2、Q3                                  |
| 註冊頁：說明卡（沒有設定寄信服務） | 同上，加 `?sim_no_mail=1`                                                                                      | 同上（交付包沒有這個視圖，依 prototype 實作，D14）    | 規格 01-02 §註冊頁 第 7–9 條、Q10                                        |
| 驗證連結落地頁：帳號已建立         | `design/prototype/pages/account/verify-email.html`（`#proto-valid`；加 `?sim_hold=1` 停住跳轉）                | `design/system/pages/account-verify-email.md`         | 規格 01-02 §註冊成功 第 1、2 條、Q2                                      |
| 驗證連結落地頁：連結無法使用       | 同上（`#proto-expired`、`#proto-used`，兩者同一句）                                                            | 同上                                                  | 規格 01-02 §註冊成功 第 3 條；規格 01-03 §連結無法使用 第 3 條與其下說明 |
| 驗證連結落地頁：沒有回應（重試）   | **prototype 沒有**；依維護者 2026-11-28 確認的 artifact（<https://claude.ai/artifact/AhRUHj8rAjWTJZuEEipLCN>） | 同上（交付包沒有這個視圖，補視圖屬 `design-handoff`） | 規格 01-02 §註冊成功、Q21（01-02 題號）；`clarification.md` Q11          |

`verify-email.html` 底部的原型狀態切換列（連結可用／已過期／已使用）是原型鷹架，不實作（規格 01-02 參考畫面說明、`design/system/components/proto-toggle-bar.md`）。`?sim_no_mail=1`、`?sim_hold=1`、`?sim_logged_in=1` 都是原型的模擬參數，不進產品網址。

## 頁面與路由

| 路由                    | 頁面                                               | 對應的規格                                                                     | 需要的角色                                                                                                          |
| :---------------------- | :------------------------------------------------- | :----------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| `/account/register`     | `RegisterPage`（`pages/account-register/`）        | 規格 01-02 §註冊頁、§填寫與送出、§驗證信已寄出、§語言切換、§不同螢幕寬度的呈現 | 未登入的訪客；已登入的任何系統角色 → 以取代歷史紀錄的方式前往儀表板（不論有沒有設定寄信服務）。不涉及任務成員身分   |
| `/account/verify-email` | `VerifyEmailPage`（`pages/account-verify-email/`） | 規格 01-02 §註冊成功；規格 01-03 §連結無法使用 第 3 條                         | 持有驗證連結的人；未登入與已登入都照常處理連結，已登入時新帳號的登入狀態取代目前的（已裁定 #9）。不涉及任務成員身分 |

路徑沿用 prototype 的頁面識別（`docs/prototype/navigation.mdx` 的 `account/register`、`account/verify-email`），與既有 `REGISTER_PATH` 常數（`features/auth/paths.ts`）一致。驗證連結裡帶的那一段識別值（放在網址的片段 `#token=`，已裁定 D4，讀出後從網址清掉）本份以「連結值」稱呼。

### 進入、離開與返回

依帳號模組 `docs/specs/01-account/index.mdx` §Logic Flow 的節點與連線（P2 註冊頁、P3 驗證連結落地頁）：

| 頁面                 | 進入                                                                                                            | 離開與返回                                                                                                                                                                                                |
| :------------------- | :-------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 註冊頁（P2）         | 登入頁「前往註冊」（分段一第 10 條，只在有設定寄信服務時出現）；落地頁「重新註冊」（分段二第 6 條）；直接開網址 | 「返回登入」（表單）或「回到登入」（說明卡）→ 登入頁（分段二第 7 條；規格 01-02 §註冊頁 第 5、8 條）；送出成功停在本頁顯示「驗證信已寄出」，**不跳頁**（分段二第 3 條）；已登入 → 儀表板（分段一第 2 條） |
| 驗證連結落地頁（P3） | 只從驗證信裡的連結進入（分段二第 4 條）；不在任何頁面上放入口                                                   | 連結可用 → 顯示「帳號已建立」後前往儀表板 X5（分段二第 5 條）；連結不能用 → 「重新註冊」→ 註冊頁（分段二第 6 條）                                                                                         |

- 前往儀表板一律以取代歷史紀錄的方式離開落地頁，讓「上一頁」回不到帶著連結值的網址
- 落地頁讀到連結值之後立刻以取代的方式把網址換成不帶連結值的 `/account/verify-email`，比照 Google 回調不把 `code`、`state` 留在歷史紀錄（`frontend-routes.mdx` §登入相關頁面的行為）
- 語言切換不換頁，兩頁都在原地重畫

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

下表的異動已寫進常駐文件。

| 節                              | 異動     | 摘要                                                                                                                                                                                                                                                                                                                                                      |
| :------------------------------ | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由                           | 新增兩列 | `/account/register` → `RegisterPage`，包在 `PublicOnlyRoute`，開發模式與正式建置，規格 01-02 §註冊頁、§填寫與送出、§驗證信已寄出、§語言切換，Logic Flow 帳號模組 P2；分段一第 10 條進入、分段二第 1–3、7 條。`/account/verify-email` → `VerifyEmailPage`，**不包在任何守門裡**，規格 01-02 §註冊成功，Logic Flow 帳號模組 P3 → D5；D5 是 → X5，D5 否 → P2 |
| §路由 正文                      | 修改     | 「登入頁、Google 回調、儀表板與 `/`」的列舉加上註冊頁與落地頁；路徑常數匯出清單加 `REGISTER_PATH`、`VERIFY_EMAIL_PATH`                                                                                                                                                                                                                                    |
| §頁面與功能元件                 | 新增兩列 | `RegisterPage` → `RegisterView`（`features/auth/`）等，hook `useGetAuthOptions` 與`createRegistration`；`VerifyEmailPage` → `VerifyEmailView` 等，`createRegistrationVerification`、成功後重查 `getCurrentSession`；namespace `auth`                                                                                                                      |
| §登入相關頁面的行為（收合區塊） | 新增條目 | 註冊頁依 `selfRegistrationEnabled` 決定表單或說明卡；註冊錯誤橫幅不顯示後端 `message`；落地頁讀到連結值即換掉網址、同一個連結值只送一次                                                                                                                                                                                                                   |
| §決策紀錄                       | 新增一列 | 加上註冊頁與驗證連結落地頁；理由一句：規格 01-02 定了自行註冊流程與落地頁                                                                                                                                                                                                                                                                                 |

前端骨架（單一 HTTP 邊界、生成的 hooks 與 MSW mock、元件展示頁）不動：新端點由 `api:generate` 照常產生，不新增 `components/ui/` 原語，所以元件展示頁沒有新的一節。

## 元件樹

### 守門（修改既有）

```text
router.tsx
├─ PublicOnlyRoute                       沿用 frontend/src/features/auth/route-guards.tsx
│  ├─ LoginPage                          （既有）
│  ├─ GoogleCallbackPage                 （既有）
│  └─ RegisterPage                       新增：已登入 → 取代歷史紀錄前往儀表板，判定前只畫頁面底色
└─ VerifyEmailPage                       新增：不包在任何守門裡（已裁定 #9，見下方說明）
```

- 落地頁放在 `PublicOnlyRoute` **之外**（已裁定 #9：已登入的人點連結也照常處理，新帳號的登入狀態取代目前的）：成功後登入狀態查詢會變成已登入，包在 `PublicOnlyRoute` 裡會讓守門立刻導走，「帳號已建立」面板看不到；已登入的人打開落地頁也不會被先導去儀表板
- 落地頁不需要登入，也不包 `RequireAuthRoute`；它不畫在登入後外殼裡，沿用帳號頁的 `AuthLayout`

### 註冊頁

```text
RegisterPage                             新建，放 frontend/src/pages/account-register/register-page.tsx（index.ts 匯出）
└─ RegisterView                          設計系統無（頁面組合）：新建，放 frontend/src/features/auth/register-view.tsx
   │                                     狀態與動作由 useRegisterController（新建，features/auth/use-register-controller.ts）提供
   ├─ AuthLayout                         auth-navbar.md：沿用 frontend/src/features/auth/auth-layout.tsx
   │  ├─ BrandMark（頁首）               brand-mark.md：沿用 frontend/src/components/brand-mark.tsx
   │  └─ LanguageToggle                  lang-toggle.md：沿用 frontend/src/components/language-toggle.tsx
   └─ AuthCard                           auth-card.md：沿用 frontend/src/features/auth/auth-card.tsx
      │                                  擴充：副標改為可省略（「驗證信已寄出」與說明卡都不顯示副標，prototype `register.html:610`–`:611`）
      ├─【部署設定讀取中】RegisterCardSkeleton
      │                                  skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx（D12）
      ├─【有設定寄信服務】
      │  ├─ FormErrorBanner              alert-banner.md：沿用 frontend/src/features/auth/form-error-banner.tsx
      │  │                               擴充：可接註冊頁的句子（目前型別只收 LoginNotice）
      │  ├─ RegisterSentNotice           alert-banner.md（success 變體）：新建，放 frontend/src/features/auth/register-sent-notice.tsx
      │  │                               以 components/ui/alert.tsx 的 success 變體組成，role 改為 status
      │  └─ RegisterForm                 設計系統無（表單組合）：新建，放 frontend/src/features/auth/register-form.tsx
      │     ├─ 姓名欄                    input.md：沿用 frontend/src/components/ui/input.tsx；Label 沿用 components/ui/label.tsx
      │     │  └─ FieldError             input.md（.field-error）：新建，放 frontend/src/features/auth/field-error.tsx
      │     │                            從 login-form.tsx 內部的 FieldError 抽出，登入表單改用同一個（同一個概念，F5）
      │     ├─ Email 欄                  input.md：同上；FieldError 同上
      │     ├─ 密碼欄                    password-eye-toggle.md：沿用 frontend/src/features/auth/password-input.tsx
      │     │  │                         擴充：切換鈕的「顯示／隱藏」名稱與前置圖示改由呼叫端傳入，預設維持登入頁現值
      │     │  ├─ 組成規則提示           input.md（.field-hint）：常駐顯示
      │     │  └─ FieldError             同上
      │     ├─ 確認密碼欄                password-eye-toggle.md：沿用同上（名稱「顯示確認密碼」；前置圖示用 Lucide `LockKeyhole`，D15）
      │     │  └─ FieldError             同上
      │     ├─ 「建立帳號」鈕            button.md：沿用 frontend/src/components/ui/button.tsx（cta 變體）
      │     │                            spinner.md：沿用 button.tsx 的 loading
      │     └─ 「已有帳號？返回登入」列  設計系統無（版面輔助 .login-row）：React Router Link，寫在 register-form.tsx 內
      └─【沒有設定寄信服務】RegistrationClosedNotice
                                         設計系統無（交付包沒有這個視圖，依 prototype 實作，D14）：新建，放 frontend/src/features/auth/registration-closed-notice.tsx
         ├─ 說明、提示兩段文字
         └─ 「回到登入」主要按鈕         button.md：沿用 frontend/src/components/ui/button.tsx（cta 變體，以 asChild 包 React Router Link）
```

### 驗證連結落地頁

```text
VerifyEmailPage                          新建，放 frontend/src/pages/account-verify-email/verify-email-page.tsx（index.ts 匯出）
└─ VerifyEmailView                       設計系統無（頁面組合）：新建，放 frontend/src/features/auth/verify-email-view.tsx
   │                                     讀連結值、送一次、決定結果由 useVerifyEmailController（新建，features/auth/use-verify-email-controller.ts）處理
   ├─ AuthLayout                         auth-navbar.md：沿用 frontend/src/features/auth/auth-layout.tsx（含 BrandMark、LanguageToggle）
   └─ AuthCard                           auth-card.md：沿用 frontend/src/features/auth/auth-card.tsx
      ├─【確認中】VerifyPendingPanel     skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx（卡片骨架，D12；prototype 沒有這個狀態）
      ├─【帳號已建立】StatePanel success state-panel.md：新建，放 frontend/src/features/auth/state-panel.tsx
      │  ├─ 圖示、「帳號已建立」、「正在帶你前往儀表板…」
      │  └─ 「前往儀表板」連結           React Router Link（取代歷史紀錄）
      ├─【連結無法使用】OneTimeLinkUnusablePanel
      │                                  state-panel.md（error 變體）：新建，放 frontend/src/features/auth/one-time-link-unusable-panel.tsx
      │  │                               以 StatePanel 組成；句子固定取 01-03 共用的那一句，按鈕文字與去處由呼叫端傳入，#724 的重設頁直接沿用
      │  └─ 「重新註冊」按鈕             State Panel 的 action（本頁的 .token-error-action 樣式）
      └─【沒有回應】VerifyRetryPanel     設計系統無（prototype 沒有，依 artifact）：新建，放 frontend/src/features/auth/verify-retry-panel.tsx
         ├─ 錯誤橫幅                   alert-banner.md（error 變體）：沿用 frontend/src/features/auth/form-error-banner.tsx，role 為 alert，圖示 CircleAlert
         └─ 「重試」次要動作（在橫幅內）               button.md：沿用 frontend/src/components/ui/button.tsx（次要變體，色彩以 error 語意 token 覆寫，不是 cta 變體）；前置 RefreshCw；spinner.md：沿用 button.tsx 的 loading
```

- **State Panel 放 `features/auth/`，不放 `components/`**：`design/system/screen-inventory.md` 的「元件 → 畫面」表列出用到它的產品畫面是 `account/forgot-password`、`account/reset-password`、`account/verify-email`（`components-showcase` 不算），全部屬原型模組 `account`，對到同一個 feature `features/auth`（F5）。實作時 `design/system/components/state-panel.md` 的「程式實作」與清冊的對應欄要改成這個路徑（`scripts/check-component-reuse.mjs` 會核對）
- `RegisterForm` 與 `LoginForm` 不合併：欄位、檢查規則、送出結果都不同，只共用 `FieldError` 與 `PasswordInput` 兩個真正同一概念的部分
- 姓名欄、Email 欄的前置圖示與登入頁相同的做法（輸入框左側、裝飾性）

## 資料來源

| 區塊                   | operationId                                                                | 快取鍵／失效時機                                                                                                                                                                                                                                                                                         |
| :--------------------- | :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 守門（兩頁）           | `getCurrentSession`（沿用 `useSessionState`）                              | `getGetCurrentSessionQueryKey()`，`staleTime` 無限；落地頁驗證成功後重查一次（沿用 `reloadSessionState`），重查結果讓儀表板直接以已登入進入                                                                                                                                                              |
| 註冊頁：表單或說明卡   | `getAuthOptions`（沿用 `useGetAuthOptions`，讀 `selfRegistrationEnabled`） | `getGetAuthOptionsQueryKey()`，`staleTime` 無限，與登入頁共用同一份快取（從登入頁點「前往註冊」過來時不再送請求）；送出註冊得到「目前不開放自行註冊」的回應時使這份查詢失效重查，讓登入頁也跟著拿掉「前往註冊」                                                                                          |
| 註冊頁：送出註冊       | `createRegistration`（寫入，請求函式非查詢）                               | 不進快取；成功不使任何查詢失效（帳號此時還沒建立）。請求帶姓名、Email（去掉前後空白後）、密碼；確認密碼只在前端比對、不送出（`api-contract.md` 明定，送了會被 `422` 擋下）。兩封信一律中英雙語、由後端組成（已裁定 #1），送出不需要帶語言；`apiFetch` 照常帶 `Accept-Language`，後端不必依它決定信件語言 |
| 落地頁：用連結建立帳號 | `createRegistrationVerification`（寫入 POST，請求函式非查詢）              | 不進快取；同一個連結值只送一次（StrictMode 重跑也只送一次，做法同 `GoogleCallbackHandler`）；成功後清掉其他查詢快取（同 `useSignOut` 的做法；已裁定 #9 允許已登入的人使用，新帳號取代目前的登入，前一位使用者的資料不能留在快取）再重查 `getCurrentSession`                                              |

- 落地頁用**寫入**而不是在載入時讓後端以 `GET` 消耗連結：信箱的連結掃描器常會預先打開信中網址，若一個 `GET` 就建立帳號，連結會在使用者點之前被用掉。信中連結指向前端的 `/account/verify-email`，由頁面送出寫入（`api-contract.md` 已採 `POST`）
- 網址上沒有連結值、值是空字串、或超過 512 字元時不送請求，直接顯示「連結無法使用」面板
- 兩頁都沒有可分享的篩選或分頁，**沒有 URL 狀態**；連結值是一次性的憑證，讀到就從網址移除，不當成 URL 狀態保存

### 送出結果對到畫面

| 送出 | 結果                                                                                                                                                       | 畫面                                                                                                                                                                                                   |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 註冊 | 成功                                                                                                                                                       | 「驗證信已寄出」                                                                                                                                                                                       |
| 註冊 | 目前不開放自行註冊（`409 ACCOUNT_REGISTRATION_UNAVAILABLE`，規格 01-02 §註冊頁 第 9 條）                                                                   | 卡片換成說明卡；使 `getAuthOptions` 失效                                                                                                                                                               |
| 註冊 | `422` 欄位錯誤                                                                                                                                             | 依欄位名稱顯示前端自己的那一句（重跑一次前端檢查決定是哪一句）；前端檢查卻全部通過時（前後端規則不一致）改顯示「沒有回應」那一句。**不顯示後端的 `message`**                                           |
| 註冊 | 連不上、逾時、回應不是外層、`5xx`、`403 CSRF_FAILED`、排不進寄信佇列（`503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE`，已裁定 #6，兩條 Email 路徑失敗得一樣） | 「平台沒有回應」橫幅，四欄保留                                                                                                                                                                         |
| 驗證 | 成功                                                                                                                                                       | 「帳號已建立」面板 → 前往儀表板                                                                                                                                                                        |
| 驗證 | 連結不能用（`400 ACCOUNT_LINK_UNUSABLE`：過期、用過、作廢；點的當下那個 Email 已有帳號，已裁定 #5）                                                        | 「連結無法使用」面板；畫面不分原因                                                                                                                                                                     |
| 驗證 | 連不上、逾時、`5xx`                                                                                                                                        | 「沒有回應」重試狀態（橫幅內含「重試」次要動作，見 §畫面狀態）；不顯示成「連結無法使用」。按「重試」以記憶體保留的同一個連結值重送：成功進成功面板、連結不能用進「連結無法使用」、仍沒有回應留在原狀態 |
| 驗證 | `422`                                                                                                                                                      | 「連結無法使用」面板（連結值被改壞到長度不合；畫面不分原因）                                                                                                                                           |
| 驗證 | 回應不是外層                                                                                                                                               | 當成沒有回應，顯示「沒有回應」重試狀態                                                                                                                                                                 |
| 驗證 | 連結值為空或超過 512 字元                                                                                                                                  | 不送請求，直接顯示「連結無法使用」面板                                                                                                                                                                 |

### 狀態放哪裡

| 狀態                                                                 | 放哪裡                                                                                                          | 理由                                                       |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| 登入狀態、部署設定                                                   | TanStack Query（既有兩份查詢）                                                                                  | 跨頁共用、伺服器擁有                                       |
| 四欄的值、各欄錯誤、橫幅的句子、送出中、已寄出（含寄出的那個 Email） | `useRegisterController` 的元件狀態                                                                              | 只屬這一頁；離開頁面就該消失（重新開註冊頁是一張空白表單） |
| 兩個密碼欄各自的顯示／遮住                                           | 各自的 `PasswordInput` 內部                                                                                     | 規格 01-02 §填寫與送出 第 17 條，兩欄獨立；切換語言不重置  |
| 落地頁的結果（確認中、成功、不能用、沒有回應）                       | `useVerifyEmailController` 的元件狀態（連結值留在這個元件的記憶體，不寫入網址、儲存空間或 TanStack Query 快取） | 只屬這一頁                                                 |
| 介面語言                                                             | 既有 `lib/i18n`（`labelsuite.lang`）                                                                            | 跨頁沿用，規格 01-02 §語言切換 第 4 條                     |

不需要全域 store：每一份狀態要嘛已有伺服器查詢、要嘛只活在一頁裡。

## 畫面狀態

### 註冊頁：部署設定（表單或說明卡）

| 狀態          | 呈現                                                                                                                                                                                                                                                                                |
| :------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading       | 守門判定前只畫頁面底色（既有）；守門放行後、部署設定回來前，畫頁首與卡片外框，卡片裡是骨架（標誌、標題一行、四個欄位高度與按鈕高度），骨架尺寸貼合表單（UXC-08），帶「載入中」的無障礙名稱，不需新文案。從登入頁過來時已有快取，不會出現。prototype 沒有這個狀態（已裁定 D12）      |
| error         | 讀不到部署設定時照表單顯示，由送出的結果決定（已裁定 Q10、01-02 Q20）：沒有設定寄信服務時送出被後端拒絕，畫面再換成說明卡；平台沒有回應時送出得到「平台沒有回應」橫幅。不顯示錯誤頁，也不需要新文案或新控制項。沒有設定寄信服務的部署會在讀不到設定時短暫看到表單，這是已接受的取捨 |
| empty         | 不適用：這一區只有兩種樣子（表單、說明卡），說明卡不是「沒有資料」，是部署狀態                                                                                                                                                                                                      |
| 無權限（403） | 不適用：頁面公開。已登入的人由 `PublicOnlyRoute` 帶去儀表板，不顯示表單也不顯示說明卡（規格 01-02 §使用角色、§邊界情況）                                                                                                                                                            |
| 欄位被遮蔽    | 不適用：這一頁不顯示任何既有帳號的資料（規格 01-02 §資料欄位）                                                                                                                                                                                                                      |

### 註冊頁：表單與送出

| 狀態                               | 呈現                                                                                                                                                                                                                                                                                                                                                                                                               |
| :--------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 預設                               | 標題「建立帳號」、副標、四欄（密碼欄下方常駐組成規則提示）、「建立帳號」鈕、「已有帳號？返回登入」                                                                                                                                                                                                                                                                                                                 |
| 欄位驗證錯誤                       | 點「建立帳號」才檢查（UXC-04）；每一個有問題的欄位各自顯示自己那一句，不是只顯示第一個；錯誤欄位外框換錯誤色並標成無效。順序與 prototype 相同：姓名必填（去掉前後空白後為空）→ 姓名超過 100 字（「姓名最多 100 字」，D13）；Email 必填 → 格式（超過 254 字也算格式不合法，同一句 `emailInvalid`，D13）；密碼必填 → 組成規則；確認密碼必填 → 不一致（只在密碼有填時比對，密碼欄不報錯）。密碼與確認密碼**不去空白** |
| 改正                               | 在某一欄輸入 → 那一欄的錯誤與卡片上方橫幅立刻清掉，不重新檢查（UXC-05）；其他欄的錯誤留著                                                                                                                                                                                                                                                                                                                          |
| 送出中                             | 「建立帳號」鈕停用並以轉圈取代文字、無障礙名稱「載入中」；按鈕停用是真的 `disabled`，滑鼠與鍵盤都按不動，另以同步旗標擋住同一輪渲染前的第二次點擊（UXC-06、G-06）。只停用按鈕，四欄、語言切換、「返回登入」照常可用（prototype 如此；規格 01-02 只要求按鈕停用，不同於 01-01、01-03 的整頁凍結）。「驗證信已寄出」顯示的是**按下送出那一刻**的 Email                                                               |
| 驗證信已寄出                       | 標題換成「驗證信已寄出」、副標隱藏；欄位上方出現成功橫幅：信封圖示、「我們已經寄了一封信到 **{email}**。請打開信件並點裡面的連結，你的帳號會在那時候建立。」換行「沒收到的話，看一下垃圾郵件匣。」；四欄停用（內容仍看得到）；「建立帳號」鈕隱藏（prototype `register.html:847`）；「已有帳號？返回登入」照常。**不論那個 Email 原本有沒有帳號都一樣**，畫面上沒有任何分支                                         |
| 平台沒有回應                       | 卡片上方錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」（D13、Q8），四欄內容保留，按鈕恢復可按                                                                                                                                                                                                                                                                                                                      |
| 目前不開放自行註冊（送出時才被拒） | 卡片換成說明卡，同下一節                                                                                                                                                                                                                                                                                                                                                                                           |
| 切換語言                           | 所有欄位錯誤與錯誤橫幅清掉；文字、placeholder、密碼規則提示、按鈕、頁籤標題與所有無障礙名稱換語言；兩個密碼欄的顯示／遮住維持；「驗證信已寄出」橫幅**不清掉**，改用新語言重畫（規格 01-02 §邊界情況）                                                                                                                                                                                                              |

### 註冊頁：說明卡

| 狀態                          | 呈現                                                                                                                                                                                                                                                                                                                                    |
| :---------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 呈現                          | 卡片標誌照舊；標題「目前不開放自行註冊」，不顯示副標；說明「這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫停自行註冊。」；提示（次要文字色）「需要帳號的話，請聯絡系統管理員為你建立帳號。」；全寬主要按鈕「回到登入」→ 登入頁。沒有四欄、沒有「建立帳號」、沒有「已有帳號？返回登入」那一列（prototype 整個 `form` 隱藏） |
| 切換語言                      | 標題、說明、提示、按鈕一起換，說明卡不消失                                                                                                                                                                                                                                                                                              |
| loading／error／empty／無權限 | 說明卡本身不取資料；它的出現條件見上一節「部署設定」                                                                                                                                                                                                                                                                                    |

### 驗證連結落地頁

| 狀態                  | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :-------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading（確認中）     | 頁首、卡片標題「完成註冊」，卡片內是卡片骨架（D12），帶「載入中」的無障礙名稱，不需新文案；prototype 沒有這個狀態。確認中語言切換照常可用                                                                                                                                                                                                                                                                                                  |
| 成功                  | 副標「連結確認完成」；成功面板：打勾圖示、「帳號已建立」、「正在帶你前往儀表板…」、「前往儀表板」連結。面板出現 2 秒後以取代歷史紀錄的方式前往儀表板（prototype `verify-email.html:509`）；點「前往儀表板」立即前往。「減少動態效果」不影響這次跳轉                                                                                                                                                                                        |
| 連結無法使用          | 副標「連結無效」；錯誤面板：驚嘆號圖示、「連結無法使用，請重新申請」、「重新註冊」按鈕 → 註冊頁（已裁定 #13）。過期、用過、作廢、點的當下 Email 已有帳號（已裁定 #5）、網址缺連結值都是同一個面板，不分原因（規格 01-03 §連結無法使用 第 3 條）                                                                                                                                                                                            |
| 沒有回應（重試，Q11） | 依維護者確認的 artifact（prototype 沒有）：卡片標題維持「完成註冊」；副標「連結尚未確認」（`Link not yet confirmed`）；卡片內一條錯誤橫幅，句子「平台暫時沒有回應，請稍後再試。」（`The platform is not responding. Please try again later.`），同一個橫幅框內、句子下方是一顆小的次要動作「重試」（`Try again`），前置 Lucide `RefreshCw`（不是橫幅外另一顆主要按鈕）。**不顯示成「連結無法使用」**（那會讓連結其實還能用的人去重新註冊） |
| 重試中                | 按下「重試」：按鈕停用，`RefreshCw` 換成 `LoaderCircle` 轉圈（文字保留），無障礙名稱「載入中」，原生 `disabled` 加同步旗標擋重複點擊；橫幅留著；焦點移到橫幅區（見 §無障礙與鍵盤）。以記憶體保留的**同一個連結值**重送。成功 → 成功面板（副標換「連結確認完成」，2 秒後前往儀表板）；連結不能用 → 「連結無法使用」面板（副標換「連結無效」）；仍沒有回應 → 回到上一列的樣子，按鈕恢復可按，可再試。語言切換照常可用                        |
| 重新整理              | 連結值讀到就已從網址移除，且不存任何儲存空間，所以在「沒有回應」狀態下重新整理，網址也沒有連結值，與網址本來就沒有連結值相同（維護者維持現行行為），落地頁顯示「連結無法使用」面板；**重新整理不能重試**，也不顯示這個重試狀態                                                                                                                                                                                                             |
| empty                 | 不適用                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 無權限（403）         | 不適用：落地頁不需要登入；已登入的人點連結照常處理，成功後新帳號的登入狀態取代目前的（已裁定 #9）                                                                                                                                                                                                                                                                                                                                          |
| 欄位被遮蔽            | 不適用                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### 刻意不揭露（取代「欄位被遮蔽」）

- 註冊頁沒有「Email 已被使用」這種說明，送出成功一律同一個橫幅（規格 01-02 §卡控機制、Q1）；前端不因任何回應內容改變這一句
- 「平台沒有回應」與「目前不開放自行註冊」說的是平台與部署狀態，不涉及某個 Email（規格 01-02 §註冊頁 第 9 條下的說明）；`422` 只對到前端自己的欄位句子，不轉述後端訊息
- 「驗證信已寄出」橫幅裡的 Email 是使用者自己剛輸入的值，以文字節點呈現，不當成標記解析（prototype `register.html:620` 的做法）
- 落地頁的連結值只交給後端，不寫進畫面、紀錄、分析事件或錯誤訊息；讀到後立即從網址移除

### 測試集答案不外露（Hard Rule 6）

兩頁都在登入之前，沒有任何任務、資料或標準答案；骨架與錯誤訊息也不帶任何任務資訊。本次畫面端沒有要做的事。

## 元件與 design token

圖示統一 Lucide（`lucide-react`）：`Tag`（品牌標誌，沿用 `BrandMark`）、`Globe`（語言切換）、`User`（姓名欄前置）、`Mail`（Email 欄前置、驗證信已寄出橫幅）、`Lock`（密碼欄前置）、確認密碼欄前置 `LockKeyhole`（D15，與密碼欄的 `Lock` 區別）、`Eye`／`EyeOff`（密碼顯示切換，遮住時顯示 `EyeOff`）、`LoaderCircle`（送出中、重試中）、`RefreshCw`（落地頁「重試」前置）、`CircleAlert`（錯誤橫幅、重試狀態的橫幅、連結無法使用面板）、`Check`（帳號已建立面板）。全部是裝飾性，對螢幕閱讀器隱藏。

| 用途                                                                                                                       | 語意 token                                                                                                                                                                                                                                        |
| :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 頁面底色、守門判定中的畫面                                                                                                 | `--color-surface`                                                                                                                                                                                                                                 |
| 頁首與卡片底色、「重新註冊」按鈕底色                                                                                       | `--color-white`（深色主題由 `tokens.css` 重新對映）                                                                                                                                                                                               |
| 頁首下框線、語言鈕外框                                                                                                     | `--color-border`                                                                                                                                                                                                                                  |
| 四個輸入框外框                                                                                                             | `--color-border-control`                                                                                                                                                                                                                          |
| 主要文字、欄位標籤、卡片標題、說明卡說明                                                                                   | `--color-ink`                                                                                                                                                                                                                                     |
| 副標、placeholder、欄位前置圖示、密碼切換圖示、密碼規則提示、說明卡提示、「已有帳號？」、成功面板的「正在帶你前往儀表板…」 | `--color-ink-muted`                                                                                                                                                                                                                               |
| 「返回登入」「前往儀表板」連結文字                                                                                         | `--color-primary-strong`                                                                                                                                                                                                                          |
| 品牌標誌底色；標誌線條                                                                                                     | `--color-primary`；`--color-on-cta`                                                                                                                                                                                                               |
| 「建立帳號」「回到登入」鈕                                                                                                 | 底 `--color-cta`、hover `--color-cta-hover`、文字與轉圈 `--color-on-cta`                                                                                                                                                                          |
| 落地頁「重試」次要動作（橫幅內）                                                                                           | 底 `--color-white`、框 `--color-error-border`、文字與圖示 `--color-error`；hover 底 `--color-error-bg`、框 `--color-error`；焦點外框 `--color-error`（同「連結無法使用」面板的「重新註冊」鈕）                                                    |
| 輸入框焦點外框                                                                                                             | `--color-primary`；兩顆主要按鈕的焦點外框 `--color-cta`                                                                                                                                                                                           |
| 錯誤橫幅（含落地頁重試狀態的橫幅）、欄位錯誤文字與外框                                                                     | 底 `--color-error-bg`、框 `--color-error-border`、文字與圖示 `--color-error`                                                                                                                                                                      |
| 驗證信已寄出橫幅、帳號已建立面板                                                                                           | 底 `--color-success-bg`、框 `--color-success-border`、文字與圖示 `--color-success`；面板圖示圓底 `--color-success-border`                                                                                                                         |
| 連結無法使用面板                                                                                                           | 底 `--color-error-bg`、框 `--color-error-border`、文字 `--color-error`；圖示圓底 `--color-error-border`；「重新註冊」鈕框 `--color-error-border`、文字 `--color-error`，hover 底 `--color-error-bg`、框 `--color-error`，焦點外框 `--color-error` |
| 停用的欄位與按鈕（含重試中的「重試」鈕）                                                                                   | 沿用 `Input`、`Button` 原語既有的停用樣式（經 `src/styles/` 對照層）                                                                                                                                                                              |
| 圓角                                                                                                                       | 卡片 `--radius-lg`；輸入框、按鈕、橫幅、面板、語言鈕 `--radius-md`；密碼切換鈕 `--radius-sm`；面板圖示圓底 `--radius-full`                                                                                                                        |
| 卡片陰影                                                                                                                   | `--shadow-card`                                                                                                                                                                                                                                   |
| 頁首層級                                                                                                                   | `--z-sticky`                                                                                                                                                                                                                                      |
| 字體                                                                                                                       | 字標與卡片標題 `--font-serif-display`；其餘 `--font-sans`                                                                                                                                                                                         |
| 字級（就近套用，同登入頁）                                                                                                 | 卡片標題 → `--text-h2`；副標、按鈕、說明卡說明 → `--text-body`；欄位、橫幅、面板訊息、連結列 → `--text-caption`；欄位錯誤與密碼規則提示 → `--text-label`                                                                                          |
| 間距（就近套用，同登入頁）                                                                                                 | 主區上下 `--space-2xl`（手機 `--space-lg`）、左右 `--space-md`；卡片內距 `--space-xl`（手機 `--space-lg`）；欄位之間 `--space-md`；欄位內標籤、輸入框、提示之間 `--space-sm`；面板內 `--space-md`；說明卡段落之間 `--space-sm`                    |
| 過場                                                                                                                       | `--dur-fast`、`--ease-standard`；「減少動態效果」時停掉轉圈與過場，停用狀態與「載入中」名稱照常                                                                                                                                                   |

- 與 prototype 的 px 差（字級、內距）沿用登入頁已登記的處理（`design-gaps.md` G-64），不新增 token、不用字面任意值（F6）
- 頁首高 64px（手機 56px）、卡片標誌 56px（手機 52px）、卡片最大寬 480px 是元件尺寸，沿用 `AuthLayout`、`AuthCard` 既有實作
- 本頁 `.submit-btn`、`.spinner`、`.success-panel`、`.token-error-panel` 與其他帳號頁定義分歧，已登記 `design-gaps.md` G-03、G-28；成功橫幅是 Alert Banner 的 success 變體，已登記 G-07（`components/ui/alert.tsx` 已補 success）。這些都不是新發現

## i18n 字串

全部放 `auth` namespace（啟動時已預載），中英兩份同時新增；文案取自 prototype 的 `i18n` 物件，prototype 沒有的標「已裁定」並註明依據。頁籤標題經 `common` 的 `documentTitle`（`Label Suite — {{page}}`）組成。

| 鍵                                                                | 繁體中文                                                                                              | English                                                                                                                   | 來源                                                                                              |
| :---------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------ |
| `register.pageName`                                               | 建立帳號                                                                                              | Create Account                                                                                                            | `register.html` `pageTitle`                                                                       |
| `register.region`                                                 | 建立帳號                                                                                              | Create account                                                                                                            | `cardRegion`                                                                                      |
| `register.title`                                                  | 建立帳號                                                                                              | Create Account                                                                                                            | `cardTitle`                                                                                       |
| `register.subtitle`                                               | 填寫以下資訊以建立你的帳號                                                                            | Fill in the details below to create your account                                                                          | `cardSubtitle`                                                                                    |
| `register.name`、`register.namePlaceholder`                       | 姓名、王小明                                                                                          | Name、John Doe                                                                                                            | `nameLabel`、`namePlaceholder`                                                                    |
| `register.email`、`register.emailPlaceholder`                     | 電子郵件、name@example.com                                                                            | Email、name@example.com                                                                                                   |                                                                                                   |
| `register.password`、`register.passwordPlaceholder`               | 密碼、••••••••                                                                                        | Password、••••••••                                                                                                        |                                                                                                   |
| `register.passwordHint`                                           | 至少 8 個字元，含大寫英文、小寫英文與數字                                                             | At least 8 characters with uppercase, lowercase, and a number                                                             | `passwordHint`；中文與規格 01-02 §填寫與送出 第 1 條一字不差                                      |
| `register.confirmPassword`、`register.confirmPasswordPlaceholder` | 確認密碼、••••••••                                                                                    | Confirm Password、••••••••                                                                                                |                                                                                                   |
| `register.showPassword`、`register.hidePassword`                  | 顯示密碼、隱藏密碼                                                                                    | Show password、Hide password                                                                                              | `eyeShow`、`eyeHide`                                                                              |
| `register.showConfirmPassword`、`register.hideConfirmPassword`    | 顯示確認密碼、隱藏確認密碼                                                                            | Show confirm password、Hide confirm password                                                                              | `eyeShow2`、`eyeHide2`                                                                            |
| `register.submit`                                                 | 建立帳號                                                                                              | Create Account                                                                                                            | `submitBtnText`                                                                                   |
| `register.loginPrompt`、`register.login`                          | 已有帳號？、返回登入                                                                                  | Already have an account?、Sign in                                                                                         | `loginText`、`loginLink`                                                                          |
| `register.error.nameRequired`                                     | 請輸入姓名                                                                                            | Name is required                                                                                                          |                                                                                                   |
| `register.error.nameTooLong`                                      | 姓名最多 100 字                                                                                       | Name must be 100 characters or fewer                                                                                      | 已裁定 D13；prototype 沒有                                                                        |
| `register.error.emailRequired`                                    | 請輸入電子郵件                                                                                        | Email is required                                                                                                         |                                                                                                   |
| `register.error.emailInvalid`                                     | 請輸入有效的電子郵件格式                                                                              | Please enter a valid email address                                                                                        |                                                                                                   |
| `register.error.passwordRequired`                                 | 請輸入密碼                                                                                            | Password is required                                                                                                      |                                                                                                   |
| `register.error.passwordRule`                                     | 密碼至少需 8 個字元，含大寫英文、小寫英文與數字                                                       | Min 8 chars with uppercase, lowercase, and a number                                                                       | `passwordTooShort`                                                                                |
| `register.error.confirmPasswordRequired`                          | 請再次輸入密碼                                                                                        | Please confirm your password                                                                                              |                                                                                                   |
| `register.error.passwordMismatch`                                 | 密碼不一致，請重新確認                                                                                | Passwords do not match                                                                                                    |                                                                                                   |
| `register.error.unavailable`                                      | 平台暫時沒有回應，請稍後再試。                                                                        | The platform is not responding. Please try again later.                                                                   | 已裁定 D13、Q8；沿用登入頁同一句；prototype 有橫幅容器、沒有文案                                  |
| `register.sent.title`                                             | 驗證信已寄出                                                                                          | Verification email sent                                                                                                   | `sentTitle`；規格 01-02 §驗證信已寄出                                                             |
| `register.sent.body`                                              | 我們已經寄了一封信到 `<strong>{{email}}</strong>`。請打開信件並點裡面的連結，你的帳號會在那時候建立。 | We've sent an email to `<strong>{{email}}</strong>`. Open it and follow the link — that's when your account gets created. | `sentBody`；以 i18next 的 `Trans` 插入粗體，Email 以文字呈現                                      |
| `register.sent.spam`                                              | 沒收到的話，看一下垃圾郵件匣。                                                                        | If it hasn't arrived, check your spam folder.                                                                             | `sentSpam`                                                                                        |
| `register.closed.title`                                           | 目前不開放自行註冊                                                                                    | Self-registration is closed                                                                                               | `closedTitle`；規格 01-02 §註冊頁 第 7 條                                                         |
| `register.closed.body`                                            | 這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫停自行註冊。                               | This Label Suite has no mail service set up, so it can't send verification emails and self-registration is paused.        | `closedBody`                                                                                      |
| `register.closed.hint`                                            | 需要帳號的話，請聯絡系統管理員為你建立帳號。                                                          | If you need an account, please ask a system administrator to create one for you.                                          | `closedHint`                                                                                      |
| `register.closed.back`                                            | 回到登入                                                                                              | Back to sign in                                                                                                           | `closedBack`                                                                                      |
| `verifyEmail.pageName`、`verifyEmail.region`、`verifyEmail.title` | 完成註冊                                                                                              | Finish Signing Up                                                                                                         | `verify-email.html` `pageTitle`、`cardRegion`、`cardTitle`                                        |
| `verifyEmail.subtitleValid`                                       | 連結確認完成                                                                                          | Link confirmed                                                                                                            | `cardSubtitleValid`                                                                               |
| `verifyEmail.subtitleError`                                       | 連結無效                                                                                              | Invalid link                                                                                                              | `cardSubtitleError`                                                                               |
| `verifyEmail.success`                                             | 帳號已建立                                                                                            | Your account is ready                                                                                                     | `successMsg`；規格 01-02 §註冊成功 文案                                                           |
| `verifyEmail.successHint`                                         | 正在帶你前往儀表板…                                                                                   | Taking you to the dashboard…                                                                                              | `successHint`                                                                                     |
| `verifyEmail.dashboardLink`                                       | 前往儀表板                                                                                            | Go to dashboard                                                                                                           | `dashboardLink`                                                                                   |
| `verifyEmail.reregister`                                          | 重新註冊                                                                                              | Sign up again                                                                                                             | `tokenErrorAction`；已裁定 #13、P2                                                                |
| `verifyEmail.unavailable`                                         | 平台暫時沒有回應，請稍後再試。                                                                        | The platform is not responding. Please try again later.                                                                   | 已裁定 Q11；與 `register.error.unavailable` 同一句，兩處各自一個鍵以便獨立調整；artifact 的橫幅句 |
| `verifyEmail.subtitlePending`                                     | 連結尚未確認                                                                                          | Link not yet confirmed                                                                                                    | 已裁定 Q11；artifact 的暫用文字                                                                   |
| `verifyEmail.retry`                                               | 重試                                                                                                  | Try again                                                                                                                 | 已裁定 Q11；artifact 的按鈕文字；前置圖示 `RefreshCw` 裝飾性、不進語言檔                          |
| `oneTimeLink.unusable`                                            | 連結無法使用，請重新申請                                                                              | This link can no longer be used. Please request a new one.                                                                | 規格 01-03 §連結無法使用 說明；prototype `sidebar.js` `ONE_TIME_LINK_WORDING`；#724 沿用同一個鍵  |
| `loading`（既有）                                                 | 載入中                                                                                                | Loading                                                                                                                   | 送出中、骨架的無障礙名稱                                                                          |

- 驗證信與「已有帳號」說明信的主旨、內文、寄件人名稱與語言**不在前端語言檔**：依 #756 的決定由後端功能組好內容再交給寄信入口；兩封信一律中英雙語（已裁定 #1），收「已有帳號」信的範圍是所有正規化後 Email 相同的既有帳號（已裁定 #2）；主旨與內文的字面由後端設計，不在本份
- 語言切換鈕、品牌連結的名稱沿用 `common` 既有的 `languageToggle`、`brandHome`

## 響應式

斷點依 `brand.md` §設計決策：手機 `max-width: 767px`、桌面 `min-width: 768px`；平板落在桌面那一側。兩頁都沿用 `AuthLayout`、`AuthCard` 既有的響應式，不新增斷點。

| 寬度               | 行為（以 prototype `register.html:342`–`:349`、`verify-email.html:292`–`:300` 為準）                                                                                                                         |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 桌機               | 頁首 64px 高；卡片在主區垂直與水平置中，最大寬 480px                                                                                                                                                         |
| 平板（768px 以上） | 同桌機                                                                                                                                                                                                       |
| 手機               | 頁首 56px、左右內距縮小，品牌標誌與字標縮小；主區改為從上方開始排；卡片內距縮小、卡片標誌 52px                                                                                                               |
| 任何寬度           | 不需要左右捲動、沒有文字重疊、每個控制項都點得到（規格 01-02 §不同螢幕寬度的呈現、三組寬度 Scenario）；很長的 Email 在「驗證信已寄出」橫幅裡可以斷行，不撐破卡片；英文較長的說明卡文字與錯誤句子換行，不截斷 |

Issue #723 從 #719 移交的「三種寬度都看得到、點得到『使用 Google 帳號繼續』與『前往註冊』」是登入頁的既有畫面，本次不改登入頁的版面，只需要一個兩者都開的測試部署（已裁定 D2：e2e 起收信替身、Google 設定齊全讓按鈕出現）。

## 無障礙與鍵盤

- 地標：頁首 `<header>`、主區 `<main>`；註冊卡是名稱「建立帳號」／`Create account` 的 region，落地頁卡片是「完成註冊」／`Finish Signing Up`
- 欄位：每一欄有可見 `<label>` 關聯；錯誤以 `aria-describedby` 關聯到欄位、欄位標成無效；密碼欄的 `aria-describedby` **同時**指向組成規則提示與錯誤（prototype `register.html:466`）；表單關掉瀏覽器原生驗證，檢查只走前端自己的規則
- 自動填入：姓名 `name`、Email `email`、兩個密碼欄 `new-password`（讓密碼管理工具產生並記住新密碼）
- 錯誤橫幅（含落地頁重試狀態的橫幅）`role="alert"`；「驗證信已寄出」橫幅與「帳號已建立」面板 `role="status"`（禮貌朗讀）；「連結無法使用」面板 `role="alert"`
- 只有圖示的按鈕都有名稱：兩個密碼切換鈕各自的名稱隨狀態改變（「顯示密碼／隱藏密碼」「顯示確認密碼／隱藏確認密碼」），切換語言時依目前狀態重算（規格 01-02 §填寫與送出 第 18、19 條）；語言切換鈕的名稱含可見代號（沿用，`design-gaps.md` G-65 已登記 prototype 不含）
- 頁籤標題與 `<html lang>` 隨語言切換更新（沿用 `changeInterfaceLanguage`）
- 焦點：
  - 開啟頁面不自動聚焦任何欄位（同登入頁）
  - Tab 順序依畫面：註冊表單是品牌連結 → 語言切換 → 姓名 → Email → 密碼 → 密碼切換 → 確認密碼 → 確認密碼切換 → 建立帳號 → 返回登入；說明卡是品牌連結 → 語言切換 → 回到登入；落地頁是品牌連結 → 語言切換 → 前往儀表板（或重新註冊、重試）
  - 送出被欄位錯誤擋下時，焦點移到**第一個**有錯誤的欄位（prototype 只顯示錯誤、不移焦點；這是 F9 的補強，不改行為與文案）
  - 送出成功後「建立帳號」鈕被隱藏、四欄停用，原本在按鈕上的焦點會遺失：焦點改移到「驗證信已寄出」橫幅（以程式設為可聚焦、不進 Tab 順序），讓鍵盤與螢幕閱讀器使用者停在結果上
  - 送出時被拒成說明卡時，焦點移到說明卡標題
  - 落地頁從確認中換成結果時不搶焦點，靠面板的 `role` 朗讀；成功後 2 秒的跳轉前，「前往儀表板」可以用 Tab 走到並以 Enter 立即前往
- 按「重試」後按鈕以原生 `disabled` 停用，焦點會遺失：重試開始時把焦點移到橫幅區（橫幅以程式設為可聚焦、不進 Tab 順序），不讓焦點掉到 `body`；結果回來換成成功或不能用面板時靠面板的 `role` 朗讀，不搶焦點；仍沒有回應時「重試」恢復可按，焦點留在橫幅區
- 停用是真的停用：送出中的按鈕與「驗證信已寄出」後的四欄對鍵盤也無效
- 所有可互動元素都有看得見的焦點外框（`design-gaps.md` G-05 已登記 prototype 多處缺焦點樣式，實作照 F9 補上）
- 狀態不只靠顏色：欄位錯誤有文字、橫幅與面板有圖示加文字、送出中有轉圈加名稱
- 「減少動態效果」時轉圈與過場停掉，操作照常

## 待決問題

### 維護者已裁定（2026-11-28，Issue #723 最後一則檢查點）

| #    | 裁定                                                                                          | 對本份的影響                                                                                                                      |
| :--- | :-------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 驗證信與「已有帳號」信一律中英雙語，由後端組成                                                | 信件文案不進前端語言檔；送出不需要帶語言                                                                                          |
| 2    | 正規化後 Email 相同的既有帳號一律收「已有帳號」信，不分停用或只用 Google                      | 畫面不受影響（一律同一個「驗證信已寄出」橫幅）                                                                                    |
| 3、4 | 比照 01-03：30 分鐘、單次；同一 Email 再送出讓舊連結失效；帳號建立後其餘連結全部失效          | 畫面不受影響（一律同一個「連結無法使用」面板，畫面不提有效期）                                                                    |
| 5    | 點連結時那個 Email 已有帳號，視為連結無法使用                                                 | 落地頁走「連結無法使用」面板，沒有新結果                                                                                          |
| 6、7 | 排不進寄信佇列時顯示「平台沒有回應，請稍後再試」，兩條 Email 路徑一致；背景寄信最後失敗不通知 | 排不進佇列走「平台沒有回應」橫幅；背景失敗畫面維持「驗證信已寄出」。橫幅字面已裁定（D13、Q8）：「平台暫時沒有回應，請稍後再試。」 |
| 8    | 同一 Email 每小時 5 次，超過靜默不寄                                                          | 畫面照樣顯示「驗證信已寄出」，前端沒有新狀態                                                                                      |
| 9    | 已登入的人點驗證連結照常處理，新帳號的登入狀態取代目前的                                      | 落地頁不包 `PublicOnlyRoute`；成功時先清其他查詢快取再重查登入狀態（見 [§守門](#守門修改既有)）                                   |
| 13   | 連結無法使用的按鈕文字是「重新註冊」                                                          | `verifyEmail.reregister` = 重新註冊／`Sign up again`（英文沿用 prototype）                                                        |

### 仍待決（沿用 `system-analysis.md` 的編號）

無。原待決 #11（驗收「三種寬度」與註冊流程 E2E 需要的測試部署）已由 `clarification.md` D2 裁定。

### 本份新發現的畫面缺口：UQ-1 到 UQ-7 已全部裁定

維護者 2026-11-28 裁定，依據 `clarification.md` D12–D15、Q10（01-02 Q20）、Q11（01-02 Q21），並依 clarification P2 回修本份。

| #    | 問題                             | 裁定                                                                                                                                                                                                                       | 依據             | 本份落在哪裡                                         |
| :--- | :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------- | :--------------------------------------------------- |
| UQ-1 | 註冊頁在部署設定回來前顯示什麼   | 頁首加卡片骨架，貼合表單尺寸；不需新文案                                                                                                                                                                                   | D12              | §元件樹、§畫面狀態「部署設定」loading                |
| UQ-2 | 三句文案                         | 姓名「姓名最多 100 字」／`Name must be 100 characters or fewer`；沒有回應「平台暫時沒有回應，請稍後再試。」／`The platform is not responding. Please try again later.`；Email 超過 254 字視為格式不合法，用 `emailInvalid` | D13、Q8          | §i18n 字串、§畫面狀態                                |
| UQ-3 | 落地頁確認中顯示什麼             | 卡片骨架；不需新文案                                                                                                                                                                                                       | D12              | §畫面狀態「驗證連結落地頁」loading                   |
| UQ-4 | 落地頁沒有回應顯示什麼           | 重試狀態：橫幅內含「重試」次要動作，副標「連結尚未確認」，標題「完成註冊」；artifact 已經維護者確認（<https://claude.ai/artifact/AhRUHj8rAjWTJZuEEipLCN>）                                                                 | Q11（01-02 Q21） | §元件樹、§畫面狀態、§i18n 字串、§元件與 design token |
| UQ-5 | 讀不到部署設定時顯示表單還是錯誤 | 先顯示表單，由送出時後端決定（說明卡或「平台沒有回應」）                                                                                                                                                                   | Q10（01-02 Q20） | §畫面狀態「部署設定」error                           |
| UQ-6 | 說明卡不在交付包視圖表           | 依 prototype 實作；補視圖另交 `design-handoff`，不在本卡                                                                                                                                                                   | D14              | §元件樹、§畫面狀態「說明卡」                         |
| UQ-7 | 確認密碼欄前置圖示               | Lucide `LockKeyhole`                                                                                                                                                                                                       | D15              | §元件與 design token 圖示                            |

本份目前沒有未裁定的畫面缺口。

### prototype 與規格的出入（記錄，不改 prototype）

- 規格 01-02 §驗證信已寄出 第 1 條說「卡片換成『驗證信已寄出』的說明」，prototype 是保留停用的四欄、上方加成功橫幅、隱藏「建立帳號」鈕；兩者不衝突（規格未要求移除欄位，§卡控機制 要求「四個欄位都停用」），本份照 prototype
- 規格 01-02 §註冊成功 只寫兩行文案，prototype 另有「前往儀表板」連結、副標「連結確認完成」／「連結無效」與 2 秒後跳轉；規格的「直接進入儀表板」沒有排除短暫顯示面板，本份照 prototype
- 規格 01-02 §填寫與送出 第 9 條（姓名 100 字）在 prototype 沒有檢查也沒有文案（文案已裁定，D13）
- 規格 01-02 §註冊成功 的按鈕文字沒有定，prototype 是「重新註冊」，維護者已裁定採用（#13）
- 說明卡在 prototype 隱藏整個表單，包含「已有帳號？返回登入」那一列；規格 01-02 §註冊頁 第 7 條只列說明卡的四個元素，與 prototype 一致
