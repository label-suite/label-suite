# UI Design

本 change 對應 Issue #867（自 #727 依 Size gate 拆出，規格 01-04 除了「換 Email」與「頭像」以外的部分，52 列驗收標準），以及移交進來的 `02-01-S83` 語言持久化。畫面長相以 `design/prototype/pages/account/profile.html` 為準；元件與狀態以 `design/system/` 為準；G-59 這個原型沒有畫的狀態，依維護者 2026-12-01 核可的 artifact（https://claude.ai/artifact/5QuBVX45YvXrxos7NMikBY）實作。**頭像不在本次範圍**（#866）：頭像位置維持現有的首字縮寫顯示（見 §頭像位置）。**換 Email 不在本次範圍**（#868）：見 §交給 #868。

## Prototype 對照

| 頁面                                    | 原型來源                                                      | 對應的規格編號                                                              | 備註                                                                               |
| :-------------------------------------- | :------------------------------------------------------------ | :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------- |
| 個人設定 `#state-default`（五個區塊）   | `design/prototype/pages/account/profile.html`（`#liveState`） | `01-04-S01`～`S10`、`S60`、`S46`～`S48`、`S61`、`S37`～`S45`、`S85`、`S86`  | 頭像（`S11`～`S16`、`S62`）屬 #866；Email 列只顯示遮蔽字串，「變更」屬 #868        |
| 通知設定表                              | 同上（`.notif-pref-table`）                                   | `01-04-S49`～`S53`、`S90`                                                   | 六列名稱與觸發說明以原型為準                                                       |
| 連結 Google 區塊 `#google-link-section` | 同上（`#googleUnlinkedState`、`#googleLinkedState`）          | `01-04-S63`～`S67`、`S69`～`S72`、`S74`、`S75`、`S77`、`S88`、`S92`～`S104` | 失敗與暫時無法回應橫幅放在 G-59 核可的區塊最上方；連結前確認步驟是原型沒有的新狀態 |
| 載入骨架 `#skeletonState`               | 同上                                                          | `01-04-S01`（骨架）、`S59`                                                  | 原型只畫兩張卡，其餘三張的做法已決定，見 §原型與規格的落差                         |
| 語言持久化（換頁再回來）                | 無獨立畫面，沿用側欄語言鈕                                    | `01-04-S54`、`S55`、`02-01-S83`                                             | 見 §語言持久化                                                                     |
| 螢幕寬度                                | 同上（`@media (max-width: 767px)`）                           | `01-04-S56`～`S58`                                                          | 見 §響應式與 a11y                                                                  |

元件與狀態對過：`design/system/pages/account-profile.md`、`components/` 的 app-shell、button、input、toggle-switch、avatar、password-eye-toggle、skeleton、toast、alert-banner、card，以及 `design-gaps.md` 的 G-05、G-06、G-07、G-17、G-33、G-59。這些已登記的差異不當作新發現。

## 交給 #868

下列內容原列在 #727 的 ui-design，現在屬 #868（換 Email），本單不實作、不寫進語言檔，留給 #868 的 ui-design 與 Ready gate：換 Email 的兩個頁內視圖（輸入 `#emailChangeState`、已寄出 `#emailSentState`）與沒有寄信服務的說明（`#sim-no-mail`）；驗證連結落地頁 `/account/verify-email-change` 與 G-58 失效面板；四句沒有字面的文案（新 Email 已被使用、重新寄送冷卻剩餘秒數、落地頁標題與副標題、Q22 的「目前不開放自行變更 Email」）；待驗證 Email 變更重新整理後的顯示。#868 也負責 Email 列的「變更」鈕與相關 operationId。

## 頁面與路由

