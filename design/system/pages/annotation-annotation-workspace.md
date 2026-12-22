# `annotation/annotation-workspace`

> 批次 `b3-annotation-review` ｜規格 [`docs/specs/04-annotation/02-annotation-workspace.mdx`](../../../docs/specs/04-annotation/02-annotation-workspace.mdx) ｜檔案 `design/prototype/pages/annotation/annotation-workspace.html`（1506 行）＋ `annotation-workspace.config.js`（7812 行）、`annotation-workspace.spans.js`、`annotation-workspace.demo.js`、`task-config.engine.js` ｜交付包 commit `eb9a884`

## 入口

`annotation/annotation-list` 點一列（帶 `task_id`、`sample_id`、`role`、`run_type`，解析在 `annotation-workspace.config.js:7726`–`:7737`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/modal.css`、`sidebar.css`、`button.css`、`empty-state.css`、`content-tabs.css`、`input.css`、`task-management/task-config.css`；腳本 `sidebar.js`、`annotation-history.js`、`modal-focus.js`（`:1235`）、`theme.js`、`analytics.js`、`task-list.data.js`、`task-detail.data.js`、`task-config.data.js`、`task-config.yaml.js`、`task-config.dataset.js`、`task-config.engine.js`（`:1473`）、`annotation-workspace.data.js`、`annotation-workspace.demo.js`（示範的任務目標與操作指引、`sim_state`）、`annotation-workspace.spans.js`（原文的圈選區）、`annotation-workspace.config.js`。

網址沒帶 `sample_id` 就不載入作業區：標記員與審核員導回標記清單，專案負責人導回任務詳情的最終例外池（`sampleId`，`annotation-workspace.config.js:7750`；`buildExceptionPoolUrl`，`:1819`）。專案負責人的麵包屑第 2 層連到同一處。

本頁在 `:root` 定義 `--navbar-mobile-height` 與 `--navbar-mobile-top-height`（`annotation-workspace.html:24`–`:25`），窄螢幕時麵包屑在品牌列之下、抽屜在底部導覽之上（#1286）→ `../design-gaps.md` G-24。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#role-annotator` | 不給 `role`，或給不認得的值（預設） | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`nav#entryBreadcrumb`，`:1340`）、[Progress Bar](../components/progress-bar.md)（本頁 `.progress-track`，`:335`–`:346`、markup `:1365`）、[Card](../components/card.md)（`.content-card`，外框在 `pages/shared/card.css:8`–`:16`，本頁 `annotation-workspace.html:273` 只留 G-41 註解）、[Input](../components/input.md)（「無法判定」理由，`.input`，`annotation-workspace.config.js:800`–`:832`）、[Button](../components/button.md)、[Toast](../components/toast.md)（`#toast`，`annotation-workspace.html:1460`） |
| `#role-reviewer` | `?role=reviewer` | 同上，加 [Review Status Track](../components/review-status-track.md)（`.review-track`，CSS `:473`–`:494`，算繪 `annotation-workspace.config.js:6216`）、[Tooltip](../components/tooltip.md)（審核單位脈絡橫幅的審核說明，`:4411`–`:4445`）、[Input](../components/input.md)（`.input-textarea`，審核理由） |
| `#tab-guideline` | 右欄預設分頁「說明與檔案」 | [Content Tabs](../components/content-tabs.md)（`.admin-tabs.admin-tabs--panel`，`:1418`–`:1419`） |
| `#tab-history` | 切到「操作紀錄」（`renderHistoryPanel`，`annotation-workspace.config.js:2590`） | [Content Tabs](../components/content-tabs.md)、[Empty State](../components/empty-state.md)（沒有紀錄時 `empty-state-compact`，`:2607`） |
| `#modal-guideline-gate` | 任務要求先讀說明且這個帳號尚未確認（`setupGuidelineModal`，`annotation-workspace.config.js:7539`；markup `wsGuidelineModal`，`annotation-workspace.html:1260`） | [Modal](../components/modal.md)、[Button](../components/button.md)（`.btn.btn-cta` 確認、`.btn.btn-secondary` 返回標記清單，#423） |
| `#modal-guideline-image` | 右欄點圖片檔（`:1273`） | [Modal](../components/modal.md) |
| `#modal-guideline-pdf` | 右欄點 PDF 檔（`:1288`） | [Modal](../components/modal.md) |
| `#modal-guideline-md` | 右欄點 Markdown 檔（`:1304`） | [Modal](../components/modal.md) |
| `#modal-mobile-drawer` | 視窗窄到 767px 以下，點右欄抽屜的把手（`#wsMobileDrawer`，`:1445`；`setupMobileDrawer`，`annotation-workspace.config.js:7491`–`:7505`） | 本頁的抽屜 `.mobile-drawer`（`annotation-workspace.html:1024`–`:1079`），貼在底部導覽的上緣、最高半個畫面，不是對話框；收合時內容是 `visibility: hidden`，Tab 走不進去 |
| `#state-review-decision` | 審核員選「通過／修正／無法裁決」（`.rv-choice-group`，`annotation-workspace.config.js:4082`–`:4128`） | [Button](../components/button.md)（正典 `.mini-btn` ＋本頁的 `mini-btn-active-*` 選中狀態，`aria-pressed`）、[Review Status Track](../components/review-status-track.md) |
| `#state-arbitration` | 審核單位處於爭議待裁決（`renderArbitrationCard`，`annotation-workspace.config.js:5320`；呼叫點 `:6555`） | [Card](../components/card.md)、[Button](../components/button.md)（`.mini-btn`） |
| `#state-exception-pool` | `?role=project_leader`：選處置後按「確認處置」（`renderExceptionPoolScreen`，`annotation-workspace.config.js:5788`；`renderWorkspace` 的分支 `:2005`） | [Card](../components/card.md)、本頁 inline 樣式的理由輸入框 `reasonInput`（`:5626`–`:5634`）→ G-04 |
| `#state-submitted-next` | 還有未完成的樣本時按「送出標記」：通知成功（`annotation-workspace.config.js:3562`），留在本頁跳到下一筆（`findNextPendingUnit`，`:3573`）；沒有下一筆才回清單（`buildListReturnUrl`，`:3577`） | [Toast](../components/toast.md) |
| `#modal-review-flow` | 先以標記員身分送出一筆，再以 `?role=reviewer` 開同一筆，點審核單位橫幅的「流程與目前狀態」（`wsReviewFlowDrawer`，`:1325`，`annotation-workspace.config.js:6391` 起） | [Modal](../components/modal.md)（`.modal-overlay.rv-flow-overlay`，`role="dialog"`／`aria-modal`；關閉鈕的名稱是「關閉流程與目前狀態」）、[Review Status Track](../components/review-status-track.md)（`buildReviewStatusTrack`，`annotation-workspace.config.js:6463`） |
| `#toast-saved` | 以標記員身分作答後按「儲存草稿」（`#wsSaveBtn`） | [Toast](../components/toast.md)（`showToast`，分級存續時間 `annotation-workspace.config.js:516`–`:534`） |

