# UI Design

本次只動個人設定頁第五個區塊（連結 Google 帳號）：已連結時多一個「更換 Google 帳號」入口與兩種一次性橫幅。其餘區塊、登入頁、其他路由沒有 UI 變更。畫面來源是 Ready gate 的差異 artifact（https://claude.ai/artifact/BugBMphmq6CyCYAhPwwQe4，維護者已核可，見 Issue #953 Ready gate 留言）；`design/prototype/pages/account/profile.html` 的 Google 區塊（`#state-google-linked`）沒有更換入口，不動，差異記在「已核可例外」。

## prototype 對照

| 頁面                            | prototype 來源                                                                                                                            | 規格                                                                         | 備註                                                                                   |
| :------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 個人設定 · 連結 Google 帳號區塊 | `design/prototype/pages/account/profile.html`（`#google-link-section`、`#googleLinkedState`；視圖 `account/profile#state-google-linked`） | 規格 01-04 §連結 Google 帳號 第 4、11–16 條；§卡控機制與邊界情況標 #953 的列 | 版面沿用已連結區塊；更換入口、無密碼提示、兩種橫幅在 prototype 沒有，依核可的 artifact |
| 個人設定 · 展開的現有密碼確認   | 同頁 Google 區塊「連結」流程（`googleLinkBtn` 展開後的欄位，視圖 `account/profile#state-default`）                                        | 規格 01-04 第 2、11 條                                                       | 沿用連結流程的欄位與兩個按鈕，只換說明文字                                             |

## 頁面與路由

| 路由                                       | 頁面                                      | 對應的規格                                                                                                       | 需要的角色                                                                                        |
| :----------------------------------------- | :---------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------ |
| `/account/profile`（既有，不新增）         | `ProfilePage`（`pages/account-profile/`） | 規格 01-04；Logic Flow：帳號模組分段四（更換路徑已由 PR #965 補進 01-account 的 Logic Flow，本 change 不改規格） | 已登入的任何系統角色，只動自己的帳號；未登入由守門導到登入頁                                      |
| `/account/google/callback`（既有，不新增） | `GoogleCallbackPage`                      | 規格 01-04 第 11、15、16 條                                                                                      | 不包守門；依 `state` 前綴 `change.` 分流（api-contract.md §回程頁；使用者在 Google 取消也分得出） |

進入與離開：從側欄使用者區進個人設定（不變）。按「更換 Google 帳號」輸入現有密碼並確認後，整頁前往 Google；回程頁成功時清掉查詢快取、以取代方式前往登入頁、不帶說明（同連結，規格第 13 條）；選到同一個或失敗時以取代方式回個人設定並帶一次性 router state。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節                                                            | 異動 | 摘要                                                                                                                                                                                                                                       |
| :------------------------------------------------------------ | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁面元件表 `ProfilePage` 列                                   | 已改 | `GoogleLinkSection` 已連結時多「更換 Google 帳號」（有本地密碼）或無密碼提示、兩種一次性橫幅；更換用獨立的 hook `useCreateGoogleLinkChangeAuthorization`（`createGoogleLinkChangeAuthorization`），`useCreateGoogleLinkAuthorization` 不變 |
| 路由表 `/account/google/callback` 列、`GoogleCallbackPage` 列 | 已改 | 加更換用途：`change.` 前綴、`createGoogleLinkChange`、`googleChangeFailed`／`googleChangeSame`                                                                                                                                             |

## 元件樹

