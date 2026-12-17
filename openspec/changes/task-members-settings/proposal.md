# Proposal

## Why

任務詳情的「成員管理」分頁仍是「這個分頁尚未開放」，設定分頁的「標記說明」「抽樣設定」「審核設定」三個區塊也只有標題列與一句暫時說明（#763、#764 留下的位置）：任務建立之後，專案負責人沒有任何地方加入審核員與標記員、寄出邀請、停用或移除成員，也改不了兩組說明、抽樣筆數、最少標記者數、資料隔離與審核員名冊（規格 03-03 §成員管理、§移除與停用的後果、§調整任務設定 › 標記說明、抽樣設定、審核設定；PRD §角色清單「專案負責人：指派成員」、§跨模組流程「任務從建立到匯出」交接 1、2）。同時側欄與儀表板的「任務角色來源」對每個人都回答「沒有任務角色」（#720、#722 留下的接縫），自 #762 起建任務的人在外殼上仍被當成一般使用者。

本 change 是 issue #766（由 #753 依 Size gate 從 #732 拆出的第三張子卡，75 列 ≤ 75），接上述四塊並提供真實的任務角色讀取（維護者 2026-12-16 預設 17）。它是 #768 推進（發布時讀人數與名冊）、#770 標記進度、#772／#780／#781 作業與審核、#1115 指標門檻登錄、#1028 側欄收窄的共同前提。

## What Changes

- **設定分頁三個區塊的檢視與編輯**（沿用 #764 的外框與寫入骨架：一次只編一個區塊、未儲存保護、`revision` 前置條件、全有或全無）：
  - **標記說明**：標記員、審核員兩組說明文字與附件各自編輯，附件可下載；指引內容真的改過才新增一個指引版本，只改「開始標記前強制顯示」不跳版本；草稿與「等待 IAA 確認」時可編四個內容欄位，強制顯示只限草稿（新條件 `TASK_GUIDELINE_WRITABLE`，回 `409 TASK_GUIDELINE_LOCKED`／`TASK_NOT_DRAFT`）。新端點 `updateTaskGuideline`（multipart）、`getTaskGuidelineAttachment`（檔案串流，明文例外）。
  - **抽樣設定**：抽樣筆數、最少標記者數、資料隔離；小樣本忠告；關掉資料隔離要當下確認（前端確認視窗＋請求帶 `confirmIsolationOff`，否則 `409 TASK_ISOLATION_OFF_UNCONFIRMED`），隔離真的變動時在同一交易寫一筆稽核 `task.isolation_changed`；基本資料改類型重設抽樣筆數後，抽樣筆數旁標「已重設為預設值」直到下一次儲存抽樣設定（核准畫面 5）。**不含指標清單與目標門檻**（維護者 2026-12-17 裁定，移交 #1115）。新端點 `updateTaskSampling`。
  - **審核設定**：審核員名冊與仲裁者名冊兩份勾選清單，仲裁者是審核員的子集合、至少一位非仲裁者審核員；名冊人選只來自啟用中的審核員；名冊的讀取與寫入都看 `task.members.manage`，「編輯」依 `viewer.canManageMembers` 顯示（clarification Q3）。新端點 `getTaskReviewRoster`、`updateTaskReviewRoster`。
  - `getTaskSettingsDetail` 加 `guideline`、`sampling`、`review`、`resetSettings` 四組欄位（只加欄位）；審核員讀得到三個區塊的內容但沒有「編輯」。
