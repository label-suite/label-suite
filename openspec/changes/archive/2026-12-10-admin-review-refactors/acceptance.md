## 驗收：admin-review-refactors

結論：通過

驗收對象：分支 `refactor/admin-review-refactors`，HEAD `cff9a43c`（驗收日 2026-12-10）。這是不改畫面與行為的重構：後端稽核時鐘、兩個稽核抽屜的共用狀態元件、通知型別收斂、規則文件同步。比對基準是改動前 `origin/main`（`177a1bb6`），不是原型。

### Scenario 結果

`role-settings` delta 共 6 條（MODIFIED 一條 Requirement）。

| Scenario                                   | 對應的規格書驗收標準                                 | 證據                                                                                                                                                                                                                                                                                                                                  | 結果 |
| :----------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 稽核事件與矩陣一起完成                     | 06-02-S57（本單無規格頁，追溯 B13，見下表）          | `backend/tests/integration/admin/test_role_matrix_save.py::test_the_audit_record_lands_with_the_matrix` 通過；`uv run pytest tests/integration/admin -q` 為 `174 passed`                                                                                                                                                              | 通過 |
| 稽核差異由伺服器計算                       | 06-02-S58                                            | 同檔 `test_the_audit_difference_is_computed_from_the_stored_rows` 通過（同上 174 passed）                                                                                                                                                                                                                                             | 通過 |
| 失敗或無變更不寫事件                       | 06-02-S60                                            | `test_role_matrix_save_failures.py::test_no_failed_or_unchanged_save_writes_an_audit_record` 與 `test_an_audit_write_failure_rolls_the_whole_save_back` 通過（400、409、500、changed=false 四種）                                                                                                                                     | 通過 |
| 稽核紀錄至少保留一個曆年                   | 06-02-S59                                            | `test_role_matrix_changes.py`（第 194 行，366 天紀錄在每日清除後仍列出）通過，在同一次 174 passed 內                                                                                                                                                                                                                                  | 通過 |
| 同一次儲存的稽核事件與資料列時間一致（新） | backend-agent-rules B13（clarification D6、D4 追溯） | `uv run pytest tests/integration/admin/test_role_matrix_save.py -v` 中 `test_a_save_stamps_the_audit_event_and_the_rows_with_one_time PASSED`：時鐘固定 2020 年，斷言 `audit_events.occurred_at`、被改格 `updated_at`、版本列 `updated_at` 三者相等；差異審查：`role_settings.py` 改為 `AuditRecorder(registry=…, clock=lambda: now)` | 通過 |
| 沒有差異的儲存在固定時鐘下仍不寫事件（新） | 同上                                                 | 同檔 `test_a_save_without_a_difference_writes_no_event_and_keeps_the_version PASSED`：事件筆數不變、版本不遞增、時鐘只取用一次                                                                                                                                                                                                        | 通過 |

整個 `test_role_matrix_save.py` 10 條全部 PASSED。完整後端 SQLite：見 DoD。

額外行為：沒有發現 spec 沒描述但實作出現的行為。`RoleSettingsService` 建構子由 `recorder` 改為 `registry`（內部簽章，API 與 contract 無差異，openapi.json 重新匯出無差異）。

### 規格頁驗收標準覆蓋

本單無規格頁驗收列，沒有移交。依 clarification D4（spec-migration）改追溯 backend-agent-rules B13 與 frontend-agent-rules F5；`docs/specs/` 的需求頁沒有被本單修改，也沒有接手其他 issue 的 Scenario。`scenario-ledger.json` 沒有指向本單的 `moved` 或 `partial` 項目，因此不更新 ledger。上表 Scenario 名稱前四條沿用 06-02-S57–S60 的既有驗收，本單只在其上加入時間一致性。

| 原規格頁 | 驗收標準 | 去處   | 本次驗到哪裡、證據與移交來源                           |
| :------- | :------- | :----- | :----------------------------------------------------- |
| 不適用   | 不適用   | 不適用 | 本單無規格頁驗收列，沒有移交（技術重構，追溯 B13、F5） |

### Decision Table

後端行為只動稽核時間來源，授權路徑沒有變動，沿用既有授權測試（`test_role_matrix_save_failures.py` 內 401、CSRF、403、404 類）。

