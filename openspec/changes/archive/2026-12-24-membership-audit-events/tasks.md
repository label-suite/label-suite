# Tasks

依據：行為看 `specs/`（task-list、task-members、task-invitations），做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），契約看 [api-contract.md](./api-contract.md)（沒有變動），畫面檢查看 [ui-design.md](./ui-design.md)，裁定看 [clarification.md](./clarification.md)。

共同約定：

- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；測試與實作在同一個 task 交付。
- **兩種資料庫**：後端整合測試在 SQLite 與 PostgreSQL 都要過（`audit_db`／`audit_client` 那組 fixture）。
- **跑指定的測試**：`cd backend && uv run pytest <檔案>`；前端 `cd frontend && pnpm exec vitest run <檔案>`。
- **範圍**：不改 `docs/specs/`、`design/`、`app/core/` 的寫入規則、任何路由、schema、語言檔、前端元件；沒有 migration；不加套件。既有測試不改斷言，例外只有「任何測試的 teardown 因稽核外鍵失敗時改用的 fixture」（2.1、3.1）與「寫了哪些表」清單。
- 測試標題帶規格編號（例 `03-01-S79`），方便 `pnpm check:scenarios` 對上。
- 分工：1 到 5 是後端、依序做；6 是前端，與 2 到 5 可平行（只動 `frontend/src/features/task-management/` 的三個測試檔）。同一個 worktree，各自以路徑 `git add`，不同時提交。

## 1. 登錄與事件元件

- [x] 1.1 `backend/app/core/audit_registry.py` 加五筆登錄（D1）：`task.archived`（`target_type` `task`，無 `details`）與 `member.added`、`member.deactivated`、`member.activated`、`member.removed`（`target_type` `task_membership`，`details` 欄位 `user_id`、`task_role`），都是 `event`、`task_scope = required`、沒有 `pii`；開頭的呼叫者說明補上這五筆。先擴充 `backend/tests/unit/test_audit_registry.py`：五筆登錄的種類、欄位集合、沒有任何 `pii`、欄位名稱過 `FORBIDDEN_FIELD_FRAGMENTS`、`task_role` 的允許值等於 `app.core.permissions.TASK_ROLES`。驗證：`uv run pytest tests/unit/test_audit_registry.py tests/unit/test_audit_recorder.py` [@backend-developer]
- [x] 1.2 新增 `backend/app/modules/task/service/membership_events.py` 的 `MemberEventWriter`（D4）：組出 `AuditEntry` 並呼叫 `AuditRecorder.record`，不 flush、不 commit，建構時可注入 `AuditRecorder`（只給測試的故障替身）；不注入時，每次呼叫以那一次異動的 `now` 建出預設的記錄器，`occurred_at` 才是異動自己的時間。先寫失敗的 `backend/tests/unit/task/test_membership_events.py`：四個動作的操作者是傳入的 `Principal` 的 id 與系統角色、`details` 只有 `user_id` 與 `task_role`、`occurred_at` 等於傳入的 `now`（不注入記錄器時，兩次不同 `now` 的呼叫各得自己的時間）；`record` 丟 `AuditEntryError` 時原樣往上傳；傳入姓名或 Email 形狀的欄位被登錄拒絕。驗證：`uv run pytest tests/unit/task/test_membership_events.py` [@backend-developer]

## 2. 封存任務（03-01-S79 至 S81）

