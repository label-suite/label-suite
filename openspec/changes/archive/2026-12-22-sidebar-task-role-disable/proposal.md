# Proposal

## Why

維護者在 #1025／#1026 裁定：資料集分析只開給專案負責人（審核員不可用）、沒有任務角色的人在側欄看到「標記作業」「資料集分析」顯示但停用、儀表板卡 B 與卡 C 改成沒有按鈕的說明卡。規格（07-01、02-01、06-02）與原型（#1027、#1134）都已改完並確認，但前後端仍照舊：審核員的三個資料集權限鍵仍是上限內、側欄仍在被擋下才提示、儀表板卡 B、卡 C 仍有按鈕。本 change 讓實作跟上已定案的規格。

## What Changes

- 側欄：「標記作業」「資料集分析」在缺任務角色時顯示但停用（含說明、鍵盤聚焦、螢幕閱讀器文字；點擊不換頁）；任務角色改變後從下一次操作起才更新；每次站內換頁重新取得任務角色摘要（Q5）；摘要讀取中或失敗時兩項畫成可點、不擋、不顯示錯誤（Q7）；側欄還沒更新而被擋下時，落點與說明文案照 07-01 Q31、Q32 定案字面。
- 儀表板：「沒有任務角色」版面的卡 B、卡 C 改成沒有按鈕的說明卡，卡 A 按鈕連到任務列表，副標依 02-01 Q25 改寫。
- 授權與角色設定：審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 三格變成上限外的固定關閉格（任務層固定格由 23 格增為 26 格）；角色設定頁該三格顯示鎖頭且不能打開；既有資料庫已儲存的矩陣以資料遷移把這三格改成關（無 schema 變更；有改到才升版、不記操作紀錄、`downgrade` 為空操作，Q6）。
- 從 #766 移交的驗收：07-01 S05、S06、S14 與 04-01 S13，以及 07-01 S99、S100，本 change 只驗側欄半段（導到的網址與側欄呈現）；頁面半段移交 #773（04 標記清單：S05、S06、S14、04-01-S13）與 #738（05-01 分析列表：S99、S100），`scenario-ledger.json` 記為 `partial` 並指向接手 issue（clarification Q1、Q2、§移出本次的驗收標準）。
- 範圍為 28 條：#1028 的 27 條加 07-01-S103（Q3）。
- API：沒有新端點、沒有改請求或回應形狀；`getRoleMatrix`、`updateRoleMatrix` 的語意收窄（審核員三格 `fixed: true`、`allowed: false`，送成開回 `400 ADMIN_ROLE_MATRIX_INVALID`）；`getTaskRoleSummary`、`getDashboardEntryAccess` 不變，僅把語意寫進契約。
- **BREAKING**：無（api-contract §端點總覽）。收窄的是合法值，不是形狀；前端受影響的只有測試夾具與 MSW mock 的矩陣（26 格固定關閉）。

## Capabilities

### New Capabilities

無。側欄、儀表板、角色設定、權限矩陣與授權判斷都已有 capability，不新增（system-analysis §跨模組依賴）。

### Modified Capabilities

- `app-shell-sidebar`：缺任務角色時兩個導覽項顯示但停用的行為與無障礙、被擋下的落點與說明文案、較窄螢幕點停用項顯示說明（S103，4 秒後或點別處收起；clarification Q3）。
- `dashboard`：還沒有任務角色的版面，卡 B、卡 C 改為無按鈕說明卡、卡 A 按鈕走任務列表、副標改寫。
- `role-settings`：審核員資料集三格為固定格（有鎖頭、不能改、存成開整份拒絕、載入時存成開整份拒絕），讀取矩陣的固定格由 35 格增為 38 格。
- `role-permission-matrix`：上限外任務層固定格 23 → 26、初始矩陣審核員三格為關、升版時把已存成開的這三格改成關。
- `permission-authorization`：判定套用 PRD 上限，審核員的資料集三格不論存的值一律當關。
- `database-migration`：系統管理組矩陣表的資料修正讓升到最新後的矩陣版本由 1 變 2（審核員資料集三格為關）。

`task-role-summary` 不改：「任一任務」沿用既有的生效中成員身分判斷（已封存不算、已完成算，Q4），後端不動。

## Impact

- 後端：`backend/app/core/permissions.py`（三格審核員欄改為上限外）、`admin` 模組的固定格與矩陣驗證、新增一個資料修正 Alembic revision（不修改 `62c090bfe99d`；是否升版與記操作紀錄依 Q6）、既有權限登錄表與遷移清單測試；`backend/openapi.json` 預期不變。
- 前端：`frontend/src/features/app-shell/sidebar/`（停用判斷、元件、任務角色來源的重讀時機）、`pages/dashboard/` 的「沒有任務角色」版面、`BlockedNotice` 文案、`components/ui/tooltip.tsx`（停用項說明泡泡，同檔新增 `TooltipAnchor`，D3）、角色設定頁的測試夾具與 MSW mock；`AppShellLayout` 與 `features/app-shell/`、`components/` 屬共用層。
- 常駐文件：`backend-modules.mdx`（admin 固定格段）、`frontend-routes.mdx`、`data-table-dictionary.mdx`（`admin_role_permission` 說明改 26 格）；`endpoint-authorization.mdx` 與 `error-codes.mdx` 預期不動，apply 時依實作校正。
- 測試：後端單元／整合測試（登錄表、遷移清單、上限、固定格、遷移）、前端單元與 e2e（側欄三種狀態、儀表板說明卡、角色設定三格鎖頭）。
- 不包含：05 資料集分析列表與詳情、04 標記清單與工作區頁面、規格書、PRD、`design/prototype/` 與 `design/system/tokens/` 的修改。

### 引用的需求來源

- Issue #1028（涵蓋的驗收條目 27 條）、#1026 維護者裁定（2026-12-17、2026-12-21）、#766 移交（歸檔 `2026-12-17-task-members-settings`）。
- PRD §權限矩陣（依任務角色）。
- 規格 07-01 §導覽項目與可見性 第 7–12 條、§進入模組的條件、§卡控機制、§邊界情況、§已確認決議 Q27–Q33、§驗收標準 S05、S06、S13、S14、S19、S95–S102。
- 規格 02-01 §還沒有任務角色的人看到什麼（S02、S18、S19、S20、S93–S95、Q24、Q25）。
- 規格 06-02 §固定格不能改、§授權判斷的順序、§矩陣儲存的五個拒絕條件（S33、S34、S78、S79、S80、S85、Q43）。
- 規格 04-01 S13；規格 05-01 §模組入口、Q7、Q8（只作為落點）；規格 03-01（被擋下說明的落點）。

### 決議（clarification.md）

SA 待決 1–8、sd T1–T7、ui-ux U1–U10 已在 `clarification.md` 收成決議（維護者 2026-12-21 裁定 Q1–Q7，其餘為 D1–D8），本 proposal 不重述：

- Q1、Q2：04-01、05-01 頁面不存在，本單只驗側欄半段，頁面半段移交 #773、#738。
- Q3：S103 納入，4 秒後或點別處收起；計 28 條。
- Q4：「任一任務」沿用 `getTaskRoleSummary` 現況，後端不改。
- Q5：每次站內換頁重新取得摘要。
- Q6：遷移照 `62c090bfe99d`；Q7：摘要讀取中或失敗時側欄兩項可點。
- D1–D8：不建 `dataset.*` 端點、說明卡不可聚焦、`TooltipAnchor`、token 照原型、`canCreateTask` 不動、docstring 措辭、`design/` 缺口回報維護者、停用不換圖示。