| 路由                                             | 頁面                                                                                                                                                                                                                                          | 對應的規格                                     | 需要的角色                                                                                                                                       |
| :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/account/profile`                               | `ProfilePage`（`pages/account-profile/`）；包在 `RequireAuthRoute` 與 `AppShellLayout` 裡；`handle` 宣告 `navKey: "profile"` 與頁籤種類 `profile`（頁面名稱鍵 `workspaceTabs.pageName.profile`，同一性 `viewState`，`reportsUnsaved: false`） | 01-04 全頁                                     | 任何已登入的系統角色（平台成員、系統管理員、Seeder 管理員），權限一樣；任務成員身分不影響。未登入由 `RequireAuthRoute` 導向登入頁（`01-04-S02`） |
| `/account/google/callback`（既有路由，守門改變） | 既有 `GoogleCallbackPage`（`pages/google-callback/`）；**移出 `PublicOnlyRoute`**，改由頁面依 `state` 的 `link.` 前綴分流（見 §Google 回程）。不論登入或連結，頁面本身不畫內容，只做處理與導向                                                | 01-04 §連結 Google 帳號 第 3、7 條；01-01 登入 | 登入用途：未登入者；連結用途：已登入者。兩者都不經守門，由頁面自行判斷                                                                           |

**進入方式**（以模組 `index.mdx` §Logic Flow 與規格 §導向其他頁面為準；`01-account/index.mdx` 尚未有 §Logic Flow 這一節時，依規格並記為待補）：

- 進入：側欄使用者區的個人資料連結（`UserSummary` 的 `profileHref`，指向 `PROFILE_HREF`）；也是側欄通知清單指向的偏好入口（規格 07-01 §通知）。
- 離開：側欄任一導覽項；「連結 Google 帳號」整頁導向 Google。
- 改密碼成功：留在本頁（其他裝置失效、本機維持登入）。連結 Google 成功：本機登入狀態也失效，落在 `/account/login`，**不顯示任何橫幅**（維護者 2026-12-01 裁定）。
- 返回：連結 Google 失敗或在 Google 那一側取消，回 `/account/profile`（`replace`）並帶一次性標記；取消、驗證不通過、已連到別的帳號用 `failed`，`ACCOUNT_UPDATE_CONFLICT`、`5xx`或網路錯誤用 `unavailable`（見 §Google 回程）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（**本份 ui-design 不編輯它**，由後續實作階段或維護者先改；規劃時需要的異動如下）

| 節              | 異動                                                                               | 摘要                                                                                                                 |
| :-------------- | :--------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| §路由           | 新增列 `/account/profile`                                                          | `ProfilePage`，登入後外殼內；對應規格 01-04；Logic Flow 節點待 `01-account/index.mdx` 補上 §Logic Flow               |
| §路由           | 修改列 `/account/google/callback`                                                  | 移出 `PublicOnlyRoute`（待決 2 已決定）：已登入者的連結回程不能被導走；此列的守門說明改為「頁面依 `state` 前綴分流」 |
| §路由           | 修改列 `/dev/tabs/pages/profile`                                                   | 正式頁面上線後，這條夾具與真頁並存或移除，由實作決定並在此列註明                                                     |
| §頁面與功能元件 | 新增 `pages/account-profile/`、`features/account-profile/`（含各區塊元件與 hooks） | 功能元件放 `features/account-profile/`，頁面只組裝                                                                   |
| §目錄           | `lib/route-paths` 已有 `PROFILE_HREF`，沿用                                        | 不新增路徑常數                                                                                                       |
| §路由 handle    | 新增一個 `profile` 頁籤宣告（`workspaceTab.kind = "profile"`）                     | 工作頁籤已有「個人設定」頁面種類，只需把真頁接上                                                                     |
| 前端骨架        | 無異動                                                                             | 沿用單一 HTTP 邊界與生成的 hooks、MSW mock；新 operationId 由 api-contract 定義後重新生成                            |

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
   │  ├─ EmailRow                input.md（唯讀＋hint 變體）：新建 features/account-profile/email-row.tsx；**只顯示後端回的遮蔽 Email，沒有「變更」鈕**（現行產品沒有換 Email 的介面，#868 在此列加上「變更」與相關視圖）
   │  └─ SaveProfileButton       button.md：沿用 components/ui/button.tsx
   ├─ AppearanceSection          card.md（同上）；三選一鈕組，新建 features/account-profile/appearance-section.tsx；讀寫 lib/theme.ts，不新建 store
   ├─ PasswordSection            card.md；新建 features/account-profile/password-section.tsx
   │  ├─ PasswordSetBanner       alert-banner.md：沿用 components/ui/alert.tsx（info 變體）；只在「沒有本地密碼」時顯示
   │  └─ PasswordField ×3        password-eye-toggle.md：沿用 features/auth/password-input.tsx（傳入 showLabel／hideLabel）；沒有本地密碼時少一欄（現有密碼）
   ├─ NotificationSection        card.md；新建 features/account-profile/notification-section.tsx
   │  ├─ NotificationMatrix      data-table.md 的簡化形：新建 features/account-profile/notification-matrix.tsx（六列固定，不排序不分頁）
   │  └─ ToggleSwitch ×12        toggle-switch.md（程式「尚未實作」）：新建 frontend/src/components/ui/switch.tsx（shadcn/ui Switch，跨頁共用元件，放 components/ui/）；焦點樣式見 §a11y
   └─ GoogleLinkSection          card.md；新建 features/account-profile/google-link-section.tsx；整個區塊在 `googleEnabled` 為 false 時不渲染
      ├─ GoogleLinkErrorBanner   alert-banner.md：沿用 components/ui/alert.tsx（error 變體）；沿用 features/auth/form-error-banner.tsx 的做法（句子只取語言檔鍵）
      ├─ GoogleLinkButton        button.md：沿用 components/ui/button.tsx（outline 變體，對應原型 `.btn-secondary`）
      └─ GoogleLinkConfirmation  有本地密碼時按連結後就地展開；新建 features/account-profile/google-link-confirmation.tsx
         ├─ PasswordField         重用密碼區塊的 `PasswordField`（同一個 features/auth/password-input.tsx 與顯示／隱藏行為）
         ├─ ConfirmGoogleButton   button.md：主要按鈕「確認並前往 Google」
         └─ CancelGoogleButton    button.md：次要按鈕「取消」，收起確認步驟並清空此次輸入與欄位錯誤
```

