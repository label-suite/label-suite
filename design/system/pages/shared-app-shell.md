# `shared/app-shell`

> 批次 `b1-shared-account` ｜規格 [`docs/specs/07-shared/01-sidebar.mdx`](../../../docs/specs/07-shared/01-sidebar.mdx) ｜檔案 `design/prototype/pages/shared/sidebar.js`（2637 行）＋ `sidebar.css`（1233 行）｜交付包 commit `b1fd43c`；第十四次重跑後重驗（交付包 `503bafa`，#854）

## 入口

**沒有自己的 HTML 檔。**`pages/shared/` 一個 `.html` 都沒有，外殼整套由 `sidebar.js` 以字串模板注入。

交付包把它列為第 19 個條目（而不是 18 個畫面之一），理由寫在 `../handoff/coverage.md` §八：它決定全站共用元件的樣子，沒有條目等於這 13 個狀態沒有歸屬。

要看到它，開**任何一個連結 `sidebar.css` 的頁面**；最省事的是 `pages/dashboard/dashboard.html`。

## 視圖與元件

13 個視圖全部屬於同一個元件 [App Shell](../components/app-shell.md)。外殼裡另外用到三個跨畫面的元件：品牌區的 [Brand Mark](../components/brand-mark.md) 與 [Language Toggle](../components/lang-toggle.md)（每個視圖都有；`#state-lang-en` 是點它的結果），底部工具列與手機品牌列的 [Theme Toggle](../components/theme-toggle.md)（每個視圖都有；`#state-theme-dark` 是點它的結果）。

| 視圖 | 怎麼走到 |
| :--- | :--- |
| `#role-super-admin` | `localStorage` 的 `labelsuite.systemRole`（`sidebar.js:5`）設成 `super_admin` |
| `#state-admin-submenu-open` | 系統管理員 ＋ 桌機 ＋ 側欄未收合，點「系統管理」（`System Administration` 子選單，`sidebar.js:682`–`:684`） |
| `#state-sidebar-collapsed` | 桌機（`shouldEnableDesktopSidebarCollapse`，`sidebar.js:654`–`:656`）點收合鈕（`sidebar-collapsed`，`:667`） |
| `#state-mobile` | 視窗 ≤ 767px（`max-width: 767px`，`sidebar.css:937`） |
| `#state-theme-dark` | 點 `#sidebarThemeToggleBtn`（`sidebar.js:2315`）或 `#mobileThemeToggleBtn`（`:2277`） |
| `#state-lang-en` | 點 `#langToggle`（`:2269`）或 `#mobileLangToggle`（`:2273`） |
| `#state-user-chip` | `#userAvatar`（`:2332`）、`#userName`、`#roleIndicator`（`:2335`） |
| `#state-active-task-type` | 改 `labelsuite.activeTaskType`（`:7`）。「標記作業」那一項的連結另帶 `entry=nav`（`:2179`–`:2181`，#610），標記清單據此分辨站內點進來與深連結，見 `annotation/annotation-list#param-entry-nav`；在標記清單或工作區點它，沿用當下的網址回到同一個任務，任務讀不到時只帶 `entry=nav`（`bindAnnotationNavContext`，`:2467`，規格 07-01 Q34）；視覺沒有變 |
| `#state-workspace-tabs` | 開過兩個以上工作頁（`workspaceTabBar`，`:1721`） |
| `#state-logout` | 點 `#logoutBtn`（`:2338`）或 `#mobileLogoutBtn`（`:2293`）：一次清掉 7 個 storage 鍵 |
| `#param-ap-stage` | 任務詳情的網址加 `?ap_stage=r1`／`official`（`:884`，只在 `pageKind === 'task-detail'` 生效） |
| `#modal-notification` | 點通知鈴 `notificationBellBtn` 開 `notificationDropdown`（`:2624`、`:2649`）。每一則是連結，三行：事件名稱、哪一筆、是誰做的與多久以前（`renderNotif`，`:2852`），規格 07-04；只列這個人收得到的（`visibleNotifs`，`:2802`，角色看 `task_roles`）；點了就算讀過（`markNotifsRead`）。未讀數量寫進入口的 `aria-label`（「通知，3 則未讀」），每一則的「未讀」是視覺隱藏的字，清單是 `ul`／`li`。打開時焦點移到「全部標為已讀」，按 `Esc` 關閉並回到打開它的那顆鈴鐺（桌機或手機，#1311）。清單只列最近 50 則、未讀數量算全部（`NOTIF_LIST_LIMIT`），操作者的帳號被刪除時寫「已刪除的使用者 #短碼」（#1311）。`?sim_notifications=empty`／`error`／`many`／`deleted` 叫出空的、載入失敗、超過 50 則與操作者已刪除（`:448`） |
| 回報視窗 | 點「回報問題」（`issueReportBtn`），或任何頁面帶 `?sim_report=new`／`shots`／`mine`（`pages/shared/issue-report.js`，規格 07-05；交付包還沒有收）。#1301 起有「模組」選單（`.ir-select`、`.ir-options`，鍵盤可操作，兩種語言）；#1306 起可以附截圖：縮圖 `.ir-shots`、放大 `.ir-zoom`（`issue-report.css:168`、`issue-report.css:178`），回報管理的詳情用同一份（`renderShots`，`issue-report.js:464`）。#1357 起全部的字有中英文；字數在欄位下方（`.ir-field-foot`）；回放裡標記選項、標題與錯誤訊息裡的名稱是灰色區塊，表格、頁籤與側欄的照常顯示（`renderReplay`，`issue-report.js:630`）；錄製中重新打開視窗時，錄製中標示搬進視窗，鍵盤到得了「停止」（`placePill`，`issue-report.js:1406`） |
| `#modal-shortcut` | 開快捷鍵說明 `shortcutHelpModal`（`:2343`、`:2569`） |

