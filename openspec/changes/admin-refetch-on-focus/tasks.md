# Tasks

驗證指令依 `openspec/config.yaml` 的 `operations.apply.guidance`，下面兩個名稱在各 task 直接引用：

- **前端四項檢查**：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **契約漂移**：在 repo 根目錄執行 `pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`；本單沒有 API 變更，預期無差異。沒有後端群組，不重新匯出 `openapi.json`。

前置與共通規則：

- worktree 沒有 `node_modules`：第一個 task 開始前，在 worktree 根目錄執行 `pnpm install`。
- 共用層檔案（依 AGENTS.md Dispatch，本單不與其他產品單同一波平行）：`frontend/src/app/query-client.ts`、`frontend/src/app/query-client.test.ts`、`frontend/src/app/app-shell-layout.test.tsx`。
- 新測試的事件與計數照 design D6：回焦對 `window` 派送 `visibilitychange`；恢復連線對 `window` 依序派送 `offline`、`online`，有派送 `offline` 的 Vitest 測試檔在 `afterEach` 呼叫 `onlineManager.setOnline(true)`（e2e 每支測試是新的頁面，不需要）；派送後等 60 毫秒，再比對 MSW `request:start` 的計數。
- 測試名稱照 design D9：06-01-S91、06-02-S77 的測試以 `[06-01-S91]`、`[06-02-S77]` 開頭；其他新測試以 spec delta 的 Scenario 名稱開頭，後接英文說明（例：`"恢復連線時不重讀帳號列表: no read when the connection comes back"`），不自編 ID。
- 每支「改動前失敗」的測試都先在改動前的程式上跑一次，確認失敗的原因是要修的行為（請求數多了、錯誤說明被換掉、攔阻畫面消失、抽屜沒關），不是 import、替身或事件派送寫錯；失敗訊息摘要寫進回報。

## 1. 全站讀取預設：回焦與恢復連線不重讀（clarification D1、D2）

本組完成後勾 issue #1012 §工作項：「全站讀取預設改成視窗回焦、重新連線都不重讀（…），`/dev/health` 明寫保留原行為（D2）；連帶改變見 D3」「使用者列表（`use-user-list.ts`）關掉視窗回焦與重新連線時的重讀」「角色設定的操作紀錄抽屜（`role-audit-log-sheet.tsx`）關掉視窗回焦與重新連線時的重讀」「使用者管理的異動紀錄抽屜確認讀取設定，關掉視窗回焦與重新連線時的重讀」。