提示：側欄的語言鈕、主題鈕與使用者區是外殼的一部分（`app-shell.md`，沿用 `components/app-shell/`），個人設定頁本身**不再放第二個語言鈕**（原型頁內的語言鈕是側欄元件的一部分）。圖示一律 Lucide：橫幅用 `CircleAlert`、Google 的 G 用既有 `features/auth/google-g.svg`（品牌例外）。

### 頭像位置

沿用側欄已有的首字縮寫（`avatarInitials(shownName(user))`），畫成 72×72（原型 `.avatar-preview` 尺寸，G-17 已登記數字不一致）的圓，**非互動**：沒有 `role="button"`、沒有檔案輸入、沒有「移除頭像」、沒有格式提示、沒有錯誤列，對輔助科技標記為裝飾（`aria-hidden`）。姓名儲存成功後，縮寫要跟著變（資料來自同一份 session 快取）。

## 資料來源

operationId 與 `system-design.md` 一致；`api-contract.md` 為最終版，如有出入以它為準。已存在於 `frontend/src/api/generated/` 的只有 `getAuthOptions`、`getCurrentSession`，其餘由 api-contract 定義後重新生成。

| 區塊                                                                                          | operationId                                                                                                                                                                                             | 快取鍵／失效時機                                                                                                                                           |
| :-------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 部署能力（Google 區塊顯不顯示）                                                               | `getAuthOptions`（已存在；只用 `googleEnabled`）                                                                                                                                                        | 沿用其查詢鍵；`staleTime` 沿用登入頁；不 invalidate                                                                                                        |
| 個人資料（姓名、聯絡方式、**已遮蔽的 Email**、是否有本地密碼、Google 連結狀態與顯示用 Email） | `getCurrentProfile`（一支回五個區塊需要的帳號欄位：姓名、聯絡方式、已遮蔽 Email、`hasPassword`、Google 連結）                                                                                           | 鍵 `getCurrentProfile`；儲存成功後 `setQueryData` 更新並 **invalidate `getCurrentSession`**（側欄名稱與縮寫跟著變，`S05`，不重新整理）                     |
| 儲存姓名與聯絡方式                                                                            | `updateCurrentProfile`                                                                                                                                                                                  | 成功 → 更新個人資料與 session 快取                                                                                                                         |
| 改密碼／補設密碼                                                                              | `updateCurrentPassword`（現有密碼錯誤不計入登入鎖定，`01-04` 已定）                                                                                                                                     | 成功 → 清空三欄、toast；其他裝置失效，本機不動，不 invalidate session；補設成功後 invalidate `getCurrentProfile`（「是否有本地密碼」變了，下一次顯示三欄） |
| 通知偏好（六事件 × 兩種方式；從未存過時回全開）                                               | `getNotificationPreferences`（六個事件由設定式清單提供，前端不寫死事件代號，Hard Rule 5）                                                                                                               | 鍵 `getNotificationPreferences`                                                                                                                            |
| 儲存通知偏好                                                                                  | `updateNotificationPreferences`                                                                                                                                                                         | 成功 → `setQueryData` 寫回，toast                                                                                                                          |
| 開始連結 Google                                                                               | `createGoogleLinkAuthorization({ currentPassword })`；request body 是 `{ "currentPassword": string }` 或 `{ "currentPassword": null }`，回 Google 授權網址後前端整頁導覽，沿用 `external-navigation.ts` | 不 invalidate；有本地密碼時必須從確認步驟送出現有密碼；無本地密碼時傳 `null`                                                                               |
| 完成連結 Google（回程）                                                                       | `createGoogleLink`（回程頁看 `state` 的 `link.` 前綴後呼叫，見 §Google 回程）                                                                                                                           | 成功 → 清全部快取、登出且無句子；`400`、`422`或取消 → 回 `/account/profile` 並帶一次性 `failed` 標記；`409`、`5xx`或網路錯誤 → 帶一次性 `unavailable` 標記 |
| 外觀模式                                                                                      | **不呼叫後端**：`lib/theme.ts`                                                                                                                                                                          | `localStorage` 的 `label-suite-theme`；與側欄主題鈕共用同一份                                                                                              |
| 語言                                                                                          | **不呼叫後端**：`lib/i18n` 的 `changeInterfaceLanguage`                                                                                                                                                 | `localStorage` 的 `labelsuite.lang`                                                                                                                        |

標記員能到達這一頁，但本頁**沒有任何任務、標準答案或測試集資料**（Hard Rule 6 不涉及）；骨架與錯誤訊息也不含這類資訊。

## 狀態管理

- **伺服器狀態（TanStack Query）**：個人資料、通知偏好、部署能力、session。mutation 成功後的 invalidate 見上表；**不引入全域 store**——表單草稿只活在區塊自己的 `useState`，沒有跨區塊共享的狀態。
- **URL 狀態**：本頁**沒有篩選、分頁或可分享的狀態**，不放 query string。連結 Google 失敗的標記用 **router state** 一次性帶回（見下），不放網址，讀完以 `replace` 清掉，重新整理後就收起。
- **純 UI 狀態（元件內）**：
  - 各區塊的欄位值、欄位錯誤、送出中旗標
  - 密碼三欄各自的顯示／隱藏（`PasswordInput` 內部）
  - `googleLinkStep`：`idle | confirming | submitting | error | limited`；只有尚未連結且有本地密碼時會進入 `confirming`，錯誤與欄位值都留在 `GoogleLinkSection` 內
  - `googleLinkFailed`、`googleLinkUnavailable`：由 router state 的一次性 `failed`／`unavailable` 標記初始化，讀完立即用 `replace` 清掉 router state；**下列任一情況收起**：再按「連結 Google 帳號」、離開此頁（元件卸載）；語言切換不收起
