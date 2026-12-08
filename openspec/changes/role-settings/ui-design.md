# UI Design

本 change 新增角色設定頁 `/admin/role-settings`（規格 06-02），把分頁列與側欄次選單的「角色設定」接上真正的頁面（06-01-S02、07-01-S12、07-01-S21）。畫面依據是 `design/prototype/pages/admin/role-settings.html`（PR #984 照規格 06-02 逐字更新後的版本）與它載入的 `pages/shared/audit-drawer.js`；元件與狀態依 `design/system/`，但 PR #984 的說明已列出 `pages/admin-role-settings.md`、`data-table.md`、`proto-toggle-bar.md`、`toggle-switch.md`、`alert-banner.md`、`toast.md`、`content-tabs.md`、`chip.md`、`brand.md` 的斷點數已過時，兩邊不一致時以 prototype 加規格為準。

這一頁只有系統管理員到得了，畫面與它的三個資料操作都不碰任務資料與標準答案；矩陣沒有、也不會有答案讀取的格（PRD §不是角色的讀取對象），所以本頁沒有 Hard Rule 6 要遮的東西。

## 頁面與路由

| 路由                   | 頁面                                                                                  | 對應的規格                                                                                                                                                                                                                                                                          | 需要的角色                                                               |
| :--------------------- | :------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- |
| `/admin/role-settings` | `RoleSettingsPage`（`frontend/src/pages/admin-role-settings/role-settings-page.tsx`） | 規格 06-02 §進到角色設定、§檢視角色權限矩陣、§維護角色權限配置、§查看操作紀錄、§固定格不能改、§不同螢幕寬度的呈現、§資料欄位；規格 06-01 §存取與分頁切換 第 2 條（06-01-S02）；規格 07-01 §系統管理的次選單 第 1、2 條、§目前位置（07-01-S12、S21）；規格 07-02 §頁籤的標題 第 2 條 | 已登入、系統角色為系統管理員；不涉及任務成員身分（任務角色只是矩陣的欄） |

路徑沿用 `frontend/src/lib/route-paths.ts` 已定義的 `ROLE_SETTINGS_HREF`。路由註冊在 `frontend/src/app/router.tsx`，與 `/admin/user-management` 同層，包在既有的 `RequireSystemAdminRoute` 裡，`handle` 宣告：

| 欄位            | 值                                                                                                                                                    | 依據                                                                                                                                                    |
| :-------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `navKey`        | `systemAdmin`                                                                                                                                         | 07-01 §目前位置；07-01-S12                                                                                                                              |
| `adminSubKey`   | `roleSettings`                                                                                                                                        | 07-01 §系統管理的次選單；07-01-S12（次選單的「角色設定」也是目前項）                                                                                    |
| `roleIndicator` | `systemAdmin`                                                                                                                                         | 07-01 §導覽項目與可見性（頁面指定的角色標示優先）；06-02-S04 英文為 `System Admin`                                                                      |
| `workspaceTab`  | `kind: "roleSettings"`、`title: "workspaceTabs.pageName.roleSettings"`、`iconNavKey: "systemAdmin"`、`identity: "viewState"`、`reportsUnsaved: false` | 07-02 §頁籤的標題 第 2 條（沒有小標籤）；07-02 §未儲存保護「只有標記工作區與新增任務會回報未儲存狀態」；clarification Q1 決議照 07-02，本頁不回報、不攔 |

瀏覽器標題沿用 `common:documentTitle`，頁面名稱「角色設定」／`Role Settings`。

### prototype 對照

| 頁面區塊                                     | prototype 來源                                                                                                                                                                                                           | 對應的規格                                                                                                     |
| :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| 頁內橫幅（未儲存、衝突、讀不到、存檔不合法） | `role-settings.html` 的 `#dirtyBanner`、`#conflictBanner`、`#loadErrorBanner`、`#storedInvalidBanner`                                                                                                                    | §未儲存變更的提示；§儲存用樂觀鎖 第 3 條；§邊界情況「矩陣載入失敗」（Q17）；§讀回的矩陣不合法時 第 2 條（Q18） |
| 頁首與分頁列                                 | `.page-header`、`#adminTabs`                                                                                                                                                                                             | §這一頁定什麼 第 1 條；§怎麼進來 第 2 條                                                                       |
| 矩陣區塊標題、說明與動作                     | `#matrixSectionTitle`、`#matrixSectionDesc`、`.page-actions`（`#editBtn`、`#auditLogBtn`、`#cancelBtn`、`#saveBtn`）                                                                                                     | §適用格 第 5 條（Q21）；§閱覽模式與編輯模式                                                                    |
| 權限矩陣表格（768 以上）                     | `#matrixScrollWrapper` > `#matrixTable`；768–1279 的 `@media` 收窄                                                                                                                                                       | §兩層授權模型；§權限鍵；§適用格；§預設矩陣；§固定格不能改 第 2 條；§不同螢幕寬度的呈現 第 1、4 條              |
| 手機分段（767 以下）                         | `#mobileMatrix`（`#mobileLayerTabs`、`#mobileRoleChips`、`#mobileModules`，由 `renderMobileMatrix()` 產生）                                                                                                              | §不同螢幕寬度的呈現 第 2 條（Q16）                                                                             |
| 取消確認視窗                                 | `#dirtyModal`                                                                                                                                                                                                            | §取消要先確認                                                                                                  |
| 通知                                         | `.toast-container`（右下角）、`showToast()`                                                                                                                                                                              | §儲存成功與失敗的回饋                                                                                          |
| 不合法格的標示                               | `applyInvalidMarks()`（`.cell-invalid`、`.cell-invalid-msg`、`aria-invalid`、`aria-describedby`）                                                                                                                        | §儲存成功與失敗的回饋 第 8 條（Q19）                                                                           |
| 操作紀錄抽屜                                 | `pages/shared/audit-drawer.js`（外框）＋ `role-settings.html` 的 `renderAuditLog()`（內容）                                                                                                                              | §操作紀錄抽屜                                                                                                  |
| 無權限畫面（重查後仍是系統管理員，Q22）      | `role-settings.html` 沒有；版型沿用規格 07-03 的無權限畫面，以 `design/prototype/pages/task-management/task-detail.html` 的 `?sim_403=1`（視圖 `task-management/task-detail#sim-403`）為準，實作是共用的 `BlockedScreen` | 規格 07-03 §無權限；06-02 §邊界情況「進入與權限」；clarification Q22                                           |
| 四種原型才叫得出的狀態                       | 頁底原型狀態切換列（`data-proto-state` 為 `load-error`、`stored-invalid`、`save-error`、`save-invalid`）；**原型鷹架，不實作**                                                                                           | 同上各列                                                                                                       |

