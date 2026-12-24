# `components-showcase`

> 批次 `b1-shared-account` ｜規格 **無** ｜檔案 `design/prototype/components-showcase.html`（1616 行）｜交付包 commit `b1fd43c`

## 入口

沒有任何頁面連到它；直接開 `design/prototype/components-showcase.html`。

**這一頁是元件正典的來源。**`MASTER.md` 的正典 CSS 被逐字抄進它的 `<style>`（`:142`–`:149` 的註解：「copied verbatim from §Buttons, §Inputs, …；Do not edit here; change MASTER.md first, then re-sync this block」），所以 `design-system-setup` 的元件樣本主要看它。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/date-range-picker.css`／`.js`、`pages/shared/checkbox.css`（#1243）、`assets/logo/icon-colored.svg`、`assets/google-g.svg`、`assets/icons/chevron-down.svg`。
**`<link>` 進來的共用 CSS 只有 `date-range-picker.css`（`:13`）與 `checkbox.css`（`:14`）**；其餘元件都是把 CSS 抄進 `<style>`。

## 視圖與元件

只有一個視圖，但它展示 **23 個元件**。

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 直接開檔 | 下表全部 |

| 區塊（`id`） | 行 | 元件 |
| :--- | ---: | :--- |
| `#comp-buttons` | 1033 | [Button](../components/button.md)（七個 variant ＋ loading ＋ disabled），含只在這裡存在的 `.btn-oauth`；其中 `.btn-language`（`:1044`）是 [Language Toggle](../components/lang-toggle.md) 的正典形式 |
| `#comp-inputs` | 1052 | [Input](../components/input.md)（default／error／readonly ＋ `.field-hint`／`.field-error`） |
| `#comp-checkbox` | 1068 | Checkbox（未勾選／已勾選／error／disabled），樣式在 `pages/shared/checkbox.css`；元件規格等交付包重跑時補 |
| `#comp-date-range-picker` | 1094 | [Date Range Picker](../components/date-range-picker.md)，**可實際操作** |
| `#comp-toggle` | 1104 | [Toggle Switch](../components/toggle-switch.md) |
| `#comp-badges` | 1119 | [Badge](../components/badge.md) ＋ [Status Pill](../components/status-pill.md) |
| `#comp-banner` | 1138 | [Alert Banner](../components/alert-banner.md) |
| `#comp-toast` | 1149 | [Toast](../components/toast.md)，四顆鈕觸發**真實行為** |
| `#comp-skeleton` | 1160 | [Skeleton](../components/skeleton.md)（A pulse ／ B shimmer） |
| `#comp-chips` | 1182 | [Chip](../components/chip.md)（多選／單選／五種唯讀），**可實際點選** |
| `#comp-pagination` | 1207 | [Pagination](../components/pagination.md) |
| `#comp-breadcrumb` | 1235 | [Breadcrumb](../components/breadcrumb.md) |
| `#comp-review-track` | 1247 | [Review Status Track](../components/review-status-track.md) ＋ 三層 Breadcrumb |
| `#comp-colordot` | 1272 | [Color Dot](../components/color-dot.md)（三種尺寸 ＋ 8 色盤） |
| `#comp-divider` | 1295 | [Divider](../components/divider.md)（三種形態） |
| `#comp-accordion` | 1317 | [Accordion](../components/accordion.md)，**可實際展開** |
| `#comp-progress` | 1343 | [Progress Bar](../components/progress-bar.md) |
| `#comp-metric` | 1353 | [Metric KPI Tile](../components/metric.md) |
| `#comp-statepanel` | 1365 | [State Panel](../components/state-panel.md)（success ／ error） |
| `#comp-avatar` | 1389 | [Avatar](../components/avatar.md)，**可實際選檔** |
| `#comp-listfilter` | 1410 | [List Toolbar](../components/list-toolbar.md) 的篩選按鈕：五種狀態、三種面板（#1368） |
| `#comp-sorthead` | 1463 | [Data Table](../components/data-table.md) 可以排序的表頭（#1368） |

另有六個 token 區塊（`#palette` `:997` 起，依序是 Palette、State Colors、Typography、Spacing、Radius、Z-index，止於 `:1030`——`:1030` 已是 `#components`），**在執行期從 `assets/tokens.css` 即時列舉**（`:1508`–`:1613`），不是手寫清單——所以 token 一改，這一頁自動跟上。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.showcase-header`／`.showcase-title`／`.showcase-note`／`.theme-toggle`（`:988`–`:994`） | 頁面外框 |
| `.section-heading`／`.section-note`／`.component-card`／`.component-note`／`.component-demo`／`.component-demo--stack`／`.token-grid` | 展示用版面 |
| `.toggle-row`／`.toggle-info`／`.toggle-label-text`／`.toggle-desc`（`:137`–`:140`） | **非正典**，註解明寫 |
| `.demo-col`（`:966`）／`.metric-grid`（`:970`） | **非正典**，註解明寫是示範外框 |

## 業務行為

沒有對應的規格頁，也不該有——它不是產品畫面。

## 本批次對它的核對結果

- 正典區塊宣告涵蓋 15 個 `§` 章節（`:144`–`:147`），加上標為「token-rendered」的 Divider、State Panel、Avatar 與 Status Badges，共 20 個元件；Checkbox（#1243）另外 `<link>` 進來，不在正典區塊。
- **它和出貨的共用 CSS 已經分歧**：`.btn-danger`（G-01）、`.input`（G-04，#438 起 focus ring 一致，底色仍不同）、`.metric`（G-19）三處。`.page-btn.active`（G-12）原本也是，#438 把出貨的 `list-page.css` 改成和正典一樣的 `--color-on-cta`。
- **三個 variant 只活在這裡**：`.btn-oauth`、`.btn-language`、`.input[readonly]`，沒有任何出貨頁面使用。
- 五個共用元件**沒有進正典區塊**：[Empty State](../components/empty-state.md)、[Desktop Content Tabs](../components/content-tabs.md)、[Modal](../components/modal.md)、[List Toolbar](../components/list-toolbar.md)、[Data Table](../components/data-table.md)——前三個在 styleguide 上看不到（G-21）；後兩個從 #1368 起有樣本，樣式從 `pages/shared/list-controls.css` 連結進來。
