# Proposal

## Why

#1162 把標記預覽的作答 chip、已標記清單、「刪除」鈕、原文塊與白底框照原型改齊，同一塊預覽剩下的部分還沒有：小標題是灰色小字，原型是深色粗體；關係識別的欄位、步驟鈕與徽章套的是通用樣式；移除類的小圖示鈕滑過變藍，原型變紅。維護者 2026-12-22 裁定照原型（#1164 第 2、5 題，#1177）。

## What Changes

只改前端外觀，新增任務第二步與任務詳情的標記設定用同一組元件，一起生效：

- **標題與間距**：預覽的小標題改深色粗體；「標記預覽」「標記設定」兩個標題一起改；面板、標題、分隔線與「無法判定」列的距離照原型。「無法判定」的排法不改，兩邊本來就是放得下並排、放不下換行。
- **關係識別**：欄位、步驟鈕、「類型」鈕、關係徽章、類型徽章、說明與沒有三元組的提示。
- **內容框、維度與自由文字**：內容框的內距與行高、背景參考下面的分隔線、維度圓點與滑桿、作答框與字數。這四處由主 session 納入（`clarification.md` Q2）。
- **移除類小圖示鈕**：移除類型、維度、附件、資料集檔案，以及刪除階層標籤，滑過變紅。旁邊「預覽資料集」的靜態字色跟著改灰。
- **共用 `Button`**：新增 `ghost-error`、`neutral-outline-error`、`primary-outline`、`primary-solid` 四個變體與 `step` 尺寸，元件展示頁跟著列出。既有的變體與尺寸不變。

**不變**：文案、資料、權限、端點、鍵盤順序、無障礙名稱，以及標記的長文字單行加刪節號、清單最高 160px。規格、原型、design token 與 `design/system/` 都不動；`button.md` 的對照由 #1201 更新（Q3）。沒有 BREAKING 變更。

目標值與例外以 `ui-design.md` 為準，這裡不重抄。

## Capabilities

### New Capabilities

無。預覽屬於 `task-label-config`，共用按鈕屬於 `component-gallery`，檔案列屬於 `task-creation`。

### Modified Capabilities

- `task-label-config`：新增四條（標題與間距、關係識別的部分、內容框與維度與自由文字、設定裡的移除鈕）；修改「預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現」，它的一句「三元組列沒有其他呈現改動」只對 #1162 成立。
- `task-creation`：新增一條（資料集檔案與附件的移除鈕）。
- `component-gallery`：修改「原語宣告的 variant 集合固定」與「展示頁列出每個宣告的項目」。兩條的底稿是 `prototype-headings-dialog` 改過的文字，因為它先合併（Q4）。

`task-settings` 只描述附件與標記設定的行為，不修改；它的畫面與新增任務共用同一批元件。

## Impact

- **共用層**：`frontend/src/components/ui/button.tsx`、`frontend/src/pages/dev-gallery/`。不與其他動共用層的產品單並行。
- **功能元件**：`frontend/src/features/task-management/task-new/` 的 `label-config/preview/`、`label-config/settings/`、`guidelines/`、`dataset/`，清單見 `ui-design.md` §元件樹。
- **測試**：`e2e/shared/label-preview-styles.ts` 補目標值，兩頁各補斷言；`relation-preview.test.tsx` 有兩則斷言舊外觀，一併更新。
- **後端、API、資料庫、常駐文件**：無異動（`system-design.md`、`api-contract.md`）。
- **相依單**：在 #1176、#1185 之後合併。

## 引用的需求來源

- Issue #1177（含擴充的第二張表）、#1164 的裁定第 2、4、5 題；`clarification.md` Q1 到 Q4。
- 原型 `design/prototype/pages/task-management/` 的 `task-config.css`、`task-config.engine.js`、`task-detail.html`、`task-new.html`。
- ADR-005 D3、D4；`frontend-agent-rules.mdx` F5、F6、F9。規格 03-02、03-03 沒有這些樣式的條文。
- 同一變更的 `system-analysis.md`、`system-design.md`、`ui-design.md`（含 `style-map.json`）、`api-contract.md`。
