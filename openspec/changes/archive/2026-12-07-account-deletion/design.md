# Design

## Context

動機見 `proposal.md` §Why；行為以本 change 的四份 spec delta 為準（`user-management`、`audit-log`、`account-retention`、`account-login`），端點形狀以 `api-contract.md` 為準，元件、類別、序列與資料模型以 `system-design.md` 為準，畫面以 `ui-design.md` 為準。本文件只寫那幾份沒寫、或寫了但需要在實作前定下取捨的部分，引用時寫段落名，不重抄。

現況與限制：

- `users.anonymized_at` 已存在，`PasswordLoginService.login` 與 `AccountPrincipalLoader` 已把它視為不能登入，但沒有任何流程寫它；`ManagedUserRepository` 把已匿名化的列整個當成找不到（`user-management`「找不到或已匿名化的帳號回 404」，本 change REMOVED）。
- `core.audit_retention` 只有依時間的 `due_personal_data` 與 `clear_personal_data`；`audit_events` 的觸發器只放行「`pii_values` 由有值改成空值、其餘欄不變」這一種更新（`ca7b3831f63d`）。
- `backend/app/modules/account/models/__init__.py` 已是 400 計數行（B11 上限），加欄位前要先搬出一個 model。
- 前端型別由 `backend/openapi.json` 生成（A5）；`ManagedUserData.name`／`email` 變成可空後，TypeScript strict 會在每個讀姓名的地方報錯，後端與前端必須同一個 commit 才能 build。
- 測試不得碰本機 `6379` 的 Redis 與 `5432` 的 PostgreSQL（clarification §交給後續產出「測試環境」）。

## Goals / Non-Goals

**Goals:**

- 刪除整個流程在一筆資料庫交易完成，任何一步失敗都不留部分結果，兩層資料庫行為相同
- 「已刪除」是由既有欄位推導的第三種狀態，讀取端點能讀、寫入端點一律擋下，不再用 `404` 隱藏
- 每個 Scenario 都有一個可在本機以隔離容器重跑的測試，並以 `[NN-NN-SNN]` 標記讓 `pnpm check:scenarios` 對得到

**Non-Goals:**

- 不做 06-01-S77（移交 #780）與刪除請求紀錄在備份之外的副本、還原後重新套用（移交 #695）
- 不在請求內刪頭像實體檔；不處理 `account_password_reset_request`、`account_registration_request` 裡可能存著的原 Email（system-design §技術決定 第 2、3 列）
- 不先替 03、04、05 模組做「依帳號 id 取短碼」的公開函式（system-design §跨模組取用）
- 不抽共用的已刪除使用者顯示元件到 `frontend/src/components/`（ui-design §元件樹 表下第 1 點）

## Decisions

### D1. 刪除是帳號資源的 `DELETE`，不是 `account-status` 的第三個值

依 api-contract §端點總覽 表下「路徑」。替代方案「`PUT …/account-status` 收 `deleted`」被否決：刪除不可復原、附加條件（停用中、非 Seeder）與停用不同，放進同一個請求型別會讓 `AccountStatusUpdateRequest` 在 `deleted` 時要另一套驗證。因此請求的列舉另立 `AccountStatusChange`（只有 `active`／`inactive`），回應與列表篩選共用三值的 `AccountStatus`（system-design §元件清單 Schema 列）。

### D2. 「已刪除」由 `is_active` 與 `anonymized_at` 推導，不加狀態欄

依 system-design §狀態轉換。替代方案「加 `status` 欄」被否決：要和 `is_active` 同步、要回填、SQLite 加 CHECK 要重建 `users`（會連帶移除 Seeder 觸發器，見 system-design §資料模型異動 `users` 加欄那一列）。讀取端遇到 `anonymized_at` 有值而 `anonymized_code` 為空的列丟 `ValueError`（伺服器故障），不默默顯示空白（system-design §資料模型異動 表下）；因此測試工廠 `tests/factories/accounts.py` 的 `anonymized=True` 必須同時配發短碼，否則既有測試會撞上這個保護。

### D3. 一筆交易、先鎖列再重讀、最後以條件式 `UPDATE` 落地

順序照 system-design §關鍵情境「刪除已停用的帳號」：`lock` → 重讀 → 判斷（不存在 `404` → 已匿名化 `204` 不寫 → Seeder `409` → 啟用中 `409`）→ 配發短碼 → `anonymize_if_deactivated` → 刪除請求紀錄 → 撤銷登入狀態並清來源資訊 → 作廢連結、取消 Email 變更 → 頭像候選（物件鍵取自 `AvatarReference.parse(user.avatar_url)`，同 `service/profile.py`；解析不出鍵時不寫候選）→ `user.deleted` → 清稽核個資 → commit。`anonymize_if_deactivated` 的條件另含 `is_active = false AND anonymized_at IS NULL AND is_seeder = false`，影響 0 列時 rollback 並回 `409 ACCOUNT_UPDATE_CONFLICT`。

