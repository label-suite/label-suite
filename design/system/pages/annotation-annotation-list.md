# `annotation/annotation-list`

> 批次 `b3-annotation-review` ｜規格 [`docs/specs/04-annotation/01-annotation-list.mdx`](../../../docs/specs/04-annotation/01-annotation-list.mdx) ｜檔案 `design/prototype/pages/annotation/annotation-list.html`（3319 行）｜交付包 commit `eb9a884`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

三種。(1) `dashboard/dashboard` 標記員、審核員版面的任務列（按鈕以外的地方），帶那一列的任務、角色與標記階段。(2) 同一頁的「快速繼續」「快速審核」，只在沒有可以直接開的資料時才落到這裡：標記員自己那一份一筆都沒有，或審核員沒有可處理的審核單位（帶 `notice=no_actionable_review`）。(3) 側欄「標記作業」（`?entry=nav`；網址已經帶著任務時沿用）。從 `annotation/annotation-workspace` 返回時帶回清單的檢視狀態（UXC-11，`:1432`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/sidebar.css`、`button.css`、`modal.css`、`empty-state.css`、`list-page.css`、`task-type-badge.css`；腳本 `sidebar.js`、`annotation-history.js`、`modal-focus.js`、`theme.js`、`analytics.js`、`own-annotation.js`（#1303）、`pages/shared/review-owners.js`（每個審核單位歸哪一位審核員，#1508）、`trial-feedback.js`、`guideline-window.js`（#1343）、`annotation-workspace.demo.js`（人的姓名）、`task-config.data.js`（IAA 門檻，#1480）。`modal.css`、`modal-focus.js` 由指南視窗使用（#1343）；本頁沒有 toast。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/annotation/annotation-list.html?task_id=<任務>` | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`#entryBreadcrumb`，`:583`）、[Badge](../components/badge.md)（本頁 `.badge`，`:188`–`:223`）、[Progress Bar](../components/progress-bar.md)（本頁 `.progress`，`:225`–`:237`、markup `:607`）、[Button](../components/button.md)（`.btn.btn-primary.slim` 快速繼續）、[List Toolbar](../components/list-toolbar.md)（`role="search"`，`:643`）、[Data Table](../components/data-table.md)（`.task-table`，`:666`）、[Status Pill](../components/status-pill.md)（`.status-badge`，`:342`–`:353`）、[Pagination](../components/pagination.md)（`:682`） |
| `#state-empty` | 任務還沒有資料：`#emptyState` 顯示「目前尚無資料。」（`renderEmptyState`，`:2363`） | [Empty State](../components/empty-state.md)（`empty-state-page`，`:679`） |
| `#state-filtered-empty` | 用 `?q=` 或 `?status=` 篩到 0 列：「找不到符合條件的資料。」＋清除篩選（`:2369`–`:2379`） | [Empty State](../components/empty-state.md)、[List Toolbar](../components/list-toolbar.md) |
| `#state-no-task` | 網址不帶 `task_id`、也不帶 `entry=nav`（`renderNotFound`，`:2883`） | [Empty State](../components/empty-state.md)（`empty-state-panel`，`#taskNotFound`，`:619`） |
| `#state-task-not-found` | `task_id` 給一個不存在的代碼 | 同上 |
| `#param-entry-nav` | `?entry=nav` 不帶 `task_id`（`renderTaskPicker`，`:3105`；資料 `listPickableTasks`，`:2974`） | [Card](../components/card.md)（`.list-item`，`#taskPicker`，`:633`）、[Badge](../components/badge.md)、[Progress Bar](../components/progress-bar.md)、[Button](../components/button.md)（`.btn.btn-primary.slim`「進入」） |
| `#param-view-empty` | `?entry=nav&view=empty` 不帶 `task_id` | [Empty State](../components/empty-state.md)（`empty-state-panel`，`#taskPickerEmpty`，`role="status"`，`:634`）、[Button](../components/button.md)（`.btn.btn-secondary`「回儀表板」） |
| `#state-dry-run-feedback` | 以標記員身分開一個試標中的任務（例：`?task_id=T014`）：試標歷史回饋卡 `#dryRunFeedbackCard`（`:617`，`renderDryRunFeedback`，`:2811`） | 標題加一個回合一塊 [Accordion](../components/accordion.md)（`buildFeedbackAccordion`，`:2675`，標頭是原生按鈕，預設收合）；資料由 `trial-feedback.js` 整理（#1343） |
| `#role-reviewer` | `?role=reviewer`：一列是一個審核單位；標記員欄只寫姓名（`personParts`，`annotation-workspace.demo.js`，和工作區共用），搜尋比對這一欄寫的字，姓名後面有短碼時也找得到短碼，不比對帳號（#1480、#1491） | 同 `#state-default` |
| `#role-project-leader` | `?role=project_leader`：角色解析只認標記員與審核員（`:1385`），這個值只改側欄的角色標籤（`:564`） | 同 `#state-default` |
| `#param-run-type` | `?run_type=official_run`；缺值或不認得的值回退成試標 | [Badge](../components/badge.md)（`.badge-dry-run`／`.badge-official`，`:213`–`:220`） |
| `#param-notice-no-actionable-review` | `?notice=no_actionable_review&role=reviewer`（條件在 `:3143`） | [Empty State](../components/empty-state.md)（`empty-state-panel`，`#noActionableNotice`，`:640`）；清單是空的時搬進清單卡片、換掉「目前尚無資料。」（`empty-state-page`，看 `?task_id=T018`），朗讀由 `#noActionableStatus` 負責（#1273） |

