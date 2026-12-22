# `dataset/dataset-analysis-detail`

> 批次 `b4-dataset-sweep` ｜規格 [`docs/specs/05-dataset/02-analysis-detail.mdx`](../../../docs/specs/05-dataset/02-analysis-detail.mdx) ｜檔案 `design/prototype/pages/dataset/dataset-analysis-detail.html`（2024 行）、`dataset-analysis-detail.stats.js`（多標籤與多維度的統計圖）、`dataset-analysis-detail.iaa.js`（逐型 IAA 報告）、`dataset-analysis-detail.quality-calc.js`（品質監控的計算）、`dataset-analysis-detail.quality-data.js`（示範標記）、`dataset-analysis-detail.quality-view.js`（IAA 報告以外的品質區塊）＋ `dataset-analysis-detail.partials/` 十六個 partial（`quality-*` 八個、`stats-*` 八個）｜交付包 commit `b16b294`（第十三次重跑後重驗，#608）；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

`dataset/dataset-analysis-list` 點一列（帶 `task_id`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（`:10`，#438 補上，實體色點的 `--data-entity-N` 才有值）、`pages/shared/sidebar.css`、`button.css`（`:12`）、`card.css`（`:13`）、`empty-state.css`（`:14`）、`content-tabs.css`（`:15`）、`metric.css`（`:16`）；腳本 `sidebar.js`（`:257`）、`theme.js`、`analytics.js`，以及任務管理與標記的資料腳本 `*.data.js`（`:478`–`:481`）與 `dataset-analysis-detail.stats.js`（`:482`）、`dataset-analysis-detail.iaa.js`（`:483`）。**沒有任何 modal**。本頁在 `<style>` 定義了 `--navbar-mobile-height`／`--navbar-mobile-top-height`（`:25`），G-24 在本頁不成立。

兩個分頁的型別內容由 `loadStatsPanel`（`:1446`）與 `loadQualityPanel`（`:1821`）依任務的全部輸出類型，從 `STATS_PANEL_PATHS`／`QUALITY_PANEL_PATHS`（`:939`–`:958`）載入。複合任務的統計總覽依原順序一型一張卡（`buildStatsBlock`，`:1422`；`.stats-type-card`，`:207`），一種類型的任務維持 partial 原本的面板。輸出類型是空的或含認不得的鍵時，兩個分頁都顯示載入失敗的面板，不挑預設值（`outputTypesReadable`，`:1246`；規格 05-02-S32、S33）。

多標籤與多維度的圖由 `dataset-analysis-detail.stats.js` 依任務設定畫出：標籤是整條階層路徑「A › B」；維度的數量與名稱照任務設定，兩個維度一張散布圖、三個以上逐對各一張、只有一個時沒有「維度之間的分佈」。項目對任務在共用指標標題下寫出任務設定的兩個名稱（`itemPairNames`，`#statsItemPair`）。

品質監控的 IAA 報告由 `dataset-analysis-detail.iaa.js` 依結果畫出，`quality-*` partial 只留標題（#1255）。每一型的結果只算一次（`resolveAll`，`dataset-analysis-detail.iaa.js:55`），分數卡與「IAA 綜合結果」的徽章都讀那一份（`summaryBadge`，`dataset-analysis-detail.iaa.js:72`）。判定用生效門檻：任務設定填了目標門檻就用填的，否則用 `OUTPUT_TYPE_IAA_REGISTRY` 的預設（05-02-S191、S196）。有門檻的型別只有達標綠、未達紅；自由文字、序列標註與算不出來的都是中性。要判定的型別還沒有試標資料時，品質監控顯示空狀態的預設文案（`qualityView`，`dataset-analysis-detail.html:1875`）。

**品質監控的數字只算一次**（#1262）：`dataset-analysis-detail.quality-data.js` 給每個任務、每一型一份示範標記（誰標了哪幾筆、答案、每句秒數；`T014` 直接用標記作業區的那一份），`dataset-analysis-detail.quality-calc.js` 的 `analyse` 從標記算出全部數字，IAA 分數卡、徽章、清單、排名、異常偵測、風險、偏離分析與邊界分析都讀同一份結果（`qualityModel`，`dataset-analysis-detail.html:1301`）。改示範資料時只改標記，不改數字。

