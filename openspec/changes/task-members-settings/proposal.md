# Proposal

## Why

任務詳情的「成員管理」分頁仍是「這個分頁尚未開放」，設定分頁的「標記說明」「抽樣設定」「審核設定」三個區塊也只有標題列與一句暫時說明（#763、#764 留下的位置）：任務建立之後，專案負責人沒有任何地方加入審核員與標記員、寄出邀請、停用或移除成員，也改不了兩組說明、抽樣筆數、最少標記者數、資料隔離與審核員名冊（規格 03-03 §成員管理、§移除與停用的後果、§調整任務設定 › 標記說明、抽樣設定、審核設定；PRD §角色清單「專案負責人：指派成員」、§跨模組流程「任務從建立到匯出」交接 1、2）。同時側欄與儀表板的「任務角色來源」對每個人都回答「沒有任務角色」（#720、#722 留下的接縫），自 #762 起建任務的人在外殼上仍被當成一般使用者。

本 change 是 issue #766（由 #753 依 Size gate 從 #732 拆出的第三張子卡，75 列 ≤ 75），接上述四塊並提供真實的任務角色讀取（維護者 2026-12-16 預設 17）。它是 #768 推進（發布時讀人數與名冊）、#770 標記進度、#772／#780／#781 作業與審核、#1115 指標門檻登錄、#1028 側欄收窄的共同前提。

## What Changes

- **設定分頁三個區塊的檢視與編輯**（沿用 #764 的外框與寫入骨架：一次只編一個區塊、未儲存保護、`revision` 前置條件、全有或全無）：
  - **標記說明**：標記員、審核員兩組說明文字與附件各自編輯，附件可下載；指引內容真的改過才新增一個指引版本，只改「開始標記前強制顯示」不跳版本；草稿與「等待 IAA 確認」時可編四個內容欄位，強制顯示只限草稿（新條件 `TASK_GUIDELINE_WRITABLE`，回 `409 TASK_GUIDELINE_LOCKED`／`TASK_NOT_DRAFT`）。新端點 `updateTaskGuideline`（multipart）、`getTaskGuidelineAttachment`（檔案串流，明文例外）。
  - **抽樣設定**：抽樣筆數、最少標記者數、資料隔離；小樣本忠告；關掉資料隔離要當下確認（前端確認視窗＋請求帶 `confirmIsolationOff`，否則 `409 TASK_ISOLATION_OFF_UNCONFIRMED`），隔離真的變動時在同一交易寫一筆稽核 `task.isolation_changed`；基本資料改類型重設抽樣筆數後，抽樣筆數旁標「已重設為預設值」直到下一次儲存抽樣設定（核准畫面 5）。**不含指標清單與目標門檻**（維護者 2026-12-17 裁定，移交 #1115）。新端點 `updateTaskSampling`。
  - **審核設定**：審核員名冊與仲裁者名冊兩份勾選清單，仲裁者是審核員的子集合、至少一位非仲裁者審核員；名冊人選只來自啟用中的審核員。新端點 `getTaskReviewRoster`、`updateTaskReviewRoster`。
  - `getTaskSettingsDetail` 加 `guideline`、`sampling`、`review`、`resetSettings` 四組欄位（只加欄位）；審核員讀得到三個區塊的內容但沒有「編輯」。
