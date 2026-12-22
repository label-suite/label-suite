# `annotation/annotation-list`

> 批次 `b3-annotation-review` ｜規格 [`docs/specs/04-annotation/01-annotation-list.mdx`](../../../docs/specs/04-annotation/01-annotation-list.mdx) ｜檔案 `design/prototype/pages/annotation/annotation-list.html`（2817 行）｜交付包 commit `eb9a884`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

三種。(1) `dashboard/dashboard` 標記員、審核員版面的任務列（按鈕以外的地方），帶那一列的任務、角色與標記階段。(2) 同一頁的「快速繼續」「快速審核」，只在沒有可以直接開的資料時才落到這裡：標記員自己那一份一筆都沒有，或審核員沒有可處理的審核單位（帶 `notice=no_actionable_review`）。(3) 側欄「標記作業」（`?entry=nav`；網址已經帶著任務時沿用）。從 `annotation/annotation-workspace` 返回時帶回清單的檢視狀態（UXC-11，`:1263`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/sidebar.css`、`button.css`、`modal.css`、`empty-state.css`、`list-page.css`、`task-type-badge.css`；腳本 `sidebar.js`、`annotation-history.js`、`modal-focus.js`、`theme.js`、`analytics.js`。`modal.css`、`modal-focus.js` 由鎖定提示使用（#1213）；本頁沒有 toast。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/annotation/annotation-list.html?task_id=<任務>` | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`#entryBreadcrumb`，`:488`）、[Badge](../components/badge.md)（本頁 `.badge`，`:156`–`:191`）、[Progress Bar](../components/progress-bar.md)（本頁 `.progress`，`:193`–`:205`、markup `:509`）、[Button](../components/button.md)（`.btn.btn-primary.slim` 快速繼續）、[List Toolbar](../components/list-toolbar.md)（`role="search"`，`:532`）、[Data Table](../components/data-table.md)（`.task-table`，`:555`）、[Status Pill](../components/status-pill.md)（`.status-badge`，`:296`–`:307`）、[Pagination](../components/pagination.md)（`:569`） |
| `#state-empty` | 任務還沒有資料：`#emptyState` 顯示「目前尚無資料。」（`renderEmptyState`，`:2042`） | [Empty State](../components/empty-state.md)（`empty-state-page`，`:568`） |
| `#state-filtered-empty` | 用 `?q=` 或 `?status=` 篩到 0 列：「找不到符合條件的資料。」＋清除篩選（`:2048`–`:2058`） | [Empty State](../components/empty-state.md)、[List Toolbar](../components/list-toolbar.md) |
| `#state-no-task` | 網址不帶 `task_id`、也不帶 `entry=nav`（`renderNotFound`，`:2451`） | [Empty State](../components/empty-state.md)（`empty-state-panel`，`#taskNotFound`，`:520`） |
| `#state-task-not-found` | `task_id` 給一個不存在的代碼 | 同上 |
| `#param-entry-nav` | `?entry=nav` 不帶 `task_id`（`renderTaskPicker`，`:2628`；資料 `listPickableTasks`，`:2486`） | [Card](../components/card.md)（`.list-item`，`#taskPicker`，`:525`）、[Badge](../components/badge.md)、[Progress Bar](../components/progress-bar.md)、[Button](../components/button.md)（`.btn.btn-primary.slim`「進入」） |
| `#param-view-empty` | `?entry=nav&view=empty` 不帶 `task_id` | [Empty State](../components/empty-state.md)（`empty-state-panel`，`#taskPickerEmpty`，`role="status"`，`:526`）、[Button](../components/button.md)（`.btn.btn-secondary`「回儀表板」） |
| `#state-dry-run-feedback` | 以標記員身分開一個試標中的任務（例：`?task_id=T014`）：試標歷史回饋卡 `#dryRunFeedbackCard`（`:518`，`renderDryRunFeedback`，`:2348`） | 同 `#state-default` 的任務資訊卡（本頁 `.list` 容器），內容全由資料產生 |
| `#role-reviewer` | `?role=reviewer`：一列是一個審核單位 | 同 `#state-default` |
| `#role-project-leader` | `?role=project_leader`：角色解析只認標記員與審核員（`:1225`），這個值只改側欄的角色標籤（`:469`） | 同 `#state-default` |
| `#param-run-type` | `?run_type=official_run`；缺值或不認得的值回退成試標 | [Badge](../components/badge.md)（`.badge-dry-run`／`.badge-official`，`:181`–`:188`） |
| `#param-notice-no-actionable-review` | `?notice=no_actionable_review&role=reviewer`（條件在 `:2665`） | [Empty State](../components/empty-state.md)（`empty-state-panel`，`#noActionableNotice`，`role="status"`，`:530`） |

**`#state-loading`**：`?view=skeleton` 停在載入中（`buildSkeletonRow`，骨架列欄數與表頭一致，文字欄三條灰條加一條展開控制項的高度，`#loadingStatus` 讀出「載入中」；規格 §空的與找不到 第 1、2 條、Q8，#1211）。與 `task-list` 的 `view=skeleton` 同名。

