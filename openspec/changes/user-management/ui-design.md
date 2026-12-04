# UI Design

本次新增一整頁：使用者管理 `/admin/user-management`，並讓 07-01 側欄既有的「系統管理」入口第一次有真正的落點。畫面長相以 `design/prototype/pages/admin/user-management.html` 為準（已逐段讀過標記、樣式與腳本，含 `shared/audit-drawer.css`／`.js`、`shared/button.css` 的 `.mini-btn`、`shared/modal.css`、`shared/content-tabs.css`、`shared/empty-state.css`）；元件與狀態以 `design/system/pages/admin-user-management.md` 與 `design/system/components/` 為準。本頁只有系統管理員到得了，標記員碰不到，與測試集答案沒有交集（Hard Rule 6）。

## 頁面與路由

| 路由                     | 頁面                                                                | 對應的規格                                                                                                                                                                                                                                                                                                 | 需要的角色                                                       |
| :----------------------- | :------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| `/admin/user-management` | `UserManagementPage`（`frontend/src/pages/admin-user-management/`） | 規格 06-01 全頁（§存取與分頁切換、§帳號列表、§邀請新帳號〔新增帳號、重發設定密碼信〕、§編輯帳號、§停用與啟用、§異動紀錄、§資料欄位）；規格 07-01 §導覽項目與可見性「頁面另有明確指定的角色標示時以該指定為優先」、§系統管理的次選單 第 2、5 條（07-01-S08、S22、S24、S49）；規格 07-02 §頁籤的標題 第 2 條 | 系統角色為系統管理員（含 Seeder 管理員）；不需要任何任務成員身分 |

### prototype 對照

