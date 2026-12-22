# Tasks

目標是讓標題的字體與共用對話框的外觀和原型一致。行為看 `specs/`，做法看 [design.md](./design.md)（下文「D」），目標值看 [ui-design.md](./ui-design.md) §標題對照、§對話框對照，決議看 [clarification.md](./clarification.md)（下文「Q」「P」）。

共同約定：

- **TDD**：先寫會失敗的測試，確認紅燈是因為樣式還沒做，再實作。斷言目標值，不是「和現在不同」。
- **前端檢查**（每組提交前）：`pnpm --filter frontend lint`、`typecheck`、`test`、`build`；動到 `e2e/` 時加 `pnpm --filter e2e test:static`。
- **E2E**：`E2E_BASE_URL=http://localhost:5760 E2E_API_URL=http://localhost:8760 pnpm --filter e2e exec playwright test <檔案>`。先以 `lsof` 確認兩個埠空著，被占用就換；不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。
- **範圍**：不改 `backend/`、`docs/`、`design/prototype/`、`openspec/specs/`、Q3 列的設計系統文件，以及 `frontend/src/features/task-management/task-new/label-config/preview/`（#1177）。文案、按鈕順序與變體、焦點與關閉的規則不變。
- **提交**：第 1、2、3、5、6 組各一個 commit（沒有檔案變更就不提交），每個 commit 都要能 build、測試全綠。第 3 組做完 3.4 才提交，因為 3.1 到 3.4 之間 E2E 是紅的；第 4 組依模組分四個 commit，一個 task 一個。不得用 `git stash`、`--amend`、`git reset --hard`。

## 1. 遮罩色票、對照層與產生檔【共用層】

- [x] 1.1 新增 `--color-overlay` 並接上對照層（D1）。先改 `frontend/src/styles/theme.test.ts`：對照清單加 `--overlay`，`KNOWN_COLLISIONS` 加 `--color-overlay`，並斷言深色區塊不重新宣告；再改 `design/system/tokens/tokens.css`（只在第 264 行之後加）與 `frontend/src/styles/theme.css`。基準檔 `frontend/build/fixtures/virtual-design-tokens.css` 由下方的指令重寫；`design/system/artifact/project/tokens.json` 由 `node scripts/build-design-artifact-tokens.mjs` 產生。驗證：`pnpm --filter frontend exec vitest run src/styles build`；`node scripts/build-design-artifact-tokens.mjs --check`；`git diff --stat -- design/` 只有兩個檔，`tokens.css` 沒有刪除的行；`node scripts/check-citations.mjs --strict` 通過；prototype 的 token 圖庫照下方比對 [@frontend-developer]

  重寫基準檔（在 worktree 根目錄執行，之後 `git diff` 只多 `--color-overlay` 的區塊）：

  ```bash
  (cd frontend && node --experimental-strip-types --input-type=module -e 'import { writeFile } from "node:fs/promises"; import * as t from "./build/extract-tokens.ts"; await writeFile("build/fixtures/virtual-design-tokens.css", await t.renderDesignTokens(t.DEFAULT_TOKENS_PATH, t.DEFAULT_DATA_PALETTE_PATH));')
  ```

  比對 token 圖庫：改 `tokens.css` 之前與之後各以 `PROTOTYPE_PORT=4390 pnpm prototype` 開 `http://127.0.0.1:4390/components-showcase.html`，用 Playwright 讀每個 `[data-token-group]` 裡依序的 `.token-name` 與 `.token-value`，淺色與深色各一次。去掉 `--color-overlay` 後，兩次的名稱集合、順序與值逐項相同；`--color-overlay` 只出現一次，是色彩那一區的最後一個。回報兩次的數量與差異，腳本不提交

## 2. 標題

