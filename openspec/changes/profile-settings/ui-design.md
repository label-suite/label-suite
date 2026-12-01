# UI Design

本 change 對應 Issue #727（規格 01-04 個人設定，頭像已拆給 #866），以及移交進來的 `02-01-S83` 語言持久化。畫面長相以 `design/prototype/pages/account/profile.html` 為準；元件與狀態以 `design/system/` 為準；G-58、G-59 兩個原型沒有畫的狀態，依 Issue #727 留言與維護者 2026-12-01 核可的 artifact（https://claude.ai/artifact/5QuBVX45YvXrxos7NMikBY）實作。**頭像不在本次範圍**：頭像位置維持現有的首字縮寫顯示（見 §頭像位置）。

## Prototype 對照

| 頁面                                                          | 原型來源                                                                                                          | 對應的規格編號                                        | 備註                                              |
| :------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- | :------------------------------------------------ |
| 個人設定 `#state-default`（五個區塊）                         | `design/prototype/pages/account/profile.html`（`#liveState`）                                                     | `01-04-S01`～`S10`、`S37`～`S61`、`S63`～`S65`、`S60` | 頭像 7 列（`S11`～`S16`、`S62`）屬 #866           |
| 變更 Email 輸入 `#emailChangeState`、已寄出 `#emailSentState` | 同上                                                                                                              | `01-04-S17`～`S36`（送出與重寄部分）                  | 原型是同一個檔案裡切換的視圖，不是獨立網址        |
| 沒有寄信服務 `#sim-no-mail`                                   | 同上（`?sim_no_mail=1`）                                                                                          | §換 Email 第 10 條與 Q21、Q22 的驗收列                | 本頁的實際判斷來自 `getAuthOptions`，不吃網址參數 |
| 通知設定表                                                    | 同上（`.notif-pref-table`）                                                                                       | `01-04-S49`～`S53`                                    | 六列名稱與觸發說明以原型為準                      |
| 連結 Google 區塊 `#google-link-section`                       | 同上（`#googleUnlinkedState`、`#googleLinkedState`）                                                              | `01-04-S63`～`S67`                                    | 失敗橫幅是 G-59（原型沒有，依核可的 artifact）    |
| 載入骨架 `#skeletonState`                                     | 同上                                                                                                              | `01-04-S01`（骨架）、`S59`                            | 原型只畫兩張卡，見 §原型與規格的落差              |
| 換 Email 驗證連結落地頁                                       | `design/prototype/pages/account/verify-email.html` 的 `#tokenErrorPanel` 為底，按鈕改依登入狀態（G-58，原型沒有） | §換 Email 第 6–9 條的驗收列、`01-03` §連結無法使用    | 成功時不顯示畫面，直接回登入頁                    |
| 語言持久化（換頁再回來）                                      | 無獨立畫面，沿用側欄語言鈕                                                                                        | `01-04-S54`、`S55`、`02-01-S83`                       | 見 §語言持久化                                    |

元件與狀態對過：`design/system/pages/account-profile.md`、`components/` 的 app-shell、button、input、toggle-switch、avatar、password-eye-toggle、skeleton、toast、alert-banner、state-panel、card，以及 `design-gaps.md` 的 G-03、G-05、G-06、G-07、G-17、G-33、G-58、G-59。這些已登記的差異不當作新發現。

## 頁面與路由

| 路由                                                 | 頁面                                                                                                                                                                                                                                          | 對應的規格                                     | 需要的角色                                                                                                                                       |
| :--------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/account/profile`                                   | `ProfilePage`（`pages/account-profile/`）；包在 `RequireAuthRoute` 與 `AppShellLayout` 裡；`handle` 宣告 `navKey: "profile"` 與頁籤種類 `profile`（頁面名稱鍵 `workspaceTabs.pageName.profile`，同一性 `viewState`，`reportsUnsaved: false`） | 01-04 全頁                                     | 任何已登入的系統角色（平台成員、系統管理員、Seeder 管理員），權限一樣；任務成員身分不影響。未登入由 `RequireAuthRoute` 導向登入頁（`01-04-S02`） |
| `/account/verify-email-change`（建議路徑，見待決 1） | `VerifyEmailChangePage`（`pages/account-verify-email-change/`）；**不包在任何守門裡**，也**不在外殼裡**；畫的是帳號頁的置中卡（沿用 `AuthLayout`、`AuthCard`）                                                                                | 01-04 §換 Email 第 6–9 條；01-03 §連結無法使用 | 不需要登入；頁面判斷當下有沒有登入以決定失效面板的按鈕                                                                                           |
| Google 連結的回程                                    | 未定：見待決 2。不論路徑，回到個人設定失敗時一律落在 `/account/profile`                                                                                                                                                                       | 01-04 §連結 Google 帳號 第 3、7 條             | 已登入                                                                                                                                           |

**進入方式**（以模組 `index.mdx` §Logic Flow 與規格 §導向其他頁面為準；`01-account/index.mdx` 尚未有 §Logic Flow 這一節時，依規格並記為待補）：

- 進入：側欄使用者區的個人資料連結（`UserSummary` 的 `profileHref`，指向 `PROFILE_HREF`）；也是側欄通知清單指向的偏好入口（規格 07-01 §通知）。換 Email 驗證信的連結落在驗證落地頁。
- 離開：側欄任一導覽項；`變更 Email` 的兩個子視圖用頁內的「返回個人設定」回到 `#state-default`，不換網址。
- 改密碼成功：留在本頁（其他裝置失效、本機維持登入）。新 Email 驗證成功、連結 Google 成功：本機登入狀態也失效，落在 `/account/login`，**不顯示任何橫幅**（維護者 2026-12-01 裁定）。
- 返回：失效面板已登入按鈕「回個人設定」→ `/account/profile`；未登入「前往登入」→ `/account/login`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（**本份 ui-design 不編輯它**，由後續實作階段或維護者先改；規劃時需要的異動如下）