```text
ProfilePage（沿用 frontend/src/pages/account-profile/）
└─ GoogleLinkSection  沿用 frontend/src/features/account-profile/google-link/google-link-section.tsx（卡片殼 ProfileSectionCard：card.md，沿用 frontend/src/features/account-profile/profile-section-card.tsx）
   ├─ 區塊最上方橫幅（一次只有一種）  alert-banner.md：沿用 frontend/src/components/ui/alert.tsx
   │   ├─ 錯誤橫幅 variant="error"：既有的連結失敗／平台沒有回應，加「沒有更換 Google 帳號，請再試一次」
   │   └─ 資訊橫幅 variant="info"：「沒有更換 Google 帳號，你選的是目前連結的帳號」（alert-banner.md 只有錯誤一種，info 變體屬 design-gaps G-07 已登記的前端補完，不是新發現）
   ├─ LinkedState（已連結）  設計系統無對應元件規格（prototype 的 .google-linked-row）：沿用 google-link-section.tsx 內的 LinkedState，改為接收 changeAvailable 與 onChange
   │   ├─ 狀態列：Check 圖示（Lucide）＋「已連結」＋ Google Email（有記下才顯示）
   │   ├─ ChangeButton「更換 Google 帳號」  button.md：沿用 frontend/src/components/ui/button.tsx（variant ghost、size sm，與 Email 列的「變更」同款文字按鈕）；有本地密碼才畫
   │   ├─ NoPasswordHint（一行 muted 文字「設定密碼後才能更換 Google 帳號」）  input.md 的 .field-hint 同款：新建於 google-link-section.tsx 內（區塊私有，不抽共用）；沒有本地密碼才畫
   │   └─ 「目前不提供解除連結。」（既有，保留；artifact 第 7 節明列不變）
   └─ GoogleLinkConfirmation  沿用 frontend/src/features/account-profile/google-link/google-link-confirmation.tsx，新增 prop purpose: "link" | "change"，只決定說明文字
       ├─ PasswordInput（現有密碼）  password-eye-toggle.md：沿用 frontend/src/components/password-input.tsx
       ├─ FieldMessage（錯誤句）  input.md：沿用 frontend/src/features/account-profile/field-message.tsx
       ├─ SubmitButton「確認並前往 Google」  button.md：沿用 frontend/src/features/account-profile/submit-button.tsx
       └─ Button「取消」  button.md：沿用 frontend/src/components/ui/button.tsx（outline）
```

hook 變動（`features/account-profile/google-link/`，沿用既有檔案，不新增共用元件）：

- `useGoogleLink`：步驟 `idle | confirming | submitting` 不變，新增 `purpose`（link 或 change）。`open` 在已連結且有本地密碼時以 `change` 開啟確認；`confirm` 在 `change` 用途下呼叫 `useCreateGoogleLinkChangeAuthorization`（連結用途仍呼叫 `useCreateGoogleLinkAuthorization`）；`failureOf` 依 `purpose` 把非欄位的 4xx 對到 `changeFailed`（連結仍是 `failed`）；失敗對應（`ACCOUNT_CURRENT_PASSWORD_INVALID`、`ACCOUNT_REAUTH_LIMITED` 放欄位下，其他放區塊最上方）沿用 `failureOf`。
- `useGoogleLinkNotice`：`GoogleLinkNotice` 由 `failed | unavailable` 擴為再加 `changeFailed`、`changeSame`；`readGoogleLinkNotice` 多讀兩個 router state 旗標（鍵名 `googleChangeFailed`、`googleChangeSame`，與 api-contract.md 一致）；同樣以 `location.key` 保留、讀到後 `replace` 清掉。`changeSame` 不帶 trace id；`changeFailed` 不帶 trace id（規格第 16 條不分原因同一句）；平台沒有回應仍用既有的 `unavailable`（`googleLinkUnavailable`）加 trace id。
- 無新增共用元件；不動 `frontend/src/components/`；`/dev/gallery` 與其完整性測試不受影響。

## 資料來源

以下操作名與錯誤碼取自本 change 的 `api-contract.md`。

| 區塊                                             | operationId                                                                                                                                                                                                                                                                                                                                                                                                                                               | 快取鍵／失效時機                                                                                              |
| :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| 區塊顯示（已連結、Google Email、是否有本地密碼） | `getCurrentProfile`（既有；`googleLinked`、`googleEmail`、`hasPassword`）；區塊是否出現取自 `getAuthOptions.googleEnabled`（既有）                                                                                                                                                                                                                                                                                                                        | 既有鍵 `getGetCurrentProfileQueryKey()` 加登入者 ID；本次不改                                                 |
| 開始更換（現有密碼確認後取得 Google 授權網址）   | `createGoogleLinkChangeAuthorization`（`POST /api/v1/google-link-change-authorizations`，body `{ currentPassword }`，`200` 回 `authorizationUrl`，`state` 以 `change.` 開頭）；錯誤：`400 ACCOUNT_CURRENT_PASSWORD_INVALID` 與 `429 ACCOUNT_REAUTH_LIMITED` 放欄位下，`400 ACCOUNT_GOOGLE_CHANGE_FAILED`（繞過畫面）與其他 4xx 放區塊最上方錯誤橫幅（同一句「沒有更換 Google 帳號，請再試一次」），`5xx`、逾時、網路錯誤為「平台暫時沒有回應」加 trace id | 不使任何查詢失效（成功即整頁前往 Google）；`401` 使 `getCurrentSession` 失效（沿用）                          |
| 回程完成更換                                     | `createGoogleLinkChange`（`POST /api/v1/google-link-changes`，body `{ code, state }`，`204` 無 body 且清掉登入 cookie）；`400`／`422` → `googleChangeFailed`；`409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED` → `googleChangeSame`；其他 `409`、`5xx`、網路錯誤 → 既有 `googleLinkUnavailable`（附 trace id）；Google 帶回 `error` 或沒有 `code` 不呼叫後端，直接 `googleChangeFailed`                                                                             | 成功：清掉所有查詢快取、取代方式前往登入頁、不顯示說明；其他：取代方式回個人設定帶一次性 router state，不失效 |

