# `dataset/dataset-analysis-list`

> 批次 `b4-dataset-sweep` ｜規格 [`docs/specs/05-dataset/01-analysis-list.mdx`](../../../docs/specs/05-dataset/01-analysis-list.mdx) ｜檔案 `design/prototype/pages/dataset/dataset-analysis-list.html`（353 行）＋ `.data.js`、`.i18n.js`、`.model.js`（320 行）、`.view.js`（339 行）、`.js`（339 行）｜交付包 commit `b16b294`（#608 重驗只補 `#param-error`）；原型照 #738（#1256）與 #1367（#1433）的裁定更新，交付包尚未重跑

## 入口

側欄「資料集分析」。`dataset/dataset-analysis-detail` 遇到不合法的任務時也會導回本頁並帶 `?invalid_task=1`（`dataset-analysis-detail.html:1981`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/sidebar.css`（`:11`）、`empty-state.css`（`:12`）、`list-page.css`（`:13`）、`list-controls.css`（`:14`，#1433）、`task-type-badge.css`（`:224`）；腳本 `sidebar.js`（`:231`）、`theme.js`、`analytics.js`、`list-controls.js`（#1433）與本頁五支腳本（`dataset-analysis-list.data.js` 起，`:347`–`:351`）。**沒有載入 `button.css`、`modal.css`、`modal-focus.js`**。本頁在 `<style>` 定義了 `--navbar-mobile-height`／`--navbar-mobile-top-height`（`:23`），G-24 在本頁不成立。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/dataset/dataset-analysis-list.html` | [App Shell](../components/app-shell.md)、[List Toolbar](../components/list-toolbar.md)（篩選按鈕，`.list-tools role="search"`，`:283`；`.clear-filters`，`:287`）、[Data Table](../components/data-table.md)（`.task-table`，`:299`；任務名稱與完成率可以排序，`SORT_COLUMNS`，`dataset-analysis-list.model.js:115`）、[Badge](../components/badge.md)（輸出類型與 IAA 狀態，`dataset-analysis-list.view.js:48`、`:86`；沒有成員角色欄，規格 05-01 Q6，#1027）、[Progress Bar](../components/progress-bar.md)（本頁 `.progress-track`，`dataset-analysis-list.html:109`–`:118`；`role="progressbar"`，`dataset-analysis-list.view.js:69`–`:81`；完成率一律小數一位「89.0%」，`completionValue`，`:64`）、[Pagination](../components/pagination.md)（`dataset-analysis-list.html:312`–`:329`；`aria-current="page"`，`dataset-analysis-list.view.js:250`） |
| `#state-filtered-empty` | 用 `?keyword=`／`?iaa_status=`／`?output_type=` 篩到 0 列 | [Empty State](../components/empty-state.md)（表頭下方 `#tableMessage` 裡的 `empty-state empty-state-cell`，在橫向捲動的表格之外，窄螢幕不必左右捲，`createEmptyMessage(true)`，`dataset-analysis-list.view.js:158`；文案 `dataset-analysis-list.i18n.js:31`–`:32`）、[List Toolbar](../components/list-toolbar.md)（清除篩選由工具列的 `.clear-filters` 負責，空狀態裡沒有按鈕） |
| `#param-view-empty` | `?view=empty`（`dataset-analysis-list.model.js:280` 清空任務；`view` 留在網址上） | [Empty State](../components/empty-state.md)（同一個 `createEmptyMessage(false)`，文案「尚無可分析的任務」，`dataset-analysis-list.i18n.js:29`–`:30`）。條件是一個可分析的任務都沒有（`getListedTasks`，`dataset-analysis-list.model.js:168`），網址再帶任何篩選也是這一句 |
| 載入中（交付包未列） | `?view=skeleton`（`state.loading`，`dataset-analysis-list.model.js:285`；`view` 留在網址上） | [Skeleton](../components/skeleton.md)（表頭保留，五列 `.skeleton-row`，`createSkeletonRow`，`dataset-analysis-list.view.js:126`；樣式 `dataset-analysis-list.html:148`–`:162`）。`#tableContainer` 帶 `aria-busy`，`#loadingStatus`（`role="status"`，`:297`）讀出「載入中」；分頁列不顯示 |
| `#param-invalid-task` | `?invalid_task=1`（`dataset-analysis-list.js:291`、`:319`–`:321`） | [Toast](../components/toast.md)（error：「找不到指定的任務，或你沒有該任務的存取權限。」） |
| `#param-error` | `?error=1`（`dataset-analysis-list.model.js:289` 設 `state.loadFailed`；開關不寫回網址，頁次照留） | [Empty State](../components/empty-state.md)（表頭下方 `#tableMessage` 裡的 `empty-state empty-state-cell`，在橫向捲動的表格之外，窄螢幕不必左右捲，`createErrorMessage`，`dataset-analysis-list.view.js:177`，條件 `:305`），用 `.error-title`（`:181`）與一顆 `.clear-btn` 重試；分頁列（`paginationBar`）不顯示（`:306`） |

載入失敗的錯誤列原本沒有網址參數能觸發（條件 `state.loadFailed`，`dataset-analysis-list.model.js:136`）；#422 加了 `?error=1`，交付包已收為 `#param-error`（上表）→ `../design-gaps.md` G-54。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.task-row`（`dataset-analysis-list.view.js:19`–`:21`） | 一列是 `tr role="button" tabindex="0"`，點擊或 Enter／Space（`keydown`，`:108`）直接進詳情的統計總覽（`openStats`，`:97`–`:105`），不出提示 |
| `.task-row:focus-visible`（`:86`–`:89`） | 焦點環是一個寫死的 rgba（原文見 G-02），沒有對應 token → G-02 |
| `.progress-track`／`.progress-fill`（`:109`–`:118`） | 與 Progress Bar 同結構，全用 token；本頁有 `role="progressbar"` 與 `aria-value*`，比 `annotation-list` 完整 |
| `.badge`（`:121`）與 `.badge-iaa-*`（`:140`–`:144`）；角色徽章隨成員角色欄拿掉（#1027） | 本頁重寫的徽章，全用 token；輸出類型另由 `task-type-badge.css` 提供 → [Badge](../components/badge.md) |
| `.toast*`（`:171`–`:215`，markup `:337`–`:342`） | [Toast](../components/toast.md)：`TOAST_DURATIONS`（`dataset-analysis-list.js:27`）依類型 3000／5000／8000／不自動關，照 UXC-07；本頁只剩 `?invalid_task=1` 會出 toast |

## 業務行為

連回規格 [`05-dataset/01-analysis-list.mdx`](../../../docs/specs/05-dataset/01-analysis-list.mdx)。UXC 落點：UXC-07（`TOAST_DURATIONS`，`dataset-analysis-list.js:27`）、UXC-09（空狀態分兩種文案 `emptyTitle`／`emptyNoResultsTitle`，`dataset-analysis-list.i18n.js:29`–`:32`）、UXC-11（清單狀態放網址，`syncUrl`，`dataset-analysis-list.js:74`；分頁記頁次 `page`，無效或超出最後一頁都回第 1 頁）。
