# Tasks

本 change 是技術收斂（issue #1017），沒有 `docs/specs/` 驗收列要交付。行為以本 change 的四份 spec delta 為準：`backend-code-boundaries`、`notification-preferences`、`account-email-change`、`password-reset`。端點與錯誤碼以 [api-contract.md](./api-contract.md) 為準，做法以 [design.md](./design.md) 與 [system-design.md](./system-design.md) 為準，裁定以 [clarification.md](./clarification.md) 為準。下文的 Q 指 clarification，D 指 design.md 的決策，「#N」是 system-analysis §寫入路徑盤點 的路徑編號，「sd §…」是 system-design 的段落。

## 共同約定

- **開工前**：在此 worktree 執行一次 `pnpm install`。Python 用 `uv`，JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。
- **範圍**：
  - 只改 `backend/app/modules/account/`、`backend/pyproject.toml`、`backend/tests/`、`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/error-codes.mdx`，以及兩份規則文件 `docs/development/rules/backend-agent-rules.mdx`、`docs/development/rules/security-agent-rules.mdx`。
  - 不改 `backend/app/core/`、`docs/specs/`、`docs/specs/00-prd.mdx`、`design/`，沒有 migration。
  - **前端不改**（D9）：`frontend/src/features/auth/email-verification/use-verify-email-change-controller.ts` 沒有針對 `409` 的分支，`verify-email-change-view.test.tsx` 的 `409` 案例保留，當作預設分支的回歸測試。所以本 change 沒有 `[@frontend-developer]` 的 task。
- **TDD**：每個實作 task 先寫失敗的測試，確認紅燈原因是預期的缺口，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄，後端指令在 `backend/` 執行。測試層依 testing-agent-rules T1：要資料庫的放 `backend/tests/integration/account/`，不需要資料庫的放 `backend/tests/unit/`。
- **注入**：測試替換協作者一律經建構子注入子類別（testing-agent-rules T6），不 monkeypatch `app`。各 service 建構子多收可注入的 `gate`（sd §元件清單「其餘 15 個帳號 service」列）。
- **兩種資料庫**：會讀寫資料庫的 integration 在 SQLite（未設 `TEST_DATABASE_URL`）與 PostgreSQL 各跑一次，PostgreSQL 回合必須 0 skipped（B7）。
  - PostgreSQL 一律自己起容器：先以 `lsof -nP -iTCP:55717 -sTCP:LISTEN` 確認埠空著（被占用就換一個五位數的空埠），再執行 `docker run --rm -d --name ls1017-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55717:5432 postgres:16`，以 `TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55717/ls_test` 執行。全部做完後 `docker stop ls1017-pg`。
  - 並發測試照 sd §並發測試 的四條寫法：URL 取自 `tests.conftest`、SQLite 用 `tmp_path` 的檔案資料庫、不用 `scope="module"`、只在 PostgreSQL 有意義的測試用 `requires_postgres`。
  - 下文寫「兩種資料庫各跑」即指這兩個回合。
- **後端全套檢查**（每個後端群組的最後一個 task 都跑，依 `openspec/config.yaml` operations.apply.guidance 的後端段落）：
  1. SQLite：`cd backend && uv run pytest -n auto -m 'not redis'`，回報 pytest 摘要與 skipped 數量
  2. PostgreSQL：同上加 `TEST_DATABASE_URL=...`，確認 0 skipped
  3. `cd backend && uv run ruff check . && uv run ruff format --check .`
  4. `cd backend && uv run mypy --strict app`
  5. `cd backend && uv run lint-imports`
  6. 契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`
- **檔案大小**：後端檔案（含測試）守 B11（`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`；測試檔接近上限時依主題拆檔。
- **常駐文件**：
  - `backend-modules.mdx`、`error-codes.mdx` 已在規劃階段寫進規劃中的部分。第 5 組的「依實作校正」是把與實際程式不符的地方改成實際，並把「規劃中」改成現況。
  - 照 `openspec/config.yaml` context 的四條寫法約束。校正在 §決策紀錄 **新增一列**（日期為實作當天，寫「已落地並依實作校正」與改了哪幾節），不改 2026-12-11 的規劃列。
  - 動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`。**不在 worktree 跑 `pnpm exec notecraftapp build`**，文件站建置以 CI 的 `docs-site` job 為準。
