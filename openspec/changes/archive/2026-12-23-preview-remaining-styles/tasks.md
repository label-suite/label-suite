# Tasks

目標是讓標記預覽剩下的外觀與移除類小圖示鈕和原型一致。行為看 `specs/`，做法看 [design.md](./design.md)（下文「D」），**目標值一律讀** [ui-design.md](./ui-design.md) §`Button` 新增的變體與尺寸、§版面與控制項對照，決議看 [clarification.md](./clarification.md)（下文「Q」「P」）。

共同約定：

- **開工條件**：`prototype-headings-dialog`（#1176、#1185）的內容已由主 session 合進本分支（Q4、D5）。`frontend/src/styles/shared-look.test.ts` 不存在就停下來回報。
- **TDD**：先寫會失敗的測試，確認紅燈是因為樣式還沒做，再實作。斷言目標值，不是「和現在不同」。元件測試以 `@/test/plain-classes` 的 `plainClasses` 斷言 class，jsdom 不量尺寸。
- **前端檢查**（每組提交前）：`pnpm --filter frontend lint`、`typecheck`、`test`、`build`；動到 `e2e/` 時加 `pnpm --filter e2e test:static`。
- **E2E**：`E2E_BASE_URL=http://localhost:5770 E2E_API_URL=http://localhost:8770 pnpm --filter e2e exec playwright test <檔案>`。先以 `lsof` 確認兩個埠空著，被占用就換；不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。
- **範圍**：不改 `backend/`、`docs/`、`openspec/specs/`，`design/` 只有 `design/system/components/button.md` 因本變更移動了它所引用的行而校正行號（內容沒改），也不改 `preview/segment-block.tsx`、`preview/item-name.tsx` 的樣子。文案、可存取名稱、`data-testid`、`aria-*`、鍵盤順序與停用的條件不變。
- **路徑**：`preview/`、`settings/` 指 `frontend/src/features/task-management/task-new/label-config/` 之下的同名資料夾，`task-new/` 指它的上一層。
- **提交**：一組一個 commit，每個 commit 都要能 build、測試全綠；沒有檔案變更就不提交。不得用 `git stash`、`--amend`、`git reset --hard`。

## 0. 開工前的量測（沒有 commit）

- [x] 0.1 量兩個只讀過、沒有量的值，2.2 與 3.2 要用：以 `PROTOTYPE_PORT=4391 pnpm prototype` 開原型的新增任務，上傳檔案後量「預覽資料集」的靜態字色；選自由文字並指定背景欄位後，量背景參考到下一塊的距離與有沒有線。淺色與深色各一次，回報量到的值與用的選擇器。與 `ui-design.md` 不同就停下來回報，不自己改目標；腳本不提交 [@frontend-developer]

## 1. 共用 `Button` 與元件展示頁【共用層】

- [x] 1.1 新增四個變體與 `step` 尺寸（D1）。先改 `frontend/src/components/ui/button.test.tsx`：兩個陣列的宣告（新值在最後）；每個新變體靜態、滑過、停用的 class；`step` 的高度、內距、字級、字重、行高；既有變體的停用 class 不變；四個新變體在 `disabled` 與 `aria-disabled` 時滑過都不變色（`aria-disabled` 的按鈕仍收得到滑鼠，要有自己的 class 蓋過滑過的顏色）。再改 `frontend/src/components/ui/button.tsx`（含尺寸的說明註解）與 `frontend/src/components/ui/tokens-usage.test.ts` 裡 `border-[1.5px]` 的理由。與 1.2 同一個 commit：只做這一步，展示頁的完整性測試是紅的。驗證：見 1.2 [@frontend-developer]
- [x] 1.2 元件展示頁列出新值。先改 `frontend/src/pages/dev-gallery/completeness.test.tsx`：Button 標頭是「variant × 16 · size × 6 · 狀態 × 2」，Dialog 與其他區塊的計數不動。再改 `frontend/src/pages/dev-gallery/variant-catalog.ts`；項目名稱就是值本身，計數由宣告算出，兩個語言檔的 `devGallery.json` 不必改。驗證（1.1 與 1.2 一起）：`pnpm --filter frontend exec vitest run src/components/ui src/pages/dev-gallery` [@frontend-developer]

## 2. 移除類小圖示鈕

- [x] 2.1 標記設定的三處：`settings/label-list-field.tsx`、`settings/dimension-cards.tsx` 用 `ghost-error`，拿掉使用處的字色；`settings/taxonomy-tree-row.tsx` 的 `RowButton` 加一個 prop，只有刪除那顆用 `neutral-outline-error`。先在 `settings/editors.test.tsx`、`settings/taxonomy-tree-row.test.tsx` 寫失敗的測試：變體、大小的 class 不變、使用處沒有字色 class、其他四顆仍是 `neutral-outline`。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-new/label-config/settings` [@frontend-developer]
- [x] 2.2 檔案列的兩處：`task-new/guidelines/guideline-file-row.tsx`、`task-new/dataset/dataset-file-row.tsx` 的移除鈕用 `ghost-error`；「預覽資料集」維持 `ghost`，靜態字色改灰。先在 `task-new/guidelines/guideline-role-section.test.tsx`、`task-new/dataset/dataset-field.test.tsx` 寫失敗的測試。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-new/guidelines src/features/task-management/task-new/dataset src/features/task-management/task-detail/settings` [@frontend-developer]

