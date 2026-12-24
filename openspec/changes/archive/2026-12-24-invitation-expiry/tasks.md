# Tasks

基底：#1385 歸檔後的主規格（分支 `fix/session-expired`，`2f887efc6`）。

依據：行為看 `specs/`，做法看 [design.md](./design.md)（D1～D8）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui）。

## 怎麼分工

一位後端（遷移由他以 `dba` 的規則做）、一位前端，同一個資料夾，各自以路徑 `git add`，不同時提交。

| 線   | 群組   | 只改這些                                                                                                                                                                                                                                                                   | 什麼時候開始                                                                               |
| :--- | :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| 後端 | 1 到 4 | `backend/`；`docs/` 的字典、ER、`backend-modules.mdx`、`endpoint-authorization.mdx`、`error-codes.mdx` 與契約副本；`frontend/src/api/generated/`；`e2e/shared/task_db.py`、`e2e/shared/tasks.ts`；另有 D8 的三個前端檔：`member-status-badge.tsx` 與兩個 `taskDetail.json` | 馬上，不等 #1385 與 #1395                                                                  |
| 前端 | 5 到 8 | `frontend/src/features/task-management/task-detail/members/`、`frontend/src/features/auth/`、`frontend/src/pages/dashboard/`、`frontend/src/app/`、`frontend/src/lib/`；`e2e/` 其餘的檔案；`scenario-ledger.json`、`frontend-routes.mdx`、`style-map.json`                 | #1385 與 #1395 都合併進 `main`、群組 4 的修正都提交之後。`members/`、`app/`、`lib/` 都要等 |
| 兩人 | 9      | 只修檢查發現的問題與衝突                                                                                                                                                                                                                                                   | 群組 4、8 之後                                                                             |

`frontend/src/app/` 與 `frontend/src/lib/` 是共用層：群組 5 到 8 進行時，不能有另一張改它們的單。#1317 會改 `frontend/src/app/router.tsx`，所以開工前由主 session 排定先後。

### 和 #1317 同時改到的檔案

| 檔案                                                                                                                                                                                                                                                                                                                                                 | 怎麼處理                                                      |
| :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| `backend/app/modules/task/` 的 `models/__init__.py`、`repository/__init__.py`、`schemas/__init__.py`、`service/__init__.py`、`router/__init__.py`                                                                                                                                                                                                    | 只加自己的名稱，不重排；沒有要加的就不碰                      |
| `backend/alembic/versions/`                                                                                                                                                                                                                                                                                                                          | 各加自己的檔；兩個 head 時照 sd §revision 的先後              |
| `backend/tests/support/db_comments.py`、`backend/tests/support/leak_calls.py`、`backend/tests/unit/test_check_constraints_match_migrations.py`、`backend/tests/integration/conftest.py`、`backend/tests/integration/task/conftest.py`、`backend/tests/integration/test_audit_events_schema.py`、`backend/tests/integration/task/test_task_schema.py` | 只加自己的那一列                                              |
| `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/`                                                                                                                                                                                                                                                 | 不手動解衝突：取 `main` 的版本，再跑 `pnpm api:sync`          |
| `docs/diagrams/architecture/` 的 `data-table-dictionary.mdx`、`database-schema.er.json`、`backend-modules.mdx`、`endpoint-authorization.mdx`、`error-codes.mdx`、`frontend-routes.mdx`                                                                                                                                                               | 只改自己的節；張數、欄數與決策紀錄在合併後重算                |
| `e2e/shared/task_db.py`、`e2e/shared/tasks.ts`、`scenario-ledger.json`                                                                                                                                                                                                                                                                               | 只加自己的子命令、函式與列                                    |
| `frontend/src/app/router.tsx`                                                                                                                                                                                                                                                                                                                        | 本單在守門與外殼之間加一層；#1317 改工作區的 `reportsUnsaved` |

本單不加錯誤碼，所以 `errors.py` 與 `backend/app/i18n/` 不碰。#1317 的服務、資料表與工作區目錄，本單都不碰。

### 共同約定

