# `dataset/dataset-analysis-detail`

> 批次 `b4-dataset-sweep` ｜規格 [`docs/specs/05-dataset/02-analysis-detail.mdx`](../../../docs/specs/05-dataset/02-analysis-detail.mdx) ｜檔案 `design/prototype/pages/dataset/dataset-analysis-detail.html`（2608 行）、`dataset-analysis-detail.stats.js`（多標籤與多維度的統計圖）、`dataset-analysis-detail.iaa.js`（逐型 IAA 報告）＋ `dataset-analysis-detail.partials/` 十六個 partial（`quality-*` 八個、`stats-*` 八個）｜交付包 commit `b16b294`（第十三次重跑後重驗，#608）；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

`dataset/dataset-analysis-list` 點一列（帶 `task_id`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（`:10`，#438 補上，實體色點的 `--data-entity-N` 才有值）、`pages/shared/sidebar.css`、`button.css`（`:12`）、`card.css`（`:13`）、`empty-state.css`（`:14`）、`content-tabs.css`（`:15`）、`metric.css`（`:16`）；腳本 `sidebar.js`（`:249`）、`theme.js`、`analytics.js`，以及任務管理與標記的資料腳本 `*.data.js`（`:437`–`:440`）與 `dataset-analysis-detail.stats.js`（`:441`）、`dataset-analysis-detail.iaa.js`（`:442`）。**沒有任何 modal**。本頁在 `<style>` 定義了 `--navbar-mobile-height`／`--navbar-mobile-top-height`（`:25`），G-24 在本頁不成立。

兩個分頁的型別內容由 `loadStatsPanel`（`:1719`）與 `loadQualityPanel`（`:2392`）依任務的全部輸出類型，從 `STATS_PANEL_PATHS`／`QUALITY_PANEL_PATHS`（`:1197`–`:1216`）載入。複合任務的統計總覽依原順序一型一張卡（`buildStatsBlock`，`:1695`；`.stats-type-card`，`:199`），一種類型的任務維持 partial 原本的面板。輸出類型是空的或含認不得的鍵時，兩個分頁都顯示載入失敗的面板，不挑預設值（`outputTypesReadable`，`:1562`；規格 05-02-S32、S33）。

多標籤與多維度的圖由 `dataset-analysis-detail.stats.js` 依任務設定畫出：標籤是整條階層路徑「A › B」；維度的數量與名稱照任務設定，兩個維度一張散布圖、三個以上逐對各一張、只有一個時沒有「維度之間的分佈」。項目對任務在共用指標標題下寫出任務設定的兩個名稱（`itemPairNames`，`#statsItemPair`）。

品質監控的 IAA 報告由 `dataset-analysis-detail.iaa.js` 依結果畫出，`quality-*` partial 只留標題（#1255）。每一型的結果只算一次（`resolveAll`，`dataset-analysis-detail.iaa.js:100`），分數卡與「IAA 綜合結果」的徽章都讀那一份（`summaryBadge`，`:117`）。判定用生效門檻：任務設定填了目標門檻就用填的，否則用 `OUTPUT_TYPE_IAA_REGISTRY` 的預設（05-02-S191、S196）。有門檻的型別只有達標綠、未達紅；自由文字、序列標註與算不出來的都是中性。要判定的型別還沒有試標資料時，品質監控顯示空狀態的預設文案（`qualityView`，`dataset-analysis-detail.html:2460`）。

示範任務：`T118` 多標籤的稀有標籤排除清單（`.iaa-excluded`，`dataset-analysis-detail.html:101`）、`T119` 四型都填了目標門檻、`T120` 單維度填到嚴格階以上、`T121` 標記員或樣本不足；`T103` 序列標註、`T108` 與 `T117` 有「小樣本估計」徽章。