- **提交**：
  - 每組完成並通過該組動到的檢查後提交一次，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build，測試全綠。
  - 不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **規格實作進度**：本 change 不改任何 `docs/specs/` 規格頁的驗收標準，沒有已知的模組索引（`docs/specs/NN-<module>/index.mdx`）異動。

## 1. 入口本體

- [ ] 1.1 已鎖帳號與帳號列鎖（sd §元件清單 `LockedAccount`、`AccountRowLock` 列、§入口的介面「`LockedAccount` 的生命週期」；D3）
  - 新增 `backend/app/modules/account/repository/locked_account.py`：`LockedAccount`、`ensure_held`、`StaleAccountLockError`（`RuntimeError` 子類別）。`Credentials` 由 `repository/users.py` 搬來，`users.py` 改從這裡 import。
  - 新增 `backend/app/modules/account/repository/account_lock.py`：`AccountRowLock` 有 `acquire`、`acquire_with_active_admins`，`SyncAccountRowLock` 有 `acquire`。以 `UPDATE users SET updated_at = updated_at WHERE id = :id` 鎖列，以 `populate_existing` 重讀，帳號不存在回 `None`。`repository/__init__.py` 不匯出這兩個類別。
  - `ensure_held` 以 `SessionTransaction` 的物件身分判斷，只用公開 API（B15）。先寫測試，在兩種資料庫各測 commit、rollback、巢狀 savepoint 之後的行為（sd §技術待決問題 第 2 題）。行不通時改用 session 的 `after_commit`／`after_rollback` 事件把憑據標成失效，並在 task 回報寫明採用哪一種。
  - 測試寫在 `backend/tests/integration/account/test_account_write_gate.py` 的鎖與生命週期部分：commit 或 rollback 之後再用丟 `StaleAccountLockError`；拿另一個 session 用也丟；`acquire_with_active_admins` 先鎖管理員集合再鎖目標（以 engine 的 `before_cursor_execute` 記錄語句順序）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_account_write_gate.py`。[@backend-developer]
- [ ] 1.2 入口（sd §入口的介面；D2；Q2、Q3、Q5）
  - 新增 `backend/app/modules/account/service/account_gate.py`，內含 `AccountRequirement`（frozen dataclass）、`GateFailure`、`AccountGateRefused`（不繼承 `AppError`）、`AccountWriteGate.enter(user_id, requirement, *, with_active_admins=False)`、`SyncAccountWriteGate.enter(user_id, requirement)`。
  - `may_sign_in` 由 `service/session.py` 搬來，`session.py`、`password_link.py` 等改從這裡 import。入口不 commit、不 rollback，不由 `service/__init__.py` 匯出。
  - 先在 `test_account_write_gate.py` 加測試，對應 spec `backend-code-boundaries` 的「入口重查到前提不成立時不寫入」「已刪除又憑證已變的帳號回報已刪除」，以及同步版的一半：
    - 五種 `failure` 各一。`credentials_changed` 分別改版本、密碼、Google 連結。
    - 比對順序固定。
    - 同步版對已匿名化的帳號照樣交回、對不存在的帳號回報 `missing`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_account_write_gate.py`。[@backend-developer]
- [ ] 1.3 本組收尾：跑共同約定的後端全套檢查七項。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。[@backend-developer]

## 2. 行為不變的路徑遷移，與改既有測試的暫停點

本組改 #1–#6、#8、#9、#13–#15、#17–#23 改走入口，刪掉只被這些路徑使用的舊鎖法；對使用者的回應全部不變。**本組不新增測試，也不改任何 `assert`**：2.7 只改既有測試的暫停點與跟著簽章變的呼叫，讓審查能逐檔確認斷言沒有放寬（Q「交給後續產出」tasks 第 1 點；D10）。#7、#10、#11、#12、#16 留到第 3 組。

- [ ] 2.1 帳號擁有資料的 repository 寫入方法改收 `LockedAccount`（sd §元件清單「帳號擁有資料的 repository 寫入方法」、`UserRepository`、`ManagedUserRepository`、`AvatarReclaimRepository`、`AvatarOrphanSweepRepository`、`AccountSessionRepository`／`RefreshTokenRepository`，以及 `PasswordTokenRepository` 等列）
  - 範圍是 `backend/app/modules/account/repository/` 底下各檔的寫入方法：第一個參數改成 `account: LockedAccount`，開頭呼叫 `ensure_held`。
  - `UserRepository` 新增 `set_profile`、`set_avatar`、`set_password`、`link_google`、`change_google`、`set_google_email`、`change_email`。
  - `AccountSessionRepository` 新增不經入口的 `log_out`、`end_without_logout`。
  - 第 3 組的路徑還在用的舊方法（`lock`、`change_email_if_unchanged` 等）先保留，讓本組能 build。
  - 驗證：`cd backend && uv run mypy --strict app`。[@backend-developer]