- **未儲存保護**：依規格 07-02 Q2，個人設定一律回報沒有未儲存變更，切走頁籤或換頁時未存的欄位直接消失，不攔截。
- **送出中與防重複送出（UXC-06；G-06 已登記「只擋滑鼠」）**：各區塊自己的送出鈕送出中設為**原生 `disabled`**（滑鼠與鍵盤都擋）、文字換成 `Spinner`＋「載入中」；同一區塊內其他控制項一併禁用；不同區塊互不影響（改密碼時仍可切通知開關）。連結 Google 在按下到頁面離開之間，按鈕同樣 `disabled`。

## 畫面狀態

每個資料區塊的四種狀態。**無權限**：本頁對三種系統角色一模一樣，沒有角色差異；唯一的「無權限」是未登入，整頁由守門導向登入頁，頁面本身不畫無權限畫面。後端若對已登入者回 403（理論上不會），顯示該區塊的 error 狀態，不顯示原因。

| 區塊                 | loading                                                                                                                                                                                                                                                                                      | error                                                                                                                                                                                                                                                                                                                       | empty                                                                                                                                                      | 無權限                                   |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| 整頁（個人資料請求） | 五個區塊的骨架（`aria-busy="true"` 於容器），尺寸貼合載入後內容（UXC-08；頭像骨架 72×72 圓、輸入框 42 高、按鈕 90×40）；個人資料與密碼兩張依原型 `#skeletonState`，偏好、通知、Google 三張為標題行＋灰色佔位列（通知畫六列，偏好畫三個選項，Google 畫一個按鈕）；骨架不先閃空白欄位（`S01`） | 平台沒有回應：頁首下方一條錯誤橫幅（`profile.error.unavailable`，沿用 01-04 Q9 四頁統一的「平台暫時沒有回應，請稍後再試。」）＋「重試」鈕；已載入過的資料保留不清空                                                                                                                                                         | 不適用（帳號一定存在）                                                                                                                                     | 未登入由守門導向登入頁；本頁無自己的畫面 |
| 個人資料區塊         | 同整頁骨架                                                                                                                                                                                                                                                                                   | 儲存失敗或沒回應（`S59`）：欄位下方 `role="alert"` 一句可重試的說明，**已填內容保留**                                                                                                                                                                                                                                       | 聯絡方式可留空，不報錯、不顯示「無資料」                                                                                                                   | 同上                                     |
| **Email 遮蔽**       | —                                                                                                                                                                                                                                                                                            | —                                                                                                                                                                                                                                                                                                                           | **遮蔽不是空白**：顯示後端回的遮蔽字串（例如 `ms.***@gmail.com`），`aria-label` 為「電子郵件（已遮蔽）」；遮法由後端決定，前端不自己截字串                 | —                                        |
| 偏好設定（外觀）     | 同整頁骨架                                                                                                                                                                                                                                                                                   | 不適用（只讀寫本機）                                                                                                                                                                                                                                                                                                        | 不適用；沒設定過時三選一以「跟隨系統」為選取                                                                                                               | 不適用                                   |
| 密碼設定             | 同整頁骨架                                                                                                                                                                                                                                                                                   | 現有密碼錯誤：現有密碼欄下 `profile.password.wrongCurrent`；合計輸錯 10 次：同一位置改顯示 `profile.reauth.limited`，不清三欄、不重試、不導向登入頁；`ACCOUNT_UPDATE_CONFLICT`、`5xx`、逾時或網路錯誤：區塊的錯誤位置顯示 `profile.error.unavailable`，三欄保留；錯誤都是 `role="alert"`                                    | 沒有本地密碼：隱藏現有密碼欄，顯示資訊橫幅，按鈕改「設定密碼」                                                                                             | 同上                                     |
| 通知設定             | 同整頁骨架；表格列數固定六列，骨架也畫六列                                                                                                                                                                                                                                                   | 載入失敗：區塊內一句可重試的說明＋「重試」，開關停用；儲存失敗：同個人資料區塊的做法                                                                                                                                                                                                                                        | 從來沒存過：後端回全開，畫面六列兩欄都開（不是空表）                                                                                                       | 同上                                     |
| 連結 Google          | 同整頁骨架（部署能力未回來前也畫骨架，避免閃現再消失）                                                                                                                                                                                                                                       | **連結失敗（G-59，核可）**：區塊**最上方**一條錯誤橫幅「沒有連結 Google 帳號，請再試一次」；取消、驗證不通過、已連到別的帳號同一句。**暫時無法回應**：開始連結的 `5xx`、逾時或網路錯誤，以及回程的 `ACCOUNT_UPDATE_CONFLICT`或 `5xx`，同一個 G-59 位置顯示 `profile.error.unavailable`；兩種橫幅都 `role="alert"`、不搶焦點 | **未設定 Google 登入：整個區塊不渲染**（與登入頁一致，維護者裁定）；已連結但沒有顯示用 Email（舊帳號）：只顯示「已連結」那一行，不留空行、不顯示「無資料」 | 同上                                     |

