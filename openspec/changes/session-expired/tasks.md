# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（D1～D6）與 [system-design.md](./system-design.md)（下稱 sd），cookie 的時間看 [api-contract.md](./api-contract.md)。sd 與 D4 不同的地方以 D4 為準。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                                                                                                                                                              | 什麼時候開始          |
| :--- | :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------- |
| 後端 | 1      | `backend/app/core/cookies.py`、`backend/app/modules/account/service/retention.py`、`backend/tests/` 的五個檔案、`backend-modules.mdx`、`data-table-dictionary.mdx`、`docs/development/architecture.mdx`                                                               | 馬上                  |
| 前端 | 2 到 4 | `frontend/src/api/`（`generated/` 除外）、`frontend/src/features/auth/`、`task-new/use-task-creation-options.ts`、`features/admin/` 的四個讀取、`frontend/src/app/` 的測試檔、`e2e/account/`、`e2e/shared/accounts.ts`、`scenario-ledger.json`、`frontend-routes.mdx` | 馬上；4 等 1 完成之後 |

兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。

- **不碰**（#778）：`frontend/src/components/answer-controls/`、`frontend/src/features/annotation/annotation-workspace/`、`task-new/label-config/`、`backend/app/modules/dataset/`、`backend/app/modules/task/`。`frontend/src/app/`、`frontend/src/lib/` 只加測試，不改程式。
- **TDD**：先寫測試，看過它因為行為還沒做而失敗。sd §測試 標「守著」的除外。新的單元與畫面測試不帶驗收編號。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- 每個群組完成、檢查全綠才提交。

## 1. 後端：過期的憑證多留 30 天