- [ ] 2.2 登入與登入狀態（#1–#5、#17；sd §25 條路徑的遷移 對應列）
  - `service/session.py`：刪除 `lock_for_sign_in`、`_lock_for_refresh`；`start`、`revoke_all`、`revoke_others`、`erase_source_info` 改收 `LockedAccount`；`refresh` 經入口；`logout` 改用 `log_out`，`end_on_this_device` 改用 `end_without_logout`。
  - `service/login.py`、`service/google.py` 的登入與自動連結，以及 `service/registration.py` 的完成註冊，改走入口，前提照 sd 表的前提欄。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "login or session or refresh or sign_in or registration" -m 'not redis'`。[@backend-developer]
- [ ] 2.3 個人資料、改密碼、送出新 Email（#6、#8、#9）
  - `service/profile.py`：刪除 `_locked_account`，上傳在交易外做完才 `enter`。
  - `service/password_change.py`：讀、驗、雜湊都在交易外，`set_password(account, …, bump=False)`；刪除 `set_password_if_unchanged`。
  - `service/email_change.py` 的送出：每一輪重新 `enter`；刪除 `lock_if_credentials_unchanged`。
  - 失敗時的錯誤照 sd 表「失敗時」欄。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "profile or password_change or email_change" -m 'not redis'`。[@backend-developer]
- [ ] 2.4 連結與更換 Google 帳號、申請重設密碼（#13、#14、#15）
  - `service/google_link.py`、`service/google_change.py`：Google 往返在交易外，`link_google`／`change_google` 改收 `account`；刪除 `link_google_if_unchanged`。
  - `service/password_reset.py`：刪除 `_locked`，每一輪 `enter(account_id, S, email=normalized)`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "google or password_reset" -m 'not redis'`。[@backend-developer]
- [ ] 2.5 使用者管理（#18–#22；sd §鎖的順序）
  - `service/user_admin.py`：刪除 `_lock_target`，`enter(user_id, N, with_active_admins=…)`。
  - `service/user_deletion.py`：刪除 `_lock_target`，`enter(user_id, E)`，已刪除時 rollback 並回成功（06-01 Q20）。
  - `service/user_invitation.py`：刪除 `_recheck` 的鎖；新增帳號 `flush` 後才 `enter(new.id, E)`。
  - `ManagedUserRepository.lock_active_admins` 刪除，改由 `AccountRowLock.acquire_with_active_admins` 取代。「至少留一位啟用中的系統管理員」仍由 `UserAdminService` 自己數。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "user_ or password_setup" -m 'not redis'`。[@backend-developer]
- [ ] 2.6 每日頭像回收與孤兒掃描（#23）
  - `service/avatar_reclaim.py`、`service/avatar_orphan_sweep.py` 改經 `SyncAccountWriteGate.enter(user_id, E)`。
  - 刪除 `AvatarReclaimRepository.lock_user_and_get_avatar` 與 `LockedAvatar`。
  - `AsyncAvatarReclaimRepository.upsert` 改收 `account`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k avatar -m 'not redis'`。[@backend-developer]
- [ ] 2.7 改既有測試的暫停點與簽章（只改暫停點，不改 `assert`；sd §並發測試 最後一段；sd §技術待決問題 第 3 題）
  - 以 `grep -rnE "lock_for_sign_in|_lock_for_refresh|lock_if_credentials_unchanged|set_password_if_unchanged|link_google_if_unchanged|_locked_account|_lock_target|lock_active_admins|lock_user_and_get_avatar|LockedAvatar|_recheck" backend/tests`，以及覆寫 2.1 改了簽章的方法的測試子類別，列出所有要改的檔案。
  - 已知至少有：
    - `backend/tests/integration/account/` 下：`test_profile_write_after_deletion.py`、`test_profile_avatar_transactions.py`、`test_self_service_after_deletion.py`、`test_google_change_concurrency.py`、`test_user_account_status_concurrency.py`、`test_user_delete_concurrency.py`、`test_user_delete_failures.py`、`test_avatar_orphan_sweep_concurrency.py`、`test_avatar_orphan_sweep_resume.py`、`test_password_change_atomicity.py`、`test_google_link_audit.py`、`test_google_link_failures.py`、`test_google_change_failures.py`、`test_email_change_credential_recheck.py`、`test_email_change_conflict.py`、`test_email_change_cancellation.py`。
    - `backend/tests/unit/account/` 下：`test_avatar_orphan_sweep_service.py`、`test_avatar_reclaim_service.py`、`test_password_reset_service.py`、`test_password_reset_router.py`。
  - 暫停點改成注入的 `AccountRowLock`（或 `SyncAccountRowLock`）子類別，在 `acquire` 之前暫停；覆寫寫入方法的子類別只跟著改簽章。
  - `git diff` 中這些檔案的 `assert` 行沒有變動；任何斷言非改不可時停下回報，不放寬。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ tests/unit/account/ -m 'not redis'`，結果與本組開工前的通過數相同。[@backend-developer]
