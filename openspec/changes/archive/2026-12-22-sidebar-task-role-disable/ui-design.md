# UI Design

> 畫面長相以 `design/prototype/pages/` 為準，規格只寫規則；這一份寫的是前端要照著做的結構與狀態，不是重新設計畫面。
> 本次的原型已由 #1027（PR #1133）與 #1134（PR #1135）依定案規格更新，Ready gate 對照紀錄見 [#1028 留言](https://github.com/label-suite/label-suite/issues/1028)（2026-12-21，結論「一致」，沒有新控制項，文案全部逐字定案）。所以這一份**沒有畫新的 wireframe**，每個區塊都指向原型。
> 範圍與待決已由 `clarification.md` 定案（Q1–Q7、D1–D8，維護者 2026-12-21）：S103 納入本次；S05、S06、S14、04-01-S13 與 S99、S100 只做側欄半段，頁面半段移交 #773、#738。UI 側的 U1–U10 全部已決，見末節「已決事項」。

## 原型對照

| 區塊                                       | 原型來源                                                                                                                                                                                                                                                                                             | 規格編號                                                                                                     |
| :----------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| 側欄的停用導覽項、說明泡泡                 | `design/prototype/pages/shared/sidebar.js`（`resolveDisabledNav`、`disabledNavHintI18n`、`navItem`、`bindDisabledNavHints`、`showNavHint`）、`sidebar.css`（`.nav-link-disabled`、`.nav-disabled-hint-text`、`.nav-disabled-bubble`）；用示範參數 `?task_roles=none｜annotator｜reviewer｜lead` 叫出 | 07-01 §導覽項目與可見性 第 7–12 條、§卡控機制、Q27、Q28、Q30、Q31、Q33；S95、S96、S97、S98、S101、S102、S103 |
| 儀表板：卡 B、卡 C 說明卡、卡 A 按鈕、副標 | `design/prototype/pages/dashboard/dashboard.html`（`#view-user`、`.workflow-role-cta`、`.workflow-role-hint`）、`dashboard.components.css:160`–`:168`、`dashboard.i18n.js`（`userWorkflowSubtitle`、`userWorkflowSubtitleTwoCards`、`ctaAnnotatorHint`、`ctaReviewerHint`）                          | 02-01 §還沒有任務角色的人看到什麼 第 1、2、3、7、8、9、10 條、Q24、Q25；S02、S18、S19、S20、S93、S94、S95    |
| 被擋下的落點說明（任務列表）               | `design/prototype/pages/task-management/task-list.html`（`#blockedNotice`、`blockedNotice.dataset_analysis`）；重現 `?blocked=dataset_analysis`，視圖 `task-management/task-list#param-blocked-dataset-analysis`                                                                                     | 07-01 §進入模組的條件 第 3 條與條列、Q32；S19                                                                |
| 被擋下的落點說明（儀表板）                 | `dashboard.html` 的擋下說明區，文案沿用既有                                                                                                                                                                                                                                                          | 07-01 S13                                                                                                    |
| 角色設定：審核員的資料集三格固定關閉       | `design/prototype/pages/admin/role-settings.html`（`dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 的 `reviewer` 欄，`data-fixed="true"`）；視圖 `admin/role-settings#state-default`、`#state-mobile-task-layer`                                                              | 06-02 §固定格不能改 第 2、6 條、Q43；S33、S34、S78、S79、S80、S85                                            |
| 標記員、審核員看第三個導覽項、使用者晶片   | 同側欄原型的第三個導覽項與 `#roleIndicator`                                                                                                                                                                                                                                                          | 07-01 S05、S06、S14；04-01 S13（只驗側欄半段，頁面半段移交 #773）                                            |

`design/system/handoff/manifest.json` **沒有**側欄停用導覽項（`task_roles`）與卡 A 不顯示（`card_a=off`）的視圖 ID（`shared/app-shell` 與 `dashboard/dashboard` 的視圖清單停在 #1027 之前）。本份在「版面與控制項對照」的「原型視圖」欄對這兩種狀態寫 HTML 路徑加重現方式，並以 #1028 的 Ready gate 對照紀錄為核可來源；manifest 不補（clarification D7）。

## 頁面與路由

沒有新路由、沒有新頁面。受影響的是兩個既有頁面與一個每頁共用的外殼：

| 路由                         | 頁面                                                                                | 對應的規格                                    | 需要的角色                                           |
| :--------------------------- | :---------------------------------------------------------------------------------- | :-------------------------------------------- | :--------------------------------------------------- |
| 登入後每一頁（側欄）         | `AppShellLayout`（`frontend/src/app/app-shell-layout.tsx`）畫的側欄，不是某一個頁面 | 規格 07-01 §導覽項目與可見性、§進入模組的條件 | 已登入；系統管理員與平台成員同一套規則，只看任務角色 |
| `/dashboard/dashboard`       | `DashboardPage`（`pages/dashboard/`）的「沒有任務角色」版面                         | 規格 02-01 §還沒有任務角色的人看到什麼        | 系統角色平台成員；沒有任何任務角色                   |
| `/task-management/task-list` | `TaskListPage`，只動被擋下說明的文案（`BlockedNotice` 的 `datasetAnalysis`）        | 規格 07-01 Q32；規格 03-01                    | 已登入                                               |
| `/admin/role-settings`       | `RoleSettingsPage`，**只有資料不同**：審核員欄多三格鎖頭，沒有結構變更              | 規格 06-02 §固定格不能改、Q43                 | 系統管理員                                           |