- **成員管理分頁**（八個任務範圍端點，掛 `task.members.manage`，審核員一律 `403`）：搜尋平台成員（關鍵字至少 2 個字、筆數上限、排除已持有該角色者）並加入為審核員或標記員；電子郵件邀請（部署有寄信服務時，當場寄、寄出才記下，失敗 `503` 且不寫）；成員清單（含「邀請中」列、分頁 `mm_page`／`mm_limit`）；停用、啟用、移除與確認視窗（人數不足警告、最後一位啟用中的專案負責人不能停用或移除，`409 TASK_LAST_LEADER`）；停用或移除審核員自動移出名冊、重新啟用恢復；審核指派區塊唯讀。新端點 `getTaskMemberOverview`、`getTaskMemberSearch`、`createTaskMembership`、`updateTaskMembershipStatus`、`deleteTaskMembership`（`204`）、`getTaskMembershipImpact`、`createTaskMemberInvitation`、`deleteTaskMemberInvitation`（`204`）。
- **成員失效時的交接點**（維護者 2026-12-17 裁定）：停用、移除在同一交易呼叫登錄的處理器（目前為空），作業與審核的數字由一個目前一律回 0 的讀取來源提供；作業退回、草稿作廢、審核負荷與爭議池、例外池的真實數字交給 #772、#780、#781 以登錄處理器與替換讀取來源接上，不改成員管理本身。
- **接受任務邀請**：信中連結落在 `/account/login?taskInvitation=…`；登入成功（含 Google 登入）或已登入的人打開這個連結時，前端呼叫 `createTaskInvitationAcceptance`，只有登入者目前的電子郵件等於受邀的電子郵件才成立；不論成立與否都照 01-01 §登入頁 第 8、9 條進儀表板，回應只有一個布林、不帶任務資訊。`account` 模組不呼叫 `task`。
- **任務角色彙總**：新端點 `getTaskRoleSummary` 只回登入者生效中的任務角色名稱集合（不帶任務識別碼、不看權限鍵）；前端的任務角色來源改讀它（讀取中、失敗、重試），側欄角色標示與儀表板版面因此依真實角色決定；有任務角色但沒有目前任務時角色標示讀作「一般使用者」（預設 18）。
- **資料表**：一個 Alembic migration——`task` 加 `min_annotators`（預設 2，CHECK ≥ 2）與 `reset_setting_keys`；`task_membership` 加唯一索引 `(task_id, id)`；新表 `task_reviewer_roster_member`、`task_member_invitation`。可逆，downgrade 會遺失名冊、未接受的邀請與兩欄的值（system-design §資料模型異動）。
- **錯誤碼**：新增 `TASK_GUIDELINE_LOCKED`、`TASK_ISOLATION_OFF_UNCONFIRMED`、`TASK_MEMBER_INVALID`、`TASK_MEMBER_DUPLICATE`、`TASK_MEMBER_ACCOUNT_UNAVAILABLE`、`TASK_LAST_LEADER`、`TASK_MEMBER_INVITATION_UNAVAILABLE`、`TASK_MEMBER_INVITATION_NOT_SENT`；沿用的碼不變（api-contract §錯誤碼與訊息）。
- **使用者看得到的行為變化**：任務角色接上之後，已建任務的人在儀表板從「還沒有任務角色」的入口卡換成專案負責人版面（目前只有頁首，區塊屬 #733、#736、#741；見待決問題 system-analysis 17）。成員異動會讓任務的 `revision` 前進，設定分頁拿舊版本儲存會得到 `409 TASK_SETTINGS_CONFLICT`（system-design SD-3）。
- **BREAKING**：無。既有端點的路徑、欄位與 operationId 不變，`getTaskSettingsDetail` 只加欄位；`TASK_NOT_DRAFT` 多了會回它的端點，碼、HTTP 狀態與訊息不變（api-contract 開頭）。

## Capabilities

### New Capabilities

- `task-members`：任務詳情的成員管理分頁——進入條件與 `mm_page`／`mm_limit`；搜尋平台成員的隱私限制、筆數上限與加入；成員清單（含邀請中列）的欄位與排序；停用、啟用、移除與確認視窗的內容、人數不足警告、最後一位專案負責人保護；停用移除對審核員名冊的影響與重新啟用的恢復；成員失效時的交接點與作業數字來源；審核指派區塊唯讀；八個端點的授權、遮蔽與錯誤；06-02-S43 失效的成員身分被拒絕。
- `task-invitations`：以電子郵件邀請還沒加入任務的人——寄出條件（寄信服務、格式、重複）、邀請信內容與不含答案、移除邀請、受邀者從登入頁（含註冊與 Google 登入）接受邀請的條件與落點、接受端點不外露任務資訊。
- `task-role-summary`：登入者在所有任務生效中的任務角色名稱彙總——端點的回應與遮蔽，以及前端任務角色來源的讀取中、失敗、重試與失效時機（接受邀請、成員異動改到自己），供側欄與儀表板共用。

### Modified Capabilities