- [x] 1.1 先寫紅燈測試，再把全站讀取預設改成回焦與恢復連線都不重讀、`/dev/health` 明寫打開，並在同一個 task 同步檔頭註解與 `frontend-routes.mdx`（TDD；design D1–D3、D5–D7、D10）：
  - 第一步，寫測試並先跑（除了標「守門」的，改動前都要失敗）：
    - `frontend/src/app/query-client.test.ts`：第 119 行「keeps the other TanStack Query defaults」改成斷言 `{ queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false }, mutations: { retry: false } }`；`renderHealthQuery` 改成可傳入 client；新增「視窗回焦時不重讀」「恢復連線時不重讀」兩支，以及守門的「重新掛載時照常重讀」（卸載後以同一個 client 再掛載，請求共 2 次）、「離線時發起的讀取在恢復連線時送出一次」（先派送 `offline` 再開始讀，沒有請求；派送 `online` 後恰好 1 次並讀到結果）。
    - `frontend/src/features/admin/user-management/user-list.test.tsx`：「被降級的系統管理員視窗回焦時不被帶離頁面」（比照同檔 06-01-S06 那支：第一次讀取回列表、之後回 `403 PERMISSION_DENIED`；派送回焦後沒有新的 `/api/v1/users` 請求、列表還在、`getCurrentSession` 沒有被標為失效、`notices` 為空；接著改角色篩選，登入狀態被標為失效、帳號資料清掉、`notices` 仍為空）、「恢復連線時不重讀帳號列表」、「列表讀取失敗後恢復連線停在錯誤與重試」（回應比照同檔「shows ST-02 with 重試」那支）。
    - `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`：「異動紀錄面板回焦與恢復連線時不重讀」「異動紀錄讀取失敗後恢復連線停在錯誤與重試」，以 `historyRequests` 計數。
    - `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx`：「操作紀錄抽屜回焦與恢復連線時不重讀」（25 筆、捲到底讀完兩批後派送，`historyReads` 維持 2 筆）、「操作紀錄讀取失敗後恢復連線停在錯誤與重試」（錯誤回應比照同檔 06-02-S63 那支）、「下一批讀取失敗後恢復連線停在錯誤與重試」（比照同檔「keeps the loaded records and puts the error at the list's end when the next page fails」）。
    - `e2e/app-shell/workspace-tabs.spec.ts`：在「視窗回焦時不重新檢查」之後加 `test("恢復連線時不重新檢查")`，開頭呼叫 `test.slow()`（與同檔相鄰的測試一致）：`blockedWithRestorePending` → `expectStillBlockedAfterRestore(page, asked)`（等背景恢復發生）→ `page.evaluate` 對 `window` 依序派送 `offline`、`online` → 「無權限檢視此任務」仍在 → 以派送當下為錨點呼叫 `expectStillBlockedAfterRestore(page, Date.now() - RESTORE_SECONDS * 1000)`，讓攔阻畫面在派送後再撐 `HOLD_AFTER_RESTORE_MS`（沿用 `asked` 當錨點時第一次 poll 就回 `held`，看不到紅燈；design D7）。不用固定時間等待。
    - `frontend/src/features/system-health/health-status-panel.test.tsx`：「開發用健康檢查頁照舊在回焦與恢復連線時重讀」：面板顯示「正常」後派送回焦，`GET /api/v1/health` 多 1 次；再派送 `offline`、`online`，又多 1 次。這一支此時是綠的。
  - 第二步，改 `frontend/src/app/query-client.ts`：`queries` 加 `refetchOnWindowFocus: false`、`refetchOnReconnect: false`，`retry: false` 照舊，`refetchOnMount`、`staleTime`、`gcTime` 不設；檔頭註解改寫成整組規則（design D1）。重跑：第一步的測試除了健康檢查那支都通過，健康檢查那支轉為失敗，失敗訊息寫進回報。
  - 第三步，改 `frontend/src/features/system-health/health-status-panel.tsx`：`useGetHealth({ query: { refetchOnWindowFocus: true, refetchOnReconnect: true } })`，加一行英文註解寫出理由（design D3）；健康檢查那支轉綠。`use-user-list.ts`、`audit-log-sheet.tsx` 與 `role-audit-log-sheet.tsx` 的讀取不加任何選項（design D2）。
  - 第四步，`docs/diagrams/architecture/frontend-routes.mdx` 改四處（design D10）：
    - §前端骨架 › 單一 HTTP 邊界「`createQueryClient()` 把查詢與寫入的 `retry` 都關掉」那一句補上查詢不在視窗重新取得焦點或網路恢復連線時重讀、頁面重新掛載照常重讀，以及唯一明寫打開的是 `/dev/health` 的健康檢查。
    - §頁面與功能元件 `DevTabFixturePage` 列的「視窗取得焦點不重查」改成視窗取得焦點與恢復連線都不重查。
    - §前端骨架 › 登入狀態與守門 `useSessionState`、`sessionQueryOptions` 列的「視窗取得焦點不重查」同樣改成視窗取得焦點與恢復連線都不重查。
    - §決策紀錄 2026-12-10、來源 #1012 那一列補上前三處異動，以及 §單一 HTTP 邊界、§登入狀態與守門 的連結；「取代了什麼」補上原本只關掉 `retry`。不另加一列。
    - 正文不寫日期、issue 編號與決議代號。
  - 驗證：上面五個前端測試檔與 `pnpm --filter e2e test app-shell/workspace-tabs.spec.ts` 全部通過；回報附第一步每支紅燈的失敗訊息摘要。[@frontend-developer]