| 系統角色                 | 任務成員身分 | 動作       | 資料狀態                               | 輸入                   | 預期                                   | 驗證                          |
| :----------------------- | :----------- | :--------- | :------------------------------------- | :--------------------- | :------------------------------------- | :---------------------------- |
| 系統管理員               | 不適用       | 儲存矩陣   | 時鐘固定 2020-01-02                    | 一格由關改開           | 事件、格、版本列三個時間都等於固定時間 | 自動化（整合測試）            |
| 系統管理員               | 不適用       | 儲存矩陣   | 時鐘固定                               | 與已存內容相同         | `changed=false`、事件筆數與版本不變    | 自動化（整合測試）            |
| 系統管理員               | 不適用       | 儲存矩陣   | 過期版本／格式錯誤／500                | 衝突、無效、內部錯誤   | 409／400／500，事件筆數不變            | 自動化（既有 failures 測試）  |
| 非管理員、未登入、降級後 | 不適用       | 儲存矩陣   | 任一                                   | 任一                   | 403／401，沒有寫入                     | 自動化（既有 failures 測試）  |
| 系統管理員               | 不適用       | 開稽核抽屜 | 讀取中／讀取失敗（兩個抽屜、兩個寬度） | 路由攔截不回應／回 500 | 與改動前 `main` 逐項相同               | Playwright 量測（見畫面對照） |

### 畫面對照

本次沒有畫面變更；依 `ui-design.md` 的「版面與控制項對照」，基準是改動前 `origin/main`（`177a1bb6`）。做法：另開暫時 worktree 載入 `origin/main`（驗收後已移除），兩邊跑同一支暫時 Playwright 腳本（不提交），在同一個 SQLite 後端上各用 1470×900 與 390×844 開兩個抽屜，用 `page.route` 製造載入中（請求不回應）與讀取失敗（500，固定追蹤碼），記錄 dialog、`aria-busy` 容器、每條骨架（`getBoundingClientRect` 與 class）、`role=status` 文案、`role=alert` 的 box、class 與 innerHTML、「重試」按鈕 box 與 class、全文，以及失敗時按 Esc 後 dialog 是否關閉。兩邊各 12 筆記錄，逐筆比對為 JSON 完全相同（`12/12 IDENTICAL`）。

| 區塊                   | 來源          | 視窗寬度  | 畫面狀態               | 預期                                                                                                   | 實際                                                                                                                                                                                                                                                 | 證據                                                                   | 結果                               |
| :--------------------- | :------------ | :-------- | :--------------------- | :----------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :--------------------------------- |
| 使用者管理異動紀錄抽屜 | 改動前 `main` | 1470      | 載入中                 | 三條同高骨架、同寬、間距相同；`aria-busy`；讀屏「載入中」                                              | dialog `[990,0,480,900]`；三條骨架 `431×112`，y 為 118.5、242.5、366.5（間距 12）；`aria-busy` 容器 `431×360`；status 為「載入中」；與 main 相同                                                                                                     | `users-1470-loading`，main.json 與 branch.json 逐筆相等                | 相符                               |
| 使用者管理異動紀錄抽屜 | 同上          | 1470      | 讀取失敗               | 左「平台暫時沒有回應」與追蹤碼，右「重試」；Esc 關閉                                                   | alert box、class、innerHTML、重試按鈕 box 與 class 都與 main 相同；Esc 後 dialog 數為 0                                                                                                                                                              | `users-1470-failed`、`users-1470-failed-esc-closed`                    | 相符                               |
| 使用者管理異動紀錄抽屜 | 同上          | 390       | 載入中、讀取失敗       | 從底部滑出；窄時重試可換行                                                                             | 同為底部滑出；與 main 逐項相同（含 Esc）                                                                                                                                                                                                             | `users-390-loading`、`users-390-failed`、`users-390-failed-esc-closed` | 相符                               |
| 角色設定操作紀錄抽屜   | 同上          | 1470、390 | 載入中                 | 首次三條骨架                                                                                           | 骨架數量、尺寸、位置與 main 相同                                                                                                                                                                                                                     | `roles-1470-loading`、`roles-390-loading`                              | 相符                               |
| 角色設定操作紀錄抽屜   | 同上          | 1470、390 | 讀取失敗               | 與使用者管理抽屜相同的橫幅；重試與 Esc；390 時 dialog `[0,236.3,390,607.7]`，alert `[24,355.8,342,81]` | 與 main 相同，文案「平台暫時沒有回應，請稍後再試。／追蹤碼：…／複製／重試」、class 同為 `border-error-border bg-error-bg text-error items-center`                                                                                                    | `roles-1470-failed`、`roles-390-failed`、各自 `-esc-closed`            | 相符                               |
| 角色設定操作紀錄抽屜   | 同上          | 1470、390 | 下一頁載入／下一頁失敗 | 清單尾端一條骨架或橫幅，已讀紀錄仍在                                                                   | 這兩個狀態沒有用瀏覽器重製；改以未改動的 `role-audit-log-sheet.test.tsx` 與 `audit-log-sheet.test.tsx` 全過為證（前端 157 files、2642 tests passed）                                                                                                 | 前端 `pnpm --filter frontend test`                                     | 相符（以元件測試證明，註明於觀察） |
| 通知（三處）           | 改動前 `main` | 1470、390 | 顯示中                 | 變體、文案、追蹤碼、位置（預設置中、角色設定右下）不變                                                 | `pnpm exec playwright test admin/` 56 passed，其中含 `role-settings-acceptance` 的「其他頁面的通知維持主要內容區底部置中」與 user-management 的「trace id in the error toast」（剪貼簿、拖曳選取）；`toast-store.test.ts`、`app-shell.test.tsx` 全過 | 56 passed（1.5m）                                                      | 相符                               |

