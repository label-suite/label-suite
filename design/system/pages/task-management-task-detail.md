# `task-management/task-detail`

> 批次 `b2-admin-dashboard-task` ｜規格 [`docs/specs/03-task-management/03-task-detail.mdx`](../../../docs/specs/03-task-management/03-task-detail.mdx) ｜檔案 `design/prototype/pages/task-management/task-detail.html`（12725 行）＋ `task-detail.panels/` 六個 partial、`task-config.css`、`task-config.engine.js` ｜交付包 commit `eb9a884`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

`task-management/task-list` 點任務名稱。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/modal.css`、`sidebar.css`、`button.css`、`date-range-picker.css`、`empty-state.css`、`content-tabs.css`、`metric.css`、`task-config.css`；腳本 `sidebar.js`、`date-range-picker.js`、`modal-focus.js`、`span-tagging-export.js`、`task-config.engine.js`、`task-detail.config.js` 等。六個分頁的內容由 `fetchPanelPartial` 從 `task-detail.panels/*.html` 載入（`:5162`–`:5225`）。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#tab-overview` | `?tab=overview`（預設） | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`:2050`–`:2055`）、[Content Tabs](../components/content-tabs.md)（`.admin-tabs`，`:2061`–`:2073`）、[Card](../components/card.md)（本頁的 `.panel`，`:125`）、[Metric](../components/metric.md)（`overview.html`，4 處）、[Badge](../components/badge.md)（`task-detail.html:145`–`:166`） |
| `#tab-member-management` | `?tab=member-management` | [Data Table](../components/data-table.md)（`.member-table`，`member-management.html:19`、`:61`、`:114`）、[Pagination](../components/pagination.md)、[Modal](../components/modal.md)（`memberAction`，`task-detail.html:2274`） |
| `#tab-annotation-progress` | `?tab=annotation-progress` | [Metric](../components/metric.md)（6 處）、[Data Table](../components/data-table.md)（`annotation-progress.html:34`、`:81`、`:120`、`:148`）、[Pagination](../components/pagination.md)（`:48`、`:161`）、[Empty State](../components/empty-state.md)（`empty-state-panel`，`:103`）、[Modal](../components/modal.md)（`excludeAssignment`，`task-detail.html:2255`） |
| `#tab-annotation-results` | `?tab=annotation-results` | [Data Table](../components/data-table.md)（`annotation-results.html:51`、`:98`）、[Pagination](../components/pagination.md)（`:66`、`:115`）、[Empty State](../components/empty-state.md)（`:170`）、[Modal](../components/modal.md)（`arExportModal`，`:138`） |
| `#tab-work-log` | `?tab=work-log` | [Date Range Picker](../components/date-range-picker.md)（`work-log.html:7`）、[Data Table](../components/data-table.md)（`:38`）、[Metric](../components/metric.md)（4 處）、[Empty State](../components/empty-state.md)（`:88`） |
| `#tab-settings` | `?tab=settings` | [Toggle Switch](../components/toggle-switch.md)（`settings.html:297`、`:376`）、[Tooltip](../components/tooltip.md)（`:350`–`:352`）、[Chip](../components/chip.md)（`:91`、`:95`）、[Accordion](../components/accordion.md)、[Color Dot](../components/color-dot.md)、[Modal](../components/modal.md)（`settingsLeave`，`task-detail.html:2157`） |
| `#param-section-basic` | `?tab=settings&section=basic`（預設；`SETTINGS_SECTIONS`，`:5515`） | 同 `#tab-settings` |
| `#param-section-labeling` | `?tab=settings&section=labeling` | 同上，加 [Modal](../components/modal.md)（`taxonomyDelete`，`:2133`；`datasetPreview`，`:2116`） |
| `#param-section-sampling` | `?tab=settings&section=sampling` | 同 `#tab-settings` |
| `#param-section-review` | `?tab=settings&section=review` | 同 `#tab-settings` |
| `#param-section-guideline` | `?tab=settings&section=guideline` | 同 `#tab-settings` |
| `#param-status` | `?status=<任務狀態>`：狀態轉換與回合表跟著變。好幾種輸出類型看 `?task_id=T019`；規格 03-03 §每一種輸出類型的 IAA 怎麼寫 那張表的每一種情況用 `?task_id=T019&sim_iaa=<鍵>` 重現，鍵在 `task-detail.data.js` 的 `IAA_CASES` | [Badge](../components/badge.md)、[Modal](../components/modal.md)（`risk`，`:2144`；`backToDraft`，`:2206`；`trialRoundRevision`，`:2225`） |
| `#role-project-leader` | `?task_role=project_leader` | 同 `#tab-overview`，操作最多 |
| `#role-reviewer` | `?task_role=reviewer` | 同 `#tab-overview`，操作減少 |
| `#role-annotator` | `?task_role=annotator`，或不給、給錯值（fail closed，`:5711`） | **不算繪**，直接導到 `task-list.html?unauthorized=annotator`（`:5744`），看到的是 `task-management/task-list#param-unauthorized` |
| `#sim-403` | `?sim_403=1`（`:5727`） | `taskForbidden` 面板（`:2107`–`:2111`） |
| `#state-loading` | 開任何一個找得到的任務：`showOverviewWithSkeleton()` 先顯示 `#loadingSkeleton` 約 560ms | [Skeleton](../components/skeleton.md)（`.skeleton-stack`／`.skeleton-card`／`.skeleton-line`，`:2075`–`:2088`） |
| `#state-task-not-found` | `?task_id=` 給一個不存在的代碼（例：`NOPE`） | [Card](../components/card.md)（`taskNotFound` 是 `.panel`，`:2092`，`role="alert"`）、[Button](../components/button.md)（`.mini-btn.mini-btn-primary` 回任務清單，`:2095`） |
| `#state-panel-load-failed` | 讓某一個 partial 請求失敗：只有那個分頁留佔位與重試，其他照常（`:5107`–`:5169`） | `.panel` ＋ [Button](../components/button.md)（`.mini-btn`） |

`#state-loading` 與 `#state-task-not-found` 原本交付包沒有列（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。操作結果的通知（`showToast`，`:14364`）也沒有對應視圖 → [Toast](../components/toast.md)。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.mini-btn` | #423 起用正典 `pages/shared/button.css` 的小尺寸 variant，本頁不再重新定義 → G-37 |
| `.panel`（`:124`） | 容器在 `pages/shared/card.css`，和 `dashboard` 共用；本頁只加 `margin-bottom`（#423）→ [Card](../components/card.md)、G-41 |
| `.toggle-switch` | 用 `task-config.css` 的正典版（40×22、開啟色 `--color-primary`）；本頁的重新定義（42×24、`--color-cta`）已於 #423 刪除 → G-42 |
| `.skeleton-*`（`:90`–`:112`） | [Skeleton](../components/skeleton.md)：與 showcase 的 pulse 變體逐字相同（`components-showcase.html:438` 起）；其後的 `.admin-tabs-skeleton`（`task-detail.html:113`–`:122`）是本頁專用的分頁列骨架（#763 W5），不屬逐字複製 |
| `.toast*` | [Toast](../components/toast.md)：#423 起 `showToast` 依 `TOAST_DURATIONS`（`:14358`）分級，error 只能手動關 → G-39 |
| `.breadcrumb`（`:50`–`:52`） | 本頁一行式的版本 |

十一個 modal 都接了 `modal-focus.js`：`backToDraft`（`:6854`）、`settingsLeave`（`:9683`）、`publishConfirm`（`:7339`）、`saveImpact`（`:7926`）、`memberAction`（`:10319`）、`excludeAssignment`（`:11466`）、`arExport`（`:14026`）、`risk`（`:14406`）、`trialRoundRevision`（`:14459`），`taxonomyDelete` 與 `datasetPreview` 由 `task-config.engine.js:6216`、`:6143` 接上 → G-43。

## 業務行為

連回規格 [`03-task-management/03-task-detail.mdx`](../../../docs/specs/03-task-management/03-task-detail.mdx)。

標記進度與標記結果的數字都從 `loadTaskRuns()` 算。原型只能操作一位標記員，所以他在標記工作區交了一筆，這兩個分頁就當作每一位標記員都交了那一筆（`buildRun()`），流程才走得到回合結束與 IAA：**這是示範的簡化，不是規則**，實作要逐人計算。

#698 讓設定各區段的儲存與成員異動寫進 `localStorage`，重新整理後還在：共用紀錄 `labelsuite.trialRunState`（`persistTaskState()`，`:5813`）、審核員說明另存 `labelsuite.taskReviewerGuidelineEdits`（`REVIEWER_ONLY_EDITS_KEY`，`:5934`）。**沒有新增或改動任何畫面元素**，19 個視圖與它們用到的元件都不變；但看過某個視圖之後若儲存過設定，再開同一個任務會看到儲存後的值，要重現交付包的預設內容得先清掉那兩個鍵。