每一型依序是 IAA 報告、一致性最低樣本清單、標記員品質排名、邊界分歧分析（只有實體辨識與序列標註），複合任務每一型都有（`buildQualityBlock`，`dataset-analysis-detail.html:1792`）；異常偵測、標記員風險評估、標記一致性偏離分析整頁各一份（`#qualityShared`，`dataset-analysis-detail.html:416`）。標記員被修改率在標記作業區沒有資料時，用同一份示範標記配的審核紀錄（`demoModificationRates`，`dataset-analysis-detail.html:1681`）。

示範任務：`T118` 多標籤的稀有標籤排除清單（`.iaa-excluded`，`dataset-analysis-detail.html:101`）、`T119` 四型都填了目標門檻、`T120` 單維度填到嚴格階以上，另有一位特別慢、`T121` 標記員或樣本不足、`T122` 高分歧樣本的算例（05-02-S215、S216、S221）、`T105` 標記速度過快的算例（05-02-S218）。有「小樣本估計」徽章的是 `T105`、`T107`、`T108`、`T116`、`T117`（序列標註）、`T122`，以及值由標記資料算出的 `T014`（3 位標記員）。

**角色閘門**：`task_id` 缺值、不認得，或任務已封存（`deletedAt`），或這個帳號在該任務不是專案負責人（`TASK_ROLES_ALLOWED = ['project_leader']`，`:1009`），過卡控之前不渲染任何內容（`canEnterTask`，`:1236`），一律導回 `dataset-analysis-list.html?invalid_task=1`（`:1976`–`:1983`），看到的是 `dataset/dataset-analysis-list#param-invalid-task`。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#tab-stats` | 帶合法 `task_id`（預設分頁） | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`nav.breadcrumb`，`:286`–`:290`）、[Content Tabs](../components/content-tabs.md)（`.admin-tabs role="tablist"`，`:293`–`:296`）、[Card](../components/card.md)（本頁 `.panel`，`:50`）、[Metric KPI Tile](../components/metric.md)（共用指標五塊，`:338`–`:342`） |
| `#tab-quality` | `?tab=quality`，或點「品質監控」（`switchTab`，`:1939`） | [Content Tabs](../components/content-tabs.md)、[Card](../components/card.md)、[Badge](../components/badge.md)（`#iaaSummaryBadge`）、[Data Table](../components/data-table.md)（標記員被修改率 `.annotator-table`，`:451`–`:467`） |
| `#state-stats-single-label`、`#state-stats-multi-label`、`#state-stats-single-dim`、`#state-stats-multi-dim`、`#state-stats-entity-recognition`、`#state-stats-relation-identification`、`#state-stats-sequence-tagging`、`#state-stats-free-text` | 帶該輸出類型的 `task_id`，統計分頁載入 `stats-<型別>.html` | [Card](../components/card.md)（`.panel`）、本頁的長條圖與共現矩陣（`.stats-hbar-*`、`.stats-comatrix-*`，`:209`–`:225`）；`entity_recognition`、`sequence_tagging`、`relation_identification` 另有 [Metric KPI Tile](../components/metric.md)（`.metric`／`.metric-lg`）；`single_dim` 用 [Divider](../components/divider.md)（`hr.panel-divider`，`:54`；`stats-single_dim.html:27`）；`multi_dim` 的圖例用 [Color Dot](../components/color-dot.md) |
| `#state-stats-empty` | `?s_state=empty`（`applyStatsState`，`:1479`） | [Empty State](../components/empty-state.md)（`#statsEmpty`，`empty-state-panel`，`:349`）、[Button](../components/button.md)（`.btn.btn-secondary.btn-sm` 連到任務詳情）；共用指標仍顯示，三塊需要提交的指標換成破折號（#155 Q6，維護者 2026-11-08） |
| 載入中（交付包未列） | `?s_state=loading`；`?tab=quality&q_state=loading` | [Skeleton](../components/skeleton.md)（`#statsLoading`，`:301`；`#qualityLoading`，`:367`） |
| 單一分頁被拒（交付包未列） | `?s_state=denied`；`?tab=quality&q_state=denied` | [Empty State](../components/empty-state.md)（`#statsDenied`，`:321`；`#qualityDenied`，`:383`）；另一個分頁照常可看 |
| 兩個分頁都被拒（交付包未列） | `?s_state=denied&q_state=denied` | 同上；說明只留第一句，不寫「另一個分頁仍可查看。」（05-02-S208） |
| `#state-quality-single-label`、`#state-quality-multi-label`、`#state-quality-single-dim`、`#state-quality-multi-dim`、`#state-quality-entity-recognition`、`#state-quality-relation-identification`、`#state-quality-sequence-tagging`、`#state-quality-free-text` | 帶該輸出類型的 `task_id` 並加 `?tab=quality`，載入 `quality-<型別>.html` | [Card](../components/card.md)、[Badge](../components/badge.md)（`.badge-pass`／`-fail`／`-warn`／`-neutral`，`:58`–`:62`；`.risk-level-badge`，`:149`–`:153`）、[Progress Bar](../components/progress-bar.md)（本頁 `.iaa-bar-wrap`／`.iaa-bar-fill`，`:83`–`:86`）、[Color Dot](../components/color-dot.md)（本頁 `.t-dot`，`:89`–`:92`）、[Accordion](../components/accordion.md)（輔助指標的 `.alt-toggle-btn`／`.alt-metrics-body`，`:113`–`:118`；`toggleCollapsible`，`dataset-analysis-detail.iaa.js:365`）、[Chip](../components/chip.md)（`.cause-chip`，`dataset-analysis-detail.html:155`）、[Data Table](../components/data-table.md)（`.annotator-table`）、[Button](../components/button.md)（`.risk-action-btn.btn.btn-secondary.btn-sm`）；`single_label`、`multi_label`、`single_dim`、`relation_identification` 另有 [Empty State](../components/empty-state.md)（`empty-state-panel empty-state-compact`）；`free_text` 只有一段不適用說明（`quality-free_text.html`，9 行） |
| `#state-seq-match-strict` | 見下方「交付包的重現方式與畫面不符」 | 本頁的切換鈕 `.match-toggle`／`.match-btn`（`:107`–`:110`；`syncMatchMode`，`dataset-analysis-detail.iaa.js:348`）、IAA 報告標題列的主要指標星號 `.iaa-primary-star`（`dataset-analysis-detail.html:68`–`:69`）、[Card](../components/card.md) |
| `#state-seq-match-partial` | 同上，點 `#matchPartial`；星號收起、後綴改「— 參考顯示」，見下方「Partial overlap 時標題列跟著換」 | 同上 |
| `#param-q-state-ready` | `?tab=quality&q_state=ready`（預設） | 同 `#state-quality-*` |
| `#param-q-state-dry-run-in-progress`、`#param-q-state-report-pending`、`#param-q-state-report-generating` | `?tab=quality&q_state=<狀態>`（`applyQualityState`，`:1884`） | [Empty State](../components/empty-state.md)（`#qualityEmpty`，`empty-state-panel`，`:394`；文案依狀態取 `emptyStateMsgs`）、[Badge](../components/badge.md)（`.badge.iaa-summary-badge.badge-neutral`）、[Button](../components/button.md) |
| `#param-q-state-report-failed` | `?tab=quality&q_state=report_failed` | `renderPanelLoadError(mount,'calc')`（`:1517`）：[Card](../components/card.md)（`.panel.panel-load-error`，`aria-live="polite"`，`:1523`–`:1524`）＋ [Button](../components/button.md)（`.btn.btn-secondary.btn-sm` 重試） |
| `#param-error` | 帶合法 `task_id` 再加 `?error=1`（`DEMO_LOAD_ERROR`，`:1410`–`:1411`） | 統計與品質兩個面板都走 `renderPanelLoadError(mountId)`（`:1449`、`:1826`；`cause` 不帶，即 `'load'` 那一支）：[Card](../components/card.md)（`.panel.panel-load-error`）＋ [Button](../components/button.md)（重新載入）。開關不寫回網址，重新載入就恢復。錯誤時內容區只剩這個面板，共用指標、綜合結果與被修改率都收起 |

