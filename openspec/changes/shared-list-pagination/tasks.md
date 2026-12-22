# Tasks

目標是把分頁網址的整理與寫入、分頁列各收成一份，行為與畫面不變（issue #1130）。依據：

- 行為：[specs/page-url-params/spec.md](./specs/page-url-params/spec.md) 與既有主規格 `page-url-params`、`task-list`、`user-management`、`task-members`
- 做法：[design.md](./design.md)（下文「決策 N」）；差異 D1–D16 見 [system-analysis.md](./system-analysis.md)
- 元件與 props：[ui-design.md](./ui-design.md) §元件樹；裁定：[clarification.md](./clarification.md)
- 請求與回應：[api-contract.md](./api-contract.md)（無 API 變更）

共同約定：

- **TDD**：新行為先寫失敗的測試再實作。標「鎖住現況」的案例先在舊實作上跑綠，換實作後仍要綠。測試與實作在同一個 task 交付。
- **既有測試不改斷言**：只能改 import，或刪掉直接渲染被移除元件的測試並搬走案例（決策 4）。既有斷言變紅代表行為改變，停下回報，不改測試。
- **每組提交前**都跑 `pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`，全過才提交，一組一個 commit。
- **範圍**：不改 `docs/specs/`、`design/`、`backend/`、語言檔、`frontend/src/components/ui/`、`frontend/src/pages/dev-gallery/`；不新增套件。沒有後端、資料表或 API 變更，所以沒有 `[@backend-developer]`、`[@dba]` 的 task，也不必重新產生前端型別。
- 測試標題只在完整驗證某條驗收標準時帶規格 ID；本次新增的案例都不帶，既有 ID 的擁有測試不變。
- 路徑相對於 repo 根目錄；指令在 repo 根目錄執行。

## 1. 共用 hook 與成員列表

- [x] 1.1 擴充 `frontend/src/lib/use-page-params.ts`，測試在 `frontend/src/lib/use-page-params.test.ts`（決策 1）：加上 `RewriteOwnParams`、`tidyOwn`、`writeOwn`、`isTidy`、`update`、`tidyPageSearch`，整理網址的 effect 收進 `usePageParams`；檔頭註解同步。先寫失敗的測試：進入時自家參數與頁次一次整理，只有一次 `REPLACE`，整理前的渲染 `isTidy` 為假、之後為真；已整理的網址不觸發導覽；`tidyOwn` 每次渲染都是新函式也只寫一次；沒有 `tidyOwn` 時 `offset` 等其他參數保留，`tidyOwn` 拿掉 `offset` 時同一次消失；帶字首時照樣整理；`setPage`、`setLimit` 帶上 `writeOwn`，沒給時用 `tidyOwn`；`update` 以傳入的函式取代 `writeOwn`，並與頁次一次寫入；渲染後接連兩次更新都保留。既有案例不改。驗證：`pnpm --filter frontend test src/lib/use-page-params.test.ts`。[@frontend-developer]
- [x] 1.2 `frontend/src/features/task-management/task-detail/members/use-member-list-params.ts` 拿掉自己的 `useSearchParams` 與整理 effect，只留字首與 `fitTotal`（決策 2）；同目錄 `use-member-list-params.test.tsx` 先補一條鎖住現況的案例：`offset=20&mm_page=abc&mm_limit=30` 整理後只留 `offset=20` 與其他參數（D4）。保持綠：該檔既有案例、`use-member-list.test.tsx`、`member-list-panel.test.tsx`、`members-tab.test.tsx`。驗證：`pnpm --filter frontend test src/features/task-management/task-detail/members`。[@frontend-developer]

## 2. 使用者列表與任務列表改用共用 hook（可平行）

