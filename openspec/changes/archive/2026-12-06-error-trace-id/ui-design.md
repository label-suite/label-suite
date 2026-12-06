# UI Design

這次的畫面變更只有一件事：受影響的 23 處通用錯誤，在說明下方多一行「追蹤碼：{traceId}」與「複製」按鈕。版面、說明句、出現與消失的時機都照各頁原規格，不重新設計。

- **依據**：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」與「……沒有追蹤碼」兩列、§邊界情況「按『複製』時瀏覽器不允許寫入剪貼簿」、驗收 07-01-S74～S77、§已確認決議 Q25、Q26（PR #947，分支 `docs/error-trace-id-spec`，尚未合併）；維護者 2026-12-06 核可的提案畫面（[artifact](https://claude.ai/artifact/GSTgDLEobhhaC6ZaLnbTCE)，Issue #941 2026-12-06 檢查點留言）；api-agent-rules A7
- **已定的判斷**（主 session 依常設授權決定，見 system-analysis 待決 2–4）：T1 觸發條件不限 5xx，只看「畫面顯示的是通用錯誤」且「`ApiError.traceId` 不是 `null`」；T2 剪貼簿不允許時改為選取追蹤碼文字，按鈕字維持「複製」；T3 同一畫面兩個請求一起失敗時只顯示讓畫面進入錯誤狀態的那一個（個人設定頁整頁載入取個人資料那一個請求）；版面（2026-12-06，驗收發現 480px 帳號卡放不下「追蹤碼：」加 36 字元 UUID、間距與 `xs` 按鈕後決定）：「複製」永遠不換列，固定在這一行的最右端、不縮小；文字段（「追蹤碼：」加追蹤碼）佔其餘寬度、可縮到 0，空間不夠時追蹤碼在文字段內於任何字元處換行
- **原型**：`design/prototype/` 沒有這個樣式，也沒有任何 5xx 錯誤的視圖；本文件只指出它放在既有錯誤呈現的哪個位置，畫面以核可的 artifact 為準。`design/prototype/` 不改
- **設計系統**：`design/system/` 沒有追蹤碼或複製按鈕的元件規格；`design-gaps.md` 沒有相關條目（已查 G-07 Alert Banner、G-08 Toast 焦點、G-28 帳號頁元件分裂，都與本次無關），所以 `TraceIdLine` 是「設計系統無」的新建元件

## 頁面與路由

本次不新增、不改任何路由，進入方式、離開與返回都照原樣。下表只列畫面上會多出追蹤碼那一行的頁面。

| 路由                           | 頁面                                                                                              | 對應的規格                                                                                                | 需要的角色                                             |
| :----------------------------- | :------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| `/account/login`               | `LoginPage`：錯誤橫幅（第 1–4 處）                                                                | 01-01 §用 Email 與密碼登入 第 16 條、§用 Google 帳號登入；01-05 §業務流程（被帶回登入頁）；07-01 Q25、Q26 | 未登入（`PublicOnlyRoute`）                            |
| `/account/register`            | `RegisterPage`：錯誤橫幅（第 5 處）                                                               | 01-02 驗收 01-02-S14、S32；07-01 Q26                                                                      | 未登入                                                 |
| `/account/verify-email`        | `VerifyEmailPage`：錯誤橫幅與「重試」（第 6 處）                                                  | 01-02 驗收 01-02-S62、S66、S68；07-01 Q26                                                                 | 不經守門                                               |
| `/account/verify-email-change` | `VerifyEmailChangePage`：錯誤橫幅與「重試」（第 7 處）                                            | 01-04 §用驗證連結換掉 Email；07-01 Q26                                                                    | 不經守門                                               |
| `/account/forgot-password`     | `ForgotPasswordPage`：錯誤橫幅（第 8 處）                                                         | 01-03 §申請重設 第 7 條、驗收 01-03-S31；07-01 Q26                                                        | 未登入                                                 |
| `/account/reset-password`      | `ResetPasswordPage`：檢查連結的橫幅與「重試」、送出失敗的橫幅（第 9、10 處）                      | 01-03 §用連結設定新密碼；07-01 Q26                                                                        | 未登入                                                 |
| `/account/profile`             | `ProfilePage`：整頁載入失敗、通知設定載入失敗、五個區段的送出失敗、Google 連結提示（第 11–19 處） | 01-04 §已確認決議 Q9、驗收 01-04-S29、S59、S104、S127、S128、S130；07-01 Q26                              | 已登入的本人（任何系統角色）                           |
| `/admin/user-management`       | `UserManagementPage`：帳號列表與異動紀錄面板載入失敗、寫入失敗與寄信失敗的錯誤提示（第 20–23 處） | 06-01 §邀請新帳號、§異動紀錄、驗收 06-01-S27、S47；07-01 Q26                                              | 系統管理員、Seeder 管理員（`RequireSystemAdminRoute`） |
| `/dev/gallery`                 | `DevGalleryPage`：新增「追蹤碼」一節                                                              | 無 `docs/specs/` 規格；`openspec/specs/component-gallery/`                                                | 開發模式                                               |