`q_state`、`s_state` 是**原型專用**的示範開關，維護者 2026-11-10 裁定不得帶進實作（`:1913`–`:1919` 的註解）。

**交付包的重現方式與畫面不符**：交付包寫「在序列標註任務的統計總覽點 `#matchStrict`」，但 `#matchStrict`／`#matchPartial`／`#seqStrictCard`／`#seqPartialCard` 只出現在實體辨識的 IAA 報告（`dataset-analysis-detail.iaa.js:269`–`:281`、`:316`、`:319`），也就是**實體辨識任務的品質監控**；序列標註與統計總覽都沒有這組切換。照規格 §八種輸出類型各自的主指標與門檻（表格的實體辨識列與第 5 條），切換本來就屬實體辨識。換成「帶實體辨識任務、`?tab=quality`」即可重現，所以不算無法重現 → `../design-gaps.md` G-52。

**「部分重疊」的 0.70 與關係識別的 0.80 改叫參考線**（#423 定「參考值」，#473 改為「參考線」）：實體辨識切到 `Partial overlap` 時卡片寫「Relaxed 參考線 0.70」（`dataset-analysis-detail.iaa.js:322`），關係識別的門檻列第二項寫「高品質參考線 0.80」（`RELATION_HIGH_QUALITY_REFERENCE`，`dataset-analysis-detail.iaa.js:192`），兩者都不帶通過／未達，圓點用中性的 `.t-dot-neutral`；部分重疊卡的數值與長條也改中性色。「兩種計算模式比較」表頭是「判定門檻／參考線」（`dataset-analysis-detail.html:594`），部分重疊那一列的結果是中性徽章「不判定」，Strict 那一列照舊判定。依據規格 §八種輸出類型各自的主指標與門檻 第 11 條（Q15，維護者 2026-11-08）→ `../design-gaps.md` G-53。

