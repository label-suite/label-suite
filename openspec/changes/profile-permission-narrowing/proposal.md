# Proposal

## Why

規格 01-04 §權限設定收窄這一頁時與規格 02-01 §還沒有任務角色的人看到什麼第 9 條已定案（#989），但畫面與部分後端檢查還沒實作：

- 「檢視個人設定頁」被關掉時，個人設定頁只把登入狀態失效當成失去權限，`403 PERMISSION_DENIED` 落到「平台暫時沒有回應」。
- 「編輯個人資料與密碼」被關掉時，頁面沒有鎖住的呈現。
- 儀表板的行動入口卡 A 一律顯示，不看「建立新任務」與「檢視任務列表」兩格。

#997 的共用判斷 `isAccessLoss` 已在 main，現在可以接上。

## What Changes

範圍共 37 列驗收標準，在 Size gate 門檻內：

- 規格 01-04 §權限設定收窄這一頁時第 1 至 16 條，連同 §卡控機制、§邊界情況新增的列：`01-04-S174`～`S206`（33 列）。
- 規格 02-01 §還沒有任務角色的人看到什麼第 1、2、9 條：`02-01-S91`～`S94`（4 列）。
- 規格 03-01 任務列表那一側屬 #730，不在本單。規格 02-01 其他版面的缺口（system-design T3、ui-design U4）已記到 #766，不屬本單。

具體變更：

- **個人設定頁改用 `isAccessLoss`**：取代 `shouldRecheckProfileSession`。「檢視」被關時，這次到達才新開的頁籤導回儀表板並顯示一次說明，已開著的頁籤換成無權限畫面（標題「無法開啟個人設定」，去處儀表板），不再顯示成「平台暫時沒有回應」。
- **「編輯個人資料與密碼」被關掉時鎖住頁面**：`getCurrentProfile` 回應新增 `canEdit`（非破壞性）。鎖住時個人資料、變更電子郵件、連結 Google 帳號三區只顯示目前的值（聯絡方式空值顯示「—」，維護者 2026-12-09 確認，沿用規格 03-03 Q3、06-01-S71）；鎖住的區段不顯示區段說明（連結 Google 的兩句說明也不顯示）；密碼設定只留區段標題；偏好設定與通知設定照常可改；頁首下方加資訊樣式說明。畫面依維護者 2026-12-09 在 Ready gate 核可的 artifact（見 #1004 留言）。
- **通知設定的儲存改看「檢視個人設定頁」**（待決 1）：`updateNotificationPreferences` 的授權格由 `account.profile.edit` 改為 `account.profile.view`。依 `openspec/config.yaml`，openspec 與 `docs/specs/` 不一致時以 `docs/specs/` 為準，所以 `notification-preferences` 主規格「編輯權限被關掉時不能存通知偏好」由本單的 spec delta 改掉。這是行為改變：編輯格關、檢視格開時由 `403` 變成儲存成功；沒有請求與回應結構的變動，不算 **BREAKING**。
- **個人設定的寫入改為兩格都要開著**：規格 01-04 第 3、5 條、§卡控機制與 Q64 要求「檢視個人設定頁」被關掉時任何儲存都擋下，但個人資料、頭像、密碼、換 Email（送出與重新寄送）、連結與更換 Google 帳號（開始與完成）這九個寫入目前只看「編輯個人資料與密碼」。這九個寫入改為兩格都要開著，任一格關掉回既有的 `403 PERMISSION_DENIED`，不說是哪一格。system-design §關鍵情境（S177、S194、S195 那一張）寫的「任一讀寫」被檢視格擋下就是這個行為；api-contract §個人設定的九個寫入：兩格都要開 與 system-design §權限檢查點 已列出這九個端點。這是行為改變：檢視格關、編輯格開時由成功變成 `403`；請求與回應結構不變，不算 **BREAKING**。
- **換 Email 驗證連結多一個失效原因**：`createEmailChangeVerification` 在點連結當下檢查權杖所屬帳號的「編輯個人資料與密碼」，格關掉回既有的 `400 ACCOUNT_LINK_UNUSABLE`、訊息不分原因；整筆交易回滾，格重新打開後同一條連結（沒過期）照常可用。
- **連結 Google 的回程被擋時**：前端判斷為被拒絕後回到個人設定頁，不帶失敗旗標（01-04-S198）。
- **儀表板卡 A 的顯示條件**：新增 `GET /api/v1/dashboard-entry-access`（`getDashboardEntryAccess`，放新的 `dashboard` 模組），回 `canCreateTask`、`canViewTaskList`；兩者都為真才顯示卡 A，否則只剩卡 B、C 兩欄均分（手機一欄一張），副標改兩個行動入口的寫法。技術決定（system-design T1）：依維護者 2026-11-25 起的常設授權，採用 sd 的建議並留痕，不是維護者當場裁定。
- **前端怎麼知道要鎖住、要不要顯示卡 A**（待決 2）：各頁從自己的讀取帶出，即 `getCurrentProfile` 的 `canEdit` 與 `getDashboardEntryAccess`；不做多頁共用的權限格機制，所以依 Size gate 不需另開共用基礎建設單。
- **`useAccessLoss` 移到 `frontend/src/lib/use-access-loss.ts` 共用**，後台管理的 `features/admin/use-access-loss.ts` 改成薄包裝，不新增第二份。
- **沒有 BREAKING**：沒有資料表、欄位或 migration；不新增錯誤碼。

## Capabilities

### New Capabilities

無。本次沒有新增 capability；新的 `dashboard` 模組端點歸入既有的 `dashboard` capability。

### Modified Capabilities

