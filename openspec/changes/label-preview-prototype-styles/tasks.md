# Tasks

目標是讓標記預覽的作答 chip、已標記清單的列、清單與三元組的「刪除」鈕、整合預覽的白底內框與原型一致（已核可例外除外）。依據的文件：

- 行為：本 change 的兩份 spec delta（`task-label-config` 新增一條、`component-gallery` 改兩條）
- 做法：[design.md](./design.md)；差異表、目標值、已核可例外、元件位置：[ui-design.md](./ui-design.md) 與 [style-map.json](./style-map.json)
- 裁定：[clarification.md](./clarification.md)；沒有後端與 API 異動（[system-design.md](./system-design.md)、[api-contract.md](./api-contract.md)）

下文「D」指 design.md 的決策，「Q」「P」指 clarification。目標值一律讀 ui-design 的差異總表，不在這裡抄；spec 的 Scenario 沒有規格 ID，測試標題寫 Scenario 名稱。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。JavaScript 用 `pnpm`，不得出現 `npm install`；本單不新增套件。
- **TDD**：每個 task 先寫會失敗的測試，確認紅燈是因為預期的樣式還沒做、斷言的是目標值而不是「和現在不同」，再實作到通過。測試與實作在同一個 task 交付。路徑相對於 repo 根目錄。
- **測試層**依 testing-agent-rules T1：元件測試與原始碼同目錄；E2E 放 `e2e/task-management/`。元件測試以 `@/test/utility-css` 的 `attachUtilityCss` 加 class 斷言（沿用 `button.test.tsx` 的寫法）。
- **前端全套檢查**（每組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **共用層**：第 1 組動到 `frontend/src/components/` 與 `frontend/src/pages/dev-gallery/`，標 **【共用層】**，本單不與其他動共用層的產品單並行。
- **埠**：不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 帶 `E2E_BASE_URL=http://localhost:5760 E2E_API_URL=http://localhost:8760`，跑之前以 `lsof` 確認兩個埠空著，被占用就換。
- **提交**：每組完成、通過該組的檢查後提交，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build、測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：
  - 不改 `backend/`、`docs/specs/`、`design/prototype/`、`design/system/tokens/`。
  - 不改 `scripts/tests` 與 CI。
  - 三元組列只准改刪除鈕與容器的垂直置中；「類型」鈕與其他三顆按鈕（#1164）、三元組的類型徽章不動。
  - 不新增 ui-design 沒有的元件；要用的元件位置照 ui-design 元件樹。
- **會因這次改動而失敗、必須同步修改的既有測試**（已搜尋 `frontend/src` 與 `e2e/`）：
  - `frontend/src/components/ui/button.test.tsx`：第一則「declares the six variants…」的 `toEqual` 十一個 variant、第二則的 `["xs","sm","md","lg"]`，要在尾端加 `error-outline`、`2xs`（1.1）。
  - `frontend/src/pages/dev-gallery/completeness.test.tsx` 第 344 行：Button 標頭 `variant × 11 · size × 4 · 狀態 × 2` 要改成 `variant × 12 · size × 5 · 狀態 × 2`（1.2）。同檔 `variantCatalog.button.variant`／`size` 與宣告陣列的比對，會逼著 `variant-catalog.ts` 補齊。
  - `frontend/src/components/ui/tokens-usage.test.ts`：登記 `border-[1.5px]` 後，「例外不得過期」的檢查要求 `button.tsx` 真的含該字面值，兩者要在同一個 task（1.1）。
  - 其餘：`preview/` 下的既有測試與 `e2e/task-management/` 沒有任何斷言 chip、清單列或刪除鈕的圓角、字重、底色、框線或 class（搜尋過 `toHaveClass`、`toHaveCSS`、`getComputedStyle`、`rounded`、`font-mono`），這幾個元件的行為斷言（`aria-pressed`、名稱、`data-testid`、換行與刪節號）不改。`member-row-actions.test.tsx` 斷言的是 `error-soft`，該變體不動。

## 1. 共用 `Button` 的新變體與尺寸，與元件展示頁（可獨立提交）【共用層】