**`#state-loading`**：`?view=skeleton` 停在載入中（`buildSkeletonRow`，骨架列欄數與表頭一致，文字欄三條灰條加一條展開控制項的高度，`#loadingStatus` 讀出「載入中」；規格 §空的與找不到 第 1、2 條、Q8，#1211）。與 `task-list` 的 `view=skeleton` 同名。

**#1213 與 #1273 加的示範狀態**（交付包還沒有收）：都用 `sim_*` 或 `view` 參數叫出，不帶參數時畫面不變；作用寫在 [`navigation.mdx` §模擬旗標](../../../docs/prototype/navigation.mdx)。

| 狀態 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| 試標歷史回饋的各種內容 | `?task_id=T014&sim_feedback=people`、`many`、`retake`、`retake_done`、`rejoined`、`relation`（關係跟著實體離開，#1513）；加 `run_type=official_run` 是正式標記的畫面，整塊收合，沒有回饋時不出現（`renderDryRunFeedback`，`:2811`，#1343） | [Accordion](../components/accordion.md)、`.annotator-result-tag`、`.dry-run-feedback-link`（`:462`）、[Button](../components/button.md)（`.btn-secondary.slim`「顯示更多」） |
| 指南視窗 | 上一列的 `people` 打開回合，按理由裡的引用或「查看指南段落」（`open(files, options)`，`guideline-window.js:206`） | [Modal](../components/modal.md)（`#guidelineWindow`，`annotation-list.html:704`），內容同工作區的說明視窗 |
| 很長的摘要與 `id` | `?task_id=T001&sim_long_text=1`（`firstCharacters`，`:1027`） | 同 `#state-default` |
| 指定回合的清單 | `?task_id=T001&sim_rounds=1`（目前是 R2，只列 R2 那一組）；加 `run_type=official_run` 是扣掉兩個回合的剩餘 | 同 `#state-default` |
| ID 欄與摘要退回列號 | `?task_id=T001&sim_row_number=1`（`describeItem`，`:1010`） | 同 `#state-default` |
| 被修改而沒寫理由的回饋 | `?task_id=T014&annotator_id=113450022&sim_feedback_no_reason=1` | 同 `#state-dry-run-feedback` |
| 累計耗時「未知」 | `?task_id=T014&role=reviewer&reviewer_id=reviewer_li&sim_lead_time=unknown` | 同 `#role-reviewer` |
| 同名與刪除的帳號 | `?task_id=T014&role=reviewer&reviewer_id=reviewer_li&sim_people=1`：姓名後面加短碼（#1480） | 同 `#role-reviewer` |
| 尚未送出的樣本很多 | `?task_id=T015&role=reviewer&run_type=official_run&sim_not_submitted=1`：45 筆，先列 20 個入口，「顯示更多」自成一列，按一次再列 20 個，焦點移到新列出的第一個（`renderNotSubmittedNote`，#1480） | [Button](../components/button.md)（`.mini-btn`、`.btn-secondary.slim`） |
| 好幾種輸出類型的 IAA | `?task_id=T013&role=reviewer&sim_iaa_summary=several` 是「IAA 2/3 達標」，`new_cycle` 是「IAA 無法計算」（`demoIaaValue`，`dashboard.assignments.js`，和儀表板同一份，#1480） | 同 `#role-reviewer` |
| 覆蓋率與徽章 | `?task_id=T001&role=reviewer&sim_review=almost` 還有 1 個待審，進度條是 99.9%；`sim_review=finalized` 是單位全部已定稿：`T015` 還有一筆沒人送出，徽章是「進行中」，`T016` 都送出了，是「已完成」（兩個都加 `run_type=official_run`）；`?task_id=T001&role=reviewer&sim_review=half_submitted` 是第 1 筆三位標記員只有兩位送出，徽章是「進行中」（`neededAnnotations`，#1480） | [Progress Bar](../components/progress-bar.md)、[Badge](../components/badge.md) |
| 答案很大、還沒補上 | `?task_id=T014&role=reviewer&reviewer_id=reviewer_li&sim_deferred=1`：第一筆樣本的標記結果是一塊 64px 高的骨架，標記分布統計是三條（`buildDeferredCell`，#1491） | [Skeleton](../components/skeleton.md) |
| 標籤很多的統計 | `?task_id=T002&role=reviewer&sim_many_labels=1`：每一種輸出類型只列次數最多的 10 個，後面接「…」（`fillReviewStats`，#1491） | 同 `#role-reviewer` |
| 標記結果的著色 | `?task_id=T005&role=reviewer&sim_tag_colors=1`：一位標記員的單一維度標了無法判定、多維度偏離，只有前一個標籤不著色（#1480） | `.annotator-result-tag` |
| 沒有標記員身分的入口 | `?task_id=T015&role=reviewer&run_type=official_run&annotator_id=kioleemg12`：說明列的「查看 ofs-05-not-submitted」不轉發 `annotator_id`（`renderNotSubmittedNote`，`:2414`） | [Button](../components/button.md)（`.mini-btn`） |
| 讀取失敗 | `?task_id=T001&view=error`（卡片與清單換成一塊）、`&view=list_error`（只有清單，表頭留著）、`?entry=nav&view=error`（可挑的任務）；按「重試」就成功 | `#loadError`（`:623`）、`#listLoadError`（`:681`）、[Empty State](../components/empty-state.md)（`empty-state-cell`，`renderLoadError`，`:2948`）、[Button](../components/button.md)（`.clear-btn`「重試」） |
| 無權限 | `?task_id=T001&view=denied` | `#deniedScreen`（`:624`，`renderDenied`，`:2961`），版型同 `task-list` 的 `.denied-panel` |
| 從沒發布過的草稿 | `?task_id=T001&sim_draft=new`：和不存在的任務同一個畫面（`isNeverPublished`，`:947`）；`?entry=nav&sim_draft=new` 不列出那個任務 | 同 `#state-task-not-found` |
| 退回草稿、清單是空的 | `?task_id=T001&sim_draft=sent_back`：「快速繼續」停用，原因由讀螢幕讀出 | 同 `#state-empty`；[Button](../components/button.md)（`aria-disabled`，`renderQuickEntry`，`:2573`） |
| 審核員自己還沒送出標記的那幾列 | `?task_id=T001&role=reviewer&sim_own_pending=sent-001`：標記結果與標記分布統計寫「送出後顯示」、不著色，按鈕停用、原因寫在下方；點整列只把焦點移到那顆按鈕（`buildOwnPendingAction`，`:1626`，#1303） | [Button](../components/button.md)（`.mini-btn`，`aria-disabled`）、`.own-pending-text`（`:186`） |
| 只剩自己還沒送出標記的單位 | `?task_id=T001&role=reviewer&sim_own_pending=sent-001,sent-004`，按「快速審核」：不說「沒有待你處理的審核」，只有「先送出自己的標記，才能審核這一筆」（`noActionableLabels`，`:3169`） | 同 `#param-notice-no-actionable-review` |
| 用網址開啟那種單位而被導回來 | `?task_id=T001&role=reviewer&notice=own_annotation_first`：同一句 | 同上 |