| 節              | 異動                                                                                                                     | 摘要                                                                                                   |
| :-------------- | :----------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| §路由           | 新增列 `/account/profile`                                                                                                | `ProfilePage`，登入後外殼內；對應規格 01-04；Logic Flow 節點待 `01-account/index.mdx` 補上 §Logic Flow |
| §路由           | 新增列 `/account/verify-email-change`                                                                                    | `VerifyEmailChangePage`，不經任何守門、不在外殼；連結值讀法同 `/account/verify-email`                  |
| §路由           | 修改列 `/account/google/callback`                                                                                        | 若採待決 2 的建議，已登入者的連結回程不能被 `PublicOnlyRoute` 導走；此列的守門說明要改                 |
| §路由           | 修改列 `/dev/tabs/pages/profile`                                                                                         | 正式頁面上線後，這條夾具與真頁並存或移除，由實作決定並在此列註明                                       |
| §頁面與功能元件 | 新增 `pages/account-profile/`、`pages/account-verify-email-change/`、`features/account-profile/`（含各區塊元件與 hooks） | 功能元件放 `features/account-profile/`，頁面只組裝                                                     |
| §目錄           | `lib/route-paths` 已有 `PROFILE_HREF`，沿用；驗證落地頁路徑常數加進 `features/auth/paths.ts`                             | 與 `VERIFY_EMAIL_PATH` 同一處                                                                          |
| §路由 handle    | 新增一個 `profile` 頁籤宣告（`workspaceTab.kind = "profile"`）                                                           | 工作頁籤已有「個人設定」頁面種類，只需把真頁接上                                                       |
| 前端骨架        | 無異動                                                                                                                   | 沿用單一 HTTP 邊界與生成的 hooks、MSW mock；新 operationId 由 api-contract 定義後重新生成              |

## 元件樹

共用元件只放 `frontend/src/components/`；只有個人設定用的元件放 `frontend/src/features/account-profile/`。

```text
ProfilePage（pages/account-profile/profile-page.tsx）
├─ ProfileHeader                 頁首 h1「個人設定」＋副標題；沿用 features/dashboard/dashboard-header.tsx 的結構，新建 features/account-profile/profile-header.tsx（兩處同形、尚未到抽共用的門檻，F5）
├─ ProfileSkeleton               skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；新建 features/account-profile/profile-skeleton.tsx
└─ ProfileSections（載入完成後）
   ├─ ProfileInfoSection         card.md：沿用 components/ui/card.tsx；新建 features/account-profile/profile-info-section.tsx
   │  ├─ AvatarSlot              avatar.md：設計系統有規格（程式「尚未實作」）；本次只畫「首字縮寫」顯示，新建 features/account-profile/avatar-slot.tsx，不含上傳／移除／提示（#866 接手時再替換為正典 Avatar）
   │  ├─ NameField               input.md：沿用 components/ui/input.tsx；label：沿用 components/ui/label.tsx
   │  ├─ ContactField            input.md：沿用 components/ui/input.tsx；含 field-hint 與即時字數
   │  ├─ EmailRow                input.md（唯讀＋hint 變體）：新建 features/account-profile/email-row.tsx；「變更」用 button.md：沿用 components/ui/button.tsx（variant 見 §design token）
   │  └─ SaveProfileButton       button.md：沿用 components/ui/button.tsx
   ├─ EmailChangeFlow            頁內切換：compose ／ sent 兩個視圖，新建 features/account-profile/email-change-flow.tsx
   │  ├─ EmailChangeForm         input.md、button.md（沿用上列路徑）；back-link 用 button.md 的 ghost 變體
   │  └─ EmailSentPanel          state-panel.md：沿用 features/auth/state-panel.tsx（success 變體）；重新寄送鈕為次要按鈕。G-03 已登記「又一份 State Panel」，本頁收回正典，不複製 `.sent-card`
   ├─ AppearanceSection          card.md（同上）；三選一鈕組，新建 features/account-profile/appearance-section.tsx；讀寫 lib/theme.ts，不新建 store
   ├─ PasswordSection            card.md；新建 features/account-profile/password-section.tsx
   │  ├─ PasswordSetBanner       alert-banner.md：沿用 components/ui/alert.tsx（info 變體）；只在「沒有本地密碼」時顯示
   │  └─ PasswordField ×3        password-eye-toggle.md：沿用 features/auth/password-input.tsx（傳入 showLabel／hideLabel）；沒有本地密碼時少一欄（現有密碼）
   ├─ NotificationSection        card.md；新建 features/account-profile/notification-section.tsx
   │  ├─ NotificationTable       data-table.md 的簡化形：新建 features/account-profile/notification-table.tsx（六列固定，不排序不分頁）
   │  └─ ToggleSwitch ×12        toggle-switch.md（程式「尚未實作」）：新建 frontend/src/components/ui/switch.tsx（shadcn/ui Switch，跨頁共用元件，放 components/ui/）；焦點樣式見 §a11y
   └─ GoogleLinkSection          card.md；新建 features/account-profile/google-link-section.tsx；整個區塊在 `googleEnabled` 為 false 時不渲染
      ├─ GoogleLinkErrorBanner   alert-banner.md：沿用 components/ui/alert.tsx（error 變體）；沿用 features/auth/form-error-banner.tsx 的做法（句子只取語言檔鍵）
      └─ GoogleLinkButton        button.md：沿用 components/ui/button.tsx（outline 變體，對應原型 `.btn-secondary`）

VerifyEmailChangePage（pages/account-verify-email-change/）
└─ AuthLayout／AuthCard          auth-card.md：沿用 features/auth/auth-layout.tsx、auth-card.tsx
   ├─ VerifyPendingPanel         skeleton.md：沿用 features/auth/verify-pending-panel.tsx
   ├─ OneTimeLinkUnusablePanel   state-panel.md：沿用 features/auth/one-time-link-unusable-panel.tsx（按鈕文字與去向由頁面依登入狀態傳入）
   └─ OneTimeLinkRetryPanel      alert-banner.md：沿用 features/auth/one-time-link-retry-panel.tsx（沒有收到回應時的「重試」）
```