partial 讀取失敗的面板（`renderPanelLoadError(mount,'load')`，`:1517`）原本只有讓 partial 請求失敗才看得到；#422 加了 `?error=1` 示範開關，交付包已收為 `#param-error`（上表）→ `../design-gaps.md` G-54。

**Partial overlap 時標題列跟著換**（#435）：實體辨識的品質監控切到 `Partial overlap`，IAA 報告標題列的主要指標星號 `.iaa-primary-star` 收起（加 `.hidden`），指標名稱換成 partial overlap 那一個，後綴由「— 主要指標」改成「— 參考顯示」（英文「— Primary metric」→「— Reference only」，鍵 `iaaMethodSuffix`／`iaaMethodSuffixRef`，`:569`、`:792`）；切回 `Strict match` 全部還原。只對 `entity_recognition` 生效（`syncMatchMode`，`dataset-analysis-detail.iaa.js:348`–`:363`），複合任務裡排在後面的實體辨識也一樣可以切 → `../design-gaps.md` G-57。

**換語言**（#435，#1255 改寫）：換語言走 `applyLang`（`:1591`）→ `applyTypeContent` 重新載入兩個分頁的 partial，IAA 報告整份以新語言重畫，「通過／未達」由結果決定，不從畫面上的字反推。`S.seqMode` 不重設，重畫後由 `syncMatchMode` 套回，所以停在 `Partial overlap` 時換語言，星號仍收起、後綴是新語言的「參考顯示」；展開過的輔助指標會收起。