- **成員管理分頁**（八個任務範圍端點，掛 `task.members.manage`，審核員一律 `403`）：搜尋平台成員（關鍵字至少 2 個字、筆數上限、排除已持有該角色者）並加入為審核員或標記員；電子郵件邀請（部署有寄信服務時，當場寄、寄出才記下，失敗 `503` 且不寫）；成員清單（含「邀請中」列、分頁 `mm_page`／`mm_limit`）；停用、啟用、移除與確認視窗（人數不足警告、最後一位啟用中的專案負責人不能停用或移除，`409 TASK_LAST_LEADER`）；停用或移除審核員自動移出名冊、重新啟用恢復；審核指派區塊唯讀。新端點 `getTaskMemberOverview`、`getTaskMemberSearch`、`createTaskMembership`、`updateTaskMembershipStatus`、`deleteTaskMembership`（`204`）、`getTaskMembershipImpact`、`createTaskMemberInvitation`、`deleteTaskMemberInvitation`（`204`）。
- **成員失效時的交接點**（維護者 2026-12-17 裁定）：停用、移除在同一交易呼叫登錄的處理器（目前為空），作業與審核的數字由一個目前一律回 0 的讀取來源提供；作業退回、草稿作廢、審核負荷與爭議池、例外池的真實數字交給 #772、#780、#781 以登錄處理器與替換讀取來源接上，不改成員管理本身。
- **接受任務邀請**：信中連結落在 `/account/login?taskInvitation=…`；登入成功（含 Google 登入）或已登入的人打開這個連結時，前端呼叫 `createTaskInvitationAcceptance`，只有登入者目前的電子郵件等於受邀的電子郵件才成立；不論成立與否都照 01-01 §登入頁 第 8、9 條進儀表板，回應只有一個布林、不帶任務資訊。`account` 模組不呼叫 `task`。
- **任務角色彙總**：新端點 `getTaskRoleSummary` 只回登入者生效中的任務角色名稱集合（不帶任務識別碼、不看權限鍵）；前端的任務角色來源改讀它（讀取中、失敗、重試），側欄角色標示與儀表板版面因此依真實角色決定；有任務角色但沒有目前任務時角色標示讀作「一般使用者」（預設 18）。
- **資料表**：一個 Alembic migration——`task` 加 `min_annotators`（預設 2，CHECK ≥ 2）與 `reset_setting_keys`；`task_membership` 加唯一索引 `(task_id, id)`；新表 `task_reviewer_roster_member`、`task_member_invitation`。可逆，downgrade 會遺失名冊、未接受的邀請與兩欄的值（system-design §資料模型異動）。
- **錯誤碼**：新增 `TASK_GUIDELINE_LOCKED`、`TASK_ISOLATION_OFF_UNCONFIRMED`、`TASK_MEMBER_INVALID`、`TASK_MEMBER_DUPLICATE`、`TASK_MEMBER_ACCOUNT_UNAVAILABLE`、`TASK_LAST_LEADER`、`TASK_MEMBER_INVITATION_UNAVAILABLE`、`TASK_MEMBER_INVITATION_NOT_SENT`；沿用的碼不變（api-contract §錯誤碼與訊息）。
- **使用者看得到的行為變化**：任務角色接上之後，已建任務的人在儀表板從「還沒有任務角色」的入口卡換成專案負責人版面（目前只有頁首，區塊屬 #733、#736、#741；維護者裁定照常接上，列進 PR 的「待維護者確認」，clarification Q9）。成員異動會讓任務的 `revision` 前進，設定分頁拿舊版本儲存會得到 `409 TASK_SETTINGS_CONFLICT`（system-design SD-3）。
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
- `app-shell-sidebar`：「角色標示與第三個導覽項依任務角色來源」從「本次對每個人都回答沒有任務角色」改成依真實讀取，沒有目前任務時角色標示讀作「一般使用者」；07-01 的七條移交 Scenario 的歸屬依 clarification Q10（S04、S16、S18 本 change 完整驗收；S03 partial，本 change 驗讀作「審核作業」，與標記工作區入口麵包屑一致那一半交 #777；S05、S06、S14 partial 交 #1028）。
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
- **前端共用層**（ui-design §共用層的異動）：`frontend/src/features/app-shell/task-role-source.ts`（換成真實讀取）、`frontend/src/lib/use-page-params.ts`（字首選項）；`frontend/src/lib/task-roles.ts` 是前端任務角色列舉的依據，**不修改**，由新的型別測試 `features/app-shell/task-role-source.types.test.ts` 確認它與生成型別一致（SD-11、design D11、D17）；`frontend/src/components/ui/button.tsx` 的 `warning-soft` 變體（W4，Q11）。已登入者帶邀請參數時導向前先接受邀請的 `PublicOnlyRoute` 在 `frontend/src/features/auth/route-guards.tsx`，不在 `frontend/src/app/`（clarification P5）。依 `AGENTS.md` Dispatch，本 change 動到 `backend/app/core/audit_registry.py`、`frontend/src/features/app-shell/`、`frontend/src/lib/` 與 `frontend/src/components/ui/button.tsx`，**實作期間單獨一波，不能與其他產品程式單平行**（system-design SD-13）。
- **公開入口**：`frontend/nginx.conf` 為 `task-guideline` 加 multipart 的上傳上限（照建立任務），並把新的 JSON 寫入（`task-sampling`、`task-review-roster`、`task-memberships`、`task-membership-statuses`、`task-member-invitations`、`task-invitation-acceptances`）放寬到 3m，讓後端回 JSON `413`（design D16，比照 #764）。
- **E2E**：`e2e/task-management/` 加成員管理、三個區塊與接受邀請的旅程；`e2e/public-entry/` 加經 Nginx 的上傳與 body 上限旅程；非草稿任務以測試資料產生；寄信用既有的非正式層替身。
- **常駐文件**：`backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx`、`endpoint-authorization.mdx`（api-contract §常駐文件異動，端點 51 → 66）、`frontend-routes.mdx`（ui-design §常駐文件異動，已在規劃時寫入）由寫那段程式的實作角色依程式校正；字典與 ER 由 `dba` 校正。`docs/specs/03-task-management/index.mdx`、`02-dashboard/index.mdx`、`06-admin/index.mdx`、`07-shared/index.mdx` 的實作進度欄由 `ops` 於歸檔時更新；`scenario-ledger.json` 依下方帳登記。
- **權限與答案隔離**：不超出 PRD §權限矩陣「03 任務詳情」（專案負責人 `R/E`、審核員 `R`、標記員 `—`）；設定讀取看 `task.detail.view`，設定寫入（含關掉資料隔離，Q4）看 `task.detail.edit`，審核名冊的讀取（`getTaskReviewRoster`）與寫入（`updateTaskReviewRoster`）以及成員管理看 `task.members.manage`（Q3），三個鍵都已啟用。審核員那一組說明只給讀得到任務詳情的專案負責人與審核員，標記員在第 3 步被擋；電子郵件、帳號識別碼與目前已在任務數量只給專案負責人；邀請信與寄信紀錄、稽核摘要、錯誤回應都不帶答案、檔名或使用者送來的值；網址不放姓名、電子郵件或搜尋關鍵字（Hard Rule 6）。沒有依輸出類型、大分類或任務類型分支的程式，可指派角色與狀態值由既有常數推出，交接處理器與數字來源以登錄與介面替換（Hard Rule 5）。
- **相依**：沿用 #763（`task-detail`、`task-overview`）、#764（`task-settings`）、#1019（`permission-authorization`）、#762（`task-creation`）、#756（`mail-delivery`）、#757（`audit-log`）、`upload-storage`、`page-url-params`；被 #768、#770、#772、#780、#781、#767、#1115、#1028、#733／#736／#741 依賴。

