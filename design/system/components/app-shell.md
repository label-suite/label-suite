# App Shell（Sidebar）

> 正典章節：`MASTER.md` — Sidebar（`pages/task-management/task-new.html:22` 這樣引用它）｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c`
>
> 這是交付包的 `shared/app-shell` 條目：**一個沒有自己 HTML 檔的畫面**。`pages/shared/` 一個 `.html` 都沒有，外殼整套由 `sidebar.js` 注入。
>
> 程式實作：`frontend/src/components/app-shell/app-shell.tsx`

## 結構

`sidebar.js` 以字串模板注入整個外殼。桌機與行動版是**兩套不同的版面**（不是同一套的響應式調整）。

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| 側欄本體（品牌、導覽項、收合鈕） | 必填 | `pages/shared/sidebar.css`、`sidebar.js` |
| 系統管理次選單（兩個連結） | 條件式 | `sidebar.js:590`–`:592`：**只有**系統管理員、桌機、且側欄未收合三者同時成立才展開 |
| 通知鈴 ＋ `#notificationDropdown`（含 `#notifMarkAllBtn`「全部標為已讀」） | 選用 | `sidebar.css:745`（`.notif-bell-wrap`）、`:770`（`.notif-dropdown`）；`sidebar.js:2555`、`:2569` |
| 語言切換 `#langToggle`／行動版 `#mobileLangToggle` | 必填 | `sidebar.js:2220`／`:2224` |
| 主題切換 `#sidebarThemeToggleBtn`／`#mobileThemeToggleBtn` | 必填 | `sidebar.js:2266`／`:2228` |
| 使用者區：`#userAvatar`、`#userName`、`#roleIndicator` | 必填 | `sidebar.js:2283`、`:2285` |
| 登出 `#logoutBtn`／`#mobileLogoutBtn` | 必填 | `sidebar.js:2289`／`:2244` |
| `#shortcutHelpModal` 快捷鍵說明 | 選用；外觀見下「快捷鍵總覽的外觀」 | `sidebar.js:2294`（開關在 `:2504`） |
| `.workspace-tab-bar` 工作頁籤列 | 條件式，開過兩頁以上才出現 | `sidebar.css:1063`、`sidebar.js:1685` |

`#userAvatar` 標了 `aria-hidden="true"`（`sidebar.js:2283`），所以頭像不朗讀，身分靠 `#userName` 與 `#roleIndicator` 的文字。

## 變體

| 變體 | 觸發 | 依據 |
| :--- | :--- | :--- |
| 桌機展開 | 預設 | — |
| 桌機收合 | 點收合鈕，`body` 加 `sidebar-collapsed` | `sidebar.js:620`（`matchMedia('(min-width: 768px)')`）、`:631` |
| 行動版 | 視窗 ≤ 767px：側欄變**固定底部列**、品牌區變**固定頂部列** | `sidebar.css:935` 起的 `@media (max-width: 767px)` |
| 深色 | 點主題切換 | `sidebar.css:731` 起的 dark overrides，以及檔尾通知下拉與分頁總覽選單的深色陰影（`:1347`–`:1349`，#458） |

## 適用狀態

交付包記了 **13 個視圖**，是 b1 最多的一個條目。

| 視圖 | 怎麼叫出來 |
| :--- | :--- |
| `role-super-admin` | `localStorage` 的 `labelsuite.systemRole`（`sidebar.js:5`，讀在 `:279`）設成 `super_admin` |
| `state-admin-submenu-open` | 系統管理員 ＋ 桌機 ＋ 未收合，點「系統管理」 |
| `state-sidebar-collapsed` | 桌機點收合鈕 |
| `state-mobile` | 視窗縮到 767px 以下 |
| `state-theme-dark` | 點主題切換 |
| `state-lang-en` | 點語言切換，走 `applyGlobalLanguage()`（`sidebar.js:230`） |
| `state-user-chip` | 使用者區，隨 `labelsuite.systemRole` 變 |
| `state-active-task-type` | 改 `labelsuite.activeTaskType`（`sidebar.js:7`） |
| `state-workspace-tabs` | 開過兩個以上工作頁 |
| `state-logout` | 點登出，handler 一次清掉 7 個 storage 鍵 |
| `param-ap-stage` | 在任務詳情的網址加 `?ap_stage=r1`／`official`（`sidebar.js:848` 只在 `pageKind === 'task-detail'` 時生效） |
| `modal-notification` | 點通知鈴 |
| `modal-shortcut` | 開快捷鍵說明 |