**#1213 加的示範狀態**（交付包還沒有收）：都用 `sim_*` 參數叫出，不帶參數時畫面不變；作用寫在 [`navigation.mdx` §模擬旗標](../../../docs/prototype/navigation.mdx)。

| 狀態 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| 被別人鎖住的列與提示 | `?task_id=T001&sim_lock=1`（第二列標出「他人編輯中」）；`sim_lock=later` 是停留期間才鎖住，點下去才標出並擋下 | `.row-lock`（`:373`）、[Modal](../components/modal.md)（`#lockModal`，`:591`，`openLockDialog`，`:1061`）、[Button](../components/button.md)（`.btn-secondary`「稍後再試」、`.btn-primary`「唯讀檢視」） |
| 指定回合的清單 | `?task_id=T001&sim_rounds=1`（目前是 R2，只列 R2 那一組）；加 `run_type=official_run` 是扣掉兩個回合的剩餘 | 同 `#state-default` |
| ID 欄與摘要退回列號 | `?task_id=T001&sim_row_number=1`（`describeItem`，`:856`） | 同 `#state-default` |
| 被修改而沒寫理由的回饋 | `?task_id=T014&annotator_id=113450022&sim_feedback_no_reason=1` | 同 `#state-dry-run-feedback` |
| 累計耗時「未知」 | `?task_id=T014&role=reviewer&reviewer_id=reviewer_li&sim_lead_time=unknown` | 同 `#role-reviewer` |
| 沒有標記員身分的入口 | `?task_id=T015&role=reviewer&run_type=official_run&annotator_id=kioleemg12`：說明列的「查看 ofs-05-not-submitted」不轉發 `annotator_id`（`renderNotSubmittedNote`，`:2069`） | [Button](../components/button.md)（`.mini-btn`） |

審核員按「快速審核」與儀表板同一套推導（`openNextActionableUnit`，`:2233`）：開下一個他能處理的單位；一個都沒有就留在清單，網址補上 `notice`，顯示 `#param-notice-no-actionable-review` 那一段。

**沒帶任務與找不到任務的標題分開**（#423）：`renderNotFound` 依有沒有 `task_id` 選標題（`:2461`）——沒帶是「尚未選擇任務／No task selected」（`noTaskTitle`，`:665`），帶了查不到才是「找不到這個任務」；說明照舊是「未指定任務，請回到儀表板重新選擇任務。」。規格 §路由上下文與回退 第 6 條只要那句說明與回儀表板的入口，沒有規定標題 → `../design-gaps.md` G-48。

可挑的任務清單與它的空狀態是 #610 加的，第十四次重跑收為 `#param-entry-nav`、`#param-view-empty`（`../design-gaps.md` G-61）。

`#state-dry-run-feedback` 原本交付包沒有列（`../design-gaps.md` G-51）（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.badge`（`:156`–`:192`） | 本頁重寫的徽章；`.badge-dry-run`／`.badge-official` 原本寫死 hex，#420 起改用中性 token 與 `--color-accent*`（`:183`–`:192`）→ [Badge](../components/badge.md)、G-02 |
| `.progress`（`:193`–`:205`） | 本頁的進度條，全用 token，但 markup 帶 `aria-hidden="true"`（`:509`），沒有 `role="progressbar"` → [Progress Bar](../components/progress-bar.md) |
| `.status-badge`（`:296`–`:304`） | 與 showcase 的 Status Pill（`components-showcase.html:384`–`:386`）逐字相同，只換了 class 名 → [Status Pill](../components/status-pill.md) |
| `.history-action-badge`（`:355`–`:371`） | 處理狀況的「最後動作」（#1213）。動作對應哪個 modifier 由 `shared/annotation-history.js` 的 `badgeClassFor()` 決定，這裡只放顏色；集合以外的舊動作用中性樣式、不轉大寫。工作區另有一份同名的（`annotation-workspace.html:842`），沒有 `bypassed`、`exception-resolved`、`excluded` 三個顏色 |
| `.mini-btn` | #423 起用正典 `pages/shared/button.css` 的小尺寸 variant，本頁不再重新定義 → G-37 |
| 結果標籤（`:402`–`:404`） | #420 之前全頁 CSS 約 30 個寫死的 hex，結果標籤另有一組暗色 hex；#420 起改用 success／info／error 族（Q3），跟著 token 翻轉，暗色那組已刪，全頁不剩 hex → G-02、G-10 |

兩種角色的列都是 `tr role="button" tabindex="0"`（`:1938`），整列可點；焦點在列本身時 Enter／Space 進工作區（`bindRowOpen`，`:1436`），焦點在列裡的按鈕時不觸發。

## 業務行為

連回規格 [`04-annotation/01-annotation-list.mdx`](../../../docs/specs/04-annotation/01-annotation-list.mdx)。UXC 落點：UXC-09（`renderEmptyState`，`:2042`–`:2059`）、UXC-11（清單狀態放網址，`syncUrlToListState`，`:1292`）。