- `task-settings`：加上標記說明、抽樣設定、審核設定三個區塊的檢視、編輯、檢查與儲存（含指引版本、附件下載、強制顯示只限草稿、關掉隔離的確認與異動紀錄、名冊規則）；「讀取任務設定只回存著的設定值與版本」加四組欄位；「設定端點依授權四段擋下」與「標記員從設定端點取不到任何設定或答案」擴及五個新端點；「每個區塊的編輯入口依角色與任務狀態呈現」改成五個區塊都開放、標記說明在等待 IAA 確認時可用；「儲存基本資料……」加上重設抽樣筆數的標記。
- `task-detail`：「尚未開放的分頁只顯示一句暫時說明」拿掉成員管理（剩標記進度、標記結果、工時紀錄）；「網址只記檢視座標且無效值安靜退回」由成員管理認領 `mm_page`、`mm_limit`，超出總頁數時以取代的方式退回第一頁（S71）。
- `page-url-params`：「頁碼式表格的頁次與每頁筆數以 page 與 limit 記在網址」與「寫網址時保留不認識的參數」加上帶字首的參數（成員管理的 `mm_page`、`mm_limit`），預設行為不變（ui-design §共用層的異動）。
- `app-shell-sidebar`：「角色標示與第三個導覽項依任務角色來源」從「本次對每個人都回答沒有任務角色」改成依真實讀取，沒有目前任務時角色標示讀作「一般使用者」；07-01 的七條移交 Scenario 是否在本 change 驗，見待決問題。
- `dashboard`：任務角色來源接上真實讀取後的讀取中、失敗、重試（錯誤畫面依 `error-trace-display` 帶追蹤碼、重試焦點）與「讀取失敗不清掉登入狀態」的重新整理那一段（#722 移交的三項）。
- `account-login`：登入頁讀 `taskInvitation` 參數，登入成功（含 Google 登入）後先送接受邀請，再照原落點；登入頁不顯示任何邀請說明。
- `auth-guard`：「已登入的人不會看到只給未登入的人的頁面」加上：已登入的人打開帶 `taskInvitation` 的登入頁時，導向落點前先送接受邀請。
- `frontend-i18n`：「介面文字只取自語言檔」的 `taskDetail` 範圍加上成員管理與三個區塊；邀請信的文字不放前端語言檔。
- `task-creation`：03-02-S188、S199、S200 三個 Scenario 拿掉「在任務詳情查看移交 #766」的註記，改指向本 change 在 `task-settings`、`task-members` 的對應 Scenario。

不修改（行為不變，只沿用或在真實頁面驗收）：`permission-authorization`（生效成員只認啟用中、未封存，本 change 只是讓停用移除真的發生）、`audit-log`（「新增一種動作只加一筆登錄」本來就涵蓋 `task.isolation_changed`）、`mail-delivery`（邀請信用既有的當場寄與「信件參數與紀錄不含測試集答案」）、`upload-storage`、`task-overview`、`workspace-tabs`（成員管理沒有未儲存狀態，ui-design U12）、`frontend-routing`（沒有新路由）。

## Impact