標記員的「最後動作」與「最後活動時間」只取他自己的事件，試標（揭露前後）與正式標記都一樣（`buildSampleSummary`，`:2082`，#1303）；要看審核員改過的那一筆，用 `?task_id=T015&run_type=official_run`。

「仲裁」只給裁得了的列（#1513）：爭議中、還有沒裁定的項目，檢視者是啟用中的仲裁者，而且沒有標記過也沒有審過它。已經裁定、等專案負責人的列還在，動作是「編輯」。誰可以裁由 `getUnitRulers()` 回答（規則在 `pages/shared/review-owners.js` 的 `whoRules`），工作區、「快速審核」與負責人裁定問同一份。

處理狀況（`buildSummaryCell`，#1480）：這一筆沒有任何事件時整格空白，不寫 `-`。不歸他的列（可仲裁的、他裁定過的，`?task_id=T014&role=reviewer&reviewer_id=reviewer_chen`）與自己還沒送出標記的列，沒有累計耗時那一行。

審核員的九欄是固定寬（`.task-table.is-reviewer`，#1491）：ID 100、標記員 104、審核狀態 112、完成時間 138、文本摘要至少 160 並拿走其餘的寬度、標記結果 128、標記分布統計 148、處理狀況 132、操作 128，合計 1150px。1440 時剛好放得下，更窄時在表格框內左右捲。

