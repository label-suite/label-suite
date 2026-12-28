# `admin/user-management`

> 批次 `b2-admin-dashboard-task` ｜規格 [`docs/specs/06-admin/01-user-management.mdx`](../../../docs/specs/06-admin/01-user-management.mdx) ｜檔案 `design/prototype/pages/admin/user-management.html`（1647 行）｜交付包 commit `eb9a884`

## 入口

側欄「使用者管理」。頁內分頁可切到 `admin/role-settings`。

載入：`assets/tokens.css`、`pages/shared/modal.css`、`pages/shared/sidebar.css`、`pages/shared/button.css`、`pages/shared/empty-state.css`、`pages/shared/content-tabs.css`、`pages/shared/audit-drawer.css`、`pages/shared/list-controls.css`（#1368）；腳本 `pages/shared/sidebar.js`、`pages/shared/modal-focus.js`、`pages/shared/list-controls.js`（#1368）、`pages/shared/audit-drawer.js`。本頁又在 `<style>` 補寫了 modal 的規則（`:146`）。交付包 `#modal-invite` 的說明寫「`shared/modal.css` 不在本頁」，與 `<link>` 不符——以檔案為準。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#state-default` | 開 `pages/admin/user-management.html` | [App Shell](../components/app-shell.md)、[Content Tabs](../components/content-tabs.md)（`:285`–`:287`）、[List Toolbar](../components/list-toolbar.md)（篩選按鈕 `.list-tools`，`:293`；本頁的 `.search-wrap`，`:61`）、[Data Table](../components/data-table.md)（`:319`–`:322`，姓名、電子郵件、建立時間可以排序）、[Badge](../components/badge.md)（本頁的 `.badge`，`:106`）、[Pagination](../components/pagination.md)（本頁的 `.page-btn`，`:118`–`:136`） |
| `#state-filtered-empty` | 加 `?q=`／`?status=`／`?role=` 篩到 0 列；`status=deleted` 列出已刪除的帳號，`sim_many=1` 看換頁 | [Empty State](../components/empty-state.md)（`empty-state-page`，`:450`–`:462`，含「清除篩選」） |
| `#modal-invite` | 點「新增使用者」（交付包叫它 invite，畫面標題是「新增使用者」，`addModal`，`:473`） | [Modal](../components/modal.md)（本頁版，`role="dialog"`／`aria-modal`）、[Input](../components/input.md)（本頁的 `.form-input`，`:156`，不是正典 `.input`）、[Button](../components/button.md) |
| `#toast-action` | 停用或啟用一個帳號：停用要先確認（`disableModal`，`:577`） | [Toast](../components/toast.md)（本頁的 `.toast*`，`:187`–`:227`）、[Modal](../components/modal.md)、[Alert Banner](../components/alert-banner.md)（`.alert-banner.warning`，`:588`）、[Button](../components/button.md)（`.btn-danger`，`:599`） |

| `#modal-edit` | 點某一列的「編輯」：`openEditModal()` 開 `editModal`（`:526`） | [Modal](../components/modal.md)（本頁版，`role="dialog"`／`aria-modal`）、[Input](../components/input.md)（本頁的 `.form-input`）、[Button](../components/button.md) |
| `#modal-audit-log` | 點某一列的「查看異動紀錄」：稽核紀錄抽屜（`shared/audit-drawer.js:36`，與 `admin/role-settings` 同一份） | [Sheet](../components/sheet.md)（`.audit-drawer`）、[Modal](../components/modal.md) 的 `.modal-close`、[Empty State](../components/empty-state.md)（空的時候 `empty-state-compact`，`shared/audit-drawer.js:51`） |

上面兩列原本交付包沒有列（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| `.badge`（`:106`）、`.page-btn`（`:128`–`:137`）、modal（`:147`–`:151`）、`.toast*`（`:190`–`:229`） | 全部是共用元件在本頁的**重新定義** → G-03、G-10、G-37；`.btn-primary`／`.btn-ghost`（`:57`）只剩版面規則，外觀來自 `button.css` |
| `.alert-banner`（`:179`）＋ `.warning`（`:184`） | 全 prototype 唯一一個 Alert Banner 修飾子 → G-07 |
| `.audit-drawer` | 見 [`admin-role-settings.md`](admin-role-settings.md)；已於 #422 抽成共用檔，→ G-38 |

## 業務行為

連回規格 [`06-admin/01-user-management.mdx`](../../../docs/specs/06-admin/01-user-management.mdx)。UXC 落點：UXC-07（`TOAST_DURATIONS`，`:1511`）、UXC-10（只有新增與編輯可點遮罩關閉，`:1296`；停用確認按 Enter 送出，`:1308`）、UXC-11（`:996`）。
