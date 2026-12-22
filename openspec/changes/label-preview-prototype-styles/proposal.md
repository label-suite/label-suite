# Proposal

## Why

「標記預覽」裡的作答 chip、已標記清單的列、清單與三元組的「刪除」鈕，畫出來的樣子與原型不同：圓角（chip 與徽章是全圓，原型是小圓角矩形）、位置的字型（Inter，原型是等寬字）、刪除鈕（淡紅底，原型是透明底紅框）等；用 `scripts/compare-prototype-impl.mjs` 量任務詳情頁，對 `main` 跑出 67 筆差異。維護者 2026-12-22 驗收時提出（Issue #1162），並裁定這幾個元件的整組樣式一次照原型改齊，而不是只改回報的四項。這是 #1098（項目對的位置改兩段各自標）動同一批檔案之前要先清掉的底，否則兩單會把彼此的樣式改回去。

## What Changes

只改前端樣式，範圍限於三組元件（維護者裁定第 1 條）：

- **作答 chip**（含較大的 chip 與其圓點、「無法判定」chip 與其方框）：圓角、字重、內距、間隔、行高、尺寸照原型；「無法判定」已勾的記號由實心方塊改為勾。
- **已標記清單的列**：底色、框線、內距、字級照原型；類型徽章改小圓角矩形、字重與內距照原型；位置 `(start, end)` 改等寬字。
- **清單與三元組的「刪除」鈕**：改為透明底、紅框紅字、小圓角、原型的內距與字重。落地方式是在共用 `Button` 新增 `error-outline` 變體與 `2xs` 尺寸（`ui-design.md` §元件樹），不在兩個使用處覆寫；`error-soft` 不動，仍對應 `.mini-btn-danger`。三元組列的容器為此補一處垂直置中，這是三元組列唯一的改動。
- **原文塊與整合預覽的白底內框**：四種預覽共用的原文塊（`SpanText`）改成原型的淺灰底與內距，不加 prop（Q6）；整合預覽另補原型 `.preview-unified` 那層白底框，清單列才看得出邊界，其他預覽不加。
- **對照文件**：`design/system/components/button.md` 該列、`design-gaps.md` G-50、`chip.md` 的對照句同步（`ui-design.md` §後續要改的文件）。
- **測試**：新增任務與任務詳情各一則計算樣式斷言；`Button` 的宣告測試與元件展示頁目錄補上新值。

**本次不變：**

- 行為、文案、無障礙名稱（`aria-pressed`、`aria-controls`、`data-testid`、「刪除」）、資料、權限、端點、欄位遮蔽與測試集答案隔離（`system-design.md`、`api-contract.md` 皆無後端與 API 異動）。
- 三元組列的其他部分，包含「類型」鈕、類型徽章、步驟鈕。M5 另外四顆按鈕（移除鈕、新增鈕、關係識別步驟鈕、「類型」鈕）歸 #1164。
- 實體顏色（任務資料自帶，不是差異）。
- 規格 03-02、03-03、原型與 `design/system/tokens/`（原型是目標，規格沒有這些樣式的條文）。
- 預覽資料夾兩段位置的改版（#1098），本單合併後才開工。

**沒有 BREAKING 變更。** `Button` 只新增值，既有變體與尺寸、既有使用處的樣子不變。

**已定案的三項**（維護者 2026-12-22，`clarification.md` Q3、Q4、Q5）：

1. 原型的值在 token 找不到對應時，取最接近的一階（字級、清單列圓角、「無法判定」方框圓角），登記為已核可例外；刪除鈕的框寬照原型 1.5px，在 `tokens-usage.test.ts` 的 `PX_EXCEPTIONS` 登記（P3）。
2. 整合預覽補上原型的白底內框；原文那一塊的底色與內距四種預覽一起照原型改（Q6）；序列標註與單獨的實體辨識沒有白底框，不加。
3. 刪除鈕 hover 時底換 `--color-error-bg`，框與字不變。

具體數值以 `ui-design.md` 的差異總表與已核可例外為準，本提案不重抄。