- `account-profile`：個人設定的存取狀態（帶回儀表板並顯示「無權限檢視個人設定」、已開著頁籤的無權限畫面、停在頁面上被擋，以及兩個讀取不因視窗回焦或恢復連線重讀、被擋下後暫停、重查時平台沒有回應可以重試）、`canEdit` 與鎖住的呈現（三區只顯示目前的值、說明不顯示、空值「—」、頁首資訊說明）、九個寫入要兩格都開著、這一格不管未登入的流程；個人資料的回應由九個欄位變成十個。
- `notification-preferences`：通知設定儲存的授權格由編輯格改為檢視格；偏好與通知在鎖住時照常可改。OpenSpec 不准 MODIFIED 丟掉既有的 Scenario，所以原 requirement 以移除再改名新增的方式處理。
- `account-email-change`：驗證連結點擊當下檢查權杖所屬帳號的編輯格；失效面板不分原因；格重開後連結照常可用；鎖住時不顯示待驗證提示與沒有寄信服務的說明。
- `account-password-change`：編輯格關掉時密碼設定區只留標題。
- `google-account-link`：編輯格關掉時區塊只留標題與目前的值（按鈕與說明都不顯示）；前往 Google 後那一格被關掉時回到鎖住的個人設定頁、不帶失敗說明。
- `dashboard`：卡 A 要兩格都開著才顯示；只剩兩張卡時的版面與副標；卡 A 條件讀取（`getDashboardEntryAccess`）的回應、讀取時機、載入與失敗狀態；答案隔離那一條改成允許沒有任務角色的平台成員讀一次入口權限，它的回應也納入不含答案的檢查。
- `permission-authorization`：平台層權限格可被問成布林（`allows_system_role`），格缺漏、矩陣版本缺漏、金鑰未啟用等使用者可設定造成的結果為否、不丟拒絕；故障原樣往上傳。
- `app-shell-sidebar`：「檢視個人設定頁」被關掉時側欄照常顯示「個人設定」，淺色／深色切換照常（`01-04-S181`）。被擋下說明「無權限檢視個人設定」的位置與呈現沿用既有，條文寫在 `account-profile`。
- `workspace-tabs`：「這次到達才新開」與「已開著」的判定（執行期的 `freshIds`），決定被擋時是導回儀表板還是換成無權限畫面；以「重開剛關閉的」重新開出的頁籤也算這次新開；被移除的新開頁籤不推進最近關閉的清單。

specs 階段逐一核對主規格後，以上九個都有 requirement 變動，全數保留。system-design T6 另列的 `denied-and-not-found-screens` 不列：它只定共用畫面的組成，標題、說明與去處由使用它的頁面提供，個人設定的字面寫在 `account-profile`，該 capability 沒有條文變動。

## Impact

- **需求來源**：規格 01-04 §權限設定收窄這一頁時、§換 Email 第 9 條、§卡控機制、§邊界情況、§驗收標準 `S174`～`S206`、§已確認決議 Q61～Q68；規格 02-01 §還沒有任務角色的人看到什麼第 1、2、9 條、§業務流程 A1、§驗收標準 `S91`～`S94`、Q21、Q22；規格 07-01 §進入模組的條件第 3 條；07-02 §權限或資料失效；07-03；06-02 §怎麼進來、誰進得來第 9 條；PRD §權限矩陣；#989、#997。
- **待決問題**：system-analysis 待決 1、2 已如上採用；system-design 的 T1（`dashboard` 模組位置）、T2（`canEdit` 與檢視格兩次讀取可能讀到不同版本）、T3（規格 02-01 其他版面缺口，屬 #766）列入 clarification，該停點確認。
- **後端**：
  - `backend/app/modules/account/`：`getCurrentProfile` 加 `canEdit`；通知偏好改看檢視格；換 Email 連結服務加編輯格檢查；九個寫入端點加看檢視格。
  - `backend/app/modules/dashboard/`：新模組與一個端點。
  - 共用層 `backend/app/core/authz.py`：新增 `Authorizer.allows_system_role` 與 `get_authorizer`。
- **前端**：
  - `frontend/src/features/account-profile/`、`pages/account-profile/`、`features/dashboard/`、`pages/dashboard/`、`features/auth/google-callback-handler.tsx`。
  - 共用層：`features/app-shell` 的被擋下說明新增 kind `profileView`；工作頁籤的 `freshIds`；`lib/use-access-loss.ts` 與語系字串。
  - 依 `AGENTS.md` Dispatch，共用層改動使本單不與其他產品單並行，#730 排在本單合併之後。
- **API**：`getCurrentProfile`、`updateNotificationPreferences`、`createEmailChangeVerification` 修改；`getDashboardEntryAccess` 新增；`updateCurrentProfile`、`updateCurrentProfileAvatar`、`updateCurrentPassword`、`createEmailChange`、`createEmailChangeResend`、`createGoogleLinkAuthorization`、`createGoogleLink`、`createGoogleLinkChangeAuthorization`、`createGoogleLinkChange` 改為兩格都要開著（請求與回應不變）；`backend/openapi.json` 與前端產生的 client 要同步。
- **資料與 migration**：無。
- **常駐文件**：規劃階段已改 `docs/diagrams/architecture/endpoint-authorization.mdx`（含九個寫入端點的檢視格）、`error-codes.mdx`（`PERMISSION_DENIED` 與 `ACCOUNT_LINK_UNUSABLE` 兩列）、`backend-modules.mdx`、`frontend-routes.mdx`；實作後由寫那段程式的角色依程式校正這四份。
- **測試集答案**：不讀任務、資料集或標記，新增的兩個回應只有呼叫者自己的權限格布林，沒有答案外露風險。