- **TDD**：先寫測試，看過它因為行為還沒做而失敗。每個 task 點名的測試，拿掉那個行為就要失敗。
- **編號**：20 列各由一則測試擁有（下表），`[03-03-S…]` 只標在那裡；其他測試只寫 Scenario 名稱。
- **測試的份量**：`uv run pytest -n 2`；Vitest 一律 `--maxWorkers=2`。
- **兩種資料庫**：會寫資料的測試在 SQLite 與 PostgreSQL 16（`TEST_DATABASE_URL`，自己的資料庫）各跑一輪，PostgreSQL 那一輪 0 skipped。
- **E2E**：用自己的埠 `E2E_BASE_URL=http://localhost:5212 E2E_API_URL=http://localhost:8212 pnpm --filter e2e exec playwright test <檔案>`。每一次執行前先取得 `machine.lock`（路徑由主 session 派工時給），跑完就放掉；別人握著時等，不搶。
- **不寫固定等待**：用注入的時鐘、假時鐘、可放行的回應，或會自己重試的斷言。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest -n 2 tests/unit`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test --maxWorkers=2 && pnpm --filter frontend build`
- 每個群組的檢查全綠才提交，不推送。

### 20 條驗收由誰擁有

| 條目     | task | 擁有的測試                                                                                                |
| :------- | :--- | :-------------------------------------------------------------------------------------------------------- |
| S401     | 7.2  | `e2e/task-management/task-invitations.spec.ts`「重寄邀請寄出新的信」，中英文                              |
| S402     | 7.3  | `e2e/account/task-invitation-expiry.spec.ts`「重寄後先前的連結失效」，兩種                                |
| S403     | 7.2  | `e2e/task-management/task-members.spec.ts`「邀請過期後的狀態與操作」，中英文                              |
| S404     | 7.3  | `e2e/account/task-invitation-expiry.spec.ts`「過期的連結不算接受邀請」；(2) 只驗登入頁，同意畫面交給 #962 |
| S405     | 2.2  | `backend/tests/integration/task/test_task_invitation_expiry.py`「滿 7 天之前仍可接受」                    |
| S406     | 3.2  | `backend/tests/integration/task/test_task_invitation_resend.py`「過期後重寄可以加入」                     |
| S407     | 7.2  | `e2e/task-management/task-invitations.spec.ts`「重寄沒有寄出時邀請不變」，三種                            |
| S408     | 7.2  | `e2e/task-management/task-invitations.spec.ts`「重寄時對方已經接受」，中英文                              |
| S409     | 2.2  | `backend/tests/integration/task/test_task_invitation_expiry.py`「搜尋加入邀請已過期的人」                 |
| S418     | 7.3  | `e2e/account/task-invitation-expiry.spec.ts`「點失效的邀請連結會說明」，六種、中英文                      |
| S422     | 5.3  | `members/member-list-panel.test.tsx`「移除邀請有自己的確認句子」，兩種、中英文                            |
| S437     | 7.3  | `e2e/account/task-invitation-expiry.spec.ts`「有效的連結用別的 Email 打開沒有通知」，兩種                 |
| S438     | 2.2  | `backend/tests/integration/task/test_task_invitation_expiry.py`「別人打開過的連結仍可接受」               |
| S439     | 7.3  | `e2e/account/task-invitation-expiry.spec.ts`「封存或已登入時失效連結也是同一句」，兩種、中英文            |
| S167     | 7.2  | `e2e/task-management/task-invitations.spec.ts`「重複邀請同角色擋下」，加 (3)                              |
| S168     | 7.2  | `e2e/task-management/task-invitations.spec.ts`「邀請成功顯示邀請中」，補三種，含收到的資料                |
| S176     | 7.2  | `e2e/task-management/task-members.spec.ts`「邀請中的人只能重寄或移除」，中英文                            |
| S348     | 7.2  | `e2e/task-management/task-invitations.spec.ts`「沒有寄信服務時停用電子郵件邀請」，加「重寄邀請」，中英文  |
| S411 (2) | 3.2  | `backend/tests/integration/task/test_task_invitation_acceptance_audit.py`，加重寄                         |
| S411 (3) | 2.2  | 同上，加過期                                                                                              |

