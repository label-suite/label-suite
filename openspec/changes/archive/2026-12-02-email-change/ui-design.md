# UI Design

本 change 的 UI 範圍有三塊：（一）個人設定頁的 Email 列、「變更電子郵件」輸入狀態、「驗證信已寄送」狀態與待驗證提示；（二）換 Email 驗證連結的落地頁；（三）個人設定頁三顆主按鈕靠右與「修改密碼」停用的已核可例外。畫面長相以 `design/prototype/pages/account/profile.html` 與 `verify-email.html` 為準；原型沒有畫的部分（現有密碼欄、待驗證提示、次數上限、落地頁、失效面板），以 Ready gate 與 system-analysis 之後維護者核可的兩份 artifact 與留言為準（下稱「核可 artifact」）：

- artifact A（Ready gate，2026-12-01）：<https://claude.ai/artifact/7yUhZAsntpXZKeU3Lbg4bw>——四處文案與三顆主按鈕靠右
- artifact B（system-analysis 之後，2026-12-01）：<https://claude.ai/artifact/3Y4kedjR3ah1xvXMNDCZfD>——現有密碼欄、待驗證提示、次數上限、取消待驗證、落地頁沒有回應
- 核可留言：Issue #868 的兩則檢查點留言（「Ready gate 對照紀錄」「system-analysis 完成，維護者裁定」）；G-58 面板由 #727 核可（`design/system/design-gaps.md` G-58；規格 01-04 Q24）

**說明**：兩份 artifact 由主 session 開啟核對，欄位順序、按鈕列與次數上限位置已依 artifact B 定案（見待決問題的「已決」列）；文案取自留言與規格 01-04 Q41–Q44 的逐字。

## prototype 對照

| 畫面                                   | 原型來源（重現方式）                                                                                                       | 原型視圖 ID（`design/system/handoff/manifest.json`）                             | 規格編號                                                                                                        |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| 個人設定頁、Email 列、三顆主按鈕       | `design/prototype/pages/account/profile.html`（開頁；`#emailChangeBtn`、`#saveProfileBtn`、`#savePwBtn`、`#saveNotifBtn`） | `account/profile#state-default`                                                  | 規格 01-04 §個人資料 第 1 條、§換 Email 第 1 條                                                                 |
| 沒有寄信服務的 Email 列                | `profile.html?sim_no_mail=1`                                                                                               | `account/profile#sim-no-mail`                                                    | 規格 01-04 §換 Email 第 10 條（Q21、Q22、Q43）                                                                  |
| 「變更電子郵件」輸入狀態               | `profile.html` 點「變更」（`setState('emailChange')`，`#emailChangeState`）；**無視圖 ID**                                 | 無；用 `account/profile#state-default` 進入                                      | 規格 01-04 §換 Email 第 1–4 條（Q32、Q41）                                                                      |
| 「驗證信已寄送」狀態                   | `profile.html` 輸入合法 Email 按「下一步」（`setState('emailSent')`，`#emailSentState`）；**無視圖 ID**                    | 無；用 `account/profile#state-default` 進入                                      | 規格 01-04 §換 Email 第 3、5 條與四則註（Q31、Q42）                                                             |
| 現有密碼欄、待驗證提示、次數上限訊息   | 原型沒有：核可 artifact B 與 Issue #868 留言                                                                               | 無（artifact B）                                                                 | 規格 01-04 Q37／Q38 的同一套現有密碼處理；§換 Email 的新增項（以 spec-writing 寫入的條文為準）                  |
| 換 Email 驗證連結落地頁（版型）        | `design/prototype/pages/account/verify-email.html` 的卡片版型；標題與副標原型沒有，以 Q44 為準                             | `account/verify-email#proto-valid`、`account/verify-email#proto-expired`（版型） | 規格 01-04 §換 Email 第 8、9 條（Q24、Q29、Q30、Q44）；規格 01-02 §註冊成功 第 7–9 條；規格 01-03 §連結無法使用 |
| 失效面板的按鈕（回個人設定／前往登入） | 原型沒有，G-58 經維護者核可                                                                                                | 無（G-58；Q24）                                                                  | 規格 01-04 §換 Email 第 9 條                                                                                    |

## 頁面與路由

| 路由                                                                                                                                 | 頁面                                                                                                                                                                              | 對應的規格                                                                         | 需要的角色                                                   |
| :----------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| `/account/profile`（既有，不新增路由）                                                                                               | `ProfilePage`（`pages/account-profile/`）。**換 Email 的輸入狀態與已寄送狀態是同一條路由內的畫面狀態**（純 UI 狀態，網址不變，同原型 `setState`），不另開路徑                     | 規格 01-04 §換 Email 第 1–5、10 條、§個人資料 第 1 條、§不同螢幕寬度的呈現 第 3 條 | 三種系統角色；需要登入（`RequireAuthRoute`）。只動自己的帳號 |
| `/account/verify-email-change`（新增；驗證信連結為 `{PUBLIC_BASE_URL}/account/verify-email-change#token=<權杖>`，api-contract 定案） | `VerifyEmailChangePage`（`pages/account-verify-email-change/`），內容 `VerifyEmailChangeView`（`features/auth/`）。**不包在任何守門裡**：已登入與未登入都要能開（連結本身是憑證） | 規格 01-04 §換 Email 第 6–9 條（Q29、Q30、Q44）；規格 01-05 `01-05-S15`            | 不需登入；失效面板的按鈕依「這個瀏覽器當時有沒有登入」       |

進入與離開（Logic Flow：本 change 所屬模組 `docs/specs/01-account/index.mdx` 尚未讀到換 Email 落地頁的節點，依規格 01-04 §導向其他頁面，並**列為待補**，見待決問題 7）：

