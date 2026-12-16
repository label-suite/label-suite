# Tasks

目標是讓兩個列表頁的網址頁次只記 `page`、換算只在一處，並交付規格 06-01 的 `06-01-S93`–`S99`（共 7 條，規格 06-01 §帳號列表 第 7～11 條、Q22）；任務列表行為不變。依據的文件：

- 行為：本 change 的 spec delta `specs/page-url-params/spec.md`、`specs/user-management/spec.md`（`task-list` 不需 delta，見 [proposal.md](./proposal.md) §Capabilities）
- 請求與回應：[api-contract.md](./api-contract.md)（無 API 變更）
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 網址狀態、畫面狀態、元件位置：[ui-design.md](./ui-design.md)
- 裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」「P」指 clarification，「sd」指 system-design，「ud」指 ui-design。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單不新增任何套件，也沒有後端、資料表、migration 或 API 變更，所以沒有 `[@backend-developer]`、`[@dba]` task，也沒有「重新產生 openapi.json 與前端型別」那一步（api-contract：無變更）。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄。
- **驗收 ID**：完整驗證某條驗收標準 Then 的測試，標題開頭帶 `[06-01-S<n>]`；沒有規格 ID 的 Scenario 不帶 ID，標題寫 spec 的 Scenario 名稱。`S93`–`S96`、`S98`、`S99` 由 `frontend/src/features/admin/user-management/user-list.test.tsx` 擁有；`S97` 由 e2e 擁有（要真瀏覽器的上一頁）；e2e 的其他使用者管理測試不帶 ID，避免兩層重複擁有。
- **測試層**依 testing-agent-rules T1：前端測試與原始碼同目錄；共用層測試在 `frontend/src/lib/`；E2E 放 `e2e/admin/`、`e2e/task-management/`。
- **前端全套檢查**（每組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762`，跑之前以 `lsof` 確認兩個埠空著，被占用就換。
- **常駐文件**：`frontend-routes.mdx` 在規劃階段已寫進「規劃」的內容。task 內的「依實作校正」是把與實際不符的地方改成實際，一致就不動；照 `openspec/config.yaml` context 的四條寫法約束（正文只寫現況、不寫 issue 編號與決議代號、在 §決策紀錄 新增一列、理由最多一句）。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 不動。
- **共用層**：本單動 `frontend/src/lib/`（新增 `use-page-params.ts` 與其測試），不改 `frontend/src/app/`、`frontend/src/components/`、`frontend/src/features/app-shell/`、`backend/app/core/`。因為動到共用層，**派工時不與其他產品程式單同波**。
- **提交**：每組完成、通過該組的檢查後提交，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build、測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：不改 `docs/specs/`（規格 06-01 的回寫已完成）、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。原型兩頁的同步由主 session 另開 `[UI]` 單，不在本單。例外：ops 在歸檔前依 `AGENTS.md` §Spec delivery progress 改 `docs/specs/06-admin/index.mdx` 的實作進度格（4.1）。
- **F4 的自動檢查尚待建置**（Q7）：本單不建，驗收報告要註明；不得把它寫成已通過。

## 1. 共用 hook（共用層）

- [ ] 1.1 新增 `frontend/src/lib/use-page-params.ts` 與 `frontend/src/lib/use-page-params.test.ts`（純函式；若有需要 router 的 hook 行為，另放 `frontend/src/lib/use-page-params.test.tsx`）（D1、D2、D3、D5；sd §分層與類別；spec `page-url-params` 全部 Requirement）。匯出 `usePageParams`、`PAGE_SIZES`（20、50、100）、`DEFAULT_PAGE_SIZE`（20）、`PageSize` 型別，以及讀取、寫回、換算 `offset = (page - 1) * limit` 三個函式（名稱以 sd 為準，不另改；sd 的 `clampPage` 沒有呼叫者，不實作，R4）。測試案例：預設值省略（第 1 頁、每頁 20 筆）；`limit` 為 30、0、空字串時當 20；`page` 為 `0`、`-2`、`1.5`、`abc`、空字串、`99999999999999999999` 時當第 1 頁；`007` 讀成第 7 頁並寫回 `page=7`；`limit=100` 且第 1 頁時範圍是 `limit=100&offset=0`、`page=3` 每頁 20 筆時 `offset=40`；寫回時不認識的參數原樣保留、順序不變；網址有重複的 `page`（`page=2&page=3`）或 `limit` 時，寫回收斂成一個（沿用 `writeTaskListParams` 的做法）；寫入用取代（`replace`）、不新增瀏覽紀錄；共用 hook 不讀、不寫 `offset`。不得出現頁面專屬參數（`keyword`、`q`、`role`、`status`）。驗證：`pnpm --filter frontend test -- src/lib/use-page-params` 全綠，再跑前端全套檢查。[@frontend-developer]

## 2. 兩頁改用共用 hook（可平行）

兩個 task 在不同的功能目錄，互不 import（F1），可平行；都只依賴 1.1；兩者都不改 `frontend-routes.mdx`，該文件由 2.3 統一校正。

- [ ] 2.1 任務列表改用共用 hook（D2、D4、D5；sd §關鍵情境；ud §兩頁的網址狀態；行為不變）：`frontend/src/features/task-management/task-list/use-task-list-params.ts` 刪掉自己的 `PAGE_SIZES`、`readLimit`、`readPage` 與 `(page - 1) * limit`，改由 `@/lib/use-page-params` 讀、整理、寫、換算；語言切換後超出停最後一頁的判斷（Q25、S66）與其他情況回第 1 頁仍留在這個檔案。同步更新 `frontend/src/features/task-management/task-list/use-task-list-params.test.tsx`（案例與斷言不變；補一條 `page=007` 整理成 `page=7` 與一條不認得的參數保留）以及引用 `PAGE_SIZES`／`PageSize` 的檔案（先 `rg "PAGE_SIZES|PageSize" frontend/src` 找出，包含 `task-list-pagination.tsx`、`task-list-view.tsx` 的 import 改為指向 `@/lib/use-page-params`）。驗證：`pnpm --filter frontend test -- src/features/task-management` 全綠（既有 `[03-01-S18]`、`[03-01-S20]`、`[03-01-S66]` 等測試不改斷言也要綠），再跑前端全套檢查。[@frontend-developer]

- [ ] 2.2 使用者管理改記 `page`（D3、D4、D5、D6；sd §關鍵情境；ud §兩頁的網址狀態、§畫面狀態；spec `user-management` 的 MODIFIED「列表分頁並保留查詢條件」與 ADDED「查詢條件寫進網址」與「無效或舊的網址整理成第 1 頁」）：
  - `frontend/src/features/admin/user-management/use-user-list-params.ts`：刪掉自己的 `PAGE_SIZES`、`PageSize`（第 24–26 行）、`readLimit`、`readOffset`、`offset` 欄位與 `Math.floor(params.offset / params.limit) + 1`、`(Math.max(1, page) - 1) * params.limit`；網址只記 `q`、`role`、`status`、`limit`、`page`，頁次與每頁筆數交給共用 hook；寫網址時保留不認得的參數（Q4，現況會整條重組、丟掉它們）；進入頁面時整理一次網址（取代，Q6）並明確把 `offset` 從網址拿掉、不換算（Q2，這是這個 hook 自己的處理，不放進共用 hook）；查詢用正規化後的值，不另設擋請求的旗標（D6；格式合法但超出的頁次會先送一次請求再回第 1 頁）。
  - **函式長度**：`useUserListParams` 目前正好 80 行，是 `eslint.config.js` 的 `max-lines-per-function`（80）上限（`use-user-list-params.ts:114` 起）；進入時整理網址的 effect、搜尋框待套用文字與各個 setter 都不得留在同一個函式裡。setter 移到同檔的 helper hook（比照任務列表 `use-task-list-params.ts` 的 `useParamSetters`），進入時整理網址的 effect 與 ready 判斷各抽成同檔的小函式／hook；每個函式 ≤ 80 行、檔案 ≤ 300 行（`code-size-limits`），不得靠 `eslint-disable` 過關。
  - `frontend/src/features/admin/user-management/user-list-pagination.tsx`：`PAGE_SIZES`、`PageSize` 改由 `@/lib/use-page-params` import，`use-user-list-params.ts` 不再匯出它們（先 `rg "PAGE_SIZES|PageSize" frontend/src/features/admin` 確認沒有別處引用）。
  - `frontend/src/features/admin/user-management/use-user-list.ts:87`（`pastLastPage` 的 effect）：頁次超過最後一頁時改為 `onPageChange(1)` 回第 1 頁並整理網址，不再 `onPageChange(page.totalPages)`；這適用每一個「回應空頁且 `total > 0`」，包含在最後一頁刪掉最後一列之後，與任務列表一致、維護者已接受（D7）；修正完成前維持保留舊列／骨架，不顯示空白或「找不到符合條件的使用者」；檔頭註解同步改正（原文寫「moved back to the last」）。
  - 測試：`frontend/src/features/admin/user-management/use-user-list-params.test.tsx` 的所有 `rg offset` 命中（輸入網址、期望網址、`offset` 欄位與換頁案例）都改為 `page` 或刪除，含 `[06-01-S14]` 換頁案例；`frontend/src/features/admin/user-management/user-list.test.tsx` 的所有 `?offset=` 輸入網址與期望網址改為 `page`（先 `rg offset` 列出命中；原有的 211、222、260 行是其中三處；對 API 請求 `offset` 的斷言不改，因為請求仍是 `limit`／`offset`）；「moves an offset past the last page back to the last page」測試「moves an offset past the last page back to the last page」改寫為 `[06-01-S95]`（超出回第 1 頁）；另新增一個測試擁有「刪掉最後一頁最後一列後回第 1 頁」（spec Scenario，無規格 ID，標題寫 Scenario 名稱）；`frontend/src/features/admin/user-management/user-writes.test.tsx:165` 的 `?q=n&offset=20` 改為 `?q=n&page=2`。
  - 新增測試（寫在 `user-list.test.tsx`，標題帶規格 ID，Scenario 名稱沿用 spec）：`[06-01-S93]` 查詢條件寫進網址（關鍵字、角色、狀態、`limit=50`、`page=2`，重新整理後還原）；`[06-01-S94]` 網址上的頁次無效（`0`、`-1`、`1.5`、`abc`，各一次）；`[06-01-S95]` 網址上的頁次超過最後一頁（結果共 2 頁開 `page=9`，顯示第 1 頁、網址沒有 `page`、不出現「找不到符合條件的使用者」）；`[06-01-S96]` 前導零（`page=007` 顯示第 7 頁、網址 `page=7`、請求 `offset=120`）；`[06-01-S98]` 保留不認得的參數（`?from=mail&page=abc` 整理成 `?from=mail`）；`[06-01-S99]` 舊連結（`?q=lin&offset=20` 整理成 `?q=lin`，請求 `limit=20&offset=0`，不換算）；另補「待套用期間清空關鍵字後改每頁筆數」與「待套用期間輸入新關鍵字後換頁」兩個 spec Scenario 的新網址斷言（`page=2`、沒有 `offset`）。
  - 驗證：`pnpm --filter frontend test -- src/features/admin` 全綠；`rg "offset" frontend/src/features/admin/user-management --glob '!*.test.tsx'` 除了送 API 的 `limit`／`offset` 參數與「拿掉 `offset`」那一處外沒有命中；再跑前端全套檢查。[@frontend-developer]

- [ ] 2.3 依實作校正常駐文件 `docs/diagrams/architecture/frontend-routes.mdx`（兩頁同一份文件，所以放在 2.1、2.2 之後，避免平行編輯衝突）：§路由 `/admin/user-management` 列、§頁面與功能元件 `TaskListPage`／`UserManagementPage` 兩列、§目錄 `lib/` 列確認含 `use-page-params`，移除任何「目前實作仍用 `offset`」的句子；§決策紀錄 新增一列。照 context 四條寫法約束（正文只寫現況、不寫 issue 編號與決議代號、理由最多一句）。驗證：`pnpm check:specs` 通過；`rg "offset" docs/diagrams/architecture/frontend-routes.mdx` 沒有把使用者管理網址寫成 `offset` 的句子。[@frontend-developer]

## 3. E2E

- [ ] 3.1 `e2e/admin/user-management.spec.ts`（授權用既有 `storageState`）：把斷言 API 請求為 `{ limit: "20", offset: "0" }` 的既有案例（約第 656 行）保持不變，並新增：換到第 2 頁後網址是 `page=2` 且沒有 `offset`、請求 `offset=20`，重新整理後還原；開 `?offset=20` 進入，顯示第 1 頁、網址沒有 `offset`、請求 `offset=0`；開 `?page=9`（結果只有 1 頁）顯示第 1 頁且網址沒有 `page`；`[06-01-S97]`：從儀表板進入 `?page=9`，網址被整理後按瀏覽器的上一頁回到儀表板，不回到 `page=9`。驗證：`E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762 pnpm --filter e2e test admin/user-management.spec.ts`；`pnpm --filter e2e test:static`。[@frontend-developer]

- [ ] 3.2 `e2e/task-management/task-list-layout.spec.ts`：任務列表現有的 `page=9`（約第 474 行）與 `page=3`（約第 500 行）案例保持綠；新增一條 `page=007` 進入：只斷言網址整理成 `page=7` 且列表請求帶 `offset=120`（每頁 20 筆）；畫面內容由單元測試負責，e2e 不斷言。驗證：`E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762 pnpm --filter e2e test task-management/task-list-layout.spec.ts task-management/task-list-tabs.spec.ts`；`pnpm --filter e2e test:static`。[@frontend-developer]

## 4. 規格進度與驗收證據

- [ ] 4.1 規格實作進度（`AGENTS.md` §Spec delivery progress）：更新 `docs/specs/06-admin/index.mdx` 規格一覽表 06-01 那一列的實作進度格，補上本單交付的 `06-01-S93`–`S99`（使用者管理查詢條件寫進網址、無效與超出頁次、前導零、保留不認得的參數、舊連結位移量參數）、產品 PR 與驗收證據；只改這一格，不動規格頁、PRD、原型與其他格。驗證：`pnpm check:specs` 通過；`pnpm check:scenarios --page 06-01` 回報 0 個 `NO_OWNER`、`OWNER_UNTAGGED`、`MALFORMED`、`UNKNOWN_ID` finding（`S93`–`S96`、`S98`、`S99` 的擁有測試在 `user-list.test.tsx`，`S97` 在 e2e）。驗收報告註明「F4 檢查仍待建置」。[@ops]

## Workflow follow-up

以下是驗收、歸檔與合併的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後交由 code-reviewer 審查（跨模型）；修正由實作角色另開 commit。再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：`acceptance.md` 的「規格頁驗收標準覆蓋」表列出 06-01 的 `S93`–`S99`；使用者管理手動步驟含 `?offset=20` 舊連結、`?page=9`、`?page=007` 與上一頁；任務列表手動步驟確認行為不變；註明 F4 檢查仍待建置；畫面無視覺變更，「畫面對照」只做分頁列回歸（ud §版面與控制項對照，1470 與 390）。
- 主 session：原型兩頁（`user-management.html`、`task-list.html`）夾到最後一頁與 `/^[1-9]\d*$/` 判斷的同步，依 clarification Q1 開 `[UI]` 單，不擋本單。
- 驗收通過後由 ops 執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
