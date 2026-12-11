# Tasks

本 change 是技術收斂（issue #1017），沒有 `docs/specs/` 驗收列要交付。行為以本 change 的四份 spec delta 為準：`backend-code-boundaries`、`notification-preferences`、`account-email-change`、`password-reset`。端點與錯誤碼以 [api-contract.md](./api-contract.md) 為準，做法以 [design.md](./design.md) 與 [system-design.md](./system-design.md) 為準，裁定以 [clarification.md](./clarification.md) 為準。下文的 Q 指 clarification，D 指 design.md 的決策，「#N」是 system-analysis §寫入路徑盤點 的路徑編號，「sd §…」是 system-design 的段落。

## 共同約定

- **開工前**：在此 worktree 執行一次 `pnpm install`。Python 用 `uv`，JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。
- **範圍**：
  - 只改 `backend/app/modules/account/`、`backend/pyproject.toml`、`backend/tests/`、`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/error-codes.mdx`，以及兩份規則文件 `docs/development/rules/backend-agent-rules.mdx`、`docs/development/rules/security-agent-rules.mdx`。
  - 不改 `backend/app/core/`、`docs/specs/`、`docs/specs/00-prd.mdx`、`design/`，沒有 migration。**唯一例外**：7.3 改 `backend/app/core/worker_db.py`（sd §worker 的 session 與其餘測試的搬遷 第 1 點）。這是共用層的改動，依 AGENTS.md Dispatch，本單在 7.3 落地前後都不和其他會動共用層的產品單並行。
  - **前端不改**（D9）：`frontend/src/features/auth/email-verification/use-verify-email-change-controller.ts` 沒有針對 `409` 的分支，`verify-email-change-view.test.tsx` 的 `409` 案例保留，當作預設分支的回歸測試。所以本 change 沒有 `[@frontend-developer]` 的 task。
- **TDD**：每個實作 task 先寫失敗的測試，確認紅燈原因是預期的缺口，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄，後端指令在 `backend/` 執行。測試層依 testing-agent-rules T1：要資料庫的放 `backend/tests/integration/account/`，不需要資料庫的放 `backend/tests/unit/`。
  - **例外**：第 2 組 2.2–2.7 是行為不變的重構，既有測試本來就綠，改的是暫停點與簽章，不先寫紅燈測試。第 2 組的紅燈由組首的 2.1 承擔。
- **既有測試的機械改動**（design D10）：寫入方法改簽章或舊鎖法刪除後，既有測試只准做兩種改動：
  - 引數裡的帳號識別碼換成 `LockedAccount`。記錄下來的期望引數二擇一：換成 `.id` 等於原識別碼的那個 `LockedAccount`，或斷言改成比較記錄到的引數的 `.id` 與原識別碼。一律不得改用 `ANY` 或其他放寬比對的寫法。
  - 接收者換掉，例如 repository 子類別的暫停點改成注入的 `AccountRowLock`／`SyncAccountRowLock` 子類別、在 `acquire` 之前暫停，或過渡期的 `_by_user_id` 方法名。
  - 期望值與比較運算子一律不變，不刪 `assert`。非改不可時停下回報。
  - 找呼叫點用 `grep -rnE "\.(start|revoke_all|revoke_others|erase_source_info|add|touch|revoke|revoke_all_for_user|clear_source_info_for_user|revoke_all_except|consume_if_unused|reissue_if_below|invalidate_open_for_user|use_if_usable|take_if_usable|replace|rotate_if_cooled|restore|replace_for_user|clear_personal_data_of|upsert|delete|insert_candidate_if_absent|set_name|set_role|deactivate_if_active|activate_if_inactive|anonymize_if_deactivated|lock|lock_for_sign_in|lock_if_credentials_unchanged|set_password_if_unchanged|link_google_if_unchanged|change_email_if_unchanged|lock_active_admins|lock_user_and_get_avatar|delete_for_user)\(" backend/tests`，以接收者的型別篩出帳號模組的方法。
  - 另以 `grep -rnE "def (start|revoke_all|revoke_others|erase_source_info|add|touch|revoke|revoke_all_for_user|clear_source_info_for_user|revoke_all_except|consume_if_unused|reissue_if_below|invalidate_open_for_user|delete_for_user|clear_personal_data_of|upsert|delete|insert_candidate_if_absent|set_name|set_role|deactivate_if_active|activate_if_inactive|anonymize_if_deactivated)\(" backend/tests` 找出覆寫這些方法的測試子類別（替身）。
  - tasks 列到的行號以開工時的 `main` 為準，其他呼叫點歸到改那個方法的 task。
- **過渡期的測試替身**：覆寫被改名方法的測試子類別，過渡期間**兩個名字都要覆寫**：原名（新簽章，給已遷移的第 2 組路徑）與 `_by_user_id`（舊簽章，給還沒遷移的路徑），兩者的行為相同（同樣丟錯、同樣暫停或記錄）。只覆寫一個名字的話，注入失敗的測試會轉紅，只負責暫停的替身則會悄悄失去交錯，等於把測試放寬。舊名字的覆寫在刪除那個舊方法的 task 一併刪掉。已知的替身與分工：

  | 行                                                         | 覆寫的方法                     | 加上雙名覆寫 | 刪掉 `_by_user_id` 覆寫  |
  | :--------------------------------------------------------- | :----------------------------- | :----------- | :----------------------- |
  | `integration/account/test_email_change_cancellation.py:74` | `SessionService.revoke_all`    | 2.2          | 3.5                      |
  | `integration/account/test_email_change_cancellation.py:78` | `SessionService.revoke_others` | 2.2          | 2.4（#8 是最後的呼叫者） |
  | `integration/account/test_password_link_service.py:55`     | `SessionService.revoke_all`    | 2.2          | 3.5                      |
  | `integration/account/test_email_change_atomicity.py:50`    | `SessionService.revoke_all`    | 2.2          | 3.5                      |
  | `integration/account/test_google_change_failures.py:390`   | `SessionService.revoke_all`    | 2.2          | 3.5                      |
  | `unit/account/test_password_link_service.py:95`            | `invalidate_open_for_user`     | 2.2          | 3.5                      |
  | `unit/account/test_password_link_service.py:99`            | `delete_for_user`              | 2.2          | 3.4                      |
  | `unit/account/test_password_link_service.py:103`           | `SessionService.revoke_all`    | 2.2          | 3.5                      |
  | `unit/account/test_password_reset_service.py:141`          | `invalidate_open_for_user`     | 2.2          | 3.5                      |
  | `unit/account/test_password_reset_router.py:69`            | `invalidate_open_for_user`     | 2.2          | 3.5                      |

  「刪掉」欄是預期最後一個呼叫者遷移的 task（`revoke_all`、`invalidate_open_for_user` 的最後呼叫者是 #12，`delete_for_user` 的是 #16）；實際以刪除舊方法的那個 task 為準。路徑都相對於 `backend/tests/`。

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
- **檔案大小**：後端檔案（含測試）守 B11（`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`；測試檔接近上限時依主題拆檔。**每個 task 的驗證都要加跑 `cd backend && uv run pytest tests/unit/test_size_limits.py`**，不留到群組收尾（第 2 組在 2.2 就超過上限，到 2.8 才發現）。
- **常駐文件**：
  - `backend-modules.mdx`、`error-codes.mdx` 已在規劃階段寫進規劃中的部分。第 5 組的「依實作校正」是把與實際程式不符的地方改成實際，並把「規劃中」改成現況。
  - 照 `openspec/config.yaml` context 的四條寫法約束。校正在 §決策紀錄 **新增一列**（日期為實作當天，寫「已落地並依實作校正」與改了哪幾節），不改 2026-12-11 的規劃列。
  - 動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`。**不在 worktree 跑 `pnpm exec notecraftapp build`**，文件站建置以 CI 的 `docs-site` job 為準。
- **提交**：
  - 每組完成並通過該組動到的檢查後提交一次，以 `git commit -o <該組的路徑>` 指定檔案。該組要能單獨 build、測試全綠，組內每個 task 結束時 `mypy --strict app` 也要是綠的。
  - 第 3 組是例外：3.1 單獨先提交一次，其餘再一起提交。
  - 不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **規格實作進度**：本 change 不改任何 `docs/specs/` 規格頁的驗收標準，沒有已知的模組索引（`docs/specs/NN-<module>/index.mdx`）異動。

## 1. 入口本體

- [x] 1.1 已鎖帳號與帳號列鎖（sd §元件清單 `LockedAccount`、`AccountRowLock` 列、§入口的介面「`LockedAccount` 的生命週期」；D3）
  - **決議 12 更正**（不改本 task 的勾選）：下面「`acquire` 回已鎖帳號」與「`LockedAccount` 由列鎖建構」已被取代。列鎖改回傳一般 `User`，`LockedAccount` 改由入口以 seal 簽發，由 6.2、6.3 實作。
  - 新增 `backend/app/modules/account/repository/locked_account.py`：`LockedAccount`、`ensure_held`、`StaleAccountLockError`（`RuntimeError` 子類別）。`Credentials` 由 `repository/users.py` 搬來，`users.py` 改從這裡 import。
  - 新增 `backend/app/modules/account/repository/account_lock.py`：`AccountRowLock` 有 `acquire`、`acquire_with_active_admins`，`SyncAccountRowLock` 有 `acquire`。以 `UPDATE users SET updated_at = updated_at WHERE id = :id` 鎖列，以 `populate_existing` 重讀，帳號不存在回 `None`。`repository/__init__.py` 不匯出這兩個類別。
  - `ensure_held` 以 `SessionTransaction` 的物件身分判斷，只用公開 API（B15）。先寫測試，在兩種資料庫各測 commit、rollback、巢狀 savepoint 之後的行為（sd §技術待決問題 第 2 題）。行不通時改用 session 的 `after_commit`／`after_rollback` 事件把憑據標成失效，並在 task 回報寫明採用哪一種。
  - 測試寫在 `backend/tests/integration/account/test_account_write_gate.py` 的鎖與生命週期部分：commit 或 rollback 之後再用丟 `StaleAccountLockError`；拿另一個 session 用也丟；`acquire_with_active_admins` 先鎖管理員集合再鎖目標（以 engine 的 `before_cursor_execute` 記錄語句順序）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_account_write_gate.py`。[@backend-developer]