- [ ] 1.1 先寫失敗的測試，再新增 `error-outline` 變體與 `2xs` 尺寸（D1、D2）：測試斷言宣告陣列尾端多這兩個值、`error-outline` 透明底與 `--color-error` 框與字、hover 底換 `--color-error-bg`、`2xs` 的高度與內距與圓角（目標值見 ui-design §`Button` 新增的變體與尺寸）、`error-soft` 的 class 不變；`button.tsx` 的 `border-[1.5px]` 與 `tokens-usage.test.ts` 的 `PX_EXCEPTIONS` 登記（檔案、字面值、理由）同時提交；更新 `button.tsx` 說明 `xs` 是最小尺寸的註解。路徑：`frontend/src/components/ui/button.tsx`、`frontend/src/components/ui/button.test.tsx`、`frontend/src/components/ui/tokens-usage.test.ts` [@frontend-developer]
- [ ] 1.2 先改 `completeness.test.tsx` 的計數斷言使其紅燈，再在展示頁目錄補上新值：`frontend/src/pages/dev-gallery/variant-catalog.ts`（`variant` 與 `size` 加在最後）、`frontend/src/pages/dev-gallery/completeness.test.tsx`；確認展示頁的 Button 區塊出現 `error-outline` 與 `2xs` 各一次（spec `component-gallery` 的兩條 requirement） [@frontend-developer]

## 2. 作答 chip（三種形態）

- [ ] 2.1 先寫失敗的元件測試，再改 `AnswerChip`（D3、D4）：一般、較大（radio）與「無法判定」三種形態的圓角、字重、內距、間隔、行高、較大 chip 的圓點尺寸、「無法判定」方框尺寸與圓角，目標值見 ui-design §差異總表的 chip 各列；已勾時方框內是 Lucide `Check`（`aria-hidden`），不是實心方塊；`aria-pressed`、`aria-controls`、`data-testid`、可存取名稱與 2px focus 外框不變；同步改檔內「transparent pill」「dashed muted pill」的註解。路徑：`frontend/src/features/task-management/task-new/label-config/preview/answer-chip.tsx`、新增 `frontend/src/features/task-management/task-new/label-config/preview/answer-chip.test.tsx`；既有 `choice-previews.test.tsx`、`bypass-area.test.tsx`、`sequence-tagging-preview.test.tsx` 要仍通過 [@frontend-developer]

## 3. 已標記清單的列與兩處「刪除」鈕

- [ ] 3.1 先寫失敗的元件測試，再改 `MarkedSpanList`（D5）：列的底色、無框、內距、字級與行高；類型徽章的圓角、字重、內距；位置用等寬字（`font-mono`）；「刪除」鈕改為 `variant="error-outline" size="2xs"`；一次只刪一筆、名稱「刪除」、沒有標記時不畫清單與標題、長文字單行加刪節號、清單最高 160px 不變；列高 35px、「刪除」鈕高 27px 與 1.5px 框。目標值見 ui-design §差異總表的清單各列。路徑：`frontend/src/features/task-management/task-new/label-config/preview/marked-span-list.tsx`、新增 `frontend/src/features/task-management/task-new/label-config/preview/marked-span-list.test.tsx` [@frontend-developer]
- [ ] 3.2 先寫失敗的元件測試，再改 `RelationBuilder` 的三元組列（D7）：「刪除」鈕改為 `error-outline` 加 `2xs`，與清單的變體尺寸相同；該列容器加垂直置中對齊，使「刪除」鈕與「類型」鈕同列置中；除此之外的 class 與 DOM 不變，沒有三元組時仍顯示「（尚無三元組，請從上方新增）」且沒有「刪除」鈕。路徑：`frontend/src/features/task-management/task-new/label-config/preview/relation-builder.tsx`、`frontend/src/features/task-management/task-new/label-config/preview/relation-preview.test.tsx`（既有，補斷言） [@frontend-developer]

## 4. 原文塊與整合預覽的白底內框