- 個人設定 →「變更」→ 輸入狀態 →「下一步」→ 已寄送狀態；兩個新狀態上方都有「返回個人設定」回到同一頁的一般狀態（不離開路由、不重新載入）。已寄送狀態的次要按鈕也叫「返回個人設定」。
- 信箱連結 → 落地頁。成功：沒有成功面板，重查登入狀態後以取代歷史紀錄的方式前往登入頁（Q29「不另顯示說明」）；這個瀏覽器若登入著**另一個**帳號，登入頁守門會把它帶到落點，不需特別處理。失敗：失效面板，按鈕「回個人設定」（已登入）導向 `/account/profile`，「前往登入」（未登入）導向 `/account/login`；兩者都以一般導覽進入（不是 `replace`），因為使用者沒有「前一頁」可回到有意義的狀態。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

**已改**：下表的異動已寫入 `docs/diagrams/architecture/frontend-routes.mdx`（依該文件四條約束）；實作後由 `frontend-developer` 依程式校正。

| 節              | 異動                                                       | 摘要                                                                                                                                                                                                                                                                                                                                                                                                          |
| :-------------- | :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §路由           | 新增一列                                                   | `/account/verify-email-change` → `VerifyEmailChangePage`：不經守門；讀連結值後即從網址移除、送一次；卡片標題固定「變更電子郵件」，副標「連結無效」「連結尚未確認」；成功無成功面板、前往登入頁；失效面板按鈕依登入與否；沒有回應顯示橫幅加「重試」；規格 01-04 §換 Email 第 8、9 條                                                                                                                           |
| §路由           | 改 `/account/profile` 那一列                               | 加：Email 列有「變更」（沒有寄信服務時不可點並多一行說明）、有待驗證變更時列下方的提示與「重新寄送驗證信」、「變更」後同一頁的輸入狀態與已寄送狀態                                                                                                                                                                                                                                                            |
| §頁面與功能元件 | 新增 `VerifyEmailChangePage` 一列；改 `ProfilePage` 那一列 | 新列：`VerifyEmailChangeView`（`features/auth/`）、`useVerifyEmailChangeController`、沿用 `AuthLayout`／`AuthCard`／`VerifyPendingPanel`／`OneTimeLinkUnusablePanel`／`OneTimeLinkRetryPanel`。`ProfilePage` 列：`EmailRow` 不再唯讀獨立顯示，加 `PendingEmailChangeNotice`、`EmailChangeForm`、`EmailSentPanel`、`useEmailChange`；`PasswordSection` 成功後使 `getCurrentProfile` 失效（待驗證的變更被取消） |
| §前端骨架       | 無異動                                                     | 沒有動到單一 HTTP 邊界、生成的 hooks 或 MSW mock 的結構；新 operationId 由 api-contract 生成後自然進入                                                                                                                                                                                                                                                                                                        |
| 決策紀錄        | 新增一列                                                   | 換 Email 的兩個狀態畫在 `/account/profile` 內而不另開路由；落地頁放 `features/auth/`                                                                                                                                                                                                                                                                                                                          |

## 元件樹

規則：共用元件只放 `frontend/src/components/`；`features/` 之間不互相 import（F1），所以落地頁（需要登入判斷、一次性連結面板）放 `features/auth/`，個人設定上的元件放 `features/account-profile/`，兩邊沒有共用新元件。

### 個人設定頁（`/account/profile`）

```text
ProfilePage                         pages/account-profile/profile-page.tsx：沿用；多持有「目前畫面」純 UI 狀態（profile／emailChange／emailSent），不放網址
├─ ProfileHeader                    沿用 features/account-profile/profile-header.tsx（三個 Email 流程狀態下仍畫，同原型 .page-heading 在狀態外）
├─ ProfileSkeleton                  skeleton.md：沿用 features/account-profile/profile-skeleton.tsx（不變）
├─ ProfileSections（目前畫面 = profile）  沿用 features/account-profile/profile-sections.tsx
│  ├─ ProfileInfoSection            沿用 features/account-profile/profile-info-section.tsx：主按鈕外層加靠右（見「版面與控制項對照」）
│  │  ├─ EmailRow                   input.md、button.md：沿用 features/account-profile/email-row.tsx，改成「遮蔽值唯讀欄＋同列右側『變更』按鈕」；沒有寄信服務時『變更』用 aria-disabled（仍在 Tab 順序）並多一行 field-hint
│  │  └─ PendingEmailChangeNotice   設計系統無對應規格（原型沒有；依核可 artifact B），新建，放 features/account-profile/pending-email-change-notice.tsx：Email 列下的說明段落＋『重新寄送驗證信』次要按鈕（含冷卻倒數）
│  ├─ PasswordSection               沿用 features/account-profile/password-section.tsx：『修改密碼』與『設定密碼』（同一顆）外層靠右；現有密碼欄空白時『修改密碼』停用（已核可例外，維持現狀）
│  └─ NotificationSection           沿用 features/account-profile/notification-section.tsx：『儲存設定』外層靠右
├─ EmailChangeView（目前畫面 = emailChange）    設計系統無對應規格（原型 #emailChangeState），新建，放 features/account-profile/email-change-view.tsx
│  ├─ BackToProfileLink             設計系統無對應規格（原型 .back-link），新建，放 features/account-profile/back-to-profile-link.tsx；Lucide ArrowLeft；兩個新狀態共用
│  └─ ProfileSectionCard（沿用 profile-section-card.tsx，card.md：沿用 components/ui/card.tsx）
│     └─ EmailChangeForm            新建，放 features/account-profile/email-change-form.tsx
│        ├─ Label＋Input（type=email） input.md：沿用 components/ui/input.tsx（label.tsx）；欄下接 FieldMessage
│        ├─ Label＋PasswordInput      password-eye-toggle.md：沿用 frontend/src/components/password-input.tsx；只在 profile.hasPassword 為真時畫；說明段落接在欄下
│        ├─ FieldMessage              沿用 features/account-profile/field-message.tsx（role=alert）
│        └─ 按鈕列                    「返回個人設定」次要按鈕（button.md：沿用 components/ui/button.tsx，outline）＋SubmitButton「下一步」（沿用 features/account-profile/submit-button.tsx，variant cta）
└─ EmailSentView（目前畫面 = emailSent）        設計系統無對應規格（原型 #emailSentState，G-03 已登記為 State Panel 的獨立實作），新建，放 features/account-profile/email-sent-view.tsx
   ├─ BackToProfileLink             同上
   └─ EmailSentPanel                新建，放 features/account-profile/email-sent-panel.tsx：圓形成功圖示（Lucide Mail）、標題、「已寄送驗證信至」、新 Email、提示、次要按鈕『返回個人設定』、『重新寄送驗證信』按鈕（含冷卻倒數）。不重用 state-panel.md 的 `StatePanel`：它在 `features/auth/`，F1 禁止 feature 互相 import，且動作是連結不是按鈕
```