- [x] 1.2 入口（sd §入口的介面；D2；Q2、Q3、Q5）
  - 新增 `backend/app/modules/account/service/account_gate.py`，內含 `AccountRequirement`（frozen dataclass）、`GateFailure`、`AccountGateRefused`（不繼承 `AppError`）、`AccountWriteGate.enter(user_id, requirement, *, with_active_admins=False)`、`SyncAccountWriteGate.enter(user_id, requirement)`。
  - `may_sign_in` 由 `service/session.py` 搬來，`session.py`、`password_link.py` 等改從這裡 import。入口不 commit、不 rollback，不由 `service/__init__.py` 匯出。
  - 先在 `test_account_write_gate.py` 加測試，對應 spec `backend-code-boundaries` 的「入口重查到前提不成立時不寫入」「已刪除又憑證已變的帳號回報已刪除」，以及同步版的一半：
    - 五種 `failure` 各一。`credentials_changed` 分別改版本、密碼、Google 連結。
    - 比對順序固定。
    - 同步版對已匿名化的帳號照樣交回、對不存在的帳號回報 `missing`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_account_write_gate.py`。[@backend-developer]
- [x] 1.3 本組收尾：跑共同約定的後端全套檢查七項。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。[@backend-developer]

## 2. 行為不變的路徑遷移

本組把 #1–#6、#8、#9、#13–#15、#17–#23 改走入口，刪除只被這些路徑使用的舊鎖法；使用者看到的回應全部不變。#7、#10、#11、#12、#16 留到第 3 組。

- 本組唯一新增測試的 task 是 2.1，放在組首，當紅燈。
- 2.2–2.7 是遷移，各自把自己的既有測試照共同約定「既有測試的機械改動」改完，每個 task 結束時 mypy 與測試都是綠的。
- 過渡做法照 design D10：舊方法先改名 `_by_user_id`，每個 task 把自己的呼叫者換到新版本。

- [x] 2.1 每條路徑先鎖帳號、重查失敗的錯誤對應（新增測試，紅燈；spec `backend-code-boundaries`「改帳號的寫入先鎖住帳號並在鎖內重查」「重查失敗時各路徑回原本的錯誤」「登入時帳號的憑證剛被改過」「降級與停用先鎖管理員集合再鎖目標」「每日頭像回收經同步入口鎖住帳號」「不經入口的寫入照常」；sd §並發測試 表第 2 列）
  - 新增 `backend/tests/integration/account/test_account_write_gate_order.py`：
    - 以 engine 的 `before_cursor_execute` 記錄語句。對本組的經入口路徑（#1–#4、#6、#8、#9、#13–#15、#19–#23）斷言：交易裡第一個寫到帳號資料表的語句，是對目標帳號列的鎖定。
    - #20 降級與 #21 前面多管理員集合。#15 前面允許重設申請紀錄。
    - #17 完成註冊與 #18 新增帳號的第一個寫入是插入新帳號，不套這條斷言；改斷言插入之後、寫登入狀態或設定密碼連結之前，有對新帳號列的鎖定。
    - #5 登出照 Scenario「不經入口的寫入照常」，斷言它不鎖帳號列。
    - 第 3 組的路徑由 3.2–3.5 各自加進這個檔。
  - 新增 `backend/tests/integration/account/test_account_write_gate_failures.py`：
    - 密碼登入回 `401 ACCOUNT_INVALID_CREDENTIALS`，並涵蓋「登入時帳號的憑證剛被改過」：比對之後、入口之前，另一條連線改密碼並 commit；斷言沒有建立登入狀態、沒有 `Set-Cookie`。
    - 改密碼回 `409 ACCOUNT_UPDATE_CONFLICT`。
    - 管理員編輯已刪除的帳號回 `409 ACCOUNT_USER_DELETED`，編輯不存在的帳號回 `404 NOT_FOUND`。
    - 每個錯誤外層的 `data` 為 `null`，`message` 不含帳號識別碼，也不含五種原因字樣。
    - 同步版對已匿名化的帳號照常回收。
    - 這些行為現在已成立，所以這個檔是回歸防護，開工時不必是紅燈。
  - 驗證：兩種資料庫各跑這兩個檔。順序測試在遷移前因為第一個寫入不是鎖定而紅燈；2.7 結束時兩個檔都要全綠。[@backend-developer]
- [x] 2.2 寫入方法的新簽章與過渡版本（sd §元件清單「帳號擁有資料的 repository 寫入方法」與 `UserRepository`、`ManagedUserRepository`、`AvatarReclaimRepository`、`AvatarOrphanSweepRepository`、`AccountSessionRepository`／`RefreshTokenRepository`、`PasswordTokenRepository`、`SessionService` 列；design D10）
  - 適用範圍：sd 表列的寫入方法中，第一個參數要改成 `account: LockedAccount`、而且第 2 組有呼叫者的方法。
  - 把這些方法的舊版改名成 `<name>_by_user_id`，`backend/app/` 與 `backend/tests/` 的所有呼叫點跟著改名（純改名）。再以原名加上新版本：第一個參數是 `account: LockedAccount`，開頭呼叫 `ensure_held(account, self._session)`。
  - 新增 `UserRepository` 的 `set_profile`、`set_avatar`、`set_password`、`link_google`、`change_google`、`set_google_email`、`change_email`，以及 `AccountSessionRepository` 的 `log_out`、`end_without_logout`。
  - 只有第 3 組路徑在用的 `replace_for_user`、`rotate_if_cooled`、`restore`、`take_if_usable`、`PasswordTokenRepository.use_if_usable`，本 task 不動。
  - 驗證：`cd backend && uv run mypy --strict app`；兩種資料庫各跑 `uv run pytest tests/integration/account/ tests/unit/account/ -m 'not redis'`，2.1 以外的通過數與開工前相同；上表每個替身都已覆寫兩個名字。[@backend-developer]
- [x] 2.3 登入與登入狀態（#1–#5、#17；sd §25 條路徑的遷移 對應列）
  - 改 `service/session.py`：
    - 刪除 `lock_for_sign_in`、`_lock_for_refresh`。
    - `start`、`revoke_all`、`revoke_others`、`erase_source_info` 改成收 `LockedAccount` 的新版本；這四個方法照 2.2 的做法保留過渡版本。
    - `refresh` 經入口。
    - `logout` 改用 `log_out`，`end_on_this_device` 改用 `end_without_logout`。
  - `service/login.py`、`service/google.py` 的登入與自動連結，以及 `service/registration.py` 的完成註冊，改走入口，前提照 sd 表。
  - 既有測試的機械改動：
    - `backend/tests/unit/account/test_session_service.py:279`、`:349`（`revoke_all(user.id, …)`）
    - `backend/tests/integration/account/test_session_revoke_others.py:67`（`assert await service.revoke_others(user.id, …) == 0`）
    - `test_self_service_after_deletion.py` 延續登入狀態那一段的 `PausingSessions`
    - 以共同約定的 grep 找到、呼叫本 task 方法的其他行
  - 驗證：`cd backend && uv run mypy --strict app`；兩種資料庫各跑 `uv run pytest tests/integration/account/ tests/unit/account/ -m 'not redis' --ignore=tests/integration/account/test_account_write_gate_order.py --ignore=tests/integration/account/test_account_write_gate_failures.py`。2.1 的兩個檔要等 2.7 才全綠，2.3–2.6 不跑它們。[@backend-developer]
- [x] 2.4 個人資料、改密碼、送出新 Email（#6、#8、#9）
  - `service/profile.py`：刪除 `_locked_account`，上傳在交易外做完才 `enter`。
  - `service/password_change.py`：讀、驗、雜湊都在交易外，之後 `set_password(account, …, bump=False)`；刪除 `set_password_if_unchanged`。
  - `service/email_change.py` 的送出：每一輪 `enter`；刪除 `lock_if_credentials_unchanged`。
  - 既有測試的機械改動：
    - `test_profile_avatar_transactions.py:223`（`assert await UserRepository(locker).lock(owner)` 換成 `AccountRowLock` 的 `acquire`，斷言仍是真值）、`:242-243`
    - `test_profile_write_after_deletion.py`
    - `backend/tests/unit/account/test_profile_avatar.py`
    - `test_password_change_atomicity.py`
    - `test_self_service_after_deletion.py` 改密碼與送出新 Email 那兩段
    - `test_email_change_credential_recheck.py`
    - `test_email_change_lock_order.py:107` 的 `StartingRequests.replace`（#9 送出新 Email）
    - `test_email_change_conflict.py`
    - `test_email_change_cancellation.py`
  - 驗證：同 2.3。[@backend-developer]
- [x] 2.5 連結與更換 Google 帳號、申請重設密碼（#13、#14、#15）
  - `service/google_link.py`、`service/google_change.py`：Google 往返在交易外；刪除 `link_google_if_unchanged`。
  - `service/password_reset.py`：刪除 `_locked`，每一輪 `enter(account_id, S, email=normalized)`。
  - 既有測試的機械改動：
    - `test_google_change_concurrency.py`
    - `test_google_link_audit.py`
    - `test_google_link_failures.py`
    - `test_google_change_failures.py`
    - `test_self_service_after_deletion.py` 連結 Google 那一段
    - `test_password_repository.py`
    - `backend/tests/unit/account/test_password_reset_service.py:207`（記錄的引數 `(account.id, NOW)` 兩邊都換成已鎖帳號）
    - `backend/tests/unit/account/test_password_reset_router.py`
  - 驗證：同 2.3。[@backend-developer]
- [x] 2.6 使用者管理（#18–#22；sd §鎖的順序）
  - `service/user_admin.py`：刪除 `_lock_target`，改成 `enter(user_id, N, with_active_admins=…)`。
  - `service/user_deletion.py`：刪除 `_lock_target`，改成 `enter(user_id, E)`；帳號已刪除時 rollback 並回成功（06-01 Q20）。
  - `service/user_invitation.py`：刪除 `_recheck` 的鎖；新增帳號 `flush` 之後才 `enter(new.id, E)`。
  - 刪除 `ManagedUserRepository.lock_active_admins`，由 `AccountRowLock.acquire_with_active_admins` 取代。
  - 既有測試的機械改動：
    - `test_user_account_status_concurrency.py`（`HoldingAdmins`）
    - `test_user_delete_concurrency.py`（`HoldingTarget`）
    - `test_user_delete_failures.py`（`_Managed`）
    - `test_deletion_repositories.py:181`（`clear_source_info_for_user(b.id)`）、`:247`（`clear_personal_data_of(b.id)`）
  - 驗證：同 2.3。[@backend-developer]
- [x] 2.7 每日頭像回收與孤兒掃描（#23）
  - `service/avatar_reclaim.py`、`service/avatar_orphan_sweep.py` 改經 `SyncAccountWriteGate.enter(user_id, E)`。
  - 刪除 `AvatarReclaimRepository.lock_user_and_get_avatar` 與 `LockedAvatar`。
  - 既有測試的機械改動：
    - `test_avatar_orphan_sweep_resume.py:335`（`lock_user_and_get_avatar(second.id)` 換成 `SyncAccountRowLock(other).acquire(second.id)`，斷言仍是真值）
    - `test_avatar_orphan_sweep_concurrency.py`
    - `test_avatar_orphan_sweep_repository.py`
    - `backend/tests/support/avatar_sweeps.py`
    - `backend/tests/unit/account/test_avatar_orphan_sweep_service.py`
    - `backend/tests/unit/account/test_avatar_reclaim_service.py`
  - 驗證：`cd backend && uv run mypy --strict app`；兩種資料庫各跑 `uv run pytest tests/integration/account/ tests/unit/account/ -m 'not redis'`（不排除任何檔），2.1 的兩個檔全綠。[@backend-developer]
- [x] 2.8 本組收尾
  - `grep -rn "_by_user_id" backend/app/modules/account` 的呼叫者只剩 `service/password_link.py`（`invalidate_open_for_user_by_user_id`、`delete_for_user_by_user_id`、`revoke_all_by_user_id`）、`service/email_change_verification.py`（`invalidate_open_for_user_by_user_id`、`revoke_all_by_user_id`），以及 `service/session.py` 的過渡版本 `revoke_all_by_user_id` 本身（它呼叫 `AccountSessionRepository.revoke_all_for_user_by_user_id`）。`replace_for_user`、`rotate_if_cooled`、`restore` 在第 2 組從未改名，不在清單裡。
  - 另有兩個沒有 app 呼叫者、只剩測試在用的過渡版本：`ManagedUserRepository.anonymize_if_deactivated_by_user_id`、`UserDeletionRequestRepository.add_by_user_id`，由 3.6 處理。
  - （本段於規劃更正時改寫；原文誤把 `notification_preferences.py`、`email_change.py` 列為過渡版本的呼叫者。）
  - 跑共同約定的後端全套檢查七項。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。[@backend-developer]

## 3. 四個缺口、點換 Email 連結拿掉 409

每個 task 先寫失敗的新測試，再實作；同一個 task 裡「既有測試的機械改動」與「新增測試」分開列。3.1 依 Q10 刪除一個既有測試，是唯一有意刪除斷言的地方，**單獨一次提交**，排在本組其他改動之前（也早於同一個檔的機械改動）；本組其餘 task 一起再提交一次。

- [x] 3.1 依 Q10 刪除點換 Email 連結的 `409` 測試（單獨提交）
  - 刪除 `backend/tests/integration/account/test_email_change_atomicity.py` 的 `test_an_account_changed_after_the_read_is_a_conflict_and_the_link_stays` 與 `ChangedAfterRead`。
  - 模組 docstring 講 `409` 的那一句一併刪掉；同一個檔的其他內容不動。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_email_change_atomicity.py`；`git diff` 只有這個測試、這個類別與那一句 docstring；`uv run pytest tests/unit/test_size_limits.py` 通過。以 `git commit -o backend/tests/integration/account/test_email_change_atomicity.py` 單獨提交。[@backend-developer]