- [ ] 2.8 本組收尾：跑共同約定的後端全套檢查七項。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。[@backend-developer]

## 3. 四個缺口、點換 Email 連結拿掉 409，與新增測試

本組是行為有變的路徑與新增的測試，每個 task 先寫失敗的測試。3.1 只改 #12、#16 相關既有測試的暫停點，與新增測試分開列；3.5 依 Q10 刪除一個既有測試，是唯一有意改斷言的地方。

- [ ] 3.1 #12、#16 相關既有測試的暫停點（只改暫停點，不改 `assert`）
  - `backend/tests/integration/account/test_email_change_lock_order.py` 的 `RecordingUsers`、`RecordingRequests`、`StartingRequests` 與覆寫的 `lock`，改成注入的 `AccountRowLock` 子類別與新的寫入方法簽章。
  - `backend/tests/integration/account/test_password_link_service.py`、`test_email_change_atomicity.py` 的 `FailingSessions`／`RevocationFails` 跟著 `revoke_all(account, …)` 改簽章。
  - 與 3.4、3.5 同一次提交。
  - 驗證：`git diff` 中這些檔案的 `assert` 行沒有變動（`test_email_change_atomicity.py` 由 3.5 刪掉的那個測試除外）。[@backend-developer]
- [ ] 3.2 #7 存通知設定（sd §四個缺口的修法 #7；spec `notification-preferences`「儲存通知偏好時帳號剛被停用或刪除就不寫入」；api-contract §updateNotificationPreferences）
  - 先寫 `backend/tests/integration/account/test_notification_preferences_after_deactivation.py`，涵蓋三個 Scenario：
    - 「停用與儲存通知設定同時發生時不寫入停用的帳號」：以注入的 `AccountRowLock` 子類別在鎖之前暫停，另一條連線停用並 commit。斷言回 `401`、`code` 為 `"AUTH_REQUIRED"`、`data` 為 `null`，`account_notification_preference` 的列數與內容不變。
    - 「刪除與儲存通知設定同時發生時不寫入」。
    - 「儲存通知設定時帳號仍可用就照常寫入」。
  - 再改 `backend/app/modules/account/service/notification_preferences.py`：每一輪先 `enter(user_id, S)` 再 `replace_for_user(account, rows)`，`AccountGateRefused` 轉成 `AuthenticationRequiredError`。主鍵衝突重做的那一輪重新 `enter`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k notification -m 'not redis'`。[@backend-developer]
- [ ] 3.3 #10 重新寄送與 #11 寄不出時的還原（sd §四個缺口的修法 #10、#11；spec `account-email-change`「重新寄送時帳號剛被停用或刪除就不寄」「寄不出驗證信時的還原不寫回已刪除的帳號」；api-contract §createEmailChangeResend）
  - 先寫測試：
    - `backend/tests/integration/account/test_email_change_resend_after_deactivation.py`：「重新寄送驗證信時帳號剛被停用」「重新寄送驗證信時帳號剛被刪除」。暫停點在讀過待驗證變更之後、鎖之前。斷言回 `401 AUTH_REQUIRED`、權杖雜湊未輪替、每小時次數未增加、寄送佇列是空的。
    - `backend/tests/integration/account/test_email_change_restore_gate.py`：「寄不出驗證信時的還原也先鎖住帳號」（寄信失敗與還原之間刪除帳號：回 `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE`，沒有待驗證的變更被寫回，沒有其他錯誤），以及「寄不出驗證信時帳號仍在就照常還原」。
  - 再改 `backend/app/modules/account/service/email_change.py` 的 `resend` 與還原：`enter(user_id, S)` 之後才 `rotate_if_cooled(account, …)`，還原的交易先 `enter(user_id, E)` 再 `restore(account, …)`。#10 在鎖內以 Redis 計次的既有順序不改（design Non-Goals）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k email_change -m 'not redis'`。[@backend-developer]