- [x] 2.1 新增 `font-heading` 與 `heading-card`（D2）。先在 `frontend/src/styles/theme.test.ts` 寫失敗的測試：`--heading-font` 的對照；編譯出的 `heading-card` 含字體、字級、行高、字重而沒有顏色，並排在 `font-semibold` 前面。再改 `frontend/src/styles/theme.css`、`frontend/src/styles/index.css`。驗證：`pnpm --filter frontend exec vitest run src/styles` [@frontend-developer]
- [x] 2.2 九個元件改用 `heading-card`，「確認信已寄出」改用 `font-heading`，數值照 §標題對照。都在 `frontend/src/features/` 之下：`dashboard/platform-user-stats.tsx`、`dashboard/action-entry/action-entry-section.tsx`、`account-profile/profile-section-card.tsx`、`account-profile/email-change/email-sent-panel.tsx`、`task-management/task-detail/overview/overview-section.tsx`、`task-management/task-detail/members/` 的 `add-members-panel.tsx`、`member-list-panel.tsx`、`review-assignment-panel.tsx`、`task-management/task-detail/settings/settings-section-card.tsx`。先在各檔同目錄的測試加 class 斷言；`profile-section-card` 新增 `profile-section-card.test.tsx`，`email-sent-panel` 加在 `email-sent-view.test.tsx`。`overview/next-step-card.tsx` 與 `overview/trial-round-table.tsx` 不改，在它們的測試斷言標題沒有這兩個類別。驗證：`pnpm --filter frontend exec vitest run src/features/dashboard src/features/account-profile src/features/task-management/task-detail` [@frontend-developer]
- [x] 2.3 其餘寫死的字體改用共用類別，並擋住重寫（D4）。先新增失敗的 `frontend/src/styles/shared-look.test.ts`：`--font-serif-display` 只准出現在 `styles/theme.css`、`components/app-shell/brand-bar.tsx`、`features/auth/auth-layout.tsx`。再改：七個頁首（`task-new-header`、`task-detail-header`、`task-list-header`、`role-settings-header`、`user-management-header`、`profile-header`、`dashboard-header`；新增任務的字級由 `--text-h1` 改 `--text-h2`，Q4）、`features/auth/auth-card.tsx`、`features/admin/role-settings/matrix-toolbar.tsx`、`components/ui/sheet.tsx`（這裡只換字體的寫法）、`components/ui/card.tsx` 的 `CardTitle`（在 `card.test.tsx` 加斷言）。驗證：`pnpm --filter frontend exec vitest run src/styles src/components/ui src/features` [@frontend-developer]

## 3. 共用對話框與側欄【共用層】

- [x] 3.1 `frontend/src/components/ui/dialog.tsx` 照 §`Dialog` 的改動：`dialogSizeValues` 與 `size`、`DialogFooter` 的 `divided`、遮罩、面板、標題、說明、關閉鈕、沒有關閉鈕時不留空位（D3）；檔頭與 `DialogFooter` 的註解一併更新。先在 `dialog.test.tsx` 寫失敗的測試：尺寸集合與預設、每個尺寸的寬度 class、有無關閉鈕的標題區、有無 `divided` 的按鈕列、按鈕列沒有反向排列。既有五則行為測試不改而通過。同時更新會失敗的 `frontend/src/features/admin/role-settings/role-settings-edit.test.tsx`（`[06-02-S16]`，`sm:justify-end` 改 `justify-end`）。驗證：`pnpm --filter frontend exec vitest run src/components/ui src/features/admin/role-settings` [@frontend-developer]
- [x] 3.2 `frontend/src/components/ui/sheet.tsx` 照 §`Sheet` 的改動：遮罩、標題行高、關閉鈕，檔頭註解一併更新。先改 `sheet.test.tsx`：斷言 `bg-background/80` 的那則改成 `bg-overlay/60` 而且沒有模糊，另加標題與關閉鈕的 class。驗證：`pnpm --filter frontend exec vitest run src/components/ui/sheet.test.tsx src/features/admin` [@frontend-developer]
- [x] 3.3 元件展示頁列出 Dialog 的四個尺寸與有線的按鈕列。先改 `frontend/src/pages/dev-gallery/completeness.test.tsx`：`dialog:size:*` 取自 `dialogSizeValues`，`dialog:sample` 由 `basic` 改成 `divided`；開啟範例那一則改成逐一開啟五個按鈕、`Esc` 後焦點回來；標頭含「size × 4」。再改 `variant-catalog.ts`、`primitive-sections.tsx` 與 `frontend/src/lib/i18n/locales/{zh-TW,en}/devGallery.json`。驗證：`pnpm --filter frontend exec vitest run src/pages/dev-gallery` [@frontend-developer]
- [x] 3.4 更新斷言舊外觀的既有 E2E（P2）：`e2e/admin/account-deletion.spec.ts` 的 `[06-01-S86]`（「刪除」在「取消」上方 → 並排、取消在左）；`e2e/admin/account-deletion-acceptance.spec.ts` 的「768 與 390」一則（390 上下疊、等寬、整寬 → 並排靠右，左右各留 16px）；`e2e/admin/role-settings-acceptance.spec.ts` 只改約第 512 行放棄變更確認視窗右緣的 `32` 為 `33`（內距加 1px 框），第 257 與 425 行量的不是對話框，不改。驗證：這三檔加 `task-management/task-list-layout.spec.ts`、`task-management/task-new.spec.ts`、`task-management/task-settings-thresholds.spec.ts`、`app-shell/workspace-tabs.spec.ts`（關閉頁籤的確認視窗）通過 [@frontend-developer]