進入與離開（照模組 `index.mdx` §Logic Flow 與各頁規格）：

- 側欄的停用項：沒有進入、也沒有離開，點它不換頁、不帶落點、不記歷史紀錄、不開工作頁籤。
- 側欄的可點項：「標記作業」連到標記清單（帶入口標記 `entry=nav`，讀作「例外處置」時連到任務列表）；「資料集分析」連到資料集分析列表。這兩頁**目前前端沒有路由**（`frontend-routes.mdx` 的「其他路徑」經 `/` 回到儀表板），本次不新增；頁面本身由 #773（04-01）、#738（05-01）實作（clarification Q1、Q2）。本次只驗側欄半段：可點、連結位址正確、目前任務是標記員時側欄的呈現。
- 側欄還沒更新、點了進不去（S13、S19）：「標記作業」回儀表板、「資料集分析」回任務列表，各帶一次性說明（router state，重新整理後不再出現）。這條機制已存在（`blockedNoticeState`、`BlockedNotice`），本次只改判斷與文案。
- 儀表板卡 A 的「開始建立任務」連到任務列表（S20，已是現況）；卡 B、卡 C 沒有任何離開的路。

Logic Flow 節點：共用模組 §Logic Flow 的 X1～X8（側欄連結）與儀表板模組 §Logic Flow 的 X2（卡 A）、X3（卡 B、C，改為不存在）；共用模組 Logic Flow 缺「停用導覽項」節點屬規格頁，不在本次改，由主 session 回報維護者（clarification D7）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

**已在 ui-design 階段先改好**（`frontend-routes.mdx` 的 §路由 儀表板列與側欄說明、任務列表列、§頁面與功能元件 的 `DashboardPage` 與 `features/app-shell/sidebar/` 說明、§決策紀錄 新增一列）；下表是異動摘要。路由與路徑沒有異動。實作完成時，要把名稱與細節依實際程式校正。

| 節                                                                           | 異動 | 摘要                                                                                                                                                                                                  |
| :--------------------------------------------------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由 `/dashboard/dashboard` 列                                              | 改   | 沒有任務角色的版面：卡 B、卡 C 是沒有按鈕的說明卡，卡 A 的按鈕連到任務列表；副標改成不帶數字的兩句；把「規格 07-01 §進入模組的條件 第 3、4 條」的對照改為第 3 條；Logic Flow 對照的 X3（卡 B、C）移除 |
| §路由 的側欄說明（表格後、`/` 與「其他路徑」附近）                           | 改   | 「標記作業」「資料集分析」缺任務角色時顯示但停用（不是連結、點了沒有反應）；「標記作業」的連結說明移除儀表板「開始標記」「開始審核」帶 `entry=nav&role=` 的敘述                                       |
| §路由 `/task-management/task-list` 列                                        | 改   | 擋下說明的資料集分析文案改為「只開放給專案負責人」                                                                                                                                                    |
| §頁面與功能元件 `DashboardPage` 列                                           | 改   | `ActionEntryCard` 分成有按鈕與沒有按鈕兩種；`ActionEntrySection` 不再為卡 B、卡 C 組入口連結                                                                                                          |
| §頁面與功能元件 的 `features/app-shell/` 說明與 `components/app-shell/` 說明 | 改   | `buildSidebarNav` 的條目多「停用」與其說明鍵；`components/app-shell/` 多 `DisabledNavItem`                                                                                                            |
| §決策紀錄                                                                    | 加   | 一列：停用導覽項與卡 B、卡 C 說明卡的落地，理由一句                                                                                                                                                   |
| §前端骨架 的元件展示頁                                                       | 改   | 實作時加 `DisabledNavItem` 與 `TooltipAnchor` 的 variant，完整性測試照舊                                                                                                                              |
| `design/system/components/tooltip.md`                                        | 改   | 實作階段補一個「導覽項說明」變體：觸發器是一般元素（`TooltipAnchor`）、泡泡最寬 280px、行高 1.6、字色 `--color-on-ink`（clarification D3）                                                            |
| `frontend/src/styles/theme.css`                                              | 改   | 補 `--color-on-ink` 的別名（clarification D4），不新增色值                                                                                                                                            |

## 元件樹

元件規格對照：`design/system/components/app-shell.md`、`tooltip.md`、`card.md`、`button.md`、`alert-banner.md`、`skeleton.md`、`state-panel.md`；頁面對照 `design/system/pages/shared-app-shell.md`、`dashboard-dashboard.md`、`admin-role-settings.md`、`task-management-task-list.md`。

### 側欄（每頁共用）

