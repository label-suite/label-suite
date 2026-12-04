# Proposal

## Why

規格 06-01 使用者管理已定案（§待釐清 為「目前沒有待釐清的問題」），但平台至今沒有任何畫面或端點能讓系統管理員新增、編輯、停用帳號或改系統角色：側欄的「系統管理」入口沒有落點，受邀者的設定密碼連結（#724 已做使用端）沒有人產生，#724、#726、#727、#868、#720 五張單也把停用、管理員改 Email 的後果與四條側欄 Scenario 移交到本單等著落地。既有契約 `openspec/specs/user-management/spec.md` 是舊規格搬來的，與 06-01 現況有落差（system-analysis §需求矛盾 第 1–4 列），要在實作前改正。

## What Changes

範圍依維護者 2026-12-04 的裁定：**規格 06-01 整頁（S01～S61）加上 issue #728 本文的五批移交**（system-analysis §範圍）。

- 新增使用者管理頁 `/admin/user-management`：只有系統管理員（含 Seeder 管理員）進得去，平台成員導向儀表板、未登入者導向登入頁（06-01 §存取與分頁切換）
- 帳號列表：全平台帳號、關鍵字搜尋姓名與 Email、依系統角色與帳號狀態篩選、分頁 20／50／100、預設依建立時間由新到舊；列上標「信未寄出」（06-01 §帳號列表、S09～S17、S50）
- 新增帳號與重發設定密碼信：產生受邀者連結（沿用 #724 的連結種類、24 小時、單次、同時只一條、連結形式），寄出設定密碼信；寄不出去時不建立帳號、重發不生效；部署沒有設定寄信服務時照樣建立或重發、連結只寫進伺服器紀錄並告知管理員（06-01 §邀請新帳號、§卡控機制 第 7～11 條、Q9～Q11、S18～S29、S44～S50）
- 編輯帳號：改姓名、Email、系統角色；改 Email 時讓該帳號所有登入狀態失效（不記成登出）、作廢所有未使用的一次性連結、取消待驗證的 Email 變更（06-01 §編輯帳號、S30～S34；01-05-S18、S31；01-04 Q34、01-04-S89）
- 停用與啟用：停用時所有登入狀態立即失效且不記成登出、作廢未使用的一次性連結、取消待驗證的 Email 變更；停用自己要二次確認並回到登入頁；Seeder 管理員不能被停用、降級、取消身分，平台至少保留一位啟用中的系統管理員（06-01 §停用與啟用、S35～S43；01-05-S11、S38；01-03 Q10）
- Seeder 管理員的保護補上資料庫層：繞過 API 的直接寫入也被擋下（06-01 §卡控機制、S38、S39；system-design §資料模型異動）
- 異動紀錄：新增、編輯、角色變更、停用、啟用、重發六種異動各寫一筆到共用稽核紀錄，與異動同一個交易，寫不進去整件事失敗；列上可開啟該帳號的紀錄面板，內容不含連結（06-01 §異動紀錄、S51～S58）
- 側欄：系統管理頁的角色標示讀作「系統管理員」不被任務角色蓋掉；次選單、手機與收合時點「系統管理」落到真正的使用者管理頁（07-01-S08、S22、S24、S49，#720 移交）
- 改寫既有契約與 06-01 不一致處：重複 Email 的字面「Email 已存在」、必填欄位的單一句提示與長度上限、兩項使用者管理權限固定同開、引用改為 01-05 §Email 的識別規則與規格 06-02（system-analysis §需求矛盾）
- 新增七個端點：`listUsers`、`getUser`、`createUser`、`updateUser`、`updateAccountStatus`、`createPasswordSetupMail`、`listAccountChanges`（api-contract §端點總覽）