提示：側欄的語言鈕、主題鈕與使用者區是外殼的一部分（`app-shell.md`，沿用 `components/app-shell/`），個人設定頁本身**不再放第二個語言鈕**（原型頁內的語言鈕是側欄元件的一部分）。圖示一律 Lucide：返回用 `ArrowLeft`、變更 Email 的信件用 `Mail`、寄出用 `Send`、橫幅用 `CircleAlert`、Google 的 G 用既有 `features/auth/google-g.svg`（品牌例外）。

### 頭像位置

沿用側欄已有的首字縮寫（`avatarInitials(shownName(user))`），畫成 72×72（原型 `.avatar-preview` 尺寸，G-17 已登記數字不一致）的圓，**非互動**：沒有 `role="button"`、沒有檔案輸入、沒有「移除頭像」、沒有格式提示、沒有錯誤列，對輔助科技標記為裝飾（`aria-hidden`）。姓名儲存成功後，縮寫要跟著變（資料來自同一份 session 快取）。

## 資料來源

端點都**由 api-contract 定義**；下表的 operationId 是依「動詞加資源」慣例預期的名稱，標「待對齊」者尚未存在於 `frontend/src/api/generated/`。已存在的只有 `getAuthOptions`、`getCurrentSession`。

| 區塊                                                                                          | operationId                                                                                                | 快取鍵／失效時機                                                                                                                                           |
| :-------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 部署能力（Google 區塊顯不顯示、「變更」可不可點）                                             | `getAuthOptions`（已存在；`googleEnabled`、`selfRegistrationEnabled` 即「有設定寄信服務」）                | 沿用其查詢鍵；`staleTime` 沿用登入頁；不 invalidate                                                                                                        |
| 個人資料（姓名、聯絡方式、**已遮蔽的 Email**、是否有本地密碼、Google 連結狀態與顯示用 Email） | `getCurrentProfile`（待對齊；一次回五個區塊需要的帳號欄位，或拆成多支，由 api-contract 定）                | 鍵 `getCurrentProfile`；儲存成功後 `setQueryData` 更新並 **invalidate `getCurrentSession`**（側欄名稱與縮寫跟著變，`S05`，不重新整理）                     |
| 儲存姓名與聯絡方式                                                                            | `updateCurrentProfile`（待對齊）                                                                           | 成功 → 更新個人資料與 session 快取                                                                                                                         |
| 送出新 Email                                                                                  | `createEmailChangeRequest`（待對齊）                                                                       | 成功 → 切到 `sent` 視圖，記下回應裡的新 Email 與可重寄時間；不 invalidate 其他查詢                                                                         |
| 重新寄送驗證信                                                                                | `createEmailChangeResend`（待對齊）                                                                        | 成功 → toast；冷卻中回傳剩餘秒數（供「還要等多久」）                                                                                                       |
| 驗證連結換 Email（落地頁）                                                                    | `createEmailChangeVerification`（待對齊；連結值只放記憶體、只交後端，讀法與 `/account/verify-email` 相同） | 成功 → 清掉全部快取、session 設為「登出且沒有句子」→ 導向登入頁                                                                                            |
| 改密碼／補設密碼                                                                              | `updateCurrentPassword`（待對齊；現有密碼錯誤不計入登入鎖定，`01-04` 已定）                                | 成功 → 清空三欄、toast；其他裝置失效，本機不動，不 invalidate session；補設成功後 invalidate `getCurrentProfile`（「是否有本地密碼」變了，下一次顯示三欄） |
| 通知偏好（六事件 × 兩種方式；從未存過時回全開）                                               | `getNotificationPreferences`（待對齊；六個事件由設定式清單提供，前端不寫死事件代號，Hard Rule 5）          | 鍵 `getNotificationPreferences`                                                                                                                            |
| 儲存通知偏好                                                                                  | `updateNotificationPreferences`（待對齊）                                                                  | 成功 → `setQueryData` 寫回，toast                                                                                                                          |
| 開始連結 Google                                                                               | `createGoogleLink`（待對齊；回 Google 授權網址，前端整頁導覽，沿用 `external-navigation.ts`）              | 不 invalidate                                                                                                                                              |
| 完成連結 Google（回程）                                                                       | 待決 2                                                                                                     | 成功 → 清全部快取、登出且無句子；失敗 → 回 `/account/profile` 並帶一次性失敗標記                                                                           |
| 外觀模式                                                                                      | **不呼叫後端**：`lib/theme.ts`                                                                             | `localStorage` 的 `label-suite-theme`；與側欄主題鈕共用同一份                                                                                              |
| 語言                                                                                          | **不呼叫後端**：`lib/i18n` 的 `changeInterfaceLanguage`                                                    | `localStorage` 的 `labelsuite.lang`                                                                                                                        |

標記員能到達這一頁，但本頁**沒有任何任務、標準答案或測試集資料**（Hard Rule 6 不涉及）；骨架與錯誤訊息也不含這類資訊。

## 狀態管理

