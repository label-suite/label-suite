# Tasks

前置：在此 worktree 先執行一次 `pnpm install`（worktree 沒有 node_modules），再跑下面任何 `pnpm` 指令。全程沒有後端、API、資料表、常駐文件異動，故沒有 openapi 重產與 `[@dba]` task。

## 1. 先寫五種觸發的失敗測試並確認紅燈

- [x] 1.1 在 `frontend/src/features/admin/user-management/user-list.test.tsx` 新增七個案例，每個都有 `it("…")` 標題並寫明對應的 specs delta Scenario。計時器照 `user-writes.test.tsx:862` 的寫法：`vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })`、`userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`，在 `act` 內推進 300 ms 後再 `waitFor`。沿用 `render-user-management.test-helper.tsx` 與既有 API mock。每個案例都斷言網址、搜尋框文字、最後一次列表請求的參數（`listQueries`），並在推進計時器之後再斷言一次。案例：
  - (a) 待套用期間清空關鍵字後切換狀態：起始網址 `q=old&offset=20`，清空搜尋框、不推進計時器切到「已刪除」；斷言網址無 `q`、`status=deleted`、`offset=0`，請求不含 `q`，一次操作只多一筆請求。
  - (b) 待套用期間清空關鍵字後切換角色：同 (a) 改切換角色，斷言 `role=super_admin`、`offset=0`、無 `q`。
  - (c) 待套用期間清空關鍵字後改每頁筆數：起始同 (a)，改為 50；斷言 `limit=50`、`offset=0`、`q` 不回舊值。
  - (d) 待套用期間輸入新關鍵字後換頁（放在 `pagination` 區塊）：搜尋框改成「new」後換到第 2 頁；斷言 `q=new`、offset 為第 2 頁、`listQueries` 只多一筆。
  - (e) 待套用期間按清除篩選：起始網址含 `role`、`status`、`limit=50`、`offset`，搜尋框輸入「new」後按「清除篩選」；斷言每頁筆數仍為 50、`offset=0`、無 `q`／`role`／`status`，計時器到期後 `listQueries` 沒有任何帶舊文字的請求。
  - (f) 待套用期間輸入新關鍵字後切換篩選：輸入「new」，在計時器前把狀態切到「停用」；斷言網址同時有 `q=new` 與 `status=inactive`，`listQueries` 剛好增加 1 筆，推進計時器後仍只增加 1 筆。
  - (g) 外部改變關鍵字時搜尋框跟著網址：MemoryRouter 起始於 `?q=old`，輸入新文字後導航到 `?q=other`；斷言搜尋框顯示 `other`，計時器到期時網址沒有被寫回「new」。
    [@frontend-developer]
- [x] 1.2 若紅燈原因落在 hook 層，另在 `frontend/src/features/admin/user-management/use-user-list-params.test.tsx` 補最小層測試（提供待套用文字時 `setStatus` 等取該文字為 `q`），並含一個 `setPage` 的測試（帶待套用文字換頁，以及 `onCreated` 後 `setPage(1)` 仍取該文字）。[@frontend-developer]
      紀錄：紅燈落在 hook 層（1.3 的 (a)–(d)、(f)），所以補了 hook 層測試：狀態、角色、每頁筆數、換頁、`setPage(1)`、清除篩選各一，外加改寫既有的「drops the offset」案例。這些測試用的是修正後的介面（`text`／`setText`），修正前跑的結果是 8 個案例都 `TypeError: view.result.current.setText is not a function`；因 pre-commit 會跑 `tsc -b`，它們與修正放在同一個 commit。