## 4. 使用對話框的 13 個檔案

拿掉各自的外觀，改傳選項，目標照 §對話框對照。開發者頁的 `frontend/src/pages/dev-tab-fixtures/fixture-unsaved.tsx` 也用共用對話框，預設尺寸，不改。路徑除另外寫明的，都在 `frontend/src/features/` 之下。每個 task 先把自己的目錄加進 `frontend/src/styles/shared-look.test.ts` 的掃描範圍並確認紅燈，再改檔案。

- [x] 4.1 外殼。先在 `shared-look.test.ts` 加規則（D4）：只看 `DialogContent`、`DialogHeader`、`DialogFooter`、`DialogTitle` 自己的 `className`，面板不得寫寬度、內距、圓角、陰影，標題區不得寫內距，按鈕列不得寫上框線、內距、排列方向，標題不得寫字體、字級、字重。用假的字串證明：四個元素各一個違規會回報檔案與類別；裡層元素的 `rounded-md` 不回報；標題區的 `mb-(--space-md)` 與標題的 `text-error` 不回報。掃描 `frontend/src/components/app-shell/`，再改 `frontend/src/components/app-shell/shortcut-overview.tsx`：`lg`。驗證：`pnpm --filter frontend exec vitest run src/styles src/components/app-shell`；E2E `app-shell/sidebar.spec.ts` [@frontend-developer]
- [ ] 4.2 系統管理。掃描加 `features/admin/`；先在 `admin/user-management/user-writes.test.tsx`、`user-delete.test.tsx` 斷言標題區是 `mb-(--space-md)`、按鈕列有分隔線而沒有自己的外距。再改： [@frontend-developer]
  - `admin/role-settings/discard-changes-dialog.tsx`：`sm`，拿掉 `pr-0`，文字維持置中
  - `admin/user-management/delete-user-dialog.tsx`、`disable-user-dialog.tsx`：`sm`、`divided`；`DialogHeader` 加 `mb-(--space-md)`；標題維持 `text-error`
  - `admin/user-management/user-form-dialog.tsx`：`default`、`divided`；拿掉 `gap-0`；`DialogHeader` 的 `mb-(--space-lg)` 改 `mb-(--space-md)`；`DialogFooter` 拿掉 `mt-(--space-sm)`、線與內距
  - 驗證：`pnpm --filter frontend exec vitest run src/styles src/features/admin`；E2E 的 `admin/` 三檔（3.4 列的）
- [ ] 4.3 任務列表與新增任務。掃描加 `features/task-management/task-list/`、`task-new/`。再改 `task-list/delete-task-dialog.tsx`、`task-new/label-config/settings/taxonomy-delete-dialog.tsx`（拿掉 `pr-0`）：`default`；`task-new/dataset/dataset-preview-dialog.tsx`：`xl`，88vh 與直向排列留著，說明字級改 `--text-label`；`task-new/leave-confirm-dialog.tsx`：預設尺寸，沒有自己的外觀就不改。驗證：`pnpm --filter frontend exec vitest run src/styles src/features/task-management/task-list src/features/task-management/task-new`；E2E `task-management/task-list-layout.spec.ts`、`task-new.spec.ts` [@frontend-developer]
- [ ] 4.4 任務詳情。掃描範圍改成整個 `frontend/src`（不含測試與 `components/ui/`）。確認 `task-detail/members/member-action-dialog.tsx`、`task-detail/settings/` 的 `settings-leave-dialog.tsx`、`save-impact-dialog.tsx`、`sampling/isolation-off-dialog.tsx` 用預設尺寸、沒有自己的外觀，不需要改就不改（這時掃描一開始就是綠的，在回報寫明）。驗證：`pnpm --filter frontend exec vitest run src/styles src/features/task-management/task-detail`；E2E `task-management/task-settings-thresholds.spec.ts`、`task-members.spec.ts` [@frontend-developer]