- **伺服器狀態（TanStack Query）**：個人資料、通知偏好、部署能力、session。mutation 成功後的 invalidate 見上表；**不引入全域 store**——表單草稿只活在區塊自己的 `useState`，沒有跨區塊共享的狀態。
- **URL 狀態**：本頁**沒有篩選、分頁或可分享的狀態**，不放 query string。驗證連結的值在網址片段，讀到即以取代歷史的方式清掉（同 `/account/verify-email`）。連結 Google 失敗的標記用 **router state** 一次性帶回（見下），不放網址，讀完以 `replace` 清掉，重新整理後就收起。
- **純 UI 狀態（元件內）**：
  - `emailView`：`idle` ／ `compose` ／ `sent`（頁內切換，不換網址）
  - 各區塊的欄位值、欄位錯誤、送出中旗標
  - 密碼三欄各自的顯示／隱藏（`PasswordInput` 內部）
  - `googleLinkFailed`：由 router state 初始化，**下列任一情況收起**：再按「連結 Google 帳號」、離開此頁（元件卸載）、語言切換不收起
  - 重新寄送的冷卻倒數（由後端回的剩餘秒數推算）
- **未儲存保護**：依規格 07-02 Q2，個人設定一律回報沒有未儲存變更，切走頁籤或換頁時未存的欄位直接消失，不攔截。
- **送出中與防重複送出（UXC-06；G-06 已登記「只擋滑鼠」）**：各區塊自己的送出鈕送出中設為**原生 `disabled`**（滑鼠與鍵盤都擋）、文字換成 `Spinner`＋「載入中」；同一區塊內其他控制項一併禁用；不同區塊互不影響（改密碼時仍可切通知開關）。連結 Google 在按下到頁面離開之間，按鈕同樣 `disabled`。

## 畫面狀態

每個資料區塊的四種狀態。**無權限**：本頁對三種系統角色一模一樣，沒有角色差異；唯一的「無權限」是未登入，整頁由守門導向登入頁，頁面本身不畫無權限畫面。後端若對已登入者回 403（理論上不會），顯示該區塊的 error 狀態，不顯示原因。

| 區塊                 | loading                                                                                                                                             | error                                                                                                                                                                                                                                             | empty                                                                                                                                                      | 無權限                                                                                                                                                                           |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 整頁（個人資料請求） | 五個區塊的骨架（`aria-busy="true"` 於容器），尺寸貼合載入後內容（UXC-08；頭像骨架 72×72 圓、輸入框 42 高、按鈕 90×40）；骨架不先閃空白欄位（`S01`） | 平台沒有回應：頁首下方一條錯誤橫幅（`profile.error.unavailable`，沿用「平台暫時沒有回應，請稍後再試。」）＋「重試」鈕；已載入過的資料保留不清空                                                                                                   | 不適用（帳號一定存在）                                                                                                                                     | 未登入由守門導向登入頁；本頁無自己的畫面                                                                                                                                         |
| 個人資料區塊         | 同整頁骨架                                                                                                                                          | 儲存失敗或沒回應（`S59`）：欄位下方 `role="alert"` 一句可重試的說明，**已填內容保留**                                                                                                                                                             | 聯絡方式可留空，不報錯、不顯示「無資料」                                                                                                                   | 同上                                                                                                                                                                             |
| Email 列             | 同整頁骨架                                                                                                                                          | 送出沒回應或寄不出信（Q9、Q23）：`compose` 視圖內一句可重試說明，已填的新 Email 保留，不進入 `sent`                                                                                                                                               | 不適用                                                                                                                                                     | 沒有寄信服務：「變更」用 `aria-disabled="true"`（留在 Tab 順序、`cursor` 不可點、不開表單，沿用原型 `:256`）＋列下方 `emailNoMailHint` 說明；後端若仍拒絕（Q22）也顯示同一行說明 |
| **Email 遮蔽**       | —                                                                                                                                                   | —                                                                                                                                                                                                                                                 | **遮蔽不是空白**：顯示後端回的遮蔽字串（例如 `ms.***@gmail.com`），`aria-label` 為「電子郵件（已遮蔽）」；遮法由後端決定，前端不自己截字串                 | —                                                                                                                                                                                |
| 偏好設定（外觀）     | 同整頁骨架                                                                                                                                          | 不適用（只讀寫本機）                                                                                                                                                                                                                              | 不適用；沒設定過時三選一以「跟隨系統」為選取                                                                                                               | 不適用                                                                                                                                                                           |
| 密碼設定             | 同整頁骨架                                                                                                                                          | 現有密碼錯誤：現有密碼欄下 `role="alert"`「現有密碼錯誤」，**不清空其他欄**，不鎖定；沒回應：同個人資料區塊；成功與失敗另有 toast（`toastPwSuccess`／`toastPwFailed`）                                                                            | 沒有本地密碼：隱藏現有密碼欄，顯示資訊橫幅，按鈕改「設定密碼」                                                                                             | 同上                                                                                                                                                                             |
| 通知設定             | 同整頁骨架；表格列數固定六列，骨架也畫六列                                                                                                          | 載入失敗：區塊內一句可重試的說明＋「重試」，開關停用；儲存失敗：同個人資料區塊的做法                                                                                                                                                              | 從來沒存過：後端回全開，畫面六列兩欄都開（不是空表）                                                                                                       | 同上                                                                                                                                                                             |
| 連結 Google          | 同整頁骨架（部署能力未回來前也畫骨架，避免閃現再消失）                                                                                              | **連結失敗（G-59，核可）**：區塊**最上方**一條錯誤橫幅「沒有連結 Google 帳號，請再試一次」（`Your Google account was not linked. Please try again.`）；區塊維持「尚未連結」；取消、驗證不通過、已連到別的帳號**同一句**；`role="alert"`，不搶焦點 | **未設定 Google 登入：整個區塊不渲染**（與登入頁一致，維護者裁定）；已連結但沒有顯示用 Email（舊帳號）：只顯示「已連結」那一行，不留空行、不顯示「無資料」 | 同上                                                                                                                                                                             |
| 驗證落地頁           | `VerifyPendingPanel` 骨架（標題固定，內容骨架）                                                                                                     | 沒有收到回應：`OneTimeLinkRetryPanel`（錯誤橫幅＋「重試」，連結值仍在記憶體）                                                                                                                                                                     | 網址沒有連結值：直接顯示失效面板，不送請求                                                                                                                 | 不適用（不需要登入）                                                                                                                                                             |