- 審核狀態放不下一行時只在「·」之後換行（`fillStatusBadge`）
- 標記結果的每一種輸出類型是一個標籤，整個標籤合計最多 40 個字元（維護者裁定，#1477）；放不下的字、詞或關係不列，最後一定接「…」。詞與關係一行一個，寫 `文字(類型)`、`主體→客體(關係)`，靠左、左右內距 8px、項目之間 6px（`fillResultLines`）；只有一個值的標籤維持置中
- 標記分布統計在標籤之間換行，`×N` 和名稱最後兩個字不拆開；超過 10 個時「…」後面有只給讀螢幕的「還有其他標籤」（英文 `More labels not shown`）
- 停用的「編輯」是前端共用按鈕停用的灰色（`--color-slate-50` 底、`--color-border` 框、`--color-ink-muted` 字），原因寬 112px

審核員按「快速審核」與儀表板同一套推導（`openNextActionableUnit`，`:2607`）：開下一個他能處理的單位，自己還沒送出標記的那幾筆跳過（`own-annotation.js:39`，由 `findNextActionableReviewUnit` 換掉；儀表板沒有載入這支檔案）；一個都沒有就留在清單，網址補上 `notice`，顯示 `#param-notice-no-actionable-review` 那一段。

**沒帶任務與找不到任務的標題分開**（#423）：`renderNotFound` 依有沒有 `task_id` 選標題（`:2893`）——沒帶是「尚未選擇任務／No task selected」（`noTaskTitle`，`:778`），帶了查不到才是「找不到這個任務」；說明照舊是「未指定任務，請回到儀表板重新選擇任務。」。規格 §路由上下文與回退 第 6 條只要那句說明與回儀表板的入口，沒有規定標題 → `../design-gaps.md` G-48。

可挑的任務清單與它的空狀態是 #610 加的，第十四次重跑收為 `#param-entry-nav`、`#param-view-empty`（`../design-gaps.md` G-61）。

`#state-dry-run-feedback` 原本交付包沒有列（`../design-gaps.md` G-51）（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.badge`（`:188`–`:224`） | 本頁重寫的徽章；`.badge-dry-run`／`.badge-official` 原本寫死 hex，#420 起改用中性 token 與 `--color-accent*`（`:215`–`:224`）→ [Badge](../components/badge.md)、G-02 |
| `.progress`（`:225`–`:237`） | 本頁的進度條，全用 token，但 markup 帶 `aria-hidden="true"`（`:607`），沒有 `role="progressbar"` → [Progress Bar](../components/progress-bar.md) |
| `.status-badge`（`:342`–`:350`） | 與 showcase 的 Status Pill（`components-showcase.html:385`–`:387`）逐字相同，只換了 class 名 → [Status Pill](../components/status-pill.md) |
| `.history-action-badge`（`:404`–`:420`） | 處理狀況的「最後動作」（#1213）。動作對應哪個 modifier 由 `shared/annotation-history.js` 的 `badgeClassFor()` 決定，這裡只放顏色；集合以外的舊動作用中性樣式、不轉大寫。工作區另有一份同名的（`annotation-workspace.html:874`），沒有 `bypassed`、`exception-resolved`、`excluded` 三個顏色 |
| `.mini-btn` | #423 起用正典 `pages/shared/button.css` 的小尺寸 variant，本頁不再重新定義 → G-37 |
| 結果標籤（`:496`–`:498`） | #420 之前全頁 CSS 約 30 個寫死的 hex，結果標籤另有一組暗色 hex；#420 起改用 success／info／error 族（Q3），跟著 token 翻轉，暗色那組已刪，全頁不剩 hex → G-02、G-10 |

兩種角色的列整列可點，但只給滑鼠（`bindRowOpen`，`:1652`）：列不進 Tab 順序，表格的列與欄才讀得出來；鍵盤用那一列的「編輯」「仲裁」連結（`buildRowLink`，`:1616`）。「進入」與有目標的「快速繼續」也是連結，才能開新的瀏覽器分頁（#1273）。

兩種任務卡看卡片自己的寬度，不到 896px 就上下排（`#taskInfoCard, #taskPicker { container-type: inline-size; }`，`:124`，#1273）。

## 業務行為

連回規格 [`04-annotation/01-annotation-list.mdx`](../../../docs/specs/04-annotation/01-annotation-list.mdx)。UXC 落點：UXC-09（`renderEmptyState`，`:2363`–`:2380`）、UXC-11（清單狀態放網址，`syncUrlToListState`，`:1463`）。