`/account/google/callback` 沒有自己的畫面，只負責把那次失敗的追蹤碼跟著說明帶到登入頁（第 4 處）或個人設定頁（第 19 處）。

**不在本次**：儀表板載入失敗（規格 02-01，維護者裁定 D3：接上資料來源時再套）、`/dev/health`（已顯示追蹤碼，不動）、無權限與找不到的畫面（規格 07-03，不顯示追蹤碼的條文維持）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改好）

| 節                        | 異動                   | 摘要                                                                                                                                                   |
| :------------------------ | :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 前端骨架 › 單一 HTTP 邊界 | 新增一段               | 通用錯誤帶 `traceId` 時由 `components/trace-id-line.tsx` 的 `TraceIdLine` 畫那一行；沒有 `traceId` 不畫；跨畫面帶過去的值先比對 `^[A-Za-z0-9-]{8,64}$` |
| 前端骨架 › 元件展示頁     | 新增一段               | 「追蹤碼」一節（錨點 `#trace-id`）、五個樣本與 `traceIdSampleValues`                                                                                   |
| 決策紀錄                  | 新增一列（2026-12-06） | 依據與取代了什麼                                                                                                                                       |

路由表與「頁面與功能元件」表不動：沒有新路由、新頁面元件或新 operationId，各頁的功能元件只是多放一個共用元件。

## 元件樹

### 共用元件 `TraceIdLine`

設計系統無對應規格；新建，放 `frontend/src/components/trace-id-line.tsx`。它被 `features/auth`、`features/account-profile`、`features/admin` 三個 feature 共用，依 F1 與 F5 只能往下放到 `components/`；它不讀 query、不認識角色或任務，只收一個追蹤碼字串，所以不放 `features/`。放 `components/` 而不是 `components/ui/`，是因為它是組合了按鈕、文案與複製行為的元件，與 `components/blocked-screen.tsx` 同一層。

```text
TraceIdLine（traceId 為 null 或空字串時整個不畫）
├─ 文字段         「追蹤碼：」＋ 追蹤碼本身（追蹤碼包在自己的元素裡，選取時只選到它）
├─ 複製按鈕       button.md：沿用 frontend/src/components/ui/button.tsx（neutral-outline、xs）
│                  無障礙名稱固定「複製追蹤碼」；可見字「複製」／「已複製」不進無障礙樹
└─ 朗讀區         視覺隱藏的 status 區，只在複製成功的約 2 秒內放「已複製」
```

| 部分         | 規則                                                                                                                                                                                                                                                                                                                                |
| :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 文案         | `common` namespace（啟動時已預載，四個 feature 都讀得到）。繁中「追蹤碼：{traceId}」（全形冒號）、「複製」、「已複製」、無障礙名稱「複製追蹤碼」；英文「Trace ID: {traceId}」「Copy」「Copied」「Copy trace ID」。追蹤碼以文字插入、不經 HTML，不翻譯、不截短、不改大小寫                                                           |
| 文字段       | 次要文字色；字級 `--text-label`；與周圍同一字族（不改等寬字）；佔按鈕以外的全部寬度、可縮到 0，空間不夠時追蹤碼在文字段內於任何字元處換行，不出現橫向捲軸                                                                                                                                                                           |
| 複製按鈕     | `Button` 的 `neutral-outline` 變體、`xs` 尺寸，只有文字、沒有圖示（核可畫面是文字按鈕）；`type="button"`，不會送出所在的表單；固定在這一行的最右端、不縮小、永遠不換列，與文字段的第一列頂端對齊；最小寬度容得下「已複製」／「Copied」，字面變化不改按鈕寬度；不帶 `disabled`，跟著所在頁面的凍結（例如整頁不可互動時一起不可互動） |
| 成功         | 寫入剪貼簿成功 → 可見字換成「已複製」、朗讀區放「已複製」；2000ms 後兩者還原為「複製」與空白。期間再按一次：重新寫入、重新計時                                                                                                                                                                                                      |
| 剪貼簿不允許 | 寫入被拒、或瀏覽器沒有剪貼簿 API（非安全來源）→ 選取追蹤碼那一段文字，讓使用者自己按複製；可見字維持「複製」，朗讀區不放任何字（07-01 邊界情況、S77）                                                                                                                                                                               |
| 焦點         | 按下後焦點留在按鈕上，成功與失敗都不移焦點；元件出現時不搶焦點                                                                                                                                                                                                                                                                      |
| 追蹤碼換了   | 同一位置換成另一次失敗的追蹤碼時，「已複製」狀態與計時一併重設                                                                                                                                                                                                                                                                      |
| 卸載         | 清掉計時器，不在已卸載的元件上改狀態                                                                                                                                                                                                                                                                                                |