## 3. 標題與間距

- [x] 3.1 小標題與它的內容（D2、D3）：`preview/span-parts.tsx`、`preview/marked-span-list.tsx`、`preview/sequence-tagging-preview.tsx`、`preview/entity-recognition-preview.tsx`、`preview/relation-preview.tsx`、`preview/entity-relation-preview.tsx`、`preview/output-preview.tsx`、`preview/evidence-block.tsx`、`preview/generic-input-block.tsx`。先在同目錄的測試寫失敗的斷言（`marked-span-list`、`sequence-tagging-preview`、`entity-recognition-preview`、`entity-relation-preview`、`relation-preview`、`label-preview-panel` 的 `*.test.tsx`）：標題的字級、字重、行高、字色；標題到內容與區塊之間的間距；通用區塊單一項目 16px、項目對 8px；沒有標記時不留空的容器。既有的順序、`data-testid` 與空清單斷言不改而通過。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-new/label-config/preview` [@frontend-developer]
- [x] 3.2 面板、兩個標題與「無法判定」列：`preview/label-preview-panel.tsx`（標題、說明句、面板內距、分隔線，拿掉背景參考下面那一條）、`settings/label-settings-panel.tsx`（標題，與面板 6px）、`preview/bypass-area.tsx`、`preview/bypass-tick.tsx`（只改間距）。先改測試：`preview/label-preview-panel.test.tsx` 加「背景參考的下一個元素不是分隔線」，`[03-02-S83]` 那則不改而通過；`settings/label-settings-panel.test.tsx`、`preview/bypass-area.test.tsx` 加標題與間距。整合預覽的「無法判定」列要和其他預覽同一組距離。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-new/label-config src/features/task-management/task-detail/settings/label-settings` [@frontend-developer]

## 4. 關係識別的部分