**角色閘門**：`task_id` 缺值、不認得，或任務已封存（`deletedAt`），或這個帳號在該任務不是專案負責人（`TASK_ROLES_ALLOWED = ['project_leader']`，`:1267`），過卡控之前不渲染任何內容（`canEnterTask`，`:1552`），一律導回 `dataset-analysis-list.html?invalid_task=1`（`:2560`–`:2567`），看到的是 `dataset/dataset-analysis-list#param-invalid-task`。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#tab-stats` | 帶合法 `task_id`（預設分頁） | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`nav.breadcrumb`，`:278`–`:282`）、[Content Tabs](../components/content-tabs.md)（`.admin-tabs role="tablist"`，`:285`–`:288`）、[Card](../components/card.md)（本頁 `.panel`，`:50`）、[Metric KPI Tile](../components/metric.md)（共用指標五塊，`:330`–`:334`） |
| `#tab-quality` | `?tab=quality`，或點「品質監控」（`switchTab`，`:2523`） | [Content Tabs](../components/content-tabs.md)、[Card](../components/card.md)、[Badge](../components/badge.md)（`#iaaSummaryBadge`）、[Data Table](../components/data-table.md)（標記員被修改率 `.annotator-table`，`:410`–`:426`） |
| `#state-stats-single-label`、`#state-stats-multi-label`、`#state-stats-single-dim`、`#state-stats-multi-dim`、`#state-stats-entity-recognition`、`#state-stats-relation-identification`、`#state-stats-sequence-tagging`、`#state-stats-free-text` | 帶該輸出類型的 `task_id`，統計分頁載入 `stats-<型別>.html` | [Card](../components/card.md)（`.panel`）、本頁的長條圖與共現矩陣（`.stats-hbar-*`、`.stats-comatrix-*`，`:201`–`:217`）；`entity_recognition`、`sequence_tagging`、`relation_identification` 另有 [Metric KPI Tile](../components/metric.md)（`.metric`／`.metric-lg`）；`single_dim` 用 [Divider](../components/divider.md)（`hr.panel-divider`，`:54`；`stats-single_dim.html:27`）；`multi_dim` 的圖例用 [Color Dot](../components/color-dot.md) |
| `#state-stats-empty` | `?s_state=empty`（`applyStatsState`，`:1752`） | [Empty State](../components/empty-state.md)（`#statsEmpty`，`empty-state-panel`，`:341`）、[Button](../components/button.md)（`.btn.btn-secondary.btn-sm` 連到任務詳情）；共用指標仍顯示，三塊需要提交的指標換成破折號（#155 Q6，維護者 2026-11-08） |
| 載入中（交付包未列） | `?s_state=loading`；`?tab=quality&q_state=loading` | [Skeleton](../components/skeleton.md)（`#statsLoading`，`:293`；`#qualityLoading`，`:359`） |
| 單一分頁被拒（交付包未列） | `?s_state=denied`；`?tab=quality&q_state=denied` | [Empty State](../components/empty-state.md)（`#statsDenied`，`:313`；`#qualityDenied`，`:375`）；另一個分頁照常可看 |
| 兩個分頁都被拒（交付包未列） | `?s_state=denied&q_state=denied` | 同上；說明只留第一句，不寫「另一個分頁仍可查看。」（05-02-S208） |
| `#state-quality-single-label`、`#state-quality-multi-label`、`#state-quality-single-dim`、`#state-quality-multi-dim`、`#state-quality-entity-recognition`、`#state-quality-relation-identification`、`#state-quality-sequence-tagging`、`#state-quality-free-text` | 帶該輸出類型的 `task_id` 並加 `?tab=quality`，載入 `quality-<型別>.html` | [Card](../components/card.md)、[Badge](../components/badge.md)（`.badge-pass`／`-fail`／`-warn`／`-neutral`，`:58`–`:62`；`.risk-level-badge`，`:151`–`:155`）、[Progress Bar](../components/progress-bar.md)（本頁 `.iaa-bar-wrap`／`.iaa-bar-fill`，`:83`–`:86`）、[Color Dot](../components/color-dot.md)（本頁 `.t-dot`，`:89`–`:92`）、[Accordion](../components/accordion.md)（輔助指標的 `.alt-toggle-btn`／`.alt-metrics-body`，`:113`–`:118`；`toggleCollapsible`，`dataset-analysis-detail.iaa.js:427`）、[Chip](../components/chip.md)（`.cause-chip`，`dataset-analysis-detail.html:157`）、[Data Table](../components/data-table.md)（`.annotator-table`）、[Button](../components/button.md)（`.risk-action-btn.btn.btn-secondary.btn-sm`）；`single_label`、`multi_label`、`single_dim`、`relation_identification` 另有 [Empty State](../components/empty-state.md)（`empty-state-panel empty-state-compact`）；`free_text` 只有一段不適用說明（`quality-free_text.html`，9 行） |
| `#state-seq-match-strict` | 見下方「交付包的重現方式與畫面不符」 | 本頁的切換鈕 `.match-toggle`／`.match-btn`（`:107`–`:110`；`syncMatchMode`，`dataset-analysis-detail.iaa.js:410`）、IAA 報告標題列的主要指標星號 `.iaa-primary-star`（`dataset-analysis-detail.html:68`–`:69`）、[Card](../components/card.md) |
| `#state-seq-match-partial` | 同上，點 `#matchPartial`；星號收起、後綴改「— 參考顯示」，見下方「Partial overlap 時標題列跟著換」 | 同上 |
| `#param-q-state-ready` | `?tab=quality&q_state=ready`（預設） | 同 `#state-quality-*` |
| `#param-q-state-dry-run-in-progress`、`#param-q-state-report-pending`、`#param-q-state-report-generating` | `?tab=quality&q_state=<狀態>`（`applyQualityState`，`:2469`） | [Empty State](../components/empty-state.md)（`#qualityEmpty`，`empty-state-panel`，`:386`；文案依狀態取 `emptyStateMsgs`）、[Badge](../components/badge.md)（`.badge.iaa-summary-badge.badge-neutral`）、[Button](../components/button.md) |
| `#param-q-state-report-failed` | `?tab=quality&q_state=report_failed` | `renderPanelLoadError(mount,'calc')`（`:1790`）：[Card](../components/card.md)（`.panel.panel-load-error`，`aria-live="polite"`，`:1796`–`:1797`）＋ [Button](../components/button.md)（`.btn.btn-secondary.btn-sm` 重試） |
| `#param-error` | 帶合法 `task_id` 再加 `?error=1`（`DEMO_LOAD_ERROR`，`:1683`–`:1684`） | 統計與品質兩個面板都走 `renderPanelLoadError(mountId)`（`:1722`、`:2397`；`cause` 不帶，即 `'load'` 那一支）：[Card](../components/card.md)（`.panel.panel-load-error`）＋ [Button](../components/button.md)（重新載入）。開關不寫回網址，重新載入就恢復。錯誤時內容區只剩這個面板，共用指標、綜合結果與被修改率都收起 |