- [x] 2.1 `frontend/src/features/admin/user-management/use-user-list-params.ts` 改用 `usePageParams`（決策 2；D3–D10）：寫入函式只寫 `q`、`role`、`status` 並拿掉 `offset`；刪掉 `useTidyUrl` 與自己的 `setPage`、`setLimit`；`useSearchParams` 只讀。先在同目錄 `use-user-list-params.test.tsx` 補鎖住現況的案例：`from=mail&role=nobody&page=abc&limit=30` 只取代一次就變成 `from=mail`；換頁與改每頁筆數時舊的 `offset` 不在網址。保持綠：該檔既有案例（含 `[06-01-S10]`–`[06-01-S15]` 與 issue #952 那一組）、`user-list.test.tsx`（`[06-01-S93]`–`[06-01-S96]`、`[06-01-S98]`、`[06-01-S99]`）、`user-writes.test.tsx`。`use-user-list.ts` 不改。驗證：`pnpm --filter frontend test src/features/admin/user-management`。[@frontend-developer]
- [x] 2.2 `frontend/src/features/task-management/task-list/use-task-list-params.ts` 改用 `usePageParams`（決策 2；D3–D12）：寫入函式只寫四個篩選；`tidyOwn` 隨 `outputTypeKeys` 以 `useMemo` 產生；`ready` 用 `isTidy`；`tidyTaskListSearch` 改呼叫 `tidyPageSearch`；`correctOverflow` 以 `update` 寫入網址上已套用的關鍵字與目的頁；篩選的 setter 留在同檔的小 hook，每個函式不超過 80 行。先在同目錄 `use-task-list-params.test.tsx` 補鎖住現況的案例：`status=draft&offset=20&page=abc` 整理成 `status=draft&offset=20`；搜尋框文字還沒套用時換頁、改每頁筆數、改篩選都一併寫入，超過 200 字時寫入 200 字；還有未套用文字時 `correctOverflow` 寫的是網址上的關鍵字，且 `keyword` 在網址中的位置不變；名單由未知變已知的那次渲染，網址還沒整理時 `ready` 為假。保持綠：該檔既有案例（含 `[03-01-S18]`–`[03-01-S20]`、`[03-01-S66]`、`[03-01-S73]`）與同目錄的 `task-list-pagination.test.tsx`、`task-list-toolbar.test.tsx`、`task-list-states.test.tsx`、`task-list-cache.test.ts`。`task-list-area.ts`、`use-task-list.ts` 不改。驗證：`pnpm --filter frontend test src/features/task-management/task-list`。[@frontend-developer]

## 3. 共用分頁元件

- [x] 3.1 新增 `frontend/src/components/list-pagination.tsx` 與 `frontend/src/components/list-pagination.test.tsx`，props 照決策 3；只 import `components/ui/pagination`、`components/ui/list-toolbar` 與 `lib/use-page-params`，不 import i18n。先寫失敗的測試，兩種版型都跑：預設版型沒有看得見的「每頁顯示」、選單以 `aria-label` 命名；`showPageSizeLabel` 版型有看得見的文字、選單名稱相同且沒有 `aria-label`；導覽區、上一頁、下一頁的名稱來自 `labels`；`formatInfo` 與 `formatPageSizeOption` 的結果有渲染出來。搬入 `member-list-pagination.test.tsx` 的兩個案例（摘要加換頁與改每頁筆數；`page` 大於頁數時顯示最後一頁）；另驗單頁時上一頁與下一頁停用、選到不在 `PAGE_SIZES` 的值不回呼。驗證：`pnpm --filter frontend test src/components/list-pagination.test.tsx`；`pnpm --filter frontend lint`。[@frontend-developer]

## 4. 三個呼叫端換成共用元件

依序做，4.3 最後，因為它校正的常駐文件涵蓋三個呼叫端。

