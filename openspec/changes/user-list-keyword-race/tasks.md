# Tasks

前置：在此 worktree 先執行一次 `pnpm install`（worktree 沒有 node_modules），再跑下面任何 `pnpm` 指令。全程沒有後端、API、資料表、常駐文件異動，故沒有 openapi 重產與 `[@dba]` task。

## 1. 先寫五種觸發的失敗測試並確認紅燈

- [ ] 1.1 在 `frontend/src/features/admin/user-management/user-list.test.tsx` 新增七個案例，每個都有 `it("…")` 標題並寫明對應的 specs delta Scenario。計時器照 `user-writes.test.tsx:862` 的寫法：`vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })`、`userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`，在 `act` 內推進 300 ms 後再 `waitFor`。沿用 `render-user-management.test-helper.tsx` 與既有 API mock。每個案例都斷言網址、搜尋框文字、最後一次列表請求的參數（`listQueries`），並在推進計時器之後再斷言一次。案例：
  - (a) 待套用期間清空關鍵字後切換狀態：起始網址 `q=old&offset=20`，清空搜尋框、不推進計時器切到「已刪除」；斷言網址無 `q`、`status=deleted`、`offset=0`，請求不含 `q`，一次操作只多一筆請求。
  - (b) 待套用期間清空關鍵字後切換角色：同 (a) 改切換角色，斷言 `role=super_admin`、`offset=0`、無 `q`。
  - (c) 待套用期間清空關鍵字後改每頁筆數：起始同 (a)，改為 50；斷言 `limit=50`、`offset=0`、`q` 不回舊值。
  - (d) 待套用期間輸入新關鍵字後換頁（放在 `pagination` 區塊）：搜尋框改成「new」後換到第 2 頁；斷言 `q=new`、offset 為第 2 頁、`listQueries` 只多一筆。
  - (e) 待套用期間按清除篩選：起始網址含 `role`、`status`、`limit=50`、`offset`，搜尋框輸入「new」後按「清除篩選」；斷言每頁筆數仍為 50、`offset=0`、無 `q`／`role`／`status`，計時器到期後 `listQueries` 沒有任何帶舊文字的請求。
  - (f) 待套用期間輸入新關鍵字後切換篩選：輸入「new」，在計時器前把狀態切到「停用」；斷言網址同時有 `q=new` 與 `status=disabled`，`listQueries` 剛好增加 1 筆，推進計時器後仍只增加 1 筆。
  - (g) 外部改變關鍵字時搜尋框跟著網址：MemoryRouter 起始於 `?q=old`，輸入新文字後導航到 `?q=other`；斷言搜尋框顯示 `other`，計時器到期時網址沒有被寫回「new」。
    [@frontend-developer]
- [ ] 1.2 若紅燈原因落在 hook 層，另在 `frontend/src/features/admin/user-management/use-user-list-params.test.tsx` 補最小層測試（提供待套用文字時 `setStatus` 等取該文字為 `q`），並含一個 `setPage` 的測試（帶待套用文字換頁，以及 `onCreated` 後 `setPage(1)` 仍取該文字）。[@frontend-developer]
- [ ] 1.3 在修正前執行 `pnpm --filter frontend test`，確認 1.1 的五個案例因「舊關鍵字被寫回或搜尋框被改回」而失敗，且既有 S10–S15、S82–S84 測試仍通過；把每個案例的實際紅燈原因（斷言訊息）記在本檔 1.3 下方，紅燈原因若不是預期的交錯而是測試寫錯，先改測試再重跑。[@frontend-developer]

## 2. 修正根因

- [ ] 2.1 依 1.3 的紅燈原因，修 `frontend/src/features/admin/user-management/use-user-list-params.ts` 與／或 `frontend/src/features/admin/user-management/user-list-toolbar.tsx`（design 決定 1–4，不必全採）；同步更新 `frontend/src/features/admin/user-management/user-list-pagination.tsx`、`frontend/src/features/admin/user-management/user-management-view.tsx` 的呼叫，`goToFirstPage`（`onCreated` 呼叫 `setPage(1)`，`user-management-view.tsx:63-70`）與 `use-user-list.ts` 的 `onPageChange: setPage`（含退回最後一頁）也要帶搜尋框文字，以及簽章變動波及的既有測試（`user-list.test.tsx`、`use-user-list-params.test.tsx`、`user-delete.test.tsx`、`user-writes.test.tsx`、`render-user-management.test-helper.tsx` 視實際影響）。不改文案、i18n、樣式、`frontend/src/components/`。1.1 的五個案例轉綠。[@frontend-developer]
- [ ] 2.2 在本檔 2.2 下方記錄：實際修了哪一層（hook、搜尋框或兩者）、為什麼（對應 1.3 的紅燈原因）、哪些假說未成立（system-design §缺陷成因假說）；並說明 system-design 的 classDiagram 是否需要更新：需要就在這裡寫一則註記列出差異（由主 session 交 `sd` 更新，不自行改 system-design.md），不需要就寫「維持不變」。[@frontend-developer]

## 3. 還原 e2e 繞過寫法

- [ ] 3.1 在 `e2e/admin/account-deletion.spec.ts`（`[06-01-S64]` 旅程，約第 159～179 行）移除「先等不帶 `q` 的讀取再切換篩選」的繞過，改為清空關鍵字後立即切換為「已刪除」；改寫該段註解，不再把等待理由寫成 S84，改為說明這是關鍵字延遲與篩選交錯的回歸防線。[@frontend-developer]

## 4. 驗證

- [ ] 4.1 在 worktree 依序執行並全數通過：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`；不列本機 `notecraftapp build`。[@frontend-developer]
- [ ] 4.2 執行 e2e 旅程 `e2e/admin/account-deletion.spec.ts`（`[06-01-S64]`）並通過，輸出貼進 `acceptance.md` 的證據由 acceptance-verifier 收。[@frontend-developer]
- [ ] 4.3 執行 `pnpm check:scenarios --page 06-01` 通過，且 06-01 沒有新增 UNMATCHED、UNKNOWN_ID、MALFORMED；新測試可沿用既有編號（例如 `[06-01-S13]`、`[06-01-S15]`），不得自創編號；`pnpm exec openspec validate user-list-keyword-race --strict` 通過。[@frontend-developer]