**連結失效面板（G-58，核可）**：`OneTimeLinkUnusablePanel`，訊息固定「連結無法使用，請重新申請」，不分原因（過期、已用、被覆蓋、新 Email 已被占用、帳號停用或匿名化都是同一個）。按鈕依**當下有沒有登入**（讀 `useSessionState`，頁面本身不經守門）：

| 登入狀態 | 按鈕（zh-TW） | 按鈕（en）      | 去向               |
| :------- | :------------ | :-------------- | :----------------- |
| 已登入   | 回個人設定    | Back to profile | `/account/profile` |
| 未登入   | 前往登入      | Go to sign in   | `/account/login`   |

登入狀態仍在查詢中時，按鈕區先放骨架，不先顯示任一種；查詢結果出來才定。登入狀態不受影響（§邊界情況：點失效連結不登出）。

**表單驗證錯誤**（`UXC-04` 送出才驗證、`UXC-05` 輸入即清掉上一次的錯誤）：

| 欄位               | 規則                     | 顯示                                                                                            |
| :----------------- | :----------------------- | :---------------------------------------------------------------------------------------------- |
| 姓名               | 必填、1–100 字           | 空：「姓名為必填欄位」（原型有字）；超過 100 字：**原型與規格都沒有字面**，見 §原型與規格的落差 |
| 聯絡方式           | 可留空、上限 255         | 旁邊即時「N / 255」；超過：「聯絡方式不能超過 255 個字元」                                      |
| 新 Email           | 格式合法才能按「下一步」 | 「請輸入有效的電子郵件格式」；已被使用（含與現在相同、大小寫不同）：**沒有字面**，見落差        |
| 現有／新／確認密碼 | 規則同註冊               | 「現有密碼錯誤」「密碼須至少 8 個字元，含大寫英文、小寫英文與數字」「密碼不一致，請重新輸入」   |

錯誤用 `field-error`＋`role="alert"`，輸入框以 `aria-describedby` 連結並加 `aria-invalid="true"`；送出後焦點移到第一個有錯的欄位。

## 語言持久化（02-01-S83、01-04-S54、S55）

- 語言偏好由 `lib/i18n` 的 `changeInterfaceLanguage` 寫入 `localStorage`（`labelsuite.lang`），外殼（`AppShellLayout`）是持久的 layout route，**換頁不重新掛載、不重新初始化 i18n**，所以儀表板與個人設定共用同一個語言狀態。
- 本頁只要求：**所有文字走語言檔**（新增 namespace `profile`，隨 `lib/i18n/index.ts` 的啟動載入，與 `appShell`、`auth` 同層，因為正式建置就要有），包含五個區塊的標題、副標題、欄位標籤、按鈕、通知事件名稱與觸發說明、錯誤與 toast；切換語言當下即時重繪（`S54`），沒有任何寫死的中文或英文字面（`SessionUserData.name`、使用者輸入不翻譯）。
- 驗收 `02-01-S83` 的路徑：儀表板 → 側欄使用者區進入個人設定 → 切換語言 → 側欄回儀表板 → 語言不變；再 → 重新整理仍不變。這條路徑需要真的個人設定頁存在才能走通，這就是它移交到本單的原因；測試放在頁面的整合測試與 e2e。
- 驗證落地頁屬 `auth` 風格的置中卡，文字放 `auth` namespace（`verifyEmailChange.*`），語言鈕沿用 `AuthLayout` 內的 `LanguageToggle`。

## 語言檔鍵（zh-TW／en）

所有字面**以原型為準**；原型沒有字面者標「待定」。namespace `profile`（頁面）與 `auth`（落地頁）。