**Google 連結前確認狀態**（尚未連結時）：

| 狀態         | 畫面與交互                                                                                                                                                               |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `idle`       | 顯示「尚未連結」、後果說明與「連結 Google 帳號」。有本地密碼時按下後轉 `confirming`；無本地密碼時直接送 `{ "currentPassword": null }` 並轉 `submitting`。                |
| `confirming` | 就地顯示重用的現有密碼欄、說明「為了確認是你本人，連結前請輸入現有密碼」、主要按鈕「確認並前往 Google」與次要按鈕「取消」。密碼空白時主要按鈕停用；取消清空並回 `idle`。 |
| `submitting` | 保留確認步驟，兩個按鈕與密碼欄皆為原生 `disabled`；主要按鈕顯示 Spinner，成功後以 `external-navigation.ts` 前往 API 回傳的 Google 授權網址。                             |
| `error`      | `ACCOUNT_CURRENT_PASSWORD_INVALID` 在現有密碼欄下顯示 `profile.password.wrongCurrent`，保留欄位並停在確認步驟；輸入時清掉錯誤後回 `confirming`。                         |
| `limited`    | `ACCOUNT_REAUTH_LIMITED` 在同一個現有密碼欄下顯示 `profile.reauth.limited`，保留欄位、不自動重試、不導向登入頁；可取消回 `idle`。                                        |

**Google 回程**（待決 2 已決定，system-design T1）：`/account/google/callback` 移出 `PublicOnlyRoute`，回程頁只看網址 `state` 的前綴決定去向，前綴不是祕密：

| `state` 前綴               | 情況                        | 動作                                                                                                                                                                                                                                                      |
| :------------------------- | :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 沒有 `link.`               | 登入用途                    | 沿用既有登入處理（`createGoogleSession`）；已登入者的處理與現在一致                                                                                                                                                                                       |
| `link.`，帶授權碼          | 連結用途                    | 呼叫 `createGoogleLink`；成功清全部快取、登出且無句子，導向 `/account/login`；`400`、`422` 以 `replace` 回 `/account/profile` 並帶一次性 `failed` 標記；`409 ACCOUNT_UPDATE_CONFLICT`、`5xx`、逾時或網路錯誤同樣回個人設定，但帶一次性 `unavailable` 標記 |
| `link.`，Google 帶 `error` | 在 Google 那一側取消（S65） | 不呼叫後端，直接同上的失敗導向                                                                                                                                                                                                                            |

處理中頁面只顯示既有的處理中骨架，不顯示任何帳號資訊。

**表單驗證錯誤**（`UXC-04` 送出才驗證、`UXC-05` 輸入即清掉上一次的錯誤）：

| 欄位               | 規則             | 顯示                                                                                                                                                                                    |
| :----------------- | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 姓名               | 必填、1–100 字   | 空：「姓名為必填欄位」（原型有字）；超過 100 字：沿用 01-02 已上線的 `auth.register.error.nameTooLong`「姓名最多 100 字」／`Name must be 100 characters or fewer`（同一規則，01-04 Q3） |
| 聯絡方式           | 可留空、上限 255 | 旁邊即時「N / 255」；超過：「聯絡方式不能超過 255 個字元」                                                                                                                              |
| 現有／新／確認密碼 | 規則同註冊       | 「現有密碼錯誤」「密碼須至少 8 個字元，含大寫英文、小寫英文與數字」「密碼不一致，請重新輸入」                                                                                           |

錯誤用 `field-error`＋`role="alert"`，輸入框以 `aria-describedby` 連結並加 `aria-invalid="true"`；送出後焦點移到第一個有錯的欄位。

**API 錯誤對應**：

| operationId                       | HTTP／`code`                                              | 畫面對應                                                                                               |
| :-------------------------------- | :-------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| `updateCurrentPassword`           | `400 ACCOUNT_CURRENT_PASSWORD_INVALID`                    | 現有密碼欄下 `profile.password.wrongCurrent`，三欄保留                                                 |
| `updateCurrentPassword`           | `429 ACCOUNT_REAUTH_LIMITED`                              | 現有密碼欄下 `profile.reauth.limited`，三欄保留，不重試、不導向登入頁                                  |
| `updateCurrentPassword`           | `409 ACCOUNT_UPDATE_CONFLICT`、`5xx`、逾時或網路錯誤      | 密碼區塊顯示 `profile.error.unavailable`，三欄保留                                                     |
| `createGoogleLinkAuthorization`   | `400 ACCOUNT_CURRENT_PASSWORD_INVALID`                    | 確認步驟的現有密碼欄下 `profile.password.wrongCurrent`，欄位保留                                       |
| `createGoogleLinkAuthorization`   | `429 ACCOUNT_REAUTH_LIMITED`                              | 確認步驟的現有密碼欄下 `profile.reauth.limited`，欄位保留，不前往 Google                               |
| `createGoogleLinkAuthorization`   | `5xx`、逾時或網路錯誤                                     | 停在確認步驟，G-59 區塊最上方顯示 `profile.error.unavailable`，欄位保留                                |
| `createGoogleLink`（Google 回程） | `400 ACCOUNT_GOOGLE_LINK_FAILED`、`422 VALIDATION_FAILED` | `replace` 回 `/account/profile`，一次性 `failed` 標記對到 G-59 位置的 `profile.google.failed`          |
| `createGoogleLink`（Google 回程） | `409 ACCOUNT_UPDATE_CONFLICT`、`5xx`、逾時或網路錯誤      | `replace` 回 `/account/profile`，一次性 `unavailable` 標記對到 G-59 位置的 `profile.error.unavailable` |