- [x] 1.3 在修正前執行 `pnpm --filter frontend test`，確認 1.1 的五個案例因「舊關鍵字被寫回或搜尋框被改回」而失敗，且既有 S10–S15、S82–S84 測試仍通過；把每個案例的實際紅燈原因（斷言訊息）記在本檔 1.3 下方，紅燈原因若不是預期的交錯而是測試寫錯，先改測試再重跑。[@frontend-developer]

  紅燈紀錄（2026-12-07，修正前 `pnpm --filter frontend test`：6 failed／2333 passed，失敗的只有本次新增的案例，既有 S10–S15、S82–S84 全綠）：
  - 測試寫法先修過一次：照 1.1 用 `userEvent.setup({ advanceTimers })` 搭配假的 `setTimeout` 時，七個案例都在 5000 ms 逾時，原因是 Testing Library 每個非同步步驟結束都用 0 ms 的 `setTimeout` 排空，假計時器下永不觸發。改為以 `vi.stubGlobal("jest", …)` 讓 Testing Library 認得假計時器，並以不推進時鐘的輪詢（`whileThePauseHolds`）取代 `waitFor`，避免等待時把 300 ms 延遲推過去。修正後的紅燈如下，都是預期的交錯：
  - (a) 狀態：`expected '/admin/user-management?q=old&status=deleted' to be '/admin/user-management?status=deleted'`——切換狀態時把網址上的舊 `q=old` 整串寫回，送出 `q=old&status=deleted` 的查詢；延遲到點後才再送一次不帶 `q` 的查詢（一次操作兩筆查詢）。
  - (b) 角色：`expected '/admin/user-management?q=old&role=super_admin' to be '/admin/user-management?role=super_admin'`，同 (a)。
  - (c) 每頁筆數：`expected '/admin/user-management?q=old&limit=50' to be '/admin/user-management?limit=50'`，同 (a)。
  - (d) 換頁：`expected '/admin/user-management?q=old&offset=20' to be '/admin/user-management?q=new&offset=20'`——換頁帶的是網址舊值而不是搜尋框的「new」。
  - (e) 清除篩選：搜尋框 `toHaveValue("")` 實得 `new`——清除篩選把網址 `q` 寫成空字串，與搜尋框的「已套用」相同，搜尋框不認為是外部改變，文字與計時器都留著，到點後會把「new」寫回。
  - (f) 新關鍵字加篩選：`expected '/admin/user-management?status=inactive' to be '/admin/user-management?q=new&status=inactive'`——切換篩選沒帶搜尋框的「new」。
  - (g) 外部改變：修正前即通過（既有行為），保留為不倒退的防線。
  - 另以一次性探測確認：jsdom 中延遲到點後搜尋框沒有被改回「old」（假說 2 的鏡像回寫未在此重現），列表最後落在正確條件，但中間多送了一筆 `q=old&status=deleted`。
  - 案例 (f) 的網址寫成 `status=inactive`：「停用」在 API 與網址的值是 `inactive`，`disabled` 會被當成未設定（`use-user-list-params.test.tsx` 既有案例），specs delta 與 1.1 寫的 `status=disabled` 是筆誤。

## 2. 修正根因