狀態與資料的 hooks（皆放 `features/account-profile/`）：`useEmailChange`（送出新 Email、重新寄送、錯誤對照、目前畫面切換）、`useResendCountdown`（把後端回的剩餘秒數轉成逐秒倒數）。

### 換 Email 驗證連結落地頁（`/account/verify-email-change`）

```text
VerifyEmailChangePage               pages/account-verify-email-change/（新建，只組合 VerifyEmailChangeView）
└─ VerifyEmailChangeView            features/auth/verify-email-change-view.tsx：新建
   ├─ AuthLayout                    auth-navbar.md、brand-mark.md、lang-toggle.md：沿用 features/auth/auth-layout.tsx
   └─ AuthCard                      auth-card.md：沿用 features/auth/auth-card.tsx（標題固定「變更電子郵件」，副標隨結果換）
      ├─ VerifyPendingPanel         skeleton.md：沿用 features/auth/verify-pending-panel.tsx（檢查連結中）
      ├─ OneTimeLinkUnusablePanel   state-panel.md：沿用 features/auth/one-time-link-unusable-panel.tsx（error 變體；按鈕文字與去處由呼叫端依登入與否傳入）
      └─ OneTimeLinkRetryPanel      alert-banner.md：沿用 features/auth/one-time-link-retry-panel.tsx（沒有回應：句子加『重試』）
```

控制器 `useVerifyEmailChangeController`（新建，放 `features/auth/use-verify-email-change-controller.ts`）：照 `use-verify-email-controller.ts` 的結構（連結值只在記憶體、讀到後即以取代從網址移除、StrictMode 只送一次、重試才再送），結果有 `pending`／`success`（導向，不畫面板）／`unusable`／`unavailable`。需要新增 `features/auth/paths.ts` 的路徑常數（提議名 `VERIFY_EMAIL_CHANGE_PATH`），以及從 `features/auth/index.ts` 匯出 `VerifyEmailChangeView` 與常數。

## 資料來源

operationId 與欄位以 `api-contract.md` 為準（已定案）。

| 區塊                                        | operationId                                                                                                                                                                                                                                                             | 快取鍵／失效時機                                                                                                                                                                                                                                            |
| :------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 個人資料（含 Email 列、現有密碼欄是否畫）   | `getCurrentProfile`（既有）。回應多 `pendingEmailChange`（`{ email, resendAvailableInSeconds }` 或 `null`；`email` 為完整的新 Email，過期或被取消時為 `null`）與 `emailChangeAvailable`（部署有沒有寄信服務；為 `false` 時「變更」不可點，`pendingEmailChange` 照常回） | `getGetCurrentProfileQueryKey()`；送出新 Email 成功、重新寄送成功、改密碼成功（含補設密碼）、遇到 `404` 或 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE` 時使其失效                                                                                                |
| 送出新 Email（輸入狀態的「下一步」）        | `createEmailChange`（`POST /api/v1/email-changes`）；body 帶新 Email 與（有本地密碼時）現有密碼；`201`，`data` 為 `{ email, resendAvailableInSeconds }`（剛送出為 60）                                                                                                  | 不進快取；成功後使 `getCurrentProfile` 失效，並以回應的 `resendAvailableInSeconds` 立即起算倒數、切到已寄送狀態；成功不使 `getCurrentSession` 失效（這一台維持登入至驗證完成）                                                                              |
| 重新寄送驗證信（已寄送狀態與 Email 列提示） | `createEmailChangeResend`（`POST /api/v1/email-change-resends`）；`201`，`data` 同上，`resendAvailableInSeconds` 為 60                                                                                                                                                  | 不進快取；成功後使 `getCurrentProfile` 失效，並以回應的秒數立即起算倒數，不等重讀。收到 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`（錯誤的 `data` 一律為 `null`、不帶秒數）時重讀 `getCurrentProfile`，改以 `pendingEmailChange.resendAvailableInSeconds` 起算倒數 |
| 落地頁：驗證連結                            | `createEmailChangeVerification`（`POST /api/v1/email-change-verifications`）；body 只有 `token`；成功 `204` 無 body；連結不能用是 `400 ACCOUNT_LINK_UNUSABLE`；不進快取                                                                                                 | 成功：`removeQueriesOtherThanSession` 加 `reloadSessionState`（`features/auth/session-query.ts`），再導向登入頁；失敗不使任何查詢失效                                                                                                                       |
| 落地頁：登入與否（決定失效面板的按鈕）      | `getCurrentSession`（既有，經 `useSessionState`）                                                                                                                                                                                                                       | 沿用守門的同一份快取；落地頁不因它而導向                                                                                                                                                                                                                    |

URL 狀態：個人設定頁**不新增 query string**。理由：輸入與已寄送兩個狀態是一次性操作的中間畫面，不是可分享的篩選或分頁，與原型 `setState` 一致；重新整理會回到一般狀態，由 Email 列的待驗證提示接手（所以才需要那個提示）。落地頁的連結值放網址 fragment（沿用 `one-time-link-token.ts`），讀到後即以取代移除。

## 狀態管理