`q_state`、`s_state` 是**原型專用**的示範開關，維護者 2026-11-10 裁定不得帶進實作（`:2497`–`:2503` 的註解）。

**交付包的重現方式與畫面不符**：交付包寫「在序列標註任務的統計總覽點 `#matchStrict`」，但 `#matchStrict`／`#matchPartial`／`#seqStrictCard`／`#seqPartialCard` 只出現在實體辨識的 IAA 報告（`dataset-analysis-detail.iaa.js:331`–`:343`、`:378`、`:381`），也就是**實體辨識任務的品質監控**；序列標註與統計總覽都沒有這組切換。照規格 §八種輸出類型各自的主指標與門檻（表格的實體辨識列與第 5 條），切換本來就屬實體辨識。換成「帶實體辨識任務、`?tab=quality`」即可重現，所以不算無法重現 → `../design-gaps.md` G-52。

**「部分重疊」的 0.70 與關係識別的 0.80 改叫參考線**（#423 定「參考值」，#473 改為「參考線」）：實體辨識切到 `Partial overlap` 時卡片寫「Relaxed 參考線 0.70」（`dataset-analysis-detail.iaa.js:384`），關係識別的門檻列第二項寫「高品質參考線 0.80」（`RELATION_HIGH_QUALITY_REFERENCE`，`dataset-analysis-detail.iaa.js:237`），兩者都不帶通過／未達，圓點用中性的 `.t-dot-neutral`；部分重疊卡的數值與長條也改中性色。「兩種計算模式比較」表頭是「判定門檻／參考線」（`dataset-analysis-detail.html:550`），部分重疊那一列的結果是中性徽章「不判定」，Strict 那一列照舊判定。依據規格 §八種輸出類型各自的主指標與門檻 第 11 條（Q15，維護者 2026-11-08）→ `../design-gaps.md` G-53。

