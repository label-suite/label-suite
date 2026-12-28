# 覆蓋核對

交付包版本：commit `a5804ff215479ac82db9669c7f1afc653d870bf9`，prototype tree `1301863eaa874374e53fbcfcacefd11397699b1c`。
產生依據：[`design-handoff` skill](../../../.claude/skills/design-handoff/SKILL.md) 的步驟 4。工作源頭是 [Issue #248](https://github.com/label-suite/label-suite/issues/248)。

**本次是第二十版**（第十九次重跑）。差異見 §九。

| 項目 | 數 |
| :--- | ---: |
| 條目 | 21（19 個畫面 ＋ 2 個共用外殼） |
| 視圖 | 223 |
| 批次 | 5（`b0` 本 skill 做完，`b1`–`b4` 交給 `design-system-setup`） |
| 無法重現的視圖 | 3 |
| 沒有規格可連的視圖 | 2 |

---

## 一、`navigation.mdx` 的頁面 vs `pages/**/*.html`

**完全一致，0 筆差異。** 兩邊各 19 個：`docs/prototype/navigation.mdx` 的 19 個頁面小節（`### \`/…\``，不含 `### \`/task-management/task-detail\` 的畫面狀態參數` 那一節），對上 `design/prototype/pages/**/*.html` 的 17 個檔加兩個根層入口（`index.html`、`components-showcase.html`）。

`pages/` 底下另有 **22 個 HTML 不是畫面**，是別的畫面注入的片段，所以不列為畫面而列在那個畫面的 `loads`：

| 片段目錄 | 數 | 被誰載入 | 鍵是什麼 |
| :--- | ---: | :--- | :--- |
| `task-management/task-detail.panels/` | 6 | `task-detail.html` | 分頁名（`overview`、`settings`、`member-management`、`annotation-progress`、`annotation-results`、`work-log`） |
| `dataset/dataset-analysis-detail.partials/` | 16 | `dataset-analysis-detail.html` | 「統計／品質」× 八種輸出類型 |

`pages/shared/` **一個 HTML 都沒有**（20 個 CSS 與 JS），所以它不產生「畫面」——但它產生兩個**共用外殼條目**：`shared/app-shell`（側欄）與 `shared/issue-report`（回報視窗，#1073），見 §八。加上它們，交付包共 **21 個條目**。

---

## 二、`navigation.mdx` 的 `Inline` 列 vs 展開出來的視圖

`navigation.mdx` 共 **31 列 `Inline`**，分佈在 17 個頁面（`index.html` 與 `components-showcase.html` 沒有）。**每一列都對得到至少一個視圖**——視圖就是從那些列加上掃出來的 URL 參數展開的。`/admin/report-management` 的四列：搜尋與篩選 → `#state-filtered-empty`；點一列 → `#modal-detail`、`#modal-detail-pending`；回放、重送、刪除錄製 → `#state-replay`、`#toast-resent`、`#modal-delete-recording`；原型狀態切換列 → 五個 `#proto-*`。

這是一個**刻意寬鬆**的斷言：「至少一個」不等於逐項涵蓋。逐列看，`task-detail` 的「設定、抽樣、guideline、run control、成員操作、匯出」整列對到六個分頁、五個設定區段（`#param-section-*`，第二次重跑才補上）與 `state-panel-load-failed`，但「run control、成員操作、匯出」三項仍然沒有各自的視圖——一個 12,501 行、6 個 panel、含日期區間選擇器與分類刪除彈窗的畫面只收 17 個視圖，`modal-`／`toast-` 一個都沒有。`design-system-setup` 在 `b2` 會吃到這個缺口。第十九次重跑（#1093）補了 15 個，這一頁現在 34 個：成員操作有 `#modal-member-action`，run control 有 `#modal-publish-no-arbiter`，設定有 `#modal-save-impact`、`#modal-isolation-off`；**匯出仍然沒有**自己的視圖。

視圖數比 `Inline` 列多很多（223 vs 31），因為 `Inline` 把「搜尋／篩選／排序／分頁」這類寫成一列，而 URL 參數掃描把它們拆成可個別重現的狀態。

### 另一道對照：網址參數契約 vs 掃出來的全集

[PR #398](https://github.com/label-suite/label-suite/pull/398) 把參數寫成契約之後，多了一道機械對照：**`navigation.mdx` §網址參數 宣告的，與逐檔掃 `.get('<名稱>')` 得到的全集，兩個方向都要對得上**。

本次結果（**第十四次重跑，兩步掃描**）：**契約有、程式沒有 0 筆；程式有、契約沒有 2 筆**：

| 參數 | 讀它的程式 | 契約現況 |
| :--- | :--- | :--- |
| `sim_no_mail` | `login.html:576`、`register.html:668`、`profile.html:1686`（#683、#704） | `navigation.mdx` §網址參數 的 `sim_*` 表與各頁專屬表都沒有 |
| `sim_google_no_account` | `login.html:585`（#705） | 同上 |

兩個都是 `sim_` 模擬旗標，規格 01-01 §用 Google 帳號登入 也點名了 `?sim_google_no_account=1`，但契約沒有跟上。維護者 2026-11-30 裁定在同一張 PR 補進 `navigation.mdx`（1.3.2：§模擬旗標 `sim_*` 表與 §各頁專屬 的三列帳號頁），交付包因此釘在補完的那個 commit，**兩個方向各 0 筆**。四個視圖已收為 `#sim-no-mail`（login、register、profile）與 `account/login#sim-google-no-account`。

同一期間新增的 `entry`（只認 `nav`）與 `annotation-list` 的 `view`（只認 `empty`）**契約已經有**（#610 同一張單補進 `navigation.mdx`），收為 `annotation/annotation-list#param-entry-nav`、`#param-view-empty`；`navigation.mdx` 新增的那一列 `Inline`（可挑的任務卡或「進入」）對到前者。

**現況（第二十版）：兩個方向各 0 筆。** #1093 讓 `task-detail.html` 多讀 8 個參數：`view`、`sim_member_search`、`sim_invite_error`、`sim_settings_save`、`sim_no_mail`，以及 `URL_VIEW_STATE` 表裡的 `ar_limit`、`mm_limit`、`wl_limit`（表從 16 列變 19 列）；`navigation.mdx` 1.5.0 在同一張單把它們全部寫進 §網址參數，所以沒有落差。

**第十九版：兩個方向各 0 筆。** 上一版留下的 `/task-management/task-list` 四筆（`page`、`blocked`、`can_create`、`view` 的兩個新值，與已不讀的 `offset`）已由 `navigation.mdx` 1.4.1 補進 §各頁專屬，使用者管理、標記清單、標記工作區轉手回清單、資料集分析列表四頁的原型也由 #1089 改讀 `page`，`offset` 不再出現在任何頁碼式表格的網址。下表是上一版的紀錄，留作對照：

| 參數 | 讀它的程式 | 契約現況 |
| :--- | :--- | :--- |
| `tracker` | `sidebar.js:67`（#1073） | **有**：1.4.0 寫進 §網址參數 的共用腳本表 |
| `report` | `report-management.html:207`（#1073） | **有**：1.4.0 寫進 §各頁專屬 |
| `page` | `task-list.html:1507`（#1063，取代 `offset`） | **沒有**：§各頁專屬 的 `/task-management/task-list` 那一列仍寫 `offset`，沒有 `page` |
| `blocked` | `task-list.html:253`（#1063，只認 `dataset_analysis`、`task_create`，讀完就從網址拿掉） | **沒有** |
| `can_create` | `task-list.html:1524`（#1063，只認 `0`） | **沒有** |
| `view` | `task-list.html:1493`：多認 `skeleton` 與 `denied`（#1063） | 那一列仍寫「只認 `empty` 與 `error`」 |
| `offset` | `task-list.html` 已經不讀（#1063 改成 `page`） | **契約有、程式沒有**：同一列仍列 `offset` |

`/task-management/task-list` 這幾筆都出自 #1063，它改了程式卻沒有改 `navigation.mdx`。**建議**把 §各頁專屬 的 task-list 那一列改成 `page`（取代 `offset`）、補上 `blocked`、`can_create` 與 `view` 的兩個新值，並在「不靠網址的兩種狀態」的頁內原型開關補上這一頁的原型狀態切換列（`normal`、`skeleton`、`no-create`、`blocked-dataset`、`blocked-create`、`denied`，每一個都另有網址叫法）。本 skill 不改那份文件；`params` 欄照程式記，五個視圖已收為 `task-management/task-list#param-view-skeleton`、`#param-view-denied`、`#param-can-create-0`、`#param-blocked-dataset-analysis`、`#param-blocked-task-create`。

`tracker` 由 `sidebar.js` 讀，所以載入它的 18 個條目的 `params` 都多了這一個，與 `ap_stage`、`role` 等共用腳本參數同一個記法。

第十六次重跑時，`design/prototype/` 裡所有 `.get(...)` 的讀取（字面量與變數兩種）與上一版逐字相同（改動的檔只有 `role-settings.html` 與四個頁的英文字串，沒有一行碰到 `.get`），`navigation.mdx` 只多 `/admin/role-settings` 的兩列 `Inline` 與 §頁內原型開關 的五個值，不是網址參數，兩個方向仍各 0 筆。

第十五次重跑時，`design/prototype/` 裡所有 `.get(...)` 的讀取（字面量與變數兩種）與上一版逐字相同，`navigation.mdx` 也沒變，兩個方向仍各 0 筆。

第十三次重跑時的結果是兩個方向各 0 筆。

第七次重跑時（第八版）多了一筆：[Issue #422](https://github.com/label-suite/label-suite/issues/422) 在 `dataset-analysis-list.model.js:289` 與 `dataset-analysis-detail.html:1411` 新增 `error`（只認 `1`），**程式有、契約沒有**。建議把它補進 `navigation.mdx` §網址參數 的兩列資料集分析頁（本 skill 不改那份文件）。兩個視圖已收為 `#param-error`。

第八次重跑時（第九版）這一筆已關閉：`navigation.mdx` 的兩列資料集分析頁補上了 `error`，兩個方向又是各 0 筆。

第二版寫「兩個方向各 0 筆」而**那是錯的**，因為掃描法只找字面量 `.get('<名稱>')`，看不見把參數名放在表裡、以變數讀的寫法。獨立審查連續兩輪抓到四處這種寫法：

| 位置 | 名字從哪來 | 宣告新參數 |
| :--- | :--- | ---: |
| `task-detail.html:5624` | `URL_VIEW_STATE` | **19**（第十九版以前是 16） |
| `annotation-workspace.config.js:1963` | `LIST_VIEW_STATE_KEYS` ＋ `LIST_IDENTITY_KEYS` | **6** |
| `dataset-analysis-detail.html:1931` | `PROTOTYPE_ONLY_PARAMS` | 0（`s_state` 已在表上） |
| `sidebar.js:928` | 列舉既有鍵 | 0 |

兩輪的修法：[PR #400](https://github.com/label-suite/label-suite/pull/400) 把那 22 個名字補進 `navigation.mdx` 的契約，本版把掃描法改成兩步，所以 `params` 欄現在才是真的全集——`task-management/task-detail` 從 11 個變 **25** 個、`annotation/annotation-workspace` 從 9 個變 **13** 個。

這一條是 §網址參數 存在的理由——沒有它，契約隔天就會過期，而過期的契約比沒有契約更糟（`design-handoff` 第 3 步正是依它展開視圖）。**它前兩次執行都報了假的 0 筆**，所以 skill 現在明寫掃描要兩步走。

### 這一輪刻意做的三個判斷

這三個不是裁定，是**本次執行的判斷**，寫在這裡讓下一個人可以推翻：

1. **篩選參數不各自成一個視圖。** `?q=`、`?keyword=`、`?status=`、`?limit=`、`?offset=`、`?output_type=` 這類換的是**資料**不是版面，所以每個清單頁只收「預設」與「篩到空」兩種（`state-default`、`state-filtered-empty`），不為每個參數值各開一個視圖。要逐值展開的話，光 `task-list` 一頁就會有上百個。
2. **`?sim_logged_in=1` 在帳號頁算一個視圖**，即使它的可觀察結果是「本頁自動導走」。理由是 prototype 特地提供這個旗標來叫出那個行為，而規格 01-01 Q3 定義了它。
3. **`dataset-analysis-detail` 的八種輸出類型逐型成一個視圖**（統計與品質各八個，共 16 個）。理由是它們是**16 個獨立的 HTML 檔**，不是同一個版面的資料差異。

---

## 三、`docs/specs/` 的頁面 vs 畫面

22 份規格頁（不含 `index.mdx`、`glossary.mdx`、`00-prd.mdx`、`open-questions.mdx`），**20 份有視圖指向它**，2 份沒有。逐頁對照見 [`spec-index.md`](./spec-index.md)。問題回報的兩份都有畫面：`06-admin/03-report-management.mdx` ← `admin/report-management` 的 16 個視圖與 `shared/app-shell#role-super-admin-report-notification`；`07-shared/05-issue-report.mdx` ← `shared/issue-report` 的 19 個視圖。

### 規格有、畫面沒有：**2 筆**，兩筆都有紀錄

| 規格頁 | 為什麼沒有畫面 |
| :--- | :--- |
| `01-account/05-login-state.mdx` | PRD §Site Map 列在「不是獨立頁面」 |
| `05-dataset/03-ingestion-lineage.mdx` | 該頁 §已確認決議 **Q1**（維護者 2026-11-08 裁定）**刻意**不補畫面；建立者的入口在規格 03-02 第一步、出口在 03-03 的試標發布 |

PRD §Site Map 另外**四份**列為「不是獨立頁面」的規格**都有視圖指向它**，因為它們的行為落在別的東西上：

- `07-shared/01-sidebar.mdx` ← `shared/app-shell` 的四個視圖（主題、語言、收合、系統管理群組）
- `07-shared/02-workspace-tabs.mdx` ← `shared/app-shell#state-workspace-tabs`、`#param-ap-stage`
- `07-shared/03-denied-and-not-found.mdx` ← `task-management/task-detail#sim-403`、`task-management/task-list#param-unauthorized`
- `07-shared/04-notification-events.mdx` ← `shared/app-shell#modal-notification`

**第一版把 07-01／07-02 歸進「沒有畫面」是錯的**——同一節對 07-03／07-04 用的是相反的邏輯，而側欄的行為顯然落在 16 個畫面上。獨立審查抓到，已改。

### 畫面有、沒有規格可連：**2 筆**

| 畫面 | 說明 |
| :--- | :--- |
| `index` | 站台入口，只做 meta refresh 到登入頁。沒有規格描述它，也不需要 |
| `components-showcase` | living styleguide，開發與設計參考頁，不在產品導航流程內。它是 `design-system-setup` 取元件樣本的主來源 |

---

## 四、動態片段與素材

**22 個動態片段全部存在**（6 個 panel ＋ 16 個 partial），路徑是從兩個畫面的路徑對應表讀出來的、不是用檔名猜的。
`task-detail.html` 自己的註解寫明降級行為：某個 panel 載入失敗時只留下它的佔位符，其餘 panel 仍載入、其他分頁仍可用——已收為 `task-management/task-detail#state-panel-load-failed`。

`manifest.json` 一共指到 **675 個檔案路徑**（`loads` 339、`views[].evidence` 315、`screens[].file` 21），逐一確認存在，**0 筆缺失**。`loads` 一向收畫面間接載入的檔：`sidebar.js` 在掛側欄的 11 個畫面上注入 `issue-report.css` 與 `issue-report.js`（`loadIssueReportModule()`，`sidebar.js:145`），所以那 11 個畫面的 `loads` 都多這兩個檔；`admin/report-management` 是直接引用。`loads` 裡有兩個檔不在 `design/prototype/`：token 正本 `design/system/tokens/tokens.css` 與 `data-palette.css`，由 prototype 的兩個入口檔 `@import` 進來（#967），所以也算畫面載入的檔。

> **注入片段的素材路徑是相對於宿主文件寫的，不是相對於片段自己的目錄。** `task-detail.panels/work-log.html:74` 寫 `../../assets/icons/clock.svg`，那個相對路徑只有從 `pages/task-management/` 解得開。本檔第一版用片段自己的目錄當基準，所以 `clock.svg` 與 `file-text.svg`（`annotation-results.html:140`）被靜默丟掉，連帶讓下面那個「全文搜不到」的斷言變成假的。獨立審查抓到，已修。

### 本次抽取沒有碰到的 27 個檔

`design/prototype` 在版控裡共 131 個檔，本次抽取到 **104 個**。剩下 27 個：

| 類 | 數 | 檔 |
| :--- | ---: | :--- |
| 圖示 | 21 | `assets/icons/` 的 `arrow-left`、`bar-chart-3`、`bell`、`chevron-right`、`circle`、`corner-down-right`、`eye-off`、`globe`、`info`、`layout-dashboard`、`lock`、`log-out`、`mail`、`minus`、`more-horizontal`、`pencil`、`play-circle`、`search`、`settings`、`user`、`x` |
| Logo | 4 | `assets/logo/` 的 `banner`、`icon`、`logo-horizontal`、`social-preview` |
| 其他 | 2 | `README.md`（說明文件，不被載入）、`assets/analytics.config.example.json`（檔名自己寫著 example） |

**這 25 個素材的檔名在 prototype 的任何 HTML／CSS／JS 裡都搜不到**（逐檔以 basename 全文掃過；`lock.svg` 那一筆命中是 `clock.svg` 的子字串假陽性）。合理的解釋是畫面把 SVG 直接內嵌在 HTML 裡（`annotation-workspace.html` 的 ⓘ 圖示就是內嵌的 `<svg>`），所以 `assets/icons/` 的檔案沒人載入。

**但這只是抽取的結果，不是「它們沒用」的證明。** 本 skill 不做設計判斷，所以這一條留給 `design-system-setup` 在元件盤點時確認；若確認是死檔，那是 `design-gaps.md` 的材料。

---

## 五、無法重現的視圖

三筆。前兩筆**都是規格要求而畫面沒有**，而且都已經有單在追（[Issue #187](https://github.com/label-suite/label-suite/issues/187) 的第 1、2 項，維護者 2026-11-12 裁定先不做）。第三筆是 `design-gaps.md` G-40 要補的視圖，第四次重跑時實際叫不出來。

### 1. `annotation/annotation-list#state-loading`

- **卡在哪一步**：這一頁**沒有任何載入狀態可以叫出來**。python 掃 `annotation-list.html` 的 `skeleton`、`loading`、`載入` 三個字各 0 次。
- **對照**：同一個 repo 的 `task-detail.html`、`dashboard.html`、`profile.html` 各有一套骨架，而 `components-showcase.html` 也有正典的 §Skeleton 元件（Variant A pulse 與 Variant B shimmer）。所以缺的不是元件，是這一頁沒有接。
- **規格**：[04-01 §空的與找不到](../../../docs/specs/04-annotation/01-annotation-list.mdx#空的與找不到) 第 1、2 條要求「資料還沒讀進來時要顯示載入中，不得先顯示一張空表格或『目前尚無資料。』」，而且兩者必須明顯分得出來。
- **現況的後果**：讀取有延遲時畫面會先顯示「目前尚無資料。」——那句話的意思是「這個任務還沒發布資料」，與「還在讀」對使用者是兩回事。

### 2. `annotation/annotation-workspace#state-task-goal-and-instruction`

- **卡在哪一步**：右欄「任務說明」區只算繪**任務名稱**——`annotation-workspace.config.js` 的 `setText('guidelineSummaryText', taskName)`，而 `taskName` 取自 `currentProfile.nameZh`／`nameEn`。
- **規格**：[04-02 §右欄：說明與檔案、操作紀錄](../../../docs/specs/04-annotation/02-annotation-workspace.mdx#右欄說明與檔案操作紀錄) 第 6 條要求這一區「**依序承載三件事**：名稱、任務目標、操作指引」（打包當時的規則；#1294 起是名稱與操作指引兩件，不放任務目標）。
- **缺到什麼程度**：不只是沒有版位——那兩段的**內容在 prototype 裡不存在**，任務資料上也沒有對應欄位。所以這不是「叫不出來」，是「沒有東西可以叫」。

### 3. `task-management/task-new#state-banner-error`

- **卡在哪一步**：頂端錯誤橫幅 `#bannerError`（`task-new.html:236`）只有「下一步」的 click handler 會呼叫 `showBannerError()`（`:1653`–`:1688`）。但第一步與第三步每次輸入都跑 `revalidateCurrentStep()`（`:1139`），驗證不過就把「下一步」設成 disabled，所以那段 handler 永遠走不到。
- **實測**：清空任務名稱、把第三步抽樣筆數改成 0，「下一步」都是停用，橫幅不出現。
- **規格**：[03-02 §卡控機制](../../../docs/specs/03-task-management/02-task-new.mdx#卡控機制)。
- **待決**：G-40 的裁定要把它補成視圖，但畫面目前叫不出來。是畫面要改成讓按鈕可按、還是這個視圖本來就不該列，要維護者決定，本 skill 不判斷。

---

## 六、要維護者代看的

**無。**

本次核對全部以讀檔完成：HTML／CSS／JS 的實際內容、路徑對應表、URL 參數（逐檔掃 `.get('<名稱>')`）、規格章節錨點（逐一比對標題的 slug）。沒有任何一條結論依賴把畫面開起來看。

需要真的開畫面才驗得到的事（例如某個視圖算繪出來好不好看、素材在瀏覽器裡載不載得起來），本 skill 不做判斷，也不在交付包的範圍內。

---

## 七、重跑怎麼比

`manifest.json` 的 `source` 釘了四個 sha。下一次執行先比它們：

| 情況 | 做法 |
| :--- | :--- |
| 四個都沒變 | 產出應該與這一版相同（`generatedAt` 除外） |
| 有變 | 逐一列出新增、移除、受影響的視圖，並把受影響視圖所屬的批次標成「應重驗」，寫進本檔的「本次重跑」一節 |

`referenceDesignDocs`（原始 repo 的設計文件）**不在比對範圍**：它只是參照，不是現況證據。

**受影響的判定只看證據**：某個視圖的 `evidence` 或 `spec` 指到的檔變了，它就是受影響。`manifest.json` 的 `screens` 與 `views` 都依 `id` 字典序排，所以 diff 讀得出來。

**但只看證據不夠。** 參數驅動的視圖大多不以 `navigation.mdx` 為 `evidence`，所以改動那份文件時，它們一個都不會被這條規則點到。§九 因此改成兩欄並列，第二欄是「該批的參數驅動視圖」；兩次重跑的紀錄都照這個格式寫。

---

## 八、共用外殼 `shared/app-shell`

`design/prototype/pages/shared/sidebar.js` 被 19 個畫面裡的 **17 個**載入（只有 `index.html` 與 `components-showcase.html` 沒有），而它自己有 **15 個狀態**：

| 視圖 | 證據（摘要） |
| :--- | :--- |
| `#state-theme-dark` | 主題鈕 `sidebar.js:2315`／`:2277`；載入 `theme.js` 的 12 頁走它的 `setChoice()`（`sidebar.js:505`–`:508` 提前 return），其餘 5 個帳號頁走 `:511`／`:515` |
| `#state-lang-en` | `#langToggle` `sidebar.js:2269`／`#mobileLangToggle` `:2273` → `applyGlobalLanguage()` `:568` |
| `#state-sidebar-collapsed` | **桌機**（`sidebar.js:656` 的 `min-width: 768px`）收合 → `body.sidebar-collapsed` `:3047` |
| `#state-mobile` | `sidebar.css` 的 `@media (max-width: 767px)`：另一套版面，另有 `#mobileLangToggle`／`#mobileThemeToggleBtn`／`#mobileIssueReportBtn`／`#mobileLogoutBtn` |
| `#state-user-chip` | `#userAvatar` `sidebar.js:2332`、`#userName`、`#roleIndicator` `:2335`；頭像取自 `label-suite-profile-avatar` `:58` |
| `#state-logout` | `#logoutBtn` `sidebar.js:2338`／`#mobileLogoutBtn` `:2293`，一次清掉 7 個 storage 鍵，再加問題回報的 3 個 sessionStorage 鍵（`:2560`） |
| `#modal-notification` | `#notificationDropdown` `sidebar.js:2620`、`#notifMarkAllBtn` `:2635`、`#notificationBadge` |
| `#modal-shortcut` | `#shortcutHelpModal` `sidebar.js:2343`，開關在 `:2569` |
| `#role-super-admin` | `sidebar.js:679` 在不是 `super_admin` 時隱藏 `#navAdminItem` `:802` |
| `#state-admin-submenu-open` | `sidebar.js:682`–`:684` 的 `System Administration` 子選單：桌機且未收合才展開成三個連結（第三個是回報管理，`#navAdminSubReports` `:869`） |
| `#state-active-task-type` | `labelsuite.activeTaskType` `sidebar.js:7` 決定標記作業那一項的標籤與 `#roleIndicator`；那一項的連結另帶 `entry=nav`（`sidebar.js:2179`–`:2181`，#610） |
| `#state-workspace-tabs` | 頁籤列 `workspace-tab-bar` `sidebar.js:1722`、總覽選單、重開、全部關閉與三種通知；6 個 sessionStorage 鍵 |
| `#param-ap-stage` | **任務詳情**才讀（`pageKind`，`sidebar.js:959`）：`:966`／`:969` 設 `stageBadge` → `data-stage-badge` `:1450` |
| `#param-tracker-off` | `isIssueTrackerConfigured()` `sidebar.js:65`：`?tracker=off` 記進 sessionStorage，`#issueReportBtn` `:2312`／`#mobileIssueReportBtn` `:2290` 不畫、回報視窗不載入 `:2537` |
| `#role-super-admin-report-notification` | 系統管理員才看得到的通知「有新的問題回報」：模擬通知 `report-R-0043` `sidebar.js:2666`，`visibleNotifs()` `:2802` 依角色過濾，`renderNotif()` `:2852` |

### 為什麼它自成一個條目

這些狀態**屬於同一組元件**，不是 16 組。維護者 2026-11-16 裁定走「一個 `shared/app-shell` 條目」，而不是把同一組狀態複製進 16 個畫面的 `views`（以 13 個狀態算就是 208 筆重複，而下游盤元件時還要自己收回 13 組）。

代價是它**不是 HTML 入口**，所以 `design-handoff` 的「畫面＝一個 HTML 入口」定義跟著放寬了——skill 的 §穩定 ID 新增一段寫明判準是**「這組狀態由誰擁有」**，不是「它出現在幾個畫面上」。

條目帶一個 `hosts` 欄位列出載入它的 17 個畫面，所以 `sidebar.js` 改動時，受影響的範圍查得到。

### 這個條目改過兩次，兩次都是審查抓的

| 輪次 | 問題 |
| :--- | :--- |
| [PR #394](https://github.com/label-suite/label-suite/pull/394) | 外殼的視圖**一個都沒收**。當時先放進 `uncollected` 欄位，因為補成視圖要改資料形狀 |
| [PR #397](https://github.com/label-suite/label-suite/pull/397) 第一版 | 建了條目，但**只收六個狀態**，而且把 `#modal-notification` 與 `#modal-shortcut` 記成 `dashboard/dashboard` 的視圖——那兩套程式**整個在 `sidebar.js` 裡**（`dashboard.html` 全檔 `notif` 出現 **0 次**），正好違反同一張 PR 新寫進 skill 的那條判準。現在 13 個 |

第二次的教訓和第一次一樣：**我數了「我想到的」，沒有把那兩個檔從頭讀到尾**。

### 一個仍然成立的觀察

`b1` 的另外八個條目裡，**只有 `account/profile` 算繪側欄**；其餘七個（兩個根層入口與五個帳號頁）都不算繪——那五個帳號頁載入 `sidebar.js` 只是為了那段登入導向判斷。所以 `b1` 要定的共用元件裡最大的一組，主要靠這個外殼條目承載。

### 第二個共用外殼 `shared/issue-report`

回報視窗（規格 07-05）的程式與樣式是 `pages/shared/issue-report.js` 與 `.css`。它**不由任何一頁定義**：`sidebar.js` 在掛側欄的 11 個畫面上注入它（`loadIssueReportModule()`，`sidebar.js:145`），`admin/report-management` 另外直接引用它來畫追蹤碼那一行與回放。依 §穩定 ID 的判準（「這組狀態由誰擁有」），它自成一個條目，`hosts` 是那 12 個畫面。

它和 `shared/app-shell` 分開，而不是併進側欄的條目：回報視窗的狀態都在 `issue-report.js` 裡（側欄只放兩顆入口鈕與 `tracker` 開關），而且它另有一個不經側欄的宿主（`report-management` 的追蹤碼那一行與回放）。入口鈕本身與 `?tracker=off` 收在 `shared/app-shell`。

19 個視圖：

| 類 | 視圖 |
| :--- | :--- |
| 新回報 | `#state-new`、`#state-form-errors`、`#state-success`、`#state-from-trace`（從追蹤碼那一行打開；目前只有 `report-management` 的「讀不到清單」那一行叫得出來） |
| 我的回報 | `#tab-mine`、`#tab-mine-detail` |
| 錄製 | `#modal-record-explain`、`#state-recording`（錄製中標示，以及錄製中再打開視窗的警告）、`#state-recording-attached`、`#state-recording-limit`（以改 sessionStorage 叫出 5 分鐘上限）、`#state-replay` |
| 視窗最下方原型狀態列的 7 個非「正常」值 | `#proto-rate-limit`、`#proto-offline`、`#proto-server-error`、`#proto-tracker-down`、`#proto-stale`、`#proto-no-reports`、`#proto-no-errors` |
| 版面 | `#state-mobile` |

送出中（「送出中」約 0.7 秒）與重送中（`report-management` 的「重送中」約 0.9 秒，#1083 拿掉了刪節號）是計時器裡的過渡態，不各自成一個視圖，寫在它們所屬視圖的重現步驟裡。

---

## 九、重跑紀錄

### 第二十次（未完成）

`design/prototype/` 從 `a5804ff` 起改了 82 個檔，`docs/specs/` 改了 33 個檔，每一個視圖的 `evidence` 或規格都碰到了。量太大，[Issue #1105](https://github.com/label-suite/label-suite/issues/1105) 只比對差異、重驗第一批比對用到的兩個畫面，**沒有重新盤點，所以 `manifest.json` 仍釘在 `a5804ff`，`check-handoff-pin.mjs` 的警告也還在**。以下以 2026-12-28 的 prototype tree `7188690a80fa` 計算，之後原型再改（例如 #1491）要重算。

| 批次 | 受影響視圖 | 狀態 |
| :--- | ---: | :--- |
| `b1-shared-account` | 69／69 | **應重驗，還沒做**：`shared/sidebar.js` 與 `shared/issue-report.js` 改得最多；`shared/date-range-picker.js` 的選取預覽已補進元件規格 |
| `b2-admin-dashboard-task` | 95／95 | **應重驗**：`task-list` 12 個與 `task-new` 7 個已重驗（#1105）；`report-management`、`role-settings`、`user-management`、`dashboard`、`task-detail` 共 76 個還沒做 |
| `b3-annotation-review` | 27／27 | **應重驗，還沒做**：兩頁都大改，而且 #1491 還會再改 |
| `b4-dataset-sweep` | 32／32 | **應重驗，還沒做**：`dataset-analysis-detail` 的品質分頁改寫 |

重跑時已知要補的：

- 新畫面 `design/prototype/pages/account/policy-consent.html` 沒有條目。
- 參數比 `manifest.json` 多：每一頁的 `task_roles`、`sim_notifications`，有側欄的頁的 `sim_report`，列表頁的 `sort`、`sim_many`；`annotation-list` 與 `task-detail` 各多十個以上的 `sim_*`。這份清單只掃字面量，表格驅動的讀取要照 `design-handoff` 的兩步再掃一次。

### 第十九次（本版）

上一版釘在 `b73ed9aa`（2026-12-16，#1089）。本次由 [Issue #1093](https://github.com/label-suite/label-suite/issues/1093) 觸發：任務詳情的原型照 #763、#764、#766 的裁定與維護者 2026-12-16 核准的畫面更新；同時併入 main 上的 #1083（回報管理的重送鈕）、#1096（logo 素材）與幾份規格修訂。**沒有移除條目或視圖；新增 15 個視圖，全在 `task-management/task-detail`**（條目 21、視圖 208 → 223）。

`design/prototype/` 改過的檔：

| 檔 | 改了什麼 | 單 |
| :--- | :--- | :--- |
| `task-management/task-detail.html`、`.config.js`、`task-detail.panels/` 的 overview、settings、member-management、annotation-progress、work-log | 概覽、設定五個區塊、成員管理照規格 03-03 與裁定改；新增整頁載入失敗、載入中骨架、不帶 `task_id`、儲存影響確認、已重設為預設值、關掉隔離、沒有仲裁者的發布確認、設定儲存中與失敗、成員操作確認、成員搜尋與邀請的載入與失敗等狀態；`params` 欄多 8 個（§二） | #1093 |
| `admin/report-management.html` | 重送中的鈕文字由「重送中…」改成「重送中」（第 601 行） | #1083 |
| `assets/logo/` 的 `banner.svg`、`logo-horizontal.svg`、`social-preview.svg`，新增三個 `.source.svg` 與 `social-preview.png` | 字形外框化的 logo；沒有任何視圖以它們為 `evidence` | #1096 |

`docs/prototype/navigation.mdx` 到 1.5.0（任務詳情的參數契約）；`docs/specs/` 有 9 個檔變了：03-01、03-02、03-03 與 03 的 index、04-02 與 04 的 index、07-01、07-02、07-03（#1092、#1097 等規格修訂）。

| 欄位 | 第十九版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `b73ed9aa5c36` | `a5804ff21547` | 必然變（#1093 分支最後一個改 prototype 的提交，已併入 main） |
| `prototypeTree` | `1e0b9c0a639e` | `1301863eaa87` | **變了** |
| `specsTree` | `95fe333afde8` | `8ce21898090b` | **變了** |
| `navigationBlob` | `8a7563d5e005` | `14e427efdba1` | **變了**（1.5.0） |

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增視圖 | 15 | `task-management/task-detail` 的 `#param-view-error`、`#param-view-skeleton`、`#state-no-task-id`、`#modal-save-impact`、`#state-sampling-reset`、`#modal-isolation-off`、`#sim-settings-save-error`、`#sim-settings-save-status-changed`、`#state-review-no-reviewers`、`#modal-publish-no-arbiter`、`#modal-member-action`、`#sim-member-search-loading`、`#sim-member-search-error`、`#sim-invite-error`、`#sim-no-mail` |
| 移除條目或視圖 | 0 | |
| `params` 欄 | 1 | `task-management/task-detail` 多 `ar_limit`、`mm_limit`、`wl_limit`、`view`、`sim_member_search`、`sim_invite_error`、`sim_settings_save`、`sim_no_mail` |
| 改寫 | 5 | `task-detail#role-annotator`、`#state-loading`、`#state-task-not-found` 的行號與說法（載入中改成標頭與內容區都是骨架、切分頁只有內容區變骨架；找不到任務指向不帶 `task_id` 的新視圖）；`admin/report-management` 兩個重送視圖的鈕文字改成「重送中」（#1083） |
| 受影響（兩條規則取聯集） | 128／223 | b1 35、b2 76、b3 17、b4 0：`task-detail` 34 個（原型與 03-03、07-03 規格）、`task-list` 12 個（03-01、07-03）、`task-new` 7 個（03-02）、`report-management` 16 個（原型）、`annotation-workspace` 15 個（04-02）、`shared/app-shell` 13 個（07-01、07-02）、`shared/issue-report` 1 個（`report-management.html` 是它的 `evidence`）；其餘是 `navigation.mdx` 為 `evidence` 的視圖 |

這次沒有重跑 `scripts/compare-prototype-styles.mjs`：它比的是 token 改動對畫面的影響，本次沒有動 `design/system/tokens/`。

### 應重驗的批次（第十九次）

| 批次 | 受影響視圖 | 判斷 |
| :--- | ---: | :--- |
| `b1-shared-account` | 35／69 | **應重驗**：21 個只因 `navigation.mdx` 是 `evidence`（帳號六頁、`index`、`components-showcase`），畫面沒變；`shared/app-shell` 13 個因 07-01、07-02 規格修訂；`shared/issue-report` 1 個因 `report-management.html`（只改重送鈕文字） |
| `b2-admin-dashboard-task` | 76／95 | **應重驗**：`task-detail` 34 個，畫面確實變了（新視圖 15 個、成員清單多專案負責人列、設定區塊的檢查與文案），元件規格預期會動——`modal` 多儲存影響確認、發布確認、成員操作四種內文，`skeleton` 多標頭骨架，`state-panel` 多整頁載入失敗，`toggle-switch` 的資料隔離改成關掉當下確認；`report-management` 16 個只是重送鈕文字；`task-list` 12 個、`task-new` 7 個因規格修訂；`role-settings` 6 個、`user-management` 1 個只因 `navigation.mdx` |
| `b3-annotation-review` | 17／27 | **應重驗**：`annotation-workspace` 15 個因 04-02 規格修訂，`annotation-list` 2 個只因 `navigation.mdx`；畫面沒變 |
| `b4-dataset-sweep` | 0／32 | 不用重驗 |

重驗要看的文字：回報管理的重送中是「重送中」（不帶刪節號，#1083）；任務詳情的新狀態文案以 #763、#764、#766 的「Ready gate：缺的畫面已核准」留言與 #1093 的裁定為準。

### 第十八次

上一版釘在 `44109874`（2026-12-16，#1081）。本次由 [Issue #1089](https://github.com/label-suite/label-suite/issues/1089) 觸發：維護者 2026-12-16 裁定（#1087）頁碼式表格的網址一律記 `page`（從 1 起算）與 `limit`、不記 `offset`，四頁原型照此改讀寫，`check-handoff-pin` 因而警告。**沒有新增或移除條目與視圖**（條目 21、視圖 208），只有 `params` 欄與行號、重驗標記有變。

之後 `design/prototype/` 有 6 個檔變了，都只動網址的讀寫與註解：

| 檔 | 改了什麼 | 單 |
| :--- | :--- | :--- |
| `admin/user-management.html` | 讀 `page`（`^[1-9]\d*$`，不合的值忽略）、寫 `page`（大於 1 才寫）；`:996` 註解改 `limit / page` | #1089 |
| `annotation/annotation-list.html` | 同上；`:1431` 註解改 `limit/page`。第 1098 行之後的行號下移 2 行；`writeListStateParams()` 另加一行 `params.delete('offset')`，網址上殘留的舊 `offset` 不會留著 | #1089 |
| `annotation/annotation-workspace.config.js` | `LIST_VIEW_STATE_KEYS` 的 `offset` 換成 `page`（行號不變） | #1089 |
| `dataset/dataset-analysis-list.model.js`、`.js` | 讀 `page` 換算內部的 `state.offset`、寫 `page`（行號不變） | #1089 |
| `components-showcase.html` | 分頁註記改 `limit/page`（行號不變） | #1089 |

`docs/prototype/navigation.mdx` 由 1.4.1 起把四頁的列改成 `page`（`navigation.mdx` 的 blob 因此變了）；`docs/specs/` 只有 `06-admin/03-report-management.mdx` 與 `07-shared/05-issue-report.mdx` 兩個檔變了（#1073 之後的修訂，不是本單）。

| 欄位 | 第十八版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `44109874d8c1` | `b73ed9aa5c36` | 必然變（本分支的最後一個 prototype 提交，審查後又補了一行 `params.delete('offset')`） |
| `prototypeTree` | `33a9ca2a6a49` | `1e0b9c0a639e` | **變了** |
| `specsTree` | `8bd4995b97cb` | `95fe333afde8` | **變了** |
| `navigationBlob` | `2cc2f7afd697` | `8a7563d5e005` | **變了**（1.4.1） |

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增、移除條目或視圖 | 0 | |
| `params` 欄 | 4 | `admin/user-management`、`annotation/annotation-list`、`annotation/annotation-workspace`、`dataset/dataset-analysis-list` 都由 `offset` 改成 `page` |
| 改寫（只換行號） | 3 | `annotation/annotation-list#param-entry-nav`（`annotation-list.html` 的第 2371、2513 行改第 2369、2511 行）、`#param-notice-no-actionable-review`（第 2550 行改第 2548 行）、`#state-task-not-found`（第 2336 行改第 2334 行）。使用者管理的視圖引用的第 531 行在改動之前，不動 |
| 受影響（依 `evidence` 規則） | 71／208 | b1 22、b2 23、b3 22、b4 4。多數是因為 `navigation.mdx` 是它們的 `evidence`，b3 另有 `annotation-list.html`、`annotation-workspace.config.js`，b4 有 `dataset-analysis-list.model.js` |
| 受影響（規格） | 36／208 | b1 20、b2 16：都是 06-03 與 07-05 兩份規格的修訂所致 |
| 受影響（合計，兩條規則取聯集） | 100／208 | b1 42、b2 32、b3 22、b4 4 |

這次沒有重跑 `scripts/compare-prototype-styles.mjs`：改動只在網址的讀寫與註解，沒有碰任何 CSS、標記或文案，逐頁比對不會有差異。

### 應重驗的批次（第十八次）

| 批次 | 受影響視圖 | 判斷 |
| :--- | ---: | :--- |
| `b1-shared-account` | 42／69 | **應重驗**：依規則 22 個視圖因 `navigation.mdx`（含 `index`、`components-showcase` 兩個條目）受影響、20 個因 07-05 規格修訂受影響（`shared/issue-report` 19 個、`shared/app-shell` 1 個）。畫面本身沒有變：`components-showcase` 只動一行註解 |
| `b2-admin-dashboard-task` | 32／80 | **應重驗**：`admin/user-management` 6 個視圖（原型改了 `page` 的讀寫）、`admin/report-management` 16 個（06-03 規格修訂）、`admin/role-settings` 6 個與 `task-management/task-new` 4 個（`navigation.mdx`） |
| `b3-annotation-review` | 22／27 | **應重驗**：`annotation-list` 12 個、`annotation-workspace` 10 個，`evidence` 指到改過的檔；行為上只有清單網址的 `page` 與轉手回清單的參數，預期重驗後元件規格不變 |
| `b4-dataset-sweep` | 4／32 | **應重驗**：`dataset-analysis-list` 的 4 個視圖，`evidence` 含 `dataset-analysis-list.model.js` |

重驗要看的文字只有一處：頁碼式表格的網址是 `page`（從 1 起算），不是 `offset`；UXC-11 的落點與引用行號已由 #1089 對齊，這次不再動。

### 第十七次

上一版釘在 `580c1ea5`（2026-12-08，#986）。本次新增兩個條目：畫面 `admin/report-management`（`navigation.mdx` 與 `pages/` 同時多這一頁，§一）與共用外殼 `shared/issue-report`（§八）；`navigation.mdx` 多四列 `Inline`（§二）；規格多 06-03、07-05 兩份，都有畫面（§三）；prototype 多 3 個檔，都抽到了（§四）；`shared/app-shell` 多兩個狀態（§八表格最後兩列）。網址參數的兩步掃描與上一版相比多 4 行、少 2 行，其餘逐字相同（以變數讀的四處都沒動），結果見 §二。

**更正上一版的兩處錯誤。** 一、§八「一個仍然成立的觀察」原本寫六個帳號頁都不算繪側欄，那是錯的：`profile.html` 從匯入起就呼叫 `mountSidebar()`，核對回報視窗的 `hosts` 時查出。二、`shared/app-shell#state-workspace-tabs` 的 `workspace-tab` 出現次數早在 `f036f42b` 就是 46，上一版仍寫 45。

之後 `design/prototype/` 有 3 張單、9 個檔：

| 檔 | 改了什麼 | 單 |
| :--- | :--- | :--- |
| `admin/report-management.html`（新） | 回報管理頁：清單、詳情面板、回放、重送、刪除錄製的確認、處理紀錄、`?report=`、頁面底部的原型狀態切換列（五個值） | #1073 |
| `shared/issue-report.js`、`.css`（新） | 回報視窗：新回報、我的回報、錄製、回放、追蹤碼那一行、視窗最下方的原型狀態列（七個值） | #1073 |
| `shared/sidebar.js`、`.css` | 「回報問題」入口（桌機在快捷鍵總覽旁、手機在品牌列）、`?tracker=` 開關、注入回報視窗、系統管理次選單第三項「回報管理」、系統管理員的「有新的問題回報」通知、登出多清 3 個 sessionStorage 鍵。行號整個下移 | #1073 |
| `account/profile.html` | 通知設定第七列「有新的問題回報」，只有系統管理員看得到 | #1073 |
| `admin/user-management.html` | 管理分頁多「回報管理」 | #1073 |
| `admin/role-settings.html` | 管理分頁多「回報管理」；任務角色層 23 格改成鎖住的固定格（`data-lock="off"`）。行號下移 | #1073、#1064 |
| `task-management/task-list.html` | 原型狀態切換列（骨架列、不能建立任務、兩種擋下說明、無權限畫面），`page` 取代 `offset`，`blocked`／`can_create` 參數，`view` 多 `skeleton`／`denied`，英文字串照 03-01 Q31，任務只顯示單一名稱。行號整個下移 | #1063 |

`docs/specs/` 有 20 個檔變了，含新增的 `06-admin/03-report-management.mdx` 與 `07-shared/05-issue-report.mdx`（#1070），其餘出自 #1070、#730、#729、#759、#760、#761、#989、#995、#996、#1004、#1012、#1019、#1022、#1073；`navigation.mdx` 升到 1.4.0。本次由 [Issue #1081](https://github.com/label-suite/label-suite/issues/1081) 觸發：PR #1078（#1073）合併後 `check-handoff-pin` 開始警告。

| 欄位 | 第十七版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `580c1ea5c844` | `44109874d8c1` | 必然變（合併 #1082 的 commit，當時的 main） |
| `prototypeTree` | `013eed4de23f` | `33a9ca2a6a49` | **變了** |
| `specsTree` | `4943fcfc6fec` | `8bd4995b97cb` | **變了** |
| `navigationBlob` | `ca864544c018` | `2cc2f7afd697` | **變了**（1.4.0：新增 `/admin/report-management` 一節與四列 `Inline`、兩個管理頁的分頁轉場、§Shared Sidebar 導覽的次選單與回報入口、§網址參數 的 `tracker` 與 `report`、頁內原型開關與 4 個 sessionStorage 鍵） |

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增條目 | 2 | `admin/report-management`（b2，16 個視圖）、`shared/issue-report`（b1，19 個視圖，見 §八） |
| 新增視圖（既有條目） | 8 | `shared/app-shell#param-tracker-off`、`#role-super-admin-report-notification`；`account/profile#role-super-admin`（通知設定第七列）；`task-management/task-list#param-view-skeleton`、`#param-view-denied`、`#param-can-create-0`、`#param-blocked-dataset-analysis`、`#param-blocked-task-create`（task-list 的五個視圖也各自對到原型狀態切換列的一個值） |
| 移除 | 0 | |
| 改寫 | 23 | 只換行號為主：`shared/app-shell` 的 13 個視圖全部（`sidebar.js` 行號下移；`#state-admin-submenu-open` 另改成三個連結、`#state-logout` 補上 3 個 sessionStorage 鍵、`#state-mobile` 補上 `#mobileIssueReportBtn`、`#state-theme-dark` 的 11 頁改 12 頁、`#state-workspace-tabs` 的出現次數更正為 46）；四個帳號頁的 `#sim-logged-out`（`sidebar.js` 的註解行）；`account/profile#sim-no-mail`；`admin/role-settings` 的 `#modal-dirty`、`#proto-load-error`、`#state-stored-invalid`；`admin/user-management#modal-edit`；`task-management/task-list#param-view-error`。舊行號逐一以 diff 的 hunk 換算、再以新行的內容比對過，ID 都不變 |
| `loads` 欄 | 11 | 掛側欄的 11 個畫面各加 `issue-report.css`、`issue-report.js`（`sidebar.js` 注入） |
| `params` 欄 | 18 | 載入 `sidebar.js` 的 18 個條目加 `tracker`；`task-management/task-list` 另外去掉 `offset`、加 `blocked`、`can_create`、`page` |
| `hosts` 欄 | 1 | `shared/app-shell` 加 `admin/report-management` |
| 受影響（畫面自己的檔變了） | 17 個條目 | 載入 `sidebar.js` 的 16 個舊畫面與 `shared/app-shell`。內容真的變了的是 `account/profile`、`admin/role-settings`、`admin/user-management`、`task-management/task-list`；其餘 12 個只因為 `sidebar.js`／`.css` 變了 |
| 受影響（依 `evidence` 規則） | 73／165 | b1 39、b2 29、b3 5、b4 0（舊視圖；多數是因為 `navigation.mdx` 與 `sidebar.js` 是它們的 `evidence`） |
| 受影響（規格） | 57／165 | b1 18、b2 39、b3 0、b4 0（舊視圖）。新的 43 個視圖另外指向 06-03、07-05、01-04、03-01 與 07-01。**所有 `spec` 錨點仍然解得到**（209 個，以 `scripts/check-specs.mjs` 的 `slug()` 逐一核對） |

**逐頁比對。** 以 `node scripts/compare-prototype-styles.mjs --base 580c1ea5 --limit 0`（18 頁 × 淺色與深色）對上一版釘選比對：**掛側欄的 11 頁都有差異，帳號頁五頁與 `components-showcase` 0 差異**，`admin/report-management` 在舊版不存在（元素數 0 → 425）。差異的來源逐頁看新出現的元素 id：

| 頁 | 元素數 | 新出現的元素 |
| :--- | :--- | :--- |
| `annotation-list`、`annotation-workspace`、`dashboard`、`dataset-analysis-list`、`dataset-analysis-detail`、`task-new` | 各 +14 | 只有側欄的 `#issueReportBtn`、`#mobileIssueReportBtn`、注入的 `#issueReportScript` 與次選單的 `#navAdminSubReports`；其餘差異是元素序號整列位移 |
| `admin/user-management` | +15 | 同上，加管理分頁 `#tabReports` |
| `account/profile` | +29 | 同上，加通知設定第七列（`#notifE7Row`，預設隱藏） |
| `admin/role-settings` | +107 | 同上，加 `#tabReports` 與任務角色層 23 格的鎖住外框（#1064） |
| `task-management/task-list` | +52 | 同上，加擋下說明、無權限畫面、骨架列的載入狀態與原型狀態切換列（#1063） |
| `task-management/task-detail` | +52 | 比對腳本不帶參數開這一頁，預設角色會被導到 `task-list`（見 `#role-annotator`），所以量到的是 task-list 的差異，不是任務詳情本身 |

token 宣告的差異 194 筆全部是「`report-management` 這一頁新增」（舊版沒有這一頁），舊頁 0 筆。

規格這一側的改動：

| 性質 | 單 | 頁 |
| :--- | :--- | :--- |
| **與本次 prototype 改動同一件事** | #1070（新增 06-03、07-05，並接進 PRD、01-04、06-01、06-02、07-01、07-04）↔ #1073；`5d5b3c8f`（#1073）只跟著改 07-01 引用的行號 | 06-03、07-05 與接入的各頁 |
| **與本次 prototype 改動同一件事** | 03-01 與 07-02 的任務列表裁定（#730）↔ #1063；06-02 任務角色層固定格（#1019）↔ #1064 | 03-01、07-02、06-02 |
| 規格改了、prototype 沒有跟著改 | #759、#760、#761（03-02 新增任務）、#989（01-04、02-01 權限收窄）、#729（06-02 的裁定與無權限畫面）、#995／#996（06-02 稽核時區）、#1012（06-01、06-02 的 Esc 規則） | 03-02、01-04、02-01、06-01、06-02 |
| 只改交付進度欄、詞彙表或摘要 | #1004、#1022 與上列各單的 index、glossary、open-questions 改動 | 各模組 index、glossary、open-questions |

「規格改了、prototype 沒有跟著改」那一類依維護者 2026-11-30 的裁定處理：不在重跑時逐條核對，改在各功能的 Ready gate 對照規格與 prototype 時處理。

### 應重驗的批次（第十七次）

| 批次 | 畫面自己的檔變了 | 新增視圖 | 受影響視圖（規格） | 判斷 |
| :--- | :--- | ---: | ---: | :--- |
| `b1-shared-account` | `shared/app-shell`（`sidebar.js`／`.css`）、`account/profile`；新條目 `shared/issue-report` | 22 | 18／47 | **應重驗 `shared/app-shell`**（回報問題入口、次選單第三項、系統管理員的新回報通知、`tracker=off`）、**`account/profile`**（通知設定第七列），**並新建 `shared/issue-report` 的元件規格**；其餘五個帳號頁與兩個根層入口 0 差異，不必重驗 |
| `b2-admin-dashboard-task` | 三個管理頁、`dashboard/dashboard`、三個任務頁；新條目 `admin/report-management` | 21 | 39／59 | **應重驗 `admin/role-settings`、`admin/user-management`**（管理分頁多一個；role-settings 另有任務角色層的固定格）、**新建 `admin/report-management`**，以及 **`task-management/task-list`**（#1063 的原型狀態切換列與五個新視圖，不在 #1081 原本列的範圍裡，但畫面確實變了）；`dashboard`、`task-new`、`task-detail` 只多側欄的入口，跟著 `shared/app-shell` 的重驗即可 |
| `b3-annotation-review` | `annotation-list`、`annotation-workspace`（只因 `sidebar.js`） | 0 | 0／27 | **應重驗**：依 `evidence` 規則有 5 個視圖受影響——`annotation/annotation-list#param-entry-nav`、`#param-view-empty`、`annotation/annotation-workspace#state-submitted-next`（`evidence` 含 `navigation.mdx`）與 `annotation/annotation-workspace#role-annotator`、`#role-reviewer`（`evidence` 含 `sidebar.js`）。逐頁比對的差異只有側欄的回報入口，所以預期重驗只確認這 5 個視圖的重現步驟與畫面沒變 |
| `b4-dataset-sweep` | `dataset-analysis-list`、`dataset-analysis-detail`（只因 `sidebar.js`） | 0 | 0／32 | **不必重驗**：32 個視圖沒有一個的 `evidence` 或 `spec` 指到變了的檔（`sidebar.js` 只在 `loads` 裡）；逐頁比對的差異只有側欄的回報入口，由 `b1` 的 `shared/app-shell` 重驗承接 |

**要重驗的是 `b1` 的 `shared/app-shell`、`account/profile` 與新的 `shared/issue-report`，`b2` 的 `admin/role-settings`、`admin/user-management`、新的 `admin/report-management` 與 `task-management/task-list`，以及 `b3` 依 `evidence` 規則受影響的 5 個視圖。** 只有 `b4` 不必重驗。 `design-system-setup` 另要跟上的文字：引用 `sidebar.js` 行號的頁面與元件規格已由 `5d5b3c8f` 對齊，這次不再動。

### 第十六次

上一版釘在 `0fe9ed8`（2026-12-08，#978）。之後 `design/prototype/` 有 1 張單、5 個檔：[#980](https://github.com/label-suite/label-suite/issues/980)（PR #984）改了 `admin/role-settings.html`（+721／−144 行），並把英文的系統管理員標示由 `Super Admin` 改成 `System Admin`，連帶改了四個頁的英文字串。`docs/specs/` 只有 `06-admin/02-role-settings.mdx` 變了（[#979](https://github.com/label-suite/label-suite/issues/979)，新增 Q15–Q22）；`navigation.mdx` 升到 1.3.3。本次由 [Issue #986](https://github.com/label-suite/label-suite/issues/986) 觸發：#978 的交付包釘在 #984 之前。

| 欄位 | 第十六版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `0fe9ed882612` | `580c1ea5c844` | 必然變（合併 #985 的 commit） |
| `prototypeTree` | `5fbd8e6b3844` | `013eed4de23f` | **變了** |
| `specsTree` | `311e7d442549` | `4943fcfc6fec` | **變了** |
| `navigationBlob` | `757ed6301986` | `ca864544c018` | **變了**（1.3.3：`/admin/role-settings` 的轉場表補兩列 `Inline`，§頁內原型開關補這一頁的五個 `showState()` 值；這一頁仍不讀網址參數） |

變動的 prototype 檔：

| 檔 | 改了什麼 | 單 |
| :--- | :--- | :--- |
| `admin/role-settings.html` | 767 以下的行動版矩陣（`#mobileMatrix`：先選系統角色或任務角色、再選一個角色）；頁面底部的原型狀態切換列（`proto-btn`，五個 `showState()` 值）；讀不到矩陣的橫幅 `#loadErrorBanner`；已儲存的設定有問題的橫幅 `#storedInvalidBanner` 改成帶標題、說明與「重試」；一般儲存失敗的錯誤通知與「儲存內容不合法」的格子外框與格下文字；沒有變更就按儲存直接回閱覽模式；鎖頭提示文字；英文系統管理員改 `System Admin`。這個檔的行號整個下移 | #980 |
| `account/profile.html`、`admin/user-management.html`、`task-management/task-list.html`、`dashboard/dashboard.i18n.js` | 只改英文字串：`Super Admin` → `System Admin`（各 1–2 行，行數不變，沒有任何行號下移） | #980 |

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 5 | `admin/role-settings#proto-load-error`、`#proto-save-error`、`#proto-save-invalid`（原型狀態切換列的三個狀態；`#state-stored-invalid` 同一個狀態也多了這個叫法，ID 不變）、`#state-mobile`、`#state-mobile-task-layer`（767 以下的行動版矩陣與它的任務角色層；行動版視圖用視窗寬度叫出，前例 `shared/app-shell#state-mobile`） |
| 移除 | 0 | |
| 改寫 | 2 | 只換行號與叫法：`admin/role-settings#modal-dirty` 引用 `#dirtyModal` 的行號由 858 改成 1035；`#state-stored-invalid` 引用 `#storedInvalidBanner` 的行號由 306 改成 435，並補上原型狀態切換列這個叫法。新行號逐一以內容比對過（`#dirtyModal` 與 `#storedInvalidBanner` 在新檔裡的位置）。ID 都不變 |
| `loads` 欄 | 0 | `role-settings.html` 沒有新增或移除載入的檔 |
| `params` 欄 | 0 | 這一頁仍不讀網址參數；`.get(...)` 兩步掃描與上一版逐字相同 |
| `Super Admin` → `System Admin` 的四頁 | 0 | 改的是英文字串，沒有視圖的 `how`、`evidence` 引用到那幾行，`manifest.json` 裡這四頁的條目因此沒有任何變動；`dashboard/dashboard#param-scenario-super-admin-data` 等視圖用的是參數名 `super_admin_data`，沒有改 |
| 受影響（畫面自己的檔變了） | 5 個畫面 | `admin/role-settings`（內容）、`account/profile`、`admin/user-management`、`task-management/task-list`、`dashboard/dashboard`（只有英文字串） |
| 受影響（依 `evidence` 規則） | 54／165 | b1 22、b2 29、b3 3、b4 0。多數是因為 `navigation.mdx` 與上列四個檔是它們的 `evidence`；畫面真的變了的範圍是上一列 |
| 受影響（規格） | 12／165 | 全在 b2：`06-admin/02-role-settings.mdx` 的 12 個視圖（7 個原有、5 個新增）。**所有 `spec` 錨點仍然解得到**（163 個，以 `scripts/check-specs.mjs` 的 `slug()` 逐一核對） |

**逐頁比對。** 以 `node scripts/compare-prototype-styles.mjs --base 0fe9ed8 --limit 0`（17 頁 × 淺色與深色，連接埠由系統配發）對上一版釘選比對：**只有 `admin/role-settings` 有差異**（淺色、深色各 524 筆，共 1048 筆；元素數 814 → 987，`main-content` 的 `padding-bottom` 24px → 96px，後面的差異是新增的橫幅與切換列讓元素序號整列位移）；其餘 16 頁每個元素與它的 `::before`、`::after` 的計算樣式都相同；token 宣告差異 0。

預期會有差異的四個英文字串頁（`user-management`、`task-list`、`profile`、`dashboard`）**比對結果是 0 差異，不是文字差異**：這支腳本只開預設語言（中文），而 `Super Admin` → `System Admin` 只出現在英文介面，所以比對看不到它。那四頁的英文字串變動由上面的 diff 證明（各 1–2 行、只換標示），**要看英文畫面需要手動切語言**。

規格這一側的改動：

| 性質 | 單 | 頁 |
| :--- | :--- | :--- |
| **與本次 prototype 改動同一件事** | #979（Q15–Q22：功能權限欄只顯示說明、767 以下先選角色層級再選角色、四種錯誤各有逐字文案、沒有變更就按儲存不顯示通知、鎖頭提示、英文一律 `System Admin`）↔ #980 | 06-02 |

### 應重驗的批次（第十六次）

| 批次 | 畫面自己的檔變了 | 新增視圖 | 受影響視圖（規格） | 判斷 |
| :--- | :--- | ---: | ---: | :--- |
| `b1-shared-account` | `account/profile`（只有英文字串） | 0 | 0／47 | **不必重驗畫面**：計算樣式相同；只有一個英文字串，元件規格若引用 `Super Admin` 這個字，改成 `System Admin` |
| `b2-admin-dashboard-task` | `admin/role-settings`（內容）、`admin/user-management`、`task-management/task-list`、`dashboard/dashboard`（只有英文字串） | 5 | 12／59 | **應重驗 `admin/role-settings`**：多了行動版矩陣、原型狀態切換列、兩條錯誤橫幅與儲存失敗的畫面狀態，頁面與元件規格要重建；其餘三個頁只換英文字串，計算樣式相同，不必重驗畫面 |
| `b3-annotation-review` | 無 | 0 | 0／27 | **不必重驗**（`evidence` 點到 3 個視圖只因為它們引用 `navigation.mdx`，那一份只動了 role-settings 的列） |
| `b4-dataset-sweep` | 無 | 0 | 0／32 | **不必重驗** |

**要重驗的只有 `b2` 的 `admin/role-settings`。** 其餘三批的畫面都不必重驗。`design-system-setup` 要跟上的文字：`design/system/pages/admin-role-settings.md` 與引用 `Super Admin` 的元件規格與 `design-gaps.md`（那些檔不在本次範圍，#984 已部分改過）。

### 第十五次

上一版釘在 `503bafa`（2026-11-30，#854）。之後 `design/prototype/` 有 7 個 commit、14 個檔，出自三張單：[#968](https://github.com/label-suite/label-suite/issues/968)（新增 `--text-meta`）、[#969](https://github.com/label-suite/label-suite/issues/969)（淘汰 token 別名）、[#967](https://github.com/label-suite/label-suite/issues/967)（token 正本搬到 `design/system/tokens/`）。三張都不改畫面。`docs/specs/` 有 36 個 commit、14 個檔；`navigation.mdx` 沒變。本次由 [Issue #978](https://github.com/label-suite/label-suite/issues/978) 觸發：#967 的裁定是 token 正本搬家後手動重跑。

| 欄位 | 第十五版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `503bafa882d6` | `0fe9ed882612` | 必然變（合併 #977 的 commit） |
| `prototypeTree` | `ee8c4ec52719` | `5fbd8e6b3844` | **變了** |
| `specsTree` | `7b3fd8043383` | `311e7d44254e` | **變了** |
| `navigationBlob` | `757ed6301986` | `757ed6301986` | **沒變** |

變動的 prototype 檔：

| 檔 | 改了什麼 | 單 |
| :--- | :--- | :--- |
| `assets/tokens.css` | 先加 `--text-meta`（#968），再刪 9 個別名（`--color-text-muted`、六個 `-soft-` 別名、`--fg-2`、`--fg-3`，#969），最後只留字型 `@import`、對正本的 `@import` 與元素規則（325 行 → 55 行，#967） | #968、#969、#967 |
| `assets/data-palette.css` | 宣告搬到正本，只留對它的 `@import`（118 行 → 4 行） | #967 |
| `components-showcase.html` | 兩條狀態色改用正式名稱；token 圖庫腳本改為走進 `@import` 進來的 `tokens.css` 讀名稱。行數不變 | #969、#967 |
| 其餘 11 個檔（`account/profile.html`、`admin/role-settings.html`、`admin/user-management.html`、`annotation/annotation-list.html`、`annotation-workspace.html`、`annotation-workspace.config.js`、`dashboard/dashboard.layout.css`、`shared/sidebar.css`、`task-management/task-config.css`、`task-detail.html`、`task-new.html`） | 49 處 `-soft-` 別名換成值相同的正式名稱，原地替換，行數不變 | #969 |

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | 沒有新的狀態 |
| 移除 | 0 | |
| 改寫 | 0 | 重現步驟都沒變；`manifest.json`、本檔與 `spec-index.md` 引用到這 14 個檔的行號全部不在改動的行上（逐一比對過改動的行號），`tokens.css` 與 `data-palette.css` 沒有被引用行號 |
| `loads` 欄 | 26 | 載入 `assets/tokens.css` 的 17 個條目加 `design/system/tokens/tokens.css`，載入 `assets/data-palette.css` 的 9 個條目加 `design/system/tokens/data-palette.css`。`loads` 一向收 CSS `@import` 進來的檔（例：`sidebar.css` 的 `empty-state.css`），入口檔改成 `@import` 正本之後，正本也是畫面載入的檔 |
| `params` 欄 | 0 | 改動的行沒有讀網址參數 |
| 受影響（畫面自己的檔變了） | 18 個條目 | 只有 `index` 沒有：17 個畫面載入 `tokens.css`，`shared/app-shell` 的 `sidebar.css` 有別名改名 |
| 受影響（依 `evidence` 規則） | 75／160 | b1 9、b2 39、b3 27、b4 0 |
| 受影響（規格） | 62／160 | b1 34、b2 13、b3 15、b4 0。**所有 `spec` 錨點仍然解得到**（178 個，以 `scripts/check-specs.mjs` 的 `slug()` 逐一核對） |

**畫面沒有變，有逐頁的證據。** 以 `node scripts/compare-prototype-styles.mjs --base 503bafa --limit 0` 把上一版與本版的 17 個載入 `tokens.css` 的頁面在淺色、深色各開一次比對：16 個產品頁面每個元素與它的 `::before`、`::after` 的計算樣式都相同。token 宣告的差異另列一次：每個主題少了被刪的 9 個別名、多了 `--text-meta`，共 20 筆，不算頁面差異。唯一有頁面差異的是 `components-showcase`：它的 token 圖庫跟著少列 9 個別名、多列 `--text-meta`，所以列與色塊錯位（淺色 510 筆、深色 512 筆），這正是圖庫該有的變化。

規格這一側的改動依性質分：

| 性質 | 單 | 頁 |
| :--- | :--- | :--- |
| 交付進度欄與決策紀錄排序，不改條文 | #728、#866、#897、#906 | 01-account、06-admin 的 index，04-02、06-02、07-01 |
| **規格新增、prototype 沒有跟著改** | #726（30 天未再失敗就清掉鎖定計數）、#727／#867／#868（個人資料的設定、連結 Google 前確認密碼、變更 Email）、#934（稽核紀錄的個資保存）、#941（一般錯誤下方顯示追蹤碼）、#942（刪除帳號）、#953（有密碼的帳號可以換連結的 Google 帳號） | 00-prd、01-01、01-03、01-04、01-05、06-01、06-02、07-01、glossary、index |

「規格新增、prototype 沒有跟著改」那一類依維護者 2026-11-30 的裁定處理：不在重跑時逐條核對，改在各功能的 Ready gate 對照規格與 prototype 時處理。

### 應重驗的批次（第十五次）

| 批次 | 畫面自己的檔變了 | 新增視圖 | 受影響視圖（規格） | 判斷 |
| :--- | :--- | ---: | ---: | :--- |
| `b1-shared-account` | 六個帳號頁、`components-showcase`（`shared/app-shell` 只有 `sidebar.css` 的別名改名） | 0 | 34／47 | **不必重驗畫面**：計算樣式相同；`components-showcase` 的 token 圖庫少列 9 個別名、多列 `--text-meta` |
| `b2-admin-dashboard-task` | 兩個管理頁、`dashboard/dashboard`、三個任務頁 | 0 | 13／54 | **不必重驗畫面**：計算樣式相同 |
| `b3-annotation-review` | `annotation/annotation-list`、`annotation/annotation-workspace` | 0 | 15／27 | **不必重驗畫面**：計算樣式相同 |
| `b4-dataset-sweep` | `dataset/dataset-analysis-detail`、`dataset/dataset-analysis-list`（只有入口檔變了） | 0 | 0／32 | **不必重驗** |

**四批的畫面都不必重驗。** 依 `evidence` 規則會點到 75 個視圖，但那些檔的改動只是別名改名與 token 搬家，上面的逐頁比對已證明計算樣式相同。`design-system-setup` 要跟上的只有文字：元件規格裡被刪別名的名稱與 token 正本的新路徑，#969 與 #967 已經各自改過。規格那一側的新差異照上一節的分類，在各功能的 Ready gate 處理。

### 第十四次

上一版釘在 `b16b294`（2026-11-24，#597）。之後 `design/prototype/` 有 17 個 commit、19 個檔（+686／−73 行），出自五張單：[#610](https://github.com/label-suite/label-suite/issues/610)（入口標記與可挑的任務）、[#683](https://github.com/label-suite/label-suite/issues/683)／[#704](https://github.com/label-suite/label-suite/issues/704)（沒有設定寄信服務）、[#705](https://github.com/label-suite/label-suite/issues/705)（Google 沒有對應帳號）、[#698](https://github.com/label-suite/label-suite/issues/698)（任務詳情的編輯寫進 localStorage）。`docs/specs/` 有 134 個 commit、29 個檔；`navigation.mdx` 補了 #610 的入口與 `entry`／`view` 兩個參數，其餘是行號。本次由 [Issue #854](https://github.com/label-suite/label-suite/issues/854) 觸發：這些改動合併時都沒有重跑交付包。

| 欄位 | 第十四版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `b16b294b1ea6` | `503bafa882d6` | 必然變（`059290e` 是盤點時的 main；`503bafa` 只多了 `navigation.mdx` 的契約補記，prototype 與規格的 tree 相同） |
| `prototypeTree` | `ee820973ad42` | `ee8c4ec52719` | **變了** |
| `specsTree` | `efa1a6e2360e` | `7b3fd8043383` | **變了** |
| `navigationBlob` | `a05f8013a1e7` | `757ed6301986` | **變了**（`annotation-list` 多兩列：行動入口卡的 Incoming 與可挑任務卡的 Inline；§網址參數 補 `entry`、`view`，以及本次補的 `sim_no_mail`、`sim_google_no_account`；其餘四處行號） |

變動的 prototype 檔，依批次：

| 批次 | 檔 | 改了什麼 | 單 |
| :--- | :--- | :--- | :--- |
| b1 | `account/login.html` | `?sim_no_mail=1` 隱藏「還沒有帳號？ 前往註冊」整列；`?sim_google_no_account=1` 進頁即顯示錯誤橫幅，訊息換成 Google 專用的一句，輸入後收起並換回一般訊息 | #683、#705 |
| b1 | `account/register.html` | `?sim_no_mail=1` 收起表單與副標，標題換「目前不開放自行註冊」，改顯示說明卡 `.closed-notice` 與「回到登入」鈕 | #683 |
| b1 | `account/profile.html` | `?sim_no_mail=1` 讓「變更」鈕 `aria-disabled`、點了不開表單，並顯示 `#emailNoMailHint` 說明 | #704 |
| b1 | `shared/sidebar.js` | 「標記作業」連結帶 `entry=nav`（+6 行，之後的行號全部下移 6） | #610 |
| b2 | `dashboard/dashboard.js` | 行動入口卡「開始標記／開始審核」改走 `openActionEntry()`，導向 `annotation-list.html?entry=nav&role=<角色>&view=empty`，不再直接開第一個任務 | #610 |
| b2 | `task-management/task-detail.html`、`task-detail.data.js`、`task-list.data.js` | 設定各區段的儲存與成員異動寫進 `labelsuite.trialRunState` 的同一筆紀錄，重新整理後還在；審核員說明另存 `labelsuite.taskReviewerGuidelineEdits`。**沒有新增或改動任何畫面元素** | #698 |
| b2 | `task-management/task-list.html` | 只改一行註解（規格 03-01 第 5 條已由 #434 改好） | #610 |
| b3 | `annotation/annotation-list.html` | 不帶任務、帶 `entry=nav` 時列出可挑的任務卡 `#taskPicker`（`.list-item.task-picker-card`、角色徽章 `.badge-role-annotator`／`-reviewer`、「進入」鈕、進度條）；再加 `view=empty` 顯示空狀態 `#taskPickerEmpty`；頁首副標換「選一個任務，查看它的資料清單。」 | #610 |
| b4 | `dataset/dataset-analysis-detail.html` 與 7 個 `quality-*.html` | 風險表的「審核標記」鈕整個拿掉，只留「調整參與狀態」；分類型風險表的動作鍵 `classificationActionReview` 改成 `classificationActionAdjust` | #610 |
| b4 | `dataset/dataset-analysis-list.model.js` | 只改一行註解的 PRD 行號 | #610 |

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 6 | `account/login#sim-no-mail`、`account/login#sim-google-no-account`、`account/register#sim-no-mail`、`account/profile#sim-no-mail`、`annotation/annotation-list#param-entry-nav`、`annotation/annotation-list#param-view-empty` |
| 移除 | 0 | |
| 改寫 | 17 | 內容改寫 2：`annotation/annotation-list#state-no-task`（限定成不帶 `entry=nav` 的深連結）、`dashboard/dashboard#param-scenario-user`（補上行動入口卡的新落點）。只換行號 15：`shared/app-shell` 8 個（`sidebar.js` 下移 6）、`dataset/dataset-analysis-detail` 3 個、`annotation/annotation-list` 2 個、`account/login#state-submitting`、`task-management/task-detail#role-annotator`；新行號逐一以內容比對過（舊版那一行的文字在新檔裡的位置），ID 不變 |
| `loads` 欄 | 0 | 沒有新增或移除載入的檔 |
| `params` 欄 | 4 個畫面 | `account/login` ＋`sim_no_mail`、`sim_google_no_account`；`account/register`、`account/profile` ＋`sim_no_mail`；`annotation/annotation-list` ＋`entry`、`view`。`sim_no_mail` 與 `sim_google_no_account` 原本契約沒有，同一張 PR 已補上，見 §二 |
| `entry` 欄 | 2 | `account/login` 補「註冊頁說明卡的回到登入」；`annotation/annotation-list` 補行動入口卡與 `entry=nav` |
| 受影響（prototype，畫面自己的檔變了） | 10 個畫面 | `account/login`、`account/register`、`account/profile`、`shared/app-shell`、`dashboard/dashboard`、`task-management/task-detail`、`task-management/task-list`、`annotation/annotation-list`、`dataset/dataset-analysis-detail`、`dataset/dataset-analysis-list` |
| 受影響（依 `evidence` 規則） | 128／160 | `navigation.mdx` 是多數視圖的 `evidence`，它一改就全點到；上一列才是畫面真的變了的範圍 |
| 受影響（規格） | 158／160 | 只有 `components-showcase` 與 `index` 沒有 `spec`。**所有 `spec` 錨點仍然解得到，沒有一個被改名或刪掉**（以 `scripts/check-specs.mjs` 的 `slug()` 逐一核對） |

規格這一側的改動依性質分：

| 性質 | 單 | 頁 |
| :--- | :--- | :--- |
| 每頁補 Scenario ID（驗收標準表加一欄），不改條文 | #820 | 全部 20 頁 |
| 依使用者任務重排章節，不改規則 | #640–#646 | 01-04、01-05、02-01、03-01、03-02、03-03、04-01 |
| **與本次 prototype 改動同一件事** | #576／#610、#683、#704、#705 | 01-01、01-02、01-04、01-05、02-01、04-01、05-02、07-01 |
| **規格新增、prototype 沒有跟著改** | #551（任務邀請、被擋的導向）、#619（04-02 爭議與仲裁的第三個出口）、#623（03-03 匯出的最終答案出處與排除清單）、#196（01-05 登入狀態保留 13 個月）、#719（01-01 S4 角色變更不撤銷登入）、#614（05-02 Partial overlap 標題） | 03-01、03-02、03-03、04-02、05-02、01-01、01-05、07-03 |
| 重畫業務流程圖 | #849 | 01-02、01-03、07-02、模組 07 |

「規格新增、prototype 沒有跟著改」那一類是 prototype 與規格的新差異。維護者 2026-11-30 裁定：留作待辦，不在本次逐條核對，改在各功能的 Ready gate 對照規格與 prototype 時處理。

### 應重驗的批次（第十四次）

| 批次 | 畫面自己的檔變了 | 新增視圖 | 受影響視圖（規格） | 判斷 |
| :--- | :--- | ---: | ---: | :--- |
| `b1-shared-account` | `account/login`、`account/register`、`account/profile`、`shared/app-shell` | 4 | 45／47 | **應重驗**：三個帳號頁多了沒有寄信服務與 Google 沒有對應帳號的狀態（新元件候選：註冊頁說明卡）；外殼只多一個連結參數 |
| `b2-admin-dashboard-task` | `dashboard/dashboard`、`task-management/task-detail`、`task-management/task-list` | 0 | 54／54 | **應重驗**：儀表板行動入口卡的落點變了；任務詳情只多了 localStorage 寫回，沒有畫面元素變動；任務清單只改註解 |
| `b3-annotation-review` | `annotation/annotation-list` | 2 | 27／27 | **應重驗**：新增可挑的任務卡清單與它的空狀態（約 230 行），是這次最大的畫面變動 |
| `b4-dataset-sweep` | `dataset/dataset-analysis-detail`、`dataset/dataset-analysis-list` | 0 | 32／32 | **應重驗**：品質監控風險表的動作鈕少一顆；分析列表只改註解 |

**四批都要重驗，但只有上表第二欄那些畫面的輸入真的變了。** `design-system-setup` 本次只重建那些畫面與它們用到的元件；第二欄以外的畫面只核對規格錨點（已全數解得到），規格那一側的新差異照上一節的分類進 `design-gaps.md`。

### 第十三次

上一版釘在 `387482b`。之後 [Issue #473](https://github.com/label-suite/label-suite/issues/473)（`9464627`）把「參考值」改成「參考線」；同一段期間 [Issue #435](https://github.com/label-suite/label-suite/issues/435) 的三個 commit（`9cd74bf`、`d8c0a05`、`b74390d`）也改了同一頁，所以**變動的不只是用詞**。`docs/specs/` 有 61 個 commit（各模組的 Logic Flow #545–#558、#434 的裁定、#551 的管理端入口與不可能狀態），`navigation.mdx` 只改了兩列的四個行號引用。

| 欄位 | 第十三版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `387482bb7075` | `b16b294b1ea6` | 必然變 |
| `prototypeTree` | `a4336be42bc7` | `ee820973ad42` | **變了** |
| `specsTree` | `41776418aee0` | `efa1a6e2360e` | **變了** |
| `navigationBlob` | `7a60a4eeeeee` | `a05f8013a1e7` | **變了**（只把兩列裡指向 `dataset-analysis-detail.html` 的四個行號換成新位置，沒有改參數） |

變動的 prototype 檔（共 8 個，全在 `pages/dataset/`）：
- `dataset-analysis-detail.html`（+108／−13 行）：
  - **用詞**：`lblSeqPartThr`、`lblRelThr2`、`altHSeqThr` 的「參考值」改「參考線」（#473），中英文都改。
  - **行為（新）**：實體辨識切到 `Partial overlap` 時，IAA 報告標題的主要指標星號收起（連 `aria-label` 一起拿掉），後綴由「— 主要指標」改成「— 參考顯示」；切回 `Strict match` 還原（`dataset-analysis-detail.iaa.js:348` 的 `syncMatchMode()`；#435，#1255 改名）。這是 `#state-seq-match-partial` 看得到的新狀態。
  - **行為（新）**：`setElText()` 讓門檻文字換語言時保留 `通過`／`未達` 判定字，並套用到次要 IAA 卡（#435）。
  - **英文版**：新增 `qualityListRank.aria*` 21 條、`pairwiseAvg`、`anomStSpd1*`／`anomStOut1*`、`seqSpeedWarn`；序列標記的異常偵測區塊補上 `id`，語言切換才換得到（#435）。
  - **樣式**：`.iaa-bar-fill` 預設底色 `--color-ink-muted`（原本沒有預設，未通過也未達標時會沒顏色）。
- 7 個 `quality-*.html` partial：用詞（`entity_recognition`、`relation_identification` 的「參考值」→「參考線」）、`aria-label` 與表頭加 `data-i18n`、序列標記的異常偵測區塊加 `id`。**沒有改結構、沒有新增或移除元素。**

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | 沒有新增視圖：Partial overlap 的星號收起是既有 `#state-seq-match-partial` 的內容 |
| 移除 | 0 | |
| 改寫 | 3 | `#state-seq-match-partial` 的重現步驟補上星號與後綴的變化；`#param-error`（`DEMO_LOAD_ERROR` 判斷，改指 `dataset-analysis-detail.html:1410`、`:1826`）與 `#state-seq-match-strict`（`syncMatchMode`，改指 `dataset-analysis-detail.iaa.js:348`）只換行號。ID 不變 |
| `loads` 欄 | 0 | 沒有新增或移除載入的檔 |
| 參數 | 0 | 沒有改讀網址參數的程式；兩步掃描的兩個方向仍各 0 筆 |
| 受影響（prototype） | 27 | 全是 `dataset/dataset-analysis-detail` 的視圖（`b4-dataset-sweep`）；同批的 `dataset-analysis-list`（5 個視圖）沒有變 |
| 受影響（規格） | 89 | 154 個視圖中有 89 個的 `spec` 指到變動的規格頁（見下表）。**所有 `spec` 錨點仍然解得到，沒有一個被改名或刪掉** |

`spec` 指到變動規格頁的視圖，依頁面：

| 規格頁 | 視圖 | 批次 | 變動性質 |
| :--- | ---: | :--- | :--- |
| `05-dataset/02-analysis-detail.mdx` | 27 | b4 | **用詞與判定**：參考線（Q26）、部分重疊結果是「不判定」（#434） |
| `04-annotation/02-annotation-workspace.mdx` | 15 | b3 | **行為**：說明彈窗只有「確認」與「返回標記清單」兩個出口，Esc 與點視窗外不關閉（#434） |
| `04-annotation/01-annotation-list.mdx` | 10 | b3 | 只加一段理由 |
| `03-task-management/01-task-list.mdx` | 6 | b2 | **行為**：刪除確認視窗點視窗外不關閉（#434） |
| `06-admin/02-role-settings.mdx` | 7 | b2 | **入口**：側欄次選單與使用者管理的分頁兩個入口、平台成員讀不到矩陣（#551） |
| `06-admin/01-user-management.mdx` | 6 | b2 | **行為**：沒有設定寄信服務時帳號照樣建立、「信未寄出」標記、設定密碼連結 24 小時內只能用一次（#551） |
| `01-account/04-profile.mdx` | 4 | b1 | **行為**：換 Email 的連結失效面板，按鈕依登入狀態回個人設定或前往登入（#558） |
| `07-shared/*`（sidebar 10、workspace-tabs 2、denied 2） | 14 | b1／b2 | 只改來源說明與一條不洩漏存在的規則（#166），沒有改畫面該有的東西 |

另外 `index.mdx` 與各模組 `index.mdx` 新增的是跨頁 Logic Flow（#545–#558），沒有視圖指向它們。

### 應重驗的批次（第十三次）

| 批次 | 受影響視圖（prototype） | 受影響視圖（規格） | 判斷 |
| :--- | ---: | ---: | :--- |
| `b1-shared-account` | 0 | 16 | 規格新增換 Email 失效面板；`account/profile` 的 prototype 沒有動，是原型與規格的差異，不是這次重驗的輸入 |
| `b2-admin-dashboard-task` | 0 | 21 | 規格改了入口、寄信服務、刪除視窗；prototype 沒有動 |
| `b3-annotation-review` | 0 | 25 | 規格改了說明彈窗的出口；prototype 沒有動 |
| `b4-dataset-sweep` | **27** | 27 | **prototype 與規格都動了**：用詞、Partial overlap 的星號與後綴、英文版翻譯與 `aria-label` |

**只有 `b4` 的 prototype 輸入變了。** 它不只是「參考線」用詞：Partial overlap 的星號收起與後綴是畫面行為，要核對 `design/system/pages/dataset-dataset-analysis-detail.md`（已手動跟上用詞，見 #473）有沒有寫到；英文版與 `aria-label` 的 `data-i18n` 屬文案與可及性，不改元件結構。`b1`–`b3` 的 prototype 輸入沒變，規格那一側的變動是 prototype 與規格的新差異，該進 `design-gaps.md`，由 `design-system-setup` 或維護者決定，本 skill 不判斷。

### 第十二次

上一版釘在 `8702db2`。之後 [Issue #455](https://github.com/label-suite/label-suite/issues/455) 修正 `navigation.mdx` 超出範圍的引用（補檔名、改行號），[Issue #461](https://github.com/label-suite/label-suite/issues/461) 把兩頁規格的「您」改成「你」（`01-account/04-profile.mdx`、`05-dataset/02-analysis-detail.mdx`，只改用字），[Issue #458](https://github.com/label-suite/label-suite/issues/458) 把其餘不跟主題換色的寫死 `rgba()` 改掉，改了三個 prototype 檔。

| 欄位 | 第十二版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `8702db294f5d` | `387482bb7075` | 必然變 |
| `prototypeTree` | `9f1aebb90272` | `a4336be42bc7` | **變了** |
| `specsTree` | `cdf459578e4f` | `41776418aee0` | **變了**（#461，只改用字，沒有改規則） |
| `navigationBlob` | `fabea63469ca` | `7a60a4eeeeee` | **變了**（#455，只改引用，沒有改參數） |

變動的檔：
- `task-config.css`：關係與序列標記的待選取強調（`.rel-sel-highlight`）由寫死的藍色改成 `--color-primary` 的 `color-mix`，淺色看得出由藍變靛。
- `admin/role-settings.html`：任務權限格底色改成 `--color-task` 的 `color-mix`，淺色差一個色階以內。
- `shared/sidebar.css`：檔尾加一段深色覆寫（多七行），通知下拉與分頁總覽選單的陰影在深色改黑色；淺色不變。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | |
| 移除 | 0 | |
| 改寫 | 0 | 沒有視圖的重現步驟改變；`sidebar.css` 只在檔尾加行，另兩檔行數不變，manifest 引用的行號都不必換 |
| `loads` 欄 | 0 | |
| 參數 | 0 | 沒有改讀網址參數的程式 |
| 受影響 | 128 | 154 個視圖中有 128 個的畫面載入了變動的檔（`sidebar.css` 128 個，其中 `task-config.css` 41 個、`role-settings.html` 7 個） |

### 應重驗的批次（第十二次）

| 批次 | 載入變動檔的視圖 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 17／43 | 0 | 沒變 |
| `b2-admin-dashboard-task` | 54／54 | 0 | 沒變 |
| `b3-annotation-review` | 25／25 | 0 | 沒變 |
| `b4-dataset-sweep` | 32／32 | 0 | 沒變 |

這次只動到**顏色**，沒有改行為或版面。淺色刻意改變的是關係選取強調（藍改靛）與任務權限格底色（色差 1）；深色下兩個選單陰影、選取強調與任務格底色改跟深色 token。四批不必重做結構；受影響的文件（`app-shell.md`、`proto-toggle-bar.md`、Input 與 artifact 的 README、`design-gaps.md` G-02）已在同一張單裡改好。

### 第十一次

上一版釘在 `fdcea09`。之後 [Issue #439](https://github.com/label-suite/label-suite/issues/439) 重新對齊 `navigation.mdx` 的 17 個行號（只改數字），[Issue #442](https://github.com/label-suite/label-suite/issues/442) 把其餘寫死的主色與錯誤色 `rgba()` 改成 token 的 `color-mix()`，改了十四個 prototype 檔。`docs/specs/` 沒動。

| 欄位 | 第十一版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `fdcea09ac12b` | `8702db294f5d` | 必然變 |
| `prototypeTree` | `76fc01d0b121` | `9f1aebb90272` | **變了** |
| `specsTree` | `cdf459578e4f` | `cdf459578e4f` | 沒變 |
| `navigationBlob` | `90137539fd2f` | `fabea63469ca` | **變了**（#439，只改行號，沒有改參數） |

變動的檔：
- 帳號五頁（`login.html`、`register.html`、`forgot-password.html`、`reset-password.html`、`account/profile.html`）：輸入框的焦點環與錯誤環改 `color-mix`；`profile.html` 另有 Toggle Switch 的焦點環。
- `admin/user-management.html`、`admin/role-settings.html`、`dashboard.components.css`、`task-list.html`、`task-new.html`、`shared/sidebar.css`：焦點環改 `color-mix`；`role-settings.html` 的系統權限格底色、`sidebar.css` 的頭像框線也一樣。
- `task-config.css`：焦點環、schema 卡與關係徽章的框線改 `color-mix`；刪掉兩個關係徽章的深色覆寫（少兩行），色點的深色覆寫改 `--color-ink` 的 `color-mix`。
- `task-detail.html`：焦點環、錯誤底色與框線改 `color-mix`。
- `components-showcase.html`：`.page-size-select` 補文字色與兩種主題的下拉箭頭（多三行）。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | |
| 移除 | 0 | |
| 改寫 | 0 | 沒有視圖的重現步驟改變；manifest 的 `how`／`why` 引用的行號都不在行數有變的兩個檔（`task-config.css`、`components-showcase.html`），不必換 |
| `loads` 欄 | 0 | |
| 參數 | 0 | 沒有改讀網址參數的程式 |
| 受影響 | 149 | 154 個視圖中有 149 個的畫面載入了變動的檔（`sidebar.css` 128 個、`task-config.css` 41 個、`task-detail.html` 19 個，其餘各 1–8 個） |

### 應重驗的批次（第十一次）

| 批次 | 載入變動檔的視圖 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 38／43 | 0 | 沒變 |
| `b2-admin-dashboard-task` | 54／54 | 0 | 沒變 |
| `b3-annotation-review` | 25／25 | 0 | 沒變 |
| `b4-dataset-sweep` | 32／32 | 0 | 沒變 |

這次只動到**顏色**，沒有改行為或版面。淺色主題刻意改變的只有 showcase 的 `.page-size-select`（補上箭頭與 `--color-ink` 文字色）；其餘淺色算出值與 `origin/main` 相同，深色下焦點環、框線與錯誤色改跟深色 token。四批不必重做結構；受影響的元件文件（Color Dot、Pagination）、各文件指向 `components-showcase.html` 與 `task-config.css` 的行號、`design-gaps.md` G-02、G-04、G-10 已在同一張單裡改好。

### 第十次

上一版釘在 `5566aec`。之後 [Issue #438](https://github.com/label-suite/label-suite/issues/438) 補齊深色主題的配色缺口，改了十二個 prototype 檔；同一張單依 prototype 的新行號重新對齊 `navigation.mdx` 與 `docs/specs/07-shared/01-sidebar.mdx` 的行號引用（只改數字），所以三個 sha 都變了。

| 欄位 | 第十版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `5566aec2decc` | `fdcea09ac12b` | 必然變 |
| `prototypeTree` | `ecdd14a24d90` | `76fc01d0b121` | **變了** |
| `specsTree` | `58bee0ccf9d5` | `cdf459578e4f` | **變了**（只有一個行號 261→266） |
| `navigationBlob` | `29e4eea42c99` | `90137539fd2f` | **變了**（只改行號，沒有改參數） |

變動的檔：
- `tokens.css`：只改 `--color-toggle-thumb` 的註解（圓鈕改疊在 `--color-border-control` 軌道上的對比），值與行數都不變。
- `shared/list-page.css`：focus ring 改 `color-mix`；`.page-btn.active` 的字改 `--color-on-cta`（G-12）；下拉箭頭依主題分兩條 data-URI。
- `components-showcase.html`：`.input` 補底色與文字色、focus ring 改 `color-mix`、補 `.btn-secondary:hover`、色點的深色邊框、頭像邊框與遮罩圖示。
- `task-config.css`、`account/profile.html`：關閉的開關軌道改 `--color-border-control`。
- `task-detail.html`、`task-new.html`、`admin/user-management.html`、`dashboard.components.css`：下拉箭頭依主題分成兩條 data-URI；`task-detail.html` 另把寫死的內陰影白改走 `--color-white`。
- `annotation-workspace.html`、`dataset-analysis-list.html`：寫死的 `rgba(99,102,241,…)` 邊框與內陰影改 `color-mix`。
- `dataset-analysis-detail.html`：載入 `data-palette.css`（第 10 行）。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | |
| 移除 | 0 | |
| 改寫 | 0 | 沒有視圖的重現步驟改變；8 個視圖的 `how` 與 1 筆無法重現的 `why` 只把行號換成新位置（`user-management.html`、`dataset-analysis-detail.html`、`task-detail.html`、`task-new.html`），本文 §二、§五 的行號也一起換 |
| `loads` 欄 | 1 | `dataset/dataset-analysis-detail` 新增 `design/prototype/assets/data-palette.css` |
| 參數 | 0 | 沒有改讀網址參數的程式 |
| 受影響 | 140 | 154 個視圖中有 140 個的畫面載入了變動的檔（`tokens.css` 140 個、`task-config.css` 41 個、`dataset-analysis-detail.html` 27 個、`list-page.css` 22 個、`task-detail.html` 19 個，其餘各 1–15 個） |

### 應重驗的批次（第十次）

| 批次 | 載入變動檔的視圖 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 29／43 | 0 | 沒變 |
| `b2-admin-dashboard-task` | 54／54 | 0 | 沒變 |
| `b3-annotation-review` | 25／25 | 0 | 沒變 |
| `b4-dataset-sweep` | 32／32 | 0 | 沒變 |

這次只動到**顏色**，沒有改行為或版面。淺色主題刻意改變的只有三處：下拉箭頭筆畫由 `#94A3B8` 改 `#5E6B7F`（對白底 2.56→5.40:1）、關閉的開關軌道由 `#E2E8F0` 改 `#7C899D`（3:1）、showcase 補上 `.btn-secondary:hover`；其餘淺色算出值與 `origin/main` 相同。四批不必重做結構；受影響的元件文件（Avatar、Button、Color Dot、Input、List Toolbar、Pagination、Toggle Switch）、showcase 頁面文件與 `design-gaps.md` G-02、G-04、G-10、G-12 已在同一張單裡改好。

### 第九次

上一版釘在 `5b1cb92`。之後 [Issue #437](https://github.com/label-suite/label-suite/issues/437) 把 prototype 裡上色用的 `white` 關鍵字與通知徽章的 `#fff` 換成 token，改了十個 prototype 檔；`docs/specs/` 與 `navigation.mdx` 都沒動。

| 欄位 | 第九版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `5b1cb921515b` | `5566aec2decc` | 必然變 |
| `prototypeTree` | `d9c2ab67868b` | `ecdd14a24d90` | **變了** |
| `specsTree` | `58bee0ccf9d5` | `58bee0ccf9d5` | 沒變 |
| `navigationBlob` | `29e4eea42c99` | `29e4eea42c99` | 沒變 |

變動的檔：
- `tokens.css`：新增 `--color-on-badge-notify`（兩種主題都是白）與 `--color-toggle-thumb`（淺色白、深色 slate-200）。這是唯一行數有變的檔。
- `shared/sidebar.css`：通知徽章的字改用 `--color-on-badge-notify`。
- `task-config.css`、`components-showcase.html`、`account/profile.html`：開關圓鈕、chip 的勾、分類勾選框與輸出序號徽章改用 `--color-on-cta` 或 `--color-toggle-thumb`；預覽列的白底改用 `--color-white`。
- `task-list.html`：焦點環外圈改用 `--color-white`。
- 四個帳號頁（`login`、`register`、`forgot-password`、`reset-password`）與 `profile.html`：spinner 的三邊改用 `--color-on-cta` 的半透明混色。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | |
| 移除 | 0 | |
| 改寫 | 0 | 交付包引用的行號（`login.html:677` 的 `#loginBtnText`、`reset-password.html:548` 的 `successPanel`、`task-list.html:1219` 的 `TASK_LIST_DATA_READY`）都在原地替換的檔裡，行數不變；行數有變的只有 `tokens.css`，交付包沒有引用它的行號；本節的行號是 `6aa0a4c` 當時的位置（行號仍是 `6aa0a4c` 的位置），之後 prototype 的行數再變也不回頭改 |
| `loads` 欄 | 0 | 沒有新增或移除載入的檔 |
| 參數 | 0 | 沒有改讀網址參數的程式 |
| 受影響 | 153 | 154 個視圖中有 153 個的畫面載入了變動的檔（`tokens.css` 140 個、`sidebar.css` 128 個、`task-config.css` 41 個，其餘各 1–7 個） |

### 應重驗的批次（第九次）

| 批次 | 載入變動檔的視圖 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 42／43 | 0 | 沒變 |
| `b2-admin-dashboard-task` | 54／54 | 0 | 沒變 |
| `b3-annotation-review` | 25／25 | 0 | 沒變 |
| `b4-dataset-sweep` | 32／32 | 0 | 沒變 |

這次只動到**顏色**，沒有改行為或版面，而且淺色主題的算出值不變：同一張單以 Playwright 對 20 個頁面與狀態比對 `origin/main` 與本分支，淺色下每個元素與偽元素的算出色都相同，深色下只有上面列的部件改變。四批不必重做結構；受影響的元件文件（Toggle Switch、Spinner、Chip、Proto Toggle Bar）與 `brand.md` 已在同一張單裡改好。

### 第八次

上一版釘在 `e69cc99`。之後同一張單（[Issue #420](https://github.com/label-suite/label-suite/issues/420)）依維護者的裁示再改了四個 prototype 檔，並改了 `navigation.mdx`。

| 欄位 | 第八版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `e69cc9925435` | `5b1cb921515b` | 必然變 |
| `prototypeTree` | `6241519a5d37` | `d9c2ab67868b` | **變了** |
| `specsTree` | `58bee0ccf9d5` | `58bee0ccf9d5` | 沒變 |
| `navigationBlob` | `fab9fabe0dab` | `29e4eea42c99` | **變了** |

變動的檔：
- `tokens.css`：淺色 `--color-task` 改成 Teal 700，讓它在 `--color-task-bg` 上的文字對比到 4.5:1。
- `data-palette.css`：實體色、輪次色與切分色加上深色那一組（原本兩種主題共用一組）。
- `task-config.data.js`：在 `ENTITY_COLORS` 後面加 `entityPaintColor()`／`entityWashColor()`。
- `task-config.engine.js`：上色處改走這兩個函式，每處只換一行，所以行號沒動。
- `navigation.mdx`：重新對齊行號，並在兩列資料集分析頁補上 `error`。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | |
| 移除 | 0 | |
| 改寫 | 0 | 重現步驟引用的行號都不在變動的範圍內 |
| `loads` 欄 | 0 | 沒有新增或移除載入的檔 |
| 參數 | 0 | 掃出來的全集不變；`error` 這次補進了契約，§二 的缺口關閉 |
| 受影響 | 140 | 154 個視圖中有 140 個的畫面載入了變動的檔（`tokens.css` 140 個、`data-palette.css` 72 個、`task-config.*` 68 個） |

### 應重驗的批次（第八次）

| 批次 | 載入變動檔的視圖 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 29／43 | 0 | 沒變 |
| `b2-admin-dashboard-task` | 54／54 | 0 | 沒變 |
| `b3-annotation-review` | 25／25 | 0 | 沒變 |
| `b4-dataset-sweep` | 32／32 | 0 | 沒變；`error` 已在契約裡 |

這次只動到**顏色**，沒有改行為或版面。四批不必重做結構，只要重看顏色。這次已在同一張單裡把 `components/`（35 份）、`pages/`（19 份）與 `MASTER.md` 的每一句顏色描述，逐句對照 HEAD 上淺色與深色兩種主題的實際算出值：17 份元件文件改了 25 處，頁面文件與 `MASTER.md` 0 處。畫不出來的狀態（例如錯誤列、`.pass`／`.warn` 進度條、偽元素的開關鈕）只以 CSS 核對。

### 第七次

上一版釘在 `c77da22`。之後 main 合併了 [Issue #422](https://github.com/label-suite/label-suite/issues/422)（無障礙修正）與 [Issue #423](https://github.com/label-suite/label-suite/issues/423)（元件一致性），兩者都改了 prototype 卻沒有重跑交付包；本分支再加上 [Issue #420](https://github.com/label-suite/label-suite/issues/420) 的寫死色值改 token。這一版把三張單一起算。

| 欄位 | 第七版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `c77da22351dd` | `e69cc9925435` | 必然變 |
| `prototypeTree` | `86b43b19dca2` | `6241519a5d37` | **變了** |
| `specsTree` | `e8362d715d6b` | `58bee0ccf9d5` | **變了** |
| `navigationBlob` | `c64128a7e7a5` | `fab9fabe0dab` | **變了** |

變動的檔：prototype 34 個（#422／#423 改 22 個，#420 改 25 個，有重疊）；規格 2 個（`03-task-management/01-task-list.mdx`、`07-shared/01-sidebar.mdx`，兩次都只改引用 prototype 的行號，標題沒變）；`navigation.mdx` 只改引用行號。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 2 | `dataset/dataset-analysis-list#param-error`、`dataset/dataset-analysis-detail#param-error`（#422 的 `?error=1`）。兩個都在執行中的 prototype 開過才記：清單只剩一列「資料集分析載入失敗」與「重試」、分頁列隱藏；詳情頁兩個面板都換成「資料載入失敗」與「重新載入」 |
| 移除 | 0 | #423 移除的分析詳情 toast 原本就沒有收成視圖 |
| 改寫 | 17 | 重現步驟裡的行號依修正後的檔重新對齊（只搬動內容沒變的行）；兩個 `#modal-audit-log` 的抽屜由 #422 抽到 `shared/audit-drawer.js`，改引用那個檔，並把它加進 `evidence` |
| `loads` 欄 | 17 | #420：五個帳號頁加 `tokens.css`、登入頁加 `google-g.svg`、八個條目加 `data-palette.css`；#422／#423：兩個管理頁加 `audit-drawer.css`／`audit-drawer.js`、三個條目加 `modal-focus.js`、六個條目加 `card.css` |
| 參數 | 2 | 兩個資料集分析條目的 `params` 加 `error`；契約缺口見 §二 |
| 受影響 | 141 | 依 `evidence`／`spec` 算出的；見下表 |

規格錨點逐一對過：新增兩個視圖指到的 `#四種互斥的頁面狀態`、`#載入失敗只換掉內容區` 都是現有標題。

**只看證據仍會低估**：`tokens.css`、`data-palette.css`、`card.css`、`audit-drawer.css` 與 `shared/` 的多個樣式檔沒有被任何視圖列為 `evidence`，而 #420 把 22 個檔的寫死色值換成 token，幾乎每個視圖的顏色來源都變了。

### 應重驗的批次（第七次）

| 批次 | 依 `evidence`／`spec` 算出的 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 33／43 | 0 | `navigationBlob` 有變，但只改行號，沒有改參數 |
| `b2-admin-dashboard-task` | 52／54 | 0 | 同上 |
| `b3-annotation-review` | 25／25 | 0 | 同上 |
| `b4-dataset-sweep` | 31／32 | 2 | 同上；`error` 是程式新增、契約還沒有的參數 |

四批都要重驗。#420 的部分只需要重看**顏色**（`design-system-setup` 已做 b1～b4 的色值複查，見 [`MASTER.md` 的變更紀錄](../MASTER.md#變更紀錄) 中的版本 5）；#422／#423 的部分改了行為（彈窗焦點、Esc 與遮罩、提交受阻時的指引、參考值、卡片與按鈕抽成共用樣式），那幾批的元件與畫面規格要依各自的單重驗，本次重跑只記錄它們動到哪些視圖。

### 第六次

[Issue #427](https://github.com/label-suite/label-suite/issues/427) 第五次重跑之後，維護者 2026-11-18 的兩輪裁定又改了 prototype：淺色 `--color-border-control` 從 `#8592A6` 加深為 `#7C899D`（在 surface 上也過 3:1）；日期區間與分類選擇這兩個長得像欄位的觸發鈕改用 `--color-border-control`；五個帳號頁的 `--color-link` 在兩種主題都對齊 `--color-primary-strong`（淺色 `#4F46E5`、深色 `#A5B4FC`）。規格沒有變動。

| 欄位 | 第六版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `296af36cfe64` | `c77da22351dd` | 必然變 |
| `prototypeTree` | `a93ce77ce72f` | `86b43b19dca2` | **變了** |
| `specsTree` | `e8362d715d6b` | `e8362d715d6b` | **沒變** |
| `navigationBlob` | `c64128a7e7a5` | `c64128a7e7a5` | **沒變** |

變動的檔共 8 個，全在 prototype：`assets/tokens.css`、五個帳號頁、`shared/date-range-picker.css`、`task-management/task-config.css`。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | 只改顏色，沒有新的狀態 |
| 移除 | 0 | |
| 改寫 | 0 | 重現步驟都沒變 |
| `loads` 欄 | 0 | 沒有新增或移除 `<script src>`、`<link href>` |
| 行號 | 0 | 8 個檔都是原地替換，行數不變 |
| 受影響 | 17 | 依 `evidence`／`spec` 算出的，全在 `b1-shared-account`（五個帳號頁）；見下表 |

**只看證據會低估**：`tokens.css`、`date-range-picker.css`、`task-config.css` 三個檔沒有被任何視圖列為 `evidence`。`tokens.css` 被 19 個條目裡的 12 個載入，四批都有；`date-range-picker.css` 由 `components-showcase`（b1）與 `task-management/task-detail`（b2）載入；`task-config.css` 由 `task-management/task-detail`、`task-management/task-new`（b2）與 `annotation/annotation-workspace`（b3）載入。所以淺色主題的控制項外框幾乎在每個有表單控制項的視圖都變了。

### 應重驗的批次（第六次）

| 批次 | 依 `evidence`／`spec` 算出的 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 17／43 | 0 | 0（`navigationBlob` 沒變） |
| `b2-admin-dashboard-task` | 0／54 | 0 | 0（同上） |
| `b3-annotation-review` | 0／25 | 0 | 0 |
| `b4-dataset-sweep` | 0／30 | 0 | 0 |

四批都要重驗，但只需要重看**顏色**：淺色主題的表單控制項外框（四批），日期區間與分類選擇觸發鈕的外框（b1 的 `components-showcase`、b2 的任務頁、b3 的標註工作區），以及帳號頁兩種主題的連結色（b1）。版面、文案、狀態都沒變。

### 第五次

[Issue #427](https://github.com/label-suite/label-suite/issues/427) 依對比裁定改了 token 與控制項外框：`tokens.css` 的次要文字色改值、新增 `--color-border-control`，主色當文字的宣告改用 `--color-primary-strong`，控制項外框改用 `--color-border-control`，日期選擇器的「今天」改用 `--color-primary` 邊框。同一段期間 main 改了兩份規格引用 prototype 的行號（只動行號，標題沒變）。

| 欄位 | 第五版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `d06045939d96` | `296af36cfe64` | 必然變 |
| `prototypeTree` | `a71a5d61b57a` | `a93ce77ce72f` | **變了** |
| `specsTree` | `18e6cba23433` | `e8362d715d6b` | **變了** |
| `navigationBlob` | `c64128a7e7a5` | `c64128a7e7a5` | **沒變** |

變動的檔共 39 個：prototype 37 個（#427），規格 2 個（`03-task-management/01-task-list.mdx`、`07-shared/01-sidebar.mdx`，main 上改行號，本分支沒有改 `docs/specs/`）。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | 只改顏色，沒有新的狀態 |
| 移除 | 0 | |
| 改寫 | 0 | 重現步驟都沒變 |
| `loads` 欄 | 0 | 沒有新增或移除 `<script src>`、`<link href>` |
| 行號 | 0 | prototype 只有 `tokens.css` 的行號位移，交付包沒有引用它的行號；其他 36 個檔都是原地替換，行數不變 |
| 受影響 | 131 | 依 `evidence`／`spec` 算出的；見下表 |

兩份規格的 diff 只改了引用 prototype 的行號，沒有動到任何標題，所以視圖指到的錨點不受影響。

**只看證據會低估**：有 11 個改動的檔（`tokens.css`、`shared/` 的 `input.css`、`list-page.css`、`button.css`、`content-tabs.css`、`date-range-picker.css`，`dashboard.components.css`、`dashboard.layout.css`、`task-config.css`，以及兩個 logo SVG）沒有被任何視圖列為 `evidence`。`tokens.css` 被 19 個條目裡的 12 個載入，五個帳號頁不載入它、各有一份自己的 token 區塊，也一起改了；`shared/app-shell` 的 `sidebar.css` 也在改動之列。所以實際上幾乎每個視圖的顏色都變了。

### 應重驗的批次（第五次）

| 批次 | 依 `evidence`／`spec` 算出的 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 33／43 | 0 | 0（`navigationBlob` 沒變） |
| `b2-admin-dashboard-task` | 46／54 | 0 | 0（同上） |
| `b3-annotation-review` | 25／25 | 0 | 0 |
| `b4-dataset-sweep` | 27／30 | 0 | 0 |

四批都要重驗，但只需要重看**顏色**：次要文字、主色文字、表單控制項外框與日期選擇器的「今天」。版面、文案、狀態都沒變。

### 第四次

[Issue #418](https://github.com/label-suite/label-suite/issues/418) 依品牌書修正 prototype 的文案、圖示、logo 與斷點；同一段期間 main 也併進了規格的角色表改版（[PR #417](https://github.com/label-suite/label-suite/pull/417)、[PR #419](https://github.com/label-suite/label-suite/pull/419)）。兩者一起進這一版。

| 欄位 | 第四版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `eb9a88434fc6` | `d06045939d96` | 必然變 |
| `prototypeTree` | `815b85344df6` | `a71a5d61b57a` | **變了** |
| `specsTree` | `63b7a51d2e3b` | `18e6cba23433` | **變了** |
| `navigationBlob` | `c64128a7e7a5` | `c64128a7e7a5` | **沒變** |

變動的檔共 71 個：prototype 54 個（#418），規格 17 個（main 上的角色表改版，本分支沒有改 `docs/specs/`）。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 12 | 依 `design-gaps.md` 2026-11-18 對 G-40、G-51 的裁定補上：`task-management/task-new#modal-taxonomy-delete`、`#state-step4`；`task-management/task-detail#state-loading`、`#state-task-not-found`；`admin/user-management#modal-audit-log`、`#modal-edit`；`admin/role-settings#modal-audit-log`、`#modal-dirty`、`#state-stored-invalid`；`annotation/annotation-workspace#modal-review-flow`、`#toast-saved`；`annotation/annotation-list#state-dry-run-feedback`。每一個都在 prototype 實際叫出來過 |
| 無法重現 | 1 | `task-management/task-new#state-banner-error`，見 §五 第 3 筆 |
| 移除 | 0 | |
| 改寫 | 2 | G-52：`dataset/dataset-analysis-detail#state-seq-match-strict`／`-partial` 的重現步驟改指 `entity_recognition` 品質卡，`evidence` 加 `quality-entity_recognition.html`；**ID 不變** |
| `loads` 欄 | 17 個條目 | #418 Q10 給每一頁加了 `<link rel="icon">`，那是 `<link href>`，所以 `assets/logo/icon-colored.svg` 進了 17 個 HTML 條目的 `loads`（`components-showcase` 原本就有）。`params` 沒變 |
| 行號 | 62 行 | prototype 改動讓行號位移，`manifest.json` 36 行與本檔 26 行的行號引用依 `git diff` 的 hunk 逐一換算，抽查過 |
| 受影響 | 140 | **既有的 140 個視圖全部受影響**：每一頁的 HTML 都因 favicon 改過，加上 17 個規格檔 |

受影響視圖指到的規格錨點逐一重比過標題 slug，新舊 152 個**全部還在**。

### 應重驗的批次（第四次）

| 批次 | 依 `evidence`／`spec` 算出的 | 新增 | 該批的參數驅動視圖 |
| :--- | ---: | ---: | ---: |
| `b1-shared-account` | 43 | 0 | 0（`navigationBlob` 沒變） |
| `b2-admin-dashboard-task` | 45 | 9 | 0（同上） |
| `b3-annotation-review` | 22 | 3 | 0 |
| `b4-dataset-sweep` | 30 | 0 | 0 |

四批都要重驗。多數改動是文案、圖示與 favicon，不動版面；會動到版面判讀的是 `sidebar.css` 的斷點（768／767，`shared/app-shell` 13 個視圖）與 `b2`、`b3` 新增的 12 個視圖。

### 第三次

[Issue #403](https://github.com/label-suite/label-suite/issues/403) 撤掉儀表板的「三條最短成功路徑」區塊（畫面 `8eadc38`、規格 `35b7533`），這是交付包產生以來**畫面與規格第一次真的變了**。

| 欄位 | 第三版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `b1fd43c84031` | `eb9a88434fc6` | 必然變 |
| `prototypeTree` | `4cb347d5e720` | `815b85344df6` | **變了** |
| `specsTree` | `a4b0e889a5a3` | `63b7a51d2e3b` | **變了** |
| `navigationBlob` | `c64128a7e7a5` | `c64128a7e7a5` | **沒變** |

變動的檔共 7 個：`dashboard.html`、`dashboard.components.css`、`dashboard.i18n.js`，與規格 `02-dashboard/01-dashboard.mdx`、`02-dashboard/index.mdx`、`03-task-management/01-task-list.mdx`、`open-questions.mdx`。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 0 | 被撤掉的區塊**從來沒有自己的視圖**——它在 `state-default` 等五種版面裡一直顯示，不是一個要叫出來的狀態 |
| 移除 | 0 | 同上 |
| `params` 欄 | 0 | 七個檔的 diff 裡沒有任何 `.get(`、`<script>`、`<link>`、`src=`、`href=` 的增刪，`loads` 與 `params` 照舊 |
| 受影響 | 14 | `dashboard/dashboard` 全部 8 個視圖（`evidence` 指到 `dashboard.html`，`spec` 指到 02-01），`task-management/task-list` 的 6 個視圖（`spec` 指到 03-01，那一頁只改了兩個行號引用與變更紀錄一列，**條文一字未改**） |

受影響視圖指到的規格錨點逐一重比過標題 slug，**14 個全部還在**；被刪掉的標題 `### 三條最短成功路徑` 沒有任何視圖連到它。

### 應重驗的批次（第三次）

| 批次 | 依 `evidence`／`spec` 算出的 | 該批的參數驅動視圖 |
| :--- | ---: | ---: |
| `b1-shared-account` | 0 | 0（`navigationBlob` 沒變） |
| `b2-admin-dashboard-task` | 14 | 0（同上） |
| `b3-annotation-review` | 0 | 0 |
| `b4-dataset-sweep` | 0 | 0 |

`b2` 本來就還沒做，所以這 14 個視圖的重驗**併入 `b2` 的第一次執行**；`b1` 的成果不受影響。

### 第二次

[PR #400](https://github.com/label-suite/label-suite/pull/400) 把 `/task-management/task-detail` 的 16 個畫面狀態參數與工作區的 6 個補進 §網址參數，`navigationBlob` 再次改變。

| 欄位 | 第二版 | 本版 | |
| :--- | :--- | :--- | :--- |
| `commit` | `328ab7ea7d54` | `b1fd43c84031` | 必然變 |
| `prototypeTree` | `4cb347d5e720` | `4cb347d5e720` | **沒變** |
| `specsTree` | `a4b0e889a5a3` | `a4b0e889a5a3` | **沒變** |
| `navigationBlob` | `9ff44128884e` | `c64128a7e7a5` | **變了** |

**畫面與規格仍然一個位元組都沒動**，這已經是連續第二次：導覽文件在長，而它描述的東西沒變。

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 5 | `task-management/task-detail#param-section-basic`／`-labeling`／`-guideline`／`-sampling`／`-review`——設定分頁的五個區段（`SETTINGS_SECTIONS` 的 slug），各自對到 03-03 的一節 |
| 移除 | 0 | |
| `params` 欄修正 | 2 個條目 | `task-detail` 11 → **25**、`annotation-workspace` 9 → **13**（兩步掃描才看得到的那些） |
| 受影響 | 26 | `evidence` 指到 `navigation.mdx` 的全部視圖 |

**為什麼只加五個視圖而不是 22 個**：其餘 17 個新參數是篩選（`ar_*` 六個、`wl_stage`、`wl_member`、`wl_from`／`wl_to` 這組日期區間、`ap_sort`，加上工作區的 `status`／`q`／`limit`／`offset`）與分頁（`ar_page`、`wl_page`、`mm_page`），而 §二 的第一個判斷早就定下「篩選參數不各自成一個視圖」。`section` 不是篩選——它切換的是設定分頁裡**五個不同的區段**，所以逐一成視圖。

**這條引用要打一個折扣。** §二 判斷一是對**清單頁**寫的，它承諾的替代是「每個清單頁只收 `state-default` 與 `state-filtered-empty` 兩種」；而 `task-management/task-detail` 這兩個視圖**一個都沒有**，所以在這一頁，判斷一只擋掉了 13 個參數，沒有給出任何補償視圖。這個缺口 §二 已經自己記著（「`b2` 會吃到這個缺口」），這裡不另開一筆，但不要把它讀成「已經涵蓋」。

### 應重驗的批次

| 批次 | 依 `evidence` 算出的 | 該批的參數驅動視圖 |
| :--- | ---: | ---: |
| `b1-shared-account` | 17 | 9 |
| `b2-admin-dashboard-task` | 8 | 30 |
| `b3-annotation-review` | 1 | 10 |
| `b4-dataset-sweep` | 0 | 27 |

**兩欄都要看**，理由見下面第一次重跑那一節——`evidence` 這條規則兩個方向都不夠，而右邊那一欄是補左邊漏掉的那一半。

---

## 九之一、第一次重跑


[PR #398](https://github.com/label-suite/label-suite/pull/398) 把 §網址參數 寫進 `navigation.mdx`，換掉了 `navigationBlob` 的 sha。依 §七 的規則重跑。

### 四個 sha 的比對

| 欄位 | 上一版 | 本版 | 變了嗎 |
| :--- | :--- | :--- | :--- |
| `commit` | `75084e22bf79` | `328ab7ea7d54` | 必然變（它是「哪個 commit 產生這一版」） |
| `prototypeTree` | `4cb347d5e720` | `4cb347d5e720` | **沒變** |
| `specsTree` | `a4b0e889a5a3` | `a4b0e889a5a3` | **沒變** |
| `navigationBlob` | `83d6ee8674b1` | `9ff44128884e` | **變了** |

畫面與規格一個位元組都沒動，所以這一輪的差異全部來自導覽文件。

### 新增、移除、受影響

| 類 | 數 | 內容 |
| :--- | ---: | :--- |
| 新增 | 1 | `account/reset-password#sim-logged-out` |
| 移除 | 1 | `account/verify-email#sim-logged-out` |
| 受影響 | **26** | `evidence` 指到 `docs/prototype/navigation.mdx` 的全部視圖 |

新增與移除**不是**這次來源變動造成的，是**修掉上一版的一個錯**：`verify-email.html` 根本不呼叫 `redirectIfLoggedIn()`（它那三處都是註解），唯四呼叫的是 login、register、forgot-password 與 reset-password（`sidebar.js:200` 自己寫「四頁在載入時呼叫」）。那是 [PR #394](https://github.com/label-suite/label-suite/pull/394) 補 `sim_logged_out` 時挑錯了頁面，寫 §網址參數 時才查出來。

### 應重驗的批次

| 批次 | 依 `evidence` 算出的受影響視圖 | **實際應重驗** |
| :--- | ---: | :--- |
| `b1-shared-account` | 17 | 17 ＋ 該批 9 個參數驅動視圖 |
| `b2-admin-dashboard-task` | 8 | 8 ＋ 該批 24 個參數驅動視圖 |
| `b3-annotation-review` | 1 | 1 ＋ 該批 10 個參數驅動視圖 |
| `b4-dataset-sweep` | **0** | **27 個參數驅動視圖——這一批跟這次變更最相關** |

`design-system-setup` 讀的就是這一節，所以**左邊那一欄不能直接當成應重驗清單**。原因見下。

**這一輪的「受影響」要讀準**：26 個視圖被標出來，是因為它們的重現步驟引用了導覽文件，而那份文件的內容變了——**畫面本身沒有任何改動**。所以重驗的範圍是「那些 `how` 寫得對不對」，不是「那些畫面長什麼樣變了沒」。

### 這一次重跑驗到了什麼

交付包到上一版為止**只產生過、沒重跑過**，§七 寫的規則一直沒有被執行過。這一輪是第一次，結果是：

- 四個 sha 的比對**照寫的那樣運作**：只有真的變了的那一個被標出來
- 「受影響只看證據」這條**機械上照寫的那樣運作**：26 個視圖是算出來的，不是憑印象挑的

**但那條規則本身在這一輪被證明不夠用，而且是兩個方向都不夠：**

| 方向 | 實測 |
| :--- | :--- |
| **多標** | 26 個裡只有 **3 個**是參數驅動的，其餘 23 個（`account/profile#toast-saved`、`index#state-default`、`components-showcase#state-default`…）只用到轉場表，與這次新增的 §網址參數 無關 |
| **少標（更嚴重）** | 全部 135 個視圖裡有 **70 個**的 `how` 直接由某個網址參數驅動（`?scenario=`、`?tab=`、`?q_state=`、`?task_role=`、`?sim_403=`…），其中 **67 個的 `evidence` 不含 `navigation.mdx`，所以一個都沒被標** |

少標的後果直接寫在上面那張表上：`b4-dataset-sweep` 依 `evidence` 算是 **0**，可是這次 §網址參數 新宣告的值域事實（`/dataset/dataset-analysis-detail` 的 `task_id` 必填、`tab` 只認 `quality`、`q_state` 五值、`s_state` 只認 `empty`）**正是那一批 27 個視圖的 `how` 所斷言的東西**。照 `evidence` 讀，`design-system-setup` 會**完全跳過 b4**——跳過與這次變更最相關的那一批。

所以本輪的應重驗範圍**不是**「`evidence` 指到 `navigation.mdx` 的 26 個」，而是**那 26 個加上四批的全部參數驅動視圖**。

根因是 `evidence` 的顆粒度是「檔」而不是「章節」，而且它記的是「這個視圖的證據在哪」，不是「這個視圖依賴哪些宣告」。要修得改資料形狀——**那是另一件事，不在這一輪**，但在改掉之前，重跑的應重驗清單**不能只讀 `evidence`**。