```text
AppShellLayout（組合層，不畫）                        app-shell.md：沿用 frontend/src/app/app-shell-layout.tsx
├─ buildSidebarNav（純函式，每條規則的唯一出處）          app-shell.md：沿用 frontend/src/features/app-shell/sidebar/sidebar-nav-model.ts
│    條目多「停用」欄位（含說明的語言檔鍵）；「被擋下」的判斷改看「任一個任務」
└─ AppShell                                             app-shell.md：沿用 frontend/src/components/app-shell/app-shell.tsx
   └─ SidebarNav（主導覽，桌面側欄／手機下方列）           app-shell.md：沿用 frontend/src/components/app-shell/sidebar-nav.tsx
      ├─ NavItemLink（可點項，現況不變）                   app-shell.md：沿用 frontend/src/components/app-shell/nav-item-link.tsx
      ├─ DisabledNavItem（停用項：名稱、停用、說明）       app-shell.md：新建，放 frontend/src/components/app-shell/disabled-nav-item.tsx
      │    不是 router Link，沒有 href；`role="link"`、`aria-disabled="true"`、`tabIndex=0`、
      │    名稱用 `aria-label`（桌面收合時只剩圖示，名稱仍在），說明用一個視覺隱藏的元素加 `aria-describedby`
      │    圖示 Lucide（沿用 `nav-item-style.ts` 的 NAV_ICONS，不新增圖示）
      └─ NavHintBubble（說明泡泡）                         tooltip.md：沿用 frontend/src/components/ui/tooltip.tsx 的 Tooltip、TooltipContent；
                                                           觸發器新建於同檔（`TooltipAnchor`，無樣式、asChild，供非「?」按鈕的元素當觸發器），
                                                           因為 `TooltipTrigger` 是 16px「?」鈕的樣式，不能拿來包導覽項
```

- 氣泡**只有一個內容來源**：`DisabledNavItem` 自己的說明文字；氣泡標 `aria-hidden`，螢幕閱讀器只經由 `aria-describedby` 讀一次，不重複朗讀（對應原型 `sidebar.js:782`–`:784` 的註解）。
- 泡泡位置：桌面（含側欄收合）在項目**右側**、垂直置中；手機在項目**上方**、水平置中並夾在視窗內（Radix 碰撞偵測，`collisionPadding` 與原型的 16px gutter 一致）。
- 開關：桌面用滑鼠移上、鍵盤聚焦；手機用點擊（受控 `open`），幾秒後或點畫面別處或按 `Esc` 收起；視窗縮放、捲動也收起（對應 `sidebar.js:2446`–`:2447`）。
- 手機的泡泡 4 秒後收起（沿用原型常數 4000 毫秒 `NAV_HINT_TOUCH_MS`，clarification Q3），點畫面別處也收起。

### 儀表板「沒有任務角色」版面

```text
DashboardPage                                          dashboard-dashboard.md：沿用 frontend/src/pages/dashboard/dashboard-page.tsx
├─ DashboardHeader                                     card.md：沿用 frontend/src/features/dashboard/dashboard-header.tsx
├─ BlockedNotice（標記作業被擋下時的說明，現況不變）     alert-banner.md：沿用 frontend/src/features/app-shell/blocked-notice.tsx（`Alert` info 變體）
└─ ActionEntrySection（標題、副標、三或兩張卡）          card.md：沿用 frontend/src/features/dashboard/action-entry/action-entry-section.tsx
   ├─ ActionEntryCard 有按鈕（只有卡 A）                 card.md、button.md：沿用 frontend/src/features/dashboard/action-entry/action-entry-card.tsx，
   │                                                     按鈕仍是 `cta` 變體、是 router 連結、不停用
   └─ ActionEntryCard 說明卡（卡 B、卡 C）               card.md：沿用同一檔；把 `cta` 與 `href` 兩個屬性改成「二選一」的 `action`（按鈕）或 `note`（說明句），
                                                         說明句用一個 `<p>`，放在原本按鈕的位置（`mt-auto`、`w-full`），不是連結、不可聚焦、卡片沒有點擊行為
```

- 沒有新增元件：說明句是卡裡的一行文字，不另做元件。
- 卡 B、卡 C 的入口連結（`annotationEntryHref("annotator"｜"reviewer")`）不再被儀表板使用；`lib/route-paths` 裡只給儀表板用的入口角色參數與清單，實作時若已沒有其他使用者就一併移除（屬同一條程式路徑的清理，依 AGENTS.md「Fix a wrong existing implementation」處理）。

### 被擋下的落點說明

```text
TaskListPage 與 DashboardPage 的 BlockedNotice            alert-banner.md：沿用 frontend/src/features/app-shell/blocked-notice.tsx
```

- 只改語言檔文案（見「元件與 design token」的文案表）；位置、`role="alert"`、一次性、重新整理後消失的行為都是現況。

### 角色設定（資料驅動，沒有結構變更）

```text
RoleSettingsPage → PermissionMatrixTable／MobileRoleMatrix   admin-role-settings.md：沿用 frontend/src/features/admin/role-settings/（matrix-cell.tsx、fixed-lock.tsx、mobile-role-matrix.tsx）
```

- 鎖頭與「固定關閉，不能修改」由後端回的 `fixed` 與 `allowed` 決定（`RoleMatrixCellData.fixed`），審核員欄的三個資料集格改成 `fixed: true`、`allowed: false` 之後，現有的 `FixedLock`、停用的勾選框就會自然出現，**不需要改元件**。要改的是測試資料與 MSW mock 的矩陣（26 格固定關閉，不是 23 格）。

## 資料來源