## 這一頁專屬的

整個外殼就是 [App Shell](../components/app-shell.md) 一個元件，但它內部有幾個**沒有走共用元件**的東西：

| 東西 | 說明 |
| :--- | :--- |
| `#shortcutHelpModal`、`#notificationDropdown` | 覆蓋層整套自建，**不用 `modal-focus.js`**（`sidebar.js` 全檔 `LabelSuiteModalFocus` 出現 0 次）→ `../design-gaps.md` G-23 |
| `#langToggle`、`#mobileLangToggle` | 登入後的語言切換；prototype 的 markup 和帳號頁的 [Language Toggle](../components/lang-toggle.md) 是兩套，但結構、文案與行為相同，實作是同一個元件的兩種尺寸（#720 clarification Q9） |
| `.workspace-tab-bar`（`sidebar.css:1078`） | 工作頁籤列，有上限、重開堆疊、改鍵三種通知；`tokens.css` 為它留了 `--workspace-tab-min-width`／`-max-width` |

## 業務行為

連回規格 [`07-shared/01-sidebar.mdx`](../../../docs/specs/07-shared/01-sidebar.mdx)。

`sidebar.css:1075` 與 `sidebar.js:879` 都引用「`MASTER.md` 的 terminology note」來區分「工作頁籤」與「Content Tabs」的命名——**本批次建立 `MASTER.md` 時要寫進那一節**，否則這兩處註解指向不存在的東西（G-25）。

## 散佈範圍

| 檔 | 被幾個畫面載入 |
| :--- | ---: |
| `sidebar.js` | **16**／18（`index.html` 與 `components-showcase.html` 沒有） |
| `sidebar.css` | **11**（b1 只有 `account/profile`；b2–b4 的 10 頁全部） |

差額的 5 個是登出狀態的帳號頁：它們載 `sidebar.js` 只為了 `redirectIfLoggedIn()`（`sidebar.js:200`），不要外殼。