### 驗收範圍

- 規格 03-03 §驗收標準 S77、S116–S145、S148、S150、S151、S158–S188、S242、S324–S326、S343–S348，共 75 列（issue #766，2026-12-17 重數）。
- 移交進來（歸屬依 clarification Q10）：#763 的 S55、S71（partial，本 change 驗成員內容與退回第一頁）；#764 的 S157（moved）與 S85、S156（partial，本 change 驗三個區塊那一半）、S91（partial，本 change 以最少標記者數不合法驗全有或全無，以門檻當例子的那一半改交 #1115）；#762 的 03-02-S188、S199、S200（partial，本 change 驗任務詳情那一半）；#729 的 06-02-S43（moved）；#720 的 07-01 七條、#722 的 02-01 三項。

### 部分驗收與移交

依維護者 2026-12-17 裁定與 `clarification.md`（Q1、Q2、Q9、Q10；預設 19「檢視任務列表」被關掉時的儀表板入口，維持點了之後擋下並說明，已由 2026-12-16 裁定，不另列）。

整條交出（moved）：

| 規格頁 | Scenario                                | 接手  |
| :----- | :-------------------------------------- | :---- |
| 03-03  | S125 指標不給選                         | #1115 |
| 03-03  | S126 只有登錄過門檻的才有輸入框         | #1115 |
| 03-03  | S127 門檻填到不允許的輸出類型會整筆拒絕 | #1115 |
| 03-03  | S128 校準之後輸入框自動出現             | #1115 |
| 03-03  | S148 門檻填到 0 到 1 以外會被擋         | #1115 |
| 03-03  | S151 輸出類型全都還沒校準               | #1115 |
| 03-03  | S180 接手的人看不到前任的草稿           | #772  |
| 03-03  | S120 回合釘住當時的指引版本             | #768  |
| 03-03  | S123 已建立的回合顯示實際筆數           | #768  |

部分驗收（partial，本 change 驗前一半，後一半交接手）：