- **後端**（system-design §元件清單）：`backend/app/modules/task/` 新增 `router/settings_sections.py`、`router/members.py`、`router/self_service.py`，service 層 `guideline_update.py`、`section_update.py`、`refusal.py`、`members.py`、`member_invitations.py`、`member_directory.py`、`member_lapse.py`、`workload.py`、`invitation_mail.py`、`role_summary.py`，repository 層 `sections.py`、`rosters.py`、`member_writes.py`、`invitations.py`，models `rosters.py`、`invitations.py`，`schemas/members.py`、`schemas/self_service.py`；修改 `service/conditions.py`（`TaskDraftCondition` → `TaskStatusCondition`，`TASK_DRAFT_ONLY` 行為不變）、`service/settings.py`、`service/settings_update.py`、`repository/settings.py`、`repository/memberships.py`、`models/tasks.py`、`models/memberships.py`、`schemas/settings.py`、`errors.py`。`account` 模組新增 `service/member_accounts.py` 與 `UserRepository` 三個查詢；`backend/pyproject.toml` independence 契約加 `task.service.member_directory -> account.service` 一條。`app/main.py` 的 `task` tag 說明、`app/i18n/{zh-TW,en}/messages.json`、`backend/openapi.json`（15 個新操作、1 個修改）。
- **後端共用層**：只改 `app/core/audit_registry.py` 的 `AUDIT_ACTIONS` 加一筆 `task.isolation_changed`；`audit.py`、`authz.py` 與其他 `core` 介面不變（system-design §給使用者的介面說明）。
- **資料庫**：一個 Alembic revision（接在 `be8c6af4c475` 之後，`dba`）；SQLite 與 PostgreSQL 都不重建既有表；字典 `data-table-dictionary.mdx` 與 `database-schema.er.json` 已在規劃時改寫，實作後由 `dba` 依 migration 校正。
- **前端**（ui-design §元件樹）：新目錄 `frontend/src/features/task-management/task-detail/members/`、`settings/guideline/`、`settings/sampling/`、`settings/review/`；修改 `task-detail-view.tsx`、`settings/settings-tab.tsx`、`settings/edit-access.ts`、`features/auth/login/`；`task-new/guidelines/` 的元件擴充「已存的附件」列；Orval 產物；`taskDetail` 語言檔。
- **前端共用層**（ui-design §共用層的異動）：`frontend/src/features/app-shell/task-role-source.ts`（換成真實讀取）、`frontend/src/app/`（已登入者帶邀請參數時導向前先接受邀請）、`frontend/src/lib/use-page-params.ts`（字首選項）、`frontend/src/lib/task-roles.ts`（與產生的列舉怎麼收斂，SD-11 交 design）；`frontend/src/components/ui/button.tsx` 的 `warning-soft` 變體只在 W4 定案時加。依 `AGENTS.md` Dispatch，本 change 動到 `backend/app/core/` 與前端共用層，**實作期間不能與其他產品程式單同一波平行**（system-design SD-13）。
- **E2E**：`e2e/task-management/` 加成員管理、三個區塊與接受邀請的旅程；非草稿任務以測試資料產生；寄信用既有的非正式層替身。
- **常駐文件**：`backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx`、`endpoint-authorization.mdx`（api-contract §常駐文件異動，端點 51 → 66）、`frontend-routes.mdx`（ui-design §常駐文件異動，已在規劃時寫入）由寫那段程式的實作角色依程式校正；字典與 ER 由 `dba` 校正。`docs/specs/03-task-management/index.mdx`、`02-dashboard/index.mdx`、`06-admin/index.mdx`、`07-shared/index.mdx` 的實作進度欄由 `ops` 於歸檔時更新；`scenario-ledger.json` 依下方帳登記。
- **權限與答案隔離**：不超出 PRD §權限矩陣「03 任務詳情」（專案負責人 `R/E`、審核員 `R`、標記員 `—`）；設定讀取看 `task.detail.view`，設定寫入與名冊人選看 `task.detail.edit`，成員管理看 `task.members.manage`，三個鍵都已啟用。審核員那一組說明只給讀得到任務詳情的專案負責人與審核員，標記員在第 3 步被擋；電子郵件、帳號識別碼與目前已在任務數量只給專案負責人；邀請信與寄信紀錄、稽核摘要、錯誤回應都不帶答案、檔名或使用者送來的值；網址不放姓名、電子郵件或搜尋關鍵字（Hard Rule 6）。沒有依輸出類型、大分類或任務類型分支的程式，可指派角色與狀態值由既有常數推出，交接處理器與數字來源以登錄與介面替換（Hard Rule 5）。
- **相依**：沿用 #763（`task-detail`、`task-overview`）、#764（`task-settings`）、#1019（`permission-authorization`）、#762（`task-creation`）、#756（`mail-delivery`）、#757（`audit-log`）、`upload-storage`、`page-url-params`；被 #768、#770、#772、#780、#781、#767、#1115、#1028、#733／#736／#741 依賴。

### 驗收範圍

- 規格 03-03 §驗收標準 S77、S116–S145、S148、S150、S151、S158–S188、S242、S324–S326、S343–S348，共 75 列（issue #766，2026-12-17 重數）。
- 移交進來：#763 的 S55、S71（partial，本 change 驗成員內容與退回第一頁）；#764 的 S157（moved）與 S85、S91、S156（partial，本 change 驗三個區塊那一半）；#762 的 03-02-S188、S199、S200（partial，本 change 驗任務詳情那一半）；#729 的 06-02-S43（moved）；#720 的 07-01 七條、#722 的 02-01 三項（歸屬見待決問題）。

### 部分驗收與移交

依維護者 2026-12-17 裁定（已定；最後由 clarification 寫入帳本）：

