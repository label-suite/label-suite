# Design

## Context

動機見 `proposal.md` §Why；行為見本 change 的 spec delta（新增 `task-members`、`task-invitations`、`task-role-summary`，修改 `task-settings`、`task-detail`、`page-url-params`、`app-shell-sidebar`、`dashboard`、`account-login`、`auth-guard`、`frontend-i18n`、`task-creation`）。後端的分層、Class 圖、授權四段、交易與 Sequence 圖在 `system-design.md`，十六個端點的請求、回應與錯誤碼在 `api-contract.md`，畫面、元件樹、狀態與文案在 `ui-design.md`，裁定在 `clarification.md` Q1–Q12、P1–P13。本文件只寫那幾份留給 design 的決定與跨前後端的做法，不重抄。

現況中影響做法的幾件事：

- `backend/app/modules/task/router/` 已是套件（#764 D1）：`settings.py` 218 行、私有的 `_read_body` 在裡面；`service/settings_update.py` 404 行，已貼著 B11 的 400 計數行上限（`backend/tests/unit/test_size_limits.py`），再加重設標記一定超過。
- `service/conditions.py` 的 `TaskDraftCondition`／`TASK_DRAFT_ONLY` 是授權第 4 段唯一的實作，`critical-coverage.json` 的 authorization 項已列它。
- `frontend/nginx.conf` 的 `/api/v1/` 沿用 1 MiB 預設，只有 `= /api/v1/tasks`（410m、串流）與 #764 的三條 JSON 寫入（3m）放寬。
- 前端 `features/app-shell/task-role-source.ts` 沒有 provider 時恆回「ready、沒有任務角色」；`sidebar/sidebar-nav-model.ts` 已依 `heldRoles` 與 `currentTaskRole` 算第三個導覽項與角色標示，只差真實的資料。
- `features/auth/route-guards.tsx` 的 `PublicOnlyRoute`：密碼登入成功後是 session 快取變成已登入、由它導向落點，所以「密碼登入成功」與「已登入的人打開登入頁」都經過它；Google 登入回到 `/account/google/callback`，不經過它。
- `lib/use-page-params.ts` 只認 `page`、`limit`；`lib/task-roles.ts` 是前端任務角色列舉。
- `frontend/src/pages/dashboard/dashboard-page.tsx` 的重試焦點旗標（`requested` → `loading` → `idle`）假設每一次重試都經過 `loading`（#722 移交第 1 項）。
- `scenario-ledger.json` 有 10 筆指向 #766：03-03-S157（moved）、S85、S91、S156、S55、S71（partial）、03-02-S188、S199、S200（partial）、06-02-S43（moved）。02-01-S15、S17 已由 `dashboard-page.test.tsx` 帶 ID 驗過。

## Goals / Non-Goals

**Goals:**

- 三個設定區塊沿用 #764 的寫入骨架與「編輯」入口，只加區塊、端點與一個帶參數的狀態條件；外框不動。
- 成員失效的交接點與數字來源各只有一處，#772、#780、#781 以登錄與替換接上，不改成員管理。
- 前端任務角色只有一個列舉（`lib/task-roles.ts`），產生的型別由型別測試對齊。
- 新增任務（`taskNew`）的行為與測試不變：沿用的 `task-new/` 元件只加可選的 props。

**Non-Goals:**

- 不做指標清單、目標門檻與它們的重設（#1115）；不做作業退回、草稿作廢、待審重新分派與真實的負荷與池子數字（#772、#780、#781）；不做回合與發布（#768）；不做標記員只讀標記員那組說明的端點（#777）。
- 不改 `docs/specs/`、PRD、`design/prototype/`、`design/system/tokens/`，也不改凍結的 `docs/diagrams/architecture/data-field-inventory.mdx`（clarification Q9）。
- 不給成員異動寫稽核（只有隔離異動寫，Q6）；不加 `audit_events.task_id` 的 FK（Q9，PR 殘留風險）。

## Decisions

### D1 三個新 router 檔，`_read_body` 移到 `router/common.py`

照 system-design §元件清單「Router」各列：`router/settings_sections.py`（標記說明、附件下載、抽樣、名冊讀寫五個 handler）、`router/members.py`（八個）、`router/self_service.py`（接受邀請、任務角色彙總）。`settings.py` 的 `_read_body` 與 `_json_body` 移到 `router/common.py` 改成公開的 `read_json_body`、`json_body_schema`，`settings.py` 改呼叫它們；搬家那一步單獨提交，以 `openapi.json` 零差異與既有任務整合測試全綠為證據（同 #764 D1）。寫入 handler 不宣告 `Body` 參數，授權依賴通過後才讀 body（api-contract §共用契約「錯誤的判定順序」）。

- 替代：把新 handler 塞進 `settings.py`。不採用：會超過 B11。

### D2 授權第 4 段改成帶參數的 `TaskStatusCondition`