右欄「任務說明」依序是任務名稱、「任務目標」、「操作指引」，後兩段是任務自己帶的內容，沒有設就只顯示名稱（`T018`）（`renderTaskBrief`，`annotation-workspace.config.js:7360`）。交付包仍把 `#state-task-goal-and-instruction` 列為無法重現，下次重跑時收為可重現的視圖。

下面幾個狀態平常走不到，由網址的 `sim_state` 帶出（`SIM_STATES`，`annotation-workspace.demo.js:192`；值域見 [`navigation.mdx`](../../../docs/prototype/navigation.mdx) §模擬旗標），交付包還沒有列：

| 狀態 | 畫面 |
| :--- | :--- |
| 任務設定不完整 | 中欄只有一則錯誤（`renderTaskIncomplete`，`annotation-workspace.config.js:1994`），按「送出標記」不會送出 |
| 說明檔案打不開 | 錯誤通知寫檔名與追蹤碼，不自動消失（`reportBrokenGuideline`，`annotation-workspace.config.js:7353`） |
| 項目對缺一段內容 | 題目的位置改成錯誤訊息，按「送出標記」不會送出 |
| 預填分數超出範圍 | 滑桿停在中點、標「尚未評分」，下方寫明原本的分數（`seedScores`，`annotation-workspace.config.js:859`） |
| 預標記沒有帶入 | 原文下方一則錯誤，一筆一句，不擋送出（`takePrefilledSpans`，`annotation-workspace.spans.js:158`） |
| 草稿的位置不合法 | 按「送出標記」後，區塊下方寫明是第幾筆（`invalidSpanText`，`annotation-workspace.spans.js:642`）；項目對寫出是哪一段 |
| 別的分頁先存了 | 儲存與送出都不寫入，錯誤通知請他重新載入（`hasNewerStoredVersion`，`annotation-workspace.config.js:3411`） |
| 爭議中的多個項目 | 仲裁版面逐項列出；審核員選「無法裁決」的輸出類型整個是一項（`renderArbitrationCard`） |
| 改判時出現仲裁票 | 退回唯讀摘要，寫明不能再修改（`hasArbitrationVote`，`annotation-workspace.config.js:6032`） |
| 自訂答案的範圍 | 確認之前列出會一併收尾與被取代的項目（`siblingItems`，`annotation-workspace.config.js:5528`）；已有一項排除時不提供 |
| 處置之前單位有變動 | 整批不寫入，請他重新載入（`dispositionVersion`，`annotation-workspace.config.js:5543`） |

