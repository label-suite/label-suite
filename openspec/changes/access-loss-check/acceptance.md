## 驗收：access-loss-check

結論：通過

本單是行為不變的前端重構（`skip_specs: true`，無 spec delta，無 API 或畫面變更）。判定依據是 `tasks.md` Workflow follow-up 的四個驗收要點，加上完整前端檢查與既有 E2E。驗收 head：`c25e3101`。

### 驗收要點結果

| 驗收要點                                                                                                          | 證據                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 結果 |
| :---------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1 使用者管理、稽核抽屜、角色設定與其操作紀錄抽屜，401 與 403 `PERMISSION_DENIED` 時的畫面、導頁、通知與重構前一致 | E2E：`user-management.spec.ts`（403 導頁無資料無 toast、401 刷新失敗導登入）、`role-settings-acceptance.spec.ts`「四種狀態之四：讀矩陣回 403 …無權限畫面」、`account-deletion-acceptance.spec.ts`（真實 403 後導儀表板）。單元：`user-error-notice.test.ts`「hands a 403 PERMISSION_DENIED / a 401 … to the guard」（notice 為 null、accessLost 為 true）、`user-list.test.tsx` [06-01-S06]、`user-writes.test.tsx` [06-01-S07]、`user-delete.test.tsx`「closes with no toast for a 403」、`role-settings-read.test.tsx`（403 無權限畫面、401 不是 denied 畫面）、`role-audit-log-sheet.test.tsx`（403 仍是管理員／已非管理員兩種）。程式 diff 逐項等價：原行內判斷皆為 `classifyRejection(x)==="denied" \|\| isAuthError(x)`，新函式為同一式 | 通過 |
| 2 403 `CSRF_FAILED` 不算失去權限                                                                                  | `api-error.test.ts`「is false for a 403 CSRF_FAILED, a 403 with a null or empty code, and a 404」；`user-error-notice.test.ts` 第 119 行 CSRF 案例（仍出通知、帶 traceId）；`role-settings-save.test.tsx`「treats 403 CSRF_FAILED as a general failure: same notice, still editing, no denied screen」                                                                                                                                                                                                                                                                                                                                                                                                                                        | 通過 |
| 3 404、5xx、網路中斷、逾時的錯誤呈現不變                                                                          | `api-error.test.ts`（404 為 notFound、非 http 類型即使帶 401／403 也為 false）；`user-writes.test.tsx` [06-01-S53]（500 顯示 ER-13、ER-15）；`user-error-notice.test.ts`（ER-16／ER-17 找不到帳號）；`role-audit-log-sheet.test.tsx`、`audit-log-sheet.test.tsx`（錯誤保留已載入列、重試）；全部單元測試通過                                                                                                                                                                                                                                                                                                                                                                                                                                  | 通過 |
| 4 個人設定頁不在本單                                                                                              | `frontend/src/features/account-profile` 沒有被本單改動，`grep -rn isAccessLoss frontend/src` 也沒有該目錄的引用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 通過 |

結構檢查：`grep -rn isAccessLoss frontend/src` 非測試檔只出現在 `api/api-error.ts` 定義與六個呼叫點（`audit-log-sheet.tsx`、`use-role-matrix.ts`、`role-audit-log-sheet.tsx`、`use-matrix-save.ts`、`user-error-notice.ts`、`use-user-list.ts`）；`frontend/src/features/admin` 下 grep `status === 40[13]|isAuthError|classifyRejection`（排除測試）無結果，沒有殘留自寫判斷；`use-role-matrix.ts` 已不再匯出該函式。

E2E 沒有補寫：每個要點都有既有 E2E 或具名單元測試涵蓋。

### 規格頁驗收標準覆蓋

本單沒有改動任何規格頁的驗收標準，也沒有接手 Scenario；下表是重跑的既有 Scenario 與測試，用來證明行為未變。

| 原規格頁         | 驗收標準（ID 與 Scenario 名稱）                          | 去處           | 本次驗到哪裡、證據與移交來源                                                                             |
| :--------------- | :------------------------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------- |
| 06-01 使用者管理 | [06-01-S06] 403 後不顯示帳號與錯誤、清快取並重查登入狀態 | 已驗證（重跑） | `user-list.test.tsx`；`e2e/admin/user-management.spec.ts` 全數通過                                       |
| 06-01 使用者管理 | [06-01-S07] 寫入遇 403 無提示、交守門                    | 已驗證（重跑） | `user-writes.test.tsx`；`user-delete.test.tsx`                                                           |
| 06-01 使用者管理 | [06-01-S53] 500 顯示 ER-13、ER-15                        | 已驗證（重跑） | `user-writes.test.tsx`                                                                                   |
| 06-01 使用者管理 | [06-01-S68] 刪除的不可刪除訊息                           | 已驗證（重跑） | `user-error-notice.test.ts`                                                                              |
| 06-02 角色設定   | [06-02-S10] 固定格損壞整張拒絕（409／403）               | 已驗證（重跑） | `role-settings-read.test.tsx`                                                                            |
| 06-02 角色設定   | [06-02-S12] 儲存成功回檢視                               | 已驗證（重跑） | `role-settings-save.test.tsx`                                                                            |
| 06-02 角色設定   | [06-02-S63] 抽屜載入失敗保留重試                         | 已驗證（重跑） | `user-error-notice.test.ts`、`role-audit-log-sheet.test.tsx`（以檔內測試名稱對應，未逐條比對規格頁）     |
| 06-02 角色設定   | 403 CSRF_FAILED 視為一般失敗；403 無權限畫面             | 已驗證（重跑） | `role-settings-save.test.tsx`；`role-settings-acceptance.spec.ts` 四種狀態之四                           |
| 07-03            | 稽核抽屜的 401／403 處理                                 | 已驗證（重跑） | `audit-log-sheet.test.tsx`（全部單元測試通過）；規格頁內具體 Scenario 編號未逐條對照，本單未改其驗收標準 |