照 system-design §端點一覽與權限檢查點、SD 待決 7–9 的處理：`service/conditions.py` 的 `TaskDraftCondition` 改成 `TaskStatusCondition(allowed: frozenset[str], refusal: type[Exception])`；`TASK_DRAFT_ONLY = TaskStatusCondition({"draft"}, TaskNotDraftError)` 名稱與行為不變，新增 `TASK_GUIDELINE_WRITABLE = TaskStatusCondition({"draft", "waiting_iaa_confirmation"}, TaskGuidelineLockedError)`。各端點掛的格：

- 標記說明、抽樣設定的寫入看 `task.detail.edit`；關掉資料隔離同一格（clarification Q4，不啟用 `task.lifecycle.manage`）。
- 審核名冊的讀與寫看 `task.members.manage`（Q3）；寫入另掛 `TASK_DRAFT_ONLY`。
- 成員管理八個端點看 `task.members.manage`，**不掛狀態條件**（Q6：未封存任務任何狀態都能異動成員）。
- 接受邀請與任務角色彙總只依 `get_current_principal`（system-design SD-6）。
- `critical-coverage.json` 的 authorization 項另加 `backend/app/modules/task/service/refusal.py` 與 `backend/app/modules/task/repository/member_writes.py`（`lock_task` 的 `EXISTS` 是寫入那一刻的授權第二道）。

負向測試每段各一支（security-agent-rules S3）：`TASK_GUIDELINE_WRITABLE` 的三個鎖住狀態與授權之後才封存的 `404`；成員端點在四種非草稿狀態都放行。

### D3 寫入骨架：讀回後才提交，錯誤不回送呼叫端的鍵

沿用 #764 的骨架（system-design §三個設定區塊的寫入），兩件事在這裡定案，作為 #764 的教訓：

- **讀回後才提交**：每個寫入在同一個交易裡寫完後先讀回回應要的 `detail` 或那一列，讀回成功才 `COMMIT`；讀回丟例外就整筆 rollback（全有或全無）。標記說明的上傳批次照 system-design 第 9 步：publish → 讀回 → commit → retain。
- **錯誤不回送鍵**：`422` 的 `field` 一律經 `request_paths.declared_loc` 截在最後一個宣告過的欄位或容器；`400` 的路徑只走宣告過的欄位與清單索引；不回送 Email、檔名、`membershipId`、`userId`、段名或代碼。每組新端點各有一支 error-echo 測試（做法照 `backend/tests/integration/task/test_task_settings_error_echo.py`：把 `CANARY` 種進值、檔名、未宣告的鍵與段名，斷言回應本文找不到）。
- `TaskSettingsUpdateService._refusal` 與 `TaskArchiveService._refusal` 抽成 `service/refusal.py` 的 `explain_refusal`（行為不變，既有測試不改一字），新寫入與成員異動都用它；`settings_update.py` 因此回到上限以下。

### D4 標記說明：沿用建立任務的 multipart 解析與上傳批次

照 system-design §三個設定區塊的寫入「標記說明」九步與 §附件下載：

- `creation_form.py` 的 multipart 解析抽出一個只收「一段 `payload` 加兩組附件」的公開函式，建立任務改呼叫它；`backend/tests/integration/task/test_task_create*.py` 不改一字仍全綠。
- 版本號「讀最大值加一」在 `lock` 之後算；摘要沿用 `task_create_payload.content_digest`。只改強制顯示走「不新增版本」那一支。
- 附件下載以 `(task_id, version_no, group, index)` 定位，`UploadStorage.open` 串流，不接受物件鍵（api-contract §getTaskGuidelineAttachment）。
- 前端以 `<a href>` 指向下載網址、`target="_blank"`（ui-design `AttachmentLinks`），不經 Orval 的 JSON hook。

### D5 抽樣設定：確認帶在請求上，隔離異動與設定同一交易

照 system-design §三個設定區塊的寫入「抽樣設定」、SD-1、SD-2：`confirmIsolationOff` 隨請求帶（clarification Q8）；`app/core/audit_registry.py` 的 `AUDIT_ACTIONS` 加一筆 `task.isolation_changed`（system-design §給使用者的介面說明，`audit.py` 不變）；`task.reset_setting_keys` 由 `update_basic_info` 在 `plan_resets` 改了抽樣筆數時寫入、`update_sampling` 清掉，`detail` 回成 `resetSettings`。隔離的最後一筆以 `last_isolation_change` 讀 `audit_events`，操作者名稱經 `account` 的 `actor_names`。

### D6 審核名冊：只替換啟用中的人，失效以 revision 擋

照 system-design §三個設定區塊的寫入「審核設定」與 api-contract U9：`replace_active` 只動啟用中審核員的名冊列，停用中的人那一列不動（重新啟用恢復，Q6）；讀取之後有成員異動時以 `409 TASK_SETTINGS_CONFLICT` 擋下（成員異動會前進 `revision`，D7），前端在審核設定收到這個碼時改用 U9 的字面並重讀 `getTaskSettingsDetail` 與 `getTaskReviewRoster`。