## 語言持久化（02-01-S83、01-04-S54、S55）

- 語言偏好由 `lib/i18n` 的 `changeInterfaceLanguage` 寫入 `localStorage`（`labelsuite.lang`），外殼（`AppShellLayout`）是持久的 layout route，**換頁不重新掛載、不重新初始化 i18n**，所以儀表板與個人設定共用同一個語言狀態。
- 本頁只要求：**所有文字走語言檔**（新增 namespace `profile`，隨 `lib/i18n/index.ts` 的啟動載入，與 `appShell`、`auth` 同層，因為正式建置就要有），包含五個區塊的標題、副標題、欄位標籤、按鈕、通知事件名稱與觸發說明、錯誤與 toast；切換語言當下即時重繪（`S54`），沒有任何寫死的中文或英文字面（`SessionUserData.name`、使用者輸入不翻譯）。
- 驗收 `02-01-S83` 的路徑：儀表板 → 側欄使用者區進入個人設定 → 切換語言 → 側欄回儀表板 → 語言不變；再 → 重新整理仍不變。這條路徑需要真的個人設定頁存在才能走通，這就是它移交到本單的原因；測試放在頁面的整合測試與 e2e。

## 語言檔鍵（zh-TW／en）

既有字面以原型為準；連結 Google 前確認、嘗試次數與暫時無法回應的新字面以規格 01-04 Q37、Q38、Q40 為準。namespace `profile`。換 Email 的鍵（變更鈕、兩個視圖、落地頁）屬 #868，不在此表。

| 鍵                                                                                    | zh-TW                                                                                                                            | en                                                                                                                                         |
| :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `profile.title`                                                                       | 個人設定                                                                                                                         | Profile Settings                                                                                                                           |
| `profile.subtitle`                                                                    | 管理你的個人資料與帳號安全                                                                                                       | Manage your profile and account security                                                                                                   |
| `profile.info.title` / `.desc`                                                        | 個人資料／修改你的姓名與聯絡方式                                                                                                 | Profile／Update your name and contact information                                                                                          |
| `profile.info.name` / `.contact` / `.contactHint`                                     | 姓名／聯絡方式／可填寫電話、LINE 或其他聯絡方式                                                                                  | Name／Contact Info／Phone, LINE, or any other contact method                                                                               |
| `profile.info.email` / `.emailMaskedLabel`                                            | 電子郵件／電子郵件（已遮蔽）                                                                                                     | Email／Email (masked)                                                                                                                      |
| `profile.info.save`                                                                   | 儲存                                                                                                                             | Save                                                                                                                                       |
| `profile.info.saved` / `.savedDesc`                                                   | 儲存成功／個人資料已更新                                                                                                         | Saved／Profile updated successfully                                                                                                        |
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
| `profile.reauth.limited`                                                              | 嘗試次數過多，請 30 分鐘後再試                                                                                                   | Too many attempts. Try again in 30 minutes.                                                                                                |
| `profile.notif.title` / `.desc` / `.event` / `.inApp` / `.email` / `.save` / `.saved` | 通知設定／為每個事件選擇接收通知的方式／事件／站內通知／電子郵件／儲存設定／通知設定已儲存                                       | Notification settings／Choose how you want to be notified for each event／Event／In-app／Email／Save settings／Notification settings saved |
| `profile.notif.events.<id>.name` / `.trigger`（六組，`<id>` 由設定式清單帶出）        | 見原型六列（標記員完成標記作業、審核員完成審核、試標完成、正式標記全員完成、你被分配標記清單、你被分配審核清單，與各自觸發說明） | 見原型 en 六列                                                                                                                             |
| `profile.notif.toggleLabel`（`{event} — {channel}`）                                  | `{event} — {channel}`                                                                                                            | `{event} — {channel}`                                                                                                                      |
| `profile.google.title` / `.desc`                                                      | 連結 Google 帳號／用 Google 帳號登入這個平台                                                                                     | Link Google account／Sign in to this platform with your Google account                                                                     |
| `profile.google.unlinked` / `.linked` / `.noUnlink`                                   | 尚未連結／已連結／目前不提供解除連結。                                                                                           | Not linked／Linked／Unlinking is not available.                                                                                            |
| `profile.google.consequence`                                                          | 連結之後，所有裝置都要重新登入，而且本地密碼會被清掉——之後只能用 Google 登入，除非你回到「密碼設定」重新設一組。                 | 原型 en 同鍵                                                                                                                               |
| `profile.google.link` / `.linking`                                                    | 連結 Google 帳號／正在前往 Google 驗證…                                                                                          | Link Google account／Taking you to Google to verify…                                                                                       |
| `profile.google.currentPassword`                                                      | 現有密碼                                                                                                                         | Current password                                                                                                                           |
| `profile.google.confirmHint`                                                          | 為了確認是你本人，連結前請輸入現有密碼                                                                                           | To confirm it's you, enter your current password before linking                                                                            |
| `profile.google.confirm` / `.cancel`                                                  | 確認並前往 Google／取消                                                                                                          | Confirm and continue to Google／Cancel                                                                                                     |
| `profile.google.failed`（G-59，核可）                                                 | 沒有連結 Google 帳號，請再試一次                                                                                                 | Your Google account was not linked. Please try again.                                                                                      |
| `profile.error.unavailable`                                                           | 平台暫時沒有回應，請稍後再試。                                                                                                   | The platform is not responding. Please try again later.                                                                                    |
| `profile.info.error.nameTooLong`                                                      | 姓名最多 100 字（值取自 `auth.register.error.nameTooLong`，不另寫一份）                                                          | Name must be 100 characters or fewer                                                                                                       |