partial 讀取失敗的面板（`renderPanelLoadError(mount,'load')`，`:1790`）原本只有讓 partial 請求失敗才看得到；#422 加了 `?error=1` 示範開關，交付包已收為 `#param-error`（上表）→ `../design-gaps.md` G-54。

**Partial overlap 時標題列跟著換**（#435）：實體辨識的品質監控切到 `Partial overlap`，IAA 報告標題列的主要指標星號 `.iaa-primary-star` 收起（加 `.hidden`），指標名稱換成 partial overlap 那一個，後綴由「— 主要指標」改成「— 參考顯示」（英文「— Primary metric」→「— Reference only」，鍵 `iaaMethodSuffix`／`iaaMethodSuffixRef`，`:525`、`:906`）；切回 `Strict match` 全部還原。只對 `entity_recognition` 生效（`syncMatchMode`，`dataset-analysis-detail.iaa.js:410`–`:425`），複合任務裡排在後面的實體辨識也一樣可以切 → `../design-gaps.md` G-57。

**換語言**（#435，#1255 改寫）：換語言走 `applyLang`（`:1900`）→ `applyTypeContent` 重新載入兩個分頁的 partial，IAA 報告整份以新語言重畫，「通過／未達」由結果決定，不從畫面上的字反推。`S.seqMode` 不重設，重畫後由 `syncMatchMode` 套回，所以停在 `Partial overlap` 時換語言，星號仍收起、後綴是新語言的「參考顯示」；展開過的輔助指標會收起。`iaaReport` 的 `tooFewAnnotators`、`tooFewSamples`、`excludedLabels` 三句還沒有英文定稿，英文介面先顯示中文（`:924`）。