### D7 成員異動以鎖任務列序列化並前進 revision

照 system-design §成員異動、交接點與數字來源「序列化」與 SD-3：每個成員寫入第一步 `lock_task`（`UPDATE task SET updated_at`，只要求未封存與呼叫者是有效專案負責人），最後一位專案負責人、重複與結清邀請都在鎖之後判斷。後果是設定分頁拿舊 `revision` 會得 `409`，前端在成員操作成功後失效 `getTaskSettingsDetail`。

### D8 交接點與數字來源各只有一處

照 system-design §成員異動「交接點」「數字來源」與 clarification Q1：`service/member_lapse.py` 的 `MEMBERSHIP_LAPSE_HANDLERS: tuple[...] = ()` 與 Protocol；`service/workload.py` 的 `TaskWorkloadReader` 與 `TASK_WORKLOAD = NoWorkRecorded()`。成員清單的負荷、審核指派、確認視窗的作業數都只讀 `TASK_WORKLOAD`。測試以 `monkeypatch` 換掉這兩個模組層的值：登錄一個記錄呼叫的處理器驗「停用、移除各呼叫一次、啟用不呼叫」，登錄一個會丟例外的處理器驗「整筆 rollback、`500`、狀態不變」；換一個回非零的讀取來源驗三處數字一致（S186 的同一組推導）。這些測試不帶規格 ID（partial 的 ID 標在 E2E，D18）。

### D9 邀請：寄出才寫，連結落在 `/account/login`

照 system-design §邀請與接受、clarification Q6：唯讀檢查 → 結束交易 → `MailService.send_now` 一次 → 寄出才開新交易寫入（與 `UserInvitationService` 同一個 B4 明文例外）。連結是 `{public_base_url}/account/login?taskInvitation={token}`：前端的登入路由是 `/account/login`（proposal §What Changes、ui-design §頁面與路由、`frontend-routes.mdx`）。`token_hash` 存 `hash_token(token)`，代碼不出現在任何回應。`invitation_mail.py` 的插入值一律 `html.escape`；信件字面照 ui-design §文案「邀請信」（中英並列，待維護者確認）。E2E 用既有的寄信替身 `e2e/shared/mail-stub/server.ts` 取信裡的連結。

### D10 接受邀請的前端接法：`PublicOnlyRoute` 與 Google 回程頁兩處

照 ui-design §元件樹「任務角色來源與登入頁（非畫面）」與 clarification P5：

- 新檔 `frontend/src/features/auth/task-invitation.ts`：`readTaskInvitation(search)`、`acceptTaskInvitation(token)`（包生成的 `createTaskInvitationAcceptance`，任何錯誤都吞下、回 `void`），以及 `stashTaskInvitation`／`takeStashedTaskInvitation`（`sessionStorage`，只存這個瀏覽器分頁、讀了就刪）。
- `PublicOnlyRoute`：已登入而網址帶 `taskInvitation` 時，先等 `acceptTaskInvitation` 完成（成功或失敗），失效任務角色彙總的查詢，再 `Navigate replace` 到落點。密碼登入成功也走這條（session 快取變成已登入），所以兩個 Scenario 只有一處實作。
- Google：登入頁按 Google 按鈕前若網址帶 `taskInvitation` 就 `stashTaskInvitation`；`google-callback-handler.tsx` 在登入成功、導向落點之前 `takeStashedTaskInvitation` 並接受。連結用途與更換用途的 Google 流程不讀它。
- 不顯示任何說明；落點網址不帶 `taskInvitation`。`account` 模組不呼叫 `task`（system-design §跨模組取用）。
- 替代：把代碼帶進 Google 授權請求的 state。不採用：要改 `account` 的 Google 流程與後端，違反「`account` 不知道邀請存在」。

### D11 任務角色來源與 `lib/task-roles.ts` 為準（SD-11）