| 鍵                                                                                    | zh-TW                                                                                                                            | en                                                                                                                                         |
| :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `profile.title`                                                                       | 個人設定                                                                                                                         | Profile Settings                                                                                                                           |
| `profile.subtitle`                                                                    | 管理你的個人資料與帳號安全                                                                                                       | Manage your profile and account security                                                                                                   |
| `profile.info.title` / `.desc`                                                        | 個人資料／修改你的姓名與聯絡方式                                                                                                 | Profile／Update your name and contact information                                                                                          |
| `profile.info.name` / `.contact` / `.contactHint`                                     | 姓名／聯絡方式／可填寫電話、LINE 或其他聯絡方式                                                                                  | Name／Contact Info／Phone, LINE, or any other contact method                                                                               |
| `profile.info.email` / `.emailMaskedLabel` / `.emailChange`                           | 電子郵件／電子郵件（已遮蔽）／變更                                                                                               | Email／Email (masked)／Change                                                                                                              |
| `profile.info.emailNoMailHint`                                                        | 這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。                | 原型 en 同鍵（`profile.html` en 區塊）                                                                                                     |
| `profile.info.save`                                                                   | 儲存                                                                                                                             | Save                                                                                                                                       |
| `profile.info.saved` / `.savedDesc`                                                   | 儲存成功／個人資料已更新                                                                                                         | Saved／Profile updated successfully                                                                                                        |
| `profile.emailChange.title` / `.desc`                                                 | 變更電子郵件／輸入新的電子郵件地址，系統將寄送驗證信至新信箱                                                                     | Change Email／（原型 en 同鍵）                                                                                                             |
| `profile.emailChange.newEmail` / `.next` / `.back`                                    | 新電子郵件／下一步／返回個人設定                                                                                                 | New Email／Next／Back to Profile                                                                                                           |
| `profile.emailChange.sentTitle` / `.sentDescPre` / `.sentHint`                        | 驗證信已寄送／已寄送驗證信至／請前往信箱點擊驗證連結，完成電子郵件切換                                                           | Verification Email Sent／A verification link has been sent to／Click the link in your inbox to complete the email change.                  |
| `profile.emailChange.resend` / `.resent` / `.resentDesc`                              | 重新寄送驗證信／驗證信已重新寄送／請前往信箱完成驗證                                                                             | Resend verification email／Email Resent／Check your inbox to complete verification                                                         |
| `profile.emailChange.invalid`                                                         | 請輸入有效的電子郵件格式                                                                                                         | Please enter a valid email address                                                                                                         |
| `profile.emailChange.inUse`、`.cooldown`（含剩餘秒數）                                | **待定**（原型與規格沒有字面）                                                                                                   | **待定**                                                                                                                                   |
| `profile.appearance.title` / `.desc` / `.label`                                       | 偏好設定／調整介面外觀／外觀                                                                                                     | Preferences／Customize how the interface looks／Appearance                                                                                 |
| `profile.appearance.system` / `.light` / `.dark`                                      | 跟隨系統／淺色／深色                                                                                                             | Follow system／Light／Dark                                                                                                                 |
| `profile.password.title` / `.desc`                                                    | 密碼設定／定期更新密碼以維護帳號安全                                                                                             | Password／Update your password regularly to keep your account secure                                                                       |
| `profile.password.current` / `.new` / `.confirm` / `.newHint`                         | 現有密碼／新密碼／確認新密碼／至少 8 個字元，含大寫英文、小寫英文與數字                                                          | Current Password／New Password／Confirm New Password／Min 8 chars with uppercase, lowercase, and a number                                  |
| `profile.password.change` / `.set`                                                    | 修改密碼／設定密碼                                                                                                               | Change Password／Set Password                                                                                                              |
| `profile.password.ssoBanner`                                                          | 設定密碼後即可同時使用電子郵件與密碼登入                                                                                         | Setting a password lets you also sign in with Email / Password                                                                             |
| `profile.password.show` / `.hide`（各欄帶欄名）                                       | 顯示密碼／隱藏密碼                                                                                                               | Show password／Hide password                                                                                                               |
| `profile.password.changed` / `.changedDesc`                                           | 密碼修改成功／其他裝置 session 已失效                                                                                            | Password Changed／Other device sessions have been invalidated                                                                              |
| `profile.password.setDone` / `.setDoneDesc`                                           | 密碼設定成功／你現在可使用電子郵件與密碼登入                                                                                     | Password Set／You can now sign in with Email / Password                                                                                    |
| `profile.password.failed`                                                             | 密碼更新失敗                                                                                                                     | Password update failed                                                                                                                     |
| `profile.password.wrongCurrent` / `.weak` / `.mismatch`                               | 現有密碼錯誤／密碼須至少 8 個字元，含大寫英文、小寫英文與數字／密碼不一致，請重新輸入                                            | Current password is incorrect／Password must be 8+ chars with uppercase, lowercase, and a number／Passwords do not match                   |
| `profile.notif.title` / `.desc` / `.event` / `.inApp` / `.email` / `.save` / `.saved` | 通知設定／為每個事件選擇接收通知的方式／事件／站內通知／電子郵件／儲存設定／通知設定已儲存                                       | Notification settings／Choose how you want to be notified for each event／Event／In-app／Email／Save settings／Notification settings saved |
| `profile.notif.events.<id>.name` / `.trigger`（六組，`<id>` 由設定式清單帶出）        | 見原型六列（標記員完成標記作業、審核員完成審核、試標完成、正式標記全員完成、你被分配標記清單、你被分配審核清單，與各自觸發說明） | 見原型 en 六列                                                                                                                             |
| `profile.notif.toggleLabel`（`{event} — {channel}`）                                  | `{event} — {channel}`                                                                                                            | `{event} — {channel}`                                                                                                                      |
| `profile.google.title` / `.desc`                                                      | 連結 Google 帳號／用 Google 帳號登入這個平台                                                                                     | Link Google account／Sign in to this platform with your Google account                                                                     |
| `profile.google.unlinked` / `.linked` / `.noUnlink`                                   | 尚未連結／已連結／目前不提供解除連結。                                                                                           | Not linked／Linked／Unlinking is not available.                                                                                            |
| `profile.google.consequence`                                                          | 連結之後，所有裝置都要重新登入，而且本地密碼會被清掉——之後只能用 Google 登入，除非你回到「密碼設定」重新設一組。                 | 原型 en 同鍵                                                                                                                               |
| `profile.google.link` / `.linking`                                                    | 連結 Google 帳號／正在前往 Google 驗證…                                                                                          | Link Google account／Taking you to Google to verify…                                                                                       |
| `profile.google.failed`（G-59，核可）                                                 | 沒有連結 Google 帳號，請再試一次                                                                                                 | Your Google account was not linked. Please try again.                                                                                      |
| `profile.error.unavailable`                                                           | 平台暫時沒有回應，請稍後再試。                                                                                                   | 沿用 `auth` 同句的 en                                                                                                                      |
| `auth.verifyEmailChange.title` / `.pageName` / `.region`                              | **待定**（沿用註冊落地頁的做法：標題固定；原型沒有換 Email 的落地頁標題）                                                        | **待定**                                                                                                                                   |
| `auth.verifyEmailChange.backToProfile`（G-58，核可）                                  | 回個人設定                                                                                                                       | Back to profile                                                                                                                            |
| `auth.verifyEmailChange.toSignIn`（G-58，核可）                                       | 前往登入                                                                                                                         | Go to sign in                                                                                                                              |
| `oneTimeLink.unusable`（已存在）                                                      | 連結無法使用，請重新申請                                                                                                         | 沿用                                                                                                                                       |