量測腳本是驗收時才寫的暫時 spec（`e2e/admin/zz-capture.spec.ts`，已刪除、不提交）。要重現請依下面的人工驗收步驟 5。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                            | 結果                   |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------- |
| 5 任務設定驅動     | 本單只動稽核時鐘、抽屜狀態元件與通知型別，沒有碰任務類型或 `input_type`／`outputs[]`；`git diff origin/main...HEAD --stat` 的程式檔不含任務相關模組，也沒有新增依任務類型分支的程式                                 | 通過（不適用，未觸及） |
| 6 測試集答案不外露 | 本單沒有新增或修改任何標記員可到達的端點與畫面；變更的後端是管理員專用的 `role-matrix` 儲存服務，兩個抽屜是管理員頁面，回應與 payload 不含答案或測試集資訊；`api-contract.md` 無異動、`openapi.json` 重新匯出無差異 | 通過（不適用，未觸及） |

### DoD

| 項目                                | 指令與結果                                                                                                                                                                                | 結果                |
| :---------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| Scenario 全部通過                   | 見上表 6 條                                                                                                                                                                               | 通過                |
| 畫面對照每一列相符                  | 12/12 筆量測與 main 相同                                                                                                                                                                  | 通過                |
| 規格頁覆蓋表每條有去處              | 本單無規格頁驗收列                                                                                                                                                                        | 通過                |
| 後端 pytest（SQLite）               | `cd backend && uv run pytest -m 'not redis' -q`：`3868 passed, 18 skipped, 12 deselected`（735 秒；skipped 為 PostgreSQL 專用測試）                                                       | 通過                |
| 後端 pytest（PostgreSQL）           | 本機沒有使用 5432（任務限制，不得使用）；改以 PR 的 CI `backend-postgres` 為證，CI 在 `cff9a43c` 全綠（派發方確認）                                                                       | 通過（以 CI 為證）  |
| Alembic upgrade／downgrade／upgrade | 本單沒有 schema 或 migration 變更（`git diff --stat` 無 `alembic`）；e2e 的 `setup` 專案在 SQLite 做過 `upgrade head`；PostgreSQL 層由 CI 為證                                            | 通過（未觸及）      |
| 前端 lint                           | `pnpm --filter frontend lint`（`--max-warnings 0`）無輸出錯誤                                                                                                                             | 通過                |
| 前端型別檢查                        | `pnpm --filter frontend typecheck`（`tsc -b`）無錯誤                                                                                                                                      | 通過                |
| 前端元件與 hook 測試                | `pnpm --filter frontend test`：Test Files 157 passed，Tests 2642 passed                                                                                                                   | 通過                |
| 前端 build                          | `pnpm --filter frontend build`：`built in 448ms`                                                                                                                                          | 通過                |
| 契約漂移（前端）                    | `pnpm --filter frontend api:generate` 後 `git status --porcelain frontend/src/api/generated` 無輸出                                                                                       | 通過                |
| 後端 lint、格式、型別               | `ruff check .` All checks passed；`ruff format --check .` 456 files already formatted；`mypy --strict app` Success, 144 source files                                                      | 通過                |
| 契約漂移（後端）                    | `uv run python -m app.scripts.export_openapi` 後 `git status --porcelain openapi.json ../docs/diagrams/architecture/api.openapi.json` 無輸出，與 `api-contract.md`（本單無 API 異動）一致 | 通過                |
| 根目錄 e2e                          | `E2E_BASE_URL=http://localhost:5934 E2E_API_URL=http://localhost:8934 pnpm exec playwright test admin/`：56 passed（1.5m）。其他目錄（account、dashboard 等）本單未觸及，沒有重跑         | 通過（範圍：admin） |
| `pnpm check:specs`                  | `check-specs: docs OK`（append-only 規則因無 `--base` 未檢查）                                                                                                                            | 通過                |
| 文件站建置、`pnpm test:scripts`     | 本單動到 `docs/` 但沒有動 `scripts/`；文件站建置依 tasks 4.4 不在本機跑，以 PR 的 CI `docs-site` 為準（CI 全綠）                                                                          | 通過（以 CI 為證）  |
| 文件同步                            | `backend-modules.mdx`、`frontend-routes.mdx`、B13、F5 與兩個 agent 檔已在 diff 內；主規格 Purpose 沒有 TBD 變動（歸檔時才同步 delta）                                                     | 通過                |