`#modal-review-flow` 與 `#toast-saved` 原本交付包沒有列（`../design-gaps.md` G-51）（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| 三欄與兩欄的排法 | 看工作區自己的寬度（`.workspace-frame` 是 `container: workspace`，`annotation-workspace.html:82`）：992px 以上三欄；不到時清單在左上、說明在左下、題目在右（`:793`），不到 640px 時左欄再縮成 200px（`:813`）。視窗 767px 以下只有題目 |
| 導覽列 `.sample-nav`（`:297`） | 停在題目區最上面；「下一筆」右邊是收合說明的圓鈕（`#wsGuidelineCollapseBtn`，`:1373`），箭頭指向說明要去的方向，名稱跟著開合與語言換（`labelGuidelineCollapse`，`annotation-workspace.config.js:7429`）。工作區不到 640px 時，審核員與專案負責人的進度文字換到第二列 |
| 左欄清單 `.sample-item` | 導覽區裡的編號清單與連結（`buildSampleRow`，`annotation-workspace.config.js:3067`），整份一個 Tab 停留點；上下方向鍵、Home、End 移動（`setupSampleListKeys`，`:3117`），Enter 才換筆，換筆後焦點留在那一列（`renderSampleList`，`:3100`）。三種角色共用 |
| `.content-card` | `pages/shared/card.css` 的別名，本頁不再重寫（#423）→ [Card](../components/card.md)、G-41 |
| `.review-track*`（`:473`–`:494`） | 自稱「CSS verbatim」，核對後 11 條規則與 `components-showcase.html:659`–`:723` 逐字相同 → [Review Status Track](../components/review-status-track.md) |
| `.mini-btn-active-approve`／`-modify`／`-bypass`、`.rv-choice-group` | 審核三向決策的選中狀態，疊在正典 `pages/shared/button.css` 的 `.mini-btn` 上；#423 起本頁不再重寫 `.mini-btn` 本體與 `-danger` → G-37 |
| `.progress-track`／`.progress-fill`（`:335`–`:346`） | 與 Progress Bar 同尺寸同 token，只換了 class 名 |
| `.toast*`（`:1110`–`:1154`） | [Toast](../components/toast.md)：分級存續時間照 UXC-07（`TOAST_DURATIONS`，`annotation-workspace.config.js:516`–`:534`） |
| 作答控制項 | `task-config.engine.js` 的 `renderOutputPreview`（`task-config.engine.js:3685`）畫按鈕（例如 `renderSingleLabelPreview`）。#420 之前用 inline 樣式並寫死三個色值（原文見 G-50）；#420 起改套 `task-config.css` 的 `.chip` 一族，標籤自己的顏色經 `--chip-color` 傳入，引擎已沒有 hex。它仍不屬正典的 [Chip](../components/chip.md) → G-50 |
| 原文的圈選區 `.ws-span-area`（`:1220`） | 序列標記、實體辨識、關係識別共用（`buildSourceArea`，`annotation-workspace.spans.js:367`）。單筆一塊；項目對上下兩塊，各帶項目對名稱，拖曳跨到另一塊不建立範圍。凍結的「新增任務」用引擎原本的版本，所以工作區的規則不寫在引擎裡 |
| `.ws-alert`（`:1201`） | 作答控制項的錯誤，token 同 [Alert Banner](../components/alert-banner.md) |
| `.ws-unscored`（`:1217`） | 還沒評分的滑桿，數值標籤右邊的「尚未評分」小標；動過滑桿或數字輸入框就消失 |
| `.rv-trace-row`（`annotation-workspace.html:579`） | 定稿卡的微型衝突歷程：每個曾衝突的項目一條責任鏈，停留或聚焦時展開帳號與時間（`buildConflictTrace`，`annotation-workspace.config.js:5285`） |
| 操作紀錄 | 仲裁事件的角色寫「仲裁者」；可以附理由的動作留白時寫「未填寫理由」；算不出耗時寫「未知」；專案負責人處置例外時看得到這一筆全部標記員的事件（`historyTrail`，`annotation-workspace.config.js:2565`） |
| 標記區塊的順序 | 照任務設定的輸出類型清單排，整合區塊沒有例外（`orderOutputBlocks`，`annotation-workspace.config.js:662`） |
| 結果標籤（`:637`–`:639`）、`.sample-item.active` 與它的半透明主色框線（`:144`、`:914`、`:937`，原本寫死 rgba，原文見 G-10） | 結果標籤 #420 起改用 success／info／error 族（Q3），與 `annotation-list` 仍各寫一份；rgba 不在 #420 範圍，#442 起改成 `color-mix(in srgb, var(--color-primary) 20%, transparent)` → G-02、G-10 |