| 區塊                                       | operationId                                                                                                                                                                  | 快取鍵／失效時機                                                                                                                                                                     |
| :----------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 側欄的停用判斷與第三個導覽項名稱           | `getTaskRoleSummary`（只回本人生效中的角色名稱，已封存的任務不算、已完成的算，clarification Q4；`features/app-shell/task-role-source.ts` 的 `useTaskRoleSource` 是唯一入口） | 生成的 `getGetTaskRoleSummaryQueryKey`；**每次站內換頁重新取得**，同一頁停留時不輪詢（clarification Q5，S101 依此驗）；視窗回焦不重讀。UI 只吃來源回的三種狀態（讀取中、失敗、完成） |
| 側欄的系統角色（是否顯示「系統管理」）     | `getCurrentSession`（與守門共用）                                                                                                                                            | 現況不變                                                                                                                                                                             |
| 側欄的「目前任務是不是標記員」（S05、S06） | 無新請求：任務詳情頁用 `reportCurrentTaskRoles` 回報目前任務的角色（來自 `getTask` 的 `viewer.roles`）                                                                       | 現況不變；標記清單頁由 #773 實作，本次只驗側欄那一半（clarification Q1）                                                                                                             |
| 儀表板版面、卡 B、卡 C                     | 同上，`getTaskRoleSummary`（經 `useTaskRoleSource`）                                                                                                                         | 與側欄同一份快取，不另送請求                                                                                                                                                         |
| 儀表板卡 A 是否顯示                        | `getDashboardEntryAccess`（`canCreateTask`、`canViewTaskList`，只有沒有任務角色的平台成員才送）                                                                              | 現況不變（鍵含登入者 ID、每次進入儀表板讀一次）                                                                                                                                      |
| 角色設定的矩陣                             | `getRoleMatrix`、`updateRoleMatrix`（儲存後的失效沿用現況：`getGetRoleMatrixQueryKey`）；異動紀錄 `listRoleMatrixChanges` 不動                                               | 現況不變；後端對審核員三格回 `fixed: true`、`allowed: false`（api-contract 由 `sd` 定）                                                                                              |
| 任務列表上被擋下的說明                     | 無（router state，不經 API）                                                                                                                                                 | 一次性                                                                                                                                                                               |

沒有新增 URL 狀態：停用判斷、說明泡泡、說明卡都不進 query string。擋下說明走 router state，不放網址（現況）。

## 狀態管理

- **伺服器狀態**：只有上表的查詢；本次沒有 mutation（角色設定的儲存是現況，沒有改）。因此沒有新的 invalidate 規則。任務角色摘要在「任務角色改變」之後何時失效，是 `system-design` 的事。
- **URL 狀態**：無。
- **純 UI 狀態**：每個 `DisabledNavItem` 自己的「說明泡泡開著」；手機的 4 秒計時器與「點別處收起」的監聽。放在元件內（`useState`、`useEffect`），**不需要全域 store**：同時最多一個泡泡，由 Radix 的 Provider 與受控 `open` 就夠，也不跨元件共享。
- **兩種判斷必須分開**（規格 07-01 第 12 條、Q30）：「畫面上畫成停用或可點」與「點下去時要不要擋下」是兩件事。前者看側欄目前顯示的那一份任務角色，後者看點下去那一刻的任務角色；兩者不一致正是 S13、S19 的情境。`buildSidebarNav` 因此回傳兩個欄位（停用與擋下），不合併成一個。「側欄顯示的那一份」何時更新由 `system-design` 決定，UI 只要求：停用狀態不在同一頁凌空變化（S101）。

## 畫面狀態

### 側欄（停用導覽項）

| 狀態                                   | 呈現                                                                                                                                                                                                                                                                                         |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading（`getTaskRoleSummary` 讀取中） | 「標記作業」「資料集分析」**畫成一般可點項**，不畫停用、沒有說明泡泡，點擊不擋（沿用現況與 07-01-S14 的「不拿猜測擋人」）；第三個導覽項讀作「標記作業」，角色標示「一般使用者」。不用骨架：側欄是每頁常駐的導覽，不能閃一下停用再變回可點。讀取完成後才依答案畫停用                          |
| error（讀取失敗）                      | 同 loading：兩項畫成一般可點項、不擋點擊，側欄**不另外顯示錯誤**（導覽不該因為一個摘要失敗而變成一排停用，而且「你還沒有參與任何任務」會是一句假話）。失敗與重試由儀表板的錯誤區塊負責（現況）。實際能不能進，由落點頁與後端判斷。維護者已定案（clarification Q7）；讀取中同樣畫成可點、不擋 |
| empty（沒有任何任務角色，讀取成功）    | 這就是要畫停用的狀態：「標記作業」「資料集分析」兩項停用，其餘照常；說明泡泡見下                                                                                                                                                                                                             |
| 無權限（403）                          | 摘要只回本人資料，不存在「無權限看」的情形；`401` 交給登入守門（導向登入頁）；`403` 當成 error 處理                                                                                                                                                                                          |
| 欄位被遮蔽                             | 不適用（只含角色名稱，沒有被遮蔽的欄位，也沒有任務編號或名稱）                                                                                                                                                                                                                               |

停用項的互動狀態（原型 `sidebar.css:131`–`:150`、`sidebar.js:782`–`:796`）：

