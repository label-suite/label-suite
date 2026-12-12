# Tasks

行為以本 change 的兩份 spec delta 為準，元件位置與預期以 [ui-design.md](./ui-design.md) 為準，做法以 [design.md](./design.md) 為準，裁定以 [clarification.md](./clarification.md) 為準。本次沒有後端、API、資料庫與常駐文件異動，只有一個前端群組。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。JavaScript 用 `pnpm`，不得出現 `npm install`。
- **TDD**：先寫失敗的測試，確認紅燈原因是變體仍為 `default`，再改實作到通過；測試與實作在同一個 task 交付。
- **範圍**：不改 `frontend/src/components/ui/button.tsx`、`frontend/src/components/blocked-screen.tsx`、`design/prototype/`、`design/system/tokens/`、`docs/specs/`；列上「編輯」不動。
- **埠**：測試、開發伺服器與 E2E 不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 帶 `E2E_BASE_URL=http://localhost:5740 E2E_API_URL=http://localhost:8740`，跑之前以 `lsof -nP -iTCP:5740 -sTCP:LISTEN` 與 `lsof -nP -iTCP:8740 -sTCP:LISTEN` 確認空著，被占用就換一個五位數的空埠。
- **提交**：以 `git commit -o <路徑>` 指定檔案，不用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。

## 1. 前端：三顆按鈕改用 cta 並補對照

- [ ] 1.1 先寫失敗的測試（spec `task-list`「新增任務是主要行動」「列上編輯不是主要行動」，spec `user-management`「新增使用者使用 cta 變體」「新增表單的儲存使用 cta 變體」「編輯表單的儲存使用 cta 變體」「送出中的儲存不可重複送出」）：
  - `frontend/src/features/task-management/task-list/task-list-toolbar.test.tsx`：「新增任務」是 `asChild` 的連結，以 `getByRole("link", { name: "新增任務" })` 查，斷言 `data-variant="cta"`。沒有建立任務權限時不顯示新增，沿用既有 03-01-S74 的測試，不新增。
  - `frontend/src/features/task-management/task-list/task-row.test.tsx`（或整頁狀態測試 `task-list-states.test.tsx`）：以 `getByRole("link", { name: "編輯" })` 斷言 `data-variant="default"` 與 `data-size="xs"`。
  - `frontend/src/features/admin/user-management/user-writes.test.tsx`（或同目錄新增的 `user-primary-buttons.test.tsx`）：「新增使用者」、新增與編輯表單的「儲存」為 `cta`、「取消」不是 `cta`；送出中「儲存」帶 `aria-busy="true"` 與 `aria-disabled="true"`，再點一次不送出第二個請求。
  - 驗證：`pnpm --filter frontend test -- task-list-toolbar task-row user-writes` 先紅，原因是 `data-variant` 仍為 `default`。[@frontend-developer]
- [ ] 1.2 三顆按鈕改傳 `variant="cta"`：`frontend/src/features/task-management/task-list/task-list-toolbar.tsx:90`、`frontend/src/features/admin/user-management/user-list-toolbar.tsx:94`、`frontend/src/features/admin/user-management/user-form-dialog.tsx:100`。驗證：1.1 的測試轉綠，`git diff --stat` 只含這三個原始檔與測試檔。[@frontend-developer]
- [ ] 1.3 在 `design/system/components/button.md` 的 §變體之後新增「與前端 `Button` 變體的對照」一節，欄位為「原型 class、前端 `Button`、一致程度、依據」，內容照 ui-design §`button.md` 對照表（十一列，每列附 `button.css`、`button.tsx` 或 `theme.css` 行號），並加下列各點（clarification Q5–Q7）：
  - `.mini-btn-primary` 那列寫 `variant="default"` 加 `size="xs"`，一致程度為「近似：`--color-primary-strong` 對 `--color-primary`」。
  - `.mini-btn-warning` 寫「尚無對應變體，前端尚未使用」。
  - 備註原型 `.btn-primary` 一律對應 `cta`，日後 task-detail 實作照用；hover 與原型不同寫成待維護者確認（E-1），不視為已核可例外。
  - 在 `/dev/gallery`（`pnpm --filter frontend dev --port <空埠>`，不得用 `5173`）對每一列比對計算後的底色、框線、文字色與 hover；與 ui-design 的 token 層級判定不同的，改標「近似」並附差異，不改 `Button`。
  - 驗證：`button.md` 不在 `pnpm check:specs` 的範圍，改為人工核對：十一列齊全、每列有一致程度；逐列對照行號，並抽查 `button.css` 與 `button.tsx` 的對應行確實存在；`pnpm exec prettier --check` 不適用於該檔時略過。[@frontend-developer]
- [ ] 1.4 在瀏覽器量測三顆按鈕淺色與深色的計算後底色、文字色與 hover 底色，與 ui-design §色彩預期比對（hover 與原型的差異依 E-1 如實記錄），確認列上「編輯」仍是靛藍；另量測表單「儲存」的送出中狀態一次：開瀏覽器網路節流讓請求停住，記下計算後底色與文字色，以及 `aria-busy`、`aria-disabled`。數值記在 PR 描述。驗證：PR 描述有量測表，每顆按鈕兩個主題各一列，另有送出中一列。[@frontend-developer]
- [ ] 1.5 前端四項檢查與既有 e2e：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build` 全綠；既有的 `e2e/task-management/task-list.spec.ts` 與 `e2e/admin/user-management.spec.ts` 帶上面的埠執行通過，不新增 e2e。`e2e/playwright.config.ts` 會依 `E2E_BASE_URL` 與 `E2E_API_URL` 自己啟動前後端，不需要手動啟動後端。驗證：回報四項與兩支 e2e 的結果摘要。[@frontend-developer]

## Workflow follow-up

- 驗收後歸檔 change，並在 PR 描述附 1.4 的量測表與 `Closes #1040`。