| 規格頁 | Scenario                              | 本 change 驗                     | 接手  |
| :----- | :------------------------------------ | :------------------------------- | :---- |
| 03-03  | S121 抽樣設定的檢視欄位               | 門檻以外的欄位                   | #1115 |
| 03-03  | S174 審核負荷的已指派是推導值         | 欄位與形狀（數字 0）             | #780  |
| 03-03  | S179 停用標記員保留已提交、退回未提交 | 停用與呼叫交接點                 | #772  |
| 03-03  | S181 重新啟用不會自動取回作業         | 啟用且不取回                     | #772  |
| 03-03  | S184 審核指派區塊恆為唯讀             | 唯讀與位置（數字 0）             | #780  |
| 03-03  | S186 審核指派與成員清單一致           | 名單一致（數字 0）               | #780  |
| 03-03  | S187 改了審核員名冊負荷即時反映       | 名冊改動即時反映（數字 0）       | #780  |
| 03-03  | S188 爭議池與例外池兩列唯讀           | 兩列位置與字面（數字 0）         | #781  |
| 03-03  | S326 移除有待審的審核員               | 移出名冊                         | #780  |
| 03-03  | S344 停用審核員會移出名冊             | 移出名冊與警告                   | #780  |
| 03-03  | S345 重新啟用審核員會恢復勾選         | 恢復勾選                         | #780  |
| 03-03  | S91 一次儲存是全有或全無              | 以最少標記者數不合法驗全有或全無 | #1115 |
| 07-01  | S03 審核員看到審核作業                | 讀作「審核作業」                 | #777  |
| 07-01  | S05 標記員看到標記作業                | 角色來源與任務詳情頁上的呈現     | #1028 |
| 07-01  | S06 標記員的角色標示讀作標記員        | 同上                             | #1028 |
| 07-01  | S14 在別的任務有角色時點擊標記作業    | 角色來源非空                     | #1028 |

07-01 的 S04、S16、S18 在本 change 完整驗收；02-01 的三項、03-02-S188／S199／S200 的任務詳情那一半、06-02-S43 在本 change 驗（Q10）。

另交接的實作事項（不是驗收列）：#762 移交的「標記員只讀標記員那一組說明」整條交 #777（Q9）；`plan_resets` 加門檻鍵隨 #1115。ops 歸檔時在 #1115、#772、#780、#781、#768、#777、#1028 的本文寫「從 #766 移交的驗收」。

### 不做的事