- [x] 1.2 驗證本組：前端四項檢查通過（全套測試含既有的 06-01-S06、S07、06-02-S63，以及個人設定與儀表板的回焦測試）；契約漂移無差異；`pnpm --filter e2e test:static` 通過；`pnpm check:specs` 通過。文件站建置以 PR 的 CI `docs-site` job 為準，不在 worktree 跑 `notecraftapp build`（會把 worktree 路徑寫進 NoteCraft 的共用快取，之後主倉庫的建置會一直失敗），回報裡註明 [@frontend-developer]

## 2. Esc：角色設定修正（06-02-S77），使用者管理加上守門（06-01-S91）

本組完成後勾 issue #1012 §工作項：「角色設定的操作紀錄抽屜被錯誤提示蓋住時，Esc 直接關抽屜，錯誤提示留在頁面上（與使用者管理一致）」。

- [x] 2.1 先寫 06-02-S77 的紅燈測試，再讓操作紀錄抽屜被錯誤提示蓋住時按 Esc 仍關閉（TDD；design D4、D7、D9）：
  - 測試 `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx`，三支都以 `[06-02-S77]` 開頭：
    - harness（比照 `audit-log-sheet.test.tsx`「the panel under an error toast」）：`RoleAuditLogSheet` 開著，之後才掛上 error 變體的 `Toast`，焦點在抽屜的「關閉」上按 Esc：`onClose` 被呼叫、錯誤提示仍在。改動前失敗。
    - 真實頁面（`renderRoleSettings`）：按「編輯」、改一格、按「儲存」，`PUT /api/v1/role-matrix` 延遲後回 `500 INTERNAL_ERROR`；回應前按「操作紀錄」，等錯誤提示「無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。」出現，焦點在抽屜內按 Esc：操作紀錄抽屜不在、錯誤提示仍在、焦點回到「操作紀錄」、改過的那一格仍是改過的值、「有未儲存的變更」仍在。改動前失敗。
    - 真實頁面守門：儲存回 `500 INTERNAL_ERROR`、錯誤提示先出現，再開抽屜、按 Esc，斷言同上一支。改動前就通過。
  - 實作 `frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx`：`SheetContent` 加 `onKeyDown`，`event.key === "Escape"` 時呼叫 `onClose`，寫法與英文註解照 `frontend/src/features/admin/audit-log/audit-log-sheet.tsx` 的同一段；不改 `frontend/src/components/ui/sheet.tsx`、`frontend/src/components/ui/toast.tsx` 與 `role-settings-view.tsx`。
  - 對照 `docs/diagrams/architecture/frontend-routes.mdx` §頁面與功能元件 `RoleSettingsPage` 列（ui-ux 已寫入 Esc）：與實作一致就不改，不同才依程式校正。
  - 驗證：該測試檔全部通過；回報附兩支紅燈改動前的失敗訊息摘要。[@frontend-developer]
- [x] 2.2 06-01-S91 的守門測試（使用者管理現況已符合，不改程式；design D7、D9；clarification D5）：
  - `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`，三支都以 `[06-01-S91]` 開頭：
    - 「the panel under an error toast」既有那支改名，除了 `onClose` 被呼叫，補斷言錯誤提示仍在。
    - 同一個 harness 新增一支：先畫錯誤提示、再掛上面板，焦點在面板的「關閉」上按 Esc：`onClose` 被呼叫、錯誤提示仍在。
    - 真實頁面（`renderUserManagement`，照 ui-design §瀏覽器重現方式 第 4 點）：Rachel Su 那一列的「重發設定密碼信」（`POST /api/v1/users/{userId}/password-setup-mails`）延遲後回 `503 ACCOUNT_SETUP_MAIL_FAILED`；按下後、回應前開另一列的「查看 … 的異動紀錄」，等錯誤提示出現，焦點在面板內按 Esc：`dialog` 不在、錯誤提示仍在、焦點回到那一列的「查看 … 的異動紀錄」。harness 的 `onClose` 是 `vi.fn()`，證明不了面板關閉後回到列表，由這一支證明。
  - 三支改動前就通過：這是現況的守門測試，不是 TDD 紅燈；比照 T2 例外的寫法在回報寫明，由主 session 寫進 PR 說明。
  - 驗證：該測試檔全部通過。[@frontend-developer]