替代方案「先讀再寫、不鎖列」被否決：S68（確認前被重新啟用）與 S69（同時刪除）要靠鎖列後重讀才判得準；條件式 `UPDATE` 是第二道保險，即使判斷被繞過也改不到啟用中或 Seeder 的帳號。交易由 `UserDeletionService` 擁有（B4），`SessionService.erase_source_info` 與各 repository 都不 commit（system-design §交易邊界與 session）。

### D4. 重複刪除回 `204`，已刪除帳號的其他寫入回 `409 ACCOUNT_USER_DELETED`

依 clarification Q4（M4）與 T3、api-contract §deleteUser §Response、§updateUser／§updateAccountStatus／§createPasswordSetupMail §錯誤。重複刪除的結果已成立，回錯誤會讓前端多一種要分辨的情況；其他寫入則是「做不到」，回 `409` 讓頁面能以既有的 ER-13 加 ER-14 處理。`UserAdminService.set_status` 的判斷 MUST 放在「狀態已是目標值就不寫」之前（system-design §關鍵情境「不經過頁面編輯已刪除的帳號」表下），否則停用已刪除的帳號會被當成沒有變更而回 `200`；`UserInvitationService.resend` 的判斷放在 `SetupNotPendingError` 之前。

### D5. 短碼由可注入的產生器配發，撞號重抽最多 5 次，同時配發撞到唯一索引回 `409`

規則照 system-design §短碼。`UserDeletionService` 建構子收 `code_source: Callable[[], str]`（預設 `new_deletion_code`），測試注入固定序列來重現「撞號重抽」與「連續 5 次撞號」，不 patch `app` 物件（testing-agent-rules T4）。

兩個交易同時配發到同一個值時，配發前的 `code_taken` 看不到對方還沒提交的值，由 `users.anonymized_code` 的唯一索引在條件式 `UPDATE` 時擋下：服務接住這個 `IntegrityError`、rollback、丟 `AccountUpdateConflictError`，回 `409 ACCOUNT_UPDATE_CONFLICT`，什麼都不寫，系統管理員再按一次即可（user-management「兩次刪除同時配發到同一個短碼」）。這條路徑可以不靠時序測：注入一個 `code_taken` 一律回假的 `ManagedUserRepository` 子類別，加上回傳已被另一個已刪除帳號使用之短碼的 `code_source`，寫法比照 `backend/tests/integration/account/test_user_account_status_concurrency.py` 的 `HoldingAdmins`。替代方案「撞到時在交易內重抽」被否決：`IntegrityError` 之後 PostgreSQL 的交易已中止，只能整筆重來，而這種同時配發在 31⁶ 的空間裡幾乎不會發生。

同一個注入方式也用來驗 D3 的第二道保險：`anonymize_if_deactivated` 一律回假的子類別，刪除停用中的帳號得到 `409 ACCOUNT_UPDATE_CONFLICT` 且什麼都沒寫。

### D6. 刪除時的稽核個資清除放在 `core.audit_retention`，反覆分批到清完

依 system-design §給使用者的介面說明 與 §元件清單 core 列。替代方案「在 `account` 自己寫 `UPDATE audit_events`」被否決：觸發器只放行 `clear_personal_data` 那一種更新，別處重寫一次等於複製放行條件（security-agent-rules S9）；而且 06-02 的「帳號刪除時當下清除」是稽核紀錄的規則，對象不限 `account` 登錄的動作。`AccountChangeRepository.clear_personal_data_of` 以 `personal_data_of_target("user", str(user_id), MAX_BATCH_SIZE)` 反覆取 id、呼叫 `clear_personal_data`，直到取不到；全部在刪除那一筆交易內，所以沒有部分完成。

### D7. 頭像實體檔由下一次每日工作回收，刪除只寫一筆立即到期的候選

依 clarification T5 與 system-design §技術決定 第 2 列。`AsyncAvatarReclaimRepository.upsert(user_id, object_key, now, now)` 讓 `eligible_at = detached_at`；`account-retention` 只多一條例外（本 change 的 MODIFIED）。替代方案「在請求內刪檔」被否決：交易內不做外部 I/O（system-design §交易邊界與 session），且刪檔失敗無法隨交易回滾。