- [x] 2.1 依 1.3 的紅燈原因，修 `frontend/src/features/admin/user-management/use-user-list-params.ts` 與／或 `frontend/src/features/admin/user-management/user-list-toolbar.tsx`（design 決定 1–4，不必全採）；同步更新 `frontend/src/features/admin/user-management/user-list-pagination.tsx`、`frontend/src/features/admin/user-management/user-management-view.tsx` 的呼叫，`goToFirstPage`（`onCreated` 呼叫 `setPage(1)`，`user-management-view.tsx:63-70`）與 `use-user-list.ts` 的 `onPageChange: setPage`（含退回最後一頁）也要帶搜尋框文字，以及簽章變動波及的既有測試（`user-list.test.tsx`、`use-user-list-params.test.tsx`、`user-delete.test.tsx`、`user-writes.test.tsx`、`render-user-management.test-helper.tsx` 視實際影響）。不改文案、i18n、樣式、`frontend/src/components/`。1.1 的五個案例轉綠。[@frontend-developer]
- [x] 2.2 在本檔 2.2 下方記錄：實際修了哪一層（hook、搜尋框或兩者）、為什麼（對應 1.3 的紅燈原因）、哪些假說未成立（system-design §缺陷成因假說）；並說明 system-design 的 classDiagram 是否需要更新：需要就在這裡寫一則註記列出差異（由主 session 交 `sd` 更新，不自行改 system-design.md），不需要就寫「維持不變」。[@frontend-developer]
      紀錄：
  - **修在哪一層**：兩者都動，根因在 hook。`use-user-list-params.ts` 改為持有搜尋框文字（`text`／`setText`）與 300 ms 延遲；共用的 `update` 寫網址時以搜尋框當下文字（修剪後）為 `q`，除非該次變更自己指定 `q`；延遲用 `useEffectEvent` 呼叫最新的 `update`，不因 setter 換身分而重置；延遲在「關鍵字已等於網址 `q`」時自動作廢，所以篩選、換頁寫入後到點不再多送一次查詢；`clearFilters` 一併清空文字。`user-list-toolbar.tsx` 改為只顯示 `text`、回報 `onTextChange`，不再持有 `text`／`applied` 與計時器。`user-management-view.tsx` 改傳 `text`／`setText`。`goToFirstPage`（`onCreated`）與 `use-user-list.ts` 的 `onPageChange` 都呼叫 hook 的 `setPage`，因此不改呼叫端就帶著搜尋框文字；`user-list-pagination.tsx` 不必改。`SEARCH_DELAY_MS` 從搜尋框搬到 hook。
  - **為什麼**：1.3 的 (a)–(d)、(f) 都是 `update` 從網址讀 `q` 再整串寫回（假說 1，寫入來源錯位）；換頁元件不在搜尋框內，只有把文字放在 hook 才能讓所有寫入共用同一份「目前的關鍵字」。(e) 則是搜尋框以「網址 `q` ≠ 已套用」判斷外部改變，清除篩選寫入的空 `q` 恰等於已套用值而被忽略；改成文字由 hook 持有、`clearFilters` 直接清空，外部改變只看網址 `q` 相對上一次渲染是否真的變了（決定 3），(g) 的上一頁仍會覆蓋文字。
  - **未成立的假說**：假說 2（鏡像比對把搜尋框改回舊值）在 jsdom 沒有重現，修正前的探測顯示到點後搜尋框仍為空；但新的寫法已不再依賴該比對，瀏覽器中若有此時序也一併消失，由還原後的 e2e 旅程守住。放大因素（setter 換身分使計時器重置）在測試中沒有造成可觀察的錯誤，仍以 `useEffectEvent` 依決定 4 處理。
  - **system-design classDiagram 需要更新**（交主 session 給 `sd`，本角色未改 system-design.md）：
    - `UserListToolbar`：移除 `q : string`、`text : string`、`applied : string`、`onQueryChange(q)`；改為 `text : string`（由 props 傳入）與 `onTextChange(text)`；保留 `onRoleChange(role)`、`onStatusChange(status)`。
    - `useUserListParams`：新增 `text : string`、`setText(text)`，以及持有 300 ms 延遲（`SEARCH_DELAY_MS`）；移除 `setQuery(q)`；`setRole`、`setStatus`、`setLimit`、`setPage` 寫入時以 `text` 修剪後為 `q`；`clearFilters()` 一併清空 `text`。
    - 關係不變（`UserManagementView` 仍連到三者，`useUserListParams` 讀寫網址）；時序圖中「搜尋框 (text, applied)」改為「useUserListParams (text)」，計時器由 hook 持有。

## 3. 還原 e2e 繞過寫法

- [x] 3.1 在 `e2e/admin/account-deletion.spec.ts`（`[06-01-S64]` 旅程，約第 159～179 行）移除「先等不帶 `q` 的讀取再切換篩選」的繞過，改為清空關鍵字後立即切換為「已刪除」；改寫該段註解，不再把等待理由寫成 S84，改為說明這是關鍵字延遲與篩選交錯的回歸防線。[@frontend-developer]
      紀錄：還原後的旅程對修正前的程式（`de4bee69` 的 hook、搜尋框、view）連跑 3 次都失敗：`page.waitForResponse: Test timeout of 120000ms exceeded`，等不到不帶 `q` 的「已刪除」列表；對修正後的程式通過，確認它確實是這個缺陷的回歸防線。

## 4. 驗證

- [x] 4.1 在 worktree 依序執行並全數通過：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`；不列本機 `notecraftapp build`。[@frontend-developer]
- [x] 4.2 執行 e2e 旅程 `e2e/admin/account-deletion.spec.ts`（`[06-01-S64]`）並通過，輸出貼進 `acceptance.md` 的證據由 acceptance-verifier 收。[@frontend-developer]
- [x] 4.3 執行 `pnpm check:scenarios --page 06-01` 通過，且 06-01 沒有新增 UNMATCHED、UNKNOWN_ID、MALFORMED；新測試可沿用既有編號（例如 `[06-01-S13]`、`[06-01-S15]`），不得自創編號；`pnpm exec openspec validate user-list-keyword-race --strict` 通過。[@frontend-developer]
      紀錄（2026-12-07）：lint、typecheck、build 結束碼皆 0；`pnpm --filter frontend test` 141 個檔案、2346 個測試全過；e2e `admin/`（含 `account-deletion.spec.ts`、`account-deletion-acceptance.spec.ts`、`user-management.spec.ts`）以 `E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010` 跑 33 passed，`--repeat-each=3` 跑 97 passed；`check:scenarios --page 06-01`：90 scenarios、covered 88、exempt 2、unmatched 0、undetermined 0、0 finding；`openspec validate --strict`：valid。