- `features/app-shell/task-role-source.ts` 的 `useTaskRoleSource` 改讀生成的 `useGetTaskRoleSummary`（`staleTime: Infinity`、`refetchOnWindowFocus: false`）：`pending` → `loading`、`error` → `error`（`retry` 是 `refetch`）、成功 → `ready`。`heldRoles` 以 `TASK_ROLES` 篩過再轉成 `Set<TaskRole>`。`TaskRoleSourceProvider` 保留給測試注入。
- 「目前任務的角色」：`task-role-source.ts` 加一個模組內的小型外部 store，由 `features/app-shell/index.ts` 匯出 `reportCurrentTaskRoles(roles: readonly TaskRole[] | null)`；`pages/task-management-task-detail/` 在任務詳情讀到 `viewer.roles` 時回報、卸載或切走頁籤時回報 `null`。多個角色依 `TASK_ROLES` 的順序取第一個（專案負責人、審核員、標記員，同規格 02-01 的版面優先序）。這是 ui-design §共用層的異動 第 1 列那個檔的擴充，不新增共用層檔案。
- 失效時機（ui-design §資料來源「任務角色來源」）：接受邀請之後；任何成員操作成功之後（前端沒有可靠的依據判斷改到的是不是自己那一列，所以一律失效 `getTaskRoleSummary` 與 `getTask`，成本是一次小讀取）；登出時清掉（沿用既有的登出清快取）。
- **型別測試**：新檔 `frontend/src/features/app-shell/task-role-source.types.test.ts` 以 Vitest 的 `expectTypeOf` 斷言 `TaskRole` 與生成型別裡 `heldRoles` 的元素型別、`taskRole` 列舉互相可指派；`lib/` 不匯入 `api/`。
- 替代：讓 `lib/task-roles.ts` 直接 re-export 生成型別。不採用：`lib/` 不能匯入 `api/`（frontend-agent-rules F1）。

### D12 `lib/use-page-params.ts` 加字首選項

`usePageParams(options?: { prefix?: string })`：沒有選項時讀寫 `page`、`limit`，行為與現在逐字相同（既有 `use-page-params.test.ts` 不改一字）；給 `prefix: "mm_"` 時讀寫 `mm_page`、`mm_limit`，同一套正規化、預設值省略與 `toApiRange`。超出總頁數的修正仍由使用的頁面決定（spec `page-url-params`「共用處理點不決定超出總頁數後怎麼修正」）：`members/use-member-list-params.ts` 在清單回來後 `total` 不夠時以 replace 拿掉 `mm_page`（S71）。成員管理只在 `tab=member-management` 時掛載這個 hook，所以其他分頁原樣保留 `mm_*`（spec `task-detail`）。

### D13 成員管理的前端

位置與檔名照 ui-design §元件樹「成員管理」，不另選。

- 讀寫：`members/use-member-list.ts` 包 `useGetTaskMemberOverview`（`placeholderData` 保留上一頁）；`members/use-member-search.ts`（去頭尾空白滿 2 字、停手 300 ms、`AbortSignal` 取消舊請求、`staleTime: 0`）；`members/use-member-actions.ts` 五個 mutation，成功後的失效清單照 ui-design §資料來源 各列。
- 錯誤分類放 `members/member-errors.ts`（純函式），以 `isApiError` 讀 `code` 對到語言檔的鍵；`403`／`404 NOT_FOUND`（任務層）交給頁面的失去權限處理；**不改** `frontend/src/api/api-error.ts`。畫面文字只取 `taskDetail` 語言檔（spec `frontend-i18n`）。
- `members/member-action-copy.ts`、`members/member-row-access.ts` 是純函式，依角色、動作、試算結果與 `lastActiveLeader` 推導字面與按鈕狀態，各自全列測試。
- 通知沿用頁面交給 `TaskDetailView` 的 `notify`（#764 做法），功能元件不匯入 `features/app-shell`。
- `task-detail-view.tsx` 在成員管理畫 `MembersTab`；`tab-not-available.tsx` 只剩三個分頁用。

### D14 三個設定區塊的前端

位置照 ui-design §元件樹「設定分頁的三個區塊」：

- `settings/edit-access.ts`：五個區塊都開放、拿掉 `notOpen`；審核設定看 `viewer.canManageMembers`、其餘看 `viewer.canEditSettings`；標記說明在 `waiting_iaa_confirmation` 可用（spec `task-settings`「五個區塊的編輯入口…」）。`section-not-available.tsx` 與它的測試刪除。
- 三個儲存 hook 沿用 `settings/use-section-save.ts` 的骨架與錯誤分類，各自加自己的碼（`TASK_GUIDELINE_LOCKED`、`TASK_ISOLATION_OFF_UNCONFIRMED`）；審核設定收到 `TASK_SETTINGS_CONFLICT` 用 U9 的字面。
- **沿用 `task-new/` 的元件只加可選 props**：`task-new/guidelines/guideline-role-section.tsx` 加可選的 `savedAttachments` 與 `onRemoveSaved`（不傳時與現在逐字相同），`guideline-file-row.tsx` 加可選的 `href`；說明過長的字面依呼叫端傳入的動作名稱（「建立任務」或「儲存」，ui-design E2）。`task-new` 底下既有的 `*.test.tsx` 與 `frontend/src/app/task-new-page*.test.tsx` 不改一字仍全綠，E2E `task-new-*.spec.ts` 在整合檢查跑全套。
- 抽樣設定的「已重設為預設值」讀 `resetSettings`，不在前端另記。

### D15 共用 `Button` 加 `warning-soft` 變體