## 原型與規格的落差

均已決定（維護者 2026-12-01 授權採用建議），不再待問。

| #   | 落差                                                                       | 決定                                                                                                                   |
| :-- | :------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 1   | 原型骨架只畫兩張卡（個人資料、密碼），規格要求五個區塊                     | 畫五張。其餘三張（偏好、通知、Google）為標題行＋灰色佔位列，貼合內容尺寸（UXC-08）                                     |
| 2   | 姓名超過 100 字：原型沒有 `maxlength` 與字面                               | 沿用 `auth.register.error.nameTooLong`「姓名最多 100 字」／`Name must be 100 characters or fewer`（01-04 Q3 同一規則） |
| 3   | Q9「可以重試的說明」原型沒有                                               | 沿用「平台暫時沒有回應，請稍後再試。」（01-04 Q9 四頁統一的裁定）                                                      |
| 4   | 資訊橫幅文字：規格寫「Email / Password」，原型寫「電子郵件與密碼」         | 橫幅字面以原型為準；規格是口語引用，不改                                                                               |
| 5   | Toggle Switch 沒有可見焦點（G-05 已登記）                                  | 納入本單：補 `:focus-visible` 外框（見 §a11y），並新建共用的 `components/ui/switch.tsx`                                |
| 6   | 連結 Google 前的 info toast（原型 `toastGoogleLinking`）在整頁導向後會消失 | 保留 toast；有本地密碼時等「確認並前往 Google」成功、沒有本地密碼時等連結入口成功後才顯示，並整頁導向 Google           |
| 7   | Google 回程怎麼分辨登入與連結                                              | 見 §Google 回程（待決 2）                                                                                              |

換 Email 相關的落差（新 Email 已被使用與冷卻字面、落地頁標題、Q22 拒絕字面、待驗證變更重整後的顯示、落地頁路徑）見 §交給 #868。

## 待決問題

全部已決定（維護者 2026-12-01 授權採用建議）。

| #   | 問題                                                                   | 決定                                                                                                                       | 影響                                     |
| :-- | :--------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| 1   | 換 Email 落地頁用新路由或併入既有路由                                  | 移交 #868                                                                                                                  | 本單無                                   |
| 2   | Google 回程怎麼回來（現在包在 `PublicOnlyRoute`，已登入者會被導走）    | 已決定：同一回呼路徑移出 `PublicOnlyRoute`，依 `state` 的 `link.` 前綴分流（system-design T1）；不新增轉址位址             | 路由、`GoogleCallbackPage`、api-contract |
| 3   | 是否有本地密碼、Google 連結狀態與顯示用 Email、遮蔽 Email 由哪支回應給 | 已決定：一支 `getCurrentProfile`；Email 遮蔽由後端做，前端不自己截字串，也不拿 `getCurrentSession` 的完整 Email 顯示在本頁 | api-contract、遮蔽欄位呈現               |
| 4   | `components/ui/switch.tsx` 是否由本單負責                              | 已決定：是。補 `:focus-visible` 外框，並在元件展示頁（`/dev/gallery`）加各狀態與完整性測試                                 | tasks 範圍                               |
| 5   | `01-account/index.mdx` 尚無 §Logic Flow                                | 已決定：依規格 §導向其他頁面寫進入與離開；`frontend-routes.mdx` 的 Logic Flow 節點欄寫「待補」                             | 常駐文件欄位                             |
| 6   | 連結 Google 前的 info toast 是否保留                                   | 已決定：保留，但有本地密碼時必須等區塊內確認成功才顯示，不在第一個連結入口按下時顯示                                       | 見 §原型與規格的落差 6                   |

## design token 對應

只用 `design/prototype/assets/tokens.css` 的語意 token，不寫色碼、不自訂間距。