## 原型與規格的落差（未被維護者核可內容涵蓋）

這些**沒有自己選邊**，列給 clarification。

1. **原型骨架只畫兩張卡**（個人資料、密碼），規格 §邊界情況 與 `01-04-S01` 要求「五個區塊的骨架」。依規格畫五張，缺的三張（偏好、通知、Google）的骨架形狀原型沒有：本份建議各以標題行＋對應列數／控制項的灰色佔位，貼合內容尺寸（UXC-08）；需要確認。
2. **姓名超過 100 字**：規格 §卡控機制 要求擋下並顯示長度說明，原型的姓名欄**沒有 `maxlength`**、字典也**沒有對應字面**（只有 `errNameRequired`）。需要一句 zh-TW／en 字面。
3. **新 Email 已被使用**（含與現在相同、大小寫不同）與**重新寄送冷卻中「還要等多久」**：規格要求顯示，原型字典都沒有字面。
4. **Q9／Q23「可以重試的說明」**：原型沒有這句；本份建議沿用 `auth` 已有的「平台暫時沒有回應，請稍後再試。」，需要確認這就是 Q9 要的那一句。
5. **「目前不開放自行變更 Email」（Q22 繞過畫面時的拒絕結果）**：沒有獨立字面；本份建議顯示與 `emailNoMailHint` 同一行說明，需要確認。
6. **換 Email 落地頁的標題與副標題**：原型的 `verify-email.html` 是註冊用（標題「完成註冊」），換 Email 沒有對應畫面（G-58 只核可了失效面板）。標題字面待定。
7. **新 Email 驗證成功時的落地頁畫面**：維護者已裁定回登入頁且不顯示說明；但**中間是否有任何過場畫面**（骨架之外）沒定。本份建議只有檢查中的骨架，成功即導向，不畫成功面板。
8. **資訊橫幅文字**：規格 `§密碼設定` 第 5 條寫「Email / Password」，原型 zh-TW 寫「電子郵件與密碼」。畫面文案以原型為準，這是規格引用的口語；不改動。
9. **待驗證的 Email 變更在重新整理後**：規格資料欄位說「待驗證的 Email」使用者看到「已寄送驗證信的提示」，但原型的 `sent` 視圖只存在於當次操作；重新整理或回來後 Email 列要不要顯示「有一筆待驗證」，原型與規格都沒畫。本份建議**不顯示**（Email 列維持原樣），使用者要重寄就再按一次「變更」重新送出。需要確認。
10. **Toggle Switch 沒有可見焦點**（G-05 已登記）：本頁 12 個開關全是鍵盤使用者要操作的；實作要補 `:focus-visible` 外框（見 §a11y），這是已登記的缺口，不是新發現，但要在本頁一併修掉，需要確認是否納入本單範圍。
11. **連結 Google 前的 toast**：原型 `toastGoogleLinking` 是 info toast，之後 0.6 秒切成已連結；實際行為是整頁導向 Google，toast 會隨頁面消失。本份保留 toast 並同時把按鈕設為送出中，需要確認可以。
12. **Google 回程路徑**與**新的驗證落地頁路徑**屬路由設計決定，見待決。

## 待決問題

| #   | 問題                                                                                                                         | 建議                                                                                                                                                                                                                                                           | 影響                                                  |
| :-- | :--------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| 1   | 換 Email 驗證連結的落地頁，用**新路由**還是併入既有 `/account/verify-email`？                                                | 新路由 `/account/verify-email-change`：兩種連結的標題、成功去向與失效按鈕都不同，後端也用不同的操作；併入的話落地頁要靠回應裡的用途分流，與 `/account/reset-password` 同法但此處差異更大                                                                       | 路由、`frontend-routes.mdx`、api-contract 的連結格式  |
| 2   | 連結 Google 的回程怎麼回來？現在 `/account/google/callback` 包在 `PublicOnlyRoute`，**已登入者會在處理授權碼前被導到儀表板** | 讓同一個回呼路徑**移出 `PublicOnlyRoute`**、由頁面依後端對 `state` 的判斷處理登入或連結兩種用途；或新增連結專用路徑（要多登記一個 Google 轉址位址，部署成本較高）。失敗時 `navigate("/account/profile", { replace: true, state: { googleLinkFailed: true } })` | 路由、`GoogleCallbackPage`、api-contract、Google 設定 |
| 3   | 「是否有本地密碼」「Google 連結狀態與顯示用 Email」「Email 的遮蔽字串」要由哪支回應給？                                      | 一支 `getCurrentProfile` 全給；Email 遮蔽由後端做，前端不拿到完整 Email（`session` 回應本來就帶完整 Email，不重複使用它顯示在本頁）                                                                                                                            | api-contract、遮蔽欄位呈現                            |
| 4   | 新增 `frontend/src/components/ui/switch.tsx` 是否由本單負責                                                                  | 是：本頁是第一個用到 Toggle Switch 的頁面，順手補焦點樣式，並在元件展示頁（`/dev/gallery`）加上各狀態與完整性測試                                                                                                                                              | tasks 範圍、`/dev/gallery`                            |
| 5   | `01-account/index.mdx` 尚無 §Logic Flow                                                                                      | 本份依規格 §導向其他頁面寫進入與離開；Logic Flow 節點欄在 `frontend-routes.mdx` 先寫「待補」                                                                                                                                                                   | 常駐文件欄位                                          |