- [ ] 1.1 `backend/app/core/cookies.py` 加 `ENDED_SESSION_GRACE`，`set_session` 讓 `__Host-ls_rt` 與 `__Host-ls_csrf` 多留 30 天，`__Host-ls_at` 不變（D5）。先改 `backend/tests/unit/test_cookies.py`；`backend/tests/support/browser.py` 記下每個 cookie 的 `Max-Age` 並加前進時間的方法；`backend/tests/integration/account/test_session_refresh.py` 加 login-session「逾時的人回來時平台說得出已過期」「多留的時間過了就只剩需要登入」「逾時之後別的帳號登入就蓋掉舊的憑證」，加滿 90 天與過期後登出不記成登出，並改「延長不會越過絕對上限」。驗證：以上檔案在 SQLite 與 PostgreSQL（`TEST_DATABASE_URL`）兩輪都通過 [@backend-developer]
- [ ] 1.2 `backend/app/modules/account/service/retention.py` 的 `token_grace_after_natural_end` 取同一個常數。先改 `backend/tests/unit/account/test_retention_policy.py` 與 `backend/tests/integration/account/test_account_retention_temporary.py`：account-retention「自然到期滿三十天後才清除延續憑證」，含 29 天那一段延續回 `ACCOUNT_SESSION_EXPIRED`。驗證：以上檔案兩輪都通過 [@backend-developer]
- [ ] 1.3 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/data-table-dictionary.mdx`、`docs/development/architecture.mdx`，拿掉這次的「規劃，待實作後校正」。驗證：`pnpm check:specs && pnpm check:er` 通過，三份都搜不到 `session-expired` 旁的「規劃」 [@backend-developer]
- [ ] 1.4 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：`pnpm api:sync` 之後 `git diff` 沒有差異。驗證：後端檢查與 `cd backend && uv run pytest tests/unit tests/integration/account` 通過 [@backend-developer]

## 2. 前端：記住原因，還不改請求的行為

完成後，已經會自己再問登入狀態的頁面，登入頁就有說明。

- [ ] 2.1 新增 `frontend/src/api/session-end.ts`；`session-watch.ts` 加 `knownSession`、`leaveSession`、`isLeaving`、`sessionStands`、`mayHandOver`、`isUnanswered`，`watchSessionWith` 多收 `redrawn`；`session-refresh.ts` 在交出錯誤前記下原因（D2～D4）。先寫 `frontend/src/api/session-end.test.ts`、`session-watch.test.ts`、`session-refresh.test.ts`：兩種原因、第一個留著、三種不記的情形；`mayHandOver` 的還在、結束、換帳號、沒有回應、被取消，以及結束時等 `redrawn`。驗證：三個測試檔通過 [@frontend-developer]
- [ ] 2.2 `frontend/src/features/auth/` 的 `notice.ts`、`session-query.ts`、`use-sign-out.ts`：句子的優先順序、忘掉原因的時機、沒有回應時不動登入狀態（只在 `isUnanswered()` 時）、`watchSession` 的問題與 `redrawn`、登出前 `leaveSession()`，結束時呼叫 `clearListFocus()`。先寫同目錄的 `notice.test.ts`、`session-query.test.ts`、`use-sign-out.test.tsx`：login-session「登出還沒完成時別的請求被拒絕」（別的請求、查登入狀態自己聽到、登出後才回來，三種都要）、「重新登入再登出後不出現前一次的原因」、「已知原因時平台沒有回應也顯示那一句」；同一個帳號時焦點要求還在。守著：`frontend/src/app/app-shell-layout.test.tsx` 的 07-01-S69、S75 不改也通過。驗證：以上測試與前端檢查通過 [@frontend-developer]

## 3. 前端：每一頁都帶去登入頁

- [ ] 3.1 `frontend/src/api/mutator.ts`：`apiFetch` 失敗的那一支先問再交出，含 `409` 用完與寫入重送前 cookie 不見（D1、D3）。先在 `frontend/src/api/session-watch.test.ts` 寫 frontend-api-client 三條新 Requirement 的請求次數與交出的錯誤，讀取與寫入各一；再新增 `frontend/src/app/session-ended.test.tsx`，寫任務詳情（整頁、概覽、設定、成員各一則）、停用成員、上一段的失敗太晚才到、`403`／`404`／`503`／斷線不問、兩次 `409` 的兩則。驗證：兩個測試檔通過，停用成員那一則在拿掉等候 `redrawn` 時會失敗 [@frontend-developer]
- [ ] 3.2 五處讀取只把 `403 PERMISSION_DENIED` 當成失去權限（D6）：`frontend/src/features/task-management/task-new/use-task-creation-options.ts`；`frontend/src/features/admin/` 的 `user-management/use-user-list.ts`、`audit-log/audit-log-sheet.tsx`、`role-settings/use-role-matrix.ts`、`role-settings/role-audit-log-sheet.tsx`。先寫 `task-new/use-task-creation-options.test.tsx`（task-creation 的兩則新 Scenario），以及 `user-management/user-list.test.tsx`、`audit-log/audit-log-read-failed.test.tsx`、`role-settings/role-settings-read.test.tsx`、`role-settings/role-audit-log-sheet.test.tsx` 各一則「`401` 而登入狀態還在，顯示失敗與重試」；`role-settings-read.test.tsx` 現有把 `401` 當成失去權限的那一則改成經過 `apiFetch` 的新行為。驗證：以上測試通過 [@frontend-developer]
- [ ] 3.3 `frontend/src/app/session-ended.test.tsx` 補齊其他頁面：儀表板、任務列表、新增任務的選項與建立、設定的儲存、側欄的任務角色、個人設定、使用者管理、角色設定、標記清單各一則；重新問時 `503` 的新增任務與使用者管理（頁籤與沒送出的內容還在）；login-session「另一個分頁不知道原因」「原因不留在瀏覽器裡」；重新登入再登出沒有句子。這些由 3.1、3.2 的程式滿足，暫時拿掉 `apiFetch` 的那一步確認會失敗，守著的除外。驗證：測試檔通過 [@frontend-developer]
- [ ] 3.4 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉這次的「規劃，待實作後校正」，寫明沒有回應時只有因失敗而重新問的那一次不動登入狀態（D4）。驗證：`pnpm check:specs` 與前端檢查通過 [@frontend-developer]

## 4. 旅程：登入狀態在真正的後端結束

- [ ] 4.1 `e2e/shared/accounts.ts` 加 `revokeSessions(email)` 與 `outliveSignIn(context)`：後者讀出瀏覽器每個 cookie 真正的到期時間，全部往前移「access cookie 剩下的時間加 1 分鐘」，已到期的刪掉、其餘以新的到期時間放回，不寫死哪個 cookie 會留下（sd §測試）。新增 `e2e/account/session-ended.spec.ts` 三則：`[01-05-S06][01-05-S27]` 英文、滿 90 天、任務列表搜尋；`[01-05-S07]` 中文、閒置超過 7 天、重新開啟平台，重新整理後沒有句子；`[01-05-S28]` 英文、撤銷、任務詳情點「設定」，過程中沒有「重試」，重新登入後照常使用。三則都不替換回應。`scenario-ledger.json` 加 01-05-S07，owner 是 `e2e`。驗證：`cd e2e && pnpm exec playwright test account/session-ended.spec.ts account/session-guard.spec.ts` 與 `pnpm check:scenarios` 通過；把後端的 30 天暫時改成 0，逾時的兩則會失敗 [@frontend-developer]
- [ ] 4.2 整合檢查：前端檢查、`pnpm check:specs`、`pnpm exec openspec validate session-expired --strict` 通過；`git diff --name-only origin/main...HEAD` 沒有上面「不碰」的目錄 [@frontend-developer]

## Workflow follow-up

- 歸檔時更新 `docs/specs/01-account/index.mdx` 01-05 那一列的實作進度。
- 收掉 `guarded-read.ts` 與各頁多餘的「`401` 就再問一次」留到 #778 合併之後，寫進它的移交或另開一張單。