`members/` 是 `frontend/src/features/task-management/task-detail/members/`。

## 1. 後端：資料表

- [x] 1.1 `backend/app/modules/task/models/invitations.py` 加 `resent_at` 與 `TaskMemberInvitationTrace`，並新增一個 revision；開工先跑 `uv run alembic heads`，接在當時唯一的 head 之後（sd §資料模型異動）。先寫 `backend/tests/integration/test_task_invitation_expiry_migration.py`：有既有邀請時升級、降級、再升級，既有的列不變、`resent_at` 是空值；以 revision id 為起訖。改 `tests/support/db_comments.py`、`tests/unit/test_check_constraints_match_migrations.py`、`tests/integration/task/test_task_member_schema.py`；新表也要登記到 `tests/integration/conftest.py` 的 `TASK_MODELS`、`tests/integration/task/conftest.py` 的 `TASK_TABLES`、`tests/integration/test_audit_events_schema.py` 與 `tests/integration/task/test_task_schema.py` 列出表名的地方。驗證：以上、整個 `tests/integration/task` 與 `tests/integration/test_audit_events_schema.py` 在兩種資料庫通過，後端檢查通過 [@dba]
- [x] 1.2 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：新表與新欄標已落地與 revision，拿掉這次的「規劃中」。驗證：`pnpm check:er && pnpm check:specs` [@dba]

## 2. 後端：期限、痕跡與接受