## design token 對應

只用 `design/prototype/assets/tokens.css` 的語意 token，不寫色碼、不自訂間距。

| 用途                                         | 語意 token                                                                                                |
| :------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| 頁面底色、卡片底色                           | `--bg-page`、`--bg-surface`（卡片 `--color-surface`）；卡片陰影 `--shadow-card`；圓角 `--radius-lg`       |
| 主標題、區塊標題                             | `--text-h1`、`--text-h3`；字色 `--color-ink`                                                              |
| 副標題、欄位提示、事件觸發說明               | `--text-body`／`--text-caption`；字色 `--color-ink-muted` 或 `--color-text-muted`                         |
| 欄位標籤、必填星號                           | `--text-label`；星號 `--color-error`                                                                      |
| 輸入框邊框／焦點                             | `--color-border`／`--color-border-hover`；焦點外框 `--color-primary`                                      |
| 主要按鈕（儲存、修改密碼、下一步、儲存設定） | `--color-cta`、`--color-cta-hover`、`--color-on-cta`                                                      |
| 次要按鈕（連結 Google、重新寄送、返回）      | `--color-border`、`--color-ink`、hover `--color-primary-soft-bg`                                          |
| 「變更」鈕（可用／停用）                     | 可用：`--color-primary`；停用（`aria-disabled`）：`--color-text-soft`，不加 hover 底色                    |
| 錯誤橫幅（Google 失敗）、欄位錯誤、失效面板  | `--color-error`、`--color-error-bg`、`--color-error-border`                                               |
| 成功面板（已寄出）                           | `--color-success`、`--color-success-bg`、`--color-success-border`                                         |
| 資訊橫幅（沒有本地密碼）                     | `--color-info`、`--color-info-bg`、`--color-info-border`                                                  |
| 開關（關／開／圓鈕）                         | 軌道關 `--color-border-control`、開 `--color-primary`；圓鈕 `--color-toggle-thumb`、開時 `--color-on-cta` |
| 通知表的列分隔線                             | `--color-border`                                                                                          |
| 骨架                                         | `--color-border-muted`（沿用 `components/ui/skeleton.tsx`）                                               |
| 間距                                         | `--space-xs`～`--space-3xl`；不寫字面像素                                                                 |
| 動態                                         | `--dur-fast`、`--dur-normal`、`--ease-standard`；`prefers-reduced-motion` 時關閉                          |
| toast 層級                                   | `--z-toast`（外殼的單一 toast 槽，沿用 `showToast`，UXC-07：success 3 秒、error 手動關）                  |

深色主題由 `tokens.css` 的 `data-theme` 翻轉，頁面不寫任何主題判斷。

## 響應式與 a11y

**響應式**（斷點依 `brand.md`：手機 `max-width: 767px`、桌面 `min-width: 768px`；內容最大寬 1280px）：

- 桌面：頁首下方五張卡**單欄由上而下**，每張卡內部排版依原型；通知表三欄（事件、站內通知、電子郵件）。
- 手機（`S56`～`S58`）：外殼換成手機雙欄列（沿用 `AppShell`）；卡片內距縮小；按鈕列改直向、主要按鈕滿寬（原型 `@media (max-width: 767px)`）；通知表**不橫向捲動**：欄寬固定 90px 的兩欄在窄螢幕仍放得下，事件名稱與觸發說明換行；錯誤與 toast 不被截斷；換 Email 的兩個子視圖同樣單欄。
- 驗證落地頁沿用 `AuthCard`，單卡 480px。

**a11y**：

- **語意結構**：一個 `h1`；每張卡 `<section aria-labelledby>` 指向自己的 `h2`；通知表用真正的 `<table>` 加 `<caption>`／`aria-label`，欄首 `<th scope="col">`、列首 `<th scope="row">` 放事件名稱與觸發說明。
- **標籤**：每個輸入框有 `<label for>`；必填以 `aria-required` 加視覺星號（星號 `aria-hidden`）；每個通知開關的名稱是「事件名稱 — 通知方式」（原型已如此）；外觀三選一用 `aria-pressed` 的按鈕組（原型），群組有名稱「外觀」。
- **錯誤**：`role="alert"`＋`aria-describedby`＋`aria-invalid`；表單送出失敗焦點移到第一個錯誤欄位；toast 區域已是 `aria-live="polite"`；Google 失敗橫幅 `role="alert"`，不搶焦點。
- **鍵盤與焦點**：
  - 「變更」停用時用 `aria-disabled`，仍在 Tab 順序，並以 `aria-describedby` 指向說明那一行。
  - 開關：Space 切換；**補上 `:focus-visible` 外框**（`ring` 使用 `--color-primary`），G-05 已登記。
  - 換 Email 切到 `compose` 時焦點移到新 Email 輸入框；`sent` 時焦點移到面板標題；返回時焦點回到「變更」鈕。
  - 失效面板、骨架換內容不搶焦點，只靠 `role` 朗讀。
  - 送出中控制項用原生 `disabled`，Tab 會跳過；完成後焦點留在原按鈕。
- **對比**：用語意 token，兩種主題已由 `tokens.css` 驗過對比；停用的「變更」文字用 `--color-text-soft`，只靠 `aria-disabled` 與說明文字傳達狀態，不只靠顏色。
- **遮蔽 Email**：視覺是 `ms.***@gmail.com`，輔助科技讀到「電子郵件（已遮蔽）」加該字串。
- **圖示**：Lucide；裝飾圖示 `aria-hidden`；只有圖示的按鈕（如密碼顯示切換）有隨狀態改變的名稱（`顯示密碼`／`隱藏密碼`，並帶欄名）。
- **動態**：`prefers-reduced-motion` 時骨架脈動、開關滑動與 toast 進出關閉。