ui-design W4、clarification Q11：`frontend/src/components/ui/button.tsx` 加 `warning-soft`（只用既有的 warning token，比照 `success-soft`、`error-soft`），元件展示頁加一格；既有變體的 class 不變（`button.test.tsx` 既有案例不改）。`design/system/` 的 `button.md` 對照表不在本次範圍（設計系統文件屬原型同步，見 tasks 第 8 組）。

### D16 公開入口放寬標記說明的 multipart 與新的 JSON 寫入

api-contract §共用契約「body 的讀取」定了兩種上限，而 `/api/v1/` 在 Nginx 預設 1 MiB，沒有放寬時超過 1 MiB 的 body 在 Nginx 就被 HTML `413` 擋下，到不了後端，契約不成立：

- **標記說明（multipart）**：上限照建立任務（`payload` 2 MiB 加 20 個附件各 20 MB）。`frontend/nginx.conf` 在 `location /api/v1/` 內加一個只比對 `^/api/v1/tasks/[^/]+/task-guideline$` 的巢狀 regex location，設定照 `= /api/v1/tasks`（`410m`、`proxy_request_buffering off`、五分鐘逾時、同一個 `proxy_pass`），不加 `add_header`。
- **新的 JSON 寫入**（主 session 裁定採 (a)，比照 #764）：後端以 `TASK_SETTINGS_REQUEST_MAX_BYTES` = 2 MiB 讀 body，超過回 JSON `413 TASK_SETTINGS_REQUEST_TOO_LARGE`；api-contract 寫明經公開入口時這些路徑放寬到 3m，讓 2 MiB 以內到得了後端、超過 2 MiB 由後端回 JSON envelope。做法是擴充既有的 3m regex location（`^/api/v1/tasks/[^/]+/(task-basic-info|task-basic-info-impacts|task-label-config)$`），把 `task-sampling`、`task-review-roster`、成員寫入的 `task-memberships`、`task-membership-statuses/[^/]+`、`task-member-invitations` 併進同一條 regex（`task-memberships` 與 `task-member-invitations` 帶或不帶 `/{id}` 都比對，涵蓋 `DELETE`）；`task-invitation-acceptances` 不在任務路徑底下，另加一個 `location = /api/v1/task-invitation-acceptances`，同樣只設 `client_max_body_size 3m` 與 `proxy_pass`。兩者都不加 `add_header`。`task-guideline` 不併進 3m 那條，維持上一項的上傳上限。
- **驗證**：`e2e/public-entry/` 的新旅程（tasks 6.8）上傳 1.5 MiB 的 PDF 附件成功；對一個新的 JSON 寫入送 2 MiB 加 1 byte 的 body 得到後端的 JSON `413 TASK_SETTINGS_REQUEST_TOO_LARGE`（不是 Nginx 的 HTML）；對標記說明送一個超過 410 MiB 的上傳被 Nginx 擋下（HTML `413`）。以 `scripts/check-security-headers.sh` 確認安全標頭不變。

- 替代：不放寬標記說明，讓附件上限實際是 1 MiB。不採用：與 api-contract 和規格 03-02／03-03「同一個欄位一致」的上限矛盾。
- 替代：新的 JSON 寫入維持 Nginx 預設 1 MiB。不採用：1 MiB 到 2 MiB 之間的 body 會得到 Nginx 的 HTML `413` 而不是契約的 JSON envelope，與 #764 的三條設定寫入行為不一致。

### D17 共用層與單獨一波

本 change 動到 `AGENTS.md` Dispatch 列的共用層：`backend/app/core/audit_registry.py`（一筆登錄）、`frontend/src/features/app-shell/task-role-source.ts` 與 `features/app-shell/index.ts`（D11）、`frontend/src/lib/use-page-params.ts`（D12）、`frontend/src/lib/i18n/locales/`（語言檔）、`frontend/src/components/ui/button.tsx`（D15）與元件展示頁。`PublicOnlyRoute` 在 `features/auth/route-guards.tsx`，不屬共用層（P5）。**本 issue 實作期間單獨一波，不與任何產品程式單平行**（system-design SD-13）。`frontend/src/app/` 只新增依 testing-agent-rules T1 放在那裡的頁面測試檔；`lib/task-roles.ts` 本身不改。上述清單以外的共用層檔案任何 task 發現非改不可時停下回報。

### D18 測試的層與 ID 標註