### D8. `user_deletion_request` 兩層都建、不加 FK；`users` 加欄用原生 DDL

依 clarification T2 與 system-design §資料模型異動。新 revision 接在 `ca7b3831f63d` 之後。`users.anonymized_code` 以 `op.add_column` 加、以 `op.create_index(..., unique=True)` 建 `ix_users_anonymized_code`；`downgrade` 先刪索引、再以原生 `ALTER TABLE users DROP COLUMN anonymized_code`（SQLite 3.35+，比照 `31d64e7c8477`），**不用 `batch_alter_table`**：重建 `users` 會撞上 `account_session` 的 RESTRICT、CASCADE 掉子表、並移除 Seeder 觸發器。

### D9. `models/__init__.py` 先搬出 `AccountRegistrationRequest` 再加欄

`backend/app/modules/account/models/__init__.py` 已是 400 計數行（B11），加 `anonymized_code` 會超過。把與帳號列沒有關聯的 `AccountRegistrationRequest` 搬到 `backend/app/modules/account/models/registration_requests.py`，由 `__init__.py` import 並 re-export（同 `avatar_reclaims.py` 的做法），所有 `from app.modules.account.models import AccountRegistrationRequest` 不改。替代方案「加進 `EXEMPTIONS`」被否決：B11 的豁免只給無法拆分的檔案。同時改掉模組 docstring 的「Accounts are never deleted (PRD: only deactivation and reactivation)」：列仍不刪，但刪除請求會就地匿名化。

### D10. 前端：刪除確認比照停用確認，顯示名稱只由短碼組成

元件位置、互動、焦點交接、錯誤對應都照 ui-design §元件樹、§互動與表單、§資料來源，本文件不另選位置。實作上的取捨：

- `UserOperation` 加 `delete`；`user-error-notice.ts` 的 `reactToCode` 加 `ACCOUNT_USER_NOT_DEACTIVATED`（標題取後端 `message`、關閉、重查）與 `ACCOUNT_USER_DELETED`（ER-13 加 ER-14、關閉、重查），其餘碼沿用既有對應（ui-design §資料來源 第 3、4 點）
- `deletedUserLabel(code, t)` 只吃短碼與翻譯函式，列表姓名格、面板副標、操作者、可讀名稱四處共用；任何地方都不讀已刪除帳號的 `name`、`email`（ui-design §元件樹 表下第 1 點）
- 「刪除」成功後使所有 `listUsers` 與**所有** `listAccountChanges` 鍵失效（被刪除的人可能是別的帳號紀錄裡的操作者，ui-design §資料來源 表「刪除」列）

### D11. Scenario 的測試層與標記

| Scenario                                                         | 後端整合（`backend/tests/integration/account/`） | 前端（Vitest，`frontend/src/features/admin/`） | E2E（`e2e/admin/`）  | ledger `owner` |
| :--------------------------------------------------------------- | :----------------------------------------------- | :--------------------------------------------- | :------------------- | :------------- |
| 06-01-S64                                                        | API 半段                                         | 畫面半段                                       | 停用後刪除的整條旅程 | `e2e`          |
| 06-01-S65、S67、S71                                              | —                                                | 是                                             | —                    | 不需要         |
| 06-01-S66、S70、S72、S75、S78、S79、S80、S81、S85、S88、S89、S90 | 是                                               | —                                              | —                    | 不需要         |
| 06-01-S68、S69                                                   | API 半段                                         | 畫面半段                                       | —                    | `integration`  |
| 06-01-S73、S82、S83、S84                                         | API 半段                                         | 畫面半段                                       | —                    | `integration`  |
| 06-01-S74、S76                                                   | API 半段                                         | 畫面半段                                       | —                    | `integration`  |
| 06-01-S86、S87                                                   | —                                                | —                                              | 是（390 寬）         | 不需要         |
| 06-02-S73                                                        | 是                                               | —                                              | —                    | 不需要         |
| 01-01-S28                                                        | 是（改寫既有的拒絕參數化測試）                   | —                                              | —                    | 不需要         |

兩層以上都帶同一個 ID 的，在 `scenario-ledger.json` 依上表加 `owner`（ledger `$comment`）。06-01-S77 維持 `moved → #780`。06-02-S73 的 `moved → #942` 在本 change 的測試帶上標記之後會被 `check:scenarios` 報成 `EXEMPT_WITH_TESTS`，由 ops 歸檔時依驗收證據結清（AGENTS.md §Spec delivery progress）。

### D12. 測試環境只用隔離容器