- [x] 4.1 `preview/relation-builder.tsx` 的欄位、步驟鈕、「類型」鈕、類型徽章、說明、提示與兩個小標題，`preview/triple-end.tsx` 的關係徽章。先改 `preview/relation-preview.test.tsx`：
  - 會失敗的三處改成目標值：「三元組的『刪除』鈕與清單的相同」的 `gap-(--space-xs)`；「樣式修正不改行為: 類型 and the row look as before」的 `outline`、`xs`（標題一併改，列本身的 class 斷言不變）；長名稱那則的 `font-semibold`，關係那一個改成 `font-bold`
  - 新增：空的、輪到的與已填的欄位；五顆步驟鈕的變體與尺寸，可按時「退回」與其他相同；停用的條件不變；兩種徽章；沒有三元組的提示
  - 驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-new/label-config/preview` [@frontend-developer]

## 5. 內容框、維度與自由文字

- [x] 5.1 內容框與對話串：`preview/preview-content.tsx`、`preview/dialogue-thread.tsx`，以及 `preview/span-parts.tsx` 的 `OmittedSource`（內容太大沒有帶回來時的提示，框與內容框相同，只改內距）。先寫失敗的斷言：`preview/label-preview-panel.test.tsx` 的原文、背景參考、對話串各一，`preview/span-sources.test.tsx` 的 `OmittedSource` 一則。驗證：`pnpm --filter frontend exec vitest run src/features/task-management/task-new/label-config/preview` [@frontend-developer]
- [x] 5.2 維度與滑桿（D4）：`preview/dimension-preview.tsx`、`preview/regression-slider.tsx`；不改 `frontend/src/components/ui/color-dot.tsx`、`input.tsx`。先在 `preview/dimension-preview.test.tsx` 寫失敗的斷言：名稱、圓點、下限、目前數值與它的位置（最小、中間、最大）、輸入框；雙向同步、小數與校正的既有測試不改而通過。驗證：同 5.1 [@frontend-developer]
- [x] 5.3 自由文字（D4）：`preview/free-text-preview.tsx` 的兩段說明、作答框與字數；不改 `frontend/src/components/ui/textarea.tsx`。先在 `preview/free-text-preview.test.tsx` 寫失敗的斷言；字數維持靠右（P2）。驗證：同 5.1 [@frontend-developer]

## 6. 計算樣式的 E2E 與原型比對

- [x] 6.1 在 `e2e/shared/label-preview-styles.ts` 加目標值與檢查函式：標題、間距、兩個面板標題、「無法判定」列、欄位、步驟鈕（可按、停用、滑過，停用時滑過不變色）、三元組列、說明與提示、內容框、維度與滑桿（最小、中間、最大時數值與圓鈕的中心）、作答框與字數、移除鈕（靜態、滑過、移開、聚焦）。1.5px 的框在像素比 1 量不到，不斷言。既有的檢查函式與目標值不改。缺的設定資料加在 `e2e/shared/task-settings.ts`（多標籤、單維度、多維度、自由文字、階層標籤），既有的匯出不改。驗證：`pnpm --filter e2e test:static` 與 `pnpm --filter e2e exec tsc --noEmit`；兩頁的 E2E 由 6.2、6.3 證明 [@frontend-developer]
- [x] 6.2 新增任務：新增 `e2e/task-management/task-new-preview-look.spec.ts`，涵蓋 `task-label-config` 新增的四條與 `task-creation` 新增的一條。每一種有那個部分的輸出類型都量：序列標註、實體辨識、關係識別、整合預覽、單一標籤、多標籤、單維度、多維度、自由文字；項目對量項目名稱沒有變；背景參考與「預覽資料集」只在這一頁量。1470 與 390、淺色與深色各一次。驗證：該檔通過 [@frontend-developer]
- [x] 6.3 任務詳情：新增 `e2e/task-management/task-settings-preview-look.spec.ts`，同一組輸出類型、寬度與主題，加上標記說明的附件移除鈕；並以同一份設定比對兩頁的標題、欄位、步驟鈕與滑桿，值相同。驗證：該檔，加既有的 `task-new-step-two.spec.ts`、`task-new-pair-segments.spec.ts`、`task-settings-edit.spec.ts` 通過 [@frontend-developer]
- [x] 6.4 證明新斷言會失敗：以 `git worktree add` 另開一個 worktree 到第 1 組之前的 commit，複製 6.1 到 6.3 的檔案各跑一次，回報因目標值不符而失敗的輸出，之後 `git worktree remove`。不提交任何東西 [@frontend-developer]
- [x] 6.5 以 `pnpm run sample-tasks` 的範例任務與 Seeder 管理員跑 `node scripts/compare-prototype-impl.mjs openspec/changes/preview-remaining-styles/style-map.json --frontend http://localhost:5770`（帶 `COMPARE_EMAIL`、`COMPARE_PASSWORD`；腳本自己用像素比 2，欄位、步驟鈕、「類型」鈕與作答框的 1.5px 框由它證明）。驗證：淺色與深色都沒有未登記的差異，結束碼 0，回報輸出。有差異時改程式，不改例外 [@frontend-developer]

## 7. 收尾檢查

- [x] 7.1 與先合併的變更對得上（D5）。主 session 先把 `prototype-headings-dialog` 的最終狀態合進本分支，這一步才開始；兩個變更都改到的程式檔是 `frontend/src/pages/dev-gallery/completeness.test.tsx` 與 `variant-catalog.ts`，兩邊的內容（Button 的新值、Dialog 的尺寸與樣本）都要在：`pnpm --filter frontend exec vitest run src/styles/shared-look.test.ts src/pages/dev-gallery` 通過；比對本變更 `specs/component-gallery/spec.md` 的兩條與 `prototype-headings-dialog` 目前的條文（已歸檔就比主規格），差異只有 Button 的新值、計數、來源與新增的三個 Scenario，有其他差異就停下來回報 [@frontend-developer]
- [x] 7.2 「前端檢查」四項全綠；`pnpm --filter e2e test:static` 與整套 E2E 通過；`pnpm format:check` 通過；`git diff --name-only` 對 `prototype-headings-dialog` 合入的 commit 比，`backend/`、`docs/`、`design/`、`openspec/specs/`、`frontend/src/api/generated/` 都沒有檔案。回報每一項的指令與結果 [@frontend-developer]

  本機沒有跑完整套 E2E：機器同時有其他工作，負載太高，跑到一半就停。本機只跑改到的檔案與畫面會變的檔案（兩頁的標記預覽、新增任務、任務詳情與它的設定、元件展示頁），整套由 PR 的 CI job `e2e` 證明

  證據：CI run 51106011353（`82029cf8`）全部 job 通過，含 macOS：`e2e` 920 則通過、`frontend` 5,701 則通過。`82029cf8` 之後的 commit 只有驗收報告與更正的規劃文字（`94a32a33`、`bc77de4c`）、併入 `origin/main` 與本次歸檔，最後一個 commit 的 CI 由推上去之後的那一輪證明，本條不宣稱它已通過

## Workflow follow-up

- 主 session 在 PR 本文列出 W1 到 W12（Q1）與 Q2 納入的四處，並在 #1201 註明 `button.md` 要改的列看 `ui-design.md` §後續要改的文件（Q3）。
- 本變更在 `prototype-headings-dialog` 合併之後才合併（Q4）。