- [x] 3.2 #7 存通知設定（sd §四個缺口的修法 #7；spec `notification-preferences`「儲存通知偏好時帳號剛被停用或刪除就不寫入」；api-contract §updateNotificationPreferences）
  - 新增測試 `backend/tests/integration/account/test_notification_preferences_after_deactivation.py`，涵蓋三個 Scenario：
    - 「停用與儲存通知設定同時發生時不寫入停用的帳號」：以注入的 `AccountRowLock` 子類別在鎖之前暫停，另一條連線停用並 commit。斷言回 `401`、`code` 為 `"AUTH_REQUIRED"`、`data` 為 `null`，`account_notification_preference` 的列數與內容都不變。
    - 「刪除與儲存通知設定同時發生時不寫入」
    - 「儲存通知設定時帳號仍可用就照常寫入」
  - 把 #7 加進 `test_account_write_gate_order.py`（本人的路徑）或 `test_account_write_gate_order_admin.py`（管理員的路徑），依檔案的主題放。
  - 實作：`backend/app/modules/account/service/notification_preferences.py` 每一輪先 `enter(user_id, S)`，再 `replace_for_user(account, rows)`。`replace_for_user` 在 `repository/notification_preferences.py` 改簽章並呼叫 `ensure_held`。`AccountGateRefused` 轉成 `AuthenticationRequiredError`。主鍵衝突重做的那一輪要重新 `enter`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "notification or write_gate" -m 'not redis'`；`uv run mypy --strict app && uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 3.3 #10 重新寄送與 #11 寄不出時的還原（sd §四個缺口的修法 #10、#11；spec `account-email-change`「重新寄送時帳號剛被停用或刪除就不寄」「寄不出驗證信時的還原不寫回已刪除的帳號」；api-contract §createEmailChangeResend）
  - 新增測試 `backend/tests/integration/account/test_email_change_resend_after_deactivation.py`：
    - 涵蓋「重新寄送驗證信時帳號剛被停用」「重新寄送驗證信時帳號剛被刪除」。
    - 暫停點在讀過待驗證變更之後、鎖之前。
    - 斷言回 `401 AUTH_REQUIRED`、權杖雜湊沒有輪替、每小時次數沒有增加、寄送佇列是空的。
  - 新增測試 `backend/tests/integration/account/test_email_change_restore_gate.py`：
    - 涵蓋「寄不出驗證信時的還原也先鎖住帳號」：寄信失敗與還原之間刪除帳號（匿名化，帳號列仍在，待驗證變更被取消）。斷言回 `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE`、帳號仍是匿名化後的樣子、沒有任何待驗證的變更、沒有其他錯誤。
    - 以 `before_cursor_execute` 記錄還原那筆交易的語句，斷言對 `users` 的鎖定排在任何寫到 `account_email_change_request` 的語句之前。這一條在修正前是紅燈。
    - 涵蓋「寄不出驗證信時帳號仍在就照常還原」。
  - 把 #10、#11 加進 `test_account_write_gate_order.py`（本人的路徑）或 `test_account_write_gate_order_admin.py`（管理員的路徑），依檔案的主題放。
  - 實作：
    - `backend/app/modules/account/service/email_change.py` 的 `resend` 先 `enter(user_id, S)`，再 `rotate_if_cooled(account, …)`。
    - 還原的交易先 `enter(user_id, E)`，再 `restore(account, …)`。
    - `repository/email_changes.py` 的這兩個方法改簽章。
    - 這兩條路徑改用新版本之後，刪除只剩它們在用的 `_by_user_id` 過渡版本。
    - #10 在鎖內以 Redis 計次的既有順序不改（design Non-Goals）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "email_change or write_gate" -m 'not redis'`；`uv run mypy --strict app && uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 3.4 #16 用連結設定密碼（sd §四個缺口的修法 #16、§鎖的順序；D4；spec `password-reset`「用連結設定密碼與同一帳號的其他改動依先後生效」）
  - 既有測試的機械改動：`backend/tests/integration/account/test_password_link_service.py` 的 `FailingSessions`，跟著 `revoke_all(account, …)` 改簽章。
  - 新增測試 `backend/tests/integration/account/test_password_link_lock_order.py`：
    - 「用連結設定密碼時先鎖帳號再用掉連結」：語句順序是 `users` 先於 `account_password_token`；讀連結與入口之間停用並 commit，回 `400`。
    - 「與連結 Google 帳號交錯時不覆蓋憑證版本」：讀連結與入口之間 commit 一次連結 Google 帳號。斷言 `credential_version` 是原值加二、Google 連結保留、兩者之前簽的 access token 都被拒。
    - 「停用帳號與用連結設定密碼同時進行時不會互相等待成死結」：標 `requires_postgres`，用兩條連線。斷言停用回 `200`、設定回 `400 ACCOUNT_LINK_UNUSABLE`，沒有 `DeadlockDetectedError`，兩邊都在逾時內結束。
  - 把 #16 加進 `test_account_write_gate_order.py`（本人的路徑）或 `test_account_write_gate_order_admin.py`（管理員的路徑），依檔案的主題放。
  - 實作：
    - `backend/app/modules/account/service/password_link.py` 的順序是：讀連結（不寫）→ `enter(link.user_id, S)` → `use_if_usable(account, link.id, now)` → `set_password(account, hash, bump=True)` → 作廢其餘連結、取消 Email 變更、`revoke_all(account)`。
    - 帳號不可登入時回 `LinkUnusableError`。
    - `PasswordTokenRepository.use_if_usable` 改簽章。
    - `service/password_link.py` 的三個呼叫改用新版本：`invalidate_open_for_user(account, now)`、`delete_for_user(account)`、`revoke_all(account, now)`。
    - 刪除只剩這條路徑在用的 `EmailChangeRequestRepository.delete_for_user_by_user_id`，以及共同約定替身表中它的舊名覆寫。`invalidate_open_for_user_by_user_id` 與 `revoke_all_by_user_id` 還有 #12 在用，留到 3.5。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ tests/unit/account/ -k "password_link or write_gate" -m 'not redis'`；`uv run mypy --strict app && uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 3.5 #12 點換 Email 連結與拿掉 `409`（sd §點換 Email 連結拿掉的 409；D9；Q10；spec `account-email-change`「點換 Email 連結時同一帳號的其他改動先完成就依結果判斷」，以及「落地頁檢查連結沒有回應時可以重試」改寫後的「驗證時帳號剛被改過」；api-contract §createEmailChangeVerification）
  - 既有測試的機械改動：
    - `test_email_change_lock_order.py` 的 `RecordingUsers`、`RecordingRequests` 與覆寫的 `lock`，改成注入的 `AccountRowLock` 子類別與新簽章（`StartingRequests` 屬 #9，已在 2.4 改）。
    - `test_email_change_verification.py`
    - `test_email_change_atomicity.py` 的 `RevocationFails`（跟著 `revoke_all(account, …)` 改簽章）
  - 新增測試 `backend/tests/integration/account/test_email_change_verification_interleaving.py`：
    - 涵蓋「驗證時同一帳號的另一筆改動先完成」的兩個情況。暫停點在讀連結之後、入口之前，另一條連線 commit。
    - 系統管理員改了 Email：回 `400 ACCOUNT_LINK_UNUSABLE`，帳號的 Email 是系統管理員改的值。
    - 本人只改了姓名：回 `204`，Email 換成新的。
    - 兩種情況都不是 `409`。
    - 落地頁那條 Scenario「驗證時帳號剛被改過」，由這兩個 API 結果加上前端既有的 `400`→失效面板、`204`→前往登入頁兩個測試共同涵蓋，不另寫前端測試。
  - 把 #12 加進 `test_account_write_gate_order.py`（本人的路徑）或 `test_account_write_gate_order_admin.py`（管理員的路徑），依檔案的主題放。
  - 實作：
    - `backend/app/modules/account/service/email_change_verification.py` 的順序是：讀連結列（不寫）→ `enter(row.user_id, S)` → `take_if_usable(account, …)` → `change_email(account, new)`。刪除 `AccountUpdateConflictError` 分支與 docstring 裡講它的那一句。
    - `backend/app/modules/account/router/auth.py` 的 `create_email_change_verification`：`responses` 改成 `{400: _ERROR}`。
    - 刪除已經沒有使用者的 `UserRepository.lock`、`change_email_if_unchanged`、`_lock_where`、`_may_sign_in()`（sd §元件清單 `UserRepository` 列）。
    - `service/email_change_verification.py` 的兩個呼叫改用 `invalidate_open_for_user(account, now)`、`revoke_all(account, now)`；之後刪除 `PasswordTokenRepository.invalidate_open_for_user_by_user_id`、`SessionService.revoke_all_by_user_id`、`AccountSessionRepository.revoke_all_for_user_by_user_id`，以及替身表中它們的舊名覆寫。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "email_change or verification or write_gate" -m 'not redis'`；`uv run mypy --strict app && uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 3.6 本組收尾：重新產生 openapi.json 與前端型別，確認與 api-contract 一致（Q「交給後續產出」tasks 第 2 點）
  - **決議 12 更正**（不改本 task 的勾選）：下面改寫 `test_a_deletion_request_is_recorded` 時以 `AccountRowLock(...).acquire` 取得已鎖帳號的寫法已被取代，6.3 改成經 `tests/support/locked.py`（入口簽發）。
  - 兩個只剩測試在用的過渡版本（2.8），處理完測試後刪除方法本身：
    - `ManagedUserRepository.anonymize_if_deactivated_by_user_id`：刪除 `backend/tests/integration/account/test_deletion_repositories.py::test_an_unknown_account_is_not_anonymised`。它對一個沒有資料列的帳號呼叫匿名化；改簽章之後寫入方法只收得到存在的已鎖帳號，這個情況在型別上已不會發生。帳號不存在改由入口拒絕，已由 `test_account_write_gate.py::test_the_gate_reports_a_missing_account` 與 `test_acquire_returns_none_for_an_account_that_does_not_exist` 涵蓋；HTTP 層 `user-management` 的 Scenario「刪除不存在的帳號」由 `test_user_delete.py::test_an_unknown_or_malformed_account_is_refused` 驗證，不受影響。這個測試本身沒有對應任何 spec Scenario。
    - `UserDeletionRequestRepository.add_by_user_id`：改寫 `test_deletion_repositories.py::test_a_deletion_request_is_recorded`：以 `add_user` 建一個存在的帳號，用 `AccountRowLock(account_db).acquire(user.id)` 取得已鎖帳號，再呼叫 `add(account, NOW)`。斷言照舊是 `[(row.user_id, row.requested_at)] == [(user.id, NOW)]`，只有識別碼換成真實帳號的。這個測試也沒有對應任何 spec Scenario。
    - 這兩處是**有意的測試改動**，和 3.1 一樣不屬於機械改動（一個刪除、一個改在存在的帳號上測），在 PR 說明逐條寫出理由。
  - `grep -rn "_by_user_id" backend/app/modules/account backend/tests/integration/account backend/tests/unit/account backend/tests/support` 為 0（`backend/tests` 其他目錄的 `archived_by_user_id`、`created_by_user_id` 是任務模組的欄位名，不算）。
  - 在 repo 根目錄執行 `pnpm api:sync`。`git diff -- backend/openapi.json docs/diagrams/architecture/api.openapi.json` 在兩個檔各只有一處差異：`paths./api/v1/email-change-verifications.post.responses` 刪掉 `"409"`（`description: "Conflict"`）。出現其他差異就停下回報。
  - `frontend/src/api/generated/label-suite.ts` 預期不變；有變時以生成結果為準，在 PR 說明。
  - 核對 `updateNotificationPreferences`、`createEmailChangeResend` 仍宣告 `401`，三個 operationId 都沒變。
  - 跑共同約定的後端全套檢查七項。第 6、7 項提交後再跑一次，要沒有差異。[@backend-developer]

- **有意的測試改動**（CI `semgrep` 的 T4 規則 `label-suite-test-dependency-overrides`）：3.2、3.3、3.5 與 2.1 新增的四個檔（`test_notification_preferences_after_deactivation.py`、`test_email_change_resend_after_deactivation.py`、`test_email_change_verification_interleaving.py`、`test_account_write_gate_failures.py` 的登入與改密碼兩條）原本以 `dependency_overrides` 換掉本專案的 service 依賴來注入暫停點，違反 T4。改成與既有並發測試相同的寫法：直接建構 service，經建構子注入 `AccountRowLock` 子類別或 `PasswordHasher` 子類別（T6），斷言丟出的領域錯誤（`AuthenticationRequiredError`、`LinkUnusableError`、`InvalidCredentialsError`、`AccountUpdateConflictError`）與資料庫狀態；錯誤到 HTTP 外層（狀態碼、`code`、`data: null`）的對應由既有的錯誤外層測試涵蓋。沒有使用 `nosemgrep`，T4 的例外（harness 更嚴格、或替換外部依賴）不適用。

## 4. 繞過入口的 CI 檢查

- [x] 4.1 import 契約（sd §import 契約；D7；spec `backend-code-boundaries`「入口以外的程式匯入帳號列鎖時檢查失敗」，以及 MODIFIED 的兩條 Requirement）
  - `backend/pyproject.toml` 新增 forbidden 契約 `Only the account write gate locks account rows`：
    - `source_modules`：`app.modules.account.router`、`app.modules.account.service`、`app.modules.account.repository`、`app.modules.account.repository.*`、`app.modules.account.tasks`
    - `forbidden_modules`：`app.modules.account.repository.account_lock`
    - 不設定 `allow_indirect_imports`（維持預設，間接到達鎖也算違規；只靠 `ignore_imports` 放行入口那一條邊）。
    - `ignore_imports`：寫成多行陣列，只放行 `app.modules.account.service.account_gate -> app.modules.account.repository.account_lock`；緊接其上的註解寫理由，並含 `#1017`。
  - 先改樣本樹 `backend/tests/unit/import_tree.py`：
    - `build_tree` 把 account 的 `service`、`repository` 從單檔改成套件，`__init__.py` 保留原本的內容。
    - 加入 `repository/account_lock.py`、會 import 它的 `service/account_gate.py`，以及 `tasks.py`。
    - 不加的話，每個用樣本樹的測試都會因為模組不存在，或「放行項沒有對應的 import」而失敗。
    - 模組 docstring 補一句：說明為什麼要有這幾個檔。
  - `backend/tests/unit/test_layer_boundaries.py`：
    - `EXPECTED_CONTRACTS` 加這一條，總數十四條。
    - 違規樣本加三列，都斷言點名這條契約 BROKEN：account 的另一個 service 子模組 import `repository.account_lock`；`repository/users.py` import 它；`repository/__init__.py` import 它。`__init__` 那個樣本另斷言輸出含從 router 或 service 經 `app.modules.account.repository` 到 `app.modules.account.repository.account_lock` 的 import 鏈。
    - 另加一個正向樣本：只有 `account_gate` 匯入鎖、其他 service 經它間接到達時，檢查以 0 結束。
  - `backend/tests/unit/test_contract_exemptions.py::test_real_configuration_has_only_the_operation_log_exemption_and_passes`：
    - 這個測試讀的是真實的 `backend/pyproject.toml`。改成斷言有 `ignore_imports` 的契約恰為 `INDEPENDENCE` 與新契約兩條，每條各一項。
    - 兩項上一行的註解，分別含 `#729`、`D12` 與 `#1017`。
    - 保留 `find_bad_exemptions(PYPROJECT) == []`。
    - 測試名稱改成能反映兩條豁免的名字。
    - 對應 spec「既有設定只有一條豁免」「既有設定沒有任何豁免」。檔裡其他讀樣本設定檔的 `len(problems) == 1` 不動。
  - **有意的測試改動**：`backend/tests/integration/account/test_password_link_flow.py::test_the_account_module_has_no_import_exemption` 仍逐一檢查每條契約的 `ignore_imports`，但略過目標（`->` 右邊）也在 `app.modules.account` 內的放行項。這個測試守的是「帳號模組不 import 其他模組」，新契約的模組內放行（`account_gate -> account_lock`）不削弱這件事；逐條契約檢查也讓日後別的契約加上跨模組放行時仍會被抓到。在 PR 說明寫出理由。
  - **有意的測試改動**（跨模型審查）：`backend/tests/unit/test_layer_boundaries.py` 的正向樣本 `test_a_service_reaching_the_lock_through_the_gate_passes` 改名為 `test_a_service_importing_the_gate_passes`，樣本改成 import `AccountWriteGate`。理由：import-linter 只看模組，經 `account_gate` 取得 `AccountRowLock` 這個名字它擋不到，原樣本等於宣告這種繞過合法；這種寫法改由 `ast` 檢查的 G5 擋下，並列為 `backend/tests/unit/test_account_write_gate_bypasses.py` 的反例。
  - 驗證：`cd backend && uv run lint-imports && uv run pytest tests/unit/test_layer_boundaries.py tests/unit/test_contract_exemptions.py tests/unit/test_size_limits.py`，其他用到 `import_tree` 的測試全綠。[@backend-developer]
- [x] 4.2 以 `ast` 解析的架構測試 G1–G4 與四份反例（sd §架構測試的規則、§反例：修正前的程式；D6、D8；agent-rules R8；spec `backend-code-boundaries`「繞過帳號寫入入口時檢查失敗」其餘的 Scenario）
  - **決議 12 更正**（不改本 task 的勾選）：G4 的建構處改成 `service/account_gate.py`，G3 退為輔助；G5 改以完整路徑豁免、不提早 return，並擋取用 seal。由 6.5 實作。
  - 新增 `backend/tests/support/account_write_gate_check.py`：
    - `check(paths) -> list[Violation]`。`Violation` 帶規則代號、檔案、行號與說明，訊息以 `enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)` 結尾。
    - G1、G2 依 import 綁定判斷 SQLAlchemy 的 `update`、`delete`、`insert`（含方言的 `insert`，以及 `avatar_reclaims.py` 的 `dialect_insert`、`candidate_insert`）。
    - session 的寫入方法含 `add_all`。
    - G1 要求方法本體以那個 `LockedAccount` 參數呼叫 `ensure_held`。
    - 欄位名在執行時取自七張表的 metadata。
    - G1 的例外清單與理由照 design D6 的表。
    - 檔頭照 R8 列出檢查器放過的寫法。
  - 新增 `backend/tests/unit/fixtures/account_write_gate/` 下的四份 `.py.txt`：
    - 分別取自 `1417ded8^`、`b1b5d066^`、`1826e0c2^`、`675e1673^` 的對應檔，用 `git show <commit>:<path>` 取得。
    - 檔頭註解寫來源 commit。
  - 先寫測試 `backend/tests/unit/test_account_write_gate.py`：
    - 四份反例各至少一筆違規，規則代號與行號照 sd 的表，訊息含 `AccountWriteGate.enter`。
    - sd 列的八種繞過寫法樣本各至少一筆違規，G1–G4 每一條至少被觸發一次：別名、`setattr`、service 直接 `update(User)`、`delete as remove` 改名、新 repository 方法忘了參數、有參數卻沒呼叫 `ensure_held`、`self._session.add_all`、自己建 `LockedAccount(...)`。
    - 兩個不該報的樣本（`self._client.delete(key)`、`self._storage.delete(...)`）都是零違規。
    - 例外清單每一項的理由都不是空的。
    - 真實的 `backend/app/modules/account/` 零違規。
  - 確認 `.py.txt` 不會被 pytest、ruff、mypy、Semgrep 收到：`cd backend && uv run ruff check . && uv run mypy --strict app` 都沒有提到這四份。
  - 驗證：`cd backend && uv run pytest tests/unit/test_account_write_gate.py tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 4.3 本組收尾：跑共同約定的後端全套檢查七項。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。[@backend-developer]

## 5. 常駐文件校正與規則文件（可平行）

- [x] 5.1 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動；D11）
  - §account 的「帳號寫入入口（規劃中）」小節：拿掉「規劃中」，前提與錯誤對照表、classDiagram、兩道 CI 檢查依實際程式校正。
  - §account 的分層表、classDiagram 與主要情境中仍提到舊鎖法（`lock_for_sign_in`、`lock_if_credentials_unchanged`、`lock_user_and_get_avatar`、`lock_active_admins` 等）的地方改成入口。
  - 1.1 採用的 `ensure_held` 判斷方式照實寫。
  - §決策紀錄 新增一列「已落地並依實作校正」。
  - 驗證：`grep -nE "lock_for_sign_in|_lock_for_refresh|lock_if_credentials_unchanged|lock_user_and_get_avatar|lock_active_admins|規劃中" docs/diagrams/architecture/backend-modules.mdx` 只剩決策紀錄的列；`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
