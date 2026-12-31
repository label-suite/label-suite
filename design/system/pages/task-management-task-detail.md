# `task-management/task-detail`

> 批次 `b2-admin-dashboard-task` ｜規格 [`docs/specs/03-task-management/03-task-detail.mdx`](../../../docs/specs/03-task-management/03-task-detail.mdx) ｜檔案 `design/prototype/pages/task-management/task-detail.html`（12725 行）＋ `task-detail.panels/` 六個 partial、`task-config.css`、`task-config.engine.js` ｜交付包 commit `eb9a884`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

`task-management/task-list` 點任務名稱。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/modal.css`、`sidebar.css`、`button.css`、`empty-state.css`、`content-tabs.css`、`metric.css`、`task-config.css`；腳本 `sidebar.js`、`modal-focus.js`、`span-tagging-export.js`、`task-config.engine.js`、`own-annotation.js`、`annotation-workspace.demo.js`（同名時的短碼與示範單位，#1513）、`task-detail.config.js`、`task-detail.labeling.js`（#1304）、`task-detail.dataset.js` 與 `task-detail.dataset.css`（#1409）、`task-detail.next-step.js` 與 `task-detail.next-step.css`（#1413）、`pages/shared/review-owners.js`（#1499、#1508）、`pages/shared/list-controls.js` 與 `pages/shared/list-controls.css`（#1368）、`task-detail.list-controls.js`（#1432） 等。六個分頁的內容由 `fetchPanelPartial` 從 `task-detail.panels/*.html` 載入（`:5290`–`:5353`）。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#tab-overview` | `?tab=overview`（預設） | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`:2056`–`:2061`）、[Content Tabs](../components/content-tabs.md)（`.admin-tabs`，`:2067`–`:2079`）、[Card](../components/card.md)（本頁的 `.panel`，`:124`）、[Metric](../components/metric.md)（`overview.html`，4 處）、[Badge](../components/badge.md)（`task-detail.html:144`–`:165`） |
| `#tab-member-management` | `?tab=member-management` | [Data Table](../components/data-table.md)（`.member-table`，`member-management.html:19`、`:63`、`:116`）、[List Toolbar](../components/list-toolbar.md)（只有手機的排序按鈕，`member-management.html:60`）、[Pagination](../components/pagination.md)、[Modal](../components/modal.md)（`memberAction`，`task-detail.html:2292`） |
| `#tab-annotation-progress` | `?tab=annotation-progress` | [Metric](../components/metric.md)（6 處）、[Data Table](../components/data-table.md)（`annotation-progress.html:34`、`:75`、`:135`、`:182`）、[List Toolbar](../components/list-toolbar.md)（只有手機的排序按鈕，`:72`）、[Pagination](../components/pagination.md)（`:48`、`:195`）、[Empty State](../components/empty-state.md)（`empty-state-panel`，`:97`）、[Modal](../components/modal.md)（`excludeAssignment`，`task-detail.html:2273`） |
| `#tab-annotation-results` | `?tab=annotation-results` | [List Toolbar](../components/list-toolbar.md)（篩選按鈕，`annotation-results.html:6`）、[Data Table](../components/data-table.md)（`annotation-results.html:20`、`:67`）、[Pagination](../components/pagination.md)（`:35`、`:84`）、[Empty State](../components/empty-state.md)（`:140`）、[Modal](../components/modal.md)（`arExportModal`，`:107`） |
| `#tab-work-log` | `?tab=work-log` | [List Toolbar](../components/list-toolbar.md)（篩選按鈕，日期區間是月曆，`work-log.html:5`）、[Data Table](../components/data-table.md)（`:23`）、[Metric](../components/metric.md)（4 處）、[Empty State](../components/empty-state.md)（`:73`） |
| `#tab-settings` | `?tab=settings` | [Toggle Switch](../components/toggle-switch.md)（`settings.html:297`、`:376`）、[Tooltip](../components/tooltip.md)（`:350`–`:352`）、[Chip](../components/chip.md)（`:91`、`:95`）、[Accordion](../components/accordion.md)、[Color Dot](../components/color-dot.md)、[Modal](../components/modal.md)（`settingsLeave`，`task-detail.html:2163`） |
| `#param-section-basic` | `?tab=settings&section=basic`（預設；`SETTINGS_SECTIONS`，`:5647`） | 同 `#tab-settings` |
| `#param-section-labeling` | `?tab=settings&section=labeling` | 同上，加 [Modal](../components/modal.md)（`taxonomyDelete`，`:2139`；`datasetPreview`，`:2122`） |
| `#param-section-sampling` | `?tab=settings&section=sampling` | 同 `#tab-settings` |
| `#param-section-review` | `?tab=settings&section=review` | 同 `#tab-settings` |
| `#param-section-guideline` | `?tab=settings&section=guideline` | 同 `#tab-settings` |
| `#param-status` | `?status=<任務狀態>`：狀態轉換與回合表跟著變。好幾種輸出類型看 `?task_id=T019`；規格 03-03 §每一種輸出類型的 IAA 怎麼寫 那張表的每一種情況用 `?task_id=T019&sim_iaa=<鍵>` 重現，鍵在 `task-detail.data.js` 的 `IAA_CASES` | [Badge](../components/badge.md)、[Modal](../components/modal.md)（`risk`，`:2150`；`backToDraft`，`:2224`；`trialRoundRevision`，`:2243`） |
| `#role-project-leader` | `?task_role=project_leader` | 同 `#tab-overview`，操作最多 |
| `#role-reviewer` | `?task_role=reviewer` | 同 `#tab-overview`，操作減少 |
| `#role-annotator` | `?task_role=annotator`，或不給、給錯值（fail closed，`:5882`） | **不算繪**，直接導到 `task-list.html?unauthorized=annotator`（`:5915`），看到的是 `task-management/task-list#param-unauthorized` |
| `#sim-403` | `?sim_403=1`（`:5898`） | `taskForbidden` 面板（`:2113`–`:2117`） |
| `#state-loading` | 開任何一個找得到的任務：`showOverviewWithSkeleton()` 先顯示 `#loadingSkeleton` 約 560ms | [Skeleton](../components/skeleton.md)（`.skeleton-stack`／`.skeleton-card`／`.skeleton-line`，`:2081`–`:2094`） |
| `#state-task-not-found` | `?task_id=` 給一個不存在的代碼（例：`NOPE`） | [Card](../components/card.md)（`taskNotFound` 是 `.panel`，`:2098`，`role="alert"`）、[Button](../components/button.md)（`.mini-btn.mini-btn-primary` 回任務清單，`:2101`） |
| `#state-panel-load-failed` | 讓某一個 partial 請求失敗：只有那個分頁留佔位與重試，其他照常（`:5235`–`:5297`） | `.panel` ＋ [Button](../components/button.md)（`.mini-btn`） |

`#state-loading` 與 `#state-task-not-found` 原本交付包沒有列（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。操作結果的通知（`showToast`，`:15166`）也沒有對應視圖 → [Toast](../components/toast.md)。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.mini-btn` | #423 起用正典 `pages/shared/button.css` 的小尺寸 variant，本頁不再重新定義 → G-37 |
| `.panel`（`:123`） | 容器在 `pages/shared/card.css`，和 `dashboard` 共用；本頁只加 `margin-bottom`（#423）→ [Card](../components/card.md)、G-41 |
| `.toggle-switch` | 用 `task-config.css` 的正典版（40×22、開啟色 `--color-primary`）；本頁的重新定義（42×24、`--color-cta`）已於 #423 刪除 → G-42 |
| `.skeleton-*`（`:89`–`:111`） | [Skeleton](../components/skeleton.md)：與 showcase 的 pulse 變體逐字相同（`components-showcase.html:439` 起）；其後的 `.admin-tabs-skeleton`（`task-detail.html:112`–`:121`）是本頁專用的分頁列骨架（#763 W5），不屬逐字複製 |
| `.toast*` | [Toast](../components/toast.md)：#423 起 `showToast` 依 `TOAST_DURATIONS`（`:15160`）分級，error 只能手動關 → G-39 |
| `.breadcrumb`（`:49`–`:51`） | 本頁一行式的版本 |

**#1304 與 #1311 加的示範狀態**（交付包還沒有收）：都用 `sim_*` 參數叫出，不帶參數時畫面不變；作用寫在 [`navigation.mdx` §模擬旗標](../../../docs/prototype/navigation.mdx)。

| 狀態 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| 匯出記錄表的每一種狀態 | `?task_id=T014&task_role=project_leader&tab=annotation-results&status=completed`（`DEFAULT_EXPORT_HISTORY`，`:3994`）：處理中（筆數「—」，「下載」停用）、匯出失敗兩筆（處理中出錯、超過 1 GB）、可以下載、被撤銷、來源已刪除、驗證未通過、31 天前又被撤銷（只說撤銷）、已過期。除了處理中，按「下載」看各自的原因（`getArExportRefusal`，`:14913`，#1348）；「處理中」的「下載」是 `disabled`，按不動，「檔案還在處理中，目前無法下載」只給繞過頁面要求下載的人（S442）；「已過期」只用 `aria-disabled`，按了仍說得出原因 | [Data Table](../components/data-table.md)、[Badge](../components/badge.md)、[Toast](../components/toast.md) |
| 還沒接受的邀請 | `?task_id=T014&task_role=project_leader&tab=member-management&sim_invites=1`：最後兩列是「邀請中」與「邀請已過期」，姓名欄是受邀的 Email，接受之後才是姓名（`getMemberDisplayName`，`:9739`，#1348），操作是「移除」與「重寄邀請」（`buildResendButton`，`:9800`；過期由寄出時間算，`isInviteExpired`，`:9732`）。加 `sim_resend=error`、`accepted`、`removed` 看重寄的三種例外，加 `sim_no_mail=1` 看停用與原因。按「移除」先確認，兩種狀態同一句（`memberActionRemoveInviteTpl`，`task-detail.html:3008`、`:3787`；`buildMemberAction` 在 `member.status === 'invited'` 時換上，`:10626`，#1343）：「要移除寄給 {email} 的{角色}邀請嗎？移除之後，信裡的連結就不能再用來加入這個任務。」，英文 `Remove the {role} invitation sent to {email}? The link in the email will no longer let them join this task.` | [Button](../components/button.md)（`.mini-btn`，停用時 `aria-disabled`）、[Badge](../components/badge.md)、[Modal](../components/modal.md)（`#memberActionModal`）、[Toast](../components/toast.md) |
| 固定開啟的「允許無法判定」 | `?task_id=T010&task_role=project_leader&tab=settings&sim_bypass_off=1`，「標記設定」按「編輯」：序列標註、實體辨識、關係識別的開關是開的、不能操作，下方寫原因（`isAlwaysBypass`，`task-detail.labeling.js:13`）；「套用」的內容關掉它時照樣套用，警告提示先寫「已套用」那一句，下一行寫出是哪幾種（`describeKeptBypass`，`task-detail.labeling.js:41`） | [Toggle Switch](../components/toggle-switch.md)、[Toast](../components/toast.md) |
| 輸出欄位少一筆 | `?task_id=T007&task_role=project_leader&tab=settings&sim_prefill=missing`：「基本資料」的欄位下方寫覆蓋率與「不會用來預填」，「標記設定」的預覽不預填；`sim_prefill=empty` 是空的清單，算有值（`countWithoutValue`，`task-detail.labeling.js:52`） | 欄位預覽的說明（`task-config.css` 的 `.inline-preview-field-note`） |
| 自己還沒送出的那一筆 | `?task_id=T014&task_role=project_leader&tab=annotation-results&sim_own_pending=dry-02-one-divergent` 展開那一筆：分布統計與其他人的標記值寫「送出後顯示」，沒有審核歷程，上方一句說明；自己的草稿看得到、不著色（`hideOthersAnswers`，`:13278`；分數看 `task_id=T005&status=dry_run_in_progress&sim_own_pending=VA-004`）。「標記進度」的成員細項相同 | `.own-pending-text`（`:998`）、`.own-pending-note`（`:1003`） |
| 成員進度表的審核員 | `?task_id=T014&task_role=project_leader&tab=annotation-progress`：已完成、待完成、總數與進度條算選中那一回合的審核單位，沒有單位時是 0；平均速度「未知」，最後送出時間、品質旗標與操作是 `—`，沒有「查看細項」。表頭排序和標記員一起排，平均速度分開。已停用或已移除的審核員審過才列，姓名後面接徽章；他手上待審的交給手上待審最少的人，照規格 04-02 §審核指派（`pages/shared/review-owners.js`；`getReviewerProgress`，`renderMemberProgressTable`，#1499） | [Data Table](../components/data-table.md) |
| 成員管理的審核負荷 | `?task_id=T014&task_role=project_leader&tab=member-management`：每位審核員在目前週期所有回合的審核單位，歸誰和成員進度表、標記工作區用同一份規則（`traceRunReviews`、`refreshReviewWorkload`，#1508）。停用或移除一位，只有他手上待審的交出去，已送出的審核仍算他的；沒有人接手才算「未指派」。在成員管理加入審核員，發布後加入的排在最後，只接沒有人接手的，成員進度表也有他那一列。這些異動記在瀏覽器的任務資料裡，重新整理後仍在。已結束的回合沒有待審，爭議池與例外池也是空的（`getRunReviewPools`）。原型沒有做的：移除後重新加入的人在原型裡是新的代碼（例如 `user_alex_2`），看不到自己以前審過的單位，產品照規格 04-02 §審核指派第 9 條要看得到、不能改判；平台帳號停用的人仍會分到新的單位（第 2 條）；交出去的單位，原本的決策草稿沒有失效（第 7 條）；新加入的審核員要在工作區的網址帶 `reviewer_id` 才能用他的身分看 | [Data Table](../components/data-table.md) |
| 負責人裁定（#1513、#1548） | 沒有仲裁者可以裁的單位才列出：沒有啟用中的仲裁者（`?task_id=T014&task_role=project_leader&tab=annotation-progress&sim_no_arbiter=1`、`&sim_arbiter=account_disabled`、`account_deleted`），或仲裁者都標記過或審過它（`&sim_arbiter_annotated=113450022`）。一次打開一個單位，其他各收成一列（`{n} 項待裁定`、選過的再寫 `已選 {m} 項`）；打開的由上而下是審核員、原文的框（桌機 5.5 行、手機 9.5 行）、每一項的審核員理由、理由欄與三個選項、一顆「確認裁定」。人寫姓名（同名時都加短碼、帳號已刪除的寫「已刪除的使用者」加短碼，最終例外池相同：`sim_people=1`、`deleted`）、審核員的理由與「不標這一項」；沒有選完、合不起來都擋下，關係會一起離開時先說（`buildLeaderUnit`；`?task_id=T010&task_role=project_leader&tab=annotation-progress&status=official_run_in_progress&sim_leader_units=1`，試標用 `status=dry_run_in_progress`）。還沒確認的留在這一頁，換分頁不問，關閉工作頁籤用 `#rulingCloseModal` 只問一次（`guardWorkspaceClose`）。和最終例外池各自分頁（`takeBlockPage`，`sim_leader_units=many`）、各自重試（`renderBlockError`，`sim_progress_error`）；確認時別人先動過的幾種用 `sim_leader_event` 看 | [Input](../components/input.md)、[Button](../components/button.md)（`.mini-btn`）、[Modal](../components/modal.md) |
| 自己還沒送出，不能裁定或處置例外 | 負責人裁定：`?task_id=T014&task_role=project_leader&tab=annotation-progress&sim_no_arbiter=1&sim_own_pending=dry-02-one-divergent`；最終例外池：`?task_id=T016&task_role=project_leader&tab=annotation-progress&sim_own_pending=ofm-05-final-exception`。答案與理由寫「送出後顯示」，按鈕停用、原因在旁邊，數字不變（`buildOwnPendingAction`，`:13245`） | [Button](../components/button.md)（`.mini-btn`，`aria-disabled`） |
| 新檔案的欄位分類與個資審查（#1409） | `?task_id=T011&task_role=project_leader&tab=settings&sim_new_files=1`，「基本資料」按「編輯」：欄位預覽下方多一塊「欄位分類」，只列新檔案；`sim_new_files=2` 多「把這份分類套用到其他檔案」。已匯入的檔案是灰底、寫「已匯入」，新檔案是綠底、寫「新檔案」。沒做完按「儲存」，焦點到第一個有問題的控制項（`task-detail.dataset.js`） | 欄位預覽的表格與型別標記（`task-config.css` 的 `.inline-preview-table`、`.inline-preview-type-badge`）、[Button](../components/button.md)（`.mini-btn`）、[Modal](../components/modal.md) |
| 上傳中 | `?task_id=T011&task_role=project_leader&tab=settings&sim_new_files=1&sim_upload_wait=1`，分類與審查做完後儲存：標題列下方寫等待說明，桌面靠右、手機靠左，表單與「取消」不能操作 | `.dataset-upload-note` |
| 還沒有資料集的草稿 | `?task_id=T011&task_role=project_leader&tab=settings&sim_no_dataset=1`，按「編輯」：上傳區上方一則提示；沒有選檔案就儲存，上傳區的框變錯誤色 | `.dsc-alert.is-info` |
| 測試集缺答案，不能發布 | `?task_id=T001&task_role=project_leader&tab=overview&sim_missing_answers=60`，按「新增試標回合 R1」：「下一步」卡片的按鈕之下、條件清單之上列出前 50 筆；`annotator` 只寫總筆數 | `.dsc-alert.is-error` |
| 只有 1 位標記員（#1405） | 抽樣設定：`?task_id=T001&task_role=project_leader&tab=settings&section=sampling&sim_min_annotators=1`，數字下方寫說明；按「編輯」，值是 1 時輸入框下方也有，改成別的就收起。「下一步」卡片的提醒列：草稿 `?task_id=T001&task_role=project_leader&sim_min_annotators=1&sim_annotators=1`，等待 IAA 確認 `?task_id=T019&task_role=project_leader&sim_min_annotators=1&sim_annotators=1&sim_iaa=one-annotator`（`isSingleAnnotatorRound`，`task-detail.config.js`） | 一般說明的 `.field-hint` |
| 未滿足的條件帶你去處理（#1413） | 「下一步」卡片（`nextStepLinkHtml`，`task-detail.next-step.js`）。草稿 `?task_role=project_leader&task_id=T001`：加 `sim_no_dataset=1` 或 `sim_missing_answers=60` 到基本資料，`sim_sampling=all` 到抽樣設定，`sim_annotators=1` 或 `sim_reviewers=none` 到成員管理，`sim_reviewers=unselected` 或 `arbiters` 到審核設定。等待 IAA 確認 `?task_role=project_leader&task_id=T019`：缺人一律到成員管理，`sim_reviewers=unselected` 多一句要移除後重新加入。試標中 `T014`、`T001&status=dry_run_in_progress`（未指派）、正式標記中 `T016` 到標記進度。沒有連結：`T019` 加 `sim_iaa=computing`、`sim_iaa=compute-failed`、`sim_sampling=all`。審核員看不到清單，也沒有連結。640px 以下連結換到下一行 | `.next-step-go` |

十一個 modal 都接了 `modal-focus.js`：`backToDraft`（`:7007`）、`settingsLeave`（`:9989`）、`publishConfirm`（`:7492`）、`saveImpact`（`:8079`）、`memberAction`（`:10658`）、`excludeAssignment`（`:11833`）、`arExport`（`:14837`）、`risk`（`:15208`）、`trialRoundRevision`（`:15261`），`taxonomyDelete` 與 `datasetPreview` 由 `task-config.engine.js:6216`、`:6143` 接上 → G-43。

## 業務行為

連回規格 [`03-task-management/03-task-detail.mdx`](../../../docs/specs/03-task-management/03-task-detail.mdx)。

標記進度與標記結果的數字都從 `loadTaskRuns()` 算。原型只能操作一位標記員，所以他在標記工作區交了一筆，這兩個分頁就當作每一位標記員都交了那一筆（`buildRun()`），流程才走得到回合結束與 IAA：**這是示範的簡化，不是規則**，實作要逐人計算。

#698 讓設定各區段的儲存與成員異動寫進 `localStorage`，重新整理後還在：共用紀錄 `labelsuite.trialRunState`（`persistTaskState()`，`:5984`）、審核員說明另存 `labelsuite.taskReviewerGuidelineEdits`（`REVIEWER_ONLY_EDITS_KEY`，`:6107`）。**沒有新增或改動任何畫面元素**，19 個視圖與它們用到的元件都不變；但看過某個視圖之後若儲存過設定，再開同一個任務會看到儲存後的值，要重現交付包的預設內容得先清掉那兩個鍵。