- [ ] 3.4 #16 用連結設定密碼（sd §四個缺口的修法 #16、§鎖的順序；D4；spec `password-reset`「用連結設定密碼與同一帳號的其他改動依先後生效」）
  - 先寫 `backend/tests/integration/account/test_password_link_lock_order.py`，涵蓋三個 Scenario：
    - 「用連結設定密碼時先鎖帳號再用掉連結」：語句順序 `users` 先於 `account_password_token`；讀連結與入口之間停用並 commit，回 `400`。
    - 「與連結 Google 帳號交錯時不覆蓋憑證版本」：讀連結與入口之間 commit 一次連結 Google 帳號。斷言 `credential_version` 是原值加二、Google 連結保留、兩者之前簽的 access token 都被拒。
    - 「停用帳號與用連結設定密碼同時進行時不會互相等待成死結」：`requires_postgres`、兩條連線。斷言停用 `200`、設定 `400 ACCOUNT_LINK_UNUSABLE`，沒有 `DeadlockDetectedError`，兩邊都在逾時內結束。
  - 再改 `backend/app/modules/account/service/password_link.py`：讀連結（不寫）→ `enter(link.user_id, S)` → `use_if_usable(account, link.id, now)` → `set_password(account, hash, bump=True)` → 作廢其餘連結、取消 Email 變更、`revoke_all(account)`。帳號不可登入時回 `LinkUnusableError`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k password_link -m 'not redis'`。[@backend-developer]
- [ ] 3.5 #12 點換 Email 連結與拿掉 `409`（sd §點換 Email 連結拿掉的 409；D9；Q10；spec `account-email-change`「落地頁檢查連結沒有回應時可以重試」的「驗證時帳號剛被改過」；api-contract §createEmailChangeVerification）
  - 先寫 `backend/tests/integration/account/test_email_change_verification_interleaving.py`：「驗證時帳號剛被改過」兩個情況，暫停點在讀連結之後、入口之前，另一條連線 commit。
    - 系統管理員改 Email：回 `400 ACCOUNT_LINK_UNUSABLE`，Email 是系統管理員改的值。
    - 本人只改姓名：回 `204`，Email 換成新的。
    - 兩種情況都不是 `409`。
  - 依 Q10 刪除 `backend/tests/integration/account/test_email_change_atomicity.py` 的 `test_an_account_changed_after_the_read_is_a_conflict_and_the_link_stays` 與 `ChangedAfterRead`，並把模組 docstring 講 `409` 的那一句改掉。這是本 change 唯一有意刪除的斷言。
  - 再改兩處：
    - `backend/app/modules/account/service/email_change_verification.py`：讀連結列（不寫）→ `enter(row.user_id, S)` → `take_if_usable(account, …)` → `change_email(account, new)`。刪除 `AccountUpdateConflictError` 分支與 docstring 的那一句。
    - `backend/app/modules/account/router/auth.py` 的 `create_email_change_verification`：`responses` 改成 `{400: _ERROR}`。
  - 刪除已無使用者的 `UserRepository.lock`、`change_email_if_unchanged`、`_lock_where` 與 `_may_sign_in()`（sd §元件清單 `UserRepository` 列）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "email_change or verification" -m 'not redis'`。[@backend-developer]
