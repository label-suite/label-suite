# `dashboard/dashboard`

> 批次 `b2-admin-dashboard-task` ｜規格 [`docs/specs/02-dashboard/01-dashboard.mdx`](../../../docs/specs/02-dashboard/01-dashboard.mdx) ｜檔案 `design/prototype/pages/dashboard/dashboard.html`（535 行）＋ `dashboard.js`（964 行）、`dashboard.layout.css`（344 行）、`dashboard.components.css`（495 行）；資料與文案在 `dashboard.data.js`（任務的 `updatedAt` 只有一份，管理端兩個列表共用）、`dashboard.assignments.js`、`dashboard.i18n.js` ｜交付包 commit `eb9a884`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

登入後的首頁，側欄「儀表板」。

載入（`dashboard.html:11`–`:20`）：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/sidebar.css`、`pages/shared/button.css`、`pages/shared/card.css`（#423）、`dashboard.layout.css`（它 `@import` `pages/shared/metric.css`，`dashboard.layout.css:1`）、`dashboard.components.css`、`pages/shared/task-type-badge.css`。

五種版面是同一頁的五個 `<section class="view">`（`:117`、`:259`、`:360`、`:406`、`:453`），`applyScenario`（`dashboard.js:721`）切換。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/dashboard/dashboard.html`（落在 `view-user`） | [App Shell](../components/app-shell.md)、[Card](../components/card.md)（`.panel`）、[Metric](../components/metric.md)、[Button](../components/button.md) |
| `#param-scenario-user` | `?scenario=user`（`:117`） | [Card](../components/card.md)、[Button](../components/button.md)（只有卡 A 的 `#ctaLeaderBtn` 是 `.btn-cta`，`:166`；卡 B、卡 C 沒有按鈕，原本的位置是一句說明 `.workflow-role-hint`，`:210`、`:251`，規格 02-01 Q23、Q24，#1027）。副標 `#userWorkflowSubtitle`（`:123`）依卡片數量二選一；控制列的示範開關 `#cardADemoToggle`（`:66`）或 `?card_a=off` 叫出卡 A 不顯示、只剩兩張卡的狀態（規格 02-01 第 9 條，`applyCardAVisibility()`，`dashboard.js:682`）；`#ctaLeaderBtn` 導向 `task-list.html`（`dashboard.js:863`） |
| `#param-scenario-super-admin-data` | `?scenario=super_admin_data`（`:259`）；`?tasks=empty` 叫出任務列表為空（規格 02-01 第 21 條，控制列「任務列表為空」`#taskListEmptyDemoToggle`，`:69`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Badge](../components/badge.md)（`dashboard.js:166`）、[Button](../components/button.md)（`.btn.btn-cta`，`dashboard.html:352`）、[Toast](../components/toast.md)（點任務列：沒有任務角色的列顯示「無權限檢視任務詳情」並停在本頁，其餘先顯示「前往任務詳情…」再帶著這個人在該任務裡的角色（負責人或審核員）前往任務詳情概覽，`openTaskDetail()`，`dashboard.js:431`；容器 `dashboard.html:509`）。列表只收試標中、等待 IAA 確認、正式標記中，更新時間由新到舊最多 5 筆（`selectAdminEntries()`，`dashboard.js:84`）；摘要是姓名、人數與一位小數的完成率（`formatManagementSummary()`，`dashboard.js:206`） |
| `#param-scenario-project-leader` | `?scenario=project_leader`（`:360`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Progress Bar](../components/progress-bar.md)（`dashboard.js:262`–`:274`）、[Button](../components/button.md)（`dashboard.html:398`）、[Toast](../components/toast.md)（同系統管理員版面，沒有姓名那一段摘要） |
| `#param-scenario-annotator` | `?scenario=annotator`（`:406`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Progress Bar](../components/progress-bar.md)、`.filter-select`（`:441`）；指標卡下方有示範值標示 `#annotatorMetricsDemoNote`（`:430`，規格 02-01 Q19、S62）；「快速繼續」去第一筆還沒送出的資料，全部送出就去標記清單、不指定某一筆（`firstUnsubmittedSampleId()`，`dashboard.js:336`） |
| `#param-scenario-reviewer` | `?scenario=reviewer`（`:453`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Badge](../components/badge.md)（`dashboard.js:296`、`:300`）、`.filter-select`（`dashboard.html:493`）、[Empty State](../components/empty-state.md)（`empty-state-compact`，`dashboard.js:565`）；審核覆蓋率一位小數，由審核單位狀態即時算出（`deriveReviewerEntry()`，`dashboard.js:530`） |
| `#param-view-skeleton` | `?view=skeleton`：**永遠停在載入中**（`dashboard.js:793`） | [Skeleton](../components/skeleton.md)（`dashboard.html:73`–`:86`，`.skeleton`／`.skel-line`／`.skel-metric` 放在 `.metric` 裡） |
| `#param-view-error` | `?view=error`（`:105`） | `.dashboard-error-state`（見下）、[Button](../components/button.md)（「重試」`.btn.btn-primary`，`:111`；`dashboard.js:803`–`:807`） |

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.btn` 與 `.btn-secondary.slim`（`dashboard.layout.css:228`–`:258`） | 本頁的 `.btn` 外框，`:where(.btn)` 零特異性，variant 用正典 `button.css`；焦點環 `outline: 2px solid var(--color-primary)`（`:252`–`:255`）。原本的 `.btn-emerald`／`.btn-violet`／`.btn-indigo` 已於 #423 刪除 → G-37 |
| `.badge`／`.badge-error`／`.badge-draft`（`dashboard.layout.css:258`、`:289`、`:298`） | 本頁的 badge；#420 起中性徽章改用中性 token，任務型別配色另從 `task-type-badge.css`（取自 `data-palette.css`）來 → G-02 |
| `.progress`（`dashboard.components.css:221`–`:256`） | 與正典 [Progress Bar](../components/progress-bar.md) **同名同構**；`role="progressbar"` 只在審核覆蓋率那一條有（`dashboard.js:263`），一般進度條沒有（`:271`） |
| `.skeleton`（`dashboard.components.css:336`–`:346`） | 正典的 shimmer 變體，逐字相同；#420 起漸層改用 token，暗色那組寫死的漸層已刪 → G-02、G-10 |
| `.dashboard-error-state` | 本頁的錯誤狀態卡，和 State Panel 不同一份（`components/state-panel.md`） → G-10 |
| `.filter-select`（`dashboard.components.css:385`–`:393`） | 本頁的下拉，和 `task-list` 的同名 class 不同一份 |

## 業務行為

連回規格 [`02-dashboard/01-dashboard.mdx`](../../../docs/specs/02-dashboard/01-dashboard.mdx)。「還沒有任務角色」的版面不定名，見該規格 Q8。