| 畫面區塊                                                                            | prototype 來源                                                   | 視圖 ID（`design/system/handoff/manifest.json`）                                                             | 規格                                                                 |
| :---------------------------------------------------------------------------------- | :--------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| 頁首、分頁、搜尋與篩選列、帳號表格、分頁器                                          | `user-management.html:276`–`:452`                                | `admin/user-management#state-default`                                                                        | 06-01 §存取與分頁切換、§帳號列表、§資料欄位；S01、S09～S17、S44、S50 |
| 篩不到的空狀態                                                                      | `:454`–`:469`                                                    | `admin/user-management#state-filtered-empty`                                                                 | 06-01 §帳號列表 第 4、5 條；S11                                      |
| 新增使用者對話框                                                                    | `:477`–`:525`                                                    | `admin/user-management#modal-invite`                                                                         | 06-01 §新增帳號；S18、S20～S27、S48                                  |
| 編輯使用者對話框                                                                    | `:530`–`:576`                                                    | `admin/user-management#modal-edit`                                                                           | 06-01 §編輯帳號；S20、S30～S34                                       |
| 停用確認視窗、啟用與停用後的提示                                                    | `:581`–`:612`、`:619`–`:639`                                     | `admin/user-management#toast-action`                                                                         | 06-01 §停用與啟用；S35～S43                                          |
| 異動紀錄面板                                                                        | `shared/audit-drawer.js:36`、`user-management.html:1376`–`:1456` | `admin/user-management#modal-audit-log`                                                                      | 06-01 §異動紀錄；S51～S58                                            |
| 重發設定密碼信、寄不出去的提示                                                      | `:1089`–`:1100`、`:1338`–`:1355`                                 | 無獨立視圖（`#state-default` 列上的按鈕）                                                                    | 06-01 §重發設定密碼信；S44～S47、S49                                 |
| 側欄的系統管理項、次選單、使用者晶片                                                | `shared/sidebar.js`                                              | `shared/app-shell#state-admin-submenu-open`、`#state-sidebar-collapsed`、`#state-mobile`、`#state-user-chip` | 07-01-S08、S22、S24、S49                                             |
| 沒有設定寄信服務的告知、「信未寄出」標記、「Email 已存在」、Seeder 管理員停用鈕說明 | prototype 沒有（G-60）或字面不同                                 | Ready gate 核可的 artifact <https://claude.ai/artifact/D7xHcY2oonPD34L9mYE9R8>（#728 2026-12-04 留言）       | S26、S38、S48～S50；見 [§已核可例外](#已核可例外)                    |
| 列表與異動紀錄的載入中、讀取失敗                                                    | prototype 沒有                                                   | 無；本文件畫低保真 wireframe（[§畫面狀態](#畫面狀態)）                                                       | F8；見 [§待決問題](#待決問題) UI-9                                   |

### 進入、離開與返回

依 `docs/specs/06-admin/index.mdx` §Logic Flow，沒有自行推導的連線：

| 方向                                 | 怎麼走                                                                                               | Logic Flow                                |
| :----------------------------------- | :--------------------------------------------------------------------------------------------------- | :---------------------------------------- |
| 進入                                 | 側欄點「系統管理」（桌機未收合時展開次選單再點「使用者管理」；手機或已收合時直接進入）、或直接開網址 | 分段一第 2、6 條 X3 → D1 → D2 → P1        |
| 未登入                               | 守門以取代的方式導向登入頁                                                                           | 分段一第 3 條 D1 否 → X1                  |
| 平台成員                             | `RequireSystemAdminRoute` 以取代的方式導向儀表板，不帶擋下說明，頁面不掛載、不送帳號請求             | 分段一第 5 條 D2 否 → X2                  |
| 中途被降級或停用                     | 下一次讀取或送出被拒（`403`）→ 使登入狀態查詢失效、重查；降級者被守門帶回儀表板，停用者被帶回登入頁  | 分段二第 3 條 P1 → X2；01-05 安全事件撤銷 |
| 切到角色設定                         | 點「角色設定」分頁 → 角色設定的位址（落點見 [§待決問題](#待決問題) UI-1）                            | 分段二第 1 條 P1 → P2                     |
| 停用的是自己                         | 確認視窗點「停用」成功 → 清掉登入狀態與所有查詢快取、以取代的方式前往登入頁，不回列表                | 分段四第 1 條 P1 → X1                     |
| 新增、編輯、停用、啟用、重發、看紀錄 | 都停在本頁（對話框、確認視窗、側邊面板都不進網址）                                                   | 同頁操作，不是連線                        |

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
│  └─ 「角色設定」分頁            連到 lib/route-paths 的 ROLE_SETTINGS_HREF（落點見待決 UI-1）
├─ UserListToolbar             list-toolbar.md：新建原語，放 frontend/src/components/ui/list-toolbar.tsx；本頁組合放 frontend/src/features/admin/user-management/user-list-toolbar.tsx
│  ├─ 搜尋框                     input.md：沿用 frontend/src/components/ui/input.tsx（前置 Lucide Search，aria-label「搜尋使用者」）
│  ├─ 角色篩選、狀態篩選          input.md 的 select 形態：設計系統無獨立的 Select 規格；用原生 select 加 input.tsx 的外框樣式，放在 list-toolbar.tsx 內（不另建 shadcn Select）
│  └─ 「新增使用者」主要按鈕       button.md：沿用 frontend/src/components/ui/button.tsx（variant default，前置 Lucide UserPlus）
├─ UserTable                   data-table.md：新建原語，放 frontend/src/components/ui/data-table.tsx；本頁欄位與列放 frontend/src/features/admin/user-management/user-table.tsx
│  └─ UserRow
│     ├─ 姓名（粗體）、電子郵件（次要色）、建立時間（次要色，YYYY-MM-DD，依裝置時區，經 lib/date）
│     ├─ 系統角色徽章             badge.md：沿用 frontend/src/components/ui/badge.tsx（系統管理員 variant role；平台成員 variant success，對應 prototype .badge-admin／.badge-user）
│     ├─ 狀態徽章                 badge.md：沿用 badge.tsx（啟用 success、停用 neutral）
│     ├─ 「信未寄出」徽章          badge.md：沿用 badge.tsx（variant warning；已核可例外 E-3）
│     └─ RowActions              button.md：沿用 button.tsx，擴充 size xs（.mini-btn 高 30px）與 variant success-soft、error-soft、info-soft、neutral-outline
│        ├─ 「編輯」              size xs、variant default（.mini-btn-primary）
│        ├─ 「查看異動紀錄」       size xs、variant info-soft、只有圖示 Lucide History，aria-label 與 title「查看異動紀錄」
│        ├─ 「重發設定密碼信」     size xs、variant neutral-outline；只在後端標示可重發的列出現
│        └─ 「停用」或「啟用」     最右；停用 variant error-soft，啟用 variant success-soft；Seeder 管理員的「停用」為 aria-disabled 並帶說明（已核可例外 E-5）
├─ UserTableSkeleton           skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；組合放 frontend/src/features/admin/user-management/user-table-skeleton.tsx
├─ UserListLoadError           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（variant error）＋ button.tsx 的「重試」；放 frontend/src/features/admin/user-management/user-list-load-error.tsx
├─ UserListFilteredEmpty       empty-state.md：沿用 frontend/src/components/ui/empty.tsx（Lucide Users 圖示、標題、說明、「清除篩選」ghost 鈕）；放 frontend/src/features/admin/user-management/user-list-filtered-empty.tsx
├─ UserListPagination          pagination.md：新建原語，放 frontend/src/components/ui/pagination.tsx；本頁組合放 frontend/src/features/admin/user-management/user-list-pagination.tsx
│  ├─ 「共 N 筆 · 第 X / Y 頁」、每頁筆數選單（20／50／100 筆/頁）
│  └─ 上一頁（Lucide ChevronLeft）、頁碼、下一頁（Lucide ChevronRight）
├─ UserFormDialog（新增與編輯共用，mode 區分） modal.md：沿用 frontend/src/components/ui/dialog.tsx（modal.md 的「程式實作」仍寫「尚未實作」，實作時改成這個路徑）；放 frontend/src/features/admin/user-management/user-form-dialog.tsx
│  ├─ 姓名、電子郵件欄          input.md：沿用 input.tsx；label.tsx 沿用 frontend/src/components/ui/label.tsx；必填星號 aria-hidden
│  ├─ 系統角色欄                同上的原生 select 形態
│  ├─ 提示文字                  新增時才有：電子郵件下「建立帳號後將寄送設定密碼信至此信箱」、系統角色下「任務角色（標記員、審核員等）在任務詳情頁個別指派」
│  └─ 「取消」ghost、「儲存」default（前置 Lucide Save，送出中 loading）
├─ DisableUserDialog           modal.md：沿用 dialog.tsx（寬 400，標題用 --color-error）；放 frontend/src/features/admin/user-management/disable-user-dialog.tsx
│  ├─ 警告說明                  alert-banner.md：沿用 alert.tsx（variant warning，Lucide TriangleAlert）
│  ├─ 「確定要停用 {姓名} 的帳號嗎？」（姓名粗體）
│  └─ 「取消」ghost、「停用」destructive（前置 Lucide Ban，送出中 loading）
├─ AuditLogSheet               設計系統無「側邊面板」規格（prototype 是 shared/audit-drawer，G-38）：新建 shadcn/ui Sheet 原語放 frontend/src/components/ui/sheet.tsx（以既有 radix-ui Dialog 為底）；面板本身放 frontend/src/features/admin/audit-log/audit-log-sheet.tsx（06-02 也用，同一個 feature）
│  ├─ 標題「異動紀錄」、副標「目標帳號：{姓名}」、關閉鈕（Lucide X，aria-label「關閉」）
│  ├─ AuditLogEntryList         放 frontend/src/features/admin/audit-log/audit-log-entry-list.tsx
│  │  └─ 每筆：時間（等寬字，YYYY-MM-DD HH:mm，依裝置時區）、操作類型徽章（badge.tsx）、「操作者：{名稱}」、差異區塊
│  ├─ 骨架                     skeleton.md：沿用 skeleton.tsx
│  ├─ 讀取失敗                  alert.tsx（error）＋「重試」
│  └─ 「尚無異動紀錄」           empty-state.md 的 compact 形態：沿用 empty.tsx
└─ 提示（toast）                toast.md：沿用 frontend/src/components/ui/toast.tsx 與外殼唯一的 toast（features/app-shell/toast-store.ts），擴充一行補充說明（toast.tsx 加選用 description；ToastRequest 加選用 description）
```

- 業務元件經 `frontend/src/features/admin/index.ts` 匯出，頁面只從這裡匯入；`features/admin/` 不 import `features/auth` 或 `features/app-shell`，需要的東西由頁面以 props 傳入（比照 `features/account-profile/notice.ts` 的 `Notify`）。
- 「信未寄出」標記與停用鈕的 Seeder 說明用原生 `title`，不用 Tooltip 元件（`screen-inventory.md` 沒有列使用者管理用 Tooltip，prototype 也只用 `title`）。

## 資料來源

`api-contract.md` 尚未寫出；下表的 operationId、欄位與錯誤碼取自同一個 change 的 `system-design.md`（Router、Schemas、Errors 列與各 Scenario 序列圖）與已改的 `docs/diagrams/architecture/error-codes.mdx`，**待 `api-contract.md` 定稿後再對一次**，有出入時以契約為準並回頭改本節與 `frontend-routes.mdx` 的同一列。

| 區塊                     | operationId                                                                                                   | 快取鍵／失效時機                                                                                                                                                                                                                          |
| :----------------------- | :------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 帳號列表、分頁器的總筆數 | `listUsers`（`GET /api/v1/users`，查詢參數 `q`、`role`、`status`、`limit`、`offset`；排序固定建立時間新到舊） | 生成的 `getListUsersQueryKey(params)`；參數變動即新鍵；下列四個 mutation 成功後使所有 `listUsers` 鍵失效                                                                                                                                  |
| 新增使用者               | `createUser`（`POST /api/v1/users`）                                                                          | 成功後使 `listUsers` 失效，網址的 `offset` 清掉回第 1 頁（關鍵字與篩選保留，同 prototype `:1295`）                                                                                                                                        |
| 編輯使用者               | `updateUser`（`PUT /api/v1/users/{userId}`）                                                                  | 成功後使 `listUsers` 與該帳號的 `listAccountChanges` 失效；回應 `thisDeviceSignedOut` 為真時改走「清掉登入狀態與所有快取、前往登入頁」（SA 待決 7、system-design T5）                                                                     |
| 停用、啟用               | `updateAccountStatus`（`PUT /api/v1/users/{userId}/account-status`，`status` 為 `inactive`／`active`）        | 同編輯；停用自己時回應 `thisDeviceSignedOut` 為真（S42）                                                                                                                                                                                  |
| 重發設定密碼信           | `createPasswordSetupMail`（`POST /api/v1/users/{userId}/password-setup-mails`）                               | 生效（`setupMail` 為 `sent` 或 `not_configured`）後使 `listUsers` 與該帳號的 `listAccountChanges` 失效；`503 ACCOUNT_SETUP_MAIL_FAILED` 時不使任何查詢失效；`409 ACCOUNT_SETUP_NOT_PENDING` 時使 `listUsers` 失效（那一列的重發鈕會消失） |
| 異動紀錄面板             | `listAccountChanges`（`GET /api/v1/users/{userId}/account-changes`，分頁）                                    | 生成的 `getListAccountChangesQueryKey(userId, params)`；只在面板開著時啟用；分頁怎麼呈現見待決 UI-11                                                                                                                                      |
| 守門、目前登入者         | `getCurrentSession`（既有）                                                                                   | 任何上列請求回 `403 PERMISSION_DENIED` 時使它失效並重查                                                                                                                                                                                   |

`getUser` 本頁不用：編輯對話框帶入的是列表那一列的值。

前端用到的欄位與錯誤碼：

- 列（`ManagedUserData`）：`id`、`name`、`email`、`role`（`user`／`super_admin`）、`status`（`active`／`inactive`）、`createdAt`（時間點，前端經 `lib/date` 依裝置時區轉成 YYYY-MM-DD）、`isSeeder`、`passwordSetupPending`（決定「重發設定密碼信」）、`setupMailUnsent`（決定「信未寄出」）。後兩個由後端推導，前端不自己組條件（F8「前端自己猜」的禁止；推導規則見 SA 待決 3、4 與 system-design T3）。
- 列表回應：分頁外層的總筆數，用於「共 N 筆」與總頁數。
- `createUser`（`CreatedUserData`）、`createPasswordSetupMail`（`PasswordSetupMailData`）的 `setupMail`：`sent` → S18／S45 那一組提示，`not_configured` → 已核可例外 E-1／E-2。回應沒有設定密碼連結。
- 異動紀錄（`AccountChangeData`）：`occurredAt`、`action`（六種）、操作者 `id` 與目前 `name`、`changes`（`name`、`email`、`role`、`status` 的前後值）。不含連結、權杖、`delivery`（S52、S54）。
- 錯誤碼 → 畫面：`ACCOUNT_USER_EMAIL_EXISTS`（S26）、`ACCOUNT_SETUP_MAIL_FAILED`（S27、S47）、`ACCOUNT_SEEDER_PROTECTED`（S33、S38 不經頁面那一半）、`ACCOUNT_LAST_ADMIN`（S34、S40、S41）、`ACCOUNT_SETUP_NOT_PENDING`、`ACCOUNT_UPDATE_CONFLICT`、`VALIDATION_FAILED`（前端已先擋，仍要有一句）、`PERMISSION_DENIED`（`403`，見 §畫面狀態）、`AUTH_REQUIRED`（`401`，交給既有延續與守門）、`NOT_FOUND`（帳號已不存在：重查列表並提示）。S53 的紀錄寫不進去回哪一個碼以契約為準。畫面上的句子一律由前端依碼取語言檔，不顯示後端的 `message`（同帳號頁的做法）；字面見待決 UI-8。

### URL 狀態

| 參數     | 值                    | 預設（不寫進網址） | 規則                                                                                        |
| :------- | :-------------------- | :----------------- | :------------------------------------------------------------------------------------------ |
| `q`      | 關鍵字（去頭尾空白）  | 空                 | 輸入停頓後套用，清空即移除；改變時移除 `offset`                                             |
| `role`   | `user`、`super_admin` | 全部角色           | 其他值一律視為未設定                                                                        |
| `status` | `active`、`disabled`  | 全部狀態           | 其他值一律視為未設定；送給 `listUsers` 時 `disabled` 對到 API 的 `inactive`（見待決 UI-12） |
| `limit`  | `20`、`50`、`100`     | `20`               | 其他值視為 20；改變時移除 `offset`                                                          |
| `offset` | 非負整數              | `0`                | 換頁時寫入；超過最後一頁時以最後一頁顯示                                                    |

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

| 互動                          | 行為                                                                                                                                                                                                                                                                                       |
| :---------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 新增                          | 點「新增使用者」開對話框，欄位清空；焦點移到第一個欄位（姓名）。「取消」、右上關閉、Esc、點遮罩都關閉並捨棄已填（S20、§新增帳號 第 3 條）                                                                                                                                                  |
| 編輯                          | 點列上「編輯」開對話框，帶入目前的姓名、電子郵件、系統角色；沒有帳號狀態欄（S20）。關閉方式同新增                                                                                                                                                                                          |
| 前端驗證（UXC-04 送出才驗證） | 姓名去頭尾空白後 1～100 字、電子郵件依 `lib/email-policy` 的形狀與 254 字上限、系統角色必選；任一不過 → 不送出、對話框保留已填、顯示錯誤提示（字面見待決 UI-4）。輸入框不設 `maxlength`，才能讓 101 字、255 字被擋下而不是被截斷（S22、S23）                                               |
| 送出中（UXC-06）              | 「儲存」換成 loading 並停用，「取消」與關閉鈕也停用、Esc 與點遮罩不關，避免送出後結果無處落地；同一個請求在回來前不能再送                                                                                                                                                                  |
| 送出結果                      | 成功：對話框關閉、列表重查、顯示成功提示。可預期錯誤（Email 已存在、寄不出去、保護規則擋下、驗證）：對話框不關、保留已填、顯示錯誤提示，焦點回到「儲存」。`403`：見 §畫面狀態                                                                                                              |
| 停用                          | 列上「停用」開確認視窗（`role="alertdialog"`）；點遮罩**不關**（UXC-10），Esc 與「取消」關閉（S36、S43 停在列表）；Enter 確認（UXC-10、prototype `:1259`），所以開啟時焦點放在「停用」確認鈕（比照 UXC-10 刪除分支確認的做法），Enter 走原生按鈕行為、不另掛全域按鍵；送出中兩顆按鈕都停用 |
| 啟用                          | 列上「啟用」直接送出，不經確認（prototype `:1357`）；送出中該鈕 loading、同列其他鈕停用                                                                                                                                                                                                    |
| 重發                          | 列上「重發設定密碼信」直接送出，不經確認（prototype `:1338`）；送出中該鈕 loading                                                                                                                                                                                                          |
| 查看異動紀錄                  | 列上圖示鈕開側邊面板，焦點移入、Tab 不離開、Esc 或關閉鈕關閉後焦點回到那顆圖示鈕；點遮罩關閉                                                                                                                                                                                               |
| 停用自己                      | 列上自己那一列的「停用」照常可用（Seeder 管理員除外）；確認成功後清掉登入狀態與所有查詢快取、以取代的方式前往登入頁，不顯示成功提示                                                                                                                                                        |

### 提示文字

| 時機                                 | 種類    | 標題                               | 補充說明                                                                         | 依據                                              |
| :----------------------------------- | :------ | :--------------------------------- | :------------------------------------------------------------------------------- | :------------------------------------------------ |
| 新增成功、信已寄出                   | success | 使用者已建立                       | 設定密碼信已寄出                                                                 | S18；prototype `:1298`                            |
| 新增成功、沒有寄信服務               | info    | 使用者已建立，設定密碼信沒有寄出   | 這個部署沒有設定寄信服務。設定密碼連結已寫進伺服器紀錄，請從紀錄取出後轉給對方。 | S48；已核可例外 E-1                               |
| 編輯成功                             | success | 帳號資訊已更新                     | —                                                                                | S30；prototype `:1322`                            |
| 停用成功（別人）                     | success | 帳號已停用                         | 見待決 UI-5                                                                      | S35；prototype `:1334`                            |
| 啟用成功                             | success | 帳號已重新啟用                     | {姓名}                                                                           | S37；prototype `:1363`                            |
| 重發成功、信已寄出                   | success | 見待決 UI-6                        | 見待決 UI-6                                                                      | S45；prototype `:1354`                            |
| 重發成功、沒有寄信服務               | info    | 已產生新的設定密碼連結，信沒有寄出 | 這個部署沒有設定寄信服務。舊連結已失效，新連結在伺服器紀錄裡，請轉給對方。       | S49；已核可例外 E-2                               |
| 欄位未填或無效                       | error   | 見待決 UI-4                        | —                                                                                | S21～S23；prototype `:1272`                       |
| Email 已存在                         | error   | Email 已存在                       | 填入的電子郵件                                                                   | S26；已核可例外 E-4；prototype `:1276` 的補充說明 |
| 新增時寄不出去                       | error   | 設定密碼信寄送失敗                 | 帳號未建立，請稍後再試                                                           | S27；prototype `:1281`                            |
| 重發時寄不出去                       | error   | 設定密碼信寄送失敗                 | 原連結仍然有效，請稍後再試                                                       | S47；prototype `:1344`                            |
| 保護規則擋下、紀錄寫不進去、其他失敗 | error   | 見待決 UI-8                        | —                                                                                | S33、S34、S40、S41、S53                           |

所有提示都走外殼唯一的 toast（UXC-07：success 3 秒、info 5 秒、error 不自動消失）。設定密碼連結在任何提示裡都不出現（§卡控機制 第 11 條）。英文字面：prototype 有的照 prototype 的 `en`，已核可例外的英文以核可 artifact 為準，artifact 沒有英文時見待決 UI-10。

## 畫面狀態

本頁有兩個取資料的區塊：帳號列表（含分頁器）與異動紀錄面板。

| 狀態          | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading       | **帳號列表**：第一次載入時，頁首、分頁、搜尋與篩選列照常畫（控制項可用），表格位置畫骨架：表頭照畫、內容 5 列骨架（每格一條與該欄內容等高的骨架，操作欄兩個小鈕大小，UXC-08），分頁器位置畫一條骨架；表格容器 `aria-busy="true"`，帶「載入中」的狀態提示給螢幕閱讀器。之後換頁或改篩選保留舊列、只標 `aria-busy`。**異動紀錄面板**：標題與副標照畫，內容 3 張紀錄卡大小的骨架                                                                                         |
| error         | **帳號列表**（非 `403`、非 `401`）：表格位置換成錯誤橫幅「平台暫時沒有回應，請稍後再試。」加「重試」；工具列保留可用；按「重試」回到骨架、焦點移到骨架的狀態提示。**異動紀錄面板**：面板內同一句與「重試」，面板不自動關閉。字面依據見待決 UI-9                                                                                                                                                                                                                       |
| empty         | **帳號列表**：篩不到時表格與分頁器都不畫，改畫空狀態「找不到符合條件的使用者」「請嘗試清除篩選條件或使用不同的關鍵字」與「清除篩選」（UXC-09 的「篩不到」；不是錯誤，S11）。沒有任何篩選時列表至少有目前登入者自己，「首次使用的空」不會出現，不另設計。**異動紀錄面板**：「尚無異動紀錄」（compact 形態，S58）                                                                                                                                                       |
| 無權限（403） | 本頁的無權限不畫無權限畫面：規格 06-01 §存取與分頁切換 第 4 條與 §卡控機制 第 2、3 條要求**導向儀表板、看不到任何帳號資料**（比 F8 的「顯示無權限說明」更嚴，以規格為準）。進頁前由 `RequireSystemAdminRoute` 擋；在頁中任何讀取或送出回 `403` → 清掉 `listUsers`、`listAccountChanges` 的快取資料、使 `getCurrentSession` 失效並重查，守門依新角色帶走（降級 → 儀表板 S06、S07；停用 → 登入頁 S35）。重查前畫面不顯示錯誤提示、不給重試；送出的那一筆維持原狀（S07） |
| 欄位被遮蔽    | 本頁對到得了的人（系統管理員）沒有遮蔽欄位：§資料欄位 的六欄全看得到，平台成員連頁面都進不來。不上畫面的是**設定密碼連結、密碼與任何登入用資料**——它們不在任何回應裡，所以沒有「遮蔽後的佔位」要畫；「設定密碼狀態」不顯示成欄位，只決定「重發設定密碼信」與「信未寄出」是否出現。若 `api-contract.md` 為異動紀錄的個資值（姓名、Email）定了遮蔽或已去識別化的回應形式，該值要顯示明確的佔位字樣，**不得顯示成空白或「—」**（字面屆時補進待決 UI-7）                  |
| 表單驗證錯誤  | 見 [§互動與表單](#互動與表單)：error toast，對話框不關、保留已填                                                                                                                                                                                                                                                                                                                                                                                                      |
| 送出中        | 送出鈕 loading 並停用；對話框其他關閉途徑停用；列上按鈕只停用正在送出的那一列                                                                                                                                                                                                                                                                                                                                                                                         |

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

| 區塊         | 桌面                                                                 | 手機                                                 |
| :----------- | :------------------------------------------------------------------- | :--------------------------------------------------- |
| 頁首         | 主標題與副標靠左                                                     | 同，內距縮為 `--space-md`                            |
| 分頁         | 兩個分頁同一列靠左                                                   | 同一列，超出時可橫向捲動                             |
| 搜尋與篩選列 | 搜尋框（最小 220、最大 360）、兩個下拉同一列，「新增使用者」推到最右 | 直向堆疊：搜尋框、角色、狀態、「新增使用者」各佔整寬 |
| 帳號表格     | 整表顯示；寬度不夠時容器橫向捲動（表格最小寬 640）                   | 容器橫向捲動；操作欄按鈕可換行                       |
| 分頁器       | 左：總筆數與每頁筆數；右：頁碼                                       | 換行堆疊                                             |
| 對話框       | 置中，寬 520／400                                                    | 寬度收成視窗寬減兩側留白                             |
| 異動紀錄面板 | 右側滑出、寬 480、全高                                               | 底部升起、整寬、高 72vh、上緣圓角                    |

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

| 斷點      | 預期                                                                                 | 原型視圖                                              |
| :-------- | :----------------------------------------------------------------------------------- | :---------------------------------------------------- |
| 桌面 1470 | 搜尋框、角色下拉、狀態下拉由左至右同一列；「新增使用者」在同一列最右，與搜尋框不相鄰 | `admin/user-management#state-default`                 |
| 桌面 1470 | 搜尋框寬度不超過 360px，提示文字為「搜尋姓名或電子郵件…」（字面見待決 UI-4）         | `admin/user-management#state-default`                 |
| 桌面 1470 | 角色下拉預設「全部角色」、狀態下拉預設「全部狀態」                                   | `admin/user-management#state-default`                 |
| 手機 390  | 搜尋框、角色、狀態、「新增使用者」上下堆疊，四者都與內容區等寬                       | `admin/user-management#state-default`（視窗縮到 390） |

### 帳號表格與列操作

| 斷點      | 預期                                                                                                                | 原型視圖                                              |
| :-------- | :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------- |
| 桌面 1470 | 欄序：姓名、電子郵件、系統角色、狀態、建立時間、操作；姓名粗體、電子郵件與建立時間為次要色；建立時間格式 YYYY-MM-DD | `admin/user-management#state-default`                 |
| 桌面 1470 | 操作欄由左至右：編輯、查看異動紀錄（只有圖示）、重發設定密碼信（只在尚未設定密碼的列）、停用或啟用（永遠最右）      | `admin/user-management#state-default`                 |
| 桌面 1470 | Seeder 管理員那一列的「停用」呈停用外觀，滑鼠停留出現「Seeder 管理員不可停用」，點了不開確認視窗；同列「編輯」可用  | 已核可例外 E-5；`admin/user-management#state-default` |
| 桌面 1470 | 尚未設定密碼且部署沒有寄信服務的列，狀態徽章右側同一格多一個警示色「信未寄出」徽章；已設定密碼的列沒有              | 已核可例外 E-3                                        |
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
| 桌面 1470 | 新增時電子郵件下方有「建立帳號後將寄送設定密碼信至此信箱」、系統角色下方有「任務角色（標記員、審核員等）在任務詳情頁個別指派」；編輯時這兩行都沒有 | `admin/user-management#modal-invite`、`#modal-edit`  |
| 桌面 1470 | 底部分隔線下「取消」與「儲存」靠右並排，「儲存」在右                                                                                               | `admin/user-management#modal-invite`                 |
| 桌面 1470 | 編輯時三欄帶入該列目前的值；送出中「儲存」顯示載入且不可再按                                                                                       | `admin/user-management#modal-edit`                   |
| 手機 390  | 視窗寬度貼齊螢幕兩側留白，內容可捲動，「儲存」不被切掉                                                                                             | `admin/user-management#modal-invite`（視窗縮到 390） |

### 停用確認與提示

| 斷點                | 預期                                                                                                      | 原型視圖                             |
| :------------------ | :-------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| 桌面 1470           | 視窗寬 400，標題「停用帳號」為錯誤色；下方警示色橫幅，再下方「確定要停用 {姓名} 的帳號嗎？」，姓名粗體    | `admin/user-management#toast-action` |
| 桌面 1470           | 「取消」在左、實心錯誤色「停用」在右；點視窗外不關閉                                                      | `admin/user-management#toast-action` |
| 桌面 1470、手機 390 | 停用、啟用、編輯、新增成功後提示出現在畫面上方置中，寬不超過 384，可手動關閉                              | `admin/user-management#toast-action` |
| 桌面 1470           | 沒有寄信服務時新增或重發成功，提示為資訊色，標題與補充說明照 [§提示文字](#提示文字)，畫面上找不到任何連結 | 已核可例外 E-1、E-2                  |

### 異動紀錄面板

| 斷點      | 預期                                                                                               | 原型視圖                                                        |
| :-------- | :------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- |
| 桌面 1470 | 從右側滑出、寬 480、全高，背後有半透明遮罩；標題「異動紀錄」、副標「目標帳號：{姓名}」、右上關閉鈕 | `admin/user-management#modal-audit-log`                         |
| 桌面 1470 | 紀錄由新到舊排列，每筆一張卡：上列左側時間、右側操作類型徽章，下方「操作者：{名稱}」與差異區塊     | `admin/user-management#modal-audit-log`                         |
| 桌面 1470 | 沒有紀錄時面板內只顯示虛線框的「尚無異動紀錄」，沒有錯誤字樣                                       | `admin/user-management#modal-audit-log`（開一個沒有紀錄的帳號） |
| 手機 390  | 面板從底部升起、整寬、高約視窗 72%，上緣圓角                                                       | `admin/user-management#modal-audit-log`（視窗縮到 390）         |

### 載入中與讀取失敗

prototype 沒有這兩個狀態，無原型視圖；預期依 [§畫面狀態](#畫面狀態) 的 wireframe，字面待 UI-9 確認：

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

## 待決問題

依 AGENTS.md「Conflicts are not yours to settle」與本角色規則，以下不自行選邊，交 clarification。SA 已列的待決 3（只用 Google 登入的帳號算不算未設定密碼）、4（停用中的帳號要不要出現重發與信未寄出）、5（管理員改受邀者 Email 後要不要補寄）、6（寄不出去以什麼為準）、7（改自己的 Email 或把自己降級後畫面怎麼走）、8（已匿名化的帳號怎麼呈現）都會改變本頁的列操作、提示或落點，本文件的寫法在那幾題定案後回修，不在此重列。

| #     | 問題                                                                                                                                          | 來源與衝突點                                                                                                                                                                                                                                      | 選項與建議                                                                                                                                                                                                                                                                                                                                                                                    |
| :---- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-1  | S02「切換到角色設定」的落點：角色設定頁（#729）還不存在                                                                                       | 06-01 S02、§存取與分頁切換 第 2 條；`lib/route-paths` 已有 `ROLE_SETTINGS_HREF`，但路由未註冊，依「其他路徑」會經 `/` 回到儀表板                                                                                                                  | **A（建議）**：分頁照 prototype 連到角色設定的位址；在 #729 落地前點了經 `/` 回儀表板（與側欄次選單「角色設定」現況一致，07-01-S21 已移交 #729），S02 在 clarification 移出本次、交 #729 驗收。**B**：#729 前分頁顯示為不可點並說明「尚未開放」——與 prototype 不同、文案規格沒有，要再走 Ready gate。**C**：本次先註冊一個角色設定的佔位頁——超出本單範圍，也與 #729 重疊                      |
| UI-2  | 系統角色在畫面上怎麼顯示：prototype 的角色徽章、角色篩選選項、表單選項都直接寫 `user`／`super_admin`（`:304`–`:305`、`:507`–`:508`、`:1043`） | 06-01 §資料欄位「單選：平台成員、系統管理員」、S12「選擇系統管理員」、S32「列表顯示 B 為系統管理員」；術語表；同頁側欄的角色標示已是「系統管理員」                                                                                                | 建議顯示「平台成員」「系統管理員」（英文 Platform Member／System Admin，依術語表），網址與 API 仍用 `user`／`super_admin`。與 prototype 字面不同，需維護者確認                                                                                                                                                                                                                                |
| UI-3  | 系統角色「新增時沒有預設值」：prototype 的新增表單預設選 `user`（`:506`–`:508`、`:1210`），沒有「未選」的選項                                 | 06-01 §資料欄位「新增時沒有預設值」、§卡控機制 第 4 條「系統角色未填 → 無法儲存」                                                                                                                                                                 | 建議加一個不可送出的提示選項（例如「請選擇系統角色」）；這是 prototype 沒有的文案，需維護者給字面或走 Ready gate。另一選項：照 prototype 預設平台成員，但那會讓「系統角色未填」永遠驗不到                                                                                                                                                                                                     |
| UI-4  | 「Email」與「電子郵件」：驗證訊息、搜尋提示的字面                                                                                             | 規格 S21～S23「請填寫姓名與有效 Email」、§帳號列表 第 1 條「搜尋姓名或 Email…」；prototype `:704`、`:657` 與 brand.md「中文介面一律寫『電子郵件』」（維護者 2026-11-18）一致寫「電子郵件」；但 S26 維護者 2026-12-04 核可照規格寫「Email 已存在」 | 兩邊都有維護者依據。建議比照 S26 的核可一致處理：要嘛這兩句也照規格（並承認與 brand.md 的例外），要嘛 S26 以外照 brand.md 而驗收以 brand.md 字面判定。欄位標籤、表頭照 brand.md 寫「電子郵件」不在此題                                                                                                                                                                                        |
| UI-5  | 停用確認的警告句與停用成功的補充說明含技術用語                                                                                                | prototype `:686`「…所有活躍 session/token 也會被撤銷。」、`:701`「所有活躍 session 已立即撤銷」；規格 §停用與啟用 第 1 條寫「說明停用後對方會立即無法登入，所有登入中的狀態一併失效」、第 2 條只有「帳號已停用」                                  | 建議警告句改為規格語意（例：「停用帳號後，對方會立即無法登入，所有登入中的狀態一併失效。」），成功提示只留「帳號已停用」。字面需維護者確認                                                                                                                                                                                                                                                    |
| UI-6  | 重發成功的字面                                                                                                                                | prototype `:706`「設定密碼信已重新寄出，舊連結已作廢」＋補充說明 Email；規格 §重發設定密碼信 第 1 條與 S45「顯示『設定密碼信已寄出』」                                                                                                            | 建議標題照規格「設定密碼信已寄出」，補充說明保留 prototype 的 Email；需維護者確認是否保留「舊連結已作廢」                                                                                                                                                                                                                                                                                     |
| UI-7  | 異動紀錄的差異與操作者怎麼呈現                                                                                                                | prototype 直接印 `system_role: user → super_admin`、`status: active → disabled`、`set_password_link: reissued`，系統建立的操作者寫 `System`（`:924`–`:944`、`:1351`）；規格只說「變更前後的差異」，S52 要「內容不含連結」                         | 建議每行「欄位名稱：前 → 後」，欄位名稱用畫面上的名稱（姓名、電子郵件、系統角色、帳號狀態），值用 UI-2 的角色名稱與「啟用／停用」；重發那一筆只寫一句不含連結的說明；初始化建立的 Seeder 管理員那一筆的操作者字面另定。全部是 prototype 沒有的文案，需維護者給字面                                                                                                                            |
| UI-8  | 規格與 prototype 都沒有字面的錯誤句                                                                                                           | 保護規則擋下（S33 降級 Seeder 管理員、S34 降級最後一位系統管理員、S40 停用最後一位、S41 同時停用對方輸的那一方）、異動紀錄寫不進去（S53）、其他非預期失敗；規格只說「被擋下」「一併失敗」                                                         | `error-codes.mdx` 已暫訂：`ACCOUNT_SEEDER_PROTECTED`「Seeder 管理員不能被停用或降級」、`ACCOUNT_LAST_ADMIN`「平台至少要保留一位啟用中的系統管理員」、`ACCOUNT_SETUP_NOT_PENDING`「這個帳號目前不需要設定密碼信」；`ACCOUNT_UPDATE_CONFLICT` 與非預期失敗沿用全站的「平台暫時沒有回應，請稍後再試。」。建議採這幾句，但暫訂的三句是規格與 prototype 都沒有的畫面文案，需維護者確認字面（中英） |
| UI-9  | 列表與異動紀錄的載入中、讀取失敗 prototype 沒有畫                                                                                             | F8 要求四種狀態；06-01 與 prototype 都沒有；個人設定頁、帳號頁已用「平台暫時沒有回應，請稍後再試。」＋「重試」                                                                                                                                    | 建議照本文件 §畫面狀態 的 wireframe 與既有句子，不新增文案；若維護者認為這也是畫面落差，需補 artifact                                                                                                                                                                                                                                                                                         |
| UI-10 | 已核可例外 E-1～E-5 的英文字面                                                                                                                | brand.md 要求每個字串中英兩份；交辦內容只給了中文                                                                                                                                                                                                 | artifact 有英文就照 artifact；沒有時需維護者給英文，或由 `frontend-developer` 依 prototype 的 `en` 語氣擬稿後回維護者確認                                                                                                                                                                                                                                                                     |
| UI-11 | 異動紀錄面板要不要分頁                                                                                                                        | prototype 的面板一次列出全部紀錄、沒有分頁或「載入更多」（`:1395`–`:1456`）；system-design 的 `listAccountChanges` 是分頁端點（`limit`、`offset`）                                                                                                | 建議面板一次讀一頁、`limit` 取上限 100，正常帳號遠低於此；超過時要不要加「載入更多」是 prototype 沒有的控制項，需維護者決定或走 Ready gate。在決定前，超過 100 筆的帳號只看得到最新 100 筆                                                                                                                                                                                                    |
| UI-12 | 帳號狀態在網址與 API 的值不同（對齊用，不需維護者決定）                                                                                       | prototype 網址用 `status=disabled`（`:959`）；system-design 的 API 用 `inactive`                                                                                                                                                                  | 建議網址照 prototype 的 `disabled`，由 `useUserListParams` 送出前對成 `inactive`；若 `api-contract.md` 改用 `disabled` 就不需對照。交 `sd` 寫契約時一併確認                                                                                                                                                                                                                                   |