- [ ] 3.6 每條路徑先鎖帳號、重查失敗的錯誤對應（spec `backend-code-boundaries`「改帳號的寫入先鎖住帳號並在鎖內重查」「重查失敗時各路徑回原本的錯誤」「登入時帳號的憑證剛被改過」「降級與停用先鎖管理員集合再鎖目標」「每日頭像回收經同步入口鎖住帳號」「不經入口的寫入照常」；sd §並發測試 表第 2 列）
  - 新增 `backend/tests/integration/account/test_account_write_gate_order.py`：以 engine 的 `before_cursor_execute` 記錄語句，對 sd §25 條路徑的遷移 每條經入口的路徑斷言交易裡第一個寫到帳號資料表的語句是對目標帳號列的鎖定。#20 降級與 #21 前面多管理員集合；#15 前面允許重設申請紀錄；#5 登出與 #18 新增帳號照 Scenario「不經入口的寫入照常」。
  - 新增 `backend/tests/integration/account/test_account_write_gate_failures.py`：
    - 密碼登入：`401 ACCOUNT_INVALID_CREDENTIALS`，並涵蓋「登入時帳號的憑證剛被改過」：比對之後、入口之前另一條連線改密碼並 commit，沒有建立登入狀態、沒有 `Set-Cookie`。
    - 改密碼：`409 ACCOUNT_UPDATE_CONFLICT`。
    - 管理員編輯已刪除的帳號：`409 ACCOUNT_USER_DELETED`。
    - 管理員編輯不存在的帳號：`404 NOT_FOUND`。
    - 每個錯誤外層的 `data` 為 `null`，`message` 不含帳號識別碼與五種原因字樣。
    - 同步版對已匿名化的帳號照常回收。
  - 第 2 組的實作若讓這兩個測試紅燈，修實作，不改測試。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_account_write_gate_order.py tests/integration/account/test_account_write_gate_failures.py`。[@backend-developer]
- [ ] 3.7 本組收尾：重新產生 openapi.json 與前端型別，確認與 api-contract 一致（Q「交給後續產出」tasks 第 2 點）
  - 在 repo 根目錄執行 `pnpm api:sync`。`git diff -- backend/openapi.json docs/diagrams/architecture/api.openapi.json` 只能各有一處：`paths./api/v1/email-change-verifications.post.responses` 刪掉 `"409"`（`description: "Conflict"`）；出現其他差異就停下回報。
  - `frontend/src/api/generated/label-suite.ts` 預期不變；有變時以生成結果為準，在 PR 說明。
  - 核對 `updateNotificationPreferences`、`createEmailChangeResend` 仍宣告 `401`，三個 operationId 不變。
  - 跑共同約定的後端全套檢查七項（第 6、7 項在提交後再跑一次要沒有差異）。[@backend-developer]

## 4. 繞過入口的 CI 檢查

- [ ] 4.1 import 契約（sd §import 契約；D7；spec `backend-code-boundaries`「入口以外的程式匯入帳號列鎖時檢查失敗」與 MODIFIED 的兩條 Requirement）
  - `backend/pyproject.toml` 新增 forbidden 契約 `Only the account write gate locks account rows`：`source_modules` 是 account 的 `router`、`service`、`repository`、`tasks`，`forbidden_modules` 是 `repository.account_lock`。`ignore_imports` 寫成多行，放行 `app.modules.account.service.account_gate -> app.modules.account.repository.account_lock`，緊接其上的註解寫理由並含 `#1017`。
  - 先改測試：
    - `backend/tests/unit/test_layer_boundaries.py`：`EXPECTED_CONTRACTS` 加這一條（十四條），違規樣本加一列（account 的某個 service 匯入 `repository.account_lock` 時點名這條契約）。樣本樹沒有 account 模組時照既有 `build_tree` 的做法補最小的樣本檔。
    - `backend/tests/unit/test_contract_exemptions.py`：`test_real_configuration_has_only_the_operation_log_exemption_and_passes` 改成斷言恰為兩條契約各一條豁免（spec「既有設定只有一條豁免」「既有設定沒有任何豁免」）。
  - 驗證：`cd backend && uv run lint-imports && uv run pytest tests/unit/test_layer_boundaries.py tests/unit/test_contract_exemptions.py`。[@backend-developer]