- [x] 5.2 依實作校正 `docs/diagrams/architecture/error-codes.mdx`（api-contract §常駐文件異動；D11）
  - §通用碼 `AUTH_REQUIRED` 的產生位置與端點欄照實際的 service 名稱校正。
  - §account `ACCOUNT_UPDATE_CONFLICT` 確認已無 `createEmailChangeVerification`。
  - 其餘 `account` 碼產生位置提到的舊鎖法改成入口。
  - §決策紀錄 新增一列「已落地並依實作校正」。
  - 驗證：`grep -nE "lock_for_sign_in|lock_if_credentials_unchanged|_lock_target" docs/diagrams/architecture/error-codes.mdx` 只剩決策紀錄的列；`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
- [x] 5.3 `docs/development/rules/backend-agent-rules.mdx` 新增 B16「帳號寫入先經入口」（Q11；sd §常駐文件異動 最後一段）
  - 照該文件既有條文的形狀寫：適用路徑、禁止、正例、G1 例外清單的理由、檢查方式（import 契約 `Only the account write gate locks account rows` 與 `backend/tests/unit/test_account_write_gate.py`，標明已建、在 CI 的 `backend-sqlite`／`backend-postgres` job 執行）。
  - 不放進 B12 的單一入口清單；附錄來源對照與決策紀錄照該文件慣例補一列。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過，B16 的錨點可由本 change 的 spec 與程式註解連到。[@technical-writer]
- [x] 5.4 `docs/development/rules/security-agent-rules.mdx` §OWASP 對照 的 A07 列改正（Q8）
  - 停用、管理員改 Email、刪除已實作憑證版本加一與撤銷，改寫成現況並附程式路徑（`service/user_admin.py`、`service/user_deletion.py`）。
  - 登入失敗鎖定與速率限制那一句依現況核對，不在本 change 擴寫。
  - 文件有決策紀錄時補一列。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@technical-writer]

## 6. 依決議 12 改成執行時保證

依據：issue #1017 決議 12；system-design §已鎖帳號只由入口簽發（決議 12）、§架構測試的規則；design D12；spec `backend-code-boundaries`「已鎖帳號只由入口在前提成立後簽發」，以及「繞過帳號寫入入口時檢查失敗」的 G5 部分。

6.2 與 6.3 一改，`LockedAccount` 的建構子與列鎖的回傳型別就同時變了，兩者分不開。所以「每個 task 結束時 mypy 與測試都綠」在本組有例外：6.1 是紅燈測試，6.2、6.3 之間允許紅燈，6.3 結束時要全綠。本組其餘規則照共同約定，包括機械改動規則、兩種資料庫與 `test_size_limits.py`。

- [x] 6.1 執行時保證的測試（新增測試，紅燈；sd §已鎖帳號只由入口簽發「測試注入照舊」段列的測試）
  - **D12 後續更正**（不改本 task 的勾選）：下面「注入另一個 session 的列鎖時入口建構失敗」的測試已被取代。入口不再收 `lock=`，改由 6.9 的「傳 `lock=` 是型別錯誤」與「暫停時結束交易就不簽發」涵蓋。
  - 新增 `backend/tests/integration/account/test_account_write_gate_runtime.py`，兩種資料庫都跑，涵蓋 spec 的五個 Scenario：
    - 「自己建構的已鎖帳號在送出任何語句前被拒」：`LockedAccount(object(), user=…, session=…, transaction=…)` 與不帶 seal 的建構，都丟 `ForgedAccountLockError`。
    - 「列鎖交回的值、帳號識別碼與子類別實例都寫不進去」：把 `AccountRowLock.acquire` 交回的 `User`、`uuid.UUID`、`LockedAccount` 子類別的實例，交給一個寫入方法（例如 `NotificationPreferenceRepository.replace_for_user`）。三次都丟 `ForgedAccountLockError`；以 engine 的 `before_cursor_execute` 斷言這次呼叫沒有送出任何語句，資料不變。
    - 「簽發憑據只能登記一次」：入口已載入時再呼叫 `claim_minting_seal()`，丟 `RuntimeError`，之後 `enter` 照常簽發。測試不得重設模組狀態。
    - 「注入另一個 session 的列鎖時入口建構失敗」：`AccountWriteGate(session_a, lock=AccountRowLock(session_b))` 與同步版都丟 `RuntimeError`，而且沒有送出任何語句。
    - 「前提不成立時入口沒有簽發任何已鎖帳號」：宣告「可登入」而帳號已停用時，`enter` 丟 `AccountGateRefused(inactive)`；之後 `gc.get_objects()` 裡沒有 `id` 等於這個帳號的 `LockedAccount`。
  - 另加兩個單元測試，寫在 `backend/tests/unit/account/test_locked_account.py`：
    - 建構完成後設定任何屬性都丟 `AttributeError`。
    - `ensure_held` 對偽造的值丟 `ForgedAccountLockError`、對已結束交易的值丟 `StaleAccountLockError`，前者先判斷。
  - 驗證：兩種資料庫各跑這兩個檔，紅燈原因是 `ForgedAccountLockError`、`claim_minting_seal` 不存在，或列鎖仍交回 `LockedAccount`。[@backend-developer]
- [x] 6.2 `repository/locked_account.py` 的 seal 與 `LockedAccount`（sd §已鎖帳號只由入口簽發「誰做什麼」表的 seal、`LockedAccount`、`ensure_held` 三列）
  - 模組層的 `_seal: object | None` 與 `claim_minting_seal() -> object`：第一次呼叫時建立並回傳 seal，之後一律丟 `RuntimeError("locked_account_seal_already_claimed")`。不提供讀回 seal 的函式。
  - `LockedAccount` 改成一般類別：
    - `__slots__ = ("_seal", "user", "session", "transaction")`。
    - `__init__(self, seal, *, user, session, transaction)`：seal 不符（含還沒有人登記）時丟 `ForgedAccountLockError`。
    - `id` 是唯讀屬性；建構完成後 `__setattr__` 一律丟 `AttributeError`。
  - 新增 `ForgedAccountLockError`（`RuntimeError` 子類別，對外是 `500`）。
  - `ensure_held` 依序檢查：`type(account) is LockedAccount` → seal 相符 → 同一個 session → 交易仍開著。前兩項丟 `ForgedAccountLockError`，後兩項丟 `StaleAccountLockError`。
  - 驗證：`cd backend && uv run pytest tests/unit/account/test_locked_account.py tests/unit/test_size_limits.py`（6.3 完成前，整套測試允許紅燈）。[@backend-developer]
- [x] 6.3 列鎖改回傳 `User`、入口簽發，以及跟著改的測試（sd 同表的列鎖、`account_gate.py`、入口建構子三列）
  - **D12 後續更正**（不改本 task 的勾選）：下面寫的「入口建構子檢查 `lock.session`」與「`acquire` 子類別改型別標註」已被取代，入口刪除 `lock=`。替身改成 `pause=`，由 6.11、6.12 處理。
  - `repository/account_lock.py`：
    - `AccountRowLock.acquire`、`acquire_with_active_admins`、`SyncAccountRowLock.acquire` 改回傳重讀後的 `User` 或 `None`。
    - 新增唯讀屬性 `session`。
    - 不再 import 或建構 `LockedAccount`。
  - `service/account_gate.py`：
    - 模組載入時 `_SEAL = claim_minting_seal()`。
    - `enter` 拿到 `User` 後先確認 `user.id == user_id`，不符丟 `RuntimeError`；依序比對前提，全部成立後才以 `innermost_transaction(self._session)` 與 `_SEAL` 簽發 `LockedAccount`。
    - `AccountWriteGate.__init__(session, *, lock=None)` 與同步版檢查 `lock.session is session`，不符丟 `RuntimeError("account_lock_other_session")`。
  - `backend/tests/support/locked.py`：`locked(db, user)` 改經 `AccountWriteGate(db).enter(user.id, AccountRequirement(state="exists"))` 取得，不再直接呼叫列鎖；模組 docstring 同步。
  - 跟著改的既有測試，期望值與比較運算子都不變：
    - `acquire` 子類別的回傳型別從 `LockedAccount` 改成 `User`，只改型別標註：
      - `backend/tests/unit/account/` 下：`test_avatar_orphan_sweep_service.py:111`、`test_password_reset_service.py:137`、`test_avatar_reclaim_service.py:63`、`test_password_link_service.py:89`、`test_password_reset_router.py:59`
      - `backend/tests/integration/account/` 下：`test_password_link_lock_order.py:59,160`、`test_user_account_status_concurrency.py:47`、`test_avatar_orphan_sweep_concurrency.py:72,84`、`test_email_change_verification_interleaving.py:54`、`test_avatar_orphan_sweep_resume.py:313`、`test_email_change_resend_after_deactivation.py:59`、`test_email_change_lock_order.py:73,181`、`test_notification_preferences_after_deactivation.py:50`、`test_user_delete_concurrency.py:48`、`test_self_service_after_deletion.py:233`、`test_profile_write_after_deletion.py:52`
      - 子類別若自己建構了 `LockedAccount`，改回傳 `super().acquire(...)` 的 `User`。
    - 把 `acquire` 的回傳值當成已鎖帳號使用的，改經入口或 `tests/support/locked.py` 取得：
      - `backend/tests/integration/account/test_account_write_gate.py:80,99,114,125,144,167,184`：鎖與生命週期的測試；重讀與回 `None` 的斷言改成對 `User` 斷言，需要已鎖帳號的改經入口。
      - `test_avatar_orphan_sweep_repository.py:36`、`test_deletion_repositories.py:179`
      - `backend/tests/unit/test_account_write_gate_bypasses.py:53,64`
    - 以 `grep -rnE "acquire(_with_active_admins)?\(" backend/tests` 與 `grep -rn "LockedAccount(" backend/tests` 找出其他呼叫點；除了 6.1 的偽造測試，測試裡不得再出現 `LockedAccount(`。
  - **實作時記下的測試改動**（回傳型別之外）：
    - `test_account_write_gate.py::test_acquire_rereads_the_row_inside_the_lock`：列鎖改回傳 `User`，斷言從 `account.id`、`account.user.name` 改成對 `User` 的 `reread.id`、`reread.name`；原本的 `ensure_held(account, gate_db)` 換成 `assert type(reread) is User`，因為列鎖交回的值已不能交給 `ensure_held`。
    - `test_the_sync_lock_hands_back_a_locked_account_held_until_commit` 改名為 `test_the_sync_gate_mints_a_locked_account_held_until_commit`，改經 `SyncAccountWriteGate.enter` 取得；斷言不變。其餘鎖與生命週期的測試改經入口取得，斷言不變。
    - `backend/tests/unit/account/test_password_reset_service.py`：記錄到的引數不再是替身自己建的 `LockedAccount`，斷言改成比較記錄到的引數的 `.id`：`(recorded.id, at) == (account.id, NOW)`（共同約定機械改動的第二種寫法）。
    - 單元替身（`test_avatar_orphan_sweep_service.py`、`test_avatar_reclaim_service.py`、`test_password_link_service.py`、`test_password_reset_service.py`、`test_password_reset_router.py`）多了 `session` 屬性與 `get_transaction`／`get_nested_transaction`，讓真的入口能在替身 session 上簽發；`test_avatar_reclaim_service.py` 的替身在 `acquire` 開交易並回帶 `user_id` 的 `User`，對應真的列鎖。斷言不變。
    - `test_avatar_orphan_sweep_resume.py` 的 `_Interfering` 不再自己設 `self.session`，改用列鎖的唯讀屬性 `session`。
  - 驗證：`cd backend && uv run mypy --strict app`；兩種資料庫各跑 `uv run pytest tests/integration/account/ tests/unit/account/ tests/unit/test_account_write_gate_bypasses.py tests/unit/test_size_limits.py -m 'not redis'`，6.1 的兩個檔全綠。[@backend-developer]
- [x] 6.4 修正前反例與並發測試的回歸確認
  - 確認 4.2 的四份反例仍各有違規。G3 退為輔助後，反例的違規規則代號照 sd 的表，不變。
  - 2.1、3.2–3.5 的順序與並發測試，在注入的列鎖回傳 `User` 之後，暫停點與斷言照舊。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -k "write_gate or after_deactivation or lock_order or interleaving or concurrency or after_deletion" -m 'not redis'`，以及 `uv run pytest tests/unit/test_account_write_gate.py tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 6.5 `ast` 檢查改 G4、擴大 G5（sd §架構測試的規則 G4、G5，與「`ast` 檢查各規則的新定位」表）
  - **D12 後續更正**（不改本 task 的勾選）：G5 不再擋 `lock=`，也不再解析別名，收斂成只守 seal；指名列鎖類別保留為輔助項。由 6.13 處理。
  - 改 `backend/tests/support/account_write_gate_check.py` 與 `backend/tests/support/account_write_gate_parse.py`：
    - G4：`LockedAccount(` 只准出現在 `app/modules/account/service/account_gate.py`。
    - G5：
      - 只有 `app/modules/account/service/account_gate.py`、`app/modules/account/repository/account_lock.py`（以完整路徑比對，不以檔名比對）可以指名 `AccountRowLock`、`SyncAccountRowLock`；只有前者可以呼叫 `claim_minting_seal` 或指名 `_SEAL`。
      - 任何檔（含這兩個）都不得對入口傳 `lock=`、讀 `._seal`、呼叫 `object.__new__(LockedAccount)`，或對 `LockedAccount` 實例 `object.__setattr__`。
      - 豁免只涵蓋上一點的前兩項；移除以檔名判斷的提早 `return`，這兩個檔照常受 G1–G4 與 G5 其餘各項檢查。
    - 檔頭的 R8「放過的寫法」補上：以 `exec`／`eval`／`getattr` 動態取名取出 seal，與完全不經 repository 的原生 SQL。
  - 先改測試 `backend/tests/unit/test_account_write_gate.py` 與 `backend/tests/unit/test_account_write_gate_bypasses.py`：
    - 新增違規樣本：讀 `account_gate._SEAL`、讀某物件的 `._seal`、在入口以外呼叫 `claim_minting_seal`、`object.__new__(LockedAccount)`、`object.__setattr__(account, "user", …)`、在入口以外指名 `AccountRowLock`。
    - 新增入口檔本身的違規樣本：入口檔對入口傳 `lock=`、入口檔讀 `._seal`。
    - 新增同檔名不同路徑的樣本：`app/modules/account/service/x/account_gate.py` 指名列鎖並呼叫 `claim_minting_seal`。
    - 以上每個樣本都要回報 G5（入口檔的 `lock=` 那個也算），訊息含 `AccountWriteGate.enter`。
    - G4 樣本改成「在 `repository/account_lock.py` 建構 `LockedAccount` 也是違規」。
    - 真實的 `backend/app/modules/account/` 仍是零違規。
  - 驗證：`cd backend && uv run pytest tests/unit/test_account_write_gate.py tests/unit/test_account_write_gate_bypasses.py tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 6.6 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（D11；常駐文件由寫程式的角色校正）
  - §帳號寫入入口 的列鎖回傳型別、seal、`ensure_held` 的檢查順序、G3–G5 的定位，依 6.2–6.5 的實際程式校正。
  - §決策紀錄 新增一列「已落地並依實作校正」，對應同日「已鎖帳號改由入口簽發（規劃，待實作後依程式校正）」那一列；那一列本身不改。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
- [x] 6.7 B16 同步決議 12，修正較早決策紀錄的連結（決議 11、12）
  - `docs/development/rules/backend-agent-rules.mdx` 的 B16 依 6.2–6.5 同步：
    - 列鎖只交回 `User`、已鎖帳號只由入口以 seal 簽發、`ensure_held` 先驗偽造再驗交易。
    - 檢查方式改成「執行時保證為主，G1、G2、G5 為主力，G3、G4 為輔助」。
    - 「檢查放過的寫法」補上動態取名取出 seal 與原生 SQL。
    - §決策紀錄 補一列。
  - `docs/diagrams/architecture/backend-modules.mdx` §決策紀錄 較早那列（`account` 加帳號寫入入口）裡的連結，文字仍是「§帳號寫入入口（規劃中）」。**已由 backend-developer 在 6.6 一併改好**（常駐文件歸寫程式的角色，`openspec/config.yaml` rules.tasks）：連結文字改成「§帳號寫入入口」，錨點 `#帳號寫入入口`。改成指向現在的 §帳號寫入入口 標題，文字與錨點一致；那一列的其他內容不改。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過；連結在文件站錨點清單中存在。[@technical-writer]
- [x] 6.8 本組收尾：跑共同約定的後端全套檢查七項，兩種資料庫都跑，PostgreSQL 0 skipped。本組不改 API，第 6、7 項要沒有差異；`backend/openapi.json` 與 `frontend/src/api/generated/` 不變，與 api-contract 一致。另外確認 `grep -rn "LockedAccount(" backend/app` 只出現在 `service/account_gate.py`，`grep -rn "claim_minting_seal" backend/app` 只出現在 `repository/locked_account.py` 的定義與 `service/account_gate.py` 的那一處呼叫。[@backend-developer]

### 6.9–6.16：D12 的後續，測試只能讓真的列鎖暫停

依據：system-design §測試只能讓真的列鎖暫停，不能換掉它（決議 12 的後續）；design「D12 的後續」；spec `backend-code-boundaries`「入口不接受外來的列鎖，暫停點換不掉列鎖的語句」「暫停時結束交易就不簽發」。

6.10 刪掉 `lock=` 之後，所有用 `lock=` 的測試會同時壞掉，所以 6.10–6.12 之間允許紅燈，6.12 結束時必須全綠。這幾個 task 的其餘規則照共同約定：機械改動規則、兩種資料庫、`test_size_limits.py`。

- [x] 6.9 新行為的執行時測試（新增測試，紅燈）
  - 在 `backend/tests/integration/account/test_account_write_gate_runtime.py` 刪掉「注入另一個 session 的列鎖」那個測試。依 spec 改寫這個 Scenario 是有意的測試改動，要寫進 PR 說明。
  - 在同一個檔新增測試，兩種資料庫都跑：
    - `AccountWriteGate(db, lock=…)` 與 `SyncAccountWriteGate(db, lock=…)` 都丟 `TypeError`，沒有送出任何語句。
    - 以 `pause=` 在 `before_admins`、`before_target`、`target_locked` 各插入一個動作，該動作回傳任意值。用 `before_cursor_execute` 斷言：目標的 `UPDATE` 與之後的重讀照常送出；`before_admins` 只在 `with_active_admins=True` 時觸發；簽發的 `LockedAccount.user` 是重讀出來的那一列。
    - 暫停點在 `target_locked` 時 commit 與 rollback 各一次：都丟 `RuntimeError("account_lock_released_during_pause")`，沒有簽發（`gc.get_objects()` 裡沒有這個帳號的 `LockedAccount`），之後沒有寫入。
    - 暫停點丟出的例外原樣往上傳。
  - 驗證：兩種資料庫各跑這個檔。紅燈原因是入口仍收 `lock=`，以及 `pause=` 不存在。[@backend-developer]
  - **有意的測試改動**：刪除 `test_a_lock_on_another_session_cannot_be_injected`。它守的是「注入的列鎖必須用入口自己的 session」，入口不再接受注入的列鎖之後這個 Scenario 不存在，改由 `test_the_gates_take_no_lock_argument`（兩個入口傳 `lock=` 都丟 `TypeError`、沒有送出語句）取代。在 PR 說明寫出理由。
  - 同步入口的暫停點與「暫停中結束交易」各另加一個測試（`test_the_sync_gate_pauses_at_the_same_points`、`test_the_sync_gate_refuses_a_transaction_ended_while_paused`），讓 `SyncAccountRowLock` 的三個暫停點與交易檢查也在兩種資料庫跑過。
- [x] 6.10 入口與列鎖改成 `pause=`，`check_requirement` 公開（sd 同節「介面」）
  - **D12 後續之二更正**（不改本 task 的勾選）：`check_requirement` 回到私有，由 7.3 處理。
  - `repository/account_lock.py`：
    - `AccountRowLock(session, *, pause=None)` 與 `SyncAccountRowLock` 在三個固定位置呼叫 `pause(point, user_id)`，忽略回傳值。
    - 發出目標 `UPDATE` 時記下最內層的交易；最後一個暫停點之後才重讀。重讀後用和 `ensure_held` 相同的交易鏈確認那筆交易仍開著，否則丟 `RuntimeError("account_lock_released_during_pause")`。
    - 定義型別 `LockPoint`、`AsyncLockPause`、`SyncLockPause`。
  - `service/account_gate.py`：
    - `AccountWriteGate.__init__(session, *, pause=None)` 與同步版一律自己建 `AccountRowLock(session, pause=pause)`，刪除 `lock=`、`_own_lock` 與 `RuntimeError("account_lock_other_session")`。
    - 把前提比對抽成公開的純函式 `check_requirement(user, requirement) -> None`：不成立時丟 `AccountGateRefused`，比對順序照 D2；`enter` 改呼叫它。
  - 驗證：`cd backend && uv run mypy --strict app`；6.9 的測試全綠（其他用 `lock=` 的測試等 6.11、6.12 改完才會綠）。[@backend-developer]
  - 實作補充：交易鏈比對抽成 `repository/locked_account.py` 的 `still_open(session, transaction)`，`ensure_held` 與列鎖共用同一段；列鎖不再有 `session` 屬性（入口不再比對）。`_mint` 改成先 `check_requirement` 再比對 `user.id == user_id`。
- [x] 6.11 整合測試的暫停替身改用 `pause=`（機械改動，斷言不變；sd 同節「既有測試替身怎麼改」對照表）
  - 對照規則：原本在 `super().acquire` 之前做的事改到 `before_target`，之後做的事改到 `target_locked`；有管理員集合的路徑，第一次暫停改在 `before_admins`。
  - 先在 `backend/tests/support/locked.py` 新增共用的 `pause_once(point, action)`。
  - 逐檔對照：

    | 檔（`backend/tests/integration/account/`）                                                                                                                                                                                                                                   | 替身                                      | 改成                                                                                |
    | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------------------- |
    | `test_profile_write_after_deletion.py`、`test_self_service_after_deletion.py`、`test_email_change_verification_interleaving.py`、`test_email_change_resend_after_deactivation.py`、`test_notification_preferences_after_deactivation.py`、`test_password_link_lock_order.py` | `PausingLock`                             | `pause_once("before_target", action)`；有管理員集合的路徑用 `before_admins`         |
    | `test_password_link_lock_order.py`                                                                                                                                                                                                                                           | `HoldingLock`                             | `target_locked` 時 `holding.set()` 再 `await release.wait()`                        |
    | `test_user_account_status_concurrency.py`                                                                                                                                                                                                                                    | `HoldingAdmins`                           | `before_target`                                                                     |
    | `test_user_delete_concurrency.py`                                                                                                                                                                                                                                            | `HoldingTarget`                           | `target_locked`                                                                     |
    | `test_email_change_lock_order.py`                                                                                                                                                                                                                                            | `RecordingLock`（含 `:181` 那個區域替身） | `before_target` 時把 `"lock users"` 加進 `calls`                                    |
    | `test_avatar_orphan_sweep_concurrency.py`                                                                                                                                                                                                                                    | `_Holding`／`_Reaching`（同步）           | 同步 `target_locked`／`before_target`                                               |
    | `test_avatar_orphan_sweep_resume.py`                                                                                                                                                                                                                                         | `_Interfering`（同步）                    | 同步 `before_target`，只在 `user_id == owner` 時呼叫 `act(db)`，`db` 由工廠閉包帶入 |

  - 跟著改：
    - `backend/tests/support/avatar_sweeps.py` 的 `LockFactory = Callable[[Session], SyncAccountRowLock]` 改成 `PauseFactory = Callable[[Session], SyncLockPause]`。`sweep(..., lock=...)` 改成 `sweep(..., pause=...)`，以 `SyncAccountWriteGate(db, pause=pause(db))` 建入口。
    - 上面兩個 avatar 檔的呼叫端改傳 `pause=`。
  - 每個替身插入交錯的位置不變；`git diff` 中這些檔的 `assert` 行不變（只有接收者換掉，見共同約定）。`grep -rnE "(^|[^c])lock=" backend/tests/integration` 只剩 6.9 的 `TypeError` 測試。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ -m 'not redis'`；`uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
  - 實作補充（斷言都不變）：
    - 六個檔的 `PausingLock` 都只出現在不鎖管理員集合的路徑，原本的觸發時機就是 `before_target`，所以一律用 `pause_once("before_target", …)`。`test_self_service_after_deletion.py` 的 `PausingLock` 每次鎖都暫停（不是只一次），改成檔內每次到 `before_target` 都呼叫 `pause` 的 hook，保持原本的次數。
    - `test_password_link_lock_order.py` 的 `HoldingLock` 改成模組層級的 `_holding(holding, release)`，避免測試函式超過 ruff `PLR0915` 的敘述數。
    - `test_email_change_lock_order.py` 的 `VanishedLock`（記一筆 `lock users` 後交回 `None`）沒辦法只記錄：真的列鎖換不掉結果。改成在 `before_target` 記錄之後，以同一個 session 刪掉那個帳號，讓真的 `UPDATE` 鎖不到列而交回 `None`；入口丟 `missing`、service 回 `LinkUnusableError` 並 rollback，刪除與連帶刪掉的待驗證 Email 變更一起還原，所以「`calls == ["lock users"]`」與「待驗證的變更仍在」兩條斷言照舊成立。sd 對照表只寫了「記錄」，這是依實作補的做法。
    - `_Holding`／`_Reaching` 改成可呼叫的類別（`__init__(db)` 加 `__call__(point, user_id)`），類別層級的 `Event` 與呼叫端傳類別本身的寫法不變。
- [x] 6.12 沒有資料庫的單元測試改用 `GateDouble`／`StandIn`（sd 同節「沒有資料庫的單元測試怎麼取得 `LockedAccount`」）
  - **D12 後續之二更正**（不改本 task 的勾選）：`GateDouble`、`SyncGateDouble`、`StandIn` 由 7.5 刪除；這五個單元測試檔由 7.4 移到整合測試。
  - `backend/tests/support/locked.py` 新增：
    - `GateDouble`：記下 `"lock"`、`"get_by_id"` 這類呼叫，用 `account_gate.check_requirement` 判斷前提。
    - `StandIn`：只有 `id` 與 `user`，不是 `LockedAccount`，不帶 seal。
  - 下列檔不再替換列鎖，改成把 `GateDouble` 經 service 建構子的 `gate` 傳入（`cast(Any, …)`）：
    - `backend/tests/unit/account/` 下的 `test_password_reset_service.py`、`test_password_reset_router.py`、`test_avatar_orphan_sweep_service.py`、`test_avatar_reclaim_service.py`、`test_password_link_service.py`
    - `backend/tests/unit/test_account_write_gate_bypasses.py` 中替換列鎖的地方
  - 記錄下來的呼叫順序與期望值不變。
  - 新增一個單元測試，放在 `backend/tests/unit/account/test_locked_account.py`：把 `StandIn` 交給一個正式 repository 的寫入方法，丟 `ForgedAccountLockError`。
  - `grep -rnE "(^|[^c])lock=" backend/tests/unit` 為 0（`test_locked_account.py` 若有 `lock=` 的 `TypeError` 斷言則除外）。
  - 驗證：`cd backend && uv run pytest tests/unit/ tests/unit/test_size_limits.py`；兩種資料庫各跑 `uv run pytest tests/integration/account/ -m 'not redis'`，全綠。[@backend-developer]
  - 實作補充：
    - 同步的 service 要同步的 `enter`，所以另加 `SyncGateDouble`；兩者都收測試自己的 `acquire`（沿用原本替身的記錄方式），再以 `check_requirement` 判斷前提、交回 `StandIn`。
    - `test_password_link_service.py` 的兌換會呼叫 service 自己建的正式 `UserRepository.set_password`，收到 `StandIn` 就丟 `ForgedAccountLockError`。為了讓呼叫順序與期望值不變，`PasswordLinkService` 建構子加上 `users: UserRepository | None = None`（與 `EmailChangeService`、`GoogleAuthService` 等既有的注入點同一種寫法），測試的 `Recorder` 補一個 `set_password` 替身：設定雜湊、`bump` 時版本加一，再呼叫自己的 `flush`。這是 tasks 沒有列到的正式程式改動，不影響 API。
    - `test_locked_account.py` 的 `minted` 不再注入列鎖：假 session 補 `execute`（列鎖的 `UPDATE` 回一列、重讀回那個 `User`），由真的入口與真的列鎖簽發，簽發時交易仍開著、簽發後才標成已結束，`test_ensure_held_reports_a_stale_value_as_stale` 的斷言不變。
- [x] 6.13 G5 收斂成只守 seal（sd §架構測試的規則 G5、同節「G5 的新範圍」）
  - 改 `backend/tests/support/account_write_gate_check.py` 與 `backend/tests/support/account_write_gate_seal.py`：
    - 移除擋 `lock=` 與解析別名的部分。
    - G5 只檢查這些：只有 `app/modules/account/service/account_gate.py`（完整路徑）能呼叫 `claim_minting_seal` 或指名 `_SEAL`；任何檔都不得讀 `._seal`、`object.__new__(LockedAccount)`、在 `LockedAccount` 類別本體以外 `object.__setattr__`。
    - 輔助項：只有入口與 `repository/account_lock.py` 能指名 `AccountRowLock`、`SyncAccountRowLock`。
    - 每項豁免各自獨立，不提早 return。
    - 檔頭 R8「放過的寫法」補一句：`pause=` 不受檢，理由是它換不掉 SQL 與重讀結果。
  - 先改測試 `backend/tests/unit/test_account_write_gate.py`、`backend/tests/unit/test_account_write_gate_bypasses.py`：
    - 刪掉 `lock=` 與別名的違規樣本。依 sd，這是有意的測試改動，要寫進 PR 說明。
    - 保留並補齊 seal 的樣本：`_SEAL`、`._seal`、入口以外的 `claim_minting_seal`、`object.__new__`、`object.__setattr__`。
    - 保留同檔名不同路徑的樣本（`app/modules/account/service/x/account_gate.py`），以及入口檔自己讀 `._seal` 的樣本。
    - 新增正向樣本：入口檔裡 `LockedAccount` 類別本體內的 `object.__setattr__`、一般程式傳 `pause=`，兩者都是零違規。
    - 真實的 `backend/app/modules/account/` 零違規。
  - 驗證：`cd backend && uv run pytest tests/unit/test_account_write_gate.py tests/unit/test_account_write_gate_bypasses.py tests/unit/test_size_limits.py`。[@backend-developer]
  - **有意的測試改動**：`backend/tests/unit/test_account_write_gate_bypasses.py` 刪除兩個 `lock=` 違規樣本：`CASES` 的 `lock-injected-into-the-gate`，以及 `test_the_gate_file_itself_is_still_checked` 的 `gate-file-injects-a-lock`（這個測試只剩 `gate-file-reads-a-seal`，不再參數化）。入口不收 `lock=` 之後這種寫法在 `mypy --strict` 與執行時就失敗，G5 不再檢查它。`test_account_write_gate.py` 沒有 `lock=` 樣本，不必改。在 PR 說明寫出理由。
  - 實作補充：「`LockedAccount` 類別本體內的 `object.__setattr__`」這個正向樣本，`LockedAccount` 定義在 `repository/locked_account.py` 而不在入口檔，所以樣本是對真實的 `locked_account.py` 跑檢查、斷言零違規（並先確認檔內確實有 `object.__setattr__`）。G5 的各項改成各自獨立的 `if`，一個節點會對每一項都比對。
- [x] 6.14 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（D11）
  - §帳號寫入入口 依實作校正：入口建構子、三個暫停點、`account_lock_released_during_pause`、`check_requirement`、G5 範圍。
  - 清掉正文中已被取代的「入口簽發前確認注入的鎖同一個 session」與 `lock=` 的描述。
  - §決策紀錄 新增一列「已落地並依實作校正」，對應同日「帳號寫入入口不再接受注入的列鎖（規劃，待實作後依程式校正）」那一列，並寫明較早「已鎖帳號改由入口簽發已落地並依實作校正」那一列的「入口簽發前確認注入的鎖同一個 session」已被取代。
    - 較早那一列只把這一項改寫成「（已被取代，見 <新列日期> 那一列）」，其他內容不動。
  - 驗證：`grep -nE "lock=|account_lock_other_session|注入的鎖" docs/diagrams/architecture/backend-modules.mdx` 只剩決策紀錄的列；`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
  - **依協調者指示調整**：較早「已鎖帳號改由入口簽發已落地並依實作校正」那一列**不改寫**，維持既有決策紀錄不回頭改的慣例；只新增一列「已落地並依實作校正」，由新列寫明較早那一列的「入口簽發前確認注入的鎖同一個 session」與列鎖的唯讀 `session` 已被取代。正文全部清乾淨。
  - 驗證結果：上面那條 grep 的 `lock=` 也會命中正文的 `clock=lambda: now`（稽核的 `AuditRecorder`，與本組無關）；以 `grep -nE "(^|[^c])lock=|account_lock_other_session|注入的鎖"` 比對時只剩決策紀錄的三列。
- [x] 6.15 B16 同步 D12 的後續
  - `docs/development/rules/backend-agent-rules.mdx` 的 B16 依 6.10、6.13 同步：入口不收 `lock=`，測試只能以 `pause=` 在三個固定位置暫停；暫停期間結束交易會被擋。
  - 檢查方式中的 G5 改成只守 seal，加上輔助項；「檢查放過的寫法」補 `pause=`（不是安全邊界）。
  - §決策紀錄 補一列。
  - 驗證：`grep -nE "lock=" docs/development/rules/backend-agent-rules.mdx` 只剩決策紀錄；`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@technical-writer]
- [x] 6.16 收尾
  - 跑共同約定的後端全套檢查七項，兩種資料庫都跑，PostgreSQL 0 skipped。本組不改 API，第 6、7 項要沒有差異。
  - 另跑 semgrep，指令同 CI 的 `semgrep` job（`.github/workflows/ci.yml`）。
  - `grep -rnE "(^|[^c])lock=" backend/app` 為 0。`grep -rn "claim_minting_seal" backend/app` 只出現在定義與 `service/account_gate.py` 那一處。[@backend-developer]

## 7. service 自己建入口，不收外來的入口（決議 12 的後續之二）

依據：system-design §service 自己建入口，不收外來的入口（決議 12 的後續）與其中的參數盤點表；design「D12 的後續之二」；spec `backend-code-boundaries` 的四個 Scenario：「帳號 service 不留入口的接縫」「入口與列鎖不能被繼承或換掉方法」「列鎖拒絕不是確切資料庫 session 型別的 session」「傳替換協作者的參數或事後改入口時檢查失敗」。

7.2 刪掉 `gate=` 之後，所有傳 `gate=` 的測試會一起壞掉，所以 7.2 到 7.5 之間允許紅燈，7.5 結束時要全綠。其餘照共同約定：機械改動規則、兩種資料庫、`test_size_limits.py`。

- [x] 7.1 執行時測試（新增測試，先紅燈）
  - 在 `backend/tests/integration/account/test_account_write_gate_runtime.py` 新增下列測試，兩種資料庫都跑：
    - 18 個 service 各以 `gate=` 建構都丟 `TypeError`，以參數化列出全部 18 個類別名。
    - 不傳 `gate=` 時，`service._gate` 的型別恰為 `AccountWriteGate`（同步的兩個 service 是 `SyncAccountWriteGate`），而且綁在傳入的那個 session。
    - 對四個類別定義子類別，都丟 `TypeError`。
    - 在入口實例上指派 `enter`、在列鎖實例上指派 `acquire`，都丟 `AttributeError`。
    - 以包住真 session 的代理物件、以 `AsyncSession`／`Session` 的子類別實例建立列鎖或入口，都丟 `RuntimeError("account_lock_untrusted_session")`，而且沒有送出任何語句。
    - 以 fixture 正式取得的 session 建立時照常簽發。
  - 驗證：兩種資料庫各跑這個檔；紅燈的原因是 service 仍收 `gate=`、類別可以繼承、列鎖不檢查 session 型別。[@backend-developer]
  - 已落地的紀錄：測試放在新檔 `backend/tests/integration/account/test_account_write_gate_seams.py`（加進 runtime 檔會超過 B11 的 400 行）。18 個 service 的 `TypeError` 案例以 `inspect.signature` 為每個必填參數補一個哨兵物件、只多傳 `gate=`，所以丟 `TypeError` 只會是因為 `gate`。
- [x] 7.2 18 個 service 的建構子
  - 下列 `backend/app/modules/account/service/` 檔裡的 service 刪掉 `gate` 參數，改收 `pause: AsyncLockPause | None = None`（同步的兩個用 `SyncLockPause`），在 `__init__` 一律 `self._gate = AccountWriteGate(db, pause=pause)`：
    - `profile.py`、`notification_preferences.py`、`email_change.py`、`email_change_verification.py`
    - `google.py`（`GoogleLoginService`）、`google_link.py`、`google_change.py`
    - `login.py`、`password_change.py`、`password_reset.py`、`password_link.py`
    - `registration.py`、`session.py`
    - `user_admin.py`、`user_deletion.py`、`user_invitation.py`
    - `avatar_reclaim.py`、`avatar_orphan_sweep.py`
  - 每個 `self._gate.enter(...)` 的 `requirement` 都是同一檔裡寫出的 `AccountRequirement(...)`，逐一核對。
  - 依賴工廠與 `tasks.py` 不改，因為正式程式原本就不傳 `gate=`。
  - 驗證：`cd backend && uv run mypy --strict app`；`grep -rnE "\bgate=" backend/app` 只出現在兩個入口類別自己的檔裡（若有），其餘為 0。[@backend-developer]
  - 已落地的紀錄：`AsyncLockPause`、`SyncLockPause` 由 `service/account_gate.py` 再匯出，service 從入口模組取型別，不 import `repository/account_lock.py`（import 契約維持 14 條）。逐一核對：每個 `self._gate.enter(...)` 的 `requirement` 都是同一檔寫出的 `AccountRequirement(...)`，或同一個方法裡在前一兩行建好的區域變數。
- [x] 7.3 入口與列鎖加固
  - `service/account_gate.py`：
    - `AccountWriteGate`、`SyncAccountWriteGate` 加 `__init_subclass__`（一律丟 `TypeError`）與 `__slots__`。
    - `check_requirement` 改回模組私有（`_check_requirement`）。
  - `repository/account_lock.py`：
    - `AccountRowLock`、`SyncAccountRowLock` 同樣加 `__init_subclass__` 與 `__slots__`。
    - 在 `AccountRowLock.__init__`／`SyncAccountRowLock.__init__` 要求 `type(session) is AsyncSession`／`type(session) is Session`，否則丟 `RuntimeError("account_lock_untrusted_session")`。入口一建好就失敗，不必等到第一次 `enter`。
  - `backend/app/core/worker_db.py`（共用層，見共同約定的範圍例外）：
    - `WorkerDatabase` 不再保存 `sessionmaker`，只保存這個行程的 engine。
    - `session()` 每次以 `Session(self._engine, expire_on_commit=False)` 建立。原因是同步的 `sessionmaker` 產生的是動態子類別，會被確切型別的檢查拒絕。
    - engine 的建立、跨行程丟棄、`dispose`，以及 `session()` 的 rollback 與 close 都不變。
    - 介面說明照 system-design 補的那一段。
  - `backend/tests/integration/test_worker_session.py` 加一條斷言 `type(session) is Session`，之後有人改回 `sessionmaker` 就在這裡失敗。
  - `docs/diagrams/architecture/backend-modules.mdx` 的「後端基礎建設」節，`worker_db` 那一列依實作校正，留在 7.7 一起做。
  - 驗證：`cd backend && uv run mypy --strict app`；兩種資料庫各跑 `uv run pytest tests/integration/test_worker_session.py tests/integration/test_worker_db.py tests/integration/account/ -k "worker or avatar or write_gate" -m 'not redis'`；7.1 中不需要 service 的那些測試轉綠。[@backend-developer]
  - 已落地的紀錄：`__init_subclass__` 丟的 `TypeError` 訊息是 `account_write_gate_is_final`／`account_row_lock_is_final`。`worker_db.py` 不再保存 `sessionmaker`，`session()` 每次 `Session(self._engine_for_this_process(), expire_on_commit=False)`；`test_worker_session.py` 新增 `test_a_worker_session_is_exactly_a_session`。
- [x] 7.4 測試改經 service 傳 `pause`，五個單元測試檔移到整合測試（sd 同節「沒有資料庫的單元測試」表）
  - **整合測試傳 `gate=` 的地方改成經 service 的 `pause=` 傳入**，屬於機械改動，斷言不變：暫停替身沿用 6.11 的對照表，只是交給 service 而不是入口。涉及的檔：
    - `backend/tests/integration/account/` 下：`test_email_change_lock_order.py`、`test_email_change_resend_after_deactivation.py`、`test_email_change_verification_interleaving.py`、`test_notification_preferences_after_deactivation.py`、`test_password_link_lock_order.py`、`test_profile_write_after_deletion.py`、`test_self_service_after_deletion.py`（含 `SessionService(db, …, pause=…)` 的延續那段）、`test_user_account_status_concurrency.py`、`test_user_delete_concurrency.py`
    - `backend/tests/support/avatar_sweeps.py`：改成 `AvatarOrphanSweepService(db, listing=…, pause=pause(db))` 與 `AvatarReclaimService(…, pause=…)`，不再自己建入口。
  - **五個單元測試檔移到 `backend/tests/integration/account/`**（`git mv`，檔名不變；撞名時改名並記錄，見下）：
    - 假 session 換成既有 fixture 的真 session，兩種資料庫都跑。
    - repository 替身仍可經建構子傳入，只有入口與列鎖是真的。
    - 移動的檔：
      - `test_password_reset_service.py`、`test_password_link_service.py`：呼叫順序裡的 `"lock"` 改由 `pause` 在 `before_target` 記錄，`"get_by_id"` 從期望的序列中拿掉。**這是有意的斷言改動**，理由是重讀已在列鎖裡，不再是替身的呼叫（sd 同表），要寫進 PR 說明；除此之外，期望值與比較運算子不變。
        - 已落地的紀錄：`test_password_reset_service.py` 已拿掉 `"get_by_id"`。`test_password_link_service.py` 移過去時，和整合測試裡既有的同名檔撞名，所以改名為 `backend/tests/integration/account/test_password_link_service_order.py`，PR 說明要寫明這次改名。
      - `test_password_reset_router.py` 改由 7.4b 處理，不照這裡的做法移。
      - `test_avatar_reclaim_service.py`、`test_avatar_orphan_sweep_service.py`：改用 worker 的 sync session，拿掉 `SyncGateDouble`，斷言不變。
  - **拆開 `backend/tests/unit/account/test_locked_account.py`**：
    - 不需要簽發的留在原檔：手建 `LockedAccount` 丟 `ForgedAccountLockError`、`ensure_held` 先驗偽造再驗過期、建構後不能改屬性、四個類別不能繼承。
    - 需要真簽發的過期判斷移到 `test_account_write_gate_runtime.py`。
    - 刪掉「正式 repository 拒絕 `StandIn`」那一個測試，因為 `StandIn` 不再存在。這也是有意的改動，已落地，PR 說明要寫明。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/ tests/unit/account/ -m 'not redis'`；`uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
  - 已落地的紀錄：
    - 真 session 的 `commit`／`rollback` 以 `vars(session).update(...)` 包一層記錄再呼叫原本的方法，實例型別仍是 `AsyncSession`／`Session`。帳號改成真的資料列（`add_user`、直接存進的 `User`，或回收測試一次插入 1001 個擁有者）。
    - `test_password_reset_service.py` 的 `get_by_email` 替身會 `refresh` 帳號，因為 rollback 會讓那份物件過期；`test_password_link_service_order.py` 的 rollback 之後同樣重讀帳號。這兩處只是讓替身照真 repository 的行為讀資料，不是斷言改動。
    - `test_password_link_service_order.py` 的期望序列原本就沒有 `"lock"` 與 `"get_by_id"`，斷言不變。
    - `test_avatar_reclaim_service.py` 的 `_ReclaimRepositoryStandIn` 改名為 `_ReclaimRepositoryDouble`，讓 7.5 的 `StandIn` grep 為 0。
    - `test_locked_account.py` 留下的部分補了「手建 `LockedAccount` 丟 `ForgedAccountLockError`」與「四個類別不能繼承」兩個案例；過期判斷改名為 `test_ensure_held_reports_a_minted_value_as_stale_once_its_transaction_ends`，放進 runtime 檔，經真入口簽發。
- [x] 7.4b 其餘三個建在假 session 上的測試，移到整合測試（sd §worker 的 session 與其餘測試的搬遷 第 2、3 點）
  - `backend/tests/unit/account/test_registration_service.py` 整檔移到 `backend/tests/integration/account/test_registration_service.py`，兩種資料庫都跑。
    - 驗證連結的案例改用真的 `UserRepository`。
    - 原本對呼叫紀錄的斷言，`users.add` 與重讀的呼叫，改成直接檢查資料：帳號列確實建立、這一台的登入狀態列確實建立。期望的結果（建了哪個帳號、登入狀態屬於誰）不變。
    - **這是有意的斷言改動**，因為重讀已在列鎖裡、新增帳號走真的 repository，不再有可記錄的替身呼叫。要寫進 PR 說明。
  - `backend/tests/unit/account/test_google_flow_clock.py` 拆開：
    - 只測 `GoogleOidcFlow` 的兩個測試留在原檔。
    - 要建 `GoogleLoginService` 的兩個測試移到新檔 `backend/tests/integration/account/test_google_login_clock.py`，兩種資料庫都跑，斷言不變。
  - `backend/tests/unit/account/test_password_reset_router.py` 移成 `backend/tests/integration/account/test_password_reset_request_after_response.py`：
    - 用真的 `create_app`、service、入口、資料庫與 `MailService`，不用 `dependency_overrides`。
    - 時序只在第三方套件的邊界觀察，各包一層記錄：SQLAlchemy 的 commit listener、ASGI 的 `send`、`starlette.background.BackgroundTask.__call__`、kombu 的 `Producer.publish`。
    - 斷言不變，不加 `nosemgrep`。
    - 這個檔要通過 CI `semgrep` job 的 `test-boundaries.yml` 那條指令。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/account/test_registration_service.py tests/integration/account/test_google_login_clock.py tests/integration/account/test_password_reset_request_after_response.py tests/unit/account/test_google_flow_clock.py tests/unit/test_size_limits.py`；另跑 `semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/`。[@backend-developer]
  - 已落地的紀錄：
    - `test_registration_service.py` 只測 `submit`，沒有驗證連結的案例，`submit` 也不經入口，所以沒有 `users.add` 或重讀的呼叫紀錄要改。搬過去只把 session 換成真的（`commit`／`rollback` 照樣記進呼叫紀錄），其餘替身不變，**斷言全部不變**；上面「有意的斷言改動」一條因此沒有發生。這和計畫的描述不同，PR 說明要寫明。
    - `test_google_login_clock.py` 的 `_flow` 只留 `google=True` 這一種（兩個 service 測試都用它），斷言不變。
    - `test_password_reset_request_after_response.py`：commit 以 `event.listen(Session, "after_commit", …)` 記錄；建帳號那一次 commit 前後暫時拿掉 listener，不算進紀錄。`kombu.Producer.publish` 換成只記錄、不送出的版本（和 `PublishSpy` 相同的做法），`BackgroundTask.__call__` 記下 `deliver` 與它的參數後呼叫原本的方法。舊的單元測試檔已刪除。斷言不變，沒有 `nosemgrep`，`test-boundaries.yml` 的 semgrep 指令 0 findings。
- [x] 7.5 刪除測試替身
  - `backend/tests/support/locked.py` 刪掉 `GateDouble`、`SyncGateDouble`、`StandIn`，保留 `locked(db, user)`（經真入口）與 `pause_once`，模組 docstring 同步。
  - 驗證：`grep -rnE "GateDouble|StandIn" backend/` 為 0；`grep -rnE "\bgate=" backend/tests` 為 0（7.1 的 `TypeError` 參數化測試除外）；後端全套測試在兩種資料庫全綠。[@backend-developer]
- [x] 7.6 靜態規則 G6（sd 同節 G6 一段）
  - **D12 後續之三更正**（不改本 task 的勾選）：下面「在宣告它們的 `__init__` 以外指派 `._gate`、`._lock`」允許任何 `__init__`，已被第 8 組 8.4 收窄成只有 18 個 service 與兩個入口自己類別本體的 `__init__`，並加上擋子類別的檢查。
  - 在 `backend/tests/support/account_write_gate_check.py` 新增 G6（必要時拆一個 `account_write_gate_seams.py`，以守住 B11）。
  - 已落地的紀錄：7.1 的執行時測試為了守住 B11，已另外拆出 `backend/tests/integration/account/test_account_write_gate_seams.py`（service 不收入口、四個類別不能繼承、session 型別的案例）。這和 G6 的檢查器檔不同，PR 說明要列出。掃描範圍是 `backend/app/`，不含 `tests/`。G6 擋：
    - 任何呼叫傳 `gate=`、`lock=`、`pause=`、`hasher=`（`ReauthLimitService` 例外）或 sd 參數盤點表裡寫入用 repository 的參數名（`users`、`managed`、`tokens`、`email_changes`、`requests`、`preferences`、`avatar_reclaims`、`deletion_requests`、`changes`、`refresh_tokens`、兩個每日工作的 `repository`）。只看關鍵字名稱，所以用別名呼叫也擋得到。
    - 帳號 service 的建構呼叫裡出現 `**` 展開。
    - 在宣告它們的 `__init__` 以外指派 `._gate`、`._lock`。
    - 對四個不可繼承類別指派屬性或 `setattr`。
  - 先寫測試，改 `backend/tests/unit/test_account_write_gate.py`、`backend/tests/unit/test_account_write_gate_bypasses.py`：
    - 上述每一種寫法各一個違規樣本，含別名 `G = AccountWriteGate; ProfileService(db, gate=G(db))`、`AccountWriteGate.enter = f`、`service._gate = x`。
    - 正向樣本：`ReauthLimitService(..., hasher=...)` 與 `__init__` 裡的 `self._gate = AccountWriteGate(db, pause=pause)`，都是零違規。
    - 真實的 `backend/app/` 零違規。
    - 檔頭 R8「放過的寫法」補上 G6 看不到的寫法：動態取名、`getattr`／`setattr` 以變數當名稱。
  - 驗證：`cd backend && uv run pytest tests/unit/test_account_write_gate.py tests/unit/test_account_write_gate_bypasses.py tests/unit/test_size_limits.py`。[@backend-developer]
  - 已落地的紀錄：
    - G6 寫在新檔 `backend/tests/support/account_write_gate_seams.py`（`g6_findings`），`check()` 對它檢查的檔案也跑 G6，另加 `check_seams(paths)` 讀整個 `backend/app/`。允許的寫法有兩種：`__init__` 以 `pause=pause` 轉交自己的 `pause` 參數（service 建入口、入口建列鎖），以及 `SEAM_EXEMPTIONS` 逐項寫理由的例外。
    - `SEAM_EXEMPTIONS` 有兩項：`ReauthLimitService` 的 `hasher=`（計畫原本就列為例外），以及 `service/user_directory.py` 建 `AccountChangeData(changes=…)`：那是回應 schema 的欄位，不是 service 的 repository 參數，只看關鍵字名稱會誤判。
    - **有意的測試改動**：6.13 新增的正向樣本 `test_a_pause_hook_passed_to_the_gate_is_not_reported`（一般程式傳 `pause=` 為零違規）改名為 `test_a_pause_hook_passed_to_the_gate_is_reported_only_as_a_seam`，斷言由 `== []` 改成規則集合 `== {"G6"}`。G6 讓正式程式傳 `pause=` 變成違規，G5 仍不報它。PR 說明要寫明。
    - 檢查器檔頭「放過的寫法」原本的 `pause=` 一條拿掉（G6 已擋），改寫 G6 看不到的寫法：以變數當名稱的 `getattr`／`setattr`、`exec`／`eval`，以及不是單純指派取得的類別別名。
- [x] 7.7 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（D11）
  - §帳號寫入入口 依實作校正：service 自己建入口、四個類別不能繼承、列鎖只認確切 session、G6、`check_requirement` 回到私有、測試替身已刪。
  - 「後端基礎建設」節的 `worker_db`：`WorkerDatabase.session()` 直接建 `Session`，並註明原因是確切型別檢查。
  - §決策紀錄 **只新增一列**「已落地並依實作校正」，對應同日的規劃列；較早的列一律不動。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
  - 已落地的紀錄：正文的 `check_requirement` 改成模組私有的 `_check_requirement`（模組表、§前提、§持有的憑據、Class Diagram），「放過的寫法」拿掉 `pause` 一條、補 G6 看不到的寫法，G6 一段補 `__init__` 轉交 `pause=pause` 與 `SEAM_EXEMPTIONS`，規則實作的檔案列表補 `account_write_gate_seams.py` 與 `check_seams`。§後端基礎建設 的 `WorkerDatabase` 段落 sd 已寫成直接建 `Session`，與實作一致，不必再改。決策紀錄只新增一列，同時對應同日的兩列規劃列（service 不收入口、worker 的 session），較早的列都不動。
- [x] 7.8 B16 同步 D12 的後續之二
  - `docs/development/rules/backend-agent-rules.mdx` 的 B16 補上：service 不收入口，前提只寫在 `enter` 那一行；四個類別不能繼承；列鎖只認確切 session。
  - 檢查方式加 G6；「檢查放過的寫法」補 G6 看不到的寫法；§決策紀錄 補一列。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@technical-writer]
- [x] 7.9 收尾
  - 跑共同約定的後端全套檢查七項，兩種資料庫都跑，PostgreSQL 0 skipped。本組不改 API，第 6、7 項要沒有差異。
  - 另跑 semgrep，指令同 CI 的 `semgrep` job（`.github/workflows/ci.yml`）。
  - `grep -rnE "\bgate=" backend/app` 除了入口類別本身以外為 0；`grep -rnE "GateDouble|StandIn" backend/` 為 0；`grep -rn "check_requirement" backend/tests` 為 0。[@backend-developer]
  - 已落地的紀錄：`grep -rnE "(^|[^A-Za-z_])gate=" backend/tests` 剩下的都是刻意的：7.1 的 `TypeError` 參數化測試、G6 的違規樣本，以及檢查器說明文字。

## 8. 帳號 service 不可繼承，入口綁定一次（決議 12 的後續之三）

依據：system-design §service 自己建入口，不收外來的入口（「帳號 service 也不可繼承，`_gate` 綁定後不能換」、G6 一段、「目前繼承這 18 個 service 的類別」表）；design「D12 的後續之三」；spec `backend-code-boundaries` 的四個 Scenario：「帳號 service 不能被繼承」「service 的入口與入口的列鎖綁定後不能再換」「會建入口的 service 都在名單上且不可繼承」「繼承帳號 service 的類別在 app 與 tests 都被回報」，以及修改過的「傳替換協作者的參數或事後改入口時檢查失敗」。

8.2 一套上裝飾器，測試裡繼承 service 的替身就會在 import 時失敗，所以 8.2 與 8.3 之間允許紅燈，8.3 結束時要全綠。其餘照共同約定：機械改動規則、兩種資料庫、`test_size_limits.py`。

- [x] 8.1 執行時與發現式測試（新增測試，先紅燈）
  - 在 `backend/tests/integration/account/test_account_write_gate_seams.py` 新增下列測試，兩種資料庫都跑：
    - 18 個 service 參數化：定義子類別丟 `TypeError`，訊息含 `account_service_is_final`。
    - 建好的 service 再指派 `_gate`，丟 `AttributeError("account_gate_already_bound")`，原本的入口不變。
    - 兩個入口建好後再指派 `_lock` 丟 `AttributeError`。
  - 新增發現式測試，可放同檔，或為守 B11 另開 `backend/tests/integration/account/test_account_service_discovery.py`：
    - 匯入 `app/modules/account/service/` 底下每個模組，以 `ast` 找出所有在 `__init__` 指派 `self._gate` 的類別。
    - 斷言找到的集合恰等於 18 個 service 的名單，名單只寫在測試裡。
    - 對每一個，執行時都斷言：不能定義子類別、不能重新綁定 `_gate`。
  - 驗證：兩種資料庫各跑這些檔，紅燈原因是 service 仍可繼承、`_gate` 可重新指派。[@backend-developer]
  - 已落地的紀錄：發現式測試另開 `backend/tests/integration/account/test_account_service_discovery.py`；名單只寫在這個檔裡。
- [x] 8.2 `@sealed_service` 與 18 個 service、入口的 `_lock`
  - `backend/app/modules/account/service/account_gate.py` 新增類別裝飾器 `sealed_service`，同時套上 `typing.final`：
    - 設 `__init_subclass__`，一律丟 `TypeError("account_service_is_final")`。
    - 設 `__setattr__`：`_gate` 有值之後再指派，丟 `AttributeError("account_gate_already_bound")`；其他屬性照常。
  - 在 7.2 列的 18 個 service 類別上都套 `@sealed_service`。
  - 兩個入口加上同一種 `__setattr__`，讓 `_lock` 只能在建構時指派一次。
  - 驗證：`cd backend && uv run mypy --strict app`（`typing.final` 讓 mypy 也擋子類別）；8.1 中不需要測試替身的那些測試轉綠。[@backend-developer]
  - 已落地的紀錄：
    - mypy 只認字面上的 `@final`，所以 18 個類別都寫 `@final` 與 `@sealed_service` 兩個裝飾器；`sealed_service` 自己也會呼叫 `typing.final`。
    - `sealed_service` 以 `type.__setattr__` 掛上 `__init_subclass__` 與 `__setattr__`，綁定檢查之外的指派交回類別原本的 `__setattr__`，不直接指名 `object.__setattr__`（G5 擋它）。
    - 入口第二次指派 `_lock` 時丟的訊息是 `account_gate_lock_already_bound`。
- [x] 8.3 測試替身改寫（機械改動，斷言不變；sd「目前繼承這 18 個 service 的類別」表）
  - 新增 `backend/tests/support/sessions.py` 的 `FailingRevocation`：
    - 建構時收一個真的 `SessionService` 與要丟的錯。
    - `revoke_all` 丟那個錯，其餘屬性以 `__getattr__` 轉給真的那一個。
    - 用 `cast(SessionService, …)` 交給 `sessions=`。
  - 逐檔改寫：

    | 檔                                                                          | 原本的子類別                                   | 改成                                                                                                                         |
    | :-------------------------------------------------------------------------- | :--------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
    | `backend/tests/unit/account/test_google_link_router.py:39`                  | `RefusingLinks(GoogleLinkService)`             | 不繼承的普通類別，只實作 `complete`；交給 `dependency_overrides` 時用 `cast(GoogleLinkService, …)`                           |
    | `backend/tests/unit/account/test_google_change_router.py:40`                | `RefusingChanges(GoogleAccountChangeService)`  | 同上，用 `cast(GoogleAccountChangeService, …)`                                                                               |
    | `backend/tests/unit/account/test_google_change_router.py:122`               | `NotifyingChanges(GoogleAccountChangeService)` | 同上，實作 `complete` 與 `notify`                                                                                            |
    | `backend/tests/integration/account/test_password_link_service.py:54`        | `FailingSessions(SessionService)`              | `FailingRevocation(real, <原本丟的錯>)`                                                                                      |
    | `backend/tests/integration/account/test_google_change_failures.py:388`      | `FailingSessions(SessionService)`              | 同上                                                                                                                         |
    | `backend/tests/integration/account/test_password_change_atomicity.py:53`    | `FailingSessions(SessionService)`              | 同上                                                                                                                         |
    | `backend/tests/integration/account/test_email_change_cancellation.py:73`    | `FailingSessions(SessionService)`              | 同上                                                                                                                         |
    | `backend/tests/integration/account/test_email_change_atomicity.py:39`       | `RevocationFails(SessionService)`              | `FailingRevocation(real, RuntimeError("revoke_all failed"))`                                                                 |
    | `backend/tests/integration/account/test_self_service_after_deletion.py:235` | `PausingSessions(SessionService)`              | 函式 `_pausing_sessions(db, pause) -> SessionService`，回傳 `SessionService(db, codec=…, csrf_key=…, pause=_pausing(pause))` |

  - 失敗注入的位置（`revoke_all`）、時機與錯誤型別都不變；這些檔的 `assert` 行不變。
  - 用 `grep -rnE "class \w+\((ProfileService|NotificationPreferenceService|EmailChangeService|EmailChangeVerificationService|GoogleLoginService|GoogleLinkService|GoogleAccountChangeService|PasswordLoginService|PasswordChangeService|PasswordResetService|PasswordLinkService|RegistrationService|SessionService|UserAdminService|UserDeletionService|UserInvitationService|AvatarReclaimService|AvatarOrphanSweepService)\)" backend/` 確認為 0。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/ -m 'not redis'`，全綠；`uv run pytest tests/unit/test_size_limits.py`。[@backend-developer]
  - 已落地的紀錄：
    - `FailingRevocation(real, error, failing=("revoke_all",))` 多收一個 `failing`，列出要失敗的方法。原本的子類別並不都只覆寫 `revoke_all`：`test_email_change_cancellation.py` 讓 `revoke_all` 與 `revoke_others` 都失敗，`test_password_change_atomicity.py` 只讓 `revoke_others` 失敗。照原本的位置注入，斷言不變。
    - 原本以類別當工廠傳入的地方（三個檔的 `_sessions(db, cls)`，以及 `tests/support/google_link.py` 的 `direct_change(..., sessions=)`）改收 `Callable[..., SessionService]`。各檔的 `FailingSessions` 改成函式 `_failing_sessions(db, **kwargs)`，回傳 `cast(SessionService, FailingRevocation(...))`。
    - `test_google_change_router.py` 的 `make_client` 改收 `object`，在 `dependency_overrides` 那一行 `cast(GoogleAccountChangeService, …)`。
- [x] 8.4 G6 收窄並擋子類別（sd §架構測試的規則 G6）
  - 改 `backend/tests/support/account_write_gate_check.py` 與 7.6 拆出的 G6 檢查器檔：
    - 只有 18 個 service 與兩個入口自己類別本體裡的 `__init__`，可以指派 `self._gate`／`self._lock`。以 `ClassDef` 名稱加所在的完整路徑判斷：子類別的 `__init__`、同名但不同路徑的類別、其他類別都不算。
    - 新增擋 `setattr(x, "_gate", …)`、`setattr(x, "_lock", …)`、`object.__setattr__(x, "_gate"|"_lock", …)`。
    - 新增掃描 `tests/`，擋在 `app/` 或 `tests/` 定義繼承 18 個 service 之一的類別，含以別名或 `import … as` 繼承。這一項在 `tests/` 也生效；G6 其他項仍只掃 `app/`。
    - 檔頭 R8「放過的寫法」補上：改 `vars(service)`、`__dict__`。
  - 先寫測試，改 `backend/tests/unit/test_account_write_gate.py`、`backend/tests/unit/test_account_write_gate_bypasses.py`。
    - 違規樣本，每個都要回報 G6：
      - 子類別先 `super().__init__()` 再指派 `self._gate`。
      - 另一個路徑的同名類別在 `__init__` 指派 `self._gate`。
      - `setattr(service, "_gate", x)`、`object.__setattr__(gate, "_lock", x)`。
      - `tests/` 裡的 `class X(SessionService)`，以及以別名繼承。
    - 正向樣本，都是零違規：18 個 service 自己的 `__init__` 指派、兩個入口自己的 `__init__` 指派。
    - 真實的 `backend/app/` 與 `backend/tests/` 零違規。
  - 驗證：`cd backend && uv run pytest tests/unit/test_account_write_gate.py tests/unit/test_account_write_gate_bypasses.py tests/unit/test_size_limits.py`。[@backend-developer]
  - 已落地的紀錄：
    - **範圍決定（協調者裁定）**：「在擁有者的 `__init__` 以外指派」對 `_lock` 只檢查 `app/modules/account/`。理由：入口在這裡，執行時的 `__setattr__` 已經讓入口的 `_lock` 只能綁定一次；`app/core/worker_db.py` 與 `app/core/upload_storage.py` 的類別在自己的 `__init__` 綁自己的 threading `_lock`，照字面全 app 檢查會誤報，`app/core` 不改。`_gate` 的指派檢查仍是全 app；`setattr`／`delattr`／`object.__setattr__` 指名 `_gate` 或 `_lock` 的檢查，兩個名字都是全 app。`g6_findings` 多收 `account_root`（預設帳號模組），讓單元測試把樣本放在暫存目錄裡也能驗這一項。
    - 新增正向樣本：帳號模組以外、像 `app/core` 那樣在自己的 `__init__` 綁 `self._lock = Lock()` 的類別，零違規。原本 7.6 的 `gate-lock-replaced` 違規樣本（`gate._lock = x`）改成指定 `account_root` 的獨立測試，仍回報。
    - **有意的測試改動**：7.6 的正向樣本 `service-builds-its-gate`（未列名的 `class S` 在 `__init__` 指派 `self._gate`）不再是允許的寫法，移到違規樣本，名稱改為 `unlisted-class-binds-a-gate`。8.4 起只有擁有者自己的 `__init__` 可以綁定。PR 說明要寫明。
    - 8.3 的偏離一併記在這裡：`FailingRevocation(real, error, failing=("revoke_all",))` 多收 `failing`，因為原本的子類別不都只覆寫 `revoke_all`（`test_email_change_cancellation.py` 是 `revoke_all` 與 `revoke_others`，`test_password_change_atomicity.py` 只有 `revoke_others`），照原本的位置注入，斷言不變。
    - G6 的測試為守 B11 拆到新檔 `backend/tests/unit/test_account_write_gate_seam_checks.py`（7.6 與 8.4 的樣本都在這裡），`test_account_write_gate_bypasses.py` 留 G1–G5 的樣本。
- [x] 8.5 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（D11）
  - §帳號寫入入口 依實作校正：`@sealed_service`、`typing.final`、`account_service_is_final`、`account_gate_already_bound`、入口的 `_lock` 只能綁定一次、G6 收窄與擋子類別、發現式測試。
  - §決策紀錄 **只新增一列**「已落地並依實作校正」，較早的列一律不動。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@backend-developer]