- [x] 2.1 新增 `backend/app/modules/task/invitation_validity.py`（7 天的常數與 `sent_after`）；`repository/memberships.py` 的 `page_members` 算出 `invitation_expired`，`service/member_reads.py` 交給它同一個「現在」；`schemas/members.py` 多一個值；`service/invitation_mail.py` 中英文各一句期限（純文字與 HTML）。先寫 `backend/tests/unit/task/test_invitation_validity.py`（差 1 分鐘、剛好滿 7 天），改 `tests/unit/task/test_invitation_mail.py` 與 `tests/integration/task/test_task_member_overview.py`：「已過期的邀請仍在清單與總筆數裡」（逐頁讀完）、「規則實施前寄出的邀請從原本的時間算」。驗證：以上通過，整合測試兩種資料庫 [@backend-developer]
- [x] 2.2 `repository/invitations.py` 加 `consume`、`add_trace`、`find_trace`，`delete` 與 `delete_matching` 回代碼雜湊；`service/members.py` 移除與搜尋加入時留痕跡；`accept` 移到新檔 `service/invitation_acceptance.py`（D7），`router/self_service.py` 與 `schemas/self_service.py` 回兩個布林。先寫 `backend/tests/integration/task/test_task_invitation_expiry.py`：S405、S409、S438，以及「失效的連結只說失效」六種、「用別的 Email 開失效的連結也是同一句」、封存、認不得的代碼、每一種痕跡的 `outcome` 且表裡沒有 Email；改 `test_task_invitation_acceptance.py`、`_audit.py`（S411 (3)）、`_races.py`、`test_membership_audit_races.py`（`accept` 的回傳與所在的類別）與 `tests/support/member_audit.py`。驗證：以上兩種資料庫通過；把「先看失效、再看 Email」對調時，「用別的 Email 開失效的連結也是同一句」會失敗 [@backend-developer]
- [x] 2.3 `e2e/shared/task_db.py` 的 `add-invitation` 加 `--sent-days-ago`，另加 `age-invitation --task --email --role --sent-days-ago`；`e2e/shared/tasks.ts` 加對應的參數與 `ageInvitation`。驗證：對暫時的 SQLite 各跑一次，讀回的寄出時間正確；`pnpm --filter e2e exec tsc --noEmit` 通過 [@backend-developer]
- [x] 2.4 重新產生 openapi.json 與前端型別並確認與 api-contract 一致（`pnpm api:sync`）；同時改 `members/member-status-badge.tsx`（`neutral`）與 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json` 的 `members.statuses.invitation_expired`（D8），測試在 `members/member-badges.test.tsx`。驗證：後端檢查與前端檢查通過；`uv run pytest -n 2 tests/integration/task tests/integration/test_audit_events_schema.py` 兩種資料庫通過 [@backend-developer]

## 3. 後端：重寄

- [x] 3.1 `service/member_invitations.py` 的 `invite` 在寄出之後、鎖內再查一次重複，沒有生效的代碼留 `not_recorded`；鎖不到，或寄信服務回失敗、逾時時，另開交易留（D1）。先寫 `backend/tests/integration/task/test_task_member_invitations.py`：「兩人同時第一次邀請同一個人」（在寄信替身裡放進另一筆）、「已過期的邀請仍算重複」、寄信逾時時清單不多一列而痕跡有一筆。驗證：兩種資料庫通過；拿掉鎖內檢查時第一則會失敗 [@backend-developer]
- [x] 3.2 `resend`、`repository/invitations.py` 的 `replace_token`、`router/members.py` 的 `create_task_member_invitation_mail`。先寫 `backend/tests/integration/task/test_task_invitation_resend.py`：task-invitations「重寄邀請換掉先前的連結」的十個 Scenario（含 S406），確認寄信時沒有開著的交易；「寄信逾時而信其實送到」由這個檔擁有，寄信替身記下信之後才丟逾時，拿掉失敗時的痕跡就會失敗；`test_task_invitation_acceptance_audit.py` 加 S411 (2)；`test_task_members_authz.py`、`test_task_members_isolation.py`、`test_task_members_error_echo.py` 加新端點，`tests/support/leak_calls.py` 的 `CALLS` 與 `LEADER_DOES` 也登記它。驗證：以上兩種資料庫通過 [@backend-developer]
- [x] 3.3 新增 `backend/tests/integration/task/test_task_invitation_resend_races.py`，以兩條真的連線跑「舊連結在重寄的同時送出」兩種先後與「兩人同時重寄只有一封有效」。驗證：PostgreSQL 連跑 10 次都通過；`consume` 不比代碼時第一則會失敗 [@backend-developer]
- [x] 3.4 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`、`endpoint-authorization.mdx`、`error-codes.mdx`，拿掉這次的「規劃中」，並寫明 D7 的檔案。驗證：`pnpm check:specs` [@backend-developer]
- [x] 3.5 重新產生 openapi.json 與前端型別並確認與 api-contract 一致（`pnpm api:sync`）。驗證：後端檢查、`uv run pytest -n 2 tests/integration/task tests/integration/test_audit_events_schema.py tests/integration/test_dataset_leak_scan.py` 兩種資料庫、前端檢查通過 [@backend-developer]

## 4. 後端審查

- [x] 4.1 Codex 審查群組 1 到 3 的差異（由主 session 發起），修完每一項 Critical 與 High，其餘寫明做或不做。驗證：複審沒有擋下的項目，後端檢查通過 [@backend-developer] （Codex 兩輪，最後一輪沒有 blocking finding）

## 5. 前端：併入 main、成員清單

