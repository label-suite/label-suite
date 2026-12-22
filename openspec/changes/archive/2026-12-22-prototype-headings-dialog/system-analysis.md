# System Analysis

## 需求依據

| 來源               | 章節／編號                                                                                                 | 摘要（一句）                                                                              |
| :----------------- | :--------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| Issue #1176        | 問題描述、工作項目、Ready gate 紀錄                                                                        | 維護者 2026-12-22 裁定（#1164 第 1 題）：卡片與區塊標題照原型改襯線體；對話框標題不在本單 |
| Issue #1185        | 問題描述、工作項目、Ready gate 紀錄                                                                        | 維護者 2026-12-22 裁定：對話框五處全照原型；遮罩色票維護者已同意新增                      |
| 派工檢查點         | #1176、#1185 留言                                                                                          | 兩單合成一個變更、一張 PR，須在 #1146 動概覽畫面之前合併                                  |
| 規格 `docs/specs/` | 無                                                                                                         | 規格不定字體與對話框外觀；本變更沒有業務規格可追溯                                        |
| 設計系統           | `design/system/brand.md` §字體（大標用襯線、`h3` 起回到無襯線）；`design/prototype/pages/shared/modal.css` | 目標樣式的來源                                                                            |
| 原型               | `design/prototype/assets/tokens.css:23-45`（全域 `h1`、`h2`、`.display` 襯線，`h3` 無襯線）                | 判斷標題是否襯線的規則：標籤為 `h1`／`h2` 且頁面 CSS 沒覆寫字體即為襯線                   |
| 參考變更           | 歸檔 `2026-12-22-label-preview-prototype-styles`                                                           | 純外觀變更的寫法範例                                                                      |

## 範圍

- 這次包含：
  - 卡片、區塊標題照原型改襯線體，做成共用樣式（共用元件或語意 token），不逐頁寫死（#1176）。
  - 共用對話框 `dialog.tsx` 五處照原型：遮罩（黑 50%、後方模糊 4px）、標題（襯線 20px／700）、內距 `--space-xl` 與圓角 `--radius-xl`、寬 520px、手機按鈕兩顆並排靠右、陰影 `--shadow-xl`（#1185）。
  - 新增一個遮罩色票於 `design/system/tokens/tokens.css`，淺色與深色同值（黑 50%）；來源：#1185 工作項目第一項，維護者已同意。`design/system/tokens/` 屬受保護目錄，這是唯一獲准的 token 異動，其餘 token 不動。
  - 各對話框自行覆寫的尺寸、內距、按鈕排法一併檢查（見下表）。
  - `design/system/components/modal.md` 與標題對照表同步；`getComputedStyle` 斷言。
- 這次不包含：
  - 行為、文案、權限、端點、資料；焦點、Esc、點遮罩的規則不變。
  - 標記預覽其餘標題（#1177）。
  - 無原型的開發者頁（`dev-gallery`、`dev-health`、`dev-tab-fixtures`）。
  - 規格、原型的修改（原型就是目標，Ready gate 紀錄為「完全一致」，不需同步單）。

## 業務流程

不適用：純外觀變更，沒有規格書的業務流程章節可引用，也沒有跨規格串接。

## 標題盤點（#1176）

「原型襯線？」依 `tokens.css` 全域規則與頁面 CSS 判斷；「待量測」交 `ui-ux` 以瀏覽器量測。

| 頁面                                         | 前端標題（檔案）                                                                                                                                                                                                                                                                                                                                                                                         | 原型襯線？                                                                                       |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| 任務列表、新增任務、角色設定、使用者管理頁首 | `task-list-header`、`task-new-header`、`role-settings-header`、`user-management-header`（h1）                                                                                                                                                                                                                                                                                                            | 是，且前端已是襯線，不改                                                                         |
| 角色設定區塊                                 | `matrix-toolbar`（h2）、`mobile-role-matrix`（h3）                                                                                                                                                                                                                                                                                                                                                       | h2 是（`role-settings.html:83` `.section-title` 18px／600）；h3 待量測                           |
| 個人設定                                     | `profile-header`（h1）、`profile-section-card`（h2）、`email-sent-panel`（h2）                                                                                                                                                                                                                                                                                                                           | h1／h2 無覆寫字體，判為是；`email-sent-panel` 待量測                                             |
| 儀表板                                       | `dashboard-header`（h1，原型 `dashboard.layout.css:73` 襯線）；`platform-user-stats`、`action-entry-section`（h2，原型 `.panel-title`）；`action-entry-card`（h3）                                                                                                                                                                                                                                       | 頁首是；h2 `.panel-title` 與 h3 待量測                                                           |
| 登入類                                       | `auth-card`（h1）                                                                                                                                                                                                                                                                                                                                                                                        | 待量測                                                                                           |
| 任務詳情                                     | `task-detail-header`（h1，原型 `task-detail.html:82` 襯線）；成員、概覽、設定各分頁卡片標題（h2：`members-tab`、`add-members-panel`、`member-list-panel`、`review-assignment-panel`、`overview-section`、`settings-section-card`、`tab-load-error`、`task-page-load-error`；h3：`member-search-entry`、`next-step-card`、`trial-round-table`、`basic-info-editor`、`field-role-list`、`guideline-view`） | 頁首是；h2 依標籤規則應為是，h3 依規則為否，卡片實際類別待量測                                   |
| 新增任務卡片                                 | `basic-info-card`（h2）；`field-preview`、`guideline-role-section`、`sampling-section`（h3）                                                                                                                                                                                                                                                                                                             | 原型卡片標題 `.form-card-title`（16px／600）未設字體，標籤待量測；h3 依規則為否                  |
| 標記預覽、設定                               | `label-config/preview/*`、`settings/*`（h3、h4）                                                                                                                                                                                                                                                                                                                                                         | 不在本變更，歸 #1177                                                                             |
| 對話框與側欄標題                             | 見下節                                                                                                                                                                                                                                                                                                                                                                                                   | 對話框是（`modal.css:35`）；側欄 `audit-drawer.css:28` 是（20px／700），前端 `SheetTitle` 待量測 |

