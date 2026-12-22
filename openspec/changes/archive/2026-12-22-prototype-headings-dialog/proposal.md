# Proposal

## Why

前端的卡片與區塊標題是黑體，原型是襯線體；全站共用的對話框在遮罩、標題、內距與圓角、手機按鈕排法、陰影五處和原型不同。同一頁的大標題是襯線、卡片標題是黑體，看起來像兩套；深色主題的對話框遮罩是把頁面變淡，不是變暗。維護者 2026-12-22 裁定兩件事都照原型改（#1176、#1185）。兩單都會碰到對話框的標題，所以合成一個變更、一張 PR，並且要在 #1146 改概覽畫面之前合併，讓概覽新增的標題與對話框直接沿用。

## What Changes

只改前端外觀：

- **標題**：九個元件、畫面上 18 個標題改襯線體，做成一個共用樣式，不逐頁寫字體。「角色權限矩陣」只改行高；新增任務的頁首由 36px 改成 24px，和其他頁首一樣大。原型本來就是無襯線的標題不改。
- **共用對話框**：遮罩、面板、標題、說明、關閉鈕與按鈕列照原型。寬度與按鈕列上方的線改由共用元件的 `size`、`divided` 決定，13 個使用處拿掉各自的寬度與按鈕列樣式。手機寬度的按鈕由上下疊改成並排靠右，取消在左、確認在右。
- **兩個紀錄側欄**：遮罩用同一個色票的 60%，標題行高與關閉鈕照原型。
- **token**：新增 `--color-overlay`（黑 50%，兩個主題同值），連同兩個產生檔在同一張 PR 更新（`clarification.md` Q2）。這是唯一的 token 異動。
- **元件展示頁**：Dialog 一節列出每個尺寸與有線的按鈕列。

**不變**：文案、資料、權限、端點、按鈕的變體與順序，以及焦點、`Esc`、點遮罩的規則。標記預覽的標題（#1177）、沒有原型的開發者頁內容、規格與原型都不動。沒有 BREAKING 變更。

`design/system/` 的說明文件與 `frontend-agent-rules.mdx` F6 的 token 數量，在合併後另開一張 PR 更新（Q3）。

具體數值、每個對話框的目標與例外以 `ui-design.md` 為準，這裡不重抄。

## Capabilities

### New Capabilities

無。標題的字體屬於「視覺基準來自 token」，共用對話框屬於「共用原語」，兩者都有既有的 capability。

### Modified Capabilities

- `design-token-mapping`：新增兩條（遮罩色票、標題的字體）；修改「元件只用語意變數且對照層不寫色值」（多一組對照）與「元件展示頁列舉的 token 不變」（搬移之後新增的 token 排在最後）。
- `component-gallery`：新增兩條（共用對話框的外觀、側欄的外觀）；修改「原語宣告的 variant 集合固定」（多 Dialog 的尺寸）與「展示頁列出每個宣告的項目」（Dialog 一節的樣本）。
- `user-management`：修改「窄螢幕仍可完成帳號管理」。現行條文要求刪除的確認視窗在手機寬度「刪除」在上、「取消」在下、各自整寬，與 #1185 的裁定相反。規格 06-01 沒有這個要求，它的 Q7 寫明版面與按鈕順序以原型為準，`06-01-S86` 只要求兩顆都完整可點，所以不需要改 `docs/specs/`。

其他主規格提到對話框或標題的條文只談文案與行為，不修改。

## Impact

- **共用層**：`design/system/tokens/tokens.css`、`frontend/src/styles/`、`frontend/src/components/ui/{dialog,sheet,card}.tsx`、`frontend/src/components/app-shell/shortcut-overview.tsx`、`frontend/src/pages/dev-gallery/`。依 `AGENTS.md` 的派工規則，不與其他動共用層的產品單並行。
- **功能元件**：`dashboard`、`account-profile`、`auth`、`admin`、`task-management` 的標題與對話框檔案，清單見 `ui-design.md` §標題對照、§對話框對照。
- **產生檔**：`design/system/artifact/project/tokens.json`、`frontend/build/fixtures/virtual-design-tokens.css`。
- **測試**：新增 E2E 的計算樣式斷言；既有測試中斷言舊遮罩、手機上下疊與舊內距的一併更新。
- **後端、API、資料庫、常駐文件**：無異動（`system-design.md`、`api-contract.md`）。
- **相依單**：#1146 在本變更合併之後才改概覽畫面。

## 引用的需求來源

- Issue #1176、#1185 與維護者 2026-12-22 的裁定；`clarification.md` Q1 到 Q4。
- 原型 `design/prototype/pages/shared/modal.css`、`design/prototype/assets/tokens.css` 的標題規則，以及各頁量到的值。
- 規格 06-01 §已確認決議 Q7、Scenario `06-01-S86`。其他規格頁沒有字體與對話框外觀的條文。
- ADR-005 D3、D4；`frontend-agent-rules.mdx` F5、F6、F9。
- 同一變更的 `system-analysis.md`、`system-design.md`、`ui-design.md`（含 `style-map.json`）、`api-contract.md`。
