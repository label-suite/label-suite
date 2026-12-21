# `dashboard/dashboard`

> 批次 `b2-admin-dashboard-task` ｜規格 [`docs/specs/02-dashboard/01-dashboard.mdx`](../../../docs/specs/02-dashboard/01-dashboard.mdx) ｜檔案 `design/prototype/pages/dashboard/dashboard.html`（502 行）＋ `dashboard.js`、`dashboard.layout.css`、`dashboard.components.css` ｜交付包 commit `eb9a884`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

登入後的首頁，側欄「儀表板」。

載入（`dashboard.html:11`–`:20`）：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/sidebar.css`、`pages/shared/button.css`、`pages/shared/card.css`（#423）、`dashboard.layout.css`（它 `@import` `pages/shared/metric.css`，`dashboard.layout.css:1`）、`dashboard.components.css`、`pages/shared/task-type-badge.css`。

五種版面是同一頁的五個 `<section class="view">`（`:114`、`:256`、`:351`、`:394`、`:438`），`applyScenario`（`dashboard.js:587`）切換。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/dashboard/dashboard.html`（落在 `view-user`） | [App Shell](../components/app-shell.md)、[Card](../components/card.md)（`.panel`）、[Metric](../components/metric.md)、[Button](../components/button.md) |
| `#param-scenario-user` | `?scenario=user`（`:114`） | [Card](../components/card.md)、[Button](../components/button.md)（只有卡 A 的 `#ctaLeaderBtn` 是 `.btn-cta`，`:163`；卡 B、卡 C 沒有按鈕，原本的位置是一句說明 `.workflow-role-hint`，`:207`、`:248`，規格 02-01 Q23、Q24，#1027）。副標 `#userWorkflowSubtitle`（`:120`）依卡片數量二選一；控制列的示範開關 `#cardADemoToggle`（`:66`）或 `?card_a=off` 叫出卡 A 不顯示、只剩兩張卡的狀態（規格 02-01 第 9 條，`applyCardAVisibility()`，`dashboard.js:550`）；`#ctaLeaderBtn` 導向 `task-list.html`（`dashboard.js:729`） |
| `#param-scenario-super-admin-data` | `?scenario=super_admin_data`（`:256`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Badge](../components/badge.md)（`dashboard.js:130`）、[Button](../components/button.md)（`.btn-secondary slim`，`dashboard.html:343`） |
| `#param-scenario-project-leader` | `?scenario=project_leader`（`:351`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Progress Bar](../components/progress-bar.md)（`dashboard.js:216`–`:227`）、[Button](../components/button.md)（`dashboard.html:386`） |
| `#param-scenario-annotator` | `?scenario=annotator`（`:394`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Progress Bar](../components/progress-bar.md)、`.filter-select`（`:426`） |
| `#param-scenario-reviewer` | `?scenario=reviewer`（`:438`） | [Card](../components/card.md)、[Metric](../components/metric.md)、[Badge](../components/badge.md)（`dashboard.js:246`、`:250`）、`.filter-select`（`dashboard.html:478`）、[Empty State](../components/empty-state.md)（`empty-state-compact`，`dashboard.js:434`） |
| `#param-view-skeleton` | `?view=skeleton`：**永遠停在載入中**（`dashboard.js:659`） | [Skeleton](../components/skeleton.md)（`dashboard.html:70`–`:83`，`.skeleton`／`.skel-line`／`.skel-metric` 放在 `.metric` 裡） |
| `#param-view-error` | `?view=error`（`:102`） | `.dashboard-error-state`（見下）、[Button](../components/button.md)（「重試」`.btn.btn-primary`，`:108`；`dashboard.js:669`–`:673`） |

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.btn` 與 `.btn-secondary.slim`（`dashboard.layout.css:228`–`:258`） | 本頁的 `.btn` 外框，`:where(.btn)` 零特異性，variant 用正典 `button.css`；焦點環 `outline: 2px solid var(--color-primary)`（`:252`–`:255`）。原本的 `.btn-emerald`／`.btn-violet`／`.btn-indigo` 已於 #423 刪除 → G-37 |
| `.badge`／`.badge-error`／`.badge-draft`（`dashboard.layout.css:258`、`:289`、`:298`） | 本頁的 badge；#420 起中性徽章改用中性 token，任務型別配色另從 `task-type-badge.css`（取自 `data-palette.css`）來 → G-02 |
| `.progress`（`dashboard.components.css:221`–`:256`） | 與正典 [Progress Bar](../components/progress-bar.md) **同名同構**；`role="progressbar"` 只在審核覆蓋率那一條有（`dashboard.js:217`），一般進度條沒有（`:225`） |
| `.skeleton`（`dashboard.components.css:336`–`:346`） | 正典的 shimmer 變體，逐字相同；#420 起漸層改用 token，暗色那組寫死的漸層已刪 → G-02、G-10 |
| `.dashboard-error-state` | 本頁的錯誤狀態卡，和 State Panel 不同一份（`components/state-panel.md`） → G-10 |
| `.filter-select`（`dashboard.components.css:385`–`:393`） | 本頁的下拉，和 `task-list` 的同名 class 不同一份 |

## 業務行為

連回規格 [`02-dashboard/01-dashboard.mdx`](../../../docs/specs/02-dashboard/01-dashboard.mdx)。「還沒有任務角色」的版面不定名，見該規格 Q8。