| 用途                                                    | 語意 token                                                                                                |
| :------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------- |
| 頁面底色、卡片底色                                      | `--bg-page`、`--bg-surface`（卡片 `--color-surface`）；卡片陰影 `--shadow-card`；圓角 `--radius-lg`       |
| 主標題、區塊標題                                        | `--text-h1`、`--text-h3`；字色 `--color-ink`                                                              |
| 副標題、欄位提示、事件觸發說明                          | `--text-body`／`--text-caption`；字色 `--color-ink-muted` 或 `--color-text-muted`                         |
| 欄位標籤、必填星號                                      | `--text-label`；星號 `--color-error`                                                                      |
| 輸入框邊框／焦點                                        | `--color-border`／`--color-border-hover`；焦點外框 `--color-primary`                                      |
| 主要按鈕（儲存、修改密碼、確認並前往 Google、儲存設定） | `--color-cta`、`--color-cta-hover`、`--color-on-cta`                                                      |
| 次要按鈕（連結 Google、取消）                           | `--color-border`、`--color-ink`、hover `--color-primary-soft-bg`                                          |
| 錯誤橫幅（Google 失敗）、欄位錯誤                       | `--color-error`、`--color-error-bg`、`--color-error-border`                                               |
| 資訊橫幅（沒有本地密碼）                                | `--color-info`、`--color-info-bg`、`--color-info-border`                                                  |
| 開關（關／開／圓鈕）                                    | 軌道關 `--color-border-control`、開 `--color-primary`；圓鈕 `--color-toggle-thumb`、開時 `--color-on-cta` |
| 通知表的列分隔線                                        | `--color-border`                                                                                          |
| 骨架                                                    | `--color-border-muted`（沿用 `components/ui/skeleton.tsx`）                                               |
| 間距                                                    | `--space-xs`～`--space-3xl`；不寫字面像素                                                                 |
| 動態                                                    | `--dur-fast`、`--dur-normal`、`--ease-standard`；`prefers-reduced-motion` 時關閉                          |
| toast 層級                                              | `--z-toast`（外殼的單一 toast 槽，沿用 `showToast`，UXC-07：success 3 秒、error 手動關）                  |

深色主題由 `tokens.css` 的 `data-theme` 翻轉，頁面不寫任何主題判斷。

## 響應式與 a11y

**響應式**（斷點依 `brand.md`：手機 `max-width: 767px`、桌面 `min-width: 768px`；內容最大寬 1280px）：

- 桌面：頁首下方五張卡**單欄由上而下**，每張卡內部排版依原型；通知表三欄（事件、站內通知、電子郵件）。
- 手機（`S56`～`S58`）：外殼換成手機雙欄列（沿用 `AppShell`）；卡片內距縮小；按鈕列改直向、主要按鈕滿寬（原型 `@media (max-width: 767px)`）；通知表**不橫向捲動**：欄寬固定 90px 的兩欄在窄螢幕仍放得下，事件名稱與觸發說明換行；錯誤與 toast 不被截斷。

**a11y**：

- **語意結構**：一個 `h1`；每張卡 `<section aria-labelledby>` 指向自己的 `h2`；通知表用真正的 `<table>` 加 `<caption>`／`aria-label`，欄首 `<th scope="col">`、列首 `<th scope="row">` 放事件名稱與觸發說明。
- **標籤**：每個輸入框有 `<label for>`；必填以 `aria-required` 加視覺星號（星號 `aria-hidden`）；每個通知開關的名稱是「事件名稱 — 通知方式」（原型已如此）；外觀三選一用 `aria-pressed` 的按鈕組（原型），群組有名稱「外觀」。
- **錯誤**：`role="alert"`＋`aria-describedby`＋`aria-invalid`；表單送出失敗焦點移到第一個錯誤欄位；密碼區塊與 Google 確認步驟的 `profile.password.wrongCurrent`、`profile.reauth.limited` 都以 `aria-describedby` 連回各自的現有密碼欄；toast 區域已是 `aria-live="polite"`；Google 失敗或暫時無法回應的橫幅 `role="alert"`，不搶焦點。
- **鍵盤與焦點**：
  - 開關：Space 切換；**補上 `:focus-visible` 外框**（`ring` 使用 `--color-primary`），G-05 已登記。
  - 送出中控制項用原生 `disabled`，Tab 會跳過；完成後焦點留在原按鈕。
- **對比**：用語意 token，兩種主題已由 `tokens.css` 驗過對比；停用的「變更」文字用 `--color-text-soft`，只靠 `aria-disabled` 與說明文字傳達狀態，不只靠顏色。
- **遮蔽 Email**：視覺是 `ms.***@gmail.com`，輔助科技讀到「電子郵件（已遮蔽）」加該字串。
  - 骨架換內容不搶焦點，只靠 `role` 朗讀。
- **圖示**：Lucide；裝飾圖示 `aria-hidden`；只有圖示的按鈕（如密碼顯示切換）有隨狀態改變的名稱（`顯示密碼`／`隱藏密碼`，並帶欄名）。
- **動態**：`prefers-reduced-motion` 時骨架脈動、開關滑動與 toast 進出關閉。