- [x] 2.1 先把「會刪帳號又走封存」的測試改用會清稽核表的 fixture：任何測試只要 teardown 因稽核外鍵失敗就改 `audit_db`／`audit_client`（D7），斷言不改；已知的有 `backend/tests/integration/task/test_task_delete.py`、`test_task_delete_rejections.py`、`test_task_members_authz.py`、`test_annotator_work_release.py`、`test_annotator_work_release_race.py`、`test_annotation_current_record.py`（同目錄）。再寫失敗的 `backend/tests/integration/task/test_task_delete_audit.py`：03-01-S79 專案負責人與沒有任務角色的系統管理員各一，恰好一筆 `task.archived`，`actor_user_id`、`actor_role`、`task_id`、`target_id`，`occurred_at` 等於 `task.archived_at`，沒有姓名與 Email；S80 (2) 被擋下（已進試標 `409`、無權限 `403`、不存在或已封存 `404`）沒有事件，(1) 點「取消」不送請求，由 6.3 的前端測試證明；S81 注入失敗的 `AuditRecorder`（只有這個故障替身才注入）與 `failing_commit` 兩種，回 `500 INTERNAL_ERROR`、`archived_at` 與 `archived_by_user_id` 仍空、沒有事件、`GET /api/v1/tasks` 仍有該任務。另在 `backend/tests/unit/task/test_archiving.py` 加：影響 1 列後 `record` 丟錯、commit 失敗兩種，`rollback` 被呼叫、錯誤原樣往上傳。再實作：`backend/app/modules/task/service/archiving.py` 的 `TaskArchiveService.archive` 在 `lock_task` 與 `archive_draft` 都成立之後、`commit` 之前記 `task.archived`（`__init__` 加可注入的 `recorder`，只給測試的故障替身；預設的記錄器每次呼叫才以 `AuditRecorder(clock=lambda: now)` 建出，`occurred_at` 才是這次異動的 `now`）；開頭「Nothing is audited」的說明改成寫事件、失敗時整筆回復。驗證：`uv run pytest tests/integration/task/test_task_delete*.py tests/unit/task/test_archiving.py` [@backend-developer] （fixture 部分沒有要改的：#1200 之後 `clear_accounts` 已會清 `audit_events`，沒有測試因稽核外鍵失敗）
- [x] 2.2 並發：`backend/tests/integration/task/test_task_delete_race.py` 加兩個封存同一任務只有一筆 `task.archived`、另一個回 `404`（`held_task`、`start_waiting`）。驗證：同檔通過 [@backend-developer]
- [x] 2.3 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的 `task` §03-01 刪除一段、類別圖與循序圖（把「規劃中」改成現況）、§03-02 新增任務一段，以及決策紀錄；`data-table-dictionary.mdx` 的 `audit_events` 讀取權限。驗證：`pnpm check:specs`、`pnpm check:er` [@backend-developer]

## 3. 成員加入、停用、啟用、移除（03-03-S410 (1)(3)(4)(5)、S411、S412）