- [ ] 4.2 以 `ast` 解析的架構測試 G1–G4 與四份反例（sd §架構測試的規則、§反例：修正前的程式；D6、D8；agent-rules R8；spec `backend-code-boundaries`「繞過帳號寫入入口時檢查失敗」的其餘 Scenario）
  - 新增 `backend/tests/support/account_write_gate_check.py`：
    - 提供 `check(paths) -> list[Violation]`，`Violation` 帶規則代號、檔案、行號與說明，訊息以 `enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)` 結尾。
    - 欄位名在執行時取自七張表的 metadata。
    - G1 的例外清單與理由照 design D6 的表。
    - 檔頭照 R8 列出放過的寫法。
  - 新增 `backend/tests/unit/fixtures/account_write_gate/` 的四份 `.py.txt`，取自 `1417ded8^`、`b1b5d066^`、`1826e0c2^`、`675e1673^` 的對應檔，以 `git show <commit>:<path>` 取得，檔頭註解寫來源 commit。
  - 先寫 `backend/tests/unit/test_account_write_gate.py`：
    - 四份反例各至少一筆違規，規則代號與行號照 sd 表，訊息含 `AccountWriteGate.enter`。
    - 五種繞過寫法樣本各至少一筆違規，規則各不相同。
    - 例外清單每項都有非空的理由。
    - 真實的 `backend/app/modules/account/` 零違規。
  - 確認 `.py.txt` 不被 pytest、ruff、mypy、Semgrep 收到：`cd backend && uv run ruff check . && uv run mypy --strict app` 沒有提到這四份。
  - 驗證：`cd backend && uv run pytest tests/unit/test_account_write_gate.py`。[@backend-developer]
- [ ] 4.3 本組收尾：跑共同約定的後端全套檢查七項。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。[@backend-developer]

## 5. 常駐文件校正與規則文件（可平行）

- [ ] 5.1 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動；D11）
  - §account 的「帳號寫入入口（規劃中）」小節：拿掉「規劃中」，前提與錯誤對照表、classDiagram、兩道 CI 檢查依實際程式校正。
  - §account 的分層表、classDiagram 與主要情境中仍提到舊鎖法（`lock_for_sign_in`、`lock_if_credentials_unchanged`、`lock_user_and_get_avatar`、`lock_active_admins` 等）的地方改成入口。
  - 1.1 採用的 `ensure_held` 判斷方式照實寫。
  - §決策紀錄 新增一列「已落地並依實作校正」。
  - 驗證：`grep -nE "lock_for_sign_in|_lock_for_refresh|lock_if_credentials_unchanged|lock_user_and_get_avatar|lock_active_admins|規劃中" docs/diagrams/architecture/backend-modules.mdx` 只剩決策紀錄的列；`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
- [ ] 5.2 依實作校正 `docs/diagrams/architecture/error-codes.mdx`（api-contract §常駐文件異動；D11）
  - §通用碼 `AUTH_REQUIRED` 的產生位置與端點欄照實際的 service 名稱校正。
  - §account `ACCOUNT_UPDATE_CONFLICT` 確認已無 `createEmailChangeVerification`。
  - 其餘 `account` 碼產生位置提到的舊鎖法改成入口。
  - §決策紀錄 新增一列「已落地並依實作校正」。
  - 驗證：`grep -nE "lock_for_sign_in|lock_if_credentials_unchanged|_lock_target" docs/diagrams/architecture/error-codes.mdx` 只剩決策紀錄的列；`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
- [ ] 5.3 `docs/development/rules/backend-agent-rules.mdx` 新增 B16「帳號寫入先經入口」（Q11；sd §常駐文件異動 最後一段）
  - 照該文件既有條文的形狀寫：適用路徑、禁止、正例、G1 例外清單的理由、檢查方式（import 契約 `Only the account write gate locks account rows` 與 `backend/tests/unit/test_account_write_gate.py`，標明已建、在 CI 的 `backend-sqlite`／`backend-postgres` job 執行）。
  - 不放進 B12 的單一入口清單；附錄來源對照與決策紀錄照該文件慣例補一列。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過，B16 的錨點可由本 change 的 spec 與程式註解連到。[@technical-writer]
- [ ] 5.4 `docs/development/rules/security-agent-rules.mdx` §OWASP 對照 的 A07 列改正（Q8）
  - 停用、管理員改 Email、刪除已實作憑證版本加一與撤銷，改寫成現況並附程式路徑（`service/user_admin.py`、`service/user_deletion.py`）。
  - 登入失敗鎖定與速率限制那一句依現況核對，不在本 change 擴寫。
  - 文件有決策紀錄時補一列。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@technical-writer]

## Workflow follow-up

- 全部 task 完成且工作區乾淨後，交由 code-reviewer 審查（Codex，`codex exec`）；修正由實作角色另開 commit。
- acceptance-verifier 對照四份 spec delta 的每個 Scenario 驗收，寫 `acceptance.md`。本 change 不涵蓋 `docs/specs/` 驗收列，「規格頁驗收標準覆蓋」表寫不適用並附原因。
- ops 歸檔（合併之前，與程式同一張 PR）。模組索引沒有已知異動。