| 互動                     | 呈現                                                                                                                                       |
| :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| 預設                     | 圖示與文字變淡（透明度 0.4）、字色 `--color-ink-muted`、游標 `not-allowed`；停用不是隱藏，仍在原本的位置，也算在導覽項數量裡（六項或五項） |
| 滑鼠移上（桌面）         | 不出現可點的底色；右側出現說明泡泡                                                                                                         |
| 鍵盤聚焦                 | 焦點停得上去，焦點外框清楚（不被透明度淡掉，所以透明度只套在圖示與文字上）；泡泡出現；螢幕閱讀器依序讀出名稱、停用、說明                   |
| 按下 Enter、空白鍵、點擊 | 都沒有反應（不換頁、不被帶到落點）；手機的點擊另外顯示泡泡                                                                                 |
| 按 `Esc`                 | 泡泡收起，焦點不動                                                                                                                         |
| 中英文切換               | 說明泡泡開著時文字立刻換成新語言                                                                                                           |

### 儀表板「沒有任務角色」版面

| 狀態                | 呈現                                                                                                                                       |
| :------------------ | :----------------------------------------------------------------------------------------------------------------------------------------- |
| loading             | 現況的 `DashboardSkeleton` 照原型 `dashboard.html` 第 70–96 行（四個指標佔位與三列），角色還沒讀完時不知道要畫哪一種版面，所以本次不改骨架 |
| error               | 現況的 `DashboardLoadError`（`CircleAlert`、標題、說明、追蹤碼、「重試」）；重試後骨架、焦點照現況                                         |
| empty               | 這個版面本身就是「沒有任務角色」的呈現，沒有另外的空狀態                                                                                   |
| 無權限（403）       | 摘要與入口格都只回本人資料，不存在無權限；系統角色不在允許清單時照現況只導向登入頁                                                         |
| 欄位被遮蔽          | 不適用                                                                                                                                     |
| 卡 B、卡 C 的說明句 | 純文字，沒有互動狀態（無 hover、無焦點、無停用樣式），因為它**不是控制項**；點卡片什麼都不發生（S95）                                      |

### 被擋下的落點說明

| 狀態       | 呈現                                                                                                              |
| :--------- | :---------------------------------------------------------------------------------------------------------------- |
| 出現       | 落點頁的頁首下方、頁面內容之上，一則 info 橫幅（`Info` 圖示），`role="alert"`，一次性；同一頁再被擋一次就重新朗讀 |
| 不出現     | 重新整理、上一頁、下一頁、手動開網址都沒有（現況）                                                                |
| 不含的東西 | 沒有任務名稱、任務編號，也沒有任何測試集辨識資訊（Hard Rule 6）                                                   |

### 角色設定

沿用現況的四種狀態（骨架、讀不到、已儲存的設定有問題、無權限）。差異只有一條：**存檔裡審核員的資料集三格若為開，整份拒絕載入**（06-02-S80，現況的「已儲存的設定有問題」橫幅），所以遷移要在上線前把既有矩陣改乾淨（遷移做法見 clarification Q6，不在 UI）。

## 版面與控制項對照

斷點依 `design/system/brand.md`：桌面 `min-width: 768px`、手機 `max-width: 767px`。驗收用寬度：桌面 1470（側欄展開）、桌面 1470 加收合、手機 390。原型視圖欄的「（暫無 ID）」表示 manifest 沒有，改寫 HTML 路徑與重現方式。