### 四種呈現怎麼放這一行

下列每一種都只多傳一個「這次失敗的追蹤碼」進去，說明句的來源與選擇規則不變（仍是 `auth`／`profile`／`admin` 自己的語言檔鍵，A8：不顯示後端 `message` 的地方照舊不顯示）。

**A. 表單錯誤橫幅（第 1–10 處）**

```text
FormErrorBanner          alert-banner.md：沿用 frontend/src/features/auth/form-error-banner.tsx（底層沿用 frontend/src/components/ui/alert.tsx 的 error 變體）
│                         新增可選的 traceId；排列由上而下：說明句 → TraceIdLine → 「重試」（有的話）
├─ 錯誤圖示              Lucide CircleAlert（既有）
└─ AlertDescription
   ├─ 說明句             既有
   ├─ TraceIdLine        新建，見上
   └─ BannerAction       button.md：沿用 frontend/src/components/ui/button.tsx（既有「重試」）
OneTimeLinkRetryPanel    alert-banner.md：沿用 frontend/src/features/auth/one-time-link-retry-panel.tsx；把 traceId 原樣轉給 FormErrorBanner（第 6、7、9 處）
```

**B. 區塊載入失敗與區塊提示（第 11、18–21 處）**

```text
Alert（error）           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx
├─ 錯誤圖示              Lucide CircleAlert（既有）
└─ AlertDescription（既有的左右兩欄，可換行）
   ├─ 左欄（新包一層，直向排列）
   │  ├─ 說明句          既有
   │  └─ TraceIdLine     新建
   └─ 「重試」           button.md：沿用 frontend/src/components/ui/button.tsx（第 11、20、21 處既有；第 18、19 處沒有）
```

套用的檔案：`frontend/src/pages/account-profile/profile-page.tsx`（第 11 處）、`frontend/src/features/account-profile/google-link/google-link-section.tsx`（第 18、19 處，只有說明是 `error.unavailable` 時；`google.failed` 不加）、`frontend/src/features/admin/user-management/user-list-load-error.tsx`（第 20 處，新增 `traceId` prop）、`frontend/src/features/admin/audit-log/audit-log-sheet.tsx`（第 21 處）。這三處「說明加重試」的 Alert 是既有的各自實作，本次不合併。

**C. 區段內錯誤訊息（第 12–17 處）**

```text
FieldMessage             input.md 的 .field-error：沿用 frontend/src/features/account-profile/field-message.tsx
│                         新增可選的 traceId；有 traceId 時外層改為一個 role="alert" 的容器，裡面是：
├─ 說明句段落            帶原本的 id（aria-describedby 指的仍只有這一句，不含追蹤碼與按鈕）
└─ TraceIdLine           新建
「重試」                 button.md：沿用 frontend/src/components/ui/button.tsx（只有第 12 處，既有，排在 FieldMessage 之下）
```

套用的檔案：`notification-preferences/notification-section.tsx`（第 12、13 處）、`profile-info-section.tsx`（第 14 處）、`password-section.tsx`（第 15 處，只有 `error.unavailable`；`password.failed` 不加）、`email-change/email-change-form.tsx`（第 16 處）、`email-change/pending-email-change-notice.tsx`（第 17 處，只有 `error.unavailable`；`emailChange.error.tooMany` 不加）。欄位層級的 `FieldMessage`（姓名、聯絡方式、頭像、Email、密碼各欄）永遠不傳 traceId。

**D. 錯誤提示（第 22、23 處）**