- [x] 2.3 驗證本組：前端四項檢查通過；契約漂移無差異；`pnpm check:scenarios --offline --page 06-01,06-02` 的輸出裡，06-01-S91、06-02-S77 不在 `UNMATCHED`、`NO_OWNER`、`OWNER_NOT_NEEDED` 之列；`scenario-ledger.json` 不改（兩個 ID 都只在 `frontend/src` 一個測試位置，design D9） [@frontend-developer]

## 3. 修好兩支沒有真的驗到回焦的既有測試（system-design 技術待決 4）

本組完成後勾 issue #1012 §工作項：「修正兩個沒有真的驗到『回焦不重讀』的既有測試：…」。兩支都照 design D8 的步驟證明「先失敗」；暫時改動不提交。

- [x] 3.1 `frontend/src/app/app-shell-layout.test.tsx` 的「角色被改掉時側欄不立刻變: focus does not refetch; the next page does, once」改成讓讀取機制收得到回焦：
  - 暫時把 `frontend/src/features/auth/session-query.ts` 的 `refetchOnWindowFocus` 改成 `'always'`，以 `pnpm --filter frontend exec vitest run src/app/app-shell-layout.test.tsx -t "角色被改掉時側欄不立刻變"` 跑修改前的測試：照樣通過。
  - 把測試裡 `document.dispatchEvent(new Event("visibilitychange"))` 改成 `window.dispatchEvent(new Event("visibilitychange"))`（`blur`、`focus` 可留），在同一個暫時改動下再跑：失敗（`answered` 變成 2）。
  - 還原 `session-query.ts` 再跑：通過。
  - 驗證：`git diff --exit-code -- frontend/src/features/auth/session-query.ts` 以 0 結束；三次結果（測試名稱與失敗訊息摘要）寫進回報，供 PR 說明與 acceptance.md 引用。[@frontend-developer]
- [x] 3.2 `e2e/app-shell/workspace-tabs.spec.ts` 的「視窗回焦時不重新檢查」改成讓讀取機制收得到回焦：
  - 暫時把 `frontend/src/pages/dev-tab-fixtures/fixture-store.ts` 裡 `useFixtureTask` 的 `refetchOnWindowFocus` 改成 `true`，以 `pnpm --filter e2e test app-shell/workspace-tabs.spec.ts -g "視窗回焦時不重新檢查"` 跑修改前的測試：照樣通過。
  - 把 `page.evaluate` 裡 `document.dispatchEvent(new Event("visibilitychange"))` 改成對 `window` 派送（`blur`、`focus` 可留），並把派送之後的 `expectStillBlockedAfterRestore(page, asked)` 改成以派送當下為錨點的 `expectStillBlockedAfterRestore(page, Date.now() - RESTORE_SECONDS * 1000)`（design D8），在同一個暫時改動下再跑：失敗（攔阻畫面消失）。
  - 還原 `fixture-store.ts` 再跑：通過。
  - 驗證：`git diff --exit-code -- frontend/src/pages/dev-tab-fixtures/fixture-store.ts` 以 0 結束；三次結果寫進回報。[@frontend-developer]