**英文模式與 aria 鍵**（#435）：七個 `quality-*` partial 的表格 `aria-label` 都加了 `data-i18n-aria-label`，鍵在 `qualityListRank.aria*`，共 20 條（`ariaDev*` 六條、`ariaRank*` 七條、`ariaSample*` 七條；中文 `:681`–`:700`，英文 `:1047`–`:1066`），由 `applyDataI18n`（`:1672`–`:1675`）在每次載入時套上。另加的文案鍵：`qualityRisk.seqSpeedWarn`（序列標記速度欄，`:661`／`:1027`），以及偏離分析表頭的 `qualityRisk.headerAnnotator`。序列標記與單一標籤的異常偵測區塊原本沒有 `id`，換語言換不到；現在補上（`quality-sequence_tagging.html:91`–`:107` 的 `anomSeqSpeedTitle`、`anomStSpd1*`、`anomSeqOutlierTitle`、`anomStOut1*`，`quality-single_label.html:68`–`:71` 的 `anomClsSpeedTitle`、`anomClsSpeedEmpty`、`anomClsOutlierTitle`、`anomSdOutlierEmpty`；`SIMPLE_IDS` 收在 `dataset-analysis-detail.html:1895`–`:1896`）。沒有新增或移除任何元素，元件結構不變。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.panel`（`:50`） | 容器在 `pages/shared/card.css`，本頁只加 `margin-bottom`（#423）→ [Card](../components/card.md)、G-41 |
| `.btn` 覆寫（`:170`–`:176`） | 載入正典 `button.css` 後又在頁內用零特異性重寫 → G-37 |
| `.badge*`（`:58`–`:62`）、`.risk-level-badge`（`:151`–`:155`） | 本頁重寫的徽章，全用 token → [Badge](../components/badge.md) |
| `.iaa-score-card`（`:74`–`:76`）、`.iaa-bar-*`（`:83`–`:86`） | 達標分數卡與分數條；分數條沒有 `role="progressbar"`，數字在旁邊的文字。填充依 class 取色：`.pass` `--color-success`、`.fail` `--color-error`；#435 起沒有狀態 class 時預設也是 `--color-ink-muted`（`:84`），序列標註那種沒有門檻的長條才看得到 → [Progress Bar](../components/progress-bar.md) |
| `.t-dot`（`:89`–`:92`） | 與 Color Dot 同用途的圓點，只靠顏色；#423 加了不判定用的 `.t-dot-neutral`（`--color-ink-muted`）→ [Color Dot](../components/color-dot.md)、G-14 |
| `.iaa-primary-star`（`:68`–`:69`） | 主要指標旁的星號，`--color-warning` 系列 token；內含的 SVG `aria-hidden`，名稱在外層 `aria-label`。實體辨識切到 `Partial overlap` 時收起（`syncMatchMode`，`dataset-analysis-detail.iaa.js:410`）→ G-57 |
| `.match-toggle`／`.match-btn`（`:107`–`:110`） | 分段切換鈕，只此一頁；用 `.active` 表示目前選項；已於 #422 補上 `aria-pressed` 並與 `.active` 同步 → G-56 |
| `.alt-toggle-btn`／`.alt-metrics-body`（`:113`–`:118`） | 原生 `<button>`，帶 `aria-expanded`／`aria-controls`（`collapsible`，`dataset-analysis-detail.iaa.js:286`），收合時 body 設 `aria-hidden`（`toggleCollapsible`，`dataset-analysis-detail.iaa.js:427`）→ [Accordion](../components/accordion.md) |
| `.anomaly-item`（`:130`） | 異常提示列，用 warning token |
| `.annotator-table`（`:139`–`:143`） | 第 N 份表格樣式 → [Data Table](../components/data-table.md)、G-10 |
| `.cause-chip`（`:157`） | 唯讀的原因標籤 → [Chip](../components/chip.md)、G-11 |
| `.risk-action-btn[disabled]`（`:163`） | 非專案負責人時 `syncRoleUi`（`:1830`）停用 `[data-role-action]` 並顯示 `[data-role-note]`；按下由 `:1852`–`:1856` 一律導到任務詳情的成員管理。#610 拿掉了「審核標記」那一顆，每一列只剩「調整參與狀態」（分類型風險表的鍵改為 `classificationActionAdjust`，`:605`） |
| `.stats-hbar-*`、`.stats-comatrix-*`（`:201`–`:217`） | 統計圖表，全用 token，只此一頁 |
| ~~`.toast*`~~ | #423 已刪：原本有樣式、markup 與關閉鈕的處理，卻沒有任何程式會顯示它。本頁沒有需要通知的操作 → [Toast](../components/toast.md)、G-55 |

十六個 partial 沒有寫死的 hex 或 rgba：SVG 的 `fill`／`stroke` 與 inline `style` 全部用 `var(--color-*)`、`var(--space-*)`。inline `style` 很多（`quality-entity_recognition.html` 24 處、`quality-sequence_tagging.html` 24 處、`stats-entity_recognition.html` 20 處），平均標記時間那一塊另有一個寫死的字級（`:334` 的 `<small>`）→ G-02。

分頁有 `role="tablist"`／`tab`／`tabpanel` 與 `aria-selected`、`aria-controls`，但只能點，沒有方向鍵（`:2540`–`:2545`）→ G-22。

## 業務行為

連回規格 [`05-dataset/02-analysis-detail.mdx`](../../../docs/specs/05-dataset/02-analysis-detail.mdx)。UXC 落點：UXC-09（統計與品質兩種空狀態 `statsEmpty`／`qualityEmpty`，`:341`、`:386`）、UXC-11（`syncUrlState` 只從狀態組網址，`:2507`；#155 Q4，維護者 2026-11-08）。