- 後端 unit 放 `backend/tests/unit/task/`、integration 放 `backend/tests/integration/task/`（`account` 的放 `backend/tests/integration/account/`）；前端測試與原始碼同目錄，經真 router 與外殼的頁面測試放 `frontend/src/app/`；E2E 放 `e2e/task-management/`、`e2e/account/`、`e2e/app-shell/`、`e2e/dashboard/`，經 Nginx 的放 `e2e/public-entry/`（testing-agent-rules T1）。
- 完整驗收與 partial 的規格 ID 標在 E2E，partial 的標題寫明只驗本單那一半；後端測試不帶規格 ID；Vitest 只在「唯一完整驗證」時帶 ID。moved 的 9 個 ID 任何測試都不標（D20）。唯一的例外是 07-01-S05、S06：標記員進不了任務詳情，本單只能以注入的角色來源驗，所以 partial 的 ID 標在 `frontend/src/features/app-shell/sidebar/` 的 Vitest，標題寫明只驗本單那一半。
- 02-01-S15、S17 已由 `dashboard-page.test.tsx` 帶 ID；本單在 E2E 再完整驗一次時於 ledger 加 `owner: "e2e"`（D20）。

### D19 E2E 的資料與檔案

- 成員與任務：沿用 `e2e/shared/task_db.py` 的 `set-member`、`set-status`、`set-task-cell` 與 `e2e/shared/task-settings.ts` 的 `createConfiguredTask`；`task_db.py` 加 `add-invitation`（直接寫一筆邀請、回代碼，只給「已登入的人打開連結」這種不經寄信的情境用）。新檔 `e2e/shared/task-members.ts`：開成員管理、三張卡片、搜尋、確認視窗的 locator 與從寄信替身取邀請連結的函式。
- 檔案：`e2e/task-management/task-members.spec.ts`（清單、分頁、搜尋、加入、停用啟用移除、最後一位專案負責人、審核指派）、`task-members-access.spec.ts`（審核員、標記員的 API 負向、格被關掉、06-02-S43）、`task-invitations.spec.ts`（寄出、重複、沒有寄信服務、寄送失敗、移除邀請）、`e2e/account/task-invitation-login.spec.ts`（登入頁、已登入、別的 Email、Google 以既有的 Google 替身）、`e2e/task-management/task-settings-sections.spec.ts`（三個區塊的檢視與編輯）、`task-settings-sections-access.spec.ts`（等待 IAA 確認、審核員、標記員、附件下載、Hard Rule 6）、`e2e/app-shell/sidebar-task-roles.spec.ts`（07-01）、`e2e/dashboard/dashboard-task-roles.spec.ts`（#722 的三項）、`e2e/public-entry/task-guideline-upload.spec.ts`（D16）。
- 埠：一律 `E2E_BASE_URL=http://localhost:5766 E2E_API_URL=http://localhost:8766`，跑之前以 `lsof` 確認空著，不得用 `5173`、`8000`。

### D20 Scenario ledger 與 ID 標註

依 clarification §移出本次的驗收標準、§交給後續產出「ledger」，比照 #764 D17。`scenario-ledger.json` 的異動在 E2E 組最後一個 task 完成：