- [x] 3.1 把 teardown 因稽核外鍵失敗的測試改用會清稽核表的 fixture（斷言不改）：除 2.1 列出的，另有 `test_task_member_writes.py`、`test_task_member_lapse.py`、`test_task_member_lock_race.py`；若有「這次請求寫了哪些表」的清單，加 `audit_events`。先實作 3.2 之前，兩種資料庫各跑一次整個 `tests/integration/task`（`cd backend && uv run pytest tests/integration/task`，SQLite 與 PostgreSQL），沒有任何一個檔因稽核外鍵失敗。驗證：兩種資料庫的整個目錄通過 [@backend-developer] （fixture 部分沒有要改的：#1200 之後 `clear_accounts` 已會清 `audit_events`，沒有測試因稽核外鍵失敗）
- [x] 3.2 先寫失敗的 `backend/tests/integration/task/test_task_member_audit.py`：S410 (1)(3)(4)(5) 各做一個操作恰好多一筆，動作、操作者、`task_id`、`target_type`、`target_id`（成員資格）、`details` 恰為 `user_id` 與 `task_role`；同一個人兩個角色只寫被異動的那一個；搜尋加入同時結清同 Email 邀請仍是一筆；停用與移除後作業被退回、名冊移出也不多事件；建立任務帶進來的專案負責人沒有事件；S411 (6)（(5) 取消確認不送請求，由 6.3 的前端測試證明；已停用再停用、已啟用再啟用、已移除再移除 `404`、最後一位專案負責人 `409`）都沒有事件。再實作：`backend/app/modules/task/service/members.py` 的 `TaskMemberService.add`（`add_active` 成功、結清邀請之後）、`set_status`（`set_status` 影響 1 列之後、呼叫 lapse 處理器之前；影響 0 列丟 `LookupError`）、`remove`（`mark_removed` 影響 1 列之後）記 `member.*`，`__init__` 加可注入的 `recorder`，只給測試的故障替身，預設的記錄器每次呼叫才以該次的 `now` 建出（D2、D3）。驗證：`uv run pytest tests/integration/task/test_task_member_audit.py tests/integration/task/test_task_member_writes.py tests/integration/task/test_task_member_lapse.py` [@backend-developer]
- [x] 3.3 先寫失敗的 `backend/tests/integration/task/test_task_member_audit_rollback.py`：S412 對加入、停用（有 2 筆已指派的未提交作業）、啟用、移除，各以注入失敗的 `AuditRecorder` 與 `failing_commit` 兩種方式失敗：回 `500 INTERNAL_ERROR`，成員資格狀態、被退回的作業與草稿、邀請、審核名冊都和請求前相同，沒有事件；中文與英文兩種介面語言的回應訊息都是通用失敗訊息，不含姓名與 Email。驗證：同檔通過（在 3.2 的實作之上不需再改程式；若紅燈代表 3.2 的回復有漏，回 3.2 修） [@backend-developer]
- [x] 3.4 並發：新增 `backend/tests/integration/task/test_membership_audit_races.py`：兩個停用同一人只一筆 `member.deactivated`；停用與移除同一人，事件序列與最後狀態一致（先停用後移除兩筆，先移除則停用得 `404`、只一筆）。驗證：同檔通過 [@backend-developer]

## 4. 接受邀請（03-03-S410 (2)、S411 (1)(4)）

- [x] 4.1 把 `backend/tests/integration/task/test_task_invitation_acceptance.py`、`test_task_invitation_acceptance_races.py` 改用會清稽核表的 fixture（失敗才改）。先寫失敗的 `backend/tests/integration/task/test_task_invitation_acceptance_audit.py`：S410 (2) 受邀者接受，一筆 `member.added`、操作者是受邀者、寄出邀請的人不出現；別的 Email、邀請已被移除或已消耗、任務已封存、受邀者已有那個角色都沒有事件；S411 (1)(4) 寄出邀請、移除未接受的邀請沒有事件；接受時事件寫不成（兩種注入）回 `500`、邀請仍在、沒有新成員。再實作：`backend/app/modules/task/service/member_invitations.py` 的 `accept` 在 `add_active` 真的執行之後、`commit` 之前記 `member.added`，操作者是 `accept` 收到的 `principal`；在說明裡寫下事件掛在「成員成為啟用」那一刻（給 #1312）。驗證：`uv run pytest tests/integration/task/test_task_invitation_acceptance*.py tests/integration/task/test_task_member_invitations.py` [@backend-developer]
- [x] 4.2 並發：在 `test_membership_audit_races.py` 加：受邀者接受與專案負責人搜尋加入同一人同一角色，兩種先後各一次：搜尋先成立，接受回 `{ "accepted": false }`；接受先成立，搜尋加入回 `409`；兩種都只有一列成員資格、恰好一筆 `member.added`；同一邀請連點兩次只一筆。驗證：同檔通過 [@backend-developer]

## 5. 讀取端、洩漏與既有行為