## Capabilities

### New Capabilities

無。為一顆按鈕與一組樣式另立 capability 沒有意義；預覽屬於 `task-label-config`，共用按鈕屬於 `component-gallery`。

### Modified Capabilities

- `component-gallery`：「原語宣告的 variant 集合固定」。現行文字（六個 variant、三個尺寸）已落後 `button.tsx` 的實際宣告（十一個 variant、四個尺寸），`clarification.md` P4 決定整條改寫為實際宣告，再加本次新增的 `error-outline` 與 `2xs`，即十二個 variant、五個尺寸；展示頁要各出現一次。

### 對 `task-label-config` 的決定

現有 44 條 requirement 只描述預覽的行為（圈選、清單內容、拒絕規則、整合模式），沒有任何一條描述外觀；規格 03-02、03-03 也沒有圓角、字型、按鈕底色的條文。所以**沒有既有 requirement 要修改**，但本次的樣式要求也沒有地方可以掛，E2E 的計算樣式斷言需要一條可追溯的依據。

決定：在 `task-label-config` 的 spec delta 以 `## ADDED Requirements` **新增一條 requirement**（作答 chip、已標記清單的列、清單與三元組的「刪除」鈕、所有預覽的原文塊與整合預覽的白底內框，其呈現與原型一致，已核可例外除外，以計算後樣式為準；Scenario 涵蓋新增任務與任務詳情兩頁、淺色與深色、手機寬度不破版）。不拆新 capability，也不改既有 requirement 的文字。

追溯依據：`docs/specs/` 沒有可引用的條文，依 config 的規則改引 ADR 與規則文件，並加上維護者裁定（見下）。

## Impact

- **前端**（`task-management` feature）：`preview/answer-chip.tsx`、`marked-span-list.tsx`、`relation-builder.tsx`（刪除鈕與容器對齊）；兩頁經同一個 `LabelPreviewPanel`，不必各改。原文塊改 `preview/span-text.tsx`（四種預覽共用）；整合預覽補白底內框，動 `preview/entity-relation-preview.tsx`。
- **共用層**：`frontend/src/components/ui/button.tsx`（新增變體與尺寸）、`frontend/src/pages/dev-gallery/variant-catalog.ts`、`button.test.tsx`。動到共用層，依 AGENTS.md Dispatch 不與其他動共用層的 product-code 單並行；#1164 若也動 `button.tsx` 須排序。
- **測試**：`e2e/` 新增任務與任務詳情各一則計算樣式斷言；單元測試依 task 拆分。
- **文件**：`design/system/components/button.md`、`design-gaps.md`、`chip.md`（不含 `design/system/tokens/`）。
- **後端、API、資料庫、`openapi.json`、API client、`docs/diagrams/architecture/` 常駐文件**：無異動，`system-design.md` §驗證方式的四項檢查即為證明。
- **相依單**：#1098 在本單合併後開工；#1164 與本單同檔不同行。

## 引用的需求來源

- Issue #1162 與維護者 2026-12-22 的六條裁定（`clarification.md` Q1～Q6），以及 P1～P4 的回修。
- 規格 03-02 §規格（各預覽）、03-03 §標記設定：確認沒有相關條文，不修改。
- 原型：`design/prototype/pages/task-management/task-config.css`（`.chip`、`.chip--lg`、`.chip--bypass`）、`task-config.engine.js`。
- 設計系統：`design/system/components/button.md`、`chip.md`、`design-gaps.md` G-50、`design/system/tokens/tokens.css`。
- ADR-005 D3、D4；`frontend-agent-rules.mdx` F5（前端不得自造按鈕）、F6（只用 token）。
- 已歸檔 `2026-12-12-task-new-output-settings` ui-design M5 與變體表（刪除鈕當時選 `error-soft`，本單照維護者裁定改照原型）。
- 同一 change 的 `system-analysis.md`、`system-design.md`、`ui-design.md`（含 `style-map.json`）、`api-contract.md`。
