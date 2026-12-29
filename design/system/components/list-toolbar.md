# List Toolbar

> 正典章節：`MASTER.md` 無對應章節（`shared/list-page.css` 自己是來源）｜行為契約 [UXC-11](../ux-conventions.md#uxc-11-篩選搜尋與分頁的狀態放在網址上)｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c` ｜未標檔名的行號指 `design/prototype/pages/shared/list-page.css`
>
> 程式實作：`frontend/src/components/ui/list-toolbar.tsx`

## 結構

清單頁上方那一列：搜尋、篩選、清除。目前有兩種寫法：

- **篩選按鈕**（`design/prototype/pages/shared/list-controls.css`、`list-controls.js`，#1368）：`task-management/task-list`、`admin/user-management`、`admin/report-management`（#1434）、`dataset/dataset-analysis-list`（#1433）與 `task-management/task-detail` 的標記結果、工時紀錄（#1432）已改用；`task-management/task-detail` 的成員清單與成員進度表只用排序的部分。新的清單一律用這一種，見下一節。
- **原生下拉**：只剩兩頁。`annotation/annotation-list` 用 `design/prototype/pages/shared/list-page.css` 的，規格 03-01 §篩選按鈕 寫明由它自己的一張單換；`dashboard/dashboard` 用頁面自己的 `.filter-select` 選排序方式，不是篩選。

## 篩選按鈕

規則在規格 [`03-01` §篩選按鈕](../../../docs/specs/03-task-management/01-task-list.mdx)。順序是篩選按鈕、「清除篩選」、搜尋框、主要按鈕；桌面高 36px，手機 44px，手機的搜尋框排在最前面、佔滿一行。

前端的篩選按鈕、面板與手機的排序按鈕在 `frontend/src/components/list-controls/`；整列用 `ListToolbar` 的 `layout="filters"`，只有排序按鈕的一列用 `layout="sort-only"`，「清除篩選」是 `ListToolbarClear`。任務列表（#1371）與使用者管理（#1372）用整列，任務詳情的成員清單（#1373）用只有排序的一列。

| 部分 | 說明 | 依據 |
| :--- | :--- | :--- |
| `.list-tools` | 整列，放不下就換行 | `list-controls.css:8` |
| `.filter` ＞ `.filter-btn` | 還沒選時寫欄位名稱，沒有「全部」這個選項 | `list-controls.css:18`–`:24` |
| `.filter.is-set` ＋ `.filter-remove` | 選了之後寫選到的值，右邊一顆 ×；讀出來是「狀態：試標中」 | `list-controls.css:29`–`:31` |
| `.filter-panel` ＞ `.filter-option` | 單選面板；選了就套用並關閉 | `list-controls.css:39`–`:48` |
| `.filter-check` | 多選面板的勾選框；勾一個就套用、面板不關，按鈕寫「〈第一個值〉 等 N 人」（`filter()` 帶 `multi: true`） | `list-controls.css:49`–`:51` |
| `.filter-range` | 日期區間面板；點了起日再點訖日才套用並關閉，先點較晚的也可以，只有一端時寫「～ 不限」（`dateRange()`） | `list-controls.css:52`–`:63` |
| `.clear-filters` | 沒有關鍵字也沒有篩選時不顯示、不佔位；按了不動排序，焦點回到搜尋框 | `list-controls.css:13`–`:15` |
| `.sort-menu` | 手機才有的排序按鈕，選項來自表頭可以排序的欄位，見 [Data Table](data-table.md) | `list-controls.css:75`–`:79` |

| 狀態 | 外觀 |
| :--- | :--- |
| 未選 | `--color-border-control` 外框、`--color-ink-muted` 字 |
| 滑過或展開 | 外框與字都是 `--color-ink` |
| 鍵盤焦點 | `--color-primary` 外框加 3px ring |
| 已選 | `--color-primary` 外框、`--color-primary-soft-bg` 底、`--color-primary-strong` 字 |
| 停用 | `--color-border` 外框、`--color-border-muted` 底，不能按 |

鍵盤：Enter 或空白鍵打開，焦點在目前的值或第一個選項；上下鍵移動、到底回到頭；Enter 套用並回到按鈕；Esc 關閉、不改；Tab 關閉並往下走。多選用空白鍵或 Enter 勾選，焦點留在那個選項。日期面板用方向鍵移動一天或一週，Tab 走到換月的按鈕與日期，離開面板就關閉；沒點完就關閉的，起日不保留。五種狀態與三種面板的樣本在 `components-showcase.html:1410` 的 List Filter。

以下各節寫的是**原生下拉**那一種。

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| `.toolbar`（flex、可換行、下方 `--space-lg`） | 必填 | `pages/shared/list-page.css:10` |
| `.toolbar-left`（`flex: 1`，吃掉剩餘寬度） | 選用 | `:14` |
| `.search-wrap` ＞ `.search-icon` ＋ `.search-input` | 選用 | `:15`–`:30` |
| `.filter-select` ×n | 選用 | `:31`–`:39` |
| `.clear-btn`（清除篩選） | 選用 | `:40`–`:47` |

`.search-icon` 絕對定位在左側 12px 並 `pointer-events: none`（`:19`–`:22`），輸入框以 36px 左內距讓位（`:21`）。

## 變體

只有一種。`.clear-btn.hide-clear` 不是變體而是狀態（見下）。

`.filter-select` 與 `.task-table` 的 `min-width` **刻意留給頁面自己定**（`list-page.css:4`–`:5` 的註解）。檔頭也明寫：頁面必須在自己的 `<style>` **之前**連結這個檔，同特異性下頁面的規則才會贏（`:2`–`:3`）。

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 預設 | 有 | `list-page.css:10` |
| focus | **有**。`.search-input` 與 `.filter-select` 都換 primary 邊框加 3px ring | `:30`、`:39` — 全 `list-page.css` 只有這兩條 `:focus` |
| hover | 只有 `.clear-btn` 有（文字換 `--color-ink`、邊框換 `--color-primary`） | `:46` |
| 沒有可清除的篩選 | 有。`.clear-btn.hide-clear` 用 `visibility: hidden` ＋ `pointer-events: none`——**保留佔位，不跳版** | `:47` |
| disabled／載入中／錯誤／空 | 未觀察到 | 全檔無 `:disabled` |

## token

`--space-sm`、`--space-lg`、`--color-border`、`--color-border-control`、`--color-ink`、`--color-ink-muted`、`--color-white`、`--color-primary`、`--radius-md`、`--dur-fast`。

#438 之前有兩個寫死處：focus ring 的 `rgba(99,102,241,0.12)`（`:30`、`:39`），以及 `.filter-select` 下拉箭頭 data-URI SVG 裡的 `%2394A3B8`（`:31`）。#438 起 focus ring 改成和 `shared/input.css` 相同的 `color-mix(in srgb, var(--color-primary) 12%, transparent)`；箭頭的筆畫色仍寫在 data-URI 裡（SVG 讀不到 `var()`），但對齊 `--color-ink-muted`，淺色 `%235E6B7F`、深色另一條規則 `%239CA3AF`（`:108`）→ `../design-gaps.md` G-02、G-04。

## 鍵盤與焦點

原生 `<input>`／`<select>`／`<button>`。焦點樣式是 `box-shadow` ring 而不是 `outline`，且 `outline: none`（`:27`、`:35`）——高對比模式下會消失，和 [Input](input.md) 同一個問題 → `../design-gaps.md` G-05。

`.search-input` 沒有被任何 `<label>` 關聯；無障礙名稱由使用頁面自己補。

## 樣式出處

`design/prototype/pages/shared/list-page.css:1`–`:47`。檔頭註解說明這些值是從 `dataset-analysis-list` **逐字搬過來**的，`dataset-analysis-list`、`task-list`、`annotation-list` 三頁採用（issue `singyichen/label-suite#1448`）。

`:where(button, input, select) { font: inherit; cursor: pointer; }` 這條元素重設（`:7`）用 `:where()` 保持零特異性——它會影響載入此檔的**整個頁面**，不只工具列。

## 可重現樣本

本批次**沒有可重現的視圖**：showcase 不含工具列，b1 的九個畫面也沒有一個載入 `list-page.css`。最近的樣本在 b2 的 `task-management/task-list#state-filtered-empty`。→ `../design-gaps.md` G-21

**#1368 補上**：`components-showcase#state-default` 的 List Filter（`components-showcase.html:1410`）。

**b2 補上**：`task-management/task-list#state-default` 與 `#state-filtered-empty`（`list-page.css` 加本頁重寫）。

## shadcn 對照

沒有單一對應原語；接近 `Input` ＋ `Select` ＋ `Button` 的組合，shadcn 的 data-table 範例裡有類似的工具列但不是發行的元件。

- **我們有而它沒有**：`hide-clear` 的「保留佔位」約定、搜尋框的內嵌圖示版式。
- **它有而我們沒有**：`Select` 的完整鍵盤與 ARIA（我們用原生 `<select>`，樣式靠 `appearance: none` 加背景圖）、`Command` 式的搜尋。
- **語意對不上**：shadcn 的 `Select` 是自繪下拉；我們是原生 `<select>`，所以選單本身的外觀**不受設計系統控制**，各作業系統長得不一樣。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `components-showcase#state-default` | 篩選按鈕的五種狀態與三種面板（`#comp-listfilter`，`components-showcase.html:1410`） |
| `task-management/task-list`（`#state-default`、`#state-filtered-empty`） | 篩選按鈕：工具列 markup `.list-tools`（`task-list.html:304`–`:322`）；`list-page.css` 只剩搜尋框、表格與空狀態的 `.clear-btn` |
| `admin/user-management#state-default` | 篩選按鈕：`.list-tools`（`user-management.html:293`），搜尋框的外觀是本頁自己的 `.search-wrap`（`user-management.html:61`），不是 `list-page.css` |
| `task-management/task-detail#tab-member-management`、`#tab-annotation-progress` | 只有手機的排序按鈕：`.list-tools--sort-only`（`member-management.html:60`、`annotation-progress.html:72`），沒有篩選 |
| `task-management/task-detail#tab-annotation-results`、`#tab-work-log` | 篩選按鈕：`.list-tools`（`annotation-results.html:6`、`work-log.html:5`）；標記員是多選，日期區間是月曆；沒有「清除篩選」與搜尋框，規格沒有寫 |
| `admin/report-management`（還沒有畫面檔） | 篩選按鈕：狀態、類別、模組、影響程度四顆，`.clear-filters` 與搜尋框（`.list-tools`，`report-management.html:249`）；查詢條件都寫進網址（`syncUrl`，`report-management.html:471`） |
| `annotation/annotation-list`（`#state-default`、`#state-filtered-empty`） | `.toolbar role="search"`（`annotation-list.html:643`）：`.filter-select`、`.search-input`、`.clear-btn`；篩選狀態放網址（`?q=`、`?status=`，UXC-11，`:1432`） |
| `dataset/dataset-analysis-list`（`#state-default`、`#state-filtered-empty`） | 篩選按鈕：`.list-tools role="search"`（`dataset-analysis-list.html:283`），輸出類型與 IAA 狀態兩顆、手機的排序按鈕、`.clear-filters`（`:287`）與搜尋框；`list-page.css` 只剩搜尋框、表格、分頁與「重試」的 `.clear-btn`；篩選與排序寫進網址（`syncUrl`，`dataset-analysis-list.js:74`） |

b2 已補上（見上表）。b3 已補上（見上表）。b4 已補上（見上表）。表格與分頁的部分見 [Data Table](data-table.md) 與 [Pagination](pagination.md)。