- [x] 5.1 新增 `backend/tests/integration/task/test_membership_audit_readers.py`：03-03-S413 做完封存、加入、停用後，以系統管理員呼叫使用者異動紀錄端點與角色設定操作紀錄端點，以專案負責人讀任務詳情、成員清單與抽樣設定，回應都沒有新事件（比對動作名稱與成員資格識別碼）；另以靜態斷言固定三個讀取端的篩選不含新動作（D5）。這一組在 1 到 4 之後就應為綠，不需改讀取端程式。驗證：同檔通過 [@backend-developer]
- [x] 5.2 新增 `backend/tests/integration/task/test_membership_audit_leak.py`：用帶有可辨識姓名與 Email 的帳號做完五種異動，掃五筆事件的每一欄（含 `payload_summary`、`pii_values`、`target_id`）、與請求期間的記錄（`caplog`），找不到姓名與 Email；五筆的 `pii_values` 都是 `NULL`；五個端點回應的欄位集合與本單之前相同（回應不另掃姓名與 Email）。驗證：同檔通過 [@backend-developer] （加入、停用、啟用的回應本來就帶那一列成員的 `name`、`email`，契約不變，所以只驗欄位集合與之前相同）
- [x] 5.3 在 `backend/tests/integration/task/test_task_sampling_update.py` 加兩個測試。標題帶 `[03-03-S414]`：草稿任務、隔離開著，只改最少標記者數儲存，`audit_events` 沒有任何新列。標題帶 `[03-03-S259]`：草稿任務先關掉隔離（帶確認）、再開啟，恰好兩筆 `task.isolation_changed`，各有操作者、時間、前後值與原因碼；之後讀抽樣設定與任務詳情，`isolationLastChange` 只有最後一次（`before` 為 `false`、`after` 為 `true`），整份回應找不到先前關掉那一次。S259 是改寫的驗收標準，這個測試是它的證據，`scenario-ledger.json` 對 S259 加一句註記。驗證：`uv run pytest tests/integration/task/test_task_sampling_update.py` [@backend-developer] （抽樣設定只有草稿能存，離開草稿後回 `409 TASK_NOT_DRAFT`，所以 S259 在草稿任務上驗）
- [x] 5.4 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` 的 §03-03 成員管理（交接點、類別圖、停用與接受邀請兩張循序圖、`MemberEventWriter`）、`core/` 的 `audit_registry.py` 列與 §稽核紀錄的「讀取」列、決策紀錄，把「規劃中」改成現況。驗證：`pnpm check:specs`、`pnpm check:er` [@backend-developer]
- [x] 5.5 確認契約沒有變動：`cd backend && uv run python -m app.scripts.export_openapi` 後，在儲存庫根目錄跑 `git diff --exit-code backend/openapi.json docs/diagrams/architecture/api.openapi.json` 沒有差異（逐字相同），前端型別不需重新產生（`git status` 沒有 `frontend/src/api/generated/` 的變更）；`uv run pytest tests/unit/test_openapi.py` 通過 [@backend-developer]

## 6. 前端缺的三個測試（可與 2 到 5 平行）

- [x] 6.1 在 `frontend/src/features/task-management/task-list/task-delete.test.tsx` 加一個英文介面的案例（只有這個是新的，中文的 500 已有 S43）：`DELETE` 回 `500 INTERNAL_ERROR`，顯示 `The task wasn't deleted and is still in the list. Try again.`，不重讀、任務仍在列表上。測試標題帶 `03-01-S81`。這是補驗證，不改元件；若紅燈代表現有行為與規格不符，停下回報。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-list/task-delete.test.tsx` [@frontend-developer]
- [x] 6.2 在 `frontend/src/features/task-management/task-detail/members/member-list-panel.test.tsx` 加兩個案例：停用、移除打到 `500` 時，中文顯示「操作失敗，請稍後再試。」、英文顯示 `The action failed. Please try again later.`，成員仍在清單上，焦點回到按下的按鈕，不重讀清單。標題帶 `03-03-S412`。同樣不改元件。驗證：`cd frontend && pnpm exec vitest run src/features/task-management/task-detail/members/member-list-panel.test.tsx`；再跑 `pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test` [@frontend-developer]

- [x] 6.3 取消不送請求：在 `task-delete.test.tsx` 加一個標題帶 `[03-01-S80]` 的案例，確認視窗開著點「取消」，沒有送出 `DELETE`、任務仍在列表；在 `member-list-panel.test.tsx` 加一個標題帶 `[03-03-S411]` 的案例，按「停用」後在確認視窗取消，沒有送出狀態或移除請求。驗證：兩個檔的 vitest 通過 [@frontend-developer]