```text
Toast（error）           toast.md：沿用 frontend/src/components/ui/toast.tsx
│                         新增一個可選的「追蹤碼」插槽（收一個節點），畫在文字欄最後一列、補充說明之下；
│                         toast.tsx 不 import components/，由使用端把 TraceIdLine 放進插槽
├─ 錯誤圖示              Lucide CircleAlert（既有）
├─ 文字欄
│  ├─ 訊息（標題）       既有
│  ├─ 補充說明           既有
│  └─ TraceIdLine        新建
└─ 關閉鈕                既有（Lucide X）
```

`frontend/src/features/admin/user-management/user-error-notice.ts` 的提示物件多帶一個追蹤碼：只有「任何其他失敗」那一種（`unexpected`，第 22 處）與 `ACCOUNT_SETUP_MAIL_FAILED`（第 23 處）帶，其餘（Email 已存在、Seeder 保護、最後一位管理員、寫入衝突、帳號不存在、欄位驗證）不帶。`unexpected` 在不是 `ApiError`、斷線或逾時時也會出現，那時沒有追蹤碼，這一行不畫。

### 元件展示頁

```text
DevGalleryPage
└─ TraceIdSection（錨點 #trace-id，排在「無權限與找不到」與「Token 對照」之間）
   │  新建，放 frontend/src/pages/dev-gallery/trace-id-section.tsx；樣本值宣告在 variant-catalog.ts 的 traceIdSampleValues
   ├─ banner   錯誤橫幅＋TraceIdLine＋「重試」     alert-banner.md：沿用 frontend/src/components/ui/alert.tsx
   ├─ block    區塊載入失敗（左欄說明與追蹤碼、右側重試）
   ├─ field    卡片內的區段錯誤訊息                 card.md：沿用 frontend/src/components/ui/card.tsx
   ├─ toast    一顆開啟鈕，按下顯示帶追蹤碼的 error 提示   toast.md：沿用 frontend/src/components/ui/toast.tsx
   └─ longId   64 字元追蹤碼放在錯誤橫幅裡（驗換行）
```

說明句用展示頁自己的示意文字（`devGallery` 的 `traceId.*`），不借業務頁的鍵；追蹤碼是 `variant-catalog.ts` 的固定示意值（一個 UUID、一個 64 字元）。

## 資料來源

不新增請求、不改查詢參數或 URL 狀態；追蹤碼一律取自那次失敗的 `ApiError.traceId`（錯誤外層的 `traceId`，或非外層回應的 `X-Correlation-ID` 標頭，見 `frontend-api-client`）。`api-contract.md` 寫明本次無 API 變更，端點、欄位與 `backend/openapi.json` 都不變；下表的 operationId 是目前生成 hook 使用的既有 operationId。

| 區塊                                        | operationId                                                                  | 快取鍵／失效時機                                                 |
| :------------------------------------------ | :--------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| 登入頁送出（第 1 處）                       | `createSession`                                                              | 不變                                                             |
| 登入頁開始 Google 登入（第 2 處）           | `getGoogleAuthorization`                                                     | 不變                                                             |
| 登入頁檢查登入狀態、被帶回登入頁（第 3 處） | `getCurrentSession`                                                          | 不變；追蹤碼隨「被帶回」的說明一起放進既有的登出狀態說明，不另存 |
| 從 Google 回到登入頁（第 4 處）             | `createGoogleSession`（在 `/account/google/callback` 失敗）                  | 不變；追蹤碼隨說明以導覽狀態帶到登入頁，顯示前比對格式           |
| 註冊送出（第 5 處）                         | `createRegistration`                                                         | 不變                                                             |
| 註冊驗證連結落地頁（第 6 處）               | `createRegistrationVerification`                                             | 不變；按「重試」後換成新失敗的追蹤碼                             |
| 換 Email 驗證連結落地頁（第 7 處）          | `createEmailChangeVerification`                                              | 同上                                                             |
| 忘記密碼送出（第 8 處）                     | `createPasswordResetRequest`                                                 | 不變                                                             |
| 設定新密碼檢查連結（第 9 處）               | `createPasswordLinkCheck`                                                    | 同第 6 處                                                        |
| 設定新密碼送出（第 10 處）                  | `createPasswordLinkRedemption`                                               | 不變                                                             |
| 個人設定整頁載入（第 11 處）                | 個人資料的讀取（`getCurrentProfile`，與通知偏好、部署設定一起重試）          | 不變；只顯示個人資料那一個請求的追蹤碼（T3）                     |
| 通知設定載入（第 12 處）                    | `getNotificationPreferences`                                                 | 不變                                                             |
| 通知設定儲存（第 13 處）                    | `updateNotificationPreferences`                                              | 不變                                                             |
| 個人資料儲存（第 14 處）                    | `updateCurrentProfile`、`updateCurrentProfileAvatar`                         | 不變；哪一個失敗就顯示哪一個的追蹤碼                             |
| 改密碼（第 15 處）                          | `updateCurrentPassword`                                                      | 不變                                                             |
| 送出新 Email（第 16 處）                    | `createEmailChange`                                                          | 不變                                                             |
| 待驗證 Email 重新寄送（第 17 處）           | `createEmailChangeResend`                                                    | 不變                                                             |
| 連結 Google 帳號（第 18 處）                | `createGoogleLinkAuthorization`                                              | 不變                                                             |
| 從 Google 回到個人設定頁（第 19 處）        | `createGoogleLink`（在 `/account/google/callback` 失敗）                     | 不變；同第 4 處以導覽狀態帶過去                                  |
| 帳號列表（第 20 處）                        | `listUsers`                                                                  | 不變                                                             |
| 異動紀錄面板（第 21 處）                    | `listAccountChanges`                                                         | 不變                                                             |
| 帳號寫入失敗（第 22 處）                    | `createUser`、`updateUser`、`updateAccountStatus`、`createPasswordSetupMail` | 不變；成功與失敗後的失效照原規格                                 |
| 設定密碼信寄送失敗（第 23 處）              | `createUser`、`createPasswordSetupMail`                                      | 不變                                                             |