本機的 PostgreSQL 回合一律開 `--rm` 容器在 5432 以外的埠，帳號要有 `CREATEDB`（`tests/conftest.py` 會為每個 xdist worker 建 `<base>_<worker>`），並事先建好基底資料庫：

```bash
docker run --rm -d --name ls942-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55432:5432 postgres:16
# TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55432/ls_test
```

`POSTGRES_USER` 是容器內的超級使用者，具備 `CREATEDB`；`POSTGRES_DB` 就是預先建好的基底庫。本 change 沒有新的 `redis` 標記測試；需要重跑 Redis 測試時同樣開 `docker run --rm -d --name ls942-redis -p 56379:6379 redis:7-alpine`、`TEST_REDIS_URL=redis://127.0.0.1:56379/0`。E2E 依 `e2e/playwright.config.ts` 用 SQLite 與關閉的 Redis 埠，不連本機服務。結束後 `docker stop ls942-pg ls942-redis`（`--rm` 自動移除）。

### D13. ADR-008 D7 的兩處「未定」隨本 change 補上

ADR-008 D7 匿名化細節表的「稽核事件的行為人」列寫「短碼怎麼產生未定」，「刪除請求的記錄」列寫「另記在同一個 PostgreSQL 裡」。本 change 依 clarification T1、T2 定案，所以同一張 PR 改這兩列：短碼的規則（6 個字元、去除易混淆字元的大寫英數、刪除時配發、唯一、不含個資、顯示由前端依語言組字）連到 system-design §短碼 落地後的 `backend-modules.mdx` 段落；刪除請求紀錄改為兩層資料庫都建，「備份之外那一份與還原後重新套用」維持待定並指向 #695 的範圍（正文不寫 issue 編號，寫進決策紀錄）。D7 的標題不改，既有錨點照舊。這是規則文件的異動，由 `technical-writer` 做；常駐文件的校正仍由寫程式的角色在自己的 task 內完成。

## Risks / Trade-offs

- [SQLite 鎖整個資料庫寫入，同時刪除的後到者若等鎖超過 busy timeout（5 秒）] → 回 `409 ACCOUNT_UPDATE_CONFLICT`、什麼都不寫，頁面以 ER-13 加 ER-14 提示並重查，再按一次就會得到「帳號已刪除」。這是兩個刪除交易各只有幾個 SQL 時不會發生的極端情況，不列入 S69 的 Scenario；S69 的測試在 busy timeout 之內放行第一個交易，兩層都斷言後到者成功（system-design §關鍵情境「兩位系統管理員同時刪除同一個帳號」表下）
- [BREAKING：`listUsers`、`getUser`、`listAccountChanges` 的形狀改變，`404` 改 `200`／`409`] → 後端匯出 `openapi.json`、前端重新生成並修完型別錯誤在同一個 commit；沒有其他前端呼叫端（api-contract §端點總覽 表下 BREAKING）
- [交易內清稽核個資的筆數隨帳號歷史增加] → 每批至多 `MAX_BATCH_SIZE`、走 `(target_type, target_id, occurred_at)` 索引；目前每個帳號只有個位數到數十筆（system-design §技術決定 第 7 列）
- [頭像實體檔最多晚一天才刪] → 刪除當下已不再被引用、任何端點都讀不到；由每日工作回收（D7）
- [`account_password_reset_request`、`account_registration_request` 可能留有原 Email 最多一小時] → 不連到帳號、每日清除（system-design §技術決定 第 3 列）
- [從備份還原會讓已刪除的帳號復活] → 刪除請求紀錄已兩層落地；備份外的副本與還原程序移交 #695，在那之前正式層不得從刪除之前的備份還原而不重新套用
- [之後的模組顯示人名時忘了已刪除帳號] → 記在 `backend-modules.mdx` §已知限制，03、04、05 模組沿用同一個短碼

## Migration Plan

1. 部署含新 revision 的版本；`alembic upgrade head` 在兩層都只是加欄、建索引、建表，不回填（目前沒有任何已匿名化的列，system-design §資料模型異動 表下）
2. 前後端同版部署：前端生成型別與後端回應形狀同一個 PR、同一個映像
3. 回滾：`alembic downgrade` 回 `ca7b3831f63d` 可還原結構，但已配發的短碼與刪除請求紀錄遺失，已做的匿名化**不會**還原；已有刪除發生過的正式環境不得 downgrade 越過本 revision（讀取端會因已匿名化卻沒有短碼而丟錯）。只回滾程式、不回滾 schema 時，舊程式不認得 `anonymized_code` 與 `user_deletion_request`，照舊把已匿名化的帳號當成找不到，不會出錯