| Scenario   | 異動                 | issue | note 要寫的事                                                                                                             |
| :--------- | :------------------- | :---- | :------------------------------------------------------------------------------------------------------------------------ |
| 03-03-S125 | 新增 `moved`         | 1115  | 指標唯讀需要指標與預設門檻登錄表；本單的抽樣設定沒有指標列，沒有帶 ID 的測試                                              |
| 03-03-S126 | 新增 `moved`         | 1115  | 門檻輸入框依登錄表出現；本單沒有門檻欄位，沒有帶 ID 的測試                                                                |
| 03-03-S127 | 新增 `moved`         | 1115  | 門檻填到不允許的輸出類型要登錄表；沒有帶 ID 的測試                                                                        |
| 03-03-S128 | 新增 `moved`         | 1115  | 校準後輸入框出現要登錄表；沒有帶 ID 的測試                                                                                |
| 03-03-S148 | 新增 `moved`         | 1115  | 本單沒有門檻欄位，0 到 1 的檢查隨門檻落地；沒有帶 ID 的測試                                                               |
| 03-03-S151 | 新增 `moved`         | 1115  | 全都沒校準的呈現要登錄表；沒有帶 ID 的測試                                                                                |
| 03-03-S180 | 新增 `moved`         | 772   | 草稿作廢由 #772 登錄的交接處理器做；本單沒有作業資料，沒有帶 ID 的測試                                                    |
| 03-03-S120 | 新增 `moved`         | 768   | 回合還不存在；沒有帶 ID 的測試                                                                                            |
| 03-03-S123 | 新增 `moved`         | 768   | 回合的實際筆數要等回合；沒有帶 ID 的測試                                                                                  |
| 03-03-S121 | 新增 `partial`       | 1115  | 本單驗四列（門檻以外）；逐輸出類型的指標清單待 #1115                                                                      |
| 03-03-S174 | 新增 `partial`       | 780   | 本單驗負荷欄位與 `assigned = pending + completed` 的形狀（數字 0）；真實數字待 #780                                       |
| 03-03-S179 | 新增 `partial`       | 772   | 本單驗停用與呼叫交接點；已提交保留、未提交退回待 #772                                                                     |
| 03-03-S181 | 新增 `partial`       | 772   | 本單驗啟用且不呼叫交接點；作業不取回的資料面待 #772                                                                       |
| 03-03-S184 | 新增 `partial`       | 780   | 本單驗唯讀、三欄與位置（數字 0）；真實數字待 #780                                                                         |
| 03-03-S186 | 新增 `partial`       | 780   | 本單驗名單與兩邊同源（數字 0）；真實數字一致待 #780                                                                       |
| 03-03-S187 | 新增 `partial`       | 780   | 本單驗名冊改動後仲裁標籤即時反映；負荷分布的變化待 #780                                                                   |
| 03-03-S188 | 新增 `partial`       | 781   | 本單驗兩列的位置、字面與沒有按鈕（數字 0）；真實池子數字待 #781                                                           |
| 03-03-S326 | 新增 `partial`       | 780   | 本單驗移除後移出名冊；待審退回與重新分派待 #780                                                                           |
| 03-03-S344 | 新增 `partial`       | 780   | 本單驗警告與移出名冊；待審退回待 #780                                                                                     |
| 03-03-S345 | 新增 `partial`       | 780   | 本單驗直接生效與恢復勾選；已退回的待審不回到他身上待 #780                                                                 |
| 07-01-S05  | 新增 `partial`       | 1028  | 本單以注入的角色來源驗讀作「標記作業」；標記員在目前任務的頁面待 #1028                                                    |
| 07-01-S06  | 新增 `partial`       | 1028  | 本單以注入的角色來源驗讀作「標記員」；標記員在目前任務的頁面待 #1028                                                      |
| 07-01-S14  | 新增 `partial`       | 1028  | 本單驗角色來源非空時不被擋、網址到標記清單；標記清單本身待 #1028                                                          |
| 07-01-S03  | 新增 `partial`       | 777   | 本單驗目前任務是審核員時第三個導覽項讀作「審核作業」；「與標記工作區入口麵包屑第一層一致」那一半待 #777（工作區還不存在） |
| 03-03-S91  | 改指 `partial`       | 1115  | 本單以抽樣設定驗全有或全無（以最少標記者數當不合法的那一項）；以門檻當例子的那一半待 #1115                                |
| 03-03-S157 | 刪除（原 `moved`）   | —     | 本單以帶 `[03-03-S157]` 的 E2E 完整驗收                                                                                   |
| 03-03-S85  | 刪除（原 `partial`） | —     | 本單驗三個區塊的內容看得到，與 #764 那一半合起來完整                                                                      |
| 03-03-S156 | 刪除（原 `partial`） | —     | 本單驗標記說明的「編輯」可用                                                                                              |
| 03-03-S55  | 刪除（原 `partial`） | —     | 本單驗那一頁的成員內容                                                                                                    |
| 03-03-S71  | 刪除（原 `partial`） | —     | 本單驗退回第一頁                                                                                                          |
| 03-02-S188 | 刪除（原 `partial`） | —     | 本單在任務詳情的抽樣設定看到同一份                                                                                        |
| 03-02-S199 | 刪除（原 `partial`） | —     | 本單在成員管理看到建立者是專案負責人                                                                                      |
| 03-02-S200 | 刪除（原 `partial`） | —     | 本單在標記說明看到說明與附件                                                                                              |
| 06-02-S43  | 刪除（原 `moved`）   | —     | 本單以停用、移除後的 `404` 完整驗收                                                                                       |
| 02-01-S15  | 加 `owner: "e2e"`    | —     | 兩層都完整驗；只有瀏覽器旅程看得到真實讀取失敗時的版面                                                                    |
| 02-01-S16  | 視實際標註           | —     | E2E 以重新整理驗完整；若 Vitest 也帶 ID 則加 `owner: "e2e"`                                                               |
| 02-01-S17  | 加 `owner: "e2e"`    | —     | 兩層都完整驗；E2E 以真實的重試請求驗焦點                                                                                  |

- **note 的語言**：表中「note 要寫的事」是內容要點；寫進 `scenario-ledger.json` 的 `note` 一律用英文。
- **完整驗收**（帶 ID 的 E2E）：03-03 的 S77、S116–S119、S122、S124、S129–S145、S150、S158–S173、S175–S178、S182、S183、S185、S242、S324、S325、S343、S346–S348（75 列扣掉 moved 9 列、partial 11 列，共 55 列），以及 S55、S71、S85、S156、S157；03-02-S188、S199、S200；06-02-S43；07-01-S04、S16、S18；02-01-S14–S17。03-03-S91（→ #1115）與 07-01-S03（→ #777）是 partial，見上表。
- **partial** 的 ID 標在 E2E，標題寫明只驗本單那一半；**moved** 的九個 ID 任何測試都不標。
- 兩層都完整驗同一個 ID 時加 `owner`，以實際標註為準。

### D21 覆蓋率

