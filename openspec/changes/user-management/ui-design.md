# UI Design

本次新增一整頁：使用者管理 `/admin/user-management`，並讓 07-01 側欄既有的「系統管理」入口第一次有真正的落點。畫面長相以 `design/prototype/pages/admin/user-management.html` 為準（已逐段讀過標記、樣式與腳本，含 `shared/audit-drawer.css`／`.js`、`shared/button.css` 的 `.mini-btn`、`shared/modal.css`、`shared/content-tabs.css`、`shared/empty-state.css`）；元件與狀態以 `design/system/pages/admin-user-management.md` 與 `design/system/components/` 為準。本頁只有系統管理員到得了，標記員碰不到，與測試集答案沒有交集（Hard Rule 6）。

## 頁面與路由

| 路由                     | 頁面                                                                | 對應的規格                                                                                                                                                                                                                                                                                                 | 需要的角色                                                       |
| :----------------------- | :------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| `/admin/user-management` | `UserManagementPage`（`frontend/src/pages/admin-user-management/`） | 規格 06-01 全頁（§存取與分頁切換、§帳號列表、§邀請新帳號〔新增帳號、重發設定密碼信〕、§編輯帳號、§停用與啟用、§異動紀錄、§資料欄位）；規格 07-01 §導覽項目與可見性「頁面另有明確指定的角色標示時以該指定為優先」、§系統管理的次選單 第 2、5 條（07-01-S08、S22、S24、S49）；規格 07-02 §頁籤的標題 第 2 條 | 系統角色為系統管理員（含 Seeder 管理員）；不需要任何任務成員身分 |

### prototype 對照

