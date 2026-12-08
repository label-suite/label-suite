# `admin/role-settings`

> 批次 `b2-admin-dashboard-task` ｜規格 [`docs/specs/06-admin/02-role-settings.mdx`](../../../docs/specs/06-admin/02-role-settings.mdx) ｜檔案 `design/prototype/pages/admin/role-settings.html`（1657 行）｜交付包 commit `eb9a884`

## 入口

從 `admin/user-management` 的頁內分頁切過來，或直接開 `pages/admin/role-settings.html`。

載入：`assets/tokens.css`、`pages/shared/sidebar.css`、`pages/shared/button.css`、`pages/shared/content-tabs.css`、`pages/shared/empty-state.css`（`:12`）、`pages/shared/modal.css`、`pages/shared/sidebar.js`。**沒有載入 `pages/shared/modal-focus.js`**。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/admin/role-settings.html` | [App Shell](../components/app-shell.md)、[Content Tabs](../components/content-tabs.md)（`.admin-tabs`，`:464`–`:466`，帶 `role="tablist"`／`aria-selected`）、[Data Table](../components/data-table.md)（權限矩陣 `.matrix-table`，`:507`）、[Button](../components/button.md)（「編輯」`:477`）、[Badge](../components/badge.md)（本頁自己的 `.badge`，`:365`） |
| `#state-dirty` | 點「編輯」（`:477`）後改任一格、還沒儲存 | [Alert Banner](../components/alert-banner.md)（本頁的 `.dirty-banner`，`:385`）、[Button](../components/button.md)（「取消」`:492`、「儲存」`:495`） |
| `#state-conflict` | 開兩個分頁，兩邊都進編輯；先在一邊儲存，再到另一邊儲存（`saveMatrix`，`:1883`，比對 `localStorage` 版本） | [Alert Banner](../components/alert-banner.md)（`.conflict-banner`，`:398`，含「重新載入」）、[Toast](../components/toast.md)（error）。儲存鈕停用 |
| `#toast-saved` | 編輯後儲存成功 | [Toast](../components/toast.md)（本頁自己的 `.toast*`，`:248`；容器 `:1057`） |

下面三個狀態原本交付包沒有列（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）：

| 狀態 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#modal-audit-log` | 點「操作紀錄」鈕（`#auditLogBtn`），`openAuditDrawer()` 從右側滑出抽屜 | [Sheet](../components/sheet.md)（`.audit-drawer`，`shared/audit-drawer.css:4`–`:30`，見下）、[Modal](../components/modal.md) 的 `.modal-close`（`shared/audit-drawer.js:43`）、[Empty State](../components/empty-state.md)（`empty-state-compact`，`shared/audit-drawer.js:51`） |
| `#modal-dirty` | 編輯中改任一格後按「取消」或切走（`:1792`） | [Modal](../components/modal.md)（`#dirtyModal`，`:1035`，`role="dialog"`／`aria-modal`）、[Button](../components/button.md)（`.btn-danger`，`:1049`） |
| `#state-stored-invalid` | `localStorage` 的 `labelsuite.roleSettings.matrix` 不合法時重新整理（`#storedInvalidBanner`，`:435`） | [Alert Banner](../components/alert-banner.md) |

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.btn-ghost`／`.btn-cta`（`:77`–`:78`、`:305`–`:306`） | **本頁重新定義**，它已經載入 `button.css` → `../design-gaps.md` G-33（同型問題，b1 只登記了 `account/profile`）、G-37 |
| `.banner`／`.dirty-banner`／`.conflict-banner`（`:44`–`:60`） | Alert Banner 的又一份實作，用 `--color-warning-*`／`--color-error-soft-*` → G-07 |
| `.matrix-table`（`:88`），第一欄與表頭 sticky（`:111`、`:140`） | 包在 `role="region" tabindex="0"` 的容器裡，**鍵盤可以捲**——和 [Data Table](../components/data-table.md) 的 G-27 正好相反 |
| `.audit-drawer`／`.audit-drawer-overlay`（`shared/audit-drawer.css:4`–`:30`；窄視窗改成由下往上，`:57`–`:63`） | 右側抽屜。**已於 #422 抽成共用檔** `pages/shared/audit-drawer.css`／`audit-drawer.js`，與 `admin/user-management` 共用，並接上焦點陷阱 → G-38 |
| `.toast*`（`:248` 起） | 右下角（#423 起，與規格一致）；`TOAST_DURATIONS`（`:1990`）與 UXC-07 一致 → G-39 |

## 業務行為

連回規格 [`06-admin/02-role-settings.mdx`](../../../docs/specs/06-admin/02-role-settings.mdx)。本頁的 UXC 落點：UXC-03（`beforeunload` `:1774`、取消守門 `:1792`）、UXC-07（`:1989`）、UXC-10（Esc／Enter，`:1781`）。