**英文模式與 aria 名稱**（#435，#1262 改寫）：逐型的清單與排名表，`aria-label` 由區塊標題加型別名稱組成（`fillLowConsistency`、`fillRanking`，`dataset-analysis-detail.quality-view.js`）；三個共用區塊的表寫在主檔，帶 `data-i18n-aria-label`。文字都在 `quality` 這一組鍵（中文 `dataset-analysis-detail.html:614`，英文 `dataset-analysis-detail.html:836`）。樣本的文字與標籤名稱是任務自己的內容，英文介面不翻譯。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.panel`（`:50`） | 容器在 `pages/shared/card.css`，本頁只加 `margin-bottom`（#423）→ [Card](../components/card.md)、G-41 |
| `.btn` 覆寫（`:178`–`:184`） | 載入正典 `button.css` 後又在頁內用零特異性重寫 → G-37 |
| `.badge*`（`:58`–`:62`）、`.risk-level-badge`（`:149`–`:153`） | 本頁重寫的徽章，全用 token → [Badge](../components/badge.md) |
| `.iaa-score-card`（`:74`–`:76`）、`.iaa-bar-*`（`:83`–`:86`） | 達標分數卡與分數條；分數條沒有 `role="progressbar"`，數字在旁邊的文字。填充依 class 取色：`.pass` `--color-success`、`.fail` `--color-error`；#435 起沒有狀態 class 時預設也是 `--color-ink-muted`（`:84`），序列標註那種沒有門檻的長條才看得到 → [Progress Bar](../components/progress-bar.md) |
| `.t-dot`（`:89`–`:92`） | 與 Color Dot 同用途的圓點，只靠顏色；#423 加了不判定用的 `.t-dot-neutral`（`--color-ink-muted`）→ [Color Dot](../components/color-dot.md)、G-14 |
| `.iaa-primary-star`（`:68`–`:69`） | 主要指標旁的星號，`--color-warning` 系列 token；內含的 SVG `aria-hidden`，名稱在外層 `aria-label`。實體辨識切到 `Partial overlap` 時收起（`syncMatchMode`，`dataset-analysis-detail.iaa.js:348`）→ G-57 |
| `.match-toggle`／`.match-btn`（`:107`–`:110`） | 分段切換鈕，只此一頁；用 `.active` 表示目前選項；已於 #422 補上 `aria-pressed` 並與 `.active` 同步 → G-56 |
| `.alt-toggle-btn`／`.alt-metrics-body`（`:113`–`:118`） | 原生 `<button>`，帶 `aria-expanded`／`aria-controls`（`collapsible`，`dataset-analysis-detail.iaa.js:225`），收合時 body 設 `aria-hidden`（`toggleCollapsible`，`dataset-analysis-detail.iaa.js:365`）→ [Accordion](../components/accordion.md) |
| `.anomaly-item`（`:130`） | 異常提示列，用 warning token |
| `.annotator-table`（`:139`–`:143`） | 第 N 份表格樣式 → [Data Table](../components/data-table.md)、G-10 |
| `.cause-chip`（`:155`） | 唯讀的原因標籤 → [Chip](../components/chip.md)、G-11 |
| `.risk-action-btn` | 只有專案負責人進得來，所以這顆按鈕一律可按，沒有停用的樣子，也沒有「僅 Project Leader 可執行」（#1262 刪除）；按下由 `dataset-analysis-detail.html:1560` 起的處理一律導到任務詳情的成員管理 |
| `.list-scroll`（`dataset-analysis-detail.html:163`） | 一致性最低樣本清單的捲動區，最多 20 筆；可用鍵盤聚焦捲動，表頭固定 |
| `.group-average-row`（`dataset-analysis-detail.html:160`） | 風險表每一型最後的「群體平均」列 |
| `.boundary-card`（`dataset-analysis-detail.html:168`） | 邊界分歧分析的三張統計卡，中性色 |
| `.stats-hbar-*`、`.stats-comatrix-*`（`:209`–`:225`） | 統計圖表，全用 token，只此一頁 |
| ~~`.toast*`~~ | #423 已刪：原本有樣式、markup 與關閉鈕的處理，卻沒有任何程式會顯示它。本頁沒有需要通知的操作 → [Toast](../components/toast.md)、G-55 |

十六個 partial 沒有寫死的 hex 或 rgba：SVG 的 `fill`／`stroke` 與 inline `style` 全部用 `var(--color-*)`、`var(--space-*)`。`quality-*` 已沒有 inline `style`（#1262），`stats-*` 仍有（`stats-entity_recognition.html` 20 處），平均標記時間那一塊另有一個寫死的字級（`:342` 的 `<small>`）→ G-02。

分頁有 `role="tablist"`／`tab`／`tabpanel` 與 `aria-selected`、`aria-controls`，但只能點，沒有方向鍵（`:1956`–`:1961`）→ G-22。

## 業務行為

連回規格 [`05-dataset/02-analysis-detail.mdx`](../../../docs/specs/05-dataset/02-analysis-detail.mdx)。UXC 落點：UXC-09（統計與品質兩種空狀態 `statsEmpty`／`qualityEmpty`，`:349`、`:394`）、UXC-11（`syncUrlState` 只從狀態組網址，`:1923`；#155 Q4，維護者 2026-11-08）。