- [x] 8.6 B16 同步 D12 的後續之三
  - `docs/development/rules/backend-agent-rules.mdx` 的 B16 補上：18 個 service 不可繼承、`_gate` 與 `_lock` 只能綁定一次、G6 收窄並擋子類別，以及新的「放過的寫法」（`vars()`／`__dict__`）。§決策紀錄 補一列。
  - 驗證：`pnpm check:specs` 與 `node scripts/check-citations.mjs --strict` 通過。[@technical-writer]
- [x] 8.7 收尾
  - 跑共同約定的後端全套檢查七項，兩種資料庫都跑，PostgreSQL 0 skipped。本組不改 API，第 6、7 項要沒有差異。
  - 跑 CI `semgrep` job 的三個步驟（`.github/workflows/ci.yml`）：
    - `semgrep --test .semgrep/`
    - `semgrep scan --error --config .semgrep/label-suite.yml --config .semgrep/label-suite-token-shape.test.yml backend/ frontend`
    - `semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/`
  - 8.3 的子類別 grep 為 0；`grep -rn "@sealed_service" backend/app/modules/account/service` 恰為 18 處。[@backend-developer]
  - 已落地的紀錄：8.4 的子類別違規樣本是字串，原本字面含 `class X(SessionService)`，會被這條 grep 命中。樣本改以 `SERVICE = "SessionService"` 組字串，檢查內容不變，grep 只看真正的類別定義，結果為 0。