- [x] 5.1 併入含 #1385 與 #1395 的 `main`，自成一個 commit：4.1 的修正都已提交、`git status` 乾淨、沒有別人在這個資料夾改檔才開始。生成檔有衝突時重新產生；兩個 head 時照 sd §revision 的先後。驗證：前端檢查與後端檢查通過，`uv run alembic heads` 只有一個 [@frontend-developer]
- [x] 5.2 `members/member-row-access.ts` 與 `member-row-actions.tsx` 給兩種邀請「移除」「重寄邀請」與停用的原因（`data-testid="member-resend-no-mail"`）；`members-tab.tsx` 把 `invitationAvailable` 交給清單，經 `member-list-table.tsx`。先寫 `member-row-access.test.ts`、`member-row-actions.test.tsx`、`member-list-table.test.tsx`：「邀請中的人只能重寄或移除」「沒有寄信服務時不能重寄」。S176 的舊名稱，以及引用舊 Requirement 名稱的 `members-tab.tsx`、`members-tab.test.tsx`、`member-list-table.tsx` 的註解一起改。驗證：以上通過；`frontend/src` 搜不到「邀請中的人只能移除」 [@frontend-developer]
- [x] 5.3 `members/member-action-copy.ts` 加移除邀請的句子，`member-action-dialog.tsx` 的標題與說明可在任何字之間換行，移除時已變動的焦點到清單標題；`member-errors.ts` 的「狀態已經改變」改成警告（task-members「成員的狀態已經改變時以警告通知」）。先寫 `member-action-copy.test.ts`、`member-errors.test.ts` 與 `member-list-panel.test.tsx`（S422、「移除一筆剛被接受的邀請」）。驗證：以上通過 [@frontend-developer]
- [x] 5.4 `members/use-member-actions.ts` 加 `resend`；新增 `members/use-invitation-resend.ts`（D6），由 `member-list-panel.tsx` 使用；`member-errors.ts` 加重寄的對照，逾時、斷線與 `5xx` 要重讀清單；兩個語言檔加 ui §文字 的鍵。先寫 `use-invitation-resend.test.tsx` 與 `member-list-panel.test.tsx`：「重寄的結果各有一句」「同時重寄兩列互不影響」，加焦點。驗證：以上與前端檢查通過；改回共用 `pending` 時「同時重寄兩列互不影響」會失敗 [@frontend-developer]

## 6. 前端：連結與儀表板的通知

- [x] 6.1 新增 `frontend/src/lib/invalid-invitation.ts`（只在記憶體的記號：設定、讀取、清掉、訂閱）；`features/auth/task-invitation.ts` 改成打開登入頁就存代碼、讀取、只刪同一個代碼，存不了時放記憶體，超過 128 字取前 128 字；`features/auth/session-query.ts` 的 `markSignedOut` 與 `frontend/src/app/account-change.ts` 的 `dropPreviousAccount` 丟掉代碼。先寫 `lib/invalid-invitation.test.ts`、`features/auth/task-invitation.test.ts`、`session-query.test.ts`、`app/account-change.test.tsx`，含「`removeQueriesOtherThanSession` 不丟代碼」。驗證：以上通過 [@frontend-developer]
- [x] 6.2 新增 `frontend/src/app/task-invitation-gate.tsx`，在 `router.tsx` 放在 `RequireAuthRoute` 與 `AppShellLayout` 之間：處理一次、最多等 5 秒、送出時把帳號識別碼記在代碼旁邊、之後登入的是別人就丟掉、有答案才刪代碼並設記號、`sessionSignal` 已中止就不理會（sd §連結怎麼撐過登入 第 2 到 8 點）。`route-guards.tsx`、`google-callback-handler.tsx`、`login/use-login-controller.ts` 拿掉原本的送出與暫存。先寫 `frontend/src/app/task-invitation-gate.test.tsx`：四種登入方式、「先後打開兩個連結只處理後開的」「平台沒有回答時先開頁面」（假時鐘，含更新登入狀態的時間）、「登入狀態結束後再登入會再處理」「登入狀態結束，另一個人登入」「下一個人在同一個分頁登入不會用到」「答案晚到而人已經登出」；改 `app/login-page.task-invitation.test.tsx`、`features/auth/google-callback-handler.test.tsx`。驗證：以上通過；改成只設 `timeoutMs` 時，更新登入狀態很慢的那一則會失敗；不記帳號識別碼時，「登入狀態結束，另一個人登入」會失敗 [@frontend-developer]
- [x] 6.3 `frontend/src/pages/dashboard/dashboard-page.tsx` 在沒有別的通知時顯示那一則並清掉記號；`frontend/src/app/app-root.tsx` 在由登入變成登出的那一步與換帳號時清掉記號與通知；兩個 `dashboard.json` 加 `invitationInvalid`。先寫 `pages/dashboard/dashboard-page.test.tsx`（「已有別的通知時等它不見」、StrictMode 與重新掛載只出現一次、骨架與載入失敗時也顯示）與 `app/task-invitation-gate.test.tsx`（「登出之後下一個人看不到」、還沒登入就打開連結不會清掉）。驗證：以上與前端檢查通過 [@frontend-developer]
- [x] 6.4 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉這次的「規劃」，補上處理連結那一層與記號的檔案。驗證：`pnpm check:specs` [@frontend-developer]