- [ ] 4.1 先寫失敗的元件測試，再改 `SpanText` 的共用樣式（D6、Q6）：四種預覽的原文塊底色是 `--color-slate-50`（前端 `surface-subtle`）、內距上下 10px 左右 12px，圓角、字級、行高與 `--color-ink` 不變；不新增 prop。測試分別經序列標註、實體辨識、關係識別與整合預覽的元件各斷言一次；既有的圈選、高亮、錯誤色、`data-testid` 斷言不變。路徑：`frontend/src/features/task-management/task-new/label-config/preview/span-text.tsx`、新增 `frontend/src/features/task-management/task-new/label-config/preview/span-text.test.tsx` [@frontend-developer]
- [ ] 4.2 先寫失敗的元件測試，再於 `EntityRelationPreview` 的根元素加原型 `.preview-unified` 那一層（D6）：白底（`card`）、1px `--color-border` 框、`--radius-md` 圓角、內距 16px，框住標題到「無法判定」那一列；勾「實體辨識：無法判定」後框內內容變淡、框不變淡；測試同時斷言序列標註、單獨的實體辨識與單獨的關係識別沒有這一層。路徑：`frontend/src/features/task-management/task-new/label-config/preview/entity-relation-preview.tsx`、`frontend/src/features/task-management/task-new/label-config/preview/entity-relation-preview.test.tsx`（既有，補斷言） [@frontend-developer]

## 5. 兩頁的計算樣式 E2E（可平行）

- [ ] 5.1 新增任務第二步：新增一則 `getComputedStyle` 斷言，涵蓋 spec `task-label-config` 的 Scenario「一般作答 chip 是小圓角矩形」「較大 chip 與『無法判定』chip 的圓角」「已標記清單的列」「類型徽章與位置的字型」「清單的『刪除』鈕是透明底紅框」（不斷言框寬，D8）、「四種預覽的原文塊都是淺灰底」「整合預覽有白底內框，其他預覽沒有」；斷言值取 ui-design 差異總表的目標值（一般 chip 圓角 8px）。路徑：`e2e/task-management/task-new-step-two.spec.ts` [@frontend-developer]
- [ ] 5.2 任務詳情標記設定（按「編輯」後的預覽）：同一組斷言，並加 Scenario「新增任務與任務詳情的樣式相同」「三元組的『刪除』鈕與清單的相同」「樣式修正不改行為」；390px 寬度加「窄螢幕不破版」。路徑：`e2e/task-management/task-settings-edit.spec.ts` [@frontend-developer]

## 6. 設計系統文件

- [ ] 6.1 依 ui-design §後續要改的文件校正三份：`design/system/components/button.md`「清單與三元組的『刪除』鈕」列（前端改 `variant="error-outline"` 加 `size="2xs"`，拿掉待維護者確認的註記；差異改寫為已核可例外與字級；`button.tsx` 新增兩值後其他列的行號一併校正）、`design/system/design-gaps.md` G-50（補前端現況：`.chip` 對應 `AnswerChip`，一般 chip 圓角取 `--radius-md`；合併與否仍待決，不動）、`design/system/components/chip.md`（§token 講 `.chip` 的句子補前端實作位置，「程式實作」維持 `components/ui/chip.tsx`）。不改 `badge.md`、`MASTER.md`、`design/system/tokens/`。完成後跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`；不在 worktree 跑 `pnpm exec notecraftapp build`。路徑：`design/system/components/button.md`、`design/system/design-gaps.md`、`design/system/components/chip.md` [@technical-writer]

## 7. 收尾檢查

- [ ] 7.1 前端全套檢查全綠；`git diff main -- backend/` 無輸出，`openapi.json` 與前端產生的 API client 無 diff（system-design §驗證方式）；兩頁 E2E 通過 [@frontend-developer]
- [ ] 7.2 `scripts/compare-prototype-impl.mjs` 與它的 CI 部分（#1163）預期在本 change 合併前進 `main`：以本 change 的 `style-map.json` 在淺色與深色各跑一次（框寬要用 `--force-device-scale-factor=2`），結束碼 0；例外對照檔寫的是核可的值，所以結束碼 0 即證明例外的屬性做對了（D3、D8）。#1163 還沒進 `main` 時此項不勾，在 `acceptance.md` 記為尚未驗證，不能當作通過 [@frontend-developer]
- [ ] 7.3 收尾提醒（寫在 PR 本文，不改程式）：#1098 接著改同一個資料夾（`marked-span-list.tsx`、`relation-builder.tsx` 等），必須沿用本單的圓角、字型與刪除鈕變體，不得改回；W2、W7 仍待維護者確認（ui-design §待維護者確認）一併列在 PR [@frontend-developer]