prototype 沒有的畫面有三處：矩陣的**載入中**與操作紀錄抽屜的**載入中、讀取失敗**（prototype 讀 `localStorage`，沒有這兩種狀態），低保真描述見 [§畫面狀態](#畫面狀態)；以及**無權限畫面**，版型指向 07-03 在 `task-detail.html` 的既有畫面，不另畫低保真。

### 進入、離開與返回

依 `docs/specs/06-admin/index.mdx` §Logic Flow（P2）：

| 動作                                                                                                                            | 結果                                                                                                                                                    | Logic Flow                                       |
| :------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------- |
| 側欄「系統管理」次選單點「角色設定」                                                                                            | 直接進本頁，不先落在使用者管理；顯示閱覽模式（06-02-S02、07-01-S21）                                                                                    | 分段一第 2 條 X3 → D1，第 7 條 D2 是 → P2        |
| 使用者管理頁點「角色設定」分頁                                                                                                  | 進本頁、閱覽模式（06-02-S01、S23、06-01-S02）                                                                                                           | 分段二第 1 條 P1 → P2                            |
| 直接開網址，未登入                                                                                                              | 守門以取代歷史紀錄的方式導向登入頁（06-02-S22）                                                                                                         | 分段一第 3 條 D1 否 → X1                         |
| 直接開網址，平台成員                                                                                                            | `RequireSystemAdminRoute` 以取代歷史紀錄的方式導向儀表板，不帶擋下說明；頁面不掛載、不送矩陣請求（06-02-S21、S24）                                      | 分段一第 5 條 D2 否 → X2                         |
| 本頁點「使用者管理」分頁                                                                                                        | 換到使用者管理（06-02-S14）                                                                                                                             | 分段二第 2 條 P2 → P1                            |
| 本頁的讀取、儲存或抽屜回 `403 PERMISSION_DENIED`（`classifyRejection(...) === "denied"`），重查後已不是系統管理員（中途被降級） | 不顯示錯誤、不給重試；清掉矩陣與變更紀錄快取、重查登入狀態，由守門以取代歷史紀錄的方式導向儀表板（06-02 §邊界情況「進入與權限」第 2 條）                | 分段二第 4 條 P2 → X2                            |
| 同上，重查後**仍是系統管理員**（Q31 兩格壞掉、版本列不存在等，Q22）                                                             | 不轉頁；頁內橫幅全部收起，矩陣區塊換成無權限畫面（`BlockedScreen kind="denied"`），唯一出口「回儀表板」前往 `/dashboard/dashboard`（clarification Q22） | 頁內狀態，不是跨頁連線；「回儀表板」等同 P2 → X2 |
| 儲存回 `403 CSRF_FAILED`                                                                                                        | 不是失去權限：走一般儲存失敗，留在本頁編輯模式、草稿保留（clarification Q22）                                                                           | —                                                |
| 儲存成功、取消                                                                                                                  | 留在本頁，不導頁（§怎麼進來 第 3、4 條）                                                                                                                | 不是跨頁連線（Logic Flow 盤點摺疊區塊）          |
| 編輯中切到別頁、切或關工作頁籤、重新整理                                                                                        | 本頁不攔，也不掛瀏覽器 `beforeunload`，草稿隨頁面卸載消失（clarification Q1）                                                                           | —                                                |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改好）

| 節                      | 異動 | 摘要                                                                                                                                                                       |
| :---------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| frontmatter             | 修改 | `updatedAt` 改 2026-12-08                                                                                                                                                  |
| §路由                   | 新增 | 開頭那句的註冊清單加角色設定；新增 `/admin/role-settings` 一列（頁面元件、守門、`handle`、版面由上而下、三種寬度、哪些狀態不進網址、無權限的去向、規格與 Logic Flow 節點） |
| §頁面與功能元件         | 新增 | `RoleSettingsPage` 一列（`features/admin/role-settings/` 的元件、用到的原語、三個資料操作與失效規則、namespace）                                                           |
| §前端骨架 › §元件展示頁 | 修改 | `content-tabs` 加按鈕型（`role="group"`、`aria-pressed`），展示頁這一節兩種各一個樣本                                                                                      |
| §已知限制               | 修改 | 「多數落點頁」與「工作頁籤的多數頁面種類」兩列拿掉 06-02，正式頁面清單加角色設定                                                                                           |
| §決策紀錄               | 新增 | 2026-12-08 一列（含對照層加任務角色欄兩個語意變數）                                                                                                                        |

## 元件樹

`features/admin/` 只服務系統管理模組（原型模組 `admin` 對到這個 feature，F5）；本頁的業務元件放新的流程子目錄 `features/admin/role-settings/`，頁面只經 `features/admin/index.ts` 匯入（F1）。下表的「設計系統無」都已查過 `design/system/components/` 與 `MASTER.md`。

```text
RoleSettingsPage                         設計系統無（頁面組合層）：新建，放 frontend/src/pages/admin-role-settings/role-settings-page.tsx（＋ index.ts）
│                                        向 features/auth 取登入者與 useForgetSession、向 features/app-shell 取 showToast 與 useShellViewport，以 props 交給 features/admin
├─ RoleSettingsBanners                   設計系統無（本頁的橫幅組）：新建，放 frontend/src/features/admin/role-settings/role-settings-banners.tsx
│  ├─ 未儲存變更橫幅                     alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（warning，無按鈕）
│  ├─ 版本衝突橫幅（含「重新載入」）     alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error）＋ button.md：沿用 frontend/src/components/ui/button.tsx（outline、sm）
│  ├─ 讀不到橫幅（含「重試」、追蹤碼）   alert-banner.md：沿用 alert.tsx（error）＋ button.tsx ＋ 設計系統無：沿用 frontend/src/components/trace-id-line.tsx
│  └─ 已儲存的設定有問題橫幅（含「重試」） alert-banner.md：沿用 alert.tsx（error）＋ button.tsx
├─ RoleSettingsHeader                    設計系統無（頁首文字）：新建，放 frontend/src/features/admin/role-settings/role-settings-header.tsx（排版同 user-management/user-management-header.tsx）
├─ AdminTabs current="roleSettings"      content-tabs.md：沿用 frontend/src/features/admin/admin-tabs.tsx（內用 frontend/src/components/ui/content-tabs.tsx），不改
├─ RoleSettingsView                      設計系統無（組合層）：新建，放 frontend/src/features/admin/role-settings/role-settings-view.tsx
│  ├─ MatrixToolbar                      設計系統無：新建，放 frontend/src/features/admin/role-settings/matrix-toolbar.tsx
│  │  ├─ 區塊標題「角色權限矩陣」與說明  純文字（h2 ＋ p）
│  │  ├─ 「編輯」                        button.md：沿用 frontend/src/components/ui/button.tsx（ghost；Lucide SquarePen）
│  │  ├─ 「操作紀錄」（只有圖示）        button.md：沿用 button.tsx（xs、只有圖示的 neutral-outline；Lucide History；aria-label）
│  │  ├─ 「取消」                        button.md：沿用 button.tsx（ghost）
│  │  └─ 「儲存」                        button.md：沿用 button.tsx（cta、loading；Lucide Save）
│  ├─ PermissionMatrixTable（768 以上）  data-table.md：沿用 frontend/src/components/ui/data-table.tsx 的原語（DataTable／Header／Head／Body／Row／Cell），本頁以 className 讓儲存格可換行
│  │  │                                  新建，放 frontend/src/features/admin/role-settings/permission-matrix-table.tsx
│  │  ├─ 兩組表頭（系統角色、任務角色）與角色欄名
│  │  ├─ 模組列（六段）
│  │  └─ MatrixCell                      設計系統無（勾選格；設計系統沒有 Checkbox 規格）：新建，放 frontend/src/features/admin/role-settings/matrix-cell.tsx，原生 <input type="checkbox">
│  │     ├─ FixedLock                    設計系統無（鎖頭）：新建，放 frontend/src/features/admin/role-settings/fixed-lock.tsx（Lucide Lock；原生 title ＋ aria-label，不用 tooltip.md——它是欄位標籤旁的說明觸發鈕，結構不同且尚未實作）
│  │     ├─ 「需任務角色」徽章           badge.md：沿用 frontend/src/components/ui/badge.tsx（warning；Lucide Ban，768–1279 隱藏圖示）
│  │     ├─ 「（唯讀）」標示              純文字
│  │     └─ 不合法格的說明「這一格的設定不合法」 純文字（aria-describedby 的目標）
│  ├─ MobileRoleMatrix（767 以下）       設計系統無：新建，放 frontend/src/features/admin/role-settings/mobile-role-matrix.tsx
│  │  ├─ 層級選擇（系統角色／任務角色）  content-tabs.md：沿用並擴充 frontend/src/components/ui/content-tabs.tsx——加按鈕型（容器 role="group"、每顆 <button aria-pressed>，外觀同既有分頁），元件展示頁補樣本
│  │  ├─ MobileRolePicker（角色單選列）  設計系統無（chip.md 的選取 chip 有勾選框、role="checkbox"／"radio"，結構不同）：新建，放 frontend/src/features/admin/role-settings/mobile-role-picker.tsx，<button aria-pressed>
│  │  └─ 模組卡 × N → 權限列             card 外觀用語意 class，不套 card.md（本頁的 .mobile-module 只有框線與標題列）
│  │     ├─ 開關                         toggle-switch.md：沿用 frontend/src/components/ui/switch.tsx
│  │     └─ FixedLock                    同上，沿用本 feature 的 fixed-lock.tsx
│  ├─ 無權限畫面（取代矩陣區塊，Q22）    設計系統無對應的 components 規格（規格 07-03 的整頁畫面）：沿用 frontend/src/components/blocked-screen.tsx 的 BlockedScreen（kind="denied"、headingLevel 2，頁首的 h1 保留）
│  ├─ MatrixSkeleton                     skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；新建，放 frontend/src/features/admin/role-settings/matrix-skeleton.tsx
│  ├─ DiscardChangesDialog               modal.md：沿用 frontend/src/components/ui/dialog.tsx（alertdialog）＋ button.md：沿用 button.tsx（ghost、destructive）；新建，放 frontend/src/features/admin/role-settings/discard-changes-dialog.tsx
│  └─ RoleAuditLogSheet                  sheet.md：沿用 frontend/src/components/ui/sheet.tsx（right／bottom 由頁面依視窗寬度傳入）；新建，放 frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx
│     ├─ 載入中                          skeleton.md：沿用 skeleton.tsx（三張卡片高的長條，同 audit-log/audit-log-sheet.tsx）
│     ├─ 讀取失敗                        alert-banner.md：沿用 alert.tsx（error）＋ button.tsx「重試」＋ trace-id-line.tsx
│     ├─ 空狀態「尚無操作紀錄」          empty-state.md：沿用 frontend/src/components/ui/empty.tsx 的 EmptyCompact
│     └─ RoleAuditLogEntryList           設計系統無（紀錄卡片屬 feature，sheet.md 明寫）：新建，放 frontend/src/features/admin/role-settings/role-audit-log-entry-list.tsx
│        ├─ 「權限更新」徽章             badge.md：沿用 badge.tsx（role 變體）
│        └─ 下一頁的捲動觸發點           純結構（列表底部的哨兵元素，進入可視範圍就讀下一頁，Q7）；讀取中與失敗沿用上面的骨架與錯誤橫幅
└─ 通知（右下角）                        toast.md：沿用 frontend/src/components/ui/toast.tsx，經頁面傳入的 Notify（frontend/src/features/admin/notice.ts）呼叫外殼的 showToast
```

邏輯與文字對照（不是元件，同放 `features/admin/role-settings/`）：

| 檔案                  | 內容                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `use-matrix-draft.ts` | 閱覽／編輯模式、草稿與基準（值與版本）、未儲存判斷、衝突狀態、不合法格集合、767 以下選的層級與角色                                                                                                                                                                                                                                                                                                                                                                     |
| `use-matrix-save.ts`  | 送出一次儲存、依結果分成成功有變更、成功無變更、版本衝突、內容不合法、已儲存不可信（Q21）、一般失敗（含 `403 CSRF_FAILED`）、無權限（`403 PERMISSION_DENIED`，Q22）七種後續與通知；衝突與已儲存不可信的通知文字取自 `409` 回應的 `message`（A8）                                                                                                                                                                                                                       |
| `matrix-labels.ts`    | 權限鍵 → 說明（功能權限欄、手機列、開關名稱）與中文權限名稱（通知點名用）的 i18n 鍵；角色值 → 角色名；「第一格」的顯示順序比較                                                                                                                                                                                                                                                                                                                                         |
| 無權限處理            | 沿用 `features/admin/user-management/use-access-loss.ts` 的作法；兩頁同一個概念，移到 `features/admin/` 根層並改成接收要清除的查詢鍵，使用者管理改用新位置（同一 feature 內，F1 允許；F5 同一概念才抽）。判定只認 `classifyRejection(...) === "denied"`（`403 PERMISSION_DENIED`）與延續不了的 `401`（`isAuthError`），`403 CSRF_FAILED` 不算。重查完成後仍是系統管理員時畫無權限畫面，由本頁依登入者決定（Q22），共用 hook 只回報「已失去存取」，使用者管理的行為不變 |

共用元件只有兩處異動，都在 `frontend/src/components/`：`content-tabs.tsx` 加按鈕型（第二個用法，擴充既有 props，F5 正例）；不新增其他共用元件。`MatrixCell`、`FixedLock`、`MobileRolePicker` 只有本頁用，留在 feature（F5）；設計系統沒有 Checkbox 與「角色單選列」的規格，是已知的設計系統缺口；clarification U-9 定為不在本次範圍、留給 design-system-setup，本次不自補規格。

## 資料來源

operationId 依 `api-contract.md`（clarification P1 對齊）；欄位寫的是畫面需要的資料，回應形狀以契約為準。

| 區塊                               | operationId             | 畫面需要的資料                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 快取鍵／失效時機                                                                                                                                                                                             |
| :--------------------------------- | :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 權限矩陣（表格與手機分段共用一份） | `getRoleMatrix`         | `version`；`roles`、`keys`（含 `layer`、`section`）、`cells` 依回應的顯示順序畫，不自己排；每個適用格的 `allowed` 與 `fixed`。固定格的鎖頭提示依 `allowed` 選「固定開啟」或「固定關閉」，沒有另外的固定值欄位（clarification P2）。`keys[].enabled` 畫面不用：待啟用的鍵不標示、可編輯（Q3）。錯層的格不在回應裡，由 `keys[].layer` 與 `roles[].layer` 不同推得（Q4 的顯示見 §版面與控制項對照）。讀回不合法是 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，與 `500`、網路錯誤只以 `code` 區分 | 生成的 query key；頁面掛載時讀。儲存成功且有變更 → 以回應的 `matrix` 更新或使之失效；「重試」「重新載入」→ 重讀。**編輯模式期間**背景重讀不得改動草稿與基準版本（避免把別人的新版本當成自己的基準送出，S51） |
| 儲存（mutation）                   | `updateRoleMatrix`      | 送：基準 `version` ＋ 整份 62 格（不送錯層格）。回：`changed` 與儲存後的 `matrix`。錯誤：`409 ADMIN_ROLE_MATRIX_CONFLICT`（衝突）；`400 ADMIN_ROLE_MATRIX_INVALID`（內容不合法，`errors[]` 依顯示順序排好，`errors[0]` 就是通知要點名的第一格，Q13）；`409 ADMIN_ROLE_MATRIX_STORED_INVALID`（已儲存不可信，Q21）；`500 INTERNAL_ERROR`（一般失敗）                                                                                                                                       | 成功且 `changed: true` → 使矩陣與變更紀錄失效；`changed: false` → 不需失效；衝突 → 不重讀，等「重新載入」；不合法、一般失敗 → 不失效                                                                         |
| 操作紀錄抽屜                       | `listRoleMatrixChanges` | `items[]` 的 `occurredAt`、`actor.name`／`actor.deletedCode`、`action`、`cells[]`（`roleKey`、`permissionKey`、`before`、`after`）與 `total`。伺服器已由新到舊排序；一次讀 20 筆（`limit=20`），捲到列表底部再以下一個 `offset` 讀下一頁，已讀筆數達 `total` 即停（Q7）。時間轉台北時間顯示（Q7）；操作者已刪除時顯示 `已刪除的使用者 #短碼`（Q6）；`actor` 本身為 `null` 時沒有短碼可用，顯示 `—`（契約：查不到帳號，正常不會發生）                                                      | 只在抽屜開著時讀；分頁以 infinite query 依 `offset` 累加；關閉不清快取；儲存成功有變更 → 失效（重開從第一頁讀）                                                                                              |

畫面上的文字（權限說明、中文權限名稱、角色名、模組標題）由前端語言檔依權限鍵與角色值取，**不顯示權限鍵原名**（Q15）；只有抽屜的變更清單原樣顯示原始值（§操作紀錄抽屜 第 4 條）。白名單 24 個鍵都要有中英兩套說明與名稱，由單元測試逐鍵檢查，缺一個就失敗，不在畫面上退回顯示鍵名。

### URL 狀態

本頁**沒有**可分享的狀態：沒有篩選、分頁或子分頁。閱覽或編輯模式、草稿、767 以下選的層級與角色、抽屜與對話框開關都是純局部狀態，不進網址（F4）；重新整理回到閱覽模式與「系統角色 › 平台成員」，符合 06-02-S11、S07。

## 狀態管理

| 去處                             | 放什麼                                                                                                                                  |
| :------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| 伺服器狀態（TanStack Query）     | 已儲存的矩陣與版本、變更紀錄                                                                                                            |
| 網址                             | 無                                                                                                                                      |
| 局部 UI 狀態（`useMatrixDraft`） | 模式（閱覽／編輯）、進入編輯時凍結的基準（值與版本）、草稿、`isDirty`、`conflict`、不合法格集合、手機的層級與角色、對話框與抽屜是否開著 |

不需要全域 store：所有狀態都只活在這一頁，離開即丟（與規格 07-02 把本頁視為沒有未儲存變更一致，clarification Q1）。

`isDirty` 的判定（clarification Q2）：逐格比對草稿與已儲存的基準值，任何一格不同才算；改了又改回原值就不算，全部相同時收起「有未儲存的變更」橫幅（與 prototype 的 `onCheckboxChange()` 一致；伺服器同樣回 `changed: false`）。這個判定同時決定未儲存橫幅、取消要不要確認、儲存成功時要不要顯示通知。

mutation 後的失效見上表；儲存成功有變更時另把 `isDirty`、`conflict`、不合法格全部清掉並回到閱覽模式。

## 互動與表單

| 情境                        | 行為                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 依據                                             |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------- |
| 進頁                        | 閱覽模式；表格勾選格與手機開關全部 `disabled`；動作由左至右「編輯」「操作紀錄」（Q16），「編輯」可按（矩陣已載入時）                                                                                                                                                                                                                                                                                                                                          | §閱覽模式與編輯模式 第 1 條；S05                 |
| 點「編輯」                  | 凍結基準（值與版本），進入編輯模式；「編輯」隱藏，動作由左至右「操作紀錄」「取消」「儲存」（Q16）；非固定格可改（含五個待啟用的鍵，不另標示，Q3），固定格維持 `disabled` 並有鎖頭                                                                                                                                                                                                                                                                             | 第 2、3 條；§固定格不能改                        |
| 改一格                      | 重算 `isDirty`；為真時頁首出現未儲存橫幅（`role="alert"` 主動宣告），全部改回原值時收起（Q2）                                                                                                                                                                                                                                                                                                                                                                 | §未儲存變更的提示；S18                           |
| `（唯讀）`                  | 依**目前顯示的值**計算：某個任務角色的「檢視任務詳情」開、「編輯任務設定」關，就在那個角色的「檢視任務詳情」格下方顯示；預設值時只有審核員那一格（與 prototype 相同）                                                                                                                                                                                                                                                                                         | §適用格 第 7 條；S38                             |
| 點「取消」，無變更          | 直接回閱覽模式，不跳視窗                                                                                                                                                                                                                                                                                                                                                                                                                                      | §取消要先確認 第 4 條；S15                       |
| 點「取消」，有變更          | 開取消確認視窗；「繼續編輯」關窗、草稿保留、焦點回「取消」；「放棄變更」草稿回到基準、清掉衝突與不合法標示、回閱覽模式                                                                                                                                                                                                                                                                                                                                        | 第 1–3 條；S13、S16、S17                         |
| 點「儲存」                  | 一律送出（含無變更，S47），帶進入編輯時的基準版本；送出中「儲存」顯示 loading 並停用、「取消」停用、所有勾選格與開關停用，防重複送出；「操作紀錄」照常可開                                                                                                                                                                                                                                                                                                    | §儲存用樂觀鎖 第 1 條；F8                        |
| 儲存結果：成功、有變更      | 成功通知 `角色權限設定已儲存`（3 秒）；橫幅收起；回閱覽模式                                                                                                                                                                                                                                                                                                                                                                                                   | §儲存成功與失敗的回饋 第 1 條；S12、S55          |
| 儲存結果：成功、無變更      | **不顯示通知**，直接回閱覽模式                                                                                                                                                                                                                                                                                                                                                                                                                                | §儲存用樂觀鎖 第 6 條（Q20）；S48                |
| 儲存結果：版本衝突          | 錯誤通知（不自動消失，文字是 `409` 回應的 `message`，即 `版本衝突，請重新載入最新設定`，A8）＋ 衝突橫幅（標題、說明、按鈕是前端字串）；留在編輯模式、草稿保留、「儲存」停用（不得沿用過期版本再送）；「取消」照常可用：放棄後回閱覽模式並收起衝突橫幅，但基準版本仍是舊的，再編輯再存會再次衝突（同 prototype `doExitCancel()`）                                                                                                                              | §儲存用樂觀鎖 第 2–5 條；S49–S51                 |
| 點「重新載入」              | 重讀矩陣；草稿與基準換成最新、未儲存修改不保留、衝突橫幅與未儲存橫幅收起、「儲存」恢復；**留在編輯模式**（clarification Q17，同 prototype `reloadMatrix()`）；重讀回「已儲存的設定有問題」時改走那個狀態                                                                                                                                                                                                                                                      | 第 3 條；§邊界情況「版本衝突後按重新載入」；S52  |
| 儲存結果：一般失敗          | 錯誤通知 `無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。`（不自動消失；有追蹤碼時附一行，07-01 Q26）；留在編輯模式、橫幅不收、草稿保留，可直接再按儲存                                                                                                                                                                                                                                                                                                | 第 6、7 條（Q19）；S53、S54、S56                 |
| 儲存結果：內容不合法        | 回 `400 ADMIN_ROLE_MATRIX_INVALID`（Q13）。依 `errors[]` 的每一格（`field` 為 `cells.<角色>.<權限鍵>`），在表格與手機列加錯誤色外框與 `這一格的設定不合法`，控制項 `aria-invalid="true"` ＋ `aria-describedby` 指向那句；錯誤通知點名 `errors[0]`（伺服器已依顯示順序排好，前端不重排），多格時寫出共幾格；不在矩陣上的鍵（`unknown_key`）沒有格可標，通知以權限鍵原始值代替權限名稱；草稿保留、留在編輯模式。下一次儲存、取消、重新載入時清掉標示            | 第 8 條（Q19）；S36、S75                         |
| 儲存結果：已儲存不可信      | 回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`：丟棄草稿、離開編輯模式，換成與載入時相同的「已儲存的設定有問題」狀態——錯誤橫幅（標題與錯誤通知都是 `409` 回應的 `message`，即 `已儲存的權限設定有問題，整份無法顯示`，A8；說明與 `重試` 是前端字串）＋ 同句錯誤通知；矩陣一格不畫、「編輯」停用、未儲存與衝突橫幅收起、不合法標示清掉。沿用既有文案，不加新字串；儲存先授權，授權不過（含系統管理員 × 角色設定兩格壞掉）走無權限（下一列），不套用本列（S76、Q36） | clarification Q21；S76；§讀回的矩陣不合法時      |
| 儲存結果：無權限            | 回 `403 PERMISSION_DENIED`：不顯示失敗通知、丟棄草稿、清快取、重查登入狀態。重查後已不是系統管理員 → 守門導向儀表板；仍是系統管理員 → 頁內橫幅全部收起，矩陣區塊換成無權限畫面（見 §畫面狀態）                                                                                                                                                                                                                                                                | clarification Q22；06-02 §邊界情況「進入與權限」 |
| 儲存結果：`403 CSRF_FAILED` | 不是失去權限，照「一般失敗」處理：同一句錯誤通知（有追蹤碼時附一行）、留在編輯模式、草稿保留，可直接再按儲存                                                                                                                                                                                                                                                                                                                                                  | clarification Q22                                |
| 開關操作紀錄                | 兩種模式都可開；開關不動草稿、模式、橫幅與不合法標示；關閉後焦點回「操作紀錄」                                                                                                                                                                                                                                                                                                                                                                                | §操作紀錄抽屜 第 8 條；S20、S63                  |
| 767 以下切層級／角色        | 切層級時角色回到該層第一個；切角色後焦點留在那顆角色按鈕；草稿、`isDirty` 與不合法標示跨層級與角色保留（兩種呈現讀寫同一份草稿）                                                                                                                                                                                                                                                                                                                              | §不同螢幕寬度的呈現 第 2、3 條                   |
| 視窗寬度跨過 768            | 同一份草稿換呈現，不丟修改                                                                                                                                                                                                                                                                                                                                                                                                                                    | 同上（兩種呈現同一份狀態）                       |
| 點「重試」（讀不到）        | 送出中「重試」顯示 loading 並停用；成功就畫矩陣；仍失敗就回到同一條讀不到橫幅、追蹤碼換成這次的，不另發通知（clarification Q15）                                                                                                                                                                                                                                                                                                                              | §邊界情況「矩陣載入失敗」；Q15                   |
| 離開頁面時有未儲存修改      | 不攔；草稿消失。不接工作頁籤的未儲存回報，也不掛瀏覽器 `beforeunload`（clarification Q1）。prototype 有 `beforeunload`，與規格不一致，屬已知的 prototype 與規格差異，不改 `design/prototype/`，記入 PR                                                                                                                                                                                                                                                        | 07-02 §未儲存保護 Q2；clarification Q1           |

取消確認視窗：點遮罩不關、Esc 等同「繼續編輯」、Enter 等同「放棄變更」（clarification Q17；UXC-10，prototype `keydown`）；開啟時焦點進視窗、Tab 不離開、關閉後回「取消」（dialog.tsx 內建）。

## 畫面狀態

| 狀態          | 呈現                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading       | 頁首、分頁列與矩陣區塊標題照常畫；區塊說明照常；「編輯」停用；矩陣位置畫 `MatrixSkeleton`，維持版面高度，外層 `aria-busy="true"`，報讀器念 `載入中`（`admin:state.loading`）。**prototype 沒有這個狀態**，見下方低保真                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| error         | 兩種，互不代用（§卡控機制「讀回不合法時顯示的錯誤和載入失敗用同一句話 → 違規」）：**讀不到**——錯誤橫幅（標題、說明、`重試`，有追蹤碼時附一行）；**已儲存的設定有問題**——錯誤橫幅（標題、說明、`重試`）＋ 同句錯誤通知。兩者都：矩陣一格不畫、區塊說明隱藏、「編輯」停用、「操作紀錄」可開                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| empty         | 不適用：矩陣永遠有 62 格，沒有「沒有資料」；**抽屜**才有空狀態 `尚無操作紀錄`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 無權限（403） | 進頁前由 `RequireSystemAdminRoute` 擋（平台成員導儀表板、未登入導登入）。頁內的讀取、儲存或抽屜回 `403 PERMISSION_DENIED`（`classifyRejection(...) === "denied"`）或延續不了的 `401` → 不顯示錯誤、不給重試，清快取、重查登入狀態；重查期間矩陣位置維持 `MatrixSkeleton`（`aria-busy`），不畫矩陣也不畫錯誤。重查後**已不是系統管理員**（或已登出）→ 由守門轉頁。重查後**仍是系統管理員**（S10 第二種、S50、Q31 兩格壞掉，或授權後版本列才消失，Q9、Q10）→ 頁內四條橫幅全部收起、草稿丟棄，頁首與分頁列保留，矩陣區塊（區塊標題、說明、動作與矩陣）整塊換成 07-03 的無權限畫面 `BlockedScreen kind="denied"`（`headingLevel` 2、掛載時焦點移到標題）：標題 `無法開啟角色權限設定`、說明 `目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。`、唯一按鈕 `回儀表板` 前往 `/dashboard/dashboard`；沒有重試，也不發通知（clarification Q22）。`403 CSRF_FAILED` 不是失去權限，照一般儲存失敗處理 |
| 欄位被遮蔽    | 無。平台成員整份讀不到（不是部分遮蔽）；系統管理員看得到全部。唯一的「空白風險」是操作紀錄的操作者帳號已被刪除（`actor.name` 為 `null`）：**不得顯示空白**，依 clarification Q6 顯示 `已刪除的使用者 #短碼`（`actor.deletedCode`，沿用 `features/admin/deleted-user-label.ts`）；`actor` 本身為 `null`（契約：查不到帳號，正常不會發生）時沒有短碼可套用同一句，顯示 `操作者：—`，也不得空白，不借用 06-01 的 `系統`（這一類紀錄只由人觸發）                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

各資料區塊：

| 區塊         | loading                                                                                                             | error                                                                                                                                                                                             | empty                 | 無權限                                                                    |
| :----------- | :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------- | :------------------------------------------------------------------------ |
| 權限矩陣     | `MatrixSkeleton`                                                                                                    | 讀不到橫幅／已儲存的設定有問題橫幅＋通知                                                                                                                                                          | 不適用                | 已不是系統管理員：導向儀表板；仍是：矩陣區塊換成無權限畫面（Q22）         |
| 儲存（表單） | 送出中：「儲存」loading、控制項停用                                                                                 | 衝突橫幅＋通知／一般失敗通知／不合法格標示＋通知                                                                                                                                                  | 不適用                | 同上，不顯示失敗通知；`403 CSRF_FAILED` 改走一般失敗通知                  |
| 操作紀錄抽屜 | 第一頁：三張卡片高的骨架，`role="status"` 念 `載入中`；捲到底讀下一頁時，列表底部一張卡片高的骨架，已載入的紀錄不動 | 抽屜內錯誤橫幅：沿用管理區既有的 `admin:state.unavailable` 文案＋`重試`＋追蹤碼，與 06-01 異動紀錄一致，抽屜不關（clarification Q14）；下一頁讀取失敗時同一組橫幅出現在列表底部，已載入的紀錄保留 | `尚無操作紀錄`（S62） | 關抽屜；已不是系統管理員：導向儀表板；仍是：矩陣區塊換成無權限畫面（Q22） |

低保真（只畫 prototype 沒有的載入中；其餘狀態指向 prototype）：

```text
┌ 角色設定 ───────────────────────────────── (頁首照常) ┐
│ 使用者管理 │ 角色設定                                  │
│ 角色權限矩陣                      [編輯(停用)] [操作紀錄] │
│ 設定各角色對平台功能的存取權限。…                      │
│ ┌──────────────────────────────────────────────────┐ │
│ │ ▭▭▭▭▭▭▭▭▭▭  ▭▭▭▭  ▭▭▭▭  ▭▭▭▭  ▭▭▭▭  ▭▭▭▭        │ │ ← 表頭高的骨架
│ │ ▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭ │ │ ← 8 條列高的骨架
│ │ …                                                │ │
│ └──────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────┘
767 以下：層級選擇與角色列各一條骨架，其下兩張模組卡高的骨架。
```

## 版面與控制項對照

驗收寬度：桌面 1470（≥1280 的完整表格）、1440（S67）、1024 與 768（768–1279 緊湊表格）、390 與 375（≤767 分段）。原型視圖寫 `design/system/handoff/manifest.json` 的 ID；PR #984 新增的狀態交付包還沒重跑、沒有 ID，寫 HTML 路徑與重現方式（頁底原型狀態切換列的按鈕 `data-proto-state`）。驗收在實作上重現時以真實資料或 MSW 情境代替原型切換列。

### 側欄與分頁（07-01、06-01-S02）

| 區塊     | 視窗寬度              | 原型視圖                                    | 畫面狀態 | 可驗證的預期                                                                                         | 已核可例外 |
| :------- | :-------------------- | :------------------------------------------ | :------- | :--------------------------------------------------------------------------------------------------- | :--------- |
| 側欄     | 桌面 1470（側欄展開） | `shared/app-shell#state-admin-submenu-open` | 已載入   | 次選單點「角色設定」直接進本頁，網址為 `/admin/role-settings`，沒有先經過使用者管理                  | 無         |
| 側欄     | 桌面 1470             | `shared/app-shell#state-admin-submenu-open` | 已載入   | 停在本頁時「系統管理」與次選單的「角色設定」同時標成目前位置，「使用者管理」不是                     | 無         |
| 角色標示 | 桌面 1470、手機 390   | `shared/app-shell#state-user-chip`          | 已載入   | 使用者晶片的角色標示讀作「系統管理員」；英文介面讀作 `System Admin`，畫面任何地方沒有 `Super Admin`  | 無         |
| 分頁列   | 桌面 1470             | `admin/role-settings#state-default`         | 已載入   | 頁首下方兩個分頁同一列靠左，「角色設定」有底線且為目前分頁，「使用者管理」在其左；點它換到使用者管理 | 無         |
| 工作頁籤 | 桌面 1470             | `shared/app-shell#state-workspace-tabs`     | 已載入   | 頁籤只顯示「角色設定」，沒有小標籤                                                                   | 無         |

### 頁首與矩陣區塊動作

| 區塊     | 視窗寬度  | 原型視圖                                        | 畫面狀態 | 可驗證的預期                                                                                                                            | 已核可例外 |
| :------- | :-------- | :---------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 頁首     | 桌面 1470 | `admin/role-settings#state-default`             | 已載入   | 主標題「角色設定」、副標「設定系統角色與任務角色的功能存取權限」靠左，主標題在副標之上                                                  | 無         |
| 區塊動作 | 桌面 1470 | `admin/role-settings#state-default`             | 閱覽模式 | 「角色權限矩陣」標題與說明在左；「編輯」與只有圖示的「操作紀錄」在同一列靠右，「操作紀錄」在「編輯」右側；看不到「取消」「儲存」（Q16） | 無         |
| 區塊動作 | 桌面 1470 | `admin/role-settings#state-dirty`               | 編輯模式 | 「編輯」消失；由左至右為「操作紀錄」「取消」「儲存」，「儲存」為主要（CTA）樣式（Q16）                                                  | 無         |
| 區塊動作 | 手機 390  | `admin/role-settings#state-default`（視窗 390） | 閱覽模式 | 標題與說明在上、動作列在下並與內容同寬；「編輯」撐滿剩餘寬度，「操作紀錄」維持方形圖示按鈕                                              | 無         |
| 區塊動作 | 手機 390  | `admin/role-settings#state-dirty`（視窗 390）   | 編輯模式 | 「操作紀錄」維持方形，「取消」「儲存」平分剩餘寬度、文字置中                                                                            | 無         |

### 權限矩陣：完整表格（≥1280）

| 區塊 | 視窗寬度  | 原型視圖                            | 畫面狀態 | 可驗證的預期                                                                                                                                                        | 已核可例外                                                                                                   |
| :--- | :-------- | :---------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------- |
| 表頭 | 桌面 1470 | `admin/role-settings#state-default` | 已載入   | 第一欄表頭「功能權限」跨兩列；其右上方「系統角色」跨兩欄（平台成員、系統管理員）、「任務角色」跨三欄（專案負責人、審核員、標記員）；兩組底色不同                    | 無                                                                                                           |
| 列   | 桌面 1470 | `admin/role-settings#state-default` | 已載入   | 六段模組列依序為帳號、儀表板、任務管理、標記、資料集、系統管理；共 24 列權限，功能權限欄只有說明文字，沒有任何 `account.profile.view` 這類鍵名                      | 無                                                                                                           |
| 格   | 桌面 1470 | `admin/role-settings#state-default` | 閱覽模式 | 任務層 14 列的兩個系統角色格都是「需任務角色」徽章（帶圖示）；平台層 10 列的三個任務角色格是 `—`；固定格（儀表板兩格、系統管理五列 × 兩欄）都有鎖頭；所有勾選格停用 | 無（clarification Q4：「需任務角色」只用在任務層鍵 × 系統角色欄，平台層鍵 × 任務角色欄顯示 `—`，規格已回寫） |
| 格   | 桌面 1470 | `admin/role-settings#state-default` | 已載入   | 「檢視任務詳情」那一列只有審核員格下方有 `（唯讀）`                                                                                                                 | 無                                                                                                           |
| 捲動 | 桌面 1440 | `admin/role-settings#state-default` | 已載入   | 矩陣完整可見、內容不重疊（S67）；外層框可用鍵盤聚焦，橫向捲動時第一欄固定不動                                                                                       | 無                                                                                                           |

### 權限矩陣：緊湊表格（768–1279）

| 區塊 | 視窗寬度    | 原型視圖                                 | 畫面狀態 | 可驗證的預期                                                             | 已核可例外 |
| :--- | :---------- | :--------------------------------------- | :------- | :----------------------------------------------------------------------- | :--------- |
| 表格 | 1024        | `role-settings.html` 視窗 1024，側欄展開 | 已載入   | 不出現橫向捲軸，六個欄位全部可見；功能權限欄約占表寬三分之一，長說明換行 | E-1        |
| 表頭 | 1024        | 同上                                     | 已載入   | 角色欄名可換行（例如英文 `Platform Member` 斷成兩行），不被截斷          | E-1        |
| 徽章 | 1024        | 同上                                     | 已載入   | 「需任務角色」徽章不帶圖示、文字可換行，不撐破格子；`（唯讀）` 可換行    | E-1        |
| 表格 | 768         | `role-settings.html` 視窗 768            | 已載入   | 與 1024 相同的緊湊表格（768 剛好是桌面），內容不重疊（S67）              | E-1        |
| 表格 | 1279 → 1280 | 同上，視窗 1279 與 1280                  | 已載入   | 1279 是緊湊表格；1280 換回完整表格（徽章帶圖示、欄寬不固定）             | E-1        |

### 權限矩陣：手機分段（≤767）

| 區塊   | 視窗寬度 | 原型視圖                      | 畫面狀態 | 可驗證的預期                                                                                                                                         | 已核可例外 |
| :----- | :------- | :---------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 選擇器 | 手機 390 | `role-settings.html` 視窗 390 | 已載入   | 看不到表格；最上方一列「系統角色」「任務角色」兩顆分頁樣式按鈕，預設「系統角色」為選中；其下一列角色按鈕「平台成員」「系統管理員」，「平台成員」選中 | 無         |
| 選擇器 | 手機 390 | 同上，點「任務角色」          | 已載入   | 角色列換成「專案負責人」「審核員」「標記員」，「專案負責人」選中；按鈕選中狀態以 `aria-pressed="true"` 表示                                          | 無         |
| 模組卡 | 手機 390 | 同上，選「平台成員」          | 閱覽模式 | 只列帳號、儀表板、任務管理、系統管理四張卡（沒有標記、資料集），任務管理卡只有「檢視任務列表」「建立新任務」兩列；每列說明在左、開關在右，全部停用   | 無         |
| 模組卡 | 手機 390 | 同上，選「平台成員」          | 閱覽模式 | 「檢視儀表板」與系統管理五列的開關右側有鎖頭，列底色較淡                                                                                             | 無         |
| 模組卡 | 手機 375 | 同上，視窗 375，選「審核員」  | 已載入   | 主要流程不需橫向捲動、不出現橫向捲軸（S66）；「檢視任務詳情」列有 `（唯讀）`                                                                         | 無         |

### 編輯模式與未儲存橫幅

| 區塊   | 視窗寬度  | 原型視圖                                  | 畫面狀態     | 可驗證的預期                                                                                                                             | 已核可例外 |
| :----- | :-------- | :---------------------------------------- | :----------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 勾選格 | 桌面 1470 | `admin/role-settings#state-dirty`         | 編輯模式     | 非固定格可勾選；固定格仍停用、有鎖頭；滑鼠停在系統管理員的系統管理類鎖頭上出現 `固定開啟，不能修改`，平台成員的出現 `固定關閉，不能修改` | 無         |
| 橫幅   | 桌面 1470 | `admin/role-settings#state-dirty`         | 有未儲存變更 | 頁首**上方**（主標題之上）出現 `有未儲存的變更` 橫幅，橫幅裡沒有任何按鈕                                                                 | 無         |
| 橫幅   | 桌面 1470 | 同上，改一格再改回原值                    | 編輯模式     | 橫幅收起（clarification Q2）；此時按「取消」直接回閱覽模式、不跳確認視窗                                                                 | 無         |
| 開關   | 手機 390  | `role-settings.html` 視窗 390，按「編輯」 | 編輯模式     | 非固定列的開關可切換；切到另一個角色再切回，剛才的改動還在、橫幅仍在                                                                     | 無         |

### 取消確認視窗

| 區塊     | 視窗寬度  | 原型視圖                          | 畫面狀態 | 可驗證的預期                                                                                              | 已核可例外 |
| :------- | :-------- | :-------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------- | :--------- |
| 確認視窗 | 桌面 1470 | `admin/role-settings#modal-dirty` | 開啟     | 置中小視窗，上方警告圖示，標題 `有未儲存的變更`、說明、按鈕「繼續編輯」在左、「放棄變更」在右且為危險樣式 | 無         |
| 確認視窗 | 桌面 1470 | 同上                              | 開啟     | 點遮罩不關；Esc 關窗且修改還在；Enter 等同「放棄變更」（Q17）                                             | 無         |
| 確認視窗 | 手機 390  | 同上，視窗 390                    | 開啟     | 視窗寬度不超出畫面、兩顆按鈕都完整可見                                                                    | 無         |

### 儲存結果與通知

| 區塊     | 視窗寬度  | 原型視圖                                                       | 畫面狀態       | 可驗證的預期                                                                                                                      | 已核可例外                      |
| :------- | :-------- | :------------------------------------------------------------- | :------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :------------------------------ |
| 成功通知 | 桌面 1470 | `admin/role-settings#toast-saved`                              | 儲存成功       | 右下角 `角色權限設定已儲存`、成功圖示，約 3 秒後消失；畫面回到閱覽模式、橫幅消失                                                  | 無                              |
| 無變更   | 桌面 1470 | `role-settings.html` 按「編輯」後直接「儲存」                  | 儲存成功無變更 | 沒有任何通知；回到閱覽模式                                                                                                        | 無                              |
| 一般失敗 | 桌面 1470 | `role-settings.html`，切換列按「儲存失敗」後改一格並儲存       | 儲存失敗       | 右下角錯誤通知 `無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。`，等待不會消失、可手動關；仍在編輯模式、橫幅仍在、改動仍在 | 有追蹤碼時通知多一行追蹤碼，E-3 |
| 不合法   | 桌面 1470 | `role-settings.html`，切換列按「儲存內容不合法」後改三格並儲存 | 儲存不合法     | 每一格錯誤色外框，格內勾選框下方 `這一格的設定不合法`；通知點名表格中最上、同列最左的那一格並寫「等 3 格」                        | 無                              |
| 不合法   | 手機 390  | 同上，視窗 390                                                 | 儲存不合法     | 出問題的那一列有錯誤色外框，說明下方 `這一格的設定不合法`；切到其他角色看不到外框，切回來外框還在                                 | 無                              |

### 版本衝突

| 區塊     | 視窗寬度  | 原型視圖                             | 畫面狀態 | 可驗證的預期                                                                                                 | 已核可例外 |
| :------- | :-------- | :----------------------------------- | :------- | :----------------------------------------------------------------------------------------------------------- | :--------- |
| 衝突橫幅 | 桌面 1470 | `admin/role-settings#state-conflict` | 版本衝突 | 頁首上方錯誤橫幅：標題、說明在左，`重新載入` 在同一列最右；同時右下角錯誤通知 `版本衝突，請重新載入最新設定` | 無         |
| 動作     | 桌面 1470 | 同上                                 | 版本衝突 | 「儲存」停用；改動仍在、仍是編輯模式                                                                         | 無         |
| 重新載入 | 桌面 1470 | 同上，按「重新載入」                 | 已載入   | 衝突橫幅與未儲存橫幅都消失；矩陣是另一位管理員存的那一版；仍在編輯模式、「儲存」恢復可按（Q17）              | 無         |
| 衝突橫幅 | 手機 390  | 同上，視窗 390                       | 版本衝突 | 橫幅文字換行不截斷，`重新載入` 完整可見                                                                      | 無         |

### 讀不到與已儲存的設定有問題

| 區塊       | 視窗寬度  | 原型視圖                                                                          | 畫面狀態         | 可驗證的預期                                                                                                                   | 已核可例外                  |
| :--------- | :-------- | :-------------------------------------------------------------------------------- | :--------------- | :----------------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| 讀不到     | 桌面 1470 | `role-settings.html`，切換列按「讀不到矩陣」                                      | 讀取失敗         | 頁首上方錯誤橫幅 `無法載入角色權限設定` ＋ 說明 ＋ 最右 `重試`；沒有通知；矩陣與區塊說明都不見；「編輯」停用、「操作紀錄」可按 | 有追蹤碼時說明下多一行，E-3 |
| 存檔不合法 | 桌面 1470 | `admin/role-settings#state-stored-invalid`                                        | 讀回不合法       | 錯誤橫幅標題 `已儲存的權限設定有問題，整份無法顯示`，與右下角錯誤通知同一句；矩陣一格都不畫；「編輯」停用                      | 無                          |
| 存檔不合法 | 桌面 1470 | 同上，按「重試」仍不合法                                                          | 讀回不合法       | 再出現一次同句錯誤通知（按了有回應），橫幅不變                                                                                 | 無                          |
| 讀不到     | 桌面 1470 | `role-settings.html`，切換列按「讀不到矩陣」後讓重讀仍失敗（實作以 MSW 情境重現） | 讀取失敗         | 按「重試」後按鈕顯示載入中且不能再按；失敗後回到同一條橫幅、追蹤碼換成新的一個，右下角沒有通知（Q15）                          | 有追蹤碼那一行，E-3         |
| 兩者       | 手機 390  | 同上，視窗 390                                                                    | 讀取失敗／不合法 | 看不到層級選擇與角色列；橫幅完整、`重試` 可按                                                                                  | 無                          |

### 操作紀錄抽屜

| 區塊 | 視窗寬度  | 原型視圖                                       | 畫面狀態 | 可驗證的預期                                                                                                                                 | 已核可例外                |
| :--- | :-------- | :--------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| 抽屜 | 桌面 1470 | `admin/role-settings#modal-audit-log`          | 開啟     | 從右側滑出、蓋住頁面；標題 `操作紀錄`、副標 `角色權限矩陣`，右上角關閉鈕                                                                     | 無                        |
| 紀錄 | 桌面 1470 | 同上                                           | 有紀錄   | 每筆上排左為時間、右為 `權限更新` 徽章；中間 `操作者：` 加粗體名稱；下方等寬字的變更行，例 `reviewer · dataset.export  OFF → ON`，一筆可多行 | 無                        |
| 紀錄 | 桌面 1470 | 同上                                           | 有紀錄   | 最新的一筆在最上面；時間為台北時間 `YYYY-MM-DD HH:mm`（裝置時區不是台北也一樣，Q7）                                                          | 無                        |
| 紀錄 | 桌面 1470 | 同上，操作者帳號已刪除（實作以 MSW 情境重現）  | 有紀錄   | 操作者那一行讀作 `操作者：已刪除的使用者 #短碼`，不是空白（Q6）                                                                              | 無                        |
| 紀錄 | 桌面 1470 | 同上，`actor` 為 `null`（實作以 MSW 情境重現） | 有紀錄   | 操作者那一行讀作 `操作者：—`，不是空白、也不是 `系統`                                                                                        | E-4                       |
| 分頁 | 桌面 1470 | 同上，紀錄超過 20 筆（實作以 MSW 情境重現）    | 有紀錄   | 開抽屜時只列 20 筆；捲到底下方出現骨架，接著接上下一批，順序不跳；全部載完後不再出現骨架（Q7）                                               | 原型一次列完所有紀錄，E-4 |
| 失敗 | 桌面 1470 | 無（實作以 MSW 情境重現）                      | 讀取失敗 | 抽屜仍開著，內含錯誤橫幅 `平台暫時沒有回應，請稍後再試。`、追蹤碼一行與最右 `重試`（Q14）                                                    | E-4                       |
| 空   | 桌面 1470 | 同上，沒有任何紀錄                             | 空       | 抽屜內只有 `尚無操作紀錄`                                                                                                                    | 無                        |
| 抽屜 | 手機 390  | 同上，視窗 390                                 | 開啟     | 從底部升起、與畫面同寬，約七成高                                                                                                             | 無                        |
| 編輯 | 桌面 1470 | 同上，在編輯模式改兩格後開關抽屜               | 編輯模式 | 關閉後焦點回「操作紀錄」，兩格改動與橫幅都還在                                                                                               | 無                        |

### 無權限畫面（Q22）

以 MSW 情境讓 `getRoleMatrix`、`updateRoleMatrix` 或 `listRoleMatrixChanges` 回 `403 PERMISSION_DENIED`，重查的 `getCurrentSession` 仍回系統管理員。

| 區塊       | 視窗寬度  | 原型視圖                                                                               | 畫面狀態 | 可驗證的預期                                                                                                                                                                                                                    | 已核可例外 |
| :--------- | :-------- | :------------------------------------------------------------------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------- |
| 內容區     | 桌面 1470 | `task-management/task-detail#sim-403`（07-03 版型）                                    | 無權限   | 頁首「角色設定」與兩個分頁仍在；其下沒有矩陣區塊標題、「編輯」「操作紀錄」與矩陣，換成一張卡片：粗體標題 `無法開啟角色權限設定`、說明 `目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。`、靠左一顆 `回儀表板` | E-5        |
| 內容區     | 桌面 1470 | 同上                                                                                   | 無權限   | 頁首上方沒有任何橫幅；右下角沒有錯誤通知；畫面上沒有 `重試`；焦點落在卡片標題                                                                                                                                                   | E-5        |
| 返回       | 桌面 1470 | 同上，按 `回儀表板`                                                                    | 無權限   | 網址變成 `/dashboard/dashboard`，顯示儀表板                                                                                                                                                                                     | E-5        |
| 儲存時被拒 | 桌面 1470 | 同上，編輯模式改兩格後按「儲存」，回 `403 PERMISSION_DENIED`                           | 無權限   | 沒有失敗通知、沒有未儲存橫幅；矩陣區塊換成同一張無權限卡片，網址仍是 `/admin/role-settings`                                                                                                                                     | E-5        |
| 抽屜被拒   | 桌面 1470 | 同上，開「操作紀錄」，抽屜讀取回 `403 PERMISSION_DENIED`                               | 無權限   | 抽屜關閉；矩陣區塊換成同一張無權限卡片，抽屜裡沒有錯誤橫幅                                                                                                                                                                      | E-5        |
| 降級       | 桌面 1470 | 同上，但重查的 `getCurrentSession` 回平台成員                                          | 已轉頁   | 不出現無權限卡片，網址以取代的方式變成儀表板（返回鍵不會回到本頁）                                                                                                                                                              | 無         |
| CSRF       | 桌面 1470 | `role-settings.html`，切換列按「儲存失敗」（實作以 `403 CSRF_FAILED` 的 MSW 情境重現） | 儲存失敗 | 右下角錯誤通知 `無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。`；仍在編輯模式、改動與未儲存橫幅都在；沒有無權限卡片                                                                                                     | E-3        |
| 內容區     | 手機 390  | `task-management/task-detail#sim-403`（視窗 390）                                      | 無權限   | 卡片與內容同寬，標題與說明換行不截斷，`回儀表板` 完整可見；看不到層級選擇與角色列                                                                                                                                               | E-5        |

### 載入中

| 區塊 | 視窗寬度  | 原型視圖                        | 畫面狀態 | 可驗證的預期                                                                       | 已核可例外 |
| :--- | :-------- | :------------------------------ | :------- | :--------------------------------------------------------------------------------- | :--------- |
| 矩陣 | 桌面 1470 | 無（本文件 §畫面狀態 的低保真） | 載入中   | 頁首、分頁、區塊標題已在；表格位置是骨架長條；「編輯」停用；骨架換成表格時版面不跳 | E-4        |
| 矩陣 | 手機 390  | 同上                            | 載入中   | 選擇器與模組卡位置是骨架；沒有任何開關                                             | E-4        |
| 抽屜 | 桌面 1470 | 無                              | 載入中   | 抽屜內三張卡片高的骨架                                                             | E-4        |

### 已核可例外

| 代號 | 與什麼不同                                                                                                                   | 依據                                                                                                                                                                           |
| :--- | :--------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-1  | 768–1279 的緊湊表格是本頁自己的 1279／1280 斷點，`brand.md` 的共用斷點只有 767／768                                          | 維護者 2026-12-08 看過前後對照 artifact <https://claude.ai/artifact/U9TuPP4RzWeHFmDXHmMaRk> 後同意保留；#729 Ready gate 對照紀錄（2026-12-08）留言、PR #984                    |
| E-2  | 規格未定的英文文案照 prototype：矩陣說明的鎖頭句、通知裡的英文權限名、`Role type`／`Role`、`System Roles`／`Task Roles`      | 同上 Ready gate 對照紀錄「規格未定義的英文文案接受，實作照 prototype」                                                                                                         |
| E-3  | prototype 的讀不到橫幅與一般儲存失敗通知沒有追蹤碼那一行；實作在有追蹤碼時附上                                               | 規格 07-01 §錯誤訊息（Q26）：通用錯誤的區塊載入失敗與錯誤提示附追蹤碼；這兩句屬「網路或伺服器暫時有問題」的通用說明。已儲存的設定有問題、衝突、不合法不是通用錯誤，不附        |
| E-4  | prototype 沒有載入中（矩陣與抽屜）與抽屜讀取失敗的畫面；prototype 的抽屜一次列完所有紀錄，實作一次 20 筆、捲到底再讀         | frontend-agent-rules F8（每個取資料的區塊都要有 loading 與 error）；抽屜讀取失敗沿用 06-01 已交付的 `AuditLogSheet` 的同一組呈現（clarification Q14）；分頁依 clarification Q7 |
| E-5  | `role-settings.html` 沒有無權限畫面；實作在重查後仍是系統管理員時，以 07-03 的 `BlockedScreen` 取代矩陣區塊，文案照 Q22 逐字 | clarification Q22（維護者 2026-12-08 裁定，沿用 07-03 既有版型、不動 prototype）；規格 07-03 §無權限 第 2 條「取代內容區」，頁首與分頁列由模組自定，本頁保留                   |

## 元件與 design token

圖示一律 Lucide（ADR-030）：`SquarePen`（編輯）、`History`（操作紀錄）、`Save`（儲存）、`Lock`（固定格）、`Ban`（需任務角色）、`TriangleAlert`（未儲存橫幅、已儲存的設定有問題橫幅、取消確認視窗）、`CircleAlert`（衝突橫幅、讀不到橫幅）、`X`（抽屜關閉，sheet.tsx 內建）；通知圖示由 toast.tsx 依變體決定。圖示一律 `aria-hidden`，只有鎖頭是 `role="img"` 帶 `aria-label`。

| 用途                                                           | 語意 token（`theme.css` 的語意 class → `tokens.css`）                                                                                                    |
| :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁面底、表格底                                                 | `bg-background`（`--color-surface`）、`bg-card`（`--color-white`）                                                                                       |
| 內文、次要文字                                                 | `text-foreground`（`--color-ink`）、`text-muted-foreground`（`--color-ink-muted`）                                                                       |
| 頁首主標題、區塊標題字體                                       | `--font-serif-display`；字級 `--text-h2`（同 06-01 頁首）                                                                                                |
| 框線                                                           | `border-border`（`--color-border`）；手機角色按鈕未選中框線 `border-input`（`--color-border-control`）                                                   |
| 系統角色組表頭、系統角色欄名、選中的系統角色按鈕               | `bg-accent` ＋ `text-accent-foreground`（`--color-primary-soft-bg`／`--color-primary-strong`）；組表頭底線 `border-ring`（`--color-primary`）            |
| 任務角色組表頭、任務角色欄名、選中的任務角色按鈕、任務格勾選色 | **對照層新增** `--task-role`、`--task-role-bg`，只指向 `tokens.css` 既有的 `--color-task`、`--color-task-bg`（兩種主題各有值，不新增 token；F6 第 1 點） |
| 系統格勾選色、開關開啟軌道                                     | `--icon-accent`／`--switch-on`（`--color-primary`）                                                                                                      |
| 模組列底色、固定格底色、手機固定列底色                         | `bg-surface-subtle`（`--color-slate-50`）                                                                                                                |
| 系統管理類固定格底色                                           | `bg-accent`（`--color-primary-soft-bg`）                                                                                                                 |
| 系統格、任務格的淡底                                           | prototype 用 `color-mix` 2.5% 疊色；實作以 `bg-accent`／`--task-role-bg` 加 Tailwind 透明度修飾引用變數，不寫色值                                        |
| 「需任務角色」徽章                                             | `Badge` warning（`--color-warning`／`-bg`／`-border`），字級 `--text-label`                                                                              |
| `（唯讀）`、不合法格說明                                       | 字級 `--text-label`；前者 `text-muted-foreground`、後者 `text-error`                                                                                     |
| 不合法格                                                       | 外框 `--color-error`（2px）、底色 `bg-error-bg`                                                                                                          |
| 未儲存橫幅                                                     | `Alert` warning（`--color-warning`／`-bg`／`-border`）                                                                                                   |
| 衝突、讀不到、存檔不合法橫幅                                   | `Alert` error（`--color-error`／`-bg`／`-border`）                                                                                                       |
| 取消確認視窗圖示圓                                             | `bg-warning-bg` ＋ `text-warning`；確認鈕 `Button` destructive（`--color-error`）                                                                        |
| 「儲存」                                                       | `Button` cta（`--color-cta`）                                                                                                                            |
| 「權限更新」徽章                                               | `Badge` role（`--color-primary-border`／`bg-accent`／`text-accent-foreground`）                                                                          |
| 抽屜變更行                                                     | `--font-mono`                                                                                                                                            |
| 通知                                                           | `Toast` success／error，右下角、層級 `--z-toast`，時長依 toast.tsx（成功 3 秒、錯誤不消失）                                                              |
| 間距、圓角                                                     | `--space-xs`～`--space-xl`、`--radius-md`／`--radius-lg`；不寫字面數值                                                                                   |

### 響應式

| 寬度     | 矩陣                                                                                              | 其他                                                                                        |
| :------- | :------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------ |
| ≥1280    | 完整表格：表格最小寬度照 prototype（容器不夠時外框可鍵盤橫向捲動），第一欄與表頭 sticky           | 動作列與標題同一列、靠右                                                                    |
| 768–1279 | 緊湊表格：`table-layout: fixed`、功能權限欄 34%、角色欄名與徽章可換行、徽章不帶圖示，不靠橫向捲動 | 同上；抽屜從右側                                                                            |
| ≤767     | 不畫表格，畫手機分段                                                                              | 動作列移到標題下方、撐滿；主內容內距改 `--space-md`；抽屜從底部；不畫工作頁籤列（外殼既有） |

`md:`（768）是 `brand.md` 的共用斷點；1280 用 Tailwind 的 `xl:`，屬本頁自己的斷點（E-1）。

### 無障礙要點

- 矩陣外框 `role="region"`、`tabindex="0"`，以 `aria-labelledby` 指向區塊標題「角色權限矩陣」（prototype 的 region 沒有名稱，這裡補上，畫面不變）
- 每個勾選框與開關的可存取名稱：表格為「角色名 × 說明」（prototype `updateCheckboxLabels()`），手機開關為說明（角色已由選中的角色按鈕表明，prototype 同）；不念權限鍵原名（Q15）
- 鎖頭：只在 `fixed` 為真的格出現，依該格的 `allowed` 選句（clarification P2）；`role="img"` ＋ `aria-label` 與滑鼠提示同為 `固定開啟，不能修改`／`固定關閉，不能修改`（英 `Always on, can't be changed`／`Always off, can't be changed`）；被鎖的控制項用原生 `disabled`
- 不合法格：控制項 `aria-invalid="true"`、`aria-describedby` 指向 `這一格的設定不合法`；不只靠外框顏色
- 四條橫幅都是 `role="alert"`（alert.tsx 預設），未儲存橫幅出現時主動宣告（§未儲存變更的提示 第 5 條）
- 手機層級與角色按鈕：`role="group"` 帶 `aria-label`（`角色類型`／`角色`），每顆 `aria-pressed`；切角色後焦點留在該按鈕
- 「操作紀錄」只有圖示：`aria-label` ＋ 滑鼠提示為 `操作紀錄`；抽屜焦點進入、Tab 不離開、Esc 與關閉鈕與點遮罩都關、焦點回觸發鈕（sheet.tsx 內建，`onCloseAutoFocus` 指回）
- 取消確認視窗：見 [§互動與表單](#互動與表單)末段
- 停用的「編輯」除了樣式也要是原生 `disabled`
- `prefers-reduced-motion` 時抽屜與骨架動畫降到最低（sheet.tsx、skeleton.tsx 既有）
- 對比：只用 `tokens.css` 已處理過 WCAG AA 的語意 token（任務欄文字 `--color-task` 對 `--color-task-bg` 約 5.25:1，見 tokens.css 註解）

## 文案

以下逐字照規格 06-02 與 prototype 的 `i18n`（英文的依據是 prototype，其中 E-2 那幾句經維護者核可）。放 `admin` namespace 的 `roleSettings.*`（頁面名稱沿用既有的 `appShell:workspaceTabs.pageName.roleSettings`、分頁沿用 `admin:tabs.*`）。

### 頁首、區塊與表頭

| 用途       | 中文                                                                                                                                               | English                                                                                                                                                                                                               |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁首主標題 | `角色設定`                                                                                                                                         | `Role Settings`                                                                                                                                                                                                       |
| 頁首副標   | `設定系統角色與任務角色的功能存取權限`                                                                                                             | `Configure access permissions for system roles and task roles`                                                                                                                                                        |
| 區塊標題   | `角色權限矩陣`                                                                                                                                     | `Role Permission Matrix`                                                                                                                                                                                              |
| 區塊說明   | `設定各角色對平台功能的存取權限。「需任務角色」徽章表示需透過任務角色授權，不由系統角色直接控制。鎖頭圖示表示這一格固定開啟或固定關閉，不能修改。` | `Configure feature access for each role. The "task role required" badge means delegated to task roles, not controlled by system roles. The lock icon means the cell is always on or always off and can't be changed.` |
| 按鈕       | `編輯`／`取消`／`儲存`／`操作紀錄`（只有圖示，作為 aria-label 與滑鼠提示）                                                                         | `Edit`／`Cancel`／`Save`／`Change History`                                                                                                                                                                            |
| 表頭       | `功能權限`；`系統角色`；`任務角色`                                                                                                                 | `Permission`；`System Roles`；`Task Roles`                                                                                                                                                                            |
| 角色欄名   | `平台成員`、`系統管理員`、`專案負責人`、`審核員`、`標記員`                                                                                         | `Platform Member`、`System Admin`、`Project Leader`、`Reviewer`、`Annotator`                                                                                                                                          |
| 模組列     | `帳號（Account）`、`儀表板（Dashboard）`、`任務管理（Task Management）`、`標記（Annotation）`、`資料集（Dataset）`、`系統管理（Admin）`            | `Account`、`Dashboard`、`Task Management`、`Annotation`、`Dataset`、`Admin`                                                                                                                                           |
| 錯層徽章   | `需任務角色`                                                                                                                                       | `Task role required`                                                                                                                                                                                                  |
| 唯讀標示   | `（唯讀）`                                                                                                                                         | `(read-only)`                                                                                                                                                                                                         |
| 鎖頭       | `固定開啟，不能修改`／`固定關閉，不能修改`                                                                                                         | `Always on, can't be changed`／`Always off, can't be changed`                                                                                                                                                         |
| 不合法格   | `這一格的設定不合法`                                                                                                                               | `This setting is invalid`                                                                                                                                                                                             |
| 手機選擇器 | `系統角色`、`任務角色`；群組名 `角色類型`、`角色`                                                                                                  | `System Roles`、`Task Roles`；`Role type`、`Role`                                                                                                                                                                     |

### 功能權限欄（說明）與通知用的權限名稱

功能權限欄、手機列與勾選框名稱用「說明」；不合法通知的〈權限〉用「權限名稱」（prototype `PERM_NAMES`，即規格 §權限鍵 表格的「中文權限名稱」欄），兩者有幾個鍵不同。

| 權限鍵（只供實作對照，畫面不顯示） | 說明（中）                                       | 說明（英）                                                               | 權限名稱（中）                         | 權限名稱（英）                         |
| :--------------------------------- | :----------------------------------------------- | :----------------------------------------------------------------------- | :------------------------------------- | :------------------------------------- |
| `account.profile.view`             | `檢視個人設定頁`                                 | `View profile page`                                                      | `檢視個人設定頁`                       | `View profile page`                    |
| `account.profile.edit`             | `編輯個人資料與密碼`                             | `Edit profile and password`                                              | `編輯個人資料與密碼`                   | `Edit profile and password`            |
| `dashboard.view`                   | `檢視儀表板`                                     | `View dashboard`                                                         | `檢視儀表板`                           | `View dashboard`                       |
| `task.list.view`                   | `檢視任務列表`                                   | `View task list`                                                         | `檢視任務列表`                         | `View task list`                       |
| `task.create`                      | `建立新任務`                                     | `Create new task`                                                        | `建立新任務`                           | `Create new task`                      |
| `task.detail.view`                 | `檢視任務詳情`                                   | `View task details`                                                      | `檢視任務詳情`                         | `View task details`                    |
| `task.detail.edit`                 | `編輯任務設定`                                   | `Edit task settings`                                                     | `編輯任務設定`                         | `Edit task settings`                   |
| `task.members.manage`              | `管理任務成員與任務角色，含審核名冊`             | `Manage task members and roles, including the review roster`             | `管理任務成員與任務角色`               | `Manage task members and task roles`   |
| `task.lifecycle.manage`            | `發布、退回 draft、結案、重試 IAA、停用資料隔離` | `Publish, return to draft, close, retry IAA, and disable data isolation` | `推進任務生命週期`                     | `Advance task lifecycle`               |
| `task.delete`                      | `刪除 draft 任務`                                | `Delete draft tasks`                                                     | `刪除草稿任務`                         | `Delete draft tasks`                   |
| `annotation.workspace.annotate`    | `以 annotator 模式執行標記`                      | `Annotate in annotator mode`                                             | `以標記員身分標記`                     | `Annotate as annotator`                |
| `annotation.workspace.review`      | `以 reviewer 模式執行審核`                       | `Review in reviewer mode`                                                | `以審核員身分審核`                     | `Review as reviewer`                   |
| `annotation.exception.resolve`     | `最終例外池四種處置`                             | `Resolve final exception pool items`                                     | `處置最終例外`                         | `Resolve final exceptions`             |
| `annotation.dispute.adjudicate`    | `arbiter_ids 為空時由專案負責人裁定爭議`         | `Adjudicate disputes as project leader when no arbiter is set`           | `裁定爭議`                             | `Adjudicate disputes`                  |
| `dataset.stats.view`               | `檢視資料集統計`                                 | `View dataset statistics`                                                | `看任務統計`                           | `View task statistics`                 |
| `dataset.quality.view`             | `檢視資料品質頁`                                 | `View data quality page`                                                 | `看品質分析`                           | `View quality analysis`                |
| `dataset.export`                   | `下載/匯出資料結果`                              | `Download/export data results`                                           | `匯出資料`                             | `Export data`                          |
| `dataset.ingestion.view`           | `看資料匯入與版本`                               | `View data imports and versions`                                         | `看資料匯入與版本`                     | `View data imports and versions`       |
| `dataset.ingestion.create`         | `匯入資料並建立版本`                             | `Import data and create versions`                                        | `匯入資料並建立版本`                   | `Import data and create versions`      |
| `admin.user_management.view`       | `進入使用者管理頁`                               | `Access user management page`                                            | `進入使用者管理頁`                     | `Access user management page`          |
| `admin.user_management.manage`     | `新增/編輯/停用使用者、指派 system role`         | `Manage users and assign system roles`                                   | `新增／編輯／停用使用者、指派系統角色` | `Manage users and assign system roles` |
| `admin.role_settings.view`         | `進入角色權限設定頁`                             | `Access role settings page`                                              | `進入角色權限設定頁`                   | `Access role settings page`            |
| `admin.role_settings.manage`       | `編輯並儲存角色權限矩陣`                         | `Edit and save role permission matrix`                                   | `編輯並儲存角色權限矩陣`               | `Edit and save role permission matrix` |
| `admin.platform_overview.view`     | `檢視全平台統計`                                 | `View platform-wide statistics`                                          | `檢視全平台統計`                       | `View platform-wide statistics`        |

權限鍵欄是 prototype 的 `data-key`，實際的鍵以後端白名單為準（`getRoleMatrix` 回的 `keys[].key`）。

### 橫幅與確認視窗

| 用途                   | 中文                                                                                                                                                                                                                           | English                                                                                                                                                                                                                                                                        |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 未儲存橫幅標題         | `有未儲存的變更`                                                                                                                                                                                                               | `Unsaved Changes`（clarification Q18：取消確認視窗對同一句的既有英文。prototype 的橫幅沒有英文鍵、`applyLang` 也不換它，prototype 不動，記入 PR）                                                                                                                              |
| 衝突橫幅               | 標題 `版本衝突：設定已被其他管理員修改`；說明 `請重新載入最新設定後再進行編輯，以避免覆蓋他人變更`；按鈕 `重新載入`                                                                                                            | `Version conflict: settings were modified by another admin`；`Reload the latest settings before editing to avoid overwriting others' changes`；`Reload`                                                                                                                        |
| 讀不到橫幅             | 標題 `無法載入角色權限設定`；說明 `這次沒有讀到設定，可能是網路或伺服器暫時有問題。已儲存的設定沒有受影響。`；按鈕 `重試`                                                                                                      | `Couldn't load role permissions`；`We couldn't load the settings this time, possibly a network or server issue. Your saved settings are unaffected.`；`Retry`                                                                                                                  |
| 已儲存的設定有問題橫幅 | 標題：顯示 409 回應的 `message`，不進語系檔（即 `已儲存的權限設定有問題，整份無法顯示`，與通知同一句，A8）；說明 `存檔裡有認不得的權限鍵，或固定格被改過。已儲存的內容保持原樣，沒有被覆蓋；處理好之前不能編輯。`；按鈕 `重試` | 標題：顯示 409 回應的 `message`，不進語系檔（`The saved permission settings are invalid and cannot be shown`）；`The saved file has an unknown permission key, or a fixed cell was changed. The saved content is left as it is; editing stays off until it is fixed.`；`Retry` |
| 取消確認視窗           | 標題 `有未儲存的變更`；說明 `確定要放棄目前的修改？取消後所有變更將遺失。`；按鈕 `繼續編輯`、`放棄變更`                                                                                                                        | `Unsaved Changes`；`Discard your current edits? All changes will be lost.`；`Keep Editing`、`Discard Changes`                                                                                                                                                                  |

### 通知

| 情境                                         | 類型 | 中文                                                                            | English                                                                                                  |
| :------------------------------------------- | :--- | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------- |
| 儲存成功（有變更）                           | 成功 | `角色權限設定已儲存`                                                            | `Role permissions saved`                                                                                 |
| 版本衝突                                     | 錯誤 | 顯示 409 回應的 `message`，不進語系檔（`版本衝突，請重新載入最新設定`）         | 顯示 409 回應的 `message`，不進語系檔（`Version conflict. Reload latest settings`）                      |
| 一般儲存失敗                                 | 錯誤 | `無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。`                        | `Couldn't save role permissions. Your changes are kept. Select Save to try again.`                       |
| 不合法，一格                                 | 錯誤 | `無法儲存：「〈角色〉 × 〈權限〉」的設定不合法，你的修改仍保留。`               | `Couldn't save: the setting for “〈Role〉 × 〈Permission〉” is invalid. Your changes are kept.`          |
| 不合法，N 格                                 | 錯誤 | `無法儲存：「〈第一格〉」等 N 格的設定不合法，你的修改仍保留。`                 | `Couldn't save: “〈first cell〉” and 〈N − 1〉 more settings are invalid. Your changes are kept.`        |
| 已儲存不可信（載入、重試、重新載入或儲存時） | 錯誤 | 顯示 409 回應的 `message`，不進語系檔（`已儲存的權限設定有問題，整份無法顯示`） | 顯示 409 回應的 `message`，不進語系檔（`The saved permission settings are invalid and cannot be shown`） |

〈角色〉是角色名（如 `標記員`／`Annotator`），〈權限〉是上一節的權限名稱；英文多格版寫的是「其餘幾格」（N − 1），照 prototype `toastInvalidMany`。S75 的例子：`無法儲存：「標記員 × 檢視任務詳情」等 3 格的設定不合法，你的修改仍保留。`

標「顯示 409 回應的 `message`，不進語系檔」的兩句由後端依 `Accept-Language` 回（api-contract 錯誤碼表，`api-agent-rules.mdx` A8），括號裡的字只供驗收對照，前端語系檔不收這兩句；已儲存不可信的橫幅標題與通知用同一個 `message`，所以一定相同（clarification「規劃審閱的技術決定」）。衝突橫幅的標題、說明、`重新載入`，以及已儲存不可信橫幅的說明與 `重試`，仍是前端字串。

### 無權限畫面

clarification Q22 逐字；放 `admin:roleSettings.denied.*`，畫面元件是共用的 `BlockedScreen`（它本身不帶文案）。

| 用途     | 中文                                                                 | English                                                                                                                      |
| :------- | :------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| 標題     | `無法開啟角色權限設定`                                               | `Can't open role settings`                                                                                                   |
| 說明     | `目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。` | `Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.` |
| 返回按鈕 | `回儀表板`（前往 `/dashboard/dashboard`）                            | `Back to Dashboard`                                                                                                          |

### 操作紀錄抽屜

| 用途           | 中文                                                                                                                                                          | English                                         |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------- |
| 標題           | `操作紀錄`                                                                                                                                                    | `Change History`                                |
| 副標           | `角色權限矩陣`                                                                                                                                                | `Role Permission Matrix`                        |
| 關閉鈕名稱     | `關閉`                                                                                                                                                        | `Close`                                         |
| 空狀態         | `尚無操作紀錄`                                                                                                                                                | `No changes recorded`                           |
| 操作者前綴     | `操作者：`                                                                                                                                                    | `By: `                                          |
| 動作徽章       | `權限更新`                                                                                                                                                    | `Permission Update`                             |
| 變更行         | `〈角色原始值〉 · 〈權限鍵原始值〉  〈OFF／ON〉 → 〈OFF／ON〉`，兩種語言都不翻譯                                                                              | 同左                                            |
| 時間           | `YYYY-MM-DD HH:mm`，台北時間（UTC+8），由 `occurredAt` 的 UTC 轉換；以 `formatLocalDateTime(value, "Asia/Taipei")` 指定時區，不用裝置時區（clarification Q7） | 同左                                            |
| 已刪除的操作者 | `已刪除的使用者 #{{code}}`（沿用 `admin:deletedUser`，clarification Q6）                                                                                      | `Deleted user #{{code}}`                        |
| 操作者不明     | `—`（`actor` 為 `null`，沒有短碼可套用上一列）                                                                                                                | `—`                                             |
| 讀取失敗       | `平台暫時沒有回應，請稍後再試。`（沿用 `admin:state.unavailable`）；按鈕 `重試`；有追蹤碼時附一行（clarification Q14）                                        | 沿用 `admin:state.unavailable` 與既有的 `Retry` |

## 待決問題

clarification（2026-12-08）已裁定本文件原列的 U-1 到 U-13，決議已寫回各段落並標上 Q 編號；下表只留對照，不再是待決。

| #    | 原本的問題                                                                  | 決議                                                                                                                                 | 寫回的段落                                                             |
| :--- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| U-1  | 編輯中離開本頁要不要攔                                                      | Q1：照 07-02 不攔，不掛 `beforeunload`；prototype 的 `beforeunload` 是已知的 prototype 與規格差異，不改 `design/prototype/`，記入 PR | 路由 handle、§進入離開與返回、§互動與表單                              |
| U-2  | 改一格又改回原值算不算變更                                                  | Q2：不算；全部相同就收起未儲存橫幅                                                                                                   | §狀態管理、§互動與表單、版面對照「編輯模式」                           |
| U-3  | 五個待啟用的鍵要不要標示、能不能編輯                                        | Q3：不標示、可編輯                                                                                                                   | §資料來源、§互動與表單                                                 |
| U-4  | S34 的「重設」                                                              | Q5：指管理員手動改回原值並儲存；不做重設控制項                                                                                       | —                                                                      |
| U-5  | 操作者帳號已刪除時抽屜顯示什麼                                              | Q6：`已刪除的使用者 #短碼`                                                                                                           | §畫面狀態、§文案、版面對照「抽屜」                                     |
| U-6  | 抽屜的排序、時區、格式與分頁                                                | Q7：由新到舊、台北時間 `YYYY-MM-DD HH:mm`、一次 20 筆捲動載入                                                                        | §資料來源、§畫面狀態、§文案、版面對照「抽屜」                          |
| U-7  | 抽屜讀取失敗的文案                                                          | Q14：沿用 `admin:state.unavailable`、`重試` 與追蹤碼                                                                                 | §畫面狀態、§文案、版面對照「抽屜」                                     |
| U-8  | 平台層鍵 × 任務角色欄的錯層顯示                                             | Q4：顯示 `—`；「需任務角色」只用在任務層鍵 × 系統角色欄                                                                              | 版面對照「完整表格」                                                   |
| U-9  | 設計系統缺口（Checkbox、角色單選列、content-tabs 按鈕型、頁面規格缺的視圖） | 不在本次範圍，留給 design-system-setup                                                                                               | §元件樹                                                                |
| U-10 | 未儲存橫幅的英文                                                            | Q18：`Unsaved Changes`；prototype 不動，記入 PR                                                                                      | §文案                                                                  |
| U-11 | 讀不到時按「重試」仍失敗                                                    | Q15：按鈕顯示載入中；失敗回到同一橫幅、更新追蹤碼，不另發通知                                                                        | §互動與表單、版面對照「讀不到」                                        |
| U-12 | S20 編輯模式的按鈕順序                                                      | Q16：閱覽模式「編輯、操作紀錄」；編輯模式「操作紀錄、取消、儲存」                                                                    | §互動與表單、版面對照「區塊動作」                                      |
| —    | prototype 有、規格沒寫的兩個行為                                            | Q17：取消確認視窗 Enter 等於「放棄變更」；衝突後「重新載入」留在編輯模式                                                             | §互動與表單、版面對照「確認視窗」「衝突」                              |
| —    | SA 待決 7、8、9                                                             | Q19 移交接手 issue；Q8 另開 #989；Q20 不提供修復端點。本頁畫面不受影響                                                               | —                                                                      |
| U-13 | 儲存當下回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID` 時草稿怎麼辦              | Q21：丟棄草稿，換成載入時同一條「已儲存的權限設定有問題，整份無法顯示」橫幅與同句通知，不加新文案                                    | §資料來源、§互動與表單                                                 |
| —    | 系統管理員自己被拒絕時頁面停在空白（design-reviewer 必須修正 1）            | Q22：重查後仍是系統管理員就以 `BlockedScreen kind="denied"` 取代矩陣區塊，文案逐字；`403 CSRF_FAILED` 走一般儲存失敗                 | §進入離開與返回、§互動與表單、§畫面狀態、§文案、版面對照「無權限畫面」 |
| —    | `actor` 本身為 `null` 時抽屜顯示什麼                                        | 契約在這時不給短碼，無法套用 Q6，顯示 `—`                                                                                            | §資料來源、§畫面狀態、§文案、版面對照「抽屜」                          |