- **伺服器狀態（TanStack Query）**：個人資料讀取（`getCurrentProfile`）；兩個寫入是 mutation。不引入全域 store。
- **純 UI 狀態（local state，放 `ProfilePage` 或 `useEmailChange`）**：目前畫面（profile／emailChange／emailSent）；新 Email 與現有密碼的輸入值；兩欄的錯誤；送出中旗標；逐秒倒數（由送出或重新寄送回應的 `resendAvailableInSeconds`、或冷卻 `429` 後重讀的 `pendingEmailChange.resendAvailableInSeconds` 起算，後端才是準則，前端倒數只是顯示）。離開輸入狀態（返回個人設定）就丟掉輸入值，現有密碼欄不留存值。
- **mutation 成功後**：送出新 Email → 使 `getCurrentProfile` 失效（Email 列的提示才會出現），以回應的秒數立即起算倒數並切到已寄送狀態；冷卻 `429` → 重讀 `getCurrentProfile` 後以其 `resendAvailableInSeconds` 重設倒數；重新寄送 → 使 `getCurrentProfile` 失效、以回應的秒數立即起算倒數（不等重讀），並顯示成功提示（沿用原型文案：標題「驗證信已重新寄送」／`Email Resent`，說明「請前往信箱完成驗證」／`Check your inbox to complete verification`，經頁面的 `notify` 顯示）；改密碼與補設密碼成功 → 使 `getCurrentProfile` 失效（待驗證的變更被取消，提示要消失）；連結 Google 成功 → 全部登入狀態失效，既有流程已清快取，不另處理。
- **401**：沿用 `useProfileData` 的處理（重查登入狀態，由守門帶回登入頁）；兩個寫入遇到延續失敗的 `401` 同樣使 `getCurrentSession` 失效。
- **送出中與防重複送出**：「下一步」與「重新寄送驗證信」在請求中都是原生 `disabled`（滑鼠與鍵盤都停），「下一步」轉圈加「載入中」（`SubmitButton`）；欄位同時 `disabled`，同改密碼區塊的做法；以 ref 同步旗標防止同一個事件迴圈內的第二次呼叫。

## 畫面狀態

### 個人設定頁的 Email 列

| 狀態       | 呈現                                                                                                                                                                                                                                                                                                 |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading    | 整頁骨架（既有 `ProfileSkeleton`，容器忙碌中、不含任何帳號資料）；Email 列隨它出現，不另有骨架                                                                                                                                                                                                       |
| error      | 個人資料讀不到：頁首下方既有的「平台暫時沒有回應，請稍後再試。」橫幅加「重試」，整個 Email 列與流程入口都不畫                                                                                                                                                                                        |
| empty      | 沒有待驗證的變更時就是一般的 Email 列（遮蔽值＋「變更」），沒有提示；這是常態，不是空狀態                                                                                                                                                                                                            |
| 無權限     | 三種系統角色都可用，沒有角色差異。未登入由守門帶到登入頁。沒有寄信服務時不是權限問題：「變更」`aria-disabled`、文字用次要文字色、游標不可點，列下方一行說明（Q21，逐字見 i18n）；待驗證提示仍照常顯示，但**不提供『重新寄送驗證信』**（Q31：沒有寄信服務時不能重新寄送，已寄出的連結照常可用；已決） |
| 欄位被遮蔽 | 目前的 Email 只顯示後端遮蔽過的字串（`ms.***@gmail.com`），名稱「電子郵件（已遮蔽）」，不是空白也不是「無資料」；待驗證提示與已寄送狀態裡的新 Email **完整顯示**（使用者自己的位址，規格 01-04 §換 Email 第 3 條；已決），api-contract 的回應要給完整字串；目前的 Email 仍是遮蔽                     |

### 「變更電子郵件」輸入狀態

| 狀態       | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading    | 無資料載入；只有送出中：「下一步」轉圈加「載入中」、兩個欄位停用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| error      | 欄位錯誤顯示在對應欄下（`role=alert`，錯誤色，輸入即清）：新 Email 已被使用（含與目前相同）→ 新 Email 欄下「這個電子郵件已被使用，請換一個」；格式不合（正常不會發生，因為按鈕停用；留給繞過時的 `422`）→ 「請輸入有效的電子郵件格式」；現有密碼錯 → 現有密碼欄下「現有密碼錯誤」；輸錯達上限被擋 → 現有密碼欄下「嘗試次數過多，請 30 分鐘後再試」；**換 Email 次數過多** → 「變更電子郵件的次數過多，請 1 小時後再試」顯示在「新電子郵件」欄下方（與已被使用同位置，欄位值保留；artifact B）；寄不出（Q23）／沒有回應（Q9）→ 區塊級「平台暫時沒有回應，請稍後再試。」，已填的新 Email 保留、不進已寄送狀態；寫入衝突（Q40）沿用既有衝突句。送出被拒成「目前不開放自行變更 Email」（Q22、Q43）→ 回到一般狀態，Email 列變成沒有寄信服務的呈現（說明那一行、「變更」不可點），不新增文案 |
| empty      | 欄位預設空白，「下一步」停用（新 Email 格式合法、且（有本地密碼時）現有密碼已填之後才可點；artifact B）；不是空狀態                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 無權限     | 同上列：沒有角色差異；`401` 由守門處理                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 欄位被遮蔽 | 不適用：輸入的是使用者自己剛打的 Email 與密碼；密碼欄預設遮罩，眼睛鈕切換，切換鈕名稱帶欄名                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

### 「驗證信已寄送」狀態與 Email 列的待驗證提示