URL 狀態：這一區塊沒有可分享的篩選或分頁，不放 query string。一次性橫幅放 router state（`location.state`），不放網址，讀到後以 `replace` 清掉，重新整理不再出現（沿用連結失敗的做法）。

## 狀態管理

- 伺服器狀態（TanStack Query）：個人資料查詢與登入頁設定查詢，沿用；本次沒有新的快取鍵，沒有新的 invalidate。更換成功後所有裝置登入失效，由回程頁清全部快取，個人設定頁不必自己 invalidate。
- URL 狀態：無。
- 純 UI 狀態：確認步驟 `step`、`purpose`、輸入的現有密碼、欄位錯誤句、一次性橫幅（`useGoogleLinkNotice` 的元件狀態）都留在 `useGoogleLink` 內；不需要全域 store（一個區塊自己用完，且不跨頁，router state 已足夠承載回程帶回的句子）。
- 防重複送出：沿用 `useGoogleLink` 的 `sending` ref，送出中三個控制項原生停用；開始成功後維持停用直到整頁離開。

## 畫面狀態

| 狀態         | 呈現                                                                                                                                                                                                                                                                                                        |
| :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading      | 個人資料讀取中沿用整頁 `ProfileSkeleton`，區塊內不另畫；不顯示任何 Google 帳號資訊（Google Email 也不是任何答案資訊，這一頁只有本人自己的資料）。「確認並前往 Google」送出中轉圈加「載入中」、三個控制項原生停用                                                                                            |
| error        | 讀個人資料失敗沿用頁面的錯誤橫幅加「重試」。開始更換失敗：現有密碼錯誤與嘗試次數過多顯示在欄位下，保留已填的欄位；其他 4xx 與 5xx、逾時、網路錯誤顯示區塊最上方的錯誤橫幅（沿用既有「平台暫時沒有回應，請稍後再試。」加 trace id）。Google 回程失敗：錯誤橫幅「沒有更換 Google 帳號，請再試一次」，連結不變 |
| empty        | 不適用，沒有清單。沒有 Google 登入設定時整個區塊不畫（規格 Q26，沿用）。已連結但平台沒記下 Email 時只顯示「已連結」，更換按鈕仍在其旁（不是空白或「無資料」）                                                                                                                                               |
| 無權限       | 個人設定只動自己的帳號，沒有 403 畫面；`401` 交給守門導到登入頁。沒有本地密碼的帳號不是權限錯誤，而是區塊內的提示「設定密碼後才能更換 Google 帳號」，且不畫更換按鈕（繞過畫面的請求由後端拒絕）                                                                                                             |
| 欄位被遮蔽   | 區塊沒有遮蔽欄位：Google Email 後端回完整字串，照 prototype 顯示（既有行為）；遮蔽只發生在 Email 列與通知信，不在本區塊。平台沒記下 Email 時不是遮蔽，是未記錄，顯示「已連結」而不留空白                                                                                                                    |
| 表單驗證錯誤 | 現有密碼空白時「確認並前往 Google」停用，不顯示錯誤句；送出後的錯誤只有「現有密碼錯誤」與「嘗試次數過多，請 30 分鐘後再試」（沿用 `password.wrongCurrent`、`reauth.limited`），顯示在欄位下，輸入即清                                                                                                       |
| 送出中       | 欄位、「確認並前往 Google」、「取消」原生停用，按鈕轉圈加「載入中」，無法重複送出                                                                                                                                                                                                                           |

測試集答案不外露：本區塊只有本人的連結狀態，沒有標準答案或測試集辨識資訊；骨架與錯誤訊息也不含這類資訊，錯誤橫幅不透露新 Google 帳號屬於誰。

## 低保真 wireframe

prototype 只有已連結的基本畫面（`account/profile#state-google-linked`），更換入口以下是 prototype 沒有的部分，依核可 artifact 與規格第 11、12 條。