- [x] 4.1 `frontend/src/features/admin/user-management/user-management-view.tsx` 改用 `ListPagination`，不傳 `showPageSizeLabel`，文字用 `admin` 的 `pagination.*`；刪除同目錄 `user-list-pagination.tsx`。保持綠：`user-list.test.tsx` 的「pagination」一組與導覽區名稱斷言（不改）。驗證：`pnpm --filter frontend test src/features/admin/user-management`。[@frontend-developer]
- [x] 4.2 `frontend/src/features/task-management/task-list/task-table-card.tsx` 改用 `ListPagination`，傳 `showPageSizeLabel`、`pageCount={area.totalPages}`，文字用 `taskList` 的 `pagination.*`；只在列表有列時顯示的條件不變；刪除同目錄 `task-list-pagination.tsx`。`task-list-pagination.test.tsx` 留在原位、斷言不改（決策 4），保持綠；`task-list-states.test.tsx` 也保持綠。驗證：`pnpm --filter frontend test src/features/task-management/task-list`。[@frontend-developer]
- [x] 4.3 `frontend/src/features/task-management/task-detail/members/member-list-panel.tsx` 改用 `ListPagination`，傳 `showPageSizeLabel`，頁數以 `Math.max(1, Math.ceil(total / limit))` 在這裡算，文字用 `taskDetail` 的 `members.pagination.*`，導覽區名稱維持「成員清單分頁」；沒有顯示條件的現況不變。先在同目錄 `member-list-panel.test.tsx` 補鎖住現況的案例：導覽區名稱是「成員清單分頁」、看得見「每頁顯示」、沒有成員時是「共 0 筆 · 第 1 / 1 頁」。再刪除 `member-list-pagination.tsx` 與 `member-list-pagination.test.tsx`（案例已在 3.1 搬走）。三個呼叫端都換完後，在同一個 task 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`：§目錄 的 `components/` 那一行補上列表分頁列；§頁面與功能元件 的 `TaskListPage`、`TaskDetailPage`、`UserManagementPage` 三列規劃時已改，與程式一致就不動；§決策紀錄 加一列「已落地並依實作校正」，照 `openspec/config.yaml` 的四條常駐文件寫法。驗證：`pnpm --filter frontend test src/features/task-management/task-detail/members`；`pnpm check:specs`；`grep -rnE "UserListPagination|TaskListPagination|MemberListPagination" frontend/src docs/diagrams` 只剩 `task-list-pagination.test.tsx` 與 `frontend/src/components/ui/pagination.test.tsx:3` 的檔頭註解與歷史決策紀錄。[@frontend-developer]

## 5. 整合檢查

- [ ] 5.1 完整前端檢查：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`、`node scripts/check-component-reuse.mjs`、`pnpm format:check` 全過。另確認 D1：`grep -rnE "writePageParams|setSearch\b" frontend/src/features/admin/user-management frontend/src/features/task-management/task-list frontend/src/features/task-management/task-detail/members` 沒有命中；`git diff --stat origin/main...HEAD -- backend design docs/specs frontend/src/lib/i18n frontend/src/components/ui frontend/src/pages` 沒有輸出。[@frontend-developer]
- [ ] 5.2 受影響的 E2E，spec 檔不改：先以 `lsof` 確認 5762、8762 與 4319（郵件 stub；已有一個在跑就沿用）三個埠，前兩個要空著，再跑 `E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762 pnpm --filter e2e test --project=chromium admin/user-management.spec.ts task-management/task-list.spec.ts task-management/task-list-layout.spec.ts task-management/task-list-tabs.spec.ts task-management/task-detail.spec.ts task-management/task-detail-tabs.spec.ts task-management/task-members.spec.ts`，全過；失敗就修實作，不改斷言。改權限矩陣的 `task-list-matrix.spec.ts` 與 `task-members-access.spec.ts` 要接在整套 chromium 之後跑，由 CI 的 `e2e` job 驗證。[@frontend-developer]

## Workflow follow-up

- 審查、驗收與歸檔依 `openspec/config.yaml` 的 `operations`；驗收報告註明 F4 沒有自動檢查。
- 畫面對照依 ui-design §版面與控制項對照，在 1470 與 390 兩個寬度確認三處分頁列改前改後相同。
- 與 #767 並行：後合併的先併入 main，再重跑完整 CI。
