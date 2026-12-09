# UI Design

權限設定把「檢視個人設定頁」「編輯個人資料與密碼」「建立新任務」「檢視任務列表」四格關掉時，個人設定頁與儀表板行動入口各自怎麼呈現。畫面長相以 `design/prototype/pages/` 為準；prototype 沒畫過的兩個畫面（個人設定鎖住、儀表板只剩兩張卡）以 Ready gate 核可的 artifact 為準（見 §版面與控制項對照）。這一份寫前端要照著做的結構與狀態，不重新設計畫面。

## Prototype 對照

| 畫面                                               | prototype 來源（`design/prototype/`）                                                                                                                                | 規格編號                                                                                                                                       | 說明                                                                                                    |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| 個人設定頁（照常、可編輯）                         | `pages/account/profile.html`（視圖 `account/profile#state-default`）                                                                                                 | 01-04                                                                                                                                          | 版面基準；本次不改它                                                                                    |
| 個人設定頁（編輯被關掉，鎖住）                     | **prototype 沒畫**；[Ready gate 核可的 artifact](https://claude.ai/artifact/Pku9sq2hkGoFk6umAEv7wm)（維護者 2026-12-09 確認，issue #1004 的「Ready gate 對照」留言） | 01-04 §權限設定收窄這一頁時第 6 到 10 條；`01-04-S182`、`S183`、`S184`、`S185`、`S190`、`S193`、`S197`、`S198`、`S200`、`S202`、`S203`、`S206` | 資訊樣式說明沿用 `profile.html` 的 `.info-banner`（`profile.html:334`）；其餘用該頁既有的區塊卡與欄位列 |
| 個人設定頁的無權限畫面（檢視被關掉，已開著的頁籤） | prototype 既有的無權限畫面（規格 07-03 §無權限的畫面；`task-management/task-detail#sim-403`，`design-gaps.md` G-67、G-68）                                           | 01-04 第 2、3 條；`S177`、`S178`、`S179`、`S191`、`S192`、`S194`、`S195`、`S196`                                                               | 文案同規格 06-02 第 9 條的寫法；元件沿用 `frontend/src/components/blocked-screen.tsx`                   |
| 被帶回儀表板後頁首下方的說明                       | `pages/dashboard/dashboard.html`（視圖 `dashboard/dashboard#state-default`）與規格 07-01 §進入模組的條件第 3 條已有的被擋下說明                                      | 01-04 第 1 條；`S174`、`S175`、`S176`、`S180`、`S187`、`S188`、`S189`                                                                          | 位置與呈現同既有的被擋下說明，只多一種說明文字                                                          |
| 失效連結面板（換 Email 的連結被擋下）              | `pages/account/verify-email.html`（視圖 `account/verify-email#proto-expired`）                                                                                       | 01-04 第 11 條、換 Email 第 9 條；`S199`、`S201`                                                                                               | 沿用既有面板與「連結無法使用，請重新申請」，沒有新畫面                                                  |
| 儀表板行動入口（只剩卡 B、C）                      | **prototype 沒畫**；同一份 artifact；基準視圖 `dashboard/dashboard#param-scenario-user`                                                                              | 02-01 §還沒有任務角色的人看到什麼第 1、2、9 條；`02-01-S91`、`S92`、`S93`、`S94`                                                               | 規格 Q22 已定副標；prototype 之後另開單跟上，本單不改 prototype                                         |

## 頁面與路由

兩條路由都已存在，路徑與守門不變；沒有新增路由。

| 路由                                         | 頁面                                                                                            | 對應的規格                                                                          | 需要的角色                                                                                                                                                                   |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/account/profile`                           | `ProfilePage`（`pages/account-profile/`）：多 `denied` 與 `locked` 兩種呈現                     | 01-04 §權限設定收窄這一頁時第 1 到 16 條（`01-04-S174`～`S206`）                    | 已登入；系統角色 `user`、`super_admin`（含 Seeder 管理員）。系統管理員與 Seeder 管理員的兩格也會被關掉，畫面與一般使用者相同（第 16 條，`S188`、`S206`）。與任務成員身分無關 |
| `/dashboard/dashboard`                       | `DashboardPage`（`pages/dashboard/`）：行動入口多一個「兩張卡」版本；頁首下方的被擋下說明多一種 | 02-01 §還沒有任務角色的人看到什麼第 1、2、9 條（`02-01-S91`～`S94`）；01-04 第 1 條 | 已登入；卡 A 的判斷只對「平台成員且沒有任何任務角色」的版面發生，系統管理員版面沒有行動入口卡                                                                                |
| `/account/verify-email-change`（既有落地頁） | 前端畫面不變：後端回 `400 ACCOUNT_LINK_UNUSABLE` 時沿用既有的失效連結面板                       | 01-04 第 11 條；`S199`、`S201`                                                      | 不需登入                                                                                                                                                                     |

進入與離開（模組 `index.mdx` §Logic Flow 與各頁規格的導向）：

| 情境                                                                                                                                                         | 進入方式                                                | 去處                                                                                                                                                                                                                                                                                                                                                                                                       |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 檢視被關掉、**這次到達才新開的頁籤**（側欄「個人設定」或直接開網址，`S174`、`S175`、`S187`、`S188`）                                                         | 側欄、網址、換 Email 失效面板的「回個人設定」（`S189`） | 以工作頁籤的 `removeTab(id)` 移除這次到達才新開的頁籤（不推進最近關閉清單，免得 Alt+Shift+T 重開又被擋成迴圈），以 `replace` 導向 `/dashboard/dashboard`，router state 帶 `blockedNotice: "profileView"`；重查結果（`outcome`）為 `denied` 才這樣做，新開的頁籤在第一次有最終結果之前一律顯示骨架（即使快取裡有上次的內容也不畫，S174）；儀表板頁首下方顯示一次說明；重新整理後不再出現（`S176`）          |
| 檢視被關掉、**重開剛關閉的頁籤**（Alt+Shift+T；design D11、spec `workspace-tabs`、task 4.2：重開前這一頁沒有開著的頁籤，依規格 01-04 第 1 條算「這次新開」） | 重開最近關閉的個人設定頁籤                              | 同「這次到達才新開」：`removeTab` 移除這個頁籤（不推進最近關閉清單），以 `replace` 導向 `/dashboard/dashboard`，router state 帶 `blockedNotice: "profileView"`，顯示「無權限檢視個人設定」                                                                                                                                                                                                                 |
| 檢視被關掉、**頁籤已開著**（切回、重新整理後從 sessionStorage 還原、點側欄切過去、網址已有同一頁籤，`S177`、`S194`）                                         | 同上                                                    | 不導向、不關頁籤；內容區換成無權限畫面；「回儀表板」去儀表板（`S178`）。上次停在無權限畫面的頁籤（`useActiveTabBlocked()` 為 true）切回時，先畫無權限畫面、同時重讀，不出現骨架、不畫快取，重讀成功才換回個人設定頁並呼叫 `reportBlocked(false)`，被 `401`、`403` 擋下則走 `report`，`checking` 期間維持無權限畫面；重新整理瀏覽器時 `blockedIds` 與快取都清空，第一個畫面是骨架（整頁重新載入，不是切回） |
| 停在頁面時檢視被關掉（`S195`）                                                                                                                               | 任何讀寫被 `403` 擋下                                   | 同「頁籤已開著」：內容區換成無權限畫面，頁籤不自動關閉；側欄淺色／深色切換照常（`S196`）                                                                                                                                                                                                                                                                                                                   |
| 編輯被關掉（`S182`、`S190`、`S197`、`S198`）                                                                                                                 | 開頁、切回頁籤、被鎖區段送出被 `403` 擋下、Google 回程  | 留在 `/account/profile`，換成鎖住的樣子；Google 回程不帶失敗旗標，不另加說明                                                                                                                                                                                                                                                                                                                               |
| 儀表板「檢視任務列表」或「建立新任務」被關掉                                                                                                                 | 進入儀表板                                              | 留在儀表板，只剩卡 B、C                                                                                                                                                                                                                                                                                                                                                                                    |

「已開著」與「新開」的判定不另訂規則，照規格 07-02 §開啟頁籤與去重與 Q7：頁籤已存在（含重新整理後從 sessionStorage 還原）算已開著；這次到達才新開出來的算沒開著。實作狀態見 system-design §前端落點（`freshIds`、`consumeFresh`、`reportBlocked`）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

已在同一個 commit 改好（照該文件的寫法約束：正文只寫現況，依據寫進決策紀錄）。沒有新增路由，所以「路由」表只改既有兩列的敘述；`freshIds` 與 `profileView` 已補進 `frontend-routes.mdx` 的「工作頁籤」目錄說明與儀表板列。下表是異動摘要，不重抄常駐文件。

| 節                                                  | 異動   | 摘要                                                                                                                                                                                                                                                                                                                                                                               |
| :-------------------------------------------------- | :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由 `/account/profile` 列                         | 改     | 讀取遇 `401`、`403` 只觸發重查，重查結果（`useAccessLoss` 的 `outcome`）為 `denied` 才算無權限：這次到達才新開的頁籤以 `removeTab` 移除（不推進最近關閉清單）並導向儀表板，已開著的頁籤內容區換成無權限畫面；`canEdit` 為假時頁首下方多資訊樣式說明，個人資料、換 Email、連結 Google 三區只顯示目前的值，密碼設定只留標題；規格欄加 01-04 §權限設定收窄這一頁時；Logic Flow 欄不變 |
| §路由 `/dashboard/dashboard` 列                     | 改     | 沒有任務角色的平台成員多一個讀取兩格的請求；兩格都開著三張卡，任一關掉只剩卡 B、C 且副標改兩個；規格欄加 02-01 §還沒有任務角色的人看到什麼第 9 條                                                                                                                                                                                                                                  |
| §頁面與功能元件 `ProfilePage`、`DashboardPage` 兩列 | 改     | `ProfilePage` 加 `denied`、`locked` 與 `BlockedScreen`、寫入端的失去權限處理；`DashboardPage` 加兩格讀取與兩張卡的版本；資料來源欄加 `getDashboardEntryAccess`與 `getCurrentProfile` 的 `canEdit`                                                                                                                                                                                  |
| §頁面與功能元件 `AppShellLayout`／工作頁籤相關列    | 改     | `features/app-shell/workspace-tabs/` 加執行期的 `freshIds`；被擋下說明多一種 `profileView`                                                                                                                                                                                                                                                                                         |
| §決策紀錄                                           | 加一列 | 依據：規格 01-04 §權限設定收窄這一頁時、02-01 第 9 條；理由一句；連到 ADR 的部分由 design.md 補                                                                                                                                                                                                                                                                                    |

## 元件樹

位置依 `frontend-agent-rules.mdx` F1 的 feature 分組；共用元件只放 `frontend/src/components/`。「沿用」的路徑取自各元件規格的「程式實作」。

```text
ProfilePage（pages/account-profile/profile-page.tsx，沿用，改）
├─ [denied] BlockedScreen    state-panel.md、design-gaps G-68：沿用 frontend/src/components/blocked-screen.tsx
│                            kind="denied"、headingLevel 1（頁首不畫，所以它是 h1）
├─ ProfileHeader             沿用 frontend/src/features/account-profile/profile-header.tsx（只在非 denied 時畫）
├─ [locked] LockedNotice     alert-banner.md（info 變體）：沿用 frontend/src/components/ui/alert.tsx；
│                            組合在 features/account-profile/profile-sections.tsx 裡，不另建檔
├─ [loading] ProfileSkeleton skeleton.md：沿用 frontend/src/features/account-profile/profile-skeleton.tsx
├─ [error] 讀取失敗橫幅與「重試」  alert-banner.md、button.md：沿用 components/ui/alert.tsx、components/ui/button.tsx
└─ ProfileSections           沿用 frontend/src/features/account-profile/profile-sections.tsx，吃 locked
   ├─ ProfileInfoSection（個人資料）      card.md：沿用；locked 時改畫唯讀值列（見下）
   │  ├─ AvatarSlot                       avatar.md：沿用 features/account-profile/avatar-slot.tsx；locked 時只顯示圖，不可聚焦、不開選檔
   │  └─ ReadOnlyField（唯讀值列）         設計系統無：新建，放 frontend/src/features/account-profile/read-only-field.tsx
   │                                      （標籤與值成對，語意是 dl；個人資料與連結 Google 帳號兩區共用，同一個 feature 內，不放 components/）
   ├─ AppearanceSection（偏好設定）        沿用，不看 locked
   ├─ PasswordSection（密碼設定）          card.md：沿用；locked 時只畫區段標題，不畫欄位、按鈕與說明
   ├─ NotificationSection（通知設定）      toggle-switch.md：沿用 features/account-profile/notification-preferences/，不看 locked
   └─ GoogleLinkSection（連結 Google 帳號） card.md：沿用；locked 時只畫目前的值（已連結或尚未連結、有記下才顯示的 Google Email）

features/account-profile/use-profile-data.ts（沿用，改）：畫面由 useAccessLoss 的 outcome 決定，狀態加 denied、canEdit；
                                      讀取的 401、403 只觸發 report，本身不等於無權限；
                                      頁面畫無權限畫面時呼叫 reportBlocked(true)，已開著且 useActiveTabBlocked()（features/app-shell/index.ts 匯出，
                                      查目前頁籤是否在 blockedIds 裡）為 true 的頁籤重新掛載時，先畫無權限畫面並重讀，成功才換回並呼叫 reportBlocked(false)；
                                      頁面的「重試」依 outcome：idle 的一般讀取失敗照既有重新讀取，failed 再呼叫 report()
個人設定頁的失去權限處理：沿用共用 hook `useAccessLoss`（system-design 把它由 features/admin/use-access-loss.ts 搬到
                                      frontend/src/lib/use-access-loss.ts，admin 留薄包裝）；個人設定帶自己的 recheck（clears 不清任何東西）；
                                      對外：lost、stillAllowed（等於 outcome === "allowed"）、
                                      outcome（idle／checking／allowed／denied／failed）、report()、reset()、選項 rearm（只在 allowed 或 failed 之後重新開放）；
                                      失敗後重試就是頁面的重試按鈕再呼叫一次 report()；
                                      設計系統無：它不是畫面元件，個人設定不新建檔案；表單草稿的丟棄留在各表單

DashboardPage（pages/dashboard/dashboard-page.tsx，沿用，改）
├─ DashboardHeader           沿用 frontend/src/features/dashboard/dashboard-header.tsx
├─ BlockedNotice             alert-banner.md（info）：沿用 frontend/src/features/app-shell/blocked-notice.tsx，不改；
│                            blocked-notice-state.ts 的 kind 加 "profileView"
├─ [loading] DashboardSkeleton  skeleton.md：沿用 frontend/src/features/dashboard/dashboard-skeleton.tsx
├─ [error] DashboardLoadError   alert-banner.md、button.md：沿用 frontend/src/features/dashboard/dashboard-load-error.tsx
└─ ActionEntrySection        沿用 frontend/src/features/dashboard/action-entry/action-entry-section.tsx，吃 showLeaderCard
   └─ ActionEntryCard ×2 或 ×3   card.md、button.md：沿用 frontend/src/features/dashboard/action-entry/action-entry-card.tsx，內容與按鈕不變
features/dashboard/ 新增讀取兩格的 hook（新建，放 frontend/src/features/dashboard/，設計系統無）
```

說明：

- 圖示統一 Lucide。LockedNotice 用與頁內既有 info 橫幅同一個圖示（`Info`）；`BlockedScreen`、`ActionEntryCard` 沿用既有圖示，不新增。
- 本單沒有新的共用元件：資訊樣式用 `alert.tsx` 的 `info` 變體（`design/system` 的 Alert Banner 只有 error 一種，其餘變體是前端補的，登記在 `design-gaps.md` G-07，不是新發現）；無權限畫面用既有 `BlockedScreen`（G-68 已登記設計系統沒有它的規格）。
- 唯讀值列 `ReadOnlyField` 沒有 prototype 對應元件，prototype 沒畫過；樣式照 artifact（標籤用 `--color-ink-muted`，值用 `--color-ink`），不放停用的輸入框。

## 資料來源

operationId 取自既有的 `frontend/src/api` 生成 hooks 與 system-design；名稱已與 `api-contract.md` 對齊。

| 區塊                             | operationId                                                                                                                                                                                           | 查詢參數與 URL 狀態                             | 快取鍵／失效時機                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 個人設定頁的個人資料、鎖住旗標   | `getCurrentProfile`（回應加 `canEdit`：boolean、非 null；`updateCurrentProfile`、`updateCurrentProfileAvatar` 的回應也帶，值固定為 `true`）                                                           | 沒有 query string；`X-Expected-Account-Id` 沿用 | `getGetCurrentProfileQueryKey()` 加登入者 ID。讀取的 `401`、`403` 只觸發 `useAccessLoss` 的 `report()`，本身不等於無權限；重查由 `recheck` 以 `fetchQuery` 重讀 `getCurrentProfile`（被擋下後兩個讀取 `enabled` 為 false，`invalidateQueries` 只重讀 active 的查詢，不會重讀）。畫面由 `outcome` 決定：已開著的頁籤切回，或已顯示內容後送出被擋時，`checking` 期間保留上次內容、不清快取（新開的頁籤在第一次有最終結果之前一律顯示骨架）；`allowed` 看重查寫回的快取；`denied` 才移除兩個快取（個人資料與通知設定）並換無權限畫面或移除新開頁籤；`failed` 走既有錯誤與重試，重試再呼叫 `report()`；切回頁籤、頁籤新開時重讀 |
| 個人設定頁的通知設定             | `getNotificationPreferences`、`updateNotificationPreferences`                                                                                                                                         | 無                                              | 讀取的 `401`、`403` 只觸發 `report()`，畫面由 `outcome` 決定（同個人資料）；儲存成功回填快取；儲存被 `403` 擋下：重讀 `getCurrentProfile` 判斷是檢視還是編輯被關                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 個人設定頁的 Google 區塊顯示與否 | `getAuthOptions`                                                                                                                                                                                      | 無                                              | 沿用，與登入頁共用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 被鎖區段的寫入                   | `updateCurrentProfile`、`updateCurrentProfileAvatar`、`updateCurrentPassword`、`createEmailChange`、`createEmailChangeResend`、`createGoogleLinkAuthorization`、`createGoogleLinkChangeAuthorization` | 無                                              | 被 `403` 擋下：丟掉表單草稿，由 `useAccessLoss` 的 `recheck` 以 `fetchQuery` 重讀 `getCurrentProfile`（`useAccessLoss` 的 `clears` 不清任何東西，頁面已顯示內容後送出被擋，重查期間保留上次的內容，比照規格 07-02 Q18「先顯示上次的內容」），並重查 `getCurrentSession` 一次（帳號被換掉時也是 `403`）；重查結果 `allowed` 且 `canEdit=false` 直接畫鎖住的樣子，中間沒有整頁骨架，也不會閃過無權限畫面；`denied` 才移除兩個快取並換無權限畫面；`failed` 走既有錯誤與重試                                                                                                                                                    |
| 登入狀態                         | `getCurrentSession`                                                                                                                                                                                   | 無                                              | 只有 `401` 與 `403` 才重查；其餘失敗不動它                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 失效連結面板                     | `createEmailChangeVerification`                                                                                                                                                                       | 網址的 token                                    | 沿用；後端以 `400 ACCOUNT_LINK_UNUSABLE` 回，前端不分原因                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 儀表板行動入口兩格（新）         | `getDashboardEntryAccess`（`GET /api/v1/dashboard-entry-access`，回 `canCreateTask`、`canViewTaskList` 兩個布林；兩個都為 `true` 才顯示卡 A）                                                         | 無                                              | 只在系統角色 `user`、任務角色來源 `ready` 且持有任務角色為空時啟用；不啟用時不送。查詢鍵含登入者 ID，登出與換帳號時移除；視窗重新取得焦點不自動重查（由「進入儀表板」的掛載決定）。不回寫任何其他快取                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 被擋下說明                       | 無（router state）                                                                                                                                                                                    | 不進網址                                        | `blockedNotice: "profileView"` 讀到後顯示一次，重新整理不再出現                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

個人資料與通知設定兩個讀取的規則（與 system-design 一致）：

- 一律 `refetchOnWindowFocus: false` 與 `refetchOnReconnect: false`：視窗取得焦點與恢復連線都不重讀，可編輯時回焦也不重讀；重新檢查只在頁籤啟用、新開或被擋下後的重查時發生。
- 兩個讀取的 `enabled` 是「`outcome` 為 `idle` 或 `allowed`」：從 `report` 起（`checking`、`denied`、`failed`）暫停，重查結果 `allowed` 才恢復，避免暫停期間反覆送出被擋的請求。
- 新開的頁籤（在 `freshIds` 裡）在第一次有最終結果之前，個人資料與通知設定一律顯示骨架，即使快取裡有上次的內容也不畫；最終結果是讀取成功、非權限的失敗，或重查結果是 `allowed`、`failed`，讀取的 `401`、`403` 不算。
- 被擋下後保留上次內容（只適用於已開著的頁籤切回，與頁面已顯示內容後送出被擋），確認無權限才清：`clears` 不清任何東西，只有 `outcome` 為 `denied`，頁面才移除個人資料與通知設定的快取；畫面看的是 `outcome`，不會退回骨架。
- `useAccessLoss` 的 `rearm` 只在 `allowed` 或 `failed` 之後重新開放，`denied` 之後不開放；`failed` 的重試由頁面的重試按鈕再呼叫 `report()`。
- 切回上次停在無權限畫面的頁籤：頁面畫無權限畫面時呼叫 `reportBlocked(true)`；已開著而且 `useActiveTabBlocked()` 為 true 的頁籤重新掛載時，先畫無權限畫面並同時重讀，不出現骨架、不畫快取（規格 07-02 Q18：這個頁籤上次的內容就是無權限畫面）；重讀成功換回個人設定頁並呼叫 `reportBlocked(false)`；重讀被 `401`、`403` 擋下走 `report`，`checking` 期間維持無權限畫面，結果是 `denied` 就留著；重讀遇一般失敗（5xx、網路、逾時），或重查本身丟例外，兩種都換成失敗畫面（同一般的載入失敗：頁首下方「平台暫時沒有回應，請稍後再試。」與「重試」，依據主規格 `account-profile`「頁面載入個人資料時平台沒有回應」，不是新畫面或文案），並呼叫 `reportBlocked(false)`；之後再切走切回，第一個畫面是骨架，因為上次並沒有成功載入，不屬於 Q18 說的「已載入過」。重試依 `outcome` 選路：一般讀取失敗用 `refetch`，重查丟例外再呼叫一次 `report()`。重新整理瀏覽器時 `blockedIds` 與快取清空，第一個畫面是骨架。
- 兩種失敗的重試分開：一般讀取失敗（網路、逾時、5xx，沒有 `report` 過，`outcome` 為 `idle`）照既有做法重新讀取；重查丟例外（`outcome` 為 `failed`）的重試是再呼叫一次 `report()`；頁面的「重試」依 `outcome` 選擇走哪一條。
- 帳號換掉由頁面呼叫 `reset()`，`reset()` 回到 `idle`，並丟掉 `reset()` 之前開始的重查結果，不套用到新帳號。

狀態管理分工：

- **伺服器狀態（TanStack Query）**：個人資料與 `canEdit`、通知設定、登入狀態、儀表板兩格。`canEdit` 與兩格只是顯示用旗標，授權仍由後端判定，前端不以它取代授權。
- **URL 狀態**：個人設定頁與儀表板都沒有可分享的篩選或分頁，不加 query string。被擋下說明走一次性 router state，不進網址。
- **純 UI 狀態**：表單草稿、換 Email 目前畫面（輸入或已寄送）、Google 展開狀態，都放元件內；失去權限時由共用的 `useAccessLoss`（個人設定帶自己的 `recheck`，`clears` 不清任何東西）重查，表單草稿的丟棄留在各表單，所以不放在會留住它的全域位置。
- **全域 store**：不需要。工作頁籤的執行期 `freshIds` 屬於既有的 `features/app-shell/workspace-tabs/` 狀態，不新增 store。
- **mutation 成功後 invalidate**：本單沒有新增 mutation；既有 mutation 的失效時機不變（見 `frontend-routes.mdx` §頁面與功能元件 `ProfilePage` 的資料來源欄）。

## 畫面狀態

### 個人設定頁 `/account/profile`

| 狀態                                | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| loading                             | 個人資料、通知偏好、部署設定三個讀取都回來之前，沿用既有五張卡的骨架（容器標忙碌中，不含帳號資料）。**不得**在讀到 `canEdit` 之前先畫出可編輯的表單再縮成鎖住（會閃一下按鈕）。新開的頁籤（在 `freshIds` 裡）在第一次有最終結果之前，個人資料與通知設定一律顯示骨架，即使快取裡有上次的內容也不畫（TanStack Query 預設在頁籤關掉後保留快取 5 分鐘，不這樣會違反 `S174`「沒有出現任何個人資料」）；最終結果是讀取成功、非權限的失敗，或重查結果是 `allowed`、`failed`，讀取的 `401`、`403` 不算。「`checking` 保留上次內容」只適用於已開著的頁籤（切回時，規格 07-02 Q18）與頁面已顯示內容後送出被擋，兩者被擋下後的重查都不回到骨架。被標成 blocked 的頁籤（`useActiveTabBlocked()` 為 true）切回時也不出現骨架：先畫無權限畫面並同時重讀。骨架不顯示任何受權限影響的內容 |
| error（非權限的失敗）               | 沿用既有：個人資料讀不到時頁首下方「平台暫時沒有回應」橫幅與「重試」；通知偏好讀不到只有通知設定區塊顯示那一句與「重試」。**`401`、`403` 不直接落到這一格也不直接是無權限**：它們只觸發 `report()`，由 `outcome` 決定：`denied` 走下面的「無權限」，`failed`（重查本身遇網路或 5xx）才走這一格；上次停在無權限畫面的頁籤切回、重讀遇一般失敗或重查丟例外時，也從無權限畫面換成這一格的失敗畫面（頁首下方「平台暫時沒有回應，請稍後再試。」與「重試」，並呼叫 `reportBlocked(false)`）。兩種失敗的重試分開：一般讀取失敗（`outcome` 為 `idle`）重試照既有做法重新讀取，重查失敗（`outcome` 為 `failed`）重試是再呼叫一次 `report()`，頁面的「重試」依 `outcome` 選擇                                                                                                       |
| empty                               | 不適用：個人設定頁一定有資料。聯絡方式為空是欄位沒填，鎖住時唯讀值顯示「—」（見 §待決問題 U1，已決：維護者 2026-12-09 確認，https://github.com/label-suite/label-suite/issues/1004#issuecomment-7541381935；沿用規格 03-03 Q3「— 是這一格沒有值」、06-01-S71）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 無權限（檢視被關掉，403）           | `outcome` 為 `denied`：切回上次停在無權限畫面的頁籤時，先畫無權限畫面並重讀，成功才換回個人設定頁，重讀遇一般失敗或重查丟例外則換成失敗畫面（見 error 列，並呼叫 `reportBlocked(false)`，之後切回第一個畫面是骨架）（不出現骨架，`reportBlocked(true)`／`reportBlocked(false)`）；已開著的頁籤見下一節「無權限畫面」，新開的頁籤以 `removeTab` 移除並導回儀表板；頁首與五個區塊都不畫，不顯示任何個人資料，也不顯示骨架或錯誤橫幅（避免把「無權限」說成「暫時沒有回應」）；`outcome` 為 `denied` 之後，已快取的個人資料與通知設定才一併移除（已開著的頁籤切回，或已顯示內容後送出被擋時，`checking` 期間保留上次內容，不顯示成骨架；新開的頁籤在第一次有最終結果之前一律是骨架）                                                                                          |
| 鎖住（編輯被關掉，`canEdit=false`） | 見下一節「鎖住的樣子」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 欄位被遮蔽                          | Email 仍是後端遮蔽過的值，標籤「電子郵件（已遮蔽）」，鎖住時也不顯示完整 Email、不放「變更」；遮蔽欄位不得顯示成空白或「無資料」。待驗證的新 Email 在鎖住時整段不顯示（`S200`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 表單驗證錯誤與送出中                | 只在未鎖住時存在，沿用既有（送出才驗證、輸入即清該欄的錯；送出中按鈕原生停用並顯示轉圈與「載入中」，不重複送出）。鎖住時四個區段沒有輸入與送出鈕，所以不存在這兩種狀態；偏好設定與通知設定的送出中照舊                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**無權限畫面**（`BlockedScreen`，`kind="denied"`，元件沿用；文字逐字取自規格 01-04 第 2 條與 `S179`）：

| 語言    | 標題                        | 說明                                                                                                                       | 返回按鈕（去處：儀表板） |
| :------ | :-------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :----------------------- |
| 中文    | 無法開啟個人設定            | 目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。                                                         | 回儀表板                 |
| English | Can't open profile settings | Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings. | Back to Dashboard        |

- 標題取得焦點（`BlockedScreen` 預設）；說明不帶識別碼，也不說明是哪一格被關。
- 不自動變回個人設定頁：之後檢視權限又被打開，使用者仍停在這個畫面（`S191`）；切到別的頁籤再切回時重新檢查，通過就照常顯示個人設定頁（`S192`）。
- 只有側欄的淺色／深色切換仍可用（它只記在本機瀏覽器，`S196`）；頁內外觀完整設定、通知設定、Google 連結都跟著用不了。

**鎖住的樣子**（`canEdit=false`，檢視仍開著；畫面依 Ready gate 核可的 artifact，文字逐字取自規格 01-04 第 6 條與 `S183`）：

| 語言    | 頁首下方說明（資訊樣式）                                                                                                                      |
| :------ | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| 中文    | 目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。                                                                    |
| English | Your current permissions don't allow you to change your profile or password. Contact your platform operator to check the permission settings. |

由上而下：

1. 頁首（主標題「個人設定」與副標題，不變）。
2. 說明：資訊樣式（藍）的橫幅，位置在頁首下方、五個區塊之上。
3. 個人資料：區段標題 ＋ 純文字的目前值（姓名、聯絡方式、電子郵件（已遮蔽）、頭像圖）；聯絡方式沒填時顯示「—」（依規格 06-01 Q17、03-03 的既有慣例）。不放輸入框（也不放停用的輸入框）、「儲存」、「變更」與頭像選檔；**不顯示區段說明**；Email 那一列下方的待驗證提示、「重新寄送驗證信」、沒有寄信服務的那一行說明都不顯示（`S200`、`S203`）。
4. 偏好設定：照常可改（`S184`）。
5. 密碼設定：**只留區段標題**，區段留在原位；沒有三個密碼欄、沒有按鈕、沒有畫面實際字串 `password.ssoBanner`：中文「設定密碼後即可同時使用 Email / Password 登入」、英文 `Setting a password lets you also sign in with Email / Password`（`S202`、`S203`；中文照規格字面逐字，PR #1009 的 `2957fbe5` 修正；否定斷言一律用畫面字串）。
6. 通知設定：照常可改、可儲存（`S185`）。
7. 連結 Google 帳號（部署有設定 Google 登入時）：區段標題 ＋ 純文字的目前值（已連結與有記下才顯示的 Google Email，或「尚未連結」）。沒有「連結 Google 帳號」「更換 Google 帳號」，沒有「設定密碼後才能更換 Google 帳號」；「目前不提供解除連結。」與尚未連結時的後果說明也都不顯示，只留標題與目前的值（依維護者核可的「被鎖的區段只留標題與目前的值」）（`S203`）。

從「可編輯」變成鎖住（`S197`、`S198`）：

- 觸發：被鎖區段送出被 `403` 擋下並觸發 `report()`，重查（`fetchQuery`）讀回 `canEdit=false`、`outcome` 為 `allowed`；或 Google 回程時那一格已關掉（回程頁不帶失敗旗標，直接回 `/account/profile`）。
- 呈現：`outcome` 為 `checking` 時保留上次內容；重查讀回 `canEdit=false` 後，整頁直接換成上述鎖住的樣子，中間不出現整頁骨架，也不會閃過無權限畫面（頁面已顯示內容後送出被擋，重查期間保留上次的內容，規格 01-04 第 10 條「頁面直接換成鎖住的樣子」），已填的內容丟掉（姓名回到儲存過的值），**不跳 Toast、不顯示錯誤橫幅、不另加說明**；上方那一則資訊說明是鎖住樣子本身的一部分，不算另加。
- 焦點：送出鈕被移除後，焦點移到頁首主標題（`tabIndex=-1`），不留在已不存在的元素上。
- 恢復：編輯被重新打開後，重新開啟個人設定頁或切回頁籤（頁籤啟用時重新檢查）四個區段恢復可改，說明消失（`S193`）；不要求使用者重新登入。

### 儀表板行動入口（沒有任務角色的平台成員）

| 狀態          | 呈現                                                                                                                                                                                                                             |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading       | 任務角色來源讀取中，沿用既有版面骨架（`DashboardSkeleton`）。任務角色來源已完成、持有的任務角色為空時，兩格回來前**仍是骨架**，不先畫三張卡再縮成兩張，也不先畫兩張再長出第三張（規格 02-01 要求骨架與最終版面無縫換成實際內容） |
| error         | 兩格讀不到：沿用既有的讀取失敗畫面（`DashboardLoadError`）與「重試」；重試回到骨架；**不**改用三張卡或兩張卡、不登出、不導向登入頁。`401` 才重查登入狀態                                                                         |
| empty         | 不適用：兩格都關掉時仍有卡 B、C，不是空版面                                                                                                                                                                                      |
| 無權限（403） | 這支讀取不受任何可關的格管（只要求「檢視儀表板」，固定開啟），所以不設計專屬的無權限畫面；若真回 `403`，視為讀取失敗，走 error 那一格，不顯示成「無權限」，也不洩漏是哪一格                                                      |
| 兩格都開著    | 三張卡 A、B、C，副標與按鈕照舊                                                                                                                                                                                                   |
| 任一格關掉    | 只顯示卡 B `進行資料標記` 與卡 C `進行標記審核`，沒有卡 A `建立標記專案`；卡片內容與按鈕不變，只換副標                                                                                                                           |
| 欄位被遮蔽    | 不適用                                                                                                                                                                                                                           |

副標（逐字取自規格 02-01 第 1 條、Q22、`02-01-S93`、`S94`）：

| 情況   | 中文                                                 | English                                                                |
| :----- | :--------------------------------------------------- | :--------------------------------------------------------------------- |
| 三張卡 | 從三個行動入口開始，快速達成第一個可交付成果（不變） | 沿用既有語言檔，不變                                                   |
| 兩張卡 | 從兩個行動入口開始，快速達成第一個可交付成果         | Use these two action entry points to reach your first success quickly. |

區塊標題「開始你的第一個工作流程」不變。

### 頁首下方的被擋下說明（儀表板）

`BlockedNotice` 元件不改，`appShell` 語言檔加一種：

| 語言    | 文字                                   |
| :------ | :------------------------------------- |
| 中文    | 無權限檢視個人設定                     |
| English | No permission to view profile settings |

- 位置與呈現同規格 07-01 §進入模組的條件第 3 條已有的說明：頁首下方、版面內容之上，資訊樣式，`role="alert"`；只出現一次，重新整理後不再出現（`S176`）。
- 它與 loading 的關係：說明在頁首下方立刻顯示，不等版面骨架；骨架或兩格錯誤畫面都不遮住它。

## 版面與控制項對照

原型視圖欄：「artifact」指 Ready gate 核可的 artifact（https://claude.ai/artifact/Pku9sq2hkGoFk6umAEv7wm，維護者 2026-12-09 於 issue #1004「Ready gate 對照」留言確認）。斷點依 `design/system/brand.md`：桌面 min-width 768px、手機 max-width 767px。

| 區塊                                 | 視窗寬度            | 原型視圖                                                                              | 畫面狀態              | 可驗證的預期                                                                                                                                                         | 已核可例外                                     |
| :----------------------------------- | :------------------ | :------------------------------------------------------------------------------------ | :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- |
| 個人設定：鎖住說明                   | 桌面 1470           | artifact；基準 `account/profile#state-default`                                        | 鎖住                  | 說明在頁首副標之下、第一張區塊卡之上，資訊樣式（藍底、藍框、藍字）；整列與區塊卡同寬；文字逐字如 §畫面狀態                                                           | 說明本身 prototype 沒畫，見下欄                |
|                                      | 手機 390            | 同上                                                                                  | 鎖住                  | 說明橫幅占滿內容寬度，文字自動換行，圖示在首行左側；不出現橫向捲動                                                                                                   | 同上                                           |
| 個人設定：個人資料區（鎖住）         | 桌面 1470           | artifact                                                                              | 鎖住                  | 區段標題在；姓名、聯絡方式、電子郵件（已遮蔽）三列只有純文字，頁面上沒有任何可輸入欄位（含停用的）；沒有「儲存」「變更」；頭像是圖，Tab 不會停在它上面；沒有區段說明 | 鎖住的樣子 prototype 沒畫，依 artifact         |
|                                      | 手機 390            | artifact                                                                              | 鎖住                  | 標籤與值各自成列（標籤在上、值在下，或同列換行皆可，但不得水平溢出）；與可編輯時的區塊卡同寬、同內距                                                                 | 同上                                           |
| 個人設定：密碼設定區（鎖住）         | 桌面 1470、手機 390 | artifact                                                                              | 鎖住                  | 區塊卡仍在「偏好設定」之後、「通知設定」之前；卡內只有「密碼設定」標題，沒有輸入欄、按鈕與任何說明                                                                   | 同上                                           |
| 個人設定：連結 Google 帳號區（鎖住） | 桌面 1470、手機 390 | artifact                                                                              | 鎖住                  | 只有標題與目前的值；沒有任何按鈕與「設定密碼後才能更換 Google 帳號」；部署沒有 Google 登入時整區不存在，與鎖住無關                                                   | 同上                                           |
| 個人設定：偏好設定與通知設定（鎖住） | 桌面 1470、手機 390 | `account/profile#state-default`                                                       | 鎖住                  | 版面與可編輯時完全相同；「跟隨系統／淺色／深色」可點，開關可切換，「儲存設定」可點                                                                                   | 無                                             |
| 個人設定：無權限畫面                 | 桌面 1470           | 規格 07-03 無權限畫面（`task-management/task-detail#sim-403`）；`design-gaps.md` G-67 | 無權限                | 內容區只有一張卡：標題、說明、單一返回按鈕「回儀表板」，靠左；沒有「個人設定」頁首與五個區塊；頁籤仍在工作頁籤列且未被關閉                                           | 無                                             |
|                                      | 手機 390            | 同上                                                                                  | 無權限                | 同一張卡占滿內容寬度，按鈕不被截斷；焦點在標題                                                                                                                       | 無                                             |
| 儀表板：行動入口（三張卡，兩格都開） | 桌面 1470           | `dashboard/dashboard#param-scenario-user`                                             | 已載入                | 三張卡同列，欄寬相等；副標寫「三個」                                                                                                                                 | 無                                             |
| 儀表板：行動入口（只剩卡 B、C）      | 桌面 1470           | artifact；基準 `dashboard/dashboard#param-scenario-user`                              | 已載入（卡 A 不顯示） | 兩張卡同列、**兩欄均分**，各占內容寬一半（不是靠左留一個空欄）；卡 B 在左、卡 C 在右；副標寫「兩個」；卡片內容與按鈕與三張卡時的卡 B、C 相同                         | 版面 prototype 沒畫，副標依 Q22；依據 artifact |
|                                      | 手機 390            | artifact                                                                              | 已載入（卡 A 不顯示） | 兩張卡**一欄一張**由上而下堆疊，卡 B 在上、卡 C 在下，各占滿內容寬                                                                                                   | 同上                                           |
| 儀表板：被擋下說明                   | 桌面 1470、手機 390 | `dashboard/dashboard#state-default`；規格 07-01 §進入模組的條件第 3 條                | 剛被帶回              | 說明在頁首副標之下、版面之上，資訊樣式；文字「無權限檢視個人設定」；重新整理後消失                                                                                   | 無                                             |

已核可例外：

| 例外                                                                                                                                               | 依據                                                                                                                                  |
| :------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| 個人設定「鎖住的樣子」：說明用資訊樣式；三區只顯示純文字目前值、不放停用輸入框；被鎖區段不顯示區段說明；密碼設定只留標題且留在原位；偏好與通知照常 | Ready gate 核可的 artifact；維護者 2026-12-09 確認（issue #1004「Ready gate 對照」留言，第 1 項）；規格 01-04 第 6 到 9 條與 Q62、Q66 |
| 儀表板「卡 A 不顯示」：兩張卡兩欄均分、手機一欄一張，只換副標                                                                                      | 同一份 artifact；維護者 2026-12-09 確認（同一則留言，第 2 項）；規格 02-01 第 9 條與 Q21、Q22                                         |

## 元件與 design token

只用 `design/system/tokens/tokens.css` 的語意 token；不寫色碼、不自訂間距。圖示統一 Lucide。

| 用途                                                   | 語意 token／元件                                                                                                             |
| :----------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| 資訊樣式說明（鎖住說明、被擋下說明）底色、邊框、文字色 | `--color-info-bg`、`--color-info-border`、`--color-info`；圓角 `--radius-md`；字級 `--text-caption`；圖示 Lucide `Info`      |
| 唯讀值列：標籤與值                                     | 標籤 `--color-ink-muted`、字級 `--text-label`；值 `--color-ink`、字級 `--text-body`；列與列間距 `--space-md`                 |
| 區塊卡                                                 | `--color-surface`、`--color-border`、`--radius-lg`、內距 `--space-lg`（沿用 Card）                                           |
| 無權限畫面                                             | 沿用 `BlockedScreen` 的 Card；標題 `--text-body`、說明 `--text-caption` 與 `--color-ink-muted`；返回按鈕用 Button 的次要變體 |
| 儀表板兩張／三張卡的欄間距                             | `--space-md`（沿用既有 `.workflow-role-grid` 的間距）；兩張卡兩欄均分、手機一欄                                              |
| 焦點環                                                 | 沿用既有 `--color-primary` 的焦點環；唯讀值與頭像圖不可聚焦                                                                  |
| 區段與卡片之間                                         | `--space-lg`（沿用）                                                                                                         |
| 骨架                                                   | `Skeleton` 的光帶（shimmer），尺寸貼合載入後內容（UXC-08），不另加 token                                                     |

響應式：

- 桌面 min-width 768px、手機 max-width 767px。個人設定頁的單欄與區塊卡寬度沿用既有（`profile.html` 的 767 斷點）；說明橫幅隨內容寬。
- 儀表板行動入口在桌面為 `repeat(N, 1fr)`，N 為 2 或 3；767 以下一律一欄（沿用 `dashboard.components.css` 的手機規則）。

a11y 與鍵盤：

- 資訊說明橫幅帶 `role="alert"`（`Alert` 預設）；儀表板的被擋下說明維持既有的「重新掛載再朗讀一次」。個人設定的鎖住說明是頁面狀態而非事件，若在使用者操作中途才出現（`S197`），由焦點移到頁首主標題帶出，不重複朗讀兩次：實作時橫幅在整頁換成鎖住時才掛載。
- 唯讀值列用語意清單（標籤與值成對），螢幕閱讀器讀得出「姓名：…」；沒有任何 `disabled` 輸入。密碼區段仍以 `h2` 命名，卡片 `aria-labelledby` 指向標題，空卡有名字可讀。
- 無權限畫面：標題取得焦點（`tabIndex=-1`），唯一的返回連結可 Tab 到；標題是 `h1`（因為頁首沒畫）。
- 遇到失去權限被換成鎖住時，焦點移到頁首主標題；遇到被換成無權限畫面時，焦點移到該畫面標題。
- 送出中的控制項原生停用並轉圈（防重複送出，UXC-06），鎖住後不再存在。
- 對比：資訊說明使用 `--color-info` 搭 `--color-info-bg`，沿用既有組合，不另設計對比。

測試集答案不外露：這兩個畫面與兩格旗標只含呼叫者自己的系統角色格，不含任務角色、任務 ID、資料集或標準答案；骨架與錯誤訊息不帶任何受權限影響的內容，也不說明是哪一格被關（Hard Rule 6）。

## 待決問題

| #   | 事項                                                                                                                                   | 影響                           | 建議                                                                                                                                                                                  |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U1  | 聯絡方式沒填（空值）時，鎖住的唯讀值列顯示什麼                                                                                         | `S182` 個人資料區              | **已決**：顯示「—」。依據：維護者 2026-12-09 確認（https://github.com/label-suite/label-suite/issues/1004#issuecomment-7541381935）；沿用規格 03-03 Q3「— 是這一格沒有值」、06-01-S71 |
| U2  | 連結 Google 帳號區鎖住時，「目前不提供解除連結。」與尚未連結時的後果說明顯示與否                                                       | `S182`、`S203`                 | **已決**：都不顯示，只留標題與目前的值。依據：維護者 2026-12-09 在 Ready gate 核可的「被鎖的區段只留標題與目前的值」                                                                  |
| U3  | `getDashboardEntryAccess` 的 operationId、欄位名與 `canEdit` 的欄位名，`api-contract.md` 尚未產出                                      | 資料來源                       | 備查，不需決定（現已與 `api-contract.md` 對齊）                                                                                                                                       |
| U4  | 規格 02-01 對系統管理員與專案負責人版面的「查看全部」與 IAA 卡，在「檢視任務列表」關掉時沒寫要隱藏、停用或照常顯示（system-design T3） | 已移到 #766，不屬本單          | **已決**：已記到 #766，不屬本單；等那些版面實作時再請維護者決定                                                                                                                       |
| U5  | 英文的三張卡副標（既有語言檔字串）本檔沒逐字抄；實作時以語言檔現況為準，不更動                                                         | `02-01-S94` 只指定兩張卡的副標 | 備查，不需決定                                                                                                                                                                        |
| U6  | `frontend-routes.mdx` 在 apply 階段先改再改程式                                                                                        | 常駐文件                       | 備查，不需決定（現已在同一個 commit 改好）                                                                                                                                            |