五個對話框全部接了 `modal-focus.js`：圖片（`annotation-workspace.config.js:7052`）、PDF（`:7076`）、Markdown（`:7241`）、審核流程抽屜（`:6411`）、指引閘門（`:7602`），右欄抽屜由原生按鈕與 `aria-expanded` 控制 → G-23、G-43 在本頁不成立。但：

- 指引閘門原本把 `onClose` 設成 `hideGuidelineModal`，按 Esc 就能不確認直接開始；#423 改成空函式（`annotation-workspace.config.js:7604`），Esc 不關，另加「返回標記清單」鈕（`:7629`，走 `buildListReturnUrl`、不寫確認紀錄）；開啟時初始焦點在確認鈕 `confirmBtn`（`:7608`）→ G-46
- 審核流程抽屜的關閉鈕（`:1329`）有 `aria-label`「關閉流程與目前狀態」，跟著語言切換（`flowDrawerCloseAria`）；G-49 在本頁已修正（#422）
- 分頁按鈕沒有 `tablist`／`tab`／`aria-selected`，只能點（`setupGuidelineTabs`，`annotation-workspace.config.js:7436`–`:7454`）→ G-22

送出被擋時，未完成的輸出區塊加上 `data-error="true"`、一行錯誤文字「這一項還沒作答，完成後才能送出／Answer this item before submitting」（`.ws-output-error`，以 `aria-describedby` 綁到區塊），焦點捲到第一個未完成區塊（`markPanelError`，`annotation-workspace.config.js:3312`；`handleSubmit`，`:3506`）。框線是 `annotation-workspace.html:1188` 的 2px `--color-error` outline；輸出類型自己的錯誤（範圍超出原文、字數超過上限、預填分數不合法）改寫成各自的句子（`outputProblem`，`annotation-workspace.config.js:3299`）。區塊重繪時錯誤態一併清掉（`patchedRenderOutputPreview`）→ G-47（#423 修正）。

## 業務行為

連回規格 [`04-annotation/02-annotation-workspace.mdx`](../../../docs/specs/04-annotation/02-annotation-workspace.mdx)。UXC 落點：UXC-03（`annotation-workspace.config.js:2313`–`:2342`）、UXC-04 與 UXC-05（`:800`–`:832`、`:3514`–`:3536`）、UXC-06（提交的 `submitBusy`）、UXC-07（`:516`–`:534`）。鍵盤快捷鍵：審核鍵 a／b（`setupReviewShortcuts`，`:4175`）、Ctrl／Cmd＋S、Ctrl／Cmd＋Enter、Alt＋←／→（`setupActionShortcuts`，`:4199`）。