**狀態放哪裡**：追蹤碼屬於「那次失敗」，跟著既有的錯誤狀態走——查詢的錯誤在 TanStack Query 的 `error` 裡，送出的錯誤在各頁 controller 既有的錯誤狀態旁多存一個字串，不放 URL、不放全域 store；跨畫面的兩處（第 3、4、19 處）照既有的說明一起帶。「已複製」是 `TraceIdLine` 自己的 UI 狀態。不需要全域 store。

## 畫面狀態

| 狀態               | 呈現                                                                                                                                                                                                                                                                                                                                                                                |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading            | 不變。骨架、送出中的按鈕與「重試」的轉圈都不含追蹤碼那一行；重試進行中，畫面上仍是上一次失敗的說明與追蹤碼（照原規格，橫幅不收起的就留著），新結果回來才換                                                                                                                                                                                                                          |
| error              | 通用錯誤且有追蹤碼：說明下方一行「追蹤碼：{traceId}」與「複製」。通用錯誤但沒有追蹤碼（斷線、逾時、取消，或跨畫面帶來的值不合格式）：只有說明，那一行整個不出現，不留空白列也不寫「無」。非通用錯誤（欄位驗證、帳號或密碼錯誤、`google.failed`、`password.failed`、太頻繁、Email 已存在等）：照原樣，不加這一行。01-04-S104 同時送出被擋（409）顯示的是通用說明，依 T1 有追蹤碼就加 |
| empty              | 不適用，本次不碰任何空狀態                                                                                                                                                                                                                                                                                                                                                          |
| 無權限（403）      | 不變。無權限與找不到的整頁畫面不顯示追蹤碼；使用者管理頁失去權限時交給守門、不顯示提示，也就沒有這一行                                                                                                                                                                                                                                                                              |
| 欄位被遮蔽         | 不適用：追蹤碼不是被遮蔽的欄位，也沒有角色差異。沒有追蹤碼時是「這一行不存在」，不是遮蔽                                                                                                                                                                                                                                                                                            |
| 表單驗證錯誤       | 欄位層級的錯誤永遠不帶這一行                                                                                                                                                                                                                                                                                                                                                        |
| 送出中與防重複送出 | 「複製」不是送出動作，不參與防重複送出；所在頁面整頁凍結時它一起不可互動                                                                                                                                                                                                                                                                                                            |

**測試集答案不外露**：追蹤碼是每次請求隨機產生的編號，不含任務、資料集或答案；本次影響的畫面都不是標記員作答的畫面，載入骨架與錯誤訊息也沒有加入任何任務相關內容。

## 版面與控制項對照