| 狀態       | 呈現                                                                                                                                                                                                                                                                                   |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading    | 重新寄送送出中：按鈕原生停用、轉圈加「載入中」                                                                                                                                                                                                                                         |
| error      | 重新寄送失敗：次數過多 →「變更電子郵件的次數過多，請 1 小時後再試」；沒有回應或寄不出 → 「平台暫時沒有回應，請稍後再試。」；兩者顯示在「重新寄送驗證信」按鈕下方的一行錯誤色訊息（artifact B）（`role=alert`），按鈕恢復可點（冷卻沒有重置）；沒有寄信服務 → 切成 Email 列的說明那一行 |
| empty      | 待驗證的變更過期或被取消（改密碼、重設密碼、連結 Google、管理員改動）後，`getCurrentProfile` 不再帶它，提示整個不畫，Email 列回到一般狀態（不顯示「已過期」之類新文案）                                                                                                                |
| 無權限     | 同上：沒有角色差異；只能對自己的待驗證變更重新寄送                                                                                                                                                                                                                                     |
| 欄位被遮蔽 | 新 Email 完整顯示；冷卻中「重新寄送驗證信（{秒數} 秒）」是停用的按鈕，不是消失，也不是空白                                                                                                                                                                                             |

### 落地頁 `/account/verify-email-change`

| 狀態       | 呈現                                                                                                                                                                                                                                                                                                                                                                              |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading    | 檢查連結中：`VerifyPendingPanel` 骨架，無副標；標題已是「變更電子郵件」                                                                                                                                                                                                                                                                                                           |
| error      | 連結不能用（過期、已失效、被蓋掉、新 Email 被占用、帳號停用或匿名化、網址沒有連結值）：副標「連結無效」，error 變體的失效面板「連結無法使用，請重新申請」加按鈕，不分原因（Q30）。**沒有回應**：副標「連結尚未確認」，橫幅「平台暫時沒有回應，請稍後再試。」加「重試」，重試以同一條連結再送一次，重新整理不再檢查（視為沒有連結值）；換 Email 中途失敗等同沒有回應，連結仍可再用 |
| empty      | 無；沒有連結值直接走「連結不能用」                                                                                                                                                                                                                                                                                                                                                |
| 無權限     | 不需登入，已登入與未登入都處理。失效面板按鈕依登入與否：已登入「回個人設定」（`Back to profile`）→ `/account/profile`；未登入「前往登入」（`Go to sign in`）→ `/account/login`。成功時不畫面板，直接前往登入頁（Q29）                                                                                                                                                             |
| 欄位被遮蔽 | 不適用；面板不寫任何 Email、帳號狀態或失敗原因（Q19、Q30、Q36）                                                                                                                                                                                                                                                                                                                   |

**測試集答案不外露（Hard Rule 6）**：本頁所有畫面（含骨架與錯誤訊息）不涉及任務、測試集或標準答案。

## i18n 文案

個人設定頁的字面放 `profile` namespace，落地頁放 `auth`；zh-TW 與 en 兩份同時加，並維持既有的對照測試。文案**逐字**取自 Issue #868 留言、規格 01-04 Q41–Q44 與原型 `profile.html`。

| key（提議）                                                                                                    | zh-TW                                                                                                                                                                                                    | en                                                                                                                                                                                   |
| :------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile:info.emailChange`（Email 列「變更」的可見字，沿用既有 key 即可；aria-label 取下一列）                 | 變更                                                                                                                                                                                                     | Change                                                                                                                                                                               |
| `profile:emailChange.openLabel`（「變更」按鈕的 aria-label）                                                   | 變更電子郵件                                                                                                                                                                                             | Change email                                                                                                                                                                         |
| `profile:emailChange.noMailHint`（Q21／Q43）                                                                   | 這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。                                                                                        | This Label Suite has no mail service set up, so it can't send verification emails and you can't change your Email yourself for now. To change it, please ask a system administrator. |
| `profile:emailChange.title`                                                                                    | 變更電子郵件                                                                                                                                                                                             | Change Email                                                                                                                                                                         |
| `profile:emailChange.desc`                                                                                     | 輸入新的電子郵件地址，系統將寄送驗證信至新信箱                                                                                                                                                           | Enter your new email address. We'll send a verification link to confirm.                                                                                                             |
| `profile:emailChange.back`                                                                                     | 返回個人設定                                                                                                                                                                                             | Back to Profile                                                                                                                                                                      |
| `profile:emailChange.newEmail`                                                                                 | 新電子郵件                                                                                                                                                                                               | New Email                                                                                                                                                                            |
| `profile:emailChange.newEmailPlaceholder`                                                                      | example@email.com                                                                                                                                                                                        | example@email.com                                                                                                                                                                    |
| `profile:emailChange.next`                                                                                     | 下一步                                                                                                                                                                                                   | Next                                                                                                                                                                                 |
| `profile:emailChange.currentPasswordHint`（欄名沿用既有 `password.current` =「現有密碼」／`Current password`） | 為了確認是你本人，變更前請輸入現有密碼                                                                                                                                                                   | To confirm it's you, enter your current password before changing it                                                                                                                  |
| `profile:emailChange.error.invalid`                                                                            | 請輸入有效的電子郵件格式                                                                                                                                                                                 | Please enter a valid email address                                                                                                                                                   |
| `profile:emailChange.error.inUse`（Q41）                                                                       | 這個電子郵件已被使用，請換一個                                                                                                                                                                           | This email is already in use. Try a different one.                                                                                                                                   |
| `profile:emailChange.error.tooMany`                                                                            | 變更電子郵件的次數過多，請 1 小時後再試                                                                                                                                                                  | Too many email change requests. Try again in an hour.                                                                                                                                |
| 現有密碼錯誤、嘗試次數過多                                                                                     | 沿用既有 `profile:password.wrongCurrent`「現有密碼錯誤」與 `profile:reauth.limited`「嘗試次數過多，請 30 分鐘後再試」，不新增 key                                                                        | 同既有英文                                                                                                                                                                           |
| 平台沒有回應                                                                                                   | 沿用既有 `profile:error.unavailable`                                                                                                                                                                     | 同既有英文                                                                                                                                                                           |
| `profile:emailChange.sent.title`                                                                               | 驗證信已寄送                                                                                                                                                                                             | Verification Email Sent                                                                                                                                                              |
| `profile:emailChange.sent.descPre`（接在新 Email 前；全句「已寄送驗證信至 {新 Email}，請前往信箱完成驗證」）   | 已寄送驗證信至                                                                                                                                                                                           | A verification link has been sent to                                                                                                                                                 |
| `profile:emailChange.sent.hint`（規格 01-04 §換 Email 第 3 條，與原型不同，見已核可例外）                      | 請前往信箱完成驗證                                                                                                                                                                                       | Click the link in your inbox to complete the email change.（沿用原型既有英文 `emailSentHint`）                                                                                       |
| `profile:emailChange.pending`（Email 列下的待驗證提示；`{{email}}` 為新 Email）                                | 已寄送驗證信至 {{email}}，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。                                                                                                                           | A verification email was sent to {{email}}. Verify it to finish; until then you still sign in with your current email.                                                               |
| `profile:emailChange.resend`                                                                                   | 重新寄送驗證信                                                                                                                                                                                           | Resend verification email                                                                                                                                                            |
| `profile:emailChange.resendCooldown`（Q42；`{{seconds}}`）                                                     | 重新寄送驗證信（{{seconds}} 秒）                                                                                                                                                                         | Resend verification email ({{seconds}}s)                                                                                                                                             |
| `profile:emailChange.resent`／`resentDesc`（成功提示，取自原型）                                               | 驗證信已重新寄送／請前往信箱完成驗證                                                                                                                                                                     | Email Resent／Check your inbox to complete verification                                                                                                                              |
| `auth:verifyEmailChange.pageName`、`region`、`title`（Q44）                                                    | 變更電子郵件                                                                                                                                                                                             | Change Email                                                                                                                                                                         |
| `auth:verifyEmailChange.backToProfile`（Q24）                                                                  | 回個人設定                                                                                                                                                                                               | Back to profile                                                                                                                                                                      |
| `auth:verifyEmailChange.goToSignIn`（Q24）                                                                     | 前往登入                                                                                                                                                                                                 | Go to sign in                                                                                                                                                                        |
| 副標與失效、沒有回應的句子                                                                                     | 沿用既有 `auth:verifyEmail.subtitleError`「連結無效」、`verifyEmail.subtitlePending`「連結尚未確認」、`oneTimeLink.unusable`「連結無法使用，請重新申請」、`verifyEmail.unavailable`、`verifyEmail.retry` | 同既有英文（`Invalid link`、`Link not yet confirmed`）                                                                                                                               |

## 版面與控制項對照

斷點依 `design/system/brand.md`：桌面 min-width 768px、手機 max-width 767px。驗收視窗寬度：桌面 1470、手機 390。

### 區塊一：個人設定頁三顆主按鈕（「儲存」「修改密碼」或「設定密碼」「儲存設定」）

原型視圖：`account/profile#state-default`（`profile.html` 的 `#saveProfileBtn, #savePwBtn, #saveNotifBtn { margin-left: auto; }`，與手機的 `.btn-row { flex-direction: column }`）。