```text
已連結、有 Email、有本地密碼：
┌ 連結 Google 帳號 ─────────────────────────┐
│ 用 Google 帳號登入這個平台                  │
│ [橫幅：錯誤或資訊，最多一個]                │
│ ✓ 已連結                  [更換 Google 帳號] │
│   iris@labelsuite.io                        │
│ 目前不提供解除連結。                        │
└─────────────────────────────────────────────┘
沒記下 Email：「✓ 已連結」同列右側放 [更換 Google 帳號]。
沒有本地密碼：無按鈕；Email 下方（沒記下時「已連結」下方）一行「設定密碼後才能更換 Google 帳號」。
展開：按鈕收起，狀態列下方出現
  現有密碼 [••••••••] 👁  ← 實作用 Lucide Eye，這裡只是示意
  為了確認是你本人，更換前請輸入現有密碼
  [確認並前往 Google] [取消]
```

## i18n 鍵

新增於 `frontend/src/lib/i18n/locales/zh-TW/profile.json` 與 `en/profile.json` 的 `google` 物件，文案與規格字面一致；沿用的鍵（`currentPassword`、`confirm`、`cancel`、`linked`、`failed`、`password.wrongCurrent`、`reauth.limited`、`error.unavailable`）不改。

| 鍵                         | zh-TW                                        | en                                                                                |
| :------------------------- | :------------------------------------------- | :-------------------------------------------------------------------------------- |
| `google.change`            | 更換 Google 帳號                             | Change Google account                                                             |
| `google.changeConfirmHint` | 為了確認是你本人，更換前請輸入現有密碼       | To confirm it's you, enter your current password before changing                  |
| `google.noPasswordHint`    | 設定密碼後才能更換 Google 帳號               | Set a password to change your Google account                                      |
| `google.changeSame`        | 沒有更換 Google 帳號，你選的是目前連結的帳號 | Your Google account was not changed. You chose the account that's already linked. |
| `google.changeFailed`      | 沒有更換 Google 帳號，請再試一次             | Your Google account was not changed. Please try again.                            |

英文的現有密碼說明沿用連結版 `To confirm it's you, enter your current password before linking`，兩個語言檔的鍵集合必須一致（i18n 一致性測試會比對）。

## 橫幅規則

| 橫幅                           | variant                               | role              | 出現時機                                                                     | 收起時機                                                         |
| :----------------------------- | :------------------------------------ | :---------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| 更換失敗（`changeFailed`）     | error（圖示 `CircleAlert`）           | `alert`，不搶焦點 | Google 側取消、驗證不通過、新帳號已連在別的帳號，回程帶 `googleChangeFailed` | 再按「更換 Google 帳號」，或離開頁面；回來、重新整理都不再出現   |
| 選到同一個（`changeSame`）     | info（圖示 `Info`，這是提示不是錯誤） | `status`          | 回程帶 `googleChangeSame`                                                    | 同上                                                             |
| 連結失敗／平台沒有回應（既有） | error                                 | `alert`           | 既有                                                                         | 既有：再點連結入口時收起；本次補：再按「更換 Google 帳號」也收起 |

同時只顯示一種（`notice` 是單一值），新的蓋掉舊的。

## 版面與控制項對照

原型視圖：`account/profile#state-google-linked`（已連結基本版面）；更換入口、無密碼提示、橫幅、展開的更換確認為 artifact 補畫的部分，來源 https://claude.ai/artifact/BugBMphmq6CyCYAhPwwQe4（Issue #953 Ready gate 留言，維護者已核可）。