- [x] 8.8 入口與列鎖不能刪除，也不能被類別屬性遮住（Codex 第六次審查；維護者裁定 13：修這一輪後劃定信任邊界）
  - 依據：Codex 第六次審查（c0072ee3）找到 `type.__setattr__(ProfileService, "_gate", weaker)` 之後 `object.__delattr__(service, "_gate")`，`service._gate` 就解析到類別屬性，執行時與 G6 都沒擋。維護者裁定 13：這一輪修掉，之後劃定信任邊界，更深的反射手法交給審查。
  - 執行時（先寫測試，`backend/tests/integration/account/test_account_write_gate_seams.py`，兩種資料庫）：
    - `sealed_service` 另掛 `__delattr__`：刪除 `_gate` 丟 `AttributeError("account_gate_not_removable")`（選新訊息，和「重新綁定」分開），其他屬性照常刪。
    - 兩個入口的 `__delattr__`：刪除 `_lock` 丟 `AttributeError("account_gate_lock_not_removable")`。
    - 讓實例的 `_gate` 一定勝過類別屬性：選最簡單的做法，裝飾時類別本身定義 `_gate` 就丟 `TypeError("account_gate_class_attribute")`；不寫 `__getattribute__`，因為刪除已經擋下。執行時擋不了直接呼叫 `type.__setattr__` 事後在類別上放 `_gate` 再以 `object.__delattr__` 刪實例的，這一段由 G6 擋。
  - G6（先寫測試，`backend/tests/unit/test_account_write_gate_seam_checks.py`）：全 `app/` 擋 `type.__setattr__`／`type.__delattr__`／`object.__delattr__` 帶字面 `"_gate"`、`"_lock"`；`del x._gate` 全 `app/` 擋，`del x._lock` 照 8.4 的範圍只在 `app/modules/account/` 擋。Codex 的兩步寫法列為違規樣本。
  - 文件：`backend-modules.mdx` 新增一列決策紀錄、較早的列不動，正文補三個訊息與 G6 新項；B16 裡發現式測試的路徑改正為 `backend/tests/integration/account/test_account_service_discovery.py`。
  - **接下來由 technical-writer 同步 B16 的「只靠審查」清單**（信任邊界之外的反射手法）。
  - 驗證：後端全套檢查七項兩種資料庫（PostgreSQL 0 skipped）、CI `semgrep` job 的三個步驟。[@backend-developer]

## Workflow follow-up

- 全部 task 完成且工作區乾淨後，交由 code-reviewer 審查（Codex，`codex exec`）；修正由實作角色另開 commit。
- acceptance-verifier 對照四份 spec delta 的每個 Scenario 驗收，寫 `acceptance.md`。本 change 不涵蓋 `docs/specs/` 驗收列，「規格頁驗收標準覆蓋」表寫不適用並附原因。
- ops 歸檔（合併之前，與程式同一張 PR）。模組索引沒有已知異動。