hover／focus／disabled 等元件層狀態**未逐項盤點**——外殼不是單一控制項，它的狀態是上表這 13 種。

## token

`--nav-active-bg`、`--color-tab-active-bg`、`--color-tab-hover-bg`、`--workspace-tab-min-width`、`--workspace-tab-max-width`、`--z-sticky`、`--z-dropdown` 等；`tokens.css` 有一整組**只為側欄與頁籤存在**的 token。b2 已逐條核對：`sidebar.css` 用到 40 個 token，38 個在 `tokens.css`（加入 `--color-primary-strong` 後是 41 個、39 個，#420 再加 `--color-badge-notify` 後是 42 個、40 個）；`--navbar-mobile-height`、`--navbar-mobile-top-height` 兩個要宿主頁面自己定義（`sidebar.css:938`–`:944` 的窄視窗規則用它們）→ `../design-gaps.md` G-24。

浮層的陰影與遮罩不是 token：淺色寫死 Indigo 950 色調的 `rgba(30,27,75,…)`（`sidebar.css:488`、`:502`、`:635`、`:778`、`:1251`），深色另寫黑色覆寫（`:730`–`:740`、`:1347`–`:1349`）。不改成 `--color-ink` 的 `color-mix()`，因為深色的 `--color-ink` 是淺色，陰影會發白 → `../design-gaps.md` G-02 的 #458 段。

## 鍵盤與焦點

`#shortcutHelpModal` 的存在表示有一套鍵盤快捷鍵，但**它不用 `modal-focus.js`**：整個 modal 由 `sidebar.js:2294` 自己注入與開關（`:2504`），`sidebar.js` 全檔沒有引用 `LabelSuiteModalFocus`。`#notificationDropdown` 同樣是 `sidebar.js:2555` 自建。

所以 prototype 有**兩套覆蓋層焦點處理**：[Modal](modal.md) 的共用模組，與 app-shell 自己的。→ `../design-gaps.md` G-23

## 快捷鍵總覽的外觀

原型的 `#shortcutHelpModal` 不用 [Modal](modal.md) 的 `.modal`，自己有一套（`sidebar.css:480`–`:552`）：遮罩（`.shortcut-help-backdrop`）淺色 `rgba(30, 27, 75, 0.36)`、不模糊（`:480`–`:489`；深色改黑 60%，`:736`），面板 `min(760px, 100%)`、圓角 `--radius-lg`、內距 20px、陰影 `0 24px 48px rgba(30, 27, 75, 0.18)`（`:495`–`:505`），標題 18px／700，關閉鈕 34×34 白底、hover 框換主色（`:516`–`:552`）。

前端不照這一套，用共用的 `Dialog`（`frontend/src/components/ui/dialog.tsx`），`size="lg"` 取原型的寬度 760px，其餘用 [Modal](modal.md) 的外觀：遮罩 `--color-overlay` 加模糊 4px、圓角 `--radius-xl`、內距 `--space-xl`、陰影 `--shadow-xl`、標題襯線 20px／700、關閉鈕 32×32 透明底。分組的小標與快捷鍵列留在 `shortcut-overview.tsx`（無襯線 `--text-label`，分組框圓角 `--radius-lg`）。這是登記的差異 W1（#1185）：照原型要多一個遮罩 token 與一個陰影 token，只同意新增遮罩一個；見 `openspec/changes/archive/2026-12-22-prototype-headings-dialog/ui-design.md` §差異。