**沒有 BREAKING**：七個端點都是新增，既有端點的 request、response 與錯誤碼不變（api-contract §端點總覽）；資料庫只加觸發器、不改欄位，migration 可逆（system-design §資料模型異動）。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `user-management`：依 06-01 現況改寫既有 31 條 requirement（其中 5 條因 Scenario 改用規格頁的名稱，以 REMOVED 加 ADDED 換成新名稱），補上沒有寄信服務的分支、信未寄出、長度上限、時區、停用與改 Email 的連帶後果（一次性連結、待驗證 Email 變更）、資料庫層 Seeder 保護與六種異動紀錄
- `login-session`：新增「系統管理員停用帳號後所有裝置立刻失效」「系統管理員改 Email 後所有裝置重新登入」兩條 requirement，兩種撤銷都不記成登出（01-05-S11、S18、S38）
- `account-email-change`：「系統管理員改 Email 後待驗證的連結失效」由只驗使用者這一半改為端到端，並補上停用帳號時取消待驗證變更（01-04 Q34、01-04-S89）
- `app-shell-sidebar`：系統管理頁指定角色標示讀作「系統管理員」，次選單與手機、收合時的進入落到使用者管理頁（07-01-S08、S22、S24、S49）

## Impact

- **後端**（`account` 模組，ADR-003 D14，沒有跨模組呼叫）：`backend/app/modules/account/` 新增 router、四個 service、兩個 repository、schemas 與五個錯誤；`backend/app/core/audit_registry.py` 登錄六個 `user.*` 動作；`backend/app/core/openapi.py` 的不規則單數表加 `status`；新 Alembic revision 在 `users` 加 Seeder 保護觸發器（SQLite 與 PostgreSQL 各一套，可逆）。分層與交易順序見 system-design §分層與類別、§交易與寄信的順序
- **API**：七個新端點與五個新錯誤碼 `ACCOUNT_USER_EMAIL_EXISTS`、`ACCOUNT_SETUP_MAIL_FAILED`、`ACCOUNT_SEEDER_PROTECTED`、`ACCOUNT_LAST_ADMIN`、`ACCOUNT_SETUP_NOT_PENDING`；`openapi.json` 與前端產生的型別同步（api-contract）
- **前端**：`frontend/src/pages/admin-user-management/`、`frontend/src/features/admin/`（使用者管理與異動紀錄面板）、`frontend/src/features/auth/route-guards.tsx` 的 `RequireSystemAdminRoute`；新共用原語 `content-tabs`、`data-table`、`list-toolbar`、`pagination`、`sheet` 放 `frontend/src/components/ui/`（ui-design §元件樹）；畫面依 Ready gate 核可的五項例外 E-1～E-5（ui-design §已核可例外）
- **權限**：使用既有的 `admin.user_management.view`、`admin.user_management.manage`，沒有超出 PRD §權限矩陣「06 使用者管理」列（system-design §權限檢查點）
- **測試集答案**：本頁只碰帳號與帳號的異動紀錄，與任務、資料集、標準答案無交集（Hard Rule 5、6 無交集，system-analysis §角色與權限）
- **常駐文件**：`backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx`、`endpoint-authorization.mdx`（api-contract §常駐文件異動）、`frontend-routes.mdx`（ui-design §常駐文件異動）、`data-table-dictionary.mdx` 與 `database-schema.er.json`（system-design §資料模型異動）
- **驗收追溯**：`scenario-ledger.json` 的 01-05-S11、S18、S31、S38（`moved`／728）與 01-04-S89（`partial`／728）改為覆蓋；S59～S61 既有測試補 Scenario 標記；歸檔時依 `spec-delivery-progress` 更新 01-05 的實作進度

## 需求來源