- 桌面 1470：三顆按鈕各自在自己的卡片內，靠卡片內容區的**右側**，右緣與卡片內欄位的右緣對齊；按鈕寬度為內容寬、不撐滿。（原型 `profile.html:379`）
- 桌面 1470：「修改密碼」與沒有本地密碼時的「設定密碼」是同一顆（原型同一個 `#savePwBtn`），都靠右。
- 手機 390：三顆按鈕各自佔滿所在卡片內容區的整列寬度、位於欄位下方，不靠右、不被遮住、不需要左右滑動。
- 範圍外：連結 Google 的「確認並前往 Google」與「取消」、換 Email 的「下一步」不在這三顆之內，維持原樣（見下兩區塊）。

### 區塊二：「修改密碼」停用（已核可例外）

原型視圖：`account/profile#state-default`（原型的 `#savePwBtn` 不因現有密碼空白而停用）。

- 桌面 1470 與手機 390：有本地密碼的帳號，現有密碼欄為空白時，「修改密碼」是停用狀態（原生 `disabled`，不可點、不可聚焦）；現有密碼欄有字之後恢復可點。
- 沒有本地密碼的帳號：沒有現有密碼欄，「設定密碼」不受這條限制，只受新密碼欄檢查。
- **已核可例外**：見下方「已核可例外」第 1 條。

### 區塊三：Email 列與待驗證提示

原型視圖：`account/profile#state-default`、`account/profile#sim-no-mail`；待驗證提示無原型（核可 artifact B）。

- 桌面 1470：灰底邊框列內，遮蔽的 Email 在左、「變更」文字按鈕靠右，同一列垂直置中；「變更」是文字按鈕（主色強調字，無實心底）。（`profile.html:220`–`:252`）
- 手機 390：同一列、不換行成兩列；「變更」不被遮住、可點（觸控目標不小於既有按鈕的高度規格）。
- 有寄信服務且有待驗證變更：Email 列**下方**依序是待驗證說明句（逐字見 i18n `pending`）與「重新寄送驗證信」按鈕；桌面 1470 說明句在上、按鈕在其下方靠左；手機 390 說明句可換行、按鈕在說明句下方，不被截斷。
- 冷卻中：「重新寄送驗證信（{秒數} 秒）」按鈕為停用狀態，秒數逐秒減少，到 0 恢復成「重新寄送驗證信」並可點。
- `?sim_no_mail=1` 對應的狀態（`account/profile#sim-no-mail`）：Email 列照常顯示，「變更」文字改為次要文字色並 `aria-disabled="true"`（仍可 Tab 聚焦、點了不開表單、游標為不可點），列下方多一行 field-hint 說明（Q21 那一句）；兩個斷點相同。

### 區塊四：「變更電子郵件」輸入狀態

原型視圖：`profile.html` 點「變更」進入（`#emailChangeState`，無視圖 ID）；現有密碼欄依核可 artifact B。