## 7. 整體檢查

- [x] 7.1 併入最新的 `origin/main` 後依序執行並回報摘要：後端檢查與兩種資料庫的全部後端測試、在儲存庫根目錄跑 `git diff --exit-code backend/openapi.json docs/diagrams/architecture/api.openapi.json`、前端檢查、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 03-01,03-03`、`pnpm exec openspec validate membership-audit-events --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/`、`backend/alembic/`。本機跑不動的，寫明由 PR 的哪個 CI job 證明 [@backend-developer] （完整的後端測試由 PR 的 `backend-sqlite`、`backend-postgres` 證明，前端由 `frontend` 證明；其餘在本機跑過）
- [ ] 7.2 推上 PR，CI 每個 job 都是 `success`；偶發失敗要查出原因，不靠重跑過關。驗證：回報各 job 的結果 [@backend-developer] （由主 session 在合併前確認，連結在 PR 1391）

## 驗收標準由哪個測試證明

測試標題都帶括號內的標籤。

| 驗收標準                | 測試                                                                                                                                      | 標籤           |
| :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| 03-01-S79               | `backend/tests/integration/task/test_task_delete_audit.py`                                                                                | `[03-01-S79]`  |
| 03-01-S80 (2)           | 同上                                                                                                                                      | `[03-01-S80]`  |
| 03-01-S80 (1)           | `frontend/src/features/task-management/task-list/task-delete.test.tsx`                                                                    | `[03-01-S80]`  |
| 03-01-S81               | `test_task_delete_audit.py`（後端）、`task-delete.test.tsx`（畫面，中文與英文）                                                           | `[03-01-S81]`  |
| 03-03-S259              | `backend/tests/integration/task/test_task_sampling_update.py`                                                                             | `[03-03-S259]` |
| 03-03-S410 (1)(3)(4)(5) | `backend/tests/integration/task/test_task_member_audit.py`                                                                                | `[03-03-S410]` |
| 03-03-S410 (2)          | `backend/tests/integration/task/test_task_invitation_acceptance_audit.py`                                                                 | `[03-03-S410]` |
| 03-03-S411 (1)(4)       | 同上                                                                                                                                      | `[03-03-S411]` |
| 03-03-S411 (5)          | `frontend/src/features/task-management/task-detail/members/member-list-panel.test.tsx`                                                    | `[03-03-S411]` |
| 03-03-S411 (6)          | `test_task_member_audit.py`                                                                                                               | `[03-03-S411]` |
| 03-03-S412              | `backend/tests/integration/task/test_task_member_audit_rollback.py`（後端）、`member-list-panel.test.tsx`（停用、移除的畫面，中文與英文） | `[03-03-S412]` |
| 03-03-S413              | `backend/tests/integration/task/test_membership_audit_readers.py`                                                                         | `[03-03-S413]` |
| 03-03-S414              | `test_task_sampling_update.py`                                                                                                            | `[03-03-S414]` |

## Workflow follow-up

- `codex exec` 審查，Critical 與 High 修完再審；特別看：事件是否都在 `lock_task` 之後、影響 1 列之後、`commit` 之前；失敗路徑有沒有被接住或轉成 `4xx`；事件有沒有任何姓名、Email 或作業欄位；接受邀請的事件掛在「新增成員」而不是「消耗邀請」。結果：一輪，「No blocking findings」。
- `acceptance-verifier` 逐條驗 Scenario（03-01-S79 至 S81、03-03-S410 至 S413；S259、S414 只驗既有行為），並記下 03-03-S411 的 (2)、(3) 由 #1312 補驗。
- `ops` 歸檔並同步主規格 `task-list`、`task-members`、`task-invitations`；`scenario-ledger.json` 九條指到 #1310，S411 補一句「(2)、(3) 由 #1312 補驗」；`docs/specs/03-task-management/index.mdx` 的實作進度依驗收結果更新。
- 沒有新環境變數、migration 或前端變更，不需要部署步驟。