## 對話框盤點（#1185）

共用元件：`frontend/src/components/ui/dialog.tsx`。使用處十五個（不含開發者頁與測試）：

| 對話框                           | 檔案                                                                  | 自行覆寫                                |
| :------------------------------- | :-------------------------------------------------------------------- | :-------------------------------------- |
| 快捷鍵總覽                       | `app-shell/shortcut-overview.tsx`                                     | 寬 `sm:max-w-3xl`                       |
| 放棄變更（角色設定）             | `role-settings/discard-changes-dialog.tsx`                            | 寬 100、文字置中                        |
| 刪除使用者、停用使用者           | `user-management/delete-user-dialog.tsx`、`disable-user-dialog.tsx`   | 標題紅字；按鈕列加上線與上距            |
| 使用者表單                       | `user-management/user-form-dialog.tsx`                                | `gap-0`、寬 130；按鈕列加上線與上距     |
| 成員操作                         | `task-detail/members/member-action-dialog.tsx`                        | 無                                      |
| 關閉資料隔離、儲存影響、離開設定 | `isolation-off-dialog`、`save-impact-dialog`、`settings-leave-dialog` | 無                                      |
| 刪除任務                         | `task-list/delete-task-dialog.tsx`                                    | 寬 110                                  |
| 資料集預覽                       | `task-new/dataset/dataset-preview-dialog.tsx`                         | 寬 `min(1280px,92vw)`、高 88vh、flex 欄 |
| 刪除分類分支                     | `label-config/settings/taxonomy-delete-dialog.tsx`                    | 寬 100                                  |
| 離開新增任務                     | `task-new/leave-confirm-dialog.tsx`                                   | 無                                      |

- 寬度覆寫對應原型：400／520／720，860 與 1280 為個案（`brand.md` 設計決策「響應式斷點與寬度」）；寬 100、110、130 是否改成 400 或 520 交 `ui-ux` 逐一對照。
- 兩個側欄（`audit-log-sheet`、`role-audit-log-sheet`）共用 `sheet.tsx`，遮罩同樣是 `bg-background/80`。

## 跨模組依賴

| 項目         | 說明                                                                                                                                                                                                                                                                                                 |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主規格       | `component-gallery`（Dialog 區塊的開關與焦點行為，不涉外觀）、`design-token-mapping`（新增遮罩色票須進對照層，需檢視是否要加一條 requirement）、`task-label-config`（只提卡片標題的文字，不涉字體）。其餘 `*/spec.md` 提到標題或對話框者只談文案與行為，不受影響。未發現規範字體、尺寸或遮罩色的條文 |
| 既有測試     | `ui/dialog.test.tsx`、`ui/sheet.test.tsx`（`:109` 斷言遮罩帶 `bg-background/80`，若遮罩改色則須改）、`role-settings-edit.test.tsx`（點遮罩，不涉樣式）、`e2e/system-health/dev-gallery.spec.ts`、各頁 E2E 是否斷言字體或大小待 `ui-ux` 確認                                                          |
| 進行中的變更 | #1098（`task-new/label-config/preview`，即將合併，項目對預覽）：不碰共用標題與對話框，檔案不重疊；#1146（`task-detail/overview`，前端稍後開始，建立在本變更上）：本變更須先合併，概覽標題採用共用標題樣式；#1177（標記預覽其餘）：預覽標題不在本變更                                                 |
| 共用層       | 會改 `frontend/src/components/ui/`，依 AGENTS.md 派工規則不與其他動共用層的單並行                                                                                                                                                                                                                    |

## 需求矛盾

無。規格不定字體與對話框外觀，原型與 `brand.md` 一致，維護者已裁定照原型。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                              | 影響                                   | 狀態 |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- | :--- |
| 1   | 側欄（`sheet.tsx`）的遮罩與標題是否一併改？（來源：#1185 只寫「共用對話框」，但 `sheet.tsx` 遮罩同為 `bg-background/80`，原型 `audit-drawer.css:28` 標題也是襯線。建議：標題一併改襯線，遮罩改用同一個新色票，避免同一站有兩種遮罩，並更新 `sheet.test.tsx:109`） | 範圍、`sheet.test.tsx`、兩個側欄的外觀 | 待決 |
| 2   | 寬 100、110、130 的對話框是否改為原型的 400／520？（來源：`brand.md` 寬度決策；#1185 寫「各頁面不各自覆寫」。建議：確認、離開類改 400，表單改 520，由 `ui-ux` 逐一對照原型頁）                                                                                    | 這些對話框的寬度與斷行                 | 待決 |
| 3   | 使用者管理三個對話框的按鈕列上線（`border-t`）原型有無？（來源：`modal.css` 無此線；建議：以原型該頁為準，無則移除）                                                                                                                                              | 三個對話框的按鈕列外觀                 | 待決 |