- 推進試標與正式標記、發布時的人數與名冊檢查、回合與修訂紀錄（#768）；本 change 只在確認視窗警告「之後發布會被擋」。
- 未指派標記作業的重新指派與排除、標記進度、爭議與例外池的處置、標記結果與匯出（#770）；作業退回、草稿作廢、待審重新分派與真實的審核負荷、池子數字（#772、#780、#781）。
- 各輸出類型的主指標與預設門檻登錄、抽樣設定的指標清單與目標門檻、門檻的重設標記（#1115）；IAA 的計算與判定（#767、#784、#785）。
- 側欄依任務角色停用導覽項與資料集權限收窄（#1028）；儀表板各角色版面的區塊內容（#733、#736、#741）。
- 伺服器記錄「目前任務」；邀請連結的有效期限（邀請不過期，Q6）；成員異動的稽核紀錄（只有隔離異動寫稽核，Q6）。
- 修改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`；原型同步依 ui-design §原型同步備註，由 `ops` 歸檔時開或補同步單。

### 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「03 任務詳情」列與表下條列、§角色清單（專案負責人、審核員）、§系統情境 Resend 那一列、§跨模組流程「任務從建立到匯出」交接 1、2、4、§共用狀態機（試標完成條件）、§模組依賴「03 任務管理｜任務設定、成員指派」
- 規格 03-03 §調整任務設定 › 標記說明 第 1–12 條、› 抽樣設定 第 1–18 條、› 審核設定 第 1–16 條；§誰能編輯、什麼時候能編輯 表與第 11–24 條；§成員管理 第 1–31 條；§移除與停用的後果 表與第 1–8 條；§資料隔離 第 1–12 條；§未指派的標記作業 第 13 條；§誰進得來、誰看得到哪些分頁 第 1、2、4–6 條；§網址與畫面狀態同步 第 6–9 條；§資料欄位（system-analysis §需求依據 所列各列）；§卡控機制、§邊界情況（system-analysis §需求依據 所列各列）；§已確認決議 Q17、Q18、Q20、Q27、Q28、Q33–Q35、Q39、Q46、Q50、Q51、Q72–Q79
- 規格 03-02 §啟動設定 第 1–8 條、§標記說明 第 1–8 條、S188、S199、S200
- 規格 05-02 §八種輸出類型各自的主指標與門檻 第 1–13 條、§標記員風險評估 第 3、4 條（只作為移交 #1115 與 Q2 的依據）
- 規格 01-01 §登入頁 第 8、9 條；規格 01-02 §已確認決議（沒有寄信服務時關閉自行註冊）
- 規格 07-01 §導覽項目與可見性 第 4–6 條與角色標示條列；規格 02-01 §這一頁顯示哪一種版面、§讀取任務角色時的載入與失敗；規格 06-02 S43；規格 07-04（失去任務角色後已收到的通知不回收）
- `docs/specs/glossary.mdx`：仲裁者、資料隔離、指引版本；權限名詞「編輯任務設定」「管理任務成員與任務角色」「推進任務生命週期」
- issue #766 本文（從 #722、#729、#1019、#762、#763、#764 移交的驗收與實作事項）；留言「驗收移交：側欄導覽（#720）」、#852 的提醒、#1004 的規格缺口備忘、Ready gate 對照紀錄（維護者 2026-12-16，題 7、9–12，預設 11、13–19，落差表 A1–D15）、「缺的畫面已核准」（畫面 5–9 與 2026-12-16 更正）、維護者裁定（2026-12-17，作業資料與門檻登錄）
- `AGENTS.md` Hard Rule 5、6，Size gate「Shared infrastructure first」，Dispatch 的共用層清單；`security-agent-rules.mdx` S3
- 本 change 的 `system-analysis.md`、`system-design.md`（SD-1–SD-14）、`ui-design.md`（E1–E3、W1–W11、U1–U13）、`api-contract.md`（AC-1–AC-4、§Scenario 對照）

## 已決問題與待維護者確認

`clarification.md`（2026-12-17）已逐題裁定，本 proposal 的 Capabilities 與 Impact 依裁定寫成；沒有待決項目。

- **system-analysis 待決 1–23**：1 → Q1（作業資料交接點）；2、4–6 → Q2（門檻登錄另開 #1115）；3、9–13、15 → Q6（最少標記者數初值 2、未封存任務任何狀態可異動成員、接受邀請看登入者目前的 Email、重複判斷、邀請不過期、當場寄、重新啟用一律恢復勾選）；7 → Q3（審核名冊的讀取 `getTaskReviewRoster` 與寫入都看 `task.members.manage`）；8 → Q4（關隔離看 `task.detail.edit`）；14 → Q7（搜尋只找啟用中帳號、上限 20 筆、不提示）；16 → Q10；17–19 → Q9；20 → Q8；21、22 → Q11；23 → Q12。
- **system-analysis 需求矛盾 M7**：依 Q9，`data-field-inventory.mdx` 是凍結快照，#1019 移交的更新項目不做；#766 本文那一項在合併前註明理由。
- **system-design SD-1–SD-12**：SD-1、SD-2 → Q8；SD-3、SD-4、SD-5、SD-12 → Q6；SD-7、SD-9 → Q9；SD-8 → Q12；SD-10 → Q7；SD-11 → design 寫明（`lib/task-roles.ts` 為準並有型別測試）；SD-6 隨 Q10 的 `getTaskRoleSummary` 設計。
- **ui-design W1–W11、U1–U13**：W1–W11 → Q11（W7 另依 Q5）；U1–U3、U9 已由 api-contract 定案（P2）；U4 → Q7；U5 → Q10；U7 → Q3、Q4；U12、U13 → Q8、Q11。
- **api-contract AC-1–AC-4**：AC-3、AC-4 → Q11；AC-1、AC-2 照 Q1、Q2 設計。

**PR 的「待維護者確認」**（不在本次改，列進 PR 本文）：Q9 的儀表板版面換成專案負責人版、03-02 建立時就關閉隔離沒有確認、`audit_events.task_id` 沒有 FK（殘留風險）；Q12 規格 03-03 缺成員管理與三區塊編輯的流程圖、§資料規劃入口少列 `task_member_invitation`；ui-design 標「新擬・待確認」「原型・待確認」的字面與 W1–W11；邀請信的中英文案；任務詳情頁同時持有多個角色時側欄依專案負責人、審核員、標記員的順序取第一個（design D11）。術語表 `term.perm-task-lifecycle-manage` 的修訂（Q4）另開 [Docs] 單。