| 區塊                                | 視窗寬度            | 原型視圖                                                                                     | 畫面狀態                    | 可驗證的預期                                                                                                                                                                                                                                           | 例外                                                                   |
| :---------------------------------- | :------------------ | :------------------------------------------------------------------------------------------- | :-------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| 側欄停用項（無任何任務角色）        | 桌面 1470           | （暫無 ID）`pages/dashboard/dashboard.html?task_roles=none`；核可：#1028 Ready gate 對照紀錄 | 已載入                      | 左側固定側欄，順序是儀表板、任務管理、標記作業、資料集分析、個人設定（系統管理員多「系統管理」夾在資料集分析與個人設定之間）；「標記作業」「資料集分析」仍在原位，圖示與文字明顯比其他項淡，游標是禁止樣式，滑鼠移上沒有底色變化；點它們網址與頁面不變 | 無                                                                     |
| 側欄停用項（無任何任務角色）        | 桌面 1470           | 同上                                                                                         | 已載入、滑鼠移上或 Tab 聚焦 | 說明泡泡出現在該項**右側**、與該項垂直置中、深底淺字、帶朝向該項的小三角、最寬約 280px；移開或失焦就消失；Tab 順序是 DOM 順序，停用項**在** Tab 順序裡                                                                                                 | 無                                                                     |
| 側欄停用項（只有標記員或審核員）    | 桌面 1470           | （暫無 ID）`?task_roles=annotator`、`?task_roles=reviewer`                                   | 已載入                      | 「標記作業」可點（第三項讀作「標記作業」或「審核作業」）、只有「資料集分析」停用                                                                                                                                                                       | 無                                                                     |
| 側欄（有專案負責人角色）            | 桌面 1470           | （暫無 ID）`?task_roles=lead`                                                                | 已載入                      | 兩項都不是停用樣式；「資料集分析」可點（07-01 S99：目前任務不是他負責時也可點）                                                                                                                                                                        | 無                                                                     |
| 側欄收合                            | 桌面 1470，收合     | `shared/app-shell#state-sidebar-collapsed`＋`?task_roles=none`                               | 已載入                      | 只剩圖示，停用的兩個圖示仍比其他淡；滑鼠移上顯示同一句說明（在圖示右側）；停用圖示的無障礙名稱仍是「標記作業」「資料集分析」                                                                                                                           | 無                                                                     |
| 側欄停用項（手機下方主導覽）        | 手機 390            | `shared/app-shell#state-mobile`＋`?task_roles=none`                                          | 已載入、點停用項            | 下方固定列，六項（或五項）均分寬度，停用項圖示在上、文字在下且變淡；**點**停用項不換頁，在它**上方**出現同一句說明泡泡，小三角對準該項、泡泡左右不超出視窗（距邊至少 16px）；約 4 秒後、點畫面別處或按 `Esc` 收起                                      | 無                                                                     |
| 儀表板（沒有任務角色，三張卡）      | 桌面 1470           | `dashboard/dashboard#param-scenario-user`（核可：#1028 Ready gate 對照紀錄）                 | 已載入                      | 區塊標題「開始你的第一個工作流程」、副標「建立一個任務，或等專案負責人把你加入任務。」；三張卡**同一列**等寬；卡 A 底部是全寬的綠色「開始建立任務」按鈕，卡 B、卡 C 底部同一位置是置中的一句灰色說明、**沒有按鈕、沒有邊框的可點樣式**                 | 無                                                                     |
| 儀表板（卡 A 不顯示，兩張卡）       | 桌面 1470           | `dashboard/dashboard#param-scenario-user`＋`?card_a=off`（暫無獨立 ID）                      | 已載入                      | 副標改為「等專案負責人把你加入任務，就能開始標記或審核。」；卡 B、卡 C 兩欄均分；兩張卡都沒有按鈕                                                                                                                                                      | 無                                                                     |
| 儀表板（三張卡）                    | 手機 390            | `dashboard/dashboard#param-scenario-user`                                                    | 已載入                      | 三張卡一欄堆疊（卡 A、B、C 由上而下），每張卡內容置中；卡 B、卡 C 的說明句在各自卡底、可換行、不被截斷；底部主導覽不遮住最後一張卡                                                                                                                     | 無                                                                     |
| 儀表板卡 A 按鈕                     | 桌面 1470、手機 390 | `dashboard/dashboard#param-scenario-user`                                                    | 已載入                      | 「開始建立任務」是卡 A 的唯一按鈕，全寬；原型 `.btn.btn-cta.btn-full` → 前端 `cta` 變體，底色 `--color-cta`、字色 `--color-on-cta`（`button.md`：`.btn-primary`、`.btn-cta` → `variant="cta"`）；元件樹與此相同                                        | 無（hover 差異是 `button.md` E-1，維護者 2026-12-22 核可，不在本次動） |
| 儀表板錯誤區塊「重試」              | 桌面 1470           | `dashboard/dashboard#param-view-error`                                                       | error                       | 「重試」原型 `.btn.btn-primary` → `cta` 變體，底色 `--color-cta`；與現況相同                                                                                                                                                                           | 無                                                                     |
| 被擋下說明（資料集分析 → 任務列表） | 桌面 1470           | `task-management/task-list#param-blocked-dataset-analysis`                                   | 已載入                      | 頁首下方、工具列之上一則 info 橫幅，字面是「資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。」；重新整理後消失                                                                                                                           | 無                                                                     |
| 被擋下說明                          | 手機 390            | 同上                                                                                         | 已載入                      | 橫幅全寬、文字換行不截斷，在頁首之下                                                                                                                                                                                                                   | 無                                                                     |
| 角色設定：審核員的資料集三格        | 桌面 1470           | `admin/role-settings#state-default`                                                          | 編輯模式                    | 任務角色層、審核員欄的「看任務統計」「看品質分析」「看資料匯入與版本」三格各有鎖頭、勾選框停用且未勾；滑鼠提示與螢幕報讀器是「固定關閉，不能修改」                                                                                                     | 無                                                                     |
| 角色設定：審核員的資料集三格        | 手機 390            | `admin/role-settings#state-mobile-task-layer`                                                | 編輯模式                    | 切到「任務角色」層、選審核員，這三項開關有鎖頭、不可切換                                                                                                                                                                                               | 無                                                                     |

### 已核可例外

| 編號 | 區塊               | 與原型的差異                                                                                                                                                                                                                                       | 依據                                                                           |
| :--- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- |
| E1   | 導覽項說明泡泡圓角 | 原型 `.nav-disabled-bubble` 圓角寫死 `6px`（`shared/sidebar.css:171-186`）；實作 `--radius-md`（8px），沿用既有 `tooltip.tsx` 基底 `rounded-(--radius-md)`。理由：`tokens.css` 沒有 6px，沿用既有 tooltip 的 token。需改原型：是（原型改用 token） | `design/system/design-gaps.md` G-02；維護者 2026-12-22 核可（主 session 問答） |

（泡泡字色、寬度上限與行高照原型，加 `--color-on-ink` 別名後與原型一致，不構成例外，見 clarification D4。）

### 待維護者確認