原型沒有任何 5xx 錯誤的視圖，所以「原型視圖」一欄寫的是錯誤呈現所在的既有視圖（看位置用），加上這一行本身的依據：維護者核可的 [artifact](https://claude.ai/artifact/GSTgDLEobhhaC6ZaLnbTCE)（Issue #941 2026-12-06 檢查點留言）。斷點依 `brand.md`：桌面 `min-width: 768px`、手機 `max-width: 767px`。表中的追蹤碼以 UUID（36 字元）為準，另寫 64 字元的情況。

| 區塊                                                        | 視窗寬度            | 原型視圖                                                                                                                              | 畫面狀態                     | 可驗證的預期                                                                                                                                                                                                                                                                | 已核可例外                                                    |
| :---------------------------------------------------------- | :------------------ | :------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| A 錯誤橫幅（登入、註冊、忘記密碼、設定新密碼送出）          | 桌面 1470           | `account/login#state-field-error`、`account/register#state-field-error`（橫幅位置）；artifact                                         | 送出失敗、有追蹤碼           | 1. 追蹤碼那一行在說明句正下方、與說明句左緣對齊（都在圖示右側）<br/>2. 「複製」在追蹤碼那一行的最右端，與追蹤碼同一列；放不下時是追蹤碼在左側換行，「複製」不換到下一列<br/>3. 追蹤碼文字比說明句字小、顏色是次要文字色（灰），不是錯誤紅<br/>4. 追蹤碼完整顯示，沒有刪節號 | 追蹤碼那一行與「複製」原型沒有：artifact 核可、規格 07-01 Q26 |
| A 錯誤橫幅                                                  | 手機 390            | 同上                                                                                                                                  | 送出失敗、有追蹤碼           | 1. 橫幅不比卡片寬，頁面沒有橫向捲軸<br/>2. 「複製」固定在這一行最右端、不換列；UUID 放不下時在左側文字段內換行，不被截斷<br/>3. 64 字元追蹤碼在字元處換行，仍不出現橫向捲軸                                                                                                 | 同上                                                          |
| A 錯誤橫幅                                                  | 桌面 1470、手機 390 | 同上                                                                                                                                  | 斷線或逾時（沒有追蹤碼）     | 1. 只有說明句，沒有「追蹤碼」字樣、沒有「複製」<br/>2. 說明句下方沒有多出的空白列                                                                                                                                                                                           | 無                                                            |
| A 錯誤橫幅＋「重試」（驗證連結兩頁、設定新密碼檢查連結）    | 桌面 1470           | `account/verify-email#proto-valid`、`account/reset-password#proto-valid`（卡片位置）；artifact                                        | 檢查沒有回應、有追蹤碼       | 1. 由上而下：說明句 → 追蹤碼那一行 → 「重試」<br/>2. 「重試」仍是既有的小型次要按鈕，位置在追蹤碼那一行之下、靠左<br/>3. 按「重試」時焦點移到橫幅（照原樣），重試中「複製」仍可按                                                                                           | 同第一列                                                      |
| A 錯誤橫幅＋「重試」                                        | 手機 390            | 同上                                                                                                                                  | 同上                         | 1. 三者仍直向排列，「重試」不與「複製」擠在同一列<br/>2. 沒有橫向捲軸                                                                                                                                                                                                       | 同第一列                                                      |
| B 區塊載入失敗（個人設定整頁、帳號列表、異動紀錄面板）      | 桌面 1470           | `account/profile#state-default`、`admin/user-management#state-default`、`admin/user-management#modal-audit-log`（區塊位置）；artifact | 載入失敗、有追蹤碼           | 1. 說明句與追蹤碼那一行在左側上下排列，「重試」在同一個橫幅的右側<br/>2. 「重試」與左側那一組垂直置中<br/>3. 追蹤碼那一行左緣與說明句對齊                                                                                                                                   | 同第一列                                                      |
| B 區塊載入失敗                                              | 手機 390            | 同上                                                                                                                                  | 載入失敗、有追蹤碼           | 1. 寬度不夠時「重試」換到左側那一組之下（照既有換行），不與追蹤碼重疊<br/>2. 「複製」固定在追蹤碼那一行最右端、不換列，追蹤碼在左側換行；沒有橫向捲軸<br/>3. 異動紀錄面板在手機從底部升起時，橫幅不超出面板寬度                                                             | 同第一列                                                      |
| B Google 連結提示（個人設定）                               | 桌面 1470、手機 390 | `account/profile#state-default`（Google 區段位置）；artifact                                                                          | 連結失敗為通用說明、有追蹤碼 | 1. 追蹤碼那一行在說明句正下方，沒有「重試」<br/>2. 說明是「Google 帳號沒有通過」那一種時，沒有追蹤碼那一行                                                                                                                                                                  | 同第一列；第 18、19 處 Google 那一側的狀態另見 G-59，不屬本次 |
| C 區段錯誤訊息（通知設定、個人資料、密碼、Email、重新寄送） | 桌面 1470           | `account/profile#state-default`（各區段位置）；artifact                                                                               | 送出失敗、有追蹤碼           | 1. 紅色說明句下方是灰色的追蹤碼那一行，再下方才是區段的送出按鈕列<br/>2. 「複製」在追蹤碼那一行的最右端（區段內容寬度的右緣），與追蹤碼同一列<br/>3. 區段送出按鈕仍靠右，位置不因這一行改變（只是往下移）<br/>4. 欄位下方的欄位錯誤沒有追蹤碼那一行                         | 同第一列                                                      |
| C 區段錯誤訊息                                              | 手機 390            | 同上                                                                                                                                  | 送出失敗、有追蹤碼           | 1. 追蹤碼那一行不超出卡片內距，沒有橫向捲軸<br/>2. 「複製」固定在這一行最右端、不換列，追蹤碼在左側換行<br/>3. 通知設定載入失敗時由上而下：說明句 → 追蹤碼那一行 → 「重試」                                                                                                 | 同第一列                                                      |
| D 錯誤提示（使用者管理寫入失敗、寄信失敗）                  | 桌面 1470           | `admin/user-management#toast-action`（提示位置與寬度）；artifact                                                                      | 寫入失敗、有追蹤碼           | 1. 追蹤碼那一行是提示文字欄的最後一列，在補充說明之下<br/>2. 「複製」在文字欄這一行的最右端，關閉鈕仍在提示右上、在「複製」之外<br/>3. 提示寬度不變（同既有上限），不自動消失                                                                                               | 同第一列                                                      |
| D 錯誤提示                                                  | 手機 390            | 同上                                                                                                                                  | 寫入失敗、有追蹤碼           | 1. 提示寬度是視窗寬減兩側留白，追蹤碼在提示內換行，不撐寬提示<br/>2. 「複製」固定在文字欄這一行的最右端、不換列，在關閉鈕左側、不跑到關閉鈕下方；追蹤碼在左側換行<br/>3. 用滑鼠或手指拖曳選取追蹤碼文字時，提示不被滑動關掉                                                 | 同第一列                                                      |
| 複製按鈕（所有區塊）                                        | 桌面 1470           | artifact                                                                                                                              | 按「複製」成功               | 1. 按鈕字變「已複製」，約 2 秒後變回「複製」<br/>2. 「複製」與「已複製」的按鈕寬度相同，追蹤碼文字不重新換行或跳動<br/>3. 焦點留在按鈕上，外框看得到                                                                                                                        | 同第一列                                                      |
| 複製按鈕（所有區塊）                                        | 桌面 1470           | 規格 07-01 邊界情況、S77                                                                                                              | 剪貼簿不允許                 | 1. 追蹤碼文字（只有追蹤碼，不含「追蹤碼：」）呈選取狀態<br/>2. 按鈕字維持「複製」                                                                                                                                                                                           | 無                                                            |
| 元件展示頁「追蹤碼」一節                                    | 桌面 1470、手機 390 | 無原型（開發用頁面）                                                                                                                  | 已載入                       | 1. 五個樣本都在，各帶 `data-gallery-item="trace-id-line:context:<值>"`<br/>2. 長追蹤碼樣本在手機寬度換行、不出現橫向捲軸<br/>3. 錯誤提示樣本按開啟鈕後出現在畫面下方置中                                                                                                    | 無                                                            |

## 元件與 design token

| 用途                                   | 語意 token（`tokens.css`）                       | 經 `styles/theme.css` 的對照                             |
| :------------------------------------- | :----------------------------------------------- | :------------------------------------------------------- |
| 追蹤碼那一行的文字色                   | `--color-ink-muted`                              | `muted-foreground`                                       |
| 追蹤碼那一行的字級                     | `--text-label`                                   | 直接用 token                                             |
| 「追蹤碼」與「複製」之間的水平間距     | `--space-sm`                                     | 直接用 token                                             |
| 在區段錯誤訊息裡，說明句與這一行的間距 | `--space-xs`                                     | 直接用 token                                             |
| 複製按鈕的框線、底色、文字             | `--color-border`、`--color-white`、`--color-ink` | `border`、`card`、`foreground`（`neutral-outline` 既有） |
| 複製按鈕的焦點外框                     | `--color-primary`                                | `ring`（`Button` 既有）                                  |
| 複製按鈕的尺寸與字                     | 30px 高、`--text-label`（`xs` 既有）             | 沿用 `Button` 的 `xs`                                    |
| 橫幅、區塊提示、錯誤提示的底色與框線   | `--color-error-bg`、`--color-error-border`       | 既有，不變                                               |
| 區段錯誤訊息的說明句                   | `--color-error`                                  | 既有，不變                                               |
| 錯誤提示的寬度、陰影、層級             | `--shadow-md`、`--z-toast`；寬度沿用既有字面值   | 既有，不變                                               |

- **對比**：`--color-ink-muted` 是 tokens.css 標明 WCAG AA 的次要文字色；在 `--color-white` 上約 5.4:1，在錯誤底色 `--color-error-bg` 上淺色約 4.9:1、深色約 6.8:1（以 tokens.css 兩組值計），都過 4.5:1。不需要新 token
- **圖示**：本次不加圖示；複製按鈕只有文字。既有的錯誤圖示 `CircleAlert`、關閉圖示 `X`、重試圖示 `RefreshCw` 都是 Lucide，不變
- **主題**：只經語意對照，淺色與深色都由 tokens.css 決定，不依賴某一套主題

### 響應式

- 這一行本身沒有斷點規則：任何寬度都是同一種排列——「複製」固定在最右端、永遠不換列，文字段佔其餘寬度，放不下時追蹤碼在文字段內於字元處換行
- 所在容器的寬度與換行都照既有：帳號頁卡片 480px、個人設定內容最大 1280px、錯誤提示 `min(384px, 100vw − 32px)`
- 任何寬度都不出現橫向捲軸、不截斷追蹤碼

### 無障礙

- **出現時的朗讀**：這一行放在既有的 `role="alert"`（橫幅、區塊提示、區段錯誤訊息）裡，與說明句一起被朗讀，不另外搶焦點。錯誤提示由 Radix Toast 朗讀，朗讀內容是訊息、補充說明與「追蹤碼：…」；複製按鈕的字不列入提示的朗讀內容
- **按鈕名稱**：無障礙名稱固定「複製追蹤碼」／「Copy trace ID」，包含可見字「複製」／「Copy」（WCAG 2.5.3）；可見字的「複製」「已複製」不進無障礙樹，所以它的變化不會讓外層的 alert 或提示整段重念
- **已複製的朗讀**：由這一行自己的視覺隱藏 status 區（polite）念一次「已複製」；它是外層 alert 裡最近的那一個 live region，所以只念這兩個字
- **鍵盤**：複製按鈕在 Tab 順序裡，位置在說明句之後、「重試」與關閉鈕之前；Enter／Space 觸發。錯誤提示照既有，F8 可把焦點移到提示區，再 Tab 到「複製」與關閉鈕
- **剪貼簿不允許**：選取追蹤碼後焦點仍在按鈕上，使用者直接按系統的複製快捷鍵即可；螢幕閱讀器使用者沒有額外朗讀（見待決問題 1）
- **語言**：四句文案與無障礙名稱都有中英兩份，隨介面語言切換

## 待決問題

| #   | 問題                                                                                                                                                             | 建議                                                                                   | 影響                                                              |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 1   | 剪貼簿不允許時，07-01 §邊界情況 與 S77 只定「選取追蹤碼文字、按鈕字維持『複製』」，沒有給螢幕閱讀器使用者的回饋字面；依規則不自行發明文案                        | 維持規格：不加朗讀。追蹤碼本身已是可讀文字，使用者聽得到、也能自行選取                 | 若要加朗讀，需要新的一句中英文案，回 07-01 改規格；不影響其他預期 |
| 2   | 第 23 處（設定密碼信寄送失敗）的提示標題是後端的訊息，不是「平台暫時沒有回應」那類通用說明；本文件依維護者核可的 23 處範圍讓它帶這一行，而不是只依 T1 的字面判斷 | 請 planner 在 delta 的 Scenario 寫明第 23 處屬於核可範圍，不必回問維護者               | `user-management` 的 delta 與測試                                 |
| 3   | 核可的 artifact 在本次規劃中無法直接開啟，以上按鈕變體（`neutral-outline`、`xs`、無圖示）與字族（不改等寬字）是依 decisions 檔的描述選定                         | frontend-developer 交付前與 artifact 對一次；artifact 若有不同，以 artifact 為準並回報 | 「元件與 design token」表與對照表中的按鈕外觀                     |