| 規格頁 | Scenario                           | 帳      | 接手  | 本 change 驗的那一半                                 |
| :----- | :--------------------------------- | :------ | :---- | :--------------------------------------------------- |
| 03-03  | S121 抽樣設定的檢視欄位            | partial | #1115 | 門檻以外的欄位                                       |
| 03-03  | S125、S126、S127、S128、S148、S151 | moved   | #1115 | —                                                    |
| 03-03  | S174                               | partial | #780  | 審核負荷的欄位與形狀（數字為 0）                     |
| 03-03  | S179、S181                         | partial | #772  | 停用、啟用與呼叫交接點；啟用不取回作業               |
| 03-03  | S180                               | moved   | #772  | —                                                    |
| 03-03  | S184、S186、S187                   | partial | #780  | 審核指派區塊的列、唯讀、名冊改了列跟著變（數字為 0） |
| 03-03  | S188                               | partial | #781  | 兩列池子的位置與字面（數字為 0）                     |
| 03-03  | S326、S344、S345                   | partial | #780  | 移除、停用、啟用與名冊移出或恢復；待審退回那一半交出 |

待 clarification 定案（建議）：

| 規格頁 | Scenario                                            | 建議                                                                                            | 依據                                |
| :----- | :-------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :---------------------------------- |
| 03-03  | S120、S123                                          | moved → #768（回合不存在）                                                                      | system-design §關鍵情境             |
| 07-01  | #720 移交的七條                                     | 本 change 驗任務角色讀取可得的部分，S05、S06 等「目前任務是標記員」的情境 partial → #773、#1028 | system-analysis 待決 16、SD 待決 16 |
| 02-01  | #722 移交的三項                                     | 本 change 驗（前端）                                                                            | system-analysis 待決 17             |
| —      | 標記員讀指引只回標記員那一組（#762 移交的實作事項） | moved → #777                                                                                    | system-analysis 待決 18             |

### 不做的事