| 區塊                               | 視窗寬度            | 原型視圖                                          | 畫面狀態 | 可驗證的預期                                                                                                                                                                         | 已核可例外                             |
| :--------------------------------- | :------------------ | :------------------------------------------------ | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| 已連結（有 Email、有本地密碼）     | 桌面 1470           | `account/profile#state-google-linked`             | 已載入   | 「更換 Google 帳號」與 Google Email 同一個區塊、在狀態列右側靠右；「已連結」與 Email 仍在左側上下兩行；「目前不提供解除連結。」在其下                                                | 更換按鈕為 artifact 新增，prototype 無 |
| 已連結（有 Email、有本地密碼）     | 手機 390            | 同上                                              | 已載入   | 按鈕不被截斷，名稱完整可讀；Email 過長時在字元間換行不撐出卡片；按鈕在狀態列內不與 Email 重疊                                                                                        | 同上                                   |
| 已連結（沒記下 Email、有本地密碼） | 桌面 1470           | 同上                                              | 已載入   | 按鈕與「已連結」同一列靠右，沒有空白行或「無資料」字樣                                                                                                                               | 同上                                   |
| 已連結（沒有本地密碼）             | 桌面 1470／手機 390 | 同上                                              | 已載入   | 沒有任何按鈕；一行提示在 Google Email 下方（沒記下 Email 時在「已連結」下方），字級與顏色同輔助說明；提示不是連結也不可 Tab 聚焦                                                     | 提示為 artifact 新增                   |
| 展開的更換確認                     | 桌面 1470           | `account/profile#state-default`（連結流程展開版） | 已展開   | 「更換 Google 帳號」按鈕隱藏；現有密碼欄、說明「為了確認是你本人，更換前請輸入現有密碼」、下方「確認並前往 Google」與「取消」由左到右同一列；現有密碼空白時「確認並前往 Google」停用 | 說明文字與連結版不同，依規格第 11 條   |
| 展開的更換確認                     | 手機 390            | 同上                                              | 已展開   | 兩個按鈕上下堆疊、各自滿寬；欄位滿寬                                                                                                                                                 | 同上                                   |
| 區塊最上方橫幅                     | 桌面 1470／手機 390 | artifact                                          | 回程後   | 橫幅在區塊標題與說明之下、狀態列之上；錯誤橫幅為錯誤色、同意說明為資訊色，兩者不同時出現；重新整理後都消失                                                                           | 資訊橫幅為 artifact 新增               |

## 元件與 design token

只用 `tokens.css` 的語意 token，經 Tailwind 的語意類別對應；不寫色碼、不自訂間距，不新增 token。

| 用途                               | 語意 token（類別）                                                                     |
| :--------------------------------- | :------------------------------------------------------------------------------------- |
| 更換按鈕文字                       | `text-primary`（與 Email 列「變更」同款，ghost sm 按鈕，`--radius-sm`）                |
| 無密碼提示、Google Email、說明文字 | `text-muted-foreground`，字級 `--text-label`／`--text-caption`                         |
| 狀態列勾選圖示                     | `text-success`（既有）                                                                 |
| 錯誤橫幅                           | `--color-error`、`--color-error-bg`、`--color-error-border`（`Alert variant="error"`） |
| 資訊橫幅                           | `--color-info`、`--color-info-bg`、`--color-info-border`（`Alert variant="info"`）     |
| 區塊內間距、圓角                   | `--space-sm`、`--space-md`、`--space-lg`、`--radius-md`、`--radius-lg`                 |

圖示一律 Lucide：`Check`、`CircleAlert`、`Info`、`LoaderCircle`、現有密碼欄的眼睛由 `PasswordInput` 內含；沒有 emoji 與自畫 SVG。

## 響應式與 a11y

- 斷點：桌面 min-width 768px、手機 max-width 767px（brand.md）；按鈕群組手機堆疊、桌面並排，沿用既有 `md:` 規則。
- 鍵盤：「更換 Google 帳號」是真正的 `button`，在 Tab 順序，Enter／Space 開啟。焦點行為照抄現有連結流程（已讀 `google-link-confirmation.tsx`、`use-google-link.ts`、`google-link-section.tsx`）：整個區塊沒有 `autoFocus`、沒有 ref、沒有任何程式移動焦點。按入口後入口按鈕（更換版為「更換 Google 帳號」）被表單取代而卸載，焦點不主動移到現有密碼欄，使用者以 Tab 前往；「取消」後表單卸載、入口按鈕重新出現，也不還原焦點；橫幅出現時不搶焦點（`role="alert"`／`status` 由讀屏朗讀）。更換版不得多做焦點管理，以免與連結版不一致。
- 名稱與標籤：欄位有 `Label`「現有密碼」，說明以 `aria-describedby` 關聯，錯誤句也關聯並設 `aria-invalid`；眼睛切換鈕名稱帶欄名（沿用）。
- 無密碼提示是純文字，螢幕閱讀器依閱讀順序讀到；不用 `title` 或只靠顏色表達。
- 橫幅：錯誤用 `role="alert"`、同意說明用 `role="status"`，皆不搶焦點，不使用 emoji；送出中的按鈕名稱為「載入中」。
- 對比：全部使用語意 token，兩種主題的對比由 tokens.css 保證，不另寫色碼。

## 待決問題

無。更換的操作名、回程分流（`change.` 前綴）、router state 鍵名已與 api-contract.md 對齊。

已定案：

- 「目前不提供解除連結。」保留不變（維護者核可的 artifact 第 7 節，Ready gate 2026-12-07）。
- 展開更換確認時隱藏「更換 Google 帳號」按鈕（artifact 第 2 節）。
- 焦點行為照抄連結流程，見「響應式與 a11y」第一條。