無。主 session 尚未代為裁定任何例外。

## 元件與 design token

圖示統一 Lucide，只用既有的：導覽項圖示沿用 `NAV_ICONS`（`PenLine`、`LayoutGrid` 等，不新增）；擋下說明用 `Info`；錯誤區塊用 `CircleAlert`；鎖頭用 `Lock`。本次**沒有新增圖示**。

### 文案（逐字照規格；英文照規格 Q 編號下的英文）

| 位置                                                       | 語言檔（建議鍵）                         | 繁體中文                                                                               | 英文                                                                                                                       | 規格出處                     |
| :--------------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------- |
| 停用的「標記作業」說明                                     | `appShell` `navHint.annotation`          | 你還沒有參與任何任務。被加入任務擔任標記員、審核員或專案負責人之後，就能使用標記作業。 | You aren't on any task yet. Once you're added to a task as an annotator, reviewer or project lead, you can use Annotation. | 07-01 Q31、第 10 條、S98     |
| 停用的「資料集分析」說明                                   | `appShell` `navHint.datasetAnalysis`     | 資料集分析只開放給專案負責人。你成為任一個任務的專案負責人之後，就能使用。             | Dataset analysis is only for project leads. You can use it once you lead a task.                                           | 07-01 Q31、S97、S103         |
| 被擋下：資料集分析（取代現有的 `blocked.datasetAnalysis`） | `appShell` `blocked.datasetAnalysis`     | 資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。                         | Dataset analysis is only for project leads, and you don't lead any task right now.                                         | 07-01 Q32、S19               |
| 被擋下：標記作業（不變）                                   | `appShell` `blocked.annotation`          | 你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。                         | 現有英文語言檔字面不變                                                                                                     | 07-01 §進入模組的條件、S13   |
| 儀表板副標（三張卡）                                       | `dashboard` `entry.subtitle`             | 建立一個任務，或等專案負責人把你加入任務。                                             | Create a task, or wait for a project lead to add you to one.                                                               | 02-01 第 1 條、Q25           |
| 儀表板副標（兩張卡）                                       | `dashboard` `entry.subtitleTwoCards`     | 等專案負責人把你加入任務，就能開始標記或審核。                                         | Once a project lead adds you to a task, you can start annotating or reviewing.                                             | 02-01 第 1 條、Q25、S93、S94 |
| 卡 B 說明句                                                | `dashboard` `entry.cards.annotator.note` | 被加入任務擔任標記員之後，就能從側欄開始標記。                                         | Once you're added to a task as an annotator, you can start annotating from the sidebar.                                    | 02-01 第 10 條、Q24、S95     |
| 卡 C 說明句                                                | `dashboard` `entry.cards.reviewer.note`  | 被加入任務擔任審核員之後，就能從側欄開始審核。                                         | Once you're added to a task as a reviewer, you can start reviewing from the sidebar.                                       | 02-01 第 10 條、Q24、S95     |

- 兩個語言檔的 `entry.cards.annotator.cta`、`entry.cards.reviewer.cta`（「開始標記」「開始審核」）與舊副標「從三個行動入口開始…」「從兩個行動入口開始…」**刪除**，不留死鍵。
- 說明句與副標都不帶任務名稱、不帶任何測試集辨識資訊。

### design token 對應（只用語意 token，不寫色碼、不自訂間距）

| 用途                       | 原型用的語意 token                                                                             | 前端寫法（經 `styles/theme.css` 的對照層）                                                                                 |
| :------------------------- | :--------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| 停用項的文字與圖示色       | `--color-ink-muted`，圖示與文字另套透明度 0.4（原型沿用 `.btn-disabled` 的做法，不新增 token） | `text-muted-foreground`，圖示與文字 `opacity-40`；透明度的 0.4 是原型字面，不是 token（同 `button.md` 的 `.btn-disabled`） |
| 停用項 hover               | 不出現底色（`background: none`）                                                               | 不套 `hover:bg-surface-subtle`、`hover:text-foreground`                                                                    |
| 停用項焦點外框             | 與可點項相同（`color-mix(in srgb, var(--color-primary) 18%, transparent)` 外框）               | 沿用 `navItemClassName` 的 `focus-visible:ring-[3px] focus-visible:ring-ring/50`                                           |
| 泡泡底色／字色             | `--color-ink`／`--color-on-ink`                                                                | `bg-foreground`／`text-on-ink`：在 `styles/theme.css` 補 `--color-on-ink` 的別名（clarification D4）                       |
| 泡泡層級                   | `--z-tooltip`                                                                                  | `z-(--z-tooltip)`（`tooltip.tsx` 已用）                                                                                    |
| 泡泡字級、行高、最寬       | 12px、行高 1.6、最寬 `min(280px, 100vw − 32px)`                                                | `--text-label`；行高 1.6 與最寬 280px 照原型寫在這個變體上（clarification D4），不沿用 `tooltip.tsx` 預設的 1.5 與 320px   |
| 泡泡圓角、內距             | 6px、上下 8px 左右 12px                                                                        | `--radius-md`（8px，`tooltip.tsx` 已記錄 6px 沒有 token）、`--space-sm` 與 `--space-md` 附近；不自訂數值                   |
| 說明卡的句子（卡 B、卡 C） | `--color-ink-muted`、13px、行高 1.6、置中                                                      | `text-muted-foreground`、`--text-meta`（13px，`tokens.css` 有）、`--leading-body`（1.6）、置中                             |
| 說明卡與按鈕對齊           | 原本按鈕的位置（`.workflow-role-cta`）                                                         | 沿用 `ActionEntryCard` 的 `mt-auto w-full pt-(--space-sm)` 那一格，不新增間距                                              |
| 擋下橫幅                   | info：`--color-info`、`--color-info-bg`、`--color-info-border`                                 | `Alert` 的 `info` 變體（現況）                                                                                             |
| 鎖頭、固定格底色           | `--color-slate-50`（一般）、`--color-primary-soft-bg`（系統管理區）                            | 現況的 `FixedLock` 與 `matrix-cell.tsx`，不動                                                                              |