移交：沒有。#1004 是下游會改用同一判斷的單，不是驗收移交。未動 `scenario-ledger.json`。

### Decision Table

| 輸入錯誤                                               | 預期 `isAccessLoss` | 驗證                        |
| :----------------------------------------------------- | :------------------ | :-------------------------- |
| 401                                                    | true                | `api-error.test.ts`（自動） |
| 403 `PERMISSION_DENIED`                                | true                | 同上                        |
| 403 `CSRF_FAILED`、403 code 為 null 或空字串           | false               | 同上                        |
| 404 `NOT_FOUND`                                        | false               | 同上                        |
| network、timeout、aborted、invalidResponse 帶 401／403 | false               | 同上                        |
| `http` 無狀態碼、`null`、`undefined`、非 `ApiError`    | false               | 同上                        |

### 畫面對照

本次無 UI 變更。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                       | 結果         |
| :----------------- | :--------------------------------------------------------------------------------------------- | :----------- |
| 5 任務設定驅動     | 本單只收斂錯誤判斷，不涉任務類型；diff 無任務邏輯                                              | 不適用，通過 |
| 6 測試集答案不外露 | 無 API、payload、標記員可達端點變更；diff 僅動 `frontend/src/api/api-error.ts` 與 admin 呼叫點 | 不適用，通過 |

### DoD

| 項目              | 指令                                                                                                           | 結果                                      |
| :---------------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------- |
| lint              | `pnpm --filter frontend lint`                                                                                  | 通過（`--max-warnings 0`）                |
| 型別檢查          | `pnpm --filter frontend typecheck`                                                                             | 通過                                      |
| 單元測試          | `pnpm --filter frontend test`                                                                                  | 149 檔、2501 測試全過                     |
| build             | `pnpm --filter frontend build`                                                                                 | 通過（僅有 chunk 大於 500 kB 的既有警告） |
| E2E               | `E2E_BASE_URL=http://localhost:5273 E2E_API_URL=http://localhost:8100 npx playwright test admin/`（在 `e2e/`） | 56 passed（1.8m）                         |
| 契約漂移、openapi | 不適用                                                                                                         | 無 API 變更、未動 `backend/`              |
| Alembic 雙資料庫  | 不適用                                                                                                         | 未動 `backend/` 與 migration              |
| docs 檢查         | 文件部分由 tasks 第 2 組已跑 `check:specs`、`check-citations`；NoteCraft 建置以 CI `docs-site` 為準            | 本次未重跑                                |

### 人工驗收步驟（留作紀錄）

1. **啟動（替代埠，不碰維護者的 5173、8000）**：先 `lsof -nP -iTCP:5273 -sTCP:LISTEN`、`8100`、`4319` 確認空閒。後端環境用 `cd backend && uv sync`。在 worktree 的 `e2e/` 執行 `E2E_BASE_URL=http://localhost:5273 E2E_API_URL=http://localhost:8100 npx playwright test admin/`；Playwright 自行啟動後端（SQLite，不需 `DATABASE_URL`，不連 Redis）`http://localhost:8100`、前端 `http://localhost:5273`、mail stub `http://127.0.0.1:4319`，跑完自動關閉。
2. **登入身分**：setup 專案以初始化命令建立 Seeder 系統管理員，各 spec 由 fixtures 登入；不必手動輸入密碼。手動重現時以系統管理員登入。
3. **要開的畫面**：使用者管理頁、使用者的稽核抽屜、角色設定頁與其操作紀錄抽屜。
4. **預期**：以 devtools 的 request blocking 或 `page.route` 把列表 API 改回 403 `PERMISSION_DENIED` 或 401。使用者管理導離頁面，無資料、無 toast；角色設定頁（仍是管理員）顯示無權限畫面與回儀表板入口；稽核抽屜關閉且無通知。
5. **失敗路徑**：改回 403 `CSRF_FAILED`，各頁維持原頁並出現一般錯誤通知（角色設定儲存時仍在編輯），不導頁、不顯示無權限畫面；改回 404、500 則顯示各自既有的錯誤提示與重試。
6. **收尾**：無資料需清理（SQLite 在 Playwright 輸出目錄，每次重建）；確認 `lsof` 看不到 5273、8100、4319 的 LISTEN。

### 缺陷

無。

### 觀察

- 07-03 的具體 Scenario 編號未在本單逐條列出；本單不改驗收標準，故以既有單元測試名稱記錄。
- 使用者稽核抽屜沒有專屬 E2E 的 401／403 案例，行為由單元測試涵蓋；#1004 若需要可在那張補。

### 待處理

無。