- 桌面 1470：整頁一般區塊被取代；左上是「返回個人設定」（返回箭頭加文字的低調按鈕）、其下一張卡片，卡片內依序是標題「變更電子郵件」、說明、「新電子郵件」欄、（有本地密碼時）「現有密碼」欄與其說明（欄下）、按鈕列。欄位順序固定為新電子郵件在前、現有密碼在後（artifact B）。
- 桌面 1470：按鈕列在卡片內**靠左**（原型 `.btn-row` 沒有靠右規則；不屬三顆主按鈕），「返回個人設定」（次要）在左、「下一步」（主要）在右；「下一步」預設停用，新 Email 格式合法且（有本地密碼時）現有密碼已填後才可點。
- 手機 390：欄位與兩顆按鈕單欄堆疊（原型手機 `.btn-row` 為 column）；按鈕佔滿卡片內容寬；說明與錯誤句換行、不截斷。
- 新 Email 已被使用或次數過多：錯誤句出現在「新電子郵件」欄**正下方**，欄位值保留、焦點留在該欄；現有密碼錯誤的句子出現在「現有密碼」欄正下方。
- 沒有本地密碼的帳號：沒有現有密碼欄與其說明，其餘不變。

### 區塊五：「驗證信已寄送」狀態

原型視圖：`profile.html` 輸入合法 Email 按「下一步」進入（`#emailSentState`，無視圖 ID）。

- 桌面 1470：左上「返回個人設定」；其下一張置中文字的卡片：圓形成功圖示（信封）、標題「驗證信已寄送」、「已寄送驗證信至」與其下一行加粗的新 Email、提示句，卡片底部兩個動作垂直置中堆疊：「返回個人設定」（次要按鈕，寬度為內容寬）在上、「重新寄送驗證信」（文字按鈕）在下。
- 手機 390：卡片內距縮小（原型 `.sent-card` 手機版 32px／16px），內容仍置中、不需左右滑動；兩個動作仍堆疊且可點。
- 冷卻中：「重新寄送驗證信（{秒數} 秒）」停用，倒數與區塊三相同；點「返回個人設定」回到 Email 列，列下出現待驗證提示（冷卻沿用同一個剩餘秒數，不重置）。
- 狀態變化以 `role="status"`／polite 朗讀一次，不逐秒朗讀倒數。

### 區塊六：換 Email 驗證連結落地頁

原型視圖：版型 `account/verify-email#proto-valid`、`account/verify-email#proto-expired`；標題與按鈕依 Q44、Q24（G-58）。

- 桌面 1470：品牌頁首在上；卡片水平置中、內容寬度與 `verify-email` 的單卡一致（帳號頁單卡 480px，`brand.md`）；卡片標題「變更電子郵件」，副標在標題下。
- 桌面 1470 與手機 390：失效面板（error 變體）取代檢查中的骨架，面板內一個按鈕：已登入「回個人設定」、未登入「前往登入」；按鈕置於面板內、不在卡片外；面板文字「連結無法使用，請重新申請」。
- 手機 390：卡片左右留白、佔滿可用寬度（不超過 480px 上限），按鈕不被遮住。
- 沒有回應：副標「連結尚未確認」，面板換成錯誤橫幅「平台暫時沒有回應，請稍後再試。」加「重試」按鈕（按下後按鈕停用並轉圈，焦點先移到橫幅）。
- 成功：不出現任何成功面板，頁面直接進登入頁。

### 已核可例外

與原型不同、但已核可（沒有依據的差異列在待決問題，不在這裡）：

1. **「修改密碼」在現有密碼欄空白時停用**——原型該鈕永遠可點。依據：維護者 2026-12-01 認可（Issue #868 本單範圍；system-analysis §範圍；已出貨於 #867 的 `PasswordSection` 與 `GoogleLinkConfirmation`，一致的停用行為）。
2. **現有密碼欄、待驗證提示與重新寄送、次數上限訊息、取消後舊連結走失效面板**——原型沒有。依據：核可 artifact B 與 Issue #868「system-analysis 完成，維護者裁定」留言。
3. **新 Email 已被使用的句子與位置、重新寄送冷卻按鈕字面、沒有寄信服務時沿用 Q21 那一行、落地頁標題**——原型沒有或字面不同。依據：核可 artifact A 與 Issue #868 Ready gate 留言；規格 01-04 Q41、Q42、Q43、Q44。
4. **失效面板的兩種按鈕**——原型沒有。依據：G-58 與規格 01-04 Q24（維護者 2026-12-01）。
5. **已寄送狀態的句子**：原型為「請前往信箱點擊驗證連結，完成電子郵件切換」，改用規格 01-04 §換 Email 第 3 條「已寄送驗證信至 {新 Email}，請前往信箱完成驗證」；標題「驗證信已寄送」與版面照原型。依據：規格 01-04 §換 Email 第 3 條（規格優先於原型，主 session 2026-12-01 裁示）。
6. **輸入狀態多一顆「返回個人設定」次要按鈕**：原型該狀態的按鈕列只有「下一步」。依據：核可 artifact B。
7. **落地頁沒有回應時顯示「重試」、重新整理不重送**——原型沒有。依據：核可 artifact B 與留言「比照 01-02 §註冊成功」。

## design token 對應

只用語意 token，不寫色碼、不自訂間距。