- 推進試標與正式標記、發布時的人數與名冊檢查、回合與修訂紀錄（#768）；本 change 只在確認視窗警告「之後發布會被擋」。
- 未指派標記作業的重新指派與排除、標記進度、爭議與例外池的處置、標記結果與匯出（#770）；作業退回、草稿作廢、待審重新分派與真實的審核負荷、池子數字（#772、#780、#781）。
- 各輸出類型的主指標與預設門檻登錄、抽樣設定的指標清單與目標門檻、門檻的重設標記（#1115）；IAA 的計算與判定（#767、#784、#785）。
- 側欄依任務角色停用導覽項與資料集權限收窄（#1028）；儀表板各角色版面的區塊內容（#733、#736、#741）。
- 伺服器記錄「目前任務」；邀請連結的有效期限；成員異動的稽核紀錄（各見待決問題）。
- 修改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`；原型同步依 ui-design §原型同步備註，由 `ops` 歸檔時開或補同步單。

### 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「03 任務詳情」列與表下條列、§角色清單（專案負責人、審核員）、§系統情境 Resend 那一列、§跨模組流程「任務從建立到匯出」交接 1、2、4、§共用狀態機（試標完成條件）、§模組依賴「03 任務管理｜任務設定、成員指派」
- 規格 03-03 §調整任務設定 › 標記說明 第 1–12 條、› 抽樣設定 第 1–18 條、› 審核設定 第 1–16 條；§誰能編輯、什麼時候能編輯 表與第 11–24 條；§成員管理 第 1–31 條；§移除與停用的後果 表與第 1–8 條；§資料隔離 第 1–12 條；§未指派的標記作業 第 13 條；§誰進得來、誰看得到哪些分頁 第 1、2、4–6 條；§網址與畫面狀態同步 第 6–9 條；§資料欄位（system-analysis §需求依據 所列各列）；§卡控機制、§邊界情況（system-analysis §需求依據 所列各列）；§已確認決議 Q17、Q18、Q20、Q27、Q28、Q33–Q35、Q39、Q46、Q50、Q51、Q72–Q79
- 規格 03-02 §啟動設定 第 1–8 條、§標記說明 第 1–8 條、S188、S199、S200
- 規格 05-02 §八種輸出類型各自的主指標與門檻 第 1–13 條、§標記員風險評估 第 3、4 條（只作為移交 #1115 與待決的依據）
- 規格 01-01 §登入頁 第 8、9 條；規格 01-02 §已確認決議（沒有寄信服務時關閉自行註冊）
- 規格 07-01 §導覽項目與可見性 第 4–6 條與角色標示條列；規格 02-01 §這一頁顯示哪一種版面、§讀取任務角色時的載入與失敗；規格 06-02 S43；規格 07-04（失去任務角色後已收到的通知不回收）
- `docs/specs/glossary.mdx`：仲裁者、資料隔離、指引版本；權限名詞「編輯任務設定」「管理任務成員與任務角色」「推進任務生命週期」
- issue #766 本文（從 #722、#729、#1019、#762、#763、#764 移交的驗收與實作事項）；留言「驗收移交：側欄導覽（#720）」、#852 的提醒、#1004 的規格缺口備忘、Ready gate 對照紀錄（維護者 2026-12-16，題 7、9–12，預設 11、13–19，落差表 A1–D15）、「缺的畫面已核准」（畫面 5–9 與 2026-12-16 更正）、維護者裁定（2026-12-17，作業資料與門檻登錄）
- `AGENTS.md` Hard Rule 5、6，Size gate「Shared infrastructure first」，Dispatch 的共用層清單；`security-agent-rules.mdx` S3
- 本 change 的 `system-analysis.md`、`system-design.md`（SD-1–SD-14）、`ui-design.md`（E1–E3、W1–W11、U1–U13）、`api-contract.md`（AC-1–AC-4、§Scenario 對照）

## 待決問題

以下都交給 clarification 一次處理；本 proposal 不替任何一題做決定，Capabilities 與 Impact 依設計目前的寫法列出，定案不同時回修受影響的產出。

- **system-analysis 待決 3–23**（1、2 已由維護者 2026-12-17 裁定）：最少標記者數初值（3，設計採預設 2）；門檻沒填與重設（4，已隨裁定移交 #1115）；05-02 判定用哪個門檻（5，移交 #784、#785）；風險等級覆寫欄位（6，需求矛盾 M4，設計不加）；審核設定與關掉隔離看哪一格權限（7、8，需求矛盾 M2、M3，設計都看 `task.detail.edit`）；哪些狀態能異動成員（9，設計為未封存的任何狀態）；接受邀請的條件（10，需求矛盾 M5，可能涉及 01-01、01-02 的 `spec-writing`）；重複判斷依電子郵件或帳號（11）；邀請是否過期（12）；當場寄或排入背景（13）；搜尋範圍與上限（14，設計 20 筆、只找啟用中帳號）；重新啟用一律恢復勾選（15）；07-01 七條與「目前任務」（16）；儀表板版面還沒有內容（17）；標記員只讀標記員那一組在不在本 change（18）；建立時就關掉隔離的任務要不要補確認（19，需求矛盾 M6，需維護者）；隔離異動顯示什麼（20）；最後活動與加入時間（21）；字面與英文版（22）；業務流程補回規格 03-03（23，`spec-writing`）。
- **system-analysis 需求矛盾 M7**：`data-field-inventory.mdx` 的任務角色仍寫兩種；system-design SD-9 建議撤銷該工作項目（總帳是凍結快照），待 clarification 確認是否從 #1019 移交的事項中拿掉。
- **system-design SD-1–SD-12**：重設標記存在伺服器（SD-1）、關隔離的確認也在請求上（SD-2）、成員異動前進 `revision`（SD-3）、`invited` 狀態值不從 CHECK 拿掉（SD-4）、成員異動不寫稽核（SD-5）、任務角色彙總不看權限鍵（SD-6）、`audit_events.task_id` 的 FK 另開單（SD-7）、規格 03-03 資料規劃入口補 `task_member_invitation`（SD-8，需維護者以 `spec-writing`）、搜尋結果「帳號」與「電子郵件」同值（SD-10）、前端任務角色列舉的收斂（SD-11，交 design）、邀請信帶任務名稱（SD-12）。
- **ui-design W1–W11、U1–U13**：與原型的差異（W1–W11，含 W4 共用 `Button` 新變體這一項共用層修改）與文案、英文版待 clarification 依授權定案；U1–U3、U9 已由 api-contract 定案，其餘對應上面的 system-analysis 待決。
- **api-contract AC-1–AC-4**：設計定案改判時影響的欄位與碼（AC-1）、確認視窗的作業數在交接前恆為 0（AC-2，已知）、`TASK_GUIDELINE_LOCKED` 的畫面唯讀原因（AC-3）、邀請信中英文案（AC-4）。