## 響應式與無障礙

響應式：

- 桌面（`min-width: 768px`）與手機（`max-width: 767px`）是兩套不同版面（`app-shell.md`）；停用項在兩邊都顯示，**互動不同**：桌面是滑鼠移上與聚焦，手機是點擊（沒有滑鼠移上）。切換判斷用現有的 `useShellViewport`，不另外讀 `window.innerWidth`。
- 手機的泡泡必須在視窗內（Radix 碰撞偵測，邊距 16px）；英文說明較長，會換行成兩到三行，不得被截斷，也不得讓下方主導覽的版面撐開。
- 儀表板三張卡從 768px 起三欄、以下一欄；卡 B、卡 C 的說明句只佔一格底部，不改欄數規則。

無障礙：

- 停用項：`role="link"`、`aria-disabled="true"`、`tabIndex=0`、名稱 `aria-label`、說明以 `aria-describedby` 指到視覺隱藏的同一句文字（S98：名稱、停用、說明各念一次）；沒有 `href`；Enter 與空白鍵不動作；`title` 不設（泡泡取代它，也避免重複朗讀）。
- 泡泡 `aria-hidden`；Radix 在開啟時會多放一份 `role="tooltip"` 的文字，實作時要確認螢幕閱讀器只念一次說明（驗收以 `acceptance-verifier` 的可及性樹檢查為準）。
- 停用不能只靠顏色變淡：除了淡化，還有 `aria-disabled` 與游標；對比：淡化後的文字不要求達到一般文字對比，因為停用控制項不在 WCAG 對比要求內，但**說明泡泡**的對比要達標（`--color-ink` 底、`--color-on-ink` 字，原型標 15.99:1 與 12.97:1）。
- 動態效果：泡泡不播放淡入淡出（`tooltip.tsx` 沒有動畫），`prefers-reduced-motion` 沒有要關的東西。
- 擋下橫幅與儀表板錯誤區塊維持現況（`role="alert"`）；卡 B、卡 C 的說明句是一般文字，不是 live region，也不標 `role`。
- 說明卡不可聚焦、不是連結：整張卡 `role="article"` 以標題命名（現況），Tab 順序裡**只剩卡 A 的按鈕**。
- 標記員、審核員能到達的畫面（側欄、儀表板、任務列表說明）**沒有任何標準答案或測試集辨識資訊**；載入中不出現骨架以外的文字，錯誤文字只有現有的通用句與追蹤碼，不含任務名稱或資料集資訊。

## 已決事項

UI 側的 U1–U10 已由 `clarification.md` 定案（維護者 2026-12-21），沒有未決項。

| #   | 結論                                                                                                                                                 | 依據 |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| U1  | 摘要讀取中或失敗時，兩項都畫成可點、點擊不擋，側欄不顯示錯誤；進去由目的頁自己的權限檢查處理                                                         | Q7   |
| U2  | 手機說明泡泡 4 秒後收起，點別處也收起                                                                                                                | Q3   |
| U3  | 沿用 `components/ui/tooltip.tsx`，同檔新增 `TooltipAnchor`；`design/system/components/tooltip.md` 補變體，**文件在實作階段改**（見「常駐文件異動」） | D3   |
| U4  | 最寬 `min(280px, 100vw − 32px)`、行高 1.6，照原型；不構成例外，不寫進已核可例外                                                                      | D4   |
| U5  | `theme.css` 補 `--color-on-ink` 別名，泡泡字色照原型；不構成例外                                                                                     | D4   |
| U6  | 已核可例外有 E1（泡泡圓角，見上表）；待維護者確認維持「無」                                                                                          | D4   |
| U7  | 原型視圖欄寫 HTML 路徑與重現方式（不補 manifest）                                                                                                    | D7   |
| U8  | 共用模組 Logic Flow 缺「停用導覽項」節點屬規格頁，不在本次改，由主 session 回報維護者                                                                | D7   |
| U9  | 說明卡不可聚焦、不加 `aria-describedby`，說明句是卡內一般文字                                                                                        | D2   |
| U10 | 停用時不換圖示（仍是 `PenLine`、`LayoutGrid`）                                                                                                       | D8   |

範圍：07-01-S103 納入本次（28 條）。S05、S06、S14、04-01-S13 只驗側欄半段，頁面半段移交 #773；S99、S100 只驗側欄半段，頁內切換提示移交 #738（Q1、Q2）。標記清單頁與資料集分析列表頁前端目前沒有路由，本次不新增。