## 7. 前端：旅程與外觀

- [x] 7.1 `e2e/shared/task-members.ts` 加重寄、讀第 n 封信與切換語言要用的步驟。驗證：由 7.2 使用並通過；`pnpm --filter e2e exec tsc --noEmit` [@frontend-developer]
- [x] 7.2 `e2e/task-management/task-invitations.spec.ts`：S401、S407（Email 以 `FAILING_PREFIX` 開頭）、S408、S167、S168、S348；`e2e/task-management/task-members.spec.ts`：S403、S176（改名）。驗證：兩個檔案通過 [@frontend-developer]
- [x] 7.3 新增 `e2e/account/task-invitation-expiry.spec.ts`：S402、S404、S418、S437、S439，時間以 `ageInvitation` 往前移；S418 過 10 秒還在的那一段用 Playwright 的 `page.clock` 前進，不真的等。改 `e2e/account/task-invitation-login.spec.ts` 不再成立的說明。驗證：兩個檔案通過 [@frontend-developer]
- [x] 7.4 `scenario-ledger.json`：20 列拿掉指向 #1312 的「移交」與「部分」；S404 改成部分，剩同意畫面，issue 962；S411 只留 owner。驗證：`pnpm check:scenarios` 對 03-03 沒有 UNMATCHED、NO_OWNER、EXPIRED 或 EXEMPT_WITH_TESTS 指到這 20 列 [@frontend-developer]
- [x] 7.5 校正 `style-map.json` 的前端網址與 selector（ui §selector 對照），跑 `node scripts/compare-prototype-impl.mjs openspec/changes/invitation-expiry/style-map.json --frontend http://localhost:5212`，淺色與深色；1470 與 390 逐項看 ui §版面與控制項對照。驗證：只剩 E1、E2、W1；新的差異照 F6 修正或回報 [@frontend-developer]

## 8. 前端審查

- [x] 8.1 Codex 審查群組 5 到 7 的差異（由主 session 發起），修完每一項 Critical 與 High，其餘寫明做或不做。驗證：複審沒有擋下的項目，前端檢查與 7.2、7.3 的旅程通過 [@frontend-developer] （Codex 兩輪，最後一輪沒有 blocking finding）

## 9. 收尾：合併 main、文件與完整檢查

- [x] 9.1 併入最新的 `main`：兩個 head 時改本單的 `down_revision`，重新產生契約，重算字典與 ER 的張數與欄數。驗證：`uv run alembic heads` 只有一個；兩種資料庫升級、降級到前一個、再升級；`pnpm api:sync` 之後沒有差異；`pnpm check:er && pnpm check:specs` [@dba]
- [x] 9.2 後端完整檢查：後端檢查，加 `uv run pytest -n 2` 兩種資料庫各一輪。驗證：全部通過，PostgreSQL 0 skipped [@backend-developer] （整套由 PR 1401 的 CI 證明，最後的 head 由主 session 在合併前看）
- [x] 9.3 前端完整檢查：前端檢查、`pnpm check:scenarios`、`pnpm exec openspec validate invitation-expiry --strict`，以及 `e2e/account`、`e2e/task-management`、`e2e/dashboard`、`e2e/app-shell` 全部。驗證：全部通過；常駐文件搜不到本單留下的「規劃中」 [@frontend-developer] （整套由 PR 1401 的 CI 證明，最後的 head 由主 session 在合併前看）

## Workflow follow-up

- 歸檔時更新 `docs/specs/03-task-management/index.mdx` 03-03 那一列的實作進度。
- 移交 #962：S404 (2) 停在同意畫面的那一半，以及同意要排在處理連結之前。
- 重寄要不要有次數上限，列進給維護者的問題（clarification Q16）；W1 開待確認單。結果：維護者 2026-12-24 決定先不限制次數。