- 前端：`pnpm --filter frontend test:coverage` 後以 `node scripts/check-coverage.mjs --skip-backend` 對 `coverage-baseline.json` 檢查，判準是不低於基準減 `tolerance`（不在本文件寫死數字）；每個新檔在它自己的 task 內附測試。
- 後端：本機合併的 `backend/coverage.json` 只餵 `node scripts/check-critical-coverage.mjs`（authorization 項含 D2 加的兩個檔）；後端總覆蓋率門檻由 CI 的 `coverage` job（合併 Redis 回合）判定。完整指令見 tasks.md 共同約定「覆蓋率」。

### D22 儀表板的重試焦點改看查詢的 fetch 狀態

#722 移交第 1 項：接上 TanStack Query 後，重試可能不經 `loading`（背景重新取得保留 `error`、或直接到 `ready`）。`dashboard-page.tsx` 的 `RetryFocus` 改以「這次重試的 `refetch` promise 結束」為結束條件，而不是看到 `loading`；任務角色來源在重試時把 `isFetching` 也當成 `loading` 回報，所以畫面照 spec 先回到骨架。`dashboard-page.test.tsx` 加兩個案例（重試直接成功、重試時保留 `error` 再失敗），既有 `[02-01-S15]`、`[02-01-S17]` 案例照舊通過。

## Risks / Trade-offs

- [成員異動前進 `revision`，設定分頁拿舊版本存檔會得 `409`] → clarification Q6 已接受；前端成員操作成功後失效設定讀取，切回設定分頁就是新版本。
- [寄出之後寫入失敗，信裡的連結打不開] → 與設定密碼信相同、已接受的代價（system-design §邀請與接受 第 7 步）；專案負責人重新邀請即可。
- [邀請代碼在網址的 query（`?taskInvitation=`），可能進入代理或瀏覽器歷史] → 代碼只存雜湊、一次有效、移除邀請就失效，接受時還要比對登入者目前的 Email；落點網址不帶它。既有一次性連結放 fragment，這裡照 ui-design 與 proposal 用 query，列進 PR 的殘留風險。
- [交接處理器丟例外讓停用整筆失敗] → 這是刻意的全有或全無（D8）；目前沒有處理器，#772、#780 接上時各自負責不丟可預期的例外。
- [任務角色接上之後，建過任務的人在儀表板只看到專案負責人版面的頁首] → clarification Q9：照常接上，列進 PR 的「待維護者確認」。
- [`audit_events.task_id` 沒有 FK] → clarification Q9：PR 殘留風險，不另開單。
- [沿用 `task-new/` 元件時改到新增任務] → D14 只加可選 props，以既有測試不改一字與 E2E `task-new-*` 全套為準。
- [共用 `Button` 多一個變體] → D15 既有變體 class 不變；元件展示頁同步。
- [D16 的 regex location 寫錯或放寬過頭] → public-entry 旅程上傳 1.5 MiB 附件必須成功、超過 410 MiB 的上傳仍被 Nginx 擋；新的 JSON 寫入送 2 MiB 加 1 byte 必須得到後端的 JSON `413`。
- [`router/settings.py` 搬 `_read_body` 動到 #764 的端點] → D1 單獨一步，以 OpenAPI 零差異與既有測試全綠為完成條件。

## Migration Plan

- 一個 Alembic revision，接在 `be8c6af4c475` 之後（system-design §資料模型異動）：`task` 加 `min_annotators`（預設 2、CHECK ≥ 2）與 `reset_setting_keys`（預設 `[]`）；`task_membership` 加唯一索引 `uq_task_membership_task_id_id`；新表 `task_reviewer_roster_member`、`task_member_invitation`。SQLite 與 PostgreSQL 都不重建既有表；既有任務的 `min_annotators` 由伺服器預設補成 2（clarification Q6）。
- 部署：前後端、Nginx 設定與 migration 同一個映像版本；`alembic upgrade head` 在後端啟動前跑（既有容器流程）。舊前端不呼叫新端點，不受影響；新前端在舊後端上讀成員管理得 `404`，分頁顯示找不到。
- 回滾：先 `alembic downgrade be8c6af4c475`（依序刪名冊表、邀請表、唯一索引、兩欄），再還原本單的 commit。downgrade 會遺失審核名冊、還沒接受的邀請（信裡的連結失效）、`min_annotators` 與重設標記（已知的資料損失，只發生在 downgrade）；成員資格的停用與移除是既有欄位的值，保留。`audit_events` 裡的 `task.isolation_changed` 紀錄保留，回滾後 `AUDIT_ACTIONS` 少了那一筆只影響寫入，讀取稽核列表不驗登錄。
- `dba` 在實作時以兩種資料庫各跑一次 upgrade → downgrade → upgrade，並跑既有的 model 與 migration 比對測試。

## Open Questions

無。需要維護者事後確認的項目列在 proposal §已決問題與待維護者確認，與 tasks.md 的 Workflow follow-up。