## 樣式出處

`design/prototype/pages/shared/sidebar.css:1`–`:1316`、`design/prototype/pages/shared/sidebar.js:1`–`:2829`。

`sidebar.css:1073` 與 `sidebar.js:843` 都引用「`MASTER.md` 的 terminology note」來解釋頁籤與 Content Tabs 的命名分工——**那一節在本 repo 還不存在**，見 [content-tabs](content-tabs.md) 與 `../design-gaps.md` G-25。

## 可重現樣本

`shared/app-shell` 的 13 個視圖（見上）。因為沒有自己的 HTML，要在**任何一個載入 `sidebar.js` 的頁面**上叫出來；最省事的是 `dashboard/dashboard.html`。

`sidebar.js` 被 18 個畫面裡的 **16 個**載入，只有 `index.html` 與 `components-showcase.html` 沒有。但其中**只有 11 個頁面連結 `sidebar.css`**（b1 裡只有 `account/profile`）——五個登出狀態的帳號頁載 `sidebar.js` 是為了 `redirectIfLoggedIn()`（`sidebar.js:199`）的導向判斷，不是為了外殼。

## shadcn 對照

候選原語 `Sidebar`（shadcn/ui 的 sidebar block）＋ `DropdownMenu` ＋ `Dialog` ＋ `Tabs`。

- **我們有而它沒有**：工作頁籤列（上限、重開堆疊、改鍵通知三種行為）、`ap_stage` 的網址驅動、桌機／行動兩套完全不同的版面。
- **它有而我們沒有**：收合狀態的 `SidebarProvider` 與 cookie 持久化（我們用 `localStorage`）、鍵盤快捷鍵的標準接法、焦點管理。
- **語意對不上**：shadcn 的 sidebar 是 React 元件樹；我們的是一支 2630 行的 IIFE，用字串模板注入並直接操作 `localStorage` 與 `document`，**沒有任何 props 介面**——重建時這是最大的一塊。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `account/profile` | 唯一連結 `sidebar.css` 的 b1 畫面 |
| `account/login`／`register`／`forgot-password`／`reset-password`／`verify-email` | **只載 `sidebar.js`**，用 `redirectIfLoggedIn()`；沒有外殼 |
| `admin/user-management`、`admin/role-settings`、`dashboard/dashboard`、`task-management/task-list`、`task-new`、`task-detail`（b2 全部視圖） | 連結 `sidebar.css` ＋ `sidebar.js`；除 `dashboard` 外各自在 `<style>` 定義 `--navbar-mobile-height`／`--navbar-mobile-top-height`，`dashboard` 定義在 `dashboard.layout.css:6` → `../design-gaps.md` G-24 |
| `annotation/annotation-list`（全部十二個視圖） | `shared/sidebar.css`＋`sidebar.js`；本頁自己定義 `--navbar-mobile-height: 84px`、`--navbar-mobile-top-height: 64px`（`annotation-list.html:17`–`:19`） |
| `annotation/annotation-workspace`（全部十五個視圖） | 同一份外殼，但**沒有定義**那兩個行動版變數 `--navbar-mobile-height`／`--navbar-mobile-top-height`，`sidebar.css:935`–`:944` 在窄螢幕拿到空值 → `../design-gaps.md` G-24 |
| `dataset/dataset-analysis-list`（全部五個視圖）、`dataset/dataset-analysis-detail`（全部二十七個視圖） | `shared/sidebar.css`＋`sidebar.js`；兩頁都自己定義 `--navbar-mobile-height`／`--navbar-mobile-top-height`（`dataset-analysis-list.html:22`、`dataset-analysis-detail.html:25`） |

b2 的六頁、b3 的兩頁、b4 的兩頁已補上（見上表）。