## 5. 計算樣式的 E2E 與原型比對

- [ ] 5.1 目標值與量測函式放 `e2e/shared/prototype-look.ts`（D5），再新增標題的斷言：`e2e/dashboard/dashboard-look.spec.ts`、`e2e/account/profile-look.spec.ts`（含「確認信已寄出」）、`e2e/admin/admin-look.spec.ts`（矩陣與頁首）、`e2e/task-management/task-look.spec.ts`（任務詳情三個分頁、設定五個區塊、新增任務頁首、維持無襯線的標題）。涵蓋 `design-token-mapping`「卡片與區塊標題照原型用襯線體」與「切換主題時遮罩色不變」，兩種主題、1470 與 390、中英文各量一次。驗證：四個檔案通過 [@frontend-developer]
- [ ] 5.2 對話框與側欄的斷言，涵蓋 `component-gallery` 新增的兩條 requirement。使用者管理與角色設定的對話框、兩個側欄加在 `admin-look.spec.ts`；任務列表、新增任務、任務詳情的對話框新增 `e2e/task-management/task-dialogs-look.spec.ts`；快捷鍵總覽新增 `e2e/app-shell/shortcut-look.spec.ts`。每一個對話框都驗寬度與標題字體；遮罩、面板、陰影、關閉鈕與 hover 在兩種主題驗；390 驗按鈕並排、取消在左；390×600 驗表單在對話框內捲動、後面的頁面不動；英文介面在 390 開過每一個對話框，按鈕不截斷。驗證：三個檔案通過 [@frontend-developer]
- [ ] 5.3 證明新斷言會失敗：以 `git worktree add` 另開一個 worktree 到第 1 組之前的 commit，複製 5.1、5.2 的檔案各跑一次，回報因目標值不符而失敗的輸出，之後 `git worktree remove`。不提交任何東西 [@frontend-developer]
- [ ] 5.4 在 `openspec/changes/prototype-headings-dialog/style-map.json` 加 390 寬的畫面：儀表板、任務詳情概覽、刪除任務、停用使用者、關閉資料隔離，元素名稱與例外沿用 1470 的；加之前已有的畫面不改。以 `pnpm run sample-tasks` 的範例任務與 Seeder 管理員跑 `node scripts/compare-prototype-impl.mjs openspec/changes/prototype-headings-dialog/style-map.json --frontend http://localhost:5760`（帶 `COMPARE_EMAIL`、`COMPARE_PASSWORD`）。驗證：淺色與深色都沒有未登記的差異，結束碼 0，回報輸出。有差異時改程式，不改例外 [@frontend-developer]

## 6. 收尾檢查

- [ ] 6.1 「前端檢查」四項全綠；`pnpm --filter e2e test:static` 與整套 E2E 通過；`node scripts/build-design-artifact-tokens.mjs --check`、`node scripts/check-citations.mjs --strict` 與 `pnpm format:check` 通過；`git diff origin/main...HEAD -- backend/ docs/ frontend/src/api/generated/ frontend/src/features/task-management/task-new/label-config/preview/` 無輸出；`git diff --name-only origin/main...HEAD -- design/` 只有 `tokens.css` 與 `tokens.json`。回報每一項的指令與結果 [@frontend-developer]

## Workflow follow-up

- 主 session 在 PR 本文逐一列出 `design/system/` 的兩個檔案與理由（Q2），以及 W1 到 W4（Q1）。
- 合併後主 session 立刻開設計系統文件的單（Q3），並讓 #1146 沿用 `heading-card` 與 `Dialog` 的 `size`、`divided`。