- [x] 3.3 驗證本組：前端四項檢查通過；`pnpm --filter e2e test app-shell/workspace-tabs.spec.ts` 與 `pnpm --filter e2e test:static` 通過；`git status --porcelain -- frontend/src/features/auth/session-query.ts frontend/src/pages/dev-tab-fixtures/fixture-store.ts` 沒有輸出 [@frontend-developer]

## 4. 整合檢查

本組完成後勾 issue #1012 §工作項：「以上每一項都有先失敗、修正後通過的測試」。

- [x] 4.1 在同一個工作樹依序跑：前端四項檢查、契約漂移、全部 e2e（`pnpm --filter e2e test`）、`pnpm --filter e2e test:static`、`pnpm check:specs`、`pnpm check:scenarios --offline --page 06-01,06-02,07-02`（06-01-S91、06-02-S77 仍對得到測試）、`pnpm exec openspec validate admin-refetch-on-focus`，全部以 0 結束；另外確認三個目標讀取的呼叫沒有被加上選項（設計 D2、D4）：`git diff "$(git merge-base HEAD origin/main)" -- frontend/src/features/admin/user-management/use-user-list.ts` 沒有輸出；`audit-log-sheet.tsx`、`role-audit-log-sheet.tsx` 兩個抽屜的差異只有 Esc 的處理（`onEscapeKeyDown` 的 `preventDefault` 與 `onKeyDown`）及其註解，沒有任何查詢選項。輸出摘要（含各群組的紅燈證據）整理進回報，供 PR 說明使用。`acceptance-verifier` 已在 HEAD `5e904f22` 依序重跑 4.1 的各項，全部通過，見 `acceptance.md`；全套 e2e 在 `dashboard.spec.ts` 有兩支不穩的失敗，是 main 上既有的計時問題，已併入 #733；CI 的 e2e job 在 `eed6b1bc` 通過 [@frontend-developer]

## Workflow follow-up

以下是審查、驗收、歸檔與合併後的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後，交由 Codex（`codex exec`，經 `codex:codex-rescue`）審查，結果留在 PR 上；Critical、High 由 `frontend-developer` 另開 commit 修正。
- PR 說明（主 session）：
  - 寫出原本的預設錯在哪（AGENTS.md Required Behaviors、ADR-001 D2）：`createQueryClient()` 只關掉 `retry`，回焦與恢復連線重讀沿用函式庫預設，而規格 07-02 §權限或資料失效 第 4 條適用每一個頁籤；工作頁籤當初只要求會畫攔阻畫面的讀取自己關掉。
  - 列出 clarification D3 接受的三項連帶改變：登入頁設定讀取失敗後不再自動補讀；註冊頁不再在填到一半時換成說明卡；已儲存的頭像下載失敗後不再自動重試。
  - 附群組 1、2 的紅燈證據、群組 3 兩支舊測試的三次結果，並註明 06-01-S91 的兩支是現況的守門測試（T2 例外）。
- `acceptance-verifier`：規格頁驗收標準覆蓋表列 06-01-S91、06-02-S77；07-02 §權限或資料失效 第 4 條以兩個系統管理頁補證據；畫面對照照 `ui-design.md` §版面與控制項對照；人工驗收步驟照 `ui-design.md` §瀏覽器重現方式。
- `ops` 歸檔時，依通過的覆蓋表回寫 `docs/specs/06-admin/index.mdx` 規格一覽 06-01、06-02 兩列的「實作進度」（S91、S77）；`docs/specs/07-shared/index.mdx` 的 07-02 列維持「尚未盤點」，除非覆蓋表另有證據。
- 合併後：主 session 在 #730 留言，請它改成沿用新預設、不在 `listTasks` 與名單的讀取上逐處明寫兩個 `false`（clarification P4）。
- 回報維護者、不在本單處理：`design/system/pages/admin-user-management.md`、`admin-role-settings.md` 的「入口」節仍寫沒有載入 `modal-focus.js`（ui-design §觀察）。