- `docs/specs/00-prd.mdx` §角色清單、§權限矩陣「06 使用者管理」列、§模組依賴 第 1 列
- 規格 06-01 全頁：§使用角色、§業務流程、§規格（存取與分頁切換、帳號列表、邀請新帳號、編輯帳號、停用與啟用、異動紀錄、資料欄位）、§卡控機制、§邊界情況、§驗收標準 06-01-S01～S61、§已確認決議 Q1～Q12
- 規格 06-02 §固定格不能改、§已確認決議 Q6
- 規格 07-01 §導覽項目與可見性、§系統管理的次選單 第 2、5 條；07-01-S08、S22、S24、S49
- 規格 01-03 §業務流程「用連結設定新密碼」、§已確認決議 Q10、Q12、Q13、Q15
- 規格 01-05 §帳號被停用或重新啟用、§四種改動讓所有裝置重新登入、§登出紀錄只記真正的登出；01-05-S11、S18、S31、S38
- 規格 01-04 §已確認決議 Q21、Q34；01-04-S89
- 規格 07-03 §規格（被權限擋下帶回時的例外）、07-03-S10；規格 07-04 §規格（設定密碼信不是通知事件）
- ADR-003 D12、D13、D14；`docs/development/architecture.mdx` §部署與維運「寄信」列、§稽核與可追溯
- `openspec/changes/archive/2026-12-04-audit-log-core/clarification.md` Q1～Q4、T5、T7、T9、T13；`2026-11-29-reset-password/clarification.md` D9、D19、D24；`2026-11-27-sidebar-nav/clarification.md` §移出本次的驗收標準
- Issue #728 本文與留言（五批移交、Ready gate 對照紀錄）

## 待決問題

以下只列指標，不在本份作答；由 clarification 逐題處理。system-design、ui-design、api-contract 目前以各題的「建議」值設計。

**system-analysis §待決問題**

- 待決 1 範圍：**已定案**（維護者 2026-12-04：06-01 整頁加五批移交）
- 待決 2 S02 角色設定分頁在本單驗收或移交 #729（同 UI-1）
- 待決 3 只用 Google 登入的帳號算不算「尚未設定密碼」（同 T2）
- 待決 4 停用中、尚未設定密碼的帳號要不要出現重發與「信未寄出」（同 T3）
- 待決 5 管理員改受邀者 Email 後要不要自動補寄（同 T4）
- 待決 6 「設定密碼信寄不出去」以什麼為準（同 T1）
- 待決 7 改自己的 Email 或把自己降級後畫面怎麼走（同 T5）
- 待決 8 已匿名化的帳號在本頁怎麼呈現（同 T6）
- 待決 9 設定密碼信的語言與內容（同 T7）
- 待決 10 Ready gate 的畫面落差：**已定案**（維護者 2026-12-04 於 #728 核可 artifact「全部照圖」，即 ui-design §已核可例外 E-1～E-5）
- 待決 11 最後一位系統管理員的三條（S34、S40、S41）以沒有 Seeder 的測試資料驗（同 T9）

**system-design §技術待決問題**

- T1～T7、T9：分別對應上列待決 6、3、4、5、7、8、9、11 的技術方案
- T8 重複 Email 的錯誤碼與訊息（新碼 `ACCOUNT_USER_EMAIL_EXISTS` 或沿用 `ACCOUNT_EMAIL_IN_USE`）
- T10 搜尋在 SQLite 與 PostgreSQL 的大小寫差異與索引
- T11 保護規則拒絕訊息的字面（同 UI-8）
- T12 異動紀錄端點分頁（同 UI-11）
- T13 寫入衝突在兩種資料庫回不同錯誤碼

**ui-design §待決問題**

- UI-1 S02 角色設定分頁的落點（同待決 2）
- UI-2 系統角色在畫面上顯示「平台成員」「系統管理員」或 `user`／`super_admin`
- UI-3 新增表單的系統角色沒有預設值
- UI-4 「Email」與「電子郵件」在驗證訊息與搜尋提示的字面
- UI-5 停用確認的警告句與停用成功提示的字面
- UI-6 重發成功的字面
- UI-7 異動紀錄的差異與操作者的呈現文案
- UI-8 保護規則與非預期失敗的錯誤句（同 T11）
- UI-9 列表與異動紀錄的載入中、讀取失敗畫面
- UI-10 已核可例外 E-1～E-5 的英文字面
- UI-11 異動紀錄面板要不要分頁（同 T12）
- UI-12 帳號狀態網址值 `disabled` 與 API 值 `inactive` 的對照（標為對齊用、不需維護者決定）