| 畫面區塊                                                                              | prototype 來源                                                             | 視圖 ID（`design/system/handoff/manifest.json`）                                                             | 規格                                                                       |
| :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------- |
| 頁首、分頁、搜尋與篩選列、帳號表格、分頁器                                            | `user-management.html:276`–`:452`                                          | `admin/user-management#state-default`                                                                        | 06-01 §存取與分頁切換、§帳號列表、§資料欄位；S01、S09～S17、S44、S50       |
| 篩不到的空狀態                                                                        | `:454`–`:469`                                                              | `admin/user-management#state-filtered-empty`                                                                 | 06-01 §帳號列表 第 4、5 條；S11                                            |
| 新增使用者對話框                                                                      | `:477`–`:525`                                                              | `admin/user-management#modal-invite`                                                                         | 06-01 §新增帳號；S18、S20～S27、S48                                        |
| 編輯使用者對話框                                                                      | `:530`–`:576`                                                              | `admin/user-management#modal-edit`                                                                           | 06-01 §編輯帳號；S20、S30～S34                                             |
| 停用確認視窗、啟用與停用後的提示                                                      | `:581`–`:612`、`:619`–`:639`                                               | `admin/user-management#toast-action`                                                                         | 06-01 §停用與啟用；S35～S43                                                |
| 異動紀錄面板                                                                          | `shared/audit-drawer.js:36`、`user-management.html:1376`–`:1456`           | `admin/user-management#modal-audit-log`                                                                      | 06-01 §異動紀錄；S51～S58                                                  |
| 重發設定密碼信、寄不出去的提示                                                        | `:1089`–`:1100`、`:1338`–`:1355`                                           | 無獨立視圖（`#state-default` 列上的按鈕）                                                                    | 06-01 §重發設定密碼信；S44～S47、S49                                       |
| 側欄的系統管理項、次選單、使用者晶片                                                  | `shared/sidebar.js`                                                        | `shared/app-shell#state-admin-submenu-open`、`#state-sidebar-collapsed`、`#state-mobile`、`#state-user-chip` | 07-01-S08、S22、S24、S49                                                   |
| 沒有設定寄信服務的告知、「信未寄出」標記、「Email 已存在」、Seeder 管理員停用鈕說明   | prototype 沒有（G-60）或字面不同                                           | Ready gate 核可的 artifact <https://claude.ai/artifact/D7xHcY2oonPD34L9mYE9R8>（#728 2026-12-04 留言）       | S26、S38、S48～S50；見 [§已核可例外](#已核可例外)                          |
| 系統角色的顯示名稱、新增時角色沒有預設、驗證訊息與搜尋提示的「Email」、重發成功的字面 | prototype 字面不同（`:304`–`:305`、`:506`–`:508`、`:657`、`:704`、`:706`） | clarification Q4（維護者 2026-12-04）：照規格                                                                | S12、S21～S23、S32、S45、§資料欄位；見 [§已核可例外](#已核可例外) E-6～E-9 |
| 列表與異動紀錄的載入中、讀取失敗                                                      | prototype 沒有                                                             | 無；本文件畫低保真 wireframe（[§畫面狀態](#畫面狀態)）                                                       | F8；clarification 技術預設 UI-9（沿用既有句子）                            |

### 進入、離開與返回

依 `docs/specs/06-admin/index.mdx` §Logic Flow，沒有自行推導的連線：

| 方向                                 | 怎麼走                                                                                                                                                                                                         | Logic Flow                                |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------- |
| 進入                                 | 側欄點「系統管理」（桌機未收合時展開次選單再點「使用者管理」；手機或已收合時直接進入）、或直接開網址                                                                                                           | 分段一第 2、6 條 X3 → D1 → D2 → P1        |
| 未登入                               | 守門以取代的方式導向登入頁                                                                                                                                                                                     | 分段一第 3 條 D1 否 → X1                  |
| 平台成員                             | `RequireSystemAdminRoute` 以取代的方式導向儀表板，不帶擋下說明，頁面不掛載、不送帳號請求                                                                                                                       | 分段一第 5 條 D2 否 → X2                  |
| 中途被降級或停用                     | 下一次讀取或送出被拒（`403`）→ 使登入狀態查詢失效、重查；降級者被守門帶回儀表板，停用者被帶回登入頁                                                                                                            | 分段二第 3 條 P1 → X2；01-05 安全事件撤銷 |
| 切到角色設定                         | 點「角色設定」分頁 → 角色設定的位址（`ROLE_SETTINGS_HREF`）。06-02（#729）落地前那個位址沒有註冊，依「其他路徑」經 `/` 落到儀表板，與側欄次選單的「角色設定」現況一致；S02 的驗收移交 #729（clarification Q3） | 分段二第 1 條 P1 → P2                     |
| 停用的是自己                         | 確認視窗點「停用」成功 → 清掉登入狀態與所有查詢快取、以取代的方式前往登入頁，不回列表                                                                                                                          | 分段四第 1 條 P1 → X1                     |
| 改了自己的 Email                     | 編輯儲存成功且回應 `thisDeviceSignedOut` 為真 → 同上，清掉登入狀態與所有查詢快取、以取代的方式前往登入頁（clarification Q8，同 01-05「管理員改 Email 所有裝置重新登入」）                                      | 分段二第 3 條 P1 → X1；01-05 安全事件撤銷 |
| 把自己降為平台成員                   | 編輯儲存成功（顯示「帳號資訊已更新」）→ 列表重查得到 `403` → 依 [§畫面狀態](#畫面狀態) 的無權限處理，守門把人帶回儀表板（clarification Q8）                                                                    | 分段二第 3 條 P1 → X2                     |
| 新增、編輯、停用、啟用、重發、看紀錄 | 都停在本頁（對話框、確認視窗、側邊面板都不進網址）                                                                                                                                                             | 同頁操作，不是連線                        |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改好）

| 節              | 異動                 | 摘要                                                                                                                                                                                                |
| :-------------- | :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由           | 新增一列、改開頭一句 | `/admin/user-management` → `UserManagementPage`，包在 `RequireAuthRoute`、外殼與 `RequireSystemAdminRoute` 裡；`handle` 宣告與網址參數；對到規格 06-01、07-01、07-02 與系統管理模組 Logic Flow 節點 |
| §頁面與功能元件 | 新增一列             | `UserManagementPage` 的功能元件（`features/admin/user-management/`、`features/admin/audit-log/`）、預期的 hooks 與失效關係、namespace `admin`                                                       |
| §登入狀態與守門 | 新增一列             | `RequireSystemAdminRoute`（`features/auth/route-guards.tsx`）                                                                                                                                       |
| §元件展示頁     | 改原語清單           | 加 `content-tabs`、`data-table`、`list-toolbar`、`pagination`、`sheet`；`button` 加 `xs` 與四種淡色變體；`toast` 可帶補充說明                                                                       |
| §已知限制       | 改三列               | 側欄落點頁與工作頁籤兩列拿掉 06-01；受邀者連結無人產生那一列改寫成只剩「檢查前的文案」                                                                                                              |
| §決策紀錄       | 新增一列             | 2026-12-04 本次異動與理由                                                                                                                                                                           |

## 元件樹

feature 歸屬依 F1 與 `scripts/check-component-reuse.mjs` 的 `SCREEN_FEATURE`：原型模組 `admin` → `features/admin/`。共用與否依 F5 與 `design/system/screen-inventory.md` 的「元件 → 畫面」表：用到的產品畫面分屬一個以上 feature 的放 `frontend/src/components/ui/`（沒有業務的原語）。新建的原語要回頭補 `design/system/components/<元件>.md` 的「程式實作」與 `screen-inventory.md` 的同一欄，否則 `check-component-reuse.mjs` 失敗（列為實作工作，不是本文件改）。

```text
UserManagementPage（pages/admin-user-management/user-management-page.tsx）
│  讀網址參數、向 features/auth 取目前登入者與「登出後清除」、向 features/app-shell 取 showToast，以 props 傳給 features/admin
├─ RequireSystemAdminRoute     設計系統無（守門，不是畫面元件）：新建，放 frontend/src/features/auth/route-guards.tsx
├─ UserManagementHeader        設計系統無（頁首比照 ProfileHeader、DashboardHeader 的寫法，F5 尚不抽共用）：新建，放 frontend/src/features/admin/user-management/user-management-header.tsx
├─ AdminTabs                   content-tabs.md：新建原語，放 frontend/src/components/ui/content-tabs.tsx；本頁的包裝放 frontend/src/features/admin/admin-tabs.tsx（06-02 也用，留在 feature 根）
│  ├─ 「使用者管理」分頁（目前分頁）
│  └─ 「角色設定」分頁            連到 lib/route-paths 的 ROLE_SETTINGS_HREF（clarification Q3；#729 前落到儀表板）
├─ UserListToolbar             list-toolbar.md：新建原語，放 frontend/src/components/ui/list-toolbar.tsx；本頁組合放 frontend/src/features/admin/user-management/user-list-toolbar.tsx
│  ├─ 搜尋框                     input.md：沿用 frontend/src/components/ui/input.tsx（前置 Lucide Search，aria-label「搜尋使用者」）
│  ├─ 角色篩選、狀態篩選          input.md 的 select 形態：設計系統無獨立的 Select 規格；用原生 select 加 input.tsx 的外框樣式，放在 list-toolbar.tsx 內（不另建 shadcn Select）
│  └─ 「新增使用者」主要按鈕       button.md：沿用 frontend/src/components/ui/button.tsx（variant default，前置 Lucide UserPlus）
├─ UserTable                   data-table.md：新建原語，放 frontend/src/components/ui/data-table.tsx；本頁欄位與列放 frontend/src/features/admin/user-management/user-table.tsx
│  └─ UserRow
│     ├─ 姓名（粗體）、電子郵件（次要色）、建立時間（次要色，YYYY-MM-DD，依裝置時區，經 lib/date）
│     ├─ 系統角色徽章             badge.md：沿用 frontend/src/components/ui/badge.tsx（系統管理員 variant role；平台成員 variant success，對應 prototype .badge-admin／.badge-user）；文字「平台成員」「系統管理員」（已核可例外 E-6）
│     ├─ 狀態徽章                 badge.md：沿用 badge.tsx（啟用 success、停用 neutral）
│     ├─ 「信未寄出」徽章          badge.md：沿用 badge.tsx（variant warning；已核可例外 E-3）；`title` 為 TS-11；停用中的帳號不出現（clarification Q5）
│     └─ RowActions              button.md：沿用 button.tsx，擴充 size xs（.mini-btn 高 30px）與 variant success-soft、error-soft、info-soft、neutral-outline
│        ├─ 「編輯」              size xs、variant default（.mini-btn-primary）
│        ├─ 「查看異動紀錄」       size xs、variant info-soft、只有圖示 Lucide History，aria-label 與 title「查看異動紀錄」
│        ├─ 「重發設定密碼信」     size xs、variant neutral-outline；只在 `passwordSetupPending` 為真且 `status` 為 `active` 的列出現（停用中的帳號不出現，clarification Q5）
│        └─ 「停用」或「啟用」     最右；停用 variant error-soft，啟用 variant success-soft；Seeder 管理員的「停用」為 aria-disabled 並帶說明（已核可例外 E-5）
├─ UserTableSkeleton           skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；組合放 frontend/src/features/admin/user-management/user-table-skeleton.tsx
├─ UserListLoadError           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（variant error）＋ button.tsx 的「重試」；放 frontend/src/features/admin/user-management/user-list-load-error.tsx
├─ UserListFilteredEmpty       empty-state.md：沿用 frontend/src/components/ui/empty.tsx（Lucide Users 圖示、標題、說明、「清除篩選」ghost 鈕）；放 frontend/src/features/admin/user-management/user-list-filtered-empty.tsx
├─ UserListPagination          pagination.md：新建原語，放 frontend/src/components/ui/pagination.tsx；本頁組合放 frontend/src/features/admin/user-management/user-list-pagination.tsx
│  ├─ 「共 N 筆 · 第 X / Y 頁」、每頁筆數選單（20／50／100 筆/頁）
│  └─ 上一頁（Lucide ChevronLeft）、頁碼、下一頁（Lucide ChevronRight）
├─ UserFormDialog（新增與編輯共用，mode 區分） modal.md：沿用 frontend/src/components/ui/dialog.tsx（modal.md 的「程式實作」仍寫「尚未實作」，實作時改成這個路徑）；放 frontend/src/features/admin/user-management/user-form-dialog.tsx
│  ├─ 姓名、電子郵件欄          input.md：沿用 input.tsx；label.tsx 沿用 frontend/src/components/ui/label.tsx；必填星號 aria-hidden
│  ├─ 系統角色欄                同上的原生 select 形態；新增時第一個選項是不可送出的「請選擇系統角色」並預選它，編輯時帶入目前角色、沒有這個選項（已核可例外 E-7）
│  ├─ 提示文字                  新增時才有：電子郵件下「建立帳號後將寄送設定密碼信至此信箱」、系統角色下「任務角色（標記員、審核員等）在任務詳情頁個別指派」
│  └─ 「取消」ghost、「儲存」default（前置 Lucide Save，送出中 loading）
├─ DisableUserDialog           modal.md：沿用 dialog.tsx（寬 400，標題用 --color-error）；放 frontend/src/features/admin/user-management/disable-user-dialog.tsx
│  ├─ 警告說明                  alert-banner.md：沿用 alert.tsx（variant warning，Lucide TriangleAlert）；文字 DS-01，目標是自己時 DS-02（[§文案](#文案)）
│  ├─ 「確定要停用 {姓名} 的帳號嗎？」（姓名粗體）
│  └─ 「取消」ghost、「停用」destructive（前置 Lucide Ban，送出中 loading）
├─ AuditLogSheet               sheet.md（#728 新增，prototype 是 shared/audit-drawer，G-38）：新建 shadcn/ui Sheet 原語放 frontend/src/components/ui/sheet.tsx（以既有 radix-ui Dialog 為底，桌面 side right、手機 side bottom；實作後把 sheet.md 與 screen-inventory.md 的「程式實作」改成這個路徑）；面板本身放 frontend/src/features/admin/audit-log/audit-log-sheet.tsx（06-02 也用，同一個 feature）
│  ├─ 標題「異動紀錄」、副標「目標帳號：{姓名}」、關閉鈕（Lucide X，aria-label「關閉」）
│  ├─ AuditLogEntryList         放 frontend/src/features/admin/audit-log/audit-log-entry-list.tsx
│  │  └─ 每筆：時間（等寬字，YYYY-MM-DD HH:mm，依裝置時區）、操作類型徽章（badge.tsx，AL-01～AL-06）、「操作者：{名稱}」（AL-07；`actor` 為 `null` 時 AL-08）、差異區塊（每個 `changes[]` 一行，AL-09～AL-14；重發那一筆 AL-15）
│  ├─ 骨架                     skeleton.md：沿用 skeleton.tsx
│  ├─ 讀取失敗                  alert.tsx（error）＋「重試」
│  └─ 「尚無異動紀錄」           empty-state.md 的 compact 形態：沿用 empty.tsx
└─ 提示（toast）                toast.md：沿用 frontend/src/components/ui/toast.tsx 與外殼唯一的 toast（features/app-shell/toast-store.ts），擴充一行補充說明（toast.tsx 加選用 description；ToastRequest 加選用 description）
```

- 業務元件經 `frontend/src/features/admin/index.ts` 匯出，頁面只從這裡匯入；`features/admin/` 不 import `features/auth` 或 `features/app-shell`，需要的東西由頁面以 props 傳入（比照 `features/account-profile/notice.ts` 的 `Notify`）。
- 「信未寄出」標記與停用鈕的 Seeder 說明用原生 `title`，不用 Tooltip 元件（`screen-inventory.md` 沒有列使用者管理用 Tooltip，prototype 也只用 `title`）。

## 資料來源

下表的 operationId、欄位與錯誤碼已與同一個 change 的 `api-contract.md` 對過（`AccountChangeData` 的 `action`、`changes[]`、`actor` 形狀，`status` 的 `active`／`inactive`，S53 回 `500 INTERNAL_ERROR`）；有出入時以契約為準並回頭改本節與 `frontend-routes.mdx` 的同一列。

| 區塊                     | operationId                                                                                                   | 快取鍵／失效時機                                                                                                                                                                                                                                                                                |
| :----------------------- | :------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 帳號列表、分頁器的總筆數 | `listUsers`（`GET /api/v1/users`，查詢參數 `q`、`role`、`status`、`limit`、`offset`；排序固定建立時間新到舊） | 生成的 `getListUsersQueryKey(params)`；參數變動即新鍵；下列四個 mutation 成功後使所有 `listUsers` 鍵失效                                                                                                                                                                                        |
| 新增使用者               | `createUser`（`POST /api/v1/users`）                                                                          | 成功後使 `listUsers` 失效，網址的 `offset` 清掉回第 1 頁（關鍵字與篩選保留，同 prototype `:1295`）                                                                                                                                                                                              |
| 編輯使用者               | `updateUser`（`PUT /api/v1/users/{userId}`）                                                                  | 成功後使 `listUsers` 與該帳號的 `listAccountChanges` 失效；回應 `thisDeviceSignedOut` 為真時改走「清掉登入狀態與所有快取、前往登入頁」（clarification Q8）；`409 ACCOUNT_UPDATE_CONFLICT`、`404 NOT_FOUND` 時使 `listUsers` 失效                                                                |
| 停用、啟用               | `updateAccountStatus`（`PUT /api/v1/users/{userId}/account-status`，`status` 為 `inactive`／`active`）        | 同編輯；停用自己時回應 `thisDeviceSignedOut` 為真（S42）；`409 ACCOUNT_UPDATE_CONFLICT`、`404 NOT_FOUND` 時使 `listUsers` 失效                                                                                                                                                                  |
| 重發設定密碼信           | `createPasswordSetupMail`（`POST /api/v1/users/{userId}/password-setup-mails`）                               | 生效（`setupMail` 為 `sent` 或 `not_configured`）後使 `listUsers` 與該帳號的 `listAccountChanges` 失效；`503 ACCOUNT_SETUP_MAIL_FAILED` 時不使任何查詢失效；`409 ACCOUNT_SETUP_NOT_PENDING`（含停用中的帳號，clarification Q5）與 `404 NOT_FOUND` 時使 `listUsers` 失效（那一列的重發鈕會消失） |
| 異動紀錄面板             | `listAccountChanges`（`GET /api/v1/users/{userId}/account-changes`，分頁）                                    | 生成的 `getListAccountChangesQueryKey(userId, params)`；只在面板開著時啟用；固定 `limit=100`、`offset=0` 讀一頁，面板不加分頁或「載入更多」（clarification 技術預設 T12、UI-11）                                                                                                                |
| 守門、目前登入者         | `getCurrentSession`（既有）                                                                                   | 任何上列請求回 `403 PERMISSION_DENIED` 時使它失效並重查                                                                                                                                                                                                                                         |

`getUser` 本頁不用：編輯對話框帶入的是列表那一列的值。

前端用到的欄位與錯誤碼：

- 列（`ManagedUserData`）：`id`、`name`、`email`、`role`（`user`／`super_admin`）、`status`（`active`／`inactive`）、`createdAt`（時間點，前端經 `lib/date` 依裝置時區轉成 YYYY-MM-DD）、`isSeeder`、`passwordSetupPending`（決定「重發設定密碼信」）、`setupMailUnsent`（決定「信未寄出」）。後兩個由後端推導，前端不自己組條件（F8「前端自己猜」的禁止）；推導依 clarification Q2（只用 Google 登入的帳號不算尚未設定密碼）與 Q5（停用中的帳號 `setupMailUnsent` 一律為假；`passwordSetupPending` 照實際狀態，停用中且尚未設定密碼的受邀者仍為真，見 specs/user-management 的停用受邀者情境）。「重發設定密碼信」的顯示條件是 `passwordSetupPending` 且 `status` 為 `active`，與契約的欄位說明一致。已匿名化的帳號不在列表裡（clarification Q7）。
- 列表回應：分頁外層的總筆數，用於「共 N 筆」與總頁數。
- `createUser`（`CreatedUserData`）、`createPasswordSetupMail`（`PasswordSetupMailData`）的 `setupMail`：`sent` → S18／S45 那一組提示，`not_configured` → 已核可例外 E-1／E-2。回應沒有設定密碼連結。
- 異動紀錄（`AccountChangeData`）：`occurredAt`、`action`（`created`、`updated`、`deactivated`、`activated`、`roleChanged`、`setupMailResent`）、`actor`（`id` 與目前 `name`；保留 `null` 給日後的系統事件）、`changes[]`（`field` 為 `name`、`email`、`role`、`status`，`before`、`after`；新增時 `before` 為 `null`）。不含連結、權杖、`delivery`（S52、S54）。畫面上的操作類型、欄位名稱與值一律由前端依值取語言檔，不顯示原始值（[§文案](#文案) AL-*）；操作者已匿名化時 `actor.name` 已是匿名值，照原樣顯示（clarification Q7）。
- 錯誤碼 → 畫面：`ACCOUNT_USER_EMAIL_EXISTS`（S26）、`ACCOUNT_SETUP_MAIL_FAILED`（S27、S47）、`ACCOUNT_SEEDER_PROTECTED`（S33、S38 不經頁面那一半）、`ACCOUNT_LAST_ADMIN`（S34、S40、S41）、`ACCOUNT_SETUP_NOT_PENDING`、`ACCOUNT_UPDATE_CONFLICT`、`VALIDATION_FAILED`（前端已先擋，仍要有一句）、`PERMISSION_DENIED`（`403`，見 §畫面狀態）、`AUTH_REQUIRED`（`401`，交給既有延續與守門）、`NOT_FOUND`（帳號已不存在：重查列表並提示）。S53 的紀錄寫不進去依契約回 `500 INTERNAL_ERROR`，前端分不出與其他非預期失敗的差別，共用一組。`404 NOT_FOUND` 在本頁的意思是帳號已匿名化或不存在（clarification Q7）。
- 錯誤句的分工（[api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)、api-contract §共用約定）：五個新碼的錯誤外層 `message` 是後端 i18n 目錄裡的已核可句（`ACCOUNT_USER_EMAIL_EXISTS` ER-01、`ACCOUNT_SETUP_MAIL_FAILED` ER-02、`ACCOUNT_SETUP_NOT_PENDING` ER-05、`ACCOUNT_SEEDER_PROTECTED` ER-09、`ACCOUNT_LAST_ADMIN` ER-12），後端依 `Accept-Language` 選語言；前端原樣顯示 `message`，不依碼重新翻譯、不比對文字、語言檔不複製後端句子，`code` 只用來決定流程（選哪個前端句、使哪些查詢失效、對話框留不留、是否前往登入頁）。錯誤 toast 分標題與補充說明：ER-01、ER-02、ER-05 的 `message` 當標題，補充說明是前端帶的填入 Email 或前端句（ER-03、ER-04 依新增或重發，ER-06）；Seeder 與最後一位的標題是前端依停用或降級選的句子（ER-07、ER-08；ER-10、ER-11），補充說明是 `message`（ER-09、ER-12）。`ACCOUNT_UPDATE_CONFLICT`、`INTERNAL_ERROR`（含沒有 body 的網路失敗）、`NOT_FOUND` 的後端訊息沿用全站既有句、不改，本頁不顯示它們，改用描述頁面狀態的前端句（ER-13 加 ER-14 或 ER-15；ER-16 加 ER-17），依 api-contract §共用約定。逐碼的組合見 [§提示文字](#提示文字)，每句的歸屬見 [§文案](#文案) 錯誤表的「歸屬」欄。前端語言檔只放表單驗證（FM-*）、toast 標題與補充說明中屬前端的句子、頁面狀態句與按鈕、標籤等純介面字句。

### URL 狀態

| 參數     | 值                    | 預設（不寫進網址） | 規則                                                                                  |
| :------- | :-------------------- | :----------------- | :------------------------------------------------------------------------------------ |
| `q`      | 關鍵字（去頭尾空白）  | 空                 | 輸入停頓後套用，清空即移除；改變時移除 `offset`                                       |
| `role`   | `user`、`super_admin` | 全部角色           | 其他值一律視為未設定                                                                  |
| `status` | `active`、`inactive`  | 全部狀態           | 其他值一律視為未設定；網址與 API 用同一組值，不做對照（clarification 技術預設 UI-12） |
| `limit`  | `20`、`50`、`100`     | `20`               | 其他值視為 20；改變時移除 `offset`                                                    |
| `offset` | 非負整數              | `0`                | 換頁時寫入；超過最後一頁時以最後一頁顯示                                              |

參數以取代歷史紀錄的方式寫回（同 prototype `syncUrlToListState` 的 `replaceState`），「清除篩選」移除 `q`、`role`、`status`、`offset`，保留 `limit`（prototype `clearFilters` 不動每頁筆數）。這組參數就是工作頁籤的檢視狀態（07-02，同一性為完整檢視狀態）。

## 狀態管理

| 狀態       | 放哪裡                                                                                           | 內容                                                                               |
| :--------- | :----------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------- |
| 伺服器狀態 | TanStack Query（生成的 hooks）                                                                   | 帳號列表、異動紀錄、目前登入者                                                     |
| URL 狀態   | query string（`useUserListParams`，放 `features/admin/user-management/use-user-list-params.ts`） | 上表五個參數                                                                       |
| 純 UI 狀態 | 頁面或元件的 local state                                                                         | 哪個對話框開著、對哪一列；異動紀錄面板開給哪一列；表單欄位值；搜尋框尚未套用的輸入 |

- **不需要全域 store**：所有跨元件的狀態不是伺服器資料就是網址參數；對話框與面板只屬於這一頁，頁籤切走時依 07-02 卸載，不需保留。唯一的全域東西是外殼既有的 toast 槽，沿用 `features/app-shell/toast-store.ts`。
- 搜尋框是受控輸入，顯示值存在 local state，停頓後才寫回網址；從網址還原（重新整理、切回頁籤）時以網址值為初值。
- 換頁或改篩選時保留上一次的列直到新資料回來（表格標 `aria-busy="true"`），不換成骨架，避免版面跳動；只有第一次載入用骨架。

## 互動與表單

| 互動                          | 行為                                                                                                                                                                                                                                                                                                                 |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 新增                          | 點「新增使用者」開對話框，欄位清空；焦點移到第一個欄位（姓名）。「取消」、右上關閉、Esc、點遮罩都關閉並捨棄已填（S20、§新增帳號 第 3 條）                                                                                                                                                                            |
| 編輯                          | 點列上「編輯」開對話框，帶入目前的姓名、電子郵件、系統角色；沒有帳號狀態欄（S20）。關閉方式同新增                                                                                                                                                                                                                    |
| 前端驗證（UXC-04 送出才驗證） | 姓名去頭尾空白後 1～100 字、電子郵件依 `lib/email-policy` 的形狀與 254 字上限、系統角色必選；任一不過 → 不送出、對話框保留已填、顯示錯誤提示「請填寫姓名與有效 Email」（已核可例外 E-8）。系統角色停在「請選擇系統角色」也算未填（E-7）。輸入框不設 `maxlength`，才能讓 101 字、255 字被擋下而不是被截斷（S22、S23） |
| 送出中（UXC-06）              | 「儲存」換成 loading 並停用，「取消」與關閉鈕也停用、Esc 與點遮罩不關，避免送出後結果無處落地；同一個請求在回來前不能再送                                                                                                                                                                                            |
| 送出結果                      | 成功：對話框關閉、列表重查、顯示成功提示。可預期錯誤（Email 已存在、寄不出去、保護規則擋下、驗證）與 `409 ACCOUNT_UPDATE_CONFLICT`、`500`：對話框不關、保留已填、顯示錯誤提示，焦點回到「儲存」。`404 NOT_FOUND`（帳號已不存在或已匿名化）：對話框關閉、列表重查、顯示錯誤提示（ER-16、ER-17）。`403`：見 §畫面狀態  |
| 停用                          | 列上「停用」開確認視窗（`role="alertdialog"`）；點遮罩**不關**（UXC-10），Esc 與「取消」關閉（S36、S43 停在列表）；Enter 確認（UXC-10、prototype `:1259`），所以開啟時焦點放在「停用」確認鈕（比照 UXC-10 刪除分支確認的做法），Enter 走原生按鈕行為、不另掛全域按鍵；送出中兩顆按鈕都停用                           |
| 啟用                          | 列上「啟用」直接送出，不經確認（prototype `:1357`）；送出中該鈕 loading、同列其他鈕停用                                                                                                                                                                                                                              |
| 重發                          | 列上「重發設定密碼信」直接送出，不經確認（prototype `:1338`）；送出中該鈕 loading                                                                                                                                                                                                                                    |
| 查看異動紀錄                  | 列上圖示鈕開側邊面板，焦點移入、Tab 不離開、Esc 或關閉鈕關閉後焦點回到那顆圖示鈕；點遮罩關閉                                                                                                                                                                                                                         |
| 停用自己                      | 列上自己那一列的「停用」照常可用（Seeder 管理員除外）；確認成功後清掉登入狀態與所有查詢快取、以取代的方式前往登入頁，不顯示成功提示                                                                                                                                                                                  |

### 提示文字

每一句的中英字面以 [§文案](#文案) 的編號為準，本表只寫時機、種類與用哪一句。

| 時機                                     | 種類    | 標題                                                                          | 補充說明           | 依據                                                            |
| :--------------------------------------- | :------ | :---------------------------------------------------------------------------- | :----------------- | :-------------------------------------------------------------- |
| 新增成功、信已寄出                       | success | TS-01                                                                         | TS-02              | S18；prototype `:1298`                                          |
| 新增成功、沒有寄信服務                   | info    | TS-03                                                                         | TS-04              | S48；已核可例外 E-1                                             |
| 編輯成功                                 | success | TS-05                                                                         | —                  | S30；prototype `:1322`                                          |
| 編輯成功、改了尚未設定密碼的帳號的 Email | success | TS-05                                                                         | TS-06              | clarification Q6                                                |
| 停用成功（別人）                         | success | DS-04                                                                         | DS-05              | S35；prototype `:1334`；clarification Q9                        |
| 停用成功（自己）                         | —       | 不顯示提示：清掉登入狀態後前往登入頁；登入頁也不加說明（UI-14，DS-06 不採用） | —                  | S42                                                             |
| 啟用成功                                 | success | DS-07                                                                         | {姓名}             | S37；prototype `:1363`                                          |
| 重發成功、信已寄出                       | success | TS-07                                                                         | {電子郵件}         | S45；已核可例外 E-9；prototype `:1354`                          |
| 重發成功、沒有寄信服務                   | info    | TS-08                                                                         | TS-09              | S49；已核可例外 E-2                                             |
| 欄位未填或無效                           | error   | FM-03                                                                         | —                  | S21～S23；已核可例外 E-8                                        |
| Email 已存在                             | error   | `message`（ER-01）                                                            | 填入的電子郵件     | S26；已核可例外 E-4                                             |
| 新增時寄不出去                           | error   | `message`（ER-02）                                                            | ER-03              | S27；prototype `:1281`                                          |
| 重發時寄不出去                           | error   | `message`（ER-02）                                                            | ER-04              | S47；prototype `:1344`                                          |
| 重發被擋（已可登入或停用中）             | error   | `message`（ER-05）                                                            | ER-06              | clarification Q5；`ACCOUNT_SETUP_NOT_PENDING`                   |
| 停用 Seeder 管理員（不經頁面才會遇到）   | error   | ER-07                                                                         | `message`（ER-09） | S38；`ACCOUNT_SEEDER_PROTECTED`                                 |
| 把 Seeder 管理員降為平台成員             | error   | ER-08                                                                         | `message`（ER-09） | S33；`ACCOUNT_SEEDER_PROTECTED`                                 |
| 停用最後一位啟用中的系統管理員           | error   | ER-10                                                                         | `message`（ER-12） | S40、S41；`ACCOUNT_LAST_ADMIN`                                  |
| 把最後一位啟用中的系統管理員降為平台成員 | error   | ER-11                                                                         | `message`（ER-12） | S34；`ACCOUNT_LAST_ADMIN`                                       |
| 同時有其他變更                           | error   | ER-13                                                                         | ER-14              | S41（SQLite 的後到者，技術預設 T13）；`ACCOUNT_UPDATE_CONFLICT` |
| 紀錄寫不進去、其他非預期失敗或網路失敗   | error   | ER-13                                                                         | ER-15              | S53；`INTERNAL_ERROR`                                           |
| 帳號已不存在或已匿名化                   | error   | ER-16                                                                         | ER-17              | clarification Q7；`NOT_FOUND`                                   |

所有提示都走外殼唯一的 toast（UXC-07：success 3 秒、info 5 秒、error 不自動消失）。設定密碼連結在任何提示裡都不出現（§卡控機制 第 11 條）。錯誤列寫 `message` 的格子原樣顯示後端錯誤外層的 `message`（括號內是它對應的已核可句，由後端 i18n 目錄提供，前端語言檔不另存）；其餘編號是前端語言檔的句子。Seeder 與最後一位的標題依「這次送出的是停用還是編輯」選句，後端同一個碼、同一句 `message`。`403` 不出提示，見 [§畫面狀態](#畫面狀態)。

## 畫面狀態

本頁有兩個取資料的區塊：帳號列表（含分頁器）與異動紀錄面板。

| 狀態          | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| loading       | **帳號列表**：第一次載入時，頁首、分頁、搜尋與篩選列照常畫（控制項可用），表格位置畫骨架：表頭照畫、內容 5 列骨架（每格一條與該欄內容等高的骨架，操作欄兩個小鈕大小，UXC-08），分頁器位置畫一條骨架；表格容器 `aria-busy="true"`，帶「載入中」的狀態提示給螢幕閱讀器。之後換頁或改篩選保留舊列、只標 `aria-busy`。**異動紀錄面板**：標題與副標照畫，內容 3 張紀錄卡大小的骨架                                                                                                                                                                                                                                                                           |
| error         | **帳號列表**（非 `403`、非 `401`）：表格位置換成錯誤橫幅「平台暫時沒有回應，請稍後再試。」加「重試」；工具列保留可用；按「重試」回到骨架、焦點移到骨架的狀態提示。**異動紀錄面板**：面板內同一句與「重試」，面板不自動關閉。字面沿用既有句子（clarification 技術預設 UI-9；[§文案](#文案) ST-02、ST-03）                                                                                                                                                                                                                                                                                                                                                |
| empty         | **帳號列表**：篩不到時表格與分頁器都不畫，改畫空狀態「找不到符合條件的使用者」「請嘗試清除篩選條件或使用不同的關鍵字」與「清除篩選」（UXC-09 的「篩不到」；不是錯誤，S11）。沒有任何篩選時列表至少有目前登入者自己，「首次使用的空」不會出現，不另設計。**異動紀錄面板**：「尚無異動紀錄」（compact 形態，S58）                                                                                                                                                                                                                                                                                                                                         |
| 無權限（403） | 本頁的無權限不畫無權限畫面：規格 06-01 §存取與分頁切換 第 4 條與 §卡控機制 第 2、3 條要求**導向儀表板、看不到任何帳號資料**（比 F8 的「顯示無權限說明」更嚴，以規格為準）。進頁前由 `RequireSystemAdminRoute` 擋；在頁中任何讀取或送出回 `403` → 清掉 `listUsers`、`listAccountChanges` 的快取資料、使 `getCurrentSession` 失效並重查，守門依新角色帶走（降級 → 儀表板 S06、S07；停用 → 登入頁 S35）。重查前畫面不顯示錯誤提示、不給重試；送出的那一筆維持原狀（S07）                                                                                                                                                                                   |
| 欄位被遮蔽    | 本頁對到得了的人（系統管理員）沒有遮蔽欄位：§資料欄位 的六欄全看得到，平台成員連頁面都進不來。不上畫面的是**設定密碼連結、密碼與任何登入用資料**——它們不在任何回應裡，所以沒有「遮蔽後的佔位」要畫；「設定密碼狀態」不顯示成欄位，只決定「重發設定密碼信」與「信未寄出」是否出現。若 `api-contract.md` 為異動紀錄的個資值（姓名、Email）定了遮蔽或已去識別化的回應形式，該值要顯示明確的佔位字樣，**不得顯示成空白或「—」**。依 `api-contract.md`，Email 與姓名的前後值照原值回給系統管理員、不遮蔽；已匿名化的操作者由後端回匿名值，照原樣顯示（clarification Q7）。新增那一筆的 `before` 為 `null` 不是遮蔽，以 AL-14 的「只寫改後值」呈現，不畫「—」 |
| 表單驗證錯誤  | 見 [§互動與表單](#互動與表單)：error toast，對話框不關、保留已填                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 送出中        | 送出鈕 loading 並停用；對話框其他關閉途徑停用；列上按鈕只停用正在送出的那一列                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

讀取失敗的低保真 wireframe（prototype 沒有對應畫面）：

```text
┌ 頁首：使用者管理 ／ 管理全平台帳號與系統角色指派 ──────────────┐
│ [使用者管理] 角色設定                                            │
│ [(搜尋圖示) 搜尋姓名或電子郵件…] [全部角色 v] [全部狀態 v] [新增使用者] │
│ ┌ error 橫幅 ──────────────────────────────────────────────┐ │
│ │ (錯誤圖示) 平台暫時沒有回應，請稍後再試。             [重試] │ │
│ └──────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
（括號內是 wireframe 標記，實作用 Lucide Search、ChevronDown、CircleAlert；「新增使用者」前置 Lucide UserPlus）
```

## design token 對應

| 用途                               | 語意 token                                                                                                                                          |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁面底色、卡片與表格底             | `--color-surface`、`--color-white`                                                                                                                  |
| 內容寬度與內距                     | 最大寬 1280px（brand.md 內容最大寬度）；桌面內距 `--space-lg`，手機 `--space-md`                                                                    |
| 頁首主標題                         | `--font-serif-display`、`--text-h2`、粗體、`--color-ink`（比照既有 `ProfileHeader`）                                                                |
| 頁首副標、表格次要欄、分頁資訊     | `--text-caption`、`--color-text-soft`                                                                                                               |
| 分頁（目前）文字與底線             | `--color-primary-strong`、`--color-primary`                                                                                                         |
| 控制項外框（搜尋、下拉、表單欄位） | `--color-border-control`（brand 鐵律 13）；焦點環 `--color-primary`                                                                                 |
| 表格容器、分隔線                   | `--color-border`、`--color-border-muted`、`--radius-lg`                                                                                             |
| 表頭底色與字                       | `--color-slate-50`、`--color-ink-muted`、`--text-label`                                                                                             |
| 系統管理員徽章                     | `--color-primary-soft-bg`、`--color-primary-strong`、`--color-primary-border`                                                                       |
| 平台成員徽章、啟用徽章、啟用鈕     | `--color-success-soft-bg`、`--color-success`、`--color-success-border`                                                                              |
| 停用徽章                           | `--color-slate-50`、`--color-text-soft`、`--color-border`                                                                                           |
| 「信未寄出」徽章                   | `--color-warning-bg`、`--color-warning`、`--color-warning-border`                                                                                   |
| 列上「編輯」                       | `--color-primary`、`--color-on-cta`                                                                                                                 |
| 列上「停用」                       | `--color-error-bg`、`--color-error`、`--color-error-border`                                                                                         |
| 列上「查看異動紀錄」               | `--color-info-bg`、`--color-info`、`--color-info-border`                                                                                            |
| 列上「重發設定密碼信」             | `--color-white`、`--color-ink`、`--color-border`                                                                                                    |
| 列上小按鈕的字級與圓角             | `--text-label`、`--radius-md`                                                                                                                       |
| 對話框                             | `--radius-lg`、`--z-modal`；寬 520（新增、編輯）、400（停用確認），brand.md 的 Modal 寬度                                                           |
| 停用確認標題、確認鈕               | `--color-error`；確認鈕文字 `--color-on-cta`                                                                                                        |
| 停用確認的警告橫幅                 | `--color-warning-soft-bg`、`--color-warning-soft-border`、`--color-warning`                                                                         |
| 表單欄位提示、必填星號             | `--color-text-soft`；`--color-error`                                                                                                                |
| 異動紀錄面板                       | `--color-white`、`--color-border`、`--shadow-xl`、`--z-modal`；標題 `--font-serif-display`；手機上緣圓角 `--radius-xl`                              |
| 異動紀錄時間與差異                 | `--font-mono`、`--text-label`；差異區塊底 `--color-slate-50`、框 `--color-border-muted`、`--radius-sm`                                              |
| 異動操作類型徽章                   | 新增、啟用：success 組；編輯、重發：info 組；停用：`--color-error-soft-bg`、`--color-error`、`--color-error-soft-border`；角色變更：primary-soft 組 |
| 提示（toast）                      | `--z-toast`、`--shadow-md`、`--radius-md`；四組 `--color-<語意>`／`-bg`／`-border`                                                                  |
| 動態                               | `--dur-fast`（hover、toast）、`--dur-normal` 與 `--ease-standard`（面板滑入）；`prefers-reduced-motion` 時不播                                      |

只用 `tokens.css` 已有的語意 token，沒有新增 token；元件內經 `frontend/src/styles/theme.css` 的對照層取用，不寫色碼、不自訂間距。

## 響應式與無障礙

### 斷點（brand.md：手機 ≤767px、桌面 ≥768px）

| 區塊         | 桌面                                                                 | 手機                                                                                                                                                                                             |
| :----------- | :------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁首         | 主標題與副標靠左                                                     | 同，內距縮為 `--space-md`                                                                                                                                                                        |
| 分頁         | 兩個分頁同一列靠左                                                   | 同一列，超出時可橫向捲動                                                                                                                                                                         |
| 搜尋與篩選列 | 搜尋框（最小 220、最大 360）、兩個下拉同一列，「新增使用者」推到最右 | 直向堆疊：搜尋框、角色、狀態各佔整寬；「新增使用者」保持原本寬度、靠右（prototype `user-management.html:232` 的 `align-items: stretch` 加 `:312` 的 `margin-left:auto`；維護者 2026-12-04 確認） |
| 帳號表格     | 整表顯示；寬度不夠時容器橫向捲動（表格最小寬 640）                   | 容器橫向捲動；操作欄按鈕可換行                                                                                                                                                                   |
| 分頁器       | 左：總筆數與每頁筆數；右：頁碼                                       | 換行堆疊                                                                                                                                                                                         |
| 對話框       | 置中，寬 520／400                                                    | 寬度收成視窗寬減兩側留白                                                                                                                                                                         |
| 異動紀錄面板 | 右側滑出、寬 480、全高                                               | 底部升起、整寬、高 72vh、上緣圓角                                                                                                                                                                |

### 無障礙要點

- **側欄（07-01）**：本頁 `handle` 宣告 `roleIndicator: "systemAdmin"`，使用者晶片讀作「系統管理員」，不被任務角色的「一般使用者」蓋掉（S08）；`adminSubKey: "userManagement"` 讓次選單的「使用者管理」標成目前項。手機與收合時點「系統管理」直達本頁、桌機展開次選單點「使用者管理」到本頁，都由 #720 的側欄既有行為處理，本次只提供落點（S22、S24、S49）。
- **分頁**：`role="tablist"`（aria-label「管理功能分頁」）、兩個連結 `role="tab"`、目前那個 `aria-selected="true"`（照 prototype `:285`–`:287`）；補上焦點外框（G-22、G-05）。
- **搜尋與篩選**：搜尋框 aria-label「搜尋使用者」、兩個下拉 aria-label「角色篩選」「狀態篩選」、每頁筆數 aria-label「每頁顯示」（prototype 的字面）。
- **表格**：`<table>` 帶可讀名稱「使用者列表」、表頭 `scope="col"`；橫捲容器給 `tabindex="0"` 與同一個名稱，鍵盤才捲得動（G-27）。篩選結果變動時以 `role="status"` 的隱藏文字讀出「共 N 筆」（G-08 的空狀態缺口一併補）。
- **列上按鈕**：每顆的可讀名稱要帶出是哪一列，例如「編輯 {姓名}」「查看 {姓名} 的異動紀錄」（S56 的「說明用途的名稱」；只有圖示的那顆必有 aria-label）；可見文字仍照 prototype。Seeder 管理員的「停用」用 `aria-disabled="true"` 而不是原生 `disabled`，才能被 Tab 到並讀出「Seeder 管理員不可停用」，按下不開確認視窗。
- **狀態不只靠顏色**：狀態、角色、「信未寄出」都是文字徽章。
- **對話框**：shadcn Dialog 的 `role="dialog"`／`aria-modal`／`aria-labelledby` 與焦點陷阱保留（F9）；停用確認改 `role="alertdialog"` 並 `aria-describedby` 指向警告說明；關閉後焦點回到觸發的那顆列上按鈕或「新增使用者」。
- **表單**：每欄 `<Label htmlFor>`；提示文字以 `aria-describedby` 關聯；必填星號 `aria-hidden`，必填以 `aria-required` 表達。
- **錯誤提示與對話框同時開著**：驗證、Email 已存在、寄不出去的 error toast 不自動消失，而對話框是 modal——實作要確認 toast 在對話框開著時仍讀得到、關閉鈕按得到（Radix Dialog 會把外部設成 `aria-hidden` 並擋點擊）。做不到時停下回報，不自行改成對話框內的橫幅（那是畫面差異，要走 Ready gate）。
- **異動紀錄面板**：`role="dialog"`、`aria-modal`、`aria-labelledby` 指向標題；清單 `role="list"`、每筆 `role="listitem"`；時間用 `<time datetime>`。
- **對比**：只用 `tokens.css` 的語意 token（其對比已在 tokens 處理），控制項外框用 `--color-border-control`。
- **減少動態效果**：面板滑入、toast 進場在 `prefers-reduced-motion` 時不播。

## 版面與控制項對照

驗收寬度：桌面 1470、手機 390（brand.md 斷點；另在 768 驗一次「剛好是桌面」）。原型視圖寫 `manifest.json` 的 ID；已核可例外的來源是 artifact <https://claude.ai/artifact/D7xHcY2oonPD34L9mYE9R8> 與 #728 2026-12-04 留言「Ready gate 對照紀錄」。

### 側欄與分頁（07-01）

| 斷點                  | 預期                                                                                                                                 | 原型視圖                                    |
| :-------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------ |
| 桌面 1470（側欄展開） | 點「系統管理」展開次選單恰為「使用者管理」「角色設定」；點「使用者管理」進本頁，次選單的「使用者管理」與「系統管理」同時標成目前位置 | `shared/app-shell#state-admin-submenu-open` |
| 桌面 1470（側欄收合） | 點「系統管理」直接進本頁，不展開次選單                                                                                               | `shared/app-shell#state-sidebar-collapsed`  |
| 手機 390              | 點底部列的「系統管理」直接進本頁，不展開次選單                                                                                       | `shared/app-shell#state-mobile`             |
| 桌面 1470、手機 390   | 使用者晶片的角色標示讀作「系統管理員」，即使登入者沒有任何任務角色                                                                   | `shared/app-shell#state-user-chip`          |
| 桌面 1470             | 頁首下方兩個分頁同一列靠左，「使用者管理」有底線且為目前分頁，「角色設定」在其右                                                     | `admin/user-management#state-default`       |

### 搜尋與篩選列

| 斷點      | 預期                                                                                                                                                                        | 原型視圖                                              |
| :-------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| 桌面 1470 | 搜尋框、角色下拉、狀態下拉由左至右同一列；「新增使用者」在同一列最右，與搜尋框不相鄰                                                                                        | `admin/user-management#state-default`                 |
| 桌面 1470 | 搜尋框寬度不超過 360px，提示文字為「搜尋姓名或 Email…」                                                                                                                     | 已核可例外 E-8；`admin/user-management#state-default` |
| 桌面 1470 | 角色下拉預設「全部角色」、狀態下拉預設「全部狀態」                                                                                                                          | `admin/user-management#state-default`                 |
| 桌面 1470 | 角色下拉的選項文字是「平台成員」「系統管理員」，畫面上看不到 `user`、`super_admin`；選「停用」後網址為 `status=inactive`                                                    | 已核可例外 E-6；clarification 技術預設 UI-12          |
| 手機 390  | 搜尋框、角色、狀態、「新增使用者」上下堆疊；前三者與內容區等寬，「新增使用者」保持原本寬度並靠右（維護者 2026-12-04 確認，照 prototype `user-management.html:232`、`:312`） | `admin/user-management#state-default`（視窗縮到 390） |

### 帳號表格與列操作

| 斷點      | 預期                                                                                                                | 原型視圖                                              |
| :-------- | :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------- |
| 桌面 1470 | 欄序：姓名、電子郵件、系統角色、狀態、建立時間、操作；姓名粗體、電子郵件與建立時間為次要色；建立時間格式 YYYY-MM-DD | `admin/user-management#state-default`                 |
| 桌面 1470 | 操作欄由左至右：編輯、查看異動紀錄（只有圖示）、重發設定密碼信（只在尚未設定密碼的列）、停用或啟用（永遠最右）      | `admin/user-management#state-default`                 |
| 桌面 1470 | Seeder 管理員那一列的「停用」呈停用外觀，滑鼠停留出現「Seeder 管理員不可停用」，點了不開確認視窗；同列「編輯」可用  | 已核可例外 E-5；`admin/user-management#state-default` |
| 桌面 1470 | 尚未設定密碼且部署沒有寄信服務的列，狀態徽章右側同一格多一個警示色「信未寄出」徽章；已設定密碼的列沒有              | 已核可例外 E-3                                        |
| 桌面 1470 | 系統角色欄的徽章文字是「平台成員」或「系統管理員」                                                                  | 已核可例外 E-6；`admin/user-management#state-default` |
| 桌面 1470 | 停用中、尚未設定密碼的帳號那一列沒有「重發設定密碼信」，也沒有「信未寄出」；啟用後兩者才出現                        | clarification Q5                                      |
| 手機 390  | 表格不縮欄，容器可橫向捲動看到操作欄；頁面本身不出現橫向捲軸                                                        | `admin/user-management#state-default`（視窗縮到 390） |

### 分頁器

| 斷點      | 預期                                                                                                           | 原型視圖                                              |
| :-------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| 桌面 1470 | 表格下緣同一卡片內：左側「共 N 筆 · 第 X / Y 頁」與每頁筆數選單（20／50／100 筆/頁），右側上一頁、頁碼、下一頁 | `admin/user-management#state-default`                 |
| 桌面 1470 | 在第 1 頁時「上一頁」停用；在最後一頁時「下一頁」停用；目前頁碼為實心主色                                      | `admin/user-management#state-default`                 |
| 手機 390  | 左右兩組換行成上下兩列，仍在表格卡片內                                                                         | `admin/user-management#state-default`（視窗縮到 390） |

### 篩不到的空狀態

| 斷點                | 預期                                                                                             | 原型視圖                                     |
| :------------------ | :----------------------------------------------------------------------------------------------- | :------------------------------------------- |
| 桌面 1470、手機 390 | 表格與分頁器消失，同一位置一張卡片置中顯示圖示、「找不到符合條件的使用者」、說明句與「清除篩選」 | `admin/user-management#state-filtered-empty` |
| 桌面 1470           | 點「清除篩選」後搜尋框清空、兩個下拉回到「全部」，列表回來，網址沒有 `q`、`role`、`status`       | `admin/user-management#state-filtered-empty` |

### 新增與編輯對話框

| 斷點      | 預期                                                                                                                                               | 原型視圖                                             |
| :-------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 桌面 1470 | 視窗置中、寬 520；欄位由上而下：姓名、電子郵件、系統角色，各有必填星號；沒有帳號狀態欄                                                             | `admin/user-management#modal-invite`                 |
| 桌面 1470 | 新增時系統角色選單顯示「請選擇系統角色」，不預選任何角色；不選就按「儲存」會出現「請填寫姓名與有效 Email」，對話框不關                             | 已核可例外 E-7、E-8                                  |
| 桌面 1470 | 新增時電子郵件下方有「建立帳號後將寄送設定密碼信至此信箱」、系統角色下方有「任務角色（標記員、審核員等）在任務詳情頁個別指派」；編輯時這兩行都沒有 | `admin/user-management#modal-invite`、`#modal-edit`  |
| 桌面 1470 | 底部分隔線下「取消」與「儲存」靠右並排，「儲存」在右                                                                                               | `admin/user-management#modal-invite`                 |
| 桌面 1470 | 編輯時三欄帶入該列目前的值；送出中「儲存」顯示載入且不可再按                                                                                       | `admin/user-management#modal-edit`                   |
| 手機 390  | 視窗寬度貼齊螢幕兩側留白，內容可捲動，「儲存」不被切掉                                                                                             | `admin/user-management#modal-invite`（視窗縮到 390） |

### 停用確認與提示

| 斷點                | 預期                                                                                                                                                 | 原型視圖                                                |
| :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| 桌面 1470           | 視窗寬 400，標題「停用帳號」為錯誤色；下方警示色橫幅，再下方「確定要停用 {姓名} 的帳號嗎？」，姓名粗體                                               | `admin/user-management#toast-action`                    |
| 桌面 1470           | 「取消」在左、實心錯誤色「停用」在右；點視窗外不關閉                                                                                                 | `admin/user-management#toast-action`                    |
| 桌面 1470           | 警示橫幅的文字是 DS-01，對自己那一列開啟時是 DS-02；橫幅內看不到 session、token 等字                                                                 | clarification Q9（維護者 2026-12-04 核可字面）          |
| 桌面 1470、手機 390 | 停用、啟用、編輯、新增成功後提示出現在主內容區底部置中（手機在底部導覽列上方），寬不超過 384，可手動關閉；位置照全站外殼（#725 workspace-tabs UQ-5） | 已核可例外 E-10（prototype `#toast-action` 為上方置中） |
| 桌面 1470           | 沒有寄信服務時新增或重發成功，提示為資訊色，標題與補充說明照 [§提示文字](#提示文字)，畫面上找不到任何連結                                            | 已核可例外 E-1、E-2                                     |

### 異動紀錄面板

| 斷點      | 預期                                                                                                                                                                                          | 原型視圖                                                                     |
| :-------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| 桌面 1470 | 從右側滑出、寬 480、全高，背後有半透明遮罩；標題「異動紀錄」、副標「目標帳號：{姓名}」、右上關閉鈕                                                                                            | `admin/user-management#modal-audit-log`                                      |
| 桌面 1470 | 紀錄由新到舊排列，每筆一張卡：上列左側時間、右側操作類型徽章，下方「操作者：{名稱}」與差異區塊                                                                                                | `admin/user-management#modal-audit-log`                                      |
| 桌面 1470 | 沒有紀錄時面板內只顯示虛線框的「尚無異動紀錄」，沒有錯誤字樣                                                                                                                                  | `admin/user-management#modal-audit-log`（開一個沒有紀錄的帳號）              |
| 桌面 1470 | 差異區塊每行是「欄位名稱：改前 → 改後」，欄位名稱與值是畫面用語（例「系統角色：平台成員 → 系統管理員」）；看不到 `role`、`super_admin`、`inactive` 等原始值；重發那一筆只有一句說明、沒有連結 | clarification Q9（維護者 2026-12-04 核可字面）；prototype 的原始值寫法不照做 |
| 手機 390  | 面板從底部升起、整寬、高約視窗 72%，上緣圓角                                                                                                                                                  | `admin/user-management#modal-audit-log`（視窗縮到 390）                      |

### 載入中與讀取失敗

prototype 沒有這兩個狀態，無原型視圖；預期依 [§畫面狀態](#畫面狀態) 的 wireframe，字面沿用既有句子（clarification 技術預設 UI-9）：

| 斷點      | 預期                                                                                      | 依據                     |
| :-------- | :---------------------------------------------------------------------------------------- | :----------------------- |
| 桌面 1470 | 第一次載入時頁首、分頁、工具列已畫出，表格位置是表頭加 5 列骨架，載入完成後表格高度不跳動 | 本文件 §畫面狀態；UXC-08 |
| 桌面 1470 | 讀取失敗時表格位置是錯誤橫幅與「重試」，工具列仍可操作                                    | 本文件 §畫面狀態；F8     |

### 已核可例外

依據：Ready gate artifact <https://claude.ai/artifact/D7xHcY2oonPD34L9mYE9R8>；維護者 2026-12-04 於 #728「Ready gate 對照紀錄」留言確認「全部照圖」。prototype 不改。

| #   | 與 prototype 不同之處                                       | 照做的內容                                                                                                                                                                                                             | 規格                      |
| :-- | :---------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| E-1 | prototype 沒有「沒有設定寄信服務」的新增結果（G-60）        | 新增成功且沒有寄信服務時，資訊色提示：標題「使用者已建立，設定密碼信沒有寄出」，說明「這個部署沒有設定寄信服務。設定密碼連結已寫進伺服器紀錄，請從紀錄取出後轉給對方。」；不顯示「設定密碼信寄送失敗」，畫面上沒有連結 | S48；06-01 Q9、Q11        |
| E-2 | prototype 沒有「沒有設定寄信服務」的重發結果（G-60）        | 重發生效且沒有寄信服務時，資訊色提示：標題「已產生新的設定密碼連結，信沒有寄出」，說明「這個部署沒有設定寄信服務。舊連結已失效，新連結在伺服器紀錄裡，請轉給對方。」                                                   | S49；06-01 Q9、Q11        |
| E-3 | prototype 沒有「信未寄出」標記（G-60）                      | 列上狀態徽章旁的警示色徽章「信未寄出」，只出現在尚未設定密碼、且部署沒有寄信服務的列                                                                                                                                   | S50；06-01 Q10            |
| E-4 | prototype 寫「電子郵件已存在」（`:703`）                    | 照規格「Email 已存在」                                                                                                                                                                                                 | S26                       |
| E-5 | prototype 的說明寫「Seeder 超管不可停用」（`:350`、`:694`） | 停用鈕的 `title` 與可讀名稱都是「Seeder 管理員不可停用」                                                                                                                                                               | S38；術語表 Seeder 管理員 |

E-6～E-9 的依據：clarification Q4（維護者 2026-12-04）「規格明確而 prototype 不同的四處都照規格」；prototype 不改。英文字面見 [§文案](#文案)。

| #   | 與 prototype 不同之處                                                                             | 照做的內容                                                                                                                    | 規格                                             |
| :-- | :------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| E-6 | 角色徽章、角色篩選、表單選項直接寫 `user`／`super_admin`（`:304`–`:305`、`:507`–`:508`、`:1043`） | 畫面上一律寫「平台成員」「系統管理員」（RL-01、RL-02）；網址與 API 的值仍是 `user`／`super_admin`                             | §資料欄位、S12、S32；術語表 系統角色             |
| E-7 | 新增表單的系統角色預設選 `user`（`:506`–`:508`、`:1210`），沒有未選的選項                         | 新增時第一個選項是不可送出的「請選擇系統角色」（FM-01）並預選它；停在這個選項按「儲存」視為系統角色未填。編輯表單沒有這個選項 | §資料欄位「新增時沒有預設值」、§卡控機制 第 4 條 |
| E-8 | 驗證訊息寫「請填寫姓名與有效電子郵件」（`:704`）、搜尋提示寫「搜尋姓名或電子郵件…」（`:657`）     | 照規格：「請填寫姓名與有效 Email」（FM-03）、「搜尋姓名或 Email…」（FM-02）。欄位標籤與表頭仍照 brand.md 寫「電子郵件」       | S21～S23、§帳號列表 第 1 條                      |
| E-9 | 重發成功寫「設定密碼信已重新寄出，舊連結已作廢」（`:706`）                                        | 標題照 S45「設定密碼信已寄出」（TS-07），補充說明是收件的電子郵件（照 prototype `:1354` 傳入的值）                            | S45、§重發設定密碼信 第 1 條                     |

E-10～E-13 的依據：維護者 2026-12-04 於 #728 裁定，沿用共用元件與全站外殼的既有樣式，與 prototype 的差異日後由共用元件統一處理；prototype 不改。

| #    | 與 prototype 不同之處                       | 照做的內容                                                                       | 依據                                        |
| :--- | :------------------------------------------ | :------------------------------------------------------------------------------- | :------------------------------------------ |
| E-10 | 提示在畫面上方置中（`#toast-action`）       | 照全站外殼：主內容區底部置中，手機在底部導覽列上方                               | 維護者 2026-12-04；#725 workspace-tabs UQ-5 |
| E-11 | 徽章圓角為 `--radius-sm`                    | 沿用共用 `badge.tsx` 的全圓角                                                    | 維護者 2026-12-04                           |
| E-12 | 目前頁碼與列上「編輯」用 `--color-primary`  | 沿用共用主要按鈕（`--color-primary-strong`）                                     | 維護者 2026-12-04                           |
| E-13 | Seeder 管理員那一列不可用的「停用」是淡紅色 | 沿用共用 Button 的 `aria-disabled` 灰色樣式；`title` 與可讀名稱仍是 DS-08（E-5） | 維護者 2026-12-04                           |

## 文案

依 clarification Q9：規格沒有逐字文案的地方，由 ui-ux 擬中英文稿，維護者 2026-12-04 看過 artifact（https://claude.ai/artifact/9ZPFoWX5u74kLPWoEStRVu）後確認全部照稿，UI-14～UI-17 照建議；本表即定稿，specs 的 THEN 引用這裡的編號。用語原則：使用者語言，不出現 session、token、原始欄位名或列舉值；中文用「你」；中文介面寫「電子郵件」，只有規格逐字寫「Email」的句子（E-4、E-8）例外；英文介面寫「Email」。prototype 已有的字串照 prototype 的 `en`；「新擬」是規格與 prototype 都沒有字面、由本文件起草的句子。`{姓名}`、`{電子郵件}`、`{名稱}`、`{連結}` 是插入值，不翻譯。

字句歸屬：RL-_、FM-_、DS-_、TS-_、AL-_、ST-_ 是前端語言檔的介面字句；ML-* 是後端設定密碼信的範本（`backend/app/modules/account/service/password_setup_mail.py`），前端不收；ER-* 依錯誤表的「歸屬」欄，分後端訊息與前端句（api-agent-rules A8）。DS-06 不採用（UI-14），前端與後端都不建這句。

### 角色、狀態與表單

| 編號  | 出現位置                                                 | zh-TW                  | en                           | 來源                                                                       |
| :---- | :------------------------------------------------------- | :--------------------- | :--------------------------- | :------------------------------------------------------------------------- |
| RL-01 | 角色徽章、角色篩選選項、表單選項、異動紀錄的值（`user`） | 平台成員               | Platform Member              | §資料欄位；Q4、E-6；術語表 平台成員；en 新擬                               |
| RL-02 | 同上（`super_admin`）                                    | 系統管理員             | System Admin                 | §資料欄位；Q4、E-6；術語表 系統管理員；en 沿用 `appShell.role.systemAdmin` |
| RL-03 | 狀態徽章、狀態篩選選項、異動紀錄的值（`active`）         | 啟用                   | Active                       | §帳號列表 第 3 條；prototype                                               |
| RL-04 | 同上（`inactive`）                                       | 停用                   | Disabled                     | §帳號列表 第 3 條；prototype                                               |
| FM-01 | 新增表單系統角色選單的未選項目                           | 請選擇系統角色         | Select a system role         | §資料欄位「新增時沒有預設值」；Q4、E-7；新擬                               |
| FM-02 | 搜尋框提示文字                                           | 搜尋姓名或 Email…      | Search by name or email…     | §帳號列表 第 1 條；Q4、E-8；en prototype                                   |
| FM-03 | 新增與編輯的驗證錯誤（error toast 標題）                 | 請填寫姓名與有效 Email | Enter a name and valid email | §卡控機制 第 4 條、S21～S23；Q4、E-8；en prototype                         |

### 停用與啟用

| 編號  | 出現位置                                         | zh-TW                                                                                          | en                                                                                                                                                                                             | 來源                                                                                                                       |
| :---- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| DS-01 | 停用確認視窗的警示橫幅（停用別人）               | 停用帳號後，對方會立即無法登入，所有登入中的狀態一併失效。                                     | Once this account is disabled, the person can no longer sign in and is signed out everywhere.                                                                                                  | §停用與啟用 第 1 條；Q9（取代 prototype `:686`）                                                                           |
| DS-02 | 同上，目標是自己                                 | 這是你自己的帳號。停用後你會立即登出並回到登入頁，之後要由另一位系統管理員重新啟用才能再登入。 | This is your own account. Once it is disabled, you will be signed out right away and taken to the sign-in page, and you cannot sign in again until another system administrator re-enables it. | §停用與啟用「停用的是目前登入的自己時…」、§卡控機制 第 15 條；新擬                                                         |
| DS-03 | 停用確認視窗的確認句                             | 確定要停用 {姓名} 的帳號嗎？                                                                   | Are you sure you want to disable the account of {name}?                                                                                                                                        | §停用與啟用 第 1 條；prototype                                                                                             |
| DS-04 | 停用成功（別人）的 toast 標題                    | 帳號已停用                                                                                     | Account disabled                                                                                                                                                                               | S35；prototype                                                                                                             |
| DS-05 | 停用成功（別人）的補充說明                       | {姓名} 已無法登入，所有登入中的狀態都已失效。                                                  | {name} can no longer sign in and has been signed out everywhere.                                                                                                                               | §停用與啟用 第 2 條；Q9（取代 prototype `:701`）                                                                           |
| DS-06 | 停用自己後的登入頁（**不採用**，UI-14）          | 你的帳號已停用，已經登出。                                                                     | Your account has been disabled, and you have been signed out.                                                                                                                                  | S42；新擬。維護者 2026-12-04 裁定不採用（UI-14）：登入頁不加這句，停用自己不顯示任何提示；保留本列只為留痕，前端不建這個鍵 |
| DS-07 | 啟用成功的 toast 標題（補充說明是 {姓名}）       | 帳號已重新啟用                                                                                 | Account re-enabled                                                                                                                                                                             | S37；prototype                                                                                                             |
| DS-08 | Seeder 管理員那一列「停用」的 `title` 與可讀名稱 | Seeder 管理員不可停用                                                                          | The Seeder admin cannot be disabled                                                                                                                                                            | S38；E-5；en 新擬（prototype 為 `Seeder super admin cannot be disabled`）                                                  |

### 新增、編輯與設定密碼信的提示

| 編號  | 出現位置                                                     | zh-TW                                                                                | en                                                                                                                                                       | 來源                                              |
| :---- | :----------------------------------------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| TS-01 | 新增成功的 toast 標題                                        | 使用者已建立                                                                         | User created                                                                                                                                             | S18；prototype                                    |
| TS-02 | 新增成功、信已寄出的補充說明                                 | 設定密碼信已寄出                                                                     | Password setup email sent                                                                                                                                | S18；prototype                                    |
| TS-03 | 新增成功、沒有寄信服務的 toast 標題                          | 使用者已建立，設定密碼信沒有寄出                                                     | User created, but the password setup email was not sent                                                                                                  | S48；E-1；en 新擬                                 |
| TS-04 | 同上的補充說明                                               | 這個部署沒有設定寄信服務。設定密碼連結已寫進伺服器紀錄，請從紀錄取出後轉給對方。     | This deployment has no email service set up. The password setup link has been written to the server log; get it from there and pass it on to the person. | S48；E-1；en 新擬                                 |
| TS-05 | 編輯成功的 toast 標題                                        | 帳號資訊已更新                                                                       | Account updated                                                                                                                                          | S30；prototype                                    |
| TS-06 | 編輯成功、改了尚未設定密碼且啟用中帳號的電子郵件時的補充說明 | 原本的設定密碼連結已失效。請在這一列點「重發設定密碼信」，為新的電子郵件產生新連結。 | The previous password setup link no longer works. Use “Resend invite” on this row to create a new link for the new address.                              | Q6；新擬（按鈕名照 prototype 的 `resendBtnText`） |
| TS-07 | 重發成功、信已寄出的 toast 標題（補充說明是 {電子郵件}）     | 設定密碼信已寄出                                                                     | Password setup email sent                                                                                                                                | S45；E-9；en prototype `toastPasswordSent`        |
| TS-08 | 重發成功、沒有寄信服務的 toast 標題                          | 已產生新的設定密碼連結，信沒有寄出                                                   | A new password setup link was created, but no email was sent                                                                                             | S49；E-2；en 新擬                                 |
| TS-09 | 同上的補充說明                                               | 這個部署沒有設定寄信服務。舊連結已失效，新連結在伺服器紀錄裡，請轉給對方。           | This deployment has no email service set up. The old link no longer works, and the new one is in the server log. Pass it on to the person.               | S49；E-2；en 新擬                                 |
| TS-10 | 列上「信未寄出」徽章                                         | 信未寄出                                                                             | Email not sent                                                                                                                                           | S50；E-3；en 新擬                                 |
| TS-11 | 「信未寄出」徽章的 `title`                                   | 這個部署沒有設定寄信服務，設定密碼連結在伺服器紀錄裡                                 | This deployment has no email service set up; the password setup link is in the server log                                                                | §帳號列表 最後一條、Q10；新擬                     |

### 錯誤

「歸屬」欄：**後端訊息**是錯誤外層的 `message`，寫在後端 i18n 目錄（`backend/app/i18n/{zh-TW,en}/messages.json`），前端原樣顯示、語言檔不收；**前端標題**、**前端補充**是前端語言檔的句子，依這次的操作或頁面狀態選用（api-agent-rules A8、api-contract §共用約定）。組合見 [§提示文字](#提示文字)。

| 編號  | 出現位置                                                  | zh-TW                                                                                  | en                                                                                                                                          | 來源                                                                                                          | 歸屬     |
| :---- | :-------------------------------------------------------- | :------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------ | :------- |
| ER-01 | Email 重複的 toast 標題（補充說明是填入的電子郵件）       | Email 已存在                                                                           | Email already exists                                                                                                                        | S26；E-4；`ACCOUNT_USER_EMAIL_EXISTS`（技術預設 T8）                                                          | 後端訊息 |
| ER-02 | 寄不出去的 toast 標題（新增與重發）                       | 設定密碼信寄送失敗                                                                     | Set-password email could not be sent                                                                                                        | S27、S47；prototype                                                                                           | 後端訊息 |
| ER-03 | 新增時寄不出去的補充說明                                  | 帳號未建立，請稍後再試                                                                 | The account was not created. Try again later.                                                                                               | S27；prototype                                                                                                | 前端補充 |
| ER-04 | 重發時寄不出去的補充說明                                  | 原連結仍然有效，請稍後再試                                                             | The current link still works. Try again later.                                                                                              | S47；prototype                                                                                                | 前端補充 |
| ER-05 | 重發被擋的 toast 標題                                     | 無法重發設定密碼信                                                                     | The password setup email cannot be resent                                                                                                   | Q5；`ACCOUNT_SETUP_NOT_PENDING`；新擬                                                                         | 後端訊息 |
| ER-06 | 同上的補充說明                                            | 這個帳號已經可以登入，或目前是停用狀態；停用中的帳號要先啟用才能重發。列表已重新整理。 | This account can already sign in, or it is disabled. A disabled account must be enabled before you can resend. The list has been refreshed. | Q2、Q5；新擬                                                                                                  | 前端補充 |
| ER-07 | 停用 Seeder 管理員被擋的 toast 標題                       | Seeder 管理員不可停用                                                                  | The Seeder admin cannot be disabled                                                                                                         | S38；與 DS-08 同句；`ACCOUNT_SEEDER_PROTECTED`（取代 error-codes 暫訂句）                                     | 前端標題 |
| ER-08 | 把 Seeder 管理員降為平台成員被擋的 toast 標題             | Seeder 管理員不可降為平台成員                                                          | The Seeder admin cannot be changed to Platform Member                                                                                       | S33；`ACCOUNT_SEEDER_PROTECTED`；新擬                                                                         | 前端標題 |
| ER-09 | ER-07、ER-08 的補充說明                                   | Seeder 管理員是平台部署時建立的第一位系統管理員，讓平台永遠保有一位管理者。            | The Seeder admin is the first system administrator, created when the platform was deployed, so the platform always has an administrator.    | 術語表 Seeder 管理員；新擬                                                                                    | 後端訊息 |
| ER-10 | 停用最後一位啟用中的系統管理員被擋的 toast 標題           | 無法停用這個帳號                                                                       | This account cannot be disabled                                                                                                             | S40、S41；`ACCOUNT_LAST_ADMIN`；新擬                                                                          | 前端標題 |
| ER-11 | 把最後一位啟用中的系統管理員降為平台成員被擋的 toast 標題 | 無法改為平台成員                                                                       | This account cannot be changed to Platform Member                                                                                           | S34；`ACCOUNT_LAST_ADMIN`；新擬                                                                               | 前端標題 |
| ER-12 | ER-10、ER-11 的補充說明                                   | 平台至少要保留一位啟用中的系統管理員。                                                 | The platform must keep at least one active system administrator.                                                                            | §卡控機制 第 14 條；error-codes 暫訂                                                                          | 後端訊息 |
| ER-13 | 同時有其他變更、紀錄寫不進去或其他非預期失敗的 toast 標題 | 這次的變更沒有儲存                                                                     | Your change was not saved                                                                                                                   | S41、S53；新擬                                                                                                | 前端標題 |
| ER-14 | 同時有其他變更的補充說明                                  | 同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。                         | Another change was being made at the same time. The list has been refreshed; check it and try again.                                        | 技術預設 T13；`ACCOUNT_UPDATE_CONFLICT`；新擬（全站這個碼用「平台暫時沒有回應，請稍後再試。」，本頁改用這句） | 前端補充 |
| ER-15 | 紀錄寫不進去或其他非預期失敗的補充說明                    | 平台暫時沒有回應，帳號維持原狀。請稍後再試。                                           | The platform is not responding, and the account is unchanged. Please try again later.                                                       | S53、§卡控機制 第 16 條；改寫既有的「平台暫時沒有回應，請稍後再試。」                                         | 前端補充 |
| ER-16 | 帳號已不存在或已匿名化的 toast 標題                       | 找不到這個帳號                                                                         | This account could not be found                                                                                                             | Q7；`NOT_FOUND`；新擬                                                                                         | 前端標題 |
| ER-17 | 同上的補充說明                                            | 列表已重新整理。                                                                       | The list has been refreshed.                                                                                                                | Q7；新擬                                                                                                      | 前端補充 |

### 異動紀錄面板與載入狀態

| 編號  | 出現位置                                                                | zh-TW                                  | en                                                                   | 來源                                                                         |
| :---- | :---------------------------------------------------------------------- | :------------------------------------- | :------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| AL-01 | 操作類型徽章（`action` 為 `created`）                                   | 新增                                   | Created                                                              | §異動紀錄 第 2 條；prototype                                                 |
| AL-02 | 同上（`updated`）                                                       | 編輯                                   | Edited                                                               | 同上                                                                         |
| AL-03 | 同上（`deactivated`）                                                   | 停用                                   | Disabled                                                             | 同上                                                                         |
| AL-04 | 同上（`activated`）                                                     | 啟用                                   | Enabled                                                              | 同上                                                                         |
| AL-05 | 同上（`roleChanged`）                                                   | 角色變更                               | Role Changed                                                         | 同上                                                                         |
| AL-06 | 同上（`setupMailResent`）                                               | 重發設定密碼信                         | Invite Resent                                                        | 同上                                                                         |
| AL-07 | 每筆的操作者                                                            | 操作者：{名稱}                         | By: {name}                                                           | prototype；{名稱} 是 `actor.name` 原值，已匿名化時就是後端給的匿名值（Q7）   |
| AL-08 | `actor` 為 `null` 時取代 {名稱}（06-01 不會發生，保留給日後的系統事件） | 系統                                   | System                                                               | 新擬；en 照 prototype 範例資料的 `System`                                    |
| AL-09 | 差異的欄位名稱（`field` 為 `name`）                                     | 姓名                                   | Name                                                                 | §資料欄位；prototype 表頭                                                    |
| AL-10 | 同上（`email`）                                                         | 電子郵件                               | Email                                                                | §資料欄位；prototype 表頭；brand.md                                          |
| AL-11 | 同上（`role`；值用 RL-01、RL-02）                                       | 系統角色                               | System Role                                                          | §資料欄位；prototype 表頭                                                    |
| AL-12 | 同上（`status`；值用 RL-03、RL-04）                                     | 帳號狀態                               | Account Status                                                       | §資料欄位；en 新擬                                                           |
| AL-13 | 差異一行（有改前值）                                                    | {欄位}：{改前} → {改後}                | {field}: {before} → {after}                                          | 新擬（取代 prototype 的原始值寫法）                                          |
| AL-14 | 差異一行（新增那一筆，改前為空）                                        | {欄位}：{值}                           | {field}: {value}                                                     | 新擬                                                                         |
| AL-15 | 重發那一筆的差異區塊                                                    | 已產生新的設定密碼連結，舊連結已失效。 | A new password setup link was created; the old link no longer works. | S52（內容不含連結）；新擬（取代 prototype 的 `set_password_link: reissued`） |
| AL-16 | 列上「查看異動紀錄」的可讀名稱                                          | 查看 {姓名} 的異動紀錄                 | View change history for {name}                                       | S56；新擬（以 prototype `auditBtnLabel` 加上姓名）                           |
| AL-17 | 面板標題                                                                | 異動紀錄                               | Change History                                                       | §異動紀錄 第 1 條；prototype                                                 |
| AL-18 | 面板副標                                                                | 目標帳號：{姓名}                       | Target: {name}                                                       | prototype                                                                    |
| AL-19 | 沒有紀錄                                                                | 尚無異動紀錄                           | No changes recorded                                                  | S58；prototype                                                               |
| ST-01 | 列表與面板載入中（給螢幕閱讀器的狀態提示）                              | 載入中                                 | Loading                                                              | 沿用 `profile.loading`                                                       |
| ST-02 | 列表與面板讀取失敗                                                      | 平台暫時沒有回應，請稍後再試。         | The platform is not responding. Please try again later.              | 技術預設 UI-9；沿用既有句子                                                  |
| ST-03 | 讀取失敗的重試鈕                                                        | 重試                                   | Retry                                                                | 技術預設 UI-9；沿用 `profile.retry`                                          |

### 設定密碼信（`kind=password_setup`）

結構照 `backend/app/modules/account/service/password_reset_mail.py` 與 `registration_mail.py`：一封信裡中文在前、英文在後，純文字以 `----` 分隔；HTML 版本同順序，連結做成按鈕並附「按鈕無法開啟」的備援句。插入值只有姓名與連結，都經跳脫。信裡不寫帳號狀態、系統角色或任何內部識別碼。

| 編號  | 出現位置                                        | zh-TW                                                                                                        | en                                                                                                                                                                                         | 來源                                                                                                                               |
| :---- | :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| ML-01 | 主旨（同一行雙語，中文在前）                    | 設定你的 Label Suite 密碼                                                                                    | Set up your Label Suite password                                                                                                                                                           | 新擬；格式照既有兩封信的「中文 / English」主旨                                                                                     |
| ML-02 | 開頭稱呼                                        | {姓名}，你好：                                                                                               | Hi {name},                                                                                                                                                                                 | 照 `registration_mail.py` 驗證信                                                                                                   |
| ML-03 | 本文                                            | 系統管理員已為你建立 Label Suite 帳號，之後用收到這封信的信箱登入。請開啟下方連結設定你的密碼。              | A system administrator has created a Label Suite account for you. You will sign in with this email address. Open the link below to set your password.                                      | 術語表 設定密碼信；§新增帳號 第 4 條；新擬                                                                                         |
| ML-04 | 連結行（純文字為 {連結} 本身；HTML 為按鈕文字） | 設定密碼                                                                                                     | Set your password                                                                                                                                                                          | 新擬；按鈕形式照既有兩封信                                                                                                         |
| ML-05 | HTML 的備援句                                   | 如果按鈕無法開啟，請複製這個網址到瀏覽器：{連結}                                                             | If the button does not open, copy this address into your browser: {link}                                                                                                                   | 照既有兩封信逐字                                                                                                                   |
| ML-06 | 有效期限行                                      | 這個連結在 24 小時內有效，只能使用一次。過期的話，可以在登入頁點「忘記密碼？」重新申請，或請系統管理員重發。 | This link works for 24 hours and can be used only once. If it has expired, choose “Forgot password?” on the sign-in page to request a new one, or ask a system administrator to resend it. | §新增帳號 第 4 條與「設定密碼連結自產生起 24 小時內有效」那一點、§邊界情況「可重新申請，或請系統管理員重發」（#724）；術語表；新擬 |
| ML-07 | 結尾                                            | 如果你沒有預期收到這封信，可以忽略它。                                                                       | If you were not expecting this email, you can ignore it.                                                                                                                                   | 新擬；語氣照既有兩封信的「如果不是你申請的…」                                                                                      |

E-1～E-5 的英文：E-1 為 TS-03、TS-04；E-2 為 TS-08、TS-09；E-3 為 TS-10（說明 TS-11）；E-4 為 ER-01；E-5 為 DS-08。

## 待決問題

本文件沒有待決問題。UI-1～UI-12 由 clarification（維護者 2026-12-04）裁定，UI-13～UI-17 由維護者 2026-12-04 看過文案 artifact（https://claude.ai/artifact/9ZPFoWX5u74kLPWoEStRVu）後裁定，本文件都已照改：

| 原編號 | 裁定                                                                                                                                                           | 本文件落在哪裡                                              |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------- |
| UI-1   | Q3：分頁連到角色設定的位址，#729 前落到儀表板；S02 移交 #729                                                                                                   | §進入、離開與返回；§元件樹                                  |
| UI-2   | Q4：照規格顯示「平台成員／系統管理員」                                                                                                                         | 已核可例外 E-6；RL-01、RL-02                                |
| UI-3   | Q4：新增時角色沒有預設值                                                                                                                                       | 已核可例外 E-7；FM-01                                       |
| UI-4   | Q4：驗證訊息與搜尋提示寫「Email」                                                                                                                              | 已核可例外 E-8；FM-02、FM-03                                |
| UI-5   | Q9：ui-ux 擬稿                                                                                                                                                 | DS-01、DS-02、DS-05                                         |
| UI-6   | Q4：照 S45                                                                                                                                                     | 已核可例外 E-9；TS-07                                       |
| UI-7   | Q9：ui-ux 擬稿                                                                                                                                                 | AL-07～AL-15                                                |
| UI-8   | Q9：ui-ux 擬稿                                                                                                                                                 | ER-05～ER-17                                                |
| UI-9   | 技術預設：沿用既有句子                                                                                                                                         | ST-01～ST-03                                                |
| UI-10  | Q9：ui-ux 擬稿                                                                                                                                                 | [§文案](#文案) 末段的 E-1～E-5 英文對照                     |
| UI-11  | 技術預設 T12：`limit=100`                                                                                                                                      | §資料來源                                                   |
| UI-12  | 技術預設：網址與 API 同值                                                                                                                                      | §URL 狀態（`status=inactive`）                              |
| UI-13  | 文案全表已畫成 artifact，維護者 2026-12-04 確認照稿                                                                                                            | [§文案](#文案) 即定稿                                       |
| UI-14  | 停用自己後登入頁不加說明；DS-06 不採用                                                                                                                         | §提示文字「停用成功（自己）」；DS-06 列只留痕               |
| UI-15  | 停用自己時確認視窗的警示換成 DS-02，只換橫幅文字、不加控制項                                                                                                   | §元件樹 DisableUserDialog；§版面與控制項對照 停用確認與提示 |
| UI-16  | 設定密碼信寫出 24 小時有效期                                                                                                                                   | ML-06                                                       |
| UI-17  | prototype 已有英文的照 prototype 的 `en`（含 `Resend invite`、`Invite Resent`、`Set-password email`）；新擬的句子寫「password setup email」；品牌名寫「Email」 | [§文案](#文案) 各表的 en 欄                                 |