| 用途                                   | 語意 token（`design/prototype/assets/tokens.css`）                                                                                                                                               |
| :------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 「變更」文字按鈕（可點）               | `--color-primary-strong`；hover 底 `--color-primary-soft-bg`；圓角 `--radius-sm`                                                                                                                 |
| 「變更」不可點、說明與 field-hint 文字 | `--color-text-soft`                                                                                                                                                                              |
| Email 列底、邊框與圓角                 | `--color-slate-50`（程式端既有 `bg-surface-subtle`）、`--color-border`、`--radius-md`                                                                                                            |
| 欄位錯誤句與錯誤橫幅                   | `--color-error`、`--color-error-bg`、`--color-error-border`                                                                                                                                      |
| 已寄送卡的成功圖示圈                   | `--color-success`、`--color-success-bg`、`--color-success-border`；卡片 `--color-white`、`--color-border`、`--radius-lg`；標題 `--color-ink`、說明 `--color-text-soft`、提示 `--color-ink-muted` |
| 主按鈕（下一步、重新寄送後的載入）     | `--color-cta`、`--color-on-cta`；focus 外框 `--color-cta`                                                                                                                                        |
| 次要按鈕「返回個人設定」、焦點         | `--color-primary`                                                                                                                                                                                |
| 區塊間距與卡片內距                     | `--space-xs`／`--space-sm`／`--space-md`／`--space-lg`／`--space-xl`（沿用 `ProfileSectionCard` 現有用法）                                                                                       |
| 字級                                   | `--text-h3`（區塊標題）、`--text-caption`（說明）、`--text-label`（欄標籤與錯誤句）                                                                                                              |
| 動態                                   | `--dur-fast`、`--ease-standard`；動畫在 `prefers-reduced-motion` 下關閉                                                                                                                          |
| 圖示（Lucide，不用 emoji）             | `ArrowLeft`（返回）、`Mail`（已寄送）、`LoaderCircle`（載入中）、`RefreshCw`（落地頁重試）、`CircleAlert`（錯誤）、`Check`（失效面板以外的成功）                                                 |

沒有需要新增的語意 token。

## 響應式與無障礙

- **響應式**：桌面 min-width 768px、手機 max-width 767px。主按鈕靠右只在桌面生效（`md:` 以上），手機整列寬；Email 列、輸入狀態與已寄送狀態在手機單欄；落地頁單卡 480px 上限。
- **鍵盤與焦點**：
  - 「變更」是原生 `<button>`；不可點用 `aria-disabled="true"` 而非 `disabled`，維持 Tab 順序（原型 `profile.html:256`），說明一行以 `aria-describedby` 與按鈕關聯。
  - 切到輸入狀態時，焦點移到「新電子郵件」欄；切到已寄送狀態時，焦點移到卡片標題（`tabindex=-1`）；按「返回個人設定」回一般狀態時，焦點回到 Email 列的「變更」鈕。
  - 送出失敗時，焦點移到第一個有錯的欄；「輸入即清該欄的錯」。
  - 落地頁：新結果由面板的角色朗讀、不搶焦點；按「重試」時焦點先移到橫幅（`OneTimeLinkRetryPanel` 既有行為）。
- **label 與朗讀**：每個欄位都有可見 `<label>`；Email 列沿用「電子郵件（已遮蔽）」；「變更」的 aria-label 是「變更電子郵件」；密碼欄切換鈕名稱帶欄名；欄位錯誤用 `role="alert"` 並以 `aria-describedby` 關聯；已寄送卡 `role="status"`；失效面板 `role="alert"`。
- **倒數**：按鈕文字每秒更新，但**不放進 live region**，避免逐秒朗讀；停用中的按鈕不可聚焦，倒數結束恢復可點時不另朗讀。
- **對比**：僅用語意 token，由 tokens.css 保證淺色與深色主題的對比；錯誤、成功不只靠顏色，皆有圖示或文字。
- **動態**：轉圈在 `prefers-reduced-motion` 下停止旋轉。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                  | 影響                                                                                          |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------- |
| 1   | **已決**（主 session 讀 artifact B）：輸入狀態欄位順序為「新電子郵件」、「現有密碼」（說明在欄下）、按鈕列「返回個人設定」（次要）與「下一步」（主要），按鈕列對齊照原型                                                              | 區塊四                                                                                        |
| 2   | **已決**（artifact B）：「下一步」在新 Email 合法且（有本地密碼時）現有密碼已填才可點                                                                                                                                                 | 區塊四                                                                                        |
| 3   | **已決**：沒有寄信服務且有待驗證變更時，提示照常顯示、不提供「重新寄送驗證信」（Q31）                                                                                                                                                 | Email 列                                                                                      |
| 4   | **已決**：待驗證提示與已寄送狀態的新 Email 完整顯示，目前的 Email 維持遮蔽；api-contract 的回應要給完整字串                                                                                                                           | `getCurrentProfile` 回應                                                                      |
| 5   | **已決**：已寄送狀態句子照規格 01-04 §換 Email 第 3 條，標題與版面照原型，記為已核可例外。英文沿用原型既有的 `emailSentHint`「Click the link in your inbox to complete the email change.」，不新增文案（主 session 2026-12-01）       | `emailChange.sent.*`                                                                          |
| 6   | **已決**：落地頁路徑與驗證信連結格式為 `/account/verify-email-change#token=…`（api-contract 定案）                                                                                                                                    | `frontend-routes.mdx` 新列；路徑常數；後端寄信範本                                            |
| 7   | `docs/specs/01-account/index.mdx` 的 §Logic Flow 尚無換 Email 落地頁的節點（入口、失效後去個人設定或登入頁、成功後去登入頁）；本設計依規格 01-04 §導向其他頁面，並請 spec-writing／維護者補節點                                       | 路由的「進入方式」欄；`frontend-routes.mdx` 的 Logic Flow 節點欄暫以規格 01-04 §換 Email 為準 |
| 8   | 同一條路由內「輸入」與「已寄送」兩個狀態沒有網址：重新整理會回到一般狀態，由 Email 列的待驗證提示接手。若希望能以網址直接進輸入狀態（可分享、可用瀏覽器返回），需要新增 query string（例如 `?view=email-change`）並過一次畫面落差檢查 | 兩個狀態的進入與返回；瀏覽器「上一頁」的行為                                                  |
| 9   | **已決**（artifact B）：送出時次數上限訊息顯示在「新電子郵件」欄下，重新寄送時顯示在按鈕下方                                                                                                                                          | 區塊四、五                                                                                    |
