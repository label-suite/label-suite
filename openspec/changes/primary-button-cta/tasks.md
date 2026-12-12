# Tasks

行為以本 change 的兩份 spec delta 為準，元件位置與預期以 [ui-design.md](./ui-design.md) 為準，做法以 [design.md](./design.md) 為準，裁定以 [clarification.md](./clarification.md) 為準。本次沒有後端、API、資料庫與常駐文件異動，只有一個前端群組。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。JavaScript 用 `pnpm`，不得出現 `npm install`。
- **TDD**：先寫失敗的測試，確認紅燈原因是變體仍為 `default`，再改實作到通過；測試與實作在同一個 task 交付。
- **範圍**：不改 `frontend/src/components/ui/button.tsx`、`frontend/src/components/blocked-screen.tsx`、`design/prototype/`、`design/system/tokens/`、`docs/specs/`；列上「編輯」不動。
- **埠**：測試、開發伺服器與 E2E 不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 帶 `E2E_BASE_URL=http://localhost:5740 E2E_API_URL=http://localhost:8740`，跑之前以 `lsof -nP -iTCP:5740 -sTCP:LISTEN` 與 `lsof -nP -iTCP:8740 -sTCP:LISTEN` 確認空著，被占用就換一個五位數的空埠。
- **提交**：以 `git commit -o <路徑>` 指定檔案，不用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。

## 1. 前端：三顆按鈕改用 cta 並補對照

- [ ] 1.1 先寫失敗的測試，三顆按鈕渲染後帶 `data-variant="cta"`（spec `task-list`「新增任務使用 cta 變體」「列上編輯維持預設變體」，spec `user-management`「新增使用者使用 cta 變體」「新增表單的儲存使用 cta 變體」「編輯表單的儲存使用 cta 變體」「送出中的儲存仍是靜音外觀」）：在 `frontend/src/features/task-management/task-list/task-list-toolbar.test.tsx` 補「新增任務」為 `cta`、列上「編輯」為 `default`（`task-row.test.tsx` 已有的列渲染可沿用）；在 `frontend/src/features/admin/user-management/user-writes.test.tsx` 或同目錄新增的 `user-primary-buttons.test.tsx` 補「新增使用者」、新增與編輯表單的「儲存」為 `cta`、「取消」不是 `cta`、送出中帶 `aria-disabled` 且不重複送出。驗證：`pnpm --filter frontend test -- task-list-toolbar user-writes` 先紅（原因是 `data-variant="default"`）。[@frontend-developer]
- [ ] 1.2 三顆按鈕改傳 `variant="cta"`：`frontend/src/features/task-management/task-list/task-list-toolbar.tsx:90`、`frontend/src/features/admin/user-management/user-list-toolbar.tsx:94`、`frontend/src/features/admin/user-management/user-form-dialog.tsx:100`。驗證：1.1 的測試轉綠，`git diff --stat` 只含這三個原始檔與測試檔。[@frontend-developer]
- [ ] 1.3 在 `design/system/components/button.md` 的 §變體之後新增「與前端 `Button` 變體的對照」一節，內容照 ui-design §`button.md` 對照表（十一列，每列附 `button.css` 或 `button.tsx` 行號），並加三點（clarification Q5–Q7）：`.mini-btn-warning` 寫「尚無對應變體，前端尚未使用」；備註原型 `.btn-primary` 一律對應 `cta`，日後 task-detail 實作照用；`.mini-btn-log` → `info-soft` 加 `xs` 先在 `/dev/gallery`（`pnpm --filter frontend dev --port <空埠>`，不得用 `5173`）比對計算後的底色、框線與文字色，一致就照列，不一致就標「近似」並附差異，不改 `Button`。驗證：該節存在、十一列齊全，`.mini-btn-log` 那列依比對結果寫定，`pnpm check:specs` 通過。[@frontend-developer]
- [ ] 1.4 在瀏覽器量測三顆按鈕淺色與深色的計算後底色、文字色與 hover 底色，與 ui-design §色彩預期（淺色 `#047857`／`#FFFFFF`／`#065F46`，深色 `#34D399`／`#1E1B4B`／`#10B981`）比對，並確認列上「編輯」仍是靛藍；數值與「取消」維持原樣的觀察記在 PR 描述。驗證：PR 描述有量測表，每顆按鈕兩個主題各一列。[@frontend-developer]
- [ ] 1.5 前端四項檢查與既有 e2e：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build` 全綠；既有的 `e2e/task-management/task-list.spec.ts` 與 `e2e/admin/user-management.spec.ts` 帶上面的埠執行通過，不新增 e2e。驗證：回報四項與兩支 e2e 的結果摘要。[@frontend-developer]

## Workflow follow-up

- 驗收後歸檔 change，並在 PR 描述附 1.4 的量測表與 `Closes #1040`。