### 人工驗收步驟（留作紀錄）

1. **啟動**
   - 在 worktree 或分支的根目錄：`pnpm install`（已裝可略）。
   - 以 Playwright 自動啟動後端與前端（SQLite，不設 `DATABASE_URL`）：`cd e2e && E2E_BASE_URL=http://localhost:5934 E2E_API_URL=http://localhost:8934 pnpm exec playwright test admin/`。前端網址 `http://localhost:5934`，後端 `http://localhost:8934`，郵件 stub 固定 `127.0.0.1:4319`。
   - 想手動看畫面時，另起 `cd backend && uv run alembic upgrade head`，後端 `uv run uvicorn app.main:app --port 8934`，前端 `pnpm --filter frontend dev --port 5934`（以 `VITE_API_BASE_URL` 指向 8934）；先用 seed 指令建立管理員。避免占用 5432、6379、5173、8000、4331。
2. **登入身分**：系統管理員。e2e 由 `e2e/shared/accounts.ts` 的 `createAccount({ role: "super_admin" })` 建立，隨機 Email 與密碼，登入走真實頁面 `/account/login`；手動則用 seed 建立的管理員 Email 與密碼。
3. **要開的畫面**
   - `/admin/user-management`：每一列的「查看 … 的異動紀錄」。
   - `/admin/role-settings`：工具列的「操作紀錄」。
4. **預期**
   - 載入中：抽屜標題下方三條同高骨架，讀屏念「載入中」。
   - 讀取失敗：紅色橫幅，左側「平台暫時沒有回應，請稍後再試。」與「追蹤碼：…」加「複製」，右側「重試」；按「重試」重讀且抽屜保持開啟；Esc 關閉抽屜，焦點回到開啟它的按鈕。
   - 桌面（1470）抽屜從右側滑出，手機（390）從底部；窄時「重試」可換行。
   - 角色設定儲存成功或失敗時的通知：成功與失敗的文案、追蹤碼列、右下位置與改動前一樣。使用者管理的通知仍在主要內容區底部置中。
5. **刻意要試的失敗路徑與重現**
   - 在瀏覽器開發者工具的 Network 對 `/api/v1/users/{id}/account-changes` 或 `/api/v1/role-matrix-changes` 設 Block 或延遲，驗證讀取失敗與載入中；或用 Playwright 的 `page.route` 回 500 與永不回應。
   - 後端時間一致：`cd backend && uv run pytest tests/integration/admin/test_role_matrix_save.py -v`，確認 `…one_time` 與 `…without_a_difference…` 兩條 PASSED。
   - 與改動前比對：`git worktree add --detach <暫時路徑> origin/main`，symlink `node_modules`，兩邊跑同一支量測腳本後比對輸出 JSON；驗收後 `git worktree remove`。
6. **收尾**：關閉自己啟動的前後端行程；Playwright 的 SQLite 與輸出在 `e2e/test-results` 之下、每次重跑自動清掉；沒有要手動清的資料。

### 缺陷

無。

### 觀察

1. 角色設定操作紀錄抽屜的「下一頁載入中」與「下一頁讀取失敗」兩個狀態沒有在瀏覽器重製（需要先造出一頁以上的稽核紀錄再攔截第二頁請求）。它們由 `role-audit-log-sheet.test.tsx` 的元件測試覆蓋，這些測試在重構後原封不動通過；兩個共用元件本身與首頁狀態的瀏覽器量測已與 `main` 逐項相同，風險低。
2. 本機沒有跑 PostgreSQL 層，原因是任務限制不得使用 5432；PostgreSQL 與文件站建置以 CI 為證。
3. e2e 只重跑 `admin/`（含使用者管理與角色設定，56 條）。本單沒有改到 account、dashboard、system-health、app-shell 等目錄的程式，但 `components/app-shell/types.ts` 與 `toast-store.ts` 是共用層的型別收斂，其測試 `app-shell.test.tsx`、`toast-store.test.ts` 已在前端單元測試內通過。
4. clarification D7 回報的 Esc 既有差異與 D1、D2 另開的 #1012 不在本單範圍，沒有檢查。

### 待處理

無。
